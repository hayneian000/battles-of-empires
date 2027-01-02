// Movement unit tests (Ian, Dec 22 2026): idle circling, ordered-move
// settle/efficiency/speed caps, slot reassignment after casualties,
// collision overlap bounds, facing-vs-velocity, unreachable obstacles,
// timestep invariance. Deterministic (seeded, fixed dt).
//
// #43 step 6 piece 3a (Dec 31 2026): the idle tests (isolated, pair,
// all 14 battles) and the ordered-move settle/efficiency/cap test now
// drive the real game (charge lab / real battles via
// tests/app-harness.mjs, sampled every fixed tick) instead of the
// copied steering mirror in move-anim-harness.mjs.
// Piece 3b (Dec 31 2026): the rest of the mirror tests (reverse,
// casualty reassignment, passage, facing, obstacle, dt,
// determinism, braced, square under attack) also drive the real
// game, one rule per test. No test in this file runs the copied
// steering any more; what remains from the harness is the steering
// contracts / STEER parsing (piece 4) and real extracted code for
// slots/slotWorld/separation/seek (not copied steering).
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
  var angDiff = (a, b) => {
    let d = a - b;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    return d;
  };
  var quantile = (arr, q) => {
    const s = [...arr].sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.floor(q * s.length))];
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


test('ordered move into own rear: turn-in-place arc, no orbit around destination', async () => {
  // STRICT, real game (#43 step 6 piece 3b; was the copied steering
  // mirror). Destination 40m behind a legionary facing north: it must
  // turn (unaligned speed factor), go, and settle - heading total
  // turn bounded, no circling around the destination point (sign
  // changes of bearing bounded). Measured: arrived 14.9s, total turn
  // exactly pi, 0 bearing flips.
  const r = await app.eval(async (helpers) => {
    eval(helpers);
    await window.__game.startChargeLab({ attacker: 'legionary', defender: 'lineInfBlue',
      distance: 160, angle: 'flank', order: false, seed: 3, defenderFireAtWill: false });
    const u = window.T.G.units[0];
    u.fireAtWill = false;
    dressAt(u, 160, 0, 0);
    window.T.orders.orderMove(u, 160, 40, null, 0, true);
    u.run = true;
    let flips = 0, lastSign = 0, totalTurn = 0, lastFacing = u.facing, arrived = null;
    for (let tick = 0; tick < 1200; tick++) { // 60s at FIXED_DT 1/20
      window.T.sim.stepFixed(1, null, { snapshot: false });
      totalTurn += Math.abs(angDiff(u.facing, lastFacing)); lastFacing = u.facing;
      const b = angDiff(Math.atan2(u.destX - u.x, -(u.destZ - u.z)), u.facing);
      const s = Math.sign(b);
      if (s && lastSign && s !== lastSign && Math.abs(b) > .2) flips++;
      if (s) lastSign = s;
      if (!u.hasDest) { arrived = (tick + 1) * .05; break; }
    }
    return { arrived, totalTurn, flips,
      centreErr: Math.hypot(u.x - 160, u.z - 40), facingErr: Math.abs(angDiff(u.facing, Math.PI)) };
  }, PAGE_HELPERS);
  console.log(`[reverse] arrived=${r.arrived?.toFixed(1)}s totalTurn=${r.totalTurn.toFixed(2)}rad bearingFlips=${r.flips}`);
  assert.ok(r.arrived !== null && r.arrived < 40, `reverse move arrived promptly (got ${r.arrived})`);
  assert.ok(r.totalTurn < Math.PI * 1.6, `total turn ${r.totalTurn}rad - circling`);
  assert.ok(r.flips <= 2, `bearing flips ${r.flips} - orbiting destination`);
  assert.ok(r.centreErr <= 2.7, `centre settled ${r.centreErr.toFixed(1)}m from dest`);
  assert.ok(r.facingErr < .2, `facing ${r.facingErr}rad off the reverse heading after settle`);
  assert.deepEqual(app.errors, []);
});

