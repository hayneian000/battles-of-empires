// Data registry validation + pre/post-split snapshot parity (phase 2).
//
// tests/data-snapshot.json was generated from main before the split, with
// core.ts's import-time patches applied (Object.assign merges, schiltron
// formations, Agincourt marsh->mud). This suite recomputes every hash from
// the src/data registry: identical hashes = identical scenario deployment,
// men, history, intros, and faction data after the move.
// Unit, weapon and artillery data are plain rows in the snapshot (#43
// step 2), one named row per def with every field, so a deliberate number
// change edits that row in the same commit and review shows the old and
// new values ("Line Infantry morale 80 to 74"). Any changed field still
// fails, with expected vs actual in the failure message.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  ALL_SCENARIOS, HISTORY, INTRO_BY_SCENARIO, REGISTRY, FACTION_IDS,
  FACTION_TRAITS, battleFiles,
} from './data-helper.mjs';
import { buildRegistry } from '../src/data/registry.ts';
import { UNITS } from '../src/data/units/index.ts';
import { WEAPONS, ARTILLERY } from '../src/data/weapons/index.ts';
import { SIEGE, customBattleScenario } from '../src/data/custom.ts';

const snap = JSON.parse(readFileSync(new URL('./data-snapshot.json', import.meta.url), 'utf8'));
function stable(v) {
  if (Array.isArray(v)) return v.map(stable);
  if (v && typeof v === 'object')
    return Object.fromEntries(Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => [k, stable(v[k])]));
  return v;
}
const hash = v => createHash('sha256').update(JSON.stringify(stable(v))).digest('hex').slice(0, 16);

// Plain-row check replacing the old unit/weapon/artillery hash
// fingerprints: every field of every row must match the snapshot row.
// Collects all differences so one failure lists each changed field as
// 'unit lineInfRed "Line Infantry" morale: expected 80, actual 74'.
function assertPlainRows(kind, actual, expectedRows) {
  const fmt = v => v === undefined ? '(missing)' : JSON.stringify(v);
  const diffs = [];
  for (const [id, want] of Object.entries(expectedRows))
    if (!(id in actual))
      diffs.push(`${kind} ${id} "${want.name}": row in snapshot, missing from data`);
  for (const [id, row] of Object.entries(actual)) {
    const want = expectedRows[id];
    if (!want) {
      diffs.push(`${kind} ${id} "${row.name}": row in data, missing from snapshot`);
      continue;
    }
    for (const field of new Set([...Object.keys(want), ...Object.keys(row)]))
      if (JSON.stringify(want[field]) !== JSON.stringify(row[field]))
        diffs.push(`${kind} ${id} "${want.name}" ${field}: expected ${fmt(want[field])}, actual ${fmt(row[field])}`);
  }
  assert.deepEqual(diffs, [],
    `${kind} data differs from the plain rows in tests/data-snapshot.json:\n` +
    `${diffs.join('\n')}\nIf deliberate, edit the named row(s) in the same commit.`);
}

test('glob discovery finds exactly the 12 battles, in menu order', () => {
  assert.equal(battleFiles.length, 12, `battle files: ${battleFiles.join(', ')}`);
  assert.deepEqual(ALL_SCENARIOS.map(s => s.id), snap.battleOrder);
  assert.deepEqual(REGISTRY.romanianIds, snap.romanianIds);
  assert.equal(REGISTRY.westernIds.length, 5);
  // File name = battle id, so a content agent can find the file from the id.
  assert.deepEqual(battleFiles.map(f => f.replace('.ts', '')).sort(), [...snap.battleOrder].sort());
});

test('snapshot parity: scenario, history, intro, men identical to pre-split', () => {
  for (const sc of ALL_SCENARIOS) {
    const want = snap.battles[sc.id];
    const { intro, ...scenario } = sc;
    assert.equal(hash(scenario), want.scenario, `${sc.id} scenario/deployment`);
    assert.equal(hash(HISTORY[sc.id]), want.history, `${sc.id} history`);
    assert.equal(intro ? hash(intro) : null, want.intro, `${sc.id} intro`);
    assert.equal(intro ?? null, INTRO_BY_SCENARIO[sc.id] ?? null, `${sc.id} intro table`);
    for (const side of ['a', 'b']) {
      const men = sc.units.filter(u => u.side === side)
        .reduce((n, u) => n + Math.round(UNITS[u.def].men * (u.scale || 1)), 0);
      assert.equal(men, want.men[side], `${sc.id} side ${side} men`);
    }
    assert.equal(sc.units.length, want.spawns, `${sc.id} spawns`);
    assert.equal(sc.features.length, want.features, `${sc.id} features`);
    assert.equal(sc.zones.length, want.zones, `${sc.id} zones`);
  }
  assert.equal(hash(SIEGE), snap.siege, 'siege scenario');
  assert.equal(hash(customBattleScenario(1, 0, false, 1)), snap.custom, 'custom scenario');
});

