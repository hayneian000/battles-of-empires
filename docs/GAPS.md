# Gap ledger

Ian directive (Dec 21, 2026): "Keep closing gaps as you find them. Close them all."
Status: OPEN / IN PROGRESS / CLOSED (with evidence).

## Closed

| Gap | Evidence |
|---|---|
| No test battle front door | Menu leads with Test Battle + `?test` deep link; live-verified desktop+mobile, 0 console errors |
| Collision: no soldier separation | Spatial-hash separation (10 Hz), passage-of-lines, stable slots. Crossing test PASS severe=3 |
| Collision: feature blocking axis-aligned | Oriented rect push-out, tree hash, guns as objects. Wall test PASS, woods severe=0 |
| Collision invisible | Boxes toggle footprints + separation rings |
| Smoke too thin | Pooled SmokeBank (art round 2): musket 18/shot, cannon 130, 1877 thinner; densityAt feeds accuracy |
| Braced spears / charge stat / wedge / stakes / flank-rear / height | x0.2 frontal +16% horse cas; charge/1.25, wedge x1.3; stakes x0.1+22%; melee x1.35/x1.7; height melee/range caps |
| Formation tooltips qualitative | Numeric tips + formation dropdown with one-line numeric effects (manual only, Ian) |
| Fort walls basics | Parapet 55% directional, ladders 1/1.4s, gate HP, breach 900 HP rubble passable+visible |
| Custom AI-vs-AI never resolved | Rout threshold 28% + dusk 720s |
| Mobile controls (Ian) | Generous tap select (78px), tap ground move+marker, tap enemy attack, pan/pinch no accidental orders, pinch zoom/rotate centered, double-tap focus, box-select toggle, 44px targets, tap-for-info, safe areas, portrait+landscape, rotate hint dismissible, fullscreen/orientation lock attempt Android, graceful iOS. scripts/mobile-qa.mjs |
| Mobile deselect (Ian) | Panel X, tap card again, tap unit again, clear-selection button, Esc/click-empty desktop |
| UI blips/stutter (Ian) | HUD diffing (setText/setWidth), card signature gate, selPanel signature gate, minimap 1/3 rate, toast cap 3, CSS containment, no shadows/transitions coarse, HUD 0.3s |
| Compact selected panel (Ian) | Slim default: name/men/morale/state/X, Run/Halt/Fire, formation dropdown, More expands details. No Charge button: attack auto-charges (cav 58m, inf 30m), Charging state word |
| Topbar diet + advisor (Ian approved) | 5 persistent controls; Sound/Quality/Boxes/Restart/Help/Menu/range/advisor toggles in pause sheet. Advisor capped 1/45s, dismissible 3min, toggle; suggestions only - formation/ammo manual (Ian) |
| Range rings (Ian) | Selected ring ammo-aware (round vs canister), effective inner ring 82%, meter+weapon label sprite, multi-select subtle rings, pause-sheet toggle |
| Advantages queue 2 | Mud zone (foot x0.55, mounted x0.35, fatigue x2.4, melee penalties), dynamic woods concealment >55m, road +18% speed, melee AP (falx .65), schiltron formation, directional cover, testudo cap ~87%, walk fatigue .16 |
| Platoon fire + friendly fire | Drill toggle volley/platoon (half shooters ~3x rate), beaten-zone warning + real friendly casualties |
| Siege 2 | Gatehouse capture 15s hold (oil/towers stop, gate opens), boiling oil telegraphed 18s cd, ladder push-off, sector threat W/C/E in objective, defender sally vs guns, rubble visual, wall AI shifts to climbers, siege identity kits |
| Feigned retreat / command friction / banner / ammo / dismount | Feigned retreat order + AI bait/rally; order delay >130m from general capped 2.5s with notice; banner fallen -5 morale nearby; wagon resupply; dismount/remount |
| Faction traits + Red/Blue + points builder | 19 factions doctrine traits wired (morale/reload/charge/melee/quality/ammo/aura/rout), briefing Doctrine section; Red rifle skirmishers+volley discipline vs Blue horse artillery+bayonet; dragoons both; sekban/azap, Ottoman 1877 cavalry, Moldavian horse archers/guard; points builder budget 1800 max16 arty cap3, unit pts on cards |
| Art integration | Path A whole-soldier instancing per unit (art kits, generated kits for all defs), pose by state, equipment cannons/ballista/banners/tents, layered trees, patch ground colors, brighter night, man scale 1.3 |
| 5 added battles | Hastings, Bannockburn, Crecy, Grunwald, Agincourt playable, chapters beside Romanian seven + chronological sort toggle, longbow/arbalest, schiltron, mud/stakes, history with uncertainty labeled |
| Bundle size | Rapier dynamic chunk: initial 842KB (was 2.76MB), physics 2.06MB loads in background, menu interactive first |
| Riderless horse | Horse remains standing, head down, rider falls |
| Spawn overlap | Artillery crew slots widened; baseline re-measure in balance/QA runs |

