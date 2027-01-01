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

// --- Review round 3: the turn takes time in the battle, not just
// in the picture (Ian agreed the proposed rule Dec 31). Men turn
// on the spot ~1.3 s; until they finish the regiment counts as
// facing the old way (no fire, no march, rear hit counts rear);
// it turns exactly 180 then wheels any remainder; a new turn
// order waits for the current one.

test('late turn order still takes the rear charge; early order meets it', async () => {
  const r = await app.eval(async () => {
    const run = async (seed, orderDist) => {
      await window.__game.startChargeLab({ attacker: 'heavyCavRed',
        defender: 'lineInfBlue', distance: 70, angle: 'rear', seed,
        defenderFireAtWill: false });
      const [cav, def] = window.T.G.units;
      def.fireAtWill = false;
      let ordered = false, orderT = null;
      for (let t = 0; t < 200; t++) {
        window.__game.simulate(0.05);
        const d = Math.hypot(cav.x - def.x, cav.z - def.z);
        if (!ordered && d <= orderDist) {
          // Face the cavalry coming at the rear (north).
          window.T.orders.orderMove(def, def.x, def.z - 45, null, 0, true);
          ordered = true; orderT = window.T.G.battleTime;
        }
        if (ordered && window.T.G.battleTime - orderT > 10) break;
      }
      return { state: def.state, morale: Math.round(def.morale),
        casualties: def.casualties, ordered };
    };
    const late = [], early = [];
    for (const seed of [11, 12, 13]) {
      late.push(await run(seed, 19));   // ~0.5 s before contact
      early.push(await run(seed, 48));  // ~3 s of warning
    }
    return { late, early };
  });
  const routed = rows => rows.filter(x => x.state === 'routing').length;
  assert.ok(r.late.every(x => x.ordered) && r.early.every(x => x.ordered));
  assert.ok(routed(r.late) >= 2,
    `late order: rear charge breaks the line (${JSON.stringify(r.late)})`);
  assert.equal(routed(r.early), 0,
    `early order: line meets it to the front (${JSON.stringify(r.early)})`);
  assert.deepEqual(app.errors, []);
});

test('no backwards volley: first shot waits for the men to come round', async () => {
  const r = await app.eval(async () => {
    await window.__game.startChargeLab({ attacker: 'lineInfRed',
      defender: 'lineInfBlue', distance: 80, seed: 11, order: false });
    const [me, foe] = window.T.G.units;
    window.__game.simulate(3); // dress, facing north
    foe.x = me.x; foe.z = me.z + 60; // enemy 60 m behind
    foe.fireAtWill = false; me.fireAtWill = true;
    me.reload = 0; me.ammo = 20;
    const ammo0 = me.ammo, t0 = window.T.G.battleTime;
    window.T.orders.orderMove(me, me.x, me.z, Math.PI, 0, true); // face the enemy behind
    let shotAt = null, worstManDeg = null;
    for (let t = 0; t < 120; t++) {
      window.__game.simulate(0.05);
      if (me.ammo < ammo0) {
        shotAt = window.T.G.battleTime - t0;
        worstManDeg = Math.max(...me.men.filter(m => m.alive).map(m => {
          let d = Math.abs((m.facing ?? me.facing) - Math.PI) % (Math.PI * 2);
          if (d > Math.PI) d = Math.PI * 2 - d;
          return d * 180 / Math.PI;
        }));
        break;
      }
    }
    return { shotAt, worstManDeg };
  });
  assert.ok(r.shotAt !== null, 'line does fire once turned');
  assert.ok(r.shotAt >= 1.2,
    `first shot after the ~1.3s turn, not at once (was ${r.shotAt?.toFixed(2)}s)`);
  assert.ok(r.worstManDeg <= 60,
    `every man faces within 60deg of target at first shot (worst ${r.worstManDeg?.toFixed(0)}deg)`);
  assert.deepEqual(app.errors, []);
});

