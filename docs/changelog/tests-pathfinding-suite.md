## agent/tests-pathfinding-suite - pathfinding walking suite, first group (#74)

- New `tests/pathfinding-suite.test.mjs` (15 tests, app group) plus a
  small `startPathLab` hook in `src/debug.ts`: one regiment on
  billiard-flat open ground plus only the authored obstacle(s), dummy
  enemy parked in the far corner, AI timers parked, nobody fires.
  `src/pathfind.ts` and `src/movement.ts` untouched; no existing test
  edited. Each test gives one real `orderMove` and walks it at the
  fixed tick (run speed, seed 74), sampling every tick.
- Every walking test asserts the #74 rules: arrives or is told at
  once it cannot (unreachable + reason, stops at the offered nearest
  reachable ground); planned route never crosses a solid; no soldier
  ever inside a solid; centre never still > 5s; walked <= 1.3x the
  best geometric route (visibility graph round the solid rects,
  corners inflated 1.5m, computed in the test); 10s after arriving
  every man <= 1m from his slot. A failure prints an ASCII map, the
  planned route, where the unit stopped and why.
- Passing first group: open-ground control; wall head-on (40m),
  off-centre (60m), ordered to the foot; round a 24x16 building;
  between buildings wide (34m gap) and too narrow (8m gap, goes
  round, 1.26x best); L-corner; dead-end pocket trap (goes round,
  1.14x); closed area (told "No route - Wall blocks the way", stops
  outside); gap wider than the line (30m, straight) and narrower
  (16m, columns through, flagged narrowed); column through an 8m
  gap; cavalry round a building; guns through a 40m gap. Line
  infantry is 25.5m wide in line, cavalry 28.9m, guns 29.9m, column
  4.3m (measured in-game).
- Known failures, measured Dec 31 2026, NOT in the suite and rules
  not loosened for them (add as passing tests with their fixes):
  - 8m gap in long walls, line infantry: plan says "lane narrower
    than formation - will column" but the route marches round the
    wall end: walked 205.8m vs 90m best = 2.29x; men inside the wall
    on 6 ticks, 2.12m deep. Cavalry same shape: 214.4m vs 110m =
    1.95x, men inside 10 ticks (max 4). Guns: 207.2m vs 100m =
    2.07x, men inside 448 ticks (max 7). A 16m gap columns through
    fine (in suite); the column ladder gives up somewhere under 16m.
  - Flank men pass through solids when the centre rounds a corner
    at planner clearance (capped 12m, less than half the 25.5m
    line): 60m wall head-on, men inside 8 ticks, max 2 men, 2.45m
    deep (walked 1.11x best, otherwise fine); 30x20 building, men
    inside 21 ticks, 9.77m deep; same building ordered diagonally
    (12,45)->(-12,-45), men inside 129 ticks (max 4) and 10s after
    arriving one man is 48.8m from his slot (left behind).
  - Between buildings with a 20m gap (36x20 buildings): gap is
    narrower than the 25.5m line but a column would fit; instead
    the regiment marches round the outside, 158.4m vs 90m best =
    1.76x, no narrowing offered. 8m gap between larger buildings
    (32x20): 152.3m vs 110m = 1.38x round the outside.
  - 8m gap in shorter walls (40m each side): round the end, 148.0m
    vs 90m = 1.64x, instead of column through.
  - Guns clip every corner they round: round a 24x16 building men
    inside 23 ticks, 7.88m deep; round a 30m wall 100 ticks, max 5
    men, 2.43m deep; through a 30m gap (guns are 29.9m wide) men
    inside 6 ticks, 0.28m deep. Cavalry round a 40m/30m wall: men
    inside 5/3 ticks, 2.39m/2.49m deep (cavalry round a building
    passes, in suite).
- Remaining for the second #74 PR: fence, hedge, stakes, woods,
  river ford/bridge, gate open/closed, breached while walking,
  starting touching, ordered inside an obstacle, friendly regiment
  in the way, and the formation x situation matrix where sensible.
  The path lab already accepts zones/river/road/friendly for those.
