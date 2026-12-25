# Unit stats export

Spreadsheet-ready projection of every unit/weapon/artillery def, for
balance review without reading era data files. **Read-only**: the
exporter authors no balance number; every cell copies the def, joins
its weapon/artillery row, or derives by a stated formula. Changing a
stat means editing `src/data/units/*.ts` / `src/data/weapons/*.ts`
and regenerating.

## Files

| File | Contents |
|---|---|
| `docs/unit-stats.json` | Full document: `schemaVersion`, `counts`, `units[]`, `weapons[]`, `artillery[]` |
| `docs/unit-stats.csv` | One row per unit (117), weapon/artillery stats joined in |
| `docs/weapon-stats.csv` | One row per missile weapon (11), with `usedBy` unit keys |
| `docs/artillery-stats.csv` | One row per artillery type (5), with `usedBy` unit keys |

CSV conventions: header row, arrays `;`-joined (`line;column;loose`),
booleans `TRUE`/`FALSE`, empty cell = not applicable, RFC 4180
quoting. Opens directly in Excel/Sheets; filter on `source` (era
file) or `role`.

## Regenerate / check

```sh
node scripts/export-unit-stats.mjs           # rewrite the four files
node scripts/export-unit-stats.mjs --check   # exit 1 if stale
```

`tests/unit-stats.test.mjs` runs the same comparison inside
`npm run gate:fast`, so a data edit without a regen fails the gate.
Row order is the `src/data/units/index.ts` merge order (roman,
medieval, gunpowder, depth, western-medieval), so diffs stay stable.

## Schema and validation

Schema dictionary: `UNIT_STATS_SCHEMA` in `src/data/unit-stats.ts`
(field, type, meaning for every column; `schemaVersion` in the JSON
bumps when columns change meaning). Validation
(`validateUnitStats`, run by the exporter and the tests) collects
**all** problems before failing:

- every numeric field finite and in range (`armor`/`shield`/`ap`/
  `penetration`/`arc`/`smoke` 0..1, `morale` 0..100, `men`/`ammo`/
  `guns` positive integers, speeds/ranges positive, …);
- `missile`/`artillery` references resolve, never both on one unit;
- formations non-empty, known, duplicate-free; hat/shield/weapon
  visual keys known; mounted units carry a `horseColor`;
- **no duplicate unit key across era tables** (the spread merge in
  `units/index.ts` would otherwise silently overwrite);
- every weapon/artillery row is carried by at least one unit
  (orphans are dead data or a typo'd key);
- artillery `canisterRange < range`.

## Derived columns (formulas, not authored balance)

- `role`: `general` > `artillery` > `mounted-missile` > `mounted` >
  `missile` > `melee`, from the def's own flags. Grouping only.
- `points`: existing custom-battle value, `unitValue` in
  `src/data/points.ts` (`men × (0.7+quality) × (1+armor)`, missile
  ×1.25, artillery ×1.6, mounted ×1.35, general ×1.5, rounded to
  10s). Same number the army builder shows.
- `defaultFormation`: `formations[0]`, or `line` for artillery
  (matches `createUnits` in `src/units.ts`).
- `ap`: 0 when the def omits armor-piercing.
- Joined `missile*` / `artillery*` columns copy the referenced
  WeaponDef/ArtilleryDef row.

Not exported (sim-side multipliers, by design): run-speed factors,
formation fire fractions, terrain/morale modifiers, faction trait
mods. Those live in movement/combat/morale code and the panel
tooltips; duplicating them here would drift. `speed` is walk m/s
(run ×1.95 foot / ×2.12 mounted; mounted `speed` is the canter, run is the gallop).
