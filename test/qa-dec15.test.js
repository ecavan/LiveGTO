// QA follow-ups (Dec 15): overbet shoves priced with a minimum defence, and the rest of the open items.
import { describe, it, expect } from 'vitest';
import { defendAtMdf } from '../src/engine/potmath.js';
import { newHand, act, menu, BB } from '../src/engine/hu/game.js';
import { ids } from '../src/engine/hu/hand.js';
import { coach } from '../src/engine/hu/coach.js';
import { createAgent } from '../src/engine/hu/agents.js';

const pick = (s, type, to = null) => { const o = menu(s).find(m => m.type === type && (to == null || Math.abs(m.to - to) < 0.02)); if (!o) throw new Error(`no ${type} ${to}`); return act(s, o); };

describe('defendAtMdf', () => {
  it('caps his fold rate at alpha by turning his strongest folders into callers', () => {
    const w = [1, 1, 1, 1];
    const pf = [1, 1, 1, 0]; // folds 75%
    const heroEq = [0.9, 0.1, 0.5, 0.2]; // combo 1 is his strongest folder
    const f = defendAtMdf(pf, w, heroEq, 0.5);
    expect(Array.from(f)).toEqual([1, 0, 1, 0]);
    expect(Array.from(defendAtMdf(pf, w, heroEq, 0.8))).toEqual(pf); // already defends enough
  });
});

describe('an overbet shove is priced on every street (QA Dec 14 #7)', () => {
  it('9-high jamming many pots into a turn pot costs real money, not the floor', () => {
    let s = newHand({ holes: [ids(['Qh', 'Jh']), ids(['9c', '3d'])], board: ids(['Kc', '5c', '2d', '7s', '4h']) });
    s = pick(s, 'raise', 3); s = pick(s, 'call');
    s = pick(s, 'check'); s = pick(s, 'check');
    expect(s.toAct).toBe(BB);
    const k = coach(s, BB, createAgent('reg'), { level: 1 });
    const shove = k.options.findIndex(o => o.type === 'allin');
    expect(k.options[shove].info.mdf).toBe(true);
    expect(k.options[shove].info.fold).toBeLessThanOrEqual(k.options[shove].info.breakEven + 1e-6);
    expect(k.losses[shove]).toBeGreaterThan(5); // a 97bb bluff into 5.5bb: he calls often enough to make it a big loss
  });
});

describe('bet sizes (QA Dec 12 #11, Dec 14 smaller issues)', () => {
  it('every bet and raise on both menus is a whole half blind, through random hands', async () => {
    const hu = await import('../src/engine/hu/game.js');
    const ring = await import('../src/engine/ring/game.js');
    const rand = hu.rng(3);
    const offGrid = (g, s) => g.menu(s).filter(o => ['bet', 'raise'].includes(o.type) && Math.abs(o.to * 2 - Math.round(o.to * 2)) > 1e-9 && o.to > g.legal(s).minTo + 1e-9);
    for (let h = 0; h < 300; h++) {
      let s = hu.newHand({ rand });
      while (!s.done) { expect(offGrid(hu, s)).toEqual([]); const m = hu.menu(s); s = hu.act(s, m[Math.floor(rand() * m.length)]); }
      let t = ring.newHand({ n: 6, btn: h % 6, rand });
      for (let g = 0; g < 60 && !t.done; g++) { expect(offGrid(ring, t)).toEqual([]); const m = ring.menu(t); if (!m.length) break; t = ring.act(t, m[Math.floor(rand() * m.length)]); }
    }
  });
  it('the live table offers a 3bb open and the live-sized 5bb (the size the bots use)', async () => {
    const ring = await import('../src/engine/ring/game.js');
    const s = ring.newHand({ n: 6, btn: 3, rand: ring.rng(1) });
    expect(ring.menu(s).filter(o => o.type === 'raise').map(o => o.to)).toEqual([3, 5]);
  });
});

describe('puzzle history, street by street (QA Dec 12 #2)', () => {
  it('the flop action sits on the Flop row and the turn card starts the Turn row', async () => {
    const { streetRows } = await import('../src/engine/puzzles.js');
    const rows = streetRows(['BB check', 'BTN bet 1.8bb (33%)', 'BB call', '2d'], ['BB check'], 'turn');
    expect(rows).toEqual([
      { name: 'Flop', card: null, acts: ['BB check', 'BTN bet 1.8bb (33%)', 'BB call'] },
      { name: 'Turn', card: '2d', acts: ['BB check'] },
    ]);
    expect(streetRows([], ['BTN bet 3bb'], 'flop')).toEqual([{ name: 'Flop', card: null, acts: ['BTN bet 3bb'] }]);
    const river = streetRows(['BB check', 'BTN check', '2d', 'BB bet 2bb', 'BTN call', 'Ks'], [], 'river');
    expect(river.map(r => r.name)).toEqual(['Flop', 'Turn', 'River']);
    expect(river[2]).toEqual({ name: 'River', card: 'Ks', acts: [] });
  });
});

