/**
 * Puzzles: a real solved spot, your real cards, one right answer, rated like chess puzzles.
 * Graded by EV against the villain's node-locked strategy (or GTO for the baseline).
 */
import { fx, fxVerdict } from './fx.js';
import { settings } from '../store.js';
import {
  PROFILES, candidates, families, pickPuzzle, key, grade, updateRating, explain,
  cellLabel, cellOf, loadStats, saveStats, queueMiss, queueResult, dueItems, dailyPick, dailyStreak, dailyAt, setDaily, today, dayRand, INTERVALS,
  LEAK_DRILLS, pickDrill, streetRows,
} from '../engine/puzzles.js';
import { LEAKS } from '../engine/history.js';
import { getIndex, getRecord, getFile } from '../engine/library.js';
import { getLevel } from '../engine/level.js';
import { pct } from '../engine/potmath.js';
import { flopTexture, textureLabel, boardTags, randomSuitMap, remapDeep } from '../engine/texture.js';
import { pokerTable, icon, esc, verdict, disc, rangeGrid, fmtBB, lossKind, optionLabel, levelSwitch, wireLevel, fitTable, showVerdict, handText } from './kit.js';
import { ids } from '../engine/hu/hand.js';
import { spotOfLibrary, playoutHtml } from './playout.js';
import { bumpPuzzle } from '../engine/path.js';
import { puzzleTabs } from './puzzles/tabs.js';
import { filters, filterPanel as sharedFilters, wireFilters, libraryOnly } from './puzzles/filters.js';
import { planFromClasses, CLASS_AS_BUCKET, BUCKET, bucketOf, bucketWhy } from '../engine/buckets.js';
import { bucketPlanHtml, bucketStepHtml, gradeBucket, recordBucket } from './buckets.js';
import { navigate, redirect } from '../router.js';

let index = null;
let stats = loadStats();
let mode = 'rated'; // rated | daily | review | drill
const cur = { rated: null, daily: null, review: null, drill: null };
let drill = null; // { leak, n, right }: the leak drill in progress (counts toward your rating) // { cand, record, puzzle, view, answered, gridTab }
let current = null;
let practiceAll = false;
let keyHandler = null;

export async function render(container, params = []) {
  const m = params[0] || '';
  if (m === '') return (await import('./puzzles/hub.js')).render(container);
  if (m === 'rated' && params[1]) {
    // a preset from the hub (#puzzles/rated/flop), or 'all' to clear the filters
    const { applyPreset } = await import('./puzzles/hub.js');
    if (applyPreset(params[1])) cur.rated = null;
    history.replaceState(null, '', '#puzzles/rated');
  }
  // the two other one-tap loops live here too: preflop by seat, and naming the kind of hand
  if (m === 'preflop' || m === 'hand') {
    const { puzzleTabs } = await import('./puzzles/tabs.js');
    container.innerHTML = `<div class="page !pb-0">${puzzleTabs(m)}</div><div id="pz-sub"></div>`;
    const sub = container.querySelector('#pz-sub');
    return m === 'preflop' ? (await import('./learn/preflop.js')).render(sub, params.slice(1)) : (await import('./learn/drills.js')).render(sub, ['bucket']);
  }
  if (m === 'ranges') return (await import('./puzzles/ranges.js')).render(container, params.slice(1));
  if (m === 'buckets') return (await import('./puzzles/bucketdrill.js')).render(container, params.slice(1));
  if (m === 'flop' || m === 'multiway') {
    // the old Flop / Multiway tabs are filters on the rated puzzles now
    filters.street = m === 'flop' ? 'flop' : '';
    filters.players = m === 'multiway' ? 'multiway' : '';
    cur.rated = null;
    redirect('puzzles/rated');
    return undefined;
  }
  if (m === 'drill') {
    const leak = params[1];
    if (!LEAK_DRILLS[leak]) { redirect('review/insights'); return undefined; }
    if (drill?.leak !== leak) { drill = { leak, n: 0, right: 0 }; cur.drill = null; }
  }
  mode = m === 'daily' || m === 'review' || m === 'drill' ? m : 'rated';
  stats = loadStats();
  container.innerHTML = `<div class="page text-ink-400">Loading puzzles…</div>`;
  try {
    index = await getIndex();
  } catch (e) {
    container.innerHTML = `<div class="page text-rose-300">${esc(e.message)}. Build it with <code>npm run library</code>.</div>`;
    return undefined;
  }
  try {
    if (mode === 'daily') { if (!cur.daily || cur.daily.date !== today() || cur.daily.level !== getLevel()) await next(); }
    else if (!cur[mode] || cur[mode].answered || (mode === 'review' && cur[mode].gen) || cur[mode].gen?.answered || ((mode === 'rated' || mode === 'drill') && cur[mode].level !== getLevel())) await next();
  } catch (e) {
    return loadError(container, e);
  }
  current = cur[mode];
  if (current?.gen) {
    // a flop / multiway spot: that module shows it (rated, or a missed one in review)
    const gm = await import('./puzzles/generated.js');
    if (mode === 'review') return gm.render(container, current.gen.id.slice(4), { review: current.gen });
    return gm.render(container, current.gen.kind, { rated: current.gen });
  }
  draw(container);
  keyHandler = (e) => {
    if (!container.isConnected || /^(SELECT|INPUT|TEXTAREA)$/.test(e.target?.tagName)) return; // typing in a filter
    if (/^[1-9]$/.test(e.key)) {
      const ask = container.querySelectorAll('#bk-ask [data-bk]');
      if (ask.length) ask[Number(e.key) - 1]?.click();
      else container.querySelector(`[data-act="${Number(e.key) - 1}"]`)?.click();
    }
    if (e.key === 'Enter' || e.key === ' ') { const b = container.querySelector('#pz-next'); if (b) { e.preventDefault(); b.click(); } }
  };
  window.addEventListener('keydown', keyHandler);
  return () => window.removeEventListener('keydown', keyHandler);
}

