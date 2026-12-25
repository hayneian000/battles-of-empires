# Measure 4b/4c: pacing durations/casualties, friends-routing/army collapse; Posada column

**Status: COMPLETE, 2026-12-25.** Measure only. No tuning, no game
changes, no publish. Branch `agent/measure4` from 64ebda3. This doc
is the only repo change.

## Headline

120/120 games completed: 6 priority battles x 20 seeds (seeds 1-20
each), AI-vs-AI. Historical winner: Agincourt 20/20, Targoviste
20/20, Posada (king out) 20/20, Plevna 18/20, Hastings (Normandy)
7/20, Rovine (Wallachia) 0/20.

| Battle | Hist wins | Duration s med (mean, range) | Casualties med A / B | First contact med |
|---|---|---|---|---|
| Agincourt 614v791 | England 20/20 | 158 (166, 134-263) | 36 (6%) / 176 (22%) | 55 |
| Hastings 497v709 | Normandy 7/20 | 230 (328, 95-600) | 133 (27%) / 196 (28%) | 25 |
| Plevna 820v513 | Romania 18/20 | 330 (353, 239-545) | 454 (55%) / 366 (71%) | 200 |
| Rovine 576v573 | Wallachia 0/20 | 167 (167, 141-228) | 249 (43%) / 86 (15%) | 25 |
| Targoviste 349v547 | Wallachia 20/20 | 24 (24, 22-25) | 8 (2%) / 6 (1%) | 15 |
| Posada 543v367 | King out 20/20 | 47 (47, 45-50) | 33 (6%) / 108 (30%) | 20 |

A = side a (player side in observer), B = side b. Medians rounded.
Hastings duration is bimodal: 6/20 hit the 600s survive timer (all
Saxon wins); non-timer median is 190s, range 95-500, split 7-7.
Normandy wins median 154s; Saxon wins median 335s.

Short version:
- Field battles collapse in about 2.5-3 min (Agincourt 158s,
  Rovine 167s, Hastings non-timer 190s). The end is a cliff:
  loser fighting 50% to end is median 14s at Agincourt, 26s at
  Rovine, and first-loser-rout to end is 34s in Normandy-win
  Hastings.
- Friends-routing is the cliff mechanism at Agincourt: 60% of
  loser rout events had 3+ routing friends within 66m at the prior
  sample, 73% had 2+, at median 19% unit losses. Loser rallies:
  1 total in 20 games.
- Rovine is inverted hard, not marginal: 0/20, Wallachia loses
  43% to Ottoman 15%, every seed. Hastings is inverted softer:
  Normandy 7/20, and 30% of games run to the timer.
- Plevna changed shape completely after the parapet fix
  (84ed96d): overnight 99-117s with no melee contact; now median
  330s, first contact median 200s, Romania wins 18/20 but loses
  55% of the attackers. Ottoman defenders lose 71%.
- Targoviste (24s) and Posada (47s) end on objective before any
  collapse. No routs at Targoviste in 20/20; Posada routing is
  negligible (15 rout events total across 20 games, 0 rallies).

## Method and feasibility

Harness: custom measure.mjs based on scripts/qa-observer-games.mjs,
headless Chromium, AI-vs-AI, sampled every 5 sim-s. Recorded per
game: winner, duration, casualties, per-side men/fighting/routing
series, rout transitions with nearby-routing-friends count (66m,
prior sample, matching src/morale.ts), rallies, end unit states.
Posada additionally per-unit tracks (x, z, men, state, morale,
engaged, hidden). Raw JSON, harness, and analyzers in
`~/workspace/empire-qa-artifacts/measure4/` (laneA-F.json,
measure.mjs, analyze.py, analyze2.py, analyze-final.txt,
analyze2-final.txt). Analyzer dedupes by battle/seed; final set is
exactly seeds 1-20 per battle, no crashed rows, no NaN. One
console error total: AudioContext device error in Plevna seed 18,
no sim impact visible.

Build note: fresh `npm run build` / `vite build` in the worktree
OOM-killed under VM contention. The dist measured is main's
2026-12-24 02:26 UTC build, i.e. 84ed96d (Plevna parapet cover).
The only diff from 84ed96d to 64ebda3 is a one-line CSS brace fix
in index.html, no sim change. So results are sim-identical to
64ebda3 as far as the diff shows.

