import type { Room } from 'colyseus.js';
import {
  BOT_LEVELS, MAPS, MODES, ROUTE_POINTS, cardColors, shipColors, kindOf, paymentFor, shipColor, shipValue,
  type Card, type Color, type GameView, type Route, type ShipKey,
} from '@iron/rules';
import { Board } from './board.js';
import { gameLook, onLooksChange, shade, tableTheme, wantLooks } from './cosmetics.js';
import { ticketCard } from './tickets.js';
import { CARD, cardHtml } from './cards.js';
import { forget, net, remember, type ChatLine, type TableInfo } from './net.js';
import { app, seatColors } from './state.js';
import { $, $$, ask, closeModal, esc, toast } from './ui.js';
import { voice } from './voice.js';
import { AvDock } from './av-dock.js';
import { bridge } from './launcher-bridge.js';
import { turnAlerts } from './launcher-turn.js';
import { rankDelta, rankTag } from './rank-badge.js';

let room: Room | null = null;
let T: TableInfo | null = null;
let board: Board | null = null;
let chat: ChatLine[] = [];
let ratings: any = null;
let result: any = null;
let resultShown = '';
let voiceTried = '';
let lastLogAt = 0;

/** Local UI state: what the player is looking at or about to do. Never sent until they confirm. */
const ui = {
  sel: null as number | null,
  pay: null as Color | 'engine' | null,
  pick: null as 'station' | 'harbor' | null,
  city: null as number | null,
  cityPay: null as Color | 'engine' | null,
  tab: 'train' as 'train' | 'ship',
  tickets: false,
  keep: new Set<number>(),
  offerKey: '',
  split: 20,
  /** Last cards seen, to animate what changed (market flips, cards dealt to the hand, new ticket offers). */
  seenFaceUp: null as (string | null)[] | null,
  seenShipUp: null as (string | null)[] | null,
  seenHand: null as Record<string, number> | null,
  dealtOffer: '',
  /** Running card animations: key -> start time and delay. Kept ~1s so re-renders don't restart or cut them. */
  anims: {} as Record<string, { t: number; d: number }>,
  /** Size of the ticket cards under Draw cards: 0 small, 1 medium, 2 large. Remembered per device. */
  tixSize: Math.max(0, Math.min(2, Number(localStorage.getItem('ih-tix') ?? 0) || 0)),
};
/** Start (or keep) a card animation for `key`. Returns the options for cardHtml while it runs. */
function animFor(key: string, start: boolean, anim: 'flip' | 'deal', delay: number) {
  const now = Date.now(), a = ui.anims[key];
  if (start) ui.anims[key] = { t: now, d: a && now - a.t < 1100 ? a.d : delay };
  const cur = ui.anims[key];
  if (!cur) return {};
  if (now - cur.t > 1100) { delete ui.anims[key]; return {}; }
  return { anim, delay: cur.d };
}
const motionOk = () => !(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);

const V = () => T?.view ?? null;
const you = () => (T?.you ?? null) as number | null;
const kids = (v: GameView) => MODES[v.rules.mode].kids;
const canAct = () => !!V()?.you?.canAct && T?.status === 'playing';
const myTurn = () => { const v = V(); return !!v && canAct() && v.cur === you() && v.phase.k === 'turn'; };
const fresh = () => { const v = V(); return myTurn() && v!.phase.k === 'turn' && v!.phase.drawn === 0; };
const colors = () => (V() ? seatColors(V()!.players.length, you()) : []);
/** Each seat's Iron Horizon train set from the launcher Locker (null = the normal cars), and the host's table theme. */
function trains(): (string[] | null)[] {
  if (!T) return [];
  wantLooks(T.seats.filter(s => s && !s.bot).map(s => s.id));
  tableTheme(T.seats.find(s => s && s.host && !s.bot)?.id, (t, felt) => `#mapHost.b3d { background: radial-gradient(ellipse at 50% 25%, ${shade(felt, 0.15)} 0%, ${felt} 55%, ${shade(t.room, -0.45)} 100%) !important; }`);
  return T.seats.map(s => { const g = s && !s.bot ? gameLook(s.id) : null; return g && g.a.length >= 2 ? g.a.map(String) : null; });
}
onLooksChange(() => { if (T?.view) renderBoard(T.view); });
const help = () => !!app.settings.game.colorHelp;
/** Replace an element's HTML only when it changed, so a tap in progress isn't lost to a re-render. */
function put(sel: string, html: string) { const el = $(sel); if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; } }
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

export const currentRoom = () => room;
export const inTable = () => !!room;

/* ------------------------------------------------------------------ joining */

export async function enter(r: Room) {
  if (room && room !== r) await leave(false);
  room = r; T = null; chat = []; ratings = null; result = null; resultShown = ''; voiceTried = ''; lastLogAt = 0;
  resetUi();
  remember(r);
  r.onMessage('table', (t: TableInfo) => { T = t; render(); });
  r.onMessage('chat', (l: ChatLine) => { chat.push(l); chat = chat.slice(-200); renderChat(); });
  r.onMessage('chatHistory', (ls: ChatLine[]) => { chat = ls; renderChat(); });
  r.onMessage('error', (m: string) => toast(m));
  r.onMessage('notice', (m: string) => toast(m));
  r.onMessage('result', (res: any) => { result = res; showResult(); });
  r.onMessage('ratings', (rr: any) => { ratings = rr; if (resultShown) showResult(true); });
  r.onMessage('pong', () => {});
  r.onLeave(code => {
    if (room !== r) return;
    room = null; T = null; forget(); bridge.setTable(null); void voice.leave();
    if (code === 4001) toast('The host removed you from the table.');
    else if (code > 1000) toast('Disconnected from the table.');
    renderEmpty();
  });
  location.hash = 'play';
}

export async function leave(goLobby = true) {
  turnAlerts.report(null);
  const r = room;
  room = null; T = null; forget(); bridge.setTable(null);
  await voice.leave();
  closeModal();
  if (r) await r.leave(true).catch(() => {});
  renderEmpty();
  if (goLobby) location.hash = 'lobby';
}

export async function tryResume() {
  const r = await net.resume();
  if (r) await enter(r);
  return !!r;
}

function resetUi() {
  ui.sel = null; ui.pay = null; ui.pick = null; ui.city = null; ui.cityPay = null; ui.tickets = false; ui.offerKey = '';
}