/**
 * A puzzle that won't load: offline with that part of the library not downloaded, or (in Review)
 * a puzzle that no longer exists after a library rebuild. Say so, and offer a way on.
 */
function loadError(container, e) {
  const missing = e?.message === 'missing';
  const it = mode === 'review' ? reviewItem : null;
  container.innerHTML = `<div class="page space-y-4">
    <div><div class="h-sec">Puzzles</div><h1 class="h-title">${missing ? 'That puzzle is gone' : 'Couldn\'t load a puzzle'}</h1></div>
    <div>${puzzleTabs(mode)}</div>
    <div class="panel panel-pad space-y-3">
      <p class="text-sm text-ink-200">${missing ? 'It was in your review queue, but the puzzle library has changed since.' : 'You may be offline, with this part of the puzzle library not downloaded yet. Settings → "Download puzzle library" makes every puzzle work offline.'}</p>
      <div class="flex gap-2 flex-wrap"><button id="pz-retry" class="btn btn-primary">Try again</button>
        ${it ? '<button id="pz-drop" class="btn">Remove it from the queue</button>' : ''}
        ${mode !== 'rated' ? '<a class="btn" href="#puzzles/buckets">Buckets drill (works offline)</a>' : ''}</div>
    </div></div>`;
  container.querySelector('#pz-retry').addEventListener('click', () => { cur[mode] = null; navigate(mode === 'rated' ? 'puzzles/rated' : mode === 'drill' ? `puzzles/drill/${drill.leak}` : `puzzles/${mode}`); });
  container.querySelector('#pz-drop')?.addEventListener('click', () => {
    stats.queue = (stats.queue || []).filter(x => x.k !== it.k);
    saveStats(stats);
    cur.review = null;
    navigate('puzzles/review');
  });
  return undefined;
}

let reviewItem = null;

async function load(cand, rand = Math.random) {
  const raw = await getRecord(cand);
  if (!raw?.puzzles?.[cand.i]) throw new Error('missing');
  // shown with random suits: remap the whole record once, so the table, the text and the
  // walkthrough all read the same cards (remapping only the table showed 9♥8♥ beside "You have 9♦8♦")
  const m = randomSuitMap(rand);
  const record = remapDeep(raw, m);
  const puzzle = record.puzzles[cand.i];
  const view = { board: record.board, cards: puzzle.cards, prior: record.history.prior };
  // the same spot solved against the villain types (Level 2), for the Level 1 feedback
  const file = await getFile(cand.file).catch(() => null);
  const base = record.id.replace(/\/[^/]+$/, '/');
  const siblings = record.villain.profile === 'gto' && file ? file.records.filter(x => x.id.startsWith(base) && x.villain.profile !== 'gto').map(x => remapDeep(x, m)) : [];
  return { cand, record, puzzle, view, answered: null, gridTab: 'villain', siblings };
}

