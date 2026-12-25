// Terrain Lane E pathfinding/orders (TERRAIN_PARITY_SPEC s3.6, s6.9):
// cost-grid A* + string pull over the Lane A bake. Pins:
//  - marsh: least-cost route goes around, direct modifier goes straight
//  - river: route uses ford/bridge, deep water is a wall
//  - woods: mounted routes around canopy a foot unit may cross
//  - wide line cannot thread a narrow lane (clearance), columns only
//    when there is no reasonable way around, flagged narrowed
//  - unreachable: explains itself, nearest reachable on the start side,
//    no orbit (destination is standable ground, route ends there)
//  - preview data: cost-tinted segments + tooltip text
//  - slope: uphill costs more than downhill (slopeAlong/grade factor)
//  - perf: A* expansions bounded, wall time logged (headless VM)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bakeTerrainField, Surface } from '../src/terrain-field.ts';
import {
  findPath, previewPath, segmentCost, clearanceForWidth, costTint,
} from '../src/pathfind.ts';

const flat = (extra = {}) => bakeTerrainField({
  id: 'pf', heightAt: () => 0, microScale: 0, ...extra,
});
const routePoints = (sx, sz, r) => [{ x: sx, z: sz }, ...r.points];
/** Min distance from any route segment to a point. */
function routeDistTo(sx, sz, r, px, pz) {
  const pts = routePoints(sx, sz, r);
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const ax = pts[i - 1].x, az = pts[i - 1].z;
    const dx = pts[i].x - ax, dz = pts[i].z - az;
    const L2 = dx * dx + dz * dz || 1;
    const t = Math.min(1, Math.max(0, ((px - ax) * dx + (pz - az) * dz) / L2));
    best = Math.min(best, Math.hypot(px - (ax + dx * t), pz - (az + dz * t)));
  }
  return best;
}

test('marsh: least-cost routes around, direct goes straight (s6.9)', () => {
  const f = flat({ zones: [{ x: 0, z: 0, r: 42, kind: 'marsh' }] });
  const r = findPath(f, -110, 0, 110, 0, { cls: 'mounted', width: 24 });
  console.log(`[pathfind marsh] status=${r.status} len=${r.length.toFixed(0)} cost=${r.cost.toFixed(0)} directCost=${r.directCost.toFixed(0)} pts=${r.points.length} exp=${r.expansions} "${r.tooltip}"`);
  assert.equal(r.status, 'ok');
  assert.ok(routeDistTo(-110, 0, r, 0, 0) > 30,
    'route skirts the marsh centre instead of crossing it');
  assert.ok(r.cost < r.directCost, 'least-cost beats straight through marsh');
  assert.ok(r.points.length >= 2 && r.points.length <= 8,
    `string-pulled to ${r.points.length} waypoints, not grid steps`);
  assert.deepEqual(r.destination, { x: 110, z: 0 });

  const d = findPath(f, -110, 0, 110, 0,
    { cls: 'mounted', width: 24, direct: true });
  assert.equal(d.status, 'direct');
  assert.equal(d.points.length, 1, 'direct modifier = straight line');
  assert.match(d.tooltip, /marsh/, 'direct preview still warns about marsh');
  assert.ok(d.cost > r.cost, 'direct through marsh costs more');
});

