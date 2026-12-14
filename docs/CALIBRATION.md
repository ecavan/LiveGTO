# Calibration against real hands

LiveGTO's bots, charts and solver, checked against **8.9 million real hands** and the **10,000
hands Pluribus played against pros**. What was wrong, what changed, and how close it is now.

**Short version**

- The preflop charts hold up: on raise-first-in hands they agree with Pluribus 88–93% of the time
  in every seat but the small blind (77%). They are tighter, as they should be for 9-handed live
  games.
- The solver holds up: its GTO answers by hand class sit close to what Pluribus did in the same
  spots.
- The bots did not. Regs, Sharks and Pros limped 20% of the time; every bot donk-bet into the
  preflop raiser about 30% of the time; the fish were far stickier than real fish (our Whale went
  to showdown 65% of the time, real whales 32%); our Station almost never bluffed the river
  (real stations: 15% of their called river bets are air). All of that is now fitted to the data:
  every archetype matches its real players within a few points on 20 stats.
- **2026, not 2009.** The fish keep their real numbers: recreational players still limp and call
  like they did. The regulars have changed most since solvers (wider 3-bets, no limping, lighter
  c-bets), so the **Reg** sits halfway between the 2009 regs and the 2019 pros who played
  Pluribus; the Shark and the Pro are already from 2019. See *A 2026 Reg* below.

## The data