describe('puzzle grade measures from the answer (browser QA)', () => {
  it('the answer is best at no cost even when another play has a hair more EV; costs are from the answer', async () => {
    const { grade } = await import('../src/engine/puzzles.js');
    const puzzle = { answer: 1, ev: [-2, -0.13, 0], fine: [] }; // the solver's main play is 0.13 below the top EV
    const record = { pot: 10 };
    expect(grade(puzzle, record, 1)).toMatchObject({ verdict: 'best', loss_bb: 0 });
    expect(grade(puzzle, record, 2).verdict).toBe('best'); // earns at least as much
    expect(grade(puzzle, record, 0).loss_bb).toBeCloseTo(1.87, 6);
  });
});

describe('EV bars agree with the verdict (browser QA)', () => {
  it('a play inside the fine tolerance reads "fine", not a cost', async () => {
    const { evBars } = await import('../src/ui/kit.js');
    const html = evBars([{ label: 'Check', ev: 1 }, { label: 'Bet 10bb', ev: 0.53 }, { label: 'All-in', ev: -3 }], { best: 0, fine: [1], chosen: 1 });
    expect(html).not.toContain('−0.47');
    expect(html).toContain('>fine<');
    expect(html).toContain('−4.00');
  });
});

describe('"also fine" bluff line (browser QA)', () => {
  it('does not claim "folds 29%, needs 29%" when the two round the same', async () => {
    const { coachCard } = await import('../src/ui/play/views.js');
    const mk = (fold) => ({
      street: 1, board: [], chosen: 0, best: 1, verdict: 'fine', loss: 0, fine: [0, 1], losses: [0, 0], pot: 3,
      options: [{ type: 'bet', label: 'Bet 1bb (33%)', ev: 0.5, info: { fold, breakEven: 0.2899 } }, { type: 'bet', label: 'Bet 2bb (75%)', ev: 0.5 }],
      solid: { text: 'Air: bet big.', because: ['ev', 'plan'], cats: ['bet_s', 'bet_l'], share: { bet_l: 1 } },
    });
    expect(coachCard(mk(0.2903))).not.toContain('and a pure bluff needs');
    expect(coachCard(mk(0.40))).toContain('He folds 40% and a pure bluff needs 29%');
  });
});

describe('puzzle suits: one remap for the whole record (QA Dec 14 recheck)', () => {
  it('remaps every card string, the board, the hand, the next-card lists and the history, but not ids', async () => {
    const { remapDeep } = await import('../src/engine/texture.js');
    const m = { h: 'd', d: 'h', s: 'c', c: 's' };
    const rec = { id: 'srp/Kh9s4d/x', board: ['Kh', '9s', '4d'], history: { prior: ['check', 'Kh'] }, puzzles: [{ cards: '9h8h', next: { acts: [['bet', '5c5h']] } }], pot: 5.5, actions: ['check', 'bet 33%'] };
    const r = remapDeep(rec, m);
    expect(r.id).toBe(rec.id);
    expect(r.board).toEqual(['Kd', '9c', '4h']);
    expect(r.puzzles[0].cards).toBe('9d8d');
    expect(r.puzzles[0].next.acts[0]).toEqual(['bet', '5s5d']);
    expect(r.history.prior).toEqual(['check', 'Kd']);
    expect(r.actions).toEqual(['check', 'bet 33%']);
    expect(rec.board).toEqual(['Kh', '9s', '4d']); // the cached record is untouched
  });
});

describe('a straight on the board is not "air" (QA Dec 14 recheck #3)', () => {
  const R = '23456789TJQKA', S = 'cdhs';
  const c = (s) => s.match(/../g).map(x => R.indexOf(x[0]) * 4 + S.indexOf(x[1]));
  it('T8 on K-Q-J-T-9 plays the board: a bluff-catcher that splits, and the tag says so', async () => {
    const { bucketOf, bucketWhy } = await import('../src/engine/buckets.js');
    const { boardTags } = await import('../src/engine/texture.js');
    expect(bucketOf(c('Th8h'), c('KsQd9cJhTc'))).toBe('catcher');
    expect(bucketWhy(c('Th8h'), c('KsQd9cJhTc'))).toMatch(/play the board \(a straight\)/);
    expect(bucketOf(c('As2d'), c('KsQd9cJhTc'))).toBe('nuts'); // the ace makes the higher straight
    expect(boardTags(['Ks', 'Qd', '9c', 'Jh', 'Tc'])).toContain('a straight on the board');
    expect(boardTags(['Ks', 'Qd', '9c', 'Jh'])).toContain('4 to a straight');
  });
});

