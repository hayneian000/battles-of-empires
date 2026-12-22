// Height-profile geography audit (Dec 21 2026): the pure profiles in
// src/heightmap.ts must keep the historically right side uphill -
// Agincourt/Plevna/Hastings were inverted by generic procedural hills,
// and Grunwald must stay near-flat (no fake 12m hill). groundH layers
// terrain-kind shaping on profileHeight; these pin the profile branch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HEIGHT_PROFILES, profileHeight } from '../src/heightmap.ts';

const h = (id, x, z) => profileHeight(x, z, HEIGHT_PROFILES[id]);

test('agincourt: English end above the mid-field dip, French end not higher', () => {
  const english = h('agincourt', 0, 72);
  const dip = h('agincourt', 0, 0);
  const french = h('agincourt', 0, -82);
  console.log(
    `[heightmap agincourt] english(0,72)=${english.toFixed(2)}m ` +
    `dip(0,0)=${dip.toFixed(2)}m french(0,-82)=${french.toFixed(2)}m`,
  );
  assert.ok(english > dip,
    `English end ${english}m should stand above mid-field dip ${dip}m`);
  assert.ok(french <= english,
    `French end ${french}m should not be higher than English end ${english}m`);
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
  const harold = h('hastings', 0, -86);
  const foot = h('hastings', 0, 20);
  const valley = h('hastings', 0, 38);
  const william = h('hastings', 0, 108);
  const telham = h('hastings', 150, 108);
  console.log(
    `[heightmap hastings] crest(0,-72)=${crest.toFixed(2)}m ` +
    `crestW(-94,-72)=${crestW.toFixed(2)}m crestE(94,-72)=${crestE.toFixed(2)}m ` +
    `harold(0,-86)=${harold.toFixed(2)}m foot(0,20)=${foot.toFixed(2)}m ` +
    `valley(0,38)=${valley.toFixed(2)}m william(0,108)=${william.toFixed(2)}m ` +
    `telhamFarms(150,108)=${telham.toFixed(2)}m`,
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
  assert.ok(crest > telham + 3,
    `Senlac crest ${crest}m should remain the high ground over Telham ${telham}m`);
});

test('grunwald: near-flat, no fake hill', () => {
  let min = Infinity, max = -Infinity;
  for (let x = -220; x <= 220; x += 2) {
    for (let z = -160; z <= 160; z += 2) {
      const v = h('grunwald', x, z);
      min = Math.min(min, v); max = Math.max(max, v);
    }
  }
  console.log(
    `[heightmap grunwald] field range ${min.toFixed(2)}m .. ${max.toFixed(2)}m ` +
    `(relief ${(max - min).toFixed(2)}m)`,
  );
  assert.ok(max - min < 3,
    `Grunwald relief ${max - min}m should stay under 3m`);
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
// Medieval scenarios (bannockburn/crecy) live in src/medieval.ts, owned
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

test('crecy: gentle slope, west steeper than east, windmill highest', () => {
  const men = h('crecy', 0, -52), bowW = h('crecy', -76, -44), bowE = h('crecy', 76, -44);
  const edward = h('crecy', 0, -94), windmill = h('crecy', 0, -112);
  const pits = h('crecy', 0, -18), valley = h('crecy', 0, 28), knights = h('crecy', 0, 76);
  console.log(`[heightmap crecy] men=${men.toFixed(2)} bowW=${bowW.toFixed(2)} bowE=${bowE.toFixed(2)} edward=${edward.toFixed(2)} windmill=${windmill.toFixed(2)} pits=${pits.toFixed(2)} valley=${valley.toFixed(2)} knights=${knights.toFixed(2)}`);
  assert.ok(windmill > edward && edward > men, 'windmill lookout above the front line');
  assert.ok(bowW > bowE + 0.5, 'west/right wing higher and steeper than east/left');
  assert.ok(men - knights >= 4 && men - knights <= 9,
    `drop ${men - knights}m gentle (was ~12.6m)`);
  assert.ok(valley < pits - 2, 'Vallee des Clercs dip in front of the position');
});

test('bannockburn: Scots terrace above the wet Carse, Bruce not in a dip', () => {
  const schiltron = h('bannockburn', -28, -40), bruce = h('bannockburn', 0, -100);
  const knights = h('bannockburn', 0, 34), foot = h('bannockburn', -78, 86);
  const camp = h('bannockburn', 70, 128);
  console.log(`[heightmap bannockburn] schiltron=${schiltron.toFixed(2)} bruce=${bruce.toFixed(2)} knights=${knights.toFixed(2)} foot=${foot.toFixed(2)} camp=${camp.toFixed(2)}`);
  assert.ok(schiltron > knights + 2, 'gentle Scots downhill attack');
  assert.ok(schiltron - knights < 6, 'terrace, not a hill assault');
  assert.ok(bruce >= schiltron, 'Bruce behind his reserve, not below it');
  assert.ok(camp < foot && foot < knights, 'English camp lowest, on the Carse');
});
