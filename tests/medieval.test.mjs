// Medieval roster batch tests: data integrity for src/medieval.ts against
// the existing tables in src/data.ts (same direct-TS import pattern as
// combat.test.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MEDIEVAL_WEAPONS, MEDIEVAL_UNITS, MEDIEVAL_SCENARIOS, MEDIEVAL_HISTORY,
  MEDIEVAL_CHAPTER, MEDIEVAL_FACTION_IDS, FACTION_TRAITS,
  unitValue, POINTS, POINTS_BUDGET,
} from '../src/medieval.ts';
import { UNITS, WEAPONS, ARTILLERY } from '../src/data.ts';

const REQUIRED_UNITS = [
  'housecarl', 'fyrd', 'saxonArcher', 'normanKnight', 'normanArcher',
  'normanInfantry', 'schiltronSpearman', 'scotsArcher', 'scotsLightHorse',
  'englishManAtArms1346', 'longbowman', 'genoeseCrossbowman',
  'frenchKnight1346', 'frenchManAtArms1415', 'englishManAtArms1415',
  'teutonicBrother', 'polishKnight', 'lithuanianHorse', 'tatarAuxiliary',
  'czechMercenary', 'smolenskBanner',
  'harold', 'william', 'bruce', 'edwardII', 'edwardIII', 'blackPrince',
  'philipVI', 'jagiello', 'vytautas', 'ulrich', 'henryV',
  'frenchCommander1415',
];
const SCENARIO_IDS = ['hastings', 'bannockburn', 'crecy', 'grunwald', 'agincourt'];
const AI_PLANS = new Set(['advance', 'hold', 'defend', 'ambush', 'column',
  'escape', 'skirmish', 'flank', 'reserve', 'assault', 'raid',
  'counterattack', 'screen', 'decoy', 'ladder', 'wall']);
const FEATURE_KINDS = new Set(['wall', 'fence', 'woods', 'building', 'tent',
  'trench', 'redoubt', 'gate', 'bridge', 'campfire', 'rockpile', 'tower',
  'stakes', 'supply']);
const HATS = new Set(['helmet', 'shako', 'turban', 'cap', 'furcap',
  'tricorn', 'hood', 'janissary', 'none']);
const SHIELDS = new Set(['scutum', 'round', 'kite', 'pavise', 'none']);
const WEAPON_VISUALS = new Set(['spear', 'sword', 'falx', 'bow', 'crossbow',
  'musket', 'rifle', 'lance', 'axe', 'club', 'handgun']);

test('longbow weapon matches the design stats', () => {
  const lb = MEDIEVAL_WEAPONS.longbow;
  assert.ok(lb, 'longbow exists');
  assert.equal(lb.range, 210);
  assert.equal(lb.reload, 5.5);
  assert.equal(lb.penetration, .55);
  assert.ok(lb.range > WEAPONS.bow.range, 'outranges the war bow');
  assert.ok(lb.reload < WEAPONS.crossbow.reload / 2, 'far faster than a crossbow');
});

test('all required medieval units exist with sane, union-valid fields', () => {
  for (const id of REQUIRED_UNITS) assert.ok(MEDIEVAL_UNITS[id], `unit ${id}`);
  assert.ok(Object.keys(MEDIEVAL_UNITS).length >= REQUIRED_UNITS.length);
  for (const [id, d] of Object.entries(MEDIEVAL_UNITS)) {
    assert.ok(d.men > 0 && d.speed > 0, `${id} men/speed`);
    assert.ok(d.morale >= 40 && d.morale <= 100, `${id} morale ${d.morale}`);
    assert.ok(d.armor >= 0 && d.armor <= 1 && d.shield >= 0 && d.shield <= 1, `${id} protection`);
    assert.ok(HATS.has(d.hat), `${id} hat ${d.hat}`);
    assert.ok(SHIELDS.has(d.shieldType), `${id} shield ${d.shieldType}`);
    assert.ok(WEAPON_VISUALS.has(d.weapon), `${id} weapon visual ${d.weapon}`);
    assert.ok(d.formations.length > 0, `${id} formations`);
    assert.ok(d.note.length > 20, `${id} note`);
    if (d.missile) {
      assert.ok(WEAPONS[d.missile] || MEDIEVAL_WEAPONS[d.missile],
        `${id} missile ${d.missile} resolves`);
    }
    if (d.artillery) assert.ok(ARTILLERY[d.artillery], `${id} artillery ${d.artillery} resolves`);
    assert.ok(!(id in UNITS), `${id} does not shadow an existing unit id`);
  }
  // Longbowmen actually carry the longbow; schiltron uses square until a
  // schiltron formation exists in the engine.
  assert.equal(MEDIEVAL_UNITS.longbowman.missile, 'longbow');
  assert.ok(MEDIEVAL_UNITS.schiltronSpearman.formations.includes('square'));
  // Secondary commanders must not carry general:true (engine takes the
  // first general per side).
  assert.ok(!MEDIEVAL_UNITS.blackPrince.general);
  assert.ok(!MEDIEVAL_UNITS.vytautas.general);
});

