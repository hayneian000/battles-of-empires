// Move line / destination oval truth (Issue #115 Part A): on a route
// with bends, orderDestination returned u.destX/destZ - the CURRENT
// waypoint - so the line and oval showed only the next bend and jumped
// ahead at each bend instead of pointing at the ordered spot. Drives
// the REAL orderDestination + orderLinePoints extracted from render.ts
// (remainingRouteFor stubbed to the route orders.ts holds) and the
// REAL remainingRouteFor extracted from orders.ts (pathStates stubbed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as H from './move-anim-harness.mjs';

const ordersSrc = readFileSync(new URL('../src/orders.ts', import.meta.url), 'utf8');

const R = H.evalExtracted(
  [H.extractFnText(H.renderSrc, 'orderDestination', 'render.ts'),
   H.extractFnText(H.renderSrc, 'orderLinePoints', 'render.ts')],
  { aliveMen: u => u.aliveCount, remainingRouteFor: u => u.route ?? null },
  ['orderDestination', 'orderLinePoints']);

// Route with two bends: east, then north, then east to the final spot.
// destX/destZ hold the current waypoint (first bend), as orders.ts sets.
const BENT = [{ x: 20, z: 0 }, { x: 20, z: -30 }, { x: 60, z: -30 }];
function mover(over = {}) {
  return {
    x: 0, z: 0, state: 'steady', aliveCount: 40, wallPath: [],
    hasDest: true, order: 'move', destX: 20, destZ: 0,
    destFacing: null, target: null,
    route: { points: BENT.map(p => ({ ...p })), final: { x: 60, z: -30 } },
    ...over,
  };
}

test('two-bend route: oval at the final spot, not the next bend (#115)', () => {
  const d = R.orderDestination(mover({ destFacing: 0.5 }));
  assert.ok(d, 'no destination drawn for a marching unit');
  assert.deepEqual({ x: d.x, z: d.z }, { x: 60, z: -30 },
    `oval at ${d.x},${d.z}, expected final spot 60,-30 (next bend is 20,0)`);
  assert.deepEqual(d.route, BENT, 'line route is not every remaining bend');
  assert.equal(d.facing, 0.5, 'ordered facing not kept at the final spot');
  assert.equal(d.attack, false);
});

test('oval does not jump when the first bend is reached', () => {
  const before = R.orderDestination(mover());
  // Follower advanced: dest is now the second bend, route sliced.
  const after = R.orderDestination(mover({
    x: 18, z: -2, destX: 20, destZ: -30,
    route: { points: [{ x: 20, z: -30 }, { x: 60, z: -30 }],
             final: { x: 60, z: -30 } },
  }));
  assert.deepEqual({ x: after.x, z: after.z }, { x: before.x, z: before.z },
    'oval moved at a bend');
  assert.equal(after.route.length, 2, 'remaining bends not drawn');
});

test('facing tick without an ordered facing uses the last leg', () => {
  const d = R.orderDestination(mover());
  // Last leg runs east (20,-30)->(60,-30): facing atan2(40, 0) = pi/2.
  assert.ok(Math.abs(d.facing - Math.PI / 2) < 1e-9,
    `facing ${d.facing}, expected pi/2 from the final leg`);
});

test('unreachable: oval at the nearest real destination', () => {
  // orders.ts sets final to the nearest reachable point, not the click.
  const d = R.orderDestination(mover({
    destX: 10, destZ: 10,
    route: { points: [{ x: 10, z: 10 }, { x: 14, z: 14 }],
             final: { x: 14, z: 14 } },
  }));
  assert.deepEqual({ x: d.x, z: d.z }, { x: 14, z: 14 });
});

test('pending/holding order shows the final spot from the start', () => {
  // AI hold-until-routed: hasDest false, dest at the unit, provisional
  // route straight to the ordered spot.
  const d = R.orderDestination(mover({
    hasDest: false, destX: 0, destZ: 0,
    route: { points: [{ x: 60, z: -30 }], final: { x: 60, z: -30 } },
  }));
  assert.deepEqual({ x: d.x, z: d.z }, { x: 60, z: -30 });
});

test('new order replaces, halt/rout/arrival clear at once', () => {
  const fresh = R.orderDestination(mover({
    destX: -30, destZ: 40,
    route: { points: [{ x: -30, z: 40 }], final: { x: -30, z: 40 } },
  }));
  assert.deepEqual({ x: fresh.x, z: fresh.z }, { x: -30, z: 40 },
    'new order did not move the oval');
  assert.equal(R.orderDestination(mover({ order: 'idle', hasDest: false })),
    null, 'halted unit still draws a line');
  assert.equal(R.orderDestination(mover({ state: 'routing' })), null,
    'routing unit still draws a line');
  assert.equal(R.orderDestination(mover({
    x: 58, z: -30, destX: 60, destZ: -30,
    route: { points: [{ x: 60, z: -30 }], final: { x: 60, z: -30 } },
  })), null, 'arrived unit still draws a line');
  // Passing near the final spot with bends still to walk is not arrival.
  const passing = R.orderDestination(mover({ x: 59, z: -29 }));
  assert.ok(passing && passing.x === 60,
    'line cleared early while bends remain');
});

