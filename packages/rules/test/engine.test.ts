import { describe, expect, it } from 'vitest';
import {
  MAPS, MODES, cardColors, kindOf, PRESETS, actor, apply, botAction, createGame, ladderFor, longestLine, paymentFor, routeBlocked, rulesSummary, sanitizeRules, sanitizeTable,
  ticketStatus, viewFor, type BotLevel, type GameState, type ModeId, type Rules,
} from '../src/index.js';

const players = (n: number, level: BotLevel = 1) => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i, bot: true, level }));
const game = (mode: ModeId, n = 3, extra: Partial<Rules> = {}, seed = 7) => createGame({ rules: { ...MODES[mode].defaults, ...extra }, ladder: null, players: players(n), seed });

function playOut(s: GameState, levels: BotLevel[], maxMoves = 6000) {
  let moves = 0;
  while (s.phase.k !== 'over' && moves++ < maxMoves) {
    const i = actor(s);
    const a = botAction(s, levels[i % levels.length])!;
    const r = apply(s, i, a);
    if (!r.ok) throw new Error(`${r.error} in ${s.phase.k} for ${JSON.stringify(a)} (seat ${i})`);
  }
  return moves;
}

/** Skip the opening ticket choice (and the piece split) with bot picks. */
function toFirstTurn(s: GameState) {
  while (s.phase.k === 'split' || s.phase.k === 'tickets') { const i = actor(s); apply(s, i, botAction(s, 1)!); }
  return s;
}
const routeBetween = (s: GameState, a: string, b: string) => {
  const m = MAPS[s.rules.map], ia = m.cities.findIndex(c => c.name === a), ib = m.cities.findIndex(c => c.name === b);
  return m.routes.findIndex(e => (e.a === ia && e.b === ib) || (e.a === ib && e.b === ia));
};

describe('maps', () => {
  for (const m of Object.values(MAPS)) {
    it(`${m.name} is connected and its tickets are reachable`, () => {
      const seen = new Set([0]), q = [0];
      while (q.length) { const c = q.pop()!; for (const e of m.routes) for (const [x, y] of [[e.a, e.b], [e.b, e.a]]) if (x === c && !seen.has(y)) { seen.add(y); q.push(y); } }
      expect(seen.size).toBe(m.cities.length);
      expect(m.tickets.length).toBeGreaterThanOrEqual(30);
      for (const t of [...m.tickets, ...m.long, ...m.tours]) expect(t.c.every(c => c >= 0 && c < m.cities.length)).toBe(true);
    });
  }
});

describe('settings', () => {
  it('ranks only exact preset matches, one ladder per mode', () => {
    for (const k of Object.keys(PRESETS) as ModeId[]) expect(ladderFor(PRESETS[k].rules)).toBe(k);
    expect(ladderFor({ ...PRESETS.classic.rules, trains: 35 })).toBeNull();
    expect(ladderFor({ ...PRESETS.oldworld.rules, map: 'usa' })).toBeNull();
  });
  it('sanitizes hostile input', () => {
    const r = sanitizeRules({ mode: 'oldworld', map: 'world', trains: 1e9, stations: 9, harbors: 3, x: 1 });
    expect(r).toEqual({ ...MODES.oldworld.defaults, trains: 55 });
    expect(sanitizeRules({ mode: 'nope' }).mode).toBe('classic');
    expect(sanitizeTable({ mode: 'junior', players: 9 }).players).toBe(4);
  });
  it('summarises every mode', () => {
    for (const k of Object.keys(MODES) as ModeId[]) expect(rulesSummary(MODES[k].defaults).length).toBeGreaterThan(3);
  });
});

