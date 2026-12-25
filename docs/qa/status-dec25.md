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
