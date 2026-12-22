# Terrain Lane G - QA sign-off (branch agent/terrain-g)

Spec: TERRAIN_PARITY_SPEC.md s6 acceptance, s7 parity gates.
Full report: docs/qa/terrain-signoff.md. No merge/publish in lane;
coordinator integrates. **No terrain parity claim until Ian's
iPhone 17 / 16-inch MacBook device retest.**

## What changed
- tests/terrain-signoff.test.mjs (4 tests): A/B items the lane
  suites did not pin - s6.11 bake transects Posada/Crecy/
  Bannockburn/Vaslui (max bake-macro dev 0.27-0.29m), s6.12
  weather numbers that exist (night cap 78m, fog 105m, fog
  quality x0.68, night x0.6, winter snow, overcast wetness;
  rain/wind/fire asserted absent as ruled-out stretch), s6.7
  rout lane bends onto road causeway through marsh, s6.13 perf
  log with regression ceilings only.
- scripts/qa-terrain-perf.mjs: per-battle bake (min/median of 3,
  baked exactly as in game) + worst cross-map A* across 4 routes
  x foot-40/mounted-24, node-pure. Headless VM numbers labelled;
  device budget stays Ian's retest.
- Rovine data fix: building authored (122,140) sat on the Lane D
  river ribbon (contact-sheet rovine-feature-2); moved to x=98
  west bank, data-snapshot rovine scenario hash regenerated
  (68479cdce5b1c7e3 -> 6ad9b1c83a2ce14a). Data-lane file,
  minimal change, flagged.
- docs/GAPS.md terrain section updated to the sign-off verdict.
- Merged main 352df8b (QA-B-fix + visual-fix) into the lane;
  sign-off reconciles screenshot findings those merges already
  closed (Plevna slabs, house proportions, river/road tone,
  portrait HUD, mobile framing) so they are not listed open.

## Evidence
- Observer AI-vs-AI, 6 battles x seeds 1/2/3, cap 900 sim-s:
  18/18 resolved, 0 NaN/errors, stuck 3 episodes, circling 167,
  longest stall 80s. Agincourt England 3/3, Hastings Saxon 3/3,
  Vaslui Ottoman 3/3 by adjudication, Plevna Romanian 1/3 +
  Ottoman 2/3 at 840s (pre-F Ottoman 3/3 at 188-429s),
  Bannockburn England 2/3, Crecy France 3/3 (last two are
  historical inversions, flagged for balance, not retuned).
  Finisher re-ran Bannockburn seed 1 on merged main: exact
  reproduction (B, 111s, 446->313 vs 680->541, cas 133+139).
  Other 17 rows as recorded by the original agent (source JSON
  lost in VM restart; arithmetic + pre-F cross-checks pass).
- Screenshot sweep docs/qa/contact-sheet/terrain-g/ (gitignored,
  63 frames, 13 ids - Agincourt missing, named gap): marsh disc
  edges, hedge ellipses, tree tips through roofs, straight
  river banks confirmed; no sunk/floating buildings besides
  Rovine, apron seam invisible.
- Perf headless VM: bake 51-233ms min-of-3 at low load (several
  battles at/over spec s5 150ms device budget), worst cross-map
  A* 220ms synchronous, grids 3.2MB. Finisher re-run under load
  inflated 3-5x; expansions/grid size matched. Device risk open.
- npm run gate:full green on merged main: build + tsc +
  check-imports (report-only) + check-ownership + 291/291 tests.

## Honest gaps
- Hedge gameplay (s3.4/s6.8) unimplemented: scrub visual only,
  no cover/crossing/cavalry block. Needs a lane or Ian ruling;
  not stretch-ruled-out.
- Weather beyond fog/night caps: ruled-out stretch, absent by
  ruling. Stretch list unchanged in GAPS.
- A* synchronous spikes, no pathfinding queue; bake hitch risk.
- Balance inversions and long milling tails above; artillery
  reload penalty instead of unlimber refusal.
- Parity claim gated on Ian device retest (load hitch, order
  latency, melee frame rate, ground readability at play zoom,
  HUD ground readout, mobile framing on device).