test('unit data matches the plain rows in data-snapshot.json', () => {
  // Incl. baked schiltron formations: formations is a row field.
  assertPlainRows('unit', UNITS, snap.unitRows);
  assert.deepEqual(Object.keys(UNITS), snap.unitKeys, 'UNITS key order (builder iteration)');
});

test('weapon data matches the plain rows in data-snapshot.json', () => {
  assertPlainRows('weapon', WEAPONS, snap.weaponRows);
});

test('artillery data matches the plain rows in data-snapshot.json', () => {
  assertPlainRows('artillery', ARTILLERY, snap.artilleryRows);
});

test('snapshot parity: factions and history keys identical', () => {
  assert.equal(hash(FACTION_TRAITS), snap.factionTraits, 'FACTION_TRAITS');
  assert.deepEqual(FACTION_IDS, snap.factionIds, 'FACTION_IDS');
  assert.deepEqual(Object.keys(HISTORY).sort(), snap.historyKeys, 'HISTORY keys');
});

test('every spawn/weapon/faction reference resolves', () => {
  for (const sc of [...ALL_SCENARIOS, SIEGE, customBattleScenario(1, 0, false, 1)])
    for (const u of sc.units) assert.ok(UNITS[u.def], `${sc.id}: unknown unit def ${u.def}`);
  for (const [id, d] of Object.entries(UNITS)) {
    if (d.missile) assert.ok(WEAPONS[d.missile], `${id}: unknown missile ${d.missile}`);
    if (d.artillery) assert.ok(ARTILLERY[d.artillery], `${id}: unknown artillery ${d.artillery}`);
  }
  // Battle + custom faction ids resolve to traits. Siege ids
  // (besieger/garrison) deliberately have no traits - traitMods returns {}
  // for them, as before the split.
  for (const [scId, ids] of Object.entries({ ...REGISTRY.factionIds, custom: FACTION_IDS.custom })) {
    assert.ok(FACTION_TRAITS[ids.a], `${scId}: faction ${ids.a}`);
    assert.ok(FACTION_TRAITS[ids.b], `${scId}: faction ${ids.b}`);
  }
  assert.deepEqual(FACTION_IDS.siege, { a: 'besieger', b: 'garrison' });
});

// D16: Posada's Hungarian archers/crossbowmen spawn in column, but
// 'column' was not in their def formations, so the formation dropdown
// had no matching option and rendered blank. Every authored spawn
// formation must be one the unit can actually form.
test('every spawn formation is in the unit def formations (D16)', () => {
  for (const sc of [...ALL_SCENARIOS, SIEGE,
    customBattleScenario(1, 0, false, 1), customBattleScenario(1, 0, true, 1)])
    for (const u of sc.units)
      if (u.formation)
        assert.ok(UNITS[u.def].formations.includes(u.formation),
          `${sc.id}: ${u.def} spawns in ${u.formation}, def allows ${UNITS[u.def].formations}`);
});

test('registry validation rejects duplicate ids/orders and missing fields', () => {
  const good = REGISTRY.battles[0];
  assert.throws(() => buildRegistry([{ default: good }, { default: good }]), /duplicate battle id/);
  assert.throws(() => buildRegistry([{ notDefault: good }]), /no default BattleDef/);
  const noHistory = structuredClone(good); delete noHistory.history.hook;
  assert.throws(() => buildRegistry([{ default: noHistory }]), /history\.hook missing/);
  const wrongHistoryId = structuredClone(good); wrongHistoryId.history.id = 'nope';
  assert.throws(() => buildRegistry([{ default: wrongHistoryId }]), /history\.id/);
  const noUnits = structuredClone(good); noUnits.scenario.units = [];
  assert.throws(() => buildRegistry([{ default: noUnits }]), /scenario\.units empty/);
  const dupOrder = structuredClone(REGISTRY.battles[1]); dupOrder.order = good.order;
  assert.throws(() => buildRegistry([{ default: good }, { default: dupOrder }]), /duplicate battle order/);
  // Rebuilding from the same modules is idempotent (flipNS copies, never mutates).
  const again = buildRegistry(REGISTRY.battles.map(b => ({ default: b })));
  assert.deepEqual(again.scenarios.map(s => hash(s)), ALL_SCENARIOS.map(s => hash(s)));
});