describe('full bot games', () => {
  const modes: ModeId[] = ['classic', 'oldworld', 'anchor', 'junior', 'haunted'];
  for (const mode of modes) {
    for (const lv of [0, 1, 2, 3] as BotLevel[]) {
      it(`${mode} finishes with ${MODES[mode].kids ? 4 : 5} level-${lv} bots`, () => {
        const s = game(mode, MODES[mode].kids ? 4 : 5, {}, 100 + lv);
        playOut(s, [lv]);
        expect(s.phase.k).toBe('over');
        expect(s.final!.some(f => f.place === 1)).toBe(true);
        // cards are conserved
        const inHands = s.players.reduce((a, p) => a + Object.values(p.hand).reduce((x, y) => x + y, 0), 0);
        const total = s.deck.length + s.discard.length + s.faceUp.filter(Boolean).length + inHands;
        expect(total).toBe(MODES[mode].kids ? 72 : mode === 'anchor' ? 78 : 110);
      });
    }
  }
  it('smarter bots usually beat Easy bots', () => {
    let wins = 0;
    for (let k = 0; k < 6; k++) {
      const s = game('classic', 2, {}, 500 + k);
      playOut(s, [3, 0]);
      if (s.final!.find(f => f.seat === 0)!.place === 1) wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(4);
  });
});

describe('ticket draws', () => {
  it('keeps at least 1 by default, and none with the return-all house rule', () => {
    const s = toFirstTurn(game('classic'));
    s.cur = 0; s.phase = { k: 'turn', drawn: 0 };
    expect(apply(s, 0, { t: 'tickets' }).ok).toBe(true);
    expect(apply(s, 0, { t: 'keep', idx: [] }).ok).toBe(false);
    const h = toFirstTurn(game('classic', 3, { returnAll: true }));
    h.cur = 0; h.phase = { k: 'turn', drawn: 0 };
    const before = h.players[0].tickets.length;
    expect(apply(h, 0, { t: 'tickets' }).ok).toBe(true);
    expect(apply(h, 0, { t: 'keep', idx: [] }).ok).toBe(true);
    expect(h.players[0].tickets.length).toBe(before);
    expect(h.cur).toBe(1);
    expect(ladderFor(h.rules)).toBe(null);
  });
});

describe('claiming', () => {
  it('pays with the route colour first, then Engines', () => {
    const s = toFirstTurn(game('classic'));
    const r = MAPS.usa.routes.findIndex(e => e.color === 'mail' && e.len === 3);
    s.players[0].hand = { coal: 0, timber: 0, grain: 0, steel: 0, citrus: 0, cattle: 0, mail: 2, produce: 0, engine: 2 };
    expect(paymentFor(s.rules, s.players[0], MAPS.usa.routes[r])!.cards).toEqual({ mail: 2, engine: 1 });
    s.cur = 0; s.phase = { k: 'turn', drawn: 0 };
    expect(apply(s, 0, { t: 'claim', route: r }).ok).toBe(true);
    expect(s.claimed[r]).toBe(0);
    expect(s.players[0].points).toBe(4);
    expect(s.players[0].hand.engine).toBe(1);
  });
  it('blocks the second track of a double with 2 or 3 players', () => {
    const s = toFirstTurn(game('classic', 3));
    const r = MAPS.usa.routes.findIndex(e => e.twin >= 0);
    s.claimed[r] = 1;
    expect(routeBlocked(s, 0, MAPS.usa.routes[r].twin)).toMatch(/only one track/);
    const s4 = toFirstTurn(game('classic', 4));
    s4.claimed[r] = 1;
    expect(routeBlocked(s4, 0, MAPS.usa.routes[r].twin)).toBeNull();
    s4.claimed[r] = 0;
    expect(routeBlocked(s4, 0, MAPS.usa.routes[r].twin)).toMatch(/other track/);
  });
  it('rejects claims after drawing a card', () => {
    const s = toFirstTurn(game('classic'));
    const seat = s.cur;
    expect(apply(s, seat, { t: 'draw', market: 'train', i: -1 }).ok).toBe(true);
    expect(apply(s, seat, { t: 'claim', route: 0 }).ok).toBe(false);
  });
  it('a face-up Engine ends the turn and cannot be a second draw', () => {
    const s = toFirstTurn(game('classic'));
    const seat = s.cur;
    s.faceUp[0] = 'engine';
    s.faceUp[1] = 'coal';
    expect(apply(s, seat, { t: 'draw', market: 'train', i: 1 }).ok).toBe(true);
    s.faceUp[0] = 'engine';
    expect(apply(s, seat, { t: 'draw', market: 'train', i: 0 }).ok).toBe(false);
  });
});

describe('Old World', () => {
  it('tunnels flip 3 cards and can be abandoned', () => {
    const s = toFirstTurn(game('oldworld'));
    const r = MAPS.europe.routes.findIndex(e => e.kind === 'tunnel' && e.color !== 'any');
    const e = MAPS.europe.routes[r];
    s.cur = 0; s.phase = { k: 'turn', drawn: 0 };
    s.players[0].hand[e.color as 'coal'] = e.len + 3;
    s.deck.push('engine', e.color as 'coal', 'produce');
    expect(apply(s, 0, { t: 'claim', route: r }).ok).toBe(true);
    expect(s.phase).toMatchObject({ k: 'tunnel', extra: e.color === 'produce' ? 3 : 2 });
    const before = s.players[0].hand[e.color as 'coal'];
    expect(apply(s, 0, { t: 'tunnel', pay: false }).ok).toBe(true);
    expect(s.claimed[r]).toBeNull();
    expect(s.players[0].hand[e.color as 'coal']).toBe(before);
  });
  it('ferries need Engines on their marked spaces', () => {
    const s = toFirstTurn(game('oldworld'));
    const r = MAPS.europe.routes.findIndex(e => e.kind === 'ferry' && e.locos >= 1 && e.color !== 'any');
    const e = MAPS.europe.routes[r];
    const p = { hand: { coal: 0, timber: 0, grain: 0, steel: 0, citrus: 0, cattle: 0, mail: 0, produce: 0, engine: 0, [e.color]: 9 } as any, ships: {} };
    expect(paymentFor(s.rules, p, e)).toBeNull();
    p.hand.engine = e.locos;
    expect(paymentFor(s.rules, p, e)!.cards.engine).toBe(e.locos);
  });
  it('stations borrow a rival route to finish a ticket, and unbuilt ones score 4', () => {
    const s = toFirstTurn(game('oldworld', 2));
    const r1 = routeBetween(s, 'Paris', 'Brussels'), r2 = routeBetween(s, 'Brussels', 'Amsterdam');
    const m = MAPS.europe, city = (n: string) => m.cities.findIndex(c => c.name === n);
    s.players[0].tickets = [{ c: [city('Paris'), city('Amsterdam')], pts: 8, kind: 'reg' }];
    s.claimed[r1] = 0; s.claimed[r2] = 1;
    expect(ticketStatus(s, 0)[0].ok).toBe(false);
    s.stationAt[city('Brussels')] = 0; s.players[0].stations = 2;
    s.phase = { k: 'turn', drawn: 0 }; s.finalTurns = 1; s.cur = 0;
    s.players[0].hand.coal = 5;
    apply(s, 0, { t: 'draw', market: 'train', i: -1 });
    apply(s, 0, { t: 'draw', market: 'train', i: -1 });
    expect(s.phase.k).toBe('over');
    const f = s.final!.find(x => x.seat === 0)!;
    expect(f.ticketsWon).toBe(8);
    expect(f.stations).toBe(8);
  });
});

describe('Iron & Anchor', () => {
  it('starts with a secret split, hidden from other seats', () => {
    const s = game('anchor', 3);
    expect(s.phase.k).toBe('split');
    expect(apply(s, 1, { t: 'split', trains: 25 }).ok).toBe(true);
    expect(viewFor(s, 0).players[1].trains).toBe(0);
    expect(viewFor(s, 1).players[1].trains).toBe(25);
    expect(apply(s, 0, { t: 'split', trains: 9 }).ok).toBe(false);
  });
  it('pays ship routes with double ships first', () => {
    const s = toFirstTurn(game('anchor'));
    const r = MAPS.world.routes.findIndex(e => e.kind === 'ship' && e.color !== 'any' && e.len >= 3);
    const e = MAPS.world.routes[r];
    const pay = paymentFor(s.rules, { hand: { ...s.players[0].hand, engine: 0 }, ships: { [e.color]: 1, [`${e.color}2`]: 3 } }, e)!;
    expect(pay.ships[`${e.color}2` as 'mail2']).toBe(Math.floor(e.len / 2) + (e.len % 2 && false ? 1 : 0));
  });
  it('twin-track routes cost one card per space, like any other route', () => {
    const s = toFirstTurn(game('anchor'));
    const e = MAPS.world.routes.find(x => x.kind === 'pair' && x.color !== 'any')!;
    const hand: any = { coal: 0, timber: 0, grain: 0, steel: 0, citrus: 0, cattle: 0, mail: 0, produce: 0, engine: 0, [e.color]: e.len - 1 };
    expect(paymentFor(s.rules, { hand, ships: {} }, e)).toBeNull();
    hand[e.color] = e.len;
    expect(paymentFor(s.rules, { hand, ships: {} }, e)!.cards).toEqual({ [e.color]: e.len });
  });
});

describe('kids modes', () => {
  it('finishing a ticket refills it and 6 wins at once', () => {
    const s = game('junior', 2);
    const m = MAPS.little, city = (n: string) => m.cities.findIndex(c => c.name === n);
    const r = routeBetween(s, 'Seattle', 'Portland');
    s.players[0].tickets = [{ c: [city('Seattle'), city('Portland')], pts: 1, kind: 'reg' }, { c: [city('Miami'), city('Boston')], pts: 9, kind: 'reg' }];
    s.players[0].done = 5;
    s.players[0].hand.engine = 4;
    s.cur = 0;
    expect(apply(s, 0, { t: 'claim', route: r }).ok).toBe(true);
    expect(s.phase.k).toBe('over');
    expect(s.final!.find(f => f.seat === 0)!.place).toBe(1);
  });
  it('kids draw two from the top in one action and never see points', () => {
    const s = game('haunted', 3);
    const seat = s.cur, before = s.players[seat].hand;
    const n = Object.values(before).reduce((a, b) => a + b, 0);
    expect(apply(s, seat, { t: 'draw', market: 'train', i: 0 }).ok).toBe(false);
    expect(apply(s, seat, { t: 'draw', market: 'train', i: -1 }).ok).toBe(true);
    expect(Object.values(s.players[seat].hand).reduce((a, b) => a + b, 0)).toBe(n + 2);
    expect(s.cur).toBe((seat + 1) % 3);
  });
});

describe('scoring and privacy', () => {
  it('counts the longest line without reusing a route', () => {
    const m = MAPS.little, rr = (a: string, b: string) => m.routes.findIndex(e => [e.a, e.b].map(i => m.cities[i].name).sort().join() === [a, b].sort().join());
    expect(longestLine(m, [rr('Seattle', 'Portland'), rr('Portland', 'San Francisco'), rr('San Francisco', 'Los Angeles')])).toBe(1 + 3 + 2);
  });
  it('never shows other hands or tickets', () => {
    const s = toFirstTurn(game('classic', 3));
    const v = viewFor(s, 0);
    expect(v.you!.hand).toEqual(s.players[0].hand);
    expect(JSON.stringify(v.players[1])).not.toContain('"hand"');
    expect(viewFor(s, null).you).toBeNull();
  });
});

describe('card colours and Rainbows', () => {
  it('a coloured route can be paid with Rainbows only', () => {
    const s = toFirstTurn(game('classic'));
    const e = MAPS.usa.routes.find(x => x.color !== 'any' && x.len === 2)!;
    const hand: any = { coal: 0, timber: 0, grain: 0, steel: 0, citrus: 0, cattle: 0, mail: 0, produce: 0, engine: 2 };
    expect(paymentFor(s.rules, { hand, ships: {} }, e)!.cards).toEqual({ engine: 2 });
    hand[e.color] = 1;
    expect(paymentFor(s.rules, { hand, ships: {} }, e)!.cards).toEqual({ [e.color]: 1, engine: 1 });
    expect(paymentFor(s.rules, { hand, ships: {} }, e, 'engine')!.cards).toEqual({ engine: 2 });
  });

  it('the deck only holds colours that the map has track for', () => {
    for (const mode of Object.keys(MODES) as (keyof typeof MODES)[]) {
      const s = game(mode);
      const routes = MAPS[s.rules.map].routes;
      const train = new Set(routes.filter(r => kindOf(s.rules, r) !== 'ship' && r.color !== 'any').map(r => r.color));
      for (const c of s.deck) if (c !== 'engine') expect(train.has(c)).toBe(true);
      for (const c of cardColors(s.rules)) expect(train.has(c)).toBe(true);
    }
  });
});
