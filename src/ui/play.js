/**
 * Play: hands against a rated bot, with the coach when you want it.
 *   coach "decision": verdict after every decision (pauses on mistakes)
 *   coach "hand":     silent during the hand, recap at the end of each hand
 *   coach "off":      a straight session, everything in the review
 */
import { coachSheet } from './kit.js';
import { tableMotion } from './motion.js';
import { resetDeal } from './kit.js';
import { fx, fxAction, fxVerdict } from './fx.js';
import { nextPlayJob } from '../engine/hu/nextplay.js';
import {
  createSession, startHand, heroToAct, coachNow, coachReady, heroAct, botAct, endHand, sessionOver, summary, coachAgent, poolRating, MIN_RATED,
} from '../engine/hu/session.js';
import { getLevel, LEVELS } from '../engine/level.js';
import { AGENTS, AGENT_IDS, eloOf, levelOf } from '../engine/hu/agents.js';
import { settings, saveSettings, loadRaw, save, KEYS } from '../store.js';
import { seg, wireSeg, icon, disc, fmtBB, esc, levelSwitch, wireLevel, ratingText, PROVISIONAL_SE, fitSide } from './kit.js';
import { playRatingSeries } from './ratings.js';
import { redirect } from '../router.js';
import {
  liveTable, actionBar, historyHtml, coachCard, sessionPanel, handRecap, reviewHtml, bucketViewHtml, playTabs,
} from './play/views.js';
import { villainRange } from '../engine/hu/range.js';
import { bucketView } from '../engine/hu/coach.js';
import { addHand, packHU } from '../engine/history.js';

let sess = null;
let ui = { last: null, lastWeights: null, paused: false, recap: null, over: false };
let timer = null;
let keyHandler = null;

const BOT_DELAY = 650;

export async function render(container, params = []) {
  if (params[0] === 'table') return (await import('./play/table.js')).render(container, params.slice(1));
  if (params[0] === 'go') {
    // one tap from Home: straight into a hand against the last opponent, with the last settings
    history.replaceState(null, '', '#play');
    if (!sess) setTimeout(() => { if (container.isConnected) container.querySelector('#start')?.click(); }, 80);
  }
  // Watch and Review have their own tabs now; old #play/watch, #play/review/…, #play/sessions links
  if (params[0] === 'watch' || params[0] === 'review' || params[0] === 'sessions') {
    redirect((params[0] === 'sessions' ? ['review', 'sessions'] : params).join('/'));
    return undefined;
  }
  if (params[0] === 'new') {
    // back to the opponents: bank the session you were in (rating, and the bot's memory of you)
    if (sess && sess.hands.length) recordSession();
    sess = null;
    history.replaceState(null, '', '#play');
  }
  const cleanup = () => {
    clearTimeout(timer);
    timer = null;
    if (keyHandler) window.removeEventListener('keydown', keyHandler);
    keyHandler = null;
  };
  if (!sess) setup(container);
  else if (ui.over) review(container);
  else table(container);
  keyHandler = (e) => onKey(container, e);
  window.addEventListener('keydown', keyHandler);
  return cleanup;
}

// ------------------------------------------------------------------ player rating store

export function playStore() {
  return loadRaw(KEYS.play, { sessions: [] });
}

/**
 * Play rating at a level: hands-weighted average of recent session performances (last ~1000
 * hands). Sessions from before levels existed were graded against the bot's real range: Level 2.
 */
export function playRating(store = playStore(), level = getLevel()) {
  const rows = [...store.sessions].reverse().filter(p => p.edgeN >= 1 && (p.level ?? 2) === level);
  const r = poolRating(rows);
  return r ? { ...r } : null;
}

function recordSession() {
  const sum = summary(sess);
  if (!sum.hands) return;
  const store = playStore();
  // saved after every hand (closing the app mid-session loses nothing); one entry per session
  const row = { at: sess.startedAt, bot: sess.botId, hands: sum.hands, net: sum.net, evLost: sum.evLost, rating: sum.rating, level: sum.level,
    edgeN: sum.edgeN, edgeSum: sum.edgeSum, edgeSq: sum.edgeSq, edge: sum.edge };
  const i = store.sessions.findIndex(x => x.at === sess.startedAt);
  if (i >= 0) store.sessions[i] = row; else store.sessions.push(row);
  store.sessions = store.sessions.slice(-200);
  store.models = { ...(store.models || {}), [sess.botId]: sess.agent.model }; // every bot remembers you
  save(KEYS.play, store);
  window.dispatchEvent(new Event('livegto:ratings'));
}

