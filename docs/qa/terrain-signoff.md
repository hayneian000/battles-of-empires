# Terrain parity sign-off (Lane G)

Base: main 4a935ae (terrain Lanes A-F merged). Branch agent/terrain-g.
Spec: ~/workspace/empire-reference/TERRAIN_PARITY_SPEC.md.
Date: Dec 22, 2026. VM shared with parallel lanes; load swung 0.4-14
during the runs and the VM restarted once mid-contact-sheet (observer
JSON/log in /tmp lost; the table below was transcribed from the run
log before the restart). Headless numbers are labelled as such
throughout. **No parity claim is made here**: spec s7 requires A-F
merged (done), A/B 1-14 green (below, with named exceptions),
observer results (below), and Ian's device retest (not done - see
the last section).

Finisher pass (Dec 22-23, after the original Lane G agent was
killed by a VM restart): merged current main 352df8b into
agent/terrain-g (fast-forward, no conflicts; brings QA-B-fix
fe6a0e5 portrait HUD/mobile framing and visual-fix b320686 Plevna
parapet ribbons, era houses, river/road tone - both postdate the
contact-sheet screenshots, reconciled below). Finisher verified
claims against artifacts and corrected three: (1) the Rovine
house fix claimed below was NOT in the worktree (still x:122);
finisher applied it (x:98 + snapshot hash). (2) Agincourt is
missing from the contact sheet (13 ids shot, not 14). (3) Gate
count on merged main is 291/291, not 279. Observer spot-check
reproduced exactly (below); perf re-run under load (below).

## Verdict in one paragraph

Terrain core A-F works as a system: one bake feeds rendering,
movement, combat, AI and pathfinding, the A/B suite is green with
two honest exceptions (hedge gameplay - unimplemented core, needs
a lane or Ian ruling; weather beyond fog/night - ruled-out
stretch), 18/18 observer games
resolved with zero NaN/errors, and the screenshot sweep found one
real placement bug (Rovine house on the river; claimed fixed by
the killed agent but absent from the worktree - finisher applied
the move) plus visual items since fixed by the visual-fix/QA-B-fix
merges (reconciled in the screenshot section). Balance moved where terrain
should move it: Plevna flipped from Ottoman 3/3 to 2/3 with much
longer tails, Agincourt went England 3/3, Hastings Saxon 3/3 with
80s stalls, Vaslui stayed Ottoman 3/3 by adjudication, and Crecy
France 3/3 / Bannockburn England 2/3 are historical inversions to
flag for the balance lane, not retune here. Perf is the open risk:
worst cross-map A* 220ms and bake up to ~233ms on this VM CPU,
synchronous on order issue; only Ian's iPhone 17 / MacBook 16
retest can clear or condemn that.

## Per-lane verdict A-F

| Lane | Verdict | Evidence |
|---|---|---|
| A bake/API | PASS | terrain-field 8 tests: grid 261x201 @2m, deterministic, micro bounded <=0.33m / slope <=12%, transects Agincourt/Hastings/Plevna within micro of macro; Lane G added Posada/Crecy/Bannockburn/Vaslui bake transects (max dev 0.27-0.29m). groundH is bilinear bake everywhere. Grid memory 3.2MB (15 Float32 + 2 Uint8 grids), above the spec s5 ~1MB estimate - noted, not a failure. |
| B surface/visual | PASS with cosmetics | terrain-surface 8 tests (splat sums/priority, parcels, mesh 58.8k/33.7k tris in s5 budget, apron seam). Sweep: slope shading/parcels/hedge scrub read on every battle shot; marsh edges still read as hard dark discs (Rovine/Calugareni), hedge scrub reads as flat ellipses from above, parcels very rectangular (Grunwald). River/road tone + Plevna slabs + house proportions were fixed after the shots by visual-fix b320686 (see reconciliation); not re-verified in this sweep. |
| C woods | PASS | woods 9 tests: species differ (coppice conceal .93 spot 42m, orchard .22/117m), edge vs deep gradient, rotated rects, tree plan density/edge bias. Sweep: woods render as canopy blobs with trunks, edge rows denser; tree tips poke through two roofs (Crecy copse, Grunwald Stębark) - placement exclusion missing, cosmetic. |
| D water/roads | PASS, one data bug fixed | terrain-water-roads 8 tests: bridge<ford<wade, deep is a wall, road classes + causeway, marsh gradient, every river depth/road class/bridge capacity authored, no spawn in deep/wade. Sweep found Rovine building (122,140 authored) sitting on the river ribbon - moved west off the bank in this lane (data file + snapshot hash, flagged). River ribbons are straight-edged with hard banks; water level follows terrain per segment (test), no floating/clipping seen except the Rovine house. |
| E pathfinding | PASS, perf risk | pathfind 12 tests: marsh/river/woods routing, width clearance + column flag, unreachable explains itself, threat stamp, idle anchor. Worst-case cross-map A* is the perf flag below; orders are synchronous with a 3s reuse cache, no 2ms/frame queue (spec s5) yet. |
| F combat/AI | PASS, balance shifted | terrain-combat 9 tests s6.1-s6.10 + wiring. Exposure replaces cover max(), slope/crossing numbers at spec ratios, AI terrain scoring/threat/spotting honesty. Observer below is the system check: no crashes, outcomes moved on hill/redoubt battles, circling concentrated in missile/screen units (Crecy longbowmen) - milling, not stuck. Artillery dense-wood reload penalty instead of unlimber refusal stands (Lane F honest gap). |

