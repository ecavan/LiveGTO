import { describe, it, expect } from 'vitest';
import { bucketOf, composition, plan, boardDangers, bucketsOn, boardKind, isWet, boardLine, BUCKET_KEYS } from '../src/engine/buckets.js';
import { planFor, planOn } from '../src/engine/plans.js';
import { ids } from '../src/engine/hu/hand.js';
import { N } from '../src/engine/hu/equity.js';

const c = (s) => ids(s.match(/../g));

describe('hand buckets', () => {
  it('six buckets: big hands split by the board, pairs, draws, air', () => {
    expect(BUCKET_KEYS).toEqual(['nuts', 'value', 'catcher', 'draw', 'eqair', 'air']);
    expect(bucketOf(c('9h9s'), c('9dKc2s'))).toBe('nuts'); // set, dry board
    expect(bucketOf(c('9s9c'), c('9hKh2h'))).toBe('value'); // set, three hearts
    expect(bucketOf(c('AhQh'), c('9hKh2h'))).toBe('nuts'); // nut flush
    expect(bucketOf(c('KdQc'), c('KsQh5d'))).toBe('nuts'); // top two, rainbow, no straight
    expect(bucketOf(c('KdQc'), c('KsQhJd'))).toBe('value'); // top two, straight possible
    expect(bucketOf(c('AhAd'), c('9dTc2s'))).toBe('value'); // overpair
    expect(bucketOf(c('9c8c'), c('9dKc2s'))).toBe('catcher'); // middle pair
    expect(bucketOf(c('AhKh'), c('9h5h2s'))).toBe('draw'); // flush draw
    expect(bucketOf(c('8c7d'), c('9hTs2d'))).toBe('draw'); // open-ender
    expect(bucketOf(c('9h8h'), c('9dKh2h'))).toBe('draw'); // middle pair and a flush draw
    expect(bucketOf(c('9h8h'), c('9dKh2h5c3s'))).toBe('catcher'); // the river: just a pair
    expect(bucketOf(c('AcKd'), c('9h5h2s'))).toBe('eqair'); // two overcards
    expect(bucketOf(c('7h6h'), c('AsKd2c'))).toBe('air'); // nothing to improve to
    expect(bucketOf(c('JsTs'), c('As7h2d'))).toBe('eqair'); // backdoor flush and straight draws
    expect(bucketOf(c('Qs9s'), c('Jh8d2c'))).toBe('eqair'); // gutshot
    expect(bucketOf(c('AcKd'), c('9h5h2sJcQd'))).toBe('air'); // on the river air is just air
    expect(boardDangers(c('9hKh2h'))).toContain('flush possible');
    expect(boardDangers(c('As2d3c'))).toContain('straight possible'); // the wheel
    expect(boardDangers(c('Ks8d2c'))).toEqual([]);
  });
  it('board kinds, read from the board as it is now', () => {
    expect(boardKind(c('Ks7h2d'))).toBe('dry');
    expect(boardKind(c('AhKd7s'))).toBe('dry'); // A-K only makes gutshots
    expect(boardKind(c('As8d3c'))).toBe('dry');
    expect(boardKind(c('JhTh8c'))).toBe('wet');
    expect(boardKind(c('9s8d4c'))).toBe('wet'); // connected
    // two of a suit is still wet; inside wet, connected ranks (straight draws) are the wetter kind
    expect(boardKind(c('Ks7h2h'))).toBe('twotone'); // two-tone, ranks apart
    expect(boardKind(c('Ac9c5d'))).toBe('twotone'); // A-5 is only a gutshot window
    expect(boardKind(c('Jh8h6c'))).toBe('wet'); // two-tone and connected
    expect(boardKind(c('Js9s4d'))).toBe('wet'); // J-9: an open-ender is easy
    expect(isWet(boardKind(c('Ks7h2h'))) && isWet(boardKind(c('JhTh8c'))) && !isWet(boardKind(c('Ks7h2d')))).toBe(true);
    expect(boardKind(c('9c9d4s'))).toBe('paired');
    expect(boardKind(c('8c7c2c'))).toBe('monotone');
    // read from the board as it is now (QA Dec 14 recheck: a 2-9-6-8 turn was called dry)
    expect(boardKind(c('2s9d6c'))).toBe('dry');
    expect(boardKind(c('2s9d6s8c'))).toBe('wet'); // 9-8-6: straight draws, and a flush draw
    expect(boardKind(c('Ks7h2dKc'))).toBe('paired'); // the turn pairs the board
    expect(boardKind(c('Ks7h2dTh'))).toBe('twotone'); // a flush draw arrives, ranks still apart
    expect(boardKind(c('Ks7h2d4h'))).toBe('twotone'); // 4-2 only makes wheel draws: not connected
    // QA Dec 14 deeper pass: J-3-2 rainbow is dry; a third low card still connects it
    expect(boardKind(c('Jc3d2s'))).toBe('dry');
    expect(boardKind(c('5c3d2s'))).toBe('wet');
    expect(boardKind(c('Ks6d4h'))).toBe('wet'); // 6-4: open-enders with 75, 53
    expect(boardKind(c('Ks7h2d4h3c'))).toBe('wet'); // 4-3-2: a straight is possible
    expect(boardKind(c('Ks7h2dJhQd'))).toBe('wet'); // K-Q-J: a straight is possible
    expect(boardKind(c('As8h3d8c'))).toBe('paired');
    expect(boardKind(c('Kc8h3dTh4s'))).toBe('dry'); // two hearts on the river is no draw, nothing connects
    expect(boardKind(c('Ks7h2h9h'))).toBe('monotone'); // three hearts: a flush is possible
  });
  it('two-tone boards have plans of their own from the library, not the connected wet board\'s', async () => {
    const PLANS = (await import('../src/engine/plans.json')).default;
    expect(Object.keys(PLANS.levels.gto.twotone.bet)).toEqual(expect.arrayContaining(BUCKET_KEYS));
    // the solver plays them differently: on the flop the nuts raise a bet more often on a two-tone
    // board (one draw to charge) than on a connected one
    const raise = (kind) => planFor('gto', kind, 'facing', 'nuts', 'flop').dist.raise;
    expect(raise('twotone')).toBeGreaterThan(raise('wet') + 0.05);
  });
  it('plans: one play per bucket, board kind and decision, at both levels', () => {
    for (const lv of ['gto', 'station', 'nit', 'maniac', 'whale']) {
      for (const kind of ['dry', 'twotone', 'wet', 'paired', 'monotone']) {
        for (const dec of ['bet', 'facing']) {
          for (const k of BUCKET_KEYS) {
            const p = planFor(lv, kind, dec, k);
            expect(p, `${lv} ${kind} ${dec} ${k}`).toBeTruthy();
            expect(dec === 'bet' ? ['check', 'bet small', 'bet big'] : ['fold', 'call', 'raise']).toContain(p.act);
          }
        }
      }
    }
    // the baseline: build the pot with the nuts, give up plain air
    expect(planFor('gto', 'dry', 'bet', 'nuts').act).not.toBe('check');
    expect(planFor('gto', 'dry', 'bet', 'air').act).toBe('check');
    expect(planFor('gto', 'dry', 'facing', 'air').act).toBe('fold');
    const p = planOn(c('Ks7h2d'), 'value', false, 'nit');
    expect(p.kind).toBe('dry');
    expect(p.base).toBeTruthy();
    expect(p.exploit).toBeTruthy();
  });
  it('composition and plan add up', () => {
    const board = c('9hKh2h');
    const w = new Float64Array(N).fill(1);
    const rows = composition(w, board, 0);
    expect(rows.reduce((a, r) => a + r.share, 0)).toBeCloseTo(1, 6);
    const b = bucketsOn(board);
    const best = new Int8Array(N).map((_, i) => (b[i] < 0 ? -1 : b[i] <= BUCKET_KEYS.indexOf('value') ? 1 : 0));
    const p = plan(w, board, best, 2);
    expect(p.find(r => r.key === 'nuts').best).toBe(1);
    expect(p.find(r => r.key === 'air').best).toBe(0);
    for (const r of p) expect(r.mix.reduce((a, x) => a + x, 0)).toBeCloseTo(1, 6);
  });

  it('the board line never calls a board with open-ender draws draw-free', () => {
    // J-T-6 rainbow: no tag (no flush draw, no three to a straight), but Q9 and 98 are open-enders
    expect(boardLine(c('JsTc6d'))).not.toMatch(/draws/);
    expect(boardLine(c('Ks7h2d'))).toBe('unpaired, no flush or straight possible');
  });
});