/**
 * Your Play rating after each session (Level-specific), with its ± band. Hollow dots are still
 * provisional. Shown once there are two rated sessions.
 */
/** The chart's inner width in px: the page (max-w-6xl, px-4/sm:px-6) less the panel padding (p-4/sm:p-5). */
function chartWidth(container) {
  const cw = container.clientWidth || 640;
  const sm = cw >= 640;
  return Math.min(cw, 1152) - (sm ? 48 : 32) - (sm ? 40 : 32) - 2;
}

function ratingChart(series, width = 640) {
  if (series.length < 2) return '';
  const pts = series.slice(-30);
  const W = Math.max(280, Math.round(width)), H = 160, L = 44, R = 10, T = 12, B = 22;
  const lo0 = Math.min(...pts.map(p => p.rating - Math.min(p.se ?? 0, 300)));
  const hi0 = Math.max(...pts.map(p => p.rating + Math.min(p.se ?? 0, 300)));
  const pad = Math.max(25, (hi0 - lo0) * 0.08);
  const lo = Math.floor((lo0 - pad) / 50) * 50, hi = Math.ceil((hi0 + pad) / 50) * 50;
  const x = (i) => L + (i * (W - L - R)) / (pts.length - 1);
  const y = (v) => T + ((hi - v) * (H - T - B)) / Math.max(1, hi - lo);
  const band = pts.map((p, i) => `${x(i).toFixed(1)},${y(p.rating + Math.min(p.se ?? 0, 300)).toFixed(1)}`)
    .concat([...pts].reverse().map((p, j) => `${x(pts.length - 1 - j).toFixed(1)},${y(p.rating - Math.min(p.se ?? 0, 300)).toFixed(1)}`)).join(' ');
  const line = pts.map((p, i) => `${x(i).toFixed(1)},${y(p.rating).toFixed(1)}`).join(' ');
  const grid = [lo, Math.round((lo + hi) / 2 / 50) * 50, hi].map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="rgb(var(--ink-700))" stroke-dasharray="3 4"/>
    <text x="${L - 6}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="rgb(var(--ink-400))">${v}</text>`).join('');
  const day = (t) => new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' });
  const dots = pts.map((p, i) => {
    const prov = p.se != null && p.se > PROVISIONAL_SE;
    return `<circle cx="${x(i).toFixed(1)}" cy="${y(p.rating).toFixed(1)}" r="3.5" fill="${prov ? 'rgb(var(--ink-900))' : 'currentColor'}" stroke="currentColor" stroke-width="1.5"><title>${day(p.at)}: ${p.rating}${p.se != null ? ` ± ${p.se}` : ''} after ${p.hands} hands${prov ? ' (provisional)' : ''}</title></circle>`;
  }).join('');
  const first = pts[0], last = pts.at(-1);
  const settled = pts.find(p => p.se == null || p.se <= PROVISIONAL_SE);
  const d = settled && settled !== last ? last.rating - settled.rating : null;
  return `<div class="panel panel-pad space-y-2">
    <div class="flex items-baseline justify-between gap-3 flex-wrap">
      <div class="h-sec"><span class="text-amber-300">Your Play rating · ${LEVELS[getLevel()].short}</span></div>
      <div class="text-xs text-ink-400">${pts.length} sessions${d != null ? ` · <span class="${d > 0 ? 'text-emerald-300' : d < 0 ? 'text-rose-300' : ''}">${d > 0 ? '+' : ''}${d}</span> since ${day(settled.at)}` : ''}</div>
    </div>
    <svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" class="max-w-full h-auto text-amber-300" role="img" aria-label="Play rating over your last ${pts.length} sessions, ${first.rating} to ${last.rating}">
      ${grid}
      <polygon points="${band}" fill="currentColor" opacity="0.12"/>
      <polyline points="${line}" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
      ${dots}
      <text x="${L}" y="${H - 5}" font-size="11" fill="rgb(var(--ink-400))">${day(first.at)}</text>
      <text x="${W - R}" y="${H - 5}" text-anchor="end" font-size="11" fill="rgb(var(--ink-400))">${day(last.at)}</text>
    </svg>
    <p class="text-xs text-ink-400">Your rating after each session, pooled over your last 1000 hands. The shaded band is its ± spread: it narrows as you play. Hollow dots are still provisional.</p>
  </div>`;
}

