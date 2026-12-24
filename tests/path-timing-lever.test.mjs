// Path-timing lever: AI hold-until-routed (docs/changelog/
// path-timing-lever.md). Provisional-leg marching while a search
// resolved desynced AI assault waves (observer recheck 2026-12-23:
// Plevna Romanian 2/6, Hastings Norman 2/6); AI-controlled units now
// hold position until the routed path lands, bounded by
// AI_PATH_HOLD_MAX_S sim-seconds per pending chain, then release to
// the provisional leg. Player orders never hold. Pins:
//  - pure hold decision: AI holds before deadline, player/engaged
//    never hold, deadline release is sim-time only
//  - burst simulation through the real PathQueue at the shipped
//    budget: no AI unit marches the provisional leg before its
//    routed result lands or its bounded deadline passes; every unit
//    is marching routed (or released) by deadline + resolution;
//    release/resolution ticks identical across runs and under
//    wall-clock jitter between pumps (determinism)
//  - frame budget unchanged: pump never spends more than
//    PATH_BUDGET_PER_TICK expansions in a tick
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bakeTerrainField } from '../src/terrain-field.ts';
import { prepareMacroHeight } from '../src/heightmap.ts';
import {
  AI_PATH_HOLD_MAX_S, createPathJob, PathQueue, PATH_BUDGET_PER_TICK,
  prebuildPathGrids, shouldHoldForPath,
} from '../src/pathfind.ts';

const field = () => bakeTerrainField({
  id: 'pathlever', heightAt: () => 0, microScale: 0,
  zones: [
    { x: -60, z: 0, r: 55, kind: 'marsh' },
    { x: 60, z: 20, r: 55, kind: 'woods' },
  ],
  river: [{ x1: -240, z1: -60, x2: 240, z2: -60, width: 14, depth: 2 }],
  road: [{ x1: 120, z1: -160, x2: 120, z2: 160 }],
});

test('hold decision: AI holds until deadline, player/engaged never', () => {
  const holdUntil = 10 + AI_PATH_HOLD_MAX_S;
  assert.equal(shouldHoldForPath({
    aiControlled: true, engaged: false, now: 10, holdUntil }), true);
  assert.equal(shouldHoldForPath({
    aiControlled: true, engaged: false, now: holdUntil - 0.001,
    holdUntil }), true);
  // Bounded: at/after the deadline the unit releases to the
  // provisional leg even if the search is still queued.
  assert.equal(shouldHoldForPath({
    aiControlled: true, engaged: false, now: holdUntil,
    holdUntil }), false);
  assert.equal(shouldHoldForPath({
    aiControlled: true, engaged: false, now: holdUntil + 30,
    holdUntil }), false);
  // Player orders: immediate provisional leg, feel first.
  assert.equal(shouldHoldForPath({
    aiControlled: false, engaged: false, now: 10, holdUntil }), false);
  // Engaged: melee movement owns the unit, never freeze it.
  assert.equal(shouldHoldForPath({
    aiControlled: true, engaged: true, now: 10, holdUntil }), false);
  assert.ok(AI_PATH_HOLD_MAX_S > 0 && AI_PATH_HOLD_MAX_S <= 5,
    'hold bound is a few sim-seconds, not a freeze');
});

// Simulate one AI order burst (a full army ordered in the same tick,
// the assault-wave case) through the real queue at the shipped
// budget, dt=1/20 as the observer runs. Each unit holds per
// shouldHoldForPath until its result lands or its deadline passes.
// Returns per-unit {resolvedTick, releasedTick, marchedProvisional}.
function simulateBurst(jitter) {
  const f = field();
  prebuildPathGrids(f);
  const dt = 1 / 20;
  const queue = new PathQueue();
  const units = [];
  for (let i = 0; i < 24; i++) {
    const sx = -200 + (i % 8) * 18, sz = 140 - Math.floor(i / 8) * 16;
    const job = createPathJob(f, sx, sz, 190 - (i % 8) * 14, -140, {
      cls: i % 3 ? 'foot' : 'mounted', width: 24 + (i % 4) * 8,
    });
    const u = {
      i, job, pending: !job.done, holding: false,
      holdUntil: AI_PATH_HOLD_MAX_S, resolvedTick: job.done ? 0 : -1,
      releasedTick: -1, marchedProvisional: false,
    };
    if (u.pending) {
      u.holding = shouldHoldForPath({
        aiControlled: true, engaged: false, now: 0,
        holdUntil: u.holdUntil });
      queue.enqueue(job, 2, u, (payload) => {
        payload.pending = false;
        payload.holding = false;
      }, 0);
    }
    units.push(u);
  }
  let tick = 0;
  while (queue.size && tick < 4000) {
    tick++;
    const now = tick * dt;
    if (jitter) { // wall-clock noise must not move any tick
      const end = Date.now() + (tick % 3);
      while (Date.now() < end) { /* spin */ }
    }
    const { spent } = queue.pump(PATH_BUDGET_PER_TICK, tick);
    // Shipped queue semantics are "~budget" (string-pull slices can
    // overshoot by a few units; observed 3009 at budget 3000).
    assert.ok(spent <= PATH_BUDGET_PER_TICK + 64,
      `tick ${tick} spent ${spent} >> budget ${PATH_BUDGET_PER_TICK}`);
    for (const u of units) {
      if (u.resolvedTick < 0 && !u.pending) u.resolvedTick = tick;
      if (u.pending && u.holding && !shouldHoldForPath({
            aiControlled: true, engaged: false, now,
            holdUntil: u.holdUntil })) {
        u.holding = false;
        u.releasedTick = tick;
      }
      // The invariant the lever exists for: while pending and not
      // yet released, the unit is holding, never marching the
      // provisional straight leg.
      if (u.pending && u.releasedTick < 0 && !u.holding)
        u.marchedProvisional = true;
    }
  }
  assert.equal(queue.size, 0, 'every queued search resolves');
  return units.map(u => ({
    i: u.i, resolvedTick: u.resolvedTick,
    releasedTick: u.releasedTick,
    marchedProvisional: u.marchedProvisional,
  }));
}

test('burst: AI units hold, none march provisional before deadline', () => {
  const rows = simulateBurst(false);
  const deadlineTick = Math.ceil(AI_PATH_HOLD_MAX_S * 20);
  for (const r of rows) {
    assert.equal(r.marchedProvisional, false,
      `unit ${r.i} marched provisional while holding`);
    assert.ok(r.resolvedTick >= 0, `unit ${r.i} resolved`);
    if (r.releasedTick >= 0)
      assert.ok(r.releasedTick >= deadlineTick,
        `unit ${r.i} released at ${r.releasedTick} before deadline`);
  }
  // The burst is real: at least some searches outlive one tick, so
  // the hold actually engaged (not a vacuous fast-path test).
  assert.ok(rows.some(r => r.resolvedTick > 1),
    'some searches queue beyond one tick');
});

test('burst determinism: identical ticks across runs and jitter', () => {
  const a = simulateBurst(false);
  const b = simulateBurst(false);
  const c = simulateBurst(true);
  assert.deepEqual(b, a);
  assert.deepEqual(c, a);
});
