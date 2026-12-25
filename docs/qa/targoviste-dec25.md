# Targoviste Dec 25 tuning - fight through the camp

Branch `agent/dec25-targoviste` from `c58533d` (commander PR integrated,
custom-only; commander files untouched, ai.ts hook preserved).
Target (Ian): exception 2-4 min median at 1x, raiders fight through
pickets and the waking camp to the sultan's tent instead of riding
straight, staged alarm + distance/blockers, no unit slowing, no new
timer, Wallachia wins 40-60% AI-vs-AI over 20 seeds.

## Baseline at c58533d (scripts/qa-targoviste.mjs, AI-vs-AI)

Seeds 1-5 completed before the shared-page harness hung under VM
contention (seeds 6-20 not run; measure4 pre-merge 20 seeds gave the
same shape: Wallachia 20/20, median 24s, casualties 8/6).

| Seed | Winner | Duration | Cas A/B | Alarm 25/50/75/100 | Tent struck | Engaged units A/B | Vlad end |
|---|---|---:|---:|---|---:|---|---|
| 1 | a | 22s | 8/7 | 15/15/20/20 | 20s | 1/2 | -60,-137 |
| 2 | a | 22s | 6/5 | 15/15/20/20 | 20s | 1/2 | -63,-136 |
| 3 | a | 21s | 11/5 | 15/15/20/20 | 20s | 1/2 | -66,-134 |
| 4 | a | 22s | 7/6 | 15/20/20/20 | 20s | 1/2 | -58,-135 |
| 5 | a | 21s | 5/6 | 15/15/20/20 | 20s | 1/1 | -60,-136 |

Median 22s, Wallachia 5/5, median casualties 7/6. Vlad never really
left his start (-60,-138): another raider burned the tent at 20s and
Vlad was already north of the exit approach. Alarm saturated by 20s.

Root causes: pickets awake but south of the camp (z=74) against a
north raid; 43m stakes gap directly in front of the sultan's tent
with nobody in it; camp infantry asleep in the south camp; raid AI
ordered every raider straight to the tent area and only fought the
sultan; tents burned by proximity even while the raider was in melee
with the guard; alarm +7/s per melee contact pair (+1.25/s engaged,
+3/volley) so the 25/50/75 waking waves were not staged in time.

## Changes

- Data (`src/data/battles/targoviste.ts` only): pickets north of the
  guard line covering the gap (14,-94); both Ottoman infantry units
  become guard-line blockers flanking the gap (-16,-70 / 52,-70,
  facing north); stakes gap narrowed 43m -> 19m (x 11..30); sipahi
  reserves within intercept distance of tent/north exit. Men counts
  unchanged (349v547); snapshot hash regenerated for targoviste only.
- Alarm staged in time (`src/objectives.ts` pure core constants,
  Targoviste-only literals in `src/combat.ts`): melee +0.5/s per
  contact pair (was 7), engaged +0.35/s (was 1.25), volley +0.8
  (was 3), guns +3 (was 14). Burning tents still +16 each.
- Burning is full-rate only under an unengaged raider beside the
  tent/supply, a third of the rate in melee (`raidBurnRate`;
  unengaged-only in v1, softened after seeds 1-8 below).
- Raid AI (`src/ai.ts` pure core + raid case): raiders fight close
  blockers at/north of the tent line (`raidBlocker`) instead of
  riding past; leaving raiders still ride out.
- Picket AI (`picketAction`): shoot closing raiders, fall back to
  the guard line, hunt once alarm >= 75. No screen-plan flight
  through the camp.
- No unit speeds changed, no new timer (existing 660s dawn kept),
  objective scoring/exit unchanged in this pass.

Tests: `tests/targoviste-raid.test.mjs` (6) red before / green after;
ai-objective, playtest-bugs, balance-tuning, romanian-early,
data-registry, earthworks, terrain, ai-posture, ai-stall targeted
suites green. Full gate + final 20-seed table: see below / pending
coordinator full table if CPU contention blocks the local run.

## After v1 (seeds 1-8 measured; CPU contention stopped the run)

| Seed | Winner | Duration | Cas A/B | Alarm 25/50/75/100 | Tent struck | Engaged A/B |
|---|---|---:|---:|---|---:|---|
| 1 | b | 164s | 154/93 | 20/25/30/40 | - | 5/8 |
| 2 | a | 130s | 134/119 | 20/25/30/35 | 130s | 5/7 |
| 3 | a | 107s | 124/104 | 20/25/35/40 | 107s | 5/7 |
| 4 | b | 128s | 129/95 | 20/25/30/40 | - | 5/7 |
| 5 | b | 151s | 139/108 | 20/25/35/40 | - | 5/8 |
| 6 | b | 209s | 147/113 | 20/25/30/35 | - | 5/8 |
| 7 | b | 100s | 122/84 | 20/25/30/40 | - | 5/7 |
| 8 | b | 207s | 176/144 | 20/25/30/40 | - | 5/8 |

Seeds 1-5 (iteration sample): Wallachia 2/5 (40%), median 130s,
median casualties 134/104 - inside both target bands.
Seeds 1-8: Wallachia 2/8 (25%, below the 40-60% band), median
140.5s (inside 2-4 min), range 100-209s, median casualties
136.5/106, tent struck 2/8, first contact 5-10s, 7-8 camp units
engaged per game (baseline 1-2). Fight-through and duration are
fixed; winner balance is not yet proven and trends Ottoman.
Alarm waves spread to 20/25/30/35-40 (baseline 15/15/20/20) but
still compress because 6-8 contact pairs fight at once.

Post-measurement tweak (NOT yet sim-validated, coordinator 20-seed
table is the validation): engaged raiders burn at 0.35 rate instead
of 0 (`raidBurnRate`), aimed at the tent-struck bottleneck (2/8).
If the 20-seed table still misses Wallachia 40-60%, next levers in
order: alarm melee 0.5 -> 0.35/s per pair (later hunt), guard-line
infantry scale 1.14 -> 1.0 with azap mass restored south, raid
score for decoy/supply burning. Do not slow units or add a timer.

## Coordinator validation of 0.35 (merged tree 81209f3, seeds 1-6)
Wallachia 5/6, durations 45/111/45/44/94/55 (median 50s), median
casualties ~81/41 - overshot both bands. Engaged burn cut
0.35 -> 0.12; fresh 20-seed validation follows. Posada iter3 in the
same run: Wallachia 8/20 (40%), median 371s (230-452), median
casualties ~97/219 - target met.
Engaged burn 0.12 validation seeds 1-6: Wallachia 0/6, durations
177/155/194/150/94/110 (median 152s, in band), casualties heavy.
Undershot winner band; burn raised to 0.22 for fresh validation.
Engaged burn 0.22 validation seeds 1,3,4: Wallachia 3/3 at
59/64/57s - sharp threshold between 0.12 and 0.22. Trying 0.17.
