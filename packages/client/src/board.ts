import { MAPS, MODES, ROUTE_POINTS, kindOf, type MapData, type MapId, type Rules } from '@iron/rules';
import { CARD } from './cards.js';
import { ART, type MapArt } from './maps/art.js';

const NS = 'http://www.w3.org/2000/svg';
const FILLS = ['#efe6cf', '#e4dcc2', '#f3ead8', '#ddd3b8', '#e9e1cb'];
/** Board tilt in 3D view, in degrees. */
const TILT = 48;
const COS = Math.cos((TILT * Math.PI) / 180);
const reduceMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const shade = (hex: string, k: number) => {
  const n = parseInt(hex.replace('#', '').slice(0, 6), 16);
  if (Number.isNaN(n)) return hex;
  const f = (c: number) => Math.max(0, Math.min(255, Math.round(c * k)));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
};

export interface BoardState {
  rules: Rules;
  claimed: (number | null)[];
  colors: string[];
  /** Each seat's Iron Horizon train set from the launcher Locker: [body trim, accent, ...], or null for the normal look. */
  trains?: (string[] | null)[];
  stationAt: Record<number, number>;
  harborAt: Record<number, number>;
  selected: number | null;
  lastRoute: number | null;
  /** Cities on your tickets (ringed). */
  ticketCities: Set<number>;
  /** Cities you may tap right now (station or harbor placement), or null. */
  pickCities: Set<number> | null;
  /** Colour-blind help: letter on each open route. */
  help: boolean;
  /** Each seat's route points, shown as markers on a vintage map's score track. */
  scores?: number[];
}

/**
 * The map: an SVG with land, routes and cities, plus pan (drag), zoom (wheel, pinch, buttons) and taps.
 * Static art is drawn once per map; routes and markers are redrawn on every update.
 * In 3D view the map lies tilted on a table and claimed routes become 3D train cars that drop in when placed.
 */
export class Board {
  svg: SVGSVGElement;
  /** Tilted 3D view with 3D train pieces. */
  is3d = true;
  private plane: HTMLDivElement;
  private carsL: HTMLDivElement;
  private carEls = new Map<number, HTMLElement>();
  private carKey = '';
  private prevClaimed: (number | null)[] | null = null;
  private flyT = 0;
  private vp: SVGGElement;
  private routesG: SVGGElement;
  private citiesG: SVGGElement;
  private hlG: SVGGElement;
  private hlT = 0;
  private map: MapData | null = null;
  private mapId: MapId | null = null;
  private view = { s: 1, tx: 0, ty: 0 };
  private ptrs = new Map<number, { x: number; y: number }>();
  private moved = 0;
  private pinch: { d: number; s: number; cx: number; cy: number; tx: number; ty: number } | null = null;
  /** Extra space kept clear at the bottom (hand bar) when fitting. */
  padBottom = 0;
  /** Width of the score-track frame drawn around a vintage map (outside the map area). */
  private pad = 0;
  private vintage = false;

  constructor(private host: HTMLElement, private onRoute: (i: number) => void, private onCity: (i: number) => void) {
    this.svg = document.createElementNS(NS, 'svg');
    this.svg.setAttribute('class', 'board');
    this.svg.setAttribute('role', 'img');
    this.vp = document.createElementNS(NS, 'g');
    this.routesG = document.createElementNS(NS, 'g');
    this.citiesG = document.createElementNS(NS, 'g');
    this.hlG = document.createElementNS(NS, 'g');
    this.hlG.setAttribute('class', 'hl');
    this.svg.append(this.vp);
    this.plane = document.createElement('div');
    this.plane.className = 'plane';
    this.carsL = document.createElement('div');
    this.carsL.className = 'cars3d';
    this.plane.append(this.svg, this.carsL);
    host.append(this.plane);
    host.classList.toggle('b3d', this.is3d);
    this.wire();
    new ResizeObserver(() => this.fit()).observe(host);
  }

  setMap(id: MapId) {
    if (this.mapId === id) return;
    this.mapId = id;
    this.bowCache = null;
    const m = (this.map = MAPS[id]), art = ART[id];
    this.svg.setAttribute('aria-label', `${m.name} map`);
    this.host.classList.toggle('dark', art.theme === 'dark');
    this.host.style.background = art.sea;
    this.vintage = art.style === 'vintage';
    this.pad = this.vintage ? 26 : 0;
    this.host.classList.toggle('vintage', this.vintage);
    let bg = this.vintage ? scoreFrame(m.W, m.H, this.pad) + vintageBg(m.W, m.H, art) : `<rect width="${m.W}" height="${m.H}" fill="${art.sea}"/>`;
    if (!this.vintage) for (const [d, f] of art.land) bg += `<path d="${d}" fill="${FILLS[f % 5]}" stroke="#a89c80" stroke-width=".8" stroke-linejoin="round"/>`;
    if (art.decor) bg += art.decor;
    if (art.title && !art.decor) bg += `<text x="24" y="${m.H - 18}" class="mtitle">${art.title}</text>`;
    if (this.vintage) bg += `<rect x="-1" y="-1" width="${m.W + 2}" height="${m.H + 2}" fill="none" stroke="#d9b36a" stroke-width="2"/>`;
    this.vp.innerHTML = `<g class="art">${bg}</g>`;
    this.vp.append(this.routesG, this.citiesG, this.hlG);
    this.hlG.innerHTML = '';
    this.svg.setAttribute('viewBox', `0 0 ${m.W} ${m.H}`);
    this.svg.setAttribute('width', String(m.W));
    this.svg.setAttribute('height', String(m.H));
    this.plane.style.width = `${m.W}px`;
    this.plane.style.height = `${m.H}px`;
    this.clearCars();
    this.prevClaimed = null;
    this.fit();
  }

