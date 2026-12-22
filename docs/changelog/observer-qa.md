## agent/observer-qa - seeded AI-vs-AI observer QA games matrix

- `scripts/qa-observer-games.mjs` (renamed: observer-mode lane owns
  `scripts/qa-observer.mjs`): Agincourt/Hastings/Test/Vaslui/Plevna
  AI-vs-AI, seeds 1-3, 10 sim-s sampling, outcome/casualties/duration/
  routs/stuck/circling/stalls/NaN/console, contact/rout/end
  screenshots, determinism re-run, checkpoint/resume. Report:
  `docs/qa/observer-qa.md`; artifacts (gitignored) in
  `~/workspace/empire-qa-artifacts/observer-qa/`.
- `src/debug.ts` additive only: unit id/engaged/order/destination in
  `getState()`, optional seed on `startScenario`/`startBattle`,
  `simulateSampled()` (early stop at first engaged/routing sample,
  `sampleObserver()` per step like `simulate()`), `setSimming` to
  suspend the rAF render loop during sampled runs.
- Matrix on b92bd83: 15/15 resolved, no NaN/console errors, re-run +
  seed-1 screenshot replay identical (explicit seeds are
  deterministic). Plevna/Vaslui B 3/3, Hastings A 3/3 on timer,
  Agincourt/Test flip by seed. Circling concentrated in command/
  skirmish/missile units; corrected stuck = 1 unit in 15 games.
  Rebased onto 965ad72 (observer mode + woods) with smoke re-run;
  see report.
- Gate: build clean both bases; gate:fast exit 0 (243 tests b92bd83, 262 rebased) on
  b92bd83 base, re-run before merge.
