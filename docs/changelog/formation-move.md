## agent/formation-move - formation narrowing, wheel/about-face, stuck recovery

Base 28270c6. No publish. Files: src/movement.ts, src/orders.ts,
src/pathfind.ts, tests/formation-move.test.mjs (new),
tests/move-anim-harness.mjs (mirror), scripts/qa-formation-move.mjs.

Audit findings fixed:
- Narrowing was a label only: pathfind flagged `narrowed` ("will
  column") but slots stayed full width, so flank men pressed into
  gate/wall faces while the centre threaded the gap. orders now
  records the lane half-width (pathfind WeakMap registry, no core
  contract field); movement folds slots into a column grid
  (`foldSlotsToWidth`, depth grows, slot identity kept) for the march
  and reforms on arrival/halt/new order. Braced square/schiltron and
  gun crews exempt (formation stays manual).
- Arrival snapped facing: `u.facing = u.destFacing` on arrival (and
  wall-path end) teleported a square's facing and every slot in one
  tick - the square twist. Now dressed by the idle turn at
  `formationTurnRate` (outer-file slot-speed cap ~11 m/s, floor
  0.35 rad/s, braced x0.55 of base); `turnFacingToward` never
  overshoots. Wide lines wheel slower, narrow units unchanged.
- Slot assignment was centre-out greedy: 2-9% of path pairs crossed
  on line/column/shieldwall/loose transitions. Now greedy seed +
  bounded pairwise-swap improvement on linear travel
  (`assignSlotsOptimal`): crossing ~0-0.5%, mean travel never worse,
  travel p95 down (e.g. line->shieldwall 8.5 -> 4.0m).
- Wheel/about-face dragged every slot rigidly around the centre.
  After a >~66deg facing swing while manoeuvring (not engaged), men
  re-take nearest slots in the new orientation (turn epoch; square
  re-dresses angularly onto its rotation-symmetric ring). About-face
  re-dress travel p95 3.4m, crossing 0%.
- Stuck detection measured displacement: circling/oscillating >1.5m
  reset the blockage clock forever, and recovery was two identical
  repaths then a silent stop. Now distance-to-waypoint improvement
  (`stuckRecovery`, engaged exempt and clock-resetting), escalating
  sidestep+narrow -> repath narrower/routed (never direct) -> repath
  minimum width -> halt, each explained by toast for player units.
  Bounded per order.

Evidence (tests/formation-move.test.mjs, 12 tests, seeded):
- Transitions crossing 0.0/0.0/0.0/0.5% (was 2.2/5.4/3.7/8.8%).
- Wheel 36m line 90deg: rate 0.62 rad/s, monotonic, settles 2.5s,
  slot err p95 0.28m. Square move + about-face order: max facing
  step 0.022 rad/tick (no snap), footprint 15.5x15.5m, err p95 0.27m.
- Narrow gap: 36m line folded half=5m threads 20m gap, max |x| in
  gap 4.9m, zero men inside wall rect, centre efficiency 0.976,
  reforms to full width after.
- Priority routes (real scenario features/zones/river/road, flat
  height bake): siege gate narrowed clearance 6 (folded half 6.1m),
  Calugareni narrowed clearance 6, Agincourt/Plevna/custom not
  narrowed; all status ok, efficiency 1.00-1.06, waypoints standable.
- Proof sheet: scripts/qa-formation-move.mjs wrote a top-down SVG
  (gap/wheel/about-face snapshots) to
  ~/workspace/empire-qa-artifacts/formation-move/proof.svg. Harness
  sim, not an in-game screenshot; in-game clip not attempted under
  parallel-lane VM load (load ~60-100, OOM kills in gate runs).
  Script deleted in #108: it only drew the copied steering mirror,
  which that PR removes.

Remaining gaps / integrator notes:
- Attack/melee orders have no stuck follower (clearPath on attack):
  a unit jammed en route to a target still pushes on pressure stall;
  that is partly intended melee behaviour, not audited here.
- Square/schiltron/artillery do not fold: a square ordered through a
  gate still jams (stuck escalation repaths/halts with explanation);
  forming column stays the player's call.
- unitWidth/friendly-avoidance and terrain-speed sampling still use
  full width while folded, so a folded column shoulders neighbours
  as if wide. Conservative, not incorrect-looking; revisit if lane
  traffic matters.
- Turn-rate cap slows wide-line/cavalry wheels vs 28270c6: observer
  timing/balance may shift; re-run observer matrix at integration
  (path-timing lane owns that read). No balance data changed.
- Halted dressing at double time (slot step x1.6 when not moving):
  wide line slot err p95 at settle+4s 0.79m -> 0.21m.
- Gate: gate:fast PASS 324/324 (38 suites, tsc + check-imports +
  ownership + run-tests) after two load-related false starts
  (perf bake timing, Vaslui idle ceiling from an unscoped dressing
  boost - fixed by scoping the boost to post-march seconds).
