// Height-profile geography audit (Dec 21 2026): the pure profiles in
// src/heightmap.ts must keep the historically right side uphill -
// Agincourt/Plevna/Hastings were inverted by generic procedural hills,
// and Grunwald must stay near-flat (no fake 12m hill). groundH layers
// terrain-kind shaping on profileHeight; these pin the profile branch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HEIGHT_PROFILES, profileHeight } from '../src/heightmap.ts';

const h = (id, x, z) => profileHeight(x, z, HEIGHT_PROFILES[id]);

test('agincourt: gentle rises both ends, shallow dip, no hill (spec s1)', () => {
  // specs-western.md s1.2 target transect: Maisoncelle ~3.4, English
  // line ~3.0, stakes ~2.6, dip ~1.2, French vanguard ~2.8, rear ~3.2,
  // nothing above ~3.5 on the open field.
  const maisoncelle = h('agincourt', 0, 145);
  const english = h('agincourt', 0, 70);
  const stakes = h('agincourt', 0, 52);
  const dip = h('agincourt', 0, 0);
  const vanguard = h('agincourt', 0, -58);
  const rear = h('agincourt', 0, -110);
  console.log(
    `[heightmap agincourt] maisoncelle=${maisoncelle.toFixed(2)}m english=${english.toFixed(2)}m ` +
    `stakes=${stakes.toFixed(2)}m dip=${dip.toFixed(2)}m vanguard=${vanguard.toFixed(2)}m rear=${rear.toFixed(2)}m`,
  );
  assert.ok(english > dip + 0.8, 'English centre above the dip, not the lowest ground');
  assert.ok(vanguard > dip + 0.8, 'French vanguard on its own gentle rise');
  assert.ok(Math.abs(english - vanguard) < 0.8, 'both ends comparable rises, neither a hill');
  assert.ok(rear > vanguard, 'French rear slightly above vanguard');
  assert.ok(maisoncelle > english, 'Maisoncelle rise behind the English line');
  assert.ok(stakes < english && stakes > dip, 'stake line on the forward slope');
  // Final French approach slightly uphill into the press.
  assert.ok(english - dip >= 0.8 && english - dip <= 2.2, 'approach rise gentle, not a slope defence');
  let max = -Infinity;
  for (let x = -100; x <= 100; x += 2)
    for (let z = -160; z <= 160; z += 2) max = Math.max(max, h('agincourt', x, z));
  assert.ok(max < 3.9, `open-field max ${max}m stays low (spec ~3.5)`);
});

test('plevna: redoubt hill above the assault start', () => {
  const redoubt = h('plevna', 0, 86);
  const assault = h('plevna', 0, -60);
  console.log(
    `[heightmap plevna] redoubt(0,86)=${redoubt.toFixed(2)}m ` +
    `assault(0,-60)=${assault.toFixed(2)}m`,
  );
  assert.ok(redoubt > assault,
    `redoubt hill ${redoubt}m should stand above assault start ${assault}m`);
});

test('hastings: Senlac crest reads as a hill above the marsh foot', () => {
  const crest = h('hastings', 0, -72);
  const crestW = h('hastings', -94, -72);
  const crestE = h('hastings', 94, -72);
  const harold = h('hastings', 0, -75);
  const foot = h('hastings', 0, 20);
  const valley = h('hastings', 0, 38);
  const william = h('hastings', 0, 108);
  const telham = h('hastings', 118, 118);
  console.log(
    `[heightmap hastings] crest(0,-72)=${crest.toFixed(2)}m ` +
    `crestW(-94,-72)=${crestW.toFixed(2)}m crestE(94,-72)=${crestE.toFixed(2)}m ` +
    `harold(0,-75)=${harold.toFixed(2)}m foot(0,20)=${foot.toFixed(2)}m ` +
    `valley(0,38)=${valley.toFixed(2)}m william(0,108)=${william.toFixed(2)}m ` +
    `telham(118,118)=${telham.toFixed(2)}m`,
  );
  // Readable relief, not the old ~5m uniform ramp (audit scale ~11m).
  assert.ok(crest - foot >= 8,
    `crest ${crest}m should stand >=8m above slope foot ${foot}m`);
  assert.ok(foot < 1.5, `marsh/stream foot ${foot}m should be valley-low`);
  // West (Breton-facing) wing lower and gentler than east, per audit.
  assert.ok(crestE - crestW >= 1,
    `east crest ${crestE}m should stand above west crest ${crestW}m`);
  const dropW = crestW - h('hastings', -94, 20);
  const dropE = crestE - h('hastings', 94, 20);
  assert.ok(dropW < dropE,
    `west drop ${dropW}m should be gentler than east drop ${dropE}m`);
  // Slope break below the crest: mid-slope gradient beats both the
  // crest plateau gradient and the concave foot gradient.
  const grad = (z1, z2) => (h('hastings', 0, z1) - h('hastings', 0, z2)) / (z2 - z1);
  assert.ok(grad(-40, -16) > grad(-84, -60) * 2,
    `mid-slope gradient ${grad(-40, -16)} should dwarf crest gradient ${grad(-84, -60)}`);
  assert.ok(grad(-40, -16) > grad(8, 32) * 2,
    `mid-slope gradient ${grad(-40, -16)} should dwarf foot gradient ${grad(8, 32)}`);
  // Harold on the crest, not in a dip behind it.
  assert.ok(harold >= crest - 0.5,
    `Harold ${harold}m should not sit below the crest ${crest}m`);
  // Telham Hill opposite, south-east: a real opposing rise, still
  // below Senlac (was -4.0m, the lowest ground on the field).
  assert.ok(telham > valley + 4,
    `Telham farms ${telham}m should rise above valley ${valley}m`);
  assert.ok(william > valley + 2,
    `William ${william}m should stand on the Telham rise above valley ${valley}m`);
  assert.ok(crest > telham + 1,
    `Senlac crest ${crest}m should remain the high ground over Telham ${telham}m`);
  assert.ok(telham > 7, `Telham rise ${telham}m is a real hill (spec h~8-10)`);
});

