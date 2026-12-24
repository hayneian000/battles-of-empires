// Earthworks (Ian Dec 23 2026): gabion/timber parapet model shared by
// art, bake, combat, movement. Pins: profile/bands (no invisible
// interior cover), mannable segments + capacity + rear access, LOS
// raycast (absorbed direct / firing step clears / embrasure lane /
// arced over is combat's arc rule), solid parapet per class in bake +
// pathing (cavalry/guns cannot, foot climbs, rear solid, entrance
// gap), stakes outward audit for every battle, damage stages,
// camera occlusion + range-ring fade helpers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EW, alignEarthworkGuns, bandAt, bandAtFeature, buildEarthworkSegments, coveredApproach,
  damageStage, earthRoute, earthSegmentAt, earthworkRay, earthworkRuns,
  featureShotDamage, manningCover, parapetOccludes, profileH, ringFadeAt,
  shotStrikesWork, stakesOutward, surfaceHAt,
} from '../src/earthworks.ts';
import { mulberry32, volleyHits } from '../src/ballistics.ts';
import { exposureRead } from '../src/terrain-combat.ts';
import { bakeTerrainField } from '../src/terrain-field.ts';
import { findPath } from '../src/pathfind.ts';
import { ALL_SCENARIOS } from './data-helper.mjs';
import { SIEGE } from '../src/data/custom.ts';

// Plevna-like redoubt: centre (0,88) front faces -z, support trench behind
const REDOUBT = { kind: 'redoubt', x: 0, z: 88, w: 84, d: 40, label: 'Grivita 1' };
const TRENCH = { kind: 'trench', x: -110, z: 64, w: 60, d: 7, label: 'Forward trench' };
const SUPPORT = { kind: 'trench', x: 0, z: 130, w: 90, d: 7, label: 'Support trench' };
const FEATS = [REDOUBT, TRENCH, SUPPORT];
const flat = (features) => bakeTerrainField({
  id: 'ew-test', heightAt: () => 0, microScale: 0, features,
});

test('profile: ditch/glacis/crest/banquette/rear slope heights', () => {
  const run = earthworkRuns(REDOUBT, 0, [])[0];
  assert.equal(run.crestH, EW.redoubtCrest);
  assert.ok(profileH(run, 6.4) < -0.9, 'ditch bottom below ground');
  assert.ok(profileH(run, 3.6) > -0.1 && profileH(run, 3.6) < 0.3, 'glacis foot');
  assert.ok(Math.abs(profileH(run, 0.55) - EW.redoubtCrest) < 0.01, 'crest');
  assert.ok(Math.abs(profileH(run, EW.stepOff) - EW.redoubtStep) < 0.01, 'banquette');
  assert.ok(profileH(run, EW.rearFootOff) < 0.1, 'rear slope foot at ground');
  // firing-step eye clears crest, chest does not
  assert.ok(EW.redoubtStep + 2.0 > EW.redoubtCrest, 'eye over crest');
  assert.ok(EW.redoubtStep + 1.45 > EW.redoubtCrest - 0.4, 'chest behind sandbags');
  const tr = earthworkRuns(TRENCH, 0, [])[0];
  assert.ok(EW.trenchStep + 2.0 > EW.trenchCrest, 'trench eye over crest');
});

