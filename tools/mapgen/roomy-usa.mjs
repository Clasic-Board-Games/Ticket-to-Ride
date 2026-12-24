// Builds the roomy Coast to Coast map (tools/maps/usa.json) from the full 78-city file (tools/maps/usa-78.json):
// a hand-picked spread of 47 cities, non-crossing routes between neighbours, long chunky routes (1–6 spaces).
// Usage: node tools/mapgen/roomy-usa.mjs && node tools/export-maps.mjs
import fs from 'node:fs';
import path from 'node:path';
const here = path.dirname(new URL(import.meta.url).pathname);
const src = JSON.parse(fs.readFileSync(path.join(here, '../maps/usa-78.json'), 'utf8'));

const KEEP = ['Seattle', 'Portland', 'Boise', 'San Francisco', 'Los Angeles', 'Las Vegas', 'Salt Lake City', 'Phoenix', 'Billings', 'Denver',
  'Albuquerque', 'El Paso', 'Bismarck', 'Rapid City', 'Minneapolis', 'Omaha', 'Kansas City', 'Oklahoma City', 'Dallas', 'San Antonio', 'Houston',
  'New Orleans', 'Memphis', 'St. Louis', 'Chicago', 'Detroit', 'Cincinnati', 'Nashville', 'Atlanta', 'Jacksonville', 'Miami', 'Charlotte',
  'Richmond', 'Pittsburgh', 'New York', 'Boston', 'Buffalo',
  'Spokane', 'Reno', 'Duluth', 'Amarillo', 'Wichita', 'Little Rock', 'Tampa', 'Savannah', 'Casper', 'Tucson'];
const S = KEEP.map(n => { const s = src.S.find(x => x[1] === n); if (!s) throw new Error('no city ' + n); return s; });
const n = S.length, X = i => S[i][2], Y = i => S[i][3];
const d = (a, b) => Math.hypot(X(a) - X(b), Y(a) - Y(b));
let seed = 20261224; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

// Delaunay edges (brute force: a triangle is kept when no other city is inside its circumcircle).
const key = (a, b) => (a < b ? a + '-' + b : b + '-' + a), cand = new Map();
for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) {
  const ax = X(a), ay = Y(a), bx = X(b), by = Y(b), cx = X(c), cy = Y(c);
  const D = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by)); if (Math.abs(D) < 1e-9) continue;
  const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / D;
  const uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / D;
  const r = Math.hypot(ax - ux, ay - uy);
  let ok = true; for (let k = 0; k < n && ok; k++) if (k !== a && k !== b && k !== c && Math.hypot(X(k) - ux, Y(k) - uy) < r - 1e-6) ok = false;
  if (!ok) continue;
  // skip sliver triangles on the rim (very flat ones make long routes that hug the coast)
  const ang = (p, q, s) => Math.acos(((X(q) - X(p)) * (X(s) - X(p)) + (Y(q) - Y(p)) * (Y(s) - Y(p))) / (d(p, q) * d(p, s)));
  for (const [p, q, o] of [[a, b, c], [a, c, b], [b, c, a]]) {
    const e = cand.get(key(p, q)) ?? { a: p, b: q, opp: [] }; e.opp.push(ang(o, p, q)); cand.set(key(p, q), e);
  }
}
const UNIT = 37; // map pixels per space
let E = [...cand.values()].filter(e => {
  const L = d(e.a, e.b);
  if (L > UNIT * 6.6) return false;
  if (e.opp.length === 1 && e.opp[0] > 1.75) return false; // rim edge under a very flat triangle
  // no route may pass right next to a third city
  for (let k = 0; k < n; k++) { if (k === e.a || k === e.b) continue;
    const t = Math.max(0, Math.min(1, ((X(k) - X(e.a)) * (X(e.b) - X(e.a)) + (Y(k) - Y(e.a)) * (Y(e.b) - Y(e.a))) / (L * L)));
    if (Math.hypot(X(e.a) + t * (X(e.b) - X(e.a)) - X(k), Y(e.a) + t * (Y(e.b) - Y(e.a)) - Y(k)) < 30) return false; }
  return true;
}).map(e => ({ a: e.a, b: e.b, len: Math.max(1, Math.min(6, Math.round(d(e.a, e.b) / UNIT))) }));
// thin crowded cities: nobody gets more than 6 routes (drop the longest first)
const deg = () => { const g = Array(n).fill(0); E.forEach(e => { g[e.a]++; g[e.b]++; }); return g; };
for (;;) { const g = deg(); const worst = E.filter(e => g[e.a] > 6 || g[e.b] > 6).filter(e => g[e.a] > 2 && g[e.b] > 2).sort((p, q) => d(q.a, q.b) - d(p.a, p.b))[0]; if (!worst) break; E = E.filter(e => e !== worst); }

