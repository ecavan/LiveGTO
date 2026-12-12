/**
 * The QA re-test of 12 December, as regressions: the hands and screens the report named.
 */
import { describe, it, expect } from 'vitest';
import { cardId, handType } from '../src/engine/hu/hand.js';
import { newHand, act, menu, legal, rng } from '../src/engine/ring/game.js';
import { createTable, coachNow, heroAct, HERO, startHand, endHand, botAct, heroToAct } from '../src/engine/ring/session.js';
import { preflopChart } from '../src/engine/ring/coach.js';
import { packDecision, grade } from '../src/engine/history.js';
import { flopTexture, textureLabel } from '../src/engine/texture.js';
import { gaveUpTo } from '../src/engine/hu/bots.js';
import { styleLabel } from '../src/engine/ring/players.js';
import { BUCKET } from '../src/engine/buckets.js';

const ids = (str) => str.split(' ').map(cardId);
const pick = (s, type, to) => { const m = menu(s); const o = m.find(x => x.type === type && (to == null || Math.abs((x.to ?? 0) - to) < 0.6)) || m.find(x => x.type === type); if (!o) throw new Error(`no ${type} in ${m.map(x => x.label)}`); return o; };

/** Hero (seat 0) in the BB; the SB opens to 3, hero calls; everyone else folds. */
function bbVsSb(coachLevel = 1) {
  const t = createTable({ n: 6, level: 'medium', coachLevel, rand: rng(7) });
  startHand(t, rng(3));
  const btn = 4; // seats: 4 BTN, 5 SB, 0 BB
  const holes = [ids('Kh 8s'), ids('2c 7d'), ids('2d 7h'), ids('2h 7c'), ids('3c 8d'), ids('Ad Qc')];
  t.btn = btn;
  t.s = newHand({ n: 6, btn, holes, board: ids('3s 9s 6h Jc 4d') });
  t.decisions = []; t.pending = null;
  // UTG (1), HJ (2), CO (3), BTN (4) fold; SB (5) raises to 3
  for (const seat of [1, 2, 3, 4]) { expect(t.s.toAct).toBe(seat); t.s = act(t.s, pick(t.s, 'fold')); }
  expect(t.s.toAct).toBe(5);
  t.s = act(t.s, { type: 'raise', to: 3 });
  return t;
}

describe('QA 12 Dec: the coach', () => {
  it('BB against a SB open defends K8o (position after the flop)', () => {
    const t = bbVsSb();
    expect(handType(t.s.holes[HERO])).toBe('K8o');
    const c = preflopChart(t.s, HERO);
    expect(c.action).toBe('call');
  });

  it('the flop bettor checks the turn to you: no plan from the checked-street node, and one record for table and Review', () => {
    const t = bbVsSb();
    coachNow(t); heroAct(t, menu(t.s).findIndex(o => o.type === 'call')); // preflop call
    expect(t.s.street).toBe(1);
    t.s = act(t.s, { type: 'bet', to: 4.5 }); // SB c-bets
    coachNow(t); heroAct(t, menu(t.s).findIndex(o => o.type === 'call'));
    expect(t.s.street).toBe(2);
    t.s = act(t.s, { type: 'check' }); // SB gives up
    expect(gaveUpTo(t.s, HERO)).toBe(true);
    const k = coachNow(t);
    expect(k.solid).toBe(null); // graded by the EV model, not by "after a checked street"
    const i = k.options.findIndex(o => o.type === 'bet');
    const d = heroAct(t, i);
    if (process.env.SHOW) console.log('TURN', d.options.map((o, j) => `${o.label} ev ${o.ev} cost ${d.losses[j]}`).join(' | '), '->', d.verdict, d.loss);
    // whatever the verdict, every number shown comes from d.losses, and Review stores the same
    const packed = packDecision(d);
    expect(packed.losses).toEqual(d.losses.map(x => Math.round(x * 100) / 100));
    expect(packed.loss).toBe(d.losses[i]);
    expect(packed.first).toBe(false); // it was checked to you
    // the verdict and the cost agree: a best or fine play costs 0, anything else costs > 0
    expect(d.loss > 0).toBe(!(d.verdict === 'best' || d.verdict === 'fine'));
  });

  it('a plan-graded decision keeps its plan and per-play costs in the stored hand', () => {
    const t = bbVsSb();
    coachNow(t); heroAct(t, menu(t.s).findIndex(o => o.type === 'call'));
    t.s = act(t.s, { type: 'bet', to: 4.5 });
    const k = coachNow(t);
    expect(k.solid).not.toBe(null);
    const d = heroAct(t, menu(t.s).findIndex(o => o.type === 'call'));
    const p = packDecision(d);
    expect(p.solid.share).toBeTruthy();
    expect(p.losses.length).toBe(p.options.length);
    expect(p.losses[p.best]).toBe(0);
  });

  it('one severity table: under 1bb is an inaccuracy on every street', () => {
    expect(grade({ verdict: 'mistake', loss: 0.6, pot: 2.5 })).toBe('inaccuracy');  // preflop
    expect(grade({ verdict: 'mistake', loss: 0.75, pot: 15 })).toBe('inaccuracy'); // turn
    expect(grade({ verdict: 'mistake', loss: 1.2, pot: 15 })).toBe('mistake');
    expect(grade({ verdict: 'blunder', loss: 12, pot: 30 })).toBe('blunder');
  });
});

describe('QA 12 Dec: copy and counts', () => {
  it('the flop line names the top card of this flop', () => {
    expect(textureLabel(flopTexture(['Th', '6d', '5h']))).toBe('10-high · two-tone · semi-connected');
  });
  it('air is described without claiming there is nothing to improve to', () => {
    expect(BUCKET.air.desc).not.toMatch(/nothing to improve/);
  });
  it('a blended opponent has one leading style', () => {
    expect(styleLabel({ mix: { nit: 0.6, maniac: 0.4 } })).toBe('Mostly Nit, part Maniac');
    expect(styleLabel({ mix: { nit: 0.8, maniac: 0.2 } })).toBe('Nit');
  });
  it('every seat counts each hand dealt once', () => {
    const rand = rng(11);
    const t = createTable({ n: 6, level: 'medium', rand });
    for (let h = 0; h < 6; h++) {
      startHand(t, rand);
      let guard = 0;
      while (!t.s.done && guard++ < 200) {
        if (heroToAct(t)) { coachNow(t); const m = menu(t.s); heroAct(t, Math.max(0, m.findIndex(o => o.type === (legal(t.s).facing ? 'fold' : 'check')))); } else botAct(t, rand);
      }
      endHand(t);
      if (t.arrivals.length) return; // a seat changed hands: its count restarts, by design
      for (const p of t.players) if (p) expect(p.hud.hands).toBe(h + 1);
    }
  });
});
