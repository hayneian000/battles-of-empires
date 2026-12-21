// Physics tests: Rapier rigid-body ballistics for Line of Battle / Voivodes.
// Run via `npm test` (node --test tests/). Node 24 strips types, so the
// game's pure TS module imports directly with no build step or extra deps.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import RAPIER from '@dimforge/rapier3d-compat';
import { mulberry32, gaussian } from '../src/ballistics.ts';

await RAPIER.init();

const G = 9.81;
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const sd = (a) => Math.sqrt(mean(a.map((v) => (v - mean(a)) ** 2)));
const speed = (v) => Math.hypot(v.x, v.y, v.z);

function makeWorld(dt) {
  const world = new RAPIER.World({ x: 0, y: -G, z: 0 });
  world.timestep = dt;
  return world;
}

/** Static ground cuboid, top surface at y = 0. */
function addGround(world, { restitution = 0.45, friction = 0.6, halfX = 2000 } = {}) {
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0),
  );
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(halfX, 0.5, 200)
      .setRestitution(restitution)
      .setFriction(friction),
    body,
  );
  return body;
}

test('cannonball: analytic trajectory, ricochet bounces, rolls to a stop', () => {
  // 55 m/s is slow for solid shot (a real 12-pdr leaves at ~440 m/s) but is
  // the game-scale speed where ricochet through a formation reads well.
  const dt = 1 / 120; // fast ball: substep so contact timing stays honest
  const world = makeWorld(dt);
  addGround(world);

  const v0 = 55, elev = (4 * Math.PI) / 180, y0 = 1.2, r = 0.18;
  const vx0 = v0 * Math.cos(elev), vy0 = v0 * Math.sin(elev);
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(0, y0, 0)
      .setLinvel(vx0, vy0, 0)
      .setCcdEnabled(true)
      // Rapier has no rolling friction: with damping 0 this ball settles into
      // a roll at ~39 m/s and never slows (measured). Angular damping is the
      // rolling-resistance proxy (ground deformation / turf drag); it does
      // not affect the flight phase, where spin is still ~0.
      .setAngularDamping(0.45),
  );
  world.createCollider(
    RAPIER.ColliderDesc.ball(r)
      .setRestitution(0.45)
      .setFriction(0.6)
      // Default combine rule averages coefficients, which would halve the
      // intended restitution against a 0-restitution collider. Max = the
      // ball's own material values win, as the game intends.
      .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Max)
      .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Max),
    body,
  );

  // Analytic (drag-free) expectations.
  const apexAnalytic = y0 + (vy0 * vy0) / (2 * G);
  const tImpact = (vy0 + Math.sqrt(vy0 * vy0 + 2 * G * (y0 - r))) / G;
  const xImpactAnalytic = vx0 * tImpact;
  const yAt27Analytic = y0 + vy0 * (27 / vx0) - 0.5 * G * (27 / vx0) ** 2;

  let apex = 0, yAt27 = null, prev = { x: 0, y: y0 }, prevVy = vy0;
  const bounces = [];
  const seconds = 40;
  for (let i = 0; i < seconds / dt; i++) {
    world.step();
    const p = body.translation(), v = body.linvel();
    apex = Math.max(apex, p.y);
    if (yAt27 === null && p.x >= 27) {
      const f = (27 - prev.x) / (p.x - prev.x);
      yAt27 = prev.y + (p.y - prev.y) * f;
    }
    // A bounce: falling fast one step, moving up the next.
    if (prevVy < -0.8 && v.y > 0.3) {
      bounces.push({ t: (i + 1) * dt, x: p.x, vyIn: prevVy, vyOut: v.y, vx: v.x });
    }
    prev = { ...p }; prevVy = v.y;
  }
  const pEnd = body.translation(), vEnd = body.linvel();
  const finalSpeed = speed(vEnd);
  console.log(
    `[cannonball] apex=${apex.toFixed(3)}m (analytic ${apexAnalytic.toFixed(3)}), ` +
    `y@27m=${yAt27.toFixed(3)} (analytic ${yAt27Analytic.toFixed(3)}), ` +
    `first bounce x=${bounces[0]?.x.toFixed(1)}m (analytic ${xImpactAnalytic.toFixed(1)}), ` +
    `bounces=${bounces.length} at x=${bounces.map((b) => b.x.toFixed(0)).join('/')}, ` +
    `rebound ratio=${(bounces[0].vyOut / -bounces[0].vyIn).toFixed(2)}, ` +
    `total distance=${pEnd.x.toFixed(0)}m, final speed=${finalSpeed.toFixed(2)} m/s`,
  );

  // Semi-implicit Euler at 120 Hz: apex error is O(vy*dt/2) ~ 1.6 cm.
  assert.ok(Math.abs(apex - apexAnalytic) < 0.06,
    `apex ${apex} vs analytic ${apexAnalytic}`);
  assert.ok(Math.abs(yAt27 - yAt27Analytic) < 0.08,
    `mid-flight height ${yAt27} vs analytic ${yAt27Analytic}`);
  // Bounce is detected on the first step after rebound, so x can lag the
  // true impact point by up to vx*dt ~ 0.46 m plus contact slop.
  assert.ok(Math.abs(bounces[0].x - xImpactAnalytic) < 2.5,
    `first bounce ${bounces[0].x} vs analytic impact ${xImpactAnalytic}`);
  assert.ok(bounces.length >= 2, `expected >=2 ricochet bounces, got ${bounces.length}`);
  const rebound = bounces[0].vyOut / -bounces[0].vyIn;
  assert.ok(rebound > 0.3 && rebound < 0.6,
    `rebound ratio ${rebound} should be near restitution 0.45`);
  assert.ok(pEnd.x > 120 && pEnd.x < 700,
    `total travel ${pEnd.x}m should be a long ricochet roll, not a dud or a rocket`);
  assert.ok(finalSpeed < 3 || body.isSleeping(),
    `ball should slow/roll to near rest, final speed ${finalSpeed}`);
  assert.ok(Math.abs(pEnd.y - r) < 0.05, `ball should rest on ground, y=${pEnd.y}`);
  world.free();
});