function renderEmpty() {
  $('#empty').hidden = false; $('#waiting').hidden = true; $('#game').classList.add('idle');
  $('#sheet').hidden = true;
  document.body.classList.remove('talk');
}

/* ------------------------------------------------------------------ voice */

/** The table's voice key while this player is seated at a game in progress. */
const voiceSeat = () => (T && !T.spectator && T.you !== null && T.status === 'playing' ? `table:${T.roomId}` : null);
let dock: AvDock | null = null;

async function syncVoice() {
  if (!T || T.spectator || T.you === null) { if (voice.key.startsWith('table:')) await voice.leave(); renderMic(); return; }
  const key = `table:${T.roomId}`;
  if (T.status === 'playing' && voice.key !== key && voiceTried !== key) {
    voiceTried = key; // one attempt per table, so a server without voice isn't asked on every move
    await dock?.connect(false); // the MIC and CAM buttons try again
  }
  renderMic();
}

function renderMic() { dock?.render(); }

/* ------------------------------------------------------------------ render */

function render() {
  if (!T) return;
  $('#empty').hidden = true;
  $('#game').classList.remove('idle');
  renderWaiting();
  void syncVoice();
  const v = T.view;
  if (!v) { $('#sheet').hidden = true; return; }
  if (!board) {
    board = new Board($('#mapHost'), onRoute, onCity);
    board.set3d(localStorage.getItem('ih-3d') !== '0');
    viewLabel();
  }
  board.setMap(v.rules.map);
  document.body.classList.toggle('kids', kids(v));
  $('#game').classList.toggle('dark', v.rules.map === 'haunted');
  $('#game').classList.toggle('spectate', !!T.spectator);
  // Forget local choices that no longer make sense.
  if (ui.sel !== null && v.claimed[ui.sel] !== null) { ui.sel = null; ui.pay = null; }
  if (!fresh()) { ui.pick = null; ui.city = null; }
  renderRail(v);
  renderBoard(v);
  renderHand(v);
  renderSide(v);
  renderSideTickets(v);
  renderSheet(v);
  renderLog(v);
  if (v.phase.k === 'over' && result) showResult();
}

function viewLabel() {
  const b = document.getElementById('viewBtn');
  if (!b || !board) return;
  b.textContent = board.is3d ? '2D' : '3D';
  b.setAttribute('aria-label', board.is3d ? 'Switch to the flat map' : 'Switch to the 3D table');
}

function renderBoard(v: GameView) {
  const map = MAPS[v.rules.map];
  const ticketCities = new Set<number>();
  v.you?.tickets.forEach(t => { if (!t.ok) t.c.forEach(c => ticketCities.add(c)); });
  let pickCities: Set<number> | null = null;
  if (ui.pick && fresh()) {
    pickCities = new Set();
    map.cities.forEach((c, i) => {
      if (ui.pick === 'station' && v.stationAt[i] === undefined) pickCities!.add(i);
      if (ui.pick === 'harbor' && c.tag === '1' && v.harborAt[i] === undefined && map.routes.some((e, r) => v.claimed[r] === you() && (e.a === i || e.b === i))) pickCities!.add(i);
    });
  }
  board!.padBottom = T!.spectator ? 0 : 62;
  board!.update({
    rules: v.rules, claimed: v.claimed, colors: colors(), trains: trains(), stationAt: v.stationAt, harborAt: v.harborAt,
    selected: ui.sel, lastRoute: v.lastRoute, ticketCities, pickCities, help: help(), scores: v.players.map(p => p.points),
  });
  $('#hint').textContent = hintText(v);
}

function hintText(v: GameView) {
  const ph = v.phase, M = MODES[v.rules.mode];
  if (T!.status === 'over' || ph.k === 'over') return 'Game over.';
  if (ph.k === 'split') return v.you?.canAct ? 'Split your 60 pieces between trains and ships.' : 'Waiting for everyone to split their pieces…';
  if (ph.k === 'tickets' && ph.setup) return v.you?.offer ? 'Pick the tickets you want to keep.' : 'Waiting for everyone to pick tickets…';
  if (ui.pick) return ui.pick === 'station' ? 'Tap a city to build a station there.' : 'Tap a port next to one of your routes to build a harbor.';
  if (myTurn()) {
    if (ph.k === 'turn' && ph.drawn > 0) return 'Draw one more card (not a face-up Rainbow).';
    return M.kids ? 'Your turn! Tap a route to claim it, or draw 2 cards.' : 'Your turn: tap a route to claim it, draw cards, or draw tickets.';
  }
  const last = v.log[v.log.length - 1];
  const who = v.players[v.actor];
  return `${who ? `${who.name} is playing.` : ''} ${last && last.seat >= 0 ? last.text : ''}`.trim();
}

function renderRail(v: GameView) {
  const cols = colors(), M = MODES[v.rules.mode], over = v.phase.k === 'over';
  const pill = $('#turnPill');
  pill.textContent = over ? 'Game over' : T!.spectator ? 'Watching' : myTurn() || v.you?.canAct ? 'Your turn' : `${v.players[v.actor]?.name ?? ''}'s turn`;
  pill.className = 'pill' + (myTurn() || v.you?.canAct ? ' go' : '');
  turnAlerts.report(!over && T!.status === 'playing' && v.phase.k === 'turn' && v.players[v.cur] ? { key: v.cur, isMe: myTurn(), name: v.players[v.cur].name } : null);
  $('#modeName').textContent = M.label;
  put('#players', v.players.map((p, i) => {
    const s = T!.seats[i];
    const status = s && !s.bot && (!s.connected || s.autopilot) ? `<em>${s.autopilot ? 'bot playing' : 'reconnecting'}</em>` : '';
    const pieces = v.rules.mode === 'anchor' ? `${p.trains}🚂 ${p.boats}⛴` : plural(p.trains, 'train');
    const score = M.kids ? `${p.done}/${M.goal}` : String(p.points);
    return `<div class="pl${i === v.cur && !over ? ' cur' : ''}${i === you() ? ' me' : ''}${p.choosing ? ' choosing' : ''}" style="--pc:${cols[i]}">
      <span class="bar"></span><span class="pn"><b title="${esc(p.name)}${p.bot ? ` (${BOT_LEVELS[p.level as 0]} bot)` : ''}">${rankTag(p.bot ? null : p.id)}${esc(i === you() ? 'You' : p.name)}${p.bot ? ` <i>${BOT_LEVELS[p.level as 0]}</i>` : ''}</b>
      <small>${pieces}</small>
      <small>${plural(p.handCount + p.shipCount, 'card')} · ${p.ticketCount} tix${v.rules.stations ? ` · ${p.stations}◆` : ''}${v.rules.harbors ? ` · ${p.harbors}H` : ''}</small>${status}</span>
      <b class="sc">${score}</b></div>`;
  }).join(''));
  const mine = v.you?.tickets ?? [];
  $('#ticketsBtn').textContent = T!.spectator ? 'Rules' : `Tickets ${mine.filter(t => t.ok).length}/${mine.length}`;
}

