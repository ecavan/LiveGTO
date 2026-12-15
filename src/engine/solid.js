/**
 * The play to grade against after the flop: the solver's plan for your bucket of hand on this kind
 * of board (plans.json), not the best response to a bot.
 *
 * The coach's EV model prices every option against one opponent's exact range and fixed strategy,
 * one street ahead, with no raise from him. The best option under that model is a max-exploit of
 * a model — it bluffs whenever the model villain folds a little too much (a donk bet with air into
 * the raiser, a river shove with king-high), which is the opposite of the solid play a learner
 * should be graded on. So the EVs stay (they size the mistakes and show what each option is
 * worth), but "best" and "fine" come from the plan:
 *
 *   Level 1  the GTO plan (how the solver plays against a solver)
 *   Level 2  the solver's exploit of the villain type in front of you (Station, Nit, Maniac,
 *            Whale); against a Reg, a Shark or a Pro there is nothing to exploit, so the GTO plan
 *   Multiway the written multiway plan (buckets.js): bluff much less, fold bluff-catchers
 *
 * The plan is read by role, as the bots see it (bots.js streetRole / facingRole): betting as the
 * previous street's aggressor ('aggr') or after a checked street ('free'; first to act out of
 * position on the turn or river there is a 'probe', bots.js coachRole); facing the aggressor's
 * bet ('vs_cbet') or anyone else's ('vs_bet'). Two roles the library never solves have rules here:
 * leading into the aggressor ('donk': the solver hardly ever does) and facing a raise ('vs_raise').
 *
 * On the plan = any play the solver takes at least CHART_MIN of the time with that bucket, there.
 */
import { planFor, PLAN_VILLAINS } from './plans.js';
import { bucketOf, boardKind, BUCKET } from './buckets.js';

export const CHART_MIN = 0.25;
/** A play the solver takes at least this often is a real part of its mix: never a mistake ("also fine"). */
export const RARE = 0.1;
/** A play the model rates within this much (bb) of the plan's play, or above it, is fine: the plan is advice, not the grade. */
export const EV_TIE = 0.1;
/** Under this share the plan is a split: one play is named by the simple rule below. */
export const SPLIT = 0.65;
const PASSIVE = new Set(['check', 'call', 'fold']);
/** In a split, the aggressive line must be worth this much more than the simple one to be the play. */
export const CLEAR_BB = 5;
export const CLEAR_POT = 0.2;
/**
 * Between calling and folding, the price decides once the model's EVs differ by PRICE_BB or
 * PRICE_POT of the pot, whichever is more: lower bars than a bet's (CLEAR_BB, CLEAR_POT), since
 * calling a 1bb bet into 4.5bb with 31% equity (it needs 15%) gains about 1bb, a real mistake.
 */
export const PRICE_BB = 0.5;
/**
 * The least a play off the plan or off the chart costs, preflop and postflop alike (one scale):
 * a quarter of a blind, or 5% of the pot when that is more. Above it, what the EV model says.
 */
export const nominalLoss = (pot) => Math.round(100 * Math.max(0.25, 0.05 * pot)) / 100;
export const PRICE_POT = 0.1;


/** Multiway (two or more opponents): the written plan in buckets.js, as shares. */
export const MULTIWAY_PLAN = {
  nuts: { bet: { 'bet big': 0.8, 'bet small': 0.2 }, facing: { raise: 0.7, call: 0.3 } },
  value: { bet: { 'bet big': 0.6, check: 0.4 }, facing: { call: 0.8, raise: 0.2 } },
  catcher: { bet: { check: 1 }, facing: { call: 0.5, fold: 0.5 } },
  draw: { bet: { check: 0.6, 'bet big': 0.4 }, facing: { call: 0.8, raise: 0.2 } },
  eqair: { bet: { check: 0.9, 'bet small': 0.1 }, facing: { fold: 1 } },
  air: { bet: { check: 1 }, facing: { fold: 1 } },
};

/** Leading into the previous street's aggressor: the solver almost never does, with anything. */
export const DONK_PLAN = {
  nuts: { check: 0.75, 'bet big': 0.15, 'bet small': 0.1 },
  value: { check: 0.85, 'bet small': 0.15 },
  catcher: { check: 1 },
  draw: { check: 0.9, 'bet big': 0.1 },
  eqair: { check: 1 },
  air: { check: 1 },
};
/** Your bet was raised: nuts and strong draws continue, bluff-catchers mostly go, air goes. */
export const VS_RAISE_PLAN = {
  nuts: { raise: 0.6, call: 0.4 },
  value: { call: 0.7, fold: 0.2, raise: 0.1 },
  catcher: { fold: 0.7, call: 0.3 },
  draw: { call: 0.7, fold: 0.2, raise: 0.1 },
  eqair: { fold: 0.95, raise: 0.05 },
  air: { fold: 0.95, raise: 0.05 },
};
const ROLE_KEY = { aggr: 'aggr', free: 'free', probe: 'probe', vs_cbet: 'vs_cbet', vs_bet: 'vs_bet' };

