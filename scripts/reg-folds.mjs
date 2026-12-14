// How often a bot folds to a bet heads-up, by street and size, next to the minimum defence
// frequency (QA Dec 14 #10: "Reg may fold too much").
// Run: npx vite-node scripts/reg-folds.mjs [villain=reg] [opponent=pro] [hands=3000] [seed=1]
import { newHand, act, rng, pot } from '../src/engine/hu/game.js';
import { createAgent, choose, handEnded } from '../src/engine/hu/agents.js';

const [vId = 'reg', oId = 'pro', n = 3000, seed = 1] = process.argv.slice(2);
const rand = rng(Number(seed));
const V = createAgent(vId), O = createAgent(oId);
const cell = {}; // key → { faced, folded, mdf (sum) }
const add = (k, folded, mdf) => { const c = (cell[k] ||= { faced: 0, folded: 0, mdf: 0 }); c.faced++; c.folded += folded; c.mdf += mdf; };
const STREET = ['preflop', 'flop', 'turn', 'river'];
const t0 = performance.now();
for (let h = 0; h < Number(n); h++) {
  const vSeat = h % 2;
  let s = newHand({ rand });
  while (!s.done) {
    const me = s.toAct;
    const facing = s.streetBet[1 - me] - s.streetBet[me];
    const bettorFirst = s.street > 0 && facing > 0 && s.streetBet[me] === 0; // a bet, not a raise
    const P0 = pot(s) - facing; // pot before the bet
    const a = choose(me === vSeat ? V : O, s, rand);
    if (me === vSeat && bettorFirst) {
      const f = facing / Math.max(1e-9, P0);
      const size = f < 0.5 ? 'small (<50%)' : f <= 1.05 ? 'large (50-105%)' : 'overbet';
      const mdf = P0 / (P0 + facing);
      add(`${STREET[s.street]} ${size}`, a.type === 'fold' ? 1 : 0, mdf);
      add(`${STREET[s.street]} all`, a.type === 'fold' ? 1 : 0, mdf);
      add('all postflop', a.type === 'fold' ? 1 : 0, mdf);
    }
    s = act(s, a);
  }
  handEnded(V, s, vSeat);
  handEnded(O, s, 1 - vSeat);
}
console.log(`${vId} facing bets from ${oId}, ${n} hands (${((performance.now() - t0) / Number(n)).toFixed(0)} ms/hand)`);
console.log('spot'.padEnd(26), 'faced'.padStart(6), 'folds'.padStart(7), 'max fold (1-MDF)'.padStart(17), '±95%'.padStart(6));
for (const [k, c] of Object.entries(cell).sort()) {
  const p = c.folded / c.faced;
  const ci = 1.96 * Math.sqrt(p * (1 - p) / c.faced);
  console.log(k.padEnd(26), String(c.faced).padStart(6), `${(100 * p).toFixed(1)}%`.padStart(7), `${(100 * (1 - c.mdf / c.faced)).toFixed(1)}%`.padStart(17), `${(100 * ci).toFixed(1)}`.padStart(6));
}
