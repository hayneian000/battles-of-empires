// Movement unit tests (Ian, Dec 22 2026): idle circling, ordered-move
// settle/efficiency/speed caps, slot reassignment after casualties,
// collision overlap bounds, facing-vs-velocity, unreachable obstacles,
// timestep invariance. Deterministic (seeded phases, fixed dt).
//
// Fidelity: see move-anim-harness.mjs header. Real extracted code for
// slots/slotWorld/separation/seek/feature-collision/disorder; mirrored
// centre+slot steering with constants parsed from movement.ts and
// direction lines pinned as contracts.
//
// Thresholds are FAIL thresholds, documented in docs/QA_PROCESS.md
// ("Movement + animation thresholds"). Two classes:
//  - STRICT: behaviour that is correct today (isolated idle, ordered
//    move, facing, obstacles, timestep). Tight bounds, must stay green.
//  - CEILING: known-bad behaviour measured Dec 22 2026 (stacked/feature-
//    overlapping spawns still jitter separation-vs-slot in some battles).
//    Ceilings are current measured + margin so it cannot silently get
//    worse; target thresholds live in QA_PROCESS.md. The idle-circling,
//    coincident-fling and slotWorld-depth bugs found by this suite were
//    fixed by the circles lane Dec 22 (todo tests flipped to strict).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as H from './move-anim-harness.mjs';

const { unitsFns, pure, featureFns, STEER } = H;
const DT = 1 / 30;
const IDLE_SECONDS = process.env.BOE_SLOW_QA ? 20 : 4;

