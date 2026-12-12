/**
 * Bucket views: your range as a handful of kinds of hand, each with one plan, and his range the
 * same way. Used by the Play coach, the puzzles and the Buckets drill.
 */
import { settings } from '../store.js';
import { esc, optionLabel } from './kit.js';
import { pct } from '../engine/potmath.js';
import { BUCKET, BUCKETS, BUCKET_PLAN, boardLine, bucketOf, bucketWhy, boardKind, BOARD_KINDS } from '../engine/buckets.js';
import { planFor, PLAN_VILLAINS, planText } from '../engine/plans.js';
import { getLevel } from '../engine/level.js';

export const ACT_COL = { fold: '#64748b', check: '#38bdf8', call: '#0ea5e9', bet: '#10b981', raise: '#f59e0b', allin: '#f43f5e' };

/** A colour per option: bets get lighter → darker green by size. */
export function optionColors(options) {
  const bets = options.filter(o => o.type === 'bet');
  return options.map(o => {
    if (o.type === 'bet') return bets.indexOf(o) === 0 ? '#34d399' : '#059669';
    if (o.type === 'raise' && options.filter(x => x.type === 'raise').indexOf(o) > 0) return '#d97706';
    return ACT_COL[o.type] || '#64748b';
  });
}

/** Short action names for chips: "Bet 75%", "Raise", "Call". */
export function shortLabel(o) {
  if (!o) return '';
  const m = o.label.match(/^Bet [\d.]+ \((\d+)%\)$/);
  if (m) return `Bet ${m[1]}%`;
  if (/^Raise to/.test(o.label)) return o.label.replace('Raise to', 'Raise to');
  if (/^Call/.test(o.label)) return 'Call';
  if (/^All-in/.test(o.label)) return 'All-in';
  return o.label.replace(/^bet /i, 'Bet ');
}

const chip = (o, col) => `<span class="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[13px] font-semibold text-white whitespace-nowrap" style="background:${col}33;border:1px solid ${col}aa">${esc(shortLabel(o))}</span>`;

/**
 * Plan by bucket. view: { rows, options, hero?, board? }. opts: { title, note, hero (bucket key),
 * guess: { picks: {key: optionIdx} } to mark a drill's answers }.
 */
export function bucketPlanHtml(view, { hero = view.hero, note = '' } = {}) {
  if (!view?.rows?.length) return '<div class="text-sm text-ink-400">Not available here.</div>';
  const cols = optionColors(view.options);
  const mine = view.rows.find(r => r.key === hero);
  const head = mine ? `<div class="rounded-lg bg-amber-500/10 border border-amber-500/30 px-3 py-2 text-sm text-ink-100">
      You have <b class="text-amber-200">${esc(mine.name)}</b>${mine.desc ? ` <span class="text-ink-300">(${esc(mine.desc)})</span>` : ''}. With these here: ${chip(view.options[mine.best], cols[mine.best])}${mine.agree < 0.9 ? ` <span class="text-ink-300">for ${pct(mine.agree)} of them</span>` : ''}.</div>` : '';
  const rows = view.rows.map(r => {
    const me = r.key === hero;
    const mix = r.mix.map((x, j) => (x > 0.005 ? `<i style="width:${100 * x}%;background:${cols[j]}" title="${esc(view.options[j].label)}: ${pct(x)}"></i>` : '')).join('');
    return `<div class="rounded-lg px-3 py-2 ${me ? 'bg-amber-500/5 ring-1 ring-amber-400/50' : 'bg-ink-850'}">
      <div class="flex items-center gap-2">
        <div class="min-w-0 flex-1"><div class="text-sm font-semibold text-white truncate">${esc(r.name)}${me ? ' <span class="text-[10px] uppercase tracking-wider text-amber-300 font-bold ml-1">you</span>' : ''}</div>
          <div class="text-[11px] text-ink-400 truncate">${pct(r.share)} of your range${r.examples?.length ? ` · ${r.examples.map(esc).join(' ')}` : ''}</div></div>
        ${chip(view.options[r.best], cols[r.best])}
      </div>
      <div class="flex h-1.5 rounded-full overflow-hidden mt-1.5 gap-[2px] bg-ink-800">${mix}</div>
      ${r.desc ? `<div class="text-[11px] text-ink-400 mt-1">${esc(r.desc)}</div>` : ''}
    </div>`;
  }).join('');
  const used = [...new Set(view.rows.flatMap(r => r.mix.map((x, j) => (x > 0.005 ? j : -1)).filter(j => j >= 0)))].sort((a, b) => a - b);
  const legend = used.map(j => `<span class="inline-flex items-center gap-1 mr-3"><i class="inline-block w-2.5 h-2.5 rounded-sm" style="background:${cols[j]}"></i>${esc(view.options[j].label)}</span>`).join('');
  return `<div class="space-y-2">${head}
    ${view.board?.length ? `<div class="text-xs text-ink-400">Board: ${esc(boardLine(view.board))}</div>` : ''}
    <div class="space-y-1.5">${rows}</div>
    <div class="text-[11px] text-ink-400 leading-5">${legend}</div>
    ${note ? `<div class="text-[11px] text-ink-400">${note}</div>` : ''}</div>`;
}

