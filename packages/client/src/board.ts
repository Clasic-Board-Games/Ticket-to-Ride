import { MAPS, kindOf, type MapData, type MapId, type Rules } from '@iron/rules';
import { CARD } from './cards.js';
import { ART } from './maps/art.js';

const NS = 'http://www.w3.org/2000/svg';
const FILLS = ['#efe6cf', '#e4dcc2', '#f3ead8', '#ddd3b8', '#e9e1cb'];

export interface BoardState {
  rules: Rules;
  claimed: (number | null)[];
  colors: string[];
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
}

/**
 * The map: an SVG with land, routes and cities, plus pan (drag), zoom (wheel, pinch, buttons) and taps.
 * Static art is drawn once per map; routes and markers are redrawn on every update.
 */
export class Board {
  svg: SVGSVGElement;
  private vp: SVGGElement;
  private routesG: SVGGElement;
  private citiesG: SVGGElement;
  private map: MapData | null = null;
  private mapId: MapId | null = null;
  private view = { s: 1, tx: 0, ty: 0 };
  private ptrs = new Map<number, { x: number; y: number }>();
  private moved = 0;
  private pinch: { d: number; s: number; cx: number; cy: number; tx: number; ty: number } | null = null;
  /** Extra space kept clear at the bottom (hand bar) when fitting. */
  padBottom = 0;

  constructor(private host: HTMLElement, private onRoute: (i: number) => void, private onCity: (i: number) => void) {
    this.svg = document.createElementNS(NS, 'svg');
    this.svg.setAttribute('class', 'board');
    this.svg.setAttribute('role', 'img');
    this.vp = document.createElementNS(NS, 'g');
    this.routesG = document.createElementNS(NS, 'g');
    this.citiesG = document.createElementNS(NS, 'g');
    this.svg.append(this.vp);
    host.append(this.svg);
    this.wire();
    new ResizeObserver(() => this.fit()).observe(host);
  }

  setMap(id: MapId) {
    if (this.mapId === id) return;
    this.mapId = id;
    const m = (this.map = MAPS[id]), art = ART[id];
    this.svg.setAttribute('aria-label', `${m.name} map`);
    this.host.classList.toggle('dark', art.theme === 'dark');
    this.host.style.background = art.sea;
    let bg = `<rect width="${m.W}" height="${m.H}" fill="${art.sea}"/>`;
    for (const [d, f] of art.land) bg += `<path d="${d}" fill="${FILLS[f % 5]}" stroke="#a89c80" stroke-width=".8" stroke-linejoin="round"/>`;
    if (art.decor) bg += art.decor;
    if (art.title && !art.decor) bg += `<text x="24" y="${m.H - 18}" class="mtitle">${art.title}</text>`;
    this.vp.innerHTML = `<g class="art">${bg}</g>`;
    this.vp.append(this.routesG, this.citiesG);
    this.fit();
  }

  fit() {
    if (!this.map) return;
    const w = this.host.clientWidth, h = this.host.clientHeight - this.padBottom;
    if (!w || !h) return;
    const s = Math.min(w / (this.map.W + 10), h / (this.map.H + 10));
    this.view = { s, tx: (w - this.map.W * s) / 2, ty: (h - this.map.H * s) / 2 };
    this.apply();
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
    if (!this.map) return 1;
    return Math.min(this.host.clientWidth / (this.map.W + 10), (this.host.clientHeight - this.padBottom) / (this.map.H + 10)) * 0.9;
  }