## Open, ranked

| # | Gap | Severity | Notes |
|---|---|---|---|
| 1 | Balance table final numbers | High | scripts/balance.mjs + docs/BALANCE.md (child batch); tune one-sided scenarios |
| 2 | Full QA script pass all 12+test+siege+custom | Med | scripts/qa.mjs (child batch) |
| 3 | Intent orders / pacing | - | REJECTED by Ian Dec 21: direct orders only, no pause-on-contact |
| 4 | Campaign layer, multiplayer, naval | - | Out of scope v1 |
| 5 | Tree scale / default camera / horse-vs-kits art priority | Low | Ian decisions open; current defaults used |

## Automation boundary (Ian, Dec 21 2026)
Smart automation for high-confidence behaviors only: auto-charge on attack
order, hold volley to effective range (state word), rally countdown,
skirmisher auto-retreat per-unit toggle (default on). Artillery shot type
and unit formation are MANUAL always; advisor/contextual button may suggest
(Form square? / canister?) but player decides.

## Verification notes
- Headless FPS on SwiftShader under VM load not representative of laptop/phone GPU.
- Physics tests + medieval tests in tests/. QA scripts in scripts/.

## Round 3 rolling batches (Ian: publish small verified batches, dogfood)
Definition of done + release gates adopted from TW parity audit
(~/workspace/empire-reference/TW_PARITY.md): behavior + feedback + QA
assertion + proof, or it stays open here. Deployment phase = Phase 1 after
quality debt empties. Geography audit: ~/workspace/empire-reference/GEOGRAPHY_AUDIT.md.

### Batch 1 (in flight Dec 21 2026)
- Facing: all models walked/fought backwards (integration yaw +PI); fixed,
  leg/gallop/melee phase buckets, Roman gladius thrust pose.
- Mobile gestures: pinch taint, double-tap removed, 1:1 pan, twist deadband,
  panel DOM stability, overlay pass-through, card scroll, wheel/trackpad.
- Flags: faction historical flags (England three lions, France fleur-de-lis,
  Scotland saltire, Rome SPQR, Ottoman crescent, Romania tricolour, Union
  Jack...), own outline/pennant/ring, routing white flash 2Hz, toggle.
- Melee mode toggle (M), dragoons default melee; fire-at-will ON default,
  explicit label; exit to main menu + confirm + Esc; zoom min 34->20m.
- Formation drag preview ghost + slot dots + readout + Esc cancel;
  mobile long-press-drag.
- Siege: wall segment graph, stairs, order onto/along/off wall, sealed gate
  (unit sweep), defender reserve AI to threatened segment.
- Combat stall: melee stopAt 11->4.5m centre gap closed, footprint contact.
- HUD: dropdown contained, hint dismiss+remember+auto-hide, advisor
  contained, cards no pts, morale 27 no longer "Ready", melee formation text.
- Geography 1: per-battle height profiles (Plevna redoubt, Agincourt gentle
  rises + funnel woods + labels + Maisoncelle, Hastings crest, Grunwald flat),
  terrain apron + camera bounds, mountains only Posada/Sarmizegetusa/Vaslui.
- QA: docs/QA_PROCESS.md, qa-double, qa-melee-flags, qa-siege-walls,
  gesture/wall unit tests (34 pass).
Open after batch 1: double-QA full pass results, balance table, geography
rest ranked (Targoviste axis, Bannockburn river, Sarmizegetusa sanctuary,
Vaslui/Calugareni/Crecy/Posada/Rovine detail), melee animation desync/contact
ranks, deployment phase (Phase 1), waypoints/guard, replay.

