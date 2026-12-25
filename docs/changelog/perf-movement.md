## agent/perf-movement - movement/separation perf, determinism preserved; FPS counter fixed

- Movement/separation hot paths optimized with bit-identical
  arithmetic: solver/overlap/contact snapshot-axis pruning (same
  pair visit order; prune bound is cap + snapshot |corr|, since corr
  can reverse within an iteration), corrMag cache instead of two
  budget sqrts per pair, weapon-reach cache, quickselect fold
  quantiles instead of per-tick sorts, pooled assignSlotsOptimal
  distance matrix instead of four hypots per swap pair, cached
  feature-kind lists / formation slots+width / per-man hash01 seeds /
  banner child refs, tree-neighbourhood memo, earthwork-presence
  skip, pooled seek/fold bodies, per-unit hoists in the men loop.
- FPS counter fixed: it accumulated the sim-capped frameDt (0.1s),
  so it could never read below 10 fps. frameTiming() in main.ts
  reports the real frame interval for fps (battle-start sentinel
  and negative-interval cases handled); sim dt unchanged.
- New additive __game.stateHash() golden probe (FNV-1a over raw
  float64 bits of battleTime, unit centre/facing/morale/speed/state
  and every man's alive/x/z/y) and scripts/bench-movement.mjs
  (fixed-seed Grunwald, menScale 1/2, 10 sim-second chunks, ms/step
  + per-system perf marks + hash per chunk).
- Tests: tests/perf-movement.test.mjs (6) - optimized solver,
  overlapStats, assignSlotsOptimal and foldFrameFor bit-identical
  to transcribed pre-optimization references on randomized inputs;
  frameTiming reads 4 fps at 250ms frames while sim dt stays capped.
  Build (tsc + vite) clean; check-imports/ownership clean. Relevant
  suites serial: collision 11, square-facing 5, formation-move 12,
  overhang-fold 5 pass; animation-units/engine-core/idle-circles/
  melee-mode/agincourt-cavalry passed in the combined run.
  movement-units: steering/slotWorld/idle + timestep/determinism
  batches pass, obstacle log clean for legionary+knight, but the
  full file was repeatedly OOM-killed under parallel-lane memory
  pressure (load 40-84, no assertion failures observed) - rerun at
  integrator gate. Source-contract regexes updated in
  square-facing/animation-units/move-anim-harness for the perf
  refactor (perimeter-gated soldierFacing, cached width, index men
  loop, pooled scratch in harness extraction).
- Golden hashes (Grunwald seed 424242, scale 1, 1481 men): baseline
  (perf-base worktree, stateHash+bench only) vs this branch match
  at t=0 041315bc, 10s f4f92e5e, 20s 9a009b9c (contact, 15 engaged
  units). This branch also recorded 30s 1acd69a8, 40s 8f031e8a and
  (pre-prune-bound-fix build) through 82s 8f3e3c76, winner a.
- Budget (<10ms/step at ~3000 men, mid laptop) NOT verified on
  device: the shared VM was at load 40-80 from parallel lanes
  during benching (ms/step readings 50-1778, unchanged systems
  swinging 10-30x between runs), so absolute and relative wall
  numbers from bench-movement here are contention, not signal.
  Integrator/Ian: rerun `node scripts/bench-movement.mjs` on a
  quiet machine for the scale-2 golden + budget read; device frame
  time remains Ian's iPhone/MacBook gate.