test('bands: parapet cover = crest, interior no invisible cover, ditch cost', () => {
  // front crest line z = 88 - 17.5 = 70.5
  const crest = bandAt(FEATS, -20, 70.5);
  assert.ok(crest.parapet && crest.climb, 'front parapet climbable by foot');
  assert.equal(crest.coverH, EW.redoubtCrest);
  const interior = bandAt(FEATS, 0, 92);
  assert.equal(interior.coverH, 0, 'interior: no cover stamp');
  assert.equal(interior.cross, 1, 'interior: no crossing charge');
  assert.equal(interior.parapet, false);
  const ditch = bandAt(FEATS, -20, 70.5 - 6.4);
  assert.ok(ditch.ditch && ditch.cross >= 2 && ditch.coverH === 0, 'ditch');
  const step = bandAt(FEATS, -20, 70.5 + 2.8);
  assert.ok(!step.parapet && step.cross > 1, 'banquette band');
  assert.ok(Math.abs(surfaceHAt(FEATS, -20, 70.5 + 2.8) - EW.redoubtStep) < 0.35,
    'feet on firing step');
  assert.ok(surfaceHAt(FEATS, -20, 70.5 - 6.4) < -0.8, 'feet in ditch bottom');
  // rear parapet solid, entrance gap open
  const rear = bandAt(FEATS, -24, 88 + 17.5);
  assert.ok(rear.parapet && rear.solid, 'rear parapet solid to all');
  const gate = bandAt(FEATS, 0, 88 + 17.5);
  assert.ok(!gate.parapet && gate.entrance, 'rear entrance gap');
  // embrasure lane: sill cover, foot gap
  const runs = earthworkRuns(REDOUBT, 0, []);
  const embX = runs[0].embrasures[0];
  const emb = bandAtFeature(REDOUBT, 0, embX, 70.5, runs[0].embrasures);
  assert.ok(emb.embrasure && emb.coverH < EW.redoubtCrest * 0.6, 'embrasure sill');
});

test('segments: mannable, capacity, neighbours, rear access, route', () => {
  const segs = buildEarthworkSegments(FEATS);
  const front = segs.filter(s => s.featureIdx === 0 && s.side === 'front');
  assert.ok(front.length >= 3, `front segments ${front.length}`);
  for (const s of segs) {
    assert.ok(s.capacityMen >= 60 && s.capacityMen <= 140, `capacity ${s.capacityMen}`);
    assert.ok(s.stepH > 0 && s.crestH > s.stepH);
    // access foot is behind the crest (rear slope side)
    const dot = (s.accessX - s.crestX) * s.outwardX + (s.accessZ - s.crestZ) * s.outwardZ;
    assert.ok(dot < -5, `access behind crest ${dot}`);
    // step centre behind crest, ~2.8m
    const sd = (s.cx - s.crestX) * s.outwardX + (s.cz - s.crestZ) * s.outwardZ;
    assert.ok(Math.abs(sd + 2.8) < 0.6, `step offset ${sd}`);
  }
  assert.ok(front[0].neighbours.length >= 1, 'chained neighbours');
  const route = earthRoute(segs, front[0].id, front[front.length - 1].id);
  assert.ok(route.length >= front.length, 'route along firing step');
  const at = earthSegmentAt(segs, front[1].crestX, front[1].crestZ, 9);
  assert.equal(at?.id, front[1].id, 'click crest selects segment');
  // manning cover frontal only
  const s0 = front[1];
  assert.equal(manningCover(s0, s0.cx + s0.outwardX * 60, s0.cz + s0.outwardZ * 60),
    EW.manningCover);
  assert.equal(manningCover(s0, s0.cx - s0.outwardX * 60, s0.cz - s0.outwardZ * 60), 0);
});

test('raycast: absorbed direct, firing step clears, embrasure lane', () => {
  const h = () => 0;
  // attacker in front (z=30) at eye 2.0 -> defender interior ground chest 1.45
  const absorbed = earthworkRay(FEATS, -20, 30, 2.0, -20, 92, 1.45, h);
  assert.ok(absorbed.blocked && absorbed.kind === 'parapet',
    `absorbed ${JSON.stringify(absorbed)}`);
  // defender on firing step (z=73.3, eye step+2) -> attacker front
  const clears = earthworkRay(FEATS, -20, 73.3, EW.redoubtStep + 2.0, -20, 30, 1.45, h);
  assert.ok(!clears.blocked, `step clears ${JSON.stringify(clears)}`);
  // defender standing in interior (not manning) cannot fire out
  const blockedOut = earthworkRay(FEATS, -20, 92, 2.0, -20, 30, 1.45, h);
  assert.ok(blockedOut.blocked, 'interior fire absorbed - must man the step');
  // embrasure lane: aligned shot passes sill
  const embX = earthworkRuns(REDOUBT, 0, [])[0].embrasures[0];
  const lane = earthworkRay([REDOUBT], embX, 30, 2.0, embX, 92, 1.45, h);
  assert.ok(lane.kind === 'embrasure' || !lane.blocked,
    `embrasure lane ${JSON.stringify(lane)}`);
  // high arced trajectory over crest is not blocked by ray geometry
  const arced = earthworkRay(FEATS, -20, 30, 14, -20, 92, 1.45, h);
  assert.ok(!arced.blocked || arced.clearance > -2, 'high arc clears');
});

