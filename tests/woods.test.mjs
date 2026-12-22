// Woods Lane C (TERRAIN_PARITY_SPEC s3.2, s6.3, s6.4): species/density
// data, canopy LOS/missile block via Lane A exposure, cover depth
// gradient edge vs deep, concealment gradient, undergrowth plan,
// rotated woods rect honoured. A/B numbers printed for the report.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SPECIES, resolveWoods, rectDepth, rectLocalToWorld, woodsDepthAt,
  woodsCover, woodsMissileBlock, spottingRange, woodsChargeFactor,
  woodsSpeedFactor,
  planTrees, MAX_TREES, MAX_SCRUB,
} from '../src/woods.ts';
import { bakeTerrainField } from '../src/terrain-field.ts';

const flat = (extra = {}) =>
  bakeTerrainField({ id: 'flat', heightAt: () => 0, microScale: 0, ...extra });
// Wood rect x -40..40, z 0..80 (south half); shooter north at z=-80.
const woodField = (woods) => flat({
  features: [{ kind: 'woods', x: 0, z: 40, w: 80, d: 80, woods }],
});

test('species data: coppice/pine/orchard play differently', () => {
  assert.ok(SPECIES.pine.canopyPeak > SPECIES.oak.canopyPeak);
  assert.ok(SPECIES.oak.canopyPeak > SPECIES.coppice.canopyPeak);
  assert.ok(SPECIES.coppice.canopyPeak > SPECIES.orchard.canopyPeak);
  // Coppice hides better than its crowns; orchard barely hides.
  assert.ok(resolveWoods({ species: 'coppice' }).concealPeak
    > resolveWoods({ species: 'oak' }).concealPeak);
  assert.ok(resolveWoods({ species: 'orchard' }).concealPeak < 0.3);
  // Density: coppice stems pack, orchard rows space.
  assert.ok(SPECIES.coppice.m2PerTree < SPECIES.pine.m2PerTree);
  assert.ok(SPECIES.pine.m2PerTree < SPECIES.oak.m2PerTree);
  assert.ok(SPECIES.oak.m2PerTree < SPECIES.orchard.m2PerTree);
  assert.ok(SPECIES.coppice.trunkR < SPECIES.oak.trunkR);
  assert.ok(SPECIES.coppice.undergrowth > SPECIES.orchard.undergrowth);
  // Scenario defaults + authored override + density clamp.
  assert.equal(resolveWoods(undefined, 'grunwald').species, 'pine');
  assert.equal(resolveWoods(undefined, 'posada').species, 'coppice');
  assert.equal(resolveWoods({ species: 'orchard' }, 'grunwald').species, 'orchard');
  assert.equal(resolveWoods({ density: 9 }).density, 1.6);
  assert.ok(resolveWoods({ species: 'oak', density: 0.5 }).canopyPeak
    < resolveWoods({ species: 'oak' }).canopyPeak);
  for (const id of Object.keys(SPECIES)) {
    const r = resolveWoods({ species: id });
    console.log(`[woods ${id}] peak ${r.canopyPeak.toFixed(2)} conceal ${r.concealPeak.toFixed(2)} spot ${spottingRange(r.concealPeak).toFixed(0)}m m2/tree ${r.def.m2PerTree} under ${r.undergrowth}`);
  }
});

test('bake species sync: terrain-field peaks match woods.ts', () => {
  // Pins the duplicated WOODS_BAKE_TABLE in terrain-field.ts.
  for (const id of Object.keys(SPECIES)) {
    const f = woodField({ species: id });
    const want = resolveWoods({ species: id });
    assert.ok(Math.abs(f.canopyAt(0, 40) - want.canopyPeak) < 0.02,
      `${id} canopy peak ${f.canopyAt(0, 40)} vs ${want.canopyPeak}`);
    assert.ok(Math.abs(f.concealAt(0, 40) - want.concealPeak) < 0.02,
      `${id} conceal peak ${f.concealAt(0, 40)} vs ${want.concealPeak}`);
  }
  // Density scales the bake peak too.
  const sparse = woodField({ species: 'oak', density: 0.5 });
  const dense = woodField({ species: 'oak', density: 1.4 });
  assert.ok(sparse.canopyAt(0, 40) < 0.5 && dense.canopyAt(0, 40) > 0.9);
});

