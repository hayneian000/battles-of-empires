## agent/hedge-gameplay - hedge gameplay (spec s3.4/s6.8, last unimplemented CORE terrain item)

- New authored feature kind `hedge`: linear hedgerow bank as a thin
  rect (long side = length, short side 5m so the 4m path grid cannot
  step over it); gaps between segments are the gates. Numbers in one
  table, `HEDGE` in src/terrain-field.ts: coverHeight 1.8m (spec band
  1.2-1.8, blocks eye-level flat-fire LOS), cover 0.4 directional,
  concealment 0.5 behind, crossing speed foot x0.45 (spec) + disorder
  (0.45 foot / 0.55 mounted, movement disorderTarget), cavalry cannot
  charge through an intact hedge (combat: AI checks like at a square,
  player charge impact x0.1, toast names it).
- Spec-silent choices, smallest consistent: cavalry crossing x0.3,
  guns/wagons x0.2, indestructible (spec calls only the fence
  destructible), concealment halo symmetric within 4m of the bank
  (grid has no facing; cover is the directional half), path cost =
  speed inverse x1.6 disorder/reform charge so a gap detour can win.
- Bake stamps hedge cells into coverHeight/conceal/moveCost (new
  Uint8 hedge grid, `hedgeAt`); combat cover via pure
  `hedgeCoverFor` into exposureRead, HUD names "Cover 45% · Hedge"
  (0.4 floor + ray-march credit); ground label "Hedge"; pather
  tooltip "through hedge - slow, disordered, no charge", and
  string-pull may no longer shortcut a gap route through the bank.
  AI: routeBadness/scoreGround read the same cost (flank anchor via
  coverHeight, skirmisher concealment halo, deploy-in-hedge refused
  by bad-ground cost).
- Data (2 hedges each, flank/anchor placements, wide centre gaps,
  spawns/objectives clear - pinned by test): Hastings front-slope
  flanks, Crecy lower-slope flanks, Grunwald midfield flanks,
  Agincourt wood edges, Bannockburn park edge + carse enclosure,
  Plevna west field + village garden (authored flipNS coords),
  custom 1700s flanks. Snapshot hashes regenerated for the 6
  battles + custom in the same commit.
- Visual: authored hedges render as a low 3D row (instanced chunky
  blobs on an earth bank, each seated on its own ground, top ~1.8m =
  the charged coverHeight); low parcel scrub suppressed near them so
  scrub never implies cover the sim does not charge for. Parcel
  scrub ellipses elsewhere remain visual-only field edges.
- A/B tests/hedge-gameplay.test.mjs (6 tests, s6.8): bake stamps;
  crossing 60m foot hedge 42.1s vs open/gap 37.5s, cav 14.8s vs
  12.0s; cover behind 45% named Hedge vs open 100% exposed vs gap
  100%, LOS blocked/gap clear/same-side clear; charge blocked at
  intact hedge, allowed through gap and after re-forming; mounted
  pather bends through the gate (cost 92 vs direct 100), direct
  order tooltip names the hedge; authored-data checks. Red-green:
  with hedge stamps disabled all 6 fail (verified, then restored).
- Gate: npm run gate:full green, 297/297 tests (one earlier run
  flaked the pathfind perf ceiling at 1500ms under parallel-lane VM
  load; isolated pathfind perf 208ms vs 1200ms ceiling, expansions
  bounded - load, not regression). Screenshot proof eyeballed:
  docs/qa/screenshots/hedge/crecy-hedge-close.png (gitignored) -
  continuous blob row on earth bank, distinct from flat parcel scrub
  ellipses, seated on ground; bank edge ruler-straight (cosmetic).
- Cross-lane touches for integrator: terrain-field (Lane A bake),
  terrain-combat (Lane F), pathfind (Lane E), movement, combat,
  scene (render), data/types + 6 battle files + custom, snapshot.
- Honest gaps: disorder/speed in live movement are wired to the same
  pure constants the A/B pins but not sim-tested end-to-end (movement
  is not node-importable); concealment halo symmetric (above);
  hedge cover only within 14m of the target (far behind = ray-march
  credit only); parcel scrub still flat ellipses away from authored
  hedges; observer/balance frequencies with hedges not re-run in
  this lane (placements are flank-only with wide gaps, but Crecy/
  Grunwald flank horse now crosses or funnels - integrator may want
  observer seeds before publish); no device perf retest (spec s7
  still open). GAPS.md hedge line updated per lane task (integrator
  normally owns it - fold or drop at merge).
