# Engine core audit (lane M, branch agent/engine-core, base 28270c6)

Scope: SoA/typed arrays, spatial grid, tick order, pooling/no-alloc,
LOD/instancing/draw calls, quality benchmark, Worker/WebGPU.
Rule for every adoption: determinism preserved exactly (same pair
visitation order, same RNG draw order, same arithmetic), no risky
rewrite. Anything that would change battle outcomes is defer/reject
with the reason, not silently shipped.

Benchmark: `scripts/bench-engine.mjs` (new). Fixed seed 424242,
AI-vs-AI, priority battles test (custom) / siege / agincourt /
plevna / calugareni, per-system perf marks, draw calls/tris from
`renderer.info`, state fingerprint (battleTime, casualties, men,
winner, per-unit men@x,z:state) that must match before/after.
Headless SwiftShader on a heavily contended VM (load 55-118 during
this lane): wall times are comparative at best, fingerprints and
draw calls are exact. Device frame time remains Ian's iPhone/MacBook
gate; nothing here claims device fps.

## Tick order (audited, unchanged)

`main.loop`: sim substeps capped at 1/30s (`ceil(simDt/(1/30))`),
then renderMen + box overlay + smoke update, HUD at ~3.3Hz, render.
Menu/briefing renders at ~1/6 frames. `stepSim` order: battleTime,
ambush reveal, Posada rocks, AI+morale (AI timer ~0.85-1.35s/unit,
morale 0.5s/unit), movement, separation at 10Hz (sepAcc), fire,
melee/charges, scheduled hits, gun queue, Rapier physics, dead/fling,
particles, campfires, markers, pending orders, siege, objectives.
Perf marks per phase already exist (`perfMs`, `__game.perf()`).
Verdict: order is sound and load-bearing (contact cache feeds melee
one tick later by design; path queue budget is expansions/tick, not
wall-clock). No tick-order change adopted. The only sim.ts edits are
retirement mechanics inside existing phases (below).

## Adopted

### 1. Typed-array spatial hash + SoA scratch (movement pure core)
Was: `solveSeparation` rebuilt `Map<number, CollisionBody[]>` + one
bucket array per occupied cell every iteration (6x per call, 10Hz),
plus again in `overlapStats`, plus a third grid in the
`applySeparation` contact scan; `filter()` live lists and a `Set`
for interpenetrating men on top. Hundreds of short-lived arrays per
separation call.
Now: grow-only typed-array scratch (`SpatialScratch`: open-addressing
cell table keys/heads/tails + per-item `next` links, Float64 xs/zs
SoA position snapshot, liveIdx/bad/badList). Items append at cell
tail, so within-cell order is insertion order; callers visit cells
in the same gx/gz order, so pair visitation is identical to the Map
grid. Proven: old vs new solver on identical 1800-man and dense
2400-man blob inputs - max position diff 0, overlap stats identical
(microbench, this lane); `tests/engine-core.test.mjs` pins pair-order
equivalence against a reference Map grid, determinism, and scratch
growth flatlining after warmup (grows stays constant across 12 more
full solves; builds keep counting).
Timing under VM contention is noisy (2400-body solve min-of-12:
old 17.8ms / new 16.1ms interleaved; 1600-body blob min 16.9ms in
the test). The certain win is allocation: zero grid/bucket/filter/Set
allocation per call after warmup, which is GC-pause removal on device.

### 2. Separation body/ref pooling + typed aggregates (movement)
Was: one CollisionBody + BodyRef object per alive man/horse per
10Hz call, per-unit aggregate Map + objects, centrePrev Map,
friendly-avoidance body objects per pair, gate-attacker filter.
Now: grow-only body/ref pools overwritten in the same order,
Float64 per-unit aggregates (contact/cx/cz/opp/men) and centrePrev,
scratch friendly bodies, contact-info and nearest-enemy records
mutated in place, per-unit invMass/radius computed once per unit
(was per man). Same values, same order.

### 3. Combat pooling + scratch (combat, sim retirement)
- Particles, scheduled hits, gun-queue entries: free lists in
  combat.ts; sim.ts retires by mark + order-preserving compaction
  (was reverse `splice`, O(n) shift per retire). Reverse processing
  order for due hits/guns is preserved, so RNG draws are identical.
- PhysBody objects + hitSet pooled; ball/pellet/bolt meshes pooled
  by kind (canister spawns 26 pellet meshes/shot); debris/rock/log
  unique geometries now disposed on retire (was a GPU leak).
  updatePhysics compacts once instead of splicing per retire;
  debris spawned mid-loop is kept, as with splice.
