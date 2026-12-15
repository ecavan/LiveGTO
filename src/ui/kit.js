/**
 * UI kit: playing cards, the table, buttons, bars, disclosures, icons.
 * Everything returns HTML strings; views wire events after rendering.
 */
import { resetMotion } from './motion.js';
import { cardStr } from '../engine/hu/hand.js';
import { LEVELS, getLevel, setLevel } from '../engine/level.js';

export const SUIT_SYM = { s: '♠', h: '♥', d: '♦', c: '♣' };

export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const toStr = (c) => (typeof c === 'number' ? cardStr(c) : c);

/** One playing card. `c` is "Ah" or a card id. size: sm | md | lg | xl. */
/**
 * A card slides in once, when it first appears. The table is redrawn on every action, and without
 * this every card on it would deal itself again each time. resetDeal() starts a new hand.
 */
const dealt = new Map();
export function dealCls(c) {
  const k = String(c), now = performance.now();
  if (!dealt.has(k)) dealt.set(k, now);
  return now - dealt.get(k) < 320 ? 'deal' : '';
}
export function resetDeal() { dealt.clear(); resetMotion(); }

export function card(c, size = 'md', extra = '') {
  const s = toStr(c);
  const r = s[0] === 'T' ? '10' : s[0];
  return `<div class="pc ${size} suit-${s[1]} ${extra}"><span class="r">${r}</span><span class="s">${SUIT_SYM[s[1]]}</span></div>`;
}
export const back = (size = '') => `<div class="pc-back ${size}"></div>`;
export const slot = (size = 'lg') => `<div class="pc-slot ${size}"></div>`;
export const cards = (list, size = 'md', extra = '') => list.map(c => card(c, size, extra)).join('');

/** Inline cards for text: A♠K♦ with suit colours. */
export function cardText(c) {
  const s = toStr(c);
  return `<span class="font-semibold whitespace-nowrap">${s[0]}<span class="ts-${s[1]}">${SUIT_SYM[s[1]]}</span></span>`;
}
export const handText = (list) => list.map(cardText).join('');

/**
 * Heads-up table. top/bottom: { name, sub, stack, cards: [ids] | 'back' | null, folded, dealer }
 * bets: { top, bottom } amounts (bb). acting: 'top' | 'bottom' | null.
 */
/** The pot label, as the coach counts it: the chips pulled in plus the bets in front of the players,
 * and while bets are out, how much of it they are ("Pot 1.5bb · 1bb in bets"). */
const potLabel = (pot, out, fmt) => (out > 0.005
  ? `Pot ${fmt(Math.round((pot + out) * 100) / 100)} <span class="font-normal opacity-75">· ${fmt(Math.round(out * 100) / 100)} in bets</span>`
  : `Pot ${fmt(pot)}`);

export function pokerTable({ top, bottom, board = [], pot = null, note = '', bets = {}, acting = null, dim = [], spr = null, won = null }) {
  const pod = (p, where) => {
    if (!p) return '';
    const cs = p.cards === 'back' ? back('') + back('')
      : Array.isArray(p.cards) ? p.cards.map(c => card(c, where === 'bottom' ? 'xl' : 'lg', dealCls(c))).join('') : '';
    const plate = `<div class="pod-plate">
      <div class="flex items-center gap-2 w-full"><span class="pod-name">${esc(p.name)}</span>${p.dealer ? '<span class="dealer ml-auto">D</span>' : ''}</div>
      ${p.sub ? `<div class="pod-sub">${p.sub}</div>` : ''}
      <div class="pod-stack">${p.stack}</div></div>`;
    const inner = where === 'top' ? `${plate}<div class="pod-cards">${cs}</div>` : `<div class="pod-cards">${cs}</div>${plate}`;
    return `<div class="pod ${where} ${acting === where ? 'acting' : ''} ${p.folded ? 'folded' : ''}" data-seat="${where}"${won === where ? ` data-won="${where === 'bottom' ? 'hero' : 'them'}"` : ''}>${inner}</div>`;
  };
  const bet = (amt, where) => (amt > 0 ? `<div class="bet ${where}" data-bet="${where}"><span class="chipstack"></span><b>${fmtBB(amt)}</b></div>` : '');
  const slots = [];
  for (let i = 0; i < 5; i++) slots.push(board[i] != null ? card(board[i], 'lg', `${dealCls(board[i])} ${dim.includes(i) ? 'dim' : ''}`) : slot('lg'));
  return `<div class="tbl">
    <div class="tbl-rail"></div><div class="tbl-felt"></div>
    <div class="tbl-center">
      ${pot != null ? `<div class="tbl-pot">${potLabel(pot, (bets.top || 0) + (bets.bottom || 0), fmtBB)}${sprTag(spr)}</div>` : ''}
      <div class="tbl-board">${slots.join('')}</div>
      ${note ? `<div class="tbl-note">${note}</div>` : ''}
    </div>
    ${bet(bets.top, 'top')}${bet(bets.bottom, 'bottom')}
    ${pod(top, 'top')}${pod(bottom, 'bottom')}
  </div>`;
}