  fit() {
    if (!this.map) return;
    const w = this.host.clientWidth, h = this.host.clientHeight - this.padBottom;
    if (!w || !h) return;
    const s = this.fitScale();
    this.view = { s, tx: (w - this.map.W * s) / 2, ty: (h - this.map.H * s) / 2 };
    this.apply();
  }

  /** Switch between the flat map and the tilted 3D table. */
  set3d(on: boolean) {
    if (on === this.is3d) return;
    this.is3d = on;
    this.host.classList.toggle('b3d', on);
    this.clearCars();
    this.last && this.update(this.last);
    this.fit();
  }

  private fitScale() {
    if (!this.map) return 1;
    const w = this.host.clientWidth, h = this.host.clientHeight - this.padBottom;
    return this.is3d
      ? Math.min(w / (this.map.W + 10 + 2 * this.pad), h / ((this.map.H + 10 + 2 * this.pad) * COS)) * 0.92
      : Math.min(w / (this.map.W + 10 + 2 * this.pad), h / (this.map.H + 10 + 2 * this.pad));
  }

  zoom(f: number, cx = this.host.clientWidth / 2, cy = (this.host.clientHeight - this.padBottom) / 2) {
    const v = this.view, min = this.minScale(), s = Math.max(min, Math.min(min * 6, v.s * f));
    this.view = { s, tx: cx - ((cx - v.tx) * s) / v.s, ty: cy - ((cy - v.ty) * s) / v.s };
    this.apply();
  }

  /** Centre on a city (used when a route is picked from a list). */
  focus(x: number, y: number) {
    const v = this.view, w = this.host.clientWidth, h = this.host.clientHeight - this.padBottom;
    this.view = { s: v.s, tx: w / 2 - x * v.s, ty: h / 2 - y * v.s };
    this.apply();
  }

  private minScale() {
    return this.fitScale() * 0.9;
  }

  private apply() {
    const v = this.view;
    if (this.is3d) {
      const w = this.host.clientWidth, h = this.host.clientHeight - this.padBottom;
      const fx = (w / 2 - v.tx) / v.s, fy = (h / 2 - v.ty) / v.s, s = v.s.toFixed(4);
      this.plane.style.transform = `translate(${(w / 2).toFixed(1)}px,${(h / 2).toFixed(1)}px) scale3d(${s},${s},${s}) rotateX(${TILT}deg) translate(${(-fx).toFixed(1)}px,${(-fy).toFixed(1)}px)`;
    } else {
      this.plane.style.transform = `translate(${v.tx.toFixed(1)}px,${v.ty.toFixed(1)}px) scale(${v.s.toFixed(4)})`;
    }
    this.svg.classList.toggle('zoomed', v.s > this.minScale() * 1.6);
  }

  /** Glide the camera so a map point is centred (used when a route is placed). */
  private flyTo(x: number, y: number, force = false) {
    if (this.ptrs.size) return;
    if (reduceMotion()) { if (force) this.focus(x, y); return; }
    // Only move when the route is near the edge or off screen, so the board doesn't jump around every turn.
    const v = this.view, w = this.host.clientWidth, h = this.host.clientHeight - this.padBottom;
    const sx = v.tx + x * v.s, sy = h / 2 + (v.ty + y * v.s - h / 2) * (this.is3d ? COS : 1);
    if (!force && sx > w * 0.15 && sx < w * 0.85 && sy > h * 0.15 && sy < h * 0.85) return;
    clearTimeout(this.flyT);
    this.plane.classList.add('fly');
    this.focus(x, y);
    this.flyT = window.setTimeout(() => this.plane.classList.remove('fly'), 900);
  }