test('river: route crosses at the ford/bridge, not the deep reach', () => {
  // Deep river across the map; authored ford span at x=60 (Lane D:
  // deep authored water is impassable except an authored ford/bridge -
  // a road alone no longer makes a ford where depth is authored),
  // bridge deck at x=-70. Start south-west, target north-west: the
  // bridge is the cheap crossing, deep water elsewhere is a wall.
  const f = flat({
    river: [
      { x1: -240, z1: 0, x2: 44, z2: 0, width: 16, depth: 2 },
      { x1: 44, z1: 0, x2: 76, z2: 0, width: 16, depth: 0.45, ford: true },
      { x1: 76, z1: 0, x2: 240, z2: 0, width: 16, depth: 2 },
    ],
    road: [{ x1: 60, z1: -160, x2: 60, z2: 160, cls: 'road', width: 8 }],
    features: [{ kind: 'bridge', x: -70, z: 0, w: 12, d: 22 }],
  });
  assert.equal(f.surfaceAt(0, 0), Surface.DeepWater);
  assert.equal(f.surfaceAt(60, 0), Surface.Ford);
  assert.equal(f.surfaceAt(-70, 0), Surface.BridgeDeck);
  const r = findPath(f, -110, 80, -110, -80, { cls: 'foot', width: 16 });
  console.log(`[pathfind river] len=${r.length.toFixed(0)} cost=${r.cost.toFixed(0)} narrowed=${r.narrowed} pts=${JSON.stringify(r.points.map(p => [Math.round(p.x), Math.round(p.z)]))} "${r.tooltip}"`);
  assert.equal(r.status, 'ok');
  // Every route point near the river line must be at a crossing.
  const pts = routePoints(-110, 80, r);
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if ((a.z > 0) === (b.z > 0)) continue;
    const t = a.z / (a.z - b.z);
    const crossX = a.x + (b.x - a.x) * t;
    assert.ok(Math.abs(crossX - -70) < 22 || Math.abs(crossX - 60) < 22,
      `crosses river at x=${crossX.toFixed(0)}, a ford/bridge, not deep water`);
  }
  assert.ok(routeDistTo(-110, 80, r, -70, 0) < 24, 'route uses the bridge');
});

test('woods: mounted routes around canopy, preview tints + tooltip', () => {
  const f = flat({ zones: [{ x: 0, z: 0, r: 48, kind: 'woods' }] });
  const cav = findPath(f, -120, 0, 120, 0, { cls: 'mounted', width: 24 });
  console.log(`[pathfind woods] cav len=${cav.length.toFixed(0)} cost=${cav.cost.toFixed(0)} direct=${cav.directCost.toFixed(0)} distCentre=${routeDistTo(-120, 0, cav, 0, 0).toFixed(0)} "${cav.tooltip}"`);
  assert.equal(cav.status, 'ok');
  assert.ok(routeDistTo(-120, 0, cav, 0, 0) > 34,
    'cavalry skirts deep wood instead of crossing the canopy');
  assert.ok(cav.cost < cav.directCost);
  // Preview data: segments cover the route, tinted, tooltip has distance.
  assert.equal(cav.segments.length, cav.points.length);
  for (const s of cav.segments) {
    assert.ok(s.length > 0 && s.costPerM > 0);
    assert.ok(['good', 'ok', 'slow', 'bad', 'blocked'].includes(s.tint));
    assert.equal(s.color, costTint(s.costPerM).color);
  }
  assert.match(cav.tooltip, /\d+m$/);
  const prev = previewPath(f, -120, 0, 120, 0, { cls: 'mounted', width: 24 });
  assert.equal(prev.status, 'ok');
  assert.ok(Math.abs(prev.cost - cav.cost) < 1e-6, 'preview = order search');
});

test('wide line cannot thread a narrow lane; narrow unit can', () => {
  // Wall across the map with a 20m gap at x=0 and open flanks beyond
  // x=+-80 (wall ends), so a wide line has a real way around.
  const f = flat({
    features: [
      { kind: 'wall', x: -45, z: 0, w: 70, d: 5 },
      { kind: 'wall', x: 45, z: 0, w: 70, d: 5 },
    ],
  });
  const narrow = findPath(f, 0, 70, 0, -70, { cls: 'foot', width: 10 });
  console.log(`[pathfind lane narrow] len=${narrow.length.toFixed(0)} narrowed=${narrow.narrowed} clearance=${narrow.clearance} pts=${JSON.stringify(narrow.points.map(p => [Math.round(p.x), Math.round(p.z)]))}`);
  assert.equal(narrow.status, 'ok');
  assert.equal(narrow.narrowed, false);
  assert.ok(routeDistTo(0, 70, narrow, 0, 0) < 12, 'narrow unit uses the gap');

  const wide = findPath(f, 0, 70, 0, -70, { cls: 'foot', width: 48 });
  console.log(`[pathfind lane wide] len=${wide.length.toFixed(0)} narrowed=${wide.narrowed} clearance=${wide.clearance} pts=${JSON.stringify(wide.points.map(p => [Math.round(p.x), Math.round(p.z)]))} "${wide.tooltip}"`);
  assert.equal(wide.status, 'ok');
  assert.ok(routeDistTo(0, 70, wide, 0, 0) > 40,
    'wide line does not thread the 20m lane; it marches around the flank');
  assert.equal(wide.narrowed, false, 'way around exists, no column needed');
  assert.ok(wide.length > narrow.length * 1.5);
});

