/**
 * The files the plan and Playbook builders read: the puzzle library, and the villain types solved
 * outside it (solver/library/extra/<profile>.json, see extract-villain.mjs).
 */
import { readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const EXTRA = 'solver/library/extra';

export function libraryFiles(dir) {
  const lib = readdirSync(dir).filter(f => f.endsWith('.json') && !['index.json', 'playbook.json'].includes(f)).sort().map(f => join(dir, f));
  const extra = existsSync(EXTRA) ? readdirSync(EXTRA).filter(f => f.endsWith('.json')).sort().map(f => join(EXTRA, f)) : [];
  return [...lib, ...extra];
}
