// Issue #115 follow-up: a second move order less than 6m from the
// first, given while the first route is still being worked out
// (pending in the path queue), kept the OLD final spot while the
// click marker showed the new one. The pending same-order shortcut in
// orderMove exists so AI re-issues (~1/s per unit) do not cancel and
// restart the queued search; it must still move the final spot to
// the newest destination. Drives the real app: custom battle seed 5,
// per-tick path pool spent by far orders for the other friendly
// units so the target unit's first order stays provisional/pending,
// exactly as reproduced on #118.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';

let app;
before(async () => { app = await openApp(); });
after(async () => { await closeApp(app); });

// Fresh custom battle, pool spent, target ordered to (100,-100) and
// still pending. Returns a snapshot helper's first reading.
async function pendingTarget() {
  await app.battle('custom', 'a', 5);
  return app.eval(() => {
    const G = window.T.G; G.simming = true;
    for (const u of G.units) { u.aiTimer = 1e9; u.fireAtWill = false; }
    const friends = G.units.filter(u => u.side === G.playerSide
      && u.state !== 'destroyed' && u.state !== 'escaped');
    const target = friends[0];
    // Far orders for every other friendly unit spend this tick's
    // path pool, so the target's search stays queued.
    for (const u of friends.slice(1))
      window.T.orders.orderMove(u, -200, 150, null, 0, true);
    window.T.orders.orderMove(target, 100, -100, null, 0, true);
    window.__target = target;
    const lp = window.T.orders.lastPathFor(target);
    return {
      provisional: !!lp?.result.provisional,
      pending: window.T.orders.pendingPathCount(),
      requested: lp?.result.requested,
      destination: lp?.result.destination,
    };
  });
}

function snapshot() {
  return app.eval(() => {
    const u = window.__target;
    const lp = window.T.orders.lastPathFor(u);
    const route = window.T.orders.remainingRouteFor(u);
    return {
      provisional: !!lp?.result.provisional,
      pending: window.T.orders.pendingPathCount(),
      requested: lp?.result.requested,
      destination: lp?.result.destination,
      routeFinal: route?.final ?? null,
      waypoint: u.waypoint ? { x: u.waypoint.x, z: u.waypoint.z } : null,
      dest: { x: u.destX, z: u.destZ },
    };
  });
}

test('second order <6m while pending moves the final spot (#115)', async () => {
  const first = await pendingTarget();
  assert.equal(first.provisional, true,
    `setup: first order not pending (requested=${JSON.stringify(first.requested)})`);
  assert.deepEqual(first.destination, { x: 100, z: -100 });

  await app.eval(() => {
    window.T.orders.orderMove(window.__target, 103, -100, null, 0, true);
  });
  const second = await snapshot();
  assert.equal(second.provisional, true, 'second order resolved instantly; setup lost pending state');
  assert.deepEqual(second.requested, { x: 103, z: -100 },
    `expected requested 103,-100, actual ${JSON.stringify(second.requested)}`);
  assert.deepEqual(second.destination, { x: 103, z: -100 },
    `expected destination 103,-100, actual ${JSON.stringify(second.destination)}`);
  assert.deepEqual(second.routeFinal, { x: 103, z: -100 },
    `expected drawn route final 103,-100, actual ${JSON.stringify(second.routeFinal)}`);
  assert.deepEqual(second.waypoint, { x: 103, z: -100 },
    `expected waypoint 103,-100, actual ${JSON.stringify(second.waypoint)}`);
  assert.deepEqual(second.dest, { x: 103, z: -100 },
    `expected marching dest 103,-100, actual ${JSON.stringify(second.dest)}`);

  // The routed result landing later must not resurrect the old spot.
  const landed = await app.eval(() => {
    const u = window.__target;
    for (let t = 0; t < 600; t++) {
      window.T.sim.stepFixed(1, null, { snapshot: false });
      const lp = window.T.orders.lastPathFor(u);
      if (lp && !lp.result.provisional)
        return { requested: lp.result.requested,
                 destination: lp.result.destination, ticks: t };
    }
    return null;
  });
  assert.ok(landed, 'routed result never landed');
  assert.deepEqual(landed.requested, { x: 103, z: -100 },
    `landed requested ${JSON.stringify(landed.requested)}, expected 103,-100`);
  assert.deepEqual(landed.destination, { x: 103, z: -100 },
    `landed destination ${JSON.stringify(landed.destination)}, expected 103,-100`);
  assert.deepEqual(app.errors, []);
});

test('identical repeat while pending still dedupes (no new search)', async () => {
  const first = await pendingTarget();
  assert.equal(first.provisional, true, 'setup: first order not pending');
  await app.eval(() => {
    window.T.orders.orderMove(window.__target, 100, -100, null, 0, true);
  });
  const again = await snapshot();
  assert.equal(again.pending, first.pending,
    `expected pending searches unchanged at ${first.pending}, actual ${again.pending}`);
  assert.deepEqual(again.destination, { x: 100, z: -100 });
  assert.deepEqual(app.errors, []);
});

test('second order >=6m while pending already replaces the spot', async () => {
  const first = await pendingTarget();
  assert.equal(first.provisional, true, 'setup: first order not pending');
  await app.eval(() => {
    window.T.orders.orderMove(window.__target, 110, -100, null, 0, true);
  });
  const second = await snapshot();
  assert.deepEqual(second.requested, { x: 110, z: -100 },
    `expected requested 110,-100, actual ${JSON.stringify(second.requested)}`);
  assert.deepEqual(second.destination, { x: 110, z: -100 },
    `expected destination 110,-100, actual ${JSON.stringify(second.destination)}`);
  assert.deepEqual(app.errors, []);
});
