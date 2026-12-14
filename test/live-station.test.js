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
  it('is a Play and Watch opponent, graded at Level 2 against the Station\'s plans', () => {
    expect(AGENT_IDS).toContain('livestation');
    expect(AGENTS.livestation.name).toBe('Live Station');
    expect(planVillain({ id: 'livestation', kind: 'profile' })).toBe('station');
    expect(planVillain({ id: 'station', kind: 'profile' })).toBe('station');
  });
});

describe('Station advice matches his plans (QA Dec 14 recheck #2)', () => {
  it('"bet your value big and raise his bets" is what the Station plans do on the flop; "thin" is only the Live Station\'s', async () => {
    const { planFor } = await import('../src/engine/plans.js');
    for (const kind of ['dry', 'wet']) {
      expect(planFor('station', kind, 'bet', 'value', 'flop').act).toBe('bet big');
      expect(planFor('station', kind, 'facing', 'value', 'flop').act).toBe('raise');
    }
    expect(AGENTS.station.blurb).toMatch(/bet your value big/);
    expect(AGENTS.station.blurb).not.toMatch(/thin/);
    expect(AGENTS.livestation.blurb).toMatch(/never bluff/);
  });
});
