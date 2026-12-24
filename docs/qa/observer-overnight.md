# Observer overnight: full table on main 9b3753e (all overnight lanes merged)

**Status: COMPLETE, 2026-12-24.** AI-vs-AI observer QA against main
**9b3753e** (gate 505/505 per integrator), after charge-lab,
deployment-earthworks, target/ammo/general, unit-stats/behavior,
arena/map-assets, ai-order-feedback, melee-mode, square-facing,
earthworks rebuild, Plevna engineered works, Agincourt layout/cavalry,
Bannockburn pikes, troop density, visibility hysteresis, formation
movement, engine core, and the path-timing lever merged on top of the
b792890 stack measured in docs/qa/observer-recheck.md. No balance
tuning applied in this lane (see Flags: Rovine is 0/6 but no one-line
data fix is obvious, so it is flagged, not forced). No publish.

## Method

Same as observer-recheck.md: `scripts/qa-observer-games.mjs`,
`OBS_SHOTS=0`, `OBS_CAP=900`, `OBS_RERUN=0`, fresh `npm run build` of
9b3753e, per-battle JSON checkpointed to
`~/workspace/empire-qa-artifacts/overnight/obs-<id>.json` (seeds 4-6:
`obs-<id>-s456.json`, logs alongside). Priority set first (test, siege,
Agincourt, Plevna, Calugareni), then the full 12 historical. Seeds 1-3
for all 14 scenarios (42 games); seeds 4-6 additionally for Agincourt
and Plevna (requested) and, as they emerged, for Calugareni, Rovine,
Hastings, Bannockburn, Grunwald, and Vaslui (24 extra games, 66 total).
Three invocations ran in parallel on separate ports; games are
sim-stepped, and the determinism re-run below was taken under that
contention. Definitions as in docs/qa/observer-qa.md (stuck/circling
60s windows, casualty stall = longest zero-casualty stretch after
first casualty). Casualties are casA+casB; end men are A vs B
remaining. Historical-winner labels follow observer-recheck.md
(incl. Posada = Hungary king-out).

## Headline

Historical winner holds majority in **10/12** battles on seeds 1-3, up
from **8/12** on b792890 - but the composition rotated and the shape
changed more than the count. Plevna (1/3 -> 3/3, 6/6), Grunwald
(1/3 -> 3/3, 6/6), and Hastings (1/3 -> 2/3) recovered majority;
Rovine flipped the other way (3/3 -> **0/3, 0/6**); Vaslui stayed
inverted (1/3, 2/6); Bannockburn and Calugareni slipped to 2/3
(5/6 each at n=6). Hastings at n=6 is still Norman 2/6 - its seeds
1-3 majority is not robust.

The systemic story is **faster collapse everywhere**. Timer/deadline
endings nearly vanished (recheck: Rovine 540s x3, Hastings 600s x4/6,
Plevna 840s deadline x3/6; now only Hastings s6 ends at the 600s
timer, everything else resolves decisively). Casualty stalls nearly
vanished (recheck max 130s; now max 20s across all 66 games).
Durations compressed hard in the assault battles: Plevna 774/840/215s
-> 99-117s, Hastings 320/600/600s -> 132-203s, Rovine 540s timer ->
153-169s Ottoman wins, Agincourt 176/461/479s -> 150-192s. The
overnight charge/morale/army-collapse/general changes appear to have
swung the recheck's defender advantage into an attacker/charge
advantage: battles now break by rout cascade in ~2-3 minutes rather
than stalling against prepared defenders. That fixed the recheck's
inversions and created Rovine's.

**66/66 games resolved, zero NaN, zero console/page errors, zero
wall-cap timeouts, none unresolved at the 900 cap.**

## Table: seeds 1-3 (winner, duration, casualties A+B, end men, stall, stuck, circling); seeds 4-6 appended where run