async function next() {
  if (mode === 'daily') {
    const date = today();
    const cand = dailyPick(index, date, getLevel());
    cur.daily = cand ? { ...(await load(cand, dayRand(date))), date, level: getLevel() } : null;
    const done = dailyAt(stats, date, getLevel());
    if (cur.daily && done) {
      // already played today (e.g. after a reload): show the result, not the bucket question again
      cur.daily.answered = { g: grade(cur.daily.puzzle, cur.daily.record, done.choice), choice: done.choice };
      cur.daily.bk = gradeBucket(ids(cur.daily.puzzle.cards.match(/../g)), ids(cur.daily.record.board), 'skip');
    }
  } else if (mode === 'review') {
    const due = dueItems(stats);
    const pool = due.length ? due : practiceAll ? [...(stats.queue || [])].sort((a, b) => a.due - b.due) : [];
    const skip = cur.review?.cand ? key(cur.review.cand) : null;
    const it = pool.find(x => x.k !== skip) || pool[0];
    reviewItem = it || null;
    cur.review = !it ? null : it.id.startsWith('gen:') ? { gen: it, cand: { id: it.id, i: it.i } } : await load({ id: it.id, file: it.file, i: it.i, rating: it.rating });
  } else if (mode === 'drill') {
    const seen = new Set(stats.seen);
    const cand = await pickDrill(index, drill.leak, { level: getLevel(), rating: stats.rating, seen, loadRecord: getRecord });
    cur.drill = cand ? await load(cand) : null;
    if (cur.drill) cur.drill.level = getLevel();
  } else {
    cur.rated = await nextRated();
    if (cur.rated) cur.rated.level = getLevel(); // switching level elsewhere makes it stale
  }
  current = cur[mode];
}

/**
 * The next rated puzzle, from one of three sources: the solver library (flop, turn and river, heads-up),
 * flop spots and multiway spots (from the Play engine). With no filter the source is drawn
 * 50 / 30 / 20 so the big library doesn't crowd out the others.
 */
async function nextRated() {
  const seen = new Set(stats.seen);
  const lib = () => {
    if (filters.players === 'multiway') return [];
    return candidates(index, { ...filters, level: getLevel() });
  };
  const gm = await import('./puzzles/generated.js');
  const gen = async (kind) => {
    if (libraryOnly()) return [];
    if (kind === 'flop' && (filters.players === 'multiway' || (filters.street && filters.street !== 'flop'))) return [];
    if (kind === 'multiway' && filters.players === 'hu') return [];
    const spots = await gm.loadSet(kind).catch(() => []);
    const st = { flop: 1, turn: 2, river: 3 }[filters.street];
    return spots.filter(x => (x.level ?? 2) === getLevel() && (!st || x.street === st) && (!filters.decision || (filters.decision === 'facing') === x.toCall > 0))
      .map(x => ({ gen: kind, id: x.id, i: 0, rating: x.rating, k: `gen:${kind}#${x.id}` }));
  };
  // live $1/$3 goes to the flop three- and four-handed half the time: multiway gets a real share
  const pools = [['lib', lib(), 0.45], ['flop', await gen('flop'), 0.25], ['multiway', await gen('multiway'), 0.3]].filter(p => p[1].length);
  if (!pools.length) return null;
  let x = Math.random() * pools.reduce((a, p) => a + p[2], 0);
  let pick = pools[0];
  for (const p of pools) { x -= p[2]; if (x <= 0) { pick = p; break; } }
  const [src, cands] = pick;
  if (src === 'lib') {
    const cand = pickPuzzle(cands, stats.rating, seen);
    return cand ? load(cand) : null;
  }
  const fresh = cands.filter(c => !seen.has(c.k));
  const c = pickPuzzle(fresh.length ? fresh : cands, stats.rating);
  return { gen: { kind: src, id: c.id, answered: false }, cand: c };
}

// ------------------------------------------------------------------ pieces

const filterPanel = () => sharedFilters(index);

function tableHtml(r, view) {
  const potBefore = r.pot - r.to_call;
  return pokerTable({
    top: { name: r.villain.name, sub: r.villain.pos, stack: fmtBB(r.stack - r.to_call), cards: 'back', dealer: r.villain.pos === 'BTN' },
    bottom: { name: 'You', sub: r.hero.pos, stack: fmtBB(r.stack), cards: [view.cards.slice(0, 2), view.cards.slice(2, 4)], dealer: r.hero.pos === 'BTN' },
    board: view.board,
    pot: potBefore,
    bets: { top: r.to_call > 0 ? r.to_call : 0 },
    note: esc(r.decision_desc),
  });
}

function lineHtml(r, view) {
  const row = (label, text) => `<div class="flex gap-2"><span class="text-ink-400 w-16 shrink-0">${label}</span><span class="text-ink-200">${text}</span></div>`;
  return `<div class="text-sm space-y-1">
    ${row('Preflop', esc(r.history.preflop))}
    ${streetRows(view.prior, r.history.street, r.street).map(x => row(x.card ? `${x.name} ${handText([x.card])}` : x.name, esc(x.acts.join(', ') || '—'))).join('')}
    <div class="flex gap-2 flex-wrap text-xs text-ink-400 pt-1"><span>Flop: ${textureLabel(flopTexture(view.board))}</span>${boardTags(view.board).map(t => `<span class="tag">${t}</span>`).join('')}</div>
  </div>`;
}

