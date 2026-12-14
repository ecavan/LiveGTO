/**
 * The coach at a full table. For your decision: every opponent still in the hand has a range read
 * from his own strategy (Bayes, as heads-up), your equity against all of them together, and the
 * EV of each option one street ahead:
 *
 *   call    eq·(P + C) − C              check   eq·P
 *   bet x   Π_j F_j · P + (1 − Π_j F_j) · (eq_c · (P + x + Σ_j (1−F_j)·x_j) − x)
 *
 * F_j is opponent j's fold share (his range, his strategy), taken in turn order as if the players
 * before him called; eq_c is your equity against the hands that continue. Heads-up pots use the
 * exact range-vs-range engine; multiway pots a seeded Monte Carlo. Preflop is graded against The
 * Course charts, with these EVs sizing the mistake.
 */
import { PREFLOP_RANK } from '../hu/preflopRank.js';
import { act, legal, board, pot, live, posOf, replay, menu } from './game.js';
import { playerPolicyAll, probOfAction, context, keyedMenu } from './players.js';
import { ALL_COMBOS, handType, classify, CLASSES } from '../hu/hand.js';
import { N, CA, CB, comboIndex, equityVsRange, evalFast } from '../hu/equity.js';
import { RFI_RANGES, FACING_OPEN, FACING_3BET, SET_MINE_PAIRS, SET_MINE } from '../ranges.js';
import { requiredEquity, defendAtMdf } from '../potmath.js';
import { bestNatural, slimRows } from '../hu/coach.js';
import { composition, bucketOf, plan, bucketsOn, BUCKET_KEYS } from '../buckets.js';
import { solidPlan, gradeWithPlan, planSentence, planDetail } from '../solid.js';
import { gaveUpTo, coachRole } from '../hu/bots.js';
import { PLAN_VILLAINS } from '../plans.js';

/** The villain type to exploit at Level 2 with one opponent left: his main archetype, when the solver has a plan for it. */
export function tableVillain(table, opps) {
  if (opps.length !== 1) return null;
  const mix = table.players[opps[0]]?.mix || {};
  const main = Object.entries(mix).sort((a, b) => b[1] - a[1])[0]?.[0];
  return main && PLAN_VILLAINS[main] ? main : null;
}

const round2 = (x) => Math.round(x * 100) / 100;
const sum = (a) => { let t = 0; for (let i = 0; i < a.length; i++) t += a[i]; return t; };

/** Opponent `seat`'s range at state `s` (from his actions this hand). */
export function rangeOf(s, seat, table, heroSeat, stats, { withHero = true } = {}) {
  const p = table.players[seat];
  const w = new Float64Array(N).fill(1);
  const dead = new Set([...(withHero ? s.holes[heroSeat] : []), ...board(s)]);
  for (let i = 0; i < N; i++) if (dead.has(CA[i]) || dead.has(CB[i])) w[i] = 0;
  for (const { before, entry } of replay(s)) {
    if (entry.seat !== seat) continue;
    const pol = playerPolicyAll(p, before, seat, context(before, seat, p, heroSeat, stats));
    let pr = probOfAction(pol, entry);
    let prior = 0, post = 0;
    for (let i = 0; i < N; i++) if (w[i] > 0) { prior += w[i]; post += w[i] * pr[i]; }
    if (prior > 0 && post < 1e-6 * prior) {
      // his type (almost) never does this, e.g. a Station raising: read it as a solid player would mean it
      const reg = { ...p, mix: { reg: 1 } };
      pr = probOfAction(playerPolicyAll(reg, before, seat, context(before, seat, reg, heroSeat, stats)), entry);
      post = 0;
      for (let i = 0; i < N; i++) if (w[i] > 0) post += w[i] * pr[i];
      if (post < 1e-6 * prior) pr = pr.map(x => x + 0.01); // still nothing: keep the range, don't empty it
    }
    for (let i = 0; i < N; i++) if (w[i] > 0) w[i] *= pr[i];
  }
  return w;
}

/** Weighted sampler over combos. */
function sampler(w) {
  const cum = new Float64Array(N);
  let t = 0;
  for (let i = 0; i < N; i++) { t += w[i] > 0 ? w[i] : 0; cum[i] = t; }
  return (rand) => {
    if (t <= 0) return -1;
    const x = rand() * t;
    let lo = 0, hi = N - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < x) lo = mid + 1; else hi = mid; }
    return lo;
  };
}