test('cannonball vs stone wall: stopped and rebounds, never tunnels', () => {
  const dt = 1 / 120;
  const world = makeWorld(dt);
  addGround(world);
  const wallFaceX = 79.5;
  const wall = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(80, 2, 0),
  );
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(0.5, 2, 6).setRestitution(0.25).setFriction(0.6),
    wall,
  );
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(0, 3, 0).setLinvel(40, 1.4, 0)
      .setCcdEnabled(true).setAngularDamping(0.45),
  );
  world.createCollider(
    RAPIER.ColliderDesc.ball(0.18).setRestitution(0.45).setFriction(0.6)
      .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Max),
    body,
  );
  let maxX = 0, minVxAfterHit = Infinity;
  for (let i = 0; i < 6 / dt; i++) {
    world.step();
    const p = body.translation(), v = body.linvel();
    maxX = Math.max(maxX, p.x);
    if (maxX > wallFaceX - 1) minVxAfterHit = Math.min(minVxAfterHit, v.x);
  }
  const pEnd = body.translation();
  console.log(
    `[wall] max centre x=${maxX.toFixed(2)}m (wall face ${wallFaceX}), ` +
    `rebound vx=${minVxAfterHit.toFixed(1)} m/s, ends at x=${pEnd.x.toFixed(1)}m`,
  );
  assert.ok(maxX < wallFaceX + 0.1, `ball tunneled into/past wall: maxX=${maxX}`);
  assert.ok(minVxAfterHit < -3, `ball should rebound off wall, min vx=${minVxAfterHit}`);
  assert.ok(pEnd.x < maxX - 10, 'ball should end up well back from the wall');
  world.free();
});

test('cannonball vs rising slope: deflected upward, forward speed bled off', () => {
  const dt = 1 / 120;
  const world = makeWorld(dt);
  addGround(world);
  // Terrain-ish ramp: cuboid rotated 22 degrees, rising toward +x.
  const ang = (22 * Math.PI) / 180;
  const ramp = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed()
      .setTranslation(70, 1.8, 0)
      .setRotation({ x: 0, y: 0, z: Math.sin(ang / 2), w: Math.cos(ang / 2) }),
  );
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(12, 0.5, 8).setRestitution(0.45).setFriction(0.6),
    ramp,
  );
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(0, 1.2, 0).setLinvel(45, 2.5, 0)
      .setCcdEnabled(true).setAngularDamping(0.45),
  );
  world.createCollider(
    RAPIER.ColliderDesc.ball(0.18).setRestitution(0.45).setFriction(0.6)
      .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Max),
    body,
  );
  let maxYAfterSlope = 0, maxVyAfterSlope = -Infinity, minVxAfterSlope = Infinity;
  for (let i = 0; i < 8 / dt; i++) {
    world.step();
    const p = body.translation(), v = body.linvel();
    if (p.x > 58) { // ramp footprint starts around x=59
      maxYAfterSlope = Math.max(maxYAfterSlope, p.y);
      maxVyAfterSlope = Math.max(maxVyAfterSlope, v.y);
      minVxAfterSlope = Math.min(minVxAfterSlope, v.x);
    }
  }
  console.log(
    `[slope] after ramp: max height=${maxYAfterSlope.toFixed(1)}m, ` +
    `max vy=${maxVyAfterSlope.toFixed(1)} m/s, min vx=${minVxAfterSlope.toFixed(1)} m/s (fired at 45)`,
  );
  assert.ok(maxVyAfterSlope > 5,
    `slope should deflect ball upward, max vy=${maxVyAfterSlope}`);
  assert.ok(maxYAfterSlope > 6,
    `ball should be thrown well above its 1.2m muzzle line, max y=${maxYAfterSlope}`);
  assert.ok(minVxAfterSlope < 25,
    `slope should bleed forward speed, min vx=${minVxAfterSlope}`);
  world.free();
});

