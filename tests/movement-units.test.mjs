// Movement unit tests (Ian, Dec 22 2026): idle circling, ordered-move
// settle/efficiency/speed caps, slot reassignment after casualties,
// collision overlap bounds, facing-vs-velocity, unreachable obstacles,
// timestep invariance. Deterministic (seeded, fixed dt).
//
// #43 step 6 piece 3a (Dec 31 2026): the idle tests (isolated, pair,
// all 14 battles) and the ordered-move settle/efficiency/cap test now
// drive the real game (charge lab / real battles via
// tests/app-harness.mjs, sampled every fixed tick) instead of the
// copied steering mirror in move-anim-harness.mjs. The remaining
// tests in this file (reverse, casualty reassignment, passage,
// facing, obstacle, dt, determinism, braced) still use the mirror
// until piece 3b; steering contracts / STEER parsing go in piece 4.
// Real extracted code for slots/slotWorld/separation/seek/feature-
// collision/disorder stays where it was (not copied steering).
//
// Thresholds are FAIL thresholds, documented in docs/QA_PROCESS.md
// ("Movement + animation thresholds"). Two classes:
//  - STRICT: behaviour that is correct today (isolated idle, ordered
//    move, facing, obstacles, timestep). Tight bounds, must stay green.
//  - CEILING: known-bad behaviour (stacked/feature-overlapping spawns
//    still jitter separation-vs-slot in some battles). Ceilings are
//    current measured + margin so it cannot silently get worse;
//    target thresholds live in QA_PROCESS.md.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import * as H from './move-anim-harness.mjs';
import { closeApp, openApp } from './app-harness.mjs';

const { unitsFns, pure, featureFns, STEER } = H;
const DT = 1 / 30;
const IDLE_SECONDS = process.env.BOE_SLOW_QA ? 20 : 4;

let app;
before(async () => { app = await openApp(); });
after(async () => { await closeApp(app); });

/** Page-side helpers for the real-game tests (eval cannot see closures).
 *  dressAt: teleport a unit centre and re-dress its men on their slots
 *  (piece 1 pattern). manTracker: per-man path / cumulative heading
 *  turn, sampled by the caller after each fixed tick. */
const PAGE_HELPERS = `
  var dressAt = (u, x, z, facing) => {
    u.x = x; u.z = z; u.facing = facing;
    for (const m of u.men) {
      const w = window.T.units.slotWorld(u, { x: m.slotX || 0, z: m.slotZ || 0 });
      m.x = w.x; m.z = w.z;
    }
  };
  var manTracker = (men) => {
    const path = men.map(() => 0), turn = men.map(() => 0);
    const lastH = men.map(() => null);
    let prev = men.map(m => [m.x, m.z]);
    return { path, turn, sample() {
      men.forEach((m, i) => {
        const dx = m.x - prev[i][0], dz = m.z - prev[i][1];
        const d = Math.hypot(dx, dz);
        path[i] += d;
        if (d > 1e-4) {
          const h = Math.atan2(dx, -dz);
          if (lastH[i] !== null) {
            let dd = h - lastH[i];
            while (dd > Math.PI) dd -= 2 * Math.PI;
            while (dd < -Math.PI) dd += 2 * Math.PI;
            turn[i] += Math.abs(dd);
          }
          lastH[i] = h;
        }
        prev[i] = [m.x, m.z];
      });
    } };
  };
`;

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

