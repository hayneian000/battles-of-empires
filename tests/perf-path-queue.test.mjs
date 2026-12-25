// Perf lane: time-sliced A* path queue (TERRAIN_PARITY_SPEC s5).
// Pins:
//  - chunk invariance: stepping a PathJob in any budget slices gives
//    the bit-identical result to synchronous findPath (expansion
//    order/arithmetic unchanged), incl. unreachable + narrowed
//  - provisional leg: immediate, flagged, straight to destination;
//    fast paths (already/direct/clean shortcut) complete at once
//  - queue: N simultaneous cross-map orders all resolve within a
//    bounded number of sim ticks at PATH_BUDGET_PER_TICK, none lost,
//    player priority beats earlier-queued AI, cancellation drops
//    stale jobs without spending budget or firing onDone
//  - determinism: completion ticks + results identical across runs
//    and under wall-clock jitter between pumps (budget is expansions
//    per sim tick, never wall-clock)
//  - perf ceilings from measured isolated numbers with headroom
//    (documented inline; device gate is Ian's iPhone/MacBook retest)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { bakeTerrainField } from '../src/terrain-field.ts';
import { prepareMacroHeight } from '../src/heightmap.ts';
import {
  createPathJob, findPath, PathQueue, PATH_BUDGET_PER_TICK,
  prebuildPathGrids,
} from '../src/pathfind.ts';

// Marsh + woods + deep river with one road: cross-map orders must
// search (no clean shortcut), wide lines narrow at the crossing.
const field = () => bakeTerrainField({
  id: 'perfq', heightAt: () => 0, microScale: 0,
  zones: [
    { x: -60, z: 0, r: 55, kind: 'marsh' },
    { x: 60, z: 20, r: 55, kind: 'woods' },
  ],
  river: [{ x1: -240, z1: -60, x2: 240, z2: -60, width: 14, depth: 2 }],
  road: [{ x1: 120, z1: -160, x2: 120, z2: 160 }],
});

const runJob = (job, slice) => {
  let steps = 0;
  while (!job.done && steps < 100000) { job.step(slice); steps++; }
  assert.ok(job.done, 'job completes');
  return job.result;
};
const slim = r => ({
  status: r.status, points: r.points, destination: r.destination,
  length: r.length, cost: r.cost, clearance: r.clearance,
  narrowed: r.narrowed, reason: r.reason, expansions: r.expansions,
});

test('chunk invariance: any budget slicing = synchronous findPath', () => {
  const f = field();
  prebuildPathGrids(f);
  const routes = [
    // [sx, sz, tx, tz, opts] - routed, narrowed, unreachable, stamped
    [-200, 140, 200, -140, { cls: 'mounted', width: 28 }],
    [-200, -140, 200, 140, { cls: 'foot', width: 40 }],
    [0, 120, 0, -120, { cls: 'foot', width: 48 }],
    [-110, 0, 110, 0, { cls: 'foot', width: 12,
      extraCostAt: (x, z) => (Math.hypot(x, z) < 30 ? 3 : 1) }],
    [0, 0, 0, -60, { cls: 'foot', width: 20 }], // into deep river
  ];
  for (const [sx, sz, tx, tz, opts] of routes) {
    const sync = slim(findPath(f, sx, sz, tx, tz, opts));
    for (const slice of [1, 7, 333, PATH_BUDGET_PER_TICK, Infinity]) {
      const job = createPathJob(f, sx, sz, tx, tz, opts);
      assert.deepEqual(slim(runJob(job, slice)), sync,
        `slice ${slice} route ${sx},${sz}->${tx},${tz} identical`);
    }
    console.log(`[perfq chunk] ${sx},${sz}->${tx},${tz} status=${sync.status} exp=${sync.expansions} narrowed=${sync.narrowed}`);
  }
});

test('provisional leg immediate; fast paths complete synchronously', () => {
  const f = field();
  const job = createPathJob(f, -200, 140, 200, -140,
    { cls: 'mounted', width: 28 });
  assert.equal(job.done, false, 'cross-map search is queued work');
  assert.equal(job.provisional.provisional, true);
  assert.deepEqual(job.provisional.points, [{ x: 200, z: -140 }],
    'provisional is the straight leg to the destination');
  assert.deepEqual(job.provisional.destination, { x: 200, z: -140 });
  assert.ok(job.provisional.segments.length === 1
    && job.provisional.segments[0].color !== undefined,
    'provisional preview segment is cost-tinted like today');
  assert.match(job.provisional.tooltip, /routing/);
  runJob(job, PATH_BUDGET_PER_TICK);
  assert.equal(job.result.provisional, undefined, 'routed result not flagged');
  assert.ok(job.result.points.length >= 2, 'routed around marsh/river');

  const direct = createPathJob(f, -110, 0, 110, 0,
    { cls: 'foot', width: 20, direct: true });
  assert.equal(direct.done, true, 'direct modifier never queues');
  const open = bakeTerrainField({ id: 'perfq-open', heightAt: () => 0, microScale: 0 });
  const clean = createPathJob(open, -100, 50, 100, -50, { cls: 'foot', width: 20 });
  assert.equal(clean.done, true, 'clean straight shortcut never queues');
  assert.equal(clean.result.expansions, 0);
  const here = createPathJob(open, 10, 10, 11, 11, { cls: 'foot', width: 20 });
  assert.equal(here.done, true);
  assert.equal(here.result.status, 'already');
});