[PHH dataset](https://github.com/uoftcprg/phh-dataset) (MIT), read with `solver/crates/ps-phh`:

| Source | Hands | What it is |
|---|---|---|
| HandHQ, 25NL–100NL | 8,879,414 kept of 10,464,590 | Online cash games, July 2009: PokerStars 4.7M, iPoker 1.6M, Party 1.5M, Absolute 0.56M, Full Tilt 0.45M. Player names are scrambled but stay the same across hands. |
| Pluribus | 10,000 | Pluribus against pros, 6-max, 100bb, every card face up. |

Left out: heads-up hands (1.24M), straddles and dead blinds (0.33M), antes (16k). Only the
summaries are kept; the raw hands are not in the repo.

**Checked:** every decision in 8,787 hands from all five sites, the Pluribus logs and the bot
simulator was replayed in [pokerkit](https://github.com/uoftcprg/pokerkit) (the PHH reference
implementation): the pot and the amount to call agree on every one (`analysis/crosscheck.py`).

**Things to know about these logs**

- They are online 2009, not live 2026. Live $1/$2 players limp more, open bigger and are probably
  stickier. Each archetype is fitted to real players *of that type*; how many of each type sit at
  a table stays LiveGTO's live pool.
- Hole cards are only known at showdown. On a called river bet the bettor's hand is shown
  99.8–100% of the time, so what bettors had is a fair sample. A caller who loses usually mucks
  (his hand is known 2–5% of the time when he loses), so what callers had is **not** a fair sample
  and isn't used as a target.

## Who the players are

Every player with at least 150 hands (49,063 players, 88% of the hands), typed by VPIP and PFR the
way a HUD reader would:

| Type | Rule | Players | Hands |
|---|---|---|---|
| Nit | VPIP < 15 | 11% | 28% |
| Tight-passive (the **Passive**) | VPIP 15–28, PFR < 0.6·VPIP | 21% | 19% |
| Reg (TAG) | VPIP 15–28, PFR ≥ 0.6·VPIP | 15% | 30% |
| LAG | VPIP 28–40, PFR ≥ 0.6·VPIP | 3% | 2% |
| Station | VPIP 28–45, passive, WTSD ≥ 33% | 10% | 4% |
| Loose-passive (not sticky) | VPIP 28–45, passive, WTSD < 33% | 20% | 10% |
| Whale | VPIP ≥ 45, passive | 16% | 6% |
| Maniac | VPIP ≥ 40 and PFR ≥ 0.5·VPIP, or AFq ≥ 50 | 3% | 1% |

A **Station** is the sticky one: loose, passive *and* going to showdown at least a third of the
time he sees a flop, the way a HUD reader would call someone a station. Typed by VPIP alone,
two-thirds of the loose-passive players weren't sticky at all, and the exploits against that
"station" came out wrong (bluff him, raise him).

What surprised me:

- **Real fish fold more than our bots did.** Real whales fold to half the flop bets they face and
  go to showdown 32% of the time. Postflop, the types differ less than the caricatures: a flop
  bet gets folded 49% of the time by maniacs and whales, 56% by stations, 65% by regs, 71% by nits.
- **Most of a station's leak is preflop**: he cold-calls 22% of opens (regs 8%) and defends his
  big blind 38% of the time (regs 19%).
- **Low-stakes players under-bluff the river.** Of the river bets that got called, these were air:
  nits 5%, regs 10%, stations 15%, whales 21%, maniacs 25%, the pros 24%, Pluribus 35%.
- **Everyone c-bets about two flops in three**, whatever his type. What separates the types after
  the flop is donk-betting (nits and regs 9–10%, stations 16%, whales 20%, maniacs 28%) and how
  much they fold.

## What changed

1. **Preflop numbers per archetype** (`src/engine/ring/preflop.json`), fitted by simulation
   (`analysis/fit_preflop*.py`): opens and open-limps by seat, isolating and limping behind,
   3-bets and cold calls, big-blind defence, what he does after limping into a raise, and how
   he answers a 3-bet as a share of his own opening range. The old model scaled the raise
   threshold by seat but not the limp threshold, so tight players limped everything in between.
2. **A postflop baseline from Pluribus** (`BASE_OPEN` / `BASE_FACING` in `src/engine/hu/bots.js`):
   what Pluribus did with each hand class, and it now depends on whose street it is: the
   previous street's aggressor (c-bet), betting into him (donk), or checked to. Pluribus bets
   33–73% of the time as the aggressor, depending on the hand, and almost never into the raiser; the old baseline did
   the same thing in all three.
3. **Villain profiles fitted to real players** (`solver/profiles/*.toml`, `analysis/profiles_fit.py`):
   each profile keeps its character rules, plus fitted strengths for folding to a c-bet, to other
   flop bets and to turn and river bets, raising, c-betting, donk-betting, betting when checked
   to and river bluffing. Rules can depend on whose street it is (`role`), in the app and in the
   solver: not facing a bet `aggr` / `donk` / `free`; facing one `vs_cbet` (the c-bet), `vs_bet`
   (any other first bet) or `vs_raise`. The folding knobs only touch first bets, like the HUD
   stats they are fitted to. New profiles: **Reg**,
   **Passive** (tight-passive), and calibration-only **Shark** and **Pro**, fitted to the pros
   and to Pluribus (on the plain baseline they folded to flop bets 60% of the time, against 46%).
4. Two character rules were dropped because the data contradicts them: "the Station calls
   instead of raising" and "the Nit only raises the nuts" (both raise c-bets about as often as
   everyone else, 11–14%). The notes the puzzles show under "How he plays" now come from the data.