test('five scenarios: refs resolve, one general per side, men totals sane', () => {
  assert.deepEqual(MEDIEVAL_SCENARIOS.map(s => s.id), SCENARIO_IDS);
  assert.equal(MEDIEVAL_CHAPTER, 'Britain, France and the North');
  for (const sc of MEDIEVAL_SCENARIOS) {
    const men = { a: 0, b: 0 };
    const generals = { a: 0, b: 0 };
    for (const spawn of sc.units) {
      const def = MEDIEVAL_UNITS[spawn.def] || UNITS[spawn.def];
      assert.ok(def, `${sc.id}: unit ref ${spawn.def} resolves`);
      assert.ok(spawn.side === 'a' || spawn.side === 'b', `${sc.id} side`);
      assert.ok(Math.abs(spawn.x) <= 220 && Math.abs(spawn.z) <= 160,
        `${sc.id}: ${spawn.def} inside field (${spawn.x},${spawn.z})`);
      if (spawn.plan) assert.ok(AI_PLANS.has(spawn.plan), `${sc.id} plan ${spawn.plan}`);
      if (spawn.formation) {
        assert.ok(def.formations.includes(spawn.formation),
          `${sc.id}: ${spawn.def} can form ${spawn.formation}`);
      }
      men[spawn.side] += def.men;
      if (def.general) generals[spawn.side]++;
    }
    assert.equal(generals.a, 1, `${sc.id} side a exactly one general`);
    assert.equal(generals.b, 1, `${sc.id} side b exactly one general`);
    assert.ok(men.a >= 400 && men.a <= 900, `${sc.id} side a men ${men.a}`);
    assert.ok(men.b >= 400 && men.b <= 900, `${sc.id} side b men ${men.b}`);
    for (const f of sc.features) assert.ok(FEATURE_KINDS.has(f.kind), `${sc.id} feature ${f.kind}`);
    for (const z of sc.zones) {
      assert.ok(['marsh', 'woods', 'rough', 'stream'].includes(z.kind), `${sc.id} zone ${z.kind}`);
    }
    assert.ok(sc.objective.textA.length > 20 && sc.objective.textB.length > 20, `${sc.id} objective text`);
    assert.ok(sc.signature.length > 20 && sc.aiNotes.length > 20, `${sc.id} briefing fields`);
    console.log(`[medieval] ${sc.id} ${sc.year}: ${sc.factionA} ${men.a} men vs ${sc.factionB} ${men.b} men, ${sc.units.length} units`);
  }
});

test('signature terrain is present per battle', () => {
  const byId = Object.fromEntries(MEDIEVAL_SCENARIOS.map(s => [s.id, s]));
  const hasMarsh = sc => sc.zones.some(z => z.kind === 'marsh');
  const hasStakes = sc => sc.features.some(f => f.kind === 'stakes');
  const hasWoods = sc => sc.features.some(f => f.kind === 'woods');
  assert.ok(hasMarsh(byId.hastings) && hasWoods(byId.hastings), 'Hastings ridge marsh + Weald');
  assert.ok(hasMarsh(byId.bannockburn) && hasStakes(byId.bannockburn) && byId.bannockburn.river, 'Bannockburn burn/marsh/pits');
  assert.ok(hasStakes(byId.crecy) && hasWoods(byId.crecy), 'Crecy pits + woods');
  assert.ok(hasStakes(byId.grunwald) && hasMarsh(byId.grunwald) && hasWoods(byId.grunwald), 'Grunwald pits/marsh/woods');
  assert.ok(hasMarsh(byId.agincourt) && hasStakes(byId.agincourt) && hasWoods(byId.agincourt), 'Agincourt mud/stakes/woods corridor');
  // Grunwald and Crecy field bombards.
  for (const id of ['crecy', 'grunwald']) {
    assert.ok(byId[id].units.some(sp => (MEDIEVAL_UNITS[sp.def] || {}).artillery === 'bombard'),
      `${id} has bombards`);
  }
});

