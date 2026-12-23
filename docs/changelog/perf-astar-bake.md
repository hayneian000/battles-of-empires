## agent/perf-astar-bake - time-sliced A* queue + bake cost cut

Headless VM numbers throughout; Ian's iPhone 17 / 16-inch MacBook
retest remains the device gate. No gameplay/balance changes: baked
grids and synchronous path results are bit-identical to main
(sha256 over all 18 grids x 14 scenarios; sha256 over status/points/
cost/expansions for 64 routes x 14 scenarios, incl. threat-stamp
variants). The only behaviour change is WHEN a routed path lands:
units march a provisional straight leg for the few sim ticks the
search needs instead of the order blocking on a synchronous search.

### A* queue (spec s5, was: synchronous, worst cross-map ~220ms)

- pathfind.ts: the clearance-ladder A* + string pull is now a
  resumable PathJob. createPathJob returns an immediate provisional
  straight leg (cost-tinted preview segment, flagged provisional);
  already/direct/clean-shortcut fast paths still complete at once.
  job.step(budgetUnits) advances by node expansions; chunking never
  changes the result (tests/perf-path-queue: slices 1/7/333/2000/
  Infinity all deep-equal findPath, incl. unreachable + narrowed).
- Determinism design: budget is PATH_BUDGET_PER_TICK = 3000
  expansions per SIM TICK, never wall-clock. Measured 1.1-1.7us/
  expansion warm on this VM, so one tick of path work is ~3.3-5.1ms
  VM CPU (spec s5 ~2ms/frame on device; VM slower per core than
  Ian's devices, unmeasured there). 2000/tick (~2.2-3.4ms) was
  tried first and flipped observer seed 1 Agincourt + Hastings vs
  balance2; 3000 restored both directions, 4000 also did - budget
  throughput is not free, provisional marching is real movement.
  Resolution tick is a deterministic function of sim state: queue
  selection is (priority, seq, tick) only, buffers are reinitialised
  on acquire, stamp snapshots are taken at order issue as before.
  Test: completion log hash identical across runs and under
  wall-clock jitter injected between pumps. Observer same-seed
  re-run identical (below).
- orders.ts: PathQueue pumped once per stepSim via the existing
  pendingOrders hook (no sim.ts tick-order change). One shared
  3000-expansion pool per tick: an order issued inside a tick may
  spend the pool's remainder immediately, so short searches land
  before the movement phase exactly as the synchronous search did;
  the rest queue. Player orders priority 0, AI orders/repaths/
  threat-stamp routes priority 2, aging promotes 1 level/120 ticks
  (no starvation under a player stream - stub test). Stale jobs
  cancelled on new order/attack/halt/routing/destroyed/escaped/
  wall (clearPath + completion guard); same-destination AI re-issue
  while pending keeps the job instead of restarting it. Blockage
  repath goes through the queue too. While paused the pool does not
  refill (battleTime frozen): queued routes resolve on unpause, so
  pause duration cannot change sim outcomes.
- Typical cross-map search 5-9k expansions resolves in 2-3 ticks;
  worst authored route (Agincourt unreachable ladder, 38.8k) in ~13
  ticks marching the provisional leg (scripts/qa-terrain-perf.mjs
  queueTicks column). 24 simultaneous synthetic cross-map orders
  (all narrowed ladders) resolve bounded, none lost, player first.
- Drag preview: steps its own job in 1500-unit slices per
  pointermove, provisional straight leg until routed; deliberately
  outside the sim budget pool so previewing cannot delay queued
  orders or change sim outcomes. Input re-queries while provisional.
  Holding the drag still keeps the provisional line until the next
  pointermove (honest gap, below).
- Grid construction: two-pass chamfer distance transform replaces
  the multi-source Dijkstra heap (exact for weights 1/sqrt(2), same
  recurrence, bit-identical distImp); bake-lattice direct sampling
  replaces per-node moveCostAt/heightAt. Cold grid build 8-60ms ->
  ~0.3-1ms, and battle load prebuilds foot/mounted/artillery grids
  (battle.ts) so no order pays it in a frame. Search scratch buffers
  pooled by grid size (cap 4 sets).
- threatCostAt axis-reject before hypot/exp (bit-identical sum):
  AI stamp sampling per A* node/segment sample is cheaper.

### Bake cost (was: 51-233ms min-of-3 wall, several over 150ms budget)

Interleaved before/after process-CPU min-of-11, gc between, same
process (wall clock on this shared VM is contention noise; loadavg
swung 0.5-4 during the lane). Before = main bake + macroHeight opts
object per cell; after = this branch. Grids bit-identical (above).

| battle | before CPU-min | after CPU-min |
|---|---:|---:|
| sarmizegetusa | 142ms | 60ms |
| posada | 67ms | 36ms |
| rovine | 115ms | 63ms |
| targoviste | 141ms | 34ms |
| vaslui | 124ms | 57ms |
| calugareni | 101ms | 59ms |
| plevna | 117ms | 49ms |
| hastings | 222ms | 50ms |
| bannockburn | 168ms | 52ms |
| crecy | 56ms | 39ms |
| grunwald | 71ms | 35ms |
| agincourt | 63ms | 52ms |
| siege | 43ms | 33ms |
| custom | 75ms | 35ms |

Worst bake 222 -> 63ms CPU; every battle now under the 150ms spec
budget on VM CPU with >2x headroom (device still unmeasured).
Cuts, all identical-output: prepareMacroHeight closure (no opts
alloc/profile lookup per cell; terrain.ts analyticGroundH caches it
per scenario), shapedHeight river-bbox + marsh-axis rejects
(~20% of bake was river distToSegment per cell), profileHeight
index loop, woods species/trig/cover precomputed per zone/feature
(not per cell), projSegment/featureLocal/polygon projection inlined
(no per-cell array allocs), pooled bake scratch (~2MB/bake; GC was
~8% of bake CPU), flat cost/wet tables + scalar base costs in the
final pass, noise-lattice column/row factors precomputed.
Grid memory unchanged: 3176KB (15 Float32 + 2 Uint8 grids).

### Observer smoke (seed 1, OBS_SHOTS=0, vs balance2)

balance2 seed 1: Agincourt England 450s, Hastings Norman 438s
(497->248, 709->419), Plevna Romanian 178s. Path-timing changes
shift chaos; winners/times at three budgets (no balance retune):

| budget | Agincourt s1 | Hastings s1 | Plevna s1 |
|---|---|---|---|
| 2000/tick | France 379s (614->478, 791->558) FLIP | Saxon 600s timer (497->265, 709->436), stall 130s, stuck 5 FLIP | Romanian 275s (797->378, 503->133) |
| 4000/tick | England 383s (614->471, 791->581) | Norman 563s (497->307, 709->465), stall 120s, stuck 4 | not run |
| 3000/tick (shipped) | England 176s (614->544, 791->599), stall 0, stuck 0 | Norman 320s (497->254, 709->426), stall 0, stuck 3 | Ottoman 774s (797->253, 503->151), stall 70s FLIP |

No budget is balance-neutral at seed level: 2000 flips Agincourt+
Hastings, 3000 flips Plevna, times shift everywhere (176 vs 450
Agincourt is a different battle shape, not rounding). 3000 shipped
as the frame-cost/provisional-duration compromise (~3.3-5.1ms VM
CPU/tick), not because its seed-1 row looks best. Determinism
re-runs: Agincourt s1 IDENTICAL at 2000 and at 3000
(winner/duration/men). Zero NaN/errors in all runs. Honest read:
larger-n observer owed to the balance lane before/after merge, and
budget is a balance-relevant knob now, not just perf.

### Gate

npm run gate:full green, 304/304 (297 + 7 perf-path-queue).
Perf ceilings in tests set from isolated measurements with ~10x
headroom and documented (warm cross-map min 9-44ms -> 450ms ceiling;
bake CPU-min <=63ms -> 900ms wall ceiling; tick slice 2.35ms ->
60ms ceiling). Expansions bounded asserted exactly (deterministic).

### Honest gaps

- Device numbers still owed: bake/order hitch and frame cost on
  iPhone 17 / MacBook 16 unmeasured; 3000 expansions/tick is sized
  from VM us/expansion, may be tunable after device retest.
- At speedMul >1 each sim substep gets its own 3000-expansion pool,
  so path CPU per rendered frame scales with sim speed (same as the
  rest of the sim; determinism requires per-tick budgeting).
- Preview held still mid-drag stays on the provisional straight leg
  until the next pointermove; unreachable-order marker is placed at
  the requested point, corrected only by the completion toast.
- Path timing shifts chaos at seed level (provisional-leg marching
  for a few ticks on long orders); balance not retuned here.
- Grid memory 3.2MB vs spec s5 ~1MB estimate unchanged.
- pathfind.ts grew 776 -> 1270 lines (job + queue + docs) and
  terrain-field.ts 1251 -> 1339, both over the 1000-line size-fail
  budget (report-only today, gate green); split candidates for the
  integrator if the budget goes strict.