const sprTag = (spr) => (spr != null && Number.isFinite(spr) ? ` <span class="tbl-spr" title="Stack-to-pot ratio: the effective stack divided by the pot at the start of this street"><span class="sr-only">, </span>SPR ${spr >= 100 ? Math.round(spr) : spr.toFixed(1).replace(/\.0$/, '')}</span>` : '');

/**
 * Stack-to-pot ratio for `seat` at the start of the current street: the smaller of his stack and
 * the biggest stack still in against him, over the pot before this street's bets. null preflop.
 */
export function sprOf({ street, stacks, streetBet, pot, live, seat }) {
  if (!street) return null;
  const mine = stacks[seat] + streetBet[seat];
  const other = Math.max(0, ...live.filter(i => i !== seat).map(i => stacks[i] + streetBet[i]));
  const potStart = pot - streetBet.reduce((a, b) => a + b, 0);
  return potStart > 0 ? Math.min(mine, other) / potStart : null;
}

/** An option label with its amount in units: "Raise to 9" → "Raise to 9bb" (fmt can give dollars). */
export function optionLabel(label, fmt = fmtBB) {
  let m;
  if ((m = label.match(/^Bet ([\d.]+) \((\d+)%\)$/))) return `Bet ${fmt(Number(m[1]))} (${m[2]}%)`;
  if ((m = label.match(/^(Raise to|Call|All-in) ([\d.]+)$/))) return `${m[1]} ${fmt(Number(m[2]))}`;
  return label;
}

export function fmtBB(x, { sign = false } = {}) {
  const v = Math.round(x * 100) / 100;
  const s = Number.isInteger(v) ? String(v) : v.toFixed(Math.abs(v) >= 10 ? 1 : 2).replace(/\.?0+$/, '');
  return `${sign && v > 0 ? '+' : ''}${s.replace('-', '−')}bb`;
}

/** Segmented control. items: [{ v, label }] */
export function seg(name, items, value) {
  return `<div class="seg" data-seg="${name}">${items.map(it => `<button data-v="${it.v}" class="${String(it.v) === String(value) ? 'on' : ''}">${it.label}</button>`).join('')}</div>`;
}

/** Wire every segmented control in `root`: onChange(name, value). */
export function wireSeg(root, onChange) {
  root.querySelectorAll('[data-seg]').forEach(el => {
    el.querySelectorAll('button').forEach(b => b.addEventListener('click', () => onChange(el.dataset.seg, b.dataset.v)));
  });
}

export const disc = (title, body, open = false, extra = '') =>
  `<details class="disc ${extra}" ${open ? 'open' : ''}><summary>${title}</summary><div class="body">${body}</div></details>`;

/** Whole-number uncertainty before a rating means anything. */
export const PROVISIONAL_SE = 400;
/** A rating with its spread: "1480 ± 120", or "~1310 provisional" while the spread is too wide to read. */
export const ratingText = (rating, se, small = 'text-sm') =>
  (se != null && se > PROVISIONAL_SE ? `~${rating} <span class="${small} text-ink-400">provisional</span>` : `${rating}${se != null ? ` <span class="${small} text-ink-400">± ${se}</span>` : ''}`);

export const stat = (k, v, s = '', tone = '') =>
  `<div class="stat"><div class="k">${k}</div><div class="v ${tone}">${v}</div>${s ? `<div class="s">${s}</div>` : ''}</div>`;

