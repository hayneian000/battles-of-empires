// Hedge gameplay (TERRAIN_PARITY_SPEC s3.4, acceptance A/B s6.8):
// the one unimplemented CORE terrain item after Lane G sign-off.
// Spec numbers: linear feature, coverHeight 1.2-1.8m, cover 0.4
// directional, LOS block for flat fire at eye height, crossing
// speed x0.45 + disorder, cavalry cannot charge through an intact
// hedge (must gap/gate), concealment behind hedge 0.5.
// Spec-silent extensions pinned here: cavalry crossing x0.3, guns/
// wagons x0.2, indestructible, symmetric concealment halo (grid has
// no facing; cover is the directional half).
// Pure modules only: terrain-field bake + terrain-combat + pathfind,
// plus authored battle data via data-helper.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bakeTerrainField, HEDGE } from '../src/terrain-field.ts';
import {
  exposureRead, groundLabel, hedgeChargeBlocked, hedgeCoverFor,
  hedgeDisorder, hedgeSpeedFactor, marchTime, sampleAt,
} from '../src/terrain-combat.ts';
import { findPath } from '../src/pathfind.ts';
import { ALL_SCENARIOS } from './data-helper.mjs';
import { customBattleScenario } from '../src/data/custom.ts';

const flat = (extra = {}) => bakeTerrainField({
  id: 'hedge-ab', heightAt: () => 0, microScale: 0, ...extra,
});
// One long hedge across the test lane; gap version leaves a 20m gate.
const hedgeField = () => flat({
  features: [{ kind: 'hedge', x: 0, z: 0, w: 120, d: 5 }],
});
const gapField = () => flat({
  features: [
    { kind: 'hedge', x: -35, z: 0, w: 50, d: 5 },
    { kind: 'hedge', x: 35, z: 0, w: 50, d: 5 },
  ],
});
const pct = (f) => `${Math.round(f * 100)}%`;

test('s3.4 bake stamps: coverHeight, hedge cells, conceal halo, moveCost', () => {
  const f = hedgeField();
  assert.equal(f.hedgeAt(0, 0), 1, 'hedge bank cell stamped');
  assert.equal(f.hedgeAt(0, 12), 0, 'open ground not stamped');
  assert.ok(f.coverHeightAt(0, 0) >= 1.2 && f.coverHeightAt(0, 0) <= 1.8,
    `coverHeight ${f.coverHeightAt(0, 0)} in spec band 1.2-1.8`);
  // Concealment 0.5 behind the hedge (tucked within the halo),
  // fading to open ground further back.
  assert.ok(f.concealAt(0, 6) >= 0.45,
    `conceal behind hedge ${f.concealAt(0, 6).toFixed(2)} ~ spec 0.5`);
  assert.ok(f.concealAt(0, 16) < 0.1, 'no concealment well behind it');
  // Crossing cost per class = inverse crossing speed, so the
  // pather/AI prefer a gap: foot x0.45, cavalry x0.3, guns x0.2.
  const open = f.moveCostAt(0, 40, 'foot');
  const ratio = (cls) => f.moveCostAt(0, 0, cls) / f.moveCostAt(0, 40, cls);
  console.log(`[hedge bake] coverH ${f.coverHeightAt(0, 0)} conceal ${f.concealAt(0, 6).toFixed(2)} `
    + `cost foot x${ratio('foot').toFixed(2)} mounted x${ratio('mounted').toFixed(2)} `
    + `artillery x${ratio('artillery').toFixed(2)} (open foot ${open.toFixed(2)})`);
  // Cost = speed inverse x disorder/reform charge (HEDGE.costFactor)
  // so a gap detour can actually win in the pather.
  assert.ok(Math.abs(ratio('foot') - HEDGE.costFactor / 0.45) < 0.08,
    'foot crossing cost x0.45 speed + disorder');
  assert.ok(Math.abs(ratio('mounted') - HEDGE.costFactor / 0.3) < 0.12,
    'cavalry crossing cost x0.3 speed + disorder');
  assert.ok(Math.abs(ratio('artillery') - HEDGE.costFactor / 0.2) < 0.2,
    'guns crossing cost x0.2 speed + manhandling');
  assert.equal(hedgeSpeedFactor('foot'), 0.45);
  assert.equal(groundLabel(sampleAt(f, 0, 0), 0, 0.5), 'Hedge',
    'HUD ground label names the hedge');
});

