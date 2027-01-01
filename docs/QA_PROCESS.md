# QA Process - Battles of Empires

Ian, Dec 21 2026: "Mobile ui is a bit broken and hard to use. Hard to pan
and order troops and it is buggy. Can you double QA it? What can you use to
help the qa process? Also make sure laptop is solid as well"

The lesson: synthetic QA passed while a real finger failed. The old mobile
script dispatched synthetic PointerEvents and `touchscreen.tap`, which
bypass browser touch translation, touch-action arbitration, pointer capture
and scroll/zoom gestures. Double QA therefore means two independent passes
plus unit tests, all asserting on game state, not screenshots.

## Layers

### Tier 0 - unit tests (`npm test`)
Pure modules, no browser: ballistics/physics, combat math, terrain,
medieval roster, gesture classifier (`src/gestures.ts`: tap vs drag vs
press vs pinch-tainted thresholds, pan accumulation, twist deadband, wheel
factors), wall segments (`src/walls.ts`: segment derivation, wall-walk
graph routing, sealed-gate junction sweep for siege + Sarmizegetusa).

### Tier 1 - scenario sweep (`node scripts/qa.mjs`)
Every scenario desktop, briefing, simulate fast-forward, CDP screenshots,
JSON summary, nonzero exit on console/page errors.

### Tier 2 - double QA (`node scripts/qa-double.mjs [live]`)
- **Pass A, automated playthrough:** iPhone 14 profile (390x664 Safari
  viewport, not 390x844 screen) with emulated safe-area insets
  (47 top / 34 bottom), menu -> test battle -> tap select -> formation
  dropdown -> tap-ground move -> panel X deselect -> pause sheet.
  Video recorded (`docs/qa/videos/`).
- **Pass B, adversarial realistic touch:** CDP `Input.dispatchTouchEvent`
  sequences with finger jitter, eased drag velocity, variable timing:
  pan (selection/orders unchanged), small pinch then resting second finger
  (must not tap), pinch-to-pan handoff, touchCancel mid-drag, quick tap on
  selected unit (deselect, not zoom), objective-bar touch pass-through,
  card-strip scroll without selecting, selected-panel DOM stability while
  the battle runs (dropdown under finger), rotate mid-gesture, then a
  seeded 160-gesture fuzz (tap/drag/pinch/twist) asserting invariants:
  no NaN, camera in bounds, no stuck pointers, zero errors.
  Portrait + landscape (750x340, landscape safe areas).
  Frame times (median/p95/max) sampled during volleys + selection churn.
- **Laptop matrix:** 1280x720, 1366x768, 1920x1080 - click select,
  drag-box, right-click order, right-drag facing/width, wheel zoom,
  ctrl-wheel trackpad pinch (gentle), Space pause, G square, Ctrl+1 group,
  Esc deselect, group recall, resize mid-battle. Video at 1366x768.
- Results JSON: `docs/qa/double-qa-results.json`. Screenshots:
  `docs/qa/screenshots/qa2-*.png` via CDP `Page.captureScreenshot`
  (`page.screenshot()` stalls ~85s/shot under SwiftShader - do not use).

### Tier 3 - feature QA scripts
- `scripts/qa-melee-flags.mjs`: dragoon melee vs fire mode (charge to
  contact vs stop at musket range), melee toggle tap in panel, flag
  prominence obvious/off screenshots, routing white-flash sequence.
- `scripts/qa-siege-walls.mjs`: order unit onto gatehouse via stairs,
  redeploy along wall walk, leave via stairs, gate junction unit probes
  (no leak), Esc pause menu + exit-to-main-menu confirm, Roman march
  side view, closest zoom (20m).
- `scripts/mobile-qa.mjs`: older fast layer; keep for live smoke only.
- `scripts/balance.mjs`, `scripts/collision-test.mjs`, `scripts/bench.mjs`.

### Tier 4 - live smoke
Same scripts with `live` argument against
https://hayneian000.github.io/battles-of-empires/ after publish.
Local runs serve `dist/` on 127.0.0.1 and navigate to example.com with
route interception (WebGL domain policy cannot list localhost; Chrome
blocks 127.0.0.1 navigation). Forward original request headers; always
navigate with a trailing slash.