test('formation slot reassignment after casualties: unique slots, bounded crossing/travel', async () => {
  // STRICT, real game. Kill the front rank + a seeded 30% in the
  // charge lab; the real assignSlotsOptimal reassignment must give
  // every survivor a unique slot, refill the front rank first
  // (formationSlots is front-loaded), and men must settle on the new
  // slots without crossing each other en masse. Measured: crossings
  // 0% for all three defs (the mirror's centre-out greedy crossed
  // ~8%, ceiling was 14%; the real optimal assignment meets the 2%
  // QA_PROCESS target, so the bound tightens to it), slotErr95
  // <= 0.27m, travel95 <= 4.5m.
  const rows = await app.eval(async (helpers) => {
    eval(helpers);
    const out = [];
    for (const [defKey, seed] of [['legionary', 11], ['knight', 12], ['housecarl', 13]]) {
      await window.__game.startChargeLab({ attacker: defKey, defender: 'lineInfBlue',
        distance: 160, angle: 'flank', order: false, seed, defenderFireAtWill: false });
      const u = window.T.G.units[0];
      u.fireAtWill = false;
      dressAt(u, 160, 0, .4);
      window.T.sim.stepFixed(1, null, { snapshot: false }); // live slot assignment
      let s = seed * 99;
      const rng = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
      const frontZ = Math.min(...u.men.filter(m => m.alive).map(m => m.slotZ || 0));
      for (const m of u.men)
        if ((m.slotZ || 0) <= frontZ + .01 || rng() < .3) m.alive = false;
      const survivors = u.men.filter(m => m.alive);
      const start = survivors.map(m => [m.x, m.z]);
      for (let tick = 0; tick < 240; tick++) // 12s to re-dress
        window.T.sim.stepFixed(1, null, { snapshot: false });
      const slots = window.T.units.formationSlots(u);
      const taken = survivors.map(m => m.slotIdx);
      const travel = survivors.map((m, i) => Math.hypot(m.x - start[i][0], m.z - start[i][1]));
      const slotErr = survivors.map(m => {
        const w = window.T.units.slotWorld(u, slots[m.slotIdx]);
        return Math.hypot(m.x - w.x, m.z - w.z);
      });
      let crossings = 0, pairs = 0;
      const seg = survivors.map((m, i) => [start[i], [m.x, m.z]]);
      const orient = (a, b, c) =>
        Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
      for (let i = 0; i < seg.length; i++) for (let j = i + 1; j < seg.length; j++) {
        pairs++;
        const [a, b] = seg[i], [c, d] = seg[j];
        if (orient(a, b, c) * orient(a, b, d) < 0 && orient(c, d, a) * orient(c, d, b) < 0)
          crossings++;
      }
      const occupiedRows = new Set(taken.map(i => Math.round(slots[i].z * 10)));
      const allRows = [...new Set(slots.map(sl => Math.round(sl.z * 10)))].sort((a, b) => a - b);
      out.push({ defKey, survivors: survivors.length, initial: u.initial, slots: slots.length,
        unique: new Set(taken).size, inRange: taken.every(i => i >= 0 && i < slots.length),
        frontFilled: occupiedRows.has(allRows[0]),
        travel95: quantile(travel, .95), slotErr95: quantile(slotErr, .95),
        crossings, pairs, width: window.T.units.unitWidth(u) });
    }
    return out;
  }, PAGE_HELPERS);
  for (const r of rows) {
    console.log(`[reassign] ${r.defKey} survivors=${r.survivors}/${r.initial} travel95=${r.travel95.toFixed(1)} ` +
      `slotErr95=${r.slotErr95.toFixed(2)} crossings=${r.crossings}/${r.pairs}`);
    assert.equal(r.unique, r.survivors, `${r.defKey} duplicate slot assignment`);
    assert.ok(r.inRange, `${r.defKey} slot index out of range`);
    assert.ok(r.frontFilled, `${r.defKey} front rank not refilled`);
    assert.ok(r.slotErr95 <= .45, `${r.defKey} survivors not settled on new slots (p95 ${r.slotErr95.toFixed(2)}m)`);
    assert.ok(r.crossings / r.pairs <= .02,
      `${r.defKey} slot crossing rate ${(r.crossings / r.pairs * 100).toFixed(1)}% > 2% - men crossing through each other`);
    assert.ok(r.travel95 <= r.width + 6,
      `${r.defKey} reassignment travel p95 ${r.travel95.toFixed(1)}m beyond formation width ${r.width.toFixed(1)}m + 6`);
  }
  assert.deepEqual(app.errors, []);
});

