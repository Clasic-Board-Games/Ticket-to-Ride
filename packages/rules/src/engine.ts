import { components, longestLine } from './graph.js';
import { MAPS } from './maps/index.js';
import { MODES, ROUTE_POINTS, type LadderId, type Rules } from './modes.js';
import { COLORS, type BotLevel, type Card, type Color, type MapData, type Route, type TicketDef } from './types.js';

/* ------------------------------------------------------------------ state */

export type ShipKey = Color | `${Color}2`;
export interface Ticket extends TicketDef { kind: 'reg' | 'long' | 'tour'; done?: boolean }

export interface PlayerState {
  id: string;
  name: string;
  bot: boolean;
  level: BotLevel;
  hand: Record<Card, number>;
  /** Iron & Anchor ship cards. `mail2` is a double-ship Mail card. */
  ships: Partial<Record<ShipKey, number>>;
  tickets: Ticket[];
  /** Tickets offered and waiting for a keep choice. */
  offer: Ticket[] | null;
  minKeep: number;
  trains: number;
  boats: number;
  stations: number;
  harbors: number;
  /** Route points scored so far (visible to everyone). */
  points: number;
  /** Kids modes: finished tickets. */
  done: number;
  /** Iron & Anchor: has picked a train/ship split. */
  split: boolean;
  /** One-off bonuses already taken (kids modes). */
  flags: string[];
}

export type Phase =
  | { k: 'split' }
  | { k: 'tickets'; setup: boolean }
  | { k: 'turn'; drawn: number }
  | { k: 'tunnel'; route: number; color: Card; cards: Partial<Record<Card, number>>; extra: number; flips: Card[] }
  | { k: 'over'; reason: string };

export interface LogLine { at: number; seat: number; text: string }

export interface FinalSeat {
  seat: number;
  place: number;
  total: number;
  routes: number;
  ticketsWon: number;
  ticketsLost: number;
  longest: number;
  bonus: number;
  stations: number;
  harbors: number;
  exchange: number;
  done: number;
  completed: number;
  lineLength: number;
  tickets: (Ticket & { ok: boolean; inOrder?: boolean })[];
}

export interface GameState {
  v: 1;
  rules: Rules;
  ladder: LadderId | null;
  seed: number;
  rs: number;
  players: PlayerState[];
  deck: Card[];
  discard: Card[];
  faceUp: (Card | null)[];
  shipDeck: ShipKey[];
  shipDiscard: ShipKey[];
  shipFaceUp: (ShipKey | null)[];
  ticketDeck: Ticket[];
  longDeck: Ticket[];
  /** Owner seat per route index, or null. */
  claimed: (number | null)[];
  stationAt: Record<number, number>;
  harborAt: Record<number, number>;
  cur: number;
  phase: Phase;
  round: number;
  turns: number;
  /** Turns left once the end has been triggered, or null. */
  finalTurns: number | null;
  /** Points spent swapping pieces (Iron & Anchor). */
  log: LogLine[];
  startedAt: number;
  endedAt: number | null;
  final: FinalSeat[] | null;
  lastRoute: number | null;
  /** Turn number of the last route claimed, for the stalemate rule. */
  lastClaimTurn: number;
}

export type Action =
  | { t: 'split'; trains: number }
  | { t: 'keep'; idx: number[] }
  | { t: 'draw'; market: 'train' | 'ship'; i: number }
  | { t: 'claim'; route: number; color?: Color | 'engine' }
  | { t: 'tunnel'; pay: boolean }
  | { t: 'tickets' }
  | { t: 'swap' }
  | { t: 'station'; city: number; color: Color | 'engine' }
  | { t: 'harbor'; city: number; color: Color }
  | { t: 'exchange'; toShips: number }
  | { t: 'pass' };

export type Result = { ok: true } | { ok: false; error: string };

/* ------------------------------------------------------------------ helpers */

export const mapOf = (s: { rules: Rules }): MapData => MAPS[s.rules.map];
export const modeOf = (s: { rules: Rules }) => MODES[s.rules.mode];
export const isKids = (s: { rules: Rules }) => MODES[s.rules.mode].kids;

const KIDS_COLORS: Color[] = ['coal', 'grain', 'citrus', 'cattle', 'mail', 'produce'];

/** Colours used by this map's routes of one family (train or ship). The deck only holds colours a route can use,
 *  like the real game: no white cards on a map with no white track. A map with only grey routes gets every colour. */
function routeColors(rules: Rules, ship: boolean): Color[] {
  const base = MODES[rules.mode].kids ? KIDS_COLORS : [...COLORS];
  const used = new Set<string>();
  for (const r of MAPS[rules.map].routes) if ((kindOf(rules, r) === 'ship') === ship && r.color !== 'any') used.add(r.color);
  const out = base.filter(c => used.has(c));
  return out.length ? out : base;
}

/** Colours of train cards in this game (only colours that appear on the map's train routes). */
export function cardColors(rules: Rules): Color[] {
  return routeColors(rules, false);
}

