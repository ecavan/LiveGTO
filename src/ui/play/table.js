/**
 * Live table: you and up to five players from a live $1/$2 pool, each a mix of styles. Read them
 * from their stats (VPIP / PFR) or reveal their styles; the coach grades every decision.
 */
import { coachSheet } from '../kit.js';
import { tableMotion } from '../motion.js';
import { resetDeal } from '../kit.js';
import { fx, fxAction, fxVerdict } from '../fx.js';
import {
  createTable, startHand, resetStacks, heroToAct, coachNow, coachReady, heroAct, botAct, endHand, summary, HERO, coachTable,
} from '../../engine/ring/session.js';
import { getLevel } from '../../engine/level.js';
import { board, pot, potShown, posOf, legal } from '../../engine/ring/game.js';
import { styleLabel, styleShort, ARCHETYPES, adjustment, LEVELS } from '../../engine/ring/players.js';
import { settings, saveSettings } from '../../store.js';
import { ringTable, fmtBB, seg, wireSeg, icon, esc, stat, handText, disc, verdict, sprOf, levelSwitch, wireLevel, fitSide } from '../kit.js';
import { actionBar, coachCard, decisionRow, playTabs, bucketViewHtml, evNoteFor, handName } from './views.js';
import { ringBucketView } from '../../engine/ring/coach.js';
import { pct } from '../../engine/potmath.js';
import { cardStr, classify } from '../../engine/hu/hand.js';
import { addHand, packTable } from '../../engine/history.js';

let t = null;
let ui = { last: null, paused: false, recap: null, over: false, reveal: false };
let timer = null;
let keyHandler = null;
const STREET = ['Preflop', 'Flop', 'Turn', 'River'];
const byRank = (h) => [...h].sort((a, b) => (b >> 2) - (a >> 2));

export function render(container, params = []) {
  if (params[0] === 'go') { history.replaceState(null, '', '#play/table'); if (!t) setTimeout(() => { if (container.isConnected) container.querySelector('#start')?.click(); }, 80); }
  if (!t) setup(container);
  else if (ui.over) review(container);
  else draw(container);
  keyHandler = (e) => {
    if (!t || ui.over || e.metaKey || e.ctrlKey) return;
    if (e.key === 'Enter' || e.key === ' ') { const b = container.querySelector('#continue, #next'); if (b) { e.preventDefault(); b.click(); } }
    const n = Number(e.key);
    if (n >= 1 && n <= 9) container.querySelector(`#controls [data-i="${n - 1}"]`)?.click();
  };
  window.addEventListener('keydown', keyHandler);
  return () => { clearTimeout(timer); timer = null; window.removeEventListener('keydown', keyHandler); };
}