/** EV bars for a set of options: [{ label, ev }], index of best, fine indices, chosen index. */
export function evBars(options, { best, fine = [], chosen = -1, tags = null }) {
  const evs = options.map(o => o.ev);
  // measured from the best play, as the verdict is (an overbet shove can show more EV: a model
  // artifact that is never the benchmark, see bestNatural)
  const mx = options[best] ? options[best].ev : Math.max(...evs.filter(Number.isFinite)), mn = Math.min(...evs.filter(Number.isFinite), 0);
  return `<div class="space-y-2">${options.map((o, i) => {
    const w = !Number.isFinite(o.ev) ? 3 : Math.max(3, (100 * (Math.min(o.ev, mx) - mn)) / Math.max(0.01, mx - mn));
    const col = i === best ? 'bg-emerald-400' : fine.includes(i) ? 'bg-sky-400' : 'bg-ink-400';
    // a play the grade calls fine (within the noise of the best) reads "fine", as its verdict does
    const loss = Math.max(0, mx - o.ev);
    return `<div class="evrow">
      <div class="truncate ${i === chosen ? 'text-white font-semibold' : 'text-ink-300'}">${i === chosen ? '▸ ' : ''}${esc(optionLabel(o.label))}${tags?.[i] ? `<span class="block text-[10px] font-normal text-ink-400">${esc(tags[i])}</span>` : ''}</div>
      <div class="evbar"><i class="${col}" style="width:${w}%"></i></div>
      <div class="text-right num text-xs ${i === best ? 'text-emerald-300 font-semibold' : 'text-ink-300'}">${i === best ? 'best' : !Number.isFinite(o.ev) ? '—' : loss < 0.005 || fine.includes(i) ? 'fine' : `−${loss.toFixed(loss >= 10 ? 1 : 2)}`}</div>
    </div>`;
  }).join('')}</div>`;
}

/** 13×13 grid. cells: array of 169 { label, bg, me, title } in AKQ… order (pairs on the diagonal). */
export function rangeGrid(cells) {
  return `<div class="rg">${cells.map(c => `<div class="${c.me ? 'me' : ''}" style="background:${c.bg}" title="${esc(c.title || c.label)}">${c.label}</div>`).join('')}</div>`;
}

const RANKS = 'AKQJT98765432';
/** Labels of the 169 grid cells, row-major: AA AKs AQs … / AKo KK KQs … */
export const GRID = (() => {
  const out = [];
  for (let i = 0; i < 13; i++) for (let j = 0; j < 13; j++) {
    if (i === j) out.push(RANKS[i] + RANKS[j]);
    else if (i < j) out.push(RANKS[i] + RANKS[j] + 's');
    else out.push(RANKS[j] + RANKS[i] + 'o');
  }
  return out;
})();

const ICONS = {
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1Z"/>',
  learn: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5v-15Z"/><path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20v3H6.5A2.5 2.5 0 0 1 4 20.5Z"/>',
  puzzle: '<path d="M10 3h4v3a2 2 0 1 0 4 0V3h3v7h-3a2 2 0 1 0 0 4h3v7h-7v-3a2 2 0 1 0-4 0v3H3v-7h3a2 2 0 1 0 0-4H3V3h7Z"/>',
  play: '<path d="M12 2c3 4 8 6.5 8 11a4.5 4.5 0 0 1-7 3.7L14 22h-4l1-5.3A4.5 4.5 0 0 1 4 13c0-4.5 5-7 8-11Z"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/>',
  back: '<path d="m15 18-6-6 6-6"/>',
  next: '<path d="m9 18 6-6-6-6"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5M12 15V3"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  bolt: '<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8Z"/>',
  grid: '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/>',
  chart: '<path d="M3 3v18h18"/><path d="m7 15 4-4 3 3 5-6"/>',
  target: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
  bot: '<rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 8V4M8 14h.01M16 14h.01"/>',
  pause: '<rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/>',
  flag: '<path d="M4 22V4a1 1 0 0 1 1-1h11l-2 4 2 4H5"/>',
  first: '<path d="m17 18-6-6 6-6"/><path d="M7 6v12"/>',
  last: '<path d="m7 18 6-6-6-6"/><path d="M17 6v12"/>',
  review: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9L12 3Z"/>',
  pen: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4Z"/>',
};
export function icon(name, cls = 'w-5 h-5') {
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
}

/** Verdict banner. kind: best | fine | mistake | blunder */
export function verdict(kind, title, sub = '') {
  const ic = kind === 'best' ? 'check' : kind === 'fine' ? 'check' : 'x';
  const col = { best: 'text-emerald-300', fine: 'text-sky-300', mistake: 'text-rose-300', blunder: 'text-red-300' }[kind];
  return `<div class="verdict v-${kind} fade-up">
    <div class="flex items-center gap-2 font-semibold ${col}">${icon(ic, 'w-5 h-5')}<span>${title}</span></div>
    ${sub ? `<div class="text-sm text-ink-200 mt-1">${sub}</div>` : ''}</div>`;
}

/** Tone for a loss in bb relative to the pot. */
export function lossKind(loss, potSize) {
  if (loss <= 0.005) return 'best';
  const rel = loss / Math.max(1, potSize);
  return rel >= 0.25 || loss >= 10 ? 'blunder' : 'mistake';
}

// ------------------------------------------------------------------ 6-max table