### Batch 1 published: commit 380b160 (Dec 21 2026)
Live verified menu serving. QA waiver (written, per gates): full double-QA
and siege-wall scripted runs timed out under VM load (siege defender loads
PASS; startScenario evaluate hung) - severity S2, revisit next batch.
Ian devices: iPhone 17 Safari + MacBook 16; performance fine on both,
interaction correctness is the blocker. QA targets updated accordingly
(iPhone 17 viewport portrait/landscape, MacBook 16 window sizes).

### FREEZE + queue for architect/integrator (Dec 21 2026)
main.ts edits frozen except integrator while monolith extraction happens.
Queue, in order, as module patches per ownership map:
1. Charge depth integration: ballistics chargeImpact now takes
   defenderRanks + depthFactor + caps 0.30/45 + cav cost by depth, unit
   test monotonic/6-rank/flank/square PASS. Integrator: pass ranks at call
   site, unsaturate speed (speedNow not x1.85xchargeScale), physical stall
   (melee-in-place, push scaled by depth/square, square push ~0), burst
   gate 45m, knockdown visual. Acceptance: CHARGE_DEPTH_TEST.md matrix.
   Defender AI auto-square within 88m is AI-only; player formation manual
   boundary intact - verify no player auto-square path exists.
2. Double-QA full pass A+B (qa-double) + qa-melee-flags + qa-siege-walls
   completion on idle VM; fix failures.
3. Geography batch 2: Targoviste axis, Bannockburn river/axis,
   Sarmizegetusa sanctuary/terraces, Vaslui/Calugareni/Crecy/Posada/Rovine.
4. Melee animation: per-soldier phase desync (4 instanced groups/unit),
   contact ranks, block/reactions, charge state machine, clash audio.
5. Balance table full AI-vs-AI; TW parity re-score after Ian device retest.
6. Phase 1: deployment phase, guard, waypoints, group UI, camera edge scroll.

### Queued stretch (Ian Dec 22, after melee)
Rank-fire animation from Ian Prussian/Napoleon footage
(~/workspace/user/media_library/video/62/622e5ad801ff64ef099c9201698c64b42e322dc754b559f2a413bd3b9feff5ad.mp4):
present/aim/volley smoke, front rank kneels reload, rear ranks fire over,
cycle; per-rank animation states, kneel pose, officer/flag, smoke timing.
Not priority over melee collision/hand-to-hand.
Firing footage 2 (Napoleon massed fire, ~/workspace/user/media_library/video/46/46b9ad82c68ace5706632cf7137b0d7486fd83b95a51693d9b0c6a061f7bb495.mp4):
ripple volley down files, smoke wall builds/drifts, small blue selection
discs, banner icons, red range lines. With rank-fire stretch: ripple
timing, smoke bank density, musket crack layering by distance.

## Terrain parity (Ian go Dec 22, spec empire-reference/TERRAIN_PARITY_SPEC.md)
Core implemented this iteration: Lane A bake/API first alone, then B surface,
C woods, D water/roads, E pathfinding parallel, F combat/AI, G QA A/B.
Lane G sign-off: docs/qa/terrain-signoff.md. A-F PASS headless (B/E/F with
named cosmetics/perf/balance notes); A/B s6 green except 6.12 ruled-out weather
(6.8 hedge closed by agent/hedge-gameplay, pending merge); 18/18 observer games resolved, no NaN/errors.
**No parity claim until Ian's iPhone 17 / 16-inch MacBook device retest**
(spec s7) - bake/order hitch and frame cost are unmeasured on device.
Still open after sign-off:
- Hedge gameplay (spec s3.4/s6.8): IMPLEMENTED on agent/hedge-gameplay
  (authored hedge banks in the 6 parcel battles + custom: cover 0.4
  directional named in HUD, concealment 0.5, crossing x0.45 foot +
  disorder, cavalry charge blocked at intact hedge, gap-preferring
  pather, 3D hedge rows; A/B tests/hedge-gameplay.test.mjs). Remaining:
  parcel scrub away from authored hedges is still visual-only ellipses,
  concealment halo symmetric, observer frequencies not re-run with
  hedges, device retest still gates any parity claim.
- Perf: A* queue + bake cut landed on agent/perf-astar-bake (detail
  docs/changelog/perf-astar-bake.md): orders march a provisional leg
  while the search resolves at 3000 expansions/sim tick (~3.3-5.1ms
  VM CPU, deterministic in sim-time, player priority over AI);
  worst authored route resolves in ~13 ticks, typical cross-map 2-3.
  2000/tick flipped observer seed 1 Agincourt+Hastings vs balance2;
  3000 restored both directions (times still chaos-shifted).
  Bake worst 222 -> 63ms CPU-min interleaved A/B, all 14 scenarios
  <=63ms (under the 150ms budget on VM CPU); grids bit-identical,
  path results bit-identical. Still open: device numbers (iPhone 17 /
  MacBook retest gates any parity/perf claim), grid memory 3.2MB vs
  ~1MB estimate, preview held still stays provisional until the next
  pointermove.