test('bake: parapet solid per class, foot climbs, interior clean', () => {
  const f = flat(FEATS);
  // front parapet cell (crest z=70.5 -> sample 70)
  assert.ok(f.coverHeightAt(-20, 70) >= EW.redoubtCrest - 0.2,
    `coverHeight crest ${f.coverHeightAt(-20, 70)}`);
  assert.equal(f.coverHeightAt(0, 92), 0, 'interior coverHeight 0');
  for (const cls of ['mounted', 'artillery', 'wheeled'])
    assert.ok(!Number.isFinite(f.moveCostAt(-20, 70, cls)),
      `${cls} cannot cross parapet`);
  assert.ok(Number.isFinite(f.moveCostAt(-20, 70, 'foot')), 'foot climbs');
  assert.ok(f.moveCostAt(-20, 70, 'foot') > 3, 'climb expensive/slow');
  // rear parapet solid even to foot; entrance passable
  assert.ok(!Number.isFinite(f.moveCostAt(-24, 106, 'foot')), 'rear solid foot');
  assert.ok(Number.isFinite(f.moveCostAt(0, 106, 'foot')), 'entrance foot');
  assert.ok(Number.isFinite(f.moveCostAt(0, 106, 'mounted')), 'entrance cavalry');
  // ditch crossing charged
  assert.ok(f.moveCostAt(-20, 64, 'foot') > 1.6, 'ditch cost');
});

test('pathing: cavalry/guns route around parapet, foot can climb', () => {
  const f = flat([REDOUBT]);
  for (const cls of ['mounted', 'artillery']) {
    const r = findPath(f, 0, 30, 0, 92, { cls, width: 10 });
    const pts = [{ x: 0, z: 30 }, ...r.points];
    let crossedParapet = false;
    for (let i = 1; i < pts.length; i++) {
      for (let t = 0; t <= 1; t += 0.1) {
        const x = pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t;
        const z = pts[i - 1].z + (pts[i].z - pts[i - 1].z) * t;
        if (bandAt([REDOUBT], x, z).parapet) crossedParapet = true;
      }
    }
    assert.ok(!crossedParapet, `${cls} path never crosses parapet (entrance/around)`);
  }
  const foot = findPath(f, -20, 30, -20, 92, { cls: 'foot', width: 10 });
  assert.ok(foot.points.length > 0, 'foot route exists (climb or entrance)');
});

test('covered approach connects redoubt rear to support trench', () => {
  const pts = coveredApproach(FEATS, 0);
  assert.ok(pts.length >= 3, `zigzag legs ${pts.length}`);
  assert.ok(Math.abs(pts[pts.length - 1].z - SUPPORT.z) < 1, 'ends at support trench');
  assert.ok(pts[0].z > REDOUBT.z, 'starts at rear entrance');
});

test('damage stages + camera occlusion + ring fade', () => {
  assert.equal(damageStage(2600, 2600), 'intact');
  assert.equal(damageStage(1000, 2600), 'damaged');
  assert.equal(damageStage(0, 2600), 'breached');
  // camera behind redoubt looking at crest target: parapet occludes
  const occ = parapetOccludes(FEATS, -20, 96, 7, -20, 66, () => 0);
  assert.equal(occ, 0, 'rear camera occluded by front parapet');
  const clear = parapetOccludes(FEATS, -20, 96, 60, -20, 66, () => 0);
  assert.equal(clear, -1, 'high camera not occluded');
  assert.ok(ringFadeAt(FEATS, -20, 70.5) < 0.2, 'ring faded on parapet');
  assert.equal(ringFadeAt(FEATS, -20, 0), 1, 'ring full on open ground');
});

