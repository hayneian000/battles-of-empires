## agent/debug-mode - lane L debug overlay (default off)

- New self-contained `src/debug-overlay.ts`: owns its DOM/CSS and the
  injected pause-sheet toggle; the only outside hook is one side-effect
  import in `main.ts` after `./debug`. `hud.ts`, `menu.ts` and
  `index.html` untouched, so parallel UI lanes do not collide and the
  selected panel carries no debug fields or duplicates.
- Enable paths: `?debug=1` is session-only and never written to
  storage; the pause-sheet "Debug overlay" toggle is the explicit
  opt-in and the only path that writes `boe-debug-overlay` to
  localStorage (toggling off clears it). `?debug=0` forces off for the
  session over a remembered opt-in. Default off, player UI clean.
- Overlay (250ms refresh, only while on) shows battle state, seed,
  FPS/perf, selected unit state/order/target, morale factors (same
  inputs `morale.ts` feeds `ballistics.moraleTarget`, plus computed
  target and rout/rally reasons), live path (status/index/next/
  destination/cost/anchor, queue pending), collision (contact/
  pressure/radius/disorder/charge gait + global overlap stats), and
  visibility (visible/ghost/concealed/spotting/firing-step/ducked).
- Export JSON button downloads `boe-debug-<scenario>-seed<n>-t<s>.json`
  (`boe-debug-snapshot-v1`, JSON-safe). Additive `__game` probes:
  `debugOverlay`, `debugSnapshot`, `setDebugOverlay`,
  `exportDebugSnapshot`.
- Tests `tests/debug-overlay.test.mjs` (pure opt-in resolution +
  static contracts); live harness `scripts/qa-debug-overlay.mjs`
  asserts default-off / `?debug=1` / pause-toggle persistence /
  export, selected-panel no-duplicates (ids, data-act, data-ss) with
  debug on and off, and screenshots desktop + mobile landscape.