  private wire() {
    const el = this.host;
    el.addEventListener('wheel', e => { e.preventDefault(); const r = el.getBoundingClientRect(); this.zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - r.left, e.clientY - r.top); }, { passive: false });
    el.addEventListener('pointerdown', e => {
      if ((e.target as Element).closest('button, .handbar')) return;
      this.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.moved = 0;
      if (this.ptrs.size === 2) {
        const [a, b] = [...this.ptrs.values()], r = el.getBoundingClientRect();
        this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), s: this.view.s, cx: (a.x + b.x) / 2 - r.left, cy: (a.y + b.y) / 2 - r.top, tx: this.view.tx, ty: this.view.ty };
      }
    });
    el.addEventListener('pointermove', e => {
      const p = this.ptrs.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      if (this.ptrs.size === 1) {
        this.moved += Math.abs(dx) + Math.abs(dy);
        if (this.moved > 6) { el.setPointerCapture?.(e.pointerId); this.plane.classList.remove('fly'); this.view.tx += dx; this.view.ty += this.is3d ? dy / COS : dy; this.apply(); }
      }
      p.x = e.clientX; p.y = e.clientY;
      if (this.ptrs.size === 2 && this.pinch) {
        this.moved = 99;
        const [a, b] = [...this.ptrs.values()], pc = this.pinch;
        const s = Math.max(this.minScale(), Math.min(this.minScale() * 6, pc.s * (Math.hypot(a.x - b.x, a.y - b.y) / pc.d)));
        this.view = { s, tx: pc.cx - ((pc.cx - pc.tx) * s) / pc.s, ty: pc.cy - ((pc.cy - pc.ty) * s) / pc.s };
        this.apply();
      }
    });
    const up = (e: PointerEvent) => { this.ptrs.delete(e.pointerId); if (this.ptrs.size < 2) this.pinch = null; };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    this.svg.addEventListener('click', e => {
      if (this.moved > 6) return;
      const t = (e.target as Element).closest<SVGElement>('[data-r],[data-c]');
      if (!t) return;
      if (t.dataset.r !== undefined) this.onRoute(+t.dataset.r);
      else this.onCity(+t.dataset.c!);
    });
  }

  private last: BoardState | null = null;

  update(st: BoardState) {
    const m = this.map;
    if (!m) return;
    this.last = st;
    const art = ART[m.id], dark = art.theme === 'dark';
    const edge = dark ? '#efe9ff' : '#14161b';
    const R = this.vintage ? 6.5 : m.cities.length > 60 ? 4.5 : m.cities.length > 30 ? 5.5 : 7;
    const carH = this.vintage ? 11 : m.cities.length > 60 ? 6 : 8;
    let rs = '';
    m.routes.forEach((e, i) => {
      const A = m.cities[e.a], B = m.cities[e.b];
      const slots = this.slots(i, R, carH);
      const owner = st.claimed[i], kind = kindOf(st.rules, e);
      const fill = owner !== null ? st.colors[owner] : CARD[e.color].bg;
      const sel = st.selected === i, last = st.lastRoute === i && owner !== null;
      let cars = '', glow = '', hit = '';
      slots.forEach((q, k) => {
        const w = q.w, x0 = -w / 2;
        const gold = kind === 'ferry' && owner === null && k < e.locos;
        const at = `transform="translate(${q.x.toFixed(1)} ${q.y.toFixed(1)}) rotate(${q.ang.toFixed(1)})"`;
        if (sel || last) glow += `<rect ${at} x="${(x0 - 1.6).toFixed(1)}" y="${(-carH / 2 - 2.2).toFixed(1)}" width="${(w + 3.2).toFixed(1)}" height="${carH + 4.4}" rx="2.6" class="glow"/>`;
        hit += `<rect ${at} data-r="${i}" x="${(x0 - 1).toFixed(1)}" y="-8" width="${(w + 2).toFixed(1)}" height="16" fill="transparent" class="hit"><title>${A.name} to ${B.name}, ${e.len}</title></rect>`;
        if (owner !== null && this.is3d) return;
        let c = '';
        if (kind === 'ship') c += `<ellipse cx="0" cy="0" rx="${(w / 2).toFixed(1)}" ry="${(carH / 2).toFixed(1)}" fill="${fill}" stroke="${edge}" stroke-width="1"/>`;
        else if (this.vintage) c += `<rect x="${x0.toFixed(1)}" y="${(-carH / 2).toFixed(1)}" width="${w.toFixed(1)}" height="${carH}" rx="1.6" fill="${gold ? '#e8a91c' : fill}" stroke="#3b3226" stroke-width=".7" filter="url(#vcar)"/>`
          + (owner === null ? `<rect x="${(x0 + 1.1).toFixed(1)}" y="${(-carH / 2 + 1.1).toFixed(1)}" width="${(w - 2.2).toFixed(1)}" height="${(carH - 2.2).toFixed(1)}" rx="1" fill="none" stroke="rgba(255,255,255,.55)" stroke-width=".5"/>` : '');
        else c += `<rect x="${x0.toFixed(1)}" y="${(-carH / 2).toFixed(1)}" width="${w.toFixed(1)}" height="${carH}" rx="1.2" fill="${gold ? '#e8a91c' : fill}" stroke="${edge}" stroke-width="${kind === 'tunnel' ? 1.2 : 0.9}"${kind === 'tunnel' ? ' stroke-dasharray="2 1.4"' : ''}/>`;
        if (owner !== null) c += kind === 'ship'
          ? `<circle cx="0" cy="0" r="${(carH / 5).toFixed(1)}" fill="#fff" opacity=".9"/>`
          : `<rect x="${(-w * 0.2).toFixed(1)}" y="${(-carH / 2 + 1.6).toFixed(1)}" width="${(w * 0.4).toFixed(1)}" height="${(carH - 3.2).toFixed(1)}" rx="1" fill="${st.trains?.[owner]?.[1] ?? '#fff'}" opacity=".85"/>`;
        if (kind === 'pair') c += `<rect x="${x0.toFixed(1)}" y="-.8" width="${w.toFixed(1)}" height="1.6" fill="${edge}" opacity=".7"/>`;
        cars += `<g ${at}>${c}</g>`;
      });
      rs += `<g class="rt${owner !== null ? ' own' : ''}${sel ? ' sel' : ''}${last ? ' last' : ''}">` + glow + cars + hit + '</g>';
    });
    if (this.vintage && st.scores) rs += scoreMarkers(m.W, m.H, this.pad, st.scores, st.colors);
    this.routesG.innerHTML = rs;

    const groupRing: Record<string, string> = { '2': '#2f6fd6', '3': '#c43b2e', f: '#3a9a4f', s: '#2f6fd6', c: '#e8a91c', m: '#b48cff', g: '#9fb0bf', '1': '#2f6fd6' };
    let cs = '';
    m.cities.forEach((c, i) => {
      const ring = st.ticketCities.has(i) ? '#ff5a36' : groupRing[c.tag];
      const pick = st.pickCities?.has(i);
      cs += `<g class="city${pick ? ' pick' : ''}">`
        + (ring ? `<circle cx="${c.x}" cy="${c.y}" r="${R + 2.6}" fill="none" stroke="${ring}" stroke-width="${st.ticketCities.has(i) ? 2.6 : 1.6}"/>` : '')
        + (this.vintage ? `<circle cx="${c.x}" cy="${c.y + 0.8}" r="${R + 0.6}" fill="rgba(40,25,10,.35)"/><circle cx="${c.x}" cy="${c.y}" r="${R}" fill="url(#vpin)" stroke="#5a2a12" stroke-width="1"/><circle cx="${c.x - R * 0.3}" cy="${c.y - R * 0.35}" r="${R * 0.28}" fill="#fff" opacity=".7"/>` : `<circle cx="${c.x}" cy="${c.y}" r="${R}" class="dot"/>`)
        + (st.stationAt[i] !== undefined ? `<rect x="${c.x + 3}" y="${c.y - 14}" width="9" height="9" transform="rotate(45 ${c.x + 7.5} ${c.y - 9.5})" fill="${st.colors[st.stationAt[i]]}" stroke="#f4efe6" stroke-width="1.5"/>` : '')
        + (st.harborAt[i] !== undefined ? `<rect x="${c.x + 3}" y="${c.y - 17}" width="12" height="12" rx="3" fill="${st.colors[st.harborAt[i]]}" stroke="#f4efe6" stroke-width="1.5"/><text x="${c.x + 9}" y="${c.y - 8}" class="hl">H</text>` : '')
        + `<text x="${c.x}" y="${c.y + R + 9}" class="lab${this.vintage ? ' vlab' : ''}">${this.vintage ? c.name.toUpperCase() : c.name}</text>`
        + (pick ? `<circle cx="${c.x}" cy="${c.y}" r="13" class="pickr"/>` : '')
        + `<circle data-c="${i}" cx="${c.x}" cy="${c.y}" r="${pick ? 15 : R + 4}" fill="transparent"><title>${c.name}</title></circle></g>`;
    });
    this.citiesG.innerHTML = cs;
    this.updateCars(st, R, carH);
  }

  /**
   * Where each space of a route sits: centre, angle (degrees) and length along the track. Straight between the two
   * cities, or on a vintage map a gentle curve that bows away from nearby cities (both tracks of a double bow together).
   */
  /** Vintage maps: how far each route bows sideways. A bow that would run into another route is dropped, so routes never cross. */
  private bowCache: number[] | null = null;
  private bows(): number[] {
    if (this.bowCache) return this.bowCache;
    const m = this.map!, n = m.routes.length, bow: number[] = Array(n).fill(0);
    if (!this.vintage) return (this.bowCache = bow);
    m.routes.forEach((e, i) => {
      if (e.len < 3 || e.twin >= 0) return;
      const A = m.cities[e.a], B = m.cities[e.b], dx = B.x - A.x, dy = B.y - A.y, L = Math.hypot(dx, dy), nx = -dy / L, ny = dx / L;
      // Bow to the side with fewer cities close to the middle of the route.
      const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2;
      let side = 0;
      m.cities.forEach((c, j) => {
        if (j === e.a || j === e.b) return;
        const d = Math.hypot(c.x - mx, c.y - my);
        if (d < L * 0.7) side += Math.sign((c.x - mx) * nx + (c.y - my) * ny) / Math.max(10, d);
      });
      bow[i] = (side > 0 ? -1 : side < 0 ? 1 : i % 2 ? 1 : -1) * Math.min(L * 0.055, 11);
    });
    const curve = (i: number) => {
      const e = m.routes[i], A = m.cities[e.a], B = m.cities[e.b], dx = B.x - A.x, dy = B.y - A.y, L = Math.hypot(dx, dy);
      const cx = (A.x + B.x) / 2 + (-dy / L) * bow[i] * 2, cy = (A.y + B.y) / 2 + (dx / L) * bow[i] * 2, pts: [number, number][] = [];
      // the ends are left out: routes that share a city always meet there
      for (let k = 6; k <= 26; k++) { const t = k / 32, u = 1 - t; pts.push([u * u * A.x + 2 * u * t * cx + t * t * B.x, u * u * A.y + 2 * u * t * cy + t * t * B.y]); }
      return pts;
    };
    for (let i = 0; i < n; i++) {
      if (!bow[i]) continue;
      const mine = curve(i);
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        const need = m.routes[j].twin >= 0 ? 17 : 12, theirs = curve(j);
        if (mine.some(p => theirs.some(q => Math.hypot(p[0] - q[0], p[1] - q[1]) < need))) { bow[i] = 0; break; }
      }
    }
    return (this.bowCache = bow);
  }

  private slots(i: number, R: number, carH: number): { x: number; y: number; ang: number; w: number }[] {
    const m = this.map!, e = m.routes[i], A = m.cities[e.a], B = m.cities[e.b];
    const dx = B.x - A.x, dy = B.y - A.y, L = Math.hypot(dx, dy), nx = -dy / L, ny = dx / L;
    const off = e.twin >= 0 ? (i < e.twin ? -1 : 1) * (carH * (this.vintage ? 0.62 : 0.55)) : 0, inset = R + 1.5;
    const gap = this.vintage ? 2.2 : 1.6;
    const bow = this.bows()[i];
    // Sample the centre curve (quadratic Bezier), offset for doubles, then place spaces by arc length.
    const cx = (A.x + B.x) / 2 + nx * bow * 2, cy = (A.y + B.y) / 2 + ny * bow * 2, N = 48;
    const pts: { x: number; y: number }[] = [];
    for (let k = 0; k <= N; k++) {
      const t = k / N, u = 1 - t;
      const x = u * u * A.x + 2 * u * t * cx + t * t * B.x, y = u * u * A.y + 2 * u * t * cy + t * t * B.y;
      const tx = 2 * u * (cx - A.x) + 2 * t * (B.x - cx), ty = 2 * u * (cy - A.y) + 2 * t * (B.y - cy), tl = Math.hypot(tx, ty) || 1;
      pts.push({ x: x - (ty / tl) * off, y: y + (tx / tl) * off });
    }
    const acc = [0];
    for (let k = 1; k <= N; k++) acc.push(acc[k - 1] + Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y));
    const total = acc[N], usable = total - 2 * inset, seg = usable / e.len;
    const at = (d: number) => {
      let k = 1;
      while (k < N && acc[k] < d) k++;
      const f = (d - acc[k - 1]) / (acc[k] - acc[k - 1] || 1), p = pts[k - 1], q = pts[k];
      return { x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f, ang: (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI };
    };
    return Array.from({ length: e.len }, (_, k) => ({ ...at(inset + (k + 0.5) * seg), w: seg - gap }));
  }

  private clearCars() {
    this.carsL.innerHTML = '';
    this.carEls.clear();
    this.carKey = '';
  }

  /**
   * 3D train cars for claimed routes. Elements are kept between updates so a car's drop animation
   * plays once, when its route is first claimed (not on page load or later redraws).
   */
  private updateCars(st: BoardState, R: number, carH: number) {
    const m = this.map!, prev = this.prevClaimed;
    this.prevClaimed = st.claimed.slice();
    if (!this.is3d) return;
    const key = `${m.id}|${st.colors.join(',')}|${JSON.stringify(st.trains ?? [])}`;
    if (key !== this.carKey) { this.clearCars(); this.carKey = key; }
    const motion = !reduceMotion();
    let flew = false;
    for (const [i, el] of this.carEls) if (st.claimed[i] === null || st.claimed[i] === undefined) { el.remove(); this.carEls.delete(i); }
    m.routes.forEach((e, i) => {
      const owner = st.claimed[i];
      if (owner === null || this.carEls.has(i)) return;
      const ship = kindOf(st.rules, e) === 'ship';
      const fresh = motion && !!prev && (prev[i] === null || prev[i] === undefined);
      const A = m.cities[e.a], B = m.cities[e.b];
      const slots = this.slots(i, R, carH);
      const col = st.colors[owner] ?? '#888', side = shade(col, 0.72), end = shade(col, 0.55), roof = shade(col, 1.15);
      // A Locker train set keeps the seat colour on the body and paints the roof stripe, window band and ends in its trim.
      const set = st.trains?.[owner] ?? null, trim = set?.[1] ?? null;
      const roofBg = trim ? `linear-gradient(90deg,${col} 0 14%,${trim} 14% 22%,${roof} 22% 78%,${trim} 78% 86%,${col} 86%)` : `linear-gradient(180deg,${roof} 0%,${col} 45%)`;
      const sideBg = (dir: string) => trim ? `linear-gradient(${dir},#14161b 0 22%,${side} 22% 56%,${trim} 56% 66%,${side} 66%)` : `linear-gradient(${dir},#14161b 0 22%,${side} 22%)`;
      const endBg = trim ? `radial-gradient(circle at 50% 50%,${trim} 0 22%,${end} 24%)` : end;
      const D = carH * 0.92, H = carH * 0.72;
      const face = (w: number, h: number, xf: string, bg: string) =>
        `<i style="left:${(-w / 2).toFixed(2)}px;top:${(-h / 2).toFixed(2)}px;width:${w.toFixed(2)}px;height:${h.toFixed(2)}px;transform:${xf};background:${bg}"></i>`;
      let html = '';
      for (let k = 0; k < e.len; k++) {
        const q = slots[k], x = q.x, y = q.y, ang = q.ang, cl = Math.max(3, q.w), dl = (k * 0.11).toFixed(2);
        const shadow = `<b class="shd${ship ? ' hull' : ''}" style="left:${(-cl / 2 - 0.6).toFixed(2)}px;top:${(-D / 2 + 0.6).toFixed(2)}px;width:${(cl + 1.6).toFixed(2)}px;height:${(D + 1.4).toFixed(2)}px"></b>`;
        const fx = fresh ? `<b class="${ship ? 'splash' : 'dust'}" style="left:${(-cl / 2 - 2).toFixed(2)}px;top:${(-D / 2 - 2).toFixed(2)}px;width:${(cl + 4).toFixed(2)}px;height:${(D + 4).toFixed(2)}px"></b>` : '';
        html += `<div class="car${ship ? ' boat' : ''}" style="left:${x.toFixed(2)}px;top:${y.toFixed(2)}px;transform:rotate(${ang.toFixed(2)}deg);--dl:${dl}s;--bob:${(k * 0.37).toFixed(2)}s">` + fx + shadow
          + (ship ? boatBox(cl, D, carH, col) : `<div class="box">`
          + face(cl, D, `translateZ(${H}px)`, roofBg)
          + face(cl, H, `translateZ(${H / 2}px) rotateX(90deg) translateZ(${D / 2}px)`, sideBg('180deg'))
          + face(cl, H, `translateZ(${H / 2}px) rotateX(-90deg) translateZ(${D / 2}px)`, sideBg('0deg'))
          + face(H, D, `translateZ(${H / 2}px) rotateY(90deg) translateZ(${cl / 2}px)`, endBg)
          + face(H, D, `translateZ(${H / 2}px) rotateY(-90deg) translateZ(${cl / 2}px)`, endBg)
          + `</div>`)
          + `</div>`;
      }
      const g = document.createElement('div');
      g.className = fresh ? 'rt3 fresh' : 'rt3';
      g.innerHTML = html;
      this.carsL.append(g);
      this.carEls.set(i, g);
      if (fresh) {
        const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2, pts = ROUTE_POINTS[e.len];
        if (!MODES[st.rules.mode].kids && pts) {
          const f = document.createElement('div');
          f.className = 'pop3';
          f.style.cssText = `left:${mx.toFixed(1)}px;top:${my.toFixed(1)}px;--dl:${(e.len * 0.11 + 0.45).toFixed(2)}s`;
          f.innerHTML = `<b style="color:${col}">+${pts}</b>`;
          this.carsL.append(f);
          window.setTimeout(() => f.remove(), 2600 + e.len * 110);
        }
        window.setTimeout(() => g.classList.remove('fresh'), 1600 + e.len * 110);
        if (!flew) { flew = true; this.flyTo(mx, my); }
      }
    });
  }

  /** Flash white rings on these cities (a ticket's route) and glide the map to them. Clears itself after a few seconds. */
  highlight(ids: number[]) {
    const m = this.map;
    if (!m) return;
    clearTimeout(this.hlT);
    const pts = ids.map(i => m.cities[i]).filter(Boolean);
    if (!pts.length) { this.hlG.innerHTML = ''; return; }
    const R = this.vintage ? 6.5 : m.cities.length > 60 ? 4.5 : m.cities.length > 30 ? 5.5 : 7;
    const line = pts.map(c => `${c.x},${c.y}`).join(' ');
    let h = pts.length > 1 ? `<polyline class="hlu" points="${line}"/><polyline class="hll" points="${line}"/>` : '';
    for (const c of pts) h += `<circle class="hlu" cx="${c.x}" cy="${c.y}" r="${R + 7}"/><circle class="hlp" cx="${c.x}" cy="${c.y}" r="${R + 7}"/><circle class="hlr" cx="${c.x}" cy="${c.y}" r="${R + 7}"/><circle class="hlr two" cx="${c.x}" cy="${c.y}" r="${R + 7}"/>`;
    this.hlG.innerHTML = h;
    const cx = pts.reduce((a, c) => a + c.x, 0) / pts.length, cy = pts.reduce((a, c) => a + c.y, 0) / pts.length;
    this.flyTo(cx, cy, true);
    this.hlT = window.setTimeout(() => { this.hlG.innerHTML = ''; }, 7000);
  }

  routeCenter(i: number) {
    const e = this.map!.routes[i], A = this.map!.cities[e.a], B = this.map!.cities[e.b];
    return { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 };
  }
}

