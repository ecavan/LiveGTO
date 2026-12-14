/**
 * Pot math, exactly as the textbooks define it. One home for every formula the UI shows.
 *
 * Notation (docs/THEORY.md §1): P = pot before the bet, B = bet, s = B/P.
 * Sources: Mathematics of Poker (Chen & Ankenman) ch.4, 11, 14, 19; Gaines, Poker Math That
 * Matters; Acevedo, Modern Poker Theory; Janda, Applications of NLHE.
 */

/**
 * Equity needed to call: your call over the final pot.
 *   E_req = C / (P + B + C)          (facing a bet with C = B: s / (1 + 2s))
 * @param {number} potWithBet  pot including villain's bet (P + B)
 * @param {number} toCall      amount you must put in (C)
 */
export function requiredEquity(potWithBet, toCall) {
  if (toCall <= 0) return 0;
  return toCall / (potWithBet + toCall);
}

/**
 * α: how often a pure bluff must work to break even.  α = B / (P + B) = s / (1 + s)
 */
export function alpha(pot, bet) {
  return bet / (pot + bet);
}

/**
 * Minimum defence frequency: 1 − α = P / (P + B).
 * Applies to the hands that beat a bluff (MoP p.119), not the whole range, and is a guide
 * rather than a rule before the river (Acevedo p.603).
 */
export function mdf(pot, bet) {
  return pot / (pot + bet);
}

/**
 * Share of a polarised betting range that should be bluffs: B / (P + 2B) = s / (1 + 2s).
 * (Equal to the caller's required equity: the bluff-catcher is made indifferent.)
 * NB: not B / (P + B) — that credits the caller with P instead of P + B.
 */
export function bluffShare(pot, bet) {
  return bet / (pot + 2 * bet);
}

/** Bluffs per value bet: α = s / (1 + s). Pot-size bet → 1 bluff per 2 value bets. */
export function bluffsPerValue(pot, bet) {
  return bet / (pot + bet);
}

/**
 * Geometric bet fraction: the same pot fraction every street that gets all-in by the river.
 *   s = ((1 + 2·S/P)^(1/N) − 1) / 2
 */
export function geometricFraction(pot, stack, streets) {
  return (Math.pow(1 + (2 * stack) / pot, 1 / streets) - 1) / 2;
}

/** Pot odds as a ratio "X : 1" (what the pot pays : what you pay). */
export function potOddsRatio(potWithBet, toCall) {
  return potWithBet / toCall;
}

/** Exact chance to hit with `outs` over one or two cards (the rule of 2/4 approximates this). */
export function hitChance(outs, cardsToCome, unseen = 47) {
  if (cardsToCome === 1) return outs / unseen;
  return 1 - ((unseen - outs) * (unseen - 1 - outs)) / (unseen * (unseen - 1));
}

export const pct = (x, digits = 0) => `${(100 * x).toFixed(digits)}%`;

/**
 * A fold probability per combo, adjusted so he defends at least the minimum defence frequency:
 * when his weighted fold rate is above α (a pure bluff's break-even), his strongest folding combos
 * (the lowest `heroEq`) call instead until it is α. For an overbet shove of many pots, where the
 * bot models fold too much to any overbet and would make a 9-high jam look profitable.
 * `pf`, `w`, `heroEq`: per combo (arrays or functions of i for pf/heroEq). Returns a new array.
 */
export function defendAtMdf(pf, w, heroEq, a) {
  const n = w.length;
  const f = Float64Array.from({ length: n }, (_, i) => (typeof pf === 'function' ? pf(i) : pf[i]));
  let W = 0, F = 0;
  for (let i = 0; i < n; i++) if (w[i] > 0) { W += w[i]; F += w[i] * f[i]; }
  if (!(W > 0) || F / W <= a + 1e-12) return f;
  const eqOf = (i) => (typeof heroEq === 'function' ? heroEq(i) : heroEq[i]);
  const order = [];
  for (let i = 0; i < n; i++) if (w[i] > 0 && f[i] > 0) order.push(i);
  order.sort((x, y) => eqOf(x) - eqOf(y));
  let excess = F - a * W; // weighted fold mass to turn into calls
  for (const i of order) {
    if (excess <= 1e-12) break;
    const take = Math.min(f[i], excess / w[i]);
    f[i] -= take;
    excess -= take * w[i];
  }
  return f;
}
