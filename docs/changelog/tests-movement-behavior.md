## agent/tests-movement-behavior - movement idle + ordered-move tests run in the real game (#43 step 6 piece 3a)

- Replaced the four movement-units tests that used the copied steering
  mirror in tests/move-anim-harness.mjs for idle + ordered-move rules
  with real-game behavior tests (charge lab / real battles via
  tests/app-harness.mjs, sampled every fixed tick): idle isolated
  (7 def/formation cases), idle pair at dressed spacing, idle all 14
  battles ceilings, ordered-move settle/efficiency/speed caps
  (6 foot/mounted walk/run cases). Tests/docs only, no src.
- Real-game findings the mirror hid: schiltronSpearman in line mills
  in place idle (pike disorder was stubbed to 0 in the mirror; disp
  0.11m, centre/facing still exact), and several battles the mirror
  reported as exactly 0 idle jitter (rovine, calugareni, agincourt)
  jitter centimetres per tick in the real game (disp95 <= 1.37m).
  Idle-14 ceilings re-measured in the real game at ~1.6x measured;
  centre ceilings tighten to 1m everywhere and disp95 is now asserted.
- Remaining mirror tests in movement-units (reverse, casualty
  reassignment, passage, facing, obstacle, dt, determinism, braced)
  are piece 3b; steering contracts / STEER parsing deletion is piece 4.
- This suite moves from the unit group to the app group (it now
  imports app-harness), same as cav-speed in piece 1.
