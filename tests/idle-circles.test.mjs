// Idle-circling regression (movement owner, Ian Dec 22: "Agincourt units
// doing circles with no command").
//
// Root cause was the friendly unit-centre avoidance in applySeparation:
// a got `+perp*1.15 - u*.25`, b got `-perp*1.15 - u*.25` (b's radial sign
// wrong). In the relative frame radial cancels, tangential adds, so the
// separation vector purely rotated at constant length - any friendly pair
// inside minD orbited forever (~4 m/s, ~5s period) and never resolved.
// Agincourt spawns Henry 7m behind the Centre Battle with minD floored at
// 9m, so it fired at t=0 with no command and chained into neighbours.
//
// The fix is friendlyAvoidanceStep in movement.ts's pure collision core:
// truly radial separation that settles, idle pairs never pushed (authored
// deployment holds still), closing units sidestep to their own right.
// Extracted + transpiled exactly as the game runs it (collision.test.mjs
// pattern); deployments/widths come from the real scenario data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { SCENARIOS, MEDIEVAL_SCENARIOS } from './data-helper.mjs';
import { SIEGE } from '../src/data/custom.ts';
import { WESTERN_MEDIEVAL_UNITS as MEDIEVAL_UNITS } from '../src/data/units/western-medieval.ts';
import { UNITS } from '../src/data/units/index.ts';
import { ARTILLERY } from '../src/data/weapons/index.ts';

