// Issue #74, #110 review follow-up: the planned route itself must
// bend round a formed friend. The walking cases in
// pathfinding-suite-2 passed on walked bending while the planned
// route was a single point (the destination) - the planner aimed
// straight through the friend and separation did the bending,
// because friendlyStamp was too weak to trigger a search.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';

let app;
before(async () => { app = await openApp(); });
after(async () => { await closeApp(app); });

const CASES = [
  ['line', {}],
  ['column', { formation: 'column' }],
  ['cavalry', { unit: 'heavyCavRed' }],
  ['guns', { unit: 'artilleryRed' }],
];

for (const [name, opts] of CASES) {
  test(`planned route bends round a formed friend: ${name}`, async () => {
    const r = await app.eval(async (o) => {
      await window.__game.startPathLab({ unit: o.unit,
        formation: o.formation, x: 0, z: 45, facing: 0,
        features: [], zones: [],
        friendly: { x: 0, z: 0, facing: 0 }, seed: 74 });
      const G = window.T.G; G.simming = true;
      const u = G.units[0];
      window.T.orders.orderMove(u, 0, -45, null, 0, true);
      u.run = true;
      let route = null;
      for (let t = 0; t < 200 && !route; t++) {
        window.T.sim.stepFixed(1, null, { snapshot: false });
        const lp = window.T.orders.lastPathFor(u);
        if (lp && !lp.result.provisional)
          route = lp.result.points.map(p => [p.x, p.z]);
      }
      return { route };
    }, opts);
    assert.ok(r.route, `no planned route landed for ${name}`);
    const pts = [[0, 45], ...r.route];
    let minD = 1e9;
    for (let k = 1; k < pts.length; k++) {
      const [ax, az] = pts[k - 1], [bx, bz] = pts[k];
      const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz || 1;
      const t = Math.max(0, Math.min(1, (-ax * vx - az * vz) / l2));
      minD = Math.min(minD, Math.hypot(ax + vx * t, az + vz * t));
    }
    assert.ok(minD >= 8,
      `expected planned route >=8m from the friend's centre, `
      + `actual ${minD.toFixed(1)}m, route=${JSON.stringify(r.route)}`);
    assert.deepEqual(app.errors, []);
  });
}