## Tooling available here
- Playwright-core 1.65 + headless Chromium (`~/workspace/browser-fix`,
  WebGL policy file + CONNECT forwarder for egress proxy auth).
- 207 Playwright device descriptors (iPhone 14/Pro Max, Pixel 7, Galaxy
  S24, iPad) - Chromium with mobile UA/viewport/touch, DSF adjustable.
- CDP: `Input.dispatchTouchEvent` (real touch pipeline, partial lifts,
  touchCancel), `Emulation.setSafeAreaInsetsOverride`,
  `Page.captureScreenshot`, `Emulation.setCPUThrottlingRate`.
- Video: Playwright `recordVideo` (webm, finalized on context close).
- State assertions via `window.__game` debug API: `getState`,
  `getCamera`, `selectedNames`, `unitScreenPos`, `unitModes`,
  `debugInput` (pointer count, order log, panel rebuild count),
  `wallInfo`, `simulate`, `forceVolley`, `perf`, `renderInfo`.
- Visual diff: Python PIL + numpy (no pixelmatch locally); calibrate noise
  floor with two captures of the same paused state before gating.

## Limits - read before trusting a green run
- SwiftShader software GL: FPS is a floor, relative only. `quality=low`
  hides shadows/DPR cost. Never gate on absolute fps here.
- No iOS Safari engine exists in this VM. Emulation gives Chromium a
  Safari UA/viewport/touch - not Safari toolbar collapse, rubber-banding,
  page pinch-zoom arbitration (`user-scalable=no` ignored since iOS 10),
  audio unlock, or WebGL context loss. Android Chrome emulation is much
  closer to truth than iPhone emulation.
- Headless touch moves can coalesce; gesture assertions use settle waits
  and state checks, not sub-frame timing.
- **Ian's real device is ground truth for mobile.** A green double-QA run
  means "no known regression", not "feels right on an iPhone".

## Definition of done + release gates (adopted Dec 21 2026, TW parity audit)
Source: `~/workspace/empire-reference/TW_PARITY.md` (48 rows: 15 implemented,
29 partial, 4 missing - waypoints, guard, deployment phase, replay - 4 out of
scope). Round 3 is Phase 0 quality debt; deployment phase is Phase 1 only
after quality debt empties. Re-score matrix after publish + Ian device retest.

A feature is done only with all four legs: (1) behavior both sides + AI,
(2) feedback (state words/numbers/no silent clicks), (3) QA assertion that
fails on regression, (4) proof screenshot/clip desktop+mobile eyeballed.
Missing a leg = half-baked, stays open in GAPS.md.

Release gates, no publish with a failing gate: 1 tsc+unit tests; 2 scenario
sweep zero errors all ids; 3 double-QA A+B + fuzz invariants; 4 Ian
17-report regression list green; 5 proof pack eyeballed; 6 live smoke on
published bundle (verify bundle hash, not page text). Waivers only written
in GAPS.md with severity + revisit date.

Ian regression list (permanent): mobile pan/order, UI stutter, deselect,
selected pop size, no Charge button, formation dropdown manual, ammo manual
+ range ring, flags obvious + routing white flash, dragoon melee mode,
models walk/fight forward all eras, Roman melee, siege wall orders + sealed
gate, exit to menu, fire-at-will default ON, closer max zoom, formation
drag preview + cancel, swords/march/gallop direction in integration.

## Movement + animation thresholds (adopted Dec 22 2026, Ian unit-test lane)

