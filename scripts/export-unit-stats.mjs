#!/usr/bin/env node
// Export unit/weapon/artillery stats from the data tables to
// docs/unit-stats.json + docs/unit-stats.csv (+ weapon/artillery CSVs)
// for spreadsheet balance review. Read-only projection: no balance
// number is authored here; src/data/unit-stats.ts validates the
// tables and builds the rows (see docs/UNIT_STATS.md).
//
// Usage:
//   node scripts/export-unit-stats.mjs           regenerate the exports
//   node scripts/export-unit-stats.mjs --check   exit 1 if committed
//                                                exports are stale
// tests/unit-stats.test.mjs runs the same comparison in gate:fast, so
// a data edit without a regen fails the gate even if nobody runs this.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROMAN_UNITS } from '../src/data/units/roman.ts';
import { MEDIEVAL_UNITS } from '../src/data/units/medieval.ts';
import { GUNPOWDER_UNITS } from '../src/data/units/gunpowder.ts';
import { DEPTH_UNITS } from '../src/data/units/depth.ts';
import { WESTERN_MEDIEVAL_UNITS } from '../src/data/units/western-medieval.ts';
import { WEAPONS, ARTILLERY } from '../src/data/weapons/index.ts';
import {
  buildUnitStatsDoc, rowsToCsv, unitStatsJson,
  UNIT_CSV_COLUMNS, WEAPON_CSV_COLUMNS, ARTILLERY_CSV_COLUMNS,
} from '../src/data/unit-stats.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// Merge order = src/data/units/index.ts spread order.
const ERAS = {
  roman: ROMAN_UNITS,
  medieval: MEDIEVAL_UNITS,
  gunpowder: GUNPOWDER_UNITS,
  depth: DEPTH_UNITS,
  'western-medieval': WESTERN_MEDIEVAL_UNITS,
};

const doc = buildUnitStatsDoc(ERAS, WEAPONS, ARTILLERY);
const files = new Map([
  ['docs/unit-stats.json', unitStatsJson(doc)],
  ['docs/unit-stats.csv', rowsToCsv(doc.units, UNIT_CSV_COLUMNS)],
  ['docs/weapon-stats.csv', rowsToCsv(doc.weapons, WEAPON_CSV_COLUMNS)],
  ['docs/artillery-stats.csv', rowsToCsv(doc.artillery, ARTILLERY_CSV_COLUMNS)],
]);

if (process.argv.includes('--check')) {
  let stale = 0;
  for (const [rel, content] of files) {
    const p = join(ROOT, rel);
    if (!existsSync(p) || readFileSync(p, 'utf8') !== content) {
      console.error(`stale: ${rel} (run node scripts/export-unit-stats.mjs)`);
      stale++;
    }
  }
  if (stale) process.exit(1);
  console.log(`unit stats exports current: ${doc.counts.units} units, ` +
    `${doc.counts.weapons} weapons, ${doc.counts.artillery} artillery`);
} else {
  for (const [rel, content] of files) {
    writeFileSync(join(ROOT, rel), content);
    console.log(`wrote ${rel} (${content.length} bytes)`);
  }
  console.log(`${doc.counts.units} units, ${doc.counts.weapons} weapons, ` +
    `${doc.counts.artillery} artillery`);
}
