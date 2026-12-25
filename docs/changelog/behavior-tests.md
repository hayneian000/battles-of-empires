## agent/behavior-tests - UI, HUD, input, menu and render tests run the real app instead of grepping source

- Base: `agent/review-dec24` (614eda6). Tests only: no change under
  `src/`, `index.html`, `package.json` or `scripts/`.
- New `tests/app-harness.mjs` builds the app with the repo's vite and
  drives it in headless Chrome over a pipe, no new dependency. Only
  `THREE.WebGLRenderer` is replaced (no drawing), so the DOM, CSS, input,
  scene graph and sim are the shipped code. Pixels are not checked.
- The gate now needs Chrome or Chromium. `BOE_CHROME` picks the binary;
  a missing browser fails, it never skips. A full run takes about 4 min
  on 2 cores (50 s before): node runs one suite at a time there.
- 22 suites, 81 tests converted. Every converted test was seen red against a
  deliberate break, then green (list in the PR).
- 679 tests before (679 pass); 692 after: 681 pass, 0 fail, 11 `todo`.

### Bugs the old greps were hiding

Each is a `todo` test: it fails today without turning the gate red, and
was checked to pass with a trial fix. Remove `todo` with the real fix.

1. Phone unit tray is 27% of the screen in portrait, 32% at 360x640 and
   35% in landscape (claimed: at most 25%); in landscape it covers the
   arena panel.
2. Phone unit panel: order buttons are one letter wide, the formation
   dropdown is cut off, and the panel covers the top cluster.
3. Taking control from observer mode moves a camera the player has set.
4. Results reopens at the old scroll position.
5. Help reopens at the old scroll position.
6. Phone tray buttons overlap; in landscape the close button fully
   covers zoom-out.
7. The Test Arena card sits above the historical battles.
8. Rotating the phone during the opening does not reframe the battle.
9. The desktop formation dropdown is 78px wide: "Line - 6" of
   "Line - 68% fire".
10. The results ledger says "1 regiment(s) destroyed or fled".
11. The general's card tooltip loses its rally radius on the first HUD
    tick.

### Source checks kept, with reasons

- Sim, AI, orders, combat, movement or objectives code (out of scope),
  in converted suites: `design-ui` (attack spread), `melee-mode` (2),
  `playtest-bugs` (alarm), `playtest2` (3j, part of 3k),
  `reload-animation` (reload denominator), `riderless-horses`
  (separation, spawn cap), `target-ammo-general` (3),
  `deployment-earthworks` (rubble, rotated works, AI fallback digs).
- Nothing to observe: `modal-stable` no bare `vh` (vh equals svh in
  desktop Chrome); `playtest-bugs` widths of `#speedBtn`/`#pauseBtn`
  (never shown now); `riderless-horses` legacy parts path (no shipped
  battle reaches it); `agincourt-readability` mud edge and shader text
  (needs a GPU).
- Wording scans over every string, wider than any one screen:
  `playtest-bugs` dev notes, `playtest2` 3m "(s)" and verb agreement.
- File lint, already the right tool: `invariants-integration` CSS braces,
  duplicate ids, DOM ids.
- HUD/render lines inside AI, morale, orders and visibility suites, left
  because the brief limits the work to UI suites. They can be converted
  with the same harness: `ai-order-feedback`, `default-behavior`,
  `faw-arc`, `morale-threats`, `threat-contact`, `rout-flee`,
  `visibility-hysteresis`, `timestep`, `events`.