describe('live table bots open to the live size (QA Dec 14 recheck #4)', () => {
  it('a bot raising first in opens to 5bb plus 1bb per limper (short stacks shove)', async () => {
    const { rng } = await import('../src/engine/ring/game.js');
    const { createTable, startHand, heroToAct, coachNow, heroAct, botAct, endHand } = await import('../src/engine/ring/session.js');
    const rand = rng(11);
    const t = createTable({ n: 6, rand, level: 'easy' });
    const opens = [];
    for (let h = 0; h < 120 && opens.length < 25; h++) {
      startHand(t, rand);
      for (let g = 0; g < 100 && !t.s.done; g++) {
        if (heroToAct(t)) { heroAct(t, coachNow(t).options.findIndex(o => o.type === 'fold' || o.type === 'check')); continue; }
        const s = t.s;
        const first = s.street === 0 && !s.log.some(e => e.street === 0 && (e.type === 'raise' || e.type === 'allin'));
        const limpers = s.log.filter(e => e.street === 0 && e.type === 'call').length;
        const seat = s.toAct;
        botAct(t, rand);
        const e = t.s.log[t.s.log.length - 1];
        if (first && e.seat === seat && e.type === 'raise') opens.push([e.to, 5 + limpers]);
      }
      endHand(t);
    }
    expect(opens.length).toBeGreaterThan(10);
    for (const [to, want] of opens) expect(to).toBe(want);
  });
});

describe('a loose preflop open is a mistake, not a blunder (QA Dec 14 deeper pass #5)', () => {
  it('2.3bb lost preflop is a mistake; the same postflop in a small pot, or 5bb preflop, is a blunder', async () => {
    const { isBlunder } = await import('../src/engine/level.js');
    expect(isBlunder(2.31, 1.5, true)).toBe(false);
    expect(isBlunder(2.31, 1.5, false)).toBe(true);
    expect(isBlunder(5, 20, true)).toBe(true);
    const { grade } = await import('../src/engine/history.js');
    expect(grade({ verdict: 'mistake', loss: 2.31, pot: 1.5, street: 0 })).not.toBe('blunder');
  });
});

describe('a fold the price beats is a mistake (QA Dec 14 deeper pass #7)', () => {
  it('31% equity facing 1bb into 4.5bb: calling is the play even where the plan folds the bucket', async () => {
    const { gradeWithPlan } = await import('../src/engine/solid.js');
    // the model: calling wins 0.31 × 6.5 − 1 ≈ 1bb; the plan folds this bucket 80%, calls 20%
    const options = [{ type: 'fold', ev: 0 }, { type: 'call', to: 1, ev: 1.0 }, { type: 'raise', to: 4, ev: 0.2 }];
    const g = gradeWithPlan(options, { source: 'gto', bucket: 'catcher', dist: { fold: 0.8, call: 0.2 } }, { myBet: 0, pot: 5.5, facing: true });
    expect(g.rule).toBe('price');
    expect(options[g.best].type).toBe('call');
    expect(g.fine).not.toContain(0);
    expect(g.losses[0]).toBeCloseTo(1.0, 2);
    // a close price leaves the plan alone
    const close = gradeWithPlan([{ type: 'fold', ev: 0 }, { type: 'call', to: 1, ev: 0.3 }], { source: 'gto', bucket: 'catcher', dist: { fold: 0.8, call: 0.2 } }, { myBet: 0, pot: 5.5, facing: true });
    expect(close.rule).not.toBe('price');
    expect(close.fine).toContain(0);
  });
});

describe('one penalty scale preflop and postflop (#8)', () => {
  it('the least an off-chart or off-plan play costs is the same function of the pot', async () => {
    const { nominalLoss } = await import('../src/engine/solid.js');
    expect(nominalLoss(1.5)).toBe(0.25);
    expect(nominalLoss(20)).toBe(1);
    const src = (await import('node:fs')).readFileSync;
    for (const f of ['src/engine/hu/coach.js', 'src/engine/ring/coach.js']) {
      const s = src(f, 'utf8');
      expect(s).not.toMatch(/nominal: (round2\()?Math\.max/);
      expect((s.match(/nominal: nominalLoss\(P\)/g) || []).length).toBe(2);
    }
  });
});