test('idle isolated unit: zero displacement, zero path, zero circling (all formations)', async () => {
  // STRICT, real game (#43 step 6 piece 3a; was the copied steering
  // mirror). Charge lab: one regiment dressed at (160,0) facing 0.7,
  // silent defender 160m away, no order, 10s at the real fixed tick.
  // A dressed unit with no order and no neighbours must be perfectly
  // still. One measured exception: schiltronSpearman in line is a pike
  // block; real pike disorder (stubbed to 0 in the old mirror) offsets
  // its slot targets by ~0.1m, so its men mill in place (disp 0.11m,
  // per-tick path 6.2m of centimetre oscillation in 10s). Centre,
  // facing and speedNow stay strict for it; disp/path/turn get
  // ceilings at ~1.6x measured instead of the mirror's false zero.
  const cases = [
    ['legionary', 'line'], ['legionary', 'column'], ['housecarl', 'shieldwall'],
    ['schiltronSpearman', 'line'], ['knight', 'line'], ['wallachianArcher', 'loose'],
    ['lineInfRed', 'line'],
  ];
  const rows = await app.eval(async (helpers, cases) => {
    eval(helpers);
    const out = [];
    for (const [defKey, formation] of cases) {
      await window.__game.startChargeLab({ attacker: defKey, defender: 'lineInfBlue',
        distance: 160, angle: 'flank', order: false, seed: 42,
        defenderFireAtWill: false, attackerFormation: formation });
      const u = window.T.G.units[0];
      u.fireAtWill = false;
      dressAt(u, 160, 0, .7);
      const c0 = [u.x, u.z, u.facing];
      const start = u.men.map(m => [m.x, m.z]);
      const track = manTracker(u.men);
      for (let tick = 0; tick < 200; tick++) { // 10s at FIXED_DT 1/20
        window.T.sim.stepFixed(1, null, { snapshot: false });
        track.sample();
      }
      out.push({ defKey, formation,
        centreDisp: Math.hypot(u.x - c0[0], u.z - c0[1]),
        facingDrift: Math.abs(u.facing - c0[2]),
        disp: Math.max(...u.men.map((m, i) => Math.hypot(m.x - start[i][0], m.z - start[i][1]))),
        path: Math.max(...track.path), turn: Math.max(...track.turn),
        speedNow: u.speedNow, order: u.order, hasDest: u.hasDest });
    }
    return out;
  }, PAGE_HELPERS, cases);
  for (const r of rows) {
    const pike = r.defKey === 'schiltronSpearman';
    console.log(`[idle-iso] ${r.defKey}/${r.formation} disp=${r.disp.toFixed(4)} path=${r.path.toFixed(4)} turn=${r.turn.toFixed(4)}`);
    assert.equal(r.centreDisp, 0, `${r.defKey} centre moved idle`);
    assert.equal(r.facingDrift, 0, `${r.defKey} facing drifted idle`);
    assert.ok(r.disp < (pike ? .2 : .01), `${r.defKey}/${r.formation} man displaced ${r.disp}m idle`);
    assert.ok(r.path < (pike ? 10 : .01), `${r.defKey}/${r.formation} man path ${r.path}m idle (circling/jitter)`);
    assert.ok(r.turn < (pike ? 900 : .01), `${r.defKey}/${r.formation} heading turn ${r.turn}rad idle`);
    assert.ok(r.speedNow < .01, `${r.defKey} speedNow ${r.speedNow} idle`);
    assert.equal(r.order, 'idle', `${r.defKey} order changed idle`);
    assert.equal(r.hasDest, false, `${r.defKey} gained a destination idle`);
  }
  assert.deepEqual(app.errors, []);
});

test('idle pair at dressed spacing: no shouldering, no jitter', async () => {
  // STRICT, real game. Two friendly legionary lines 60m apart (centres
  // beyond the shouldering minD) must not drift into each other. The
  // charge lab's defender is flipped to the attacker's side so the
  // pair is friendly; nobody has an order or fires.
  const rows = await app.eval(async (helpers) => {
    eval(helpers);
    await window.__game.startChargeLab({ attacker: 'legionary', defender: 'legionary',
      distance: 60, angle: 'flank', order: false, seed: 1, defenderFireAtWill: false });
    const [a, b] = window.T.G.units;
    a.fireAtWill = false; b.fireAtWill = false; b.side = 'a';
    dressAt(a, -30, 0, 0); dressAt(b, 30, 0, 0);
    const tracks = [manTracker(a.men), manTracker(b.men)];
    for (let tick = 0; tick < 200; tick++) {
      window.T.sim.stepFixed(1, null, { snapshot: false });
      tracks.forEach(t => t.sample());
    }
    return [a, b].map((u, k) => ({ x: u.x, z: u.z,
      maxPath: Math.max(...tracks[k].path), speedNow: u.speedNow, state: u.state }));
  }, PAGE_HELPERS);
  rows.forEach((r, k) => {
    assert.ok(Math.hypot(r.x - (k === 0 ? -30 : 30), r.z) < .01, 'centre shouldered at dressed spacing');
    assert.ok(r.maxPath < .01, `man jitter at dressed spacing (path ${r.maxPath}m)`);
    assert.ok(r.speedNow < .01, `speedNow ${r.speedNow} idle pair`);
    assert.equal(r.state, 'steady');
  });
  assert.deepEqual(app.errors, []);
});

