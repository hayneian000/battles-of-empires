// Terrain Lane F combat/AI (TERRAIN_PARITY_SPEC s3.1/s3.5/s3.7,
// acceptance A/B s6.1-s6.10): exposure model in combat, slope
// charge/melee/missile numbers via slopeAlong, sim crossing speeds
// from bake surface/WATER_SPEED/ROAD_CLASS with deep impassable,
// AI terrain scoring (deployment/maneuver/reserve dead ground),
// threat-stamp pathfinding, spotting honesty inputs.
// Pure modules only: terrain-combat + terrain-field bake + pathfind.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bakeTerrainField, Surface } from '../src/terrain-field.ts';
import {
  bestGroundNear, chargeBurstAllowed, chargeGroundFactor,
  chargeSlopeFactor, chooseRoutX, difficultyTerrainScale,
  exposureRead, groundLabel, isImpassableSample, marchTime,
  meleeHeightFactor, missileRangeFactor, routeBadness, sampleAt,
  scoreGround, sideSlopeSpeedFactor, slopeFatigueFactor,
  slopeRecoveryFactor, slopeSpeedFactor, surfaceMeleeFactor,
  surfaceSpeedFactor, terrainFatigueFactor, terrainMorale,
  threatCostAt,
} from '../src/terrain-combat.ts';
import { findPath } from '../src/pathfind.ts';
import { moraleTarget } from '../src/ballistics.ts';

const bake = (heightAt, extra = {}) =>
  bakeTerrainField({ id: 'lane-f', heightAt, microScale: 0, ...extra });
const flat = (extra = {}) => bake(() => 0, extra);
const pct = (f) => `${Math.round(f * 100)}%`;

test('s6.1 slope: speed/fatigue/charge/melee/missile numbers', () => {
  // Spec s3.1 ratios: 10% up x0.78, 20% x0.56, downhill caps.
  assert.ok(Math.abs(slopeSpeedFactor(0.10) - 0.78) < 0.01);
  assert.ok(Math.abs(slopeSpeedFactor(0.20) - 0.56) < 0.01);
  assert.ok(Math.abs(slopeSpeedFactor(-0.20) - 1.15) < 0.01, 'foot downhill cap');
  assert.ok(Math.abs(slopeSpeedFactor(-0.20, true) - 1.08) < 0.01, 'cav downhill cap');
  assert.equal(sideSlopeSpeedFactor(0.10), 1);
  assert.ok(sideSlopeSpeedFactor(0.20) <= 0.92);
  assert.ok(slopeFatigueFactor(0.15, true) > 1.8, 'uphill run fatigue');
  assert.equal(slopeFatigueFactor(-0.1, true), 0.8);
  assert.equal(slopeRecoveryFactor(0.2), 0.5);
  assert.equal(slopeRecoveryFactor(0.05), 1);

  // Identical infantry on a 15% plane: uphill arrival + fatigue vs flat.
  const plane = bake((x, z) => -0.15 * z);
  const up = marchTime(plane, 0, 50, 0, -50, 1.6, 'foot');
  const down = marchTime(plane, 0, -50, 0, 50, 1.6, 'foot');
  const level = marchTime(flat(), 0, 50, 0, -50, 1.6, 'foot');
  console.log(`[slope 15%] 100m foot up ${up.toFixed(1)}s flat ${level.toFixed(1)}s down ${down.toFixed(1)}s`);
  assert.ok(up > level * 1.35 && down < level, 'uphill arrival penalty is real');

  // Downhill vs uphill charge casualty proxy (speed achieved x slope
  // factor) must clear the s6.1 ratio >= 1.5.
  const downCharge = slopeSpeedFactor(-0.15, true)
    * chargeSlopeFactor(4.5, -0.15);
  const upCharge = slopeSpeedFactor(0.15, true)
    * chargeSlopeFactor(-4.5, 0.15);
  console.log(`[charge slope] downhill ${downCharge.toFixed(2)} uphill ${upCharge.toFixed(2)} ratio ${(downCharge / upCharge).toFixed(2)}`);
  assert.ok(downCharge / upCharge >= 1.5);
  assert.equal(chargeBurstAllowed(0.23, false), false, 'no burst up >22%');
  assert.equal(chargeBurstAllowed(0.1, true), false, 'no burst through crossing');
  assert.equal(chargeBurstAllowed(0.1, false), true);
  // Melee +2%/m cap +25%, missile range +0.8%/m cap +20%.
  assert.ok(Math.abs(meleeHeightFactor(5) - 1.1) < 1e-9);
  assert.equal(meleeHeightFactor(30), 1.25);
  assert.ok(Math.abs(missileRangeFactor(10) - 1.08) < 1e-9);
  assert.equal(missileRangeFactor(60), 1.2);
});