test('A/B edge vs deep: cover, concealment, LOS, exposure (s6.3)', () => {
  const f = woodField({ species: 'oak' });
  const rows = [2, 6, 12, 25, 40].map(depth => {
    const z = depth; // rect z 0..80, depth from north edge
    const detail = f.exposureDetail(0, z, 0, -80);
    return {
      depth, canopy: f.canopyAt(0, z), conceal: f.concealAt(0, z),
      spot: spottingRange(f.concealAt(0, z)),
      cover: woodsCover(detail.canopyDepth),
      arcBlock: woodsMissileBlock(detail.canopyDepth, 1),
      exposure: detail.exposure, los: f.losClear(0, -80, 0, z),
    };
  });
  for (const r of rows)
    console.log(`[woods oak depth ${r.depth}m] canopy ${r.canopy.toFixed(2)} conceal ${r.conceal.toFixed(2)} spot ${r.spot.toFixed(0)}m cover ${r.cover.toFixed(2)} arcBlock ${r.arcBlock.toFixed(2)} exposure ${r.exposure.toFixed(2)} los ${r.los}`);
  const [edge, , mid, deep] = rows;
  // Cover gradient: edge lightly covered, deep strongly, monotonic.
  assert.ok(edge.cover >= 0.15 && edge.cover < 0.3, `edge cover ${edge.cover}`);
  assert.ok(deep.cover >= 0.4, `25m-deep cover ${deep.cover}`);
  assert.ok(rows[4].cover >= 0.55, `40m-deep cover ${rows[4].cover}`);
  for (let i = 1; i < rows.length; i++)
    assert.ok(rows[i].cover >= rows[i - 1].cover, 'cover monotonic with depth');
  // Concealment gradient: hidden sooner than protected (4m ramp).
  assert.ok(edge.conceal > 0.3 && edge.spot < 115, 'edge already half-hidden');
  assert.ok(rows[1].conceal > 0.8, '6m in: fully concealed');
  assert.ok(deep.spot < 55, `deep spotting ${deep.spot} beats old flat 55m`);
  assert.ok(edge.spot > deep.spot + 30, 'edge spotted much farther than deep');
  // LOS: edge sees out / is seen; deep cannot be flat-fire targeted.
  assert.ok(edge.los, 'edge target visible');
  assert.ok(f.losClear(0, 2, 0, -80), 'edge unit sees out');
  assert.ok(!deep.los, 'deep target LOS blocked by canopy');
  assert.equal(f.losBlocker(0, -80, 0, 25).kind, 'canopy');
  assert.ok(mid.exposure < edge.exposure && deep.exposure < 0.65 && rows[4].exposure < 0.45);
  // Shooter-end exempt: edge shooter unpenalised, deep shooter blind.
  const edgeOut = f.canopyDepth(0, -80, 0, 2);
  const deepOut = f.canopyDepth(0, -80, 0, 30);
  console.log(`[woods oak shoot-out] canopyDepth edge ${edgeOut.toFixed(3)} deep ${deepOut.toFixed(3)}`);
  assert.ok(edgeOut < 0.05, 'edge first volley full strength');
  assert.ok(deepOut > 0.3, 'deep wood shooter penalised by own canopy');
  // Shot through the wood at a target beyond it is covered.
  assert.ok(woodsCover(f.canopyDepth(0, 110, 0, -80)) > 0.4);
});

test('A/B species in bake: orchard open, coppice hidden, pine blocked', () => {
  const at = (species, depth = 25) => {
    const f = woodField({ species });
    return {
      canopy: f.canopyAt(0, depth), conceal: f.concealAt(0, depth),
      spot: spottingRange(f.concealAt(0, depth)),
      cover: woodsCover(f.canopyDepth(0, depth, 0, -80)),
      los: f.losClear(0, -80, 0, depth),
      charge: woodsChargeFactor(f.canopyAt(0, depth)),
    };
  };
  const pine = at('pine'), oak = at('oak'), cop = at('coppice'), orch = at('orchard');
  for (const [n, r] of [['pine', pine], ['oak', oak], ['coppice', cop], ['orchard', orch]])
    console.log(`[woods ${n} deep] canopy ${r.canopy.toFixed(2)} conceal ${r.conceal.toFixed(2)} spot ${r.spot.toFixed(0)}m cover ${r.cover.toFixed(2)} los ${r.los} charge x${r.charge.toFixed(2)}`);
  assert.ok(orch.spot > 100 && orch.los, 'orchard: seen and flat-fire targetable deep inside');
  assert.ok(orch.cover < oak.cover && orch.charge > oak.charge);
  assert.ok(cop.spot < oak.spot, 'coppice hides best');
  assert.ok(cop.cover < pine.cover, 'coppice crowns stop fewer arrows than pine');
  assert.ok(!pine.los && pine.cover >= oak.cover);
  assert.ok(Math.abs(oak.charge - 0.45) < 0.03, 'deep oak charge = old flat factor');
});

