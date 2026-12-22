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