// ------------------------------------------------------------------ setup

function setup(container) {
  const st = settings();
  const mine = playRating();
  const bots = [...AGENT_IDS].sort((a, b) => eloOf(a) - eloOf(b));
  const known = playStore().models || {};
  container.innerHTML = `<div class="page space-y-6 fade-up">
    <div class="flex items-end justify-between gap-4 flex-wrap">
      <div><div class="h-sec">Play</div><h1 class="h-title">Choose your opponent</h1>
        <p class="muted mt-1 text-sm">Heads-up, ${st.huStack ?? 100}bb, button vs big blind. Every decision is graded at your level; the coach shows the other level's answer too.</p></div>
      <div class="flex items-end gap-3 flex-wrap max-w-full">${playTabs('')}<div class="stat min-w-[150px]"><div class="k">Play rating · ${LEVELS[getLevel()].short}</div><div class="v text-amber-200">${mine ? ratingText(mine.rating, mine.se) : '—'}</div>
        <div class="s">${mine ? `${mine.hands} hands · ${mine.edge >= 0 ? '+' : ''}${Math.round(mine.edge)}bb/100 vs the bots on the same cards` : `rated after ${MIN_RATED} hands`}</div></div></div>
    </div>
    ${ratingChart(playRatingSeries(), chartWidth(container))}
    <div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
      ${bots.map(id => {
        const a = AGENTS[id];
        const on = id === st.bot;
        return `<button data-bot="${id}" class="text-left panel panel-pad transition hover:border-ink-500 ${on ? 'ring-2 ring-emerald-400 border-emerald-500/60 bg-emerald-500/10' : ''}">
          <div class="flex items-center justify-between">
            <div class="flex items-center gap-2"><span class="text-lg font-semibold text-white">${a.name}</span>
              ${a.kind === 'thinker' ? '<span class="tag text-violet-200 border-violet-500/40 bg-violet-500/10">thinks</span>' : ''}</div>
            <span class="pill">${eloOf(id)}</span>
          </div>
          <div class="text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-400 mt-1">${levelOf(eloOf(id))}</div>
          <p class="text-sm text-ink-300 mt-2 leading-snug">${a.blurb}</p>
          ${known[id]?.hands ? `<div class="text-xs text-amber-200/80 mt-2">Has seen you play ${known[id].hands} hands</div>` : ''}
        </button>`;
      }).join('')}
    </div>
    <div class="panel panel-pad space-y-2"><div class="h-sec">The coach grades you at</div>${levelSwitch()}</div>
    <div class="panel panel-pad grid md:grid-cols-3 gap-5">
      <div class="space-y-2"><div class="h-sec">Coach</div>
        ${seg('coach', [{ v: 'decision', label: 'Every decision' }, { v: 'hand', label: 'After each hand' }, { v: 'off', label: 'Session review only' }], st.coach)}
        <p class="text-xs text-ink-400">${{ decision: 'See the verdict after each decision. The hand pauses when you make a mistake.', hand: 'Play the hand uninterrupted, then see how each decision rated.', off: 'Play a clean session, like a real game. The review comes at the end.' }[st.coach]}</p>
      </div>
      <div class="space-y-2"><div class="h-sec">Session</div>
        ${seg('length', [{ v: 0, label: 'Endless' }, { v: 25, label: '25 hands' }, { v: 50, label: '50' }, { v: 100, label: '100' }], st.length)}
        <p class="text-xs text-ink-400">Your rating is duplicate-corrected: every hand is replayed with the bot in your seat holding your cards, and you are rated on how much better than him you did, in bb/100, on the bot ladder's scale. Folding everything or shoving everything rates far below him. EV lost per decision is shown separately as decision quality.</p>
      </div>
      <div class="space-y-2"><div class="h-sec">Stacks</div>
        ${seg('huStack', [{ v: 40, label: '40bb' }, { v: 100, label: '100bb' }, { v: 200, label: '200bb' }], st.huStack ?? 100)}
        <p class="text-xs text-ink-400">${{ 40: 'Short: low SPR, more all-ins. Top pair is often a stack-off.', 100: 'The standard live buy-in.', 200: 'Deep: high SPR, implied odds, and one pair gets expensive.' }[st.huStack ?? 100]}</p>
      </div>
    </div>
    <button id="start" class="btn btn-primary btn-lg btn-block sticky bottom-3 z-20 shadow-lg">${icon('play', 'w-5 h-5')} Play ${AGENTS[st.bot].name}</button>
  </div>`;
  container.querySelectorAll('[data-bot]').forEach(b => b.addEventListener('click', () => {
    saveSettings({ ...settings(), bot: b.dataset.bot });
    setup(container);
  }));
  wireSeg(container, (name, v) => {
    saveSettings({ ...settings(), [name]: name === 'length' || name === 'huStack' ? Number(v) : v });
    setup(container);
  });
  wireLevel(container, () => setup(container));
  container.querySelector('#start').addEventListener('click', () => start(container));
}