## A/B coverage (spec s6.1-6.14)

Gate: `npm run gate:full` on base 4a935ae was 279/279. Finisher
re-ran on merged main 352df8b + Lane G files + Rovine fix: build +
tsc + check-imports (report-only) + check-ownership OK +
**291/291 tests pass**, including tests/terrain-signoff.test.mjs
(4 tests, items marked NEW; finisher also ran it standalone:
transect values reproduced exactly - Posada bench 20.93 over
floor -0.24, Crecy 8.34/7.47/6.09/0.02, Bannockburn
3.14/1.92/-0.10, Vaslui 8.95/3.45, max bake-macro dev
0.270-0.286m).

| # | Item | Status | Where |
|---|---|---|---|
| 6.1 | Slope speed/fatigue/charge ratio >=1.5/melee/missile | PASS | terrain-combat s6.1 (10% up x0.78, 20% x0.56, cav down cap 1.08) |
| 6.2 | Crest hull-down <0.3, dead-ground gate, arcing reduced | PASS | terrain-combat s6.2 + terrain-field exposure A/B |
| 6.3 | Wood-edge ambush: hidden, first volley, reveal | PASS (pure) | woods edge-vs-deep + terrain-combat s6.3/s6.4; reveal timing is spotting math, not a live volley sim |
| 6.4 | Deep wood: cav bonus lost, artillery, flat fire cannot target | PASS with note | woods + terrain-combat; artillery reloads x1.8 in dense wood instead of refusing to unlimber (Lane F gap, authored guns never brick) |
| 6.5 | River ford/bridge/deep, AI routes to ford unscripted | PASS | terrain-water-roads s6.5 + terrain-combat s6.5 + pathfind river |
| 6.6 | Marsh/mud cav time+fatigue vs road; Agincourt timing band | PASS (pure) | terrain-combat s6.6/s6.7 marchTime; observer Agincourt 181-390s, England 3/3 |
| 6.7 | Road column time vs field/marsh; rout follows road | PASS, NEW rout leg | terrain-water-roads s6.6/s6.7; NEW signoff test: chooseRoutX bends onto a road causeway through a marsh band (lane x=30). A road 60m away through uniform marsh is correctly not chosen (lateral penalty) |
| 6.8 | Hedge/fence cover %, crossing disorder, cav blocked at hedge | PARTIAL - gap | Fence: terrain-combat s6.8 (34% named, destroyed fence no ghost cover). Hedge gameplay does not exist: parcel hedge scrub is visual only (Lane B), no hedge feature kind, no cav block. Spec s3.4 hedge is unimplemented core, recorded in GAPS; not stretch-ruled-out, needs a lane or an explicit Ian ruling |
| 6.9 | Pathfinding across marsh+river uses ford/road, no circling, direct modifier straight | PASS | pathfind 12 tests incl. unreachable/no-orbit + idle anchor |
| 6.10 | AI terrain: deploy/anchor, cav avoids marsh, artillery crest, historical frequencies | PASS pure, MIXED live | terrain-combat s6.9/s6.10 scoring; observer frequencies below (Crecy/Bannockburn inverted) |
| 6.11 | Transects every battle vs specs | PASS, NEW bake leg | heightmap analytic transects (Agincourt/Plevna/Hastings/Grunwald/Posada/Sarmizegetusa/Targoviste/Crecy/Bannockburn) + terrain-field bake (Agincourt/Hastings/Plevna) + NEW signoff bake transects Posada bench 20.9m over floor, Crecy windmill 8.34>Edward 7.47>Prince 6.09>knights 0.02, Bannockburn schiltron 3.14>knights 1.92>camp -0.10, Vaslui rim 8.95>decoy 3.45; max bake-macro dev <=0.29m. Rovine/Calugareni have no named height transect (flat marsh/floodplain by design; geo tests cover layout) |
| 6.12 | Weather rain/fog/night numbers match briefing | PARTIAL - ruled out | NEW signoff test pins what exists: night cap 78m, fog cap 105m, fog quality x0.68, night x0.6, winter snow surface + slower foot cost, overcast wetness seeding. Rain wetness spread, wind, fire spread, HUD weather chip: ruled-out stretch (GAPS), absent by ruling. Briefing-chip leg therefore not applicable until weather gameplay is un-ruled |
| 6.13 | Perf bake/frame/draw calls | MEASURED, device gate open | NEW scripts/qa-terrain-perf.mjs + signoff perf test; numbers below. Draw calls not measured headless (SwiftShader); Lane B merged backdrop/clouds to 1 call each, terrain+apron+scrub 3 |
| 6.14 | Regression idle/heading, square twist, facing on slopes, dead on slope | PASS | movement-units + animation-units suites in gate (idle ceilings, facing vs velocity, dead frozen bit-identical); observer stuck=3 episodes total, all Vaslui missile/cav, none NaN |