test('spotting/missile/charge pure math', () => {
  assert.equal(spottingRange(0), 140);
  assert.ok(spottingRange(0.87) < 55);
  assert.ok(spottingRange(0.87, { speed: 1.6 }) > spottingRange(0.87) * 1.5);
  assert.ok(spottingRange(0.87, { speed: 4 }) > spottingRange(0.87) * 1.9);
  assert.ok(spottingRange(0.87, { mounted: true }) > spottingRange(0.87) + 30,
    'cavalry conceal at half effect');
  assert.equal(woodsMissileBlock(0, 1), 0);
  assert.ok(woodsMissileBlock(1, 1) > woodsMissileBlock(0.2, 1));
  assert.ok(woodsMissileBlock(1, 1) <= 0.6);
  assert.equal(woodsCover(0), 0);
  assert.equal(woodsChargeFactor(0), 1);
  assert.ok(woodsChargeFactor(0.2) > 0.8);
});

test('rotated woods rect honoured: depth, bake, placement', () => {
  const f = { kind: 'woods', x: 0, z: 0, w: 100, d: 30, rot: Math.PI / 4 };
  // Point along the rotated long axis, 40m from centre: inside the
  // rect, outside the old axis-aligned box (|z| > d/2).
  const p = rectLocalToWorld(f, 40, 0);
  assert.ok(Math.abs(p.z) > 15, 'test point really is outside axis box');
  assert.ok(rectDepth(f, p.x, p.z) > 0, 'rotated depth inside');
  // Corner of the axis-aligned box is outside the rotated rect.
  assert.ok(rectDepth(f, 49, 14) < 0, 'axis-box corner outside rotated rect');
  assert.equal(woodsDepthAt([f], [], p.x, p.z).depth > 0, true);
  // Bake canopy follows the rotation.
  const field = flat({ features: [{ ...f, woods: { species: 'oak' } }] });
  assert.ok(field.canopyAt(p.x, p.z) > 0.5, 'bake canopy on rotated axis');
  assert.equal(field.canopyAt(49, 14), 0, 'no canopy in axis-box corner');
  // Every planned tree sits inside the rotated rect.
  const { trees } = planTrees([f], [], 'custom');
  assert.ok(trees.length > 10);
  for (const t of trees)
    assert.ok(rectDepth(f, t.x, t.z) >= -0.01,
      `tree at ${t.x},${t.z} outside rotated rect`);
});

test('tree plan: density, edge bias, rows, stools, undergrowth, caps', () => {
  const rect = (species) => [{ kind: 'woods', x: 0, z: 0, w: 100, d: 80, woods: { species } }];
  const pine = planTrees(rect('pine'), [], 'custom');
  const orch = planTrees(rect('orchard'), [], 'custom');
  const cop = planTrees(rect('coppice'), [], 'custom');
  console.log(`[woods plan 100x80] pine ${pine.trees.length} trees/${pine.scrub.length} scrub, orchard ${orch.trees.length}/${orch.scrub.length}, coppice ${cop.trees.length}/${cop.scrub.length}`);
  assert.ok(pine.trees.length > orch.trees.length * 1.5, 'pine denser than orchard');
  assert.ok(cop.trees.length > pine.trees.length, 'coppice stems densest');
  assert.ok(cop.scrub.length > orch.scrub.length * 3, 'coppice undergrowth thick');
  assert.ok(cop.trees.every(t => t.s < 0.75), 'coppice stems small');
  assert.ok(pine.trees.every(t => t.shape === 'pine'));
  // Edge bias: outer-6m share beats uniform-area share (6m band of a
  // 100x80 rect is ~26% of area; plan targets ~35%+ of scatter).
  const edgeShare = pine.trees.filter(t => t.depth <= 6).length / pine.trees.length;
  console.log(`[woods plan] pine edge-band share ${(edgeShare * 100).toFixed(0)}% (uniform ~26%)`);
  assert.ok(edgeShare > 0.3, `edge rows denser (${edgeShare})`);
  // Orchard rows: local z values cluster on a spacing grid.
  const zs = [...new Set(orch.trees.map(t => Math.round(t.z / 4)))];
  assert.ok(zs.length < orch.trees.length / 2, 'orchard trees share rows');
  // Deterministic + zone dedupe (rect+zone same wood planted once).
  const a = planTrees(rect('oak'), [{ kind: 'woods', x: 0, z: 0, r: 45 }], 'custom');
  const b = planTrees(rect('oak'), [{ kind: 'woods', x: 0, z: 0, r: 45 }], 'custom');
  assert.equal(a.trees.length, b.trees.length);
  assert.equal(a.trees[0].x, b.trees[0].x);
  const zoneOnly = planTrees([], [{ kind: 'woods', x: 0, z: 0, r: 45, woods: { species: 'oak' } }], 'custom');
  assert.ok(zoneOnly.trees.length > 30, 'zone-only wood planted by area');
  assert.ok(a.trees.length < zoneOnly.trees.length + 80, 'no double planting');
  // Caps hold on a huge wood.
  const huge = planTrees([{ kind: 'woods', x: 0, z: 0, w: 500, d: 400, woods: { species: 'coppice' } }], [], 'custom');
  assert.ok(huge.trees.length <= MAX_TREES && huge.scrub.length <= MAX_SCRUB);
});

