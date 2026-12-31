## agent/tests-replay-orders-split - separate replay order tests (#43 step 3)

- `tests/replay-orders.test.mjs`: each order kind (move, attack,
  formation, shot) now records its own 11s setup from deployment and
  proves removing that one order diverges, instead of all four sharing
  one 90s battle where a morale change broke the shot test (#41).
- Shot setup uses Plevna, whose field guns start inside canister range
  of the garrisons, so the canister order decides a shot in the first
  checkpoint.
- One whole-battle test kept: all five orders land, both armies fight,
  true replay identical (31s). Nudge (1m / one tick), refused-orders
  and example-replay tests unchanged in coverage.
- Tests only; no game code changed.
