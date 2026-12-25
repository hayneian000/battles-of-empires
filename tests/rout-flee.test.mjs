// Lane K rout/flee: routed units drop formation/weapons posture,
// flee continuously to their OWN edge and despawn, rally only
// unshattered + before the edge band + with the general, shattered
// never, pursuit kills. Pure rules in src/command.ts exercised as
// the game runs them; morale/movement/ai/combat wiring asserted as
// static contract (those modules cannot be imported by node), and
// the in-game motion proof is scripts/qa-rout-flee.mjs (clip).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  pursuitMeleeMult, routEdgeDistance, routExitFor, routFleeTarget,
  routRallyGate, routStallLane, ROUT_EDGE_X, ROUT_EDGE_Z,
  ROUT_NO_RALLY_EDGE_M,
} from '../src/command.ts';
import { ALL_SCENARIOS } from './data-helper.mjs';

const src = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
const morale = src('../src/morale.ts');
const movement = src('../src/movement.ts');
const combat = src('../src/combat.ts');
const ai = src('../src/ai.ts');
const hud = src('../src/hud.ts');

// Own edge per battle/side, from the authored (flipNS-mirrored)
// deployments. The old hardcoded list had hastings/crecy/targoviste
// fleeing through the enemy; bannockburn deploys east-west.
const EXPECTED_EXIT = {
  sarmizegetusa: { a: ['z', 1], b: ['z', -1] },
  posada: { a: ['z', -1], b: ['z', 1] },
  rovine: { a: ['z', -1], b: ['z', 1] },
  targoviste: { a: ['z', -1], b: ['z', 1] },
  vaslui: { a: ['z', -1], b: ['z', 1] },
  calugareni: { a: ['z', -1], b: ['z', 1] },
  plevna: { a: ['z', -1], b: ['z', 1] },
  hastings: { a: ['z', -1], b: ['z', 1] },
  bannockburn: { a: ['x', -1], b: ['x', 1] },
  crecy: { a: ['z', -1], b: ['z', 1] },
  grunwald: { a: ['z', 1], b: ['z', -1] },
  agincourt: { a: ['z', 1], b: ['z', -1] },
};

test('own edge: every battle, both sides, derived from spawns', () => {
  assert.equal(ALL_SCENARIOS.length, 12);
  for (const sc of ALL_SCENARIOS) {
    for (const side of ['a', 'b']) {
      const exit = routExitFor(sc.units, side);
      const [axis, dir] = EXPECTED_EXIT[sc.id][side];
      assert.equal(exit.axis, axis, `${sc.id} ${side} axis`);
      assert.equal(exit.dir, dir, `${sc.id} ${side} dir`);
      assert.equal(exit.edge, dir * (axis === 'x' ? ROUT_EDGE_X : ROUT_EDGE_Z));
      // Own spawn centroid sits toward the own edge from the enemy
      // centroid: routers run to their own rear, never through the
      // enemy army. (Camp/ambush generals - Targoviste's Sultan -
      // spawn inside the camp, so the centroid is the honest read.)
      const cent = (sd) => {
        const us = sc.units.filter(u => u.side === sd && u.tag !== 'exitSouth'); // Gales second force exits opposite
        return us.reduce((a, u) => a + (axis === 'x' ? u.x : u.z), 0) / us.length;
      };
      assert.ok((cent(side) - cent(side === 'a' ? 'b' : 'a')) * dir > 20,
        `${sc.id} ${side} centroid toward own edge`);
    }
    // Opposite sides leave by opposite edges.
    const ea = routExitFor(sc.units, 'a'), eb = routExitFor(sc.units, 'b');
    assert.equal(ea.axis, eb.axis, `${sc.id} shared axis`);
    assert.equal(ea.dir, -eb.dir, `${sc.id} opposite dirs`);
  }
});

test('flee target is beyond the edge, lane clamped, never arrival', () => {
  for (const exit of [
    { axis: 'z', dir: -1, edge: -ROUT_EDGE_Z },
    { axis: 'z', dir: 1, edge: ROUT_EDGE_Z },
    { axis: 'x', dir: -1, edge: -ROUT_EDGE_X },
    { axis: 'x', dir: 1, edge: ROUT_EDGE_X },
  ]) {
    for (const lane of [-999, -40, 0, 40, 999]) {
      const t = routFleeTarget(exit, lane);
      assert.ok(routEdgeDistance(exit, t.x, t.z) < 0,
        'target past despawn edge');
      assert.ok(Math.abs(t.x) <= ROUT_EDGE_X + 14);
      assert.ok(Math.abs(t.z) <= ROUT_EDGE_Z + 14);
    }
  }
  assert.equal(routEdgeDistance({ axis: 'z', dir: -1, edge: -168 }, 0, -100), 68);
  assert.equal(routEdgeDistance({ axis: 'x', dir: 1, edge: 228 }, 200, 0), 28);
});