Validation against overnight (9b3753e, docs/qa/observer-overnight.md):
- Targoviste, Hastings, Rovine, Posada: every overnight seed
  reproduced exactly (winner, duration, casualties, end men).
- Agincourt: seeds 1-2 exact; seeds 3-6 diverge (e.g. s3 156s
  cas 29+169 overnight vs 144s cas 28+138 fresh; s6 150s vs
  263s). 84ed96d touched generic earthworks/combat, not only
  Plevna, so Agincourt stakes are the plausible cause. Winner
  unchanged in all seeds.
- Plevna: changed by design (parapet fix), see below.

Feasibility: 20 seeds x 6 was feasible only with checkpoint/resume
and lane splitting. Game wall time summed to about 21.3 lane-hours
(Plevna alone 7.8h, median 1064s wall/game under contention;
overnight wall was 20-240s/game). VM load repeatedly hit 40-116
on 4 CPUs, lanes were OOM-killed and killed by runtime restarts,
and page loads took minutes to tens of minutes. Completed games
were checkpointed after each game and resumed; no seed was rerun
into the final set except discarded partial attempts (one truncated
Rovine seed 1 under an early wall cap, and duplicate in-flight
games stopped after a split). Final n is a real 20 per battle,
not a projection.

## 4b pacing and collapse, per battle

Collapse mechanics in code (src/command.ts armyCollapse, checked
after objective wins): rout battles break at 30% fighting; survive
24% (a) / 28% (b); capture/captureHold 20% / 22%; escape/raid/
checkWithdraw 12% backstop only. Routing-cascade trigger (not
story objectives): routing >=45% and fighting <=45% with foe
fighting higher. General-dead trigger: general dead and fighting
<=40%. No collapse adjudication before 45s. End-trigger labels
below are a proxy from end fighting/routing fractions, not a code
instrumentation readout.

Friends routing (src/morale.ts + ballistics.ts moraleTarget):
nearby routing friends within 66m cost -9 morale each, capped
-24 (3+ friends); rout threshold morale <17 plus faction trait.
For scale: 30% losses about -16.5, flank threat -14, rear threat
-24, general near +10, general dead -16. So 2-3 routing friends
is a rear-threat-sized hit; 1 friend is a nudge. Rally gate is
about 42s routing plus morale >42 (24s / 34 near general);
shattered units never rally.

### Agincourt: textbook friends-routing cliff

England 20/20. Duration median 158s, p10 141, p90 183; two long
outliers (s4 250s, s6 263s, also the bloodiest: England cas 66
and 103). Casualties median England 36 (6%, range 19-103),
France 176 (22%, range 138-271). First contact 55s every seed;
contact to end median 104s.

Loser (France) timeline, medians: first rout 80s (range 75-90),
fighting <=70% at 125s, <=50% at 140s, <=40% at 154s, end 158s.
Rout to end median 77s, but fighting-50% to end only 14s (mean
23s, max 108s in the long outliers). 70% of all casualties happen
after the first French rout. End fighting fraction median 0.30,
peak routing fraction median 0.46. End proxy: 11/20 fight
threshold, 9/20 routing cascade.

Rout events: France 216 total, median 11/game. Nearby routing
friends distribution 0/1/2/3+ = 24/35/28/129. So 60% routed with
3+ friends routing nearby (max morale penalty), 73% with 2+.
Median unit loss at rout 19%; 197/216 were engaged at the prior
sample; 0 shattered. England rout events: 2 total. French rallies:
1 total in 20 games. This is one-way collapse: units break at
modest losses because the line around them is already running,
and essentially nobody comes back.

### Rovine: inverted, gradual-er cascade, winner rallies

Ottoman 20/20, Wallachia 0/20. Duration median 167s, range
141-228. Casualties Wallachia median 249 (43%, range 212-275),
Ottoman 86 (15%, range 72-126). First contact 25s every seed.
No timer endings (540s survive cap never reached).