/** A little 3D boat (CSS boxes): hull with a pointed bow, white cabin and a funnel in the owner's colour. Bow faces +x. */
function boatBox(cl: number, D: number, carH: number, col: string) {
  const f = (w: number, h: number, xf: string, bg: string, extra = '') =>
    `<i style="left:${(-w / 2).toFixed(2)}px;top:${(-h / 2).toFixed(2)}px;width:${w.toFixed(2)}px;height:${h.toFixed(2)}px;transform:${xf};background:${bg}${extra}"></i>`;
  const H = carH * 0.62, W = D * 0.95, hw = W / 2, bow = Math.min(cl * 0.3, W * 0.9), straight = cl - bow;
  const sx = -cl / 2 + straight / 2; // centre of the straight part
  const side = shade(col, 0.75), dark = shade(col, 0.5), deck = `linear-gradient(90deg,${shade(col, 0.95)},${shade(col, 1.2)})`;
  const bl = Math.hypot(bow, hw), ba = (Math.atan2(hw, bow) * 180) / Math.PI, bx = cl / 2 - bow / 2;
  const hull = `linear-gradient(180deg,${side} 0 55%,#14161b 55% 68%,${dark} 68%)`;
  const cw = straight * 0.42, cd = W * 0.62, ch = carH * 0.55, cx = -cl / 2 + straight * 0.3;
  const fs = Math.min(cd * 0.42, cw * 0.4), fh = carH * 0.5, fxp = cx + cw * 0.1;
  return `<div class="box">`
    // deck with pointed bow
    + f(cl, W, `translateZ(${H}px)`, deck, `;clip-path:polygon(0 0,${((straight / cl) * 100).toFixed(1)}% 0,100% 50%,${((straight / cl) * 100).toFixed(1)}% 100%,0 100%)`)
    // straight sides
    + f(straight, H, `translateX(${sx.toFixed(2)}px) translateZ(${H / 2}px) rotateX(90deg) translateZ(${hw}px)`, hull)
    + f(straight, H, `translateX(${sx.toFixed(2)}px) translateZ(${H / 2}px) rotateX(-90deg) translateZ(${hw}px)`, hull.replace('180deg', '0deg'))
    // bow panels
    + f(bl, H, `translate(${bx.toFixed(2)}px,${(-hw / 2).toFixed(2)}px) rotateZ(${ba.toFixed(2)}deg) translateZ(${H / 2}px) rotateX(90deg)`, hull)
    + f(bl, H, `translate(${bx.toFixed(2)}px,${(hw / 2).toFixed(2)}px) rotateZ(${(-ba).toFixed(2)}deg) translateZ(${H / 2}px) rotateX(-90deg)`, hull.replace('180deg', '0deg'))
    // stern
    + f(H, W, `translateZ(${H / 2}px) rotateY(-90deg) translateZ(${cl / 2}px)`, dark)
    // cabin (white box)
    + f(cw, cd, `translateX(${cx.toFixed(2)}px) translateZ(${H + ch}px)`, '#ffffff')
    + f(cw, ch, `translateX(${cx.toFixed(2)}px) translateZ(${H + ch / 2}px) rotateX(90deg) translateZ(${cd / 2}px)`, 'linear-gradient(180deg,#f4efe6 0 30%,#3d5a80 30% 52%,#f4efe6 52%)')
    + f(cw, ch, `translateX(${cx.toFixed(2)}px) translateZ(${H + ch / 2}px) rotateX(-90deg) translateZ(${cd / 2}px)`, 'linear-gradient(0deg,#f4efe6 0 30%,#3d5a80 30% 52%,#f4efe6 52%)')
    + f(ch, cd, `translateX(${cx.toFixed(2)}px) translateZ(${H + ch / 2}px) rotateY(90deg) translateZ(${cw / 2}px)`, '#ddd6c6')
    + f(ch, cd, `translateX(${cx.toFixed(2)}px) translateZ(${H + ch / 2}px) rotateY(-90deg) translateZ(${cw / 2}px)`, '#ddd6c6')
    // funnel in the owner's colour
    + f(fs, fs, `translateX(${fxp.toFixed(2)}px) translateZ(${H + ch + fh}px)`, '#14161b')
    + f(fs, fh, `translateX(${fxp.toFixed(2)}px) translateZ(${H + ch + fh / 2}px) rotateX(90deg) translateZ(${fs / 2}px)`, `linear-gradient(180deg,#14161b 0 25%,${col} 25%)`)
    + f(fs, fh, `translateX(${fxp.toFixed(2)}px) translateZ(${H + ch + fh / 2}px) rotateX(-90deg) translateZ(${fs / 2}px)`, `linear-gradient(0deg,#14161b 0 25%,${col} 25%)`)
    + f(fh, fs, `translateX(${fxp.toFixed(2)}px) translateZ(${H + ch + fh / 2}px) rotateY(90deg) translateZ(${fs / 2}px)`, shade(col, 0.8))
    + f(fh, fs, `translateX(${fxp.toFixed(2)}px) translateZ(${H + ch + fh / 2}px) rotateY(-90deg) translateZ(${fs / 2}px)`, shade(col, 0.8))
    + `</div>`;
}