const BCOL = { nuts: '#f43f5e', value: '#f59e0b', catcher: '#eab308', draw: '#38bdf8', eqair: '#a78bfa', air: '#64748b' };

/** His range by bucket, as bars with examples. */
export function bucketBarsHtml(rows) {
  if (!rows?.length) return '';
  return `<div class="space-y-1.5">${rows.filter(r => r.share >= 0.005).map(r => `
    <div class="grid items-center gap-2 text-sm" style="grid-template-columns: 124px 1fr 44px">
      <span class="text-ink-200 truncate" title="${esc(r.desc || '')}">${esc(r.name)}</span>
      <div class="evbar"><i style="width:${Math.max(2, 100 * r.share)}%;background:${BCOL[r.key] || '#64748b'}"></i></div>
      <span class="text-right num text-ink-200">${pct(r.share)}</span></div>
    ${r.examples?.length ? `<div class="text-[11px] text-ink-400 -mt-1" style="padding-left:132px">${r.examples.map(esc).join(' · ')}</div>` : ''}`).join('')}</div>`;
}

/** "Medium pairs" for a bucket key. */
export const bucketName = (key) => BUCKET[key]?.name ?? key;

// ------------------------------------------------------------------ "name your bucket first"

/** Grade a bucket pick for `hole` on `board` (card ids). pick = a bucket key, or 'skip'. */
export function gradeBucket(hole, board, pick) {
  const key = bucketOf(hole, board);
  return { pick, key, right: pick === key, skipped: pick === 'skip', why: bucketWhy(hole, board), kind: board.length >= 3 ? boardKind(board) : null };
}

/** Count bucket picks in the puzzle stats (skips don't count). */
export function recordBucket(stats, g) {
  if (g.skipped) return;
  stats.buckets = stats.buckets || { n: 0, right: 0 };
  stats.buckets.n += 1;
  if (g.right) stats.buckets.right += 1;
}

/**
 * The plan for a bucket here, from the solved spots: the baseline (Level 1) on this kind of board,
 * and at Level 2 the exploit against this villain type when there is one. Multiway: the rule of thumb.
 * `here` (a library puzzle): what the solve of this very spot does with the bucket, which is the
 * rule's exception when the two differ, so the rule is named as a rule of thumb.
 */
