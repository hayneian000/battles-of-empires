// Historical flag keys (src/flags.ts): every FlagKey carries label+primary
// info, and flagKeyFor maps each scenario's real factionA/factionB display
// strings (src/scenarios.ts, src/medieval.ts) to that faction's own flag -
// never the generic red/blue of the custom 1700s battle. Ian Dec 21 2026:
// "If I am england, my flag should be the medieval english flag".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FLAG_INFO, flagKeyFor } from '../src/flags.ts';
import { SCENARIOS, SIEGE, customBattleScenario } from '../src/scenarios.ts';
import { MEDIEVAL_SCENARIOS } from '../src/medieval.ts';

// The FlagKey union in src/flags.ts, spelled out: types are erased at
// runtime, so this list is what pins FLAG_INFO to the union. Adding a key
// to the union without FLAG_INFO (or vice versa) fails here.
const FLAG_KEYS = [
  'rome', 'dacia', 'wallachia', 'moldavia', 'hungary', 'ottoman',
  'ottoman1877', 'romania1877', 'anglosaxon', 'normandy', 'scotland',
  'england', 'france', 'polandLithuania', 'teutonic', 'redcoats',
  'bluecoats', 'attackers', 'defenders',
];

test('FLAG_INFO covers exactly the FlagKey set, each with label + primary', () => {
  assert.deepEqual(Object.keys(FLAG_INFO).sort(), [...FLAG_KEYS].sort());
  const labels = new Set();
  for (const key of FLAG_KEYS) {
    const info = FLAG_INFO[key];
    assert.equal(typeof info.label, 'string', `${key} label`);
    assert.ok(info.label.trim().length > 0, `${key} label non-empty`);
    assert.match(info.primary, /^#[0-9a-f]{6}$/i, `${key} primary is a hex colour`);
    labels.add(info.label);
  }
  assert.equal(labels.size, FLAG_KEYS.length, 'labels are distinct per flag');
});

// Expected flag per scenario side, keyed by scenario id. The faction strings
// themselves come from the scenario definitions, so a renamed faction that
// no longer matches flagKeyFor fails here instead of silently falling back
// to attackers/defenders in game.
const EXPECTED = {
  sarmizegetusa: ['rome', 'dacia'],            // Roman Empire / Dacian Kingdom
  posada: ['wallachia', 'hungary'],            // Wallachia / Kingdom of Hungary
  rovine: ['wallachia', 'ottoman'],            // Wallachia / Ottoman Empire
  targoviste: ['wallachia', 'ottoman'],
  vaslui: ['moldavia', 'ottoman'],             // Moldavia / Ottoman Empire
  calugareni: ['wallachia', 'ottoman'],
  plevna: ['romania1877', 'ottoman1877'],      // Romania (with Russia) / Ottoman Empire, 1877 variants
  hastings: ['anglosaxon', 'normandy'],        // Anglo-Saxon England / Normandy
  bannockburn: ['scotland', 'england'],        // Scotland / England
  crecy: ['england', 'france'],                // England / France
  grunwald: ['polandLithuania', 'teutonic'],   // Poland-Lithuania / Teutonic Order
  agincourt: ['england', 'france'],
  siege: ['attackers', 'defenders'],           // Attackers / Defenders (generic test)
};

const ALL_SCENARIOS = [...SCENARIOS, ...MEDIEVAL_SCENARIOS, SIEGE];

test('expected map covers every shipped scenario, no stale ids', () => {
  assert.deepEqual(
    ALL_SCENARIOS.map(s => s.id).sort(),
    Object.keys(EXPECTED).sort(),
    'a new scenario needs an explicit flag expectation here',
  );
});

for (const sc of ALL_SCENARIOS) {
  test(`${sc.id}: ${sc.factionA} / ${sc.factionB} fly their own flags`, () => {
    const [wantA, wantB] = EXPECTED[sc.id];
    assert.equal(flagKeyFor(sc.id, 'a', sc.factionA), wantA, `side a (${sc.factionA})`);
    assert.equal(flagKeyFor(sc.id, 'b', sc.factionB), wantB, `side b (${sc.factionB})`);
    assert.notEqual(wantA, wantB, 'the two sides never share a flag');
  });
}

test('medieval England/France are not the 1700s redcoats/bluecoats', () => {
  for (const id of ['bannockburn', 'crecy', 'agincourt']) {
    const sc = MEDIEVAL_SCENARIOS.find(s => s.id === id);
    for (const [side, faction] of [['a', sc.factionA], ['b', sc.factionB]]) {
      const key = flagKeyFor(sc.id, side, faction);
      assert.notEqual(key, 'redcoats', `${id} ${faction}`);
      assert.notEqual(key, 'bluecoats', `${id} ${faction}`);
    }
  }
  assert.equal(flagKeyFor('crecy', 'a', 'England'), 'england');
  assert.equal(flagKeyFor('crecy', 'b', 'France'), 'france');
});

test('Anglo-Saxon England beats the plain England match (Hastings ordering)', () => {
  // 'Anglo-Saxon England' contains 'england'; the anglo-saxon check must win.
  assert.equal(flagKeyFor('hastings', 'a', 'Anglo-Saxon England'), 'anglosaxon');
  assert.equal(flagKeyFor('hastings', 'b', 'Normandy'), 'normandy');
});

test('Plevna 1877 variants beat the generic Ottoman/Romania matches', () => {
  assert.equal(flagKeyFor('plevna', 'a', 'Romania (with Russia)'), 'romania1877');
  assert.equal(flagKeyFor('plevna', 'b', 'Ottoman Empire'), 'ottoman1877');
  // Same faction string outside Plevna keeps the earlier Ottoman flag.
  assert.equal(flagKeyFor('rovine', 'b', 'Ottoman Empire'), 'ottoman');
});

test('custom 1700s battle: redcoats/bluecoats in both orientations', () => {
  const asRed = customBattleScenario(1, 0, false, 1);
  assert.equal(asRed.factionA, 'Redcoats');
  assert.equal(flagKeyFor(asRed.id, 'a', asRed.factionA), 'redcoats');
  assert.equal(flagKeyFor(asRed.id, 'b', asRed.factionB), 'bluecoats');
  const asBlue = customBattleScenario(1, 0, true, 1);
  assert.equal(asBlue.factionA, 'Bluecoats');
  assert.equal(flagKeyFor(asBlue.id, 'a', asBlue.factionA), 'bluecoats');
  assert.equal(flagKeyFor(asBlue.id, 'b', asBlue.factionB), 'redcoats');
});

test('siege test sides and unknown factions fall back by side', () => {
  assert.equal(flagKeyFor(SIEGE.id, 'a', SIEGE.factionA), 'attackers');
  assert.equal(flagKeyFor(SIEGE.id, 'b', SIEGE.factionB), 'defenders');
  assert.equal(flagKeyFor('unknown', 'a', 'Some New Faction'), 'attackers');
  assert.equal(flagKeyFor('unknown', 'b', 'Some New Faction'), 'defenders');
});

test('faction matching is case-insensitive', () => {
  assert.equal(flagKeyFor('crecy', 'a', 'ENGLAND'), 'england');
  assert.equal(flagKeyFor('grunwald', 'b', 'teutonic order'), 'teutonic');
});

test('every FlagKey is reachable from a shipped scenario side', () => {
  const reached = new Set();
  for (const sc of ALL_SCENARIOS) {
    reached.add(flagKeyFor(sc.id, 'a', sc.factionA));
    reached.add(flagKeyFor(sc.id, 'b', sc.factionB));
  }
  const custom = customBattleScenario(1, 0, false, 1);
  reached.add(flagKeyFor(custom.id, 'a', custom.factionA));
  reached.add(flagKeyFor(custom.id, 'b', custom.factionB));
  assert.deepEqual([...reached].sort(), [...FLAG_KEYS].sort(),
    'no dead flag keys, and no scenario side resolves outside the union');
});