function setup(container) {
  const st = settings();
  const size = st.tableSize ?? 6;
  const level = st.tableLevel ?? 'medium';
  container.innerHTML = `<div class="page space-y-6 fade-up">
    <div class="flex items-end justify-between gap-4 flex-wrap">
      <div><div class="h-sec">Play</div><h1 class="h-title">Live table</h1>
        <p class="muted mt-1 text-sm max-w-2xl">Sit down with up to five players from a live $1/$2 pool: stations, whales, nits, maniacs, regs, sharks and pros, and mixes of them. Choose how tough the table is. Nobody wears a label: read them from how they play. They read you too.</p></div>
      ${playTabs('table')}
    </div>
    <div class="grid sm:grid-cols-3 gap-3">
      ${Object.entries(LEVELS).map(([k, L]) => `<button data-level="${k}" class="text-left panel panel-pad transition hover:border-ink-500 ${k === level ? 'ring-2 ring-emerald-400 border-emerald-500/60 bg-emerald-500/10' : ''}">
        <div class="flex items-center justify-between"><span class="text-lg font-semibold text-white">${L.name}</span>
          <span class="flex gap-1">${[0, 1, 2].map(j => `<i class="inline-block w-2 h-2 rounded-full ${j <= ['easy', 'medium', 'hard'].indexOf(k) ? 'bg-amber-300' : 'bg-ink-600'}"></i>`).join('')}</span></div>
        <p class="text-sm text-ink-300 mt-2 leading-snug">${L.blurb}</p>
        <p class="text-xs text-ink-400 mt-2">${{ easy: 'A solid reg wins about 20bb/100 here.', medium: 'A solid reg wins about 15bb/100 here.', hard: 'A solid reg barely beats this table: under 5bb/100.' }[k]}</p>
      </button>`).join('')}
    </div>
    <div class="panel panel-pad space-y-2"><div class="h-sec">The coach grades you at</div>${levelSwitch()}</div>
    <div class="panel panel-pad grid md:grid-cols-2 lg:grid-cols-4 gap-5">
      <div class="space-y-2"><div class="h-sec">Players</div>
        ${seg('size', [{ v: 4, label: '4' }, { v: 5, label: '5' }, { v: 6, label: '6-max' }], size)}</div>
      <div class="space-y-2"><div class="h-sec">Stacks</div>
        ${seg('stacks', [{ v: 'even', label: '100bb' }, { v: 'mixed', label: 'Live mix' }, { v: 'deep', label: '200bb' }], st.tableStacks ?? 'even')}
        <p class="text-xs text-ink-400">${{ even: 'Everyone buys in for 100bb.', mixed: 'Like a real game: $50 short stacks next to $600 deep ones. You buy in for 100bb. Watch the SPR.', deep: 'Everyone buys in for 200bb: implied odds and big pots.' }[st.tableStacks ?? 'even']} Stacks carry over from hand to hand; bust and you rebuy.</p></div>
      <div class="space-y-2"><div class="h-sec">Coach</div>
        ${seg('coach', [{ v: 'decision', label: 'Every decision' }, { v: 'hand', label: 'After hands' }, { v: 'off', label: 'Off' }], st.coach)}</div>
      <div class="space-y-2"><div class="h-sec">Player styles</div>
        ${seg('reveal', [{ v: 'hide', label: 'Read them' }, { v: 'show', label: 'Show' }], st.reveal ? 'show' : 'hide')}
        <p class="text-xs text-ink-400">"Read them" shows only their stats (VPIP / PFR), like a HUD, until you reveal.</p></div>
    </div>
    <button id="start" class="btn btn-primary btn-lg btn-block sticky bottom-3 z-20 shadow-lg">${icon('play', 'w-5 h-5')} Take a seat</button>
  </div>`;
  wireSeg(container, (name, v) => {
    const cur = settings();
    if (name === 'size') cur.tableSize = Number(v);
    if (name === 'coach') cur.coach = v;
    if (name === 'reveal') cur.reveal = v === 'show';
    if (name === 'stacks') cur.tableStacks = v;
    saveSettings(cur);
    setup(container);
  });
  wireLevel(container, () => setup(container));
  container.querySelectorAll('[data-level]').forEach(b => b.addEventListener('click', () => {
    saveSettings({ ...settings(), tableLevel: b.dataset.level });
    setup(container);
  }));
  container.querySelector('#start').addEventListener('click', () => {
    const cur = settings();
    t = createTable({ n: cur.tableSize ?? 6, coachMode: cur.coach, level: cur.tableLevel ?? 'medium', stacks: cur.tableStacks ?? 'even', coachLevel: getLevel() });
    window.scrollTo(0, 0);
    ui = { last: null, paused: false, recap: null, over: false, reveal: !!cur.reveal };
    startHand(t);
    draw(container);
  });
}

/** Each seat's last action on the current street (for the tags). */
function lastActions(s) {
  const out = {};
  for (const e of s.log) {
    if (e.street !== s.street && !s.done) continue;
    const lab = e.type === 'fold' ? 'Fold' : e.type === 'check' ? 'Check' : e.type === 'call' ? `Call ${e.amount}` : e.type === 'bet' ? `Bet ${e.amount}` : e.type === 'raise' ? `Raise ${e.to}` : e.callAllIn ? `Call all-in` : `All-in ${e.to}`;
    out[e.seat] = { lab, tone: e.type === 'fold' ? 't-fold' : ['bet', 'raise', 'allin'].includes(e.type) ? 't-aggr' : '' };
  }
  return out;
}

