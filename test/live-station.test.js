import { describe, it, expect } from 'vitest';
import { applyProfile, BOT_TYPES } from '../src/engine/hu/bots.js';
import { AGENTS, AGENT_IDS } from '../src/engine/hu/agents.js';
import { planVillain } from '../src/engine/hu/coach.js';
import PROFILES from '../src/engine/hu/profiles.json';

// a baseline mix facing a half-pot bet, the same for both profiles
const base = { fold: 0.4, call: 0.5, raise: 0.1 };
const facing = (profile, street, cls) => applyProfile(profile, base, { street, facing: true, fraction: 0.5, cls, handType: null, role: 'vs_bet' });

describe('Live Station beside the fitted Station', () => {
  it('folds less than the fitted Station on every street, the river most of all, and raises less', () => {
    for (const street of ['flop', 'turn', 'river']) {
      for (const cls of ['medium', 'weak', 'air']) {
        const live = facing('livestation', street, cls), fit = facing('station', street, cls);
        expect(live.fold, `${street} ${cls}`).toBeLessThan(fit.fold);
        // raises: as a share of the hands that continue (the fitted one folds more of everything)
        expect(live.raise / (1 - live.fold), `${street} ${cls}`).toBeLessThan(fit.raise / (1 - fit.fold));
      }
    }
    expect(facing('station', 'river', 'air').fold - facing('livestation', 'river', 'air').fold).toBeGreaterThan(0.2);
  });
  it('the fitted Station is unchanged', () => {
    expect(BOT_TYPES.station.profile).toBe('station');
    expect(PROFILES.station.name).toBe('Station');
    expect(PROFILES.station.rules.find(r => r.streets?.[0] === 'river' && r.role?.includes('vs_bet') && r.scale?.fold)?.scale.fold).toBe(2.008);
  });
  it('is a Play and Watch opponent, graded at Level 2 against plans of its own', () => {
    expect(AGENT_IDS).toContain('livestation');
    expect(AGENTS.livestation.name).toBe('Live Station');
    expect(planVillain({ id: 'livestation', kind: 'profile' })).toBe('livestation'); // its own solves (solver/library/extra)
    expect(planVillain({ id: 'station', kind: 'profile' })).toBe('station');
  });
});

describe('Station advice matches his plans (QA Dec 14 recheck #2)', () => {
  it('"bet your value big and raise his bets" is what the Station plans do on the flop; "thin" is only the Live Station\'s', async () => {
    const { planFor } = await import('../src/engine/plans.js');
    for (const kind of ['dry', 'wet']) {
      expect(planFor('station', kind, 'bet', 'value', 'flop').act).toBe('bet big');
      expect(planFor('station', kind, 'facing', 'value', 'flop').dist.raise).toBeGreaterThanOrEqual(0.45); // the baseline raises about 1 in 5
    }
    expect(AGENTS.station.blurb).toMatch(/bet your value big/);
    expect(AGENTS.station.blurb).not.toMatch(/thin/);
    expect(AGENTS.livestation.blurb).toMatch(/stop bluffing/);
  });
});

describe('Live Station has plans of its own that bluff less (QA Dec 14 deeper pass #1)', () => {
  it('air bets and raises no more than the baseline, and checks more after the flop; value bets big later', async () => {
    const PLANS = (await import('../src/engine/plans.json')).default;
    const agg = (d, dec) => (dec === 'bet' ? (d['bet small'] || 0) + (d['bet big'] || 0) : (d.raise || 0));
    let n = 0;
    for (const st of ['flop', 'later']) for (const kind of ['dry', 'twotone', 'wet', 'paired', 'monotone']) for (const dec of ['bet', 'facing']) {
      const ls = PLANS.streets.livestation[st]?.[kind]?.[dec]?.air, g = PLANS.streets.gto[st]?.[kind]?.[dec]?.air;
      if (!ls || !g) continue;
      n++;
      expect(agg(ls.dist, dec)).toBeLessThanOrEqual(agg(g.dist, dec) + 0.02);
    }
    expect(n).toBeGreaterThan(15);
    for (const kind of ['dry', 'wet']) {
      expect(PLANS.streets.livestation.later[kind].bet.air.act).toBe('check');
      expect(PLANS.streets.livestation.later[kind].bet.value.act).toBe('bet big');
    }
    expect(PLANS.streets.livestation.flop.dry.bet.air.act).toBe('check'); // the baseline c-bets it
  });
});

describe('Maniac advice matches his plans and his numbers (QA Dec 14 deeper pass #9)', () => {
  it('folds bluff-catchers to his later bets more than the baseline; the card says so, not "call him down"', async () => {
    const PLANS = (await import('../src/engine/plans.json')).default;
    const fold = (lv) => PLANS.streets[lv].later.dry.facing.catcher.dist.fold || 0;
    expect(fold('maniac')).toBeGreaterThan(fold('gto'));
    expect(AGENTS.maniac.blurb).not.toMatch(/call him down/i);
    expect(AGENTS.maniac.blurb).toMatch(/fold bare bluff-catchers/);
  });
});
