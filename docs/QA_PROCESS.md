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