function renderHand(v: GameView) {
  const me = v.you;
  $('#handbar').hidden = !me;
  if (!me) return;
  const anchor = v.rules.mode === 'anchor';
  const trainN = Object.values(me.hand).reduce((a, b) => a + b, 0);
  const shipN = Object.values(me.ships).reduce((a, b) => a + (b ?? 0), 0);
  put('#handTabs', anchor
    ? `<button data-tab="train" class="${ui.tab === 'train' ? 'on' : ''}">TRAINS ${trainN}</button><button data-tab="ship" class="${ui.tab === 'ship' ? 'on' : ''}">SHIPS ${shipN}</button>`
    : `<span class="hlbl">HAND<b>${trainN}</b></span>`);
  // Cards whose count went up since the last render get dealt in.
  const seen = ui.seenHand, now: Record<string, number> = { ...me.hand, ...Object.fromEntries(Object.entries(me.ships).map(([k, n]) => [`s:${k}`, n ?? 0])) };
  ui.seenHand = now;
  let order = 0;
  const deal = (key: string) => animFor(`h:${key}`, !!seen && motionOk() && (now[key] ?? 0) > (seen[key] ?? 0), 'deal', 0.08 * order++);
  let html = '';
  if (!anchor || ui.tab === 'train') {
    for (const c of [...cardColors(v.rules), 'engine'] as Card[]) if (me.hand[c]) html += cardHtml(c, { n: me.hand[c], help: help(), ...deal(c) });
  } else {
    for (const c of shipColors(v.rules)) for (const k of [c, `${c}2`] as ShipKey[]) if (me.ships[k]) html += cardHtml(c, { n: me.ships[k], ship: shipValue(k) as 1 | 2, help: help(), ...deal(`s:${k}`) });
    if (me.hand.engine) html += cardHtml('engine', { n: me.hand.engine, help: help(), ...deal('engine') });
  }
  put('#hand', html || '<span class="note">No cards yet</span>');
}

function renderSide(v: GameView) {
  const ph = v.phase, M = MODES[v.rules.mode];
  const turn = myTurn(), drawn = ph.k === 'turn' ? ph.drawn : 0;
  $('#drawText').textContent = !turn ? (T!.spectator ? 'Watching' : 'Wait for your turn') : M.kids ? 'Take 2 from the top' : drawn ? 'Pick 1 more' : 'Pick 2 (a Rainbow face up counts as 2)';
  if (M.kids) {
    put('#market', `<button class="draw2" data-draw="deck" ${turn ? '' : 'disabled'}>DRAW 2<small>from the top · ${v.deck} left</small></button>`);
  } else {
    // A face-up slot that changed since the last render flips over.
    const prevUp = ui.seenFaceUp, prevShip = ui.seenShipUp;
    ui.seenFaceUp = v.faceUp.slice(); ui.seenShipUp = v.shipFaceUp.slice();
    const flip = (prev: (string | null)[] | null, c: string | null, i: number, pre = 'f') => (c ? animFor(`${pre}:${i}:${c}`, !!prev && prev[i] !== c && motionOk(), 'flip', 0.06 * i) : {});
    const row = v.faceUp.map((c, i) => `<button class="mk" data-fu="${i}" ${turn && c && !(c === 'engine' && drawn) ? '' : 'disabled'} aria-label="Take ${c ? CARD[c].label : 'empty'}">${c ? cardHtml(c, { size: 'l', help: help(), ...flip(prevUp, c, i) }) : ''}</button>`).join('');
    let html = `<div class="mkrow">${row}<button class="mk deck" data-draw="deck" ${turn && v.deck ? '' : 'disabled'}><span class="cback"></span><b>DECK</b><small>${v.deck}</small></button></div>`;
    if (v.rules.mode === 'anchor') {
      const srow = v.shipFaceUp.map((k, i) => `<button class="mk" data-sfu="${i}" ${turn && k ? '' : 'disabled'} aria-label="Take ship card">${k ? cardHtml(shipColor(k), { size: 'l', ship: shipValue(k) as 1 | 2, help: help(), ...flip(prevShip, k, i, 's') }) : ''}</button>`).join('');
      html += `<div class="lbl sub">SHIPS</div><div class="mkrow">${srow}<button class="mk deck" data-draw="ship" ${turn && v.shipDeck ? '' : 'disabled'}><span class="cback"></span><b>SHIPS</b><small>${v.shipDeck}</small></button></div>`;
    }
    put('#market', html);
  }
  const can = fresh();
  const acts: string[] = [];
  if (M.kids) acts.push(`<button data-act="swap" ${can ? '' : 'disabled'}>Swap my tickets</button>`);
  else acts.push(`<button data-act="tickets" ${can && v.ticketDeck ? '' : 'disabled'}>Draw tickets <small>${v.ticketDeck} left</small></button>`);
  const me = v.you ? v.players[v.you.seat] : null;
  if (v.rules.mode === 'oldworld' && v.rules.stations) acts.push(`<button data-act="station" class="${ui.pick === 'station' ? 'on' : ''}" ${can && me && me.stations ? '' : 'disabled'}>Build a station <small>${me?.stations ?? 0} left</small></button>`);
  if (v.rules.mode === 'anchor' && v.rules.harbors) acts.push(`<button data-act="harbor" class="${ui.pick === 'harbor' ? 'on' : ''}" ${can && me && me.harbors ? '' : 'disabled'}>Build a harbor <small>${me?.harbors ?? 0} left</small></button>`);
  if (v.rules.mode === 'anchor') acts.push(`<button data-act="exchange" ${can ? '' : 'disabled'}>Swap pieces</button>`);
  if (turn && !v.deck && !v.faceUp.some(Boolean) && !v.ticketDeck) acts.push('<button data-act="pass">Pass</button>');
  if (v.finalTurns !== null && v.phase.k !== 'over') acts.push(`<p class="final">Final round: ${plural(v.finalTurns, 'turn')} left</p>`);
  put('#actions', T!.spectator ? '<p class="note">You are watching. Hands and tickets stay hidden.</p>' : acts.join(''));
}