function start(container) {
  const st = settings();
  const memory = playStore().models?.[st.bot] ?? null; // adaptive bots remember how you play
  sess = createSession({ botId: st.bot, length: st.length, coachMode: st.coach, model: memory, stack: st.huStack ?? 100, level: getLevel() });
  ui = { last: null, lastWeights: null, paused: false, recap: null, over: false };
  startHand(sess);
  table(container);
  window.scrollTo(0, 0);
}

// ------------------------------------------------------------------ table

function table(container) {
  clearTimeout(timer);
  timer = null;
  const s = sess.s;
  const heroTurn = heroToAct(sess) && !ui.paused;
  const botTurn = !s.done && !heroToAct(sess) && !ui.paused;
  const sum = summary(sess);
  const mode = sess.coachMode;

  // controls under the table
  let controls;
  if (ui.recap) {
    const over = sessionOver(sess);
    controls = `<div class="grid grid-cols-3 gap-2">
      <button id="end" class="btn btn-lg">End session</button>
      <button id="next" class="btn btn-primary btn-lg col-span-2">${over ? 'See the review' : 'Next hand'} ${icon('next', 'w-5 h-5')}</button></div>`;
  } else if (ui.paused) {
    // after a mistake you continue when you have read it; after a good play the next card follows by itself
    controls = ui.auto ? `<button id="continue" class="btn btn-lg btn-block">Next card… ${icon('next', 'w-5 h-5')}</button>`
      : `<button id="continue" class="btn btn-primary btn-lg btn-block">Continue ${icon('next', 'w-5 h-5')}</button>`;
  } else {
    const opts = heroTurn ? (coachReady(sess)?.options ?? null) : null;
    controls = heroTurn && opts ? actionBar(opts)
      : heroTurn ? `<div class="h-[60px] flex items-center justify-center text-sm text-ink-400">Reading his range…</div>`
        : `<div class="h-[60px] flex items-center justify-center text-sm text-ink-400">${AGENTS[sess.botId].name} to act</div>`;
  }

  // coach column
  let coachHtml = '';
  if (ui.recap) {
    coachHtml = handRecap(sess, ui.recap, { showDecisions: mode !== 'off' });
  } else if (mode === 'decision' && ui.last) {
    coachHtml = coachCard(ui.last, { weights: ui.lastWeights, botName: AGENTS[sess.botId].name, live: !!ui.lastState && !ui.last.preflop && ui.last.street > 0, titled: true });
  } else if (mode !== 'decision') {
    coachHtml = `<div class="text-sm text-ink-400">${mode === 'hand' ? 'The coach speaks at the end of the hand.' : 'Coach off. Your review comes at the end of the session.'}</div>`;
  } else {
    coachHtml = `<div class="text-sm text-ink-400">Make your decision. ${sess.level === 1 ? 'Level 1: the coach grades it as if he played solid.' : `The coach grades it against ${AGENTS[sess.botId].name}'s real range.`}</div>`;
  }

  // keep open panels open across re-renders (the bot acting re-draws the page)
  const openState = [...container.querySelectorAll('#coach details')].map(d => d.open);
  container.innerHTML = `<div class="page">
    <div class="flex items-center justify-between mb-3 gap-3">
      <div class="flex items-center gap-2 text-sm text-ink-300">
        <span class="font-semibold text-white">Hand ${sess.handNo}${sess.length ? ` / ${sess.length}` : ''}</span>
        <span>·</span><span>${sess.stack ?? 100}bb stacks</span>
        <span>·</span><span>${sess.coachMode === 'decision' ? 'Coach on' : sess.coachMode === 'hand' ? 'Coach after hands' : 'Coach off'}</span>
      </div>
      <a href="#play/new" class="btn btn-quiet text-sm">${icon('back', 'w-4 h-4')} Opponents</a>
    </div>
    <div class="grid lg:grid-cols-[minmax(0,1fr)_380px] lg:grid-rows-[auto_1fr] gap-5 lg:grid-flow-dense items-start">
      <div class="space-y-4 min-w-0">
        ${liveTable(sess, { thinking: botTurn, holdBoard: ui.paused && ui.last?.board ? ui.last.board.length : null })}
        <div id="controls">${controls}</div>
      </div>
      <div class="study-side space-y-4 lg:col-start-2 lg:row-start-1 lg:row-span-2">
        <div class="panel panel-pad" id="coach">${coachHtml}</div>
        ${sessionPanel(sess, sum)}
      </div>
      <div class="panel panel-pad min-w-0">${historyHtml(s, sess.hero, null, AGENTS[sess.botId].name)}</div>
    </div>
  </div>`;

  container.querySelectorAll('#coach details').forEach((d, i) => { if (openState[i]) d.open = true; });
  fitSide(container);
  const rvEl = container.querySelector('details[data-rangeview]');
  if (rvEl && ui.rangeHtml) { rvEl.dataset.done = '1'; rvEl.querySelector('.body').innerHTML = ui.rangeHtml; }
  wire(container);
  tableMotion(container);
  coachSheet(container);

  if (botTurn) {
    timer = setTimeout(() => {
      timer = null;
      if (!container.isConnected || !sess) return;
      const b = botAct(sess);
      fxAction(b?.type || '');
      afterAction(container);
    }, BOT_DELAY);
  } else if (heroTurn && !coachReady(sess)) {
    // compute the coach (and the options) off the paint
    timer = setTimeout(() => {
      timer = null;
      if (!container.isConnected || !sess) return;
      coachNow(sess);
      table(container);
    }, 16);
  }
}

