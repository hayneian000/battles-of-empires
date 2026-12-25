# Status Dec 25 batch

Branch agent/review-dec24, main/live hold (live stays 66cb81b).
Playtest is the review branch locally, not the live URL.

## Done
- Commander PR #1: files exact at head b6ac20b (commander.ts blob
  3d71f5e, commander-core.ts a8f610e, tests def e02b8), custom only,
  do not tune/restructure/enable elsewhere. GitHub still showed PR #1
  open at last check despite relay saying merged; local tree carries
  the exact files either way.
- Perf step c: cdd9601, median-of-runs alone, ceilings unchanged.
- Menu scope: kept Posada, Targoviste, Calugareni, Plevna, Agincourt
  + custom/test/siege. Seven archived reversible, hidden from menu,
  automated tests still run.
- Posada: barricades halt/clear, column x0.5 king x0.38 pace, 60%
  Hungarian casualty win. AI-vs-AI 20 seeds: Wallachia 8/20 (40%),
  median 371s range 230-452, cas median about 97/219. Target met.
- Targoviste: pickets/guard blockers north, staged alarm, engaged
  burn 0.17. Seeds1-6: Wallachia 2/6, median 108.5s. Full 20 running
  with custom ammo run. Target 120-240s, Wallachia 40-60%.
- PR5 QA sweep read, not merged, 61MB images stay out. D01-D30 routed
  BOE-112..141. D06/D07/D25 stale vs current. D01-D05 next-phase P0:
  phone panel/tray/deployment tap, Plevna centre-men drift.
  Desktop playable, phone not ready.
- Full npm test first run 699/705: 5 real failures fixed (rout exit
  Gales, harness barricade extract, Posada stale pins), perf bake
  median flake under VM load (1009ms vs 900 ceiling, alone was 277ms).
  Rerun owed. Count exceeds 694 expectation: menu/Posada/Targoviste/
  commander suites added.

## Running / owed
- Custom ammo 20 + Targoviste full 20 (same run, checkpointed).
- Agincourt/Plevna/Calugareni/siege full 20, idle 10 kept5+custom+siege,
  perf 3000-man step alone. Label partial if CPU contention wins.
- Custom ammo proposal (more rounds vs slower long-range vs low-ammo
  morale) after measurement; fix not built this phase.
- Push agent/review-dec24 exact tree, verify commander blobs,
  main/live unchanged, stop for Ian playtest/new phase.

## Final Dec 25 results
- Targoviste burn 0.15: Wallachia 10/20, median 112.5s range 82-186,
  cas median 120/93.5. Winners in 40-60 band, median 7.5s under
  120s floor. Fight-through fixed (was 22s, 20/20).
- Custom ammo: see docs/qa/custom-ammo-dec25.md. A15/B5 median
  503s cutoff 3/20, dry median 480s, proposal commander
  melee-on-empty, not built here.
- Agincourt spot 5: England 3/5 median 363s cas 238/362 stuck 6/game.
  Plevna spot 2: split, 374/497s cas about 465/368. Calugareni/siege
  full and idle tables partial/owed (VM contention, labelled).
- Tests: build clean, npm test 705/705 + perf 7/7 alone.
- Browser: menu cards=5 exact kept five, archived seven hidden;
  tables harness ran 60+ full games zero NaN/errors. Screenshot
  capture timed out under SwiftShader in this VM; PR5 screenshots
  are the visual record, phone D01-D04 defects remain known.
- Ian Dec 25: publish to live after QA. Publishing exact tree to
  main; commander blobs exact, PR5 not merged.