Missing A/B items added by Lane G: 6.7 rout-road, 6.11 bake
transects for 4 battles, 6.12 weather numbers, 6.13 perf log.
Recorded as gaps with reason: 6.8 hedge gameplay (unimplemented),
6.12 rain/wind/fire (ruled-out stretch).

## Observer seeds (AI-vs-AI, post-Lane-F)

Method: scripts/qa-observer-games.mjs, OBS_SHOTS=0, cap 900 sim-s,
sample 10s, seeds 1/2/3, 6 battles, exit 0. Definitions as in
docs/qa/observer-qa.md (stuck/circling 60s windows, stall = longest
zero-casualty stretch after first casualty). Side A first-listed.
Pre-F comparison is observer-qa.md (main b92bd83 + 965ad72 smoke);
Bannockburn/Crecy have no pre-F observer row.

| Battle | Seed | Winner | t (sim-s) | Men A->end | Men B->end | Cas A+B | Stall | Stuck | Circling | NaN/err |
|---|---:|---|---:|---|---|---|---:|---:|---:|---|
| Agincourt | 1 | A England | 218 | 614->542 | 791->558 | 72+233 | 0s | 0 | 1 | no |
| Agincourt | 2 | A England | 390 | 614->513 | 791->592 | 101+199 | 30s | 0 | 5 | no |
| Agincourt | 3 | A England | 181 | 614->550 | 791->632 | 64+159 | 10s | 0 | 0 | no |
| Hastings | 1 | A Saxon | 600 | 519->386 | 651->424 | 133+227 | 10s | 0 | 13 | no |
| Hastings | 2 | A Saxon | 526 | 519->390 | 651->398 | 129+253 | 80s | 0 | 15 | no |
| Hastings | 3 | A Saxon | 420 | 519->380 | 651->385 | 139+266 | 80s | 0 | 12 | no |
| Vaslui | 1 | B Ottoman | 720 | 644->411 | 832->500 | 233+332 | 40s | 1 | 1 | no |
| Vaslui | 2 | B Ottoman | 720 | 644->420 | 832->523 | 224+309 | 40s | 1 | 1 | no |
| Vaslui | 3 | B Ottoman | 720 | 644->360 | 832->515 | 284+317 | 10s | 1 | 23 | no |
| Plevna | 1 | A Romanian | 344 | 781->315 | 552->140 | 466+412 | 20s | 0 | 3 | no |
| Plevna | 2 | B Ottoman | 840 | 781->214 | 552->199 | 567+353 | 70s | 0 | 10 | no |
| Plevna | 3 | B Ottoman | 840 | 781->294 | 552->158 | 487+394 | 50s | 0 | 14 | no |
| Bannockburn | 1 | B English | 111 | 446->313 | 680->541 | 133+139 | 0s | 0 | 0 | no |
| Bannockburn | 2 | A Scots | 135 | 446->317 | 680->517 | 129+163 | 0s | 0 | 0 | no |
| Bannockburn | 3 | B English | 116 | 446->315 | 680->536 | 131+144 | 0s | 0 | 0 | no |
| Crecy | 1 | B France | 352 | 664->362 | 906->610 | 302+296 | 30s | 0 | 5 | no |
| Crecy | 2 | B France | 520 | 664->352 | 906->571 | 312+335 | 10s | 0 | 45 | no |
| Crecy | 3 | B France | 388 | 664->317 | 906->613 | 347+293 | 10s | 0 | 19 | no |

