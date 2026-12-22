// Terrain heightfield tests: finite everywhere, hill worth fighting for,
// variant features (ridge / valley) actually present.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { terrainHeight } from '../src/ballistics.ts';

const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;

test('terrainHeight is finite and sane over the whole battlefield, all variants', () => {
  for (const variant of [0, 1, 2]) {
    let min = Infinity, max = -Infinity, samples = 0;
    for (let x = -220; x <= 220; x += 2) {
      for (let z = -160; z <= 160; z += 2) {
        const h = terrainHeight(x, z, variant);
        assert.ok(Number.isFinite(h), `variant ${variant} non-finite at (${x},${z})`);
        min = Math.min(min, h); max = Math.max(max, h); samples++;
      }
    }
    console.log(
      `[terrain v${variant}] ${samples} samples, height range ${min.toFixed(1)}m .. ${max.toFixed(1)}m`,
    );
    // A battlefield, not the Alps or a sinkhole: relief a general can read.
    assert.ok(min > -15 && max < 25,
      `variant ${variant} relief ${min}..${max} outside sane bounds`);
    assert.ok(max - min > 5, `variant ${variant} should have real relief, got ${max - min}m`);
  }
});

test('the main hill stands above both deployment zones, all variants', () => {
  for (const variant of [0, 1, 2]) {
    const hill = [], deployment = [];
    for (let x = -220; x <= 220; x += 4) {
      for (let z = -160; z <= 160; z += 4) {
        const h = terrainHeight(x, z, variant);
        if (Math.hypot(x + 55, z + 28) <= 30) hill.push(h); // around (-55,-28)
        if (Math.abs(z) >= 120 && Math.abs(z) <= 150) deployment.push(h);
      }
    }
    const hillMean = mean(hill), depMean = mean(deployment);
    const peak = terrainHeight(-55, -28, variant);
    console.log(
      `[terrain v${variant}] hill mean=${hillMean.toFixed(1)}m, peak=${peak.toFixed(1)}m, ` +
      `deployment zones mean=${depMean.toFixed(1)}m`,
    );
    assert.ok(hillMean > depMean + 3,
      `variant ${variant}: hill ${hillMean}m should stand >3m over deployment ${depMean}m`);
    assert.ok(peak > depMean + 3,
      `variant ${variant}: hill peak ${peak}m should dominate deployment ${depMean}m`);
  }
});

test('variants differ as advertised: northern ridge (1), central valley (2)', () => {
  const ridgeNorth = terrainHeight(0, -120, 1);
  const rollingNorth = terrainHeight(0, -120, 0);
  const valleyCentre = terrainHeight(0, 0, 2);
  const rollingCentre = terrainHeight(0, 0, 0);
  console.log(
    `[terrain variants] north edge ridge=${ridgeNorth.toFixed(1)}m vs rolling=${rollingNorth.toFixed(1)}m; ` +
    `centre valley=${valleyCentre.toFixed(1)}m vs rolling=${rollingCentre.toFixed(1)}m`,
  );
  assert.ok(ridgeNorth > rollingNorth + 3,
    `ridge variant should raise the north (${ridgeNorth} vs ${rollingNorth})`);
  assert.ok(valleyCentre < rollingCentre - 2,
    `valley variant should cut the centre (${valleyCentre} vs ${rollingCentre})`);
});

// ---- Geography batch 2: scenario geography (final, post-flip coords) ----
// scenarios.ts is pure data, so deployments/features/rivers can be pinned
// in node. Heights use shapedHeight exactly as groundH layers it.
import { SCENARIOS } from './data-helper.mjs';
import { HEIGHT_PROFILES, profileHeight, shapedHeight, distToSegment } from '../src/heightmap.ts';

const sc = (id) => SCENARIOS.find(s => s.id === id);
const H = (id, x, z) => {
  const s = sc(id);
  return shapedHeight(x, z, profileHeight(x, z, HEIGHT_PROFILES[id]),
    s.terrainKind, s.zones, s.river);
};
const named = (id, frag) => sc(id).units.filter(u => (u.name || '').includes(frag));
const feat = (id, frag) => sc(id).features.filter(f => (f.label || '').includes(frag));

