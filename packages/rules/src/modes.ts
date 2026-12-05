import { MAPS } from './maps/index.js';
import type { BotLevel, MapId, ModeId } from './types.js';

/** Everything the host can set for a table. Only the keys in RULE_KEYS decide whether a table is ranked. */
export interface Rules {
  mode: ModeId;
  map: MapId;
  /** Train pieces each player starts with. In Iron & Anchor this is the total of trains plus ships. */
  trains: number;
  /** Old World stations per player (0 turns stations off). */
  stations: number;
  /** Iron & Anchor harbors per player. */
  harbors: number;
  /** 10-point bonus for the longest continuous line. */
  longest: boolean;
  /** 'auto': with 2 or 3 players only one half of a double route can be used. 'always': both halves open. */
  doubles: 'auto' | 'always';
  /** Iron & Anchor: everyone plays the beginner split (20 trains, 40 ships) instead of choosing. */
  fixedSplit: boolean;
  /** Kids modes: highlight routes that help your tickets. Client-side help only. */
  helper: boolean;
  /** House rule: when drawing tickets during the game you may return all of them (the standard rule keeps at least 1). */
  returnAll: boolean;
}

export interface TableSettings extends Rules { name: string; players: number; ranked: boolean }

export const RULE_KEYS = ['mode', 'map', 'trains', 'stations', 'harbors', 'longest', 'doubles', 'fixedSplit', 'helper', 'returnAll'] as const satisfies readonly (keyof Rules)[];

export interface ModeDef {
  id: ModeId;
  label: string;
  blurb: string;
  ages: string;
  minutes: string;
  maps: MapId[];
  maxPlayers: number;
  kids: boolean;
  /** Tickets dealt at the start and how many you must keep. */
  deal: { n: number; keep: number; long: number };
  /** Tickets drawn during the game and how many you must keep. */
  draw: { n: number; keep: number };
  /** Kids: tickets held at once, and finished tickets needed to win. */
  hold: number;
  goal: number;
  defaults: Rules;
}

const base: Omit<Rules, 'mode' | 'map'> = { trains: 45, stations: 0, harbors: 0, longest: true, doubles: 'auto', fixedSplit: false, helper: false, returnAll: false };

export const MODES: Record<ModeId, ModeDef> = {
  classic: {
    id: 'classic', label: 'Classic', blurb: 'Claim routes, finish tickets, longest line bonus.', ages: '8+', minutes: '45–60', maps: ['usa', 'europe'], maxPlayers: 5, kids: false,
    deal: { n: 3, keep: 2, long: 0 }, draw: { n: 3, keep: 1 }, hold: 0, goal: 0,
    defaults: { ...base, mode: 'classic', map: 'usa' },
  },
  oldworld: {
    id: 'oldworld', label: 'Old World', blurb: 'Tunnels, ferries and stations across Europe.', ages: '8+', minutes: '45–75', maps: ['europe', 'usa'], maxPlayers: 5, kids: false,
    deal: { n: 3, keep: 2, long: 1 }, draw: { n: 3, keep: 1 }, hold: 0, goal: 0,
    defaults: { ...base, mode: 'oldworld', map: 'europe', stations: 3 },
  },
  anchor: {
    id: 'anchor', label: 'Iron & Anchor', blurb: 'Trains and ships, harbors and tour tickets around the world.', ages: '10+', minutes: '90–120', maps: ['world'], maxPlayers: 5, kids: false,
    deal: { n: 5, keep: 3, long: 0 }, draw: { n: 4, keep: 1 }, hold: 0, goal: 0,
    defaults: { ...base, mode: 'anchor', map: 'world', trains: 60, harbors: 3, longest: false, fixedSplit: false },
  },
  junior: {
    id: 'junior', label: 'Junior Express', blurb: 'Kids race on a little USA: first to 6 tickets wins.', ages: '6+', minutes: '15–30', maps: ['little'], maxPlayers: 4, kids: true,
    deal: { n: 2, keep: 2, long: 0 }, draw: { n: 0, keep: 0 }, hold: 2, goal: 6,
    defaults: { ...base, mode: 'junior', map: 'little', trains: 20, longest: false, doubles: 'always', helper: true },
  },
  haunted: {
    id: 'haunted', label: 'Haunted Hollow', blurb: 'Spooky kids race through a haunted town.', ages: '6+', minutes: '15–30', maps: ['haunted'], maxPlayers: 4, kids: true,
    deal: { n: 2, keep: 2, long: 0 }, draw: { n: 0, keep: 0 }, hold: 2, goal: 6,
    defaults: { ...base, mode: 'haunted', map: 'haunted', trains: 20, longest: false, doubles: 'always', helper: true },
  },
};

export type LadderId = ModeId;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 5;
export const BOT_LEVELS = ['Easy', 'Normal', 'Hard', 'Expert'] as const;
export const BOT_BLURB: Record<BotLevel, string> = { 0: 'Easy: plays at random', 1: 'Normal: follows its tickets', 2: 'Hard: plans ahead and builds smart', 3: 'Expert: blocks and reads the table' };