test('collision overlap bound during ordered move through friendly unit (passage of lines)', async () => {
  // STRICT, real game. Two friendly legionary lines ordered through
  // each other (the lab defender flipped to the attacker's side;
  // the winner flag is cleared each tick because with no enemy left
  // the objective would end the battle mid-passage - the rule under
  // test is shouldering + separation, not objectives). Post-solve
  // overlap (sampled on solver ticks, every 0.1s) must stay under
  // the old 0.12m bound; measured 0.091m. Between solver calls men
  // interpenetrate further (measured worst 0.35m on any tick), so
  // that gets its own ceiling at ~1.3x measured. Both must arrive
  // (measured 46.4s; no deadlock).
  const r = await app.eval(async (helpers) => {
    eval(helpers);
    await window.__game.startChargeLab({ attacker: 'legionary', defender: 'legionary',
      distance: 70, angle: 'flank', order: false, seed: 21, defenderFireAtWill: false });
    const [a, b] = window.T.G.units;
    a.fireAtWill = false; b.fireAtWill = false; b.side = 'a';
    dressAt(a, 0, -35, Math.PI); dressAt(b, 0, 35, 0);
    window.T.orders.orderMove(a, 0, 35, null, 0, true); a.run = false;
    window.T.orders.orderMove(b, 0, -35, null, 0, true); b.run = false;
    let worst = 0, worstSolver = 0, arrivedT = null;
    for (let tick = 0; tick < 1500; tick++) { // 75s
      window.T.G.winner = null; window.T.G.phase = 'battle';
      window.T.sim.stepFixed(1, null, { snapshot: false });
      const men = [...a.men, ...b.men].filter(m => m.alive);
      const grid = new Map();
      men.forEach((m, i) => {
        const k = Math.floor(m.x / 2) + ',' + Math.floor(m.z / 2);
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(i);
      });
      men.forEach((m, i) => {
        const cx = Math.floor(m.x / 2), cz = Math.floor(m.z / 2);
        for (let gx = cx - 1; gx <= cx + 1; gx++) for (let gz = cz - 1; gz <= cz + 1; gz++)
          for (const j of grid.get(gx + ',' + gz) || []) {
            if (j <= i) continue;
            const o = .68 - Math.hypot(m.x - men[j].x, m.z - men[j].z); // 2 x FOOT_RADIUS
            if (o > worst) worst = o;
            if (tick % 2 === 1 && o > worstSolver) worstSolver = o; // solver runs at 10Hz
          }
      });
      if (!a.hasDest && !b.hasDest) { arrivedT = (tick + 1) * .05; break; }
    }
    return { worst, worstSolver, arrivedT,
      aErr: Math.hypot(a.x, a.z - 35), bErr: Math.hypot(b.x, b.z + 35) };
  }, PAGE_HELPERS);
  console.log(`[passage] worstOverlap=${r.worst.toFixed(3)} postSolve=${r.worstSolver.toFixed(3)} arrived=${r.arrivedT}s`);
  assert.ok(r.worstSolver < .12, `post-solve overlap ${r.worstSolver.toFixed(3)}m during passage`);
  assert.ok(r.worst < .45, `any-tick overlap ${r.worst.toFixed(3)}m during passage`);
  assert.ok(r.arrivedT !== null, 'passage of lines deadlocked (neither arrived in 75s)');
  assert.ok(r.aErr <= 2.7 && r.bErr <= 2.7,
    `centres settled ${r.aErr.toFixed(1)}m/${r.bErr.toFixed(1)}m from destinations`);
  assert.deepEqual(app.errors, []);
});

// Facing vs velocity, one test per mode (#43 step 6 piece 3b; the
// mirror version bundled walk/run/rout/charge/melee-seek/render-yaw
// in one test). Forward vector is (sin f, -cos f). After the
// alignment transient, centre velocity must point within 25deg of
// facing (charge 17deg) for one foot + one mounted def per era band.
const ERA_UNITS = [
  'legionary', 'romanCavalry',           // Ancient
  'housecarl', 'normanKnight',           // Medieval
  'wallachianInf', 'boyarCavalry',       // Late medieval
  'janissary', 'sipahi',                 // Renaissance-ish
  'lineInfRed', 'hussarRed',             // 1700s
  'romanianInf1877', 'cavalry1877',      // Industrial
];

async function facingRows(mode) {
  return app.eval(async (helpers, eraUnits, mode) => {
    eval(helpers);
    const out = [];
    for (const defKey of eraUnits) {
      await window.__game.startChargeLab({ attacker: defKey, defender: 'lineInfBlue',
        distance: 160, angle: 'flank', order: false, seed: 31, defenderFireAtWill: false });
      const [u, def] = window.T.G.units;
      u.fireAtWill = false; def.fireAtWill = false;
      dressAt(def, 160, 160, Math.PI); // silent, out of the way
      dressAt(u, 0, 0, 0);
      // Mounted run is the gallop (x2.12): 60m is covered in ~5s, too
      // few post-transient samples; galloping units get a 132m leg so
      // the facing check measures the same window.
      const gallop = mode === 'run' && u.def.mounted;
      if (mode === 'walk' || mode === 'run') {
        window.T.orders.orderMove(u, gallop ? 55 : 30, gallop ? -120 : -52, null, 0, true);
        u.run = mode === 'run';
      } else if (mode === 'rout') {
        // Shattered rout toward the own edge (spawn-centroid exit):
        // state/morale set the way debug forceRout sets them.
        u.state = 'routing'; u.shattered = true; u.morale = 5;
        u.routSince = window.T.G.battleTime; u.run = true;
      } else { // charge: real attack order at a dressed defender
        dressAt(def, 0, -70, Math.PI);
        window.T.orders.orderAttack(u, def, true, true);
      }
      let px = u.x, pz = u.z, worst = 0, samples = 0;
      const ticks = mode === 'charge' ? 200 : 280; // 10s / 14s
      const from = mode === 'charge' ? 60 : 80;    // alignment transient
      for (let tick = 0; tick < ticks; tick++) {
        window.T.sim.stepFixed(1, null, { snapshot: false });
        const vx = u.x - px, vz = u.z - pz; px = u.x; pz = u.z;
        if (tick > from && Math.hypot(vx, vz) > 1e-4) {
          worst = Math.max(worst, Math.abs(angDiff(Math.atan2(vx, -vz), u.facing)));
          samples++;
        }
        if (mode === 'charge' && u.engaged) break;
      }
      out.push({ defKey, worst, samples, state: u.state, engaged: u.engaged });
    }
    return out;
  }, PAGE_HELPERS, ERA_UNITS, mode);
}

