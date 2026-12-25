# Test audit + gate definitions (lane P, Dec 24 2026, base 64ebda3)

Companion to docs/BUG_LEDGER.md. Counts below were measured on base
64ebda3; this lane adds 2 suites / 14 tests. No coverage percentage is
claimed anywhere in this file: there is no instrumentation in the
repo, tests import TypeScript via node type-stripping, and a made-up
% would be worse than none. What is reported instead: suite/test
counts, which src files tests actually import and execute, which
they only grep, and which they never name.

## Counts (honest)

| Measure | Base 64ebda3 | After lane P |
|---|---|---|
| Test suites (tests/*.test.mjs, glob-discovered) | 58 | 60 |
| Static test() call sites | 491 | 505 |
| Runtime tests | 506 (gate record in 64ebda3/84ed96d commit msgs) | 520 expected if all pass |
| Test code | 12,487 lines | +~260 |
| src files / lines | 82 files, 34,563 lines | unchanged (docs+tests lane) |
| Browser QA scripts (scripts/qa*.mjs) | 28 | unchanged |
| Suite floor in scripts/run-tests.mjs | 30 (stale: discovery could lose 28 suites silently) | unchanged - integrator to raise to 60 |

Runtime > static because several suites generate tests in loops
(e.g. walls.test.mjs: 3 call sites, 6 runtime tests). Zero todo/skip
tests at base. Zero CLOSED bugs in the ledger is a proof-process
finding, not a test-count finding.

## What tests actually execute vs grep vs never name

- **Imported and executed (39 of 82 src files):** the pure modules -
  ballistics, behavior, command, visibility, gestures, walls,
  earthworks, deployment-core, engine-lod, flags, heightmap,
  terrain-field, terrain-combat, woods, pathfind, contracts/events,
  cinematic, art/{art,equipment,kits,reload,reload-pose,trails,
  terrain-surface}, and the data tables (registry, factions, points,
  custom, arena, map-format, unit-stats, units/*, weapons/*).
  Battle data files are executed indirectly via tests/data-helper.mjs
  glob + registry builder (same builder as the app).
- **Named only in static-contract greps / extracted mirrors (never
  imported):** hud (12 suites name it), combat (9), movement (7),
  ai (7), render (6), menu (5), input (4), orders (4), units (4),
  morale (2), scene (2), core (2), battle (2), sim (1). These are
  the largest files in the repo (hud 2,292 lines, movement 2,223,
  combat 1,872, scene 1,831, ai 1,375, render 1,206). Their logic
  runs only in browser QA / observer games, not in the fast gate.
  Mirrored steering in tests/move-anim-harness.mjs is the known
  risk: constants are parsed from src and sign lines pinned, so a
  sign flip fails, but a refactor that moves those lines breaks the
  mirror contract instead of the behaviour.
- **Never named by any test at base:** src/siege.ts (363 lines, wall/
  earthwork order guards), src/audio.ts, src/art/smoke.ts,
  src/art/geo.ts, src/data/define.ts, src/data/types.ts (types only),
  weapons/ancient+artillery (tiny tables, executed via weapons
  index). Lane P pins siege guards + segment-id namespaces in
  tests/invariants-integration.test.mjs; audio/smoke/geo remain
  visual/browser-only.

## Domain audit

| Domain | Strong (executed, invariant-style) | Weak / gap | Ledger |
|---|---|---|---|
| Movement | movement-units (18) + idle-circles (9) + formation-move (12) + collision (11) + pathfind (12): idle STRICT, settle, speed caps, dt-invariance, determinism, coincident fling, slotWorld | Centre/slot steering mirrored, not executed; stuck/circling episodes in observer games have no gate (ceilings only); walk/rout foot-slide ceilings 1.95/2.06 | BOE-032..034, 066 |
| Combat | combat (20) ballistics bands, charge-lab (11), earthworks (12) LOS/cover/one-strike, terrain-combat (9), hedge (6), pikes (7) | combat.ts itself grep-only; no battle-duration/shape band test, so 2-min collapses pass every gate; flank-vs-steady+general unrouted | BOE-060, 061, 062 |
| Morale | hud-morale (7) vocabulary, target-ammo-general (18) rally/general/army-collapse pure core, ballistics moraleTarget | morale.ts grep-only (2 suites); rout/rally hysteresis thresholds not pinned as a pair; army-collapse duration effect untested | BOE-043, 061, 106 |
| AI | ai-objective (8, red-green), ai-stall (6), ai-order-feedback (10), default-behavior (8), agincourt-cavalry (8), observer (10) | ai.ts grep-only; AI passivity/idle-wins (BOE-071) and alarm (BOE-074) had no regression; observer balance is a report, not a gate | BOE-045, 071, 074 |
| Orders | formation-move, melee-mode (6), target-ammo-general, gestures (16) classifier | orders.ts grep-only; Ctrl+A (BOE-077) untested; no-Charge-button (BOE-005) and exit-to-menu (BOE-013) have no direct test | BOE-005, 013, 077 |
| UI | ui-card-tray (12)+geometry harness, ui-diet (6), modal-stable (8), qa-b-fix (4), hud-morale | hud/menu/input grep-only; HUD shifts (BOE-078), dev text (BOE-079), duplicate customCard id (BOE-065), orphan CSS brace (BOE-081), deployment CSS (BOE-064, now pinned) | BOE-064, 065, 078, 079 |
| Render | animation-units (9) pose/phase/facing/dead-frozen, flags (10), reload-animation (10), square-facing (5), visibility (11), trails (5), engine-lod via engine-core (8) | render/scene grep-only; backward-model class (BOE-010) still caught by Ian, not by tests; WebGL dead menu (BOE-076) untested; no pixel-diff gate | BOE-010, 076 |
| Invariants (cross-module) | events (2), data-registry (5) hashes, asset-skeleton (6), arena-map (8) | DOM-id contract, CSS scope, tick order, WALL_H, segment namespaces, ledger closure - all added by lane P | BOE-064, 065, 070 |

Highest gaps filled by lane P (tests only, no src edits):
tests/bug-ledger.test.mjs (6: schema, sequential IDs, closure rule,
external-playtest rows present and unlanded-honest, counts prose
matches table) and tests/invariants-integration.test.mjs (8: CSS
brace/media scope BOE-064 + orphan-brace ceiling BOE-081, duplicate-id ceiling BOE-065, DOM-id
contract, stepSim tick order, WALL_H single source, player-formation
boundary BOE-006, siege guards, wall/earthwork id namespaces).

Highest gaps NOT filled (need src/integrator/browser lanes):
battle-shape/duration bands (BOE-061/062), idle-player observer
regression (BOE-071), WebGL-failure menu (BOE-076), Ctrl+A
(BOE-077), HUD-shift geometry pin once element identified
(BOE-078), dev-text string audit once strings listed (BOE-079),
suite floor 30 to 60, executing hud/combat/ai/movement logic in
node (needs extraction or a headless sim harness - the observer
browser games are the current integration proof).

## Gate definitions

Only gate:fast and gate:full exist in package.json today. Observer
and browser gates are conventions in docs/QA_PROCESS.md + lane
reports. Definitions below are the lane P proposal for the
integrator to adopt verbatim; until then they describe current
practice honestly, including its holes.

### gate:fast (every merge candidate)
`npm run gate:fast` = tsc --noEmit + check-imports + check-ownership
+ run-tests (all suites, glob-discovered, suite floor).
Pass = exit 0. A perf-ceiling failure (BOE-067) under VM load is not
a pass and not a silent retry: rerun that one suite isolated once,
record both numbers in the lane report; isolated failure = gate red.
Known hole: suite floor 30 vs 60 actual.

### gate:full (every publish candidate)
`npm run gate:full` = build (tsc + vite) + gate:fast. Pass = exit 0
plus bundle serves: menu loads in real browser, 0 console errors.
Publish itself is integrator-only; no lane publishes.

### gate:observer (any balance/AI/morale/charge/pathing change)
scripts/qa-observer-games.mjs, seeds 1-3 all 14 scenarios (42 games),
seeds 4-6 for any battle whose majority flips or is within one game
of flipping. Report per docs/qa/observer-overnight.md format:
historical majority n=3 and n=6 where run, durations, casualties,
stall/stuck/circling, NaN/errors, determinism rerun of one seed.
Pass = 42/42 resolved, 0 NaN/errors, no majority flip vs previous
table without a named systemic cause in the report. Winner-count
alone is not a pass: shape (duration, contact, casualty split) must
be eyeballed - Plevna 6/6 with no melee contact was a bug (BOE-062).
This gate is a report + decision, not an exit code, until
battle-shape bands exist.

### gate:browser (any UI/input/render/deployment change)
Real browser (Playwright + headless Chromium, browser-fix setup),
desktop + iPhone-viewport portrait/landscape, state assertions via
window.__game, screenshots eyeballed, 0 console/page errors.
Feature scripts per QA_PROCESS tiers 1-3 (qa.mjs sweep, qa-double
A+B, qa-melee-flags, qa-siege-walls, lane qa-*.mjs). SwiftShader FPS
is relative only, never an absolute gate. Green here means "no known
regression"; Ian's iPhone 17 / MacBook retest remains ground truth
for feel, and device-dependent ledger rows stay short of CLOSED
until then.

### Closure gate (per bug, docs/BUG_LEDGER.md)
CLOSED only with red-green regression where feasible + visual or
integration proof + commit hash (+ Ian device where relevant).
Enforced mechanically by tests/bug-ledger.test.mjs.