test('s6.8 crossing time: infantry/cavalry hedge vs open vs gap', () => {
  const f = hedgeField(), g = gapField(), o = flat();
  // 60m march through the hedge line vs open vs through the gate.
  const footH = marchTime(f, 0, -30, 0, 30, 1.6, 'foot');
  const footO = marchTime(o, 0, -30, 0, 30, 1.6, 'foot');
  const footG = marchTime(g, 0, -30, 0, 30, 1.6, 'foot');
  const cavH = marchTime(f, 0, -30, 0, 30, 5, 'mounted');
  const cavO = marchTime(o, 0, -30, 0, 30, 5, 'mounted');
  const cavG = marchTime(g, 0, -30, 0, 30, 5, 'mounted');
  console.log(`[hedge crossing 60m] foot hedge ${footH.toFixed(1)}s open ${footO.toFixed(1)}s gap ${footG.toFixed(1)}s; `
    + `cav hedge ${cavH.toFixed(1)}s open ${cavO.toFixed(1)}s gap ${cavG.toFixed(1)}s`);
  assert.ok(footH > footO * 1.08, 'infantry crossing is materially slower');
  assert.ok(cavH > cavO * 1.18, 'cavalry crossing is much slower');
  assert.ok(cavH / cavO > footH / footO,
    'cavalry pays proportionally more than infantry');
  assert.ok(footG < footO * 1.03 && cavG < cavO * 1.03,
    'the gap/gate costs nothing - it is the intended route');
  // Crossing disorder (spec s3.4): worse than marsh foot (0.35 in
  // movement), cavalry worse than foot.
  assert.ok(hedgeDisorder(false) > 0.35, 'foot disorder on crossing');
  assert.ok(hedgeDisorder(true) > hedgeDisorder(false),
    'cavalry disorder worse than foot');
});

test('s6.8 cover: directional 0.4 named Hedge, LOS blocked, open is exposed', () => {
  const f = hedgeField(), g = gapField(), o = flat();
  // Directional feature cover: tucked behind, same-side, far behind.
  assert.equal(hedgeCoverFor(f, 0, 8, 0, -60), HEDGE.cover,
    'target tucked behind hedge gets spec cover 0.4');
  assert.equal(hedgeCoverFor(f, 0, 8, 0, 60), 0,
    'same-side fire gets no hedge cover (directional)');
  assert.equal(hedgeCoverFor(f, 0, 30, 0, -60), 0,
    'target far behind the hedge gets no feature cover');
  assert.equal(hedgeCoverFor(g, 0, 8, 0, -60), 0,
    'fire through the gap gets no hedge cover');
  // Exposure read the volley math consumes: cover named Hedge,
  // materially protected vs open, still targetable (not a wall).
  const behind = exposureRead(f, 0, 8, 0, -60, {
    frontage: 12, facing: 0,
    featureCover: hedgeCoverFor(f, 0, 8, 0, -60), featureName: 'Hedge',
  });
  const open = exposureRead(o, 0, 8, 0, -60, { frontage: 12, facing: 0 });
  const throughGap = exposureRead(g, 0, 8, 0, -60, { frontage: 12, facing: 0 });
  console.log(`[hedge cover] behind ${behind.coverLabel} exposure ${pct(behind.exposure)}; `
    + `open exposure ${pct(open.exposure)}; gap exposure ${pct(throughGap.exposure)}`);
  assert.match(behind.coverLabel, /Hedge/, 'HUD readout names Hedge');
  assert.ok(behind.cover >= 0.38 && behind.cover <= 0.52,
    `cover ${pct(behind.cover)} in spec 0.4 band (ray-march credit on top)`);
  assert.ok(open.exposure > 0.95, 'open ground is exposed');
  assert.ok(throughGap.exposure > behind.exposure + 0.25,
    'the gap is a firing lane, the hedge is not');
  assert.ok(behind.canTargetFlat,
    'flat fire can still target over/through - cover, not immunity');
  // LOS block for flat fire at eye height (spec s3.4).
  assert.equal(f.losClear(0, -40, 0, 8), false,
    'eye-level sightline blocked by the bank');
  assert.equal(g.losClear(0, -40, 0, 8), true,
    'sightline through the gap is clear');
  assert.equal(f.losClear(0, 20, 0, 60), true,
    'sightline on the same side is clear');
});

