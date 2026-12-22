# Visual QA - contact sheet process

Ian, Dec 21 2026, on the Hastings house clipped into the ground (roof sunk,
walls missing): "try to take screenshots of the battle to fix this stuff".
This is the standing process that came out of it. It complements
docs/QA_PROCESS.md (state assertions); this layer is eyeballs on geometry:
clipping, floating, and sunk models that no state probe can see.

## Run it (every rolling batch, before publish)

```sh
npm run build
QA_PORT=4223 node scripts/contact-sheet.mjs   # unique QA_PORT per lane
```

- Covers every id from `__game.listScenarios()` (12 historical + siege +
  custom, where custom is the test battle), so new battles auto-include.
- Per battle: `<id>-start.png` at battle zoom (190m, deployment midpoint),
  `<id>-feature.png` closeup of the largest building/tower,
  `<id>-feature-<n>.png` for every other building/tower, and
  `<id>-unit.png` unit closeup (42m). Battles with no building/tower fall
  back to their largest non-woods feature.
- Output: `docs/qa/contact-sheet/` plus `index.html`, a labelled grid.
  Screenshots are gitignored - never force-add them; report paths instead.
  `CS_ONLY=hastings,siege` re-shoots a subset; `CS_OUT=dir` redirects
  output (e.g. keep a `-before` sheet next to the fixed one).
- Feature positions are parsed from the feature literals in
  `src/scenarios.ts` + `src/medieval.ts` (`__game` does not expose them),
  replicating the `flipNS` z-mirror for posada/rovine/vaslui/calugareni/
  plevna. If feature data moves or gains computed positions, update the
  parser in `scripts/contact-sheet.mjs` - a scenario with no parsed
  feature fails the run loudly rather than silently skipping its closeup.
- Harness is the qa.mjs pattern: playwright-core + browser-fix WebGL
  policy, example.com route interception fulfilled from `dist/`.
  Quality=low, paused at battle start, no simulate() - this sheet judges
  placement, not combat. Under parallel-lane VM load CDP captures starved
  for minutes per shot, so frames are 768x480 canvas snapshots taken
  in-page in the same task as the game render (rAF throttled to ~2.5fps,
  CDP capture as fallback); HUD DOM is not in frame. On an idle VM the
  full sheet takes minutes; under load, budget ~1 shot/minute and do not
  run other browser lanes alongside it (docs/PARALLEL_AGENTS.md).

## Eyeball every image

Open `docs/qa/contact-sheet/index.html` (or read the PNGs directly) and
look at **every** frame, not a sample. Per frame, check:

1. **Sunk**: walls/door/windows buried on the uphill side; roofline at or
   below ground; tent/supply/fence bases below the surface.
2. **Floating**: daylight or shadow gap under a corner, wall base, fence
   post, tree trunk, or soldier/horse feet on a slope.
3. **Clipping**: geometry intersecting terrain, another feature, or a
   unit; banners/flags through roofs or walls; river plane through banks.
4. **Start frame**: deployments readable, no unit standing in a building,
   woods, or river; objective marker on the ground, not under it.
5. **Unit closeup**: feet on ground, weapons/shields/hats attached and
   pointing the right way, banner upright and legible.

Write the fix list per battle as you go: battle, feature label/coords,
defect, severity (blocks publish vs cosmetic). A defect with no owner
system (docs/OWNERSHIP.md) goes to the integrator, not silently dropped.

## Fix, re-shoot, sign off

- Fix in the owning module only; same-file branches touch disjoint
  regions (e.g. building/tower vs wall/banner in `src/scene.ts`).
- Rebuild and re-run the sheet (at minimum `CS_ONLY=` the touched
  battles, full sheet before publish). Keep the before frame for the
  reported case so before/after can be compared side by side.
- `npm run gate:fast` green, zero console/page errors in the sheet run.

### Sign-off checklist (per rolling batch)

- [ ] Sheet regenerated from the exact build being published
- [ ] Every image eyeballed (start + all feature closeups + unit, all ids)
- [ ] Fix list written: every clipping/floating/sunk defect, per battle
- [ ] Each defect fixed-and-rescreenshotted, or explicitly carried with
      owner + reason (no silent carry-overs)
- [ ] Before/after pair kept for any Ian-reported visual defect
- [ ] gate:fast green; sheet run zero errors
- [ ] Screenshots not committed (gitignored); paths reported to integrator

## Known placement rule (Dec 21 2026 fix)

Feature groups sit at `groundH` of their centre, but footprints run up to
30x20m, so on any slope the uphill corners sink and downhill corners
float. Buildings and towers therefore get a foundation plinth in
`buildFeature` (`src/scene.ts`): floor at the max sampled ground height
over the footprint (corners + edge midpoints + centre, rotation-aware),
stone skirt extending below the min sampled height, walls/roof/door/
windows sitting on the floor. Any new large-footprint feature kind must
do the same or prove its ground is flat. Walls/gates/tents/fences still
use centre height - see the Dec 21 defect list in the integrator report
for which of those visibly sink/float and need the same treatment.