for (const mode of ['walk', 'run', 'rout']) {
  test(`facing vs velocity on the ${mode}: within 25 degrees across eras`, async () => {
    const rows = await facingRows(mode);
    for (const r of rows) {
      assert.ok(r.samples > 50, `${r.defKey}/${mode} too few moving samples (${r.samples})`);
      assert.ok(r.worst < .45,
        `${r.defKey}/${mode} facing-vs-velocity ${(r.worst * 180 / Math.PI).toFixed(0)}deg > 25deg`);
    }
    console.log(`[facing-${mode}] worst ${(Math.max(...rows.map(r => r.worst)) * 180 / Math.PI).toFixed(1)}deg`);
    assert.deepEqual(app.errors, []);
  });
}

test('facing vs velocity on the charge: within 17 degrees across eras', async () => {
  const rows = await facingRows('charge');
  for (const r of rows) {
    assert.ok(r.samples > 10, `${r.defKey}/charge too few moving samples (${r.samples})`);
    assert.ok(r.worst < .3,
      `${r.defKey}/charge facing-vs-velocity ${(r.worst * 180 / Math.PI).toFixed(0)}deg > 17deg`);
  }
  console.log(`[facing-charge] worst ${(Math.max(...rows.map(r => r.worst)) * 180 / Math.PI).toFixed(1)}deg`);
  assert.deepEqual(app.errors, []);
});

test('drawn men turn with their unit facing (render yaw = -facing)', async () => {
  // The mirror version pinned the render source text
  // (rotation.y = -facing). Real game instead: dress a legionary at
  // facing 0.7, draw one frame and read the drawn instance
  // orientations back; re-dress 1 rad further round and draw again.
  // The baked model forward axis is an art detail, so the rule is
  // relative: drawn men must turn by exactly the facing change, in
  // the same direction (a yaw sign flip turns them the other way).
  const r = await app.eval(async (helpers) => {
    eval(helpers);
    await window.__game.startChargeLab({ attacker: 'legionary', defender: 'lineInfBlue',
      distance: 160, angle: 'flank', order: false, seed: 31, defenderFireAtWill: false });
    const u = window.T.G.units[0];
    u.fireAtWill = false;
    const drawnAngles = () => {
      // 2s of ticks: per-man visual facing turns at 2.4rad/s of
      // battleTime toward the unit facing (render smoothedFacing).
      window.T.sim.stepFixed(40, null, { snapshot: false });
      window.T.frame();
      const THREE = window.T.THREE;
      const um = window.T.G.unitMeshes.get(u.id);
      const m4 = new THREE.Matrix4(), p = new THREE.Vector3(),
        q = new THREE.Quaternion(), sc = new THREE.Vector3();
      const angles = [];
      for (const im of um.aliveIms) {
        for (let i = 0; i < im.count; i++) {
          im.getMatrixAt(i, m4); m4.decompose(p, q, sc);
          if (Math.abs(sc.x) < 1e-6) continue;
          const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
          angles.push(Math.atan2(fwd.x, -fwd.z));
        }
      }
      return angles;
    };
    dressAt(u, 160, 0, .7);
    const a1 = drawnAngles();
    dressAt(u, 160, 0, 1.7);
    const a2 = drawnAngles();
    const deltas = a1.map((a, i) => angDiff(a2[i], a));
    return { drawn: a1.length, men: u.men.filter(m => m.alive).length,
      medianDelta: quantile(deltas, .5),
      p95Err: quantile(deltas.map(d => Math.abs(angDiff(d, 1))), .95) };
  }, PAGE_HELPERS);
  console.log(`[drawn-facing] drawn=${r.drawn}/${r.men} medianTurn=${r.medianDelta.toFixed(3)}rad for +1rad facing`);
  assert.ok(r.drawn >= r.men * .9, `only ${r.drawn}/${r.men} men drawn`);
  assert.ok(Math.abs(((r.medianDelta - 1 + Math.PI * 3) % (Math.PI * 2)) - Math.PI) < .1,
    `drawn men turned ${r.medianDelta.toFixed(2)}rad for a +1rad facing change (yaw sign?)`);
  assert.ok(r.p95Err < .25, `drawn men p95 turn error ${r.p95Err.toFixed(2)}rad`);
  assert.deepEqual(app.errors, []);
});