function hudLine(p) {
  const h = p.hud;
  if (!h || h.hands < 8) return `${h?.hands ?? 0} hand${h?.hands === 1 ? '' : 's'}`;
  return `${Math.round((100 * h.vpip) / h.hands)} / ${Math.round((100 * h.pfr) / h.hands)}`;
}

function tableHtml(thinking) {
  const s = t.s;
  const acts = lastActions(s);
  const reveal = s.done && s.result.showdown;
  const seats = t.players.map((p, i) => {
    const pos = posOf(s, i);
    const hero = i === HERO;
    const a = acts[i];
    const winner = s.done && s.result.winners.includes(i);
    return {
      name: hero ? 'You' : p.name,
      sub: hero ? pos : `${pos} · ${ui.reveal ? styleShort(p) : hudLine(p)}`,
      stack: fmtBB(s.stacks[i]),
      cards: hero ? byRank(s.holes[i]) : s.folded[i] ? null : reveal ? byRank(s.holes[i]) : 'back',
      folded: s.folded[i],
      dealer: i === s.btn,
      bet: s.done ? 0 : s.streetBet[i],
      acting: !s.done && s.toAct === i,
      hero,
      tag: winner ? `Wins ${fmtBB(s.result.won ? s.result.won[i] : s.result.net[i] + s.invested[i])}` : a?.lab,
      tagTone: winner ? 't-win' : a?.tone,
    };
  });
  // while the coach has stopped the hand on your last decision, the next street's card waits
  const bd = s.done ? s.runout.slice(0, s.result.showdown ? 5 : board(s).length) : ui.paused && ui.last?.board ? board(s).slice(0, ui.last.board.length) : board(s);
  return ringTable({
    seats, board: bd,
    pot: s.done ? potShown(s) : pot(s) - s.streetBet.reduce((x, y) => x + y, 0),
    spr: s.done || s.folded[HERO] ? null : sprOf({ street: s.street, stacks: s.stacks, streetBet: s.streetBet, pot: pot(s), live: s.holes.map((_, i) => i).filter(i => !s.folded[i]), seat: HERO }),
    note: thinking ? `${t.players[s.toAct].name} is thinking…` : '',
  });
}

function historyHtml() {
  const s = t.s;
  const lines = [];
  let street = -1;
  for (const e of s.log) {
    if (e.street !== street) {
      street = e.street;
      const cs = street === 0 ? [] : street === 1 ? s.runout.slice(0, 3) : [s.runout[street + 1]];
      lines.push({ head: STREET[street], cards: cs, acts: [] });
    }
    const who = e.seat === HERO ? 'You' : t.players[e.seat].name;
    const a = e.type === 'call' ? `call ${e.amount}` : e.type === 'raise' ? `raise to ${e.to}` : e.type === 'bet' ? `bet ${e.amount}` : e.type === 'allin' ? (e.callAllIn ? 'call all-in' : `all-in ${e.to}`) : e.type;
    if (e.type !== 'fold' || e.seat === HERO || e.street > 0) lines.at(-1).acts.push(`<span class="${e.seat === HERO ? 'text-ink-100' : 'text-amber-200/90'}">${esc(who)} ${a}</span>`);
  }
  if (!lines.length) return `<div class="text-sm text-ink-400">Blinds 0.5/1. ${t.arrivals.join(' ')}</div>`;
  return `<div class="space-y-1 text-sm">${t.arrivals.length ? `<div class="text-xs text-ink-400">${esc(t.arrivals.join(' '))}</div>` : ''}${lines.map(l => `<div class="flex gap-2 flex-wrap items-baseline">
    <span class="text-ink-400 w-14 shrink-0">${l.head}</span>${l.cards.length ? `<span class="mr-1">${handText(l.cards.map(cardStr))}</span>` : ''}
    <span class="text-ink-300">${l.acts.join(', ') || `<span class="text-ink-500">${l !== lines.at(-1) || t.s.done ? 'everyone else folds' : t.s.toAct === HERO ? (t.s.street === 0 ? 'folded to you' : 'you are first to act') : 'to act…'}</span>`}</span></div>`).join('')}</div>`;
}