function actionButtons(r) {
  return `<div class="grid gap-2" style="grid-template-columns: repeat(${Math.min(r.actions_short.length, 4)}, minmax(0,1fr))">
    ${r.actions_short.map((a, i) => {
      const cls = /fold/.test(a) ? 'act-fold' : /check|call/.test(a) ? 'act-pass' : /all-in/.test(a) ? 'act-shove' : 'act-aggr';
      const detail = r.actions[i] !== a ? r.actions[i].replace(/^(bet|raise to|call|all-in)\s*/i, '') : '';
      return `<button data-act="${i}" class="act ${cls}">${esc(a.replace(/^\w/, c => c.toUpperCase()))}${detail ? `<small>${esc(detail)}</small>` : ''}<span class="absolute top-1.5 right-2 text-[10px] text-ink-400 hidden lg:block">${i + 1}</span></button>`;
    }).join('')}</div>`;
}

function feedback(r, p, g, choice) {
  const a = r.actions_short;
  const kind = g.verdict === 'best' ? 'best' : g.verdict === 'fine' ? 'fine' : lossKind(g.loss_bb, r.pot);
  const head = g.verdict === 'best' ? verdict('best', `Best move: ${esc(a[choice])}`, choice === p.answer ? '' : `The solver's main play here is ${esc(a[p.answer])}; yours earns ${p.ev[choice] > p.ev[p.answer] + 0.005 ? `${fmtBB(p.ev[choice] - p.ev[p.answer])} more` : 'as much'}.`)
    : g.verdict === 'fine' ? verdict('fine', `Good: ${esc(a[choice])}`, `Best was ${esc(a[p.answer])}.`)
      : verdict(kind, `${kind === 'blunder' ? 'Blunder' : 'Mistake'}: ${esc(a[choice])} costs ${fmtBB(g.loss_bb)}`, `${pct(g.loss_pct, 1)} of the pot. Best: <b>${esc(a[p.answer])}</b>.`);
  const opts = a.map((label, i) => ({ label, ev: p.ev[i] }));
  const points = explain(r, p).map(pt => `<p><b class="text-white">${pt.title}.</b> ${pt.body}</p>`).join('');
  return `<div class="space-y-3 fade-up">
    ${head}
    ${bothLevels(r, p, choice)}
    ${playoutHtml(spotOfLibrary(r, p, choice), { open: g.verdict !== 'best' && g.verdict !== 'fine' })}
    ${disc('The numbers: what each play is worth', `${evBarsFromLoss(opts, p, choice, r)}<div class="space-y-2 pt-2 border-t border-ink-700/60">${points}</div>`)}
    ${disc('Your range by bucket: a plan for each kind of hand', libraryPlan(r, p))}
    ${disc('Ranges', rangePanel(r, p))}
    <div class="next-sticky space-y-2">${nextButton()}</div>
  </div>`;
}

/**
 * Both levels on every puzzle. Level 2 (a villain type): the baseline play next to the exploit.
 * Level 1 (vs GTO): what the exploit is with your kind of hand against each villain type, from
 * the same spot solved against them (loaded with this flop's file).
 */
function bothLevels(r, p, choice) {
  const a = r.actions_short;
  const cap = (x) => x.replace(/^\w/, c => c.toUpperCase());
  if (r.villain.profile !== 'gto') {
    const same = p.gto_answer === p.answer;
    const ok = choice === p.gto_answer;
    return `<div class="text-sm rounded-lg bg-ink-850 border border-ink-700 px-3 py-2"><span class="text-ink-400">Level 1 · Baseline:</span> <b class="text-sky-200">${esc(cap(a[p.gto_answer]))}</b> <span class="text-ink-400">· ${same ? 'the same play: no exploit needed here' : `the solid play; against ${esc(r.villain.name)} ${esc(a[p.answer])} earns ${fmtBB(-p.ev[p.gto_answer])} more`}${ok && !same ? ' (yours)' : ''}</span></div>`;
  }
  const sib = current.siblings;
  if (!sib?.length) return '';
  const B = CLASS_AS_BUCKET[p.class];
  const rows = sib.map(x => {
    const row = x.classes.find(c => c.class === p.class);
    if (!row) return null;
    // an exploit shove many times the pot (95bb into 11.5bb) is never the lesson: at most the
    // biggest size the baseline uses, so a shove the baseline never makes counts as its biggest bet
    const pure = row.exploit.pure.slice();
    const huge = (i) => /^all-in/i.test(x.actions[i]) && parseFloat(x.actions[i].replace(/^all-in\s*/i, '')) > 2.5 * (x.pot || r.pot);
    const gtoUses = (i) => (row.gto?.pure?.[i] ?? 0) >= 0.05;
    pure.forEach((v, i) => {
      if (!huge(i) || gtoUses(i)) return;
      let big = -1;
      pure.forEach((_, k) => { if (!/^(all-in|check|fold|call)/i.test(x.actions[k]) && (big < 0 || k > big)) big = k; });
      if (big >= 0) { pure[big] += v; pure[i] = 0; }
    });
    const best = pure.reduce((m, v, i) => (v > pure[m] ? i : m), 0);
    return { name: x.villain.name, act: x.actions_short[best], p: pure[best] };
  }).filter(Boolean);
  if (!rows.length) return '';
  return `<div class="text-sm rounded-lg bg-ink-850 border border-ink-700 px-3 py-2 space-y-1">
    <div class="text-ink-400">Level 2 · Exploit: with the hands the solver files as ${esc(B?.name?.toLowerCase() ?? 'this kind of hand')} here (yours is one), most of the time…</div>
    <div class="flex flex-wrap gap-x-4 gap-y-1">${rows.map(x => `<span>vs ${esc(x.name)}: <b class="${x.act === a[p.answer] ? 'text-ink-100' : 'text-amber-200'}">${esc(x.act)}</b></span>`).join('')}</div></div>`;
}