test('canister: 28-pellet cone spreads plausibly at 60 m and drops', () => {
  const dt = 1 / 240;
  const world = makeWorld(dt);
  // Ground in group 1; pellets in group 2 colliding only with group 1, so
  // pellets spawned at one muzzle point do not explode off each other.
  const ground = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0),
  );
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(500, 0.5, 100).setCollisionGroups((1 << 16) | 0xffff),
    ground,
  );

  const rng = mulberry32(42);
  const sigma = (3.5 * Math.PI) / 180; // cone sigma, radians
  const muzzleSpeed = 180, muzzleY = 12; // battery on a hilltop, fired level
  const pellets = [];
  for (let i = 0; i < 28; i++) {
    const pitch = gaussian(rng) * sigma, yaw = gaussian(rng) * sigma;
    const dir = {
      x: Math.cos(pitch) * Math.cos(yaw),
      y: Math.sin(pitch),
      z: -Math.cos(pitch) * Math.sin(yaw),
    };
    const b = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(0, muzzleY, 0)
        .setLinvel(dir.x * muzzleSpeed, dir.y * muzzleSpeed, dir.z * muzzleSpeed)
        .setCcdEnabled(true),
    );
    world.createCollider(
      RAPIER.ColliderDesc.ball(0.03).setCollisionGroups((2 << 16) | 1),
      b,
    );
    pellets.push({ b, vy0: dir.y * muzzleSpeed, prev: { x: 0, y: muzzleY, z: 0 }, cross: null });
  }

  for (let i = 0; i < 2 / dt && pellets.some((p) => !p.cross); i++) {
    world.step();
    const t = (i + 1) * dt;
    for (const p of pellets) {
      if (p.cross) continue;
      const pos = p.b.translation();
      if (pos.x >= 60) {
        const f = (60 - p.prev.x) / (pos.x - p.prev.x);
        p.cross = {
          y: p.prev.y + (pos.y - p.prev.y) * f,
          z: p.prev.z + (pos.z - p.prev.z) * f,
          t: t - dt + f * dt,
        };
      }
      p.prev = { ...pos };
    }
  }

  assert.ok(pellets.every((p) => p.cross), 'every pellet should reach 60 m');
  const ys = pellets.map((p) => p.cross.y), zs = pellets.map((p) => p.cross.z);
  // Gravity deficit per pellet: actual height minus where its initial
  // vertical velocity alone would have put it. Sample pitch bias cancels.
  const deficits = pellets.map((p) => p.cross.y - (muzzleY + p.vy0 * p.cross.t));
  const expectedSd = Math.tan(sigma) * 60; // ~3.7 m at 60 m
  console.log(
    `[canister @60m] lateral sd=${sd(zs).toFixed(2)}m, vertical sd=${sd(ys).toFixed(2)}m ` +
    `(cone predicts ~${expectedSd.toFixed(1)}m), max |z|=${Math.max(...zs.map(Math.abs)).toFixed(1)}m, ` +
    `mean y=${mean(ys).toFixed(2)}m vs muzzle line ${muzzleY}m, ` +
    `mean gravity deficit=${mean(deficits).toFixed(2)}m`,
  );
  // 28 samples: sd estimate itself has ~13% sampling noise; band is wide
  // enough for that, tight enough to catch a laser or a 50 m blast.
  assert.ok(sd(zs) > 1.8 && sd(zs) < 6.5, `lateral sd ${sd(zs)}m implausible`);
  assert.ok(sd(ys) > 1.8 && sd(ys) < 6.5, `vertical sd ${sd(ys)}m implausible`);
  assert.ok(Math.max(...zs.map(Math.abs)) < 16, 'no pellet should be flung 16 m+ sideways');
  assert.ok(mean(ys) < muzzleY, 'pellet cloud centre should drop below the muzzle line');
  // t to 60 m at 180 m/s ~ 0.33 s, so drop ~ 0.5*g*t^2 ~ 0.55 m.
  assert.ok(mean(deficits) < -0.25 && mean(deficits) > -0.85,
    `gravity deficit ${mean(deficits)}m should be about -0.55m`);
  world.free();
});

