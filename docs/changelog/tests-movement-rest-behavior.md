## agent/tests-movement-rest-behavior - remaining movement tests run in the real game (#43 step 6 piece 3b)

- Replaced the last nine movement-units tests that used the copied
  steering mirror in tests/move-anim-harness.mjs with real-game
  behavior tests (charge lab via tests/app-harness.mjs, sampled
  every fixed tick), one rule each: reverse move, casualty slot
  reassignment, passage of lines, facing vs velocity split into
  walk/run/rout/charge across the 12 era defs, drawn-men facing
  (was a render source-text pin), melee seek (pure core, unchanged),
  obstacle/unreachable destination, timestep invariance, determinism,
  braced idle 60s, square under cavalry attack. Tests/docs only,
  no src. No test in movement-units runs the copied steering any
  more; steering contracts / STEER parsing deletion is piece 4.
- Real-game findings the mirror hid: casualty reassignment crosses
  0% (real assignSlotsOptimal; the mirror's centre-out greedy
  crossed ~8% under a 14% ceiling - bound tightens to the 2%
  QA_PROCESS target); passage post-solve overlap 0.091m (old bound
  0.12m kept) but men interpenetrate up to 0.35m between solver
  calls (new any-tick ceiling 0.45m), both arrive in 46.4s;
  a unit ordered through a building halts against the face via
  stuck recovery (legionary centre z=-24.8, order halted 26.1s)
  instead of pressing forever.
- Timestep rule restated for the fixed-tick game: the same seed +
  order delivered 1 tick at a time, in one bulk stepFixed, or
  through the live accumulator at 30/60/120fps and 60fps/3x lands
  bit-for-bit identical (centre, facing, every man, settle tick),
  and a melee pair in contact is identical 1-tick vs bulk. The
  mirror's dt 1/30-vs-1/60-vs-1/120 outcome band is gone because
  the game no longer has a variable dt.
- Braced idle: square/shieldwall/testudo measure exactly 0 over
  60s, but schiltron men mill around the ring idle in the real game
  (disp 5.5m, path 15m; pike disorder was stubbed in the mirror)
  while facing stays exact and footprint drift is 0.24m - ceilings
  at ~1.6x measured. Square under real cavalry attack: facing
  exactly 0 and centre drift 0.16m (no twist), but survivors move
  on the hedge as combat + ring reassignment spread them
  (disp95 2.94m, extent drift 2.80m as corners die) - ceilings at
  ~1.6x measured. Facing vs velocity measures 0.0deg worst across
  all 12 era defs in walk/run/rout/charge.
