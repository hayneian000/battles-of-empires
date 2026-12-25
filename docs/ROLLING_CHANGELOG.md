# Rolling changelog

## Dec 24, 2026 - review batch (agent/review-dec24, NOT live; Ian reviews first)

25 lanes merged from base 64ebda3: T1 fixed 1/20 timestep with render
interpolation; T2 morale (winningMelee/recentKills) + tiered
threat-contact flank/rear (T2 proximity threatRead dropped);
playtest bugs (withdraw home, named square advisor, WebGL panel,
Ctrl+A, fixed HUD geometry, dev-text scrub, no sultan-tent ring,
Targoviste alarm waking/hunting waves); tuning-longer cascade
damping (observer UNVERIFIED - pure-model A/B only, see
docs/qa/tuning-longer.md); Agincourt readability + filled
schiltron; tray shrink/mobile pin; pather around placed works;
stat card + compact panel; FAW arc discipline; flag rim/canopy/
square ground contact; selection markers every man; artillery
deployment dressing; cavalry overruns guns; rout flee/rally gate/
pursuit; debug overlay default-off; riderless horses cap/flee;
cavalry gallop speed; scaling bench; bug ledger + test audit;
AI posture attack-by-default/defender holds; design UI camera
tray/aggregate/results; playtest2 against-history/Vaslui/cav-vs-
parapet/no-route/grammar; perf movement bit-identical + FPS fix;
measure4 pacing/Posada n=20x6 (no tuning).
Merge resolutions combined intents (threat tiers + tuning
coefficients, stat-card panel + tray pinning + aggregate,
posture + pursuit/alarm hunting, FAW no-facing-snap in advanceLine,
perf plumbing under new rout/riderless semantics). Baseline:
docs/qa/baseline-dec24.md. Task 5 AI commander NOT started;
ai.ts changes are lane-local (see baseline doc list).
Publish gate: Ian review + device retest; live site unchanged.

## Dec 22, 2026 - parallel-agent batch (Ian dogfood fixes + footage gaps)

Architecture: src/main.ts 4,682 -> 84 lines; 18 owned modules (core, terrain,
heightmap, scene, render, units, orders, combat, movement, morale, ai,
objectives, siege, sim, battle, hud, menu, input, debug). Worktree per agent,
one integrator, docs/OWNERSHIP.md + docs/PARALLEL_AGENTS.md. 14 agent branches
merged this batch.

Ian-reported fixes:
- Run is the player default; walk is a deliberate per-unit toggle.
- Dead troops freeze where they fell (deadFacing, static fall pose, no slot
  following/bob/rotation); riderless horses stand, then wander off grazing.
- Wall archers stand on the wall walk (slab top = WALL_H, parapet/merlons on
  outer edge, on-wall clamp, separation keeps wall height).
- Stairs inside along curtain walls, never in the gate passage; cavalry
  oriented capsule collision vs walls (no clipping into wall face).
- Flag rig: vertical pole, horizontal crossbar, cloth hangs/waves from top
  edge, no roll/skew; routing droop + white flash.
- Right-drag camera tilt (no selection or Alt; formation preview kept when
  selected; middle-drag tilt; right-click always orders).
- Hastings house foundation plinth (floor at max footprint ground, stone
  skirt below min); towers same.
- Terrain apron rebuilt as rings from the map border, same texture/UVs,
  vertex tint fade - no two-color seam. Base rings subtle faction ellipses.
- Hastings Senlac relief: crest ~11m, relief ~10.5m crest-to-foot, slope
  break, marsh/stream foot, height/slope tint + contour banding.

Footage gaps (Empire + Attila reference):
- Per-soldier desync: 4 phase groups per unit, neighbours never share phase,
  idle sway, aim/fire synced.
- Charge/melee dissolution: cohesion/disorder model, engaged units become a
  crowd, routing strings out, ordered lines stay ordered.
- Smoke bank: per-shooter puffs merging to a drifting bank, 8-12s life;
  missile lines default 2 ranks, ragged ends, terrain bend.
- Arrow trails: pooled shader ribbons, dark streak + faint arc ghost,
  longbow signature.
- Thin destination order lines, small selected foot markers, small floating
  banner icons (routing white kept).
- UI diet: bottom-center card strip anchor, top bar into pause sheet, tiny
  unit panel, advisor top-left, overlap geometry tests.

