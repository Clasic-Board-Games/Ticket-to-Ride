import { cheapestPath, components } from './graph.js';
import {
  actor, canAct, canHarbor, cardColors, shipColors, harborPayment, isKids, kindOf, mapOf, modeOf, paymentFor, routeBlocked, shipColor, stationCost, ticketStatus,
  type Action, type GameState, type PlayerState, type Ticket,
} from './engine.js';
import { ROUTE_POINTS } from './modes.js';
import type { BotLevel, Card, Color } from './types.js';

const pick = <T>(a: T[]): T => a[Math.floor(Math.random() * a.length)];

/** Price of a route for planning: 0 if ours, Infinity if we can never use it, else its length (plus risk at higher levels). */
function costFn(s: GameState, seat: number, level: BotLevel) {
  const map = mapOf(s), p = s.players[seat];
  return (r: number) => {
    const e = map.routes[r];
    if (s.claimed[r] === seat) return 0;
    if (routeBlocked(s, seat, r)) return Infinity;
    const kind = kindOf(s.rules, e);
    let c = e.len;
    if (level >= 2 && kind === 'tunnel') c += 1;
    if (level >= 2 && kind === 'ferry') c += e.locos * 0.8;
    if (kind === 'ship' && p.boats < 8) c += 2;
    if (kind !== 'ship' && s.rules.mode === 'anchor' && p.trains < 6) c += 2;
    return c + 0.01;
  };
}

/** Routes the bot wants: the cheapest path for each unfinished ticket, most valuable tickets first. */
function plan(s: GameState, seat: number, level: BotLevel, extraTickets: Ticket[] = []) {
  const map = mapOf(s), p = s.players[seat], kids = isKids(s);
  const status = ticketStatus(s, seat);
  const open = [...status.filter(t => !t.ok && !t.done), ...extraTickets];
  const base = costFn(s, seat, level);
  const planned = new Set<number>();
  let blocked = 0, total = 0;
  const cost = (r: number) => (planned.has(r) ? 0 : base(r));
  for (const t of open.sort((a, b) => (kids ? 0 : b.pts - a.pts))) {
    for (let k = 0; k + 1 < t.c.length; k++) {
      const path = cheapestPath(map, t.c[k], t.c[k + 1], level >= 1 ? cost : base);
      if (!path) { blocked++; continue; }
      total += path.cost;
      path.routes.forEach(r => { if (s.claimed[r] !== seat) planned.add(r); });
    }
  }
  return { routes: [...planned], blocked, total, open, piecesNeeded: [...planned].reduce((a, r) => a + map.routes[r].len, 0), status };
}

function wantedColors(s: GameState, seat: number, routes: number[]) {
  const map = mapOf(s), p = s.players[seat];
  const want = new Map<Color, number>(), shipWant = new Map<Color, number>();
  for (const r of routes) {
    const e = map.routes[r], kind = kindOf(s.rules, e);
    const colors: Color[] = e.color === 'any' ? [(kind === 'ship' ? shipColors(s.rules) : cardColors(s.rules)).slice().sort((a, b) => p.hand[b] - p.hand[a])[0]] : [e.color];
    for (const c of colors) {
      const m = kind === 'ship' ? shipWant : want;
      m.set(c, (m.get(c) ?? 0) + e.len);
    }
  }
  return { want, shipWant };
}

function chooseTickets(s: GameState, p: PlayerState, seat: number, level: BotLevel): number[] {
  const offer = p.offer!;
  if (level === 0) return offer.map((_, i) => i).sort(() => Math.random() - 0.5).slice(0, Math.max(p.minKeep, 1));
  const now = plan(s, seat, level).piecesNeeded;
  const scored = offer.map((t, i) => {
    const after = plan(s, seat, level, [t]);
    const extra = after.piecesNeeded - now;
    return { i, t, extra, value: after.blocked ? -1 : (t.kind === 'tour' ? t.low ?? t.pts : t.pts) / (extra + 1) };
  }).sort((a, b) => a.extra - b.extra || b.value - a.value);
  const keep = scored.slice(0, p.minKeep).map(x => x.i);
  if (level >= 2) {
    const pieces = s.rules.mode === 'anchor' ? p.trains + p.boats : p.trains;
    let need = plan(s, seat, level, keep.map(i => offer[i])).piecesNeeded;
    for (const x of scored.slice(p.minKeep)) {
      const with1 = plan(s, seat, level, keep.map(i => offer[i]).concat(x.t)).piecesNeeded;
      if (x.value > 0 && with1 - need <= (level === 3 ? 1 : 0) + (s.rules.mode === 'anchor' ? 2 : 0) && pieces - with1 > 12) { keep.push(x.i); need = with1; }
    }
  }
  return keep;
}