test('melee seek step closes on the enemy and settles on the weapon ring', () => {
  // Pure core, unchanged from the mirror version: seekContactStep is
  // real extracted code (not copied steering), and the smallest
  // setup that shows the rule is the plain function. The step must
  // close on the enemy, never back away outside the ring, never
  // step inside body contact, and settle at contactDistance.
  const man = { x: 0, z: 0, r: pure.FOOT_RADIUS, invMass: 1, side: 'a', kind: 'man', weapon: 'sword', idx: 0, corrX: 0, corrZ: 0, spread: .5 };
  const foe = { x: 3, z: -2, r: pure.FOOT_RADIUS, invMass: 1, side: 'b', kind: 'man', weapon: 'spear', idx: 1, corrX: 0, corrZ: 0 };
  let prevD = Math.hypot(foe.x - man.x, foe.z - man.z);
  for (let i = 0; i < 300; i++) {
    const s = pure.seekContactStep(man, foe, 1 / 20, 2.4, false);
    man.x = s.x; man.z = s.z;
    const d = Math.hypot(foe.x - man.x, foe.z - man.z);
    assert.ok(d <= prevD + .002, `seek step increased distance ${prevD} -> ${d} (tangential spread at ring allowed .002)`);
    assert.ok(d >= man.r + foe.r - 1e-9, `seek stepped inside body contact d=${d}`);
    prevD = d;
  }
  const desired = pure.contactDistance(man, foe);
  console.log(`[melee-seek] settled d=${prevD.toFixed(2)} desired=${desired.toFixed(2)}`);
  assert.ok(Math.abs(prevD - desired) < .25, `seek settled at ${prevD} vs ring ${desired}`);
});

test('obstacles: unreachable destination behind building - no orbit, no tunnel, settles against face', async () => {
  // STRICT, real game. A 60x6m building is added to the lab's live
  // feature list after the path grid was baked, so the order aims
  // straight through it at a destination 70m north: the destination
  // is unreachable and the real feature-collision resolver is what
  // stops the unit. Centre and men must stay on the entry side, the
  // path must not orbit the rect (bearing flips bounded), and motion
  // must decay against the face. Measured (legionary): centre stops
  // at z=-24.8 (face at -27, centre radius 2.2), stuck recovery
  // halts the order at 26.1s, late path 0, no man inside the rect
  // (legionary men press into the 0.49m radius band in front of the
  // face on 49 man-ticks; the mirror's band check read that as
  // inside, the real resolver keeps centres out of the rect).
  const rows = await app.eval(async (helpers) => {
    eval(helpers);
    const out = [];
    for (const defKey of ['legionary', 'knight']) {
      await window.__game.startChargeLab({ attacker: defKey, defender: 'lineInfBlue',
        distance: 160, angle: 'flank', order: false, seed: 41, defenderFireAtWill: false });
      const [u, def] = window.T.G.units;
      u.fireAtWill = false; def.fireAtWill = false;
      dressAt(def, 160, 160, Math.PI);
      window.T.G.features.push({ def: { kind: 'building', x: 0, z: -30, w: 60, d: 6, rot: 0 },
        destroyed: false });
      dressAt(u, 0, 0, 0);
      window.T.orders.orderMove(u, 0, -70, null, 0, true);
      u.run = true;
      let flips = 0, lastSign = 0, latePath = 0, px = u.x, pz = u.z;
      let minCentreZ = Infinity, manInside = 0;
      for (let tick = 0; tick < 900; tick++) { // 45s
        window.T.sim.stepFixed(1, null, { snapshot: false });
        const b = angDiff(Math.atan2(u.destX - u.x, -(u.destZ - u.z)), u.facing);
        const s = Math.sign(b);
        if (s && lastSign && s !== lastSign && Math.abs(b) > .3) flips++;
        if (s) lastSign = s;
        if (tick > 700) latePath += Math.hypot(u.x - px, u.z - pz); // last 10s
        px = u.x; pz = u.z;
        minCentreZ = Math.min(minCentreZ, u.z);
        for (const m of u.men)
          if (Math.abs(m.x) < 30 && m.z < -27 && m.z > -33) manInside++; // inside the rect itself
      }
      out.push({ defKey, x: u.x, z: u.z, minCentreZ, flips, latePath, manInside,
        hasDest: u.hasDest, speedNow: u.speedNow });
    }
    return out;
  }, PAGE_HELPERS);
  for (const r of rows) {
    console.log(`[obstacle] ${r.defKey} centre=(${r.x.toFixed(1)},${r.z.toFixed(1)}) flips=${r.flips} latePath10s=${r.latePath.toFixed(2)}m manInside=${r.manInside}`);
    assert.ok(r.minCentreZ > -27.01, `${r.defKey} centre tunnelled into/past building (min z=${r.minCentreZ.toFixed(1)})`);
    assert.equal(r.manInside, 0, `${r.defKey} man inside building rect on ${r.manInside} man-ticks`);
    assert.ok(r.flips <= 2, `${r.defKey} orbiting obstacle (bearing flips ${r.flips})`);
    assert.ok(r.latePath < 2, `${r.defKey} still travelling ${r.latePath.toFixed(2)}m in last 10s against building (orbit/jitter)`);
  }
  assert.deepEqual(app.errors, []);
});

