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
| src/contracts/*.ts | integrator (contract) | typed event bus, fixed-timestep clock + render interpolation (timestep.ts); imports nothing, additive-only between batches |
| src/scene.ts | rendering/art | renderer/camera, textures, terrain/feature/tree building, soldier meshes, guns, banners |
| src/render.ts | rendering/art | per-frame renderMen, box overlay |
| src/engine-lod.ts | rendering/art | pure render LOD quality profile (distance gates, particle stride, cull radius; unit-tested) |
| src/art/*.ts | rendering/art | procedural kits, equipment, smoke |
| src/art/powder-fx.ts | rendering/art | drawn smoke, muzzle flash, flames, sparks and water spray, for land and sea battles (render only; the accuracy bank is src/art/smoke.ts) |
| src/units.ts | units/formations | formation slots, createUnits, kit/pose choice, unit visuals, spotting evidence (unitVisible/unitGhost) |
| src/visibility.ts | units/formations | pure spotting hysteresis state machine (dwells, ghost fade, firing reveal; unit-tested, imports nothing) |
| src/orders.ts | orders | orderMove/orderAttack/halt |
| src/pathfind.ts | movement/collision | cost-grid A* pathfinding + least-cost orders (Terrain Lane E) |
| src/combat.ts | combat | kill/cover/LOS, volleys, artillery, physics bodies, fire discipline, melee/charges, casualties |
| src/movement.ts | movement/collision | feature collision, separation, unit movement, terrain speed |
| src/morale.ts | morale | side strength, general, morale update |
| src/threat-contact.ts | morale (pure) | flank/rear threat tiers: full only contact/charge, small close-unengaged, none at range; hit-wording gates (imports nothing, unit-tested) |
| src/ai.ts | AI | enemy/AI-vs-AI decisions + player default-behavior glue |
| src/behavior.ts | sim (pure) | player default-behavior matrix (guard/chase/skirmish/return-fire), stance state; imports nothing, unit-tested |
| src/commander.ts | AI | army commander glue: turns commander-core decisions into ordinary orders (move, attack, halt) |
| src/commander-core.ts | sim (pure) | army phases, firing-line placement, target spreading, gun and cavalry plans; imports nothing, unit-tested |
| src/command.ts | combat/morale (Lane Q) | pure target switch/hold + friendly-fire hold, ammo choices/resupply, general radius/rally/death, army-rout collapse; shared per-unit command state (imports nothing) |
| src/objectives.ts | objectives | objective text, win/lose checks, endBattle |
| src/siege.ts | siege | siege systems, wall orders, stair geometry |
| src/fort.ts | siege/data | 1700s fort layout model + scenario (Issue #30): sections/bastions/ramps/walk graph, pure, unit-tested; data domain so custom.ts can re-export it |
| src/walls.ts | siege | wall segment graph (pure, unit-tested) |
| src/earthworks.ts | siege/earthworks | pure parapet-run model: profile/bands, mannable firing-step segments, LOS raycast, stakes audit, damage/occlusion (unit-tested; art/bake/combat/movement read this one geometry) |
| src/art/earthworks-art.ts | rendering/art | gabion/timber parapet, sandbag crest, traverses, embrasure platforms, rifle pits, covered approach, angled abatis/stakes meshes (instanced/merged per feature; geometry from src/earthworks.ts) |
| src/art/reload.ts | rendering/art | reload drill variants/phase tables tied to Unit.reload/reloadTotal, per-man desync, front-rank kneel rule (pure, unit-tested) |
| src/art/reload-pose.ts | rendering/art | reload-cycle pose geometry per era variant (musket/arquebus/hand cannon/breech-loader/crossbow/bow/crew/thrown) |
| src/sim.ts | integrator (contract) | stepSim tick order + perf marks. Tick-order changes are contract changes. |
| src/battle.ts | battle setup | weather, Rapier load, custom army, startBattle |
| src/deployment.ts | battle setup (app) | deployment phase runtime: zone visual, panel, placement validity, AI deployment plans, placed works |
| src/deployment-core.ts | combat (pure) | deployment zone geometry, deployable catalog/cover/charge math, AI plan variants (unit-tested) |
| src/hud.ts | HUD/UI | bottom unit-card tray (portrait cards, melee-mode badge, filter tabs/medallion), HUD, selected panel (mixed toggles, rally/order read), minimap, observer journal, results, toast/advisor, rotate hint |
| src/army-picker.ts | HUD/UI | custom battle: pick two American war armies, a year and the troops (lists in src/data/armies/) |
| src/menu.ts | HUD/UI | menu, briefing, deployment diagram, wireUI, pause/speed/quality |
| src/input.ts | input/gestures | pointer/keyboard, tap/box select, formation drag preview, camera pan |
| src/gestures.ts | input/gestures | pure gesture classification (unit-tested) |
| src/debug.ts | QA/debug | window.__game QA API. Additive only; never rename/remove a probe without integrator OK (QA scripts depend on it). |
| src/debug-overlay.ts | QA/debug | lane L diagnostics overlay (?debug=1 session / pause-toggle remembered opt-in, default off), snapshot JSON export; owns its DOM/CSS, one side-effect import in main.ts |
| src/spike.ts | QA/debug | determinism spike (?spike=1, default off): fixed-seed AI-vs-AI + scripted orders, fine/coarse state hashes for cross-device lockstep check; owns its DOM, one side-effect import in main.ts |
| src/audio.ts | audio | plays sounds on the field: direction, distance, echo, limiter, drum calls |
| src/sound-bake.ts | audio | pure synthesis of every field sound (no recordings; unit-tested) |
| src/sound-worker.ts | audio | bakes the sounds off the main thread |
| src/battle-sound.ts | audio (app) | what makes a noise and when: reads units and round shot each frame, never writes to the battle |
| src/flags.ts | flags/factions | historical flag drawing + faction flag keys |
| src/data/battles/*.ts | data (one battle per file) | scenario + history + cinematic shots per battle; glob-registered, validated by src/data/registry.ts. Edit only your battle's file. |
| src/data/units/, src/data/weapons/ | data/factions | era unit/weapon defs, merged once in each index.ts |
| src/data/{types,define,registry,index,factions,points,custom}.ts | data/factions | shared types, registry builder/validation, faction traits, points, siege/custom scenarios |
| src/data/unit-stats.ts | data/factions | unit/weapon/artillery stats schema dictionary, validation, JSON/CSV builders for docs exports (scripts/export-unit-stats.mjs); read-only projection |
| src/data/arena.ts | data (arena) | pure test-arena builder: any two unit defs, terrains, URL opts, spawns/deployment zones |
| src/data/map-format.ts | data (map format) | boe-map v1 validator + converters (scenario <-> map JSON, schema in docs/map.schema.json) |
| src/ballistics.ts | combat (pure) | shot/charge/morale math (unit-tested) |
| index.html | HUD/UI (shared, careful) | DOM + CSS. High conflict risk: one HUD task at a time touches it; integrator merges it first. |
| tests/*.test.mjs | whoever owns the system | add regression tests in your system's suite; discovered by glob (scripts/run-tests.mjs), no registry to edit. Batch C: ui-card-tray, melee-mode, ai-order-feedback suites |
| scripts/qa*.mjs | QA/debug | browser QA lanes (batch C: qa-melee-mode, qa-ai-order-feedback); tests/ui-card-tray-geometry.mjs is the tray geometry/interaction harness (not a glob test) |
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
