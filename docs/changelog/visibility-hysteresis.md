## agent/visibility-hysteresis - spotting hysteresis + last-known ghost (Plevna flicker)

- Root cause: `unitVisible` was a binary function of the current tick.
  Plevna garrisons sit on every threshold at once: eye-level LOS over
  the redoubt crest flips as the nearest attackers move (4Hz cache),
  and rifle1877 reload (7.5s) outlasted the flat 6s firing reveal, so
  a firing garrison in dead ground popped out ~1.5s between volleys.
  Ian's Dec 23 video (battle t~2:13) shows Grivita 1/2 and forward-
  trench units toggling across 0.5s frames.
- New pure tracker `src/visibility.ts` (import-free, unit-tested):
  evidence strong/weak/none -> hidden/visible/ghost with confirm dwell
  0.6s, minimum visible dwell 3.0s, exit-confirm 1.4s, ghost fade 9s,
  minimum hidden dwell 1.6s. Weak-only oscillation cycle is bounded
  (~14s+), so threshold hovering cannot toggle at sample rate.
- `units.ts` evidence now phase-dependent: concealment/fog-night range
  enter x0.88 / exit x1.15, dead-ground gate 340m to spot / 300m to
  lose with eye height 1.7m enter / 2.2m retain, close range 30m
  enter / 40m exit always visible, engaged/routing always visible,
  observer mode all visible (tracker kept warm so take-control does
  not blink the enemy army). Scripted hidden ambush never ghosts.
- Firing reveal derived from weapon reload:
  `clamp(reload*1.3+2, 9, 30)`s (rifle 11.8s, 1877 guns 28s, musket
  30s cap) - continuous fire never flickers between volleys, a silent
  unit is still lost again (bounded). Muzzle/smoke share lastFiredAt.
- Lost enemy = fading last-known ghost: ground ring (render.ts) +
  hollow minimap square (hud.ts) at the FROZEN last-seen position,
  alpha 0.8 -> 0 over 9s. Men/banner/picking stay gated on
  `unitVisible`, so the ghost is a memory, not x-ray through woods or
  dead ground. Additive `visible`/`ghost` fields in debug getState.
- Tests `tests/visibility-hysteresis.test.mjs` (11): 4Hz threshold
  oscillation 0 transitions (raw binary >400), enter/exit band,
  dwells, ghost freeze/fade/expiry, min-hidden + strong override,
  firing reveal > reload and expiry (old rifle cycle 48 transitions
  per 180s -> 0), seeded Plevna-like garrison raw 60 -> tracker 0.
- Parapet coordination (Ian follow-up): redoubt/trench cover-height
  stamp blocked eye LOS into a work while exposure partial credit
  (~0.21) still let flat fire shoot in and out - shoot-through-
  invisible both ways. Now missile foot in a work are on the firing
  step (step up 1.6s before ready, stay up 6s after firing: covers a
  breech-loader cycle, slow weapons duck to reload) or ducked behind
  the parapet. Shared `sightHeightFor` (step +1.6m, ducked 0.9m, wall
  walk +WALL_H) feeds both spotting LOS and shooting exposure, so
  they cannot disagree: on the step they can fire over the crest and
  be seen over it (spotted during step-up, before the volley);
  ducked they are hidden/ghost, flat fire cannot reach them
  (canTargetFlat false, artillery needs recently-fired known
  position, arcing fire still drops in) and they hold fire
  (updateFire parapet gate). Firing reveal does not render men
  through a parapet they ducked behind.
- Edge cases closed in finishing pass: ducked requires stationary
  (speed < 0.8) - troops moving through a work are exposed crossing
  it, not invisible/flat-fire-immune mid-stride; ghost rings parent
  to the battle worldGroup (dropped on world swap), never the
  persistent scene, so a ghost at battle end cannot leak into the
  next battle/menu; `sightHeightFor` computes works membership once
  (cover reads call it per shooter/target pair).
- Seeded live Plevna (seed 1877, 150 sim-s, 0.25s samples, assault
  ordered at both redoubts), BEFORE: player view 286 total enemy
  visibility transitions, max 39/unit; every Grivita garrison and
  forward-trench unit 31-39 transitions, shortest visible run
  exactly 6.0s (the old firing reveal) with 0.25-1s hidden gaps
  between volleys. Observer 0 transitions (all visible). Men at
  t=150: 316v267 player, 372v187 observer. AFTER
  (`scripts/qa-visibility.mjs`, same seed/protocol): 14 total enemy
  transitions, max 2/unit - every garrison/trench/gun unit exactly 1
  (the initial spot), visible 579-595 of 600 samples, on the firing
  step 571-583 samples, ducked 17-29, ghost 0 samples (rifle
  garrisons in continuous fire never duck long enough to be lost).
  No uncensored visible run under 2.5s. Men at t=150: 316v255 -
  attacker casualties identical, defenders keep 12 more men (flat
  fire no longer shoots ducked men through the parapet). Observer
  60s: 0 transitions, 0 hidden samples; take-control at t=60 leaves
  13/13 enemy units visible (no blink). No NaN/console errors.
  Proof (gitignored, copied to
  `~/workspace/empire-qa-artifacts/visibility-hysteresis/`):
  `visibility-plevna.mp4` (26 frames, Grivita 1 t=60-110, 2 sim-s
  steps at 8fps = 4x), contact strip, Grivita 1/2 stills at t=150,
  take-control still, `qa-visibility-results.json`. Staged ghost
  proof (`VIS_ONLY_GHOST=1`, 4/4 checks): Grivita 1 centre garrison
  spotted on the step at t=20, hold-fire -> ducked immediately,
  visible through exit-confirm, then ghost alpha 0.78 fading to
  0.49 by t=25 at the frozen (-40,86); still
  `visibility-ghost-grivita1-ducked.jpg` shows the ring in the
  redoubt centre with men/banner gone and both neighbouring
  garrisons still visible.
- Gate: `npm run gate:full` pass - build (tsc + vite), imports,
  ownership, 323/323 tests (11 new visibility tests included).
  Live QA script 6/6 checks + staged ghost 4/4. Not published.
- Gaps: `isConcealed` (combat/orders AI targeting) still uses the old
  flat 6s firing window, so AI target knowledge can lapse between
  volleys while the player still sees the unit - deliberate scope
  limit, integrator may align. Very slow guns (bombard 46s, 1700s
  cannon 38s reload vs 30s reveal cap) still ghost between shots in
  dead ground, bridged by the marker rather than popping. Ghost is a
  ring/marker only, not translucent men.