test('s6.8 cavalry blocked at hedge: charge check, gap and re-formed charge pass', () => {
  const f = hedgeField(), g = gapField();
  assert.equal(hedgeChargeBlocked(f, 0, -14, 0, 8), true,
    'defender tucked behind intact hedge: no charge through');
  assert.equal(hedgeChargeBlocked(f, 0, 0, 0, 20), true,
    'cavalry still in the hedge cannot charge');
  assert.equal(hedgeChargeBlocked(g, 0, -14, 0, 8), false,
    'charge through the gap/gate is allowed');
  assert.equal(hedgeChargeBlocked(f, 0, -30, 0, 30), false,
    'hedge well behind the charge line: crossed, re-formed, allowed');
  assert.equal(hedgeChargeBlocked(f, 0, 14, 0, 40), false,
    'no hedge between cavalry and defender: allowed');
});

test('s6.8 pather prefers the gap; direct order telegraphs the hedge', () => {
  const g = gapField();
  // Mounted formation offset from the gate: straight line crosses
  // the hedge, least-cost bends through the gap.
  const r = findPath(g, -16, -40, -16, 40, { cls: 'mounted', width: 36 });
  const pts = [{ x: -16, z: -40 }, ...r.points];
  let gapDist = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const ax = pts[i - 1].x, az = pts[i - 1].z;
    const dx = pts[i].x - ax, dz = pts[i].z - az;
    const t = Math.min(1, Math.max(0,
      ((0 - ax) * dx + (0 - az) * dz) / (dx * dx + dz * dz || 1)));
    gapDist = Math.min(gapDist, Math.hypot(ax + dx * t, az + dz * t));
  }
  console.log(`[hedge path] status=${r.status} len=${r.length.toFixed(0)} cost=${r.cost.toFixed(0)} `
    + `directCost=${r.directCost.toFixed(0)} gapDist=${gapDist.toFixed(0)} "${r.tooltip}"`);
  assert.equal(r.status, 'ok');
  assert.ok(gapDist < 12, `route uses the gap (passes ${gapDist.toFixed(0)}m from gate centre)`);
  assert.ok(r.cost < r.directCost, 'gap route beats crossing the hedge');
  // Direct-order modifier goes straight and says what it crosses.
  const d = findPath(g, -16, -40, -16, 40,
    { cls: 'mounted', width: 36, direct: true });
  assert.match(d.tooltip, /hedge/, `direct tooltip names the hedge: "${d.tooltip}"`);
});

test('authored hedges: parcel battles carry them, spawns clear, gaps exist', () => {
  // Battles that render parcel hedge scrub (terrainKind fields/
  // redoubt) are the ones that must carry gameplay hedges.
  const parcel = ALL_SCENARIOS.filter(
    (sc) => sc.terrainKind === 'fields' || sc.terrainKind === 'redoubt');
  assert.deepEqual(parcel.map((sc) => sc.id).sort(),
    ['agincourt', 'bannockburn', 'crecy', 'grunwald', 'hastings', 'plevna']);
  const scenarios = [...parcel, customBattleScenario(1, 0, false, 1)];
  for (const sc of scenarios) {
    const hedges = sc.features.filter((ft) => ft.kind === 'hedge');
    assert.ok(hedges.length >= 2, `${sc.id}: ${hedges.length} authored hedges`);
    // Flat bake of the authored features: stamp/spawn checks do not
    // need the real heightfield.
    const f = flat({
      id: sc.id, zones: sc.zones, river: sc.river, road: sc.road,
      features: sc.features,
    });
    for (const h of hedges) {
      assert.ok(Math.max(h.w, h.d) >= 30, `${sc.id}: hedge is a linear feature`);
      assert.equal(Math.min(h.w, h.d), 5,
        `${sc.id}: hedge bank 5m (4m path grid cannot step over it)`);
      assert.equal(f.hedgeAt(h.x, h.z), 1,
        `${sc.id}: hedge at ${h.x},${h.z} stamps the bake`);
      // No hedge spans the field: a gap/gate always exists.
      assert.ok(Math.abs(h.x) + h.w / 2 < 210
        && Math.abs(h.z) + h.d / 2 < 170,
        `${sc.id}: hedge does not seal the map`);
    }
    for (const u of sc.units)
      assert.equal(f.hedgeAt(u.x, u.z), 0,
        `${sc.id}: spawn ${u.def}@${u.x},${u.z} not inside a hedge`);
    if (sc.objective.x !== undefined)
      assert.equal(f.hedgeAt(sc.objective.x, sc.objective.z), 0,
        `${sc.id}: objective not inside a hedge`);
    console.log(`[hedge data] ${sc.id}: ${hedges.map((h) => `${h.x},${h.z} ${h.w}x${h.d}`).join(' | ')}`);
  }
});
