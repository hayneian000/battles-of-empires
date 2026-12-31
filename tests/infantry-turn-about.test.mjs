// Issue #23: infantry ordered behind itself turns about on the spot
// (each man turns where he stands, rear rank becomes front) instead
// of the whole line swinging round like a gate. Driven through the
// real sim in the charge lab, same setup as the issue evidence:
// attacker facing north, ordered 45 m directly behind itself.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';

let app;
before(async () => { app = await openApp(); });
after(closeApp);

// One turn-about run: settle, order straight back, sample every 0.1 s.
const RUN = async (key, formation) => app.eval(async ({ key, formation }) => {
  await window.__game.startChargeLab({ attacker: key,
    defender: 'lineInfBlue', distance: 80, seed: 11, order: false,
    attackerFormation: formation });
  const [me, foe] = window.T.G.units;
  foe.fireAtWill = false; me.fireAtWill = false; me.run = false;
  window.__game.simulate(3); // dress before the order
  const men0 = me.men.filter(m => m.alive).map(m => ({ m, x: m.x, z: m.z }));
  const width0 = Math.max(...men0.map(e => e.x)) - Math.min(...men0.map(e => e.x));
  const cx0 = me.x, cz0 = me.z;
  window.__game.chargeLabOrder('move', me.x, me.z + 45);
  let minWidth = width0, maxSide = 0, faceRearAt = null, movingAt = null;
  for (let t = 0; t < 120; t++) {
    window.__game.simulate(0.1);
    const alive = me.men.filter(m => m.alive);
    const w = Math.max(...alive.map(m => m.x)) - Math.min(...alive.map(m => m.x));
    // Width only reads while the line is still near its start line;
    // once marching south the x-extent is still the line width.
    minWidth = Math.min(minWidth, w);
    for (const e of men0) maxSide = Math.max(maxSide, Math.abs(e.m.x - e.x));
    let d = Math.abs(me.facing - Math.PI) % (Math.PI * 2);
    if (d > Math.PI) d = Math.PI * 2 - d;
    if (faceRearAt === null && d < 0.26) faceRearAt = (t + 1) / 10;
    if (movingAt === null && me.z - cz0 > 2) movingAt = (t + 1) / 10;
    if (faceRearAt !== null && me.z - cz0 > 10) break;
  }
  return { width0, minWidth, maxSide, faceRearAt, movingAt,
    facing: me.facing, dz: me.z - cz0, dx: me.x - cx0 };
}, { key, formation });

for (const [key, formations] of [
  ['lineInfRed', ['line', 'column', 'loose']],
  ['grenadierRed', ['line', 'column']], // grenadiers have no loose order
  ['lightInfRed', ['line', 'column', 'loose']],
]) {
  for (const formation of formations) {
    test(`${key} in ${formation} turns about on the spot`, async () => {
      const r = await RUN(key, formation);
      assert.ok(r.faceRearAt !== null && r.faceRearAt <= 2,
        `facing rear within 2s (was ${r.faceRearAt}s)`);
      assert.ok(r.minWidth >= r.width0 * 0.85,
        `line keeps width while turning (${r.width0.toFixed(1)}m -> narrowest ${r.minWidth.toFixed(1)}m)`);
      assert.ok(r.maxSide <= 2,
        `no man carried sideways over 2m (worst ${r.maxSide.toFixed(1)}m)`);
      assert.ok(r.dz > 10, `marches off to the rear (dz ${r.dz.toFixed(1)}m)`);
      assert.deepEqual(app.errors, []);
    });
  }
}

test('turn on the spot (facing-only order) also turns about', async () => {
  const r = await app.eval(async () => {
    await window.__game.startChargeLab({ attacker: 'lineInfRed',
      defender: 'lineInfBlue', distance: 80, seed: 11, order: false });
    const [me, foe] = window.T.G.units;
    foe.fireAtWill = false; me.fireAtWill = false;
    window.__game.simulate(3);
    const men0 = me.men.filter(m => m.alive).map(m => ({ m, x: m.x }));
    const width0 = Math.max(...men0.map(e => e.x)) - Math.min(...men0.map(e => e.x));
    window.T.orders.orderMove(me, me.x, me.z, Math.PI, 0, true);
    let minWidth = width0, maxSide = 0, faceRearAt = null;
    for (let t = 0; t < 40; t++) {
      window.__game.simulate(0.1);
      const alive = me.men.filter(m => m.alive);
      minWidth = Math.min(minWidth,
        Math.max(...alive.map(m => m.x)) - Math.min(...alive.map(m => m.x)));
      for (const e of men0) maxSide = Math.max(maxSide, Math.abs(e.m.x - e.x));
      let d = Math.abs(me.facing - Math.PI) % (Math.PI * 2);
      if (d > Math.PI) d = Math.PI * 2 - d;
      if (faceRearAt === null && d < 0.26) faceRearAt = (t + 1) / 10;
    }
    return { width0, minWidth, maxSide, faceRearAt, facing: me.facing };
  });
  assert.ok(r.faceRearAt !== null && r.faceRearAt <= 2,
    `facing rear within 2s (was ${r.faceRearAt}s)`);
  assert.ok(r.minWidth >= r.width0 * 0.85,
    `line keeps width (${r.width0.toFixed(1)}m -> ${r.minWidth.toFixed(1)}m)`);
  assert.ok(r.maxSide <= 2, `no man carried sideways (worst ${r.maxSide.toFixed(1)}m)`);
  assert.deepEqual(app.errors, []);
});