/* ------------------------------------------------------------------ the slide-in sheet */

function cityName(v: GameView, i: number) { return MAPS[v.rules.map].cities[i].name; }
function routeName(v: GameView, i: number) { const e = MAPS[v.rules.map].routes[i]; return `${cityName(v, e.a)} – ${cityName(v, e.b)}`; }
function ticketName(v: GameView, c: number[]) { return c.map(i => cityName(v, i)).join(' → '); }

function renderSheet(v: GameView) {
  const sh = $('#sheet'), me = v.you, ph = v.phase;
  let html = '';
  if (me && ph.k === 'split' && me.canAct) html = splitSheet();
  else if (me && ph.k === 'tickets' && me.offer && me.canAct) html = offerSheet(v);
  else if (me && ph.k === 'tunnel' && me.canAct) html = tunnelSheet(v);
  else if (ui.tickets) html = ticketsSheet(v);
  else if (ui.city !== null) html = citySheet(v);
  else if (ui.sel !== null) html = claimSheet(v);
  sh.hidden = !html;
  sh.classList.toggle('wide', html.includes('class="tgrid"'));
  // Only touch the DOM when something changed, so a tap in progress isn't lost to a re-render.
  if (html && sh.dataset.html !== html) { sh.innerHTML = html; sh.dataset.html = html; }
  if (!html) sh.dataset.html = '';
}

function splitSheet() {
  return `<h3>Split your pieces</h3><p class="note">You have 60 pieces. Take 10 to 25 trains; the rest are ships. Nobody sees your split until everyone has chosen.</p>
    <div class="split"><b id="splitT">${ui.split}</b> trains <input type="range" id="splitR" min="10" max="25" value="${ui.split}" aria-label="Trains"> <b id="splitS">${60 - ui.split}</b> ships</div>
    <div class="sheetbtns"><button class="pri" data-sh="split">Lock it in</button></div>`;
}

function offerSheet(v: GameView) {
  const me = v.you!, key = JSON.stringify(me.offer!.map(t => t.c));
  if (ui.offerKey !== key) { ui.offerKey = key; ui.keep = new Set(me.offer!.map((_, i) => i)); }
  const n = ui.keep.size, min = me.minKeep;
  // Deal the cards in once per new offer.
  const dealNow = ui.dealtOffer !== key && motionOk();
  if (dealNow) { ui.dealtOffer = key; setTimeout(() => { if (T?.view) renderSheet(T.view); }, 1200); }
  return `<h3>${(v.phase as any).setup ? 'Your starting tickets' : 'New tickets'}</h3><p class="note">${min ? `Keep at least ${min}.` : 'Keep any or none. Returned tickets go under the pile.'} Finished tickets score their points; unfinished ones lose them at the end.</p>
    <div class="tgrid">${me.offer!.map((t, i) => ticketCard({
      mapId: v.rules.map, cities: t.c, names: t.c.map(c => cityName(v, c)), pts: kids(v) ? '' : String(t.pts), kind: t.kind,
      state: ui.keep.has(i) ? 'offer-on' : 'offer-off', note: ui.keep.has(i) ? '✓ Keeping · tap to return' : 'Tap here to keep', deal: dealNow ? i : undefined,
      mapAttrs: `data-show-offer="${i}" aria-label="Show ${esc(ticketName(v, t.c))} on the map"`,
      infoAttrs: `data-keep="${i}" aria-pressed="${ui.keep.has(i)}" aria-label="Keep ${esc(ticketName(v, t.c))}${kids(v) ? '' : `, ${t.pts} points`}"`,
    })).join('')}</div>
    <div class="sheetbtns"><button class="pri" data-sh="keep" ${n >= min ? '' : 'disabled'}>${n ? `Keep ${n}` : 'Return all'}</button></div>`;
}

function tunnelSheet(v: GameView) {
  const ph = v.phase as Extract<GameView['phase'], { k: 'tunnel' }>, me = v.you!;
  const left = { ...me.hand };
  for (const [c, n] of Object.entries(ph.cards) as [Card, number][]) left[c] -= n;
  const can = ph.color === 'engine' ? left.engine >= ph.extra : left[ph.color] + left.engine >= ph.extra;
  return `<h3>Tunnel: ${esc(routeName(v, ph.route))}</h3><div class="flips">${ph.flips.map(c => cardHtml(c, { size: 'l', help: help() })).join('')}</div>
    <p>${ph.extra ? `${plural(ph.extra, 'more card')} of ${CARD[ph.color].label}${ph.color === 'engine' ? '' : ' or Rainbows'} needed.` : 'No extra cost. Dig through!'}</p>
    ${!can ? '<p class="note">You do not have enough cards, so your cards go back to your hand.</p>' : ''}
    <div class="sheetbtns"><button data-sh="tunnel-no">Take my cards back</button><button class="pri" data-sh="tunnel-yes" ${can ? '' : 'disabled'}>${ph.extra ? `Pay ${ph.extra} more` : 'Build it'}</button></div>`;
}

function ticketsSheet(v: GameView) {
  const me = v.you;
  if (!me) return `<h3>Table rules</h3><ul>${T!.summary.map(x => `<li>${esc(x)}</li>`).join('')}</ul><div class="sheetbtns"><button data-sh="close">Back to the map</button></div>`;
  const M = MODES[v.rules.mode];
  return `<h3>Your tickets</h3><p class="note">${M.kids ? `Finish ${M.goal} to win. You hold ${M.hold} at a time.` : 'Ringed cities on the map are on your open tickets.'}</p>
    ${me.tickets.length ? `<div class="tgrid">${myTicketCards(v)}</div>` : '<p class="note">No tickets yet.</p>'}
    <details><summary>Table rules</summary><ul>${T!.summary.map(x => `<li>${esc(x)}</li>`).join('')}</ul></details>
    <div class="sheetbtns"><button data-sh="close">Back to the map</button></div>`;
}

