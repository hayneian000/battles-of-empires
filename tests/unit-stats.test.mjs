// Unit-stats export (docs/UNIT_STATS.md): schema/validation over the
// era data tables, JSON+CSV projection, and staleness of the committed
// exports. The export is a read-only projection - these tests also pin
// that no balance value is authored in the exporter (points reuse
// points.ts unitValue; every other cell copies the def).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ROMAN_UNITS } from '../src/data/units/roman.ts';
import { MEDIEVAL_UNITS } from '../src/data/units/medieval.ts';
import { GUNPOWDER_UNITS } from '../src/data/units/gunpowder.ts';
import { DEPTH_UNITS } from '../src/data/units/depth.ts';
import { WESTERN_MEDIEVAL_UNITS } from '../src/data/units/western-medieval.ts';
import { UNITS } from '../src/data/units/index.ts';
import { WEAPONS, ARTILLERY } from '../src/data/weapons/index.ts';
import { unitValue } from '../src/data/points.ts';
import {
  buildUnitStatsDoc, validateUnitStats, rowsToCsv, unitStatsJson,
  unitRole, UNIT_CSV_COLUMNS, WEAPON_CSV_COLUMNS, ARTILLERY_CSV_COLUMNS,
  UNIT_STATS_SCHEMA, UNIT_STATS_SCHEMA_VERSION,
} from '../src/data/unit-stats.ts';

// Merge order = src/data/units/index.ts spread order.
const ERAS = {
  roman: ROMAN_UNITS, medieval: MEDIEVAL_UNITS,
  gunpowder: GUNPOWDER_UNITS, depth: DEPTH_UNITS,
  'western-medieval': WESTERN_MEDIEVAL_UNITS,
};
const doc = buildUnitStatsDoc(ERAS, WEAPONS, ARTILLERY);
const read = rel => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

test('real data validates clean and covers every merged unit in order', () => {
  assert.deepEqual(validateUnitStats(ERAS, WEAPONS, ARTILLERY), []);
  assert.equal(doc.schemaVersion, UNIT_STATS_SCHEMA_VERSION);
  assert.equal(doc.counts.units, Object.keys(UNITS).length);
  assert.deepEqual(doc.units.map(u => u.key), Object.keys(UNITS),
    'export order = units/index.ts merge order (stable diffs)');
  assert.equal(doc.counts.weapons, Object.keys(WEAPONS).length);
  assert.equal(doc.counts.artillery, Object.keys(ARTILLERY).length);
  for (const u of doc.units) assert.ok(ERAS[u.source][u.key], `${u.key} source`);
});

test('rows copy def values; points reuse the custom-battle formula', () => {
  for (const row of doc.units) {
    const d = UNITS[row.key];
    assert.equal(row.name, d.name, row.key);
    assert.equal(row.men, d.men, row.key);
    assert.equal(row.morale, d.morale, row.key);
    assert.equal(row.armor, d.armor, row.key);
    assert.equal(row.melee, d.melee, row.key);
    assert.equal(row.ap, d.ap ?? 0, row.key);
    assert.deepEqual(row.formations, d.formations, row.key);
    assert.equal(row.points, unitValue(d), `${row.key} points`);
    assert.equal(row.role, unitRole(d), row.key);
    if (d.missile) {
      assert.equal(row.missileRange, WEAPONS[d.missile].range, row.key);
      assert.equal(row.missileAmmo, WEAPONS[d.missile].ammo, row.key);
      assert.equal(row.artillery, '', row.key);
    }
    if (d.artillery) {
      assert.equal(row.artilleryRange, ARTILLERY[d.artillery].range, row.key);
      assert.equal(row.artilleryCanisterRange,
        ARTILLERY[d.artillery].canisterRange, row.key);
      assert.equal(row.defaultFormation, 'line', row.key);
    }
  }
  const roles = {};
  for (const u of doc.units) roles[u.role] = (roles[u.role] || 0) + 1;
  console.log('[unit-stats] roles', roles, 'counts', doc.counts);
  assert.ok(roles.artillery >= 5 && roles.general >= 10 && roles.missile > 20);
});

test('weapon/artillery rows list their users', () => {
  for (const w of doc.weapons) {
    assert.ok(w.usedBy.length, `${w.key} usedBy`);
    for (const k of w.usedBy) assert.equal(UNITS[k].missile, w.key);
  }
  for (const a of doc.artillery) {
    assert.ok(a.usedBy.length, `${a.key} usedBy`);
    for (const k of a.usedBy) assert.equal(UNITS[k].artillery, a.key);
  }
});

