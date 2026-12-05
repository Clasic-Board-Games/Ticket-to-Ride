import type { Card } from './types.js';
import { actor, canAct, handSize, shipSize, ticketStatus, type FinalSeat, type GameState, type LogLine, type Phase, type ShipKey, type Ticket } from './engine.js';
import type { LadderId, Rules } from './modes.js';

export interface SeatView {
  id: string;
  name: string;
  bot: boolean;
  level: number;
  handCount: number;
  shipCount: number;
  ticketCount: number;
  trains: number;
  boats: number;
  stations: number;
  harbors: number;
  /** Route points so far (everyone can count these on the board). */
  points: number;
  /** Kids: finished tickets. */
  done: number;
  /** Still choosing tickets or pieces in a simultaneous phase. */
  choosing: boolean;
}

export interface YourView {
  seat: number;
  hand: Record<Card, number>;
  ships: Partial<Record<ShipKey, number>>;
  tickets: (Ticket & { ok: boolean; inOrder?: boolean })[];
  offer: Ticket[] | null;
  minKeep: number;
  canAct: boolean;
}

export interface GameView {
  rules: Rules;
  ladder: LadderId | null;
  players: SeatView[];
  you: YourView | null;
  faceUp: (Card | null)[];
  shipFaceUp: (ShipKey | null)[];
  deck: number;
  shipDeck: number;
  ticketDeck: number;
  claimed: (number | null)[];
  stationAt: Record<number, number>;
  harborAt: Record<number, number>;
  cur: number;
  actor: number;
  phase: Phase;
  round: number;
  finalTurns: number | null;
  lastRoute: number | null;
  log: LogLine[];
  final: FinalSeat[] | null;
}

/** What one seat (or a spectator, seat null) is allowed to see. Hands, tickets and offers stay private. */
export function viewFor(s: GameState, seat: number | null): GameView {
  const me = seat !== null ? s.players[seat] : null;
  return {
    rules: s.rules,
    ladder: s.ladder,
    players: s.players.map(p => ({
      id: p.id, name: p.name, bot: p.bot, level: p.level, handCount: handSize(p), shipCount: shipSize(p), ticketCount: p.tickets.length,
      trains: s.phase.k === 'split' && p !== me ? 0 : p.trains, boats: s.phase.k === 'split' && p !== me ? 0 : p.boats,
      stations: p.stations, harbors: p.harbors, points: p.points, done: p.done,
      choosing: (s.phase.k === 'split' && !p.split) || (s.phase.k === 'tickets' && !!p.offer),
    })),
    you: me && seat !== null ? {
      seat, hand: { ...me.hand }, ships: { ...me.ships }, tickets: ticketStatus(s, seat), offer: me.offer, minKeep: me.minKeep, canAct: canAct(s, seat),
    } : null,
    faceUp: s.faceUp.slice(),
    shipFaceUp: s.shipFaceUp.slice(),
    deck: s.deck.length + s.discard.length,
    shipDeck: s.shipDeck.length + s.shipDiscard.length,
    ticketDeck: s.ticketDeck.length,
    claimed: s.claimed.slice(),
    stationAt: { ...s.stationAt },
    harborAt: { ...s.harborAt },
    cur: s.cur,
    actor: actor(s),
    phase: s.phase,
    round: s.round,
    finalTurns: s.finalTurns,
    lastRoute: s.lastRoute,
    log: s.log.slice(-60),
    final: s.final,
  };
}
