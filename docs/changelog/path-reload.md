## agent/path-reload - pather routes around placed deployable works; reload/square/earthworks proof clips

- Closes the deployment-earthworks named gap ("pathfinding cost grid
  does not know placed works; bake-in at Start Battle is the fix")
  without a rebake: orders.ts snapshots live placed works
  (earthwork/gabion/cheval, destroyed omitted = rubble) into every
  order/preview/stuck-repath as oriented-rect obstacles
  (`PathOptions.works`), so a work destroyed mid-battle drops out on
  the next order/repath.
- Climb rules (deployment-core `pathCost`, pinned in
  tests/path-works): crossing cost multiplier inside the rect =
  1/crossing + disorder surcharge. Earthwork foot 4.0 / horse 6.0 /
  guns 8.0; gabionade 3.8 / 5.4 / 7.0; cheval 3.6 / 8.0 / 10.0.
  Finite always: a nearby gap beats climbing, an unbroken long line
  is climbed (explained "over earthwork - climb, disordered"), never
  a wall. Direct orders still cross straight and warn; charges/melee
  still pay movement.ts crossing factors.
- pathfind.ts charges works analytically (exact chord through the
  oriented rect, centre + flank footprint lines, pad 0.8m matching
  movement crossing) in segmentCost, per A* edge (a 5.7m diagonal
  step cannot jump a 4m cheval), and in string pulling (works guard
  like the hedge guard: pulling cannot shortcut a gap route back
  over the parapet). `PathResult.worksMetres/worksLabel` report the
  footprint-weighted crossing; reasons distinguish centre climb,
  flank clip ("flanks over earthwork - disordered"), and gap routing
  ("around field works, through the gap"). Generic Infinity cost =
  no-climb rect with endpoint exemption (unused by placed works).
- Debug: additive `pathInfo(unitIndex, side)` probe (routed points,
  reason, worksMetres, live placed works) for in-browser QA.
- Tests: tests/path-works.test.mjs (13 tests: gap beats climb for
  foot/guns/horse, long-line climb, cheval horse-vs-foot, thin-beam
  chord, rubble, wide flank, direct warn, rotated, own-work hop,
  chunked = synchronous, wiring pins).
- Proof: scripts/qa-path-reload.mjs - reload-musket (full 25s drill
  frames), square-close (square vs closing cavalry), earthworks-gap
  (deployment-dug earthworks, artillery route asserted via pathInfo
  to bend through the gap) clips + contact sheets + ffprobe in
  results.json; artifacts in
  ~/workspace/empire-qa-artifacts/path-reload/, notes in
  docs/qa/path-reload.md.
- Gate: gate:fast tsc/imports/ownership pass, 500/502 tests under
  VM load ~90 (perf bake ceiling + movement-units suite OOM-killed,
  no assertion); perf-path-queue rerun alone 7/7. movement-units
  reruns were OOM/interrupted under shared load - integrator should
  re-run it on a quiet VM (this branch touches movement.ts comment
  only). check-imports FAIL-SIZE pathfind.ts 1642 lines is
  report-only and pre-existing in kind (1410 before this lane).
- Remaining: works snapshot is per-order (a route already marching
  does not re-route when a work is destroyed under it until repath);
  authored trench/redoubt/stakes already bake into the terrain field
  and are unchanged; observer battles place no works, so the balance
  table is untouched by construction.
