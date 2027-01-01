## agent/tests-pathfinding-suite-2 - pathfinding walking suite, second group (#74)

- New `tests/pathfinding-suite-2.test.mjs` (39 tests, app group),
  same tiny-map lab and rules as the first group
  (`tests/pathfinding-suite.test.mjs`, 15 tests): one real
  `orderMove` at run speed, fixed seed 74, sampled every tick;
  arrives or is told at once it cannot (routed result lands within
  20 ticks = 1s, unreachable says why and stops at the offered
  nearest ground); planned route never crosses a standing solid; no
  soldier ever inside a standing solid; centre never still > 5s;
  walked <= 1.3x best geometric route (straight through passable
  ground, via the ford/bridge, or visibility graph round the
  solids); no men lost; 10s after arriving every man <= 1m from his
  slot. No `src/` change at all this time - the lab hook already
  accepted zones/river/friendly - and `src/pathfind.ts` /
  `src/movement.ts` untouched.
- Also the #106 reviewer gap in the first suite: the closed-area
  "told at once" is now timed (result must land within 20 ticks;
  measured 12). The same limit is asserted in every second-group
  test (measured 1-2 ticks, 13 for ordered-inside-a-solid).
- Passing second group, each for line/column/cavalry/guns where it
  makes sense: fence, hedge (through, plus cavalry using a 24m gap
  with centre never in the bank) and stakes crossings, all slowed
  (centre mean speed inside the feature well under open pace);
  woods (foot through, cavalry/guns bend round the edge, 1.15x
  best); river ford (line/column detour to it, guns straight over,
  no man in deep water) and bridge (line/column detour, cavalry
  straight over, both column through the 14m deck); gate closed
  (line goes round an 80m wall, gate untouched at full HP) and
  gate open/smashed (line/cavalry column through, column straight
  through); wall breached while walking (centre segment destroyed
  3s into the march, line and column still arrive respecting the
  standing segments); starting touching (line/cavalry 7.5m from a
  wall face round the end, line flank on a building face marches
  past); ordered inside (building/wall told at once and stop
  outside, woods arrives and forms up inside); friendly regiment
  in the way (all four bend round, centres never closer than
  4.7-16.8m, friend shoved <= 0.7m).
- Runs: both suites together 54/54 in 52.6s on this loaded VM
  (under the 60s limit in #74); second suite shuffled order and
  repeated, 39/39 each with identical numbers; one test alone
  passes; `tsc --noEmit` clean. Throwaway breaks prove the tests
  notice: hedge crossing speed set to 1 fails exactly the 4 hedge
  tests; collision BLOCKING set emptied fails 4 (gate closed,
  breach, touching line/cavalry).
- Known failures, measured Jan 1 2027, NOT in the suite and rules
  not loosened for them (add as passing tests with their fixes).
  The first group's known failures also still stand.
  - Closed gate in a long wall (200m of wall, 16m gate): the plan
    routes straight through the gate ("will column" for line, plain
    ok for column) but the gate is solid to walk into, so the
    regiment halts at the gate face (line ends (3, 5.2), column
    (2.1, 5.2), both ~50m short, order ends idle), loses 11 of 64
    men, and the gate drops 520 -> 405 HP (line) / 366 HP (column)
    - it assaults a gate it was only ordered to march through.
    Column against a short 60m wall does the same (53/64 men).
    Line/cavalry/guns against the short wall do go round, but men
    pass through the wall doing it: 7 ticks 2.45m deep (line),
    4 ticks 1.95m (cavalry), 193 ticks 2.39m (guns). Only the
    80m-wall line case above is clean.
  - Open gate, guns: through the smashed 16m gate, men inside the
    flanking walls on 120 ticks, max 12 men, 2.17m deep.
  - A breach is never used. Centre segment of a 40m wall destroyed
    3s into the march: the regiment continues round the end
    (crosses at x=-32.5, walks 111.5m vs 90m straight). Ordered
    through an already-breached sealed wall (20m breach standing
    open): told unreachable (tick 12), stops at (0, 10.1) - the
    baked path grid still sees the destroyed segment. Breach in a
    200m wall while walking: walks 233.6m round the end, men
    inside the wall 6 ticks, 2.19m deep.
  - Deep river with no ford or bridge (spans the whole field):
    planned ok round the river's end off the field (route reaches
    (-236, 0)), walks 477.1m in the 240s probe cap and never
    arrives, instead of being told at once it cannot. Ordered to
    a spot inside deep water: status ok, centre stops on the bank
    at (0, 2.2), a man 9.42m from his slot 10s later, never told
    unreachable.
  - Men left behind at crossings (slot error 10s after arrival,
    limit 1m): ford offset cavalry 43.5m, guns 45.1m; ford
    straight cavalry 55.4m; bridge offset cavalry 50.8m, guns
    45.0m; wide 20m bridge straight guns 52.1m. Line/column at
    ford and bridge, cavalry straight over a bridge, and guns
    straight over a ford all pass and are in the suite.
  - Starting touching, tighter cases: column starting 3.5m from a
    wall face never crosses (ends (20, 4.7), still 14.6s, men
    inside the wall 331 ticks 1.2m deep, slot error 8.5m); line
    ordered along a wall face from 3.5m out, slot error 28.6m;
    line starting 4m from a building face and ordered round it,
    men inside 18 ticks, 7.72m deep; cavalry 5.5m from a wall
    face, men inside 3 ticks, 2.41m deep (7.5m passes, in suite);
    guns 7.5m from a wall face, men inside 155 ticks, 1.43m deep.
  - Friendly regiment: centres bend round (in suite), but
    individual men pass through each other - closest man-to-man
    0.33m (line) and 0.20m (cavalry).
  - Ordered to a spot inside a hedge: arrives at the bank centre
    (0, 2.2) but a man is 1.15m from his slot 10s later.
- #74 stays open: the situations are now all covered by a passing
  test or a listed known failure above, and the known failures
  (both groups) are the remaining work.