test('rally gate: shattered never, edge band never, general required', () => {
  const base = { shattered: false, generalNear: true, isGeneral: false,
    edgeDistanceM: 120 };
  assert.equal(routRallyGate(base).allowed, true);
  assert.equal(routRallyGate({ ...base, shattered: true }).allowed, false,
    'shattered never rallies, general or not');
  assert.equal(routRallyGate({ ...base,
    edgeDistanceM: ROUT_NO_RALLY_EDGE_M - 1 }).allowed, false,
    'in the edge band: leaving, no rally');
  assert.equal(routRallyGate({ ...base,
    edgeDistanceM: ROUT_NO_RALLY_EDGE_M }).allowed, true);
  assert.equal(routRallyGate({ ...base, generalNear: false }).allowed, false,
    'no general at hand: flees off, does not stop and aim');
  assert.equal(routRallyGate({ ...base, generalNear: false,
    isGeneral: true }).allowed, true, 'general rallies his own escort');
  assert.equal(routRallyGate({ ...base, generalNear: false, isGeneral: true,
    shattered: true }).allowed, false);
});

test('pursuit: routers are cut down and barely fight back', () => {
  const cav = pursuitMeleeMult({ attackerMounted: true,
    defenderRouting: true, attackerRouting: false });
  assert.ok(cav.attacker > 2, 'mounted pursuit is the killer');
  const foot = pursuitMeleeMult({ attackerMounted: false,
    defenderRouting: true, attackerRouting: false });
  assert.ok(foot.attacker > 1.5 && foot.attacker < cav.attacker);
  const router = pursuitMeleeMult({ attackerMounted: false,
    defenderRouting: false, attackerRouting: true });
  assert.ok(router.defender < 0.15, 'routing return grind ~nothing (was 0.35)');
  assert.equal(router.attacker, 1);
  const formed = pursuitMeleeMult({ attackerMounted: true,
    defenderRouting: false, attackerRouting: false });
  assert.deepEqual(formed, { attacker: 1, defender: 1 },
    'formed melee untouched');
});

test('sim: blocked router sidesteps and exits, never idle >3s window', () => {
  // Centre kinematics mirroring movement.ts: run at the flee target
  // (speed floor 3.2), impassable wall rect slides the centre along
  // its face (guardImpassable/feature collision), progress checked
  // every 3s, stall sidesteps the lane (routStallLane).
  const exit = { axis: 'z', dir: 1, edge: ROUT_EDGE_Z };
  const wall = { x0: -46, x1: 46, z0: 48, z1: 54 };
  let x = 0, z = 0, lane = 0, stalls = 0;
  let checkAt = 0, checkX = x, checkZ = z, t = 0, escapedAt = null;
  const samples = [];
  for (let i = 0; i < 4000 && escapedAt === null; i++) {
    const dt = 0.1; t += dt;
    if (t - checkAt >= 2) {
      if (Math.hypot(x - checkX, z - checkZ) < 2.5
          && routEdgeDistance(exit, x, z) > 10) {
        stalls++;
        lane = routStallLane(x, stalls);
      }
      checkAt = t; checkX = x; checkZ = z;
    }
    let target = routFleeTarget(exit, lane);
    // Steep sidestep waypoint while blocked (movement.ts).
    if (stalls > 0 && Math.abs(x - lane) > 6)
      target = { x: lane, z: z + exit.dir * 36 };
    const dx = target.x - x, dz = target.z - z;
    const d = Math.hypot(dx, dz) || 1;
    const step = Math.min(d, 3.2 * dt);
    let nx = x + dx / d * step, nz = z + dz / d * step;
    if (nx > wall.x0 && nx < wall.x1 && nz > wall.z0 && nz < wall.z1) {
      // slide along the face: keep the tangential component only
      if (!(x + dx / d * step > wall.x0 && x + dx / d * step < wall.x1
          && z > wall.z0 && z < wall.z1)) nz = z;
      else nx = x;
      if (nx > wall.x0 && nx < wall.x1 && nz > wall.z0 && nz < wall.z1) {
        nx = x; nz = z;
      }
    }
    x = nx; z = nz;
    samples.push({ t, x, z });
    if (routEdgeDistance(exit, x, z) <= 0) escapedAt = t;
  }
  assert.ok(escapedAt !== null, 'router despawned at its own edge');
  assert.ok(stalls >= 1, 'anti-stall sidestep fired at the wall');
  // No idle stretch over a few seconds: longest run of near-zero
  // centre movement is bounded by the 2s anti-stall check.
  let stillRun = 0, maxStill = 0;
  for (let i = 1; i < samples.length; i++) {
    const d = Math.hypot(samples[i].x - samples[i - 1].x,
      samples[i].z - samples[i - 1].z);
    stillRun = d < 0.02 ? stillRun + 0.1 : 0;
    maxStill = Math.max(maxStill, stillRun);
  }
  assert.ok(maxStill <= 2.2, `max idle routed stretch ${maxStill.toFixed(1)}s`);
  console.log(`[rout sim] escaped t=${escapedAt.toFixed(1)}s stalls=${stalls} lane=${lane}`);
});