test('timestep invariance: frame rate and tick chunking do not change the outcome', async () => {
  // STRICT, real game. The mirror version stepped its copied
  // steering at dt 1/30 vs 1/60 vs 1/120; the real game has one
  // fixed tick (FIXED_DT 1/20) and frame rate only decides how many
  // whole ticks a frame runs (contracts/timestep.ts). So the rule
  // now reads: the same seed + order delivered 1 tick at a time, in
  // one bulk stepFixed, or through the live accumulator at
  // 30/60/120fps (and 60fps at 3x speed) lands bit-for-bit in the
  // same place - centre, facing, every man, settle tick. A melee
  // pair in contact is checked the same way (the mirror's dt-melee
  // band): combat RNG draws are per tick, not per frame.
  const r = await app.eval(async (helpers) => {
    eval(helpers);
    const TICKS = 600; // 30 sim-seconds: settle + margin
    const setup = async () => {
      await window.__game.startChargeLab({ attacker: 'legionary', defender: 'lineInfBlue',
        distance: 160, angle: 'flank', order: false, seed: 51, defenderFireAtWill: false });
      const u = window.T.G.units[0];
      u.fireAtWill = false;
      dressAt(u, 160, 0, .3);
      window.T.orders.orderMove(u, 195, -55, null, 0, true);
      u.run = true;
      return u;
    };
    const snap = (u, settleTick) => [settleTick, u.x, u.z, u.facing, u.speedNow,
      ...u.men.flatMap(m => [m.x, m.z])];
    const runDirect = async (chunk) => {
      const u = await setup();
      let settleTick = null, done = 0;
      while (done < TICKS) {
        const n = Math.min(chunk, TICKS - done);
        window.T.sim.stepFixed(n, () => {
          done++;
          if (!u.hasDest && settleTick === null) settleTick = done;
        }, { snapshot: false });
      }
      return snap(u, settleTick);
    };
    const runFrames = async (fps, speed) => {
      const u = await setup();
      const acc = window.T.sim.simClock;
      window.T.sim.resetSimClock();
      let ticks = 0, settleTick = null;
      const frames = Math.round(TICKS * .05 * fps / speed);
      for (let f = 0; f < frames; f++) {
        ticks += acc.advance(1 / fps, speed, false, () => {
          window.T.sim.stepFixed(1, null, { snapshot: false });
          return true;
        });
        if (!u.hasDest && settleTick === null) settleTick = ticks;
      }
      return { ticks, out: snap(u, settleTick) };
    };
    const base = await runDirect(1);
    const bulk = await runDirect(TICKS);
    const frames = {};
    for (const [label, fps, speed] of [['30fps', 30, 1], ['60fps', 60, 1],
        ['120fps', 120, 1], ['60fps3x', 60, 3]])
      frames[label] = await runFrames(fps, speed);
    // Melee in contact: 1-by-1 vs bulk, men + casualties identical.
    const melee = async (chunk) => {
      await window.__game.startChargeLab({ attacker: 'legionary', defender: 'legionary',
        distance: 160, angle: 'flank', order: false, seed: 52, defenderFireAtWill: false });
      const [a, b] = window.T.G.units;
      a.fireAtWill = false; b.fireAtWill = false;
      dressAt(a, 0, 6, 0); dressAt(b, 0, -6, Math.PI);
      window.T.orders.orderAttack(a, b, true, true);
      let done = 0;
      while (done < 160) { // 8s of melee
        const n = Math.min(chunk, 160 - done);
        window.T.sim.stepFixed(n, null, { snapshot: false });
        done += n;
      }
      return [a, b].flatMap(u => [u.x, u.z, u.facing,
        u.men.filter(m => m.alive).length, ...u.men.flatMap(m => [m.x, m.z, m.alive ? 1 : 0])]);
    };
    const meleeBase = await melee(1);
    const meleeBulk = await melee(160);
    const eq = (x, y) => x.length === y.length && x.every((v, i) => v === y[i]);
    return { settleTick: base[0], bulkEq: eq(base, bulk),
      frames: Object.fromEntries(Object.entries(frames)
        .map(([k, v]) => [k, { ticks: v.ticks, eq: eq(base, v.out) }])),
      meleeEq: eq(meleeBase, meleeBulk) };
  }, PAGE_HELPERS);
  console.log(`[dt] settleTick=${r.settleTick} bulk=${r.bulkEq} melee=${r.meleeEq} ` +
    Object.entries(r.frames).map(([k, v]) => `${k}:${v.ticks}t/${v.eq}`).join(' '));
  assert.ok(r.settleTick !== null, 'ordered move never settled in 30s');
  assert.ok(r.bulkEq, 'bulk stepFixed outcome differs from 1-tick-at-a-time');
  for (const [label, v] of Object.entries(r.frames)) {
    assert.equal(v.ticks, 600, `${label} ran ${v.ticks} ticks for 30 sim-seconds, expected 600`);
    assert.ok(v.eq, `${label} outcome differs from direct fixed ticks`);
  }
  assert.ok(r.meleeEq, 'melee outcome differs between 1-tick and bulk delivery');
  assert.deepEqual(app.errors, []);
});

