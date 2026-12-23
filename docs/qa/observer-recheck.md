# Observer recheck: full 12-battle table on the balance2 + perf + ai-objective-fix stack

**Status: COMPLETE table, 2026-12-23.** All 12 historical battles,
AI-vs-AI, seeds 1-3 (36 games), against main **b792890** (merge of
agent/ai-objective-fix on top of agent/perf-astar-bake on top of
balance2). This combined stack had never been observer-run: balance2's
table predates both later lanes, the perf lane smoke-tested seed 1 of
three battles, and the ai-objective-fix observer numbers were taken on
a branch that did **not** contain the perf lane
(`git merge-base --is-ancestor 1926870 f2ec458` = false). Seeds 4-6
were additionally run for the four battles that flipped majority, and
a same-seed determinism re-run was done. No data or engine changes in
this lane; see "Tuning decision" for why.

## Method

`scripts/qa-observer-games.mjs`, `OBS_SHOTS=0`, `OBS_CAP=900`,
`OBS_RERUN=0`, one battle per invocation, sequenced, per-battle JSON
checkpointed to `~/workspace/empire-qa-artifacts/recheck/obs-<id>.json`
(seeds 4-6: `obs-<id>-s456.json`, logs alongside). Fresh `npm run
build` of b792890 in the lane worktree. Definitions as in
docs/qa/observer-qa.md (stuck/circling 60s windows, casualty stall =
longest zero-casualty stretch after first casualty). Casualties below
are casA+casB; end men are A vs B remaining.

## Headline

Historical winner holds majority in **8/12** battles (balance2:
12/12). Four battles flipped to 1/3 on seeds 1-3: **Vaslui, Plevna,
Hastings, Grunwald** - in all four the historical winner is the side
that must advance/assault into a prepared defender. Defender-
historical battles held or improved (Crecy, Rovine, Agincourt).
36/36 games resolved, zero NaN, zero console/page errors, zero
wall-cap timeouts, no unresolved-at-cap.

Seeds 4-6 on the flipped four soften two of them: Grunwald and Vaslui
are 3/6 coin flips, Hastings is a robust inversion (Norman 2/6,
mostly 600s survive-timer Saxon wins), Plevna is also robustly inverted (Romanian 2/6).

## Table: seeds 1-3 (winner, duration, casualties A+B, end men, stall, stuck, circling)

| Battle (historical winner) | s1 | s2 | s3 | Hist |
|---|---|---|---|---|
| Sarmizegetusa (Rome) | Rome 181s, 120+141, 508v487, stall 0, stuck 0, circ 6 | Rome 233s, 182+153, 446v475, 0, 2, 6 | Rome 326s, 217+134, 411v494, 0, 4, 4 | 3/3 |
| Posada (Hungary, king out) | Hungary 47s, 32+98, 511v269, 0, 0, 0 | Hungary 52s, 37+133, 506v234, 0, 0, 0 | Hungary 54s, 36+130, 507v237, 0, 0, 0 | 3/3 |
| Rovine (Wallachia) | Wallachia 540s timer, 314+113, 262v460, 50, 1, 5 | Wallachia 540s timer, 250+110, 326v463, 50, 1, 2 | Wallachia 540s timer, 305+119, 271v454, 40, 1, 6 | 3/3 |
| Targoviste (Wallachia) | Wallachia 33s, 40+5, 309v542, 0, 0, 0 | Wallachia 37s, 30+3, 319v544, 0, 0, 0 | Wallachia 40s, 29+5, 320v542, 0, 0, 0 | 3/3 |
| Vaslui (Moldavia) | Ottoman 304s, 241+308, 429v592, 0, 2, 1 | Moldavia 114s, 135+197, 535v703, 0, 2, 0 | Ottoman 318s, 232+349, 438v551, 0, 1, 4 | 1/3 |
| Calugareni (Wallachia) | Wallachia 442s, 270+168, 500v466, 20, 2, 1 | Wallachia 495s, 315+218, 455v416, 50, 0, 0 | Wallachia 476s, 283+205, 487v429, 40, 4, 3 | 3/3 |
| Plevna (Romania) | Ottoman 774s, 544+352, 253v151, 70, 0, 2 | Ottoman 840s deadline, 575+390, 222v113, 100, 0, 3 | Romania 215s, 408+383, 389v120, 0, 0, 2 | 1/3 |
| Hastings (Normandy) | Normandy 320s, 243+283, 254v426, 0, 3, 2 | Saxon 600s timer, 255+326, 242v383, 0, 2, 13 | Saxon 600s timer, 200+290, 297v419, 130, 5, 8 | 1/3 |
| Bannockburn (Scotland) | Scotland 104s, 115+179, 374v501, 0, 0, 0 | Scotland 98s, 113+185, 376v495, 0, 0, 1 | Scotland 88s, 94+123, 395v557, 0, 0, 0 | 3/3 |
| Crecy (England) | England 118s, 192+195, 502v691, 0, 0, 0 | England 120s, 202+203, 492v683, 0, 0, 0 | England 130s, 140+283, 554v603, 0, 0, 0 | 3/3 |
| Grunwald (Poland-Lithuania) | Teutonic 113s, 267+174, 537v503, 0, 0, 0 | Teutonic 69s, 201+111, 603v566, 0, 0, 0 | Poland-Lithuania 102s, 237+172, 567v505, 0, 0, 3 | 1/3 |
| Agincourt (England) | England 176s, 70+192, 544v599, 0, 0, 1 | England 461s, 119+256, 495v535, 30, 0, 4 | France 479s, 153+246, 461v545, 40, 0, 11 | 2/3 |