/** The plan's category of an option: fold · check · call · bet small · bet big · raise. */
export function actCategory(o, { myBet, pot, facing }) {
  if (o.type === 'fold' || o.type === 'check' || o.type === 'call') return o.type;
  if (o.type === 'raise') return 'raise';
  if (o.type === 'allin') return facing ? 'raise' : 'bet big';
  return o.to - myBet < 0.5 * pot - 1e-9 ? 'bet small' : 'bet big';
}

/**
 * The plan for this decision: { source, level, street, kind, bucket, dist } or null when the solver
 * has nothing for it. `villain`: the profile id of the one opponent (Level 2), or null. Pass `bucket`
 * instead of `hole` for a whole class of hands.
 */
export function solidPlan(args) {
  const p = solidPlan0(args);
  // three of a rank on the flop is filed with the paired boards, but must not be called one
  if (p && new Set(args.board.slice(0, 3).map(c => c >> 2)).size === 1) p.trips = true;
  return p;
}
function solidPlan0({ board, hole = null, bucket = null, facing, role = null, level = 1, villain = null, opponents = 1 }) {
  if (!board?.length) return null;
  bucket ??= bucketOf(hole, board);
  const kind = boardKind(board);
  const street = board.length === 3 ? 'flop' : board.length === 4 ? 'turn' : 'river';
  const dec = facing ? 'facing' : 'bet';
  if (opponents >= 2) {
    const dist = MULTIWAY_PLAN[bucket]?.[dec];
    return dist ? { source: 'multiway', role, level, street, kind, bucket, dist } : null;
  }
  const exploit = level === 2 && villain && PLAN_VILLAINS[villain] ? villain : null;
  // leading into the raiser: not in the library; against a fish who checks back too much, a lead
  // with a strong hand is on the plan too (the EVs say how much it is worth)
  if (role === 'donk') return { source: 'donk', role, level, street, kind, bucket, dist: exploit && (bucket === 'nuts' || bucket === 'value') ? { check: 0.5, 'bet big': 0.3, 'bet small': 0.2 } : DONK_PLAN[bucket] };
  const st = street === 'flop' ? 'flop' : 'later';
  if (role === 'vs_raise') {
    // the flop library solves your c-bet being raised; later streets keep the rule of thumb
    const lib = planFor(exploit || 'gto', kind, 'vs_raise', bucket, st);
    const fromLib = lib?.dist && st === 'flop';
    return { source: fromLib ? exploit || 'gto' : 'vs_raise', role, level, street, kind, bucket, dist: fromLib ? lib.dist : VS_RAISE_PLAN[bucket] };
  }
  const key = ROLE_KEY[role] || dec;
  const lv = exploit || 'gto';
  const pl = planFor(lv, kind, key, bucket, st) || (key === 'probe' && planFor(lv, kind, 'free', bucket, st)) || planFor(lv, kind, dec, bucket, st);
  if (!pl?.dist) return null;
  // against a villain type, the baseline's own play here: when the exploit leads with the same
  // play, the coach says so instead of presenting it as an exploit
  const base = exploit ? (planFor('gto', kind, key, bucket, st) || (key === 'probe' && planFor('gto', kind, 'free', bucket, st)) || planFor('gto', kind, dec, bucket, st))?.act ?? null : null;
  return { source: exploit || 'gto', role, level, street, kind, bucket, dist: pl.dist, base };
}

/**
 * Grade the options against a plan. `options` carry the model's `ev`; `natural(i)` says whether
 * an option may be the benchmark (an all-in of many times the pot is not).
 * Returns { best, fine, because, losses, cats, chart, planBest } — losses per option (0 when fine);
 * because[i] = 'plan' | 'mix' | 'ev' | null, why option i is fine.
 */
