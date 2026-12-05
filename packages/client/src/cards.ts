import type { Card } from '@iron/rules';

export interface CardMeta { bg: string; ink: string; label: string; icon: string; tag: string }

/** Cargo card faces. Each has a colour, an icon and a letter tag so they read without colour vision. */
export const CARD: Record<Card | 'any', CardMeta> = {
  coal: { bg: '#34363c', ink: '#f4efe6', label: 'Coal', tag: 'C', icon: 'M5 16l3-7 5-2 5 4 1 5z' },
  timber: { bg: '#8b5a2b', ink: '#f4efe6', label: 'Timber', tag: 'T', icon: 'M4 9h13M4 15h13M17 9a3 3 0 0 1 0 6M4 9a3 3 0 0 0 0 6' },
  grain: { bg: '#e8b931', ink: '#14161b', label: 'Grain', tag: 'G', icon: 'M12 21V8M12 8c-3-1-3-4 0-5 3 1 3 4 0 5M12 13c-3 0-4-2-4-4M12 13c3 0 4-2 4-4M12 18c-3 0-4-2-4-4M12 18c3 0 4-2 4-4' },
  steel: { bg: '#9fb0bf', ink: '#14161b', label: 'Steel', tag: 'S', icon: 'M5 5h14M5 19h14M12 5v14M8 5v2M16 5v2M8 19v-2M16 19v-2' },
  citrus: { bg: '#f08a24', ink: '#14161b', label: 'Citrus', tag: 'O', icon: 'M12 4a8 8 0 1 0 0.01 0M12 4v16M4 12h16M6.3 6.3l11.4 11.4M17.7 6.3L6.3 17.7' },
  cattle: { bg: '#c43b2e', ink: '#f4efe6', label: 'Cattle', tag: 'K', icon: 'M4 6c1 3 3 4 5 4h6c2 0 4-1 5-4M8 10v5a4 4 0 0 0 8 0v-5M10 15h.01M14 15h.01' },
  mail: { bg: '#2f6fd6', ink: '#f4efe6', label: 'Mail', tag: 'M', icon: 'M3 6h18v12H3zM3 6l9 7 9-7' },
  produce: { bg: '#3a9a4f', ink: '#f4efe6', label: 'Produce', tag: 'P', icon: 'M5 19c0-8 5-13 14-14-1 9-6 14-14 14zM5 19l7-7' },
  engine: { bg: 'linear-gradient(135deg,#c43b2e 0%,#f08a24 20%,#e8b931 40%,#3a9a4f 60%,#2f6fd6 80%,#7d4bb3 100%)', ink: '#ffffff', label: 'Rainbow Engine', tag: 'W', icon: 'M4 17h16M6 17v-6h8v6M14 11V7h4v10M8 11V8M7 20a2 2 0 1 0 0.01 0M17 20a2 2 0 1 0 0.01 0' },
  any: { bg: '#d9d2c3', ink: '#14161b', label: 'Any colour', tag: '?', icon: '' },
};

export const SHIP_ICON = 'M3 14h18l-3 6H6zM12 3v11M12 4l6 8h-6';

/** A card face as HTML. `n` adds a count badge. */
export function cardHtml(c: Card | 'any', opts: { n?: number; ship?: 1 | 2; size?: 's' | 'm' | 'l'; help?: boolean; anim?: 'flip' | 'deal'; delay?: number } = {}) {
  const m = CARD[c];
  const icon = opts.ship ? SHIP_ICON : m.icon;
  const size = opts.size ?? 'm';
  const anim = opts.anim ? ` ${opts.anim}` : '';
  const dl = opts.delay ? `;animation-delay:${opts.delay}s` : '';
  return `<span class="cardf ${size}${anim}${c === 'engine' ? ' wild' : ''}" style="--bg:${m.bg};--ink:${m.ink}${dl}" title="${m.label}${opts.ship === 2 ? ' double ship' : opts.ship ? ' ship' : ''}">`
    + (icon ? `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icon}"/></svg>` : '')
    + (size !== 's' ? `<i class="cn tl">${m.tag}</i><i class="cn br">${m.tag}</i>` : '')
    + (opts.ship === 2 ? '<i class="x2">×2</i>' : '')
    + (opts.help && size === 's' ? `<i class="ltr">${m.tag}</i>` : '')
    + (opts.n !== undefined ? `<b class="cnt">${opts.n}</b>` : '')
    + '</span>';
}