test('queue: 24 simultaneous cross-map orders resolve bounded, none lost, player first', () => {
  const f = field();
  prebuildPathGrids(f);
  const queue = new PathQueue();
  const done = [];
  const orders = [];
  // 20 AI orders queued first, then 4 player orders: priority must
  // still land the player routes first.
  for (let i = 0; i < 24; i++) {
    const player = i >= 20;
    const sx = -200 + (i % 6) * 16, sz = 140 - Math.floor(i / 6) * 14;
    const tx = 200 - (i % 6) * 16, tz = -140 + Math.floor(i / 6) * 14;
    const opts = { cls: i % 2 ? 'mounted' : 'foot', width: i % 2 ? 24 : 40 };
    orders.push({ sx, sz, tx, tz, opts, player });
    const job = createPathJob(f, sx, sz, tx, tz, opts);
    assert.equal(job.done, false, `order ${i} needs the queue`);
    assert.equal(job.provisional.provisional, true);
    queue.enqueue(job, player ? 0 : 2, i,
      (payload, result) => done.push({ payload, result, tick }), 0);
  }
  let tick = 0, spentTotal = 0;
  while (queue.size && tick < 1000) {
    tick++;
    const { spent } = queue.pump(PATH_BUDGET_PER_TICK, tick);
    assert.ok(spent <= PATH_BUDGET_PER_TICK + 10,
      `tick ${tick} spent ${spent} over budget (pull-probe slack only)`);
    spentTotal += spent;
  }
  assert.equal(done.length, 24, 'no order lost');
  const totalExp = done.reduce((a, d) => a + d.result.expansions, 0);
  const bound = Math.ceil(spentTotal / PATH_BUDGET_PER_TICK) + 1;
  assert.ok(tick <= bound, `resolved in ${tick} ticks (bound ${bound})`);
  // Every queued result equals the synchronous search for that order.
  for (const d of done) {
    const o = orders[d.payload];
    assert.deepEqual(slim(d.result),
      slim(findPath(f, o.sx, o.sz, o.tx, o.tz, o.opts)),
      `order ${d.payload} queued result = sync result`);
  }
  const playerTicks = done.filter(d => orders[d.payload].player).map(d => d.tick);
  const aiTicks = done.filter(d => !orders[d.payload].player).map(d => d.tick);
  assert.ok(Math.max(...playerTicks) <= Math.min(...aiTicks),
    `player orders land first (player ticks ${playerTicks}, first AI ${Math.min(...aiTicks)})`);
  console.log(`[perfq queue] 24 orders, totalExp=${totalExp}, ticks=${tick} at ${PATH_BUDGET_PER_TICK}/tick, player done by tick ${Math.max(...playerTicks)}`);
});

test('queue determinism: identical completion under wall-clock jitter', () => {
  const run = (jitter) => {
    const f = field();
    prebuildPathGrids(f);
    const queue = new PathQueue();
    const log = [];
    let tick = 0;
    for (let i = 0; i < 12; i++) {
      const job = createPathJob(f, -200 + i * 20, 140, 200 - i * 20, -140,
        { cls: i % 2 ? 'mounted' : 'foot', width: 32,
          extraCostAt: (x, z) => 1 + 0.5 * Math.exp(-((x - 20) ** 2 + (z + 30) ** 2) / 3600) });
      queue.enqueue(job, i % 3 === 0 ? 0 : 2, i,
        (payload, result) => log.push([tick, payload, slim(result)]), 0);
    }
    while (queue.size && tick < 1000) {
      tick++;
      if (jitter) { // burn wall-clock; must not change sim-time outcome
        const end = performance.now() + (tick % 3);
        while (performance.now() < end) { /* spin */ }
      }
      queue.pump(PATH_BUDGET_PER_TICK, tick);
    }
    return createHash('sha256').update(JSON.stringify(log)).digest('hex');
  };
  const a = run(false), b = run(false), c = run(true);
  console.log(`[perfq determinism] hash=${a.slice(0, 16)}`);
  assert.equal(a, b, 'same queue twice = identical completion log');
  assert.equal(a, c, 'wall-clock jitter between pumps changes nothing');
});

