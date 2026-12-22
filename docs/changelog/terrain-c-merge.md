## agent/terrain-c-merge - Terrain Lane C merged into code-split registry

- Merged agent/terrain-c (cf70dc5, base 3208993) into main (b92bd83,
  codesplit2 data registry + Lane D water/roads + events).
  Modify/delete on src/scenarios.ts resolved by porting the woods
  field into src/data/types.ts (WoodsSpecies/WoodsSpec authoring types
  live there so data/ imports nothing; src/woods.ts re-exports them
  type-only) and the custom-battle orchard into src/data/custom.ts.
  Integrator fix: the matching custom woods zone also authors
  orchard - the bake takes max canopy of zone + feature, so a
  default-oak zone would have overridden the orchard feature while
  the trees rendered as orchard.
- terrain-field.ts combine (D + C bake): BakeZone/BakeFeature carry
  both Lane D fields (points/wetness/falloff, capacity/deckH/ford/hp)
  and Lane C woods; per-cell wcon alongside wetF/wetPk; woods zone
  gradient inside the Lane D marsh/mud branch structure; conceal =
  max(Lane C woodsConceal, Lane D marsh-reed gradient), Lane D
  wetness untouched. scene.ts: Lane D water ribbon/bridge deck kept,
  Lane C tree plan/undergrowth/species shapes added (only conflict
  was the woods import line). combat.ts auto-merged onto emitToast
  (contracts/events) - no hud toast reintroduced.
- tests/index.mjs modify/delete resolved by deletion: glob discovery
  (scripts/run-tests.mjs) picks up tests/woods.test.mjs; floor
  raised 28 -> 29 suites. tests/data-snapshot.json: only the custom
  hash changed (orchard feature+zone), updated deliberately.
- docs/ownership.json + docs/OWNERSHIP.md: src/woods.ts added to the
  sim domain.
- Lane C report items 1-2 implemented in movement.ts: (1) woods speed
  is now the canopy gradient (woods.woodsSpeedFactor, same
  coefficients as the bake moveCost denominators: edge ~1, deep oak
  foot .70/mounted .53, orchard .87/.79, artillery capped .45 in
  canopy > .4) replacing the flat inWoods .74/.58; (2) nearTrees
  gates trunk collision on rotated rectDepth > -24 instead of the
  axis-aligned box, so rotated woods corners keep trunk collision.
  Both pinned in tests/woods.test.mjs.
- Gate: gate:fast full pass (tsc + check-imports report-only +
  check-ownership OK + 29 suites, 252 tests, 252 pass, 0 todo) and
  npm run build pass. check-imports arrow violations 63 -> 64
  (scene.ts render -> woods.ts sim, same class as scene -> terrain);
  cycles unchanged at 39. terrain-field.ts 1194 lines, over the
  1000 fail-size line, not exempted - coordinator call (was already
  over after Lane D).
