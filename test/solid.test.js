// Postflop grading is the solver's plan for the hero's bucket, not the best response to a bot:
// the two hands from a real session that the old coach got backwards.
import { describe, it, expect } from 'vitest';
import { newHand, act, menu, BTN, BB } from '../src/engine/hu/game.js';
import { ids } from '../src/engine/hu/hand.js';
import { coach } from '../src/engine/hu/coach.js';
import { createAgent } from '../src/engine/hu/agents.js';
import { actCategory, gradeWithPlan, solidPlan, CHART_MIN } from '../src/engine/solid.js';

const pick = (s, type, to = null) => { const o = menu(s).find(m => m.type === type && (to == null || Math.abs(m.to - to) < 0.02)); if (!o) throw new Error(`no ${type} ${to}`); return act(s, o); };

/** BTN opens 3, BB calls; then the flop. Hero = BB. */
function bbCallsOpen(heroCards, villainCards, board) {
  let s = newHand({ holes: [ids(villainCards), ids(heroCards)], board: ids(board) });
  s = pick(s, 'raise', 3);
  s = pick(s, 'call');
  return s;
}

describe('solid grading', () => {
  it('categorises the menu: 33% is a small bet, 75% a big one, an all-in facing a bet is a raise', () => {
    const s = bbCallsOpen(['Kd', 'Jd'], ['Ks', '4d'], ['3h', '9d', '2c', 'Qd', '3s']);
    const ctx = { myBet: 0, pot: 5.5, facing: false };
    const cats = menu(s).map(o => actCategory(o, ctx));
    expect(cats).toEqual(['check', 'bet small', 'bet big', 'bet big']);
    const s2 = act(s, menu(s)[2]); // BB bets 75%
    const ctx2 = { myBet: 0, pot: 9.6, facing: true };
    expect(menu(s2).map(o => actCategory(o, ctx2))).toEqual(['fold', 'call', 'raise', 'raise']);
  });

  it('K♦J♦ in the big blind on 3♥9♦2♣: checking to the raiser is on the plan, a donk bet with air is not', () => {
    const s = bbCallsOpen(['Kd', 'Jd'], ['Ks', '4d'], ['3h', '9d', '2c', 'Qd', '3s']);
    expect(s.toAct).toBe(BB);
    const k = coach(s, BB, createAgent('reg'), { level: 1 });
    expect(k.solid).toBeTruthy();
    expect(k.solid.bucket).toBe('eqair');
    expect(k.solid.source).toBe('donk'); // first to act against the raiser: the library has no such spot, the rule applies
    expect(k.options[k.best].type).toBe('check');
    expect(k.losses[k.best]).toBe(0);
    const big = k.options.findIndex(o => o.type === 'bet' && /75%/.test(o.label));
    expect(k.fine).not.toContain(big);
    expect(k.losses[big]).toBeGreaterThanOrEqual(0.25);
  });

  it('king-high on the river facing a bet: fold is the play, shoving is a mistake whatever the model says', () => {
    let s = bbCallsOpen(['Kd', 'Jd'], ['Ks', '4d'], ['3h', '9d', '2c', 'Qd', '3s']);
    // check-call, check-call, check, bet
    s = pick(s, 'check'); s = act(s, menu(s).find(o => o.type === 'bet' && /75%/.test(o.label))); s = pick(s, 'call');
    s = pick(s, 'check'); s = act(s, menu(s).find(o => o.type === 'bet' && /75%/.test(o.label))); s = pick(s, 'call');
    s = pick(s, 'check'); s = act(s, menu(s).find(o => o.type === 'bet' && /75%/.test(o.label)));
    expect(s.street).toBe(3);
    expect(s.toAct).toBe(BB);
    const k = coach(s, BB, createAgent('reg'), { level: 1 });
    expect(k.solid.bucket).toBe('air');
    expect(k.solid.role).toBe('vs_cbet');
    expect(k.options[k.best].type).toBe('fold');
    const shove = k.options.findIndex(o => o.type === 'allin');
    expect(k.fine).not.toContain(shove);
    expect(k.losses[shove]).toBeGreaterThan(0);
    // the model may still like the shove: that is what the EV bars show, not what is graded
    expect(k.solid.modelBest).toBeDefined();
  });

  it('Level 2 exploits a villain type the solver knows; a Reg, a Shark or a Pro get the GTO plan', () => {
    // hero on the button, checked to after his own raise: the aggressor's spot the library solves
    let s = newHand({ holes: [ids(['Kd', 'Jd']), ids(['Ks', '4d'])], board: ids(['3h', '9d', '2c', 'Qd', '3s']) });
    s = pick(s, 'raise', 3); s = pick(s, 'call'); s = pick(s, 'check');
    expect(s.toAct).toBe(BTN);
    const st = coach(s, BTN, createAgent('station'), { level: 2 }).solid;
    expect(st.source).toBe('station');
    expect(st.role).toBe('aggr');
    expect(coach(s, BTN, createAgent('nit'), { level: 2 }).solid.source).toBe('nit');
    expect(coach(s, BTN, createAgent('reg'), { level: 2 }).solid.source).toBe('gto');
    expect(coach(s, BTN, createAgent('pro'), { level: 2 }).solid.source).toBe('gto');
    expect(coach(s, BTN, createAgent('station'), { level: 1 }).solid.source).toBe('gto');
  });

  it('on the plan = any play the solver takes at least a quarter of the time; plays it mixes in are fine too', () => {
    // (call and fold 0.8bb apart in a 10bb pot: under the price bar, so the plan's shares decide)
    const options = [{ type: 'fold', ev: 0 }, { type: 'call', to: 5, ev: 0.8 }, { type: 'raise', to: 15, ev: -2.5 }];
    const g = gradeWithPlan(options, { dist: { fold: 0.5, call: 0.35, raise: 0.15 } }, { myBet: 0, pot: 10, facing: true, nominal: 0.5 });
    expect(g.chart).toEqual(['fold', 'call']);
    expect(g.best).toBe(0); // a split between two cheap lines: the more common one
    expect(g.split).toBe(true);
    expect(g.fine).toEqual([0, 1, 2]); // 15%: the solver uses it, so no penalty whatever the model says
    expect(g.because).toEqual(['plan', 'plan', 'mix']);
    expect(g.losses).toEqual([0, 0, 0]);
    // a play the solver hardly ever makes, and the model rates below the plan: costs the model's loss, at least the nominal
    const g2 = gradeWithPlan(options, { dist: { fold: 0.9, call: 0.08, raise: 0.02 } }, { myBet: 0, pot: 10, facing: true, nominal: 0.5 });
    expect(g2.because[2]).toBe(null);
    expect(g2.losses[2]).toBe(2.5);
    expect(CHART_MIN).toBe(0.25);
  });

  it('a play the model rates at least as high as the plan is never a mistake (QA Dec 14 #1)', () => {
    // BB 9-high, flop checked through, turn: plan checks, a 75% probe wins (he folds 56%, needs 43%)
    const options = [{ type: 'check', ev: 0.4 }, { type: 'bet', to: 3, ev: 0.35 }, { type: 'bet', to: 6, ev: 0.9 }];
    const g = gradeWithPlan(options, { dist: { check: 0.95, 'bet big': 0.05 } }, { myBet: 0, pot: 8, facing: false, nominal: 0.4 });
    expect(g.best).toBe(0); // the plan stays the advice
    expect(g.because).toEqual(['plan', 'ev', 'ev']); // the small bet ties within EV_TIE; the big one is worth more
    expect(g.losses).toEqual([0, 0, 0]);
    // the same bet worth clearly less than the check still costs
    const worse = [{ type: 'check', ev: 0.4 }, { type: 'bet', to: 6, ev: -0.6 }];
    expect(gradeWithPlan(worse, { dist: { check: 0.95, 'bet big': 0.05 } }, { myBet: 0, pot: 8, facing: false, nominal: 0.4 }).losses[1]).toBe(1);
  });

  it('a giant shove the model likes is not fine just because the model likes it', () => {
    const options = [{ type: 'check', ev: 0.4 }, { type: 'allin', to: 90, ev: 3 }];
    const g = gradeWithPlan(options, { dist: { check: 1 } }, { myBet: 0, pot: 8, facing: false, nominal: 0.4, natural: (i) => i !== 1 });
    expect(g.because[1]).toBe(null);
    // nor a raise (the model never lets him re-raise), nor a lead into the raiser
    const raise = [{ type: 'fold', ev: 0 }, { type: 'raise', to: 20, ev: 2 }];
    expect(gradeWithPlan(raise, { dist: { fold: 1 } }, { myBet: 0, pot: 8, facing: true, nominal: 0.4 }).because[1]).toBe(null);
    const donk = [{ type: 'check', ev: 0.4 }, { type: 'bet', to: 6, ev: 2 }];
    expect(gradeWithPlan(donk, { role: 'donk', dist: { check: 1 } }, { myBet: 0, pot: 8, facing: false, nominal: 0.4 }).because[1]).toBe(null);
  });

  it('a split resolves to the cheap line unless the aggressive one is worth clearly more', () => {
    const ctx = { myBet: 0, pot: 10, facing: true, nominal: 0.5 };
    const close = [{ type: 'fold', ev: 0 }, { type: 'call', to: 5, ev: 0.3 }, { type: 'raise', to: 15, ev: 0.9 }];
    // fold 55%, raise 45%, EVs 1bb apart: fold, raising is fine
    const g = gradeWithPlan(close, { dist: { fold: 0.55, raise: 0.45 } }, ctx);
    expect(g.best).toBe(0);
    expect(g.rule).toBe('cheap');
    expect(g.fine).toEqual([0, 1, 2]); // the call is off the plan but worth more than the fold by the model
    expect(g.because[1]).toBe('ev');
    // raising worth 3bb more is still not clearly more (5bb or a fifth of the pot): fold
    const near = [{ type: 'fold', ev: 0 }, { type: 'call', to: 5, ev: 0.3 }, { type: 'raise', to: 15, ev: 3 }];
    expect(gradeWithPlan(near, { dist: { fold: 0.55, raise: 0.45 } }, ctx).best).toBe(0);
    // worth 6bb more: raise is the play, fold stays fine
    const clear = [{ type: 'fold', ev: 0 }, { type: 'call', to: 5, ev: 0.3 }, { type: 'raise', to: 15, ev: 6 }];
    const g2 = gradeWithPlan(clear, { dist: { fold: 0.55, raise: 0.45 } }, ctx);
    expect(g2.best).toBe(2);
    expect(g2.rule).toBe('ev');
    expect(g2.fine).toEqual([0, 2]);
    // a clear majority is the play whatever the model says
    const g3 = gradeWithPlan(clear, { dist: { fold: 0.7, raise: 0.3 } }, ctx);
    expect(g3.best).toBe(0);
    expect(g3.split).toBe(false);
  });

  it('multiway: bluffs are off the plan, bluff-catchers fold to a big bet', () => {
    const board = ids(['3h', '9d', '2c']);
    const air = solidPlan({ board, hole: ids(['Kd', 'Jd']), facing: false, level: 1, opponents: 3 });
    expect(air.source).toBe('multiway');
    expect(Object.keys(air.dist)).toContain('check');
    const catcher = solidPlan({ board, hole: ids(['9s', '7s']), facing: true, level: 2, villain: 'station', opponents: 2 });
    expect(catcher.source).toBe('multiway');
    expect(catcher.dist.fold).toBeGreaterThan(0);
  });
});