test('movement woods speed canopy gradient (Lane C report item 1)', () => {
  // Open ground and the wood edge cost ~nothing (old flat charged
  // .74/.58 at the first step inside the rect).
  assert.equal(woodsSpeedFactor(0), 1);
  assert.equal(woodsSpeedFactor(0, { mounted: true }), 1);
  assert.ok(woodsSpeedFactor(0.1) > 0.95, 'edge foot near full speed');
  assert.ok(woodsSpeedFactor(0.1, { mounted: true }) > 0.93);
  // Deep oak (.85) lands near the old flats; orchard deep (.38) is
  // materially faster going, mounted hurt more than foot throughout.
  const oakFoot = woodsSpeedFactor(0.85), oakCav = woodsSpeedFactor(0.85, { mounted: true });
  const orchFoot = woodsSpeedFactor(0.38), orchCav = woodsSpeedFactor(0.38, { mounted: true });
  console.log(`[woods speed] deep oak foot ${oakFoot.toFixed(2)} cav ${oakCav.toFixed(2)}; orchard foot ${orchFoot.toFixed(2)} cav ${orchCav.toFixed(2)}`);
  assert.ok(Math.abs(oakFoot - 0.70) < 0.01 && Math.abs(oakCav - 0.53) < 0.01);
  assert.ok(orchFoot > oakFoot + 0.12 && orchCav > oakCav + 0.2);
  assert.ok(oakCav < oakFoot && orchCav < orchFoot);
  // Monotonic in canopy; artillery capped once canopy is real
  // (matches the bake moveCost artillery denominator).
  assert.ok(woodsSpeedFactor(0.6) < woodsSpeedFactor(0.3));
  assert.equal(woodsSpeedFactor(0.85, { artillery: true }), 0.45);
  assert.ok(woodsSpeedFactor(0.3, { artillery: true }) > 0.8);
  // Bake agreement: speed factor is the inverse of the canopy part
  // of moveCost (flat synthetic wood, slope 0).
  const f = woodField({ species: 'oak' });
  const can = f.canopyAt(0, 40);
  assert.ok(Math.abs(1 / f.moveCostAt(0, 40, 'foot')
    - woodsSpeedFactor(can)) < 0.02, 'foot speed = 1/moveCost canopy part');
  assert.ok(Math.abs(1 / f.moveCostAt(0, 40, 'mounted')
    - woodsSpeedFactor(can, { mounted: true })) < 0.02);
});

test('nearTrees rotated-rect margin (Lane C report item 2)', () => {
  // movement.ts gates trunk collision on rectDepth(f, u) > -24.
  // A long thin wood at 45deg: its corner reaches x~46,z~46, far
  // outside the old axis box (w/2+24=74 x, d/2+24=39 z) in z - a unit
  // 10m past that corner must still count as near trees.
  const f = { kind: 'woods', x: 0, z: 0, w: 100, d: 30, rot: Math.PI / 4 };
  const corner = rectLocalToWorld(f, 50, 15);
  assert.ok(corner.z > 39, `corner z ${corner.z.toFixed(0)} beyond old axis box`);
  const beyond = rectLocalToWorld(f, 60, 15); // 10m past the corner along the axis
  assert.ok(rectDepth(f, beyond.x, beyond.z) > -24, 'nearTrees sees rotated corner');
  const far = rectLocalToWorld(f, 90, 15); // 40m past: no trunk probes needed
  assert.ok(rectDepth(f, far.x, far.z) <= -24, 'far unit skips trunk collision');
  assert.ok(rectDepth(f, 49, 14) < 0, 'axis-box corner still outside the wood');
});