test('targoviste: Vlad raids from the north, camp south of town, Ialomita east', () => {
  const s = sc('targoviste');
  const vlad = s.units.find(u => u.tag === 'general' && u.side === 'a');
  const tent = s.features.find(f => f.tag === 'sultanTent');
  const town = feat('targoviste', 'Târgoviște edge')[0];
  console.log(`[geo targoviste] vlad=(${vlad.x},${vlad.z}) tent=(${tent.x},${tent.z}) town=(${town.x},${town.z}) H vlad=${H('targoviste', vlad.x, vlad.z).toFixed(2)} camp=${H('targoviste', 0, 30).toFixed(2)}`);
  assert.ok(vlad.z < -110, 'Vlad starts north of the camp (mountain side)');
  assert.ok(Math.abs(vlad.facing - Math.PI) < 0.01, 'Vlad faces south into the camp');
  assert.ok(tent.z > vlad.z + 50 && town.z < tent.z, 'camp south of the capital');
  assert.ok(named('targoviste', 'Galeș')[0].z > 120, 'Gales second force from the south');
  assert.ok(s.river.every(r => r.x1 > 150 && r.x2 > 150), 'Ialomita down the east edge');
  assert.equal(feat('targoviste', 'palisade').length, 0, 'no pre-built palisade');
  assert.ok(s.objective.textA.includes('out north'), 'exit is north, back to the hills');
  assert.ok(H('targoviste', vlad.x, vlad.z) > H('targoviste', 0, 30) + 1.5);
});

test('sarmizegetusa: sanctuary east outside walls, Dacians inside, settlement west', () => {
  const s = sc('sarmizegetusa');
  const sanctuary = feat('sarmizegetusa', 'Sanctuary')[0];
  const warriors = s.units.filter(u => u.def === 'dacianWarrior');
  console.log(`[geo sarmizegetusa] sanctuary=(${sanctuary.x},${sanctuary.z}) warriors z=${warriors.map(u => u.z).join(',')} H citadel=${H('sarmizegetusa', -30, -118).toFixed(2)} romans=${H('sarmizegetusa', 0, 78).toFixed(2)}`);
  assert.ok(sanctuary.x > 55, 'sacred zone east of the east wall, outside');
  assert.ok(warriors.every(u => u.z < -88 && u.x > -115 && u.x < 55),
    'Dacian main line inside the fortress');
  assert.ok(feat('sarmizegetusa', 'Terraced settlement').some(f => f.x < -130),
    'civil settlement terraces west');
  assert.ok(feat('sarmizegetusa', 'Circumvallation').length >= 2);
  assert.ok(named('sarmizegetusa', 'Eastern column')[0].x > 120, 'enveloping east column');
  assert.ok(H('sarmizegetusa', -30, -118) > H('sarmizegetusa', 0, 78) + 10,
    'terraced climb to the citadel');
});

test('posada: both ends barricaded, stream and bent track, guards south', () => {
  const s = sc('posada');
  const barricades = feat('posada', 'Barricade');
  console.log(`[geo posada] barricades z=${barricades.map(f => f.z).join(',')} H archer=${H('posada', 58, 0).toFixed(2)} road=${H('posada', 0, 0).toFixed(2)}`);
  assert.ok(barricades.some(f => f.z < -90) && barricades.some(f => f.z > 130),
    'north exit and south entry both blocked');
  assert.ok(feat('posada', 'Abatis').some(f => f.z > -20 && f.z < 80),
    'mid-pass abatis segments the column');
  assert.ok(s.river.every(r => r.x1 > 0 && r.x2 > 0), 'stream east of the track');
  assert.ok(Math.max(...s.road.flatMap(r => [Math.abs(r.x1), Math.abs(r.x2)])) >= 10,
    'road bends with pinch points');
  assert.ok(s.units.filter(u => u.side === 'a' && u.hidden && u.z > 120).length >= 2,
    'hidden guard closing the south end');
  assert.ok(H('posada', 58, 0) - H('posada', 0, 0) >= 15, 'ambushers high over road');
});

test('rovine: river is the valley axis, camp stakes south, Serbian vassals', () => {
  const s = sc('rovine');
  console.log(`[geo rovine] river x=${s.river.map(r => r.x1).join(',')} H line=${H('rovine', 0, -66).toFixed(2)} marsh=${H('rovine', -30, 0).toFixed(2)}`);
  assert.ok(s.river.every(r => r.x1 > 110 && r.x2 > 110),
    'river runs N-S down the east side, not across the approach');
  assert.ok(s.features.filter(f => f.kind === 'stakes').every(f => f.z > 120),
    'only fortified position is the sultan camp, behind Bayezid');
  assert.ok(named('rovine', 'Serbian vassals')[0].side === 'b');
  assert.ok(feat('rovine', 'Scorched village')[0].z < -110);
  const lineInMarsh = s.zones.some(z => z.kind === 'marsh' &&
    Math.hypot(0 - z.x, -66 - z.z) < z.r);
  assert.ok(!lineInMarsh, 'Wallachian line on firm ground north of marsh patches');
  assert.ok(H('rovine', 0, -66) - H('rovine', -30, 0) < 2,
    'firm ground, not an accidental ridge');
});

