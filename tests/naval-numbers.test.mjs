// Every ship and shot number at sea, in plain rows (tests/naval-numbers.json).
// A balance change must change the file too, so it shows in review:
//   node tests/naval-numbers.test.mjs --write
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { MAPS, SHOT, SIZES } from '../src/naval/data.ts';
import { FACTIONS, NAVIES } from '../src/naval/navies.ts';

const FILE = new URL('./naval-numbers.json', import.meta.url);
const numbers = o => Object.fromEntries(Object.entries(o).filter(([, v]) => typeof v === 'number' || typeof v === 'boolean')
  .map(([k, v]) => [k, typeof v === 'number' ? +v.toFixed(3) : v]));
/** One row for each thing with numbers: a name, then its cells. */
const now = {
  ...Object.fromEntries(FACTIONS.flatMap(f => NAVIES[f].ships.map(s => [`${NAVIES[f].name}: ${s.name}`, numbers(s)]))),
  ...Object.fromEntries(Object.values(SHOT).map(s => [`Shot: ${s.label}`, numbers(s)])),
  ...Object.fromEntries(Object.values(SIZES).map(s => [`Battle size: ${s.label}`, numbers(s)])),
  ...Object.fromEntries(Object.values(MAPS).map(m => [`Sea: ${m.label}`, { bound: m.bound, ...m.zone }])),
};
if (process.argv.includes('--write')) {
  writeFileSync(FILE, `{\n${Object.entries(now).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n')}\n}\n`);
} else test('no ship, shot, size or sea number changes without its row changing', () => {
  const then = JSON.parse(readFileSync(FILE, 'utf8')), changes = [];
  for (const row of new Set([...Object.keys(then), ...Object.keys(now)])) {
    if (!then[row] || !now[row]) { changes.push(`${row}: ${then[row] ? 'removed' : 'added'}`); continue; }
    for (const cell of new Set([...Object.keys(then[row]), ...Object.keys(now[row])]))
      if (then[row][cell] !== now[row][cell]) changes.push(`${row}: ${cell} ${then[row][cell]} to ${now[row][cell]}`);
  }
  assert.deepEqual(changes, []);
});