/** Seat anchors (% of the table box), clockwise from the hero at the bottom. */
const RING_POS = {
  2: [[50, 92], [50, 8]],
  3: [[50, 92], [12, 30], [88, 30]],
  4: [[50, 92], [8, 50], [50, 8], [92, 50]],
  5: [[50, 92], [8, 66], [24, 12], [76, 12], [92, 66]],
  6: [[50, 92], [7, 68], [16, 16], [50, 9], [84, 16], [93, 68]],
};

/**
 * Table for up to six. seats[i]: { name, sub, stack, cards: [..]|'back'|null, folded, dealer, bet,
 * tag (small label, e.g. "Raise 9"), acting, hero }. Seat 0 is drawn at the bottom.
 */
export function ringTable({ seats, board = [], pot = null, note = '', spr = null, fmt = fmtBB }) {
  const n = seats.length;
  const anchors = RING_POS[n];
  const center = [50, 46];
  const html = seats.map((p, i) => {
    const [x, y] = anchors[i];
    const hero = i === 0;
    const cs = p.cards === 'back' ? `${back('sm')}${back('sm')}`
      : Array.isArray(p.cards) ? p.cards.map(c => card(c, hero ? 'lg' : 'sm', dealCls(c))).join('') : '';
    const plate = `<div class="pod-plate ${hero ? '' : '!min-w-[92px] !px-2.5 !py-1.5'}">
      <div class="flex items-center gap-1.5 w-full"><span class="pod-name ${hero ? '' : '!text-[12px]'}">${esc(p.name)}</span>${p.dealer ? '<span class="dealer ml-auto !w-[18px] !h-[18px] !text-[10px]">D</span>' : ''}</div>
      ${p.sub ? `<div class="pod-sub">${p.sub}</div>` : ''}
      <div class="pod-stack ${hero ? '' : '!text-[12px]'}">${p.stack}</div></div>`;
    const tag = p.tag ? `<div class="ring-tag ${p.tagTone || ''}">${esc(p.tag)}</div>` : '';
    const body = hero ? `<div class="flex items-center gap-2"><div class="pod-cards">${cs}</div>${plate}</div>${tag}`
      : `${tag}<div class="pod-cards justify-center">${cs}</div>${plate}`;
    // a seat along the top edge has its cards and plate below its anchor: its bet goes further in
    const f = y < 20 ? 0.55 : 0.42;
    const bx = x + (center[0] - x) * f, by = y + (center[1] - y) * f;
    const bet = p.bet > 0 ? `<div class="ring-bet" data-bet="${i}" style="left:${bx}%;top:${by}%"><span class="chipstack"></span><b>${fmt(p.bet)}</b></div>` : '';
    return `<div class="ring-seat ${p.acting ? 'acting' : ''} ${p.folded ? 'folded' : ''} ${hero ? 'hero' : ''}" data-seat="${i}"${/^Wins/.test(p.tag || '') ? ` data-won="${hero ? 'hero' : 'them'}"` : ''} style="left:${x}%;top:${y}%">${body}</div>${bet}`;
  }).join('');
  const slots = [];
  for (let k = 0; k < 5; k++) slots.push(board[k] != null ? card(board[k], 'md', dealCls(board[k])) : slot(''));
  return `<div class="rtable">
    <div class="tbl-rail"></div><div class="tbl-felt"></div>
    <div class="tbl-center" style="top:46%">
      ${pot ? `<div class="tbl-pot">${potLabel(pot, seats.reduce((x, p) => x + (p?.bet > 0 ? p.bet : 0), 0), fmt)}${sprTag(spr)}</div>` : ''}
      <div class="tbl-board">${slots.join('')}</div>
      ${note ? `<div class="tbl-note">${note}</div>` : ''}
    </div>
    ${html}
  </div>`;
}

/**
 * The Level switch (1 Baseline / 2 Exploit), the same everywhere. `wireLevel` calls onChange(level)
 * after saving it. With `blurb`, a line under it says what the level grades.
 */
export function levelSwitch({ blurb = true } = {}) {
  const lv = getLevel();
  return `<div class="space-y-1"><div class="seg" data-lv-seg>${[1, 2].map(k => `<button data-lv="${k}" class="${k === lv ? 'on' : ''}" title="${esc(LEVELS[k].blurb)}">${LEVELS[k].name}</button>`).join('')}</div>
    ${blurb ? `<div class="text-xs text-ink-400">${esc(LEVELS[lv].blurb)}</div>` : ''}</div>`;
}
export function wireLevel(root, onChange) {
  root.querySelectorAll('[data-lv]').forEach(b => b.addEventListener('click', () => {
    if (Number(b.dataset.lv) === getLevel()) return;
    setLevel(b.dataset.lv);
    onChange(getLevel());
  }));
}


