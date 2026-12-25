// Fixed timestep (T1): live play used variable substeps
// (frameDt*speedMul split at 1/30: 1/60 at 60fps/1x, 1/30 at 30fps,
// 0.025 at 60fps/3x) while simulate() stepped a fixed 1/20, so the
// same seed + orders produced different battles depending on frame
// rate, speed, and whether QA fast-forwarded. One accumulator at
// 1/20 now drives live, simulate() and the QA scripts (which call
// simulate()); rendering interpolates prev->curr without writing
// back into sim state.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  FIXED_DT, MAX_FRAME_DT, FixedStepAccumulator,
  snapshotPrevPos, snapshotCurrPos, interpPos, interpStoredPos,
  interpFacingOf, setInterpAlpha,
} from '../src/contracts/timestep.ts';

const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
const sim = readFileSync(new URL('../src/sim.ts', import.meta.url), 'utf8');
const debug = readFileSync(new URL('../src/debug.ts', import.meta.url), 'utf8');
const render = readFileSync(new URL('../src/render.ts', import.meta.url), 'utf8');

// A dt-sensitive mini-sim: seeded rng, per-step probability draws
// (rng() < dt*k, the pattern combat/objectives use), a scheduled
// order at a fixed tick, nonlinear motion. Any change in the dt
// sequence changes the outcome.
function makeSim(seed = 12345) {
  let s = seed >>> 0;
  const rng = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const st = { tick: 0, x: 0, z: 0, v: 2, cas: 0, morale: 80, orderTick: -1 };
  const step = (dt) => {
    if (st.tick === 100) { st.v = 5; st.orderTick = st.tick; } // the order
    st.x += st.v * dt * (1 + 0.1 * Math.sin(st.tick * dt));
    st.z += dt * dt * 40; // nonlinear in dt: sequence matters
    if (rng() < dt * 2.2) st.cas++;
    st.morale -= dt * (0.8 + rng() * 0.4);
    st.tick++;
    return true;
  };
  return { st, step };
}

// Old live clock, mirrored from pre-T1 main.ts.
function runOld(fps, speed, simSeconds) {
  const { st, step } = makeSim();
  const frames = Math.round(simSeconds * fps / speed);
  for (let f = 0; f < frames; f++) {
    const simDt = (1 / fps) * speed;
    const steps = Math.max(1, Math.ceil(simDt / (1 / 30)));
    for (let i = 0; i < steps; i++) step(simDt / steps);
  }
  return st;
}

function runLive(fps, speed, simSeconds, opts = {}) {
  const { st, step } = makeSim();
  const acc = new FixedStepAccumulator();
  const frames = Math.round(simSeconds * fps / speed);
  let steps = 0;
  for (let f = 0; f < frames; f++) {
    if (opts.pauseAt === f) // 2 wall-seconds paused mid-battle
      for (let p = 0; p < fps * 2; p++)
        steps += acc.advance(1 / fps, speed, true, () => step(FIXED_DT));
    const sp = opts.speedSwitchAt !== undefined && f >= opts.speedSwitchAt
      ? opts.speedSwitchTo : speed;
    steps += acc.advance(1 / fps, sp, false, () => step(FIXED_DT));
  }
  return { st, steps, alpha: acc.alpha };
}

test('finding: old variable substeps diverge by fps/speed, fixed 1/20 does not', () => {
  const old30 = runOld(30, 1, 12), old60 = runOld(60, 1, 12);
  const old120 = runOld(120, 1, 12), old60x3 = runOld(60, 3, 12);
  const key = s => [s.tick, s.x.toFixed(6), s.cas, s.morale.toFixed(6)].join('|');
  assert.notEqual(key(old30), key(old60), 'old: 30fps != 60fps');
  assert.notEqual(key(old60), key(old120), 'old: 60fps != 120fps');
  assert.notEqual(key(old60), key(old60x3), 'old: 1x != 3x');
  assert.equal(FIXED_DT, 1 / 20);
});

test('identical seed/orders at 30/60/120fps, 1x and 3x, and simulate()', () => {
  const runs = [];
  for (const fps of [30, 60, 120]) for (const speed of [1, 3])
    runs.push([`${fps}fps/${speed}x`, runLive(fps, speed, 12)]);
  // simulate() path: direct fixed steps, no accumulator.
  const { st, step } = makeSim();
  for (let i = 0; i < Math.floor(12 / FIXED_DT); i++) step(FIXED_DT);
  runs.push(['simulate', { st, steps: st.tick }]);
  const [firstName, first] = runs[0];
  assert.equal(first.steps, 240, '12 sim-seconds = 240 ticks at 1/20');
  assert.equal(first.st.orderTick, 100, 'order lands on its tick');
  for (const [name, r] of runs.slice(1)) {
    assert.equal(r.steps, 240, `${name} step count`);
    assert.deepEqual(r.st, first.st, `${name} identical to ${firstName}`);
  }
});

