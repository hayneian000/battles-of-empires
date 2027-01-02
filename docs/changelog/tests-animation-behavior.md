## agent/tests-animation-behavior - steering mirror deleted (#43 step 6 piece 4)

- Last piece of #43 step 6. `tests/move-anim-harness.mjs` shrinks
  605 -> 156 lines: the copied steering (`stepUnit`, `runSim`,
  `applySeparation`), the `STEER` constants parsed from
  movement.ts, `assertSteeringContracts`, and the feature/disorder
  extraction only the mirror used are deleted. What remains is not
  copied steering: real extracted code (pure collision core from
  movement.ts; formationSlots/slotWorld/assignPhaseGroups/poseFor
  from units.ts), the `makeUnit`/`dressMen` fixtures, source-text
  exports, and real scenario/unit data. Still used by
  agincourt-readability, animation-units, formation-move,
  movement-units, reload-animation, select-markers, square-facing
  for those fixtures only.
- animation-units (moves unit -> app group): foot-sliding ground
  speeds are now the real legionary's peak `speedNow` in the charge
  lab (walk 1.56, run 3.01, rout 3.20 m/s; ratios walk 1.95, run
  1.01, rout 1.94 against the same ceilings - rout was previously
  priced at run speed, ratio 2.06, so the honest denominator
  improves it), and dead-frozen runs in the real game (10 dead men
  in a running legionary unit move exactly 0 over 15 s, unit
  reaches z=-43.6). The pose/frequency source contracts in that
  file are unchanged; they were never steering.
- movement-units: the steering-contracts test keeps only its
  baked-data assertions (schiltron formations, Agincourt mud,
  battle list). Every sign/wiring line the contracts pinned is
  covered by a behaviour test from pieces 1-3b or an existing
  suite (mapping in the PR); the `STEER` range checks are covered
  by measured speeds/turn/settle bounds. Listed for Ian in the
  PR: the exact 10 Hz separation cadence and the pressure-drag
  wiring line have no isolated behaviour check - only the passage
  overlap bound, collision pure-core pressure tests, and perf
  ceilings stand behind them now.
- Review fix: `scripts/qa-formation-move.mjs` deleted (it only drew
  the deleted mirror and crashed without it); formation-move gains
  a marching-wheel test (60 men, widths 10 vs 36, ordered 90 m to
  the side) so the marching turn's width wiring keeps a check.
- Tests/docs only, no src. Throwaway-break proof: foot run
  multiplier 1.95 -> 1.2 fails foot-sliding (ratio 1.64); making
  settled corpses drift in sim.ts fails dead-frozen. Both reverted.
