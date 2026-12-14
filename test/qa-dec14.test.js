// QA Dec 14 #4: the live table named a 4-bet with 22 facing a 3-bet the best play.
import { describe, it, expect } from 'vitest';
import { rng, newHand, act } from '../src/engine/ring/game.js';
import { createTable, coachTable } from '../src/engine/ring/session.js';
import { newHeroStats } from '../src/engine/ring/players.js';
import { ringCoach, preflopChart } from '../src/engine/ring/coach.js';
import { ids } from '../src/engine/hu/hand.js';

// six-handed, button seat 3: hero (seat 0) is UTG, the CO (seat 2) 3-bets
function facing3bet(hero, stacks = [100, 100, 100, 100, 100, 100]) {
  const holes = [ids(hero), ids(['Ah', 'Kh']), ids(['As', 'Ks']), ids(['7c', '2h']), ids(['8c', '3h']), ids(['9c', '4h'])];
  let s = newHand({ n: 6, btn: 3, stacks, rand: rng(1), holes });
  for (const [type, to] of [['raise', 3], ['fold'], ['raise', 9], ['fold'], ['fold'], ['fold']]) s = act(s, to ? { type, to } : { type });
  expect(s.toAct).toBe(0);
  return s;
}

describe('facing a 3-bet at the live table (QA Dec 14 #4)', () => {
  it('22 deep is a set-mining call, never a 4-bet', () => {
    const s = facing3bet(['2c', '2d']);
    expect(preflopChart(s, 0).action).toBe('call');
    const t = createTable({ n: 6, rand: rng(5) });
    t.s = s; t.snap = newHeroStats();
    const k = ringCoach(s, 0, coachTable(t), t.snap);
    expect(k.preflop).toBe(true);
    expect(k.options[k.best].type).toBe('call');
    expect(k.options[k.best].type).not.toBe('raise');
  });
  it('22 short is a fold; queens and better 4-bet; ace-king 4-bets', () => {
    expect(preflopChart(facing3bet(['2c', '2d'], [40, 100, 40, 100, 100, 100]), 0).action).toBe('fold');
    expect(preflopChart(facing3bet(['Qc', 'Qd']), 0).action).toBe('raise');
    expect(preflopChart(facing3bet(['Jc', 'Jd']), 0).action).toBe('call');
    expect(preflopChart(facing3bet(['7c', '2d']), 0).action).toBe('fold');
  });
  it('the 4-bet EV counts his 5-bet jams as their own branch, not as calls', () => {
    const s = facing3bet(['2c', '2d']);
    const t = createTable({ n: 6, rand: rng(6) }); // a Station in the CO: he re-raises a lot
    const k = ringCoach(s, 0, coachTable(t), newHeroStats());
    const raise = k.options.find(o => o.type === 'raise');
    const call = k.options.find(o => o.type === 'call');
    expect(raise.info.reraise).toBeGreaterThan(0.1);
    expect(raise.ev).toBeLessThan(call.ev);
  });
});

describe('Watch showcase (QA Dec 14 #9)', () => {
  it('"How the Pro milks a Station": the Pro reads him as a Station from the first hand', async () => {
    const { createMatch } = await import('../src/engine/hu/watch.js');
    const m = createMatch('pro', 'station', { read: true });
    expect(m.agents[0].model.pi.station).toBeGreaterThan(0.8);
    expect(createMatch('pro', 'station').agents[0].model.pi.station).toBeLessThan(0.5);
  });
});
