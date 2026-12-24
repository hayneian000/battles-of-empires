// Medieval roster batch tests: data integrity for the western medieval
// era files + registry battles against the merged tables (direct-TS
// import pattern, via tests/data-helper.mjs for registry data).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MEDIEVAL_SCENARIOS, MEDIEVAL_HISTORY, REGISTRY } from './data-helper.mjs';
import { WESTERN_MEDIEVAL_UNITS as MEDIEVAL_UNITS } from '../src/data/units/western-medieval.ts';
import { WESTERN_MEDIEVAL_WEAPONS as MEDIEVAL_WEAPONS } from '../src/data/weapons/western-medieval.ts';
import { FACTION_TRAITS, MEDIEVAL_CHAPTER } from '../src/data/factions.ts';
import { unitValue, POINTS, POINTS_BUDGET } from '../src/data/points.ts';
import { UNITS } from '../src/data/units/index.ts';
import { ROMAN_UNITS } from '../src/data/units/roman.ts';
import { MEDIEVAL_UNITS as RO_MEDIEVAL_UNITS } from '../src/data/units/medieval.ts';
import { GUNPOWDER_UNITS } from '../src/data/units/gunpowder.ts';
import { DEPTH_UNITS } from '../src/data/units/depth.ts';
const NON_WESTERN_UNITS = { ...ROMAN_UNITS, ...RO_MEDIEVAL_UNITS, ...GUNPOWDER_UNITS, ...DEPTH_UNITS };
import { WEAPONS, ARTILLERY } from '../src/data/weapons/index.ts';
const MEDIEVAL_FACTION_IDS = Object.fromEntries(
  REGISTRY.westernIds.map(id => [id, REGISTRY.factionIds[id]]));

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
  'stakes', 'supply', 'hedge']); // hedge: spec s3.4 hedgerow bank
const HATS = new Set(['helmet', 'shako', 'turban', 'cap', 'furcap',
  'tricorn', 'hood', 'janissary', 'none']);