test('grunwald: rolling near-flat, Order rise small, knoll viewpoint (spec s5)', () => {
  // specs-western.md s5: Order line h~3-4, allied line h~1.5-2.5,
  // Jagiełło knoll h~4, no dominant hill (was a 12m Crécy transplant).
  const order = h('grunwald', 0, -56), allies = h('grunwald', 0, 62);
  const knoll = h('grunwald', -20, 116);
  let min = Infinity, max = -Infinity;
  for (let x = -220; x <= 220; x += 2) {
    for (let z = -160; z <= 160; z += 2) {
      const v = h('grunwald', x, z);
      min = Math.min(min, v); max = Math.max(max, v);
    }
  }
  console.log(
    `[heightmap grunwald] order=${order.toFixed(2)}m allies=${allies.toFixed(2)}m knoll=${knoll.toFixed(2)}m ` +
    `field range ${min.toFixed(2)}m .. ${max.toFixed(2)}m (relief ${(max - min).toFixed(2)}m)`,
  );
  assert.ok(order > allies && order - allies < 2.5, 'Order chosen ground is a gentle rise only');
  assert.ok(knoll > allies + 0.8, 'Jagiełło knoll is a viewpoint over the allied line');
  assert.ok(max < 4.5, `no point is a hill (max ${max}m)`);
  assert.ok(max - min < 5.5, `Grunwald relief ${max - min}m stays rolling, not a ridge`);
});

test('all profiles finite over the battlefield grid', () => {
  for (const [id, profile] of Object.entries(HEIGHT_PROFILES)) {
    let samples = 0;
    for (let x = -220; x <= 220; x += 2) {
      for (let z = -160; z <= 160; z += 2) {
        const v = profileHeight(x, z, profile);
        assert.ok(Number.isFinite(v), `${id} non-finite at (${x},${z})`);
        samples++;
      }
    }
    console.log(`[heightmap ${id}] ${samples} samples, all finite`);
  }
});

// ---- Geography batch 2: shaped heights (groundH branch) + profiles ----
// Medieval scenarios (bannockburn/crecy) live in src/data/battles/, owned
// elsewhere; their height profiles are pinned here, their feature/unit
// geography is not editable from this branch.
import { shapedHeight } from '../src/heightmap.ts';
const shaped = (id, kind, x, z, zones = [], river = undefined) =>
  shapedHeight(x, z, h(id, x, z), kind, zones, river);

test('posada: gorge cross-section, ambushers high over a narrow floor', () => {
  const road = shaped('posada', 'pass', 0, 0);
  const floorEdge = shaped('posada', 'pass', 16, 0);
  const rockpile = shaped('posada', 'pass', 46, 0);
  const archer = shaped('posada', 'pass', 58, 0);
  const edge = shaped('posada', 'pass', 220, 0);
  console.log(`[heightmap posada] road=${road.toFixed(2)} floorEdge=${floorEdge.toFixed(2)} rockpile=${rockpile.toFixed(2)} archer=${archer.toFixed(2)} edge=${edge.toFixed(2)}`);
  assert.ok(Math.abs(floorEdge - road) < 1, '32m flat floor');
  assert.ok(archer - road >= 15 && archer - road <= 26,
    `ambush bench ${archer - road}m over road (was ~7m)`);
  assert.ok(rockpile - road >= 8 && rockpile - road <= 16, 'rockfall lip above road');
  assert.ok(edge < 45, `map edge ${edge}m capped (was ~518m)`);
  // Slope floor->bench is unclimbable-steep, not a valley side.
  assert.ok((archer - floorEdge) / 42 > 0.35, 'gorge wall gradient');
});