/** Old survey-map background: pale sketched land, blue-grey sea with engraved wave lines, soft vignette. */
function vintageBg(W: number, H: number, art: MapArt) {
  let land = '';
  for (const [d] of art.land) land += `<path d="${d}"/>`;
  return `<defs>
    <filter id="vpaper" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="4" result="n"/><feColorMatrix in="n" type="matrix" values="0 0 0 0 .35  0 0 0 0 .38  0 0 0 0 .42  0 0 0 .16 0"/><feComposite in2="SourceGraphic" operator="in"/><feBlend in="SourceGraphic" mode="multiply"/></filter>
    <filter id="vrelief" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".018 .03" numOctaves="3" seed="9"/><feColorMatrix type="matrix" values="0 0 0 0 .55  0 0 0 0 .62  0 0 0 0 .68  0 0 0 1.1 -.45"/><feComposite in2="SourceGraphic" operator="in"/></filter>
    <filter id="vcar" x="-10%" y="-30%" width="120%" height="170%"><feDropShadow dx=".3" dy=".7" stdDeviation=".35" flood-color="#2a1d10" flood-opacity=".45"/></filter>
    <pattern id="vwave" width="14" height="7" patternUnits="userSpaceOnUse"><path d="M0 4 q3.5 -2.4 7 0 t7 0" fill="none" stroke="#8fa9b6" stroke-width=".55" opacity=".55"/></pattern>
    <radialGradient id="vpin" cx=".38" cy=".35" r=".75"><stop offset="0" stop-color="#ffb27a"/><stop offset=".55" stop-color="#d0612a"/><stop offset="1" stop-color="#7a2f10"/></radialGradient>
    <radialGradient id="vvig" cx=".5" cy=".5" r=".75"><stop offset=".6" stop-color="#5b4a33" stop-opacity="0"/><stop offset="1" stop-color="#5b4a33" stop-opacity=".28"/></radialGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="${art.sea}"/>
  <rect width="${W}" height="${H}" fill="url(#vwave)"/>
  <g fill="none" stroke="#f3f1ea" stroke-width="7" stroke-linejoin="round" opacity=".55">${land}</g>
  <g fill="#eef0ea" stroke="none">${land}</g>
  <g fill="#eef0ea" filter="url(#vrelief)" opacity=".75">${land}</g>
  <g fill="none" stroke="#9db1bb" stroke-width=".7" stroke-dasharray="3 1.6" stroke-linejoin="round">${land}</g>
  <rect width="${W}" height="${H}" fill="#f4efe2" filter="url(#vpaper)" opacity=".9" style="mix-blend-mode:multiply"/>
  <rect width="${W}" height="${H}" fill="url(#vvig)"/>`;
}