/** Your tickets as cards; tapping one flashes its route on the map. */
function myTicketCards(v: GameView) {
  const me = v.you!, M = MODES[v.rules.mode];
  return me.tickets.map((t, i) => ticketCard({
    mapId: v.rules.map, cities: t.c, names: t.c.map(c => cityName(v, c)), pts: M.kids ? '' : (t.ok ? '+' : '−') + t.pts, kind: t.kind,
    state: t.ok ? 'done' : 'open', note: t.ok ? 'Connected' : 'Tap to see it on the map', tag: 'button',
    attrs: `data-show="${i}" aria-label="Show ${esc(ticketName(v, t.c))} on the map"`,
  })).join('');
}

function renderSideTickets(v: GameView) {
  const me = v.you;
  const game = $('#game');
  for (const n of [0, 1, 2]) game.classList.toggle(`tix-${n}`, !!me && ui.tixSize === n);
  if (!me) { put('#sideTix', ''); return; }
  const done = me.tickets.filter(t => t.ok).length;
  const sizes = ['Bigger tickets', 'Biggest tickets', 'Smaller tickets'];
  put('#sideTix', `<div class="tixhead"><span class="lbl">YOUR TICKETS <b>${done}/${me.tickets.length}</b></span><button data-tsz aria-label="${sizes[ui.tixSize]}" title="${sizes[ui.tixSize]}">${ui.tixSize === 2 ? '−' : '+'}</button></div>`
    + (me.tickets.length ? `<div class="tgrid side">${myTicketCards(v)}</div>` : '<p class="note">No tickets yet.</p>'));
}

/** Colours this hand could pay a route with. */
function payOptions(v: GameView, e: Route): (Color | 'engine')[] {
  const me = v.you;
  if (!me) return [];
  const fam = kindOf(v.rules, e) === 'ship' ? shipColors(v.rules) : cardColors(v.rules);
  const base: (Color | 'engine')[] = e.color === 'any' ? [...fam, 'engine'] : [e.color, 'engine'];
  return base.filter(c => paymentFor(v.rules, me, e, c));
}

function blockedReason(v: GameView, r: number): string | null {
  const e = MAPS[v.rules.map].routes[r], seat = you();
  if (v.claimed[r] !== null) return `Already claimed by ${v.players[v.claimed[r]!].name}.`;
  if (seat === null) return 'You are watching this game.';
  if (e.twin >= 0 && v.claimed[e.twin] !== null) {
    if (v.claimed[e.twin] === seat) return 'You already own the other track of this double route.';
    if (v.rules.doubles === 'auto' && v.players.length <= 3) return 'With 2 or 3 players only one track of a double route can be used.';
  }
  const p = v.players[seat], ship = kindOf(v.rules, e) === 'ship';
  if (ship ? p.boats < e.len : p.trains < e.len) return `You need ${e.len} ${ship ? 'ships' : 'trains'} and have ${ship ? p.boats : p.trains}.`;
  if (!myTurn()) return 'Wait for your turn.';
  if (!fresh()) return 'You started drawing cards this turn, so you can\'t claim now.';
  return null;
}

function claimSheet(v: GameView) {
  const r = ui.sel!, e = MAPS[v.rules.map].routes[r], kind = kindOf(v.rules, e), K = kids(v);
  const opts = payOptions(v, e);
  if (ui.pay && !opts.includes(ui.pay)) ui.pay = null;
  const pick = ui.pay ?? opts[0] ?? null;
  const pay = pick && v.you ? paymentFor(v.rules, v.you, e, pick) : null;
  const why = blockedReason(v, r);
  const owner = v.claimed[r];
  const cars = Array.from({ length: e.len }, (_, k) => `<span class="car ${kind}" style="background:${owner !== null ? colors()[owner] : kind === 'ferry' && k < e.locos ? '#e8a91c' : CARD[e.color].bg}"></span>`).join('');
  const what: Record<string, string> = {
    train: `Needs ${plural(e.len, 'card')} of ${e.color === 'any' ? 'one colour' : CARD[e.color].label}. Rainbows count as any colour.`,
    tunnel: `Tunnel: after you pay, 3 cards flip from the deck. Each ${e.color === 'any' ? 'card matching your colour' : CARD[e.color].label} or Rainbow costs 1 more.`,
    ferry: `Ferry: the gold space${e.locos > 1 ? 's need' : ' needs'} a Rainbow.`,
    pair: `Twin track: each space needs 2 matching cards (${e.len * 2} in all).`,
    ship: 'Ship route: pay with ship cards. A double-ship card covers 2 spaces. Rainbows count as any colour.',
  };
  let payText = '';
  if (pay) {
    const parts = [...Object.entries(pay.cards).map(([c, n]) => `${n} ${CARD[c as Card].label}`), ...Object.entries(pay.ships).map(([k, n]) => `${n} ${shipValue(k as ShipKey) === 2 ? 'double' : 'single'} ${CARD[shipColor(k as ShipKey)].label} ship${n! > 1 ? 's' : ''}`)];
    payText = `Pay ${parts.join(' + ')}.`;
  } else if (!owner && !why) payText = 'You don\'t have enough of the right cards yet.';
  const choose = opts.length > 1 && !why
    ? `<div class="opts">${opts.map(c => `<button data-pay="${c}" class="${c === pick ? 'on' : ''}">${cardHtml(c, { size: 's' })}${CARD[c].label}</button>`).join('')}</div>` : '';
  const can = !why && !!pay;
  const pts = K ? plural(e.len, 'train') : `${ROUTE_POINTS[e.len]} pts`;
  return `<div class="shhead"><h3>${esc(routeName(v, r))}</h3><b>${pts}</b></div><div class="cars">${cars}</div>
    <p class="note">${owner !== null ? '' : what[kind]}</p>${choose}<p>${why ?? payText}</p>
    <div class="sheetbtns"><button data-sh="close">Cancel</button><button class="pri" data-sh="claim" ${can ? '' : 'disabled'}>${!can ? 'Can\'t claim' : kind === 'tunnel' ? 'Pay and flip 3' : K ? 'Claim it!' : `Claim for ${pts}`}</button></div>`;
}

