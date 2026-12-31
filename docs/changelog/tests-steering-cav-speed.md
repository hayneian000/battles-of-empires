## agent/tests-steering-behavior - #43 step 6 piece 1: cavalry speed measured in the real game

`tests/cav-speed.test.mjs` no longer runs the copied steering
mirror in `tests/move-anim-harness.mjs`. Each arena run is the real
charge lab in headless Chrome (app group now, was unit): one
regiment dressed facing north, ordered 140 m north parallel to a
silent defender, sampled every 0.25 s. Old 7 tests become 10, one
rule each: heavy gallop, hussar/knight gallop, gallop vs foot run,
canter = def.speed + column cap, fatigue price, slowest/fastest
mounted extremes measured (other defs sit between them in
def.speed), fastest foot vs slowest canter, charge impact, gaits/
turn radius, canister window. Pure gait/impact checks import
`src/ballistics.ts` and unit data directly.

Measured real peaks: heavy 10.61, hussar 12.08, knight 10.39,
foot run 3.01, canter 5.02, slowest mounted (romanCavalry) 9.75,
fastest (frHussar) 12.28, fastest foot (snScout) 4.19.
Divergence found: hussar column gallop peaks at 9.67 in the real
game, not the mirror's 12.55, so the 12.6 column cap is not binding
in this setup; the cap assertion is kept and listed for Ian rather
than quietly dropped. Throwaway-break proof: gallop multiplier
2.12 -> 1.62 fails 5 tests (heavy, hussar/knight, ratio, extremes,
canister); mounted run fatigue 1.35 -> 0.2 fails the fatigue test.
Tests/docs only, no `src/` change. Step 6 plan (pieces 2-4:
formation-move, movement-units, animation + deleting the mirror)
is on Issue #43.