test('arrow arc vs musket flat trajectory over a 7 m wall', () => {
  // Same wall, two eras: a lobbed arrow clears it and lands ~155 m out;
  // a musket ball fired flat is still at chest height at the wall and hits it.
  // Drag-free: real arrows lose range to drag, so this is the upper bound.
  const dt = 1 / 240;
  const wallX = 70, wallHeight = 7;
  const setup = () => {
    const world = makeWorld(dt);
    addGround(world, { restitution: 0.2, halfX: 600 });
    const wall = world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(wallX, wallHeight / 2, 0),
    );
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.5, wallHeight / 2, 10)
        .setRestitution(0.1).setFriction(0.6),
      wall,
    );
    return world;
  };

  // Arrow: 55 m/s at 15 degrees from 1.6 m (strong bow / crossbow bolt).
  const v = 55, elev = (15 * Math.PI) / 180, y0 = 1.6;
  const vx = v * Math.cos(elev), vy = v * Math.sin(elev);
  const apexAnalytic = y0 + (vy * vy) / (2 * G);
  const tWall = wallX / vx;
  const yWallAnalytic = y0 + vy * tWall - 0.5 * G * tWall ** 2;
  const tLand = (vy + Math.sqrt(vy * vy + 2 * G * y0)) / G;
  const rangeAnalytic = vx * tLand;

  const worldA = setup();
  const arrow = worldA.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic().setTranslation(0, y0, 0)
      .setLinvel(vx, vy, 0).setCcdEnabled(true),
  );
  worldA.createCollider(RAPIER.ColliderDesc.ball(0.02).setRestitution(0.1), arrow);
  let apex = 0, yAtWall = null, landX = null, prev = { x: 0, y: y0 };
  for (let i = 0; i < 8 / dt && landX === null; i++) {
    worldA.step();
    const p = arrow.translation();
    apex = Math.max(apex, p.y);
    if (yAtWall === null && p.x >= wallX) {
      const f = (wallX - prev.x) / (p.x - prev.x);
      yAtWall = prev.y + (p.y - prev.y) * f;
    }
    if (i > 1 / dt && p.y <= 0.03) landX = p.x; // first ground contact
    prev = { ...p };
  }
  worldA.free();

  // Musket ball: 320 m/s fired flat from 1.45 m at the same wall.
  const worldM = setup();
  const ball = worldM.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 1.45, 0)
      .setLinvel(320, 0, 0).setCcdEnabled(true),
  );
  worldM.createCollider(RAPIER.ColliderDesc.ball(0.009).setRestitution(0.1), ball);
  let maxX = 0, yAtMaxX = 0, minVx = Infinity;
  for (let i = 0; i < 2 / dt; i++) {
    worldM.step();
    const p = ball.translation(), vel = ball.linvel();
    if (p.x > maxX) { maxX = p.x; yAtMaxX = p.y; }
    minVx = Math.min(minVx, vel.x);
  }
  worldM.free();

  console.log(
    `[arrow] apex=${apex.toFixed(1)}m (analytic ${apexAnalytic.toFixed(1)}), ` +
    `height over wall @${wallX}m=${yAtWall.toFixed(1)}m (wall ${wallHeight}m, analytic ${yWallAnalytic.toFixed(1)}), ` +
    `lands x=${landX.toFixed(0)}m (analytic ${rangeAnalytic.toFixed(0)}); ` +
    `[musket flat] stopped at x=${maxX.toFixed(1)}m, height there=${yAtMaxX.toFixed(2)}m`,
  );
  assert.ok(Math.abs(apex - apexAnalytic) < 0.15, `arrow apex ${apex} vs ${apexAnalytic}`);
  assert.ok(Math.abs(yAtWall - yWallAnalytic) < 0.2,
    `arrow height at wall ${yAtWall} vs analytic ${yWallAnalytic}`);
  assert.ok(yAtWall > wallHeight + 1,
    `arrow should clear the ${wallHeight}m wall with margin, at ${yAtWall}m`);
  assert.ok(landX > 140 && landX < 175, `arrow range ${landX}m should be ~155m`);
  assert.ok(Math.abs(landX - rangeAnalytic) < 3,
    `arrow landing ${landX} vs analytic ${rangeAnalytic}`);
  assert.ok(maxX < wallX - 0.3, `flat musket ball should hit the wall, reached x=${maxX}`);
  assert.ok(yAtMaxX < 2, `musket ball should strike wall at chest height, y=${yAtMaxX}`);
  assert.ok(minVx < 0, 'musket ball should rebound/stop at the wall, not pass through');
});