test('sarmizegetusa: stepped terraces, summit does not dip behind south wall', () => {
  const romans = shaped('sarmizegetusa', 'fortress', 0, 78);
  const lower = shaped('sarmizegetusa', 'fortress', -30, -70);
  const wall = shaped('sarmizegetusa', 'fortress', -30, -88);
  const citadel = shaped('sarmizegetusa', 'fortress', -30, -118);
  const northWall = shaped('sarmizegetusa', 'fortress', -30, -136);
  const sanctuary = shaped('sarmizegetusa', 'fortress', 110, -108);
  console.log(`[heightmap sarmizegetusa] romans=${romans.toFixed(2)} lower=${lower.toFixed(2)} wall=${wall.toFixed(2)} citadel=${citadel.toFixed(2)} northWall=${northWall.toFixed(2)} sanctuary=${sanctuary.toFixed(2)}`);
  assert.ok(romans < lower && lower < wall, 'two terrace steps up');
  assert.ok(citadel >= wall, 'citadel is the summit, no northward dip');
  assert.ok(northWall >= wall - 0.5, 'north wall not in a hollow');
  assert.ok(sanctuary >= citadel - 1, 'sanctuary terrace at citadel height');
});

test('targoviste: flat camp plain, foothill rise to the north', () => {
  const river = [{ x1: 185, z1: 160, x2: 168, z2: 20, width: 12 },
                 { x1: 168, z1: 20, x2: 178, z2: -120, width: 12 }];
  const vlad = shaped('targoviste', 'camp', -60, -138);
  const tent = shaped('targoviste', 'camp', 24, -55);
  const centre = shaped('targoviste', 'camp', 0, 30);
  const ialomita = shaped('targoviste', 'camp', 173, 20, [], river);
  console.log(`[heightmap targoviste] vlad=${vlad.toFixed(2)} tent=${tent.toFixed(2)} centre=${centre.toFixed(2)} ialomita=${ialomita.toFixed(2)}`);
  assert.ok(Math.abs(centre) < 1 && Math.abs(tent) < 1, 'camp on a plain, no invented knoll');
  assert.ok(vlad > centre + 1.5, 'Vlad starts on the northern foothill rise');
  assert.ok(ialomita < centre - 0.5, 'Ialomita carved below the plain');
});

test('crecy: gentle slope, west steeper than east, windmill highest (spec s4)', () => {
  // specs-western.md s4: windmill h~8 highest, English line h~6-7,
  // pits h~5, Vallee des Clercs h~1.5-2, French foot h~0.5-2.
  const prince = h('crecy', -55, -38), arundel = h('crecy', 42, -52);
  const bowW = h('crecy', -92, -40), bowE = h('crecy', 92, -48);
  const edward = h('crecy', -55, -82), windmill = h('crecy', -30, -100);
  const pits = h('crecy', 0, -18), valley = h('crecy', 0, 25), knights = h('crecy', 0, 76);
  console.log(`[heightmap crecy] windmill=${windmill.toFixed(2)} edward=${edward.toFixed(2)} prince=${prince.toFixed(2)} arundel=${arundel.toFixed(2)} bowW=${bowW.toFixed(2)} bowE=${bowE.toFixed(2)} pits=${pits.toFixed(2)} valley=${valley.toFixed(2)} knights=${knights.toFixed(2)}`);
  assert.ok(windmill > edward && edward > prince, 'windmill lookout above reserve above front line');
  assert.ok(windmill > 7.5, 'windmill is the highest point, not in a dip');
  assert.ok(bowW > bowE + 0.5, 'west/right wing higher and steeper than east/left');
  assert.ok(prince - knights >= 4 && prince - knights <= 8,
    `drop ${prince - knights}m gentle (was ~12.6m)`);
  assert.ok(valley < pits - 2, 'Vallee des Clercs dip in front of the position');
});

test('bannockburn: Scots terrace west above wet Carse east (spec s3)', () => {
  // Rotated Day-2 axis: Scots west facing east. specs-western.md s3:
  // schiltrons h~3-4.5, English knights h~0.8-2.3, carse near flat.
  const schiltron = h('bannockburn', -55, -15), bruce = h('bannockburn', -95, 0);
  const knights = h('bannockburn', 35, 0), foot = h('bannockburn', 80, 0);
  const camp = h('bannockburn', 125, 20);
  console.log(`[heightmap bannockburn] schiltron=${schiltron.toFixed(2)} bruce=${bruce.toFixed(2)} knights=${knights.toFixed(2)} foot=${foot.toFixed(2)} camp=${camp.toFixed(2)}`);
  assert.ok(schiltron > knights + 0.8, 'gentle Scots downhill attack eastward');
  assert.ok(schiltron - knights < 3, 'terrace, not a hill assault');
  assert.ok(bruce >= schiltron, 'Bruce reserve not in a dip');
  assert.ok(camp < foot && foot < knights, 'English camp lowest, on the Carse');
});
