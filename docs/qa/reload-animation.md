# Reload animation QA (Lane H, Dec 23 2026)

Reference: Ian's Warhammer handgunner video (screen recording, 0:09-0:14
of the clip): volley, long guns lowered butt-to-ground muzzle-up, both
hands working the ramrod at muzzle height, slight per-man desync inside
an otherwise coherent drill, then raise to present. Frames extracted at
2 fps and eyeballed before implementation.

## How it works

- Combat records `Unit.reloadTotal` = the exact seconds assigned to
  `u.reload` at the shot (quality/trait/fatigue/platoon folded in).
  Animation progress `p = 1 - reload/reloadTotal` (`src/art/reload.ts`),
  so the drill spans the real timer, freezes on pause, and scales with
  speedMul because `u.reload` ticks with sim dt.
- `poseFor`: fire/recoil 0.45 s, reload for the whole timer, present/aim
  the last 1.2 s. Before the first shot there is no `reloadTotal`: the
  unit is loaded and stands/aims, no drill.
- Per-man desync: phase-group offsets -4.5/-1.5/+3/+4.5% of the cycle
  (neighbours are always in different groups), plus per-man yaw jitter.
  Gun crews run half offsets and split by role.
- Front rank kneels through reload/present for musket line infantry in
  line formation only (`kneelsFrontRank`); rear ranks stand and fire
  over them.
- Geometry: reload sampled at 40 quantized progress steps per
  kit+variant, fire recoil at 10 steps, cached merged geometries.

## Phase timing (fractions of timer; seconds at base reload)

| variant (base) | phases |
|---|---|
| musket (26 s) | recoil 0-0.8, lower 0.8-2.6, cartridge 2.6-6.8, ramrod-draw 6.8-9.4, ram x3 9.4-15.1, return 15.1-17.7, prime 17.7-20.3, shoulder 20.3-22.9, present 22.9-26 |
| arquebus (32 s) | recoil 0-1.0, lower 1.0-3.8, powder flask 3.8-9.6, draw 9.6-12.8, ram x3 12.8-19.8, return 19.8-23.0, prime/match 23.0-26.9, shoulder 26.9-29.4, present 29.4-32 |
| handgun (36 s) | recoil 0-1.4, lower tiller 1.4-5.0, powder horn 5.0-12.2, draw 12.2-15.8, ram x2 15.8-23.0, return 23.0-26.6, prime touch-hole 26.6-31.0, shoulder 31.0-33.5, present 33.5-36 |
| rifle1877 (7.5 s) | recoil 0-0.5, lower to waist 0.5-1.5, breech-open 1.5-2.9, cartridge 2.9-4.5, breech-close/cock 4.5-5.7, shoulder 5.7-6.6, present 6.6-7.5 |
| crossbow (14 s) | recoil 0-0.4, lower prod-down 0.4-2.0, stirrup span 2.0-7.3, bolt 7.3-9.5, raise 9.5-11.8, present 11.8-14 |
| longbow (5.5 s) | loose 0-0.4, nock 0.4-1.9, raise 1.9-2.9, draw 2.9-4.6, hold 4.6-5.5 |
| bow (5-6 s) | loose, nock, raise, draw, hold (faster fractions than longbow) |
| artillery (11-46 s) | recoil, sponge, load charge+shot, ram x3, prime vent, lay/stand clear; roles: 0 sponge/ram, 1 loader, 2 ram/charge, 3 vent/prime |
| thrown (7 s) | throw, reach to bundle, raise, present |

## Proof

`scripts/qa-reload-animation.mjs` (real browser, dist build): forceVolley
starts the real timer, `simulate(dt)` advances it, `snapshotPng` captures.
Frames + handgunner clip in `docs/qa/screenshots/reload-animation/`
(gitignored): handgunners (Vaslui) t=0.2..33 s, musket (custom) t=0.2..25 s,
longbow (Agincourt) t=0.2..4.8 s, each with a contact sheet.

Eyeball notes: filled in after capture review.

## Gaps

- Mounted missile troops (horse archers, dragoons) keep legacy seated
  aim and a static reload pose; no grounded drill from the saddle.
- Crew staff work is mimed at each man's slot, not IK'd to the gun
  muzzle; roles read by action, not by exact muzzle contact.
- 40-step quantization: a musket step is ~0.65 s of drill; ram strokes
  are smooth enough at battle zoom but not continuous up close.
- Square-formation face reloads still show aim (global reload is 0 by
  design there); per-face drill is not modelled.