/** Score track around the board: numbered squares 0–99 running clockwise from the top-left corner. */
function scoreFrame(W: number, H: number, P: number) {
  const n = 100;
  let cells = '';
  for (let i = 0; i < n; i++) {
    const { x, y, w, h, cx, cy } = trackCell(W, H, P, i);
    cells += `<rect x="${(x + 0.8).toFixed(1)}" y="${(y + 0.8).toFixed(1)}" width="${(w - 1.6).toFixed(1)}" height="${(h - 1.6).toFixed(1)}" rx="2" class="sq${i % 5 === 0 ? ' five' : ''}"/>`
      + `<text x="${cx.toFixed(1)}" y="${(cy + 3).toFixed(1)}" class="sqn">${i}</text>`;
  }
  return `<g class="frame"><rect x="${-P - 3}" y="${-P - 3}" width="${W + 2 * P + 6}" height="${H + 2 * P + 6}" rx="5" fill="#6b2a1d"/>`
    + `<rect x="${-P - 3}" y="${-P - 3}" width="${W + 2 * P + 6}" height="${H + 2 * P + 6}" rx="5" fill="none" stroke="#d9b36a" stroke-width="1.6"/>`
    + cells + '</g>';
}

/** Square i (0–99) of the score track. */
function trackCell(W: number, H: number, P: number, i: number) {
  const step = (2 * (W + H)) / 100;
  let d = i * step, x: number, y: number, horiz: boolean;
  if (d < W) { x = d; y = -P; horiz = true; }
  else if ((d -= W) < H) { x = W; y = d; horiz = false; }
  else if ((d -= H) < W) { x = W - d - step; y = H; horiz = true; }
  else { d -= W; x = -P; y = H - d - step; horiz = false; }
  const w = horiz ? step : P, h = horiz ? P : step;
  return { x, y, w, h, cx: x + w / 2, cy: y + h / 2 };
}

/** A scoring disc per player on the track (laps past 100 wrap around); discs on the same square stack. */
function scoreMarkers(W: number, H: number, P: number, scores: number[], colors: string[]) {
  const seen = new Map<number, number>();
  let out = '';
  scores.forEach((pts, seat) => {
    const i = ((Math.max(0, pts) % 100) + 100) % 100, k = seen.get(i) ?? 0;
    seen.set(i, k + 1);
    const c = trackCell(W, H, P, i);
    out += `<g class="smk"><circle cx="${c.cx.toFixed(1)}" cy="${(c.cy - k * 3.2).toFixed(1)}" r="7" fill="${colors[seat]}" stroke="#14161b" stroke-width="1.4"/>`
      + `<circle cx="${(c.cx - 2).toFixed(1)}" cy="${(c.cy - k * 3.2 - 2.2).toFixed(1)}" r="1.8" fill="#fff" opacity=".55"/></g>`;
  });
  return out;
}