test('no cliff: time to face 90..180 degrees changes smoothly', async () => {
  const r = await app.eval(async () => {
    const times = {};
    for (let deg = 90; deg <= 180; deg += 10) {
      await window.__game.startChargeLab({ attacker: 'lineInfRed',
        defender: 'lineInfBlue', distance: 80, seed: 11, order: false });
      const [me, foe] = window.T.G.units;
      foe.fireAtWill = false; me.fireAtWill = false;
      window.__game.simulate(3);
      const want = deg * Math.PI / 180;
      window.T.orders.orderMove(me, me.x, me.z, want, 0, true);
      // Settled on the heading, not passing through it on the
      // way to 180 before wheeling the remainder back.
      let lastOutside = -0.05, settled = false;
      for (let t = 0; t < 160; t++) {
        window.__game.simulate(0.05);
        let d = Math.abs(me.facing - want) % (Math.PI * 2);
        if (d > Math.PI) d = Math.PI * 2 - d;
        if (d >= 0.1) lastOutside = (t + 1) * 0.05;
        settled = d < 0.1;
      }
      times[deg] = settled ? lastOutside + 0.05 : null;
    }
    return times;
  });
  let prev = null;
  for (let deg = 90; deg <= 180; deg += 10) {
    assert.ok(r[deg] !== null, `${deg}deg turn completes`);
    if (prev !== null) assert.ok(Math.abs(r[deg] - prev) <= 1,
      `no cliff at ${deg}deg (${prev.toFixed(2)}s -> ${r[deg].toFixed(2)}s)`);
    prev = r[deg];
  }
  assert.deepEqual(app.errors, []);
});

test('no spinning: alternating turn orders wait for the current turn', async () => {
  const r = await app.eval(async () => {
    await window.__game.startChargeLab({ attacker: 'lineInfRed',
      defender: 'lineInfBlue', distance: 80, seed: 11, order: false });
    const [me, foe] = window.T.G.units;
    foe.fireAtWill = false; me.fireAtWill = false;
    window.__game.simulate(3);
    let cumulative = 0, prev = me.facing, flips = 0, wasRear = false;
    for (let t = 0; t < 100; t++) { // 5 s, order every 0.25 s
      if (t % 5 === 0)
        window.T.orders.orderMove(me, me.x, me.z,
          (t / 5) % 2 === 0 ? Math.PI : 0, 0, true);
      window.__game.simulate(0.05);
      let d = me.facing - prev;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      cumulative += Math.abs(d); prev = me.facing;
      let rear = Math.abs(me.facing - Math.PI) % (Math.PI * 2);
      if (rear > Math.PI) rear = Math.PI * 2 - rear;
      const isRear = rear < 0.2;
      if (isRear && !wasRear) flips++;
      wasRear = isRear;
    }
    return { cumulativeDeg: cumulative * 180 / Math.PI, flips };
  });
  assert.ok(r.cumulativeDeg <= 900,
    `turn time caps spinning (turned ${r.cumulativeDeg.toFixed(0)}deg in 5s)`);
  assert.ok(r.flips <= 4, `no more turns than time allows (${r.flips} rear facings)`);
  assert.deepEqual(app.errors, []);
});