- Balance (observer recheck 2026-12-23 on the combined balance2 +
  perf + ai-objective-fix stack, main b792890, seeds 1-3 all 12 +
  seeds 4-6 on the flipped four, detail
  docs/qa/observer-recheck.md): historical majority 8/12 (balance2
  alone was 12/12). Ai-fix gains hold: Posada king out 3/3
  (47-54s), Targoviste 3/3 tent-struck 33-40s, Calugareni 3/3
  decisive (no 780 adjudication), Sarmizegetusa 3/3 decisive (no
  900-cap unresolved, 884s grind gone); Crecy 3/3 decisive, Rovine
  3/3 survive-timer, Bannockburn 3/3, Agincourt England 2/3. Perf
  path timing (provisional-leg marching at 3000 expansions/tick)
  flipped the assault-side historical winners: Plevna Romanian 1/3
  (2/6 at n=6, three 840s-deadline Ottoman wins), Hastings Norman
  1/3 (2/6, Saxon 600s timer wins with 100-130s stalls), Vaslui
  Moldavian 1/3 and Grunwald Poland-Lithuania 1/3 (both 3/6 coin
  flips at n=6). No tuning applied in the recheck lane: four flips
  from one systemic timing change is not per-battle data work;
  lever is engine/perf-side (path budget / provisional-leg / AI
  queue priority) and needs a coordinator/Ian decision plus a
  full-table re-run. 36/36 resolved, zero NaN/errors; determinism
  re-run identical. Larger n still owed for the coin flips.
  Path-timing lever lane (agent/path-timing-lever, detail
  docs/changelog/path-timing-lever.md): AI hold-until-routed
  (AI units hold position max 2.5 sim-s while their path queues,
  player orders keep the provisional leg; budget unchanged)
  restored Plevna Romanian 2/6 -> 6/6 decisive and Vaslui
  1/3 -> 3/3, Hastings Norman 2/6 -> 3/6 coin flip (wins
  decisive, losses still timer), Grunwald unchanged 1/3,
  Agincourt 2/3 held, controls Crecy 3/3 held and Bannockburn
  3/3 -> 2/3. Queue-fairness/priority variant tried and
  reverted on evidence (Plevna 3/6, Hastings 0/6). Still owed:
  full 12-battle re-run, Hastings wave-sync decision, device
  frame numbers.
- Artillery dense-wood/marsh reload penalty instead of unlimber refusal.
- Visual cosmetics: marsh disc edges, hedge scrub ellipses, tree tips
  through roofs (no building-footprint exclusion), straight river banks,
  very rectangular parcels. Agincourt missing from Lane G contact sheet.
- terrain-field.ts 1193 lines over the 1000 size-fail line (report-only).
Stretch RULED OUT next iteration (explicit): forest/building fire spread,
building garrisoning, ice crack risk, demolition, seasonal leaf simulation,
vault animations, dynamic tracks/trampling, weather gameplay beyond existing
spotting table. Revisit only after core parity claim gates pass.

## Dec 24 review batch (agent/review-dec24, not live)
- Landed unverified-on-device: timestep, morale/threat tiers,
  tuning-longer (observer after-table owed), posture AI, stat card,
  tray/design UI, FAW arc, flags/canopy, markers, arty deploy,
  cav-arty, rout flee, debug overlay, riderless horses, cav speed,
  scaling bench, perf movement, playtest/playtest2 fixes.
  Evidence per item: docs/BUG_LEDGER.md BOE-061/071-095.
- Still open: Rovine inversion + Hastings timer (measure4),
  Posada 47s king-out/army-intact shape, Targoviste 24s raid,
  Plevna 330s/55% attacker-casualty shape, Agincourt Ian gate +
  cinematic lock, full observer table after tuning, Ian device
  retest (iPhone 17) for tray/stat/flags/perf, Task 5 AI commander
  (someone else; branch shared for commander tuning), scorer
  baseline beyond custom battle (docs/qa/baseline-dec24.md).