function sessionPanel() {
  const sum = summary(t);
  const tone = (x) => (x > 0 ? 'text-emerald-300' : x < 0 ? 'text-rose-300' : '');
  const st = t.stats;
  const read = st.hands >= 15
    ? (st.vpip / st.hands < 0.18 ? 'They see you as tight: expect more steals of your blinds.' : st.pfr / st.hands > 0.28 ? 'They see you as aggressive: they will call your raises lighter.' : 'They see you as a solid player.')
    : 'They are still sizing you up.';
  const learners = t.players.filter(Boolean).map(p => adjustment(p, st)).reduce((a, b) => Math.max(a, b), 0);
  const evNow = sum.evLost + (t.hands.at(-1)?.decisions === t.decisions ? 0 : (t.decisions || []).reduce((x, d) => x + (d.loss || 0), 0));
  // and the share of good decisions, the hand in progress included
  const allNow = [...t.hands.flatMap(h => h.decisions), ...(t.hands.at(-1)?.decisions === t.decisions ? [] : t.decisions || [])];
  const accNow = allNow.length ? allNow.filter(d => d.verdict === 'best' || d.verdict === 'fine').length / allNow.length : sum.accuracy;
  return `<div class="panel panel-pad space-y-3">
    <div class="grid grid-cols-3 gap-2">
      ${stat('Hands', sum.hands, '', '!text-xl')}
      ${stat('Result', `<span class="${tone(sum.net)}">${fmtBB(sum.net, { sign: true })}</span>`, '', '!text-xl')}
      ${stat('EV lost', evNow >= 0.005 ? fmtBB(evNow).replace('bb', '') : '0', `bb · ${pct(accNow)} good`, evNow >= 0.05 ? '!text-xl text-rose-300' : '!text-xl')}
    </div>
    <div class="text-xs text-ink-300">You: VPIP <b class="text-white">${pct(sum.vpip)}</b> · PFR <b class="text-white">${pct(sum.pfr)}</b>. ${read}${learners > 0.05 ? ` The sharpest player has adjusted ${pct(learners)} to you.` : ''}</div>
    ${disc('Who is at the table', `<div class="space-y-1.5">${t.players.map((p, i) => (p ? `<div class="flex justify-between gap-2 text-sm"><span class="text-white">${esc(p.name)}</span>
      <span class="text-ink-300 text-right">${ui.reveal ? `${styleLabel(p)} <span class="text-ink-500">·</span> ` : ''}VPIP/PFR ${hudLine(p)}</span></div>` : '')).join('')}
      <button id="reveal" class="btn btn-quiet !px-0 text-sm">${ui.reveal ? 'Hide styles' : 'Reveal their styles'}</button>
      ${ui.reveal ? `<div class="text-xs text-ink-400 space-y-0.5 pt-1 border-t border-ink-700/60">${[...new Set(t.players.filter(Boolean).flatMap(p => Object.keys(p.mix)))].map(k => `<div><b class="text-ink-200">${esc(ARCHETYPES[k].name)}</b>: ${esc(ARCHETYPES[k].blurb)}</div>`).join('')}</div>` : ''}</div>`)}
  </div>`;
}