test('vaslui: decoy in valley centre, Szekely centre, buglers behind Ottomans', () => {
  const s = sc('vaslui');
  const decoy = s.units.find(u => u.tag === 'decoy');
  const szekely = named('vaslui', 'Székely');
  const buglers = named('vaslui', 'Hidden buglers')[0];
  const boyars = s.units.filter(u => u.def === 'boyarCavalry' && u.hidden);
  console.log(`[geo vaslui] decoy z=${decoy.z} szekely z=${szekely.map(u => u.z).join(',')} buglers z=${buglers.z} H line=${H('vaslui', 0, -70).toFixed(2)} decoy=${H('vaslui', 0, 12).toFixed(2)} stefan=${H('vaslui', 0, -104).toFixed(2)}`);
  assert.ok(decoy.z > -20 && decoy.z < 30, 'musicians in the middle of the valley');
  assert.ok(szekely.length === 2 && szekely.every(u => u.z < decoy.z && u.z > -40),
    'Szekely/professional centre between decoy and main line');
  assert.ok(buglers.z > 100 && buglers.hidden, 'buglers concealed behind Ottoman front');
  assert.ok(boyars.every(u => s.zones.some(z => z.kind === 'woods' &&
    Math.hypot(u.x - z.x, u.z - z.z) < z.r)), 'hidden boyars inside the woods');
  const barlad = s.river.filter(r => r.x1 > 140);
  assert.ok(barlad.length > 1
    && Math.max(...barlad.flatMap(r => [r.z1, r.z2]))
      - Math.min(...barlad.flatMap(r => [r.z1, r.z2])) > 200,
    'Barlad runs N-S along the east edge');
  assert.ok(feat('vaslui', 'bridgehead')[0].z > 0, 'stakes at the fortified bridge');
  assert.ok(H('vaslui', 0, -104) >= H('vaslui', 0, -70) - 0.5,
    'Stefan on the rim, not in a dip behind his line');
  assert.ok(H('vaslui', -150, -30) > H('vaslui', 0, 12) + 2,
    'forested hills stand over the marshy bowl');
});

test('calugareni: Kiraly reserve, Singureni bridge, east ford, Calnistea', () => {
  const s = sc('calugareni');
  const kiraly = named('calugareni', 'Kiraly');
  const hasan = named('calugareni', 'Hasan')[0];
  const mehmet = named('calugareni', 'Mehmet')[0];
  // Lane D: the eastern ford is an authored ford sill in the deep
  // Neajlov (was a gap between segments), not dry land.
  const fordSeg = s.river.find(r => r.ford
    && distToSegment(132, 14, r.x1, r.z1, r.x2, r.z2) < r.width * 0.62);
  const fordClear = !!fordSeg && fordSeg.depth <= 0.6
    && s.river.every(r => r.ford || (r.depth ?? 0) <= 1.1
      || distToSegment(132, 14, r.x1, r.z1, r.x2, r.z2) >= r.width * 0.62);
  console.log(`[geo calugareni] kiraly=${kiraly.map(u => `(${u.x},${u.z})`).join(' ')} hasan x=${hasan.x} mehmet x=${mehmet.x} H guns=${H('calugareni', 0, -54).toFixed(2)} ottoman=${H('calugareni', 0, 52).toFixed(2)}`);
  assert.ok(kiraly.length >= 2 && kiraly.length <= 3 && kiraly.every(u => u.x < -100 && u.z < -110),
    'Kiraly reserve north-west of the village');
  assert.ok(feat('calugareni', 'Singureni bridge')[0].x < -150);
  assert.ok(hasan.x < -150 && mehmet.x > 120, 'double envelopment wings west/east');
  assert.ok(fordClear, 'eastern ford is a ford sill, deep water either side');
  assert.ok(s.river.some(r => r.x1 < -200 && r.z1 > 60), 'Calnistea joins from the west');
  assert.ok(feat('calugareni', 'Hulubești')[0].z > 120, 'Ottoman camp at Hulubesti');
  const village = feat('calugareni', 'village')[0];
  assert.ok(Math.abs(village.x) < 40 && village.z < -100, 'village due north of bridge');
  assert.ok(s.objective.x < 0 && s.objective.z < -120, 'withdrawal NW toward Kiraly');
  assert.ok(H('calugareni', 0, -54) - H('calugareni', 0, 52) < 2,
    'flat floodplain: no accidental gun knoll');
});