Loser (Wallachia) timeline, medians: fighting <=70% at 105s,
first rout 112s (range 90-160), <=50% at 140s, <=40% at 148s,
<=30% at 160s, end 167s. Rout to end median 50s; fighting-50%
to end 26s. End fighting fraction median 0.21 (survive threshold
for side a is 0.24; end proxy 20/20 fight threshold). Peak
routing fraction median 0.35. Only 21% of casualties occur after
first loser rout, vs 70% at Agincourt: Rovine is lost by attrition
first, cascade second.

Rout events: Wallachia 147 total, friends distribution
39/35/31/42 (50% with 2+, 29% with 3+), median loss at rout 44%,
rallies 2 total. Ottoman 85 total, distribution 55/27/2/1 (only
4% with 2+), median loss at rout 34%, rallies 30 total. Clean
contrast: winner-side units rout in isolation and rally (about
1.5 rallies/game); loser-side routs cluster and do not recover.
Any global friends-routing softening will also touch this
inversion; direction is not obvious without a test.

### Hastings: bimodal, early Norman routs, timer problem

Normandy 7/20 (seeds 1, 2, 9, 11, 13, 16, 19), Saxons 13/20.
Duration median 230s is not a useful single number: 6/20 timer
endings at 600s (all Saxon), non-timer median 190s range 95-500
split 7-7. Casualties overall median Saxon 133 (27%), Norman
196 (28%). Timer games are bloody both ways (cas medians 238 and
245) and still end with Saxon fighting median 186, Norman 300.

Split by outcome:
- Normandy wins (7): duration median 154s (six seeds <=188s, s19
  500s outlier). Loser (Saxon) first rout median 105s, rout to
  end median 34s. Late cliff, like Agincourt.
- Saxon non-timer wins (7): duration median 228s, range 151-335.
  Loser (Norman) first rout median 45s, rout to end median 183s.
  Norman units break early but the battle drags on.
- Timer (6): loser first rout median 45s, battle runs another
  555s to the survive timer.

Rout events: side a (Saxon) 91 total, friends distribution
38/28/12/13, median loss at rout 21%, 0 shattered. Side b
(Norman) 162 total, distribution 62/46/22/32, median loss at
rout 34%, 101/162 shattered. Loser rallies 2 total, winner
rallies 5 total across 20 games. End proxy: 6 timer, 6 routing
cascade, 4 fight threshold, 4 other/general/objective. Hastings
pacing is not one problem: fast Norman-win cliffs, slow Saxon
grinds, and a 30% timer rate. A single global pacing lever will
move these in different directions.

### Plevna: parapet fix worked, now a long bloody grind

Romania 18/20, Ottoman holds seeds 6 and 8. Duration median
330s, mean 353, p10 278, p90 410, range 239-545. Casualties
Romania median 454 (55%, range 381-533), Ottoman 366 (71%,
range 333-393). First casualty 5s; first melee contact median
200s, range 155-300, in every seed; contact to end median 122s.

Overnight comparison (pre-parapet-fix, n=6): duration 99-117s,
Romania cas 103-190, Ottoman cas 341-389, no melee contact in
6/6, Romania 6/6. Now the assault takes about 3x longer, melee
happens, the garrison still loses about 71%, and the attacker
pays 55% for it. Ottoman-win seeds are the longest-contact ones
(first contact 205s and 300s, durations 392s and 410s).

Collapse shape is destruction, not cascade: loser fighting
<=70% median 65s, <=50% 152s, <=40% 222s, <=30% 290s, end 330s.
Peak routing fraction median only 0.08. Loser rout events 90
total at median 75% unit losses, 53/90 shattered; winner rout
events 78 at median 71% losses. Friends distribution loser
42/20/11/17 (31% with 2+). Rallies: loser 2 total, winner 21
total (seed 16 alone had 8 rallies in a 545s game). End proxy
19/20 fight threshold. Question for Ian is shape, not speed:
is a 5.5 min median assault at 55% attacker casualties the
intended Plevna, or should contact come earlier / casualties
come down?

### Targoviste: 24s raid, no battle yet

Wallachia 20/20, duration median 24s range 22-25, casualties
median 8 vs 6, first contact median 15s (sampled), contact to
end median 11s, zero rout events in 20/20, loser fighting
fraction 0.99 at end. This is objective speed, not morale or
collapse pacing. If Ian wants a fight here, the lever is raid
objective/alarm timing, not friends-routing.