function recapHtml(h) {
  const s = t.s;
  const won = h.net > 0, lost = h.net < 0;
  let line;
  if (h.showdown) {
    const shown = s.holes.map((x, i) => i).filter(i => !s.folded[i]);
    line = shown.map(i => `${i === HERO ? 'You' : esc(t.players[i].name)}: ${handText(byRank(s.holes[i]).map(cardStr))} ${handName(s.holes[i], s.runout)}`).join(' · ');
  } else if (s.folded[HERO]) line = 'You folded.';
  else {
    // who gave up, and to what: "Rosa folded to your bet."
    const mine = [...s.log].reverse().find(e => e.seat === HERO);
    const after = mine ? s.log.slice(s.log.indexOf(mine) + 1).filter(e => e.type === 'fold') : [];
    const what = !mine ? null : mine.type === 'bet' ? 'bet' : mine.type === 'raise' ? 'raise' : mine.type === 'allin' && !mine.callAllIn ? 'shove' : null;
    line = what ? `${after.length === 1 ? esc(t.players[after[0].seat].name) : 'Everyone'} folded to your ${what}.` : 'Everyone else folded.';
  }
  const quality = h.evLost > 0.005 ? `<span class="text-rose-300">Your decisions cost ${fmtBB(h.evLost)} of EV.</span>` : (h.decisions.length ? '<span class="text-emerald-300">No EV lost.</span>' : '');
  const why = h.showdown ? showdownWhy(s) : [];
  return `<div class="space-y-3 fade-up">
    <div class="verdict ${won ? 'v-best' : lost ? 'v-mistake' : 'v-fine'}">
      <div class="text-lg font-semibold ${won ? 'text-emerald-300' : lost ? 'text-rose-300' : 'text-sky-300'}">${won ? `You won ${fmtBB(h.net)}` : lost ? `You lost ${fmtBB(-h.net)}` : 'No chips changed hands for you'}</div>
      <div class="text-sm text-ink-200 mt-1">${line}</div>
      <div class="text-sm mt-1">${quality}</div>
    </div>
    ${why.length ? `<div class="rounded-xl bg-ink-850 border border-ink-700 px-3 py-2.5 space-y-1 text-sm text-ink-200"><div class="text-[11px] uppercase tracking-wider text-ink-400 font-semibold">Why they played it that way</div>${why.map(w => `<p>${w}</p>`).join('')}</div>` : ''}
    ${t.coachMode !== 'off' && h.decisions.length ? `<div class="space-y-2">${h.decisions.map((d, i) => decisionRow(d, i, { evNote: evNote(d), hideType: !ui.reveal })).join('')}</div>` : ''}
  </div>`;
}

/**
 * At showdown, one line per opponent who showed: what his line was (value, bluff, calling down)
 * and, when styles are shown, the style that explains it. Reads are made of these.
 */
function showdownWhy(s) {
  const out = [];
  for (let i = 1; i < s.n; i++) {
    if (s.folded[i]) continue;
    const p = t.players[i];
    const main = Object.entries(p.mix).sort((a, b) => b[1] - a[1])[0][0];
    const A = ARCHETYPES[main];
    const cls = classify(s.holes[i], s.runout);
    const made = handName(s.holes[i], s.runout);
    const acts = s.log.filter(e => e.seat === i && e.street >= 1);
    const aggr = acts.filter(e => e.type === 'bet' || e.type === 'raise' || (e.type === 'allin' && !e.callAllIn));
    const calls = acts.filter(e => e.type === 'call' || (e.type === 'allin' && e.callAllIn));
    const weak = cls === 'air' || cls === 'weak' || cls === 'draw';
    const cards = handText(byRank(s.holes[i]).map(cardStr));
    const pre = s.log.filter(e => e.seat === i && e.street === 0);
    const preShove = pre.find(e => e.type === 'allin' && !e.callAllIn);
    const preCallAllIn = pre.find(e => (e.type === 'allin' && e.callAllIn) || (e.type === 'call' && s.stacks[i] <= 1e-9 && !acts.length));
    let what;
    if (!acts.length && preShove) what = `moved all-in preflop with ${cards}`;
    else if (!acts.length && preCallAllIn) what = `called an all-in preflop with ${cards}`;
    else if (aggr.length && weak) what = `bet ${aggr.length > 1 ? `${aggr.length} times` : ''} as a bluff with ${cards} (${made})`;
    else if (aggr.length) what = `bet for value with ${cards} (${made})`;
    else if (calls.length >= 2 && (weak || cls === 'medium')) what = `called ${calls.length} bets with just ${cards} (${made})`;
    else if (calls.length) what = `called with ${cards} (${made})`;
    else what = `checked it down with ${cards} (${made})`;
    const style = ui.reveal ? ` His style: <b class="text-amber-200">${esc(styleLabel(p))}</b> (${esc(A.blurb)}).` : ' Note it: it tells you how he plays.';
    out.push(`<b class="text-white">${esc(p.name)}</b> ${what.replace(/\s+/g, ' ')}.${style}`);
  }
  return out;
}