function seeded(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Hero equity against several ranges at once (share of the pot won). */
export function equityMulti(hero, ranges, bd, samples = 1500) {
  if (!ranges.length) return 1;
  if (ranges.length === 1) {
    const h = comboIndex(hero[0], hero[1]);
    const ind = new Float64Array(N); ind[h] = 1;
    const vs = equityVsRange(ind, bd);
    let num = 0, den = 0;
    for (let i = 0; i < N; i++) if (ranges[0][i] > 0 && !Number.isNaN(vs[i])) { num += ranges[0][i] * (1 - vs[i]); den += ranges[0][i]; }
    return den ? num / den : 0.5;
  }
  const rand = seeded(hero[0] * 131 + hero[1] * 7 + bd.length * 1009 + 17);
  const draws = ranges.map(sampler);
  const cards = new Int32Array(7);
  let won = 0, n = 0;
  for (let k = 0; k < samples; k++) {
    const used = new Set([...hero, ...bd]);
    const hands = [];
    let ok = true;
    for (const d of draws) {
      let got = -1;
      for (let tries = 0; tries < 30; tries++) {
        const i = d(rand);
        if (i < 0) break;
        if (!used.has(CA[i]) && !used.has(CB[i])) { got = i; break; }
      }
      if (got < 0) { ok = false; break; }
      used.add(CA[got]); used.add(CB[got]);
      hands.push(got);
    }
    if (!ok) continue;
    const run = [...bd];
    while (run.length < 5) { const c = Math.floor(rand() * 52); if (!used.has(c)) { used.add(c); run.push(c); } }
    for (let j = 0; j < 5; j++) cards[j] = run[j];
    cards[5] = hero[0]; cards[6] = hero[1];
    const hv = evalFast(cards, 7);
    let best = -1, ties = 0;
    for (const i of hands) { cards[5] = CA[i]; cards[6] = CB[i]; const v = evalFast(cards, 7); if (v > best) { best = v; ties = 0; } if (v === best) ties++; }
    won += hv > best ? 1 : hv === best ? 1 / (ties + 1) : 0;
    n++;
  }
  return n ? won / n : 0.5;
}

/** Opponents in turn order after `s.toAct` who are still in and can act. */
function oppsInOrder(s, hero) {
  const out = [];
  for (let k = 1; k < s.n; k++) {
    const i = (hero + k) % s.n;
    if (!s.folded[i]) out.push(i);
  }
  return out;
}

/**
 * `extra`: an action the menu doesn't have (a logged live hand's real bet size) to price too.
 */
export function ringCoach(s, hero, table, stats, extra = null, cache = null) {
  const bd = board(s);
  const opps = oppsInOrder(s, hero);
  // cache.ranges: the opponents' ranges without your cards removed (they don't depend on your hand)
  const mask = (w) => {
    const out = Float64Array.from(w);
    const [h1, h2] = s.holes[hero];
    for (let i = 0; i < N; i++) if (CA[i] === h1 || CB[i] === h1 || CA[i] === h2 || CB[i] === h2) out[i] = 0;
    return out;
  };
  const ranges = Object.fromEntries(opps.map(j => [j, cache?.ranges?.[j] ? mask(cache.ranges[j]) : rangeOf(s, j, table, hero, stats)]));
  const P = pot(s);
  const L = legal(s);
  const eq = equityMulti(s.holes[hero], opps.map(j => ranges[j]), bd);
  const base = menu(s);
  if (extra && !['fold', 'check', 'call'].includes(extra.type) && !base.some(o => o.to != null && Math.abs(o.to - extra.to) < 0.011)) {
    const Lx = legal(s);
    const to = round2(Math.min(Lx.maxTo, Math.max(Lx.minTo, extra.to)));
    const allin = to >= Lx.maxTo - 1e-9;
    const isBet = s.street > 0 && !Lx.facing;
    const opt = allin ? { type: 'allin', to, label: `All-in ${to}` }
      : { type: isBet ? 'bet' : 'raise', to, label: isBet ? `Bet ${round2(to - s.streetBet[hero])} (${Math.round((100 * (to - s.streetBet[hero])) / P)}%)` : `Raise to ${to}` };
    // your real size replaces a menu size it's close to (within 5%), else it's added in order
    const near = base.findIndex(o => o.type === opt.type && o.to != null && Math.abs(o.to - to) <= Math.max(0.25, 0.05 * o.to));
    if (near >= 0) base[near] = opt;
    else {
      const at = base.findIndex(o => (o.to ?? 0) > to && ['bet', 'raise', 'allin'].includes(o.type));
      base.splice(at < 0 ? base.length : at, 0, opt);
    }
  }
  // Pots. You can win at most what each player put in up to your own total (T). An opponent who is
  // already all-in can't fold: the chips he matched (the main pot) go to showdown against his range
  // whatever happens; fold equity only wins the rest (the side pot).
  const T = s.invested[hero] + s.stacks[hero];
  const allIn = opps.filter(j => s.stacks[j] <= 1e-9);
  const active = opps.filter(j => s.stacks[j] > 1e-9);
  // heroIn: what you have in the pot; heroMax: the most you can have in (others are capped at it)
  const layers = (heroIn, heroMax) => {
    const cap = allIn.length ? Math.max(...allIn.map(j => s.invested[j])) : 0;
    let win = heroIn, main = allIn.length ? Math.min(heroIn, cap) : 0;
    for (let i = 0; i < s.n; i++) {
      if (i === hero) continue;
      win += Math.min(s.invested[i], heroMax);
      if (allIn.length) main += Math.min(s.invested[i], heroMax, cap);
    }
    return { win, main, side: win - main };
  };
  const eqAct = allIn.length && active.length ? equityMulti(s.holes[hero], active.map(j => ranges[j]), bd) : eq;
  const eqAllIn = allIn.length ? equityMulti(s.holes[hero], allIn.map(j => ranges[j]), bd) : 0;
  const now = layers(s.invested[hero], T);
  const options = base.map(m => {
    const info = {};
    let ev = 0;
    if (m.type === 'fold') ev = 0;
    else if (m.type === 'check') ev = eq * now.main + (active.length ? eqAct : 1) * now.side;
    else if (m.type === 'call') {
      // what you can win once you've called (a bet bigger than your stack: the rest goes back to him)
      const C = L.callAmount;
      const after = layers(s.invested[hero] + C, s.invested[hero] + C);
      ev = eq * after.main + eqAct * after.side - C;
      info.eq = eq;
      info.need = C / Math.max(1e-9, after.win);
    } else {
      // only what someone can match is really at risk: a bigger bet's excess comes back to you
      const maxMatch = Math.max(...active.map(j => s.streetBet[j] + s.stacks[j]), s.streetBet[hero]);
      const x = Math.max(0, Math.min(m.to, maxMatch) - s.streetBet[hero]);
      let st = act(s, m);
      let allFold = 1, added = 0, reach = 1, pRe = 0, evRe = 0;
      const cont = {};
      // everyone behind responds once, on this street (when the round closes, stop: the next
      // street's first player is not responding to this bet). A re-raise (a 5-bet jam over your
      // 4-bet) is its own branch: you call it with the hands its range does not crush, else you
      // lose what you put in; it is never a call that lets you see a flop.
      for (let guard = 0; guard < s.n && !st.done && st.toAct !== hero && st.street === s.street; guard++) {
        const j = st.toAct;
        const pol = playerPolicyAll(table.players[j], st, j, context(st, j, table.players[j], hero, stats));
        const fk = pol.opts.findIndex(o => o.type === 'fold');
        const rks = pol.opts.map((o, k) => (o.type === 'raise' || o.type === 'allin' ? k : -1)).filter(k => k >= 0);
        const w = ranges[j] || rangeOf(st, j, table, hero, stats);
        const W = sum(w);
        // an all-in of more than 2.5x the pot after the flop: the bot models fold too much to any
        // overbet, so each player defends at least the minimum defence frequency with his best
        // hands by bucket (QA Dec 14 #7)
        const overFold = m.type === 'allin' && bd.length >= 3 && x > 2.5 * P + 1e-9 && fk >= 0
          ? defendAtMdf(pol.P[fk], w, bucketsOn(bd), x / (now.side + x)) : null;
        const pf = (i) => (overFold ? overFold[i] : fk >= 0 ? pol.P[fk][i] : 0);
        const pr = (i) => rks.reduce((a, k) => a + pol.P[k][i], 0);
        const fold = W > 0 ? w.reduce((a, x2, i) => a + x2 * pf(i), 0) / W : 0;
        const re = W > 0 && rks.length ? w.reduce((a, x2, i) => a + x2 * pr(i), 0) / W : 0;
        allFold *= fold;
        if (re > 0.01) {
          const wr = new Float64Array(N);
          for (let i = 0; i < N; i++) wr[i] = w[i] * pr(i);
          // his re-raise size: the policy's sizes weighted by how often he takes each
          let R = 0, Rw = 0;
          for (const k of rks) { const pk = w.reduce((a, x2, i) => a + x2 * pol.P[k][i], 0); R += pk * pol.opts[k].to; Rw += pk; }
          R = Math.min(R / Math.max(1e-9, Rw), s.streetBet[hero] + s.stacks[hero], st.streetBet[j] + st.stacks[j]);
          const more = Math.max(0, R - s.streetBet[hero]);
          const potIf = now.side + more + Math.max(0, R - st.streetBet[j]);
          const eqR = equityMulti(s.holes[hero], [wr], bd, 900);
          evRe += reach * re * Math.max(-x, eqR * potIf - more);
          pRe += reach * re;
        }
        reach *= 1 - re;
        const c = Math.max(0, 1 - fold - re);
        const need = Math.min(st.stacks[j], Math.max(0, m.to - st.streetBet[j]));
        added += c * need;
        const cw = new Float64Array(N);
        for (let i = 0; i < N; i++) cw[i] = w[i] * Math.max(0, 1 - pf(i) - pr(i));
        cont[j] = { w: cw, p: c };
        st = act(st, { type: legal(st).call ? 'call' : 'check' }); // as if he continued
      }
      const callers = Object.values(cont).filter(c => c.p > 0.02).map(c => c.w);
      const allInW = allIn.map(j => ranges[j]);
      const eqc = callers.length ? equityMulti(s.holes[hero], callers, bd, 900) : eqAct;
      const eqcAll = allIn.length ? (callers.length ? equityMulti(s.holes[hero], [...allInW, ...callers], bd, 900) : eqAllIn) : eqc;
      const pCalled = Math.max(0, 1 - allFold - pRe);
      const addedIf = added / Math.max(1e-9, pCalled);
      ev = allFold * (eqAllIn * now.main + now.side) + evRe
        + pCalled * (eqcAll * now.main + eqc * (now.side + x + addedIf) - x);
      info.fold = allFold;
      if (pRe > 0.01) info.reraise = pRe;
      info.eqCalled = eqc;
      info.breakEven = x / Math.max(1e-9, now.side + x);
    }
    return { ...m, ev: round2(ev), info };
  });
  const myBet = s.streetBet[hero];
  let best = bestNatural(options, myBet, P);
  const tol = Math.max(0.1, 0.02 * P);
  let fine = options.map((o, i) => (options[best].ev - o.ev <= tol ? i : -1)).filter(i => i >= 0);
  let losses = options.map(o => round2(Math.max(0, options[best].ev - o.ev)));
  let chart = null;
  let preflop = false;
  const notes = [];
  // after the flop: graded against the solver's plan for your bucket (solid.js), the EVs size the
  // mistakes. A baseline table (Level 1) grades against the GTO plan; Level 2 against the solver's
  // exploit of the one villain type left, multiway against the multiway plan.
  const level = table.baseline ? 1 : 2;
  let solid = null;
  if (bd.length) {
    // the last street's bettor checking to you is not in the plan library (see gaveUpTo): the EV model grades it
    const sp = !L.facing && gaveUpTo(s, hero) ? null : solidPlan({ board: bd, hole: s.holes[hero], facing: L.facing, role: coachRole(s, hero, L.facing), level, villain: level === 2 ? tableVillain(table, opps) : null, opponents: opps.length });
    const g = sp && gradeWithPlan(options, sp, { myBet, pot: P, facing: L.facing, natural: (i) => options[i].type !== 'allin' || options[i].to - myBet <= 2.5 * P + 1e-9, nominal: Math.max(0.25, 0.05 * P) });
    if (g) {
      best = g.best; fine = g.fine; losses = g.losses;
      solid = { source: sp.source, role: sp.role, level, kind: sp.kind, bucket: sp.bucket, share: g.share, chart: g.chart, cats: g.cats, because: g.because, modelBest: bestNatural(options, myBet, P), split: g.split, rule: g.rule, text: planSentence(sp, g.share, g), detail: planDetail(sp, g.share) };
    }
  }
  if (s.street === 0) {
    const c = preflopChart(s, hero);
    if (c) {
      preflop = true;
      chart = c.action;
      notes.push(c.note);
      const kind = (o) => (o.type === 'raise' || (o.type === 'allin' && !options.some(x => x.type === 'raise')) ? 'raise' : o.type === 'fold' ? 'fold' : o.type === 'allin' ? 'shove' : 'call');
      fine = options.map((o, i) => (kind(o) === chart ? i : -1)).filter(i => i >= 0);
      best = fine[0] ?? best;
    }
  }
  const byClass = Object.fromEntries(CLASSES.map(k => [k, 0]));
  let tot = 0;
  if (bd.length) for (const j of opps) { const w = ranges[j]; for (let i = 0; i < N; i++) if (w[i] > 0) { byClass[classify(ALL_COMBOS[i], bd)] += w[i]; tot += w[i]; } }
  if (tot) for (const k of CLASSES) byClass[k] /= tot;
  let buckets = null;
  if (bd.length) {
    // everyone still in, each opponent's range weighted equally
    const all = new Float64Array(N);
    for (const j of opps) { const w = ranges[j]; const W = sum(w); if (W > 0) for (let i = 0; i < N; i++) all[i] += w[i] / W; }
    buckets = slimRows(composition(all, bd));
  }
  return {
    street: s.street, options, best, fine, tol, equity: eq, buckets, heroBucket: bd.length ? bucketOf(s.holes[hero], bd) : null,
    need: L.facing ? requiredEquity(P, L.callAmount) : null,
    range: bd.length ? byClass : null,
    preflop, chart, chartName: preflop ? `the live charts (Ed Miller, The Course)${s.n <= 6 ? ', seats matched to a six-handed table' : ''}` : null, notes, nominal: round2(Math.max(0.25, 0.15 * P)),
    opponents: opps.length,
    level, solid, losses: bd.length ? losses : null,
  };
}

/** Your range on this line: a solid reg's strategy replayed through your actions. */
export function heroRangeOf(s, hero, stats) {
  const reg = { name: 'You', mix: { reg: 1 }, learn: 0, ramp: 120 };
  const w = new Float64Array(N).fill(1);
  const dead = new Set(board(s));
  for (let i = 0; i < N; i++) if (dead.has(CA[i]) || dead.has(CB[i])) w[i] = 0;
  for (const { before, entry } of replay(s)) {
    if (entry.seat !== hero) continue;
    const pr = probOfAction(playerPolicyAll(reg, before, hero, context(before, hero, reg, hero, stats)), entry);
    for (let i = 0; i < N; i++) if (w[i] > 0) w[i] *= pr[i];
  }
  return w;
}

/**
 * Your range by bucket at a table decision, with the best play for each bucket. Multiway EVs are
 * Monte Carlo, so a handful of hands per bucket (spread across its strength) are priced with the
 * coach and stand in for the bucket. { rows, options, hero, board }
 */
export function ringBucketView(s, hero, table, stats, perBucket = 4) {
  const bd = board(s);
  if (!bd.length) return null;
  const hr = heroRangeOf(s, hero, stats);
  const b = bucketsOn(bd);
  const opps = oppsInOrder(s, hero);
  const cache = { ranges: Object.fromEntries(opps.map(j => [j, rangeOf(s, j, table, hero, stats, { withHero: false })])) };
  const options = menu(s).map(o => ({ type: o.type, to: o.to, label: o.label }));
  const best = new Int8Array(N).fill(-1);
  const w = new Float64Array(N);
  for (let k = 0; k < BUCKET_KEYS.length; k++) {
    const idx = [];
    let tot = 0;
    for (let i = 0; i < N; i++) if (b[i] === k && hr[i] > 0) { idx.push(i); tot += hr[i]; }
    if (!idx.length) continue;
    idx.sort((x, y) => hr[y] - hr[x]);
    const n = Math.min(perBucket, idx.length);
    for (let q = 0; q < n; q++) {
      const i = idx[Math.floor(((q + 0.5) * idx.length) / n)];
      const s2 = { ...s, holes: s.holes.map((h, j) => (j === hero ? [CA[i], CB[i]] : h)) };
      const kk = ringCoach(s2, hero, table, stats, null, cache);
      best[i] = kk.best;
      w[i] = tot / n;
    }
  }
  const rows = plan(w, bd, best, options.length);
  const ex = Object.fromEntries(composition(hr, bd, 0).map(r => [r.key, r.examples]));
  for (const r of rows) r.examples = ex[r.key] || r.examples;
  return { rows, options, hero: bucketOf(s.holes[hero], bd), board: bd, sampled: perBucket };
}

const RANK_CUM = new Map(PREFLOP_RANK.map(r => [r[0], r[2]]));

/** The Course chart for the hero's preflop spot, when there is one. */
export function preflopChart(s, hero) {
  const key = handType(s.holes[hero]);
  const pos = posOf(s, hero);
  // The Course's charts are for a nine-handed table. With six seats there are fewer players behind:
  // the first seat (five behind) is the nine-handed middle position, not under the gun.
  const short = s.n <= 6;
  const cp = (x) => (x === 'HJ' || (short && x === 'UTG') ? 'MP' : x);
  const chartPos = cp(pos);
  const raises = s.log.filter(e => e.street === 0 && (e.type === 'raise' || (e.type === 'allin' && !e.callAllIn)));
  const limps = s.log.filter(e => e.street === 0 && e.type === 'call' && raises.length === 0);
  const L = legal(s);
  if (raises.length === 0) {
    const rfi = RFI_RANGES[chartPos] || (pos === 'BB' ? null : RFI_RANGES.BTN);
    if (!rfi) return { action: key && RFI_RANGES.CO.has(key) ? 'raise' : 'call', note: `In the big blind with limpers: raise your good hands, check the rest.` };
    if (limps.length) return rfi.has(key) ? { action: 'raise', note: `Isolate the limper${limps.length > 1 ? 's' : ''}: ${key} is in the ${pos} opening range.` } : { action: 'fold', note: `${key} isn't strong enough to isolate from ${pos}; don't overlimp.` };
    return rfi.has(key) ? { action: 'raise', note: `${key} is a raise first in from ${pos}.` } : { action: L.check ? 'call' : 'fold', note: `${key} is a fold first in from ${pos}: raise or fold, never limp.` };
  }
  if (raises.length === 1) {
    // a short stack's shove or an oversized raise isn't an "open": the price decides (EV)
    if (raises[0].type === 'allin' || raises[0].to >= 12) return null;
    const opener = posOf(s, raises[0].seat);
    const fo = FACING_OPEN[`${chartPos}|${cp(opener)}`];
    if (!fo) return null;
    let a = fo.raise.has(key) ? 'raise' : fo.call.has(key) ? 'call' : 'fold';
    // Big blind against a small-blind open: you have position for the rest of the hand, so you defend
    // wider than against the other seats: the better half of all hands (the same ranking the bots use).
    if (a === 'fold' && pos === 'BB' && opener === 'SB' && (RANK_CUM.get(key) ?? 1) <= 0.55) {
      return { action: 'call', note: `BB vs a SB open: you have position after the flop, so you defend wide. ${key} is a call.` };
    }
    return { action: a, note: `${pos} vs a ${opener} open: ${key} is a ${a === 'raise' ? '3-bet' : a}.` };
  }
  if (raises.length === 2 && raises[0].seat === hero && raises[1].type !== 'allin') {
    // your open was 3-bet: the 3-bet chart, with set-mining for small pairs when the stacks pay for it
    const callAmt = L.callAmount;
    const behind = Math.min(s.stacks[hero] - callAmt, s.stacks[raises[1].seat]);
    let a = FACING_3BET.raise.has(key) ? 'raise' : FACING_3BET.call.has(key) ? 'call' : 'fold';
    if (a === 'fold' && SET_MINE_PAIRS.has(key) && callAmt * SET_MINE <= behind) {
      return { action: 'call', note: `Your open was 3-bet. ${key} is a set-mining call: ${callAmt}bb to call with ${round2(behind)}bb behind, and a set (about 1 flop in 8.5) can win his stack. Never a 4-bet: he only continues with hands that crush it.` };
    }
    return { action: a, note: `Your open was 3-bet: ${key} is a ${a === 'raise' ? '4-bet' : a}${a === 'fold' && SET_MINE_PAIRS.has(key) ? ` (too little behind to set-mine: ${callAmt}bb to call, ${round2(behind)}bb behind)` : ''}.` };
  }
  return null; // 4-bets and beyond: graded by EV
}

export { keyedMenu };
