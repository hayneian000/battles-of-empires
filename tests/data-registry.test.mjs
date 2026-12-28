// Data registry validation + pre/post-split snapshot parity (phase 2).
//
// tests/data-snapshot.json was generated from main before the split, with
// core.ts's import-time patches applied (Object.assign merges, schiltron
// formations, Agincourt marsh->mud). This suite recomputes every hash from
// the src/data registry: identical hashes = identical scenario deployment,
// men, history, intros, units, weapons, and faction data after the move.
// A deliberate data change regenerates the fixture in the same commit.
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

test('snapshot parity: units, weapons, artillery, factions identical', () => {
  assert.equal(hash(UNITS), snap.units, 'UNITS table (incl. baked schiltron formations)');
  assert.deepEqual(Object.keys(UNITS), snap.unitKeys, 'UNITS key order (builder iteration)');
  assert.equal(hash(WEAPONS), snap.weapons, 'WEAPONS table');
  assert.equal(hash(ARTILLERY), snap.artillery, 'ARTILLERY table');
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