test('attack orders and wall walks look as before', () => {
  const atk = R.orderDestination(mover({
    order: 'attack', hasDest: false,
    target: { x: 80, z: 10, state: 'steady', aliveCount: 30 },
  }));
  assert.deepEqual({ x: atk.x, z: atk.z, attack: atk.attack },
    { x: 80, z: 10, attack: true });
  assert.deepEqual(atk.route, [{ x: 80, z: 10 }], 'attack line not straight');
  const wall = R.orderDestination(mover({
    wallPath: [{ x: 5, z: 5 }, { x: 9, z: 9 }],
  }));
  assert.deepEqual({ x: wall.x, z: wall.z }, { x: 5, z: 5 },
    'wall walk destination changed');
  assert.deepEqual(wall.route, [{ x: 5, z: 5 }], 'wall walk line changed');
});

test('no route / stale route falls back to the current destination', () => {
  const plain = R.orderDestination(mover({ route: null }));
  assert.deepEqual({ x: plain.x, z: plain.z }, { x: 20, z: 0 });
  // Combat override (burst-through) rewrites dest without a new route:
  // the stale route must not resurrect its old final spot.
  const stale = R.orderDestination(mover({ destX: 16, destZ: 3 }));
  assert.deepEqual({ x: stale.x, z: stale.z }, { x: 16, z: 3 },
    'stale route final shown over a rewritten destination');
});

test('orderLinePoints follows every bend and ends at the final spot', () => {
  const pts = R.orderLinePoints({ x: 0, z: 0 }, BENT, 129);
  assert.deepEqual(pts[0], { x: 0, z: 0 });
  assert.deepEqual(pts.at(-1), { x: 60, z: -30 });
  for (const bend of BENT)
    assert.ok(pts.some(p => p.x === bend.x && p.z === bend.z),
      `bend ${bend.x},${bend.z} missing from the drawn line`);
  assert.ok(pts.length > BENT.length + 1,
    'long legs not subdivided for terrain hugging');
  assert.ok(pts.length <= 129, `line points ${pts.length} over cap`);
  // A tight cap still ends at the final spot and respects the cap.
  const many = Array.from({ length: 40 }, (_, i) => ({ x: i * 5, z: (i % 2) * 20 }));
  const capped = R.orderLinePoints({ x: 0, z: 0 }, many, 9);
  assert.ok(capped.length <= 9, `capped line ${capped.length} over 9`);
  assert.deepEqual(capped.at(-1), many.at(-1));
});

test('remainingRouteFor: remaining points + final, anchor clears', () => {
  const states = new Map();
  const O = H.evalExtracted(
    [H.extractFnText(ordersSrc, 'remainingRouteFor', 'orders.ts')],
    { pathStates: { get: u => states.get(u) } },
    ['remainingRouteFor']);
  const u = {};
  assert.equal(O.remainingRouteFor(u), null, 'no path state, route drawn');
  states.set(u, { anchor: null, idx: 1, points: BENT, final: { x: 60, z: -30 } });
  const r = O.remainingRouteFor(u);
  assert.deepEqual(r.points, BENT.slice(1), 'walked bends still drawn');
  assert.deepEqual(r.final, { x: 60, z: -30 });
  states.set(u, { anchor: { x: 60, z: -30 }, idx: 3, points: BENT,
                  final: { x: 60, z: -30 } });
  assert.equal(O.remainingRouteFor(u), null, 'arrived/halted route drawn');
  // Final spot is appended if the points somehow end short of it.
  states.set(u, { anchor: null, idx: 0, points: [{ x: 20, z: 0 }],
                  final: { x: 60, z: -30 } });
  assert.deepEqual(O.remainingRouteFor(u).points.at(-1), { x: 60, z: -30 });
});

test('wiring: render reads the route from orders, draws dest.route', () => {
  assert.match(H.renderSrc, /remainingRouteFor[^;]*from '\.\/orders'/,
    'render.ts does not import remainingRouteFor from orders.ts');
  assert.match(H.renderSrc, /orderLinePoints\(\{ x: u\.x, z: u\.z \}, dest\.route/,
    'updateOrderOverlays does not draw the bent route');
});