  private apply() {
    const v = this.view;
    this.vp.setAttribute('transform', `translate(${v.tx.toFixed(1)} ${v.ty.toFixed(1)}) scale(${v.s.toFixed(4)})`);
    this.svg.classList.toggle('zoomed', v.s > this.minScale() * 1.6);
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
        if (this.moved > 6) { el.setPointerCapture?.(e.pointerId); this.view.tx += dx; this.view.ty += dy; this.apply(); }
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

  update(st: BoardState) {
    const m = this.map;
    if (!m) return;
    const art = ART[m.id], dark = art.theme === 'dark';
    const edge = dark ? '#efe9ff' : '#14161b';
    const R = m.cities.length > 60 ? 4.5 : m.cities.length > 30 ? 5.5 : 7;
    const carH = m.cities.length > 60 ? 6 : 8;
    let rs = '';
    m.routes.forEach((e, i) => {
      const A = m.cities[e.a], B = m.cities[e.b];
      const dx = B.x - A.x, dy = B.y - A.y, L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L;
      const off = e.twin >= 0 ? (i < e.twin ? -1 : 1) * (carH * 0.55) : 0, inset = R + 1.5;
      const x1 = A.x - uy * off + ux * inset, y1 = A.y + ux * off + uy * inset;
      const len = L - 2 * inset, seg = len / e.len, ang = (Math.atan2(dy, dx) * 180) / Math.PI;
      const owner = st.claimed[i], kind = kindOf(st.rules, e);
      const fill = owner !== null ? st.colors[owner] : CARD[e.color].bg;
      const sel = st.selected === i, last = st.lastRoute === i && owner !== null;
      let cars = '';
      for (let k = 0; k < e.len; k++) {
        const cx = k * seg + 0.8, w = seg - 1.6;
        const gold = kind === 'ferry' && owner === null && k < e.locos;
        if (kind === 'ship') cars += `<ellipse cx="${(cx + w / 2).toFixed(1)}" cy="0" rx="${(w / 2).toFixed(1)}" ry="${(carH / 2).toFixed(1)}" fill="${fill}" stroke="${edge}" stroke-width="1"/>`;
        else cars += `<rect x="${cx.toFixed(1)}" y="${(-carH / 2).toFixed(1)}" width="${w.toFixed(1)}" height="${carH}" rx="1.2" fill="${gold ? '#e8a91c' : fill}" stroke="${edge}" stroke-width="${kind === 'tunnel' ? 1.2 : 0.9}"${kind === 'tunnel' ? ' stroke-dasharray="2 1.4"' : ''}/>`;
        if (owner !== null) cars += kind === 'ship'
          ? `<circle cx="${(cx + w / 2).toFixed(1)}" cy="0" r="${(carH / 5).toFixed(1)}" fill="#fff" opacity=".9"/>`
          : `<rect x="${(cx + w * 0.3).toFixed(1)}" y="${(-carH / 2 + 1.6).toFixed(1)}" width="${(w * 0.4).toFixed(1)}" height="${(carH - 3.2).toFixed(1)}" rx="1" fill="#fff" opacity=".85"/>`;
        if (kind === 'pair') cars += `<rect x="${cx.toFixed(1)}" y="-.8" width="${w.toFixed(1)}" height="1.6" fill="${edge}" opacity=".7"/>`;
        if (st.help && owner === null && e.color !== 'any' && seg > 9) cars += `<text x="${(cx + w / 2).toFixed(1)}" y="${(carH / 2 - 1.6).toFixed(1)}" class="ltr" fill="${CARD[e.color].ink}">${CARD[e.color].tag}</text>`;
      }
      rs += `<g transform="translate(${x1.toFixed(1)} ${y1.toFixed(1)}) rotate(${ang.toFixed(2)})" class="rt${owner !== null ? ' own' : ''}${sel ? ' sel' : ''}${last ? ' last' : ''}">`
        + (sel || last ? `<rect x="-2" y="${(-carH / 2 - 2.5).toFixed(1)}" width="${(len + 4).toFixed(1)}" height="${carH + 5}" rx="3" class="glow"/>` : '')
        + cars + `<rect data-r="${i}" x="0" y="-8" width="${len.toFixed(1)}" height="16" fill="transparent" class="hit"><title>${A.name} to ${B.name}, ${e.len}</title></rect></g>`;
    });
    this.routesG.innerHTML = rs;

    const groupRing: Record<string, string> = { '2': '#2f6fd6', '3': '#c43b2e', f: '#3a9a4f', s: '#2f6fd6', c: '#e8a91c', m: '#b48cff', g: '#9fb0bf', '1': '#2f6fd6' };
    let cs = '';
    m.cities.forEach((c, i) => {
      const ring = st.ticketCities.has(i) ? '#ff5a36' : groupRing[c.tag];
      const pick = st.pickCities?.has(i);
      cs += `<g class="city${pick ? ' pick' : ''}">`
        + (ring ? `<circle cx="${c.x}" cy="${c.y}" r="${R + 2.6}" fill="none" stroke="${ring}" stroke-width="${st.ticketCities.has(i) ? 2.6 : 1.6}"/>` : '')
        + `<circle cx="${c.x}" cy="${c.y}" r="${R}" class="dot"/>`
        + (st.stationAt[i] !== undefined ? `<rect x="${c.x + 3}" y="${c.y - 14}" width="9" height="9" transform="rotate(45 ${c.x + 7.5} ${c.y - 9.5})" fill="${st.colors[st.stationAt[i]]}" stroke="#f4efe6" stroke-width="1.5"/>` : '')
        + (st.harborAt[i] !== undefined ? `<rect x="${c.x + 3}" y="${c.y - 17}" width="12" height="12" rx="3" fill="${st.colors[st.harborAt[i]]}" stroke="#f4efe6" stroke-width="1.5"/><text x="${c.x + 9}" y="${c.y - 8}" class="hl">H</text>` : '')
        + `<text x="${c.x}" y="${c.y + R + 9}" class="lab">${c.name}</text>`
        + (pick ? `<circle cx="${c.x}" cy="${c.y}" r="13" class="pickr"/>` : '')
        + `<circle data-c="${i}" cx="${c.x}" cy="${c.y}" r="${pick ? 15 : R + 4}" fill="transparent"><title>${c.name}</title></circle></g>`;
    });
    this.citiesG.innerHTML = cs;
  }

  routeCenter(i: number) {
    const e = this.map!.routes[i], A = this.map!.cities[e.a], B = this.map!.cities[e.b];
    return { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 };
  }
}
