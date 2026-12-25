# Scaling benchmark (lane O)

- Added `docs/SCALING.md`: units/side x men/unit matrix 768-8,192
  total men, sim ms/tick, draw calls, triangles, heap, playable
  thresholds/defaults/caps. Headline: desktop cap ~1,536 men/side,
  mobile cap ~768 men/side, 4,096 total past the playable line,
  memory not the first cap. Headless SwiftShader + VM contention
  caveats in the doc; no device frame rates claimed.
- Added additive QA probes `__game.startScalingBench` and
  `__game.scalingInfo` in `src/debug.ts` (no gameplay path).
- Added `scripts/qa-scaling-bench.mjs` (perf/frame/shot modes) and
  bench-only `scripts/build-bench.mjs` (esbuild dist; publish build
  remains Vite). Raw data in `docs/qa/scaling-perf.json`.
- No gameplay, default, or cap change. No publish.
