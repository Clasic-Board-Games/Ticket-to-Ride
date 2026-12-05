import { MAPS, type MapId } from '@iron/rules';
import { ART } from './maps/art.js';

const FILLS = ['#efe6cf', '#e4dcc2', '#f3ead8', '#ddd3b8', '#e9e1cb'];
const DARK_FILLS = ['#2c2547', '#30294d', '#282143', '#342c52', '#2e2749'];

/** Puts each map's land art in the page once, as a <symbol>, so every ticket card can reuse it. */
function ensureMiniArt(id: MapId) {
  const sid = `mm-${id}`;
  if (document.getElementById(sid)) return sid;
  const m = MAPS[id], art = ART[id], dark = art.theme === 'dark';
  const fills = dark ? DARK_FILLS : FILLS;
  let body = `<rect width="${m.W}" height="${m.H}" fill="${art.sea}"/>`;
  for (const [d, f] of art.land) body += `<path d="${d}" fill="${fills[f % 5]}" stroke="${dark ? '#4a4070' : '#b9ad90'}" stroke-width="1.5"/>`;
  let host = document.getElementById('mm-defs');
  if (!host) {
    host = document.createElement('div');
    host.id = 'mm-defs';
    host.setAttribute('aria-hidden', 'true');
    host.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
    document.body.append(host);
  }
  host.insertAdjacentHTML('beforeend', `<svg width="0" height="0"><symbol id="${sid}" viewBox="0 0 ${m.W} ${m.H}">${body}</symbol></svg>`);
  return sid;
}

export interface TicketCardOpts {
  mapId: MapId;
  /** City indices: 2 for a normal ticket, more for a tour (in order). */
  cities: number[];
  names: string[];
  pts: string;
  kind?: string;
  state: 'offer-on' | 'offer-off' | 'done' | 'open';
  note: string;
  /** Extra attributes for the root element (data-keep etc.). */
  attrs?: string;
  tag?: 'button' | 'div';
  /** Deal-in animation, staggered by this index. */
  deal?: number;
  /** Makes the mini map its own button (e.g. "show on the map") with these attributes. */
  mapAttrs?: string;
  /** Makes the name strip its own button (e.g. keep / return) with these attributes. */
  infoAttrs?: string;
}

/** A route ticket drawn as a card: a mini map with the route marked, the city names and the points. */
export function ticketCard(o: TicketCardOpts) {
  const m = MAPS[o.mapId], sid = ensureMiniArt(o.mapId), dark = ART[o.mapId].theme === 'dark';
  const pts = o.cities.map(i => m.cities[i]).filter(Boolean);
  const k = m.W / 975;
  // Frame the route: zoom the mini map onto the ticket's cities with some margin, keeping the card's shape.
  const xs = pts.map(c => c.x), ys = pts.map(c => c.y);
  const pad = 70 * k, aspect = 1.6;
  let x0 = Math.min(...xs) - pad, x1 = Math.max(...xs) + pad, y0 = Math.min(...ys) - pad, y1 = Math.max(...ys) + pad;
  let w = x1 - x0, h = y1 - y0;
  if (w / h < aspect) { const nw = h * aspect; x0 -= (nw - w) / 2; w = nw; } else { const nh = w / aspect; y0 -= (nh - h) / 2; h = nh; }
  if (w > m.W) { w = m.W; h = w / aspect; }
  x0 = Math.max(0, Math.min(m.W - w, x0)); y0 = Math.max(0, Math.min(m.H - h, y0));
  const s = w / 975;
  const ink = dark ? '#f1ecff' : '#14161b';
  const dots = m.cities.map(c => `<circle cx="${c.x}" cy="${c.y}" r="${(4.5 * s * 1.6).toFixed(1)}" fill="${dark ? '#8f86b5' : '#9a917e'}"/>`).join('');
  const line = pts.length > 1
    ? `<polyline points="${pts.map(c => `${c.x},${c.y}`).join(' ')}" fill="none" stroke="#ff5a36" stroke-width="${(14 * s).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="${(26 * s).toFixed(1)} ${(16 * s).toFixed(1)}"/>`
    : '';
  const ends = pts.map((c, i) => `<circle cx="${c.x}" cy="${c.y}" r="${((i === 0 || i === pts.length - 1 ? 22 : 15) * s).toFixed(1)}" fill="#f4efe6" stroke="${ink}" stroke-width="${(7 * s).toFixed(1)}"/>`).join('');
  const labels = pts.map((c, i) => (i === 0 || i === pts.length - 1)
    ? `<text x="${c.x}" y="${(c.y - 34 * s).toFixed(1)}" font-size="${(50 * s).toFixed(1)}" class="mml">${esc(o.names[i])}</text>` : '').join('');
  const tag = o.tag ?? 'div';
  const cls = `tcard ${o.state}${o.kind === 'long' ? ' long' : ''}${o.deal !== undefined ? ' deal' : ''}`;
  const st = o.deal !== undefined ? ` style="animation-delay:${(o.deal * 0.14).toFixed(2)}s"` : '';
  return `<${tag} class="${cls}"${st} ${o.attrs ?? ''}>`
    + (o.mapAttrs ? `<button type="button" class="tmap" ${o.mapAttrs}>` : '')
    + `<svg class="mm" viewBox="${x0.toFixed(1)} ${y0.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}" aria-hidden="true"><use href="#${sid}" width="${m.W}" height="${m.H}"/>${dots}${line}${ends}${labels}</svg>`
    + (o.mapAttrs ? '<i class="tshow">Show on map</i></button>' : '')
    + (o.pts ? `<b class="tpts">${o.pts}</b>` : '')
    + (o.kind === 'long' ? '<i class="tbadge">LONG</i>' : o.kind === 'tour' ? '<i class="tbadge">TOUR</i>' : '')
    + (o.state === 'done' ? '<i class="tstamp">DONE</i>' : '')
    + (o.infoAttrs
      ? `<button type="button" class="tinfo" ${o.infoAttrs}><b>${o.names.map(esc).join(' → ')}</b><small>${esc(o.note)}</small></button>`
      : `<span class="tinfo"><b>${o.names.map(esc).join(' → ')}</b><small>${esc(o.note)}</small></span>`)
    + `</${tag}>`;
}

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