test('stakes outward audit: every battle points at the attacker', () => {
  // Expected outward sign per battle, audited against deployments:
  // camp stakes (rovine/targoviste) face the raiders, bridgeheads
  // (vaslui/calugareni) face the crossing enemy, pits face the
  // cavalry approach, abatis faces the assault.
  const EXPECT = { rovine: [0, -1], targoviste: [0, -1], vaslui: [0, 1],
    calugareni: [0, 1], plevna: [0, -1], bannockburn: null, // pits point at road, checked below
    crecy: [0, 1], grunwald: [0, 1], agincourt: [0, -1], siege: [0, 1] };
  const scenarios = [...ALL_SCENARIOS, SIEGE];
  let checked = 0;
  for (const sc of scenarios) {
    const spawns = sc.units.map(u => ({ x: u.x, z: u.z, side: u.side }));
    for (const f of sc.features.filter(x => x.kind === 'stakes')) {
      const out = stakesOutward(f, spawns, sc.objective, sc.road);
      const exp = sc.id === 'bannockburn' ? [0, f.z < 125 ? 1 : -1] : EXPECT[sc.id];
      assert.ok(exp, `${sc.id} stakes audited in EXPECT table`);
      assert.ok(out.x * exp[0] + out.z * exp[1] > 0.5,
        `${sc.id} stakes "${f.label}" at ${f.x},${f.z} outward ${out.x.toFixed(2)},${out.z.toFixed(2)} expected ~${exp}`);
      checked++;
    }
  }
  assert.ok(checked >= 12, `audited ${checked} stakes lines`);
  console.log(`[earthworks] stakes audit ${checked} lines, all outward`);
});

test('plevna works: segments for both redoubts + trench lines', () => {
  const sc = ALL_SCENARIOS.find(s => s.id === 'plevna');
  const segs = buildEarthworkSegments(sc.features);
  const redoubts = sc.features.filter(f => f.kind === 'redoubt');
  assert.equal(redoubts.length, 2);
  for (const [i, f] of sc.features.entries()) {
    if (f.kind !== 'redoubt' && f.kind !== 'trench') continue;
    assert.ok(segs.some(s => s.featureIdx === i), `${f.kind} ${f.label} has segments`);
  }
  console.log(`[earthworks] plevna segments ${segs.length}`);
});

test('embrasure alignment unified: gun lane sill, default bay solid', () => {
  const sc = ALL_SCENARIOS.find(s => s.id === 'plevna');
  alignEarthworkGuns(sc.features, sc.units);
  const fi = sc.features.findIndex(f => f.kind === 'redoubt');
  const f = sc.features[fi];
  const front = earthworkRuns(f, fi)[0];
  assert.ok(front.embrasures.length >= 1, 'aligned embrasure exists');
  // Plevna data (plevna-works): Grivita 1 gun sits in the west
  // bastion pit at x=-70, i.e. along -30 on the 84m front - the
  // embrasure must track the gun, not the default +-w/6 bays.
  const gun = sc.units.find(u => u.side === 'b' && /artillery/i.test(u.def)
    && Math.abs(u.x - f.x) < f.w / 2 && Math.abs(u.z - f.z) < f.d / 2 + 16);
  assert.ok(gun, 'bastion gun spawn near redoubt');
  assert.ok(Math.abs(front.embrasures[0] - (gun.x - f.x)) < 6,
    `embrasure at gun along ${front.embrasures[0].toFixed(1)}, gun at ${(gun.x - f.x).toFixed(1)}`);
  // band at the embrasure centreline = sill; 14m along = full crest
  const crestZ = f.z + front.cz; // rot 0 at Plevna
  const lane = bandAtFeature(f, fi, f.x + front.embrasures[0], crestZ);
  assert.ok(lane.embrasure && lane.coverH < EW.redoubtCrest * 0.6,
    `lane sill cover ${lane.coverH.toFixed(2)}`);
  const solid = bandAtFeature(f, fi, f.x + 14, crestZ);
  assert.ok(solid.parapet && !solid.embrasure && solid.coverH === EW.redoubtCrest,
    'parapet away from the gun lane is solid');
  // segments carry the same embrasure
  const segs = buildEarthworkSegments(sc.features);
  assert.ok(segs.some(sg => sg.featureIdx === fi && sg.embrasures.length),
    'segment embrasure matches art/bake/collider lane');
});

