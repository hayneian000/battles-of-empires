# T1 fixed timestep

Live play split `frameDt*speedMul` into variable substeps capped at
1/30 (1/60 at 60fps/1x, 0.025 at 60fps/3x) while `simulate()` stepped
a fixed 1/20, so identical seed+orders diverged by frame rate, speed
and fast-forward. Now one accumulator (`src/contracts/timestep.ts`,
`FIXED_DT = 1/20`) drives the live loop, `simulate()` /
`simulateSampled()` / `chargeLabStep()` (hence every QA script), via
`stepFixed()` in `src/sim.ts`; `stepSim()` takes no dt and the
post-winner dt shrink is gone (batches stop at the winning tick,
matching `simulate()`).

- Pause discards wall time, keeps the sub-tick remainder: resume has
  no burst and continues the same tick sequence. Speed changes only
  scale credited time. Hidden-tab/long frames credit at most 0.1s
  real time (times speed); a 20-tick/frame spiral guard drops excess.
- Rendering interpolates prev-tick -> curr at the accumulator alpha
  (men, particles, unit base ring, banner/gun/physics meshes),
  read-only w.r.t. sim state; teleports snap. Paused/results/
  deployment/simulate render curr exactly.
- Behavior test `tests/timestep.test.mjs`: old clock diverges across
  30/60/120fps and 1x/3x; new clock is bit-identical across all of
  them plus `simulate()`, pause, speed switch and jittered frames.
