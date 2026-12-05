import type { MapData } from './types.js';

/** Union-find over cities, built from a list of route indexes. */
export function components(map: MapData, routes: Iterable<number>) {
  const par = map.cities.map((_, i) => i);
  const f = (x: number): number => (par[x] === x ? x : (par[x] = f(par[x])));
  for (const r of routes) { const e = map.routes[r]; par[f(e.a)] = f(e.b); }
  return { find: f, linked: (a: number, b: number) => f(a) === f(b) };
}

/** Longest continuous line (no route used twice) through the given routes, in train spaces. */
export function longestLine(map: MapData, routes: number[]): number {
  if (!routes.length) return 0;
  const adj = new Map<number, number[]>();
  for (const r of routes) { const e = map.routes[r]; for (const c of [e.a, e.b]) { if (!adj.has(c)) adj.set(c, []); adj.get(c)!.push(r); } }
  const used = new Set<number>();
  let best = 0, steps = 0;
  const walk = (c: number, len: number) => {
    if (len > best) best = len;
    if (++steps > 400000) return; // safety on pathological networks
    for (const r of adj.get(c) ?? []) {
      if (used.has(r)) continue;
      used.add(r);
      const e = map.routes[r];
      walk(e.a === c ? e.b : e.a, len + e.len);
      used.delete(r);
    }
  };
  for (const c of adj.keys()) walk(c, 0);
  return best;
}

/**
 * Cheapest way to join two cities, where `cost(route)` is the price of a route (0 if already yours,
 * Infinity if blocked). Returns the route indexes on the path, or null.
 */
export function cheapestPath(map: MapData, a: number, b: number, cost: (r: number) => number): { routes: number[]; cost: number } | null {
  const n = map.cities.length, D = new Array(n).fill(Infinity), via = new Array<number>(n).fill(-1), done = new Array(n).fill(false);
  D[a] = 0;
  const adj: number[][] = map.cities.map(() => []);
  map.routes.forEach((e, i) => { adj[e.a].push(i); adj[e.b].push(i); });
  for (;;) {
    let u = -1;
    for (let i = 0; i < n; i++) if (!done[i] && D[i] < Infinity && (u < 0 || D[i] < D[u])) u = i;
    if (u < 0) break;
    if (u === b) break;
    done[u] = true;
    for (const r of adj[u]) {
      const c = cost(r);
      if (c === Infinity) continue;
      const e = map.routes[r], v = e.a === u ? e.b : e.a;
      if (D[u] + c < D[v]) { D[v] = D[u] + c; via[v] = r; }
    }
  }
  if (D[b] === Infinity) return null;
  const out: number[] = [];
  for (let c = b; c !== a;) { const r = via[c]; out.push(r); const e = map.routes[r]; c = e.a === c ? e.b : e.a; }
  return { routes: out.reverse(), cost: D[b] };
}