const evNote = (d) => evNoteFor(d, { table: true });

function draw(container) {
  clearTimeout(timer);
  timer = null;
  const s = t.s;
  const heroTurn = heroToAct(t) && !ui.paused;
  const botTurn = !s.done && !heroToAct(t) && !ui.paused;
  let controls;
  if (ui.recap) {
    controls = `<div class="grid grid-cols-3 gap-2"><button id="end" class="btn btn-lg">Leave table</button>
      <button id="next" class="btn btn-primary btn-lg col-span-2">Next hand ${icon('next', 'w-5 h-5')}</button></div>`;
  } else if (ui.paused) {
    controls = ui.auto ? `<button id="continue" class="btn btn-lg btn-block">Next card… ${icon('next', 'w-5 h-5')}</button>`
      : `<button id="continue" class="btn btn-primary btn-lg btn-block">Continue ${icon('next', 'w-5 h-5')}</button>`;
  } else {
    const k = heroTurn ? coachReady(t) : null;
    controls = k ? actionBar(k.options)
      : `<div class="h-[60px] flex items-center justify-center text-sm text-ink-400">${heroTurn ? 'Reading the table…' : s.folded[HERO] ? 'You folded. Watching the hand…' : `${esc(t.players[s.toAct]?.name ?? '')} to act`}</div>`;
  }
  let coach;
  if (ui.recap) coach = recapHtml(ui.recap);
  else if (t.coachMode === 'decision' && ui.last) coach = coachCard(ui.last, { evNote: evNote(ui.last), live: !!ui.lastState && ui.last.street > 0, titled: true, hideType: !ui.reveal });
  else coach = `<div class="text-sm text-ink-400">${t.coachMode === 'decision' ? 'Make your decision. The coach grades it against every player still in the hand.' : t.coachMode === 'hand' ? 'The coach speaks at the end of the hand.' : 'Coach off.'}</div>`;
  const openState = [...container.querySelectorAll('#coach details, #side details')].map(d => d.open);
  container.innerHTML = `<div class="page">
    <div class="flex items-center justify-between mb-3 gap-3 flex-wrap">
      <div class="text-sm text-ink-300"><b class="text-white">Hand ${t.handNo}</b> · ${LEVELS[t.level].name} · ${t.n}-handed · graded at Level ${t.coachLevel ?? 2}${t.stacks === 'mixed' ? ' · live stacks' : t.stacks === 'deep' ? ' · 200bb' : ''} · you are <b class="text-white">${posOf(s, HERO)}</b></div>
      ${playTabs('table')}
    </div>
    <div class="grid lg:grid-cols-[minmax(0,1fr)_380px] lg:grid-rows-[auto_1fr] gap-5 lg:grid-flow-dense items-start">
      <div class="space-y-4 min-w-0">
        ${tableHtml(botTurn)}
        <div id="controls">${controls}</div>
      </div>
      <div id="side" class="study-side space-y-4 lg:col-start-2 lg:row-start-1 lg:row-span-2">
        <div class="panel panel-pad" id="coach">${coach}</div>
        ${sessionPanel()}
      </div>
      <div class="panel panel-pad min-w-0">${historyHtml()}</div>
    </div>
  </div>`;
  container.querySelectorAll('#coach details, #side details').forEach((d, i) => { if (openState[i]) d.open = true; });
  fitSide(container);
  tableMotion(container);
  coachSheet(container);
  // your range by bucket for the decision just made (sampled with the coach, off the paint)
  const rv = container.querySelector('details[data-rangeview]');
  if (rv && ui.rangeHtml) { rv.dataset.done = '1'; rv.querySelector('.body').innerHTML = ui.rangeHtml; }
  const fill = () => {
    if (!rv || !rv.open || rv.dataset.done || ui.rvFor === ui.lastState) return;
    rv.dataset.done = '1';
    const state = ui.lastState;
    ui.rvFor = state;
    setTimeout(() => {
      if (!t || ui.lastState !== state) return;
      const bv = ringBucketView(state, HERO, coachTable(t), t.snap);
      ui.rangeHtml = bucketViewHtml(bv, state.holes[HERO], 'Your range as a solid player has it on this line; each bucket priced against everyone still in (a few hands per bucket).');
      const el = container.querySelector('details[data-rangeview] .body');
      if (el) el.innerHTML = ui.rangeHtml;
    }, 40);
  };
  rv?.addEventListener('toggle', fill);
  fill();
  container.querySelectorAll('#controls [data-i]').forEach(b => b.addEventListener('click', () => choose(container, Number(b.dataset.i))));
  container.querySelector('#continue')?.addEventListener('click', guarded(() => { clearTimeout(holdTimer); ui.auto = false; ui.paused = false; draw(container); }));
  container.querySelector('#next')?.addEventListener('click', guarded(() => { ui.recap = null; ui.last = null; ui.lastState = null; ui.rangeHtml = null; resetDeal(); fx('card'); startHand(t); draw(container); }));
  container.querySelector('#end')?.addEventListener('click', guarded(() => { ui.over = true; review(container); }));
  container.querySelector('#reveal')?.addEventListener('click', () => { ui.reveal = !ui.reveal; draw(container); });

  if (botTurn) {
    const folded = s.folded[HERO];
    timer = setTimeout(() => {
      timer = null;
      if (!container.isConnected || !t) return;
      const b = botAct(t);
      if (!folded) fxAction(b?.type || '');
      after(container);
    }, folded ? 260 : 520);
  } else if (heroTurn && !coachReady(t)) {
    timer = setTimeout(() => { timer = null; if (!container.isConnected || !t) return; coachNow(t); draw(container); }, 16);
  }
}

