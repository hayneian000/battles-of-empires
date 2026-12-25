# Scaling benchmark: how many troops can each side field?

Lane O, 2026-12-24, base `64ebda3`. Raw data: `docs/qa/scaling-perf.json` (perf; frame/shot JSON absent, see gaps below).
Harness: `scripts/qa-scaling-bench.mjs` + `scripts/build-bench.mjs`;
synthetic scenario: `__game.startScalingBench` / `__game.scalingInfo`
in `src/debug.ts` (additive QA probes only, no gameplay path reaches them).

## Short answer

- **Desktop (MacBook-class): cap ~1,536 men/side** (3,072 total), e.g.
  12 units x 128 men. That is already ~15.9M triangles with the whole
  army in frame and the sim contact cost roughly 4x the 768/side row.
- **Mobile (iPhone-class): cap ~768 men/side** (1,536 total), e.g.
  12 units x 64 men, ~8.0M triangles whole-army. 1,536/side on mobile
  is a zoomed-in-only / speed-1-only configuration, not a default.
- **4,096 total (2,048/side) is past the playable line** on both:
  21.2M triangles, contact sim cost jumps an order of magnitude over
  3,072 in the cleanest blocks. 6,144 and 8,192 total are not playable
  configurations with current geometry and separation solver; they are
  measured below only to show where the wall is.
- **Defaults: keep Standard 1x as default.** Large 1.5x is the desktop
  opt-in, Huge 2x should be treated as desktop-only and only on
  battles whose 1x total stays under ~1,500. No hard cap change is
  shipped in this lane; the modular cap point is named below.
- Memory is **not** the first cap: JS heap stayed 56-91 MB across
  768-8,192 men. Triangles (no per-man geometry LOD) and contact
  sim cost (movement + separation) cap first.

These thresholds are inferred from triangle counts, draw calls, and
sim-cost *shape*. They are not device frame rates: see caveats. Ian's
iPhone 17 / MacBook remain the frame gate.

## Method

- Synthetic exact matrix via `startScalingBench`: units/side x
  men/unit, same-total pairs isolate unit-count cost from men/unit
  cost. Pure melee foot (normanInfantry vs englishInfantry1314, both
  60-man defs): lines close and stay in contact, exercising
  separation/melee churn every tick. A musket smoke row (6x64,
  lineInfRed vs lineInfBlue, 768 men, 90 sim-s) never engaged
  (engaged=0, volley standoff), so a musket matrix would understate
  the worst case.
- Footprint: fixed 32 files/unit, width pinned, ranks grow deep as
  men/unit rises - the shipped menScale footprint rule. Spawn overlap
  was 0 per 100 men in every synthetic row.
- Seed 7, AI-vs-AI, separation 70 m, flat fields, clear weather.
  Sim in 10 sim-second blocks (200 ticks at 1/20 s); 60 sim-s for
  totals <= 3,072, 30 sim-s above (contact by ~20-25 s). One rep per
  row (VM wall cost; see caveats). Contact ms/tick below is recomputed
  consistently as the median of blocks with t >= 20 s.
- Perf viewport 192x128, quality low, rAF frozen (perf/shot modes
  drive sim/render manually; the menu backdrop loop otherwise starves
  the page under SwiftShader). Sim and draw counts are
  viewport-independent.
- Dist built with `scripts/build-bench.mjs` (esbuild, bench-only,
  with a shim for the one `import.meta.glob` in `src/data/index.ts`)
  because `vite build` OOM-killed twice under parallel-lane VM
  contention. Publish build remains Vite; this dist was never published.
- GL render skipped in perf mode above 4,096 men (SwiftShader raster
  of 20M+ triangles starved for tens of minutes); triangles there are
  linear extrapolations, marked `~`.

## Caveats (read before quoting any number)

- **Headless SwiftShader**: all rendering is software raster on a
  shared VM (1.5 shared CPUs). Frame/render ms are NOT iPhone or
  MacBook numbers. Portable signals: triangles, draw calls, heap,
  overlap, phase shares, and the shape of sim cost vs men.