/** The solver's plan for each class of hand in your range (the exploit against this villain). */
/** What the solve of this spot does with your bucket: "check 65% · bet 75% 27%" (plays of 5%+). */
function hereMix(r, p, key) {
  const rows = planFromClasses(r.classes);
  const row = rows.find(x => x.key === key) || rows.find(x => x.key === CLASS_AS_BUCKET[p.class]?.key);
  if (!row) return null;
  return row.mix.map((x, j) => ({ x, j })).filter(o => o.x >= 0.05).sort((a, b) => b.x - a.x).map(o => `${r.actions_short[o.j]} ${pct(o.x)}`).join(' · ');
}

function libraryPlan(r, p) {
  const typeOf = (a) => (/^fold/i.test(a) ? 'fold' : /^check/i.test(a) ? 'check' : /^call/i.test(a) ? 'call' : /^all-in/i.test(a) ? 'allin' : /^raise/i.test(a) ? 'raise' : 'bet');
  const options = r.actions.map((a, i) => ({ type: typeOf(a), label: r.actions_short[i].replace(/^\w/, c => c.toUpperCase()) }));
  const hero = CLASS_AS_BUCKET[p.class]?.key;
  const board = current.view.board.map(c => '23456789TJQKA'.indexOf(c[0]) * 4 + 'cdhs'.indexOf(c[1]));
  // the rows are the solver's classes; where your bucket (board-aware) disagrees, say so rather than hide it
  let mismatch = '';
  try {
    const hole = [p.cards.slice(0, 2), p.cards.slice(2, 4)].map(c => '23456789TJQKA'.indexOf(c[0]) * 4 + 'cdhs'.indexOf(c[1]));
    const bk = bucketOf(hole, board);
    if (hero && bk !== hero && !(hero === 'catcher' && bk === 'draw')) mismatch = `The solver files your hand with ${esc(CLASS_AS_BUCKET[p.class].name.toLowerCase())}; by the buckets it is <b>${esc(BUCKET[bk].name)}</b> (${esc(bucketWhy(hole, board))}). The row shows what the solver did with its whole class, so read it with that in mind.`;
  } catch { /* leave it */ }
  return bucketPlanHtml({ rows: planFromClasses(r.classes), options, board }, {
    hero, note: `${mismatch ? `${mismatch} ` : ''}From the solve: the share of each class that plays each way against ${esc(r.villain.name)}.`,
  });
}

function nextButton() {
  if (mode === 'daily') return `<div class="text-sm text-ink-300 text-center">Streak: <b class="text-amber-200">${dailyStreak(stats)} day${dailyStreak(stats) === 1 ? '' : 's'}</b>. A new puzzle tomorrow.</div>
    <a href="#puzzles/rated" class="btn btn-primary btn-lg btn-block">Rated puzzles ${icon('next', 'w-5 h-5')}</a>`;
  if (mode === 'review') return `<button id="pz-next" class="btn btn-primary btn-lg btn-block">Next missed puzzle ${icon('next', 'w-5 h-5')}</button>`;
  return `<button id="pz-next" class="btn btn-primary btn-lg btn-block">Next puzzle ${icon('next', 'w-5 h-5')}</button>`;
}

/**
 * The plays and what each costs, by the same rule as the verdict (puzzles.js grade): the answer is
 * best, a play the grade calls best or fine reads "fine", the rest cost what they give up against
 * the answer. (Measured from the highest EV instead, the answer itself could show a cost next to
 * "Best move", and two tied plays both read "best".)
 */