test('history covers all five battles with uncertainty labelled', () => {
  assert.deepEqual(Object.keys(MEDIEVAL_HISTORY).sort(), [...SCENARIO_IDS].sort());
  for (const id of SCENARIO_IDS) {
    const h = MEDIEVAL_HISTORY[id];
    assert.equal(h.id, id);
    assert.ok(h.briefing.length >= 3, `${id} briefing paragraphs`);
    for (const field of ['hook', 'forces', 'whatHappened', 'whyItMatters',
      'aftermathWin', 'aftermathLose', 'uncertainty', 'dateLine',
      'placeLine', 'geography', 'deployment', 'compression']) {
      assert.ok(h[field] && h[field].length > 20, `${id} ${field}`);
    }
    assert.ok(h.commanders.a && h.commanders.b, `${id} commanders`);
    assert.ok(Object.keys(h.unitNotes).length >= 4, `${id} unit notes`);
  }
  assert.match(MEDIEVAL_HISTORY.hastings.uncertainty, /arrow/i);
  assert.match(MEDIEVAL_HISTORY.bannockburn.uncertainty, /disputed/i);
  assert.match(MEDIEVAL_HISTORY.crecy.uncertainty, /disputed/i);
  assert.match(MEDIEVAL_HISTORY.grunwald.uncertainty, /feigned|feint/i);
  assert.match(MEDIEVAL_HISTORY.agincourt.forces, /Curry/);
  assert.match(MEDIEVAL_HISTORY.agincourt.whatHappened, /prisoners killed/);
});

test('faction traits cover old and new factions with numeric mods', () => {
  const required = ['rome', 'dacia', 'wallachia', 'hungary', 'ottoman',
    'moldavia', 'romania1877', 'ottoman1877', 'angloSaxon', 'normandy',
    'scotland', 'england', 'france', 'poland', 'lithuania',
    'teutonicOrder', 'redcoats', 'bluecoats'];
  for (const id of required) {
    const f = FACTION_TRAITS[id];
    assert.ok(f, `faction ${id}`);
    assert.ok(f.name.length > 2 && f.traits.length >= 1, `${id} traits`);
    for (const t of f.traits) {
      assert.ok(t.label && t.detail.length > 20, `${id} trait text`);
      const mods = Object.entries(t.mods);
      assert.ok(mods.length >= 1, `${id} ${t.label} has mods`);
      for (const [k, v] of mods) assert.equal(typeof v, 'number', `${id} ${t.label} mod ${k} numeric`);
    }
  }
  for (const [scId, ids] of Object.entries(MEDIEVAL_FACTION_IDS)) {
    assert.ok(SCENARIO_IDS.includes(scId), `faction map ${scId}`);
    assert.ok(FACTION_TRAITS[ids.a] && FACTION_TRAITS[ids.b], `${scId} faction ids resolve`);
  }
});

test('unitValue follows the points formula and caps are exported', () => {
  for (const [id, d] of Object.entries({ ...UNITS, ...MEDIEVAL_UNITS })) {
    const v = unitValue(d);
    assert.ok(v >= 10 && v % 10 === 0, `${id} value ${v} rounded to 10s`);
  }
  assert.ok(unitValue(MEDIEVAL_UNITS.teutonicBrother) > unitValue(MEDIEVAL_UNITS.fyrd),
    'elite brother-knights cost more than fyrd');
  assert.ok(unitValue(MEDIEVAL_UNITS.longbowman) > unitValue(MEDIEVAL_UNITS.saxonArcher),
    'longbowmen cost more than saxon archers');
  // Formula spot check: fyrd 76 men, quality .85, armor .2, no multipliers.
  assert.equal(unitValue(MEDIEVAL_UNITS.fyrd),
    Math.round(76 * (0.7 + .85) * 1.2 / 10) * 10);
  assert.equal(POINTS_BUDGET, 1000);
  assert.equal(POINTS.budget, 1000);
  assert.equal(POINTS.maxUnits, 16);
  assert.equal(POINTS.minGenerals, 1);
  assert.equal(POINTS.artilleryCap, 3);
  console.log(`[medieval] values: fyrd=${unitValue(MEDIEVAL_UNITS.fyrd)} longbowman=${unitValue(MEDIEVAL_UNITS.longbowman)} teutonicBrother=${unitValue(MEDIEVAL_UNITS.teutonicBrother)} housecarl=${unitValue(MEDIEVAL_UNITS.housecarl)}`);
});
