# Tuning-longer: global collapse-speed A/B (lane A)

**Status: params chosen and pinned; observer after-table BLOCKED by
VM contention on 2026-12-24 (see Attempts).** Branch
`agent/tuning-longer` from 64ebda3. Owned files only:
combat/morale/command/ballistics/ai + tests + this doc + lean QA
harness. No publish.

## Before (observer overnight, main 9b3753e, docs/qa/observer-overnight.md)

Historical majority 10/12 (seeds 1-3); Hastings Norman 2/6 and
Vaslui Moldavia 2/6 at n=6, Rovine Wallachia 0/6.

| Battle | Before (seeds 1-3) | Shape |
|---|---|---|
| Test | B 516s, B 656s, A 433s | healthy, long |
| Siege | Def 234/90/177s | walls work, s2 fast |
| Agincourt | England 158/168/156s (6/6: 150-192s), cas 29-43 + 169-248 | winner right, collapse ~2 min |
| Plevna | Romania 117/105/100s (6/6: 99-117s), garrison cas 341-389/513, no melee contact | annihilated by fire |
| Calugareni | Ottoman 740s, Wallachia 381/381s (5/6) | longest, slog risk if slowed |
| Rovine | Ottoman 165/168/166s (0/6), Wallachia cas 212-266 vs 81-93 | robust flip, marsh defence gone |
| Targoviste | Wallachia 23/22/24s, cas ~7+5 | raid-objective artefact, see below |
| Hastings | Normandy 188/132s, Saxon 151s (2/6), Saxon wins 151-203s + 600s timer | Norman mass-routing |
| Vaslui | Ottoman/Moldavia/Ottoman (2/6) | inverted, stuck/circling worst |
| Bannockburn | England 83s, Scotland 83/71s (5/6: 67-111s) | fast |
| Crecy | England 103/80/75s | fast |
| Grunwald | Poland-Lithuania 45/296/152s (6/6) | two 45s collapses |

Diagnosis (overnight doc + code read): systemic rout cascade, not
per-battle data. Morale target stacked loss x55 + recent-casualty
x160 (cap 35) + flank/rear threat from ANY enemy within 62m
(-14/-24) + routing neighbours -9 each (cap 24, radius 66m), and
morale fell toward target at 5.2/s. A unit at 25% losses, 10%
recent casualties, flank threat and two routing neighbours had
target 13.3 - below the rout line 17 on first contact. Army
adjudication then ended battles early: routing-cascade at 45%
routing / 45% fighting (only ~10% casualties), general-dead at
40% fighting, rout break point 30% fighting. Reserves and
counterattacks committed the moment ANY friend was engaged, so
every wave (Agincourt main battle) arrived at first contact and
broke together. Charge shock caps 52/45/34 with ripple x0.38
(x1.6 if routed) pre-broke neighbours.

## Experiments / chosen params (all moderate, no single lever maxed)

| Lever | Before | After | Rationale |
|---|---|---|---|
| Morale loss weight | x55 | x48 | mauled units waver before routing |
| Recent-casualty weight/cap | x160 / 35 | x110 / 26 | sudden loss shocks, does not delete |
| Routing neighbours | -9 each, cap 24, r66m | -5 each, cap 15, r54m | cascade damping, local panic only |
| Fatigue morale | x0.18 | x0.14 | tired != broken |
| Morale drift down/up | 2.6 / 1.15 per 0.5s | 1.7 / 1.0 | shock window for reserves/general |
| Flank/rear threat radius | any enemy <62m | <48m (cav-near <72m kept) | dense battles left half the army flank-threatened |
| Army break point (rout) | 30% fighting | 26% | adjudication after the fight, not during |
| Survive break points | A 24% / B 28% | A 20% / B 24% | Rovine/Hastings defenders get rope |
| Capture/captureHold | 20% / 22% | 17% / 19% | Plevna garrison stands longer |
| Routing cascade | >=45% routing, <=45% fighting | >=52%, <=40% | rally window stays open |
| General-dead collapse | <=40% fighting | <=34% | dead general hurts, does not end it |
| Charge shock coeff/caps | x9, 52/45/34 | x7.5, 46/38/28 | rear still routs (lab spec), front holds |
| Morale ripple | x0.38, routed x1.6 | x0.26, routed x1.35 | neighbours waver, not pre-break |
| Melee grind rate | fighters x.010 | x.0085 (-15%) | position decides, grind trades over minutes |
| Missile lethality | killChance x.78 | x.68 | fire decides, does not annihilate alone (Plevna) |
| Melee fatigue gain / power | +0.9/s, x(1-f*.004) | +0.65/s, x(1-f*.003) | longer grind without exhaustion collapse |
| Reserve commit | any friend engaged | engaged men >=35% of fighting men (or strength <0.82, enemy <85m) | second wave, Agincourt main battle |
| Counterattack commit | any friend engaged | engaged men >=20% (or enemy <78m) | Hastings wings react, not at first skirmish |