Start men (A v B): Sarmizegetusa 628v628, Posada 543v367, Rovine
576v573, Targoviste 349v547, Vaslui 670v900, Calugareni 770v634,
Plevna 797v503, Hastings 497v709, Bannockburn 489v680, Crecy 694v886,
Grunwald 804v677, Agincourt 614v791.

## Comparison vs balance2 (and ai-objective-fix where it superseded)

- **Sarmizegetusa Rome 2/3 + s3 unresolved at 900 (323v343) ->
  3/3 decisive (181/233/326s).** Ai-fix alone was 206/351/884s; the
  884s grind is gone on the combined stack. Improved.
- **Posada Hungary 3/3 at 47/52/54s, column cas 98/133/130 -
  byte-identical rows to ai-fix.** Path timing does not touch this
  battle. Held.
- **Rovine Wallachia 2/3 (540 timer x2, Ottoman 286s) -> 3/3, all
  540s survive-timer.** Majority improved; still timer-only wins,
  Wallachia ends with fewer men than the Ottomans every seed
  (262-326 vs 454-463) - historically honest shape per the objective
  text, but no decisive rout. One stuck unit every seed: Wallachian
  Archers flagged stuck 70-540s, path 0 (see WARNs).
- **Targoviste Wallachia 2/3 at dawn 660s, stalls 140-290s
  (balance2) -> 3/3 at 33/37/40s** (ai-fix alone 38/68/39s), tent
  struck, zero stalls/stuck/circling. Held/improved; still very fast
  (ai-fix's own honest gap).
- **Vaslui Moldavia 2/3 (98s, Ottoman 130s, 424s) -> 1/3 (Ottoman
  304s, Moldavia 114s, Ottoman 318s).** FLIPPED majority on seeds
  1-3; seeds 4-6 Moldavia 223s / Ottoman 277s / Moldavia 156s, so
  3/6 overall: a coin flip, not a robust inversion. Boyar Cavalry
  stuck episodes early in most seeds (10-150s windows).
- **Calugareni Wallachia 2/3 all at 780s adjudication (balance2) ->
  3/3 decisive (442/495/476s)** (ai-fix alone 780 adjudication /
  456 / 500s; seed1 now resolves by executed withdrawal instead of
  adjudicating). Improved.
- **Plevna Romania 3/3 (178/538/206s balance2; 188/530/206s ai-fix
  alone) -> 1/3 (Ottoman 774s, Ottoman 840s deadline, Romania
  215s).** FLIPPED majority. Seed1 row is exactly the perf lane's
  shipped-budget smoke row (Ottoman 774s, 253v151): the ai-fix lane
  does not touch Plevna's outcome, path timing does. Seed2 stall
  100s, ends at the 840s deadline with Romania down to 222 men.
  Seeds 4-6: Romania 167s / Ottoman 840s deadline (stall 120s) /
  Ottoman 840s deadline, so Romanian 2/6 overall with three of six
  games ending at the deadline. Robust inversion, not n=3 noise.
- **Hastings Normandy 2/3 (438s, Saxon 600 timer, 441s) -> 1/3
  (Normandy 320s, Saxon 600 timer x2).** FLIPPED majority; seeds 4-6
  Saxon 600 / Saxon 600 / Normandy 573s, so Norman 2/6: robust
  inversion, and the Saxon wins are survive-timer with casualty
  stalls of 100-130s (s3-s6) - the Norman attack stalls out rather
  than being routed. Seed1 row is exactly the perf lane's 3000/tick
  row (Norman 320s, 497->254, 709->426). Circling spikes: 13/8
  episodes s2/s3 (balance2 s1: 3); Norman archers/crossbowmen stuck
  for long windows in every seed.
- **Bannockburn Scotland 3/3 (143/108/87s) -> 3/3 (104/98/88s).**
  Held, slightly faster.
- **Crecy England 3/3 (600 timer/111/121s) -> 3/3 decisive
  (118/120/130s), zero stuck/circling.** The timer seed is gone.
  Improved.
- **Grunwald Poland-Lithuania 3/3 (171/94/79s) -> 1/3 (Teutonic
  113/69s, PL 102s).** FLIPPED majority on seeds 1-3; seeds 4-6 PL
  70s / PL 85s / Teutonic 146s, so 3/6 overall: coin flip. Rout
  episodes 20-24 per game - both armies shatter fast either way.
- **Agincourt England 2/3 (450/168s, France 548s) -> 2/3 (176/461s,
  France 479s).** Held; seed1 row is exactly the perf lane's
  3000/tick row (England 176s, 614->544, 791->599). Circling 11
  episodes in s3.

## Diagnosis of the flips

The delta vs balance2 is the perf lane's time-sliced A* (3000
expansions/sim tick, provisional straight-leg marching while a search
resolves) plus ai-objective-fix (objective-commit, exit-zone, raid
exit). Attribution evidence:

1. Three seed-1 rows reproduce the perf lane's shipped-budget smoke
   table **exactly** (Plevna Ottoman 774s 253v151, Hastings Norman
   320s, Agincourt England 176s) - ai-fix does not move those
   battles; path timing is the whole delta there.
2. Posada reproduces ai-fix exactly; Targoviste/Calugareni/
   Sarmizegetusa match ai-fix's direction and improve further -
   objective-commit gains survive the combined stack.
3. Direction is systematic, not random: all four majority flips are
   battles where the historical winner must advance/assault into a
   prepared defender (Plevna redoubt assault, Hastings uphill
   assault, Grunwald advance into the Order's line, Vaslui
   counterattack/flank charge), while defender-historical battles
   improved or held (Crecy timer seed -> decisive, Rovine 2/3 ->
   3/3, Agincourt held). Provisional-leg marching desyncs assault
   waves and arrival order; stationary defenders pay nothing.
   Bannockburn (Scots advance) is the exception - held 3/3, faster.
4. The perf lane already documented budget as a balance knob: 2000/
   tick flipped Agincourt+Hastings s1, 3000 flipped Plevna s1, 4000
   restored Agincourt+Hastings s1 direction (Plevna at 4000 was not
   run). Diagnostic (not shipped, reverted after measuring):
   budget 4000/tick, Hastings+Plevna seeds 1-3 only
   (`diag4000-*.json` in the artifacts dir). Hastings Norman 2/3
   (563s, Saxon 600 timer, 188s - majority restored, stalls 120s
   remain), Plevna Romanian still 1/3 (Ottoman 686s, Romania 241s,
   Ottoman 840s deadline). Budget alone is not a clean lever: it
   fixes Hastings' majority, not Plevna's, and re-shifts every
   other battle's chaos unmeasured.

## Tuning decision: none in this lane

No data/AI-parameter tuning was applied, deliberately:

- Four simultaneous majority flips from one systemic timing change is
  broad retuning territory (explicitly out of scope here), and
  per-battle data buffs would mask the timing effect rather than fix
  it. Balance2 already pushed these four hard (Hastings Norman
  morale/trait up, Plevna Romanian morale 85 / quality 1.15 / guns
  1.45, Grunwald Polish up / Teutonic down, Vaslui quality
  redistribution at the spec-pinned 1.34 ratio); further buffs have
  no spec justification left and balance2 documented these levers
  flipping seeds chaotically in both directions.