// CEILING table re-measured in the real game Dec 31 2026 (#43 step 6
// piece 3a), 4s idle at the fixed tick, seed 7, AI parked (aiTimer)
// and fire at will off so nobody is ordered or shoots: this isolates
// spawn dressing / separation / disorder jitter, which is what the
// mirror version measured. The mirror ran on flat ground with pike
// and terrain disorder stubbed out, so it reported exactly 0 for
// rovine/calugareni/agincourt/hastings/custom; the real game jitters
// centimetres per tick there (disp95 <= 1.37m everywhere, now asserted
// too) and those path/turn/overlap ceilings rise to ~1.6x the real
// measurement. Centre ceilings tighten everywhere (real centres do
// not move; siege 0.2m), and the stacked-spawn battles (posada,
// bannockburn, crecy, grunwald, sarmizegetusa, targoviste) mostly
// tighten against the mirror. turn95 is inflated by heading flips on
// centimetre oscillation steps; disp95 is the displacement read.
// Target (QA_PROCESS): centre < 0.5m, path95 < 1m, turn95 < 1rad over 20s.
const IDLE_CEIL = {
  //            centre  path95  turn95  overlap  disp95
  sarmizegetusa: [1, 6, 350, 2.6, 1.6],   // measured 0 / 3.25 / 218 / 1.51 / 0.89
  posada:        [1, 48, 375, 2.2, 2.4],  // measured 0 / 29.31 / 233 / 1.29 / 1.37
  rovine:        [1, 9, 360, .75, 1.3],   // measured 0 / 5.32 / 223 / 0.40 / 0.71
  targoviste:    [1, 4, 25, 1.7, .7],     // measured 0 / 2.13 / 12.4 / 1.01 / 0.27
  vaslui:        [1, 11, 365, 1.1, 1.7],  // measured 0 / 6.34 / 227 / 0.62 / 0.96
  calugareni:    [1, 10, 365, 1.35, 1.6], // measured 0 / 6.09 / 228 / 0.77 / 0.90
  plevna:        [1, 1, 1, .3, .2],       // measured 0 / 0 / 0 / 0.11 / 0
  hastings:      [1, 1.2, 1, .25, .8],    // measured 0 / 0.55 / 0.18 / 0.08 / 0.38
  bannockburn:   [1, 1, 1, .25, .2],      // measured 0 / 0 / 0 / 0.08 / 0
  crecy:         [1, 3, 35, 1.75, .7],    // measured 0 / 1.50 / 19.4 / 1.01 / 0.28
  grunwald:      [1, 25, 380, 2.3, 1.5],  // measured 0 / 15.08 / 236 / 1.36 / 0.83
  agincourt:     [1, 6, 360, .75, 1.2],   // measured 0 / 3.41 / 224 / 0.40 / 0.62
  siege:         [1, .6, 1, .25, .5],     // measured 0.2 / 0.17 / 0 / 0.08 / 0.16
  custom:        [1, 1, 1, .1, .2],       // measured 0 / 0 / 0 / 0 / 0
};