test('validation rejects corrupted data (each failure mode named)', () => {
  const clone = () => structuredClone(ERAS);
  const cases = [
    ['armor > 1', e => { e.roman.legionary.armor = 1.4; }, /legionary\.armor/],
    ['men not int', e => { e.roman.legionary.men = 72.5; }, /legionary\.men/],
    ['unknown missile', e => { e.roman.romanArcher.missile = 'laser'; }, /unknown weapon 'laser'/],
    ['unknown artillery', e => { e.roman.ballistaCrew.artillery = 'railgun'; }, /unknown artillery/],
    ['missile+artillery', e => { e.roman.ballistaCrew.missile = 'bow'; }, /both set/],
    ['unknown formation', e => { e.roman.legionary.formations = ['phalanx']; }, /unknown formation 'phalanx'/],
    ['empty formations', e => { e.roman.legionary.formations = []; }, /formations: must be/],
    ['duplicate key across eras', e => { e.medieval.legionary = e.roman.legionary; }, /duplicate unit key/],
    ['mounted no horseColor', e => { delete e.roman.romanCavalry.horseColor; }, /no horseColor/],
  ];
  for (const [name, mutate, pattern] of cases) {
    const eras = clone(); mutate(eras);
    const problems = validateUnitStats(eras, WEAPONS, ARTILLERY);
    assert.ok(problems.some(p => pattern.test(p)),
      `${name}: expected ${pattern} in ${JSON.stringify(problems)}`);
    assert.throws(() => buildUnitStatsDoc(eras, WEAPONS, ARTILLERY),
      /unit stats invalid/, name);
  }
  const badWeapons = structuredClone(WEAPONS);
  badWeapons.bow.penetration = 2;
  assert.ok(validateUnitStats(ERAS, badWeapons, ARTILLERY)
    .some(p => /weapons:bow\.penetration/.test(p)));
  const badArt = structuredClone(ARTILLERY);
  badArt.cannon1700.canisterRange = 999;
  assert.ok(validateUnitStats(ERAS, WEAPONS, badArt)
    .some(p => /canisterRange/.test(p)));
});

test('committed exports are current (regen: scripts/export-unit-stats.mjs)', () => {
  assert.equal(read('docs/unit-stats.json'), unitStatsJson(doc),
    'docs/unit-stats.json stale');
  assert.equal(read('docs/unit-stats.csv'),
    rowsToCsv(doc.units, UNIT_CSV_COLUMNS), 'docs/unit-stats.csv stale');
  assert.equal(read('docs/weapon-stats.csv'),
    rowsToCsv(doc.weapons, WEAPON_CSV_COLUMNS), 'docs/weapon-stats.csv stale');
  assert.equal(read('docs/artillery-stats.csv'),
    rowsToCsv(doc.artillery, ARTILLERY_CSV_COLUMNS),
    'docs/artillery-stats.csv stale');
});

test('CSV is spreadsheet-shaped: header, one row per unit, quoting', () => {
  const csv = read('docs/unit-stats.csv');
  const lines = csv.trimEnd().split('\n');
  assert.equal(lines[0], UNIT_CSV_COLUMNS.join(','));
  assert.equal(lines.length, doc.units.length + 1);
  // notes contain commas -> RFC4180 quoted cells must exist
  assert.match(csv, /"[^"]*,[^"]*"/);
  assert.match(csv, /line;column;shieldwall;testudo/, 'formations ;-joined');
  assert.match(csv, /,TRUE,/, 'booleans as TRUE/FALSE');
  const parsed = JSON.parse(read('docs/unit-stats.json'));
  assert.equal(parsed.units.length, doc.units.length);
  assert.equal(parsed.schemaVersion, UNIT_STATS_SCHEMA_VERSION);
});

test('schema dictionary covers the exported columns', () => {
  const fields = new Set(UNIT_STATS_SCHEMA.map(f => `${f.table}.${f.field}`));
  for (const c of UNIT_CSV_COLUMNS)
    if (!['missileName', 'artilleryName'].includes(c))
      assert.ok(fields.has(`units.${c}`), `schema missing units.${c}`);
  for (const f of UNIT_STATS_SCHEMA)
    assert.ok(f.meaning.length > 8, `${f.table}.${f.field} meaning`);
});