const src = readFileSync(new URL('../src/movement.ts', import.meta.url), 'utf8');
const begin = src.indexOf('// === PURE COLLISION CORE BEGIN ===');
const end = src.indexOf('// === PURE COLLISION CORE END ===');
assert.ok(begin > 0 && end > begin, 'pure collision core markers present');
const js = ts.transpileModule(src.slice(begin, end), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const mod = { exports: {} };
new Function('module', 'exports', js)(mod, mod.exports);
const { friendlyAvoidanceStep } = mod.exports;
assert.equal(typeof friendlyAvoidanceStep, 'function', 'friendlyAvoidanceStep exported from pure core');

// Wiring contract: applySeparation must route through the pure step with
// idle units as anchors, not re-inline a shear push.
test('wiring: applySeparation uses friendlyAvoidanceStep, no shear push remains', () => {
  assert.match(src, /friendlyAvoidanceStep\(fillFriendly\(sepFriendlyA, a\), fillFriendly\(sepFriendlyB, b\), minD, dt\)/);
  assert.doesNotMatch(src, /px\*pushAmt/, 'old orbiting shear push is gone');
  assert.match(src, /out\.mobility = routing \? 0 : active \? 1 : \.08;/);
});

const DEFS = { ...UNITS, ...MEDIEVAL_UNITS };
const MISSILE_FOOT = ['musket', 'rifle1877', 'arquebus', 'handgun', 'bow', 'compositeBow', 'crossbow'];
// unitWidth() replica (units.ts): line files from men/ranks, spacing by arm.
function spawnWidth(spawn) {
  const def = DEFS[spawn.def];
  if (!def) return 4;
  const n = Math.max(6, Math.round(def.men * (spawn.scale ?? 1)));
  if (def.artillery) return Math.max(4, (ARTILLERY[def.artillery].guns - 1) * 9 + 3);
  const f = spawn.formation || def.formations[0];
  if (f === 'square' || f === 'schiltron') return Math.max(9, Math.ceil(n / 4) * .85);
  let ranks = 3, spacing = .82;
  if (!def.mounted && def.missile && MISSILE_FOOT.includes(def.missile)) ranks = 2;
  if (f === 'column') { ranks = Math.ceil(n / 6); spacing = .85; }
  else if (f === 'loose') { ranks = 2; spacing = 2.1; }
  else if (f === 'shieldwall' || f === 'testudo') { ranks = 4; spacing = .72; }
  else if (f === 'wedge') { ranks = Math.ceil(Math.sqrt(n * 1.6)); spacing = .95; }
  else if (def.mounted) { ranks = 2; spacing = 1.7; }
  const files = f === 'wedge' ? ranks : Math.ceil(n / ranks);
  return Math.max(4, (files - 1) * spacing);
}
const minDFor = (a, b) => Math.max(9, (a.width + b.width) * .30);

function deploymentBodies(sc, active) {
  return sc.units.map(s => ({
    name: s.name || DEFS[s.def]?.name || s.def, side: s.side,
    x: s.x, z: s.z, x0: s.x, z0: s.z, px: s.x, pz: s.z,
    vx: 0, vz: 0, facing: s.facing, width: spawnWidth(s),
    mobility: active ? 1 : .08, active, path: 0, headRot: 0, lastHead: null,
  }));
}
// All friendly pairs, 10Hz separation cadence, exactly as applySeparation.
function simulatePairs(bodies, seconds) {
  const dt = .1;
  for (let t = 0; t < seconds; t += dt) {
    for (let i = 0; i < bodies.length; i++) for (let j = i + 1; j < bodies.length; j++) {
      const a = bodies[i], b = bodies[j];
      if (a.side !== b.side) continue;
      const minD = minDFor(a, b);
      if (Math.hypot(b.x - a.x, b.z - a.z) >= minD) continue;
      const s = friendlyAvoidanceStep(a, b, minD, dt);
      a.x += s.ax; a.z += s.az; b.x += s.bx; b.z += s.bz;
    }
    for (const b of bodies) {
      const dx = b.x - b.px, dz = b.z - b.pz, step = Math.hypot(dx, dz);
      b.path += step;
      if (step > .01) {
        const h = Math.atan2(dx, -dz);
        if (b.lastHead !== null) {
          let d = h - b.lastHead;
          while (d > Math.PI) d -= 2 * Math.PI;
          while (d < -Math.PI) d += 2 * Math.PI;
          b.headRot += Math.abs(d);
        }
        b.lastHead = h;
      }
      b.px = b.x; b.pz = b.z;
    }
  }
  for (const b of bodies) b.net = Math.hypot(b.x - b.x0, b.z - b.z0);
  return bodies;
}

test('agincourt deployment: idle pairs inside minD exist at spawn (the trigger)', () => {
  const sc = MEDIEVAL_SCENARIOS.find(s => s.id === 'agincourt');
  const bodies = deploymentBodies(sc, false);
  const inside = [];
  for (let i = 0; i < bodies.length; i++) for (let j = i + 1; j < bodies.length; j++) {
    const a = bodies[i], b = bodies[j];
    if (a.side !== b.side) continue;
    const d = Math.hypot(b.x - a.x, b.z - a.z), minD = minDFor(a, b);
    if (d < minD) inside.push(`${a.name} <-> ${b.name} d=${d.toFixed(1)} minD=${minD.toFixed(1)}`);
  }
  console.log(`[circles] agincourt spawn pairs inside minD: ${inside.join('; ') || 'none'}`);
  assert.ok(inside.length >= 1, 'regression needs the authored close pair (Henry behind Centre)');
});

test('agincourt idle 60s: zero displacement, zero path, zero heading rotation', () => {
  const sc = MEDIEVAL_SCENARIOS.find(s => s.id === 'agincourt');
  const bodies = simulatePairs(deploymentBodies(sc, false), 60);
  for (const b of bodies) {
    assert.ok(b.net < .01 && b.path < .01 && b.headRot < .01,
      `${b.name} moved idle: net=${b.net.toFixed(2)} path=${b.path.toFixed(2)} headRot=${b.headRot.toFixed(2)}`);
  }
  console.log('[circles] agincourt idle 60s: all units net=0 path=0');
});

test('all battles idle 30s: no unit circles (path bounded, ratio bounded)', () => {
  const all = [...SCENARIOS, ...MEDIEVAL_SCENARIOS, SIEGE];
  let worst = { path: 0 };
  for (const sc of all) {
    const bodies = simulatePairs(deploymentBodies(sc, false), 30);
    for (const b of bodies) {
      if (b.path > worst.path) worst = { path: b.path, sc: sc.id, name: b.name };
      assert.ok(b.path < .5, `${sc.id}/${b.name} idle path ${b.path.toFixed(2)}m in 30s`);
      assert.ok(b.path / Math.max(b.net, .01) < 3 || b.path < .5,
        `${sc.id}/${b.name} path/net circling ratio`);
    }
  }
  console.log(`[circles] all ${all.length} battles idle 30s: worst path=${worst.path.toFixed(3)}m (${worst.sc}/${worst.name || '-'})`);
});

test('even if every unit is marked active at spawn, separation settles (no orbit)', () => {
  // Defence in depth: the radial term alone must not circle. Zero velocity,
  // all active, Agincourt geometry, 60s - units may space out to minD but
  // path must stay ~net (a circle would give path >> net and headRot ~2pi+).
  const sc = MEDIEVAL_SCENARIOS.find(s => s.id === 'agincourt');
  const bodies = simulatePairs(deploymentBodies(sc, true), 60);
  for (const b of bodies) {
    assert.ok(b.path < 6, `${b.name} path ${b.path.toFixed(2)}m`);
    assert.ok(b.path < b.net * 2 + .5,
      `${b.name} circling: path=${b.path.toFixed(2)} net=${b.net.toFixed(2)}`);
    assert.ok(b.headRot < Math.PI, `${b.name} heading rotated ${(b.headRot * 180 / Math.PI).toFixed(0)}deg`);
  }
  const moved = bodies.filter(b => b.net > .05)
    .map(b => `${b.name} net=${b.net.toFixed(2)} path=${b.path.toFixed(2)}`);
  console.log(`[circles] agincourt all-active settle: ${moved.join('; ') || 'none moved'}`);
});

function mover(x, z, facing, speed, o = {}) {
  return { x, z, x0: x, z0: z, px: x, pz: z, facing, width: o.width ?? 14,
    vx: Math.sin(facing) * speed, vz: -Math.cos(facing) * speed,
    mobility: o.mobility ?? 1, active: o.active ?? true, path: 0, headRot: 0, lastHead: null, speed };
}
// March bodies toward fixed destinations at constant speed, avoidance 10Hz.
function march(bodies, dests, seconds) {
  const dt = .1;
  for (let t = 0; t < seconds; t += dt) {
    bodies.forEach((b, i) => {
      const dx = dests[i].x - b.x, dz = dests[i].z - b.z, d = Math.hypot(dx, dz);
      if (d > .1 && b.speed > 0) {
        b.vx = dx / d * b.speed; b.vz = dz / d * b.speed;
        b.facing = Math.atan2(dx, -dz);
        b.x += b.vx * dt; b.z += b.vz * dt;
      } else { b.vx = 0; b.vz = 0; }
    });
    for (let i = 0; i < bodies.length; i++) for (let j = i + 1; j < bodies.length; j++) {
      const a = bodies[i], b = bodies[j], minD = minDFor(a, b);
      if (Math.hypot(b.x - a.x, b.z - a.z) >= minD) continue;
      const s = friendlyAvoidanceStep(a, b, minD, dt);
      a.x += s.ax; a.z += s.az; b.x += s.bx; b.z += s.bz;
    }
    for (const b of bodies) {
      const step = Math.hypot(b.x - b.px, b.z - b.pz);
      b.path += step;
      if (step > .01) {
        const h = Math.atan2(b.x - b.px, -(b.z - b.pz));
        if (b.lastHead !== null) {
          let d = h - b.lastHead;
          while (d > Math.PI) d -= 2 * Math.PI;
          while (d < -Math.PI) d += 2 * Math.PI;
          b.headRot += Math.abs(d);
        }
        b.lastHead = h;
      }
      b.px = b.x; b.pz = b.z;
    }
  }
  for (const b of bodies) b.net = Math.hypot(b.x - b.x0, b.z - b.z0);
  return bodies;
}

test('passage of lines: head-on friendly units sidestep and pass, no orbit/deadlock', () => {
  const a = mover(0, 30, 0, 1.65);            // marching north
  const b = mover(0, -30, Math.PI, 1.65);     // marching south, same lane
  march([a, b], [{ x: 0, z: -60 }, { x: 0, z: 60 }], 60);
  console.log(`[circles] passage: a z=${a.z.toFixed(1)} path=${a.path.toFixed(1)} net=${a.net.toFixed(1)} ` +
    `headRot=${(a.headRot * 180 / Math.PI).toFixed(0)}deg; b z=${b.z.toFixed(1)} path=${b.path.toFixed(1)}`);
  assert.ok(a.z < -30 && b.z > 30, `they passed each other (a.z=${a.z.toFixed(1)} b.z=${b.z.toFixed(1)})`);
  assert.ok(a.path / a.net < 1.6 && b.path / b.net < 1.6, 'path/net bounded, no circling');
  assert.ok(a.headRot < Math.PI && b.headRot < Math.PI, 'heading rotation bounded');
});

test('marching through an idle friendly: mover avoids, idle unit stays put', () => {
  const idle = mover(0, 0, 0, 0, { active: false, mobility: .08 });
  const mv = mover(0, 40, 0, 1.65);
  march([idle, mv], [{ x: 0, z: 0 }, { x: 0, z: -60 }], 60);
  console.log(`[circles] through idle: idle net=${idle.net.toFixed(2)} path=${idle.path.toFixed(2)}; ` +
    `mover z=${mv.z.toFixed(1)} path/net=${(mv.path / mv.net).toFixed(2)}`);
  assert.ok(mv.z < -30, 'mover got past');
  assert.ok(idle.net < 1 && idle.path < 2, `idle unit shoved: net=${idle.net.toFixed(2)} path=${idle.path.toFixed(2)}`);
  assert.ok(mv.path / mv.net < 1.6, 'mover did not circle');
});

test('router through idle friendly: router unpushed, idle steps aside, no orbit', () => {
  const idle = mover(0, 0, 0, 0, { active: false, mobility: .08 });
  const router = mover(0, 40, 0, 3.2, { mobility: 0 }); // active, unstoppable
  march([idle, router], [{ x: 0, z: 0 }, { x: 0, z: -80 }], 40);
  console.log(`[circles] router: idle net=${idle.net.toFixed(2)} path=${idle.path.toFixed(2)}; router z=${router.z.toFixed(1)}`);
  assert.ok(router.z < -40, 'router passed through');
  assert.ok(idle.path < 5 && idle.path < idle.net * 3 + 1,
    `idle circled: path=${idle.path.toFixed(2)} net=${idle.net.toFixed(2)}`);
});

test('braced facing lock: helper + guards in movement/combat/ai', async () => {
  const { bracedFormation } = await import('../src/data/weapons/index.ts');
  for (const f of ['square', 'schiltron', 'shieldwall', 'testudo'])
    assert.ok(bracedFormation(f), `${f} braced`);
  for (const f of ['line', 'column', 'loose', 'wedge'])
    assert.ok(!bracedFormation(f), `${f} not braced`);
  // attack-stop facing (movement), engaged-idle turn-to-face (combat),
  // AI halt-and-face snap (ai) all skip braced formations; ordered-move
  // turning in updateUnitMovement is untouched.
  assert.match(src, /else if \(!bracedFormation\(u\.formation\)\) \{\s*\n\s*\/\/ Braced formations keep their facing/);
  const combatSrc = readFileSync(new URL('../src/combat.ts', import.meta.url), 'utf8');
  assert.match(combatSrc, /bracedFormation\(u\.formation\) \|\| \/\/ braced facing locked/);
  const aiSrc = readFileSync(new URL('../src/ai.ts', import.meta.url), 'utf8');
  // FAW arc discipline: the AI halt-and-face facing snaps are gone -
  // AI shooters turn by explicit attack order (bounded movement
  // turn), braced formations halt and keep facing. No facing snap
  // anywhere in ai.ts.
  assert.ok(!/u\.facing\s*=/.test(aiSrc), 'no AI facing snap remains');
  assert.equal((aiSrc.match(/else if \(!bracedFormation\(u\.formation\)\) \{/g) || []).length, 2,
    'both AI shooter plans guard braced before explicit attack');
});