function afterAction(container) {
  if (sess.s.done) {
    ui.recap = endHand(sess);
    addHand(packHU(sess, ui.recap, AGENTS[sess.botId].name));
    recordSession();
    ui.paused = false; ui.auto = false;
  }
  table(container);
}

function wire(container) {
  container.querySelectorAll('#controls [data-i]').forEach(b => b.addEventListener('click', () => choose(container, Number(b.dataset.i))));
  container.querySelector('#continue')?.addEventListener('click', guarded(() => { clearTimeout(holdTimer); ui.auto = false; ui.paused = false; table(container); }));
  const rv = container.querySelector('details[data-rangeview]');
  const fill = () => {
    if (!rv || !rv.open || rv.dataset.done) return;
    rv.dataset.done = '1';
    const state = ui.lastState;
    if (ui.rvFor === state) return; // already working on it
    ui.rvFor = state;
    setTimeout(() => {
      if (!sess || ui.lastState !== state) return;
      const bv = bucketView(state, sess.hero, coachAgent(sess, sess.level, state), { level: sess.level });
      if (bv?.v) bv.v.read = sess.level !== 1 && sess.agent.kind === 'thinker';
      ui.rangeHtml = bucketViewHtml(bv, state.holes[sess.hero]);
      const el = container.querySelector('details[data-rangeview] .body');
      if (el) el.innerHTML = ui.rangeHtml;
    }, 30);
  };
  rv?.addEventListener('toggle', fill);
  fill();
  container.querySelector('#next')?.addEventListener('click', guarded(() => nextHand(container)));
  container.querySelector('#end')?.addEventListener('click', guarded(() => { ui.over = true; recordSession(); review(container); }));
}