function evBarsFromLoss(opts, p, choice, r) {
  const ref = p.ev[p.answer];
  const cost = (i) => Math.max(0, ref - p.ev[i]);
  const maxLoss = Math.max(0.01, ...p.ev.map((_, i) => cost(i)));
  return `<div class="space-y-2">${opts.map((o, i) => {
    const v = grade(p, r, i).verdict;
    const ok = i === p.answer || v === 'best' || v === 'fine';
    const w = Math.max(3, 100 * (1 - (ok ? 0 : cost(i)) / maxLoss));
    const col = i === p.answer ? 'bg-emerald-400' : ok ? 'bg-sky-400' : 'bg-ink-400';
    const right = i === p.answer ? 'best' : ok ? 'fine' : `−${cost(i).toFixed(2)}`;
    return `<div class="evrow"><div class="truncate ${i === choice ? 'text-white font-semibold' : 'text-ink-300'}">${i === choice ? '▸ ' : ''}${esc(optionLabel(o.label))}</div>
      <div class="evbar"><i class="${col}" style="width:${w}%"></i></div>
      <div class="text-right num text-xs ${i === p.answer ? 'text-emerald-300 font-semibold' : 'text-ink-300'}">${right}</div></div>`;
  }).join('')}</div>`;
}

function rangePanel(r, p) {
  const tabs = [
    ['villain', r.villain.profile === 'gto' ? 'His range' : `His (${r.villain.name})`],
    ...(r.villain.profile === 'gto' ? [] : [['villain_gto', 'His (solver)']]),
    ['hero', 'Yours'],
  ];
  const t = current.gridTab;
  const data = t === 'hero' ? r.grid.hero : t === 'villain_gto' ? r.grid.villain_gto
    : (r.villain.profile === 'gto' ? r.grid.villain_gto : r.grid.villain_profile);
  const heroCell = cellOf(p.cards);
  const cells = data.freq.map((f, i) => {
    const eq = data.eq[i];
    const hue = Math.round(120 * eq);
    return {
      label: cellLabel(i), me: t === 'hero' && i === heroCell,
      bg: f > 0 ? `hsla(${hue}, 70%, 38%, ${0.25 + 0.75 * f})` : 'rgb(var(--ink-800))',
      title: f > 0 ? `${cellLabel(i)}: ${pct(f)} in range, equity ${pct(eq)}` : cellLabel(i),
    };
  });
  return `<div class="space-y-2">
    <div class="seg">${tabs.map(([k, lab]) => `<button data-grid="${k}" class="${k === t ? 'on' : ''}">${lab}</button>`).join('')}</div>
    ${rangeGrid(cells)}
    <div class="text-xs text-ink-400">Colour = equity against the other range (red → green). Brightness = how much of that hand is in the range here.</div>
  </div>`;
}

// ------------------------------------------------------------------ page

