/**
 * Keeps one villain type's solves outside the puzzle library: the records of `profile` from the
 * solver's output folders, cut down to what build-plans.mjs and build-playbook.mjs read. The flops
 * are the library's; the turn and river cards can differ (the solver's seeded deal depends on the
 * profiles in the run), which the plans don't need to match. Written to
 * solver/library/extra/<profile>.json, which both builders read with the library.
 *
 * Used for the Live Station: its plans and Playbook rows come from these solves, without adding
 * a sixth copy of every spot to the library the app downloads.
 *
 *   ps library <families with profiles = ["<profile>.toml"]> --out <dir>   (one or more dirs)
 *   node scripts/extract-villain.mjs <profile> <dir> [dir …]
 */
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const [profile, ...dirs] = process.argv.slice(2);
if (!profile || !dirs.length) throw new Error('usage: extract-villain.mjs <profile> <dir> [dir …]');
const r3 = (x) => Math.round(x * 1000) / 1000;
const part = (p) => ({ weight: r3(p.weight), pure: p.pure.map(r3) });
const records = [];
for (const dir of dirs) {
  for (const f of readdirSync(dir).filter(f => f.endsWith('.json') && f !== 'index.json').sort()) {
    for (const r of JSON.parse(readFileSync(join(dir, f), 'utf8')).records) {
      if (r.villain.profile !== profile) continue;
      records.push({
        id: r.id, family: r.family, street: r.street, decision: r.decision, board: r.board,
        actions: r.actions, actions_short: r.actions_short, villain: { profile },
        classes: r.classes.map(c => ({ class: c.class, gto: part(c.gto), exploit: part(c.exploit) })),
      });
    }
  }
}
mkdirSync('solver/library/extra', { recursive: true });
writeFileSync(`solver/library/extra/${profile}.json`, JSON.stringify({ profile, records }));
console.log(`${profile}: ${records.length} records`);