test('s6.2 crest: hull-down exposure gradient, dead ground gate, arcing', () => {
  const gentle = bake((x, z) => Math.max(0, 3 - Math.abs(z) * 0.1));
  const crestTop = exposureRead(gentle, 0, 0, 0, -70,
    { frontage: 36, facing: 0 });
  const hullDown = exposureRead(gentle, 0, 14, 0, -70,
    { frontage: 36, facing: 0 });
  const dead = exposureRead(gentle, 0, 24, 0, -70,
    { frontage: 36, facing: 0 });
  console.log(`[crest] top ${pct(crestTop.exposure)} hull-down ${pct(hullDown.exposure)} dead ${pct(dead.exposure)} (${dead.coverLabel})`);
  assert.equal(crestTop.exposure, 1);
  assert.ok(hullDown.exposure < 0.45 && hullDown.exposure > 0.1,
    'hull-down is a gradient, not binary');
  assert.ok(dead.exposure < 0.3 && !dead.canTargetFlat && dead.deadGround,
    'flat fire cannot target dead ground (s3.5)');
  assert.match(dead.coverLabel, /Crest - dead ground/);
  // Arcing fire still lands into dead ground at reduced quality.
  const arc = exposureRead(gentle, 0, 24, 0, -70,
    { frontage: 36, facing: 0, arc: 1 });
  assert.ok(arc.exposure > dead.exposure && arc.qualityFactor === 0.5);
  // Formation multiplies exposure; square cap never beats dead ground.
  const testudo = exposureRead(flat(), 0, 0, 0, -70,
    { formationCover: 0.78, formationName: 'Testudo' });
  assert.ok(Math.abs(testudo.exposure - 0.22) < 0.01);
  assert.match(testudo.coverLabel, /Testudo/);
  const squareDead = exposureRead(gentle, 0, 24, 0, -70,
    { frontage: 36, facing: 0, square: true });
  assert.ok(squareDead.exposure < 0.3, 'square cap does not override crest');
  const squareOpen = exposureRead(flat(), 0, 0, 0, -70, { square: true });
  assert.ok(squareOpen.exposure >= 0.92, 'dense square cap on open ground');
});

test('s6.3/s6.4 woods: edge ambush seat, deep wood refusal', () => {
  const woods = flat({ zones: [{ x: 0, z: 40, r: 45, kind: 'woods' }] });
  const edge = exposureRead(woods, 0, 4, 0, -80, { frontage: 30, facing: 0 });
  const deep = exposureRead(woods, 0, 60, 0, -80, { frontage: 30, facing: 0 });
  console.log(`[woods] edge exposure ${pct(edge.exposure)} (${edge.coverLabel}) deep ${pct(deep.exposure)} (${deep.coverLabel})`);
  assert.ok(edge.exposure > deep.exposure + 0.25, 'edge != deep');
  assert.match(edge.coverLabel, /Woods/);
  assert.ok(woods.losClear(0, -80, 0, 4), 'wood-edge unit sees out / is seen');
  assert.ok(!woods.losClear(0, -80, 0, 60), 'deep wood blocks eye LOS');
  // Cavalry charge into deep canopy loses the bonus; artillery ground
  // score refuses deep wood vs a crest.
  const deepSample = sampleAt(woods, 0, 60);
  assert.ok(chargeGroundFactor(deepSample, deepSample.canopy) <= 0.5);
  const crest = bake((x, z) => Math.max(0, 5 - Math.abs(z) * 0.25));
  const artCrest = scoreGround(crest, 0, 0,
    { role: 'artillery', facing: 0, enemyX: 0, enemyZ: -90 });
  const artWoods = scoreGround(woods, 0, 60,
    { role: 'artillery', facing: 0, enemyX: 0, enemyZ: -90 });
  console.log(`[artillery ground] crest ${artCrest.score.toFixed(1)} deep wood ${artWoods.score.toFixed(1)}`);
  assert.ok(artCrest.score > artWoods.score + 20);
});