function planLine(g, { multiway, facing, villain, street = null, here = null, coach = null }) {
  // the coach graded this very spot: its plan is the one to show, so the two never disagree
  if (coach?.play && (!coach.bucket || coach.bucket === g.key)) return `Plan here: <b class="text-ink-100">${esc(optionLabel(coach.play))}</b>.${coach.text ? ` ${esc(coach.text)}` : ''}`;
  if (multiway || !g.kind) return `Plan multiway: ${esc(BUCKET_PLAN[g.key].mw)}`;
  const dec = facing ? 'facing' : 'bet';
  const say = (lv) => { const pl = planFor(lv, g.kind, dec, g.key, street); return pl ? `<b class="text-ink-100">${esc(planText(pl))}</b>` : null; };
  const base = say('gto');
  const spot = here ? ` Here, from the solve of this spot: <b class="text-ink-100">${esc(here)}</b>.` : '';
  if (!base) return `Plan: ${esc(BUCKET_PLAN[g.key].hu)}${spot}`;
  const where = `${BOARD_KINDS[g.kind].name.toLowerCase()} board, ${facing ? 'facing a bet' : 'checked to you or first in'}`;
  const vil = getLevel() === 2 && PLAN_VILLAINS[villain] ? say(villain) : null;
  return `${here ? 'Rule of thumb' : 'Plan'} with ${esc(BUCKET[g.key].name.toLowerCase())} on a ${where}: baseline ${base}${vil ? ` · against a ${PLAN_VILLAINS[villain]} ${vil}` : ''}.${spot}`;
}

/**
 * Step 1 of a postflop puzzle: the bucket buttons (keys 1–9), or the result once picked. The
 * plan line for the bucket is shown only once the play has been answered (showPlan), so naming
 * the bucket doesn't hand over the answer.
 */
export function bucketStepHtml(g, { multiway = false, stats = null, facing = false, villain = null, showPlan = true, street = null, here = null, coach = null } = {}) {
  if (!g) {
    return `<div id="bk-ask" class="panel panel-pad space-y-2.5">
      <div class="text-sm text-ink-100"><b class="text-white">First: what kind of hand is this?</b> <span class="text-ink-400">Then pick your play.</span></div>
      <div class="grid grid-cols-2 sm:grid-cols-3 gap-1.5">${BUCKETS.map((B, i) => `<button data-bk="${B.key}" class="rounded-lg border border-ink-600 bg-ink-800 hover:bg-ink-700 px-2.5 py-2 text-left text-sm transition">
        <span class="text-ink-500 num text-xs mr-1">${i + 1}</span><i class="inline-block w-2 h-2 rounded-sm mr-1" style="background:${BCOL[B.key]}"></i><span class="font-semibold text-white">${esc(B.name)}</span></button>`).join('')}</div>
      <div class="flex justify-between items-center text-xs text-ink-400"><a href="#train/buckets" class="underline-offset-2 hover:underline">What are the buckets?</a><button data-bk="skip" class="hover:text-ink-200">Skip this step</button></div>
    </div>`;
  }
  const B = BUCKET[g.key];
  // only while the hand-first step is on (Settings): otherwise a count from long ago just sits there
  const acc = stats?.buckets?.n && settings().bucketStep === true ? ` · ${stats.buckets.right}/${stats.buckets.n} buckets right` : '';
  const head = g.skipped ? `<span class="text-ink-300">Your hand:</span>`
    : g.right ? `<span class="text-emerald-300 font-semibold">Right.</span>`
      : `<span class="text-rose-300 font-semibold">You said ${esc(BUCKET[g.pick]?.name ?? g.pick)}.</span> <span class="text-ink-300">It's</span>`;
  return `<div class="rounded-lg px-3 py-2 text-sm ${g.right ? 'bg-emerald-500/10 border border-emerald-500/30' : g.skipped ? 'bg-ink-850 border border-ink-700' : 'bg-rose-500/10 border border-rose-500/30'}">
    ${head} <b style="color:${BCOL[g.key]}">${esc(B.name)}</b>: <span class="text-ink-200">${esc(g.why)}</span>.
    <div class="text-xs text-ink-400 mt-1">${showPlan ? planLine(g, { multiway, facing, villain, street, here, coach }) : 'Now pick your play.'}${acc}</div></div>`;
}
