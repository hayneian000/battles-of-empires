# Ownership map

One owner system per file. An agent task names its owned files; it edits
only those (plus its own test file). Anything else is a contract change and
goes through the integrator. See docs/PARALLEL_AGENTS.md for the workflow.

Machine-readable map: `docs/ownership.json` (domain -> path globs -> owner,
target domains contracts/data/sim/render/ui/app). `scripts/check-ownership.mjs`
validates it covers every src file exactly once and, with `--domain <name>`,
that a branch diff stayed inside its domain. `scripts/check-imports.mjs`
reports import cycles, domain-arrow violations and size-budget warnings
(report-only until code-split phase 3 flips it to `--strict`). Update
ownership.json in the same commit as any file move/add - a stale map is a
conflict source.

| File | Owner system | Contents |
|---|---|---|
| src/main.ts | integrator | frame loop + init wiring only (~80 lines). Nobody else edits. |
| src/core.ts | integrator (contract) | shared state `G` + `GameState`, core types (Unit/Soldier/...), utils, trait mods. Adding a `G` field or changing a type = contract change. (Data merge/patches removed in phase 2 - see src/data/.) |
| src/terrain.ts | terrain/geography | height profiles, groundH, zones (river/woods/marsh) |
| src/terrain-combat.ts | combat/AI (Terrain Lane F) | pure exposure/slope/crossing/AI-terrain-scoring/threat math over the bake (imports terrain-field + woods tables only) |
| src/terrain-field.ts | terrain/geography | terrain bake + query API (Lane A; Lane C woods + Lane D water/roads bake) |
| src/woods.ts | terrain/geography | Lane C species/density data + pure woods math (cover/conceal/spotting/charge/speed, tree plan); type-only import from data/types |
| src/heightmap.ts | terrain/geography | pure heightmap math (unit-tested, imports nothing) |
| src/cinematic.ts | rendering/art | cinematic intro camera + sound design |
| src/contracts/*.ts | integrator (contract) | typed event bus etc.; imports nothing, additive-only between batches |
| src/scene.ts | rendering/art | renderer/camera, textures, terrain/feature/tree building, soldier meshes, guns, banners |
| src/render.ts | rendering/art | per-frame renderMen, box overlay |
| src/art/*.ts | rendering/art | procedural kits, equipment, smoke |
| src/units.ts | units/formations | formation slots, createUnits, kit/pose choice, unit visuals |
| src/orders.ts | orders | orderMove/orderAttack/halt |
| src/pathfind.ts | movement/collision | cost-grid A* pathfinding + least-cost orders (Terrain Lane E) |
| src/combat.ts | combat | kill/cover/LOS, volleys, artillery, physics bodies, fire discipline, melee/charges, casualties |
| src/movement.ts | movement/collision | feature collision, separation, unit movement, terrain speed |
| src/morale.ts | morale | side strength, general, morale update |
| src/ai.ts | AI | enemy/AI-vs-AI decisions |
| src/objectives.ts | objectives | objective text, win/lose checks, endBattle |
| src/siege.ts | siege | siege systems, wall orders, stair geometry |
| src/walls.ts | siege | wall segment graph (pure, unit-tested) |
| src/sim.ts | integrator (contract) | stepSim tick order + perf marks. Tick-order changes are contract changes. |
| src/battle.ts | battle setup | weather, Rapier load, custom army, startBattle |
| src/hud.ts | HUD/UI | unit cards, HUD, selected panel, minimap, results, toast/advisor, rotate hint |
| src/menu.ts | HUD/UI | menu, briefing, deployment diagram, wireUI, pause/speed/quality |
| src/input.ts | input/gestures | pointer/keyboard, tap/box select, formation drag preview, camera pan |
| src/gestures.ts | input/gestures | pure gesture classification (unit-tested) |
| src/debug.ts | QA/debug | window.__game QA API. Additive only; never rename/remove a probe without integrator OK (QA scripts depend on it). |
| src/audio.ts | audio | synthesized WebAudio |
| src/flags.ts | flags/factions | historical flag drawing + faction flag keys |
| src/data/battles/*.ts | data (one battle per file) | scenario + history + cinematic shots per battle; glob-registered, validated by src/data/registry.ts. Edit only your battle's file. |
| src/data/units/, src/data/weapons/ | data/factions | era unit/weapon defs, merged once in each index.ts |
| src/data/{types,define,registry,index,factions,points,custom}.ts | data/factions | shared types, registry builder/validation, faction traits, points, siege/custom scenarios |
| src/ballistics.ts | combat (pure) | shot/charge/morale math (unit-tested) |
| index.html | HUD/UI (shared, careful) | DOM + CSS. High conflict risk: one HUD task at a time touches it; integrator merges it first. |
| tests/*.test.mjs | whoever owns the system | add regression tests in your system's suite; discovered by glob (scripts/run-tests.mjs), no registry to edit |
| scripts/qa*.mjs | QA/debug | browser QA lanes |
| docs/GAPS.md | integrator | gap ledger; agents report, integrator records |

## Contract surfaces (integrator merges first, dependents rebase)

1. `G` fields and core types in src/core.ts.
2. Exported function signatures between modules.
3. stepSim tick order in src/sim.ts.
4. `window.__game` probe names in src/debug.ts.
5. DOM ids in index.html that hud/menu/input query.

## Hotspots still shared

- index.html (DOM+CSS in one file) - serialize HUD tasks that touch it.
- src/core.ts `G` - every system reads it; field additions are small and
  merge cleanly if done as their own commit first.
- src/movement.ts (1,422) / src/art/equipment.ts (1,295) / src/combat.ts
  (977) / src/scene.ts (900) are the biggest owned files; size budget is
  warn 700 / fail 1,000 with exemptions in ownership.json. Split further
  only if two agents repeatedly collide there (scope section 4).