function draw(container) {
  const acc = stats.played ? Math.round((100 * stats.solved) / stats.played) : 0;
  const title = { rated: 'Find the best play', daily: 'Daily puzzle', review: 'Your missed puzzles', drill: `Drill: ${LEAKS[drill?.leak]?.name || ''}` }[mode];
  const q = stats.queue || [];
  const statsHtml = mode === 'daily'
    ? `<div><div class="text-[10px] uppercase tracking-wide text-ink-400 font-semibold">Streak</div><div class="text-lg leading-tight font-semibold num text-amber-200">${dailyStreak(stats)}<span class="text-sm text-ink-400"> day${dailyStreak(stats) === 1 ? '' : 's'}</span></div></div>`
    : mode === 'review'
      ? `<div><div class="text-[10px] uppercase tracking-wide text-ink-400 font-semibold">Due</div><div class="text-lg leading-tight font-semibold num text-rose-200">${dueItems(stats).length}</div></div>
         <div><div class="text-[10px] uppercase tracking-wide text-ink-400 font-semibold">In queue</div><div class="text-lg leading-tight font-semibold num">${q.length}</div></div>`
      : `<div><div class="text-[10px] uppercase tracking-wide text-ink-400 font-semibold">Rating · L${stats.level}</div><div class="text-lg leading-tight font-semibold num text-emerald-300">${stats.rating}</div></div>
         ${mode === 'drill'
    ? `<div><div class="text-[10px] uppercase tracking-wide text-ink-400 font-semibold">This drill</div><div class="text-lg leading-tight font-semibold num">${drill.right}/${drill.n}</div></div>`
    : `<div title="Solved in a row. Best: ${stats.bestRun || 0}"><div class="text-[10px] uppercase tracking-wide text-ink-400 font-semibold">Streak</div><div class="text-lg leading-tight font-semibold num ${stats.run >= 3 ? 'text-amber-300' : ''}">${stats.run || 0}${stats.run >= 3 ? ' 🔥' : ''}</div></div>
       <div><div class="text-[10px] uppercase tracking-wide text-ink-400 font-semibold">Solved</div><div class="text-lg leading-tight font-semibold num">${acc}%</div></div>`}`;
  // one compact row: the table and the buttons below it have to fit on an iPad screen
  const header = `<div class="flex items-center justify-between gap-x-4 gap-y-2 flex-wrap">
    <div class="flex items-center gap-2 flex-wrap min-w-0">${puzzleTabs(mode)}${mode !== 'review' ? levelSwitch({ blurb: false }) : ''}</div>
    <div class="flex gap-4 text-right items-end ml-auto">
      ${statsHtml}
      ${current ? `<div><div class="text-[10px] uppercase tracking-wide text-ink-400 font-semibold">Puzzle</div><div class="text-lg leading-tight font-semibold num text-ink-200">${current.puzzle.rating}</div></div>` : ''}
    </div></div>
    ${mode === 'drill' ? `<div class="text-sm font-semibold text-white">${esc(title)}</div>` : ''}
    ${mode === 'review' && current ? `<p class="text-sm text-ink-400">Missed puzzles come back after ${INTERVALS.join(', ')} days. Solve one each time and it leaves the queue. Not rated.</p>` : ''}
    ${mode === 'daily' ? `<p class="text-sm text-ink-400">One spot a day, the same for everyone. Not rated: it counts toward your streak.</p>` : ''}
    ${mode === 'drill' ? `<p class="text-sm text-ink-300">${esc(LEAK_DRILLS[drill.leak].want)} <a href="#review/insights" class="underline text-ink-400">Back to your leaks</a></p>` : ''}`;
  if (!current) {
    const empty = mode === 'review'
      ? `<div class="panel panel-pad text-center py-10 space-y-3">
          <div class="text-lg font-semibold text-white">${q.length ? 'Nothing due right now' : 'No missed puzzles'}</div>
          <p class="text-sm text-ink-300 max-w-md mx-auto">${q.length ? `${q.length} puzzle${q.length > 1 ? 's' : ''} will come back over the next days.` : 'Every puzzle you miss comes back here the next day, then after 3 and 7 days, until you get it right.'}</p>
          ${q.length ? '<button id="practice-all" class="btn btn-primary">Practise them now anyway</button>' : '<a href="#puzzles/rated" class="btn btn-primary">Rated puzzles</a>'}</div>`
      : mode === 'drill' ? `<p class="text-ink-400 pt-6">No spots for this drill at this level.</p>`
      : `<p class="text-ink-400 pt-6">No puzzles match these filters. The texture and villain filters only apply to turn and river spots, so try clearing one.</p>`;
    container.innerHTML = `<div class="page space-y-4">${header}${mode === 'rated' ? filterPanel() : ''}${empty}</div>`;
    wire(container);
    return;
  }
  // Rated puzzles are one decision each unless "name the hand first" is on (Settings); the bucket
  // still shows with the answer. The daily puzzle and the drills keep the step.
  if (!current.bk && !current.answered && (mode === 'rated' || mode === 'review') && settings().bucketStep !== true) {
    current.bk = gradeBucket(ids(current.puzzle.cards.match(/../g)), ids(current.record.board), 'skip');
  }
  const { record: r, puzzle: p, answered } = current;
  const villainCard = `<div class="panel panel-pad space-y-1.5">
    <div class="flex items-center gap-2"><span class="w-8 h-8 rounded-lg ${r.villain.profile === 'gto' ? 'bg-sky-500/15 text-sky-300' : 'bg-amber-500/15 text-amber-300'} flex items-center justify-center">${icon('bot', 'w-5 h-5')}</span>
      <div><div class="font-semibold text-white">vs ${esc(r.villain.name)} <span class="text-ink-400 font-normal">· ${r.villain.pos}</span></div>
      <div class="text-xs text-ink-400">${esc(r.family_name)}</div></div></div>
    ${disc('How he plays', `<p>${esc(r.villain.desc)}</p>${(r.villain.notes || []).length ? `<ul class="list-disc pl-5 space-y-0.5 text-ink-300">${r.villain.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}`)}
  </div>`;
  container.innerHTML = `<div class="page space-y-4">
    ${header}
    <div class="grid lg:grid-cols-[minmax(0,1fr)_380px] lg:grid-rows-[auto_1fr] gap-5 lg:grid-flow-dense items-start">
      <div class="space-y-4 min-w-0">
        ${tableHtml(r, current.view)}
        <div class="study-q text-center text-ink-200">You have <b class="text-white">${handText(p.cards.match(/../g))}</b>${r.to_call > 0 ? `, facing ${fmtBB(r.to_call)} into ${fmtBB(r.pot - r.to_call)} <span class="text-ink-400">(a call needs ${Math.round(100 * r.to_call / (r.pot + r.to_call))}%)</span>` : ''}. What's your play?</div>
        <div data-fit-end class="space-y-4">
        ${bucketStepHtml(current.bk, { stats, facing: r.to_call > 0, villain: r.villain.profile, showPlan: !!answered, street: r.street === 'flop' ? 'flop' : 'later', coach: answered && current.bk ? { play: r.actions_short[p.answer].replace(/^\w/, c => c.toUpperCase()), text: (() => { const m = hereMix(r, p, current.bk.key); return m ? `Across the whole bucket the solve plays ${m}.` : ''; })() } : null })}
        ${answered || !current.bk ? '' : actionButtons(r)}
        </div>
      </div>
      <div class="study-side space-y-4 lg:col-start-2 lg:row-start-1 lg:row-span-2">
        ${answered ? `<div class="panel panel-pad">${feedback(r, p, answered.g, answered.choice)}</div>` : ''}
        ${villainCard}
      </div>
      <div class="space-y-4 min-w-0">
        <div class="panel panel-pad">${lineHtml(r, current.view)}</div>
        ${mode === 'rated' ? filterPanel() : ''}
      </div>
    </div>
  </div>`;
  wire(container);
  fitTable(container, { key: 'pz', fresh: !current.answered && !current.bk });
}

function wire(container) {
  wireFilters(container, () => { cur.rated = null; navigate('puzzles/rated'); });
  wireLevel(container, () => { cur.rated = null; filters.profile = ''; stats = loadStats(); navigate(mode === 'daily' ? 'puzzles/daily' : mode === 'drill' ? `puzzles/drill/${drill.leak}` : 'puzzles/rated'); });
  container.querySelectorAll('[data-act]').forEach(btn => btn.addEventListener('click', (e) => {
    // the second tap of a double tap on a bucket lands on the play buttons that replace them
    if (e.detail && performance.now() - (current?.bkAt || 0) < 400) return;
    answer(container, Number(btn.dataset.act));
  }));
  container.querySelectorAll('#bk-ask [data-bk]').forEach(btn => btn.addEventListener('click', () => {
    if (!current || current.bk) return;
    current.bkAt = performance.now();
    current.bk = gradeBucket(ids(current.puzzle.cards.match(/../g)), ids(current.record.board), btn.dataset.bk);
    recordBucket(stats, current.bk);
    saveStats(stats);
    draw(container);
  }));
  container.querySelectorAll('[data-grid]').forEach(btn => btn.addEventListener('click', () => {
    current.gridTab = btn.dataset.grid;
    const open = [...container.querySelectorAll('details')].map(d => d.open);
    const at = container.querySelector('.study-side')?.scrollTop ?? 0;
    draw(container);
    container.querySelectorAll('details').forEach((d, i) => { if (open[i]) d.open = true; });
    const side = container.querySelector('.study-side'); if (side) side.scrollTop = at;
  }));
  container.querySelector('#pz-next')?.addEventListener('click', () => { navigate(mode === 'review' ? 'puzzles/review' : mode === 'drill' ? `puzzles/drill/${drill.leak}` : 'puzzles/rated'); });
  container.querySelector('#practice-all')?.addEventListener('click', async () => { practiceAll = true; cur.review = null; navigate('puzzles/review'); });
}

function answer(container, choice) {
  if (!current || current.answered) return;
  const { record: r, puzzle: p, cand } = current;
  const g = grade(p, r, choice);
  const k = key(cand);
  if (mode === 'drill') { drill.n++; if (g.correct) drill.right++; }
  if (mode === 'rated' || mode === 'drill') {
    const before = stats.rating;
    stats.rating = updateRating(stats.rating, p.rating, g.correct, stats.played);
    stats.played += 1;
    if (g.correct) stats.solved += 1;
    stats.seen = [...stats.seen, k].slice(-300);
    stats.history = [...stats.history, { id: k, lv: stats.level, v: g.verdict, loss: +g.loss_bb.toFixed(2), d: stats.rating - before }].slice(-500);
    if (!g.correct) queueMiss(stats, cand);
    // the run of puzzles solved in a row (per device, across levels)
    stats.run = g.correct ? (stats.run || 0) + 1 : 0;
    stats.bestRun = Math.max(stats.bestRun || 0, stats.run);
    bumpPuzzle(g.correct);
  } else if (mode === 'daily') {
    setDaily(stats, current.date, current.level ?? getLevel(), { choice, v: g.verdict });
    if (!g.correct) queueMiss(stats, cand);
  } else {
    queueResult(stats, k, g.correct);
  }
  fxVerdict(g.verdict === 'fine' ? 'good' : g.verdict);
  saveStats(stats);
  current.answered = { g, choice };
  window.dispatchEvent(new Event('livegto:ratings'));
  draw(container);
  showVerdict(container);
}