function after(container) {
  if (t.s.done) { ui.recap = endHand(t); ui.paused = false; ui.auto = false; addHand(packTable(t, ui.recap, styleLabel)); }
  draw(container);
}

/**
 * A double tap must not act twice: the second tap lands on whatever replaced the button (an
 * action after Next / Continue, or Continue / Leave table after an action).
 */
const tooSoon = () => performance.now() - (ui.guardAt || 0) < 400;
const guarded = (fn) => () => { if (tooSoon()) return; ui.guardAt = performance.now(); fn(); };

let holdTimer = null;
function choose(container, i) {
  if (tooSoon()) return;
  if (!heroToAct(t) || ui.paused || !coachReady(t)) return;
  fxAction(container.querySelector(`#controls [data-i="${i}"]`)?.textContent);
  ui.guardAt = performance.now();
  ui.lastState = t.s;
  ui.rangeHtml = null;
  const d = heroAct(t, i);
  ui.last = d;
  if (t.coachMode === 'decision' && (d.verdict === 'mistake' || d.verdict === 'blunder') && !t.s.done) ui.paused = true;
  // a good play that ends the street: the next card waits a moment (see play.js)
  else if (t.coachMode === 'decision' && !t.s.done && t.s.street > d.street) {
    ui.paused = true; ui.auto = true;
    clearTimeout(holdTimer);
    holdTimer = setTimeout(() => { if (!ui.auto) return; ui.auto = false; ui.paused = false; if (container.isConnected) draw(container); }, 1700);
  }
  if (t.coachMode === 'decision') setTimeout(() => fxVerdict(d.verdict), 240);
  after(container);
}