Suites: `tests/movement-units.test.mjs`, `tests/animation-units.test.mjs`,
shared `tests/move-anim-harness.mjs`. Deterministic (seeded phases, fixed
dt). Fidelity (#43 step 6, completed Dec 31 2026): centre+slot steering
is measured in the real game (charge lab / real battles via
`tests/app-harness.mjs` in cav-speed, formation-move, movement-units
and animation-units); the copied steering mirror, its parsed `STEER`
constants and its static sign contracts are deleted. The harness keeps
only real extracted code for formation slots, slotWorld, the pure
collision core (separation/seek/fold/pressure), poseFor and
assignPhaseGroups, plus `makeUnit` fixtures for geometry/pose tests.

### Fast gate vs slow QA split
- Fast (`npm run gate:fast`, every publish): both suites as registered in
  `tests/index.mjs`. Idle-all-14-battles runs 4s per battle at dt=1/30.
  Measured Dec 22: gate 172 tests/34s before, 197 tests (195 pass +
  2 known-bug todo)/79s after; idle-all-14 is ~28s of the increase.
- Slow (`BOE_SLOW_QA=1 node --test tests/movement-units.test.mjs`):
  idle-all-14 at 20s per battle (~2min), ceilings not asserted (rates
  printed for trend), plus Tier 1-3 browser QA above for anything visual.
  Run slow before a release that touches movement/animation, and whenever
  a ceiling below is tightened.

### Thresholds: target vs current ceiling
STRICT = correct today, tight bound in fast gate. CEILING = known-bad
measured Dec 22 2026; fast gate asserts current + margin so it cannot
silently worsen. A ceiling is a tripwire, not approval - fix the cause,
then tighten the ceiling toward target in the same commit.

| Check | Target (FAIL if missed, once fixed) | Current / ceiling in fast gate |
|---|---|---|
| Idle isolated unit, 10s, all formations | centre/man displacement, path, heading turn all < 0.01m/rad | STRICT, measured 0 |
| Idle pair at dressed spacing, 10s | no shouldering, no jitter (< 0.01m) | STRICT, measured 0 |
| Idle all 14 battles, deployed, no orders | centre displacement < 0.5m, man path p95 < 1m, heading turn p95 < 1rad over 20s | CEILING per battle in suite (4s), re-measured after circles fixes Dec 22: centres 0 except feature-ejected (<=5.2m), path95 up to 34m in stacked spawns (posada), turn95 inflated by heading flips on cm oscillation. Agincourt/rovine/calugareni/hastings/custom measure exactly 0. Remaining cause: men-level separation-vs-slot jitter where deployments overlap or dress into features; idle centres no longer shoulder/orbit. |
| Coincident men in separation solver | displacement <= maxCorrection (0.6m foot) per call | FIXED Dec 22 (circles lane): unit split direction; measured max fling 0.6m. Square/schiltron slots no longer duplicate corners. Strict tests in movement-units. |
| slotWorld formation depth | rear rank (local +z) behind front rank, banner back slot behind unit | FIXED Dec 22 (circles lane): slotWorld + mirrors (combat extent, input preview, render footprint/contact dir) flipped to local +z = rear. Strict tests in movement-units. |
| Ordered move settle (60-80m, walk/run, foot/mounted) | arrives, centre within arrivalRadius+0.5m, men slot error p95 <= 0.4m, speedNow < 0.3 | STRICT, measured slotErr95 0.00 |
| Ordered move path efficiency | centre path / straight <= 1.06 | STRICT, measured 0.96-0.97 (arrival radius stops short) |
| Per-tick speed caps | centre <= def.speed x runMult x 1.12; man <= slot formula bound | STRICT |
| Reverse move (dest behind) | total turn < 1.6pi rad, bearing flips <= 2, arrives < 40s | STRICT, measured 3.14rad / 0 flips |
| Casualty slot reassignment | unique slots, front rank refilled, slot error p95 <= 0.45m, travel p95 <= width+6m, path crossings <= 2% | crossings CEILING 14% (measured 7-11%: centre-out greedy nearest-slot is not optimal matching); rest STRICT |
| Passage of lines (friendly through friendly) | post-solve overlap < 0.12m, both arrive | STRICT, measured 0.005m |
| Facing vs velocity (walk/run/charge/melee/rout, 6 era bands) | < 25deg after alignment transient; charge < 17deg; seek never steps inside body contact, settles on weapon ring +-0.25m | STRICT |
| Unreachable dest behind building | no tunnel, no orbit (bearing flips <= 2), late path < 2m/10s pressed on face | STRICT, measured 0 flips, 0.00m |
| Timestep invariance dt 1/30 vs 1/60 vs 1/120 | centre/men-centroid outcome delta < 2.5m, settle delta < 2s, facing delta < 0.2rad; melee man delta p95 < 1.2m | STRICT, measured <= 0.04m. Note speedNow lerp is per-tick, not dt-scaled: speedNow itself is not invariant, position is. Game substeps cap at 1/30 (main.ts), so 1/30 is the coarsest real dt. |
| Determinism | same seed + unit ids = bit-identical outcome | STRICT |
| Pose legality | every def x state/engaged/speed combo (4,212) in legal set; routing/engaged/moving/stationary rules; transitions only along allowed graph | STRICT |
| Cycle frequencies | render cycleW == art POSE_FREQ per pose; charge == gallop freq; static poses have no cycle | STRICT |
| Phase sign | bucket = floor(+battleTime*w/2pi*groups)%groups; group phase (bucket+g)/groups; march/rout hip legL=-s*A | STRICT contracts (sign flip = red) |
| Foot sliding ratio (matched stride speed / ground speed) | 0.75-1.33 all gaits | run 1.00 STRICT in band (march pose tuned to run, the default gait); walk 1.95 CEILING 2.2, rout 2.06 CEILING 2.4. Cause: cycle frequency fixed per pose, not speed-scaled. |
| Desync floor | no adjacent men share a phase group (>= quarter-cycle apart), each group > 12% | file neighbours STRICT 0 same; rank neighbours CEILING 12% same (measured 0-8%: slot dressing jitter makes slotX columns near-unique, defeating grid rank forbidding in assignPhaseGroups) |
| Dead frozen | fall pose static, deadFacing captured once, deadT caps at 1, corpses excluded from solver/steering, body position bit-identical while unit moves | STRICT |
| Pause/speed clock | paused = zero sim time + frozen phase bucket; speedMul scales sim+anim; substep <= 1/30 at speedMul 0.5-4; bucket never backward/skipped | STRICT |

Red-green proof (Dec 22 2026, not committed): breaking idle steering
(`m.x += dx/d*st` -> `-=`) and facing/phase signs (`slotWorld` rotation
sign, render phaseBucket sign) each turn the suites red; restoring turns
them green. Re-run this proof whenever the harness mirror or contracts
change.

## Test rules: one rule each (Issue #43, Ian Dec 31 2026)

Goal: when a test fails or changes, a reviewer can tell why from that
one test. A change to one part of the game breaks only the tests about
that part.

1. One test checks one rule, and its name says the rule in plain words.
2. Use the smallest setup that shows it: a plain function first, then a
   few units, then a whole battle only if the rule is about whole
   battles.
3. Check what the game does, not how the code is written. Do not read
   game source as text, and do not run code cut out of the game, when
   the real game can be loaded (`scripts/replay-headless.mjs` runs it
   without a browser, `tests/app-harness.mjs` in Chrome).
4. Set up the situation directly. Do not wait for a battle to happen
   to reach it.
5. A failure message gives the expected and actual values.
6. Data checks print plain rows a reviewer can read ("Line Infantry
   morale 74 to 80"), not fingerprints. Any changed number must still
   fail the check.
7. One file covers one subject, so unrelated changes do not collide
   in the same file.
8. Historical battles share the one set of rules (docs/DIRECTION.md):
   they must load and run, but no test protects their balance, layout
   or briefing wording.

Replacing a test, in every PR:

- Tests or docs only; no `src/` change rides along.
- List each old test and the new test that replaces it.
- For each replaced test, break the rule in a throwaway copy and show
  the new test fails; say in the PR what was broken.
- No rule loses its check. A test that protects nothing is listed for
  Ian, not quietly deleted.
- The Checks run is not slower than before.

### Good example

`tests/regiment-breaking.test.mjs` (Issue #18): each test names one
rule - "quick losses rout a line regiment: 55% in 30s", "gradual
losses hold: 60% over 5 minutes still standing at 40%". The setup is
the smallest that shows the rule: it feeds casualty rates straight
into the real `lossShockStep`/`moraleTarget` functions, no battle
needed, and failures print the actual morale and rout time. A morale
change breaks these tests; a change to orders, screens or data does
not. (Its last "wiring" test reads source text - that is the old
pattern rule 3 replaces, kept only until a behaviour test covers it.)
