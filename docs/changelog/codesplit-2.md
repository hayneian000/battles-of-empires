## agent/codesplit-2 - code-split phase 2 data registry (scope 3.4/5)

- Per-battle data files: `src/data/battles/*.ts`, 12 battles, each with
  scenario + history + cinematic shots (Agincourt/Hastings intros) +
  faction ids + menu order/chapter, via `defineBattle`. Discovered by
  `import.meta.glob` in `src/data/index.ts`; pure builder/validation in
  `src/data/registry.ts` (duplicate id/order, missing fields, history id
  mismatch all throw). Node tests discover the same files via fs through
  `tests/data-helper.mjs` (node cannot run import.meta.glob).
- Era split: `src/data/units/{roman,medieval,gunpowder,depth,western-medieval}.ts`,
  `src/data/weapons/{ancient,medieval,gunpowder,western-medieval,artillery}.ts`,
  merged once in each `index.ts` in pre-split key order; `factions.ts`,
  `points.ts`, `custom.ts` (siege/custom), `types.ts`, `define.ts`.
  Deleted `src/data.ts`, `src/scenarios.ts`, `src/medieval.ts`, `src/history.ts`.
- core.ts: Object.assign data merges and scenario patches removed.
  Schiltron formations, Agincourt marsh->mud, and flipNS mirroring are
  baked into the data files / registry (`flipNS: true` per battle).
- Behavior-preserving: `tests/data-snapshot.json` generated from main
  with core patches applied; `tests/data-registry.test.mjs` recomputes
  scenario/history/intro/men/units/weapons/factions hashes from the
  registry and matches exactly. Two pre-patch test assertions updated to
  runtime values (schiltron formations, Agincourt mud zones).
- Terrain D coordination: values preserved exactly as in main. Any
  in-flight terrain-D edits to scenarios.ts/medieval.ts must be ported
  into the matching `src/data/battles/<id>.ts` (scenario section) or era
  unit/weapon file at merge; the old files are deleted, so git will show
  modify/delete conflicts rather than silently merging - resolve by
  moving the value change, then regenerate the snapshot fixture if the
  change is deliberate.
- `src/data/**` imports carry `.ts` extensions so node tests can import
  the data leaves directly (`allowImportingTsExtensions` in tsconfig).