test('drill at 40% losses, 140 and 160 degree turns keep dressing', async () => {
  const r = await app.eval(async () => {
    const out = {};
    for (const deg of [140, 160]) {
      await window.__game.startChargeLab({ attacker: 'lineInfRed',
        defender: 'lineInfBlue', distance: 80, seed: 11, order: false });
      const [me, foe] = window.T.G.units;
      foe.fireAtWill = false; me.fireAtWill = false;
      window.__game.simulate(3);
      const alive0 = me.men.filter(m => m.alive);
      alive0.forEach((m, i) => { if (i % 5 < 2) m.alive = false; }); // 40% down
      me.casualties = alive0.length - me.men.filter(m => m.alive).length;
      window.__game.simulate(8); // re-dress fully at reduced strength first
      const men0 = me.men.filter(m => m.alive).map(m => ({ m, x: m.x, z: m.z }));
      const width0 = Math.max(...men0.map(e => e.x)) - Math.min(...men0.map(e => e.x));
      const want = deg * Math.PI / 180;
      window.T.orders.orderMove(me, me.x, me.z, want, 0, true);
      let minWidth = width0, maxMove = 0, faceAt = null;
      for (let t = 0; t < 100; t++) {
        window.__game.simulate(0.05);
        const alive = me.men.filter(m => m.alive);
        minWidth = Math.min(minWidth,
          Math.max(...alive.map(m => m.x)) - Math.min(...alive.map(m => m.x)));
        // 2 m check covers the turn about itself (first ~1.3 s);
        // the remainder wheel then carries men as a wheel does.
        if (t < 27) for (const e of men0)
          maxMove = Math.max(maxMove, Math.hypot(e.m.x - e.x, e.m.z - e.z));
        let d = Math.abs(me.facing - want) % (Math.PI * 2);
        if (d > Math.PI) d = Math.PI * 2 - d;
        if (faceAt === null && d < 0.1) faceAt = (t + 1) * 0.05;
      }
      const right = { x: Math.cos(me.facing), z: Math.sin(me.facing) };
      const proj = men0.map(e => e.m.x * right.x + e.m.z * right.z);
      const finalWidth = Math.max(...proj) - Math.min(...proj);
      out[deg] = { width0, minWidth, finalWidth, maxMove, faceAt,
        alive: men0.length, initial: alive0.length };
    }
    return out;
  });
  for (const deg of [140, 160]) {
    const x = r[deg];
    assert.ok(x.faceAt !== null && x.faceAt <= 3,
      `${deg}deg at 40% losses faces in time (${x.faceAt}s)`);
    assert.ok(x.finalWidth >= x.width0 * 0.85,
      `${deg}deg keeps width (${x.width0.toFixed(1)}m -> ${x.finalWidth.toFixed(1)}m across final facing)`);
    assert.ok(x.maxMove <= 2,
      `${deg}deg no man carried over 2m while turning about (worst ${x.maxMove.toFixed(1)}m)`);
  }
  assert.deepEqual(app.errors, []);
});

test('picture matches battle: men and regiment facing never far apart', async () => {
  const r = await app.eval(async () => {
    await window.__game.startChargeLab({ attacker: 'lineInfRed',
      defender: 'lineInfBlue', distance: 80, seed: 11, order: false });
    const [me, foe] = window.T.G.units;
    foe.fireAtWill = false; me.fireAtWill = false;
    window.__game.simulate(3);
    window.T.frame(); // men start facing north in the picture
    window.T.orders.orderMove(me, me.x, me.z, Math.PI, 0, true);
    let worstDeg = 0, faceAt = null;
    for (let t = 0; t < 60; t++) {
      window.__game.simulate(0.05); // renders at the end of each call
      const alive = me.men.filter(m => m.alive);
      const sx = alive.reduce((s, m) => s + Math.sin(m.facing ?? me.facing), 0);
      const cz = alive.reduce((s, m) => s + Math.cos(m.facing ?? me.facing), 0);
      const avg = Math.atan2(sx, cz);
      let d = Math.abs(avg - me.facing) % (Math.PI * 2);
      if (d > Math.PI) d = Math.PI * 2 - d;
      worstDeg = Math.max(worstDeg, d * 180 / Math.PI);
      let rear = Math.abs(me.facing - Math.PI) % (Math.PI * 2);
      if (rear > Math.PI) rear = Math.PI * 2 - rear;
      if (faceAt === null && rear < 0.1) faceAt = (t + 1) * 0.05;
    }
    return { worstDeg, faceAt };
  });
  assert.ok(r.faceAt !== null && r.faceAt >= 1.1 && r.faceAt <= 1.6,
    `regiment takes ~1.3s to come round (was ${r.faceAt}s)`);
  assert.ok(r.worstDeg <= 90,
    `men vs regiment facing within 90deg (worst ${r.worstDeg.toFixed(0)}deg)`);
  assert.deepEqual(app.errors, []);
});