test('queue mechanics: cancellation, aging cannot starve (stub jobs)', () => {
  const stub = (units) => ({
    done: false, cancelled: false, expansions: 0,
    provisional: null, result: { status: 'ok' },
    step(budget) {
      const used = Math.min(budget, units);
      units -= used; this.expansions += used;
      if (units <= 0) this.done = true;
      return used;
    },
    cancel() { this.cancelled = true; },
  });
  // Cancellation: dropped job never completes, spends no budget.
  const q1 = new PathQueue();
  const fired = [];
  q1.enqueue(stub(5000), 2, 'stale', p => fired.push(p), 0);
  q1.enqueue(stub(100), 2, 'live', p => fired.push(p), 0);
  assert.equal(q1.cancelWhere(e => e.payload === 'stale'), 1);
  const { spent } = q1.pump(PATH_BUDGET_PER_TICK, 1);
  assert.deepEqual(fired, ['live']);
  assert.equal(spent, 100, 'cancelled job spent no budget');

  // Aging: an AI job under a stream of player jobs (each consuming
  // the whole tick budget) still completes once promoted.
  const q2 = new PathQueue();
  let aiDoneTick = -1;
  q2.enqueue(stub(100), 2, 'ai', () => { aiDoneTick = tick; }, 0);
  let tick = 0;
  while (aiDoneTick < 0 && tick < 1000) {
    tick++;
    q2.enqueue(stub(PATH_BUDGET_PER_TICK), 0, `player${tick}`, () => {}, tick);
    q2.pump(PATH_BUDGET_PER_TICK, tick);
  }
  assert.ok(aiDoneTick > 0 && aiDoneTick <= 260,
    `AI job aged through player stream by tick ${aiDoneTick}`);
  console.log(`[perfq aging] AI job completed tick ${aiDoneTick} under player stream`);
});

test('prebuild grids: first order pays no grid construction', () => {
  const f = field();
  assert.equal(prebuildPathGrids(f), 3, 'foot/mounted/artillery built');
  assert.equal(prebuildPathGrids(f), 0, 'second prebuild is a no-op');
});

test('perf ceilings: measured isolated numbers, headroom documented', () => {
  // Isolated measurements (headless VM, min-of-many, Dec 23 2026):
  // worst warm cross-map findPath 44ms (Agincourt unreachable ladder,
  // 38.8k expansions); typical cross-map 7-11ms (5-9k expansions);
  // bake CPU-min per battle 33-63ms after the perf lane (before:
  // 43-222ms). Ceilings below are regression tripwires with ~10x
  // headroom for shared-VM load (a 208ms-vs-1200ms ceiling flaked
  // once under load pre-lane); the device budget (bake <150ms,
  // ~2ms/frame queue) is gated on Ian's iPhone 17 / MacBook retest,
  // not asserted here.
  // BOE-067 / Ian Dec 25: wall-clock ceilings flaked under parallel
  // suite load. This suite now runs alone (scripts/run-tests.mjs)
  // and every timing below is the MEDIAN of several runs. Ceilings
  // unchanged - not raised.
  const median = a => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
  const bakeSamples = [];
  let f;
  for (let i = 0; i < 5; i++) {
    f = bakeTerrainField({
      id: 'hastings',
      heightAt: prepareMacroHeight({ id: 'hastings', kind: 'fields' }),
    });
    bakeSamples.push(f.bakeMs);
  }
  const bakeMs = median(bakeSamples);
  prebuildPathGrids(f);
  const crossSamples = [];
  let expansions = 0;
  for (let i = 0; i < 7; i++) {
    const t0 = performance.now();
    const r = findPath(f, -200, -140, 200, 140, { cls: 'foot', width: 40 });
    crossSamples.push(performance.now() - t0);
    expansions = r.expansions;
  }
  const bestMs = median(crossSamples);
  console.log(`[perfq ceiling] hastings cross-map warm median=${bestMs.toFixed(1)}ms exp=${expansions}; bake median=${bakeMs.toFixed(0)}ms (headless VM, suite run alone)`);
  assert.ok(expansions < 40000, 'expansions bounded');
  assert.ok(bestMs < 450, `warm cross-map median ${bestMs.toFixed(1)}ms regression ceiling`);
  assert.ok(bakeMs < 900, `bake median ${bakeMs.toFixed(0)}ms regression ceiling`);
  // Queue tick cost: median budget slice of the worst search.
  const sliceSamples = [];
  let used = 0;
  for (let i = 0; i < 7; i++) {
    const job = createPathJob(f, -200, -140, 200, 140, { cls: 'foot', width: 40 });
    const t0 = performance.now();
    used = job.step(PATH_BUDGET_PER_TICK);
    sliceSamples.push(performance.now() - t0);
  }
  const sliceMs = median(sliceSamples);
  console.log(`[perfq ceiling] tick slice median=${sliceMs.toFixed(2)}ms for ${used} units (budget ${PATH_BUDGET_PER_TICK})`);
  assert.ok(used <= PATH_BUDGET_PER_TICK + 10, 'slice respects budget');
  assert.ok(sliceMs < 60, `tick slice median ${sliceMs.toFixed(1)}ms regression ceiling`);
});