18 games, 0 failed (unresolved/NaN/errors/timeout), stuck
episodes 3, circling episodes 167.

Finisher verification: table arithmetic checked (men deltas =
casualties every row; stuck 3, circling 167 totals match);
pre-F comparisons checked against docs/qa/observer-qa.md.
One seed re-run headless on merged main 352df8b (OBS_ONLY=
bannockburn, seed 1, OBS_SHOTS=0): reproduced the table row
exactly - winner B, t=111s, A 446->313, B 680->541, cas
133+139, stall 0, stuck 0, circling 0, no NaN/errors. The other
17 rows are as recorded by the killed agent (source JSON lost in
the restart), supported by determinism + arithmetic + pre-F
cross-checks but not individually re-run by the finisher.

Findings, directional vs pre-F:

1. **Nothing crashed, hung or NaN'd.** Longest stall 80s
   (Hastings s2/s3, after the main fight). No unresolved-at-cap;
   Plevna 840s is its objective clock, Vaslui/Hastings timers as
   before.
2. **Plevna flipped and lengthened.** Pre-F Ottoman 3/3 at
   188-429s, first rout t=20 before contact. Now Romanian s1 win
   at 344s, Ottoman s2/s3 at 840s with 50-70s stalls and
   10-14 circling episodes (pre-F circling 0). Exposure/works
   cover + AI terrain made the redoubts holdable and the assault
   survivable; the tail is two broken armies milling. Balance
   lane call, not a bug fix here.
3. **Agincourt England 3/3** (pre-F 2/3, s2 France), cheaper
   (64-101 English cas vs 103-130). Mud + exposure + stakes
   favour the defence more. Historical direction, watch
   one-sidedness at larger n.
