// Place one new bot on the existing Elo ladder without moving the others (their ratings, and the
// players' ratings measured against them, stay put): play it against every bot already on the
// ladder, take its mean edge over that field, and rate it on the same curve against the Pro.
//   npx vite-node scripts/ladder-add.mjs livestation [hands]
import { writeFileSync, readFileSync } from 'node:fs';
import { match } from './lib/match.mjs';

const [id, hands = '3000'] = process.argv.slice(2);
const L = JSON.parse(readFileSync('src/engine/hu/ladder.json', 'utf8'));
const { anchor: ANCHOR, slope: SLOPE, w0: W0 } = L;
const field = Object.keys(L.elo).filter(b => b !== id);
const res = {};
for (const b of field) { res[b] = +(-match(b, id, Number(hands), 17).mean).toFixed(1); console.log(id, 'vs', b, res[b]); }
const avg = field.reduce((a, b) => a + res[b], 0) / field.length;
const gap = SLOPE * Math.log10(1 + Math.max(0, L.avg.pro - avg) / W0);
L.elo[id] = Math.round(Math.min(ANCHOR, ANCHOR - gap) / 10) * 10;
L.avg[id] = +avg.toFixed(1);
L.results[id] = res;
writeFileSync('src/engine/hu/ladder.json', JSON.stringify(L, null, 1));
console.log(id, 'Elo', L.elo[id], 'avg', L.avg[id]);
