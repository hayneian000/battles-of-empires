## agent/determinism-spike - cross-device determinism spike for lockstep multiplayer

Ian asked how hard local-WiFi multiplayer would be and approved
running the determinism spike first: lockstep (both devices run the
full sim, only orders cross the network) only works if two different
JS engines produce the identical battle from the same seed + orders.

`?spike=1` (default off, src/spike.ts) auto-runs one fixed battle:
custom 1700s line-of-battle, AI vs AI, scripted player-style orders
at fixed ticks (move through woods, attack, melee charge, halt),
seed 20261231, up to 12,000 ticks (10 sim-minutes). Every 100 ticks
it hashes quantized sim state two ways: fine (positions to 1mm) and
coarse (10cm), then shows combined fine/coarse finals big on screen
with a copyable checkpoint list. Open the same build on two devices
(e.g. iPhone Safari vs Mac Chrome) and compare.

Reading the result: fine matching = lockstep as-is. Fine diverging
but coarse holding a full battle = float differences that do not
amplify, usable with periodic resync. Coarse diverging = lockstep
needs deterministic math or host-authoritative snapshots.

`scripts/qa-determinism-spike.mjs` is the same-engine half: two fresh
headless-Chrome runs must produce identical checkpoint hashes. No
game behavior change; spike code only runs under ?spike=1.

Review fix (same-browser runs disagreed): `runSpike` set
`G.simming = true` before `startBattle`, which resets it to false, so
the live rAF loop added clock-paced ticks at every yield and two runs
in one browser produced different hashes. Now `G.simming` is re-set
straight after `startBattle`, and the run fails loudly if battle time
is ever not exactly ticks/20 (contamination guard, checked at every
checkpoint and at the end). `tests/determinism-spike.test.mjs` runs a
short 1,000-tick spike twice in fresh pages (900x700 and 390x800) via
the app harness so CI covers same-engine determinism without the
builder-machine folders `scripts/qa-determinism-spike.mjs` needs; the
script also fails fast on a contaminated run. `runSpike` takes an
optional maxTicks for the short test; the ?spike=1 page is unchanged
at 12,000 ticks.