test('determinism: same seed, same outcome bit-for-bit', async () => {
  // STRICT, real game. Same charge-lab seed + same setup + same
  // order, run twice: centre, facing and every man identical to the
  // last bit. A different seed must actually change the outcome
  // (the seed is really driving the sim, not decoration).
  const r = await app.eval(async (helpers) => {
    eval(helpers);
    const run = async (seed) => {
      await window.__game.startChargeLab({ attacker: 'knight', defender: 'legionary',
        distance: 160, angle: 'flank', order: false, seed, defenderFireAtWill: false });
      const [a, b] = window.T.G.units;
      a.fireAtWill = false; b.fireAtWill = false;
      dressAt(a, -10, 0, .5); dressAt(b, 12, -20, 2.8);
      window.T.orders.orderMove(a, 20, -40, null, 0, true);
      a.run = true;
      for (let tick = 0; tick < 240; tick++) // 12s
        window.T.sim.stepFixed(1, null, { snapshot: false });
      return [a, b].flatMap(u => [u.x, u.z, u.facing, ...u.men.flatMap(m => [m.x, m.z])]);
    };
    const r1 = await run(777), r2 = await run(777), r3 = await run(778);
    const eq = (x, y) => x.length === y.length && x.every((v, i) => v === y[i]);
    return { same: eq(r1, r2), differentSeedDiffers: !eq(r1, r3), n: r1.length };
  }, PAGE_HELPERS);
  console.log(`[determinism] sameSeedBitExact=${r.same} differentSeedDiffers=${r.differentSeedDiffers} values=${r.n}`);
  assert.ok(r.same, 'seeded movement must be deterministic bit-for-bit');
  assert.ok(r.differentSeedDiffers, 'different seed produced identical outcome - seed not driving sim');
  assert.deepEqual(app.errors, []);
});

test('braced formations idle 60s: facing locked, footprint corners stable', async () => {
  // Ian: "squares twist a bit". Real game: braced facing must not
  // drift with no order, and men must not mill around the perimeter
  // over a full minute at the fixed tick. Square/shieldwall/testudo
  // measure exactly 0. Schiltron is the exception the mirror hid
  // (pike disorder was stubbed to 0): its men mill around the ring
  // idle (disp 5.5m, disp95 3.6m, path 15m in 60s) while facing
  // stays exact and the footprint drifts only 0.24m, so schiltron
  // gets ceilings at ~1.6x measured instead of the false zero.
  const rows = await app.eval(async (helpers) => {
    eval(helpers);
    const out = [];
    for (const [defKey, formation] of [['legionary', 'square'],
        ['schiltronSpearman', 'schiltron'], ['housecarl', 'shieldwall'],
        ['legionary', 'testudo']]) {
      await window.__game.startChargeLab({ attacker: defKey, defender: 'lineInfBlue',
        distance: 160, angle: 'flank', order: false, seed: 5, defenderFireAtWill: false,
        attackerFormation: formation });
      const u = window.T.G.units[0];
      u.fireAtWill = false;
      dressAt(u, 160, 0, .7);
      const c0 = u.men.map(m => [m.x, m.z]);
      const ext0 = [Math.min(...u.men.map(m => m.x)), Math.max(...u.men.map(m => m.x)),
        Math.min(...u.men.map(m => m.z)), Math.max(...u.men.map(m => m.z))];
      const path = u.men.map(() => 0);
      let prev = u.men.map(m => [m.x, m.z]);
      for (let tick = 0; tick < 1200; tick++) { // 60s
        window.T.sim.stepFixed(1, null, { snapshot: false });
        u.men.forEach((m, i) => {
          path[i] += Math.hypot(m.x - prev[i][0], m.z - prev[i][1]);
          prev[i] = [m.x, m.z];
        });
      }
      const ext = [Math.min(...u.men.map(m => m.x)), Math.max(...u.men.map(m => m.x)),
        Math.min(...u.men.map(m => m.z)), Math.max(...u.men.map(m => m.z))];
      out.push({ defKey, formation, facing: u.facing,
        disp: Math.max(...u.men.map((m, i) => Math.hypot(m.x - c0[i][0], m.z - c0[i][1]))),
        path: Math.max(...path),
        extDrift: Math.max(...ext.map((v, i) => Math.abs(v - ext0[i]))) });
    }
    return out;
  }, PAGE_HELPERS);
  for (const r of rows) {
    console.log(`[braced-idle] ${r.formation} facingDrift=${Math.abs(r.facing - .7).toFixed(4)} ` +
      `disp=${r.disp.toFixed(3)} path=${r.path.toFixed(3)} extentDrift=${r.extDrift.toFixed(3)}`);
    assert.equal(r.facing, .7, `${r.formation} facing drifted idle`);
    const schiltron = r.formation === 'schiltron';
    assert.ok(r.disp < (schiltron ? 8.8 : .1) && r.path < (schiltron ? 24 : .1),
      `${r.formation} men milled idle disp=${r.disp.toFixed(3)} path=${r.path.toFixed(3)}`);
    assert.ok(r.extDrift < (schiltron ? .4 : .1),
      `${r.formation} footprint corners drifted ${r.extDrift.toFixed(3)}m`);
  }
  assert.deepEqual(app.errors, []);
});