/** Colours of ship cards in this game (Iron & Anchor only: colours on the map's ship routes). */
export function shipColors(rules: Rules): Color[] {
  return routeColors(rules, true);
}

/** Route kinds the mode actually uses; others play as plain train routes. */
export function kindOf(rules: Rules, r: Route): Route['kind'] {
  if (rules.mode === 'anchor') return r.kind === 'ship' ? 'ship' : 'train'; // twin-track routes play as ordinary track: one card per space
  if (rules.mode === 'oldworld') return r.kind === 'tunnel' || r.kind === 'ferry' ? r.kind : 'train';
  return r.kind === 'ship' ? 'ship' : 'train';
}

function rand(s: GameState) {
  // mulberry32, state kept in the game so a game replays from its seed
  let t = (s.rs = (s.rs + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function shuffle<T>(s: GameState, a: T[]): T[] {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand(s) * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const emptyHand = (): Record<Card, number> => ({ coal: 0, timber: 0, grain: 0, steel: 0, citrus: 0, cattle: 0, mail: 0, produce: 0, engine: 0 });
export const handSize = (p: PlayerState) => Object.values(p.hand).reduce((a, b) => a + b, 0);
export const shipSize = (p: PlayerState) => Object.values(p.ships).reduce((a, b) => a + (b ?? 0), 0);
export const shipColor = (k: ShipKey) => k.replace('2', '') as Color;
export const shipValue = (k: ShipKey) => (k.endsWith('2') ? 2 : 1);
const cityName = (s: GameState, c: number) => mapOf(s).cities[c].name;
const routeName = (s: GameState, r: number) => { const e = mapOf(s).routes[r]; return `${cityName(s, e.a)}–${cityName(s, e.b)}`; };

function log(s: GameState, seat: number, text: string) {
  s.log.push({ at: Date.now(), seat, text });
  if (s.log.length > 200) s.log.shift();
}

/* ------------------------------------------------------------------ decks */

function drawCard(s: GameState): Card | null {
  if (!s.deck.length && s.discard.length) { s.deck = shuffle(s, s.discard); s.discard = []; }
  return s.deck.pop() ?? null;
}
function drawShip(s: GameState): ShipKey | null {
  if (!s.shipDeck.length && s.shipDiscard.length) { s.shipDeck = shuffle(s, s.shipDiscard); s.shipDiscard = []; }
  return s.shipDeck.pop() ?? null;
}

/** Fill empty face-up slots. With a 5-card row, 3 or more face-up Rainbows are cleared and dealt again. */
function refill(s: GameState) {
  for (let tries = 0; tries < 4; tries++) {
    for (let i = 0; i < s.faceUp.length; i++) if (!s.faceUp[i]) s.faceUp[i] = drawCard(s);
    if (s.faceUp.length < 5 || s.faceUp.filter(c => c === 'engine').length < 3) break;
    const left = s.deck.length + s.discard.length;
    if (left < 5) break;
    s.faceUp.forEach(c => c && s.discard.push(c));
    s.faceUp = s.faceUp.map(() => null);
  }
  for (let i = 0; i < s.shipFaceUp.length; i++) if (!s.shipFaceUp[i]) s.shipFaceUp[i] = drawShip(s);
}

/* ------------------------------------------------------------------ setup */

export interface NewGame { rules: Rules; ladder: LadderId | null; players: { id: string; name: string; bot: boolean; level: BotLevel }[]; seed?: number }

export function createGame(o: NewGame): GameState {
  const rules = o.rules, M = MODES[rules.mode], map = MAPS[rules.map];
  const seed = o.seed ?? Math.floor(Math.random() * 2 ** 31);
  const s: GameState = {
    v: 1, rules, ladder: o.ladder, seed, rs: seed,
    players: o.players.map(p => ({
      id: p.id, name: p.name, bot: p.bot, level: p.level, hand: emptyHand(), ships: {}, tickets: [], offer: null, minKeep: 0,
      trains: rules.mode === 'anchor' ? 20 : rules.trains, boats: rules.mode === 'anchor' ? 40 : 0,
      stations: rules.stations, harbors: rules.harbors, points: 0, done: 0, split: rules.mode !== 'anchor' || rules.fixedSplit, flags: [],
    })),
    deck: [], discard: [], faceUp: [], shipDeck: [], shipDiscard: [], shipFaceUp: [],
    ticketDeck: [], longDeck: [], claimed: map.routes.map(() => null), stationAt: {}, harborAt: {},
    cur: 0, phase: { k: 'turn', drawn: 0 }, round: 1, turns: 0, finalTurns: null, log: [], startedAt: Date.now(), endedAt: null, final: null, lastRoute: null, lastClaimTurn: 0,
  };
  const colors = cardColors(rules);
  if (M.kids) { for (const c of colors) for (let k = 0; k < 11; k++) s.deck.push(c); for (let k = 0; k < 6; k++) s.deck.push('engine'); }
  else if (rules.mode === 'anchor') {
    for (const c of colors) for (let k = 0; k < 8; k++) s.deck.push(c);
    for (const c of shipColors(rules)) { for (let k = 0; k < 3; k++) s.shipDeck.push(c); for (let k = 0; k < 4; k++) s.shipDeck.push(`${c}2` as ShipKey); }
    for (let k = 0; k < 14; k++) s.deck.push('engine');
  } else { for (const c of colors) for (let k = 0; k < 12; k++) s.deck.push(c); for (let k = 0; k < 14; k++) s.deck.push('engine'); }
  shuffle(s, s.deck); shuffle(s, s.shipDeck);
  s.ticketDeck = shuffle(s, [...map.tickets.map(t => ({ ...t, kind: 'reg' as const })), ...(rules.mode === 'anchor' ? map.tours.map(t => ({ ...t, kind: 'tour' as const })) : [])]);
  s.longDeck = rules.mode === 'oldworld' ? shuffle(s, map.long.map(t => ({ ...t, kind: 'long' as const }))) : [];

  const startTrain = rules.mode === 'anchor' ? 3 : 4;
  for (const p of s.players) {
    for (let k = 0; k < startTrain; k++) { const c = drawCard(s); if (c) p.hand[c]++; }
    if (rules.mode === 'anchor') for (let k = 0; k < 7; k++) { const c = drawShip(s); if (c) p.ships[c] = (p.ships[c] ?? 0) + 1; }
  }
  s.faceUp = new Array(rules.mode === 'anchor' ? 3 : M.kids ? 0 : 5).fill(null);
  s.shipFaceUp = new Array(rules.mode === 'anchor' ? 3 : 0).fill(null);
  refill(s);

  if (rules.mode === 'anchor' && !rules.fixedSplit) s.phase = { k: 'split' };
  else dealTickets(s);
  log(s, -1, `${M.label} on ${map.name}. Good luck!`);
  return s;
}

function dealTickets(s: GameState) {
  const M = modeOf(s);
  for (const p of s.players) {
    if (M.kids) { p.tickets = s.ticketDeck.splice(-M.hold); continue; }
    const offer = [...s.longDeck.splice(-M.deal.long), ...s.ticketDeck.splice(-M.deal.n)];
    p.offer = offer; p.minKeep = Math.min(M.deal.keep, offer.length);
  }
  s.phase = M.kids ? { k: 'turn', drawn: 0 } : { k: 'tickets', setup: true };
}

/* ------------------------------------------------------------------ whose move */

/** The seat that must act next (bots go first in phases where everyone chooses at once). -1 if nobody. */
export function actor(s: GameState): number {
  const ph = s.phase;
  if (ph.k === 'over') return -1;
  if (ph.k === 'split' || (ph.k === 'tickets' && ph.setup)) {
    const pending = s.players.map((p, i) => i).filter(i => (ph.k === 'split' ? !s.players[i].split : !!s.players[i].offer));
    return pending.find(i => s.players[i].bot) ?? pending[0] ?? -1;
  }
  return s.cur;
}

/** Seats that may act right now (several during the simultaneous setup choices). */
export function canAct(s: GameState, seat: number): boolean {
  const ph = s.phase;
  if (ph.k === 'over') return false;
  if (ph.k === 'split') return !s.players[seat]?.split;
  if (ph.k === 'tickets' && ph.setup) return !!s.players[seat]?.offer;
  return seat === s.cur;
}

/** Nothing in this game runs on a wall clock. Kept for the server's shared interface. */
export function checkClock(_s: GameState, _now: number): boolean { return false; }

/* ------------------------------------------------------------------ paying */

export interface Payment { cards: Partial<Record<Card, number>>; ships: Partial<Record<ShipKey, number>>; color: Card }

/** Is a route open to this seat at all (unclaimed, not its own twin, double rule)? Returns a reason when not. */
export function routeBlocked(s: GameState, seat: number, r: number): string | null {
  const e = mapOf(s).routes[r];
  if (!e) return 'No such route';
  if (s.claimed[r] !== null) return `Already claimed by ${s.players[s.claimed[r]!].name}`;
  if (e.twin >= 0 && s.claimed[e.twin] !== null) {
    if (s.claimed[e.twin] === seat) return 'You already own the other track of this double route';
    if (s.rules.doubles === 'auto' && s.players.length <= 3) return 'With 2 or 3 players only one track of a double route can be used';
  }
  const p = s.players[seat];
  const kind = kindOf(s.rules, e);
  if (kind === 'ship' ? p.boats < e.len : p.trains < e.len) return `You need ${e.len} ${kind === 'ship' ? 'ships' : 'trains'} and have ${kind === 'ship' ? p.boats : p.trains}`;
  return null;
}

/**
 * Cheapest way for a hand to pay for a route in a colour. Colour is the route's own colour, or the
 * chosen one on a grey route ('engine' means Rainbows only). Returns null when the hand can't pay.
 */
export function paymentFor(rules: Rules, p: Pick<PlayerState, 'hand' | 'ships'>, e: Route, color?: Color | 'engine'): Payment | null {
  const kind = kindOf(rules, e);
  const eng = p.hand.engine;
  const colorsToTry: (Color | 'engine')[] = e.color !== 'any' ? (color === 'engine' ? ['engine'] : color === e.color ? [e.color] : [e.color, 'engine']) : color ? [color] : [...(kind === 'ship' ? shipColors(rules) : cardColors(rules)), 'engine'];
  let best: Payment | null = null, bestUse = Infinity;
  for (const c of colorsToTry) {
    let pay: Payment | null = null;
    if (kind === 'ship') {
      if (c === 'engine') { if (eng >= e.len) pay = { cards: { engine: e.len }, ships: {}, color: 'engine' }; }
      else {
        const s1 = p.ships[c] ?? 0, s2 = p.ships[`${c}2` as ShipKey] ?? 0;
        let need = e.len, d = Math.min(s2, Math.floor(need / 2)); need -= 2 * d;
        let one = Math.min(s1, need); need -= one;
        if (need > 0 && s2 > d) { d++; need = Math.max(0, need - 2); }
        if (need <= eng) pay = { cards: need ? { engine: need } : {}, ships: { ...(one ? { [c]: one } : {}), ...(d ? { [`${c}2`]: d } : {}) }, color: c };
      }
    } else {
      const total = e.len;
      const locos = kind === 'ferry' ? e.locos : 0;
      if (c === 'engine') { if (eng >= total) pay = { cards: { engine: total }, ships: {}, color: 'engine' }; }
      else {
        const have = p.hand[c] ?? 0;
        if (eng >= locos) {
          const useC = Math.min(have, total - locos), useE = total - useC;
          if (useE <= eng && useC > 0) pay = { cards: { [c]: useC, ...(useE ? { engine: useE } : {}) }, ships: {}, color: c };
        }
      }
    }
    if (!pay) continue;
    const engUsed = pay.cards.engine ?? 0;
    if (engUsed < bestUse) { best = pay; bestUse = engUsed; }
  }
  return best;
}

function take(s: GameState, p: PlayerState, pay: Payment) {
  for (const [c, n] of Object.entries(pay.cards) as [Card, number][]) { p.hand[c] -= n; for (let k = 0; k < n; k++) s.discard.push(c); }
  for (const [c, n] of Object.entries(pay.ships) as [ShipKey, number][]) { p.ships[c] = (p.ships[c] ?? 0) - n; for (let k = 0; k < n; k++) s.shipDiscard.push(c); }
}

/** Cards of one colour (plus Rainbows) to pay a cost of n. */
function payColor(p: PlayerState, color: Color | 'engine', n: number): Payment | null {
  if (color === 'engine') return p.hand.engine >= n ? { cards: { engine: n }, ships: {}, color: 'engine' } : null;
  const c = Math.min(p.hand[color], n), e = n - c;
  if (c === 0) return p.hand.engine >= n ? { cards: { engine: n }, ships: {}, color: 'engine' } : null;
  return e <= p.hand.engine ? { cards: { [color]: c, ...(e ? { engine: e } : {}) }, ships: {}, color } : null;
}

/** Station cost: 1, then 2, then 3 cards. */
export const stationCost = (s: GameState, p: PlayerState) => s.rules.stations - p.stations + 1;

/** Harbor cost: 2 train cards and 2 ship cards of one colour; Rainbows can stand in for either. */
export function harborPayment(p: PlayerState, color: Color): Payment | null {
  const tc = Math.min(p.hand[color], 2);
  const s1 = p.ships[color] ?? 0, s2 = p.ships[`${color}2` as ShipKey] ?? 0;
  const ships: Partial<Record<ShipKey, number>> = {};
  let shipCards = 0;
  const use1 = Math.min(s1, 2); if (use1) { ships[color] = use1; shipCards += use1; }
  const use2 = Math.min(s2, 2 - shipCards); if (use2) { ships[`${color}2` as ShipKey] = use2; shipCards += use2; }
  const eng = (2 - tc) + (2 - shipCards);
  if (eng > p.hand.engine || tc + shipCards === 0) return null;
  return { cards: { ...(tc ? { [color]: tc } : {}), ...(eng ? { engine: eng } : {}) }, ships, color };
}

export function canHarbor(s: GameState, seat: number, city: number): string | null {
  const map = mapOf(s), p = s.players[seat];
  if (s.rules.mode !== 'anchor' || !s.rules.harbors) return 'Harbors are not used in this game';
  if (map.cities[city]?.tag !== '1') return 'Harbors can only go in port cities';
  if (s.harborAt[city] !== undefined) return 'There is already a harbor there';
  if (p.harbors <= 0) return 'You have no harbors left';
  if (!map.routes.some((e, i) => s.claimed[i] === seat && (e.a === city || e.b === city))) return 'You need a route into that city first';
  return null;
}

/* ------------------------------------------------------------------ turns */

/** Safety net: the game ends if nobody claims a route for this many full rounds. */
export const STALL_ROUNDS = 10;

function piecesLeft(s: GameState, p: PlayerState) { return s.rules.mode === 'anchor' ? p.trains + p.boats : p.trains; }

function endTurn(s: GameState, seat: number) {
  const p = s.players[seat], M = modeOf(s);
  s.turns++;
  if (s.finalTurns !== null) s.finalTurns--;
  else if (!M.kids) {
    const limit = s.rules.mode === 'anchor' ? 6 : 2;
    if (piecesLeft(s, p) <= limit) {
      s.finalTurns = s.players.length * (s.rules.mode === 'anchor' ? 2 : 1);
      log(s, seat, `${p.name} is down to ${piecesLeft(s, p)} pieces. ${s.rules.mode === 'anchor' ? 'Everyone gets 2 more turns.' : 'Everyone gets one more turn.'}`);
    }
  }
  if (M.kids && p.trains <= 0) return finish(s, `${p.name} placed their last train`);
  if (s.turns - s.lastClaimTurn >= STALL_ROUNDS * s.players.length) return finish(s, `${STALL_ROUNDS} rounds passed without a new route`);
  if (s.finalTurns !== null && s.finalTurns <= 0) return finish(s, 'The last turns are done');
  s.cur = (seat + 1) % s.players.length;
  if (s.cur === 0) s.round++;
  s.phase = { k: 'turn', drawn: 0 };
  if (!canDoAnything(s, s.cur)) {
    log(s, s.cur, `${s.players[s.cur].name} has no possible move and passes.`);
    if (s.turns > 2000) return finish(s, 'Nobody can move');
  }
}

function canDoAnything(s: GameState, seat: number) {
  if (s.deck.length || s.discard.length || s.faceUp.some(Boolean) || s.shipDeck.length || s.shipDiscard.length || s.shipFaceUp.some(Boolean)) return true;
  return mapOf(s).routes.some((e, r) => !routeBlocked(s, seat, r) && paymentFor(s.rules, s.players[seat], e));
}

/** Kids: finish any held tickets that are now connected, refill them, and check bonuses. */
function kidsCheck(s: GameState, seat: number) {
  const p = s.players[seat], map = mapOf(s), M = modeOf(s);
  const mine = s.claimed.map((o, i) => (o === seat ? i : -1)).filter(i => i >= 0);
  const { linked } = components(map, mine);
  let changed = true;
  while (changed) {
    changed = false;
    for (const t of p.tickets) {
      if (!t.done && linked(t.c[0], t.c[1])) {
        t.done = true; p.done++; changed = true;
        log(s, seat, `${p.name} finished a ticket: ${cityName(s, t.c[0])} to ${cityName(s, t.c[1])}! (${p.done} of ${M.goal})`);
      }
    }
    const open = p.tickets.filter(t => !t.done);
    while (open.length < M.hold && s.ticketDeck.length) { const n = s.ticketDeck.pop()!; p.tickets.push(n); open.push(n); changed = true; }
  }
  const tagged = (tag: string) => map.cities.map((c, i) => (c.tag === tag ? i : -1)).filter(i => i >= 0);
  const joins = (a: string, b: string) => tagged(a).some(x => tagged(b).some(y => linked(x, y)));
  const bonus = (flag: string, ok: boolean, text: string, cards = 0) => {
    if (p.flags.includes(flag) || !ok) return;
    p.flags.push(flag);
    if (cards) for (let k = 0; k < cards; k++) { const c = drawCard(s); if (c) p.hand[c]++; }
    else p.done++;
    log(s, seat, `${p.name}: ${text}`);
  };
  if (s.rules.mode === 'junior') bonus('coast', joins('2', '3'), `coast to coast bonus ticket! (${p.done + 1} of ${M.goal})`);
  if (s.rules.mode === 'haunted') {
    bonus('forest-sea', joins('f', 's'), `forest to sea bonus ticket! (${p.done + 1} of ${M.goal})`);
    bonus('manor', joins('c', 'm'), 'Town Square reaches Gloom Manor: 2 extra cards!', 2);
    bonus('graveyard', joins('c', 'g'), 'Town Square reaches the Old Graveyard: 2 extra cards!', 2);
  }
  if (p.done >= M.goal) finish(s, `${p.name} finished ${M.goal} tickets`);
}

function placeRoute(s: GameState, seat: number, r: number) {
  const p = s.players[seat], e = mapOf(s).routes[r];
  s.claimed[r] = seat;
  s.lastRoute = r;
  s.lastClaimTurn = s.turns + 1;
  if (kindOf(s.rules, e) === 'ship') p.boats -= e.len; else p.trains -= e.len;
  if (!isKids(s)) p.points += ROUTE_POINTS[e.len] ?? e.len * 3;
  log(s, seat, `${p.name} claimed ${routeName(s, r)}${isKids(s) ? '' : ` for ${ROUTE_POINTS[e.len]} points`}.`);
  if (isKids(s)) kidsCheck(s, seat);
}

export function apply(s: GameState, seat: number, a: Action, _now = Date.now()): Result {
  const err = (error: string): Result => ({ ok: false, error });
  if (!a || typeof a !== 'object') return err('Bad move');
  if (s.phase.k === 'over') return err('The game is over');
  if (!canAct(s, seat)) return err('It is not your turn');
  const p = s.players[seat], M = modeOf(s), map = mapOf(s), ph = s.phase;

  switch (a.t) {
    case 'split': {
      if (ph.k !== 'split') return err('Not now');
      const t = Math.round(Number(a.trains));
      if (!(t >= 10 && t <= 25)) return err('Pick 10 to 25 trains');
      p.trains = t; p.boats = 60 - t; p.split = true;
      log(s, seat, `${p.name} has chosen their pieces.`);
      if (s.players.every(x => x.split)) { log(s, -1, `Pieces revealed: ${s.players.map(x => `${x.name} ${x.trains} trains, ${x.boats} ships`).join('; ')}.`); dealTickets(s); }
      return { ok: true };
    }
    case 'keep': {
      if (ph.k !== 'tickets' || !p.offer) return err('No tickets to choose');
      const idx = [...new Set((Array.isArray(a.idx) ? a.idx : []).map(Number))].filter(i => Number.isInteger(i) && i >= 0 && i < p.offer!.length);
      if (idx.length < p.minKeep) return err(`Keep at least ${p.minKeep}`);
      const kept = idx.map(i => p.offer![i]);
      p.offer.forEach((t, i) => { if (!idx.includes(i) && t.kind !== 'long') s.ticketDeck.unshift(t); });
      p.tickets.push(...kept);
      p.offer = null; p.minKeep = 0;
      log(s, seat, kept.length ? `${p.name} kept ${kept.length} ticket${kept.length === 1 ? '' : 's'}.` : `${p.name} returned all the tickets.`);
      if (ph.setup) {
        if (s.players.every(x => !x.offer)) { s.phase = { k: 'turn', drawn: 0 }; s.cur = 0; log(s, -1, `${s.players[0].name} goes first.`); }
      } else endTurn(s, seat);
      return { ok: true };
    }
    case 'draw': {
      if (ph.k !== 'turn') return err('Not now');
      if (M.kids) {
        if (a.i !== -1) return err('Kids modes draw from the top of the deck');
        let got = 0;
        for (let k = 0; k < 2; k++) { const c = drawCard(s); if (c) { p.hand[c]++; got++; } }
        if (!got) return err('The deck is empty');
        log(s, seat, `${p.name} drew ${got} card${got === 1 ? '' : 's'}.`);
        endTurn(s, seat);
        return { ok: true };
      }
      const ship = a.market === 'ship';
      if (ship && s.rules.mode !== 'anchor') return err('There are no ship cards in this game');
      const i = Math.round(Number(a.i));
      let card: Card | ShipKey | null = null, wholeTurn = false;
      if (i === -1) card = ship ? drawShip(s) : drawCard(s);
      else {
        const row = ship ? s.shipFaceUp : s.faceUp;
        if (!(i >= 0 && i < row.length) || !row[i]) return err('That card is gone');
        if (!ship && row[i] === 'engine') { if (ph.drawn > 0) return err('A face-up Rainbow has to be your only draw'); wholeTurn = true; }
        card = row[i]; row[i] = null;
      }
      if (!card) return err('That deck is empty');
      if (ship) p.ships[card as ShipKey] = (p.ships[card as ShipKey] ?? 0) + 1; else p.hand[card as Card]++;
      refill(s);
      ph.drawn += wholeTurn ? 2 : 1;
      const anyLeft = s.deck.length + s.discard.length + s.faceUp.filter(c => c && c !== 'engine').length + s.shipDeck.length + s.shipDiscard.length + s.shipFaceUp.filter(Boolean).length > 0;
      if (ph.drawn >= 2 || !anyLeft) { log(s, seat, `${p.name} drew ${i === -1 ? 'cards' : 'cards from the row'}.`); endTurn(s, seat); }
      return { ok: true };
    }
    case 'claim': {
      if (ph.k !== 'turn' || ph.drawn > 0) return err('You have already started drawing cards this turn');
      const r = Math.round(Number(a.route)), e = map.routes[r];
      const why = routeBlocked(s, seat, r);
      if (why) return err(why);
      const pay = paymentFor(s.rules, p, e, a.color);
      if (!pay) return err('You do not have the right cards for that route');
      if (kindOf(s.rules, e) === 'tunnel') {
        const flips: Card[] = [];
        for (let k = 0; k < 3; k++) { const c = drawCard(s); if (c) flips.push(c); }
        flips.forEach(c => s.discard.push(c));
        const extra = flips.filter(c => c === 'engine' || c === pay.color).length;
        s.phase = { k: 'tunnel', route: r, color: pay.color, cards: pay.cards, extra, flips };
        log(s, seat, `${p.name} is digging the ${routeName(s, r)} tunnel: ${extra ? `${extra} more card${extra > 1 ? 's' : ''} needed` : 'no extra cost'}.`);
        return { ok: true };
      }
      take(s, p, pay);
      placeRoute(s, seat, r);
      if ((s.phase as Phase).k !== 'over') endTurn(s, seat);
      return { ok: true };
    }
    case 'tunnel': {
      if (ph.k !== 'tunnel') return err('No tunnel in progress');
      if (!a.pay) {
        log(s, seat, `${p.name} took their cards back from the tunnel.`);
        endTurn(s, seat);
        return { ok: true };
      }
      const base: Payment = { cards: ph.cards, ships: {}, color: ph.color };
      // the base cards are still in hand: check the hand can cover base + extra
      const left = { ...p.hand };
      for (const [c, n] of Object.entries(ph.cards) as [Card, number][]) left[c] -= n;
      let extraC = 0, extraE = 0;
      if (ph.color === 'engine') extraE = ph.extra;
      else { extraC = Math.min(left[ph.color], ph.extra); extraE = ph.extra - extraC; }
      if (extraE > left.engine) return err(`You need ${ph.extra} more ${ph.color === 'engine' ? 'Rainbows' : 'matching cards or Rainbows'}`);
      take(s, p, base);
      take(s, p, { cards: { ...(extraC ? { [ph.color]: extraC } : {}), ...(extraE ? { engine: extraE } : {}) }, ships: {}, color: ph.color });
      s.phase = { k: 'turn', drawn: 0 };
      placeRoute(s, seat, ph.route);
      if ((s.phase as Phase).k !== 'over') endTurn(s, seat);
      return { ok: true };
    }
    case 'tickets': {
      if (M.kids) return err('Kids modes swap tickets instead');
      if (ph.k !== 'turn' || ph.drawn > 0) return err('Not now');
      if (!s.ticketDeck.length) return err('No tickets left');
      p.offer = s.ticketDeck.splice(-M.draw.n);
      p.minKeep = s.rules.returnAll ? 0 : Math.min(M.draw.keep, p.offer.length);
      s.phase = { k: 'tickets', setup: false };
      return { ok: true };
    }
    case 'swap': {
      if (!M.kids) return err('Only kids modes swap tickets');
      if (ph.k !== 'turn') return err('Not now');
      const open = p.tickets.filter(t => !t.done);
      if (!open.length || s.ticketDeck.length < open.length) return err('No tickets to swap');
      p.tickets = p.tickets.filter(t => t.done);
      const fresh = s.ticketDeck.splice(-open.length);
      s.ticketDeck.unshift(...open);
      p.tickets.push(...fresh);
      log(s, seat, `${p.name} swapped their tickets.`);
      kidsCheck(s, seat);
      if ((s.phase as Phase).k !== 'over') endTurn(s, seat);
      return { ok: true };
    }
    case 'station': {
      if (s.rules.mode !== 'oldworld' || !s.rules.stations) return err('Stations are not used in this game');
      if (ph.k !== 'turn' || ph.drawn > 0) return err('Not now');
      const c = Math.round(Number(a.city));
      if (!map.cities[c]) return err('No such city');
      if (s.stationAt[c] !== undefined) return err('That city already has a station');
      if (p.stations <= 0) return err('You have no stations left');
      const pay = payColor(p, a.color, stationCost(s, p));
      if (!pay) return err(`A station costs ${stationCost(s, p)} cards of one colour`);
      take(s, p, pay);
      p.stations--; s.stationAt[c] = seat;
      log(s, seat, `${p.name} built a station in ${cityName(s, c)}.`);
      endTurn(s, seat);
      return { ok: true };
    }
    case 'harbor': {
      if (ph.k !== 'turn' || ph.drawn > 0) return err('Not now');
      const c = Math.round(Number(a.city));
      const why = canHarbor(s, seat, c);
      if (why) return err(why);
      if (!cardColors(s.rules).includes(a.color)) return err('Pick a colour');
      const pay = harborPayment(p, a.color);
      if (!pay) return err('A harbor costs 2 train cards and 2 ship cards of one colour');
      take(s, p, pay);
      p.harbors--; s.harborAt[c] = seat;
      log(s, seat, `${p.name} built a harbor in ${cityName(s, c)}.`);
      endTurn(s, seat);
      return { ok: true };
    }
    case 'exchange': {
      if (s.rules.mode !== 'anchor') return err('Only Iron & Anchor swaps pieces');
      if (ph.k !== 'turn' || ph.drawn > 0) return err('Not now');
      const n = Math.round(Number(a.toShips));
      if (!n) return err('Swap at least one piece');
      if (n > 0 ? p.trains < n || p.boats + n > 50 : p.boats < -n || p.trains - n > 25) return err('You cannot swap that many');
      p.trains -= n; p.boats += n; p.points -= Math.abs(n);
      log(s, seat, `${p.name} swapped ${Math.abs(n)} ${n > 0 ? 'trains for ships' : 'ships for trains'} (−${Math.abs(n)} points).`);
      endTurn(s, seat);
      return { ok: true };
    }
    case 'pass': {
      if (ph.k !== 'turn' || canDoAnything(s, seat)) return err('You still have a move');
      endTurn(s, seat);
      return { ok: true };
    }
  }
  return err('Unknown move');
}

/* ------------------------------------------------------------------ scoring */

/** For a seat's network, which of its tickets are complete (with optional extra borrowed routes). */
export function ticketStatus(s: GameState, seat: number, extra: number[] = []) {
  const map = mapOf(s), p = s.players[seat];
  const mine = s.claimed.map((o, i) => (o === seat ? i : -1)).filter(i => i >= 0).concat(extra);
  const { linked } = components(map, mine);
  return p.tickets.map(t => {
    const ok = t.c.every(c => linked(t.c[0], c));
    let inOrder: boolean | undefined;
    if (t.kind === 'tour' && ok) {
      inOrder = true;
      for (let k = 0; k + 1 < t.c.length; k++) {
        // the leg must connect without passing through any other city on the tour
        const others = new Set(t.c.filter((_, j) => j !== k && j !== k + 1));
        const leg = components(map, mine.filter(r => { const e = map.routes[r]; return !others.has(e.a) && !others.has(e.b); }));
        if (!leg.linked(t.c[k], t.c[k + 1])) { inOrder = false; break; }
      }
    }
    return { ...t, ok: t.kind === 'reg' || t.kind === 'long' || t.kind === 'tour' ? ok : ok, inOrder };
  });
}

function ticketScore(ts: ReturnType<typeof ticketStatus>) {
  let won = 0, lost = 0;
  for (const t of ts) {
    if (t.kind === 'tour') { if (t.ok) won += t.inOrder ? t.pts : t.low ?? 0; else lost += t.low ?? 0; }
    else if (t.ok) won += t.pts; else lost += t.pts;
  }
  return { won, lost };
}

/** Best choice of one rival route per station (each station borrows a route out of its city). */
function bestBorrow(s: GameState, seat: number): number[] {
  const map = mapOf(s);
  const opts = Object.entries(s.stationAt).filter(([, o]) => o === seat).map(([c]) => {
    const city = Number(c);
    return map.routes.map((e, i) => (s.claimed[i] !== null && s.claimed[i] !== seat && (e.a === city || e.b === city) ? i : -1)).filter(i => i >= 0);
  });
  let best: number[] = [], bestV = -Infinity;
  const go = (k: number, chosen: number[]) => {
    if (k === opts.length) { const { won, lost } = ticketScore(ticketStatus(s, seat, chosen)); if (won - lost > bestV) { bestV = won - lost; best = chosen.slice(); } return; }
    if (!opts[k].length) return go(k + 1, chosen);
    for (const r of opts[k]) go(k + 1, [...chosen, r]);
  };
  go(0, []);
  return best;
}

export function finish(s: GameState, reason: string, now = Date.now()) {
  if (s.phase.k === 'over') return;
  const map = mapOf(s), kids = isKids(s);
  s.phase = { k: 'over', reason };
  s.endedAt = now;
  const rows = s.players.map((p, seat) => {
    const borrow = s.rules.mode === 'oldworld' ? bestBorrow(s, seat) : [];
    const ts = ticketStatus(s, seat, borrow);
    const { won, lost } = ticketScore(ts);
    const mine = s.claimed.map((o, i) => (o === seat ? i : -1)).filter(i => i >= 0);
    let harbors = 0;
    if (s.rules.mode === 'anchor') {
      for (const [c, o] of Object.entries(s.harborAt)) if (o === seat) {
        const n = ts.filter(t => t.ok && t.c.includes(Number(c))).length;
        harbors += n >= 3 ? 40 : n === 2 ? 30 : n === 1 ? 20 : 0;
      }
      harbors -= p.harbors * 4;
    }
    const stations = s.rules.mode === 'oldworld' ? p.stations * 4 : 0;
    return { seat, ts, won, lost, harbors, stations, line: longestLine(map, mine.filter(r => kindOf(s.rules, map.routes[r]) !== 'ship')) };
  });
  const maxLine = Math.max(...rows.map(r => r.line));
  s.final = rows.map(r => {
    const p = s.players[r.seat];
    const longest = s.rules.longest && maxLine > 0 && r.line === maxLine ? 10 : 0;
    const total = kids ? p.done : p.points + r.won - r.lost + longest + r.stations + r.harbors;
    return {
      seat: r.seat, place: 0, total, routes: p.points, ticketsWon: r.won, ticketsLost: r.lost, longest, bonus: 0, stations: r.stations, harbors: r.harbors, exchange: 0,
      done: p.done, completed: kids ? p.done : r.ts.filter(t => t.ok).length, lineLength: r.line, tickets: r.ts,
    };
  });
  for (const f of s.final) f.place = 1 + s.final.filter(o => o.total > f.total || (o.total === f.total && o.completed > f.completed)).length;
  const win = s.final.filter(f => f.place === 1).map(f => s.players[f.seat].name);
  log(s, -1, `Game over: ${reason}. ${win.join(' and ')} win${win.length === 1 ? 's' : ''}!`);
}

/** The places at the end, for results. */
export const places = (s: GameState) => s.final?.map(f => ({ seat: f.seat, place: f.place, total: f.total })) ?? [];