- fireVolley: shooters/targets/man-targets scratch (surplus targets
  marked dead, capacity kept), smoke Vector3 scratch (was 1 + 1 per
  shooter per volley, plus SmokeBank `dir.clone()` per shooter).
- Melee: contacts/nearest-contact Maps -> typed scratch indexed by
  unit; contact sample without filter arrays (same every-2nd-alive
  sample); `[[a,b],[b,a]]` pair loops without array allocs.
- applyCasualties: alive/pool/rest scratch, in-lane Uint8 flags,
  order-preserving copyWithin removal (was slice/Set/splice).
- traitMods cached per scenario+side in core.ts (was rebuilt object
  + trait walk per volley/melee pair/movement tick; no caller
  mutates the result - verified by grep).
- unitWidth cached by slots-array identity (formationSlots already
  caches the array; width was re-scanned per melee pair).
- Campfire flame node cached in sim.ts (was getObjectByName subtree
  walk per tick); settled corpses skipped in the dead/fling loop.
- SmokeBank: scratch dir/pos, DynamicDrawUsage on per-frame buffers.

### 4. Order-preview pooling (input)
Was: every pointermove during a formation drag destroyed and
recreated the preview group - footprint plane geometries/materials
per unit, an InstancedMesh sized to slot count, arrow, route line
buffers - with dispose calls. Now: one persistent group, pooled
footprint planes (unit plane scaled), grow-only dots instanced mesh
and route buffers, shared materials recoloured, Float64 slot scratch.
clearFormationPreview hides instead of disposing; battle start may
detach the group and update re-attaches. Colours/valid semantics
unchanged (route-unreachable still only affects state/label, as
before). computeFormationSlots still allocates slot objects per
move - see defer list.

### 5. Render scratch, LOD, frustum culling, partial uploads (render, units, scene)
- Per-frame scratch: enemies list, threat records, role counts,
  meleePoseFor opts, overlay selection. No per-unit-per-frame
  array/object allocation in renderMen's hot loop.
- New pure `src/engine-lod.ts` quality profile (unit-tested):
  high roleSplitDist 215 / litterDist 270 / particleDrawCap 9000 /
  pixelRatioCap 2; low 135 / 155 / 4200 / 1. Contact-rank role split
  (up to 5 extra instanced meshes per engaged unit) and shield
  litter are distance-LOD'd with 14m hysteresis. Render-only:
  per-man facing/pose are render-written and no sim system reads
  them back for foot units, so LOD cannot change outcomes.
  Particle draw is evenly strided to the cap on low (drawing the
  first N would drop the newest smoke).
- Frustum culling ON for per-unit instanced meshes (alive phase
  groups, dead, dead horse, role, litter) with a generous bounding
  sphere updated per frame from unit centre (alive radius =
  width/2+34, dead/litter width/2+72 - corpse trails and routing
  stragglers lag the centre; a tight sphere would vanish men at
  screen edges). Was `frustumCulled=false` everywhere: every unit
  drawn + shadow-drawn every frame regardless of camera.
- Partial buffer uploads via addUpdateRange where count < capacity
  (role meshes, foot markers, particle points). Alive/dead instance
  matrices are fully rewritten each frame, so full upload there is
  already minimal.
- Pixel ratio now reads the profile (low was hard 1; now
  min(1, devicePixelRatio), identical on retina, cheaper zoomed out).

### 6. Benchmark + probes
`scripts/bench-engine.mjs` (above) and additive
`__game.engineStats()` (solver/separation/combat pool occupancy).
`tests/engine-core.test.mjs`: spatial-order equivalence, solver
determinism, allocation flatline, min-of-9 perf ceiling (600ms
tripwire vs ~17ms measured min under contention - regression
detection, not a target), LOD profile/gate/stride/cull-radius.

## Already good (audited, kept)
- Instancing: per-unit phase-group InstancedMeshes (4) + dead +
  role meshes; trees/scrub/particles/smoke/trails single-draw
  pooled systems (trails ring pool 1024, smoke bank 1800 closed-form
  particles, one draw each). Order overlays pooled (20 lines).
- Pathfinding: time-sliced A* queue, 3000 expansions/tick budget,
  chunk-invariant (perf lane). Terrain bake + exposure cache at 2Hz.
- Quality gates already present: shadows high-only, terrain mesh
  196x150 high vs 148x114 low (58.8k vs 33.7k tris), trail cap
  44 high / 22 low per volley, coarse-pointer defaults to low.
- AI/morale timers, HUD throttle, menu render throttle.

## Deferred (feasible, not this lane)
- Full SoA soldier state (positions/velocities in typed arrays
  across movement/combat/render): the object graph is the contract
  every system shares (core.ts Soldier/Unit, WeakMap side state).
  Scratch SoA at the hot boundaries (adopted above) captures most
  of the allocation win without a contract rewrite. Revisit only
  with a profile showing object-field access, not allocation, as
  the bottleneck on device.
