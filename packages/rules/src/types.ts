/** Cargo colours on train cards and routes. `any` is only used on routes (grey: pay with any one colour). */
export const COLORS = ['coal', 'timber', 'grain', 'steel', 'citrus', 'cattle', 'mail', 'produce'] as const;
export type Color = (typeof COLORS)[number];
export type Card = Color | 'engine';
export type RouteColor = Color | 'any';
export type RouteKind = 'train' | 'tunnel' | 'ferry' | 'ship' | 'pair';

export interface City { name: string; x: number; y: number; tag: string; state?: string }
export interface Route {
  a: number; b: number; len: number; color: RouteColor; kind: RouteKind;
  /** Ferry: how many spaces must be paid with Rainbows. */
  locos: number;
  double: boolean;
  /** The other half of a double route, or -1. */
  twin: number;
}
export interface TicketDef { c: number[]; pts: number; low?: number }
export interface MapData {
  id: MapId; name: string; W: number; H: number;
  cities: City[]; routes: Route[];
  tickets: TicketDef[]; long: TicketDef[]; tours: TicketDef[];
}
export type MapId = 'usa' | 'europe' | 'world' | 'little' | 'haunted';
export type ModeId = 'classic' | 'oldworld' | 'anchor' | 'junior' | 'haunted';
export type BotLevel = 0 | 1 | 2 | 3;