5. **Facing a raise is fitted too** (`vs_raise` rules, knobs `fold_raise` and `reraise`). The
   first calibration left raises at the baseline because its HUD had no stat for them, and an
   earlier guess at scaling them had made raise-bluffing a Nit on the river look right. The HUD
   now counts, for each player, what he does the first time his bet or raise is raised on a
   street (`FoldToRaise`, `CallRaise`, `ReraiseVsRaise`, pooled over streets), and the two knobs
   are fitted to it like the others. The real players fold to a raise far less than the baseline
   assumed, and the fish least of all: the Station folds 23% of the time, the Whale 32%, the Nit
   34%, the Maniac 37%, against 45–51% for the Reg, Shark and Pro. The Station re-raises as often
   as anyone (13%); the Shark re-raises half as often as the baseline. The puzzle library was
   solved again on the refitted profiles, so the exploits that depend on how a raise is received
   (raising draws into a Station, folding the nuts to a Nit's raise, raise-bluffing a Maniac)
   are priced against the data.
6. **Hands are ranked by the position charts, not by equity against a random hand**
   (`scripts/preflop-rank.mjs` → `src/engine/hu/preflopRank.js`). Every preflop number is a "top
   X% of hands", and the old order put K2o, Q3s and J3s ahead of 65s, 87s and T8o, so a 42%
   button range held K2o and not T8o. The order is now the charts in ranges.js (what an early
   open contains first, then middle, cutoff, button, the heads-up button, the big blind's
   defence, the rest), equity within a tier. The fitted shares are unchanged, so every preflop
   frequency is too; the postflop stats below moved by a point or two and were not refitted
   (the library is solved against these profiles).

7. **The flop is solved in its own right** (Oct 2026). The library had turn and river decisions
   only, so the coach graded the flop by the turn-and-river plans and the Pro ranked as the worst
   player (he never did what a turn plan said on the flop). Every flop now has four decisions
   against every profile (`docs/DESIGN.md` §7), the coach grades each street by its own plans,
   and the Play rating's prior was fitted again on the new grading
   (`src/engine/hu/calibration.json`: R = 2100 − 160·log₂(1 + L/4), L the EV lost per 100 hands;
   the five profile bots land within 48 Elo of their ladder ratings, from the Whale at 99bb/100
   lost to the Reg at 46). The Shark and the Pro still grade badly (200–220bb/100, half their
   decisions off the plan) and stay out of the fit: they best-respond to their model of the other
   bot, and against each other that means value-raising where the plan calls, and preflop by EV
   rather than by the charts; before their bluff cap it also meant shoving air over check-raises,
   which the plan calls blunders and the duplicate ladder called profitable against bots that fold.
8. **Level 2 is a hedge inside the baseline's bluffs.** The solver's best response to a fitted
   profile is pure: against the Station as fitted (folds half his flop c-bets, calls turns, folds
   twice as many rivers as GTO) it calls every check-raise with nothing and bluffs later. The plan
   now sits 60% of the way from the baseline to the exploit, and before that the exploit may add
   no bluffs (air or a weak pair bets, raises and calls no more than the baseline). Value raises,
   thin value bets and folds pass through. The library puzzles are pruned by the same rule, and
   the check-raise records of flops where GTO never raises the c-bet are dropped
   (`scripts/prune-library.mjs`).
9. **Solid players defend by the price preflop** (Nov 2026). The fitted shares (`vs1`, `bb`,
   `vs2`, `vs3`) say what fraction of his range a player continues with against a raise, and were
   fitted at the sizes the hands had (a 2.5x open, a 3x 3-bet). They were applied at every size,
   so a Pro folded the same 65% of his 3-bets to a 4-bet whether it cost him 14bb or 0.4, and
   the coach once graded a 4-bet with 73o as best because three "solid" players folded a short
   stack's last 8bb into a 90bb pot. Two rules now, for the Reg, Shark and Pro only (the fish
   keep their fitted numbers: over-folding and over-calling are their leaks): the continuing share
   scales with the minimum defence frequency 1 − owe/pot relative to the standard size's, clamped
   to ×0.5–1.6 (a min-raise is defended wider, a 4x open tighter), and anyone owing a tenth of
   the pot or less never folds. A 2.5x open and a 3x 3-bet are unchanged. The read beats the
   price: once he has seen you raise a lot (PFR over 28% in 15+ hands), your big raise gets less
   credit, by how far he has adjusted — the Pro gives it none after 30 hands, the Shark 30% of
   it after 60, the Reg half after 90 — on top of the wider defence every bot already shows an
   aggressive raiser. In the big blind against a 4x open from a 40%-PFR hero: the Pro goes from
   37% to 75% of hands, the Shark 41% to 70%, the Reg 27% to 41%; a Station stays at 40–45%.
10. **Call or fold is a question of price** (Nov 2026). Where the plan has both (a bluff-catcher
   facing a bet multiway is "call half, fold half") the coach named one by habit, and graded a
   river call with no equity as the plan. When the model's equity against the pot odds separates
   them by more than a fifth of the pot (at least 1bb), the worse one is off the plan and costs
   what the model says; a close one stays a split, both fine (`gradeWithPlan` in solid.js). The
   flop, multiway and bucket spot sets were regenerated with it.

## A 2026 Reg

