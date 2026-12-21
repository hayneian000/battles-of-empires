# Gap ledger

Ian directive (Dec 21, 2026): "Keep closing gaps as you find them. Close them all."
Priority order: core test battle, siege test, advantages, art integration,
12 historical battles, polish. Status: OPEN / IN PROGRESS / CLOSED (with evidence).

## Closed

| Gap | Evidence |
|---|---|
| No test battle front door | Menu leads with Test Battle + `?test` deep link; live-verified desktop+mobile, 0 console errors |
| Collision: no soldier separation, units pass through each other | Spatial-hash separation (10 Hz), unit footprint passage-of-lines, stable slot assignment. Crossing test PASS: worst severe overlaps 3, units crossed (u0 x=18, u3 x=-25) |
| Collision: feature blocking axis-aligned, ignored rotation/gate/trees | Oriented rect push-out for wall/building/tower/tent/supply/gate, tree-trunk spatial hash, unit centers blocked, guns move as objects. Wall test PASS: deepest centre z=-85 vs wall z=-92. Woods PASS: severe=0 |
| Collision invisible to player | Boxes toggle: unit footprints + separation rings, live screenshot |
| Smoke too thin | Volley 95+45 particles, cannon 75, life 11-13s, drift/billow, cap 9000, size 3.6 |
| Braced spears missing | Frontal charge x0.2 + 16% horse casualties, melee vs mounted x1.6, vs infantry x0.9 |
| def.charge dead data, wedge no effect | Charge scale = charge/1.25 clamped, wedge x1.3, downhill x(1+0.03/m) |
| Stakes did not stop cavalry | Charge x0.1 + 22% horse casualties when defender behind stakes |
| Flank/rear melee morale-only | Melee x1.35 flank, x1.7 rear |
| Height: no melee/range effect | Melee +2%/m cap +25%, range +0.8%/m cap +20%, shot quality cap widened +30%/-25% |
| Formation tooltips qualitative/wrong | Numeric tips; square fire 34%, column fire 40% +12% march, loose melee x0.75 |
| Fort walls: no wall-top garrison, firing-down, ladders, breach | Siege Test: parapet archers (55% cover, height in quality/range/melee), ladders 1 man/1.4s defenseless climbers, gate forcing with HP in objective, artillery breach (wall 900 HP, damage stage, rubble passable). AI-vs-AI resolved t=157s, ladders + wall-top attackers observed, 0 errors |
| Custom AI-vs-AI never resolved | Rout threshold 28% + dusk decision at 720s. Custom resolves winner=a t=720 |
| Mobile camera cut off own army | Portrait pull-back x1.55, objective bar offset |

## Open, ranked

| # | Gap | Severity | Batch |
|---|---|---|---|
| 1 | Art integration: flat terrain, cone trees, tiny troops, umbrella tents, near-black night (art lead in empire-art, feedback pending) | High | Art |
| 2 | 5 added battles not built: Hastings 1066, Bannockburn 1314, Crecy 1346, Grunwald 1410, Agincourt 1415 (research done: empire-reference/BRITISH_FRENCH_BATTLES.md) | High | Roster |
| 3 | Balance table incomplete: per-scenario AI-vs-AI + player win/lose evidence for all 7 + siege defender route | High | QA |
| 4 | Full QA script (scripts/qa.mjs) not completed against real game | Med | QA |
| 5 | Mud zone (Agincourt), dynamic woods concealment, road speed bonus, melee AP, schiltron, directional cover, testudo stack cap, walk fatigue (advantages audit queue) | Med | Advantages 2 |
| 6 | Feigned retreat order, command friction, banner events, ammo/resupply, dismount (medieval battles) | Med | Roster |
| 7 | Platoon fire not a separate drill; friendly-fire warning on orders into beaten zone missing | Med | Core |
| 8 | Siege: gatehouse capture/oil, ladder push-off, sector threat indicators, defender sally AI, breach rubble visual | Med | Siege 2 |
| 9 | Baseline spawn overlap pairs=340 at t=0 (settles to 0-8 by t=10; cause unidentified) | Low | Core |
| 10 | Bundle 2.75 MB (Rapier WASM inlined), load time on slow connections | Low | Polish |
| 11 | Cavalry horse disappears when rider falls | Low | Polish |
| 12 | No campaign layer, multiplayer, naval (out of scope v1) | - | - |

## Verification notes

- Headless FPS 10-19 on SwiftShader under VM load; not representative of a laptop GPU.
- Physics tests 15/15 (tests/). Collision/siege/live scripts in scripts/.
