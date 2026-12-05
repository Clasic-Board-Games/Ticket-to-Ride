import type { Card } from '@iron/rules';

export interface CardMeta { bg: string; ink: string; label: string; icon: string; tag: string }

/** Train card faces: plain colours like the real game (8 colours + a rainbow wild). The internal keys are old
 *  cargo names kept so map data and saved games stay valid; players only ever see the colour. `tag` is a colour
 *  initial shown only when the table's helper option is on. */
export const CARD: Record<Card | 'any', CardMeta> = {
  coal: { bg: '#26282d', ink: '#f4efe6', label: 'Black', tag: 'K', icon: '' },
  timber: { bg: '#9b4fc4', ink: '#ffffff', label: 'Purple', tag: 'P', icon: '' },
  grain: { bg: '#f2c230', ink: '#14161b', label: 'Yellow', tag: 'Y', icon: '' },
  steel: { bg: '#f7f4ec', ink: '#14161b', label: 'White', tag: 'W', icon: '' },
  citrus: { bg: '#f0861f', ink: '#14161b', label: 'Orange', tag: 'O', icon: '' },
  cattle: { bg: '#d2352a', ink: '#ffffff', label: 'Red', tag: 'R', icon: '' },
  mail: { bg: '#2e6fe0', ink: '#ffffff', label: 'Blue', tag: 'B', icon: '' },
  produce: { bg: '#2f9e4a', ink: '#ffffff', label: 'Green', tag: 'G', icon: '' },
  engine: { bg: 'linear-gradient(135deg,#d2352a 0%,#f0861f 20%,#f2c230 40%,#2f9e4a 60%,#2e6fe0 80%,#9b4fc4 100%)', ink: '#ffffff', label: 'Rainbow', tag: '*', icon: '' },
  any: { bg: '#8f9296', ink: '#ffffff', label: 'Grey (any one colour)', tag: '?', icon: '' },
};

export const SHIP_ICON = 'M3 14h18l-3 6H6zM12 3v11M12 4l6 8h-6';

/** A card face as HTML. `n` adds a count badge. */
export function cardHtml(c: Card | 'any', opts: { n?: number; ship?: 1 | 2; size?: 's' | 'm' | 'l'; help?: boolean; anim?: 'flip' | 'deal'; delay?: number } = {}) {
  const m = CARD[c];
  const icon = opts.ship ? SHIP_ICON : m.icon;
  const size = opts.size ?? 'm';
  const anim = opts.anim ? ` ${opts.anim}` : '';
  const dl = opts.delay ? `;animation-delay:${opts.delay}s` : '';
  return `<span class="cardf ${size}${anim}${c === 'engine' ? ' wild' : c === 'steel' ? ' light' : ''}" style="--bg:${m.bg};--ink:${m.ink}${dl}" title="${m.label}${opts.ship === 2 ? ' double ship' : opts.ship ? ' ship' : ''}">`
    + (icon ? `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icon}"/></svg>` : '')
    + (opts.ship === 2 ? '<i class="x2">×2</i>' : '')
    + (opts.help && size === 's' ? `<i class="ltr">${m.tag}</i>` : '')
    + (opts.n !== undefined ? `<b class="cnt">${opts.n}</b>` : '')
    + '</span>';
}
