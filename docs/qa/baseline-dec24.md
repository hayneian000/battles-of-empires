# Baseline Dec 24 batch (Task 4) - stop before Task 5

Branch `agent/review-dec24` from `64ebda3`, all 25 Dec24 lanes merged.
NOT live. Ian reviews first. Task 5 AI commander is someone else's:
no `commander.ts` added, `ai.ts` not restructured (lane-local changes
only, listed in the integrator report). This doc is the baseline the
commander work tunes against. Stop here.

## What is proven, what is not

- Gate: `gate:fast` 678/679 in one serial run; the one failure was
  the known perf-ceiling timing flake (tick slice 77.8ms ceiling,
  BOE-067), green on isolated rerun (7/7). Build clean.
- Tuning-longer (lane A) observer after-table is still UNVERIFIED:
  pure-model A/B only (docs/qa/tuning-longer.md). The spot check
  below is n=3 per battle post-merge with many systems changed at
  once (posture, threat tiers, tuning, readability); it cannot
  isolate tuning's effect and is not a balance proof.
- Measure4 120-game baseline is PRE-merge (sim-identical to
  64ebda3), not post-merge proof.
- Scorer (`~/workspace/boe-scorer`) covers custom battle skill
  ladder only; Part 2/3 not measured. No full scorer baseline is
  claimed here.
- Screenshots are headless SwiftShader; iPhone 17 is ground truth
  for mobile. Device retest by Ian still owed.

## Pre-merge baseline (measure4, 6 battles x 20 seeds, AI-vs-AI)

Source: docs/qa/measure-4b4c-pacing-posada.md (complete 2026-12-25).

| Battle | Hist wins | Duration s med (mean, range) | Casualties med A / B | First contact med |
|---|---|---:|---:|---:|
| Agincourt 614v791 | England 20/20 | 158 (166, 134-263) | 36 (6%) / 176 (22%) | 55 |
| Hastings 497v709 | Normandy 7/20 | 230 (328, 95-600) | 133 (27%) / 196 (28%) | 25 |
| Plevna 820v513 | Romania 18/20 | 330 (353, 239-545) | 454 (55%) / 366 (71%) | 200 |
| Rovine 576v573 | Wallachia 0/20 | 167 (167, 141-228) | 249 (43%) / 86 (15%) | 25 |
| Targoviste 349v547 | Wallachia 20/20 | 24 (24, 22-25) | 8 (2%) / 6 (1%) | 15 |
| Posada 543v367 | King out 20/20 | 47 (47, 45-50) | 33 (6%) / 108 (30%) | 20 |

Key findings: field battles collapse in 2.5-3 min with a cliff end
(loser fighting 50% to end median 14s Agincourt, 26s Rovine;
friends-routing mechanism, 60% of loser routs had 3+ routing
friends within 66m at median 19% unit losses). Rovine inverted
hard (0/20). Hastings inverted softer (7/20, 30% timer). Plevna
median 330s, first contact 200s, attacker casualties 55%.
Targoviste 24s and Posada 47s end on objective; Posada king out
20/20 but Hungarian column 70% alive (median casualties 30%) -
historical shape gap is army too intact, fences delay king only
1-2s total.

## Post-merge observer spot check (seeds 1-3, 13/15 done)

13/15 games completed before integrator stop (plevna/s3 and
calugareni/s3 not run; raw log/json in
`~/workspace/empire-qa-artifacts/review-dec24/`). All resolved,
nan=false, err=0 in every completed game.

| Battle | s1 | s2 | s3 | Durations s | Casualties A+B |
|---|---|---|---|---|---|
| test (custom) | a | b | a | 720 / 486 / 403 | 729 / 623 / 569 |
| siege | a | b | a | 103 / 273 / 93 | 111 / 349 / 109 |
| Agincourt | a (England) | b (France) | b (France) | 306 / 457 / 363 | 548 / 756 / 622 |
| Plevna | b (Ottoman) | a (Romania) | not run | 374 / 497 | 825 / 845 |
| Calugareni | a | a | not run | 443 / 444 | 486 / 460 |

Direction vs measure4 pre-merge: battles much longer and far
bloodier (Agincourt 158s median / ~212 cas pre-merge vs 306-457s /
548-756 cas post-merge, France wins 2/3 vs England 20/20
pre-merge; Plevna split 1-1 vs Romania 18/20 pre-merge). Tuning +
posture + threat tiers together overshot duration/casualties and
flipped historical shape at Agincourt/Plevna in this small sample.
Stuck units recur at Agincourt (8/8/12) and Calugareni (5/3);
circling warnings in most games. This needs Ian's pacing call
before commander tuning, not silent acceptance.

Caveats: n=3, many systems changed at once, headless. Compare
direction only against measure4. Full 12-battle observer table
still owed before any balance claim.

## Idle-player spot check

Not run in this batch (VM restart killed the first observer run;
second run stopped at 13/15 to finish). Idle-player matrix still
owed. Scorer idle bot exists for custom battle only; no idle
baseline is claimed.

## Questions for Ian (from measure4, still open)

Pacing:
1. Target duration band: field battles median Agincourt 158s,
   Rovine 167s, Hastings non-timer 190s pre-merge. Is 2.5-3 min
   intended, or should battles run 4-6 min?
2. Collapse shape: soften friends-routing / raise rout resilience,
   or is the cliff desired?
3. Rovine 0/20 and Hastings 7/20 with 30% timer: global pacing
   lever first, or battle-specific balance first?
4. Plevna shape (18/20, 330s, contact 200s, attacker cas 55%):
   accept, or target earlier contact / lower casualties?
5. Targoviste 24s, 14 total casualties: intended raid sprint, or
   should objective/alarm give a real fight?

Posada:
6. Target shape: 60s, 90s, 120s+? What Hungarian casualty % counts
   as army wrecked (now median 30%, column 70% alive)?
7. Lever: slow king/column (90s needs ~2.4 m/s avg vs current
   4.55), lengthen (+100m adds only ~22s), real blockers
   (halt-and-clear/funnel, only option adding +40-70s), or combo?
8. Acceptable king-death rate in observer seeds if slowing/blocking
   raises it from current 0/20?

Publish:
9. Approve publishing `agent/review-dec24` live after device
   retest, or hold for commander (Task 5) first?

## Stop

Baseline recorded. Task 5 commander not started by integrator.
Branch shared for commander tuning; live site unchanged.