test('sim: clear-field router exits at run speed, monotonic to edge', () => {
  const exit = routExitFor(
    ALL_SCENARIOS.find(s => s.id === 'hastings').units, 'a');
  assert.deepEqual([exit.axis, exit.dir], ['z', -1],
    'Hastings Saxons flee north, not through the Normans');
  let x = 0, z = -72, prev = routEdgeDistance(exit, x, z), t = 0;
  while (routEdgeDistance(exit, x, z) > 0 && t < 120) {
    const target = routFleeTarget(exit, 0);
    const dx = target.x - x, dz = target.z - z, d = Math.hypot(dx, dz);
    x += dx / d * 3.2 * 0.1; z += dz / d * 3.2 * 0.1; t += 0.1;
    const dist = routEdgeDistance(exit, x, z);
    assert.ok(dist < prev, 'edge distance strictly shrinks');
    prev = dist;
  }
  assert.ok(t < 35, `96m to the edge in ${t.toFixed(0)}s at panic run`);
});

test('wiring: rout entry drops formation/weapons posture', () => {
  assert.match(morale, /export function beginRout/);
  assert.match(morale, /u\.reloadTotal = undefined/);
  assert.match(morale, /clearAmmoMode\(u\)/);
  assert.match(morale, /u\.ladderT = 0/);
  assert.match(morale, /beginRout\(u, u\.morale < 6/);
  assert.match(ai, /beginRout\(u, true\)/, 'horn routoff shattered via beginRout');
  // Combat: routing reads as loose, no dressing a rout, no fire.
  assert.match(combat, /if \(u\.state === 'routing'\) return 'loose'/);
  assert.match(combat, /no dressing a rout/);
  assert.match(combat, /Broken men do not aim/);
  // Movement: full disorder (no square discount), no formation /
  // artillery / fatigue / alignment speed penalty while routing.
  assert.match(movement, /if \(u\.state === 'routing'\) return 1;/);
  assert.match(movement, /routingNow && !mounted\) speed = Math\.max\(speed, 3\.2\)/);
  assert.match(movement, /abandoned where they stand/);
});

test('wiring: flee own edge continuously, despawn, anti-stall', () => {
  assert.match(movement, /routExitFor\(G\.scenario\.units, u\.side\)/);
  assert.ok(!movement.includes('homeNorthA'), 'hardcoded exit list gone');
  assert.match(movement, /routEdgeDistance\(exit, u\.x, u\.z\) <= 0/);
  assert.match(movement, /u\.state = 'escaped'/);
  assert.match(movement, /routStallLane\(perp, lane\.stalls\)/);
  assert.match(movement, /wantMove = true; wantRun = true;/);
  // Ladder climb cannot strand a router at speed 0.
  assert.match(movement, /u\.ladderT > 0 && !u\.onWall && u\.state !== 'routing'/);
});

test('wiring: rally gate + pursuit in morale/ai/combat', () => {
  assert.match(morale, /routRallyGate\(\{/);
  assert.match(morale, /isGeneral: !!u\.def\.general/);
  assert.ok(!morale.includes('RALLY_SECONDS_ALONE'),
    'alone-rally path gone from morale');
  assert.match(ai, /routRallyGate\(\{\s+shattered: f\.shattered/,
    'general only rides to rallyable routers');
  assert.match(ai, /Pursuit: mounted troops/);
  assert.match(combat, /pursuitMeleeMult\(\{/);
  assert.match(combat, /Pursuit impact counts/);
  assert.ok(!combat.includes("def.state === 'routing') continue"),
    'charge impact vs routers no longer skipped');
});

test('cards/state: routing/shattered/escaped already read on cards', () => {
  // hud.ts is a parallel lane; the card contract it already ships
  // covers rout state. Asserted here so a hud refactor cannot
  // silently drop the rout read this lane relies on.
  assert.match(hud, /if \(state === 'routing'\) return shattered \? 'shattered' : 'routing'/);
  assert.match(hud, /if \(state === 'destroyed' \|\| state === 'escaped'\) return 'dead'/);
  assert.match(hud, /u\.state==='routing'\) return u\.shattered \? 'Shattered' : 'Routing'/);
});