function review(container) {
  clearTimeout(timer);
  const sum = summary(t);
  const all = t.hands.flatMap(h => h.decisions.map(d => ({ ...d, hand: h.no })));
  const worst = all.filter(d => d.loss > 0.01).sort((a, b) => b.loss - a.loss).slice(0, 8);
  const tone = (x) => (x > 0 ? 'text-emerald-300' : x < 0 ? 'text-rose-300' : '');
  container.innerHTML = `<div class="page space-y-5 fade-up">
    <div class="flex items-end justify-between gap-3 flex-wrap">
      <div><div class="h-sec">Session review</div><h1 class="h-title">Live table: ${LEVELS[t.level].name}, ${t.n}-handed</h1><p class="muted text-sm mt-1">Graded at Level ${t.coachLevel ?? 2} (${(t.coachLevel ?? 2) === 1 ? 'baseline' : 'exploit'})</p></div>
      <div class="flex gap-2 flex-wrap"><a class="btn" href="#review/s/${t.startedAt}">${icon('review', 'w-4 h-4')} Game review</a><button class="btn" id="rv-again">Same table</button><button class="btn btn-primary" id="rv-new">New table</button></div>
    </div>
    <div class="grid grid-cols-2 md:grid-cols-4 gap-3">
      ${stat('Decisions', pct(sum.accuracy), `${sum.blunders} blunders · ${sum.mistakes} mistakes`)}
      ${stat('EV lost', fmtBB(sum.evLost), `${Math.round(sum.lossPer100)}bb/100`, 'text-rose-200')}
      ${stat('Result', `<span class="${tone(sum.net)}">${fmtBB(sum.net, { sign: true })}</span>`, `${sum.hands} hands · ${fmtBB(Math.round(sum.bbPer100), { sign: true })}/100`)}
      ${stat('Your style', `${pct(sum.vpip)} / ${pct(sum.pfr)}`, 'VPIP / PFR (live winners: ~20 / 15)')}
    </div>
    <div class="panel panel-pad space-y-2"><div class="h-sec">The table</div>
      ${t.players.map((p, i) => (p ? `<div class="flex justify-between text-sm"><span class="text-white">${esc(p.name)}</span><span class="text-ink-300">${styleLabel(p)} · VPIP/PFR ${hudLine(p)}</span></div>` : '')).join('')}
    </div>
    <div class="space-y-2"><div class="h-sec">Biggest mistakes</div>
      ${worst.length ? worst.map(d => disc(`<span class="flex-1 flex items-center gap-2 min-w-0"><span class="text-ink-400 text-xs w-14">Hand ${d.hand}</span>
        <span class="truncate">${handText(byRank(d.hole).map(cardStr))} ${d.board.length ? 'on ' + handText(d.board.map(cardStr)) : ''}</span>
        <span class="ml-auto text-rose-300 text-xs font-semibold pr-2">${d.preflop ? 'off chart · ' : ''}−${d.loss.toFixed(2)}bb</span></span>`, coachCard(d, { evNote: evNote(d), hideType: !ui.reveal }))).join('') : '<p class="text-sm text-ink-400">None. Clean session.</p>'}
    </div>
  </div>`;
  container.querySelector('#rv-again').addEventListener('click', () => { ui = { ...ui, over: false, recap: null, last: null, lastState: null, rangeHtml: null }; t.hands = []; t.handNo = 0; t.startedAt = Date.now(); resetStacks(t); t.s = null; startHand(t); draw(container); });
  container.querySelector('#rv-new').addEventListener('click', () => { t = null; ui.over = false; setup(container); });
}

export { ARCHETYPES, legal, verdict };

/** The live table still open (for Home), or null. */
export function activeTable() {
  if (!t || ui.over || !t.hands?.length) return null;
  return { hands: t.hands.length, n: t.n ?? t.players?.length, level: t.level };
}