4. **Hastings Saxon 3/3** (unchanged winner, historical
   inversion stands), but Norman break now happens before dusk
   in s2/s3 (526/420s vs 600 timer) and circling rose 5-9 to
   12-15 (William's household milling 270-410s). Slope speed +
   crest exposure strengthened the wall.
5. **Vaslui still one-sided, longer:** Ottoman 3/3, now all by
   720s adjudication (pre-F s2 was decisive at 350s), stuck 1
   per seed (pre-F 0; Sipahis s1 390-520s, Ottoman
   Archers s2/s3 500-620s - late-battle missile/cav with a far
   destination, path <=5m; same class as pre-F Test stuck).
   Circling s3 23.
6. **Crecy France 3/3 and Bannockburn England 2/3 are
   historical inversions** with no pre-F observer baseline.
   Crecy English lose 302-347 of 664 despite slope/stakes/
   longbows; circling 45 in s2 is longbowmen milling
   (path 40-75m, net 0-5m, repeated 60s windows) - screen-plan
   range-band oscillation and/or terrain-shift churn, the same
   missile-milling class as pre-F, amplified. Bannockburn
   resolves in 111-135s every seed - schiltrons break or win
   fast, no stall/circling. Both flagged for balance; no
   retuning in this lane per instructions.
7. **Sim cost profile** (perfMs deltas, page CPU under load,
   relative only): movement+separation dominate medieval
   battles, Rapier physics dominates Plevna (158-477s of
   240-701s page CPU), aiMorale (incl. terrain scoring) is
   small (0-33s). Low-load seed-3 games ran 220-826ms page CPU
   per sim-second. Not a device frame number.

## Screenshot sweep

scripts/contact-sheet.mjs per docs/VISUAL_QA.md (example.com route
interception from dist/, quality=low, paused at start), output
docs/qa/contact-sheet/terrain-g/ (gitignored). The VM restarted
mid-sweep and two captures fell back to CDP after 90s canvas
timeouts (Crecy/Grunwald unit/start, HUD in frame); sweep resumed
with CS_ONLY subsets into the same directory.

Finisher eyeballed the sheet independently (all 13 start frames
at full size + feature/unit frames): **Agincourt is missing** -
13 ids shot (11 historical + siege + custom), not 14 as first
drafted; Sarmizegetusa has 17 feature frames from duplicate
resumed runs. Feature closeups are mostly building closeups, so
crest/ford/wood-edge closeup coverage per spec s4 is thin.
Agincourt terrain visuals therefore rest on the observer runs,
transect tests, and the visual-fix lane's Agincourt before/after
shots, not this sheet - named gap, not papered over. Findings
below confirmed by finisher unless marked reconciled.

Reconciliation with merges after the shots (finisher): Plevna
slabs (finding 2), shallow-prism houses visible in every feature
frame, and teal river / bright road tone (finding 6 in part)
were fixed by visual-fix b320686 (parapet ribbons facing
attackers, era houses, desaturated river with tucked edges,
toned road) with its own before/after proof; portrait HUD
overlap + mobile start framing (finding 8) were fixed by
QA-B-fix fe6a0e5 with geometry tests. Those defects are CLOSED
by those lanes and are not open findings of this sign-off; this
sheet predates them and cannot re-verify them.

Ranked findings:

1. **Rovine house on the river (FIXED by finisher).** Building
   at authored (122,140) sat on the Lane D river ribbon, plinth
   bridging the water (rovine-feature-2.png, unambiguous). The
   killed agent claimed the fix but it was absent from the
   worktree; finisher moved it to x=98 (west bank, clear of the
   channel) and regenerated the data-snapshot rovine hash
   (68479cdce5b1c7e3 -> 6ad9b1c83a2ce14a). Flagged:
   src/data/battles/rovine.ts is data-lane owned, minimal change.
   Not re-shot; geometry is arithmetic (river centre ~x125 at
   z=140, width ~10.5; house now spans x89-107).
2. **Plevna earthwork slabs - CLOSED by visual-fix b320686**
   (terrain-following parapet ribbons). Present in these shots
   (plevna-start/unit), fixed after; not an open defect.
3. **Marsh edges read as hard dark discs** (Rovine two
   overlapping blobs, Calugareni, Vaslui, Hastings foot).
   Polygon wetness gradient exists in the bake; the splat edge
   is still too abrupt at tactical zoom. Cosmetic, Lane B
   follow-up.
4. **Tree tips through roofs** (Crecy copse house, Grunwald
   Stębark pines). Tree placement has no building-footprint
   exclusion. Cosmetic.
5. **Hedge scrub reads as flat green ellipses** from above
   (Grunwald/Crecy/Plevna parcel edges); parcels very
   rectangular. Cosmetic, Lane B.
6. **River ribbons straight-edged, hard banks** (Posada,
   Hastings stream, Rovine); road crosses the Hastings stream
   with no visible ford/bridge deck. River/road TONE fixed after
   the shots by visual-fix b320686 (centreline wiggle added);
   bank geometry remains Lane D follow-up if Ian wants it.
7. Clean: no sunk/floating houses or towers anywhere (plinth
   rule holding, incl. Sarmizegetusa terraces), no unit standing
   in a building/river at start, no backwards mass formations,
   banners upright, woods canopy+trunks coherent, apron seam not
   visible in any start frame, Targoviste night camp readable,
   schiltron square clean. Slope relief reads weakly at the
   sheet's pitch/zoom (Hastings/Sarmizegetusa) - shading is
   there, the angle hides it; Ian's eye at play zoom is the test.
8. Portrait HUD overlap / mobile start framing: not in this
   desktop sweep; CLOSED by QA-B-fix fe6a0e5 after the shots
   (zero overlaps measured, geometry tests in gate).

## Perf (headless VM CPU only - device gate open)

scripts/qa-terrain-perf.mjs (node, bake exactly as
bakeCurrentTerrain, min/median of 3; A* worst of 4 cross-map
routes x foot-40/mounted-24), loadavg ~1.2-1.6 at start, two runs:

- Bake: 51-233ms min-of-3 across 14 scenarios (worst Crecy
  233, Vaslui 217/145, Bannockburn 187-194, Sarmizegetusa
  153-182; siege 51, Grunwald 57-99). Spec s5 device budget
  <150ms: several battles are at/over it on this VM CPU.
  **Device risk until Ian retests** - battle-load hitch, not
  frame cost. No bake >1s.
- A* worst cross-map (488m diagonal, width 40): 26-220ms
  (Sarmizegetusa 168-220, Bannockburn 58-96 expansions 34k,
  Agincourt 44-46 expansions 39k, Posada 67-74). Typical orders
  are shorter and direct-shortcut when clear; AI re-orders reuse
  a 3s cache. But search is synchronous on order issue - a
  worst-case order can hitch a frame hard on device. Spec s5
  2ms/frame queue does not exist yet. **Flagged device risk.**
- Grids: 3.2MB per bake, cached per scenario object.
- Sim step: observer perfMs above; movement+separation bound,
  physics at Plevna. SwiftShader fps is not reported as a
  number here - it would be fiction. Frame/draw-call cost on
  device is unmeasured.
- Finisher re-run on merged main (loadavg 3.0 at start, VM just
  restarted, parallel lanes active): bake min-of-3 186-968ms,
  worst A* 324ms - 3-5x the numbers above, load-inflated and
  not comparable as absolutes. Load-independent parts match:
  grid 3176KB every battle, A* expansions Bannockburn 34,252 /
  Agincourt 38,773 (doc: ~34k/~39k). Bake/A* wall times on this
  VM swing with neighbours; the device gate is the only
  meaningful absolute.

## Honest remaining gaps

- Hedge gameplay (s3.4/s6.8): cover/crossing/cav-block absent;
  scrub is visual only. Needs a lane or Ian ruling.
- Weather gameplay beyond fog/night caps (rain wetness, wind,
  fire spread, HUD chip): ruled-out stretch, absent by ruling.
- Stretch ruled out next iteration (unchanged): forest/building
  fire spread, building garrisoning, ice crack risk, demolition,
  seasonal leaf simulation, vault animations, dynamic
  tracks/trampling.
- A* synchronous spikes + bake at/over 150ms on VM CPU; no
  pathfinding queue/budget.
- Balance inversions Crecy France 3/3, Bannockburn England 2/3,
  Hastings Saxon 3/3; Plevna/Vaslui long tails (840/720s) with
  milling; missile/screen circling amplified (Crecy 45).
- Artillery dense-wood/marsh reload penalty, not unlimber
  refusal. AI redeploy conservative; authored deployments mostly
  stay. Threat stamp bends around stacked zones, crosses wide
  weak ones (cost-correct).
- Visual cosmetics still open: marsh disc edges, hedge
  ellipses, tree through roof, straight river banks, very
  rectangular parcels. Closed after the shots by other lanes
  (not open): Plevna slabs, house proportions, river/road tone
  (visual-fix b320686), portrait HUD / mobile framing
  (QA-B-fix fe6a0e5).
- Agincourt missing from this contact sheet; spec s4
  crest/wood-edge/ford closeup coverage thin (feature frames
  are mostly buildings).
- terrain-field.ts 1193 lines over the 1000 size-fail line
  (check-imports report-only); coordinator call, pre-existing.

## What still needs Ian's device retest before any parity claim

Spec s7 parity claim requires all of: A-F merged (done), A/B
1-14 green (done except 6.8 hedge + 6.12 ruled-out weather,
above), observer results (done, 18 games), **and Ian device
retest (not done)**. Specifically on iPhone 17 + 16-inch MacBook:

1. Battle-load hitch: bake 51-233ms VM + scene build - does
   Hastings/Plevna/Crecy load feel instant or stutter?
2. Order hitch: long move orders across woods/marsh/river
   (worst A* 220ms VM synchronous) - tap-to-order latency,
   formation-drag preview smoothness.
3. Frame rate in a large melee (Grunwald/Crecy) at play zoom,
   quality settings he actually uses; tree/splat cost on GPU.
4. Slope/wood/river readability at play zoom (sheet angle hides
   relief): Hastings crest, Agincourt funnel, Plevna redoubts,
   Posada gorge - does ground read as ground?
5. Exposure/cover readout + named ground in HUD while playing;
   AI anchoring/rout behaviour felt, not just observed.
6. Mobile: portrait HUD + start framing (QA-B-fix landed
   fe6a0e5, headless-verified only); tap order through
   marsh/ford preview tooltip legibility on device.

Until then the honest claim is: **terrain core A-F implemented
and verified headless; parity not claimed.**
