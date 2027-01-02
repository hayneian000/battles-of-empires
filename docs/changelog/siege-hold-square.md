## agent/siege-hold-square - siege win rule: hold the square (#31)

- New `holdSquare` objective: attacker wins after holding the square
  90s with clearly more formed, steady men in it (45+ and 1.6x);
  contested pauses, leaving/driven out drains, defender wins at the
  time limit (900s default, per battle via `objective.seconds`)
  whatever the numbers. Army collapse still ends it at once.
- Routing/wavering/still-forming regiments and a few men ahead of
  their regiment do not count.
- Objective text shows seconds left and phase; toasts on countdown
  start/pause/lost. Old `capture` rule unchanged (old siege and
  Plevna untouched).
- Fort scenario is not on staging yet (#30 in parallel): no battle
  uses `holdSquare` until the fort lands and switches over.
- Tests: `tests/hold-square.test.mjs` 8/8 (idle attacker loses,
  clean 90s hold, contested pause, drain, scattered men, wiring).
- Review fixes (#99): countdown pauses while a real attacking force
  is in the square without a clear lead (drains only when it leaves
  or is driven out - killing defenders can no longer hurt the
  attacker); map checker accepts `holdSquare` and requires its x/z;
  army-break thresholds mirror the old siege (17% attackers / 19%
  defenders still fighting). Tests now 11/11.