test('wide line columns through when there is no way around (flagged)', () => {
  // Same gap, but walls run to the map edges: column or nothing.
  const f = flat({
    features: [
      { kind: 'wall', x: -130, z: 0, w: 240, d: 5 },
      { kind: 'wall', x: 130, z: 0, w: 240, d: 5 },
    ],
  });
  const wide = findPath(f, 0, 70, 0, -70, { cls: 'foot', width: 48 });
  console.log(`[pathfind lane column] status=${wide.status} len=${wide.length.toFixed(0)} narrowed=${wide.narrowed} clearance=${wide.clearance} "${wide.tooltip}"`);
  assert.equal(wide.status, 'ok');
  assert.equal(wide.narrowed, true, 'narrowing is flagged, not silent');
  assert.match(wide.tooltip, /column/);
  assert.ok(routeDistTo(0, 70, wide, 0, 0) < 14, 'columns through the gap');
  assert.equal(clearanceForWidth(48), 12, 'clearance capped at 12m');
  assert.equal(clearanceForWidth(10), 5);
});

test('unreachable: deep-water target explains, nearest reachable, no orbit', () => {
  const f = flat({
    river: [{ x1: -240, z1: 0, x2: 240, z2: 0, width: 30, depth: 2 }],
  });
  const r = findPath(f, -40, 80, -40, 0, { cls: 'foot', width: 16 });
  console.log(`[pathfind unreachable] dest=${JSON.stringify(r.destination)} "${r.reason}" exp=${r.expansions}`);
  assert.equal(r.status, 'unreachable');
  assert.match(r.reason, /deep water/i);
  assert.match(r.reason, /nearest reachable/i);
  assert.ok(r.destination.z > 8, 'nearest reachable is on the start bank');
  assert.ok(Math.abs(r.destination.x - -40) < 24, 'nearest, not a detour');
  assert.ok(isFinite(f.moveCostAt(r.destination.x, r.destination.z, 'foot')),
    'destination is standable ground');
  assert.deepEqual(r.points[r.points.length - 1], r.destination,
    'route ends at the offered point - the unit stops there');
});

test('unreachable: enclosed target (walls, no gate) names the obstacle', () => {
  const f = flat({
    features: [
      { kind: 'wall', x: 0, z: -40, w: 90, d: 5 },
      { kind: 'wall', x: 0, z: 40, w: 90, d: 5 },
      { kind: 'wall', x: -45, z: 0, w: 5, d: 85 },
      { kind: 'wall', x: 45, z: 0, w: 5, d: 85 },
    ],
  });
  const r = findPath(f, 0, 120, 0, 0, { cls: 'foot', width: 12 });
  console.log(`[pathfind enclosed] dest=${JSON.stringify(r.destination)} "${r.reason}"`);
  assert.equal(r.status, 'unreachable');
  assert.match(r.reason, /wall or building blocks the way/i); // lane 3l: name it, not 'cut off'
  assert.ok(Math.abs(r.destination.z) > 40
    || Math.abs(r.destination.x) > 45, 'offered point is outside the walls');
});

test('slope: uphill segment costs more than downhill (grade factor)', () => {
  const f = bakeTerrainField({
    id: 'plane', heightAt: (x, z) => -0.15 * z, microScale: 0,
  });
  const up = segmentCost(f, 0, 60, 0, -60, 'foot', 4);   // north, uphill
  const down = segmentCost(f, 0, -60, 0, 60, 'foot', 4); // south, downhill
  console.log(`[pathfind slope] up avg=${up.avg.toFixed(2)} down avg=${down.avg.toFixed(2)}`);
  assert.ok(up.avg > down.avg * 1.15, '15% grade charges directionally');
});