/**
 * A double tap must not act twice: the second tap lands on whatever replaced the button (an
 * action after Next / Continue, or Continue / End session / your next action after an action).
 */
const tooSoon = () => performance.now() - (ui.guardAt || 0) < 400;
const guarded = (fn) => () => { if (tooSoon()) return; ui.guardAt = performance.now(); fn(); };

function choose(container, i) {
  if (tooSoon()) return;
  if (!heroToAct(sess) || ui.paused || !coachReady(sess)) return;
  fxAction(container.querySelector(`#controls [data-i="${i}"]`)?.textContent);
  ui.guardAt = performance.now();
  const s0 = sess.s;
  ui.lastState = s0;
  ui.rangeHtml = null;
  const d = heroAct(sess, i);
  if (d && !d.preflop && d.street > 0 && d.street < 3) d.nextJob = () => nextPlayJob(s0, sess.hero, d.options[d.best], sess.level === 2 ? sess.agent : 'reg', sess.level);
  ui.last = d;
  ui.lastWeights = !d.preflop && sess.coachMode === 'decision' ? villainRange(s0, 1 - sess.hero, typeof coachAgent(sess, sess.level, s0) === 'string' ? { id: 'reg', kind: 'profile' } : sess.agent) : null;
  const bad = d.verdict === 'mistake' || d.verdict === 'blunder';
  if (sess.coachMode === 'decision' && bad && !sess.s.done) ui.paused = true;
  // a good play that ends the street: hold the next card for a moment, so the verdict you are shown
  // is about the board you are looking at (tap to go on at once)
  else if (sess.coachMode === 'decision' && !sess.s.done && sess.s.street > d.street) holdNext(() => table(container), container);
  if (sess.coachMode === 'decision') setTimeout(() => fxVerdict(d.verdict), 240);
  afterAction(container);
}

let holdTimer = null;
function holdNext(redraw, container) {
  ui.paused = true; ui.auto = true;
  clearTimeout(holdTimer);
  holdTimer = setTimeout(() => { if (!ui.auto) return; ui.auto = false; ui.paused = false; if (container.isConnected) redraw(); }, 1700);
}

function nextHand(container) {
  resetDeal(); fx('card');
  if (sessionOver(sess)) {
    ui.over = true;
    recordSession();
    review(container);
    return;
  }
  ui.recap = null;
  ui.last = null;
  ui.lastWeights = null;
  ui.lastState = null;
  startHand(sess);
  table(container);
  window.scrollTo(0, 0);
}

function onKey(container, e) {
  if (!sess || ui.over || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'Enter' || e.key === ' ') {
    const b = container.querySelector('#continue, #next');
    if (b) { e.preventDefault(); b.click(); }
    return;
  }
  const n = Number(e.key);
  if (n >= 1 && n <= 9) container.querySelector(`#controls [data-i="${n - 1}"]`)?.click();
}

// ------------------------------------------------------------------ review

function review(container) {
  clearTimeout(timer);
  const sum = summary(sess);
  const past = playStore().sessions.slice(-8).reverse();
  container.innerHTML = `<div class="page">${reviewHtml(sess, sum, past)}</div>`;
  container.querySelector('#rv-again')?.addEventListener('click', () => start(container));
  container.querySelector('#rv-new')?.addEventListener('click', () => { sess = null; setup(container); });
}

export { esc, fmtBB, disc };

/** The heads-up session still open on the table (for Home), or null. */
export function activeHeadsUp() {
  if (!sess || ui.over || !sess.hands.length) return null;
  return { bot: sess.botId, hands: sess.hands.length, net: sess.hands.reduce((a, h) => a + h.net, 0) };
}