export function gradeWithPlan(options, plan, { myBet, pot, facing, natural = () => true, nominal = 0.25 }) {
  const cats = options.map(o => actCategory(o, { myBet, pot, facing }));
  const offered = new Set(cats);
  // the plan restricted to the plays on offer (a raise the menu lacks goes to its neighbours)
  let tot = 0;
  const share = {};
  for (const [k, v] of Object.entries(plan.dist)) if (offered.has(k)) { share[k] = v; tot += v; }
  if (!(tot > 0)) return null;
  for (const k of Object.keys(share)) share[k] /= tot;
  const ranked = Object.entries(share).sort((a, b) => b[1] - a[1]);
  const chart = ranked.filter(([, v]) => v >= CHART_MIN).map(([k]) => k);
  if (!chart.length) chart.push(ranked[0][0]);
  // within a category, the option the model likes most (the size); the plan's first play is best
  const bestIn = (cat) => {
    let b = -1;
    options.forEach((o, i) => { if (cats[i] === cat && natural(i) && (b < 0 || o.ev > options[b].ev)) b = i; });
    if (b < 0) options.forEach((o, i) => { if (cats[i] === cat && (b < 0 || o.ev > options[b].ev)) b = i; });
    return b;
  };
  // One action, never frequencies. A clear majority is the play. A split (the first play under
  // SPLIT) resolves to the simple line (check, call, fold) when one is on the plan, unless the EV
  // model says an aggressive play on the plan is worth clearly more (CLEAR_BB or CLEAR_POT of the
  // pot): a simple strategy you can execute every time, at the cost of a little edge in close
  // spots. Deliberately conservative: a big blind here or there is cheap next to a strategy you
  // can actually carry out at the table.
  let lead = chart[0];
  let rule = null;
  let priced = null; // the call or the fold the price took off the plan: it costs what the model says
  // Call or fold is a question of price: when the plan has both and the model's equity against
  // the pot odds separates them clearly (PRICE_POT of the pot, and at least PRICE_BB), the worse one is off the plan and costs what the model says. Without
  // this a bluff-catcher "called" a river bet with no equity because the plan calls half the time.
  // The same when the plan lists only one of the two and the other is on offer: a fold the plan
  // makes with this bucket is still a mistake at a price the hand clearly beats.
  if ((chart.includes('call') || chart.includes('fold')) && offered.has('call') && offered.has('fold')) {
    const evOf = (k) => options[bestIn(k)].ev;
    const [win, lose] = evOf('call') >= evOf('fold') ? ['call', 'fold'] : ['fold', 'call'];
    if (chart.includes(lose) && evOf(win) - evOf(lose) > Math.max(PRICE_BB, PRICE_POT * pot)) {
      chart.splice(chart.indexOf(lose), 1);
      if (!chart.includes(win)) chart.unshift(win);
      priced = lose;
      rule = 'price';
      if (lead === lose || PASSIVE.has(lead) || !share[lead]) lead = win;
    }
  }
  const split = rule !== 'price' && share[lead] < SPLIT && chart.length > 1;
  if (split) {
    const cheap = chart.find(k => PASSIVE.has(k));
    if (cheap) {
      const evOf = (k) => options[bestIn(k)].ev;
      const strong = chart.filter(k => !PASSIVE.has(k) && evOf(k) - evOf(cheap) > Math.max(CLEAR_BB, CLEAR_POT * pot)).sort((a, b) => evOf(b) - evOf(a))[0];
      lead = strong || cheap;
      rule = strong ? 'ev' : 'cheap';
    }
  }
  const best = bestIn(lead);
  const ref = options[best].ev;
  // fine, and why: on the plan's chart; a play the solver mixes in (RARE or more, except the call
  // or fold the price ruled out); or a play the model says is worth at least the plan's (a bet
  // that wins more often than its break-even fold rate is profitable by the coach's own numbers)
  // (not a raise, nor a lead into the raiser: the model never lets him re-raise and over-folds a
  // donked range, so those EVs are its known artifacts; see the top of this file)
  const sizeOk = (i) => natural(i) || options[i].ev >= options[bestIn(cats[i])].ev - 1e-9;
  const trustEv = (i) => natural(i) && cats[i] !== 'raise' && plan.role !== 'donk';
  const because = options.map((o, i) => {
    if (chart.includes(cats[i]) && sizeOk(i)) return 'plan';
    if ((share[cats[i]] || 0) >= RARE && cats[i] !== priced && sizeOk(i)) return 'mix';
    if (trustEv(i) && o.ev >= ref - EV_TIE) return 'ev';
    return null;
  });
  const fine = because.map((b, i) => (b ? i : -1)).filter(i => i >= 0);
  // the rest cost what the model says, and at least the nominal: off the plan and worth less
  const losses = options.map((o, i) => (because[i] ? 0 : Math.round(100 * Math.max(nominal, ref - o.ev)) / 100));
  return { best, fine, because, losses, cats, chart: [lead, ...chart.filter(k => k !== lead)], share, planBest: lead, split, rule };
}