test('s6.5 river: ford vs bridge vs deep, AI routes to the gate', () => {
  const river = flat({
    river: [
      { x1: -200, z1: 0, x2: 40, z2: 0, width: 16, depth: 1.6 },
      { x1: 40, z1: 0, x2: 80, z2: 0, width: 14, depth: 0.45, ford: true },
      { x1: 80, z1: 0, x2: 200, z2: 0, width: 16, depth: 1.6 },
    ],
    features: [{ kind: 'bridge', x: -60, z: 0, w: 10, d: 22, capacity: 6 }],
  });
  const deep = sampleAt(river, 0, 0), ford = sampleAt(river, 60, 0);
  const bridge = sampleAt(river, -60, 0);
  assert.equal(deep.surface, Surface.DeepWater);
  assert.equal(ford.surface, Surface.Ford);
  assert.equal(bridge.surface, Surface.BridgeDeck);
  assert.ok(isImpassableSample(deep, 'foot')
    && isImpassableSample(deep, 'mounted')
    && isImpassableSample(deep, 'artillery'), 'deep is a wall for all');
  // Sim speeds read WATER_SPEED: ford foot x0.45, bridge deck x1.
  assert.ok(Math.abs(surfaceSpeedFactor(ford, 'foot') - 0.45) < 0.01);
  assert.equal(surfaceSpeedFactor(bridge, 'foot'), 1);
  assert.equal(surfaceMeleeFactor(ford, false), 0.65);
  const tDeep = marchTime(river, 0, -30, 0, 30, 1.6, 'foot');
  const tFord = marchTime(river, 60, -30, 60, 30, 1.6, 'foot');
  const tBridge = marchTime(river, -60, -30, -60, 30, 1.6, 'foot');
  const tFordArt = marchTime(river, 60, -30, 60, 30, 1.2, 'artillery');
  console.log(`[river 60m] deep ${tDeep} ford ${tFord.toFixed(1)}s bridge ${tBridge.toFixed(1)}s ford-guns ${tFordArt.toFixed(1)}s`);
  assert.equal(tDeep, Infinity, 'deep impassable in movement');
  assert.ok(tBridge < tFord && tFordArt > tFord, 'bridge fastest, guns slowest at ford');
  // Unscripted route to the ford/bridge gate, never through deep.
  const path = findPath(river, 0, -60, 0, 60, { cls: 'foot', width: 20 });
  assert.equal(path.status, 'ok');
  assert.ok(path.points.some(p => Math.abs(p.x) >= 40),
    `route uses a crossing gate: ${JSON.stringify(path.points)}`);
  for (const p of path.points)
    assert.ok(!isImpassableSample(sampleAt(river, p.x, p.z), 'foot'),
      'no waypoint in deep water');
  // Rout lane heads for a crossing, not the deep reach.
  const routX = chooseRoutX(river, 0, -40, 1, 'foot');
  console.log(`[rout] lane x ${routX} toward ford/bridge`);
  assert.ok(Math.abs(routX) >= 60);
  // Wade stops guns (WATER_SPEED wade artillery 0).
  const wade = flat({
    river: [{ x1: -100, z1: 0, x2: 100, z2: 0, width: 14, depth: 0.9 }],
  });
  const wadeSample = sampleAt(wade, 0, 0);
  assert.ok(!isImpassableSample(wadeSample, 'foot'));
  assert.ok(isImpassableSample(wadeSample, 'artillery'));
});

test('s6.6/s6.7 marsh/mud vs road classes, fatigue tables', () => {
  const f = flat({
    zones: [{ x: 0, z: 0, r: 60, kind: 'marsh' },
            { x: -120, z: 0, r: 55, kind: 'mud' }],
    road: [{ x1: 100, z1: -90, x2: 100, z2: 90, cls: 'road' },
           { x1: 140, z1: -90, x2: 140, z2: 90, cls: 'paved' },
           { x1: 60, z1: -90, x2: 60, z2: 90, cls: 'track' }],
  });
  const cavMarsh = marchTime(f, 0, -50, 0, 50, 5, 'mounted');
  const cavRoad = marchTime(f, 100, -50, 100, 50, 5, 'mounted');
  const cavField = marchTime(f, -60, -50, -60, 50, 5, 'mounted');
  console.log(`[cav 100m] marsh ${cavMarsh.toFixed(1)}s field ${cavField.toFixed(1)}s road ${cavRoad.toFixed(1)}s`);
  assert.ok(cavMarsh > cavField * 1.8 && cavRoad < cavField,
    'cavalry marsh crossing vs road (s6.6/s6.7)');
  // ROAD_CLASS speeds: track 1.1 < road 1.2 < paved 1.3.
  const tTrack = marchTime(f, 60, -50, 60, 50, 1.6, 'foot');
  const tRoad = marchTime(f, 100, -50, 100, 50, 1.6, 'foot');
  const tPaved = marchTime(f, 140, -50, 140, 50, 1.6, 'foot');
  assert.ok(tTrack > tRoad && tRoad > tPaved, 'road class hierarchy in sim speed');
  // Fatigue: mud x2.4, marsh x1.7, road class table, slope on top.
  assert.ok(Math.abs(terrainFatigueFactor(sampleAt(f, -120, 0), 0, false) - 2.4) < 0.3);
  assert.ok(terrainFatigueFactor(sampleAt(f, 0, 0), 0, false) > 1.5);
  assert.ok(Math.abs(terrainFatigueFactor(sampleAt(f, 100, 0), 0, false) - 0.7) < 0.05);
  assert.ok(terrainFatigueFactor(sampleAt(f, 100, 0), 0.15, true) > 1.2,
    'uphill run on a road still fatigues');
  assert.equal(groundLabel(sampleAt(f, 140, 0), 0, 0), 'Paved');
  assert.equal(groundLabel(sampleAt(f, 0, 0), 0, 0.3), 'Marsh');
});

