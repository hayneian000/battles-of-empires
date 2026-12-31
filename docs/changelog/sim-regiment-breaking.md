## agent/sim-regiment-breaking - regiments break by loss pace (#18)

- Loss shock: long-memory recent-loss accumulator (~20s half-life)
  in `src/ballistics.ts`, fed per tick from `src/morale.ts`;
  `recentCas` drain unchanged (AI/disorder/under-fire read it).
- Loss term steepens past 35% losses so a regiment at a quarter
  strength cannot read "steady", even near its general.
- Quick losses (55% in 30s) rout line infantry; gradual losses
  (60% over 5 min) leave it wavering but standing at 40%.
  Steadier troops hold longer only via starting morale.
- New `tests/regiment-breaking.test.mjs` (pace harness mirroring
  updateMorale). Rout reasons name heavy/sudden losses with the
  new weights; debug overlay shows loss shock.
