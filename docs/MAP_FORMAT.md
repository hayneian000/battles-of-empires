# Map format v1 (`boe-map`)

The JSON interchange form of a battlefield: height, trees, walls and
every other feature, zones, river/road, deployment zones, objective,
and optionally unit spawns. One validator/converter
(`src/data/map-format.ts`, pure, node-testable) serves the arena map
editor, `__game` debug probes, tests, and any future standalone
editor. Machine-readable schema: `docs/map.schema.json` (the runtime
validator is authoritative; the schema mirrors it for editors).

## Coordinates

Engine metres. `x` east, `z` south (north is `-z`, up on the
minimap). Field roughly `x -235..235`, `z -175..175`; the validator
enforces those bounds. Facing is radians, `0` = north, clockwise.
Colors are `0xRRGGBB` integers.

## Shape

```jsonc
{
  "format": "boe-map",          // required, exact
  "version": 1,                 // required, exact
  "id": "my-map-1",             // lowercase/digits/hyphens
  "title": "My Map", "year": "Arena", "era": "Test",
  "factions": {
    "a": { "name": "...", "commander": "...", "banner": "eagle", "color": 10822146 },
    "b": { "name": "...", "commander": "...", "banner": "cross", "color": 4017808 }
  },
  "weather": "clear",           // clear|fog|night|dawn|overcast|winter
  "terrainKind": "fields",      // fields|fortress|pass|marsh|camp|valley|river|redoubt
  "terrain": 0,                 // legacy procedural variant (no height only)
  "fogDensity": 0.0016, "sunAngle": 0.8,
  "height": {                   // explicit ground; see below
    "slopeZ": 0, "micro": 0,
    "hills": [[0, -50, 8, 55]]  // [x, z, heightM, sigmaM] gaussians
  },
  "features": [                 // walls, woods (trees), buildings, works
    { "kind": "wall", "x": -58, "z": 0, "w": 100, "d": 5, "label": "Curtain wall" },
    { "kind": "gate", "x": 0, "z": 0, "w": 16, "d": 6 },
    { "kind": "woods", "x": 0, "z": 0, "w": 110, "d": 46,
      "woods": { "species": "oak", "density": 1, "undergrowth": 0.5 } }
  ],
  "zones": [                    // marsh|woods|rough|stream|mud circles
    { "x": 0, "z": 0, "r": 52, "kind": "woods",
      "woods": { "species": "oak", "density": 1, "undergrowth": 0.5 } }
  ],
  "river": [{ "x1": -220, "z1": 0, "x2": 220, "z2": 6, "width": 11, "depth": 1.4 }],
  "road":  [{ "x1": 0, "z1": 160, "x2": 0, "z2": -160, "cls": "road", "width": 8 }],
  "deploymentZones": [          // at least one per side, required
    { "side": "a", "x": 0, "z": 50, "w": 160, "d": 50 },
    { "side": "b", "x": 0, "z": -50, "w": 160, "d": 50 }
  ],
  "objective": { "type": "rout", "textA": "...", "textB": "..." },
  "units": [                    // optional authored spawns
    { "def": "knight", "side": "a", "x": 0, "z": 60, "facing": 0,
      "formation": "wedge", "plan": "advance" }
  ],
  "aiNotes": "...", "signature": "..."
}
```

Feature kinds: `wall fence woods building tent trench redoubt gate
bridge campfire rockpile tower stakes supply hedge` (the engine
`FeatureKind` union; `rot` radians, `hp`, bridge
`capacity/deckH/ford`, woods spec as above). Zone kinds and woods
species (`pine oak beech coppice orchard poplar`) likewise mirror the
engine types. Objective types mirror `ObjectiveDef`; `capture` /
`captureHold` / `holdSquare` require `x/z`. AI plans mirror `AIPlan`.

## Height

`height` is the authored ground: `slopeZ` (m per metre of z) +
gaussian `hills` + optional Hastings-style logistic `ridge`
(`westX/eastX/heightWest/...`, see `ScenarioHeight` in
`src/data/types.ts`) + `micro` analytic noise amplitude (default
0.35; `0` = flat). It lands on `ScenarioDef.heightProfile` and wins
over the built-in `HEIGHT_PROFILES[id]` and the procedural fallback in
`terrain.ts`/`heightmap.ts`, which is what makes an imported map's
ground reproducible anywhere. Terrain-kind shaping still applies on
top (a `pass` map carves its valley, `fortress` terraces, river
segments carve their bed), and the terrain bake adds bounded
micro-relief (<= 0.33 m) - so "flat" is flat to a third of a metre,
not billiard-exact, by design of the bake.

Absent `height`: ground resolves exactly as before (built-in profile
for the id, else procedural `terrain` variant). The validator warns.

## Trees

Author both a `woods` feature (rect, tree placement) and a matching
`woods` zone (circle, canopy/cover bake) with the same species spec.
One without the other still bakes (max canopy) but the validator
warns; a default-species zone would override an authored orchard
feature.

## Walls

Fortress walls are `wall` features (depth ~5) plus a `gate` feature
for the passage; `walls.ts` derives the segment graph, stairs and
parapet side from the objective point (`objective.x/z` = inside the
fortress). A low field wall is a `wall` feature whose label contains
`Stone wall` (existing engine convention). The arena wall preset is
the worked example: two curtains + gate + towers, objective point on
side B's ground, `rout` still decides the fight.

## Deployment zones

Required, at least one per side. The arena spawns its two chosen
units at the first zone centre per side, facing each other; imported
maps therefore control arena start positions. Exporting a scenario
without zones synthesizes them from each side's spawn bounding box.
Opposite zones overlapping warns (deliberate meeting engagement).

## Validation

`validateMap(input, knownDefs?)` never throws; it returns
`{ ok, errors, warnings, map }` with every problem as a JSON path
(`$.features[2].kind: must be one of ...`). Unknown top-level keys
warn (forward compatibility). With `knownDefs` (the `UNITS` table)
spawn defs must exist; an off-list formation warns rather than errors
(the engine trusts `spawn.formation`; Posada authors column archers),
while a formation outside the vocabulary
(`line column loose square schiltron shieldwall testudo wedge`)
errors. `parseMap(json, knownDefs?)` is the throwing convenience.
`serializeMap` is stable: parse -> serialize -> parse is identity
(pinned in `tests/arena-map.test.mjs`).

## Conversion

- `scenarioFromMap(map, units?)` -> engine `ScenarioDef`.
  `units` overrides authored spawns (the arena path).
- `mapFromScenario(scenario)` -> export any live battle, including
  the 12 historical ones (history/intro/doctrine are not map data;
  height exports only when the scenario carries an explicit profile,
  and the id is preserved so built-in ground resolves identically).

## Editor surface (minimal, shipped)

Arena Setup / Map Editor (menu card, or `__game.openArenaSetup()`):
preset grounds regenerate the JSON; edit in the textarea;
**Validate map** lists errors/warnings; **Import map & Start** fields
the two chosen arena units on the edited map; **Export map file**
downloads `boe-map-<id>.json`. Debug probes: `__game.validateMap`,
`__game.exportMap` (current battle), `__game.arenaMapJson(terrain)`,
`__game.startArena({ map: jsonString })`.

Stretch, not shipped: visual drag/paint editor, height brush,
deployment-phase placement UI, map sharing/hosting, multi-unit army
authoring UI (authored `units` in JSON already run via
`scenarioFromMap`, they just have no picker yet).