test(`idle all 14 battles ${IDLE_SECONDS}s: displacement/path/circling ceilings`, async () => {
  const ids = await app.eval(() => window.__game.listScenarios());
  assert.deepEqual(ids, Object.keys(IDLE_CEIL), 'idle ceilings cover every battle');
  const rows = [], violations = [];
  for (const id of ids) {
    const r = await app.eval(async (helpers, id, seconds) => {
      eval(helpers);
      await window.__game.startScenario(id, 'a', 7);
      const G = window.T.G;
      G.simming = true; // tests advance time; no frame-loop ticks
      for (const u of G.units) { u.aiTimer = 1e9; u.fireAtWill = false; u.ammo = 0; }
      const units = G.units.filter(u => u.state !== 'destroyed');
      const c0 = units.map(u => [u.x, u.z]);
      const men = units.flatMap(u => u.men.filter(m => m.alive)
        .map(m => ({ m, r: u.def.mounted ? .8 : .34 })));
      const start = men.map(e => [e.m.x, e.m.z]);
      const track = manTracker(men.map(e => e.m));
      // Worst pairwise body overlap, sampled every 0.25s (the solver
      // runs at 10Hz; this catches overlap between solves too).
      let worstOverlap = 0;
      const overlap = () => {
        const cell = 2, grid = new Map();
        let worst = 0;
        men.forEach((e, i) => {
          const k = Math.floor(e.m.x / cell) + ',' + Math.floor(e.m.z / cell);
          if (!grid.has(k)) grid.set(k, []);
          grid.get(k).push(i);
        });
        men.forEach((e, i) => {
          const cx = Math.floor(e.m.x / cell), cz = Math.floor(e.m.z / cell);
          for (let gx = cx - 1; gx <= cx + 1; gx++) for (let gz = cz - 1; gz <= cz + 1; gz++)
            for (const j of grid.get(gx + ',' + gz) || []) {
              if (j <= i) continue;
              const o = men[j];
              worst = Math.max(worst, e.r + o.r - Math.hypot(e.m.x - o.m.x, e.m.z - o.m.z));
            }
        });
        return worst;
      };
      const ticks = Math.round(seconds * 20); // FIXED_DT 1/20
      for (let tick = 0; tick < ticks; tick++) {
        window.T.sim.stepFixed(1, null, { snapshot: false });
        track.sample();
        if (tick % 5 === 4) worstOverlap = Math.max(worstOverlap, overlap());
      }
      const q = (arr, p) => {
        const s = [...arr].sort((a, b) => a - b);
        return s[Math.min(s.length - 1, Math.floor(p * s.length))];
      };
      return { id, units: units.length, men: men.length,
        centre: Math.max(...units.map((u, i) => Math.hypot(u.x - c0[i][0], u.z - c0[i][1]))),
        disp95: q(men.map((e, i) => Math.hypot(e.m.x - start[i][0], e.m.z - start[i][1])), .95),
        path95: q(track.path, .95), turn95: q(track.turn, .95), worstOverlap,
        nan: men.some(e => !Number.isFinite(e.m.x) || !Number.isFinite(e.m.z)) };
    }, PAGE_HELPERS, id, IDLE_SECONDS);
    rows.push(`${r.id}: centre=${r.centre.toFixed(1)} disp95=${r.disp95.toFixed(1)} path95=${r.path95.toFixed(1)} turn95=${r.turn95.toFixed(1)} overlap=${r.worstOverlap.toFixed(2)}`);
    assert.ok(!r.nan, `${r.id} NaN man`);
    if (!process.env.BOE_SLOW_QA) {
      const [cC, cP, cT, cO, cD] = IDLE_CEIL[r.id];
      if (r.centre > cC) violations.push(`${r.id} centre ${r.centre.toFixed(1)}m > ${cC}m`);
      if (r.path95 > cP) violations.push(`${r.id} path95 ${r.path95.toFixed(1)}m > ${cP}m`);
      if (r.turn95 > cT) violations.push(`${r.id} turn95 ${r.turn95.toFixed(1)}rad > ${cT}`);
      if (r.worstOverlap > cO) violations.push(`${r.id} overlap ${r.worstOverlap.toFixed(2)}m > ${cO}m`);
      if (r.disp95 > cD) violations.push(`${r.id} disp95 ${r.disp95.toFixed(1)}m > ${cD}m`);
    }
  }
  console.log(`[idle-14 ${IDLE_SECONDS}s]\n  ` + rows.join('\n  '));
  assert.deepEqual(violations, [], `idle ceilings exceeded: ${violations.join('; ')}`);
  assert.deepEqual(app.errors, []);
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

test('ordered move: settle, path efficiency, per-tick speed cap (foot walk/run, mounted)', async () => {
  // STRICT, real game (#43 step 6 piece 3a; was the copied steering
  // mirror). Charge lab regiment dressed at (160,0) facing north,
  // silent defender 160m away, real orderMove to the destination,
  // sampled every fixed tick. Settle = centre arrived (hasDest
  // cleared inside the 2.2m arrival radius) and men within .4m of
  // slots (p95), speedNow decayed. Efficiency = centre path /
  // straight distance (under 1 because arrival stops ~2.1m short).
  // Centre speed cap: def.speed x run multiplier (foot 1.95, mounted
  // gallop 2.12; walk/canter x1) with the old 12% slack. Per-man cap
  // is the old catch-up bound (slot run speed + 20m of catch-up +
  // 1): a teleport/fling guard, measured max 12.3m/s (lineInfRed
  // diagonal slot reassignment) against its 15.0 cap.
  const cases = [
    ['legionary', false, 0, -60], ['legionary', true, 0, -60],
    ['legionary', true, 45, -45], ['knight', false, 0, -80],
    ['knight', true, 0, -80], ['lineInfRed', true, -50, 30],
  ];
  const rows = await app.eval(async (helpers, cases) => {
    eval(helpers);
    const out = [];
    for (const [defKey, run, dx, dz] of cases) {
      await window.__game.startChargeLab({ attacker: defKey, defender: 'lineInfBlue',
        distance: 160, angle: 'flank', order: false, seed: 7, defenderFireAtWill: false });
      const u = window.T.G.units[0];
      u.fireAtWill = false;
      dressAt(u, 160, 0, 0);
      window.T.orders.orderMove(u, 160 + dx, dz, null, 0, true);
      u.run = run;
      let centrePath = 0, px = u.x, pz = u.z, settleT = null;
      let maxCentreSpeed = 0, maxManSpeed = 0;
      let prevMen = u.men.map(m => [m.x, m.z]);
      for (let tick = 0; tick < 1800; tick++) { // 90s at FIXED_DT 1/20
        window.T.sim.stepFixed(1, null, { snapshot: false });
        const stepD = Math.hypot(u.x - px, u.z - pz);
        centrePath += stepD;
        maxCentreSpeed = Math.max(maxCentreSpeed, stepD / .05);
        px = u.x; pz = u.z;
        u.men.forEach((m, i) => {
          maxManSpeed = Math.max(maxManSpeed,
            Math.hypot(m.x - prevMen[i][0], m.z - prevMen[i][1]) / .05);
          prevMen[i] = [m.x, m.z];
        });
        if (!u.hasDest && settleT === null) settleT = (tick + 1) * .05;
        if (settleT !== null && tick * .05 > settleT + 4) break;
      }
      const slots = window.T.units.formationSlots(u);
      const errs = u.men.filter(m => m.alive).map(m => {
        const w = window.T.units.slotWorld(u, slots[m.slotIdx] || { x: m.slotX || 0, z: m.slotZ || 0 });
        return Math.hypot(m.x - w.x, m.z - w.z);
      }).sort((a, b) => a - b);
      out.push({ defKey, run, dx, dz, defSpeed: u.def.speed, mounted: !!u.def.mounted,
        settleT, centreErr: Math.hypot(u.x - (160 + dx), u.z - dz),
        eff: centrePath / Math.hypot(dx, dz), maxCentreSpeed, maxManSpeed,
        slotErr95: errs[Math.floor(errs.length * .95)], speedNow: u.speedNow,
        hasDest: u.hasDest, order: u.order });
    }
    return out;
  }, PAGE_HELPERS, cases);
  for (const r of rows) {
    const cap = r.defSpeed * (r.run ? (r.mounted ? 2.12 : 1.95) : 1) * 1.12 + .01;
    const manCap = r.defSpeed * 1.95 + 12;
    console.log(`[move] ${r.defKey} run=${r.run} d=${Math.hypot(r.dx, r.dz).toFixed(0)} settle=${r.settleT?.toFixed(1)}s eff=${r.eff.toFixed(3)} ` +
      `maxCentreSpeed=${r.maxCentreSpeed.toFixed(2)}/${cap.toFixed(2)} slotErr95=${r.slotErr95.toFixed(2)} speedNow=${r.speedNow.toFixed(2)}`);
    assert.ok(r.settleT !== null, `${r.defKey} never arrived`);
    assert.ok(r.centreErr <= 2.7,
      `${r.defKey} centre settled ${r.centreErr.toFixed(1)}m from dest (arrival radius 2.2 + .5)`);
    assert.ok(r.eff <= 1.06, `${r.defKey} path efficiency ${r.eff.toFixed(3)} (wandering)`);
    assert.ok(r.maxCentreSpeed <= cap, `${r.defKey} per-tick centre speed ${r.maxCentreSpeed} > cap ${cap}`);
    assert.ok(r.slotErr95 <= .4, `${r.defKey} men slot error p95 ${r.slotErr95.toFixed(2)}m after settle`);
    assert.ok(r.speedNow < .3, `${r.defKey} speedNow ${r.speedNow} not decayed after settle`);
    assert.ok(r.maxManSpeed <= manCap,
      `${r.defKey} man step speed ${r.maxManSpeed} > ${manCap}`);
    assert.equal(r.hasDest, false, `${r.defKey} still has destination after settle`);
  }
  assert.deepEqual(app.errors, []);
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