- **VM contention**: load average ranged ~0-120 during the run from
  parallel lanes; CDP TaskDuration includes descheduling/throttling
  waits, so absolute sim ms/tick are inflated, sometimes 10x+. Rows
  are not naively comparable across load regimes; min-block and
  within-row shape are the least-bad comparators. Even the cleanest
  low-load blocks (e.g. 16x256 approach 188 ms/tick at load ~5,
  contact 1,081 then 2,766 ms/tick at load ~0-20) show contact cost
  exploding superlinearly past 4,096 total - that part is real, not
  contention.
- Single seed, single rep, homogeneous melee vs real mixed battles
  (real battles engage fewer units at once; the custom anchor below
  peaked at 5 engaged units vs all-units-engaged synthetic rows).
- Heap measured sequentially in one page for early rows; retained
  geometry/GC makes heap deltas noisy. Fresh-page rows were used for
  6,144+ after accumulated page state made battle start take >60 min
  wall (itself a scaling symptom worth a follow-up).
- Missing rows, disclosed: `24x128` (6,144 pair partner) and
  `16x128-musket` were cut for wall time; `8x512` completed blocks
  t=10 (934 ms/tick) and t=20 (3,147 ms/tick) but its t=30 block did
  not finish in ~35 min wall and the row was abandoned - deep units
  are ~3-5x the 16x256 cost at the same 8,192 total. Anchors
  `custom-large-huge` and `agincourt-huge` both reported 2,805 men
  at start (same as custom-std) and were not completed; only the
  custom-std anchor below is usable. Do not quote a large+huge
  anchor from this lane.

## Perf matrix

Sim ms/tick are VM-inflated absolutes (see caveats); compare shape,
not device cost. At speed 1 the sim needs 20 ticks per real second,
so device sim load per 60 fps frame is roughly ms/tick / 3 before
renderMen, HUD, GL submission, and GPU raster. Speed 2/3 multiply it.

| Units/side x men/unit | Men/side | Total | Sim ms/tick contact (VM) | Min block | Draw calls | Triangles | Heap end MB | Engaged |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 6x64 | 384 | 768 | 117 | 38 | 119 | 4.08M | 67 | 12/12 |
| 12x64 | 768 | 1,536 | 83 | 47 | 227 | 8.02M | 76 | 24/24 |
| 6x128 | 768 | 1,536 | 180 | 58 | 119 | 8.01M | 71 | 12/12 |
| 24x64 | 1,536 | 3,072 | 228 | 136 | 443 | 15.92M | 70 | 48/48 |
| 12x128 | 1,536 | 3,072 | 349 | 106 | 227 | 15.90M | 56 | 24/24 |
| 16x128 | 2,048 | 4,096 | 3,151 | 327 | 299 | 21.16M | 59 | 32/32 |
| 8x256 | 2,048 | 4,096 | 711 | 173 | 155 | 21.15M | 57 | 16/16 |
| 12x256 | 3,072 | 6,144 | 4,879 | 411 | ~227 | ~31.7M | 66 | 24/24 |
| 16x256 | 4,096 | 8,192 | 1,923 | 188 | ~299 | ~42.3M | 73 | 32/32 |
| 8x512 | 4,096 | 8,192 | incomplete (t20 block 3,147) | 934 | ~155 | ~42.3M | - | - |
| anchor custom-std | 1,227/1,578 | 2,805 | 309 | 221 | 376 | 13.67M | 91 | 5/30 |

## What scales with what

- **Triangles scale with total men, ~5,138/man** for these kits,
  independent of the units/men split (same-total pairs match to
  <0.2%: 8.02M vs 8.01M at 1,536; 15.92M vs 15.90M at 3,072;
  21.16M vs 21.15M at 4,096). There is no per-man geometry LOD:
  every visible man carries full soldier geometry. Whole-army
  framing is the worst case; zoomed-in frustum culling cuts visible
  triangles, which is why 1,536/side can feel fine zoomed and still
  be the wrong mobile default.
- **Draw calls scale with unit count, ~9/unit + ~11 base**
  (12 units 119, 24 units 227, 48 units 443), independent of
  men/unit. Fewer, larger units are cheaper to submit: at 4,096
  total, 8x256 needs 155 calls vs 16x128's 299. But deep units pay
  in sim: 8x512 blocks ran 3-5x 16x256 at the same total. Sweet
  spot is mid-size units (~64-128 men), not extremes either way.
- **Sim contact cost is movement + separation** (~95% of phase time
  in clean rows; separation alone 26-40%). It grows superlinearly
  once every unit is engaged: min-block roughly doubles per doubling
  of men up to 3,072, then contact blocks jump to seconds per tick
  (VM) at 4,096+. Physics, fire, AI/morale are noise by comparison.