test('s6.8 fence cover named, destroyed fence is not ghost cover', () => {
  const f = flat({ features: [{ kind: 'fence', x: 0, z: 20, w: 60, d: 2 }] });
  const behind = exposureRead(f, 0, 26, 0, -60,
    { frontage: 36, facing: 0, featureCover: 0.34, featureName: 'Fence' });
  console.log(`[fence] ${behind.coverLabel} exposure ${pct(behind.exposure)}`);
  assert.ok(Math.abs(behind.cover - 0.34) < 0.02, 'spec fence cover 0.3 band');
  assert.match(behind.coverLabel, /Fence/);
  const destroyed = exposureRead(f, 0, 26, 0, -60,
    { frontage: 36, facing: 0,
      ignoreCoverAt: (x, z) => Math.abs(z - 20) < 2 });
  assert.equal(destroyed.exposure, 1, 'rubble stops no shot');
});

test('s6.9/s6.10 AI terrain: deployment, anchor, reserve, threat', () => {
  const crest = bake((x, z) => Math.max(0, 5 - Math.abs(z) * 0.25));
  // Deployment search climbs from the valley to the crest.
  const best = bestGroundNear(crest, 0, 44,
    { role: 'line', facing: 0, enemyX: 0, enemyZ: -90, radius: 56, step: 14 });
  console.log(`[deploy] valley -> (${best.x},${best.z}) ${best.reasons.join(', ')}`);
  assert.ok(best.z <= 14 && best.heightAdv > 3, 'AI deploys on the crest');
  // Easy difficulty ignores ground: centre returned unchanged.
  const easy = bestGroundNear(crest, 0, 44,
    { role: 'line', facing: 0, enemyX: 0, enemyZ: -90, radius: 56,
      step: 14, difficulty: 'easy' });
  assert.equal(easy.x, 0); assert.equal(easy.z, 44);
  assert.equal(difficultyTerrainScale('easy', false), 0);
  assert.equal(difficultyTerrainScale('hard', false), 1);
  assert.equal(difficultyTerrainScale('easy', true), 1, 'AI-vs-AI even terms');
  // Flank anchor: line beside a wood outscores the same line in open.
  const anchorF = flat({ zones: [{ x: -70, z: 0, r: 35, kind: 'woods' }] });
  const anchored = scoreGround(anchorF, -20, 0,
    { role: 'line', facing: 0, enemyX: -20, enemyZ: -90, width: 36 });
  const open = scoreGround(anchorF, 80, 0,
    { role: 'line', facing: 0, enemyX: 80, enemyZ: -90, width: 36 });
  assert.ok(anchored.anchor > 0.5 && anchored.score > open.score,
    'anchored flank scores up');
  // Reserve dead ground behind the crest beats standing on it.
  const reserveDead = scoreGround(crest, 0, 28,
    { role: 'reserve', facing: 0, enemyX: 0, enemyZ: -90 });
  const reserveCrest = scoreGround(crest, 0, 0,
    { role: 'reserve', facing: 0, enemyX: 0, enemyZ: -90 });
  console.log(`[reserve] dead ${reserveDead.score.toFixed(1)} crest ${reserveCrest.score.toFixed(1)}`);
  assert.ok(reserveDead.score > reserveCrest.score + 5);
  // Skirmisher wood edge beats open and deep wood.
  const woods = flat({ zones: [{ x: 0, z: 40, r: 45, kind: 'woods' }] });
  const sk = (z) => scoreGround(woods, 0, z,
    { role: 'skirmish', facing: 0, enemyX: 0, enemyZ: -90 }).score;
  assert.ok(sk(-2) > sk(50) && sk(-2) > sk(-60),
    `wood edge ${sk(-2).toFixed(1)} > deep ${sk(-60).toFixed(1)}/${sk(50).toFixed(1)}`);
  // Cavalry refuses marsh, prefers the road.
  const marsh = flat({
    zones: [{ x: 0, z: 0, r: 60, kind: 'marsh' }],
    road: [{ x1: 100, z1: -90, x2: 100, z2: 90, cls: 'road' }],
  });
  const cavMarsh = scoreGround(marsh, 0, 0,
    { role: 'cavalry', facing: 0, enemyX: 0, enemyZ: -90 });
  const cavRoad = scoreGround(marsh, 100, 0,
    { role: 'cavalry', facing: 0, enemyX: 100, enemyZ: -90 });
  assert.ok(cavRoad.score > cavMarsh.score + 15, 'cavalry avoids marsh');
  // Threat stamp bends cost out of the beaten zone; routeBadness
  // flags the marsh direct line but not the road.
  const threat = [{ x: 0, z: 0, range: 120, power: 0.65 }];
  assert.ok(threatCostAt(threat, 0, 0, 1) > 1.5);
  assert.equal(threatCostAt(threat, 220, 0, 1), 1);
  assert.equal(threatCostAt(threat, 0, 0, 0), 1, 'easy: no threat weight');
  assert.ok(routeBadness(marsh, 0, -70, 0, 70, 'mounted').bad);
  assert.ok(!routeBadness(marsh, 100, -70, 100, 70, 'mounted').bad);
  // Threat-stamped path detours around a stacked beaten zone
  // (battery + muskets); a wide weak zone is crossed, not orbited.
  const openF = flat();
  const stamped = findPath(openF, -120, 0, 120, 0, {
    cls: 'foot', width: 20,
    extraCostAt: (x, z) => threatCostAt(
      [{ x: 0, z: 0, range: 70, power: 2.4 }], x, z, 1),
  });
  assert.ok(stamped.points.some(p => Math.abs(p.z) > 25),
    `threat detour: ${JSON.stringify(stamped.points)}`);
});