test('square under cavalry attack 30s + casualties: facing/footprint locked', async () => {
  // Real game: cavalry ordered to attack a legionary square dressed
  // 14m away, a square man falls every 2s on top of combat losses
  // (56/72 alive at 30s). Facing and centre stay locked (measured
  // facing exactly 0, centre drift 0.16m - the twist Ian reported
  // does not happen), but survivors do move on the hedge as combat
  // and ring reassignment spread them over the fixed slots
  // (disp95 2.94m, footprint extent drift 2.80m as corners die;
  // the mirror's pressed-but-not-fighting cavalry hid both), so
  // those get ceilings at ~1.6x measured.
  const r = await app.eval(async (helpers) => {
    eval(helpers);
    await window.__game.startChargeLab({ attacker: 'knight', defender: 'legionary',
      distance: 14, angle: 'front', order: false, seed: 6, defenderFireAtWill: false,
      defenderFormation: 'square' });
    const [cav, sq] = window.T.G.units;
    cav.fireAtWill = false; sq.fireAtWill = false;
    dressAt(sq, 0, 0, 0); dressAt(cav, 0, -14, Math.PI);
    const c0 = sq.men.map(m => [m.x, m.z]);
    const ext0 = [Math.min(...sq.men.map(m => m.x)), Math.max(...sq.men.map(m => m.x)),
      Math.min(...sq.men.map(m => m.z)), Math.max(...sq.men.map(m => m.z))];
    const path = sq.men.map(() => 0);
    let prev = sq.men.map(m => [m.x, m.z]);
    window.T.orders.orderAttack(cav, sq, true, true);
    for (let t = 0; t < 15; t++) {
      for (let tick = 0; tick < 40; tick++) { // 2s
        window.T.sim.stepFixed(1, null, { snapshot: false });
        sq.men.forEach((m, i) => {
          path[i] += Math.hypot(m.x - prev[i][0], m.z - prev[i][1]);
          prev[i] = [m.x, m.z];
        });
      }
      const alive = sq.men.filter(m => m.alive);
      if (alive.length > 20) alive[alive.length - 1].alive = false;
    }
    const surv = sq.men.map((m, i) => [m, i]).filter(([m]) => m.alive);
    const disp = surv.map(([m, i]) => Math.hypot(m.x - c0[i][0], m.z - c0[i][1]));
    const ext = [Math.min(...surv.map(([m]) => m.x)), Math.max(...surv.map(([m]) => m.x)),
      Math.min(...surv.map(([m]) => m.z)), Math.max(...surv.map(([m]) => m.z))];
    return { facing: sq.facing, centre: [sq.x, sq.z], alive: surv.length, initial: sq.initial,
      disp95: quantile(disp, .95), maxDisp: Math.max(...disp),
      path95: quantile(surv.map(([, i]) => path[i]), .95),
      extDrift: Math.max(...ext.map((v, i) => Math.abs(v - ext0[i]))),
      state: sq.state, engaged: sq.engaged };
  }, PAGE_HELPERS);
  console.log(`[square-attack] facing=${r.facing} centre=(${r.centre[0].toFixed(2)},${r.centre[1].toFixed(2)}) ` +
    `alive=${r.alive}/${r.initial} disp95=${r.disp95.toFixed(2)} maxDisp=${r.maxDisp.toFixed(2)} ` +
    `path95=${r.path95.toFixed(2)} extentDrift=${r.extDrift.toFixed(2)}`);
  assert.equal(r.facing, 0, 'square facing twisted under cavalry attack');
  assert.ok(Math.hypot(r.centre[0], r.centre[1]) < .5, 'square centre shoved/twisted');
  assert.ok(r.disp95 < 4.7, `survivors rotated around perimeter (disp95 ${r.disp95.toFixed(2)}m)`);
  assert.ok(r.extDrift < 4.5, `footprint corners drifted ${r.extDrift.toFixed(2)}m`);
  assert.deepEqual(app.errors, []);
});