test('steering contracts: direction/sign lines in movement.ts + baked data tweaks', () => {
  H.assertSteeringContracts();
  // Phase 2: the old core.ts merge tweaks are baked into src/data, and
  // core.ts must not reintroduce Object.assign data merging/patching.
  assert.deepEqual(H.DEFS.schiltronSpearman.formations, ['schiltron', 'line', 'column'],
    'schiltron formations baked in data');
  const agincourt = H.ALL_BATTLES.find(s => s.id === 'agincourt');
  assert.ok(agincourt.zones.some(z => z.kind === 'mud')
    && !agincourt.zones.some(z => z.kind === 'marsh'), 'agincourt mud baked in data');
  assert.ok(!/Object\.assign\((UNITS|WEAPONS|HISTORY)/.test(H.coreSrc),
    'core.ts has no Object.assign data merge');
  assert.equal(H.ALL_BATTLES.length, 14, '14 battles: 12 + siege + custom');
  assert.deepEqual(H.ALL_BATTLES.map(s => s.id),
    ['sarmizegetusa', 'posada', 'rovine', 'targoviste', 'vaslui', 'calugareni',
     'plevna', 'hastings', 'bannockburn', 'crecy', 'grunwald', 'agincourt',
     'siege', 'custom']);
  // parsed constants in sane ranges (a tuning change outside these is a
  // deliberate decision that must update QA_PROCESS thresholds too)
  assert.ok(STEER.turnFoot > .5 && STEER.turnFoot < 2, `turnFoot ${STEER.turnFoot}`);
  assert.ok(STEER.runFoot > 1.5 && STEER.runFoot < 2.5, `runFoot ${STEER.runFoot}`);
  assert.ok(STEER.slotCatchup > 0 && STEER.slotCatchup < 1.5, `slotCatchup ${STEER.slotCatchup}`);
  console.log(`[steer] turn foot/mounted=${STEER.turnFoot}/${STEER.turnMounted} run=${STEER.runFoot}/${STEER.runMounted} ` +
    `slotWalk=${STEER.slotWalkMult} catchup=${STEER.slotCatchup} arrival=${STEER.arrivalRadius}`);
});

test('slotWorld rear rank lands behind front rank (depth inversion fixed)', () => {
  // Behavioural (extracted real slotWorld): for 8 facings, local +z (rear)
  // must land behind centre opposite facing, local +x to the right.
  for (let k = 0; k < 8; k++) {
    const facing = k * Math.PI / 4;
    const u = { x: 10, z: 20, facing, formation: 'shieldwall' };
    const fwd = [Math.sin(facing), -Math.cos(facing)];
    const right = [Math.cos(facing), Math.sin(facing)];
    const front = unitsFns.slotWorld(u, { x: 0, z: 0 });
    const rear = unitsFns.slotWorld(u, { x: 0, z: 2.3 });
    const rfile = unitsFns.slotWorld(u, { x: 2, z: 0 });
    const rearDot = (rear.x - front.x) * fwd[0] + (rear.z - front.z) * fwd[1];
    const rightDot = (rfile.x - front.x) * right[0] + (rfile.z - front.z) * right[1];
    assert.ok(rearDot < -2, `facing ${facing.toFixed(2)} rear rank not behind (dot ${rearDot.toFixed(2)})`);
    assert.ok(rightDot > 1.9, `facing ${facing.toFixed(2)} right file not right (dot ${rightDot.toFixed(2)})`);
  }
});

test('slotWorld depth: right file right, rear rank behind (facing north)', () => {
  // Fixed Dec 22 2026 (circles lane): local +z (rear ranks, banner "back"
  // slot z=3.2, gun crews z=2.4) maps BEHIND the front rank, matching the
  // units.ts comment and front-rank seek (s.z < .6). Was inverted: depth
  // dressed ahead of the centre toward the enemy.
  const u = { x: 0, z: 0, facing: 0, formation: 'shieldwall' };
  const front = unitsFns.slotWorld(u, { x: 0, z: 0 });
  const rear = unitsFns.slotWorld(u, { x: 0, z: 2.3 });
  const rfile = unitsFns.slotWorld(u, { x: 2, z: 0 });
  assert.ok(rfile.x > 1.9 && Math.abs(rfile.z) < .01, 'right file east when facing north');
  assert.ok(rear.z > front.z + 2,
    `rear rank behind front: rear z=${rear.z} front z=${front.z}`);
});

test('idle isolated unit: zero displacement, zero path, zero circling (all formations)', () => {
  // STRICT. A dressed unit with no order and no neighbours must be
  // perfectly still: slot step deadband + disorder 0 + no separation push.
  const cases = [
    ['legionary', 'line'], ['legionary', 'column'], ['housecarl', 'shieldwall'],
    ['schiltronSpearman', 'line'], ['knight', 'line'], ['wallachianArcher', 'loose'],
    ['lineInfRed', 'line'],
  ];
  for (const [defKey, formation] of cases) {
    H.moveG.features = [];
    const u = H.makeUnit(defKey, { formation, facing: .7, seed: 42 });
    const c0 = [u.x, u.z, u.facing];
    H.runSim([u], 10, DT);
    const disp = Math.max(...u.men.map(m => Math.hypot(m.x - m._x0, m.z - m._z0)));
    const path = Math.max(...u.men.map(m => m._path));
    const turn = Math.max(...u.men.map(m => m._turn));
    console.log(`[idle-iso] ${defKey}/${formation} disp=${disp.toFixed(4)} path=${path.toFixed(4)} turn=${turn.toFixed(4)}`);
    assert.equal(Math.hypot(u.x - c0[0], u.z - c0[1]), 0, `${defKey} centre moved idle`);
    assert.equal(u.facing, c0[2], `${defKey} facing drifted idle`);
    assert.ok(disp < .01, `${defKey}/${formation} man displaced ${disp}m idle`);
    assert.ok(path < .01, `${defKey}/${formation} man path ${path}m idle (circling/jitter)`);
    assert.ok(turn < .01, `${defKey}/${formation} heading turn ${turn}rad idle`);
    assert.ok(u.speedNow < .01, `${defKey} speedNow ${u.speedNow} idle`);
  }
});

test('idle pair at dressed spacing: no shouldering, no jitter', () => {
  // STRICT. Two friendly lines deployed with a real gap (centres beyond
  // the shouldering minD) must not drift into each other.
  H.moveG.features = [];
  const a = H.makeUnit('legionary', { x: -30, z: 0, facing: 0, seed: 1 });
  const b = H.makeUnit('legionary', { x: 30, z: 0, facing: 0, seed: 2 });
  H.runSim([a, b], 10, DT);
  for (const u of [a, b]) {
    assert.ok(Math.hypot(u.x - (u === a ? -30 : 30), u.z) < .01, 'centre shouldered at dressed spacing');
    assert.ok(Math.max(...u.men.map(m => m._path)) < .01, 'man jitter at dressed spacing');
  }
});

// CEILING table re-measured Dec 22 2026 after the circles fixes (friendly
// avoidance no longer orbits idle pairs, slotWorld depth behind centre,
// coincident split unit-vector, idle slot dampers), 4s idle dt=1/30.
// centre = max unit-centre displacement (now 0 except feature-ejected
// centres in sarmizegetusa/targoviste/siege), path95/turn95 = 95th pct man
// path / cumulative heading turn (remaining stacked-spawn jitter; turn95
// is inflated by heading flips on centimetre oscillation steps, disp95 in
// the log is the displacement read). Ceilings are measured x1.6 + slack.
// Target (QA_PROCESS): centre < 0.5m, path95 < 1m, turn95 < 1rad over 20s.
// Agincourt/rovine/calugareni/hastings/custom now measure exactly 0.
const IDLE_CEIL = {
  //            centre  path95  turn95  overlap
  sarmizegetusa: [8, 8, 1, 2.6],
  posada:        [1, 56, 375, 2.5],
  rovine:        [1, 1, 1, .2],
  targoviste:    [9, 9, 9, 2.5],
  vaslui:        [1, 5, 125, 1.5],
  calugareni:    [1, 1, 1, .2],
  plevna:        [1, 1, 1, .2],
  hastings:      [1, 1, 1, .2],
  bannockburn:   [1, 17, 360, 1.4],
  crecy:         [1, 18, 380, 2.1],
  grunwald:      [1, 29, 380, 2.6],
  agincourt:     [1, 1, 1, .2],
  siege:         [8, 8, 3, 1.2],
  custom:        [1, 1, 1, .2],
};

test(`idle all 14 battles ${IDLE_SECONDS}s: displacement/path/circling ceilings`, () => {
  const rows = [], violations = [];
  for (const sc of H.ALL_BATTLES) {
    H.moveG.features = sc.features.map(f => ({ def: f, destroyed: false }));
    const units = sc.units.filter(s => H.DEFS[s.def]).map((s, i) =>
      H.makeUnit(s.def, { side: s.side, x: s.x, z: s.z, facing: s.facing,
        formation: s.formation, scale: s.scale, seed: 1000 + i }));
    const c0 = units.map(u => [u.x, u.z]);
    const { worstOverlap } = H.runSim(units, IDLE_SECONDS, DT);
    const men = units.flatMap(u => u.men);
    const centre = Math.max(...units.map((u, i) => Math.hypot(u.x - c0[i][0], u.z - c0[i][1])));
    const path95 = H.quantile(men.map(m => m._path), .95);
    const turn95 = H.quantile(men.map(m => m._turn), .95);
    const disp95 = H.quantile(men.map(m => Math.hypot(m.x - m._x0, m.z - m._z0)), .95);
    rows.push(`${sc.id}: centre=${centre.toFixed(1)} disp95=${disp95.toFixed(1)} path95=${path95.toFixed(1)} turn95=${turn95.toFixed(1)} overlap=${worstOverlap.toFixed(2)}`);
    if (!process.env.BOE_SLOW_QA) {
      const [cC, cP, cT, cO] = IDLE_CEIL[sc.id];
      if (centre > cC) violations.push(`${sc.id} centre ${centre.toFixed(1)}m > ${cC}m`);
      if (path95 > cP) violations.push(`${sc.id} path95 ${path95.toFixed(1)}m > ${cP}m`);
      if (turn95 > cT) violations.push(`${sc.id} turn95 ${turn95.toFixed(1)}rad > ${cT}`);
      if (worstOverlap > cO) violations.push(`${sc.id} overlap ${worstOverlap.toFixed(2)}m > ${cO}m`);
    }
    // invariants that must hold even in the known-bad regime
    for (const m of men) assert.ok(Number.isFinite(m.x) && Number.isFinite(m.z), `${sc.id} NaN man`);
  }
  H.moveG.features = [];
  console.log(`[idle-14 ${IDLE_SECONDS}s]\n  ` + rows.join('\n  '));
  assert.deepEqual(violations, [], `idle ceilings exceeded: ${violations.join('; ')}`);
});

test('coincident men are not flung by separation solver (fling fixed)', () => {
  // Was: coincident branch set dx=cos(a), d=1e-4, so ux=dx/d was ~10000x
  // and displacement was kilometres despite the correction budget.
  // Square/schiltron corner men spawned coincident, so it fired at battle
  // start. Fixed: unit split direction + square slots no longer duplicate
  // corners. Displacement must stay within maxCorrection.
  const bodies = Array.from({ length: 12 }, (_, i) => ({
    x: 0, z: 0, y: 0, r: pure.FOOT_RADIUS, invMass: 1, side: 'a', kind: 'man',
    weapon: 'sword', idx: i, corrX: 0, corrZ: 0, maxCorrection: .6, spread: 0 }));
  pure.solveSeparation(bodies, { iterations: 6 });
  const fling = Math.max(...bodies.map(b => Math.hypot(b.x, b.z)));
  console.log(`[coincident] max fling ${fling.toFixed(1)}m (target <= 0.6m)`);
  assert.ok(fling <= .61, `coincident man flung ${fling.toFixed(1)}m in one solver call`);
});

test('square/schiltron slots: no coincident corner men at spawn', () => {
  for (const formation of ['square', 'schiltron']) {
    for (const count of [16, 36, 48, 52, 61]) {
      const u = H.makeUnit('legionary', { formation, count, seed: 7 });
      const slots = unitsFns.formationSlots(u);
      let minD = Infinity;
      for (let i = 0; i < slots.length; i++) for (let j = i + 1; j < slots.length; j++)
        minD = Math.min(minD, Math.hypot(slots[i].x - slots[j].x, slots[i].z - slots[j].z));
      assert.ok(minD > .5, `${formation} n=${count} closest slots ${minD.toFixed(3)}m (coincident corner?)`);
    }
  }
});

test('ordered move: settle, path efficiency, per-tick speed cap (foot walk/run, mounted)', () => {
  // STRICT. 60m move, 8 compass headings are in the facing test; here
  // straight + diagonal, walk and run. Settle = centre arrived (hasDest
  // cleared inside arrivalRadius) and men within .35m of slots, speedNow
  // decayed. Efficiency = centre path / straight distance.
  H.moveG.features = [];
  const cases = [
    ['legionary', false, 0, -60], ['legionary', true, 0, -60],
    ['legionary', true, 45, -45], ['knight', false, 0, -80],
    ['knight', true, 0, -80], ['lineInfRed', true, -50, 30],
  ];
  for (const [defKey, run, dx, dz] of cases) {
    const u = H.makeUnit(defKey, { x: 0, z: 0, facing: 0, run, seed: 7 });
    u.destX = dx; u.destZ = dz; u.hasDest = true; u.order = 'move';
    let centrePath = 0, px = u.x, pz = u.z, settleT = null, maxCentreSpeed = 0;
    const cap = u.def.speed * (run ? (u.def.mounted ? STEER.runMounted : STEER.runFoot) : 1) * 1.12 + .01;
    for (let t = 0; t < 90; t += DT) {
      H.stepUnit(u, DT);
      H.applySeparation([u], DT); // cheap single-unit; keeps solver in loop
      const stepD = Math.hypot(u.x - px, u.z - pz);
      centrePath += stepD; maxCentreSpeed = Math.max(maxCentreSpeed, stepD / DT);
      px = u.x; pz = u.z;
      if (!u.hasDest && settleT === null) settleT = t;
      if (settleT !== null && t > settleT + 4) break;
    }
    const straight = Math.hypot(dx, dz);
    const eff = centrePath / straight;
    const slots = unitsFns.formationSlots(u);
    const slotErr = H.quantile(u.men.map(m => {
      const w = unitsFns.slotWorld(u, slots[m.slotIdx]);
      return Math.hypot(m.x - w.x, m.z - w.z);
    }), .95);
    console.log(`[move] ${defKey} run=${run} d=${straight.toFixed(0)} settle=${settleT?.toFixed(1)}s eff=${eff.toFixed(3)} ` +
      `maxCentreSpeed=${maxCentreSpeed.toFixed(2)}/${cap.toFixed(2)} slotErr95=${slotErr.toFixed(2)} speedNow=${u.speedNow.toFixed(2)}`);
    assert.ok(settleT !== null, `${defKey} never arrived`);
    assert.ok(Math.hypot(u.x - dx, u.z - dz) <= STEER.arrivalRadius + .5,
      `${defKey} centre settled ${Math.hypot(u.x - dx, u.z - dz).toFixed(1)}m from dest`);
    assert.ok(eff <= 1.06, `${defKey} path efficiency ${eff.toFixed(3)} (wandering)`);
    assert.ok(maxCentreSpeed <= cap, `${defKey} per-tick centre speed ${maxCentreSpeed} > cap ${cap}`);
    assert.ok(slotErr <= .4, `${defKey} men slot error p95 ${slotErr.toFixed(2)}m after settle`);
    assert.ok(u.speedNow < .3, `${defKey} speedNow ${u.speedNow} not decayed after settle`);
    // per-man speed cap: slot formula bound (catch-up term included via _capSpeed sampling is
    // transient; assert no man ever exceeded run cap + catch-up for a 20m gap)
    const manCap = u.def.speed * STEER.slotRunMult + 20 * STEER.slotCatchup + 1;
    assert.ok(Math.max(...u.men.map(m => m._maxStep)) <= manCap,
      `${defKey} man step speed ${Math.max(...u.men.map(m => m._maxStep))} > ${manCap}`);
  }
});

test('ordered move into own rear: turn-in-place arc, no orbit around destination', () => {
  // STRICT. Destination behind the unit: it must turn (unaligned speed
  // factor), go, and settle - heading total turn bounded, no circling
  // around the destination point (sign changes of bearing bounded).
  H.moveG.features = [];
  const u = H.makeUnit('legionary', { x: 0, z: 0, facing: 0, run: true, seed: 3 });
  u.destX = 0; u.destZ = 40; u.hasDest = true;
  let bearingSignChanges = 0, lastSign = 0, totalTurn = 0, lastFacing = u.facing, arrived = null;
  for (let t = 0; t < 60; t += DT) {
    H.stepUnit(u, DT);
    totalTurn += Math.abs(H.angDiff(u.facing, lastFacing)); lastFacing = u.facing;
    const b = H.angDiff(Math.atan2(u.destX - u.x, -(u.destZ - u.z)), u.facing);
    const s = Math.sign(b);
    if (s && lastSign && s !== lastSign && Math.abs(b) > .2) bearingSignChanges++;
    if (s) lastSign = s;
    if (!u.hasDest) { arrived = t; break; }
  }
  console.log(`[reverse] arrived=${arrived?.toFixed(1)}s totalTurn=${totalTurn.toFixed(2)}rad bearingFlips=${bearingSignChanges}`);
  assert.ok(arrived !== null && arrived < 40, 'reverse move arrived promptly');
  assert.ok(totalTurn < Math.PI * 1.6, `total turn ${totalTurn}rad - circling`);
  assert.ok(bearingSignChanges <= 2, `bearing flips ${bearingSignChanges} - orbiting destination`);
});

test('formation slot reassignment after casualties: unique slots, bounded crossing/travel', () => {
  // STRICT-ish. Kill the front rank + random 30%, reassignment (nearest
  // free slot, centre-out) must give every survivor a unique slot, fill
  // front slots first (computeFormationSlots is front-loaded), and men
  // must not cross each other en masse getting there.
  H.moveG.features = [];
  for (const [defKey, seed] of [['legionary', 11], ['knight', 12], ['housecarl', 13]]) {
    const u = H.makeUnit(defKey, { x: 0, z: 0, facing: .4, seed });
    const rng = H.mulberry32(seed * 99);
    const frontZ = Math.min(...u.men.map(m => m.slotZ));
    for (const m of u.men) if (m.slotZ <= frontZ + .01 || rng() < .3) m.alive = false;
    const survivors = u.men.filter(m => m.alive);
    const start = new Map(survivors.map(m => [m, [m.x, m.z]]));
    H.resetMetrics(u);
    H.runSim([u], 12, DT);
    const slots = unitsFns.formationSlots(u);
    const taken = survivors.map(m => m.slotIdx);
    assert.equal(new Set(taken).size, survivors.length, `${defKey} duplicate slot assignment`);
    assert.ok(taken.every(i => i >= 0 && i < slots.length), `${defKey} slot index out of range`);
    // front-loaded: no empty slot ahead of an occupied rear slot row
    const occupiedRows = new Set(taken.map(i => Math.round(slots[i].z * 10)));
    const allRows = [...new Set(slots.map(s => Math.round(s.z * 10)))].sort((a, b) => a - b);
    assert.ok(occupiedRows.has(allRows[0]), `${defKey} front rank not refilled`);
    const travel = survivors.map(m => Math.hypot(m.x - start.get(m)[0], m.z - start.get(m)[1]));
    const slotErr = survivors.map(m => {
      const w = unitsFns.slotWorld(u, slots[m.slotIdx]);
      return Math.hypot(m.x - w.x, m.z - w.z);
    });
    // path crossing: segment intersections between start->end paths
    let crossings = 0, pairs = 0;
    const seg = survivors.map(m => [start.get(m), [m.x, m.z]]);
    const orient = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
    for (let i = 0; i < seg.length; i++) for (let j = i + 1; j < seg.length; j++) {
      pairs++;
      const [a, b] = seg[i], [c, d] = seg[j];
      if (orient(a, b, c) * orient(a, b, d) < 0 && orient(c, d, a) * orient(c, d, b) < 0) crossings++;
    }
    console.log(`[reassign] ${defKey} survivors=${survivors.length}/${u.initial} travel95=${H.quantile(travel, .95).toFixed(1)} ` +
      `slotErr95=${H.quantile(slotErr, .95).toFixed(2)} crossings=${crossings}/${pairs}`);
    assert.ok(H.quantile(slotErr, .95) <= .45, `${defKey} survivors not settled on new slots`);
    // measured ~8% legionary Dec 22: nearest-slot assignment is centre-out greedy, not optimal matching.
    assert.ok(crossings / pairs <= .14, `${defKey} slot crossing rate ${(crossings / pairs * 100).toFixed(1)}% > 14% ceiling - men crossing through each other`);
    assert.ok(H.quantile(travel, .95) <= H.unitsFns.unitWidth(u) + 6,
      `${defKey} reassignment travel p95 ${H.quantile(travel, .95)}m beyond formation width`);
  }
});

test('collision overlap bound during ordered move through friendly unit (passage of lines)', () => {
  // Two friendly lines ordered through each other: shouldering + solver
  // must keep post-solve overlap bounded and both must arrive (no deadlock).
  H.moveG.features = [];
  const a = H.makeUnit('legionary', { x: 0, z: -35, facing: Math.PI, run: false, seed: 21 });
  const b = H.makeUnit('legionary', { x: 0, z: 35, facing: 0, run: false, seed: 22 });
  a.destX = 0; a.destZ = 35; a.hasDest = true;
  b.destX = 0; b.destZ = -35; b.hasDest = true;
  const { worstOverlap } = H.runSim([a, b], 75, DT);
  console.log(`[passage] worstOverlap=${worstOverlap.toFixed(3)} a=(${a.x.toFixed(1)},${a.z.toFixed(1)}) b=(${b.x.toFixed(1)},${b.z.toFixed(1)}) arrived=${!a.hasDest}/${!b.hasDest}`);
  assert.ok(worstOverlap < .12, `post-solve overlap ${worstOverlap}m during passage`);
  assert.ok(!a.hasDest && !b.hasDest, 'passage of lines deadlocked');
});

test('facing vs velocity: walk/run/charge/melee/rout across eras', () => {
  // STRICT. Forward vector is (sin f, -cos f). After the alignment
  // transient, velocity must point within 25deg of facing for centre and
  // for the median man; render yaw contract is rotation.y = -facing.
  assert.ok(/dummy\.rotation\.set\(0, -deadFacingOf\(m\), 0/.test(H.renderSrc)
    || H.renderSrc.includes('-u.facing') || H.renderSrc.includes('yaw = -m.facing'),
    'render yaw = -facing contract');
  H.moveG.features = [];
  const eraUnits = [ // one foot + one mounted per era band present in data
    'legionary', 'romanCavalry',           // Ancient
    'housecarl', 'normanKnight',           // Medieval
    'wallachianInf', 'boyarCavalry',       // Late medieval
    'janissary', 'sipahi',                 // Renaissance-ish
    'lineInfRed', 'hussarRed',             // 1700s
    'romanianInf1877', 'cavalry1877',      // Industrial
  ];
  const angleOf = (vx, vz) => Math.atan2(vx, -vz);
  for (const defKey of eraUnits) {
    for (const mode of ['walk', 'run', 'rout']) {
      const u = H.makeUnit(defKey, { x: 0, z: 0, facing: 0, seed: 31 });
      let worst = 0, samples = 0;
      // Mounted run is the gallop (x2.12, lane N): 60 m is covered in
      // ~5 s, too few post-transient samples; give galloping units a
      // 132 m leg so the facing check measures the same window.
      const gallop = mode === 'run' && u.def.mounted;
      const opts = mode === 'rout'
        ? { perUnit: () => ({ exitZ: 175 }) }
        : { perUnit: () => ({ tx: gallop ? 55 : 30, tz: gallop ? -120 : -52, wantRun: mode === 'run' }) };
      if (mode === 'rout') u.state = 'routing';
      let px = u.x, pz = u.z;
      H.runSim([u], 14, DT, { ...opts, onTick: (t) => {
        const vx = u.x - px, vz = u.z - pz; px = u.x; pz = u.z;
        if (t > 4 && Math.hypot(vx, vz) > 1e-4) {
          worst = Math.max(worst, Math.abs(H.angDiff(angleOf(vx, vz), u.facing)));
          samples++;
        }
      }});
      assert.ok(samples > 50, `${defKey}/${mode} too few moving samples`);
      assert.ok(worst < .45, `${defKey}/${mode} facing-vs-velocity ${(worst * 180 / Math.PI).toFixed(0)}deg > 25deg`);
    }
    // charge: melee order run at a target, then contact seek (real pure core)
    const u = H.makeUnit(defKey, { x: 0, z: 0, facing: 0, seed: 32 });
    let px = u.x, pz = u.z, worst = 0;
    H.runSim([u], 10, DT, { perUnit: () => ({ tx: 0, tz: -70, wantRun: true }),
      onTick: (t) => {
        const vx = u.x - px, vz = u.z - pz; px = u.x; pz = u.z;
        if (t > 3 && Math.hypot(vx, vz) > 1e-4)
          worst = Math.max(worst, Math.abs(H.angDiff(angleOf(vx, vz), u.facing)));
      }});
    assert.ok(worst < .3, `${defKey}/charge facing-vs-velocity ${(worst * 180 / Math.PI).toFixed(0)}deg`);
  }
  // melee seek step direction: step must close on the enemy, never back
  // away when outside the ring, and never step inside body contact.
  const man = { x: 0, z: 0, r: pure.FOOT_RADIUS, invMass: 1, side: 'a', kind: 'man', weapon: 'sword', idx: 0, corrX: 0, corrZ: 0, spread: .5 };
  const foe = { x: 3, z: -2, r: pure.FOOT_RADIUS, invMass: 1, side: 'b', kind: 'man', weapon: 'spear', idx: 1, corrX: 0, corrZ: 0 };
  let prevD = Math.hypot(foe.x - man.x, foe.z - man.z);
  for (let i = 0; i < 300; i++) {
    const s = pure.seekContactStep(man, foe, DT, 2.4, false);
    man.x = s.x; man.z = s.z;
    const d = Math.hypot(foe.x - man.x, foe.z - man.z);
    assert.ok(d <= prevD + .002, `seek step increased distance ${prevD} -> ${d} (tangential spread at ring allowed .002)`);
    assert.ok(d >= man.r + foe.r - 1e-9, `seek stepped inside body contact d=${d}`);
    prevD = d;
  }
  const desired = pure.contactDistance(man, foe);
  console.log(`[facing] eras ok; melee seek settled d=${prevD.toFixed(2)} desired=${desired.toFixed(2)}`);
  assert.ok(Math.abs(prevD - desired) < .25, `seek settled at ${prevD} vs ring ${desired}`);
});

test('obstacles: unreachable destination behind wall - no orbit, no tunnel, settles against face', () => {
  // STRICT. Real feature-collision resolver. Unit ordered through a
  // building rect: centre and men must stay on the entry side, path must
  // not orbit the rect (bearing flips bounded), and motion must decay
  // (pressed against face, not jittering around it).
  const wall = { def: { kind: 'building', x: 0, z: -30, w: 60, d: 6, rot: 0 }, destroyed: false };
  H.moveG.features = [wall];
  for (const defKey of ['legionary', 'knight']) {
    const u = H.makeUnit(defKey, { x: 0, z: 0, facing: 0, run: true, seed: 41 });
    u.destX = 0; u.destZ = -70; u.hasDest = true;
    let flips = 0, lastSign = 0, latePath = 0, px = u.x, pz = u.z;
    for (let t = 0; t < 45; t += DT) {
      H.stepUnit(u, DT);
      const b = H.angDiff(Math.atan2(u.destX - u.x, -(u.destZ - u.z)), u.facing);
      const s = Math.sign(b);
      if (s && lastSign && s !== lastSign && Math.abs(b) > .3) flips++;
      if (s) lastSign = s;
      if (t > 35) latePath += Math.hypot(u.x - px, u.z - pz);
      px = u.x; pz = u.z;
      assert.ok(u.z > -30 + 3 - .01, `${defKey} centre tunnelled into/past wall z=${u.z}`);
      for (const m of u.men)
        assert.ok(!(Math.abs(m.x) < 30 && m.z < -26.51 && m.z > -33.49),
          `${defKey} man inside building rect (${m.x.toFixed(1)},${m.z.toFixed(1)})`);
    }
    console.log(`[obstacle] ${defKey} centre z=${u.z.toFixed(1)} flips=${flips} latePath10s=${latePath.toFixed(2)}m`);
    assert.ok(flips <= 2, `${defKey} orbiting obstacle (bearing flips ${flips})`);
    assert.ok(latePath < 2, `${defKey} still travelling ${latePath}m in last 10s against wall (orbit/jitter)`);
  }
  H.moveG.features = [];
});

test('timestep invariance: dt 1/30 vs 1/60 vs 1/120 same outcome band', () => {
  // STRICT band. Game substeps cap at 1/30 (main.ts), so 1/30 is the
  // coarsest real dt; finer must land in the same place. speedNow lerp is
  // per-tick (not dt-scaled) so speedNow itself is NOT invariant - the
  // band is on position/facing/settle, documented in QA_PROCESS.
  H.moveG.features = [];
  const run = (dt) => {
    const u = H.makeUnit('legionary', { x: 0, z: 0, facing: .3, run: true, seed: 51 });
    u.destX = 35; u.destZ = -55; u.hasDest = true;
    let settle = null;
    for (let t = 0; t < 60; t += dt) {
      H.stepUnit(u, dt);
      if (!u.hasDest && settle === null) settle = t;
      if (settle !== null && t > settle + 3) break;
    }
    const menC = u.men.reduce((s, m) => [s[0] + m.x / u.men.length, s[1] + m.z / u.men.length], [0, 0]);
    return { x: u.x, z: u.z, facing: u.facing, settle, menC, speedNow: u.speedNow };
  };
  const r30 = run(1 / 30), r60 = run(1 / 60), r120 = run(1 / 120);
  for (const [label, r] of [['1/60', r60], ['1/120', r120]]) {
    const dc = Math.hypot(r.x - r30.x, r.z - r30.z);
    const dm = Math.hypot(r.menC[0] - r30.menC[0], r.menC[1] - r30.menC[1]);
    console.log(`[dt] ${label} vs 1/30 centreΔ=${dc.toFixed(2)}m menCentroidΔ=${dm.toFixed(2)}m ` +
      `settle ${r30.settle?.toFixed(1)}/${r.settle?.toFixed(1)}s facingΔ=${Math.abs(H.angDiff(r.facing, r30.facing)).toFixed(3)}`);
    assert.ok(dc < 2.5, `dt ${label} centre outcome Δ${dc}m outside band`);
    assert.ok(dm < 2.5, `dt ${label} men centroid Δ${dm}m outside band`);
    assert.ok(Math.abs(r.settle - r30.settle) < 2, `dt ${label} settle time Δ${Math.abs(r.settle - r30.settle)}s`);
    assert.ok(Math.abs(H.angDiff(r.facing, r30.facing)) < .2, `dt ${label} facing Δ`);
  }
  // melee seek + separation invariance (real pure core)
  const melee = (dt) => {
    const bodies = [];
    let idx = 0;
    for (let r = 0; r < 3; r++) for (let f = 0; f < 12; f++) {
      bodies.push({ x: (f - 5.5) * .82, z: -3 - r * 1.15, y: 0, r: pure.FOOT_RADIUS, invMass: 1,
        side: 'a', kind: 'man', weapon: 'sword', idx: idx++, corrX: 0, corrZ: 0, spread: (H.hash01(idx * 7) - .5) * 2 });
      bodies.push({ x: (f - 5.5) * .82, z: 3 + r * 1.15, y: 0, r: pure.FOOT_RADIUS, invMass: 1,
        side: 'b', kind: 'man', weapon: 'sword', idx: idx++, corrX: 0, corrZ: 0, spread: (H.hash01(idx * 7) - .5) * 2 });
    }
    let sep = 0;
    for (let t = 0; t < 8; t += dt) {
      for (const m of bodies) {
        let best = null, bd = 1e9;
        for (const n of bodies) {
          if (n.side === m.side) continue;
          const d = Math.hypot(n.x - m.x, n.z - m.z);
          if (d < bd) { bd = d; best = n; }
        }
        if (best && bd < 4.6) { const s = pure.seekContactStep(m, best, dt, 2.4, false); m.x = s.x; m.z = s.z; }
      }
      sep += dt;
      if (sep >= .1) { pure.solveSeparation(bodies, { iterations: 6 }); sep = 0; }
    }
    return bodies;
  };
  const b30 = melee(1 / 30), b120 = melee(1 / 120);
  const deltas = b30.map((b, i) => Math.hypot(b.x - b120[i].x, b.z - b120[i].z));
  console.log(`[dt-melee] man Δ p50=${H.quantile(deltas, .5).toFixed(2)} p95=${H.quantile(deltas, .95).toFixed(2)} max=${Math.max(...deltas).toFixed(2)}`);
  assert.ok(H.quantile(deltas, .95) < 1.2, 'melee outcome dt-sensitive beyond band');
});

test('determinism: same seed, same idle outcome bit-for-bit', () => {
  H.moveG.features = [];
  const run = () => {
    H.moveG.battleTime = 0;
    const a = H.makeUnit('knight', { x: -10, z: 0, facing: .5, seed: 777, id: 9001 });
    const b = H.makeUnit('legionary', { x: 12, z: -20, facing: 2.8, seed: 778, id: 9002 });
    a.destX = 20; a.destZ = -40; a.hasDest = true; a.run = true;
    H.runSim([a, b], 12, DT);
    return [a, b].flatMap(u => [u.x, u.z, u.facing, ...u.men.flatMap(m => [m.x, m.z])]);
  };
  assert.deepEqual(run(), run(), 'seeded movement must be deterministic');
});

test('braced formations idle 60s: facing locked, footprint corners stable', () => {
  // Ian: "squares twist a bit". Braced facing must not drift with no
  // order, and men must not mill around the perimeter.
  H.moveG.features = [];
  for (const [defKey, formation] of [['legionary', 'square'],
      ['schiltronSpearman', 'schiltron'], ['housecarl', 'shieldwall'],
      ['legionary', 'testudo']]) {
    const u = H.makeUnit(defKey, { formation, facing: .7, seed: 5 });
    const c0 = u.men.map(m => [m.x, m.z]);
    const ext0 = [Math.min(...u.men.map(m => m.x)), Math.max(...u.men.map(m => m.x)),
      Math.min(...u.men.map(m => m.z)), Math.max(...u.men.map(m => m.z))];
    H.runSim([u], 60, DT);
    const disp = Math.max(...u.men.map((m, i) => Math.hypot(m.x - c0[i][0], m.z - c0[i][1])));
    const path = Math.max(...u.men.map(m => m._path));
    const ext = [Math.min(...u.men.map(m => m.x)), Math.max(...u.men.map(m => m.x)),
      Math.min(...u.men.map(m => m.z)), Math.max(...u.men.map(m => m.z))];
    const extDrift = Math.max(...ext.map((v, i) => Math.abs(v - ext0[i])));
    console.log(`[braced-idle] ${formation} facingDrift=${Math.abs(u.facing - .7).toFixed(4)} ` +
      `disp=${disp.toFixed(3)} path=${path.toFixed(3)} extentDrift=${extDrift.toFixed(3)}`);
    assert.equal(u.facing, .7, `${formation} facing drifted idle`);
    assert.ok(disp < .1 && path < .1, `${formation} men milled idle disp=${disp} path=${path}`);
    assert.ok(extDrift < .1, `${formation} footprint corners drifted ${extDrift}m`);
  }
});

test('square under cavalry attack 30s + casualties: facing/footprint locked', () => {
  // Cavalry pressed into the north face, square engaged, a man falls every
  // 2s. Facing/centre must not twist, survivors keep their place on the
  // hedge (fixed ring slots), corners stay within tolerance.
  H.moveG.features = [];
  const sq = H.makeUnit('legionary', { formation: 'square', x: 0, z: 0, facing: 0, seed: 6 });
  const cav = H.makeUnit('knight', { side: 'b', x: 0, z: -14, facing: Math.PI, seed: 7 });
  sq.engaged = true;
  const c0 = sq.men.map(m => [m.x, m.z]);
  const ext0 = [Math.min(...sq.men.map(m => m.x)), Math.max(...sq.men.map(m => m.x)),
    Math.min(...sq.men.map(m => m.z)), Math.max(...sq.men.map(m => m.z))];
  for (let t = 0; t < 15; t++) {
    H.runSim([sq, cav], 2, DT);
    const alive = sq.men.filter(m => m.alive);
    if (alive.length > 20) alive[alive.length - 1].alive = false;
  }
  const surv = sq.men.map((m, i) => [m, i]).filter(([m]) => m.alive);
  const disp = surv.map(([m, i]) => Math.hypot(m.x - c0[i][0], m.z - c0[i][1]));
  const ext = [Math.min(...surv.map(([m]) => m.x)), Math.max(...surv.map(([m]) => m.x)),
    Math.min(...surv.map(([m]) => m.z)), Math.max(...surv.map(([m]) => m.z))];
  const extDrift = Math.max(...ext.map((v, i) => Math.abs(v - ext0[i])));
  console.log(`[square-attack] facing=${sq.facing} centre=(${sq.x.toFixed(2)},${sq.z.toFixed(2)}) ` +
    `disp95=${H.quantile(disp, .95).toFixed(2)} maxDisp=${Math.max(...disp).toFixed(2)} ` +
    `path95=${H.quantile(surv.map(([m]) => m._path), .95).toFixed(2)} extentDrift=${extDrift.toFixed(2)}`);
  assert.equal(sq.facing, 0, 'square facing twisted under cavalry attack');
  assert.ok(Math.hypot(sq.x, sq.z) < .5, 'square centre shoved/twisted');
  assert.ok(H.quantile(disp, .95) < 1, 'survivors rotated around perimeter');
  assert.ok(extDrift < .75, `footprint corners drifted ${extDrift}m`);
});