| Battle (start men A v B) | s1 | s2 | s3 | Hist |
|---|---|---|---|---|
| Test Battle 564v526 | B 516s, 319+274, 245v252, stall 0, stuck 0, circ 6 | B 656s, 350+293, 214v233, stall 10, stuck 0, circ 1 | A 433s, 313+271, 251v255, stall 0, stuck 0, circ 6 |  |
| Siege Test 464v336 | Defenders 234s, 190+42, 274v294, stall 0, stuck 2, circ 3 | Defenders 90s, 64+37, 400v299, stall 0, stuck 0, circ 0 | Defenders 177s, 116+41, 348v295, stall 0, stuck 0, circ 1 |  |
| Agincourt (hist: England) 614v791 | England 158s, 35+175, 579v616, stall 0, stuck 0, circ 0 | England 168s, 38+189, 576v602, stall 0, stuck 0, circ 0 | England 156s, 29+169, 585v622, stall 0, stuck 0, circ 0 | 3/3 (6/6) | Seeds 4-6: England 192s, 43+248, 571v543, stall 0, stuck 0, circ 2; England 163s, 42+188, 572v603, stall 0, stuck 0, circ 0; England 150s, 39+183, 575v608, stall 0, stuck 0, circ 0.
| Plevna (hist: Romania) 820v513 | Romania 117s, 187+389, 633v124, stall 0, stuck 0, circ 0 | Romania 105s, 167+345, 653v168, stall 0, stuck 0, circ 0 | Romania 100s, 103+375, 717v138, stall 0, stuck 0, circ 0 | 3/3 (6/6) | Seeds 4-6: Romania 102s, 140+350, 680v163, stall 0, stuck 0, circ 0; Romania 100s, 112+341, 708v172, stall 0, stuck 0, circ 0; Romania 99s, 190+351, 630v162, stall 0, stuck 0, circ 0.
| Calugareni (hist: Wallachia) 770v634 | Ottoman 740s, 483+241, 287v393, stall 10, stuck 2, circ 8 | Wallachia 381s, 280+203, 490v431, stall 10, stuck 1, circ 4 | Wallachia 381s, 253+180, 517v454, stall 10, stuck 1, circ 2 | 2/3 (5/6) | Seeds 4-6: Wallachia 405s, 279+189, 491v445, stall 20, stuck 0, circ 2; Wallachia 568s, 365+150, 405v484, stall 10, stuck 0, circ 4; Wallachia 382s, 283+178, 487v456, stall 10, stuck 0, circ 1.
| Sarmizegetusa (hist: Rome) 628v628 | Rome 195s, 139+123, 489v505, stall 0, stuck 4, circ 5 | Rome 376s, 216+270, 412v358, stall 0, stuck 3, circ 7 | Rome 452s, 201+351, 427v277, stall 0, stuck 6, circ 4 | 3/3 |
| Posada (hist: Hungary) 543v367 | Hungary 46s, 34+101, 509v266, stall 0, stuck 0, circ 0 | Hungary 45s, 30+124, 513v243, stall 0, stuck 0, circ 0 | Hungary 49s, 36+115, 507v252, stall 0, stuck 0, circ 0 | 3/3 |
| Rovine (hist: Wallachia) 576v573 | Ottoman 165s, 257+83, 319v490, stall 0, stuck 0, circ 0 | Ottoman 168s, 260+86, 316v487, stall 0, stuck 0, circ 2 | Ottoman 166s, 266+82, 310v491, stall 0, stuck 1, circ 0 | 0/3 (0/6) | Seeds 4-6: Ottoman 154s, 246+85, 330v488, stall 0, stuck 1, circ 1; Ottoman 153s, 212+93, 364v480, stall 0, stuck 0, circ 0; Ottoman 169s, 238+81, 338v492, stall 0, stuck 0, circ 0.
| Targoviste (hist: Wallachia) 349v547 | Wallachia 23s, 7+5, 342v542, stall 0, stuck 0, circ 0 | Wallachia 22s, 10+10, 339v537, stall 0, stuck 0, circ 0 | Wallachia 24s, 10+7, 339v540, stall 0, stuck 0, circ 0 | 3/3 |
| Vaslui (hist: Moldavia) 670v900 | Ottoman 221s, 167+124, 503v776, stall 0, stuck 2, circ 4 | Moldavia 495s, 198+265, 472v635, stall 20, stuck 2, circ 6 | Ottoman 401s, 201+185, 469v715, stall 10, stuck 4, circ 4 | 1/3 (2/6) | Seeds 4-6: Ottoman 154s, 151+69, 519v831, stall 0, stuck 0, circ 6; Moldavia 397s, 150+206, 520v694, stall 20, stuck 4, circ 2; Ottoman 442s, 245+204, 425v696, stall 0, stuck 5, circ 8.
| Hastings (hist: Normandy) 497v709 | Normandy 188s, 128+211, 369v498, stall 0, stuck 2, circ 3 | Normandy 132s, 74+186, 423v523, stall 0, stuck 2, circ 3 | Saxon 151s, 94+199, 403v510, stall 0, stuck 2, circ 6 | 2/3 (2/6) | Seeds 4-6: Saxon 203s, 126+150, 371v559, stall 0, stuck 2, circ 0; Saxon 193s, 75+170, 422v539, stall 0, stuck 2, circ 5; Saxon 600s, 260+289, 237v420, stall 20, stuck 2, circ 13.
| Bannockburn (hist: Scotland) 489v680 | England 83s, 89+87, 400v593, stall 0, stuck 0, circ 0 | Scotland 83s, 81+104, 408v576, stall 0, stuck 0, circ 0 | Scotland 71s, 73+88, 416v592, stall 0, stuck 0, circ 0 | 2/3 (5/6) | Seeds 4-6: Scotland 111s, 120+126, 369v554, stall 0, stuck 0, circ 0; Scotland 67s, 71+100, 418v580, stall 0, stuck 0, circ 0; Scotland 76s, 62+95, 427v585, stall 0, stuck 0, circ 0.
| Crecy (hist: England) 694v886 | England 103s, 184+287, 510v599, stall 0, stuck 0, circ 0 | England 80s, 187+199, 507v687, stall 0, stuck 0, circ 0 | England 75s, 140+225, 554v661, stall 0, stuck 0, circ 0 | 3/3 |
| Grunwald (hist: Poland-Lithuania) 804v677 | Poland-Lithuania 45s, 136+119, 668v558, stall 0, stuck 0, circ 0 | Poland-Lithuania 296s, 342+249, 462v428, stall 0, stuck 1, circ 4 | Poland-Lithuania 152s, 217+169, 587v508, stall 0, stuck 0, circ 0 | 3/3 (6/6) | Seeds 4-6: Poland-Lithuania 80s, 193+156, 611v521, stall 0, stuck 0, circ 0; Poland-Lithuania 45s, 106+123, 698v554, stall 0, stuck 0, circ 0; Poland-Lithuania 173s, 276+224, 528v453, stall 0, stuck 0, circ 2.