test('smaller turn (90 degrees) still wheels, cavalry unchanged', async () => {
  const r = await app.eval(async () => {
    const out = {};
    // Foot, 90-degree order: facing should pass through intermediate
    // headings over time, not flip in one tick.
    await window.__game.startChargeLab({ attacker: 'lineInfRed',
      defender: 'lineInfBlue', distance: 80, seed: 11, order: false });
    let [me, foe] = window.T.G.units;
    foe.fireAtWill = false; me.fireAtWill = false; me.run = false;
    window.__game.simulate(3);
    window.__game.chargeLabOrder('move', me.x + 45, me.z);
    window.__game.simulate(0.3);
    out.foot90Early = me.facing;
    // Cavalry ordered behind: still swings round gradually.
    await window.__game.startChargeLab({ attacker: 'heavyCavRed',
      defender: 'lineInfBlue', distance: 80, seed: 11, order: false });
    [me, foe] = window.T.G.units;
    foe.fireAtWill = false; me.run = false;
    window.__game.simulate(3);
    window.__game.chargeLabOrder('move', me.x, me.z + 45);
    window.__game.simulate(0.3);
    out.cavEarly = me.facing;
    let faceRearAt = null;
    for (let t = 0; t < 80; t++) {
      window.__game.simulate(0.1);
      let d = Math.abs(me.facing - Math.PI) % (Math.PI * 2);
      if (d > Math.PI) d = Math.PI * 2 - d;
      if (faceRearAt === null && d < 0.26) { faceRearAt = (t + 3) / 10; break; }
    }
    out.cavFaceRearAt = faceRearAt;
    return out;
  });
  assert.ok(Math.abs(r.foot90Early) < 0.6,
    `90-degree turn wheels gradually (facing ${r.foot90Early.toFixed(2)} after 0.3s)`);
  assert.ok(Math.abs(r.cavEarly) < 0.6,
    `cavalry does not flip on the spot (facing ${r.cavEarly.toFixed(2)} after 0.3s)`);
  assert.ok(r.cavFaceRearAt !== null, 'cavalry does get round eventually');
  assert.deepEqual(app.errors, []);
});

// --- Exclusions (review round 2): these must NOT turn about. Each
// test orders (or, for routers, flees) straight to the rear and
// checks the facing 0.3 s later: still near the old heading means
// the old gradual wheel; near pi would mean it flipped on the spot.
// Removing any one exclusion from tryAboutFace fails its test.
const NO_FLIP = async kind => app.eval(async kind => {
  const key = kind === 'guns' ? 'artilleryRed'
    : kind === 'pike' ? 'schiltronSpearman' : 'lineInfRed';
  await window.__game.startChargeLab({ attacker: key,
    defender: 'lineInfBlue', distance: 80, seed: 11, order: false,
    // Pike in line, not schiltron: isolates the pike exclusion from
    // the braced-formation one.
    attackerFormation: kind === 'pike' ? 'line' : undefined });
  const [me, foe] = window.T.G.units;
  foe.fireAtWill = false; me.fireAtWill = false; me.run = false;
  window.__game.simulate(3); // dress before the order
  if (kind === 'routing') {
    // Routers ignore orders and flee to their own edge, straight
    // behind their facing here; that flee heading must not flip them.
    me.state = 'routing'; me.shattered = true; me.morale = 10;
  } else if (kind === 'contact') {
    foe.x = me.x; foe.z = me.z - 10; // enemy in contact in front
    window.__game.simulate(0.2); // contact registers (engaged) first
    window.__game.chargeLabOrder('move', me.x, me.z + 45);
  } else {
    if (kind === 'wall') me.onWall = true;
    window.T.orders.orderMove(me, me.x, me.z, Math.PI, 0, true);
  }
  window.__game.simulate(0.3);
  return { facing: me.facing, state: me.state, engaged: me.engaged,
    formation: me.formation, onWall: me.onWall };
}, kind);

for (const [kind, label, limit] of [
  ['guns', 'guns do not turn about', 0.6],
  ['pike', 'pike blocks do not turn about', 0.6],
  ['wall', 'men on walls do not turn about', 0.6],
  ['contact', 'units in contact do not turn about', 0.6],
  // Routers wheel at full turn rate toward the flee heading, so
  // 0.3 s of gradual turn is ~0.8 rad; a flip would read pi.
  ['routing', 'routing troops do not turn about', 1.2],
]) {
  test(label, async () => {
    const r = await NO_FLIP(kind);
    if (kind === 'contact') assert.ok(r.engaged,
      'enemy 10m in front keeps the unit engaged');
    if (kind === 'routing') assert.equal(r.state, 'routing');
    assert.ok(Math.abs(r.facing) < limit,
      `facing still near old heading after 0.3s, not flipped (was ${r.facing.toFixed(2)})`);
    assert.deepEqual(app.errors, []);
  });
}

test('first steps after turning about are slower (pace check)', async () => {
  const r = await app.eval(async () => {
    const run = async behind => {
      await window.__game.startChargeLab({ attacker: 'lineInfRed',
        defender: 'lineInfBlue', distance: 80, seed: 11, order: false });
      const [me, foe] = window.T.G.units;
      foe.fireAtWill = false; me.fireAtWill = false; me.run = false;
      window.__game.simulate(3);
      const z0 = me.z;
      window.__game.chargeLabOrder('move', me.x, me.z + (behind ? 45 : -45));
      window.__game.simulate(0.5);
      return Math.abs(me.z - z0);
    };
    return { forward: await run(false), behind: await run(true) };
  });
  assert.ok(r.forward > 0.3,
    `forward order marches off at once (${r.forward.toFixed(2)}m in 0.5s)`);
  assert.ok(r.behind < r.forward * 0.7,
    `turn-about checks pace while men come round (${r.behind.toFixed(2)}m vs ${r.forward.toFixed(2)}m forward in 0.5s)`);
  assert.deepEqual(app.errors, []);
});
