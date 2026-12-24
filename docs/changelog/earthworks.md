# Earthworks rebuild (agent/earthworks)

Ian references: gabion battery (image-d38c3747), timber-revetted
parapet with firing step (image-582cad10), Plevna engineered redoubt
system, LOS/collision mismatch bugs, stakes orientation, troops
phasing through works.

## Model
- New pure `src/earthworks.ts`: parapet runs (front/flank/rear/trench),
  profile (ditch/glacis/revetment/crest/banquette/rear slope), bands,
  mannable segments + capacity + neighbours + rear access, LOS raycast,
  stakes outward audit, covered approaches, damage stages, camera
  occlusion + range-ring fade helpers. Art, bake, combat, movement all
  read this one geometry.
- New `src/art/earthworks-art.ts`: woven gabion baskets with earth caps
  (redoubt), timber revetment + posts (trench), sandbag crest,
  traverses, fascines, embrasure gun platforms + ramps + ammo, rifle
  pits, wire (Industrial), covered approach zigzag, powder magazine,
  abatis/stakes angled ~45deg toward attacker (dense staggered rows,
  pits point at road), damage group. Instanced/merged per feature.
- Core contract: `Unit.worksH` (stand height: WALL_H on wall, stepH on
  earthwork), `G.earthSegments`, `FeatureRT.maxHp`. Ownership map adds
  `src/earthworks.ts` to sim domain.

## Functional match (no invisible cover / phasing)
- Bake stamps bands only: coverHeight = crest on parapet band,
  interior stamps nothing (old whole-rectangle stamp removed), ditch/
  banquette crossing costs, rifle-pit + covered-approach crossing.
- Solid parapet: cavalry/guns/wagons impassable in bake + movement
  guard; foot climbs front/flank assault slope slow (x0.3) and exposed
  (no cover, melee x0.7); rear parapet solid to all, entrance gap and
  embrasure lanes are the foot gaps. Men/guns feet follow profile
  height (ditch bottom to crest), no floating/sunk/phasing.
- LOS/fire: direct shot raycast vs parapet - absorbed (.88) when
  target behind parapet not manning or shooter inside not manning;
  firing-step eye (step+2.0) clears crest, frontal manning cover .68;
  embrasure lane cover .35; arced fire goes over (existing x0.45).
  Round-shot colliders are parapet bands at crest height with
  embrasure/entrance gaps, not whole-rectangle boxes.
- Camera cutaway fade when parapet occludes zoomed view; range ring
  clips/fades inside works.

## Manning (like walls)
- Click crest to order infantry to a segment: rear-slope access path
  to firing step, capacity enforced (one unit, ~44-47 men/segment),
  redeploy along step, leave down rear slope, melee at crest
  (defender x1.18 / attacker x0.78 frontal, cavalry checks).
- Spawn garrison: defend/hold infantry authored inside a work start
  on its firing step. AI garrison mans nearest segment, fires/melees
  from step, sallies via rear slope on pressure orders.
- Damage: earthwork hp (redoubt 2600/trench 1500/stakes 520), damaged
  stage slumps gabions + strips sandbag crest, breach disables
  colliders/cover and forces garrison off.

## Tests / QA
- `tests/earthworks.test.mjs`: profile, bands, segments/capacity/
  route, raycast absorbed/clears/embrasure, bake per-class parapet,
  pathing cavalry/guns around, covered approach, damage/occlusion/
  ring fade, stakes outward audit all battles, Plevna segments.
- `scripts/qa-earthworks.mjs`: Plevna front/top/rear-crew/trench +
  siege stakes/top screenshots in docs/qa/screenshots/, manning probe,
  draw calls, optional Plevna observer seeds for balance smoke.

## QA evidence (Dec 23, real browser, swiftshader)
- Screenshots docs/qa/screenshots/earthworks-*.png: Plevna front
  close/top/rear-crew/trench/manned + siege stakes/top, eyeballed.
  Defenders on firing step, gun crews on embrasure platform, abatis
  angled outward, objective/range rings clipped at works.
- Draw calls (observer, all units visible): Plevna 176-351,
  siege 339-465; earthwork parts instanced/merged per feature.
- Manning probe: order ok, rear-access -> step path, occupant after
  45s sim. Segment capacity two ranks (~88 men/21m segment) so
  division-sized units can man a segment.
- Gate fast: 322/323 pass; perf bake ceiling flaked under parallel
  browser load (995ms vs 900), rerun isolated bake 301ms pass.
- Headless note: rAF loop rendering menu backdrop starves evaluate
  under swiftshader; QA freezes rAF and renders via __game.renderOnce.

## Finish pass (lane I completion)
- Spawn garrison men dressed along the firing step at setup (were
  stacked at segment centre, parapet read empty at t=0); gun crews
  dressed at embrasure platforms; garrison assignment prefers front
  segments over flank (Grivita 1 took both flanks, assault face thin).
- Bake: micro-relief suppressed on work floors (interior still stamps
  no cover/crossing). ai-stall pin updated leaveWallTo -> leaveWorksTo.
- QA: scripts/qa-earthworks.mjs earthworks2 (Plevna front/top/rear/
  trench/manned + siege stakes/top, screenshots gitignored in
  docs/qa/screenshots/), manning probe ok, page errors none,
  Plevna draw calls 176-351. Gate: tsc + imports + ownership clean,
  tests 322/323; perf-path-queue ceiling flaked under VM load
  (Hastings bake 923ms vs 900 ceiling at load ~25; isolated rerun
  bake 333ms, tick slice 65ms vs 60). Not earthworks-related.
- Known visual debt: traverses read as oversized cylinders, abatis
  logs chunky; Plevna garrison AI leaves redoubt for forward trenches
  under pressure and takes heavy casualties by 0:44 in the manning
  probe - balance/observer check owed before merge.