test('pause discards wall time; speed switch and jitter keep the tick sequence', () => {
  const base = runLive(60, 1, 12);
  const paused = runLive(60, 1, 12, { pauseAt: 200 });
  assert.deepEqual(paused.st, base.st, 'pause: no burst, no drift on resume');
  // 1x for 6 sim-s (360 frames), then 3x for 6 sim-s (120 frames).
  const { st, step } = makeSim();
  const acc = new FixedStepAccumulator();
  let steps = 0;
  for (let f = 0; f < 360; f++) steps += acc.advance(1 / 60, 1, false, () => step(FIXED_DT));
  for (let f = 0; f < 120; f++) steps += acc.advance(1 / 60, 3, false, () => step(FIXED_DT));
  assert.equal(steps, 240);
  assert.deepEqual(st, base.st, 'speed switch mid-battle: same ticks');
  // Jittered frame times summing to the same wall time.
  const j = makeSim(); const accJ = new FixedStepAccumulator();
  let jSteps = 0;
  for (let f = 0; f < 720; f++)
    jSteps += accJ.advance((f % 2 ? 1 / 40 : 1 / 120), 1, false, () => j.step(FIXED_DT));
  assert.equal(jSteps, 240, 'jitter 1/40+1/120 pairs = 12s');
  assert.deepEqual(j.st, base.st, 'jitter: same ticks');
});

test('tab/long-frame cap: a 5s gap credits at most MAX_FRAME_DT, no spiral', () => {
  const acc = new FixedStepAccumulator();
  let n = 0;
  const steps = acc.advance(5, 1, false, () => { n++; return true; });
  assert.equal(steps, Math.round(MAX_FRAME_DT / FIXED_DT), 'capped steps');
  assert.equal(n, steps);
  assert.ok(acc.alpha >= 0 && acc.alpha < 1, 'remainder is sub-tick');
  // Absurd speed (debug setSpeed) cannot spiral either.
  const acc2 = new FixedStepAccumulator();
  const steps2 = acc2.advance(MAX_FRAME_DT, 1000, false, () => true);
  assert.ok(steps2 <= 20, `step cap holds (${steps2})`);
  assert.ok(acc2.alpha < 1, 'excess dropped, not banked');
  // Negative/NaN frame times credit nothing.
  const acc3 = new FixedStepAccumulator();
  assert.equal(acc3.advance(-1, 1, false, () => true), 0);
  assert.equal(acc3.advance(NaN, 1, false, () => true), 0);
});

test('battle end stops the batch: no post-winner ticks at any fps', () => {
  for (const fps of [30, 60, 120]) {
    const acc = new FixedStepAccumulator();
    let tick = 0;
    for (let f = 0; f < fps * 10 && tick < 137; f++)
      acc.advance(1 / fps, 3, false, () => { tick++; return tick < 137; });
    assert.equal(tick, 137, `${fps}fps stops exactly at the winning tick`);
    assert.equal(acc.alpha, 0, 'accumulator cleared at battle end');
  }
});

test('interpolation reads prev->curr and never writes back into sim state', () => {
  const man = { x: 10, y: 2, z: -4 };
  snapshotPrevPos(man, 9, 2, -4, 0.1);
  setInterpAlpha(0.5);
  const out = { x: 0, y: 0, z: 0 };
  interpPos(man, man.x, man.y, man.z, out);
  assert.deepEqual(out, { x: 9.5, y: 2, z: -4 });
  assert.deepEqual(man, { x: 10, y: 2, z: -4 }, 'curr untouched');
  interpPos(man, man.x, man.y, man.z, out);
  assert.equal(out.x, 9.5, 'repeatable: no state consumed');
  assert.ok(Math.abs(interpFacingOf(man, 0.3) - 0.2) < 1e-9, 'facing lerps');
  // Teleport / respawn: snap to curr, never streak across the field.
  man.x = 200;
  interpPos(man, man.x, man.y, man.z, out);
  assert.equal(out.x, 200);
  // Stored prev+curr (banner/gun/physics meshes): repeatable, and
  // alpha=1 leaves the object alone (deployment/cinematic own it).
  const banner = {};
  snapshotPrevPos(banner, 0, 1, 0, 0);
  snapshotCurrPos(banner, 1, 1, 0, 0.2);
  setInterpAlpha(0.5);
  assert.equal(interpStoredPos(banner, out), true);
  assert.equal(out.x, 0.5);
  assert.equal(interpStoredPos(banner, out), true);
  assert.equal(out.x, 0.5, 're-render does not drift toward prev');
  setInterpAlpha(1);
  assert.equal(interpStoredPos(banner, out), false, 'alpha=1: object untouched');
  // alpha=1 (paused/results/simulate) renders curr exactly.
  setInterpAlpha(1);
  man.x = 10;
  interpPos(man, man.x, man.y, man.z, out);
  assert.equal(out.x, 10);
});

test('wiring: one fixed step shared by live, simulate() and scripts', () => {
  assert.match(main, /simClock\.advance\(rawDt, G\.speedMul, G\.paused,/, 'live loop uses the accumulator');
  assert.doesNotMatch(main, /simDt\s*\/\s*steps/, 'no variable substep split');
  assert.match(sim, /export function stepSim\(\)/, 'stepSim takes no dt');
  assert.doesNotMatch(sim, /winner\) dt = Math\.min/, 'no post-winner dt shrink');
  assert.match(debug, /stepFixed\(/, 'simulate paths use the shared fixed stepper');
  assert.doesNotMatch(debug, /stepSim\(1\s*\/\s*20\)/, 'no hand-rolled 1/20 in debug');
  assert.match(render, /interpPos\(/, 'render interpolates');
});
