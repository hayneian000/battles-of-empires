# Terrain Lane F - combat/AI (branch agent/terrain-f)

Spec: TERRAIN_PARITY_SPEC.md s3.1/s3.5/s3.7, acceptance s6.
New pure module `src/terrain-combat.ts` (sim domain) holds the math;
combat/movement/AI/orders/HUD consume it. No merge/publish in lane.

## What changed
- Exposure model replaces cover max(): ray-march over height +
  canopy + coverHeight classifying crest vs works blockers, canopy
  depth block, marsh/mud surface cover, feature-works floor,
  formation multiplier, square density cap (never beats dead
  ground). Flat fire needs terrain exposure > 0.15 to target;
  arcing fire into dead ground lands at x0.5 quality. Destroyed
  fence/gate/wall stamps no longer stop shot. 2Hz pair cache.
  HUD selected panel (compact + expanded) shows named readout from
  the same function the volley math consumes, e.g.
  "Ground: Wood edge · Cover 38% · Woods · Good ground (+4)".
- Slope numbers via slopeAlong (s3.1): continuous speed factor
  (10% up x0.78, 20% x0.56, cav downhill cap 1.08), side-slope,
  fatigue uphill run x(1+6g) / downhill x0.8 / steep rest x0.5,
  charge height-drop-over-30m + grade at contact (no burst up
  >22% or through a crossing), melee height from contact-rank
  centroids +2%/m cap +25%, missile range +0.8%/m cap +20%.
- Sim crossing speeds from bake surface: WATER_SPEED ford/wade/
  deep, ROAD_CLASS track/road/paved/causeway, marsh/mud wetness
  grading, canopy gradient, footprint-sampled (centre/front/
  flanks). Deep water impassable in movement: centre, per-man,
  separation, friendly-avoidance and melee-push guards slide
  along the bank; units placed inside can always leave. Rout
  lanes prefer road/ford/downhill exits. Terrain disorder terms
  (woods/marsh/crossing/side-slope/downhill gallop).
- AI terrain (s3.7): scoreGround/bestGroundNear deployment
  scoring (height, crest, anchored flanks, field of fire, dead
  ground, role canopy ideals, bad-ground refusal). Defenders/
  screens/guns shift pre-contact once to clearly better ground;
  authored works/objective positions never abandoned. Reserves
  wait in dead ground (20s cooldown), skirmishers seek wood
  edge/crest, flank cavalry waypoints + target ground scoring,
  maneuver routes via pather when the direct line is bad ground
  (ford/road/around marsh), retreat points scored. Difficulty is
  the terrain dial (easy ignores, normal 0.65, hard/AI-vs-AI
  full), stated in briefing + custom-setup difficulty note.
- Threat stamp pathfinding: AI orders/repaths pay enemy-threat
  cost (known enemies only, no x-ray; player orders/previews
  never pay). AI detection (flank/square/testudo/screen) reads
  known enemies only.
- Spotting/minimap honesty: concealment extends to bake conceal
  >= 0.28 (reeds/edge), fog/night visibility cap applied, dead
  ground hides enemies with no friendly eye-level LOS within
  320m (4Hz cache). Minimap/render/picking inherit unitVisible.
- Terrain morale: good ground +4 / attacking uphill -4 / caught
  at crossing -6, named in HUD.
- Debug probe additive: __game.terrainAt, __game.coverBetween.

## Evidence
- tests/terrain-combat.test.mjs: s6.1-s6.10 A/B numbers
  (15% slope 100m up 93s/flat 63s/down 55s; charge ratio >1.5;
  crest hull-down gradient + dead-ground gate; wood edge vs deep;
  deep impassable/ford/bridge march; marsh vs road; fence 34%
  named + destroyed no ghost cover; AI crest deployment, anchor,
  reserve dead ground, cavalry marsh refusal, threat detour).
- Observer seeds smoke (headless, cap 600 sim-s): hastings/s1
  winner a t=381s cas 328 stall 70s circling 10 nan=false err=0;
  agincourt/s1 winner a t=194s cas 242 stall 0 circling 4.
  2 games, 0 failed. Circling warnings are mostly archers after
  the main fight; screen/reserve shift cooldowns raised (45s/35s)
  after the smoke, not re-smoked.
- npm run gate:full green: build + tsc + check-imports +
  check-ownership + 279/279 tests.

## Honest gaps
- Artillery in dense wood/marsh reloads slower (x1.8/x1.5) rather
  than a hard unlimber refusal, so authored guns never brick.
- Threat stamp bends routes around stacked beaten zones; a wide
  weak zone is crossed (cost-correct, not orbit behaviour).
- AI redeploy is conservative by design (once/cooldown/threshold);
  authored historical deployments mostly stay put.
- Balance: continuous slope speed + exposure accumulation are
  real shifts on hill battles (Hastings); observer smoke is the
  check, device retest remains Ian's gate.
