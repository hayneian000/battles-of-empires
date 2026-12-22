## agent/qa-b-fix - QA-B defects 1+2: portrait HUD overlap + mobile start framing

- Defect 1 (portrait topbar x infoBar/hint 262x20-31px): hud.ts
  `syncLeftStackTop()` publishes the measured topbar bottom as
  `--stack-top` (safe-area included in the rect), re-measured on HUD
  ticks (objective row hides at 25s) and viewport/modal syncs.
  index.html portrait rules stack the left stack below that var with a
  max-height that shrinks by the same var (stops above the selected
  panel reserve), compact stack children, hide a third toast, and cap
  landscape stack width at 192px so it clears the centered top cluster
  plus notch inset. No fixed 104px offset remains in the portrait path.
- Defect 2 (mobile start framing hides player army): pure
  `startCameraFrame` + `fovForAspect` in src/gestures.ts (projection
  search over pitch/target-advance/dist scoring HUD-safe friendly
  framing + enemy visible ahead; portrait vertical FOV widens to
  <=68deg so the line fits horizontally). scene.ts reframes on the
  first applyCamera of each battle on coarse pointers only (desktop
  and observer cameras untouched, take-control never yanks), and
  reframes on rotate within 25s only if the camera is untouched.
  Camera dist clamp 300 -> 340 (scene/input/menu) so the portrait
  frame does not snap on first pinch; 1:1 pan now uses camera.fov.
  One new render->ui import arrow (scene -> gestures, leaf module, no
  cycle; check-imports is report-only).
- Tests: gestures.test framing/fov cases (custom/siege/agincourt/
  posada deployments, both orientations), qa-b-fix.test static
  contract, tests/qa-b-fix-geometry.mjs manual browser lane
  (402x874 + 874x402, CDP safe-area insets, start framing + HUD
  geometry per battle, forced selected+advisor+toast+info+hint).
- Evidence (tests/qa-b-fix-geometry.mjs, 402x874 safe 47/34 +
  874x402 safe 47/21, before -> after): portrait agincourt topbar x
  hint 262x15px and worst-case topbar x advisor 262x20px + panel x
  hint/rotate 262x60px -> zero overlaps in start, hint-state
  (hint+toast+rotate, long objective) and worst-case
  (selected+advisor+toast+info+hint; hint/rotate yield to advisor in
  portrait, landscape toasts top-center one-at-a-time) both
  orientations. Framing friendly in-frame/tappable: portrait custom
  7/13,5 -> 11/13,9; siege 7/11,2 -> 9/11,9; posada 2/12,1 ->
  12/12,11; agincourt 6/12,4 -> 12/12,9; landscape custom 9/13,3
  (QA-margin 0) -> 13/13,12 (11); siege 8/11,4 (0) -> 11/11,10 (8);
  posada 7/12,4 (3) -> 12/12,6 (6); agincourt 12/12,3 (0) ->
  12/12,12 (12). Enemy in frame in all eight starts. Screenshots
  (canvas fallback, CDP capture timed out under VM load):
  docs/qa/screenshots/qa-b-fix/. Gate: npm run gate:full pass (build + 278 tests).