## Priority battles

- **Test Battle: B, B, A (516/656/433s).** Long, bloody, no stall
  >10s, zero stuck, circling 6/1/6 (light infantry/skirmishers
  milling). Both armies end near 250 men; army-break threshold is
  doing the ending, not annihilation. Healthy shape.
- **Siege Test: Defenders 3/3 (234/90/177s).** Attackers lose
  190/64/116 men against 42/37/41 defender casualties - walls work,
  perhaps too well: s2 collapses in 90s. Stuck 2 in s1 only (both
  wall-archer units), circling <=3. No unresolved siege, which is
  the historical failure mode here.
- **Agincourt: England 6/6, but the ~2-minute collapse concern is
  confirmed and worse.** 150-192s every seed (recheck 176/461/479s,
  France won s3). English casualties only 29-43 of 614; French
  169-248 of 791; first contact 60s, first rout 80-90s, 10-11 rout
  episodes per game. The French vanguard/main break almost on
  contact with the stakes/archer wedges and the new charge/morale
  model cascades it. Winner is right, battle is over before it
  starts: as a playable/watchable battle this is the clearest
  duration regression in the table. Zero stuck, circling 2 total.
- **Plevna: Romania 6/6, 99-117s - stronger works + path lever
  overshot.** Recheck was Ottoman 774s / Ottoman 840s deadline /
  Romania 215s (Romania 2/6). Now the Ottoman garrison loses
  341-389 of 513 men (66-76%) in under two minutes, first casualty
  10s, first rout 20s, fighting strength at end 96-154, and **no
  melee contact is recorded in any seed** (firstContactT null x6):
  the redoubt garrisons are annihilated by fire before/while the
  assault arrives, despite the engineered tiered works. Either
  parapet/firing-step cover is not protecting against rifle and
  artillery fire at the new lethality, or garrisons are exposed
  outside the cover band. Winner flipped to historical, shape is
  wrong: this reads as a bug-shaped result (works should make the
  assault expensive, Romanian casualties 103-190 are not), not a
  balance success. Zero stuck/circling/stall - clean execution of
  a wrong outcome.
