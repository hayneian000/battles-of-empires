## agent/dec25-posada - Posada pass actually blocks (BOE-095)

- Root cause: Posada barricades/abatis were plain `fence` features -
  crossing x0.5, 1-2s delay. King rode out in 43-47s with ~73% of
  the column alive (baseline seed 1 fresh: B win 43s, Hungarian
  casualties 27%; measure4 n=20 median 47s).
- Real blockers: barricades tagged `tag:'barricade', side:'a'` in
  posada data (north exit eff. z=-96 hp1380, second abatis z=-40
  hp1230, mid abatis z=34 hp1090, south entry z=146 hp800; flipNS
  authored) are solid collision (movement.ts pure barricade core)
  until enemy foot halted at the face clears them by HP/work.
  Mounted troops cannot clear felled trees - king/knights wait on
  infantry. Missile foot half rate, engaged half again, frontage
  diminishing returns (60 foot ~10.5 HP/s). Owner side never clears
  its own barricade. Toasts on halt/cleared, debris on breach,
  objective text shows casualty % and barricades standing.
- Slower column/king: defile pace in movement (column x0.5,
  escape/king x0.38, routers exempt, other battles untouched).
- Objective: Wallachia wins at >=60% Hungarian casualties (dead /
  initial), checked before king escape (objectives.ts
  escapeOutcome pure core); king dead / column destroyed / 780s
  unchanged. Both objective texts state the 60% rule.
- No ai.ts change; commander hook `commanderTick(u, knownEnemy)`
  preserved exact (commander only active custom/rout anyway).
- Tuning iter2: Wallachian ambush/exit scales down (archers 0.62,
  militia 0.625, exit inf/boyars 0.85; A 543->434 men), Hungarian
  column up (inf/knights 1.2, archers/crossbow 1.1; B 367->412),
  barricade HP x~1.45 vs iter1.
- Measured (lean harness, AI-vs-AI both sides, seeds 1-5 / 1-3):
  iter1 A 5/5, durations 227/210/206/215/270 median 215s, every
  game ended on the 60% casualty rule with king halted at the
  north barricade - too short, too lethal. Iter2 (current):
  s1 A 329s casB 47% (king dead at exit), s2 B 319s casB 52%,
  s3 B 348s casB 48%; median 329s, A 1/3. Target (>=300s median,
  A 40-60% over 20 seeds) met on n=3 only - NOT validated.
  Coordinator 20-seed full-table validation owed; iterate after
  if miss. Stuck episodes in iter1 were barricade-queue halts
  (tail/king waiting behind abatis 30-135s), intended halt
  behaviour, not pathing stuck; iter2 stuck counts in harness JSON.
- Tests: tests/posada-barricades.test.mjs (6, red-green: data
  tags/HP/king-behind-barricades, work rates, worker geometry,
  defile pace, 60% adjudication order, wiring + commander hook).
  data-snapshot.json posada entry regenerated (scenario hash,
  features 12, men 434/412).
- Gaps: no 20-seed validation (CPU contention, lane wrapped at
  n=3 iter2); no screenshot/visual check of wider barricades;
  player-as-Wallachia cannot clear own barricades to sally;
  BOE-095 stays OPEN for systemic pacing in other battles.

Iter3 (coordinator, after merged-tree validation): iter2 seeds 1-10
AI-vs-AI gave Wallachia 1/10, median 332s (316-405), Hungarian
casualties median ~198/412 (48%) - duration fixed, winner balance
missed. Iter3 moves scales halfway back toward iter1 while keeping
iter2 barricade HP and defile pace: ambush archers 0.62->0.71,
peasants 0.625->0.74, exit infantry 0.85->0.92, boyars 0.85->0.9;
column 1.2->1.12, column missile 1.1->1.05, king guard unchanged.
Men 434v412 -> 487v387. Validation: fresh 20-seed full table.