function legalClaims(s: GameState, seat: number) {
  const map = mapOf(s), p = s.players[seat];
  return map.routes.map((e, r) => ({ r, pay: !routeBlocked(s, seat, r) ? paymentFor(s.rules, p, e) : null })).filter(x => x.pay);
}

function drawAction(s: GameState, seat: number, level: BotLevel, routes: number[]): Action | null {
  const ph = s.phase as { k: 'turn'; drawn: number };
  if (isKids(s)) return s.deck.length + s.discard.length > 0 ? { t: 'draw', market: 'train', i: -1 } : null;
  const { want, shipWant } = wantedColors(s, seat, routes);
  const anchor = s.rules.mode === 'anchor';
  const shipNeed = [...shipWant.values()].reduce((a, b) => a + b, 0), trainNeed = [...want.values()].reduce((a, b) => a + b, 0);
  const preferShip = anchor && shipNeed > trainNeed;
  if (level >= 2 || (level === 1 && Math.random() < 0.6)) {
    const order: ('train' | 'ship')[] = preferShip ? ['ship', 'train'] : ['train', 'ship'];
    for (const m of order) {
      if (m === 'ship' && !anchor) continue;
      const row = m === 'ship' ? s.shipFaceUp : s.faceUp;
      const W = m === 'ship' ? shipWant : want;
      let best = -1, bestV = 0;
      row.forEach((c, i) => {
        if (!c || c === 'engine') return;
        const col = m === 'ship' ? shipColor(c as any) : (c as Color);
        const v = (W.get(col) ?? 0) * (m === 'ship' && String(c).endsWith('2') ? 1.6 : 1);
        if (v > bestV) { bestV = v; best = i; }
      });
      if (best >= 0) return { t: 'draw', market: m, i: best };
    }
  }
  const deckOk = (m: 'train' | 'ship') => (m === 'ship' ? s.shipDeck.length + s.shipDiscard.length : s.deck.length + s.discard.length) > 0;
  const m: 'train' | 'ship' = preferShip && deckOk('ship') ? 'ship' : deckOk('train') ? 'train' : anchor && deckOk('ship') ? 'ship' : 'train';
  if (deckOk(m)) return { t: 'draw', market: m, i: -1 };
  // decks empty: any face-up card that is allowed
  const fi = s.faceUp.findIndex(c => c && (c !== 'engine' || ph.drawn === 0));
  if (fi >= 0) return { t: 'draw', market: 'train', i: fi };
  const si = s.shipFaceUp.findIndex(Boolean);
  if (si >= 0) return { t: 'draw', market: 'ship', i: si };
  return null;
}

function easyTurn(s: GameState, seat: number): Action {
  const ph = s.phase as { k: 'turn'; drawn: number };
  const claims = ph.drawn === 0 ? legalClaims(s, seat) : [];
  if (claims.length && Math.random() < 0.45) return { t: 'claim', route: pick(claims).r };
  const d = drawAction(s, seat, 0, []);
  if (d) return d;
  if (claims.length) return { t: 'claim', route: claims[0].r };
  return { t: 'pass' };
}

