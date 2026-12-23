## agent/observer-recheck - full 12-battle observer table on balance2 + perf + ai-objective-fix

Report-only lane, no data or engine changes (one diagnostic budget
experiment, measured and reverted, below). Detail:
docs/qa/observer-recheck.md; JSON/logs in
~/workspace/empire-qa-artifacts/recheck/.

Why: balance2 verified historical majority 12/12, but perf
(time-sliced A*, provisional-leg marching at 3000 expansions/tick)
and ai-objective-fix merged after it, and the ai-fix observer numbers
were taken on a branch without perf. The combined stack (main
b792890) had never been run as a table.

Method: scripts/qa-observer-games.mjs, OBS_SHOTS=0, cap 900, seeds
1-3 all 12 historical battles sequenced with per-battle JSON, plus
seeds 4-6 for the four majority flips and a determinism re-run.
36/36 resolved, zero NaN/errors/timeouts, no unresolved-at-cap.
Determinism: Hastings s1 re-run identical incl. per-unit rows.

Result: historical majority 8/12.
- Held/improved: Sarmizegetusa Rome 3/3 decisive (181/233/326s, the
  ai-fix 884s grind and balance2 900-cap unresolved both gone),
  Posada Hungary 3/3 at 47/52/54s (identical to ai-fix), Rovine
  Wallachia 3/3 survive-timer 540s, Targoviste Wallachia 3/3
  33/37/40s tent-struck, Calugareni Wallachia 3/3 decisive
  (442/495/476s, no more 780 adjudication), Bannockburn Scotland
  3/3, Crecy England 3/3 decisive (timer seed gone), Agincourt
  England 2/3.
- Flipped majority (seeds 1-3): Plevna Romania 1/3 (Ottoman 774s,
  Ottoman 840s deadline, Romania 215s; 2/6 at n=6, three deadline
  endings), Hastings Normandy 1/3 (320s, Saxon 600 timer x2; 2/6 at
  n=6, timer wins with 100-130s stalls), Vaslui Moldavia 1/3 and
  Grunwald Poland-Lithuania 1/3 (both 3/6 coin flips at n=6).

Diagnosis: path timing, systemic. Seed-1 rows for Plevna/Hastings/
Agincourt reproduce the perf lane's 3000/tick smoke table exactly;
Posada reproduces ai-fix exactly. All four flips are assault-side
historical winners; defender-historical battles improved or held.
Provisional-leg marching desyncs assault waves; stationary defenders
pay nothing. Diagnostic (reverted, not shipped): budget 4000/tick
restores Hastings majority (Norman 2/3) but Plevna stays 1/3, and
every other battle re-shifts unmeasured - budget alone is not a
clean lever.

Tuning: none, deliberately. Four flips from one systemic timing
change is broad retuning, out of scope; balance2 already pushed
these four to their spec-justified limits, and two are n=6 coin
flips. The lever is engine/perf-side (path budget, provisional-leg
behaviour for AI assault orders, AI queue priority) and needs a
coordinator/Ian decision plus a full-table re-run. GAPS balance
bullet updated to this reality (task-directed; fragment convention
noted).

Flags: stall >80s only Plevna s2 100s and Hastings s3-s6
100-130s. Timer/deadline endings: Rovine 540x3 (by design),
Hastings 600 x4 of 6, Plevna 840 x3 of 6. Stuck WARNs: Hastings
Norman missile units long windows every seed, Rovine Wallachian
Archers 70-540s all seeds, Vaslui Boyar Cavalry early, Calugareni
azaps, Sarmizegetusa Dacian archers/falxmen late. Circling spikes
Hastings s2 13, Agincourt s3 11.

Gate: `npm run gate:full` green, 312/312 (build + tsc + imports + ownership + tests), report-only lane so this confirms the base.
