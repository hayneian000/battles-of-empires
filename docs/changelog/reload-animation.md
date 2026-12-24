## agent/reload-animation - reload drill tied to the actual reload timer

- Ian's Warhammer handgunner reference (Dec 23 2026): fire/recoil, butt
  grounded muzzle-up, charge, ramrod draw/ram x2-3/return, prime,
  shoulder/present - now stretched over each unit's real reload timer
  (musket 26 s, handgun 36 s) instead of a 6 s free-running ramming loop
  after the volley. Combat records `Unit.reloadTotal` at the shot;
  progress = 1 - reload/reloadTotal, so pause/speed scale the drill
  with the sim and platoon/quality/trait modifiers are already folded in.
- Era variants with distinct drills and weapons: musket (cartridge),
  arquebus (flask, fork rest, match), hand cannon on a tiller (horn,
  2 ram strokes), 1877 breech-loader (lever + cartridge, no ramrod),
  crossbow (stirrup, belt-hook span, bolt), longbow/bow (nock, draw,
  hold), artillery crew by role (sponge/load/ram/prime with staff and
  shot), thrown (reach/raise). New equipment: arquebus, handCannon,
  longbow, rammer staff; hand props for ramrod/cartridge/flask/bolt/
  arrow/ball/match.
- Per-man desync: phase-group progress offsets (+/-4.5% of cycle,
  neighbours always in different groups) - a drill ripple, no chorus
  line. Front rank kneels through reload/present for 1700s line
  infantry in line formation.
- `flattenGroup` now respects mesh visibility (props; shields no longer
  bake into the fall pose).
- Tests: `tests/reload-animation.test.mjs` (phase tables, timer tie,
  desync floor, poseFor windows, weapon orientation, ram-stroke counts,
  props, kneel rule, crew roles); animation-units updated for reload
  leaving the free-running cycle table.
- Proof: `scripts/qa-reload-animation.mjs`, frames/clip in
  `docs/qa/screenshots/reload-animation/` (gitignored), notes in
  `docs/qa/reload-animation.md`.
- Gaps: mounted missile troops (horse archers, dragoons) keep the
  legacy seated aim/static reload - no grounded drill from the saddle;
  reload geometry quantized to 40 steps per kit+variant (cache size);
  crew staff work is mimed at the man's slot, not IK'd to the gun muzzle.

Integrator merge (batch B): equipment WeaponKind unioned with
pike; render conflicts combined with engine-core pooling (pooled
roleCounts/poseOpts/kneelCounts + kneel meshes) and square-facing
(per-man soldierFacing/smoothed m.facing kept, reload yaw jitter
added, m.facing no longer cleared out of contact). Ownership
rows added for art/reload.ts + art/reload-pose.ts (covered by
src/art/** in ownership.json).