/** The bot's move for whoever must act now. Always returns a legal move when one exists. */
export function botAction(s: GameState, level: BotLevel, seat = actor(s)): Action | null {
  if (seat < 0 || !canAct(s, seat)) return null;
  const p = s.players[seat], ph = s.phase, map = mapOf(s), M = modeOf(s);
  if (ph.k === 'split') return { t: 'split', trains: level === 0 ? 10 + Math.floor(Math.random() * 16) : level === 1 ? 20 : 18 + Math.floor(Math.random() * 5) };
  if (ph.k === 'tickets') return { t: 'keep', idx: chooseTickets(s, p, seat, level) };
  if (ph.k === 'tunnel') {
    const left = { ...p.hand };
    for (const [c, n] of Object.entries(ph.cards) as [Card, number][]) left[c] -= n;
    const can = ph.color === 'engine' ? left.engine >= ph.extra : left[ph.color] + left.engine >= ph.extra;
    return { t: 'tunnel', pay: can && (level > 0 || Math.random() < 0.7) };
  }
  if (ph.k !== 'turn') return null;
  if (level === 0) return easyTurn(s, seat);

  const pl = plan(s, seat, level);
  const kids = isKids(s);
  const pieces = s.rules.mode === 'anchor' ? p.trains + p.boats : p.trains;
  if (ph.drawn === 0) {
    // 1. claim a planned route we can pay for, longest first
    const payable = pl.routes.map(r => ({ r, pay: paymentFor(s.rules, p, map.routes[r]) })).filter(x => x.pay && !routeBlocked(s, seat, x.r));
    if (payable.length) {
      const crit = (r: number) => {
        if (level < 3) return 0;
        // how much longer the plan gets if a rival takes this route first
        const base = costFn(s, seat, level);
        return plan(s, seat, level).total - pl.total + (() => { let d = 0; for (const t of pl.open) for (let k = 0; k + 1 < t.c.length; k++) { const w = cheapestPath(map, t.c[k], t.c[k + 1], x => (x === r ? Infinity : base(x))); const o = cheapestPath(map, t.c[k], t.c[k + 1], base); if (o && o.routes.includes(r)) d += w ? w.cost - o.cost : 30; } return d; })();
      };
      const cv = new Map(payable.map(x => [x.r, crit(x.r)]));
      payable.sort((a, b) => Math.min(6, cv.get(b.r)!) - Math.min(6, cv.get(a.r)!) + (map.routes[b.r].len - map.routes[a.r].len) * 1.5 || (a.pay!.cards.engine ?? 0) - (b.pay!.cards.engine ?? 0));
      return { t: 'claim', route: payable[0].r, color: payable[0].pay!.color as Color | 'engine' };
    }
    // 2. kids: swap tickets that can no longer be finished
    if (kids && pl.blocked) {
      const fits = legalClaims(s, seat).sort((a, b) => map.routes[b.r].len - map.routes[a.r].len);
      if (pl.blocked && p.trains <= 4 && fits.length) return { t: 'claim', route: fits[0].r, color: fits[0].pay!.color as Color | 'engine' };
      if (s.ticketDeck.length >= M.hold && Math.random() < 0.35) return { t: 'swap' };
    }
    // 3. Old World: a station rescues a blocked ticket
    if (s.rules.mode === 'oldworld' && p.stations > 0 && level >= 1 && (pl.blocked || (s.finalTurns !== null && p.stations > 0 && level >= 3 && false))) {
      const cost = stationCost(s, p);
      const color = cardColors(s.rules).filter(c => p.hand[c] > 0 && p.hand[c] + p.hand.engine >= cost).sort((a, b) => p.hand[b] - p.hand[a])[0];
      const target = pl.open.flatMap(t => t.c).find(c => s.stationAt[c] === undefined && map.routes.some((e, i) => s.claimed[i] !== null && s.claimed[i] !== seat && (e.a === c || e.b === c)));
      if (color && target !== undefined) return { t: 'station', city: target, color };
    }
    // 4. Iron & Anchor: a harbor in a port on our tickets
    if (s.rules.mode === 'anchor' && p.harbors > 0) {
      const ticketCities = new Map<number, number>();
      p.tickets.forEach(t => t.c.forEach(c => ticketCities.set(c, (ticketCities.get(c) ?? 0) + 1)));
      const ports = [...ticketCities.entries()].filter(([c]) => !canHarbor(s, seat, c)).sort((a, b) => b[1] - a[1]);
      for (const [c] of ports) {
        const color = cardColors(s.rules).find(col => harborPayment(p, col));
        if (color && (ticketCities.get(c)! >= 2 || pieces < 30)) return { t: 'harbor', city: c, color };
      }
    }
    // 5. all tickets done: more tickets while there are pieces to spare
    if (!kids && !pl.open.length && s.ticketDeck.length && s.finalTurns === null && pieces > (s.rules.mode === 'anchor' ? 24 : 18)) return { t: 'tickets' };
    // 6. nothing planned (or end in sight): score the longest route we can pay for
    const endNear = s.finalTurns !== null || pieces <= 10;
    if (!pl.routes.length || (endNear && !kids) || Object.values(p.hand).reduce((a, b) => a + b, 0) > 24) {
      const claims = legalClaims(s, seat).filter(x => !kids || true);
      if (claims.length) {
        claims.sort((a, b) => (ROUTE_POINTS[map.routes[b.r].len] ?? 0) - (ROUTE_POINTS[map.routes[a.r].len] ?? 0));
        const top = claims[0];
        if (endNear || !pl.routes.length || map.routes[top.r].len >= 4) return { t: 'claim', route: top.r, color: top.pay!.color as Color | 'engine' };
      }
    }
    // 7. Expert: block an opponent's obvious one-route gap when it costs little
    if (level === 3 && !kids && pl.routes.length && Math.random() < 0.1 && pieces > 15) {
      for (let o = 0; o < s.players.length; o++) {
        if (o === seat) continue;
        const theirs = s.claimed.map((x, i) => (x === o ? i : -1)).filter(i => i >= 0);
        const { find } = components(map, theirs);
        const gap = legalClaims(s, seat).find(x => { const e = map.routes[x.r]; return e.len <= 2 && find(e.a) !== find(e.b) && theirs.some(r => [map.routes[r].a, map.routes[r].b].includes(e.a)) && theirs.some(r => [map.routes[r].a, map.routes[r].b].includes(e.b)); });
        if (gap) return { t: 'claim', route: gap.r, color: gap.pay!.color as Color | 'engine' };
      }
    }
  }
  const d = drawAction(s, seat, level, pl.routes);
  if (d) return d;
  return easyTurn(s, seat);
}