Story objectives (escape/raid/checkWithdraw) keep the 12%
backstop and cascade/general exemption: Posada/Targoviste/
Calugareni endings stay objective-owned.

Pure-model A/B (node, same inputs both sides; pinned in
tests/tuning-longer.test.mjs):

| Case | Before | After |
|---|---|---|
| Morale target, 25% losses + 10% recent + flank + 2 routing | 13.3 (routs) | 28.0 (wavers) |
| Morale target, 40% losses + 20 recent | 35.2 | 43.6 |
| Charge 60v120 front shock (cas 15.2) | 20.8 | 17.3 |
| Charge 60v120 flank shock (cas 25.9) | 40.6 | 33.9 |
| Charge 60v120 rear shock (cas 35.1) | 52.0 (cap) | 46.0 (cap, still routs steady) |
| Ripple, shock 40 at 20m, defender routed | 14.7 | 8.5 |
| Cascade adjudication | ends at 45% rout / 42% fight | continues; ends 55% / 38% |

Expected observer direction (to verify, not claimed): Agincourt/
Bannockburn/Crecy/Grunwald longer with French/English second
waves; Rovine Wallachia stands toward the 540s survive timer
(historical shape, watch stall); Hastings Norman mass-routing
damped; Plevna garrison survives fire into melee; Test/
Calugareni are the slog watch (already 433-656s / 381-740s -
grind/fatigue cuts are deliberately the smallest levers).
Historical risk is concentrated in Hastings (Saxon defence also
damped) and Rovine timer-stall; both need the after-table.

## Targoviste 22-24s is not a tuning problem

Raiders spawn ~75m from the sultan tent (24,-55); tent hp 60
(scene.ts) burns at 9/s under raider proximity (objectives.ts),
so ~10s ride + ~7s burn strikes the tent, raid AI leaves, and
Vlad (spawn z=-138, exit z=-152) is out in ~23s with ~12 total
casualties. Global morale/combat tuning cannot fix this without
masking it. Fix belongs to objectives/data/scene (tent hp/burn
rate, spawn distance, or Vlad must enter the camp before the
exit counts) - flagged, not touched (not owned).

## Attempts (observer A/B blocked by contention, 2026-12-24)

VM load 46-95 for hours (parallel lanes), memory ~0.7-1.6 GB
available. Stock harness baseline (priority+flipped, seeds 1-3,
3 lanes): games hit 1200s wall-cap at t=60 sim-s (block
1500-2640s wall, load 57-86); VM restarted twice (SIGTERM).
Retry: page-ready expired (180s) at load ~53. Vite build OOM
killed twice (exit 137) after tsc passed; esbuild bundle works
(3s) and is what the lean harness serves via OBS_DIST.
Lean harness (scripts/qa-tuning-observer.mjs, 15-min page-ready,
checkpoint/resume) Targoviste smoke: page-ready still expired.
No after-table is claimed from any of this.

## Rerun (when load < ~15)

    npm run build
    OBS_SHOTS=0 OBS_CAP=900 OBS_RERUN=0 \
      OBS_ONLY=test,siege,agincourt,plevna,calugareni,rovine,targoviste,hastings,vaslui,bannockburn,crecy,grunwald,sarmizegetusa,posada \
      OBS_SEEDS=1,2,3 OBS_OUT=/tmp/tuning-after.json \
      node scripts/qa-observer-games.mjs

Acceptance: priority durations up without stall >30s or timer
slog (Test/Calugareni watch), historical >=10/12 with Rovine/
Hastings improved or held, casualties up in Agincourt/Plevna
(English/Romanian pay more), no unresolved/NaN. If Rovine flips
to a 540s stall or Hastings drops below 2/6, dial back
survive break points / routing-neighbour weight first - those
are the defender-favouring levers.

## Conflicts / integrator notes

- src/objectives.ts briefing text still says "breaks below 30%
  still fighting" (not owned; hud.ts reads collapseThreshold
  dynamically). One-line text fix owed by integrator/objectives.
- tests/target-ammo-general, combat, ai-order-feedback pins
  updated to the new adjudication/morale numbers in this branch.
- dist-esb*/ are local esbuild observer bundles, not committed;
  delete before merge. Vite build itself OOMed under contention
  (tsc passed); gate:full still owed on a quiet VM.