test('parapet cover regression: garrison vs direct fire, arced still lands, one ball cannot breach', () => {
  // Observer overnight Dec 24 2026: Plevna garrison annihilated by
  // fire in <2min, no melee contact. Root cause was feature damage
  // charged per physics step inside the whole work rect, breaching
  // both redoubts in the first salvo and stripping cover. Cover
  // itself read 0.68-0.92 at t=0 in the live probe.
  const segs = buildEarthworkSegments(FEATS);
  const front = segs.find(sg => sg.featureIdx === 0 && sg.side === 'front');
  assert.ok(front, 'redoubt front segment exists');
  const cover = manningCover(front, front.cx + front.outwardX * 120,
    front.cz + front.outwardZ * 120);
  assert.ok(cover >= 0.6, `frontal manning cover ${cover}`);
  // Direct-fire casualties: same seeded volleys, parapet vs exposed.
  const hits = (cov) => {
    let h = 0;
    for (let t = 0; t < 200; t++)
      h += volleyHits(120, 60, 1.1, mulberry32(7000 + t), cov);
    return h;
  };
  const exposed = hits(0), sheltered = hits(cover);
  assert.ok(sheltered < exposed * 0.55,
    `parapet volley hits ${sheltered} vs exposed ${exposed}`);
  // Arced fire still lands behind the parapet (cover x0.45 in the
  // exposure model): exposure well above the direct-fire read.
  const field = flat(FEATS);
  const tx = front.cx, tz = front.cz;
  const fx = front.cx + front.outwardX * 120, fz = front.cz + front.outwardZ * 120;
  const direct = exposureRead(field, tx, tz, fx, fz,
    { arc: 0, featureCover: cover, frontage: 24 });
  const arced = exposureRead(field, tx, tz, fx, fz,
    { arc: 1, featureCover: cover, frontage: 24 });
  assert.ok(direct.exposure <= 1 - cover + 0.01,
    `direct exposure ${direct.exposure.toFixed(2)} capped by parapet`);
  assert.ok(arced.exposure > direct.exposure + 0.15 && arced.exposure > 0.4,
    `arced exposure ${arced.exposure.toFixed(2)} still lands`);
  // One round shot crossing the work: strike only in the parapet
  // band below crest, never over the interior, and earth absorbs
  // it - a redoubt needs a bombardment (>=25 direct 1877 hits).
  const crestZ = REDOUBT.z + earthworkRuns(REDOUBT, 0, [])[0].cz;
  assert.ok(shotStrikesWork(REDOUBT, 0, 14, 1.5, crestZ, () => 0),
    'ball into parapet band below crest strikes');
  assert.ok(!shotStrikesWork(REDOUBT, 0, 14, EW.redoubtCrest + 1, crestZ, () => 0),
    'ball over the crest does not damage the work');
  assert.ok(!shotStrikesWork(REDOUBT, 0, 0, 1.5, REDOUBT.z, () => 0),
    'ball over the redoubt interior does not damage the work');
  const perHit = featureShotDamage('redoubt', 150, 'ball');
  assert.ok(EW.maxHp.redoubt / perHit >= 25,
    `redoubt breach needs ${(EW.maxHp.redoubt / perHit).toFixed(0)} parapet hits`);
  assert.ok(featureShotDamage('stakes', 150, 'ball') * 3 >= EW.maxHp.stakes,
    'stakes still smash under a few round shot');
});