// keep routes apart where they leave a city: when two routes fan out at a narrow angle, the longer one goes
const dirAt = (e, c) => { const o = e.a === c ? e.b : e.a; return Math.atan2(Y(o) - Y(c), X(o) - X(c)); };
const gapAt = (e, f, c) => { let t = Math.abs(dirAt(e, c) - dirAt(f, c)); return t > Math.PI ? 2 * Math.PI - t : t; };
const narrowest = (e, list = E) => { let m = Math.PI; for (const c of [e.a, e.b]) for (const f of list) if (f !== e && (f.a === c || f.b === c)) m = Math.min(m, gapAt(e, f, c)); return m; };
const MIN_GAP = 27 * Math.PI / 180;
for (;;) {
  const gd = deg(); let worst = null, wa = MIN_GAP;
  for (const e of E) for (const c of [e.a, e.b]) for (const f of E) if (f !== e && (f.a === c || f.b === c)) { const t = gapAt(e, f, c); if (t < wa) {
    const pick = [e, f].filter(x => gd[x.a] > 2 && gd[x.b] > 2).sort((p, q) => d(q.a, q.b) - d(p.a, p.b))[0]; if (pick) { wa = t; worst = pick; } } }
  if (!worst) break; E = E.filter(e => e !== worst);
}

// colours: about a third grey, the rest spread evenly over the 8 colours, no two same-coloured routes at one city
const COLORS = ['coal', 'timber', 'grain', 'steel', 'citrus', 'cattle', 'mail', 'produce'];
const total = Object.fromEntries(COLORS.map(c => [c, 0]));
const at = Array.from({ length: n }, () => new Set());
const order = E.map((e, i) => i).sort(() => rnd() - 0.5);
for (const i of order) {
  const e = E[i];
  if ((e.len <= 2 && rnd() < 0.6) || (e.len > 2 && rnd() < 0.18)) { e.color = 'any'; continue; }
  const free = COLORS.filter(c => !at[e.a].has(c) && !at[e.b].has(c)).sort((p, q) => total[p] - total[q] || rnd() - 0.5);
  e.color = free[0] ?? 'any';
  if (e.color !== 'any') { total[e.color] += e.len; at[e.a].add(e.color); at[e.b].add(e.color); }
}
// doubles: the busiest short and middle routes get a second track in another colour (or grey + grey)
const g = deg();
const dbl = [], taken = Array(n).fill(0);
// a double is twice as wide, so it needs more elbow room: 40 degrees from any single route, 52 from another double
for (const e of E.filter(e => e.len >= 2 && e.len <= 5).sort((p, q) => (g[q.a] + g[q.b]) - (g[p.a] + g[p.b]) || rnd() - 0.5)) {
  if (dbl.length >= 34 || taken[e.a] >= 3 || taken[e.b] >= 3) continue;
  if (narrowest(e) < 40 * Math.PI / 180 || narrowest(e, dbl) < 52 * Math.PI / 180) continue;
  dbl.push(e); taken[e.a]++; taken[e.b]++;
}
const out = [];
for (const e of E) {
  const two = dbl.includes(e);
  out.push([e.a, e.b, e.len, e.color, two ? 1 : 0]);
  if (two) {
    let c2 = 'any';
    if (e.color !== 'any') { c2 = COLORS.filter(c => c !== e.color).sort((p, q) => total[p] - total[q])[0]; total[c2] += e.len; }
    out.push([e.a, e.b, e.len, c2, 1]);
  }
}
fs.writeFileSync(path.join(here, '../maps/usa.json'), JSON.stringify({ P: src.P, S, E: out, T: [] }));
console.log(n, 'cities', E.length, 'links', out.length, 'routes', 'spaces', out.reduce((s, e) => s + e[2], 0), total, 'degrees', deg().join(','));