test('Posada rock: rolls down slope, gains speed, slams into the valley floor', () => {
  const dt = 1 / 120;
  const world = makeWorld(dt);
  addGround(world, { restitution: 0.35, friction: 0.8, halfX: 600 });
  // Hillside: cuboid rotated -25 degrees so its top face descends toward +x.
  const ang = (-25 * Math.PI) / 180;
  const ramp = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed()
      .setTranslation(0, 9, 0)
      .setRotation({ x: 0, y: 0, z: Math.sin(ang / 2), w: Math.cos(ang / 2) }),
  );
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(14, 0.5, 6).setRestitution(0.2).setFriction(0.8),
    ramp,
  );
  // Rock resting on the slope 10 m up from ramp centre, released from rest.
  const r = 0.6;
  const normal = { x: -Math.sin(ang), y: Math.cos(ang) };
  const surf = { x: 0.5 * normal.x - 10 * Math.cos(ang), y: 9 + 0.5 * normal.y - 10 * Math.sin(ang) };
  const start = { x: surf.x + r * normal.x, y: surf.y + r * normal.y };
  const rock = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(start.x, start.y, 0)
      .setCcdEnabled(true).setAngularDamping(0.05),
  );
  world.createCollider(
    RAPIER.ColliderDesc.ball(r).setRestitution(0.35).setFriction(0.8)
      .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Max)
      .setDensity(2.5),
    rock,
  );

  let maxSpeed = 0, exitSpeed = null, impact = null, prevVy = 0, bounces = 0;
  for (let i = 0; i < 10 / dt; i++) {
    world.step();
    const p = rock.translation(), v = rock.linvel(), sp = speed(v);
    maxSpeed = Math.max(maxSpeed, sp);
    if (exitSpeed === null && p.x > 13) exitSpeed = sp; // past the ramp's low lip
    if (impact === null && p.x > 13 && p.y <= r + 0.03 && v.y > -1) {
      impact = { x: p.x, speed: sp, vyBefore: prevVy };
    }
    if (p.x > 13 && prevVy < -1 && v.y > 0.4) bounces++;
    prevVy = v.y;
  }
  const pEnd = rock.translation();
  const travel = pEnd.x - start.x;
  // Energy bound: free-fall speed from start height is the absolute ceiling.
  const freeFallCeiling = Math.sqrt(2 * G * (start.y - r));
  console.log(
    `[rock] start=(${start.x.toFixed(1)}, ${start.y.toFixed(1)})m at rest, ` +
    `slope-exit speed=${exitSpeed?.toFixed(1)} m/s, max speed=${maxSpeed.toFixed(1)} m/s ` +
    `(free-fall ceiling ${freeFallCeiling.toFixed(1)}), ` +
    `ground impact at x=${impact?.x.toFixed(1)}m speed=${impact?.speed.toFixed(1)} m/s ` +
    `vy=${impact?.vyBefore.toFixed(1)} m/s, bounces=${bounces}, total travel=${travel.toFixed(0)}m`,
  );
  assert.ok(exitSpeed > 8, `rock should leave slope fast, exit speed ${exitSpeed}`);
  assert.ok(maxSpeed > 10, `rock should gain serious speed, max ${maxSpeed}`);
  assert.ok(maxSpeed < freeFallCeiling + 0.5,
    `rock speed ${maxSpeed} must not beat energy conservation (${freeFallCeiling})`);
  assert.ok(impact && impact.speed > 9 && impact.vyBefore < -5,
    `rock should slam the valley floor, impact=${JSON.stringify(impact)}`);
  assert.ok(bounces >= 1, 'rock should bounce on the valley floor');
  assert.ok(travel > 50, `rock should crash far into the valley, travelled ${travel}m`);
  world.free();
});