test('open ground: straight shortcut, no search; already-there', () => {
  const f = flat();
  const r = findPath(f, -100, 50, 100, -50, { cls: 'foot', width: 20 });
  assert.equal(r.status, 'ok');
  assert.equal(r.points.length, 1);
  assert.equal(r.expansions, 0, 'clean straight line skips A* (AI fast path)');
  const here = findPath(f, 10, 10, 11, 11, { cls: 'foot', width: 20 });
  assert.equal(here.status, 'already');
  assert.equal(here.points.length, 0);
});

test('dynamic stamp: friendly/threat cost bends the route', () => {
  const f = flat();
  const stamp = (x, z) => (Math.hypot(x, z) < 30 ? 3 : 1);
  const r = findPath(f, -110, 0, 110, 0,
    { cls: 'foot', width: 12, extraCostAt: stamp });
  assert.equal(r.status, 'ok');
  assert.ok(routeDistTo(-110, 0, r, 0, 0) > 18,
    'route bends around the stamped (threat/friendly) disc');
});

test('perf: worst-case full-map search bounded (spec s5)', () => {
  const f = flat({
    zones: [
      { x: -60, z: 0, r: 55, kind: 'marsh' },
      { x: 60, z: 20, r: 55, kind: 'woods' },
    ],
    river: [{ x1: -240, z1: -60, x2: 240, z2: -60, width: 14, depth: 2 }],
    road: [{ x1: 120, z1: -160, x2: 120, z2: 160 }],
  });
  const t0 = performance.now();
  const r = findPath(f, -200, 140, 200, -140, { cls: 'mounted', width: 28 });
  const ms = performance.now() - t0;
  console.log(`[pathfind perf] ${ms.toFixed(1)}ms expansions=${r.expansions} len=${r.length.toFixed(0)} pts=${r.points.length} (headless VM, CPU-throttled)`);
  assert.equal(r.status, 'ok');
  assert.ok(r.expansions <= 3 * 131 * 101, 'expansions bounded by ladder x grid');
  // Device budget is a 2ms/frame queue (s5); this VM runs ~10x slow, so
  // headless asserts a regression ceiling and Lane G owns the device gate.
  assert.ok(ms < 1200, `search ${ms.toFixed(1)}ms regression ceiling (cold grid cache)`);
});

test('idle anchor locked: arrival settles, drift corrected once only', async () => {
  const { waypointArrival, idleAnchorCorrection } =
    await import('../src/pathfind.ts');
  const pts = [{ x: 50, z: 0 }, { x: 100, z: 0 }];
  // Intermediate waypoint: wide line need not centre on the bend.
  assert.equal(waypointArrival(pts, 0, 46, 0, 40).arrived, true);
  assert.equal(waypointArrival(pts, 0, 30, 0, 40).arrived, false);
  // Final point: settles inside movement's 2.2m radius, then done.
  const fin = waypointArrival(pts, 1, 98.5, 0, 40);
  assert.equal(fin.arrived, true);
  assert.equal(fin.done, true);
  assert.equal(fin.next, null);
  assert.equal(waypointArrival(pts, 1, 95, 0, 40).arrived, false);
  // Anchor correction: idle + drifted + first time only.
  const anchor = { x: 100, z: 0 };
  const idle = { order: 'idle', hasDest: false, engaged: false,
                 hasTarget: false, corrections: 0 };
  assert.equal(idleAnchorCorrection(anchor, 104, 0, idle), true);
  assert.equal(idleAnchorCorrection(anchor, 101, 0, idle), false,
    'small drift is not chased (no circling)');
  assert.equal(idleAnchorCorrection(anchor, 104, 0,
    { ...idle, corrections: 1 }), false, 'one correction, never a loop');
  assert.equal(idleAnchorCorrection(anchor, 104, 0,
    { ...idle, engaged: true }), false, 'melee push is not terrain drift');
  assert.equal(idleAnchorCorrection(anchor, 104, 0,
    { ...idle, order: 'move', hasDest: true }), false);
});