Known owed proof: flag closeup, camera-tilt scripted pointer QA, arrow-trail
screenshot, contact sheet completion (Crecy/Grunwald/Agincourt/test/siege
starts missing - visual-QA agent died in VM restart; 40 before-shots saved).
Balance re-check owed for Hastings relief + thinner lines. Ian device
re-test is the release gate for mobile gestures.

## Dec 22, 2026 - geography batch 2 (field battles; sieges deprioritized per Ian)
Targoviste axis corrected (Vlad raids from north, exits north, Ialomita east,
no palisade), Sarmizegetusa compact summit + sanctuary outside east gate +
circumvallation, Vaslui decoy centre + Szekely + Birlad N-S, Calugareni
Kiraly reserve/Singureni bridge/eastern ford, Posada gorge 32m floor/21m
benches/both ends barricaded, Rovine valley-axis river + Serbian vassals,
Crecy/Bannockburn height profiles. 79/79 tests, numeric height proof.
Owed: Bannockburn river/axis + Crecy guns (medieval.ts owner), balance lane
for added contingents, screenshot sweep. Melee collision/hand-to-hand is
top priority lane in flight.

## Dec 22, 2026 - melee collision framework (Ian top priority)
Individual bodies (foot r=.34, mounted .80, inverse mass), 6-iteration
projection solver 10Hz, weapon-reach contact ring (lance 2.05 spear 1.55
sword .98), push propagation/bulge, charge stall/wrap physical, corpses
stepped over never move, riderless horses soft bodies. Blob 60v60 max
overlap 0.003m 0% interpenetrating (was 0.281m/78%); surrounded 37/40 in
contact all quadrants; thin line penetrated, 6-rank shieldwall stalls.
90/90 tests. Contract: unitContactInfo for combat grind, per-man
facing/pose fields. Owed: browser eyeball + proof clips, combat contact
ranks/animation wiring.

## Dec 22, 2026 - mobile UI diet pass 2 (Ian: cluttered but much better)
Idle auto-fade HUD ghost .13 after 4s coarse-pointer (wake tap swallowed,
never an accidental order), contextual objective, smaller translucent
zones/minimap/cards, overlap fixes, stale help text corrected (run default,
melee mode, formation dropdown, Esc/exit). Battlefield visible portrait
steady 62.7% awake / 91.9% idle, landscape 63.6% / 93.2% (DOM harness).
90/90 tests. Owed: real-app browser lane + Hastings balance on idle VM,
Ian iPhone wake-tap ground truth.

## Dec 22, 2026 - melee contact ranks + charge tuning (Ian top priority)
Contact ranks front fight/2nd thrust-brace/rear fill, weapon variants,
block/flinch/knockdown-getup/death direction, per-man facing/pose, clash
audio, shield litter, edge runners. Charge ranks passed (was broken),
burst gate, stall/wrap, lane-local casualties. Heavy cav vs 2/3/4/6 ranks
cas 14.0/11.6/9.2/5.3 monotonic, 6-rank no rout, flank 1.66x. Cataphract
swords 16.0% cav 2.0%, spears 5.6% cav 12.0%. Grind contactMen
0.27-0.31%/s. Square push 0.33m/60s, per-face fire, AI cav check/breakoff.
103/103 tests. Owed: proof clips (browser starved VM load), movement
pose=sword reach + overhang fold, HUD meleeMoraleRead, art rider poses.

## Dec 22, 2026 - overhang fold + HUD morale + Bannockburn/Crecy geo
Overhang fold: wide foot unit wraps narrow block (48x2 vs 12x8 contactMen
1.58-1.62x at +15s, flank/rear >70%, span 38.5->12.1m, overlap 0.025m;
controls 1.08/1.14). Seek-gate formation discipline added.
HUD morale read: named factor + winning/even/losing on panel and cards,
one vocabulary (27=Wavering), diff-only panel stats.
Geography: Bannockburn ford/pits/burn clearance (no unit in carve, river
does not bisect English), Crecy Welsh behind battles, bombards English only.
112/112 tests, build green. Owed: in-game proof clips (wide/narrow pair,
matched 1v1), balance table, Agincourt cinematic lock awaits Ian approval
of geography/troops gate, deployment phase after quality debt, rank-fire
stretch after melee.