function citySheet(v: GameView) {
  const c = ui.city!, me = v.you!, p = v.players[me.seat];
  if (ui.pick === 'station') {
    const cost = v.rules.stations - p.stations + 1;
    const opts = ([...cardColors(v.rules), 'engine'] as (Color | 'engine')[]).filter(col => col === 'engine' ? me.hand.engine >= cost : me.hand[col] > 0 && me.hand[col] + me.hand.engine >= cost);
    if (ui.cityPay && !opts.includes(ui.cityPay)) ui.cityPay = null;
    const pick = ui.cityPay ?? opts[0];
    return `<h3>Station in ${esc(cityName(v, c))}</h3><p class="note">This station costs ${plural(cost, 'card')} of one colour. At the end it lets you use one rival route out of ${esc(cityName(v, c))} for your tickets.</p>
      <div class="opts">${opts.map(col => `<button data-cpay="${col}" class="${col === pick ? 'on' : ''}">${cardHtml(col, { size: 's' })}${CARD[col].label}</button>`).join('') || '<span class="note">You do not have enough cards of one colour.</span>'}</div>
      <div class="sheetbtns"><button data-sh="close">Cancel</button><button class="pri" data-sh="station" ${pick ? '' : 'disabled'}>Build station</button></div>`;
  }
  const opts = cardColors(v.rules).filter(col => {
    const t = Math.min(me.hand[col], 2), s = Math.min((me.ships[col] ?? 0) + (me.ships[`${col}2` as ShipKey] ?? 0), 2);
    return t + s > 0 && 4 - t - s <= me.hand.engine;
  });
  if (ui.cityPay && !opts.includes(ui.cityPay as Color)) ui.cityPay = null;
  const pick = ui.cityPay ?? opts[0];
  return `<h3>Harbor in ${esc(cityName(v, c))}</h3><p class="note">A harbor costs 2 train cards and 2 ship cards of one colour (Rainbows fill in). It scores 20, 30 or 40 for 1, 2 or 3+ finished tickets touching this port.</p>
    <div class="opts">${opts.map(col => `<button data-cpay="${col}" class="${col === pick ? 'on' : ''}">${cardHtml(col, { size: 's' })}${CARD[col].label}</button>`).join('') || '<span class="note">You need 2 train and 2 ship cards of one colour.</span>'}</div>
    <div class="sheetbtns"><button data-sh="close">Cancel</button><button class="pri" data-sh="harbor" ${pick ? '' : 'disabled'}>Build harbor</button></div>`;
}

/* ------------------------------------------------------------------ chat, log, waiting room */

function renderLog(v: GameView) {
  const last = v.log[v.log.length - 1]?.at ?? 0;
  if (last === lastLogAt) return;
  lastLogAt = last;
  $('#log').innerHTML = v.log.map(l => `<div${l.seat < 0 ? ' class="sys"' : ''}>${esc(l.text)}</div>`).join('');
  $('#log').scrollTop = 1e6;
}

function renderChat() {
  const f = $('#gchat');
  f.innerHTML = chat.map(m => m.sys ? `<div class="sys">${esc(m.text)}</div>` : voice.blocked.has(m.id) ? '<div class="sys">Message from a blocked player hidden.</div>' : `<div><b>${esc(m.name)}${m.spectator ? ' (watching)' : ''}</b> ${esc(m.text)}</div>`).join('');
  f.scrollTop = f.scrollHeight;
}

/** Tell the launcher which table you sit at, so friends you invite land here and show up in the waiting room. */
function reportTable() {
  const t = T;
  if (!t || t.spectator || t.you === null) { bridge.setTable(null); return; }
  const people = t.seats.filter(s => !s.bot).length;
  bridge.setTable({ id: t.roomId, name: t.settings.name, status: t.status === 'waiting' ? 'waiting' : 'playing', openSeats: Math.max(0, t.settings.players - people) });
}

function renderWaiting() {
  const t = T!;
  reportTable();
  const w = $('#waiting');
  w.hidden = t.status !== 'waiting';
  if (w.hidden) return;
  const invited = bridge.invited(t.roomId, t.seats.map(s => s.id)).filter(i => i.status !== 'declined').length;
  const host = t.seats[t.you ?? -1]?.host;
  $('#wTitle').textContent = `${t.settings.name}: waiting for players`;
  put('#wSeats', t.seats.map((s, i) => `<div class="seatrow"><span class="lb-who"><span class="dot ${s.connected ? '' : 'off'}"></span>${s.bot ? '' : bridge.avatarImg(s.id, s.name) + rankTag(s.id)}${esc(s.name)}${s.bot ? ` <span class="note">${s.level} bot</span>` : ''}${s.host ? ' <span class="tag">host</span>' : ''}</span>${host && s.bot ? `<button class="pm" data-rm="${i}">Remove</button>` : ''}</div>`).join('') +
    bridge.invitedHtml(t.roomId, t.seats.map(s => s.id)) +
    Array.from({ length: Math.max(0, t.settings.players - t.seats.length - invited) }, () => '<div class="seatrow note">Empty seat: a bot fills it at the start</div>').join(''));
  $('#wRules').innerHTML = t.summary.slice(0, 5).map(x => `<li>${esc(x)}</li>`).join('');
  $('#wHost').hidden = !host;
  put('#wInvite', t.spectator ? '' : bridge.inviteButtonHtml('Invite friends'));
  $('#wNote').textContent = host ? 'Family members can join from the lobby. Start now and bots fill the empty seats.' : t.spectator ? 'You will watch once the host starts.' : 'Waiting for the host to start the game.';
  const lad = t.ladder ? MODES[t.ladder as keyof typeof MODES]?.label : null;
  $('#wRank').textContent = lad ? `Ranked on the ${lad} ladder. Ranks move when two or more people play.` : 'Casual game: ranks do not change.';
}

/* ------------------------------------------------------------------ results */