- aliveMen O(men) per call (49 call sites): invariant
  alive == initial - casualties holds in game code, but a cached
  count silently breaks if any future path flips `alive` without
  casualties. Gain is small next to separation/render; defer until
  a death-path audit makes the invariant contractual.
- computeFormationSlots slot-object allocation (preview drag +
  slot reassignment): slots are retained in slotsCache by callers,
  so pooling needs a cache-ownership change. Drag-only cost.
- Marker mesh pooling (hud addMarker): order-click frequency, not
  per-frame. Low value.
- Auto quality switching from a runtime benchmark: needs device
  frame data to set thresholds; a wrong auto-drop on Ian's phone
  is worse than the manual toggle + coarse-pointer default.
  bench-engine gives the numbers to calibrate later.
- Dead-instance matrix rewrite: dead men are rewritten (matrix +
  upload) every frame though frozen after deadT=1. Skipping needs
  per-mesh dirty tracking across death/fling/role transitions;
  visual-regression risk outweighs the upload saving at current
  men counts. Revisit with a corpse-count profile from Plevna.

## Rejected
- Worker offload of sim/collision: state is a mutable object graph
  shared with render/HUD/input plus Rapier WASM bodies; moving it
  means SoA rewrite + per-frame state transfer or SharedArrayBuffer
  (COOP/COEP on GitHub Pages is not available). Profile does not
  prove main-thread sim is the device bottleneck, and the fallback
  path would be a second sim implementation to keep deterministic.
  Reject until device profiling proves need.
- WebGPU renderer: three.webgpu exists in the bundle, but terrain/
  smoke/trail ShaderMaterials and the whole material set are WebGL
  GLSL; WebGPU means TSL rewrites plus a WebGL fallback to maintain,
  for draw-call counts that instancing already keeps modest.
  Reject; revisit only if three drops WebGL or a device profile
  shows GPU-bound frames at low quality.
- Reducing separation iterations / 10Hz rate or solver cell size:
  changes melee outcomes (observer flips are already timing-
  sensitive). Perf must come from allocation, not weaker physics.

## Before/after numbers

`scripts/bench-engine.mjs --seconds 45` (seed 424242, quality low,
AI-vs-AI observer, headless Chromium/SwiftShader, 380x260 viewport).
Before = unmodified 28270c6 dist; after = this lane. Wall times are
VM-contended (load average swung 1-37 from parallel lanes during both
runs) so treat them as comparative, not device numbers; Plevna wall
went up on Rapier physics time alone (51.7s -> 60.8s of its wall),
which this lane does not touch. Fingerprints, draw calls, triangles
and overlap are exact.

| battle | sim wall ms before -> after | separation ms | draw calls | triangles | fingerprint |
|---|---|---|---|---|---|
| test | 69801 -> 56412 | 23412 -> 14413 | 375 -> 375 | 5724416 -> 5724416 | identical |
| siege | 42198 -> 32787 | 13704 -> 9564 | 826 -> 816 | 4621986 -> 4547578 | identical |
| agincourt | 53869 -> 44074 | 21613 -> 17936 | 414 -> 386 | 7360390 -> 6406458 | identical |
| plevna | 81088 -> 92104 | 13190 -> 12558 | 577 -> 573 | 5925884 -> 5830574 | identical |
| calugareni | 59178 -> 42310 | 23289 -> 17036 | 384 -> 362 | 8389060 -> 7527406 | identical |
| total | 306134 -> 267687 (-13%) | 95208 -> 71507 (-25%) | | | 5/5 identical |

Fingerprint = battleTime, casualties, player/enemy men, winner, NaN
flag, and per-unit `men@x,z:state`; collision overlap stats also
identical in all five. Determinism preserved end to end, not just in
the solver microbench (old vs new solver: max position diff 0 on
1800-man formed and 2400-man dense inputs).

Draw-call/triangle drops at low quality come from frustum culling
per-unit instanced meshes plus role-split/litter distance LOD;
test battle is unchanged because nothing was off-screen or beyond
LOD distance at the snapshot camera. Separation time drops in every
battle (-5% Plevna to -38% test) from the typed-array spatial hash
and pooled bodies; allocation after warmup is flat (engineStats
after test battle: solver builds 2726 / grows 2, separation grid
builds 450 / grows 2, particle pool 92).

Bundle: index 1130.6 kB -> 1139.5 kB (+8.9 kB) for the LOD module,
pools and bench probe. Device frame time remains Ian's iPhone/
MacBook gate; SwiftShader render ms in the bench JSON is not a
device proxy and is not quoted here.