const SOURCE_NAME = { gto: 'the solid play', multiway: 'the multiway plan', donk: 'the solid play', vs_raise: 'the solid play', station: 'the play against a Station', livestation: 'the play against a Live Station', nit: 'the play against a Nit', maniac: 'the play against a Maniac', whale: 'the play against a Whale' };
const ROLE_NAME = { aggr: 'checked to you after your bet', free: 'after a checked street', probe: 'first to act after he checked back', vs_cbet: 'facing his barrel', vs_bet: 'facing his lead', donk: 'first to act against the raiser', vs_raise: 'facing a raise' };
// on the flop the last bet was the preflop raise
const ROLE_NAME_FLOP = { aggr: 'checked to you as the raiser', free: 'after a limped pot', vs_cbet: 'facing his c-bet', vs_bet: 'facing his lead', donk: 'first to act against the raiser', vs_raise: 'facing a raise' };
const roleName = (plan) => (plan.street === 'flop' ? ROLE_NAME_FLOP : ROLE_NAME)[plan.role];
const KIND_NAME = { dry: 'a dry board', wet: 'a connected wet board', twotone: 'a two-tone wet board', paired: 'a paired board', monotone: 'a monotone board' };
const CAT_NAME = { fold: 'fold', check: 'check', call: 'call', 'bet small': 'bet small', 'bet big': 'bet big', raise: 'raise' };
const CAT_DOES = { fold: 'folds', check: 'checks', call: 'calls', 'bet small': 'bets small', 'bet big': 'bets big', raise: 'raises' };

/** Where you are, in a few words: "Air with equity on a dry board, checked to you as the raiser". */
export function planWhere(plan) {
  if (!plan) return '';
  const role = roleName(plan);
  const where = plan.source === 'multiway' ? 'multiway' : `on ${plan.trips ? 'a board with three of a kind' : KIND_NAME[plan.kind] || plan.kind}${role ? `, ${role}` : ''}`;
  return `${BUCKET[plan.bucket]?.name || plan.bucket} ${where}`;
}

/**
 * One action, never frequencies: "Air with equity on a dry board, checked to you as the raiser: check. Betting
 * big is fine too (the size of the pot and what is behind decide)." The numbers behind it go in
 * planDetail, for "Why".
 */
export function planSentence(plan, share, g = null) {
  if (!plan) return '';
  let chart = g?.chart;
  if (!chart) {
    const ranked = Object.entries(share).sort((a, b) => b[1] - a[1]);
    chart = ranked.filter(([, v]) => v >= CHART_MIN).map(([k]) => k);
    if (!chart.length) chart.push(ranked[0][0]);
  }
  const [first, ...rest0] = chart;
  const lead = g?.planBest && chart.includes(g.planBest) ? g.planBest : first;
  const rest = chart.filter(k => k !== lead);
  void rest0;
  if (g?.rule === 'price') {
    const also = rest.length ? ` ${rest.map(k => cap(CAT_NAME[k] || k)).join(' or ')} ${rest.length > 1 ? 'are' : 'is'} close enough to be fine too.` : '';
    return `${planWhere(plan)}: calling or folding is a question of price, and here the price clearly says ${CAT_NAME[lead] || lead}.${also}`;
  }
  const why = g?.rule === 'cheap' ? ', but it is a close spot: keep it simple and cheap.' : g?.rule === 'ev' ? ', but this one is worth clearly more here.' : '.';
  const also = rest.length ? ` ${rest.map(k => cap(CAT_NAME[k] || k)).join(' or ')} ${rest.length > 1 ? 'are' : 'is'} fine too${why}` : '';
  // the exploit plays it like the baseline: not a play "against a Station", the solid play
  const same = plan.base && plan.base === lead && SOURCE_NAME[plan.source] && plan.source !== 'gto';
  if (same) return `${planWhere(plan)}: the solid play is ${CAT_NAME[lead] || lead}, against a ${PLAN_VILLAINS[plan.source] ?? cap(plan.source)} too.${also}`;
  return `${planWhere(plan)}: ${SOURCE_NAME[plan.source] || plan.source} is ${CAT_NAME[lead] || lead}.${also}`;
}
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** The numbers: "the solver checks 59% here, bets big 41%". */
export function planDetail(plan, share) {
  if (!plan) return '';
  const parts = Object.entries(share).sort((a, b) => b[1] - a[1]).filter(([, v]) => v >= 0.05).map(([k, v]) => `${CAT_DOES[k] || k} ${Math.round(100 * v)}%`);
  const who = plan.source === 'gto' ? 'the solver' : plan.source === 'multiway' ? 'the multiway plan' : plan.source === 'donk' || plan.source === 'vs_raise' ? 'the rule' : `the solver against a ${PLAN_VILLAINS[plan.source] ?? cap(plan.source)}`;
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0];
  return `with ${BUCKET[plan.bucket]?.name?.toLowerCase() || plan.bucket} in this spot, ${who} ${list}.`;
}