/** Ranked presets: one per mode, on the mode's home map with default options. Each has its own ladder. */
export const PRESETS: Record<LadderId, { label: string; desc: string; rules: Rules }> = Object.fromEntries(
  Object.values(MODES).map(m => [m.id, { label: m.label, desc: m.blurb, rules: m.defaults }]),
) as any;

/** Route length to points (lengths 7 and 8 only appear on the bigger maps). */
export const ROUTE_POINTS: Record<number, number> = { 1: 1, 2: 2, 3: 4, 4: 7, 5: 10, 6: 15, 7: 18, 8: 21 };

const clamp = (v: unknown, lo: number, hi: number, d: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d;
};
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);

/** Turn untrusted input (from a host's browser) into valid rules. Unknown keys are dropped. */
export function sanitizeRules(input: any): Rules {
  const i = input ?? {};
  const mode: ModeId = i.mode in MODES ? i.mode : 'classic';
  const M = MODES[mode], d = M.defaults;
  const map: MapId = M.maps.includes(i.map) ? i.map : d.map;
  const trains = mode === 'anchor' ? 60 : M.kids ? clamp(i.trains, 15, 25, d.trains) : clamp(i.trains, 30, 55, d.trains);
  return {
    mode, map, trains,
    stations: mode === 'oldworld' ? clamp(i.stations, 0, 3, d.stations) : 0,
    harbors: mode === 'anchor' ? clamp(i.harbors, 0, 3, d.harbors) : 0,
    longest: mode === 'anchor' || M.kids ? false : bool(i.longest, d.longest),
    doubles: i.doubles === 'always' ? 'always' : i.doubles === 'auto' ? 'auto' : d.doubles,
    fixedSplit: mode === 'anchor' ? bool(i.fixedSplit, d.fixedSplit) : false,
    helper: M.kids ? bool(i.helper, d.helper) : false,
    returnAll: M.kids ? false : bool(i.returnAll, d.returnAll),
  };
}

export function sanitizeTable(input: any): TableSettings {
  const rules = sanitizeRules(input);
  const name = String(input?.name ?? 'My table').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 40) || 'My table';
  return { ...rules, name, players: clamp(input?.players, MIN_PLAYERS, MODES[rules.mode].maxPlayers, Math.min(4, MODES[rules.mode].maxPlayers)), ranked: input?.ranked !== false };
}

const rulesKey = (r: Rules) => JSON.stringify(RULE_KEYS.map(k => r[k]));

/** A table is ranked only when its rules exactly match its mode's preset. Returns that ladder. */
export function ladderFor(r: Rules): LadderId | null {
  return r.mode in PRESETS && rulesKey(PRESETS[r.mode].rules) === rulesKey(r) ? r.mode : null;
}

/** Plain-language summary of the rules, shown before joining a table. */
export function rulesSummary(r: Rules): string[] {
  const M = MODES[r.mode], map = MAPS[r.map];
  const out: string[] = [`${M.label} on the ${map.name} map (${map.cities.length} cities, ${map.routes.length} routes).`];
  if (M.kids) {
    out.push(`Race to finish ${M.goal} tickets. You hold ${M.hold} at a time and draw a new one when you finish one.`);
    out.push('Each turn: draw 2 cards from the top, claim one route, or swap both tickets.');
    out.push(r.mode === 'junior' ? 'First link from a West Coast city to an East Coast city earns a bonus ticket.' : 'First link from a forest place to the seaside earns a bonus ticket. Town Square to Gloom Manor or the Old Graveyard gives 2 extra cards.');
    out.push(`${r.trains} trains each. If someone places their last train, most finished tickets wins.`);
  } else {
    out.push(`Start with ${M.deal.long ? '1 long ticket and ' : ''}${M.deal.n} tickets and keep at least ${M.deal.keep}. Drawing tickets later shows ${M.draw.n}, ${r.returnAll ? 'and you may keep any or none' : `keep at least ${M.draw.keep}`}.`);
    if (r.mode === 'anchor') {
      out.push(r.fixedSplit ? 'Everyone plays 20 trains and 40 ships.' : 'Everyone secretly splits 60 pieces between trains (10–25) and ships, then reveals.');
      out.push('Train routes need train cards, ship routes need ship cards (a double ship covers 2 spaces). Twin-track routes take 2 matching cards per space.');
      if (r.harbors) out.push(`${r.harbors} harbors each, built in ports for 2 train and 2 ship cards of one colour. They score 20, 30 or 40 for finished tickets touching them. Unbuilt harbors lose 4 each.`);
      out.push('Tour tickets score more if you reach the cities in order. The end comes when someone has 6 or fewer pieces: everyone gets 2 more turns.');
    } else {
      out.push(`${r.trains} trains each. When someone is down to 2 or fewer, everyone gets one more turn.`);
      if (r.mode === 'oldworld') {
        out.push('Tunnels flip 3 cards and can cost more. Ferries need Rainbows on their marked spaces.');
        if (r.stations) out.push(`${r.stations} stations each: cost 1, 2, then 3 cards. Each borrows one rival route out of its city for your tickets. Unbuilt stations score 4 each.`);
      }
      if (r.longest) out.push('Longest continuous line scores 10 bonus points.');
    }
  }
  out.push(r.doubles === 'auto' ? 'Double routes: with 2 or 3 players only one half can be used.' : 'Both halves of double routes are always open.');
  return out;
}
