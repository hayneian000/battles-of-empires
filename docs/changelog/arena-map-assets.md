# Arena / map format / asset skeleton (lane R)

- Test arena: any two of the 117 unit defs, instant 1v1. Menu card
  (Quick Arena + Setup), debug URL
  `?arena&a=legionary&b=falxman&terrain=hill&seed=7&side=b&ai=1`,
  and `__game.startArena(opts)`. Choose defs, formations (per-def
  legal list), side (play A / play B / watch AI), ground
  (flat/hill/woods/wall), seed, separation, unit size. In-battle
  panel: live stats readout (men/morale/state/kills/ammo/fatigue/
  order/position), Reset same seed, New seed, Setup/Map.
  Pure builder in `src/data/arena.ts`; DOM injected from menu.ts
  (index.html untouched).
- Map format v1 (`boe-map`): JSON height profile / trees (woods
  feature+zone, species) / walls+gate / zones / river / road /
  deployment zones / objective / optional spawns. Validator +
  converters in `src/data/map-format.ts`, docs in
  `docs/MAP_FORMAT.md`, schema in `docs/map.schema.json`.
  `ScenarioDef` gains optional `heightProfile` + `deploymentZones`;
  authored height wins over built-in/procedural ground
  (heightmap `profile` override + `micro`). Historical battles
  unchanged (fields absent). Minimal editor in the arena setup:
  preset JSON regenerate, edit, validate (all errors with paths),
  import & start, export file. Exporting any live/historical
  scenario yields a valid map.
- Asset skeleton audit (`docs/ASSET_SKELETON.md`): one shared rig,
  swappable hat/uniform-armor/shield/weapon catalogs now const
  arrays; `kitFromUnitDef` moved to art/kits.ts; rig sockets +
  node names (`socket:head/handR/shield/torso/saddle`);
  `soldierGeometry` cache keyed by full `kitSignature` (same-id
  part swaps no longer return stale geometry); art imports carry
  `.ts` extensions so art is node-testable. Debt documented, not
  touched: legacy hidden `G.parts` instancing, shared red/blue
  kits, dead plume/commander fields, two hat vocabularies.
- Tests: `tests/arena-map.test.mjs` (every def both sides, presets,
  URL roundtrip, map roundtrip, all 14 scenarios export valid,
  invalid maps, authored height) and
  `tests/asset-skeleton.test.mjs` (catalogs, all kits/defs valid,
  swap-changes-geometry, sockets). Browser QA:
  `scripts/qa-arena.mjs` -> `docs/screenshots/arena-*.jpg`.