- Two of the four (Grunwald, Vaslui) are 3/6 coin flips at n=6;
  tuning against seeds 1-3 alone would be fitting noise.
- The honest levers are engine/perf-side and need a coordinator/Ian
  decision: path budget (3000 vs 4000 expansions/tick, frame-cost
  tradeoff measured on VM only), provisional-leg behaviour for AI
  assault orders, or AI order priority in the path queue. Any of
  those re-shifts chaos everywhere and needs a full-table re-run,
  not a per-battle patch.

Hastings (Norman 2/6, timer wins with 100-130s stalls) and Plevna
are the two that most need that decision; Grunwald/Vaslui need
larger n before anyone touches them.

## Flags

- **Majority-inverted (seeds 1-3):** Vaslui, Plevna, Hastings,
  Grunwald. At n=6: Hastings robustly inverted (2/6), Grunwald and
  Vaslui coin flips (3/6), Plevna robustly inverted (2/6).
- **Unresolved/adjudication-only:** none unresolved at the 900 cap.
  Timer/deadline endings: Rovine 540s x3 (survive objective, by
  design), Hastings 600s x2 of 3 (x4 of 6), Plevna s2 840s deadline.
  Calugareni and Sarmizegetusa no longer adjudicate/grind.
- **Stall >80s:** Plevna s2 100s; Hastings s3 130s (and s4 130s,
  s5 100s, s6 130s). All other 34 seed 1-3 games <=70s.
- **Stuck episodes:** Hastings 10 total across s1-3 (Norman
  archers/crossbowmen, windows up to 20-320s, path ~0 - missile units
  with a destination >10m away that never move; they still shoot, so
  WARN not proven bug, but it is new vs balance2's s1 stuck=2).
  Rovine Wallachian Archers stuck 70-540s all three seeds. Vaslui
  Boyar Cavalry stuck early most seeds. Calugareni Hasan's azaps
  stuck 140-442s s1. Sarmizegetusa Dacian archers/falxmen stuck late
  s2/s3. Zero stuck: Posada, Targoviste, Plevna, Bannockburn, Crecy,
  Grunwald, Agincourt.
- **Circling spikes:** Hastings s2 13, s3 8; Agincourt s3 11;
  Rovine 5/2/6; Sarmizegetusa 6/6/4. Zero: Posada, Targoviste,
  Crecy, Bannockburn (1 total).
- **NaN/errors:** none in 36 seed 1-3 games (nor seeds 4-6).

## Determinism

Hastings seed 1 re-run in a separate invocation
(`obs-hastings-determinism.json`): identical - winner Normandy,
320s, end 254v426, cas 243+283, first contact/casualty/rout
30/10/50s, rout episodes 15, stall 0, stuck 3, circling 2, and
per-unit rows byte-identical.

## Verdict per battle

| Battle | Verdict |
|---|---|
| Sarmizegetusa | PASS, improved (3/3 decisive, grind gone) |
| Posada | PASS, unchanged from ai-fix (3/3) |
| Rovine | PASS majority (3/3), timer-only wins, stuck archers WARN |
| Targoviste | PASS (3/3, fast - known ai-fix gap) |
| Vaslui | COIN FLIP (1/3 seeds 1-3, 3/6 overall) - larger n, do not tune yet |
| Calugareni | PASS, improved (3/3 decisive, no adjudication) |
| Plevna | FAIL majority (Romania 1/3, 2/6 overall, deadline endings) - engine/perf decision owed; budget 4000 does not fix it |
| Hastings | FAIL majority (Norman 1/3, 2/6 overall, timer+stall shape) - engine/perf decision owed |
| Bannockburn | PASS (3/3) |
| Crecy | PASS, improved (3/3 decisive) |
| Grunwald | COIN FLIP (1/3 seeds 1-3, 3/6 overall) - larger n, do not tune yet |
| Agincourt | PASS majority (2/3, same as balance2) |

Gate: `npm run gate:full` green, 312/312 (build + tsc + imports + ownership + tests), report-only lane so this confirms the base.