## 4c Posada column: timing, length, blockers

Static geometry (effective coords after flipNS, north = -z, exit
objective (0,-150) r=26, exit reached at z <= -148, |x| <= 26):
Hungarian column 8 units, head z=-22 to tail z=+128, length
150m, spacing about 22m; king z=+66 (88m behind head, 62m ahead
of tail); abatis fence z=+34 splits the column 4/4 with the king
in the rear segment; north barricade fence z=-96; south barricade
z=+146 behind the tail; exit-block infantry z=-104, boyars
z=-128. King distance to exit line 214m. King speed 5.8, run
x1.62 = 9.4 m/s pre-terrain; escape plan runs only within 85m of
exit (ESCAPE_RUN_WITHIN_M in src/ai.ts); column runs once the
ambush is sprung. Foot column run speed about 3.1-3.5 m/s. The
king outruns his own column by design.

Fresh results, n=20: king out 20/20, duration median 47s range
45-50, king average speed 214m/duration median 4.55 m/s. King
ends with 12-18 of 20 men (median 15), steady 11/20, wavering
9/20, never routing or destroyed. Hungarian casualties median
108 (30%, range 87-126); column alive at end median 70% (range
66-76%), fighting median 70% (range 58-76%). Wallachian
casualties median 33 (6%). Historical shape asked: king out,
army wrecked, over a fight. Current shape: king out in under
50s, army about 70% intact. That gap is real and stable across
20 seeds, not seed noise.

Column shape over time, medians across 20 seeds (z, north is
more negative):

| t s | Column length m | Head z | Tail z | King z | Hungarian men |
|---|---|---|---|---|---|
| 0 | 150 | -22 | 128 | 66 | 367 |
| 5 | 135 | -38 | 98 | 41 | 366 |
| 10 | 129 | -54 | 76 | 28 | 349 |
| 15 | 132 | -70 | 63 | 1 | 332 |
| 20 | 131 | -82 | 49 | -24 | 320 |
| 25 | 124 | -88 | 36 | -51 | 304 |
| 30 | 114 | -89 | 25 | -78 | 292 |
| 35 | 104 | -95 | 8 | -94 | 280 |
| 40 | 104 | -111 | -7 | -111 | 272 |
| 45 | 110 | -132 | -23 | -132 | 264 |

Reading: the column compresses from 150m to about 104m by
35-40s (bunching: adjacent pairs under 15m go 0 at t0 to median
5 at t30, 4 at t40), then stretches again as the king exits.
The king catches the head by about t35 and is the head at t40-45
(head z = king z). The tail is still at z=-23 at t45, 73m south
of the north barricade. Most of the column never reaches the
exit block before the battle ends.

Crossing times (first 5s sample at/past the line, medians):
- King: abatis z=+34 by 10s, mid z=0 by 15-20s, north barricade
  z=-96 by 35-40s, exit-zone edge z=-124 by 45s, out at 45-50s.
  Only the king crosses the exit-zone edge, in 20/20.
- Head infantry crosses the north barricade in 13/20 (median
  40s); second infantry 5/20; front knights 8/20. Crossbowmen,
  archers, rear infantry, rear knights: 0/20.
- Rear units cross the abatis late: archers median 15s, rear
  knights 20s, rear infantry 30s. The abatis segments the column
  in time, but nothing holds the rear segment.

King z-progress speed by segment, medians: 0-10s 3.8 m/s,
10-20s 5.2, 20-30s 5.3, 30-40s 3.3, 40-50s 5.5. The 30-40s
dip is the exit-block fight/barricade zone. It costs roughly
12m vs holding 5.3 m/s, about 2s. Ambush reveal at 5s in 20/20,
first casualty 5-10s, first contact 15-20s, boyars first engaged
15-20s, exit-block infantry first engaged 30s in 20/20.
Hungarian casualties by 10s bucket, medians: 18, 28, 28, 20,
12. The ambush does its damage early; by the time the king is
at the barricade the casualty rate is already falling.