test('terrain morale named factors feed moraleTarget', () => {
  const good = terrainMorale({ canopy: 0.35, conceal: 0.5, slopeFront: -0.1,
    gradeToEnemy: 0, engaged: false, crossing: false, underFire: false,
    works: false });
  assert.equal(good.delta, 4); assert.match(good.label, /Good ground/);
  const uphill = terrainMorale({ canopy: 0, conceal: 0, slopeFront: 0.1,
    gradeToEnemy: 0.15, engaged: true, crossing: false, underFire: false,
    works: false });
  assert.equal(uphill.delta, -4); assert.match(uphill.label, /uphill/);
  const crossing = terrainMorale({ canopy: 0, conceal: 0, slopeFront: 0,
    gradeToEnemy: 0, engaged: false, crossing: true, underFire: true,
    works: false });
  assert.equal(crossing.delta, -6);
  assert.match(crossing.label, /crossing/);
  const base = { base: 70, lossFraction: 0, recentCasualties: 0, men: 80,
    flankThreat: false, rearThreat: false, nearbyRouting: 0,
    generalNear: false, generalDead: false, fatigue: 0,
    winningMelee: false, inSquareVsCav: false };
  assert.equal(moraleTarget({ ...base, terrainMorale: 4 })
    - moraleTarget(base), 4);
});

test('wiring: combat/movement/AI/HUD consume the exposure model', () => {
  const read = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
  const combat = read('combat.ts'), movement = read('movement.ts');
  const ai = read('ai.ts'), orders = read('orders.ts');
  const hud = read('hud.ts'), units = read('units.ts');
  assert.match(combat, /exposureRead\(terrainField\(\)/);
  assert.match(combat, /canTargetFlat/, 'flat-fire exposure gate');
  assert.match(combat, /chargeSlopeFactor\(heightDrop30, gradeAtContact\)/);
  assert.match(combat, /slopeAlong\(cav\.x, cav\.z, chargeHeading\)/);
  assert.match(combat, /surfaceMeleeFactor/);
  assert.match(movement, /surfaceSpeedFactor\(s, cls\)/);
  assert.match(movement, /slopeSpeedFactor\(grade/);
  assert.match(movement, /guardImpassable\(u, prevX, prevZ/,
    'deep impassable in movement');
  assert.match(movement, /chooseRoutX/);
  assert.match(ai, /maybeTerrainShift/);
  assert.match(ai, /aiAdvance/);
  assert.match(orders, /threatCostAt\(threats, x, z, strength\)/);
  assert.match(hud, /coverLabel/, 'HUD named cover readout');
  assert.match(units, /Dead ground: visible only if/,
    'minimap spotting honesty');
});
