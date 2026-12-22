## agent/terrain-d-merge - Terrain Lane D merged into code-split registry

- Merged agent/terrain-d (5aa40e3) into main (37a6494). Modify/delete
  conflicts on src/scenarios.ts + src/medieval.ts resolved by porting
  Lane D data values into src/data/battles/<id>.ts (all 12 battles),
  src/data/custom.ts (siege + custom), types into src/data/types.ts
  (RiverSeg/RoadSeg/RoadClass, Feature capacity/deckH/hp/ford, Zone
  points/wetness/falloff), and flipNS zone-points mirroring into
  src/data/registry.ts. Agincourt zones keep kind 'mud' (baked in
  phase 2) with Lane D points/wetness added. Port verified exact
  against the D branch post-flip data (56 river/road/zone/bridge
  groups, 0 mismatches).
- Kept Lane D terrain-field bake + scene water ribbon/bridge deck
  changes (auto-merged; scene imports already on data/types).
  No toast reintroduced; emitToast conversions not needed.
- tests/terrain-water-roads.test.mjs re-pointed at data-helper +
  src/data/custom.ts; glob floor raised 23 -> 28 suites in
  scripts/run-tests.mjs (no index.mjs).
- tests/data-snapshot.json regenerated deliberately: all 12 scenario
  hashes + siege + custom changed (Lane D data); history/intro/men/
  spawns/features/zones/units/weapons/artillery asserted unchanged.
- Lane E x D: pathfind river fixture updated to authored ford span
  (deep authored water is impassable except authored ford/bridge;
  road alone makes a ford only for legacy depth-less rivers).
- Pre-existing main gate break fixed: src/pathfind.ts added to sim
  domain in docs/ownership.json + docs/OWNERSHIP.md (check-ownership
  failed on main before this merge).
- Gate: build passes; gate:fast full suite 28 suites (see merge
  commit). check-imports report-only: terrain-field.ts 1131 lines
  over the 1000 fail-size line, not exempted - coordinator call.