The HandHQ hands are from July 2009. Recreational players play much as they did then: live
$1/$2 is still loose, passive and limp-heavy. The regulars are what changed: since solvers they
3-bet wider, almost never limp, and bet more polarized (small or big, little in between)
([PokerListings](https://www.pokerlistings.com/news/5-drastic-ways-poker-strategy-has-changed-since-2010),
[Beasts of Poker](https://beastsofpoker.com/how-modern-poker-strategy-has-changed-in-the-last-five-years/)).
Neither source has numbers, so nothing is invented: the Reg is fitted to targets halfway between
the 2009 regs and the pros of the 2019 Pluribus games, stat by stat (`analysis/modern.py`). Every
number sits between two real populations. The fish, the Shark and the Pro are unchanged.

| Stat | 2009 regs | 2019 pros | The Reg (target) |
|---|---|---|---|
| VPIP / PFR | 20 / 15 | 27 / 18 | 23 / 17 |
| 3-bet | 5% | 8% | 6% |
| Folds to a 3-bet | 57% | 46% | 52% |
| C-bets the flop | 66% | 52% | 59% |
| Folds to a flop c-bet | 54% | 46% | 50% |
| Check-raises the flop | 7% | 10% | 9% |
| Air in his called river bets | 10% | 24% | 17% |

## Before, after, and the real players

Ring bots, 6-handed, 40,000 hands, measured with the same code as the real hands. "Before" is
the previous calibration (the same fit, but facing a raise left at the baseline, and hands ranked
by equity); "After" is the bots as shipped (the raise knobs and the chart order); the two "raise"
rows are the ones the raise fit added. "Real" for the Shark is the pros in the Pluribus games; for
the Pro, Pluribus itself.

### Whale (vs HandHQ whales)

| Stat | Before | After | Real |
|---|---|---|---|
| Plays (VPIP) | 55% | 54% | 55% |
| Raises preflop (PFR) | 12% | 12% | 12% |
| Open-limps | 45% | 44% | 45% |
| Opens UTG | 14% | 14% | 13% |
| Opens on the button | 22% | 20% | 20% |
| 3-bets | 4% | 4% | 4% |
| Cold-calls an open | 38% | 38% | 38% |
| BB folds to an open | 42% | 40% | 41% |
| Folds to a 3-bet | 18% | 20% | 21% |
| C-bets the flop | 69% | 64% | 66% |
| Donk-bets the flop | 19% | 22% | 20% |
| Folds to a flop c-bet | 50% | 49% | 50% |
| Folds to another flop bet | 48% | 50% | 49% |
| Folds to a flop bet | 49% | 50% | 49% |
| Folds to a turn bet | 40% | 40% | 40% |
| Folds to a river bet | 54% | 54% | 53% |
| Check-raises the flop | 8% | 8% | 6% |
| Folds to a raise after betting | 35% | 30% | 32% |
| Re-raises a raise | 14% | 10% | 10% |
| Goes to showdown (WTSD) | 32% | 31% | 32% |
| Aggression (AFq) | 28% | 28% | 28% |
| Air in his called river bets | 22% | 21% | 21% |

### Station (vs HandHQ stations)

| Stat | Before | After | Real |
|---|---|---|---|
| Plays (VPIP) | 35% | 35% | 36% |
| Raises preflop (PFR) | 10% | 10% | 10% |
| Open-limps | 25% | 25% | 26% |
| Opens UTG | 11% | 12% | 11% |
| Opens on the button | 19% | 19% | 18% |
| 3-bets | 3% | 3% | 3% |
| Cold-calls an open | 23% | 24% | 22% |
| BB folds to an open | 61% | 59% | 61% |
| Folds to a 3-bet | 23% | 28% | 26% |
| C-bets the flop | 61% | 61% | 60% |
| Donk-bets the flop | 14% | 16% | 15% |
| Folds to a flop c-bet | 48% | 47% | 48% |
| Folds to another flop bet | 54% | 53% | 53% |
| Folds to a flop bet | 51% | 50% | 51% |
| Folds to a turn bet | 40% | 39% | 40% |
| Folds to a river bet | 50% | 52% | 50% |
| Check-raises the flop | 7% | 9% | 7% |
| Folds to a raise after betting | 31% | 25% | 23% |
| Re-raises a raise | 12% | 14% | 13% |
| Goes to showdown (WTSD) | 34% | 36% | 37% |
| Aggression (AFq) | 22% | 23% | 23% |
| Air in his called river bets | 13% | 14% | 14% |

### Passive (vs HandHQ tight-passive players)

| Stat | Before | After | Real |
|---|---|---|---|
| Plays (VPIP) | 22% | 22% | 22% |
| Raises preflop (PFR) | 8% | 8% | 9% |
| Open-limps | 12% | 11% | 12% |
| Opens UTG | 9% | 9% | 9% |
| Opens on the button | 20% | 20% | 20% |
| 3-bets | 3% | 3% | 3% |
| Cold-calls an open | 14% | 14% | 13% |
| BB folds to an open | 77% | 78% | 76% |
| Folds to a 3-bet | 41% | 44% | 40% |
| C-bets the flop | 63% | 62% | 64% |
| Donk-bets the flop | 12% | 13% | 12% |
| Folds to a flop c-bet | 53% | 54% | 55% |
| Folds to another flop bet | 67% | 63% | 66% |
| Folds to a flop bet | 61% | 59% | 62% |
| Folds to a turn bet | 49% | 55% | 52% |
| Folds to a river bet | 56% | 60% | 58% |
| Check-raises the flop | 10% | 9% | 7% |
| Folds to a raise after betting | 33% | 35% | 32% |
| Re-raises a raise | 9% | 12% | 13% |
| Goes to showdown (WTSD) | 30% | 30% | 29% |
| Aggression (AFq) | 24% | 23% | 24% |
| Air in his called river bets | 11% | 8% | 10% |

### Nit (vs HandHQ nits)

| Stat | Before | After | Real |
|---|---|---|---|
| Plays (VPIP) | 12% | 13% | 13% |
| Raises preflop (PFR) | 8% | 9% | 9% |
| Open-limps | 2% | 2% | 2% |
| Opens UTG | 8% | 8% | 8% |
| Opens on the button | 21% | 20% | 20% |
| 3-bets | 4% | 4% | 3% |
| Cold-calls an open | 5% | 5% | 5% |
| BB folds to an open | 87% | 87% | 88% |
| Folds to a 3-bet | 51% | 49% | 51% |
| C-bets the flop | 69% | 68% | 67% |
| Donk-bets the flop | 12% | 6% | 10% |
| Folds to a flop c-bet | 59% | 60% | 59% |
| Folds to another flop bet | 73% | 76% | 76% |
| Folds to a flop bet | 68% | 71% | 71% |
| Folds to a turn bet | 65% | 64% | 62% |
| Folds to a river bet | 58% | 64% | 63% |
| Check-raises the flop | 7% | 6% | 5% |
| Folds to a raise after betting | 39% | 30% | 34% |
| Re-raises a raise | 10% | 20% | 18% |
| Goes to showdown (WTSD) | 27% | 29% | 28% |
| Aggression (AFq) | 23% | 24% | 23% |
| Air in his called river bets | 8% | 5% | 5% |

### Maniac (vs HandHQ maniacs)

| Stat | Before | After | Real |
|---|---|---|---|
| Plays (VPIP) | 48% | 48% | 49% |
| Raises preflop (PFR) | 24% | 24% | 27% |
| Open-limps | 16% | 16% | 16% |
| Opens UTG | 29% | 28% | 30% |
| Opens on the button | 48% | 50% | 50% |
| 3-bets | 7% | 8% | 8% |
| Cold-calls an open | 30% | 30% | 30% |
| BB folds to an open | 48% | 47% | 48% |
| Folds to a 3-bet | 34% | 32% | 35% |
| C-bets the flop | 69% | 67% | 67% |
| Donk-bets the flop | 31% | 29% | 28% |
| Folds to a flop c-bet | 46% | 48% | 48% |
| Folds to another flop bet | 53% | 52% | 51% |
| Folds to a flop bet | 50% | 50% | 49% |
| Folds to a turn bet | 40% | 40% | 42% |
| Folds to a river bet | 51% | 53% | 53% |
| Check-raises the flop | 12% | 12% | 10% |
| Folds to a raise after betting | 48% | 37% | 37% |
| Re-raises a raise | 9% | 10% | 11% |
| Goes to showdown (WTSD) | 28% | 29% | 30% |
| Aggression (AFq) | 36% | 36% | 37% |
| Air in his called river bets | 22% | 24% | 25% |

### Reg (vs halfway between the 2009 HandHQ regs and the 2019 pros against Pluribus)

| Stat | Before | After | Real |
|---|---|---|---|
| Plays (VPIP) | 22% | 22% | 23% |
| Raises preflop (PFR) | 16% | 16% | 17% |
| Open-limps | 1% | 1% | 1% |
| Opens UTG | 16% | 16% | 16% |
| Opens on the button | 38% | 34% | 39% |
| 3-bets | 6% | 7% | 6% |
| Cold-calls an open | 9% | 8% | 8% |
| BB folds to an open | 62% | 64% | 63% |
| Folds to a 3-bet | 54% | 51% | 52% |
| C-bets the flop | 61% | 58% | 59% |
| Donk-bets the flop | 6% | 4% | 5% |
| Folds to a flop c-bet | 48% | 47% | 50% |
| Folds to another flop bet | 61% | 59% | 59% |
| Folds to a flop bet | 55% | 54% | 56% |
| Folds to a turn bet | 56% | 54% | 55% |
| Folds to a river bet | 61% | 63% | 60% |
| Check-raises the flop | 8% | 9% | 9% |
| Folds to a raise after betting | 36% | 44% | 45% |
| Re-raises a raise | 9% | 10% | 10% |
| Goes to showdown (WTSD) | 29% | 30% | 29% |
| Aggression (AFq) | 27% | 26% | 26% |
| Air in his called river bets | 20% | 13% | 17% |

### Shark (vs the pros against Pluribus)

| Stat | Before | After | Real |
|---|---|---|---|
| Plays (VPIP) | 26% | 27% | 27% |
| Raises preflop (PFR) | 18% | 18% | 18% |
| Open-limps | 2% | 2% | 2% |
| Opens UTG | 18% | 17% | 18% |
| Opens on the button | 43% | 45% | 43% |
| 3-bets | 8% | 9% | 8% |
| Cold-calls an open | 7% | 8% | 7% |
| BB folds to an open | 44% | 46% | 44% |
| Folds to a 3-bet | 42% | 46% | 46% |
| C-bets the flop | 52% | 48% | 52% |
| Donk-bets the flop | 2% | 1% | 1% |
| Folds to a flop c-bet | 47% | 43% | 46% |
| Folds to another flop bet | 44% | 48% | 48% |
| Folds to a flop bet | 46% | 46% | 46% |
| Folds to a turn bet | 50% | 50% | 52% |
| Folds to a river bet | 60% | 62% | 60% |
| Check-raises the flop | 9% | 10% | 10% |
| Folds to a raise after betting | 38% | 46% | 51% |
| Re-raises a raise | 8% | 3% | 6% |
| Goes to showdown (WTSD) | 31% | 30% | 30% |
| Aggression (AFq) | 24% | 23% | 25% |
| Air in his called river bets | 20% | 22% | 24% |

### Pro (vs Pluribus)

| Stat | Before | After | Real |
|---|---|---|---|
| Plays (VPIP) | 28% | 28% | 27% |
| Raises preflop (PFR) | 20% | 20% | 18% |
| Open-limps | 2% | 2% | 2% |
| Opens UTG | 18% | 17% | 18% |
| Opens on the button | 42% | 42% | 42% |
| 3-bets | 7% | 7% | 7% |
| Cold-calls an open | 9% | 9% | 9% |
| BB folds to an open | 52% | 50% | 50% |
| Folds to a 3-bet | 47% | 44% | 50% |
| C-bets the flop | 54% | 53% | 54% |
| Donk-bets the flop | 1% | 2% | 2% |
| Folds to a flop c-bet | 41% | 47% | 45% |
| Folds to another flop bet | 48% | 47% | 47% |
| Folds to a flop bet | 44% | 47% | 46% |
| Folds to a turn bet | 47% | 49% | 48% |
| Folds to a river bet | 48% | 55% | 50% |
| Check-raises the flop | 9% | 9% | 9% |
| Folds to a raise after betting | 41% | 50% | 50% |
| Re-raises a raise | 9% | 8% | 7% |
| Goes to showdown (WTSD) | 31% | 30% | 31% |
| Aggression (AFq) | 27% | 26% | 27% |
| Air in his called river bets | 38% | 32% | 35% |

## Does the Reg fold too much heads-up? (Dec 2026)

No. A QA pass saw the Reg fold to two small bets and asked; `scripts/reg-folds.mjs` counts every
bet he faces heads-up and compares his fold rate with the most a defender can fold before a pure
bluff profits (1 − MDF, averaged over the sizes he faced). 95% intervals in brackets.

| Bets from | Hands | Bets faced | Reg folds | Max fold (1 − MDF) |
|---|---|---|---|---|
| the Pro | 3,000 | 1,255 | 26.9% (±2.5) | 32.8% |
| · flop, under half pot | | 465 | 24.7% (±3.9) | 26.0% |
| · turn, under half pot | | 294 | 14.3% (±4.0) | 25.1% |
| another Reg | 4,000 | 995 | 32.4% (±2.9) | 36.9% |
| · river, half pot or more | | 95 | 49.5% (±10.1) | 42.7% |

He defends at least MDF everywhere the sample is large. The one cell above the line, river bets
of half the pot or more from another Reg, is within its interval; worth a longer run if river
bluffs against him start to show up as winners in the coach.

## Heads-up ratings

The heads-up bots share the postflop baseline and profiles, so the Elo ladder was played again
after the 2026 refit and the hand-order change (`scripts/ladder.mjs`): now a round robin, every
bot against every other, 6,000 duplicate hands per pair (seed 17), each bot rated by its mean win
rate against the other six (`out/ladder/results.json`, kept in `ladder.json`):

| Bot | Wins vs the field (bb/100) | Before (Pro's yardstick) | Round robin | After the bluff cap |
|---|---|---|---|---|
| Whale | −64 | 1200 | 1160 | 1280 |
| Station | −40 | 1440 | 1250 | 1340 |
| Maniac | −27 | 1770 | 1220 | 1380 |
| Nit | −11 | 1750 | 1320 | 1430 |
| Reg | +17 | 1660 | 1390 | 1560 |
| Shark | +55 | 1960 | 1730 | 1810 |
| Pro | +70 | 2000 | 2000 | 2000 |

Head to head the tiers are clear: thinkers (Pro, Shark) > Reg > Nit > fish (Maniac, Station,
Whale, within noise of each other). Under the old yardstick (how badly the Pro beats you) the Nit
and the Maniac sat above the Reg, because a best-responder has less to exploit in a player who
folds, or who has already shoved; against the field the Reg makes money and they lose it. A pair
is worth ±35–160bb/100 at 95%, so neighbours can swap. The last column is after the thinking
bots' bluff cap (DESIGN §8b): the Pro's edge over the field fell from +104 to +70 and his pairs
with the Shark and the Reg are now inside the noise; since the Elo is anchored at his 2000,
everyone else moved up. The spread is narrower than under the old yardstick by construction:
winnings against a mixed field differ less than losses to a best-responder.

## Checks against Pluribus

### The preflop charts

#### Raise first in

| Seat | Chart opens | Pluribus opens | Agreement | Pluribus opens, chart folds | Chart opens, Pluribus folds |
|---|---|---|---|---|---|
| UTG | 14% | 18% | 93% | AJo, ATo, KQo, K9s, K8s, J9s | 22, 87s |
| HJ | 16% | 22% | 93% | ATo, KJo, K9s, K7s, QJo, Q9s, T8s | 22 |
| CO | 22% | 30% | 90% | A9o, A8o, KTo, QJo, QTo, Q6s, JTo, J8s | 43s, 64s |
| BTN | 33% | 43% | 88% | A6o, A4o, K8o, J5s, T9o, T8o, T6s, A3o, 98o | 43s |
| SB | 26% | 27% | 77% | A6o, Q9o, Q3s, K9o, J4s | 33 |

#### Facing one raise

Agreement: how often Pluribus took the chart's action (3-bet / call / fold).

| You | Opener | Decisions | Chart: 3-bet / call | Pluribus: 3-bet / call | Agreement | Chart folds, Pluribus continues ≥80% | Chart continues, Pluribus folds ≥80% |
|---|---|---|---|---|---|---|---|
| BTN | UTG | 226 | 1% / 10% | 5% / 7% | 88% | AJo | — |
| BTN | HJ | 285 | 1% / 10% | 6% / 6% | 88% | A6s, AQo, ATo, A7s | — |
| BTN | CO | 358 | 4% / 10% | 8% / 10% | 91% | ATo, QJo | — |
| CO | UTG | 281 | 1% / 10% | 2% / 4% | 91% | AQo | — |
| CO | HJ | 304 | 1% / 10% | 7% / 3% | 88% | KQo, AQo | 22 |
| SB | UTG | 251 | 3% / 0% | 2% / 6% | 87% | A9s, KQs, 44 | — |
| SB | HJ | 201 | 3% / 0% | 5% / 6% | 85% | AQo, KQs | — |
| SB | CO | 276 | 7% / 0% | 7% / 8% | 82% | Q9s, A8s, 98s, A7s, ATo | — |
| SB | BTN | 373 | 7% / 0% | 9% / 9% | 80% | K7s, ATo, A6s, 55, 66, QJs, 99, T8s | — |
| BB | UTG | 238 | 1% / 17% | 2% / 24% | 76% | JTo, QTo | — |
| BB | HJ | 222 | 1% / 17% | 2% / 28% | 66% | JTo, KJo, ATo | — |
| BB | CO | 267 | 14% / 19% | 5% / 30% | 73% | A4o, J9o, 93s, 54o | — |
| BB | BTN | 287 | 14% / 19% | 10% / 36% | 69% | T8o, 76o, 54o, A3o | — |
| BB | SB | 146 | 14% / 19% | 12% / 24% | 60% | J8o, A6o, T8o | — |

The charts are 9-handed live charts mapped onto six seats, so they are tighter than Pluribus's
6-max ranges and defend the big blind less against Pluribus's small opens. That's by design. No
hand the charts open is one Pluribus clearly folds, apart from 22 and a few small suited connectors.

### The solver

BTN opens, the BB calls (the library's `srp_btn_bb` family, 2.5bb opens like Pluribus's). The
puzzle library was rebuilt with the fitted profiles; its GTO answers don't depend on them and
came out the same.

**Checked to on the BTN: how often each class bets**
: how often each class bets

| Class | Library (GTO) | Pluribus logs | Hands |
|---|---|---|---|
| monster | 87% | 85% | 53 |
| strong | 73% | 82% | 90 |
| medium | 36% | 47% | 120 |
| weak | 26% | 16% | 93 |
| draw | 79% | 69% | 29 |
| air | 37% | 34% | 202 |


**BB facing a bet: fold / call / raise**


| Class | Library (GTO) | Pluribus logs | Hands |
|---|---|---|---|
| monster | 14 / 57 / 29 | 14 / 64 / 21 | 14 |
| strong | 18 / 72 / 9 | 6 / 89 / 6 | 18 |
| medium | 39 / 58 / 2 | 34 / 61 / 5 | 64 |
| weak | 64 / 33 / 3 | 62 / 29 / 9 | 76 |
| draw | 30 / 52 / 18 | 33 / 42 / 25 | 24 |
| air | 78 / 21 / 1 | 89 / 8 / 2 | 83 |

Close everywhere the sample isn't tiny. The solver calls a bet with air more than Pluribus does
(21% vs 8%): those are mostly ace-high bluff-catchers.

## Reproduce

See [analysis/README.md](../analysis/README.md).

## Table levels: what a solid reg wins

`npx vite-node scripts/table-levels.mjs 200000 400` (the Reg style in the hero seat, 400 line-ups
of 500 hands per level, 6-max): easy 19.6 ± 8.2, medium 15.8 ± 6.7, hard 3.5 ± 5.0 bb/100 (95%).
The table-setup text quotes these as about 20, about 15 and under 5. Easy and medium are not
statistically separated; hard is clearly lower than both.