- **Calugareni: Wallachia 2/3, 5/6.** s1 is the outlier: Ottoman
  740s, Wallachia 770->287 (recheck 3/3 Wallachia 442/495/476s).
  Seeds 2-6 Wallachia 381-568s. Longest battle in the set, rout
  episodes 20-30, circling 21 total across 6 games, stuck 4.
  Majority holds at n=6; s1 shows the withdrawal objective can
  still turn into a grind the Ottomans win.

## Rest of the table vs recheck (b792890)

- **Sarmizegetusa Rome 3/3 (195/376/452s)** vs 181/233/326s. Held,
  longer. Stuck 13 and circling 16 across 3 games is the worst
  stuck count in the set (Falxmen x5, auxiliary cavalry, sally
  force, Dacian nobles) - wall/gate routing WARN, no stalls.
- **Posada Hungary 3/3 (46/45/49s)** vs 47/52/54s. Held, near
  identical, zero stuck/circling.
- **Rovine Ottoman 0/6 (153-169s)** vs Wallachia 3/3 at the 540s
  survive-timer. **Robust flip, flagged below.** Wallachia loses
  212-266 men against 81-93 Ottoman in every seed; the marsh
  defence no longer holds at all. Stuck archers from recheck are
  mostly gone (2 episodes in 6 games).
- **Targoviste Wallachia 3/3 (23/22/24s)** vs 33/37/40s. Held and
  even faster; tent raid ends with 12-20 total casualties. Still
  the known too-fast gap, now extreme.
- **Vaslui Moldavia 1/3, 2/6** vs 1/3, 3/6. Still inverted, slightly
  worse at n=6. Moldavian wins are the long games (495/397s);
  Ottoman wins 154-442s. Stuck 17 / circling 30 across 6 games
  (Boyar Cavalry x8, Azaps x6) - worst combined WARN count.
- **Hastings Normandy 2/3, 2/6** vs 1/3, 2/6. Same n=6 count,
  opposite shape: recheck Saxon wins were 600s survive-timer with
  100-130s stalls; now 5/6 games resolve decisively in 132-203s
  and only s6 hits the 600s timer (stall 20s, circling 13).
  Norman archers+crossbowmen stuck exactly 2 episodes every seed
  (12 total), the known missile-unit WARN.
- **Bannockburn Scotland 2/3, 5/6 (67-111s)** vs 3/3 (104/98/88s).
  s1 England 83s is new; pike schiltrons otherwise hold. Zero
  stuck/circling in 6 games - cleanest battle in the set.
- **Crecy England 3/3 (103/80/75s)** vs 118/120/130s. Held, faster,
  zero stuck/circling.
- **Grunwald Poland-Lithuania 3/3, 6/6** vs 1/3, 3/6. Recovered
  fully; durations 45-296s, two 45s collapses (s1, s5) are the
  fast end of the systemic compression. Rout episodes 11-35.

## Flags