const SHIELDS = new Set(['scutum', 'round', 'kite', 'pavise', 'none']);
const WEAPON_VISUALS = new Set(['spear', 'pike', 'sword', 'falx', 'bow', 'crossbow',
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
    assert.ok(!(id in NON_WESTERN_UNITS), `${id} does not shadow a non-western unit id`);
  }
  // Longbowmen actually carry the longbow; schiltron formation list is the
  // runtime list (baked from the old core.ts patch).
  assert.equal(MEDIEVAL_UNITS.longbowman.missile, 'longbow');
  assert.deepEqual(MEDIEVAL_UNITS.schiltronSpearman.formations, ['schiltron', 'line', 'column'],
    'schiltron formations baked from the old core.ts patch (square removed)');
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
      assert.ok(['marsh', 'woods', 'rough', 'stream', 'mud'].includes(z.kind), `${sc.id} zone ${z.kind}`);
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
  assert.ok(byId.agincourt.zones.some(z => z.kind === 'mud') && !hasMarsh(byId.agincourt)
    && hasStakes(byId.agincourt) && hasWoods(byId.agincourt), 'Agincourt mud (not marsh)/stakes/woods corridor');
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

// ---- Western spec gate (empire-reference/specs-western.md, Dec 22) ----
// Geography/troops relationships that must survive compression, per
// battle. Coordinates are the spec's target deployment tables.
const byId = () => Object.fromEntries(MEDIEVAL_SCENARIOS.map(s => [s.id, s]));
const labels = sc => sc.features.map(f => f.label || '');
const spanX = units => Math.max(...units.map(u => u.x)) - Math.min(...units.map(u => u.x));

test('agincourt gate: funnel, villages, wider French, Henry in line (spec s1)', () => {
  const sc = byId().agincourt;
  // Funnel: wood inner edges wider at French (north) end than English.
  const woods = sc.features.filter(f => f.kind === 'woods');
  const westEdge = z => Math.max(...woods.filter(f => f.x < 0 && Math.abs(f.z - z) < 50).map(f => f.x + f.w / 2));
  const eastEdge = z => Math.min(...woods.filter(f => f.x > 0 && Math.abs(f.z - z) < 50).map(f => f.x - f.w / 2));
  const gapNorth = eastEdge(-95) - westEdge(-95);
  const gapSouth = eastEdge(75) - westEdge(75);
  console.log(`[agincourt gate] funnel gap north=${gapNorth}m south=${gapSouth}m`);
  assert.ok(gapNorth > gapSouth + 30, 'funnel narrows toward the English end');
  assert.ok(labels(sc).some(l => /Azincourt/.test(l) && sc.features.find(f => f.label === l).x < 0), 'Azincourt wood west');
  assert.ok(labels(sc).some(l => /Tramecourt/.test(l) && sc.features.find(f => f.label === l).x > 0), 'Tramecourt wood east');
  // Villages: Maisoncelle south behind English, Azincourt NW, Tramecourt
  // NE, and no centre-north village.
  const village = name => sc.features.find(f => f.label === name);
  assert.ok(village('Maisoncelle').z > 120, 'Maisoncelle behind English');
  assert.ok(village('Azincourt').x < -80 && village('Azincourt').z < -100, 'Azincourt NW');
  assert.ok(village('Tramecourt').x > 80 && village('Tramecourt').z < -100, 'Tramecourt NE');
  assert.ok(!sc.features.some(f => f.kind === 'building' && Math.abs(f.x) < 60 && f.z < -80),
    'no centre-north village');
  assert.ok(!sc.river, 'no river on the Agincourt field');
  assert.ok(sc.road.some(r => r.x1 === 0 && r.x2 === 0), 'Calais road N-S through defile');
  // French vanguard wider than the English line; horns forward at edges.
  const vanguard = sc.units.filter(u => u.def === 'frenchManAtArms1415' && u.z === -56);
  const englishLine = sc.units.filter(u => u.side === 'a' && u.z >= 45 && u.z <= 72);
  assert.ok(spanX(vanguard) > spanX(englishLine),
    `vanguard span ${spanX(vanguard)} wider than English ${spanX(englishLine)}`);
  const horns = sc.units.filter(u => /Mounted Horn/.test(u.name || ''));
  assert.equal(horns.length, 2);
  assert.ok(horns.every(u => u.z > -58 && Math.abs(u.x) >= 80), 'horns forward at wood edges');
  // Crossbows/guns behind the men-at-arms; rearguard behind that.
  const missile = sc.units.filter(u => u.side === 'b' && (u.def === 'crossbowman' || u.def === 'bombardCrewWest'));
  assert.ok(missile.every(u => u.z <= -100), 'French missile troops stuck behind');
  // Henry in the centre line, York east, Camoys west, stakes before wings.
  const henry = sc.units.find(u => u.def === 'henryV');
  assert.ok(Math.abs(henry.x) < 5 && henry.z >= 70 && henry.z <= 80, 'Henry in the line, not reserve');
  assert.ok(sc.units.some(u => /York/.test(u.name || '') && u.x > 0), 'York east/right');
  assert.ok(sc.units.some(u => /Camoys/.test(u.name || '') && u.x < 0), 'Camoys west/left');
  const stakes = sc.features.filter(f => f.kind === 'stakes');
  assert.equal(stakes.length, 2);
  assert.ok(stakes.every(f => f.z < 62 && Math.abs(f.x) >= 40), 'stakes before archer wings only');
  // Ian's maps (Dec 23): three battles in one line with archer wedges
  // between them, larger angled wings into the wood edges, no rear
  // archer echelon. Order west->east by x, compass not page-left.
  const named = re => sc.units.find(u => re.test(u.name || ''));
  const camoys = named(/Camoys.*Battle/), henryBattle = named(/Henry.*Battle/), york = named(/York.*Battle/);
  const wedgeW = sc.units.find(u => u.tag === 'agincourt-archer-wedge-west');
  const wedgeE = sc.units.find(u => u.tag === 'agincourt-archer-wedge-east');
  assert.ok(camoys.x < wedgeW.x && wedgeW.x < henryBattle.x && henryBattle.x < wedgeE.x && wedgeE.x < york.x,
    'west->east: Camoys, wedge, Henry, wedge, York');
  assert.ok(camoys.z === henryBattle.z && henryBattle.z === york.z, 'three battles in one line');
  assert.ok(wedgeW.z < camoys.z && wedgeE.z < york.z, 'wedges angled forward of the battle line');
  assert.ok(wedgeW.facing > 0.1 && wedgeE.facing < -0.1, 'wedges angled toward the centre');
  const wings = sc.units.filter(u => /agincourt-archer-wing/.test(u.tag || ''));
  assert.equal(wings.length, 6, 'three wing units per flank');
  assert.ok(wings.every(u => u.scale > wedgeW.scale), 'flank wings larger than the wedges');
  assert.ok(Math.max(...wings.map(u => Math.abs(u.x))) >= 68, 'wings reach into the wood edges');
  assert.ok(wings.filter(u => u.x < 0).every(u => u.facing > 0.1)
    && wings.filter(u => u.x > 0).every(u => u.facing < -0.1), 'wings angled forward/outward');
  const archersAll = sc.units.filter(u => u.def === 'longbowman');
  assert.ok(archersAll.every(u => u.z <= 66), 'no rear archer echelon behind the battles');
  assert.ok(stakes.find(f => f.x < 0).rot < 0 && stakes.find(f => f.x > 0).rot > 0,
    'stake lines angled with the wings, outer ends forward');
  // French successive lines: front Orleans/d'Albret/Boucicault,
  // Alencon main behind, crossbows west rear only, guns behind them.
  const orleans = named(/Orl/), boucicault = named(/Boucicault/), dalbret = named(/d.Albret/);
  assert.ok(orleans.x < 0 && boucicault.x > 0 && Math.abs(dalbret.x) < 5, 'front line Orleans W, dAlbret centre, Boucicault E');
  assert.ok(orleans.z === boucicault.z && dalbret.z < orleans.z, 'dAlbret with the front line');
  const main = sc.units.filter(u => /Alen/.test(u.name || ''));
  assert.ok(main.length >= 3 && main.every(u => u.z < orleans.z - 20), 'Alencon main battle behind the front');
  const crossbows = sc.units.filter(u => u.def === 'crossbowman');
  assert.ok(crossbows.length >= 1 && crossbows.every(u => u.x < 0 && u.z < main[0].z),
    'crossbowmen west rear only, behind the main battle');
  const guns = sc.units.find(u => u.def === 'bombardCrewWest');
  assert.ok(guns.z < Math.min(...crossbows.map(u => u.z)), 'guns behind the crossbowmen');
  const rearguard = sc.units.filter(u => u.def === 'frenchInfantry');
  assert.ok(rearguard.every(u => u.z < main[0].z), 'rearguard/valets behind the main battle');
  // Horns: Rambures west, Cligny de Brabant east, tagged for the AI
  // lane; the old Richemont/Vendome horn names are gone.
  const hornW = sc.units.find(u => u.tag === 'agincourt-horn-west');
  const hornE = sc.units.find(u => u.tag === 'agincourt-horn-east');
  assert.ok(/Rambures/.test(hornW.name) && hornW.x < -80, 'Rambures mounted horn west');
  assert.ok(/Cligny de Brabant/.test(hornE.name) && hornE.x > 80, 'Cligny de Brabant mounted horn east');
  assert.ok(!sc.units.some(u => /Richemont|Vend/.test(u.name || '')), 'no Richemont/Vendome horns');
  // Baggage + Maisoncelles south-west, baggage west of the village.
  const baggage = sc.features.find(f => f.label === 'English baggage');
  const maison = village('Maisoncelle');
  assert.ok(baggage.x < 0 && baggage.z > 120 && maison.x < 0 && maison.z > 120,
    'baggage and Maisoncelles south-west');
  assert.ok(baggage.x < maison.x, 'baggage west of Maisoncelles');
  // Archer-heavy English, French more men overall.
  const menOf = (side, defs) => sc.units.filter(u => u.side === side && defs.includes(u.def))
    .reduce((a, u) => a + (MEDIEVAL_UNITS[u.def] || UNITS[u.def]).men, 0);
  const archers = menOf('a', ['longbowman']);
  const menAtArms = menOf('a', ['englishManAtArms1415', 'henryV']);
  console.log(`[agincourt gate] archers=${archers} men-at-arms=${menAtArms} ratio=${(archers / menAtArms).toFixed(1)}:1`);
  assert.ok(archers / menAtArms >= 3.5, 'archer-heavy English composition');
  // Layout rework preserved the Dec 22 balance totals exactly.
  const totalMen = side => sc.units.filter(u => u.side === side)
    .reduce((a, u) => a + Math.round((MEDIEVAL_UNITS[u.def] || UNITS[u.def]).men * (u.scale || 1)), 0);
  assert.equal(totalMen('a'), 614, 'English men preserved');
  assert.equal(totalMen('b'), 791, 'French men preserved');
});

test('hastings spec: no crest fence, archers behind wall, named divisions (spec s2)', () => {
  const sc = byId().hastings;
  assert.ok(!sc.features.some(f => f.kind === 'fence'), 'no invented crest fence');
  const archers = sc.units.filter(u => u.def === 'saxonArcher');
  assert.ok(archers.every(u => u.z < -72), 'Saxon archers behind the shieldwall');
  const harold = sc.units.find(u => u.def === 'harold');
  assert.ok(Math.abs(harold.z + 72) <= 5, 'Harold in the centre line');
  for (const name of ['Breton', 'Norman', 'French'])
    assert.ok(sc.units.some(u => (u.name || '').includes(name)), `${name} division named`);
  assert.ok(labels(sc).some(l => /Telham/.test(l)), 'Telham labelled south');
  assert.ok(sc.river && sc.river[0].z1 >= 20, 'stream at the slope foot');
});

test('bannockburn spec: real W-E axis, burns flank, none bisected (spec s3)', () => {
  const sc = byId().bannockburn;
  const scots = sc.units.filter(u => u.side === 'a');
  const english = sc.units.filter(u => u.side === 'b');
  assert.ok(scots.every(u => u.x < 0 && Math.abs(u.facing - Math.PI / 2) < 0.01), 'Scots west facing east');
  assert.ok(english.every(u => u.x > 0 && Math.abs(u.facing + Math.PI / 2) < 0.01), 'English east facing west');
  assert.deepEqual(sc.river.filter(r => r.name).map(r => r.name),
    ['Bannock Burn', 'Pelstream Burn', 'River Forth'],
    'three named watercourses (meander chains)');
  // Every English spawn between the burns (south burn z at x, north burn).
  for (const u of english) {
    const t = (u.x + 170) / 360;
    const zSouth = 100 + (55 - 100) * t, zNorth = -100 + (-55 + 100) * t;
    assert.ok(u.z < zSouth - 5 && u.z > zNorth + 5, `${u.def} (${u.x},${u.z}) between burns`);
  }
  const camp = sc.features.find(f => /English camp/.test(f.label || ''));
  assert.ok(camp.x > 80, 'camp east with the army, same side of burns');
  assert.ok(labels(sc).some(l => /Stirling/.test(l) && sc.features.find(f => f.label === l).z < -100), 'Stirling NW');
  const keith = sc.units.find(u => /Keith/.test(u.name || ''));
  assert.ok(keith.x < -60 && keith.z > 50, 'Keith south-west');
  const welsh = sc.units.filter(u => u.def === 'englishArcher1314');
  assert.ok(welsh.every(u => u.z > 20), 'Welsh archers flank-offset, Keith-reachable');
});

test('crecy spec: English guns, anchors, three battles in depth (spec s4)', () => {
  const sc = byId().crecy;
  const guns = sc.units.filter(u => (MEDIEVAL_UNITS[u.def] || {}).artillery === 'bombard');
  assert.ok(guns.length >= 1 && guns.every(u => u.side === 'a'), 'bombards English, never French');
  assert.ok(sc.river && sc.river[0].x1 < -150, 'Maye down the west edge');
  const at = name => sc.features.find(f => (f.label || '').startsWith(name));
  assert.ok(at('Crécy').x < 0 && at('Crécy').z < 0, 'Crecy behind right flank');
  assert.ok(at('Wadicourt').x > 0 && at('Wadicourt').z < 0, 'Wadicourt behind left flank');
  assert.ok(at('Windmill').z < -80, 'windmill behind the line');
  assert.ok(labels(sc).some(l => /Wagon park/.test(l)), 'wagon park ringed behind');
  const prince = sc.units.find(u => u.def === 'blackPrince');
  const edward = sc.units.find(u => u.def === 'edwardIII');
  assert.ok(prince.x < 0 && edward.x < 0 && edward.z < prince.z, 'Edward reserve behind the Prince');
  const arundel = sc.units.filter(u => u.def === 'englishManAtArms1346' && u.x > 0);
  const princeMen = sc.units.filter(u => u.def === 'englishManAtArms1346' && u.x < 0);
  assert.ok(Math.min(...arundel.map(u => u.z)) < Math.max(...princeMen.map(u => u.z)) - 5,
    'Arundel battle back, Prince battle forward');
  assert.ok(sc.units.some(u => u.def === 'welshSpearman'), 'Welsh spearmen present');
  assert.ok(sc.road.every(r => r.z2 > 0), 'French road ends at slope foot, no through-road');
  assert.ok(!sc.features.some(f => f.kind === 'fence' && f.z > 0), 'no unexplained approach fences');
});

test('grunwald spec: labels, lake, Czech centre, Tatars open (spec s5)', () => {
  const sc = byId().grunwald;
  const at = name => sc.features.find(f => f.label === name);
  assert.ok(at('Grunwald').x < -100, 'Grunwald village west');
  assert.ok(at('Stębark').x > 100 && at('Stębark').z < -100, 'Stebark NE');
  assert.ok(at('Łodwigowo').z > 120, 'Lodwigowo south');
  assert.ok(labels(sc).some(l => /toward Grunwald/.test(l)), 'west woods label correct');
  assert.ok(labels(sc).some(l => /toward Stębark/.test(l)), 'NE woods label correct');
  assert.ok(labels(sc).some(l => /one chronicle/.test(l)), 'pits labelled one-chronicle');
  const czech = sc.units.filter(u => u.def === 'czechMercenary');
  assert.ok(czech.every(u => Math.abs(u.x) <= 25 && u.z < 55), 'Czech mercenaries centre');
  const tatars = sc.units.filter(u => u.def === 'tatarAuxiliary');
  const woods = sc.features.filter(f => f.kind === 'woods');
  assert.ok(tatars.every(u => !woods.some(f =>
    Math.abs(u.x - f.x) < f.w / 2 && Math.abs(u.z - f.z) < f.d / 2)), 'Tatars not in woods');
  assert.ok(sc.zones.some(z => z.kind === 'marsh' && z.x > 120 && z.z > 60), 'Lake Lubien marsh SE');
  assert.equal(sc.units.filter(u => u.def === 'smolenskBanner').length, 3, 'three Smolensk banners');
  const ulrich = sc.units.find(u => u.def === 'ulrich');
  assert.ok(ulrich.z > -100, 'Ulrich reserve off the wagon fence');
  assert.ok(sc.road.every(r => Math.min(r.x1, r.x2) > 100), 'edge road only, no diagonal through-road');
});
