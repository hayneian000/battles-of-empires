// Issue #75: a low stone wall (52x3, label 'Stone wall', as on the
// custom map) was routed straight through, then the regiment pushed
// against it and gave up. Ian's decision: every unit goes round a low
// stone wall for now; nobody climbs it. The three orders from the
// issue, shifted to the path lab, must arrive round an end and the
// planned route must never cross the wall.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';

let app;
before(async () => { app = await openApp(); });
after(closeApp);

// The three orders from #75 (line, one way), plus the review's
// failing orders: the reverse of the third and three varied orders
// that snagged at a wall end, for line, heavy cavalry and guns.
const ORDERS = [
  { start: [-96, 62], dest: [-96, 8] },
  { start: [-110, 60], dest: [-84, 10] },
  { start: [-80, 62], dest: [-80, 8] },
  { start: [-80, 8], dest: [-80, 62] },
  { start: [-97, 63], dest: [-99, 3] },
  { start: [-82, 6], dest: [-105, 63] },
  { start: [-73, 5], dest: [-78, 66] },
  { unit: 'heavyCavRed', start: [-80, 8], dest: [-80, 62] },
  { unit: 'heavyCavRed', start: [-97, 63], dest: [-99, 3] },
  { unit: 'heavyCavRed', start: [-82, 6], dest: [-105, 63] },
  { unit: 'artilleryRed', start: [-80, 8], dest: [-80, 62] },
  { unit: 'artilleryRed', start: [-97, 63], dest: [-99, 3] },
  { unit: 'artilleryRed', start: [-82, 6], dest: [-105, 63] },
];

// Wall rect x -122..-70, z 32.5..35.5. Collision holds a unit centre
// 2.2m off every face (movement.ts resolveFeatureCollision(u, 2.2)),
// i.e. outside the rect inflated by 2.2 on both axes. A planned
// segment entering that inflated rect snags at the corner.
function segEntersInflatedWall([ax, az], [bx, bz]) {
  const lo = [-124.2, 30.3], hi = [-67.8, 37.7];
  let t0 = 0, t1 = 1;
  for (const [a, b, l, h] of [[ax, bx, lo[0], hi[0]], [az, bz, lo[1], hi[1]]]) {
    const d = b - a;
    if (Math.abs(d) < 1e-12) { if (a <= l || a >= h) return false; continue; }
    let u = (l - a) / d, v = (h - a) / d;
    if (u > v) [u, v] = [v, u];
    t0 = Math.max(t0, u); t1 = Math.min(t1, v);
    if (t0 >= t1) return false;
  }
  return true;
}

for (const [i, o] of ORDERS.entries()) {
  test(`stone wall order ${i + 1} (${o.unit || 'lineInfRed'} ` +
      `(${o.start})->(${o.dest})): rounds the end and arrives`, async () => {
    const r = await app.eval(async (o) => {
      await window.__game.startPathLab({ unit: o.unit,
        x: o.start[0], z: o.start[1],
        facing: 0, seed: 75,
        features: [{ kind: 'wall', x: -96, z: 34, w: 52, d: 3,
          label: 'Stone wall' }] });
      const G = window.T.G; G.simming = true;
      const u = G.units[0];
      window.T.orders.orderMove(u, o.dest[0], o.dest[1], null, 0, true);
      u.run = true;
      let route = null, status = null, reason = '';
      let arrivedAt = null;
      for (let tick = 0; tick < 20 * 180; tick++) {
        window.T.sim.stepFixed(1, null, { snapshot: false });
        const lp = window.T.orders.lastPathFor(u);
        if (lp && !lp.result.provisional && !route) {
          route = lp.result.points.map(p => [p.x, p.z]);
          status = lp.result.status; reason = lp.result.reason;
        }
        if (arrivedAt === null && !u.hasDest && tick > 5) {
          arrivedAt = (tick + 1) * 0.05; break;
        }
      }
      return { route, status, reason, arrivedAt, end: [u.x, u.z],
        hasDest: u.hasDest };
    }, o);
    const diag = `route=${JSON.stringify(r.route)} status=${r.status} ` +
      `reason="${r.reason}" end=(${r.end.map(v => v.toFixed(1))}) ` +
      `dest=(${o.dest}) arrivedAt=${r.arrivedAt} hasDest=${r.hasDest}`;
    assert.equal(r.status, 'ok', `expected ok route, actual ${diag}`);
    // Planned route never crosses the wall rect (grazing a face is ok).
    const pts = [o.start, ...(r.route || [])];
    for (let k = 1; k < pts.length; k++) {
      const [ax, az] = pts[k - 1], [bx, bz] = pts[k];
      for (let t = 0.02; t < 1; t += 0.02) {
        const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
        assert.ok(!(Math.abs(x + 96) < 25.98 && Math.abs(z - 34) < 1.48),
          `planned route crosses stone wall at (${x.toFixed(1)},` +
          `${z.toFixed(1)}): ${diag}`);
      }
    }
    for (let k = 1; k < pts.length; k++)
      assert.ok(!segEntersInflatedWall(pts[k - 1], pts[k]),
        `planned route enters the 2.2m collision margin of the wall ` +
        `on segment ${pts[k - 1]}->${pts[k]}: ${diag}`);
    assert.ok(r.arrivedAt !== null, `never arrived: ${diag}`);
    assert.ok(Math.hypot(r.end[0] - o.dest[0], r.end[1] - o.dest[1]) <= 2.7,
      `must arrive at dest: ${diag}`);
    assert.deepEqual(app.errors, []);
  });
}
