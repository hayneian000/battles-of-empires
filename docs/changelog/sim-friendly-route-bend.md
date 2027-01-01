## agent/sim-friendly-route-bend - planned routes bend round formed friends (#74)

- #110 review follow-up: the friendly cases in pathfinding-suite-2
  passed on walked bending, but the planned route was a single
  point (the destination) for line, column, cavalry and guns - the
  planner aimed straight through the friend and separation did the
  bending. `friendlyStamp` in `src/orders.ts` was 1.35x within 10m
  / 1.12x within 22m, under the clean-straight-line shortcut's
  avg-cost ceiling, so no search ever ran.
- Stamp steepened to 2.5x within 10m / 1.3x within 22m (the
  gentlest setting that bends all four formations; 4x/1.6x also
  bent them but battle-score balance fell to 48%). Planned route
  now passes 9.3m from the friend's centre in the lab case
  (side point at x=12).
- New `tests/friendly-route-planned.test.mjs` asserts the planned
  route itself passes at least 8m from the friend's centre, all
  four formations. Failed before (route through the centre),
  passes after; both pathfinding suites and pathfind 66/66.