Blockers as built: fence crossing is x0.5 speed inside a band
about 4m deep (src/movement.ts), path cost x2
(src/terrain-field.ts). The king crosses abatis plus north
barricade for a total delay of about 1-2s. Fences are speed
bumps, not blockers. Nothing forces a halt, a clear action, a
funnel fight, or a segmentation delay. The exit block is the
only real check (boyars counterattack, infantry holds), and in
20/20 it delays the king by seconds, not tens of seconds.
Routing is a non-factor: 15 rout events total across 20 games,
0 rallies, Hungarian rout events 6 total all shattered at
median 52% losses.

### Posada options for Ian (proposals only, nothing applied)

Sizes are arithmetic from the measured medians. Needed added
king time: about +43s to reach a 90s battle, about +73s to
reach 120s, from the 47s median.

1. Slow the king/column in the pass.
   - 90s battle needs king average about 2.4 m/s; 120s needs
     about 1.8 m/s, roughly foot pace. Current average 4.55.
   - Levers: ESCAPE_RUN_WITHIN_M 85 to 0-40, king speed, column
     run gating, pass terrain speed factor for mounted.
   - Risk: king caught/killed flips to ahistorical Wallachian
     win. King currently ends at median 15/20 men, so there is
     some margin, but Dec 22 tuning notes in posada.ts say
     infantry counterattack or king-in-column flipped the result
     in 43-47s. Any slow-down needs a king-death rate check.
2. Lengthen the column/pass/king distance.
   - +50m king distance at current average adds about 11s;
     +100m adds about 22s. Lengthening alone cannot reach
     90-120s without a much bigger map change.
   - Tail is already 18m from the south barricade; spacing
     22m to 30m lengthens the column to about 206m but pushes
     the tail past the barricade unless the head moves north,
     which shortens the king run. North extension means moving
     exit block plus objective, map-bound.
   - Lengthening does put more of the column in the ambush for
     longer, which helps the army-wrecked shape even if duration
     only grows modestly.
3. Blockers that actually block.
   - Abatis/barricade as halt-and-clear: impassable until hp
     cleared by melee/fire, with a gap funnel. Or rockfall
     slow/stun zone. Or segmentation that holds the rear
     segment (king) while the head fights the exit block.
   - This is the only option that can add +40-70s of king time
     without making the king walk the whole pass. Current fence
     delay is 1-2s total, so this is a new mechanic, not a
     number tweak.
   - Risk: same king-killed flip. Delay likely has to come with
     column protection or reduced exit-block pressure, and the
     acceptable king-death rate is Ian's call.

Combinations are plausible (modest slow + real blocker, or
lengthen + blocker). Casualty outcome under any option is
unknown from measurement alone; Hungarian casualties are
front-loaded (median 74 of 108 in the first 30s), so doubling
duration will not automatically double casualties.

## Ask Ian

4b pacing:
1. Target duration band: field battles now median Agincourt
   158s, Rovine 167s, Hastings non-timer 190s. Is 2.5-3 min the
   intended battle length, or should battles run 4-6 min?
2. Collapse shape: Agincourt fighting-50% to end is 14s and 60%
   of loser routs had 3+ routing friends nearby at 19% losses.
   Soften friends-routing (weight -9 / cap -24), raise the rout
   threshold resilience, or is the cliff the desired feel?
3. Constraints: Rovine 0/20 and Hastings 7/20 with 30% timer
   endings. Global pacing lever first, or battle-specific
   balance (Rovine/Hastings) before touching global morale?
4. Plevna shape: 18/20, median 330s, first contact 200s,
   attacker casualties 55%, defender 71%. Accept, or target
   earlier contact / lower casualties?
5. Targoviste at 24s with 14 total casualties: intended raid
   sprint, or should the objective/alarm give a real fight?

4c Posada:
6. Target shape first: 60s, 90s, 120s+? What Hungarian
   casualty percentage counts as army wrecked (now median 30%,
   column 70% alive)?
7. Lever preference: slow, lengthen, real blockers, or a
   combination? Sizes above: slow to 2.4 m/s for 90s,
   +100m lengthening only buys about 22s, blockers must add
   about +43s for 90s / +73s for 120s.
8. Acceptable king-death rate in observer seeds if slowing or
   blocking raises it from the current 0/20?