- **Rovine 0/6 - the one robust new flip. No tuning applied.**
  Per lane instructions a 0/3 flip only earns a fix if a one-line
  data change is obvious; it is not. The margin is uniform
  (Wallachia ~3x Ottoman casualties, ~160s, all six seeds), which
  points at the systemic charge/morale swing that also compressed
  Agincourt/Plevna/Hastings, not a Rovine data typo. A Wallachian
  morale/quality buff big enough to flip 0/6 would be fitting
  against that systemic change and would likely re-break when the
  charge model is next touched. Decision owed: accept attacker-
  advantage tuning pass globally (charge/morale/army-collapse
  knobs) with a full-table re-run, or buff Rovine specifically
  knowing it masks the systemic effect.
- **Plevna shape (6/6 Romania, no melee contact, garrison loses
  66-76% to fire in <2 min)** - investigate parapet/firing-step
  cover vs rifle/artillery before any balance pass; if cover is
  broken, fixing it moves Plevna, siege, Sarmizegetusa, and
  deployable-works battles together.
- **Agincourt duration (6/6 England, 150-192s, English cas
  29-43)** - winner right, battle too short to play/watch. Same
  systemic lever as Rovine, opposite sign.
- **Hastings/Vaslui at n=6** remain inverted (Norman 2/6,
  Moldavia 2/6) despite Hastings' seeds 1-3 majority. Do not
  quote 10/12 without this.
- **Stuck/circling WARNs (66 games: 51 stuck, 125 circling):**
  Vaslui 17/30, Sarmizegetusa 13/16, Hastings 12/30 (known Norman
  missile units), Calugareni 4/21, Test 0/13, Grunwald 1/6,
  Siege 2/4, Rovine 2/3, Agincourt 0/2. Zero both: Posada,
  Targoviste, Plevna, Bannockburn, Crecy. No stall >20s anywhere
  (recheck had 100-130s stalls) - the stall problem is gone,
  replaced by collapse speed.
- **NaN/errors/unresolved:** none in 66 games.

## Determinism

Agincourt seed 1 re-run in a separate invocation under parallel load
(`obs-agincourt-determinism.json`): **identical** - winner England,
158s, end 579v616, cas 35+175, contact/rout 60/90s, rout episodes
11, stall/stuck/circling 0/0/0, and per-unit rows byte-identical
(all fields equal except wall/perf/shots bookkeeping).

## Verdict per battle

| Battle | Verdict |
|---|---|
| Test Battle | PASS (mixed winners, long, clean) |
| Siege Test | PASS majority defenders 3/3; s2 90s collapse fast |
| Agincourt | PASS winner 6/6, FAIL duration (150-192s collapse) |
| Plevna | PASS winner 6/6, FAIL shape (no contact, garrison annihilated by fire) - cover investigation owed |
| Calugareni | PASS majority (2/3, 5/6), s1 740s Ottoman grind outlier |
| Sarmizegetusa | PASS (3/3), stuck/circling WARN at walls/gates |
| Posada | PASS (3/3, unchanged) |
| Rovine | FAIL (0/6 robust flip) - flagged, systemic, no one-line fix |
| Targoviste | PASS winner (3/3), 22-24s too fast (known gap, worse) |
| Vaslui | FAIL majority (1/3, 2/6), worst stuck/circling WARNs |
| Hastings | MIXED (2/3 seeds 1-3 but Norman 2/6; shape fixed, count not) |
| Bannockburn | PASS majority (2/3, 5/6, cleanest WARN profile) |
| Crecy | PASS (3/3) |
| Grunwald | PASS (3/3, 6/6, recovered; two 45s collapses) |

Headline for the morning report: **10/12 historical majority on
seeds 1-3 (was 8/12), 66/66 resolved, 0 NaN/errors, stalls and
timer endings essentially gone - bought with systemic ~2-3 minute
rout collapses. Rovine 0/6 is the new robust flip, Plevna and
Agincourt have the right winner for the wrong shape, and Hastings/
Vaslui are still inverted at n=6.**