function showResult(update = false) {
  const v = V();
  if (!result || !T || !v?.final) return;
  if (resultShown === result.matchId && !update) return;
  resultShown = result.matchId;
  const K = kids(v), cols = colors();
  const order = [...v.final].sort((a, b) => a.place - b.place);
  const mine = order.find(f => f.seat === T!.you);
  const delta = (seat: number) => { const pid = result.seats.find((s: any) => s.seat === seat)?.playerId; const r = ratings?.ratings?.find((x: any) => x.playerId === pid); return rankDelta(r); };
  const ord = ['', '1st', '2nd', '3rd', '4th', '5th'];
  const title = T.spectator ? `${esc(v.players[order[0].seat].name)} wins` : mine?.place === 1 ? 'You win!' : `You finished ${ord[mine?.place ?? 0] ?? ''}`;
  const note = T.spectator ? 'You watched as a spectator, so your record does not change.' : result.ranked ? (!ratings ? 'Sending the result to your launcher…' : ratings.ratings?.length ? 'Ranks updated by your launcher.' : (result.seats.filter((x: any) => !x.bot).length < 2 ? 'Saved as a win or loss. Ranks only move when two or more people play.' : 'Saved by your launcher.')) : 'Casual game: wins and losses count, ranks do not change.';
  const extra = v.rules.mode === 'oldworld' ? '<th class="num">Stations</th>' : v.rules.mode === 'anchor' ? '<th class="num">Harbors</th>' : '';
  const head = K ? '<tr><th>Player</th><th class="num">Tickets</th>' + (result.ranked ? '<th class="num">Rank</th>' : '') + '</tr>'
    : `<tr><th>Player</th><th class="num">Routes</th><th class="num">Tickets</th>${v.rules.longest ? '<th class="num">Longest</th>' : ''}${extra}<th class="num">Total</th>${result.ranked ? '<th class="num">Rank</th>' : ''}</tr>`;
  const rows = order.map(f => {
    const p = v.players[f.seat], d = delta(f.seat);
    const name = `<td><span class="sw" style="background:${cols[f.seat]}"></span>${f.place}. ${rankTag(p.bot ? null : p.id)}${esc(f.seat === T!.you ? 'You' : p.name)}${p.bot ? ' <span class="note">bot</span>' : ''}</td>`;
    const rate = result.ranked ? `<td class="num ${d === null ? '' : d >= 0 ? 'pos' : 'neg'}">${d === null ? '' : (d >= 0 ? '+' : '') + d}</td>` : '';
    if (K) return `<tr class="${f.seat === T!.you ? 'me' : ''}">${name}<td class="num">${f.completed}</td>${rate}</tr>`;
    const ex = v.rules.mode === 'oldworld' ? `<td class="num">${f.stations}</td>` : v.rules.mode === 'anchor' ? `<td class="num">${f.harbors}</td>` : '';
    return `<tr class="${f.seat === T!.you ? 'me' : ''}">${name}<td class="num">${f.routes}</td><td class="num">+${f.ticketsWon} / −${f.ticketsLost}</td>${v.rules.longest ? `<td class="num">${f.longest ? '+10' : '–'} <small>(${f.lineLength})</small></td>` : ''}${ex}<td class="num"><b>${f.total}</b></td>${rate}</tr>`;
  }).join('');
  const host = T.seats[T.you ?? -1]?.host;
  void ask(title, `<p>${esc((v.phase as any).reason ?? result.endReason)}.</p><div class="scroll"><table class="res">${head}${rows}</table></div><p class="note">${note}</p>
    <div class="row">${host ? '<button class="pri" data-v="again">Rematch</button>' : ''}<button data-v="ranks">See rankings</button><button data-v="lobby">Back to lobby</button><button data-v="stay">Look at the map</button></div>`)
    .then(r => { if (r === 'again') room?.send('rematch'); else if (r === 'ranks') location.hash = 'ranks'; else if (r === 'lobby') void leave(); });
}

/* ------------------------------------------------------------------ input */

function act(a: object) { room?.send('act', a); }

function onRoute(i: number) {
  const v = V();
  if (!v) return;
  if (ui.pick) { toast(ui.pick === 'station' ? 'Tap a city for your station, or cancel.' : 'Tap a port for your harbor, or cancel.'); return; }
  ui.sel = ui.sel === i ? null : i; ui.pay = null; ui.tickets = false; ui.city = null;
  render();
}

function onCity(i: number) {
  const v = V();
  if (!v || !ui.pick) return;
  const ok = ui.pick === 'station' ? v.stationAt[i] === undefined : MAPS[v.rules.map].cities[i].tag === '1' && v.harborAt[i] === undefined;
  if (!ok) { toast(ui.pick === 'station' ? 'That city already has a station.' : 'Harbors go in a port next to one of your routes.'); return; }
  ui.city = i; ui.cityPay = null; ui.sel = null;
  render();
}

function onSheet(cmd: string) {
  const v = V();
  if (!v) return;
  switch (cmd) {
    case 'close': ui.sel = null; ui.tickets = false; ui.city = null; ui.pick = null; break;
    case 'claim': {
      const e = MAPS[v.rules.map].routes[ui.sel!];
      const opts = payOptions(v, e), pick = ui.pay ?? opts[0];
      act({ t: 'claim', route: ui.sel, ...(pick ? { color: pick } : {}) });
      ui.sel = null; ui.pay = null;
      break;
    }
    case 'keep': act({ t: 'keep', idx: [...ui.keep] }); ui.offerKey = ''; break;
    case 'split': act({ t: 'split', trains: ui.split }); break;
    case 'tunnel-yes': act({ t: 'tunnel', pay: true }); break;
    case 'tunnel-no': act({ t: 'tunnel', pay: false }); break;
    case 'station': case 'harbor': {
      const sheet = $('#sheet');
      const pick = ui.cityPay ?? (sheet.querySelector('[data-cpay].on') as HTMLElement | null)?.dataset.cpay;
      if (pick) act({ t: cmd, city: ui.city, color: pick });
      ui.city = null; ui.pick = null; ui.cityPay = null;
      break;
    }
  }
  render();
}

async function exchange() {
  const v = V(); if (!v?.you) return;
  const p = v.players[v.you.seat];
  let n = 0;
  const r = await ask('Swap pieces', `<p>Trade trains for ships or ships for trains. Each piece swapped costs 1 point. You have ${p.trains} trains and ${p.boats} ships.</p>
    <div class="row" style="justify-content:space-between"><span>Trains → ships</span><span class="step"><button data-s="-1" aria-label="Fewer">−</button><output id="ex">0</output><button data-s="1" aria-label="More">+</button></span></div>
    <p class="note" id="exn">Positive moves trains to ships; negative moves ships to trains.</p><div class="row"><button class="pri" data-v="ok">Swap</button><button data-v="x">Cancel</button></div>`, box => {
    box.addEventListener('click', e => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-s]'); if (!b) return;
      n = Math.max(-p.boats, Math.min(p.trains, n + +b.dataset.s!));
      (box.querySelector('#ex') as HTMLOutputElement).value = String(n);
      box.querySelector('#exn')!.textContent = n > 0 ? `${n} trains become ships (−${n} points).` : n < 0 ? `${-n} ships become trains (${n} points).` : 'Pick how many to swap.';
    });
  });
  if (r === 'ok' && n) act({ t: 'exchange', toShips: n });
}