describe('call or fold is a question of price', () => {
  const ctx = { myBet: 0, pot: 20, facing: true, nominal: 0.5 };
  it('a clear gap takes the worse one off the plan, at the model\'s cost', () => {
    // a bluff-catcher facing a river bet with no equity: the plan calls half the time, the price says fold
    const options = [{ type: 'fold', ev: 0 }, { type: 'call', to: 9, ev: -9 }];
    const g = gradeWithPlan(options, { dist: { call: 0.5, fold: 0.5 } }, ctx);
    expect(g.best).toBe(0);
    expect(g.fine).toEqual([0]);
    expect(g.losses[1]).toBe(9);
    expect(g.rule).toBe('price');
    // and the other way: a call worth 8bb more than folding is the play, folding costs 8
    const g2 = gradeWithPlan([{ type: 'fold', ev: 0 }, { type: 'call', to: 9, ev: 8 }], { dist: { fold: 0.6, call: 0.4 } }, ctx);
    expect(g2.best).toBe(1);
    expect(g2.losses[0]).toBe(8);
  });
  it('a close one stays a split: both fine, the plan\'s first play', () => {
    const g = gradeWithPlan([{ type: 'fold', ev: 0 }, { type: 'call', to: 9, ev: -2 }], { dist: { call: 0.5, fold: 0.5 } }, ctx);
    expect(g.fine).toEqual([0, 1]);
    expect(g.rule).not.toBe('price');
  });
});

describe('the plan follows the line (QA Dec 14 #3)', () => {
  it('BB first to act on the turn after the button checked back the flop: the probe plan, not the generic one', () => {
    // QA hand: BB 9♣3♦ on K♣5♣2♦, flop checked through, turn 7♠
    let s = bbCallsOpen(['9c', '3d'], ['Qh', 'Jh'], ['Kc', '5c', '2d', '7s', '4h']);
    s = pick(s, 'check'); s = pick(s, 'check');
    expect(s.street).toBe(2);
    expect(s.toAct).toBe(BB);
    const k = coach(s, BB, createAgent('reg'), { level: 1 });
    expect(k.solid.role).toBe('probe');
    expect(k.solid.text).toMatch(/first to act after he checked back/);
    // the button, checked to on the turn after the same checked flop, is still 'free'
    const s2 = pick(s, 'check');
    expect(coach(s2, BTN, createAgent('reg'), { level: 1 }).solid.role).toBe('free');
  });
  it('a probe cell the library lacks falls back to the checked-street plan', () => {
    const board = ids(['Kc', '5c', '2d', '7s']);
    expect(solidPlan({ board, bucket: 'air', facing: false, role: 'probe' })).not.toBe(null);
  });
});