- **Memory does not cap first**: heap end 56-76 MB synthetic,
  91 MB custom anchor, no growth trend to 8,192 men. Geometries/
  textures/programs stay flat (instancing). The practical memory
  risk is battle-start/GC churn in a long-lived page, not steady state.

## Frame viewports (headless caveat)

Frame mode (`SB_MODE=frame`) measures rAF intervals after simming to
contact: desktop 1440x900 quality high, mobile 390x844 quality low,
deviceScaleFactor 2, 4x CDP CPU throttle. Under SwiftShader these
frame ms measure software raster, not a GPU; use them only for
relative degradation and the portable calls/tris/renderMen columns.
Trimmed in this lane: frame mode does not freeze rAF, and the
high-quality menu backdrop under SwiftShader starved page startup
(no `__game ready` in ~7 min at load 4-50), so no frame rows were
recorded; `docs/qa/scaling-frame.json` may be absent. The desktop/
mobile viewport evidence in this lane is the screenshots below plus
calls/tris at those viewports' quality settings. Re-run frame mode
on a quiet VM or, better, on device.

## Playable thresholds, defaults, caps

| Target | Cap (men/side) | Example | Whole-army tris | Notes |
|---|---:|---|---:|---|
| Mobile default | 768 | 12x64 | 8.0M | Speed 1-2; zoomed play has headroom |
| Mobile hard cap | 1,536 | 12x128 | 15.9M | Speed 1, zoomed; whole-army framing will chug |
| Desktop default | 1,536 | 12x128 | 15.9M | Speed 1-2 |
| Desktop hard cap | 2,048 | 8x256 / 16x128 | 21.2M | Opt-in only; contact sim is the risk |
| Not playable | 3,072+ | 12x256+ | 31.7M+ | Needs geometry LOD + separation work first |

- Keep **Standard 1x default**; Large 1.5x desktop opt-in; Huge 2x
  desktop-only, and gate it by battle total (1x total <= ~1,500)
  rather than offering it blindly on the largest battles.
- If a hard cap is wanted, the modular point is menScale application
  in `src/units.ts` (where `battleMenScale` is snapshotted) plus the
  menu toggle in `src/menu.ts`: clamp effective menScale so projected
  total men <= cap for the quality/device class, and label the clamp
  in the UI. Not implemented here - no gameplay change in this lane.
- The two fixes that would raise the cap, in order: (1) per-man
  geometry LOD / impostors past a camera distance (triangles are the
  hard wall), (2) separation solver cost at full engagement
  (spatial-hash cell size / iteration cap / sleep for settled ranks).

## Screenshots

**Not obtained in this lane - disclosed gap.** Largest playable
desktop config is 12x128 (1,536/side, 3,072 total). Four shot
attempts (t=35 high, t=25 low, t=15 low, t=10 low; desktop
1440x900 + mobile 844x390 landscape dsf2) did not finish: the
15.9M-triangle SwiftShader snapshot and, later, browser startup
itself starved under parallel-lane VM contention (95 chrome
processes observed). No screenshot files are claimed. Reproduce
with the shot command below on a quiet VM; expected outputs
`docs/screenshots/scaling-12x128-desktop.png` and
`docs/screenshots/scaling-12x128-mobile.png`.

## Reproduce

```sh
node scripts/build-bench.mjs   # bench dist (esbuild); publish build is npm run build
SB_MODE=perf SB_REPS=1 SB_ONLY=12x64,12x128,16x256 \
  SB_OUT=$PWD/docs/qa/scaling-perf.json node scripts/qa-scaling-bench.mjs
SB_MODE=frame SB_ONLY=12x64 SB_FRAME_T=25 \
  SB_OUT=$PWD/docs/qa/scaling-frame.json node scripts/qa-scaling-bench.mjs
SB_MODE=shot SB_SHOTS=12x128 SB_SHOT_T=15 SB_SHOT_DESKTOP_QUALITY=low \
  SB_OUT=$PWD/docs/qa/scaling-shots.json node scripts/qa-scaling-bench.mjs
```

Run one large config per invocation (fresh page): accumulated page
state made battle start at 6,144+ take >60 min wall in a shared page.