export function initTable() {
  dock = new AvDock({
    game: 'ticket-to-ride', strip: true, toast,
    seat: voiceSeat,
    join: async () => { const k = voiceSeat(); if (k) await voice.join(k, { mic: false, cam: true }); },
    corner: 'tl', offset: { x: 226, y: 40, px: 0, py: 214, lx: 150, ly: 46 },
  });
  bridge.onChange(() => { if (T && T.status === 'waiting') renderWaiting(); });
  $('#mapWrap').addEventListener('click', e => {
    const z = (e.target as HTMLElement).closest<HTMLElement>('[data-z]');
    if (!z || !board) return;
    if (z.dataset.z === '3d') { board.set3d(!board.is3d); localStorage.setItem('ih-3d', board.is3d ? '1' : '0'); viewLabel(); return; }
    if (z.dataset.z === 'in') board.zoom(1.4); else if (z.dataset.z === 'out') board.zoom(1 / 1.4); else board.fit();
  });
  $('#handTabs').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-tab]'); if (b) { ui.tab = b.dataset.tab as 'train' | 'ship'; render(); } });
  $('#market').addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
    if (!b || b.disabled) return;
    if (b.dataset.fu !== undefined) act({ t: 'draw', market: 'train', i: +b.dataset.fu });
    else if (b.dataset.sfu !== undefined) act({ t: 'draw', market: 'ship', i: +b.dataset.sfu });
    else if (b.dataset.draw) act({ t: 'draw', market: b.dataset.draw === 'ship' ? 'ship' : 'train', i: -1 });
    ui.sel = null; ui.pick = null; ui.city = null;
  });
  $('#sideTix').addEventListener('click', e => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-tsz]')) {
      ui.tixSize = (ui.tixSize + 1) % 3;
      localStorage.setItem('ih-tix', String(ui.tixSize));
      render();
      setTimeout(() => board?.fit(), 50);
      return;
    }
    const show = t.closest<HTMLElement>('[data-show]');
    const tk = show && T?.view?.you?.tickets[+show.dataset.show!];
    if (tk) board?.highlight(tk.c);
  });
  $('#actions').addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-act]');
    if (!b || b.disabled) return;
    const a = b.dataset.act!;
    if (a === 'station' || a === 'harbor') { ui.pick = ui.pick === a ? null : a; ui.sel = null; ui.city = null; render(); }
    else if (a === 'exchange') void exchange();
    else act({ t: a });
  });
  $('#sheet').addEventListener('click', e => {
    const t = e.target as HTMLElement;
    const show = t.closest<HTMLElement>('[data-show],[data-show-offer]');
    if (show && T?.view?.you) {
      const you = T.view.you, list = show.dataset.show !== undefined ? you.tickets : you.offer ?? [];
      const tk = list[+(show.dataset.show ?? show.dataset.showOffer!)];
      if (tk) board?.highlight(tk.c);
      return;
    }
    const keep = t.closest<HTMLElement>('[data-keep]');
    if (keep) { const i = +keep.dataset.keep!; ui.keep.has(i) ? ui.keep.delete(i) : ui.keep.add(i); render(); return; }
    const pay = t.closest<HTMLElement>('[data-pay]');
    if (pay) { ui.pay = pay.dataset.pay as Color; render(); return; }
    const cpay = t.closest<HTMLElement>('[data-cpay]');
    if (cpay) { ui.cityPay = cpay.dataset.cpay as Color; render(); return; }
    const b = t.closest<HTMLButtonElement>('[data-sh]');
    if (b && !b.disabled) onSheet(b.dataset.sh!);
  });
  $('#sheet').addEventListener('input', e => {
    const r = e.target as HTMLInputElement;
    if (r.id !== 'splitR') return;
    ui.split = +r.value;
    $('#splitT').textContent = String(ui.split); $('#splitS').textContent = String(60 - ui.split);
  });
  $('#ticketsBtn').addEventListener('click', () => { ui.tickets = !ui.tickets; ui.sel = null; ui.city = null; render(); });
  $('#chatBtn').addEventListener('click', () => document.body.classList.toggle('talk'));
  $('#talkClose').addEventListener('click', () => document.body.classList.remove('talk'));
  $('#gsay').addEventListener('submit', e => { e.preventDefault(); const i = $<HTMLInputElement>('#gmsg'); if (i.value.trim()) room?.send('chat', { text: i.value }); i.value = ''; });
  $('#gemo').addEventListener('click', e => { const b = e.target as HTMLElement; if (b.tagName === 'BUTTON') room?.send('chat', { text: b.textContent }); });
  $('#talkTabs').addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-t]'); if (!b) return;
    $$('#talkTabs button').forEach(x => x.classList.toggle('on', x === b));
    $('#chatPane').hidden = b.dataset.t !== 'chat'; $('#logPane').hidden = b.dataset.t !== 'log';
  });
  $('#leaveBtn').addEventListener('click', async () => {
    if (T?.status === 'playing' && !T.spectator && (await ask('Leave the game?', '<p>An Easy bot finishes the game for you. In a ranked game this counts as your result.</p><div class="row"><button class="pri" data-v="go">Leave</button><button data-v="x">Stay</button></div>')) !== 'go') return;
    void leave();
  });
  $('#wLeave').addEventListener('click', () => void leave());
  $('#wStart').addEventListener('click', () => room?.send('start'));
  $('#wBot').addEventListener('click', () => room?.send('addBot', {}));
  $('#wSeats').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-rm]'); if (b) room?.send('removeSeat', { seat: +b.dataset.rm! }); });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && $('#play').classList.contains('on') && !$('#sheet').hidden) onSheet('close');
  });
  voice.onChange(renderMic);
  renderEmpty();
}