// ------------------------------------------------------------------ study pages
/**
 * Sizes the table so that `end` (the last thing you need to answer: the buttons) is on screen
 * without scrolling, on a tablet or wider. The width is kept per screen size, so the table
 * doesn't change size between the question and the answer; a rotation measures again.
 */
const fits = new Map();
let fitArgs = null;
export function fitTable(root, { end = '[data-fit-end]', min = 380, key = '', fresh = false } = {}) {
  fitArgs = { root, end, min, key };
  const t = root.querySelector('.tbl, .rtable');
  if (!t) { fitSide(root); return; }
  t.style.maxWidth = '';
  if (window.innerWidth < 641) return;
  const k = `${key}|${window.innerWidth}x${window.innerHeight}`;
  const e = root.querySelector(end);
  if (e && (fresh || !fits.has(k))) { // `fresh`: a new spot (its question may wrap differently); later states keep its size
    const over = e.getBoundingClientRect().bottom + window.scrollY + 44 - window.innerHeight; // room for the buttons that replace the bucket step
    const w = t.offsetWidth, h = t.offsetHeight;
    fits.set(k, over > 0 && h > 0 ? Math.max(min, Math.floor(w - over * (w / h))) : null);
  }
  const w = fits.get(k);
  if (w) t.style.maxWidth = `${w}px`;
  fitSide(root);
}
/** The coach column ends at the bottom of the screen, wherever the page header puts its top. */
export function fitSide(root) {
  const side = root.querySelector('.study-side');
  if (!side) return;
  side.style.maxHeight = '';
  if (window.innerWidth < 1024) return;
  const top = side.getBoundingClientRect().top + window.scrollY;
  side.style.maxHeight = `${Math.max(320, window.innerHeight - top - 12)}px`;
}
if (typeof window !== 'undefined') {
  let timer = null;
  window.addEventListener('resize', () => {
    clearTimeout(timer);
    timer = setTimeout(() => { fits.clear(); if (fitArgs?.root?.isConnected) fitTable(fitArgs.root, fitArgs); }, 120);
  });
}
/** Stacked layout (portrait): after you answer, bring the verdict up under the header. */
export function showVerdict(root) {
  if (window.innerWidth >= 1024) return;
  root.querySelector('.study-q')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}


/**
 * On a narrow screen (portrait iPad, phone) the coach is a sheet at the bottom of the screen: one
 * line with the verdict, tap to pull it up. In two-column layouts it stays a column. Call after
 * each redraw; the sheet stays open across redraws of the same verdict and closes on a new one.
 */
let sheetOpen = false, sheetKey = '';
export function coachSheet(root) {
  const el = root.querySelector('#coach');
  if (!el || window.innerWidth >= 1024) return;
  const v = el.querySelector('.verdict');
  const lines = el.innerText.split('\n').map(x => x.trim()).filter(x => x && !/your last decision$/i.test(x));
  const title = (v?.firstElementChild?.textContent || lines[0] || 'Coach').trim().replace(/\s+/g, ' ');
  const sub = (v ? v.children[1]?.textContent : lines[1] || '')?.trim().replace(/\s+/g, ' ') || '';
  const tone = v ? [...v.classList].find(c => c.startsWith('v-')) || '' : '';
  if (title !== sheetKey) { sheetKey = title; sheetOpen = false; }
  const quiet = !v && lines.length <= 2; // nothing to open yet ("Make your decision…")
  el.classList.add('coach-sheet');
  el.classList.toggle('open', sheetOpen && !quiet);
  const h = document.createElement('button');
  h.type = 'button';
  h.className = `sheet-handle ${tone}`;
  h.innerHTML = `<span class="grip"></span><span class="t">${esc(title)}</span>${sub ? `<span class="s">${esc(sub)}</span>` : ''}${quiet ? '' : `<span class="more">${icon('next', 'w-4 h-4')}</span>`}`;
  if (!quiet) h.addEventListener('click', () => { sheetOpen = !sheetOpen; el.classList.toggle('open', sheetOpen); });
  el.prepend(h);
  root.querySelector('.page')?.classList.add('has-sheet');
  // never over the action buttons: if the sheet would cover them, scroll them clear of it
  requestAnimationFrame(() => {
    const c = root.querySelector('#controls');
    if (!c || !el.isConnected || el.classList.contains('open')) return;
    const over = c.getBoundingClientRect().bottom + 10 - el.getBoundingClientRect().top;
    if (over > 0) window.scrollBy({ top: over, behavior: 'smooth' });
  });
}
