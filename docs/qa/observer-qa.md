# Observer QA games (AI-vs-AI, seeded)

**Status: COMPLETE matrix, 2026-12-22.** Agincourt, Hastings, Test
Battle (1700s custom), Vaslui and Plevna, AI-vs-AI, explicit seeds
1/2/3 (n=3 per scenario, 15 games), plus a same-seed determinism
re-run and a seed-1 screenshot replay of all five. Matrix ran against
main **b92bd83** (terrain Lane D + code-split phase 2; observer mode
had not landed yet). The branch was then rebased onto main **965ad72**
(observer mode + terrain Lane C woods merged) and smoke re-run there;
see "Rebase smoke" below. Results JSON and screenshots are gitignored
artifacts in `~/workspace/empire-qa-artifacts/observer-qa/`
(`observer-qa-results.json`, `observer-shots-results.json`,
`screenshots/observer-<scenario>-s1-{contact,rout,end}.png`, run logs).

## Method

`scripts/qa-observer-games.mjs` (renamed from the dead lane's
`qa-observer.mjs`: the observer-mode lane owns that filename on main
for its UI QA; this script is the seeded multi-game matrix). Games
start via `__game.startScenario(id, 'ai', seed)` /
`__game.startBattle({aiVsAi:true, seed})` for Test, cap 900
sim-seconds, state sampled every 10 sim-seconds through the additive
`__game.simulateSampled` debug probe (fixed 1/20s steps, same as
`simulate()`, now also calling `sampleObserver()` per step to match).
Seeds reach `startBattle`'s explicit seed parameter through the debug
API (additive `src/debug.ts`: unit id/engaged/order/destination in
`getState()`, optional seed, `simulateSampled`, `setSimming`).

Per game: winner, duration, start/end men, casualties per side, first
contact (first engaged sample) / first casualty / first rout, rout
episodes, longest zero-casualty stall after first casualty, stuck and
circling episodes, NaN flag, console/page errors, wall time.
Definitions (script header): stuck = 60s window, alive, not
routing/destroyed/escaped, never engaged, destination >10m away in
>=half the samples, net <3m and path <6m; circling = 60s window,
path >=25m but net <=8m. Unit centres sampled every 10s, positions
rounded to 1m. Stuck/circling are WARNs for eyeballing, not failures;
exit code is nonzero on unresolved-at-cap, NaN, console/page error,
wall-cap timeout, crash, or a differing determinism re-run.

Detector honesty: the first seed-1 pass used a looser stuck rule and
flagged redoubt garrisons holding their post (Plevna stuck=11) and
firing lines (Test stuck=11); the destination-distance rule fixed
that (seed-1 replay: stuck=0 both). Seeds 2/3 then flagged Hastings
knights "stuck 70-600s" - they had escaped off-field and frozen with
a far destination; excluding `escaped` fixed that too. Corrected
stuck total for the whole matrix is **1 unit** (Test s2 Light
Infantry, two overlapping windows 300-400s). Raw episode lists in the
JSON predate the escaped fix for seeds 2/3; the table below uses
corrected counts.

Environment honesty: headless Chromium (SwiftShader) on a VM shared
with many parallel lanes; 1-minute load swung 0.3-26 and the VM
restarted twice mid-matrix (checkpoint/resume JSON kept every
finished game). Early blocks ran ~5 wall-s per sim-s because the rAF
render loop kept drawing between QA blocks; suspending it
(`setSimming` + `simulateSampled({quiet})`) roughly halved block
time, to ~0.5-1 wall-s per sim-s. Wall times are environment
numbers, not game perf. Screenshots are 384x256, quality=low,
canvas-only (`snapshotPng`, 25-91s each under load; first attempt at
a 60s shot timeout failed and the script now disables shots for the
rest of a run after a shot failure instead of poisoning the page
queue repeatedly).

## Results (main b92bd83, seeds 1-3)

Side A is the first-listed faction (England / Anglo-Saxons /
Redcoats / Moldavia / Romanians). Men left includes routing men.
"720" is the global time-limit adjudication in `src/objectives.ts`
(fighting strength decides), not a battlefield decision; Hastings
600 is its survive-to-dusk objective.

| Scenario | Seed | Winner | Duration (sim-s) | Men A start->end | Men B start->end | Cas A+B | Contact | First rout | Rout eps | Stall | Stuck* | Circling | NaN/err |
|---|---:|---|---:|---|---|---|---:|---:|---:|---:|---:|---:|---|
| Agincourt | 1 | A England | 312 | 614->495 | 791->503 | 119+288 | 50 | 120 | 13 | 10s | 0 | 3 | no |
| Agincourt | 2 | B France | 299 | 614->484 | 791->584 | 130+207 | 50 | 110 | 11 | 10s | 0 | 1 | no |
| Agincourt | 3 | A England | 241 | 614->511 | 791->506 | 103+285 | 50 | 90 | 12 | 0s | 0 | 4 | no |
| Hastings | 1 | A Anglo-Saxon | 600 | 519->365 | 651->410 | 154+241 | 30 | 50 | 4 | 10s | 0 | 6 | no |
| Hastings | 2 | A Anglo-Saxon | 600 | 519->375 | 651->358 | 144+293 | 30 | 50 | 7 | 10s | 0 | 5 | no |
| Hastings | 3 | A Anglo-Saxon | 600 | 519->362 | 651->374 | 157+277 | 30 | 50 | 8 | 30s | 0 | 9 | no |
| Test | 1 | A Redcoats | 720 | 564->248 | 526->181 | 316+345 | 20 | 40 | 5 | 20s | 0 | 14 | no |
| Test | 2 | A Redcoats | 542 | 564->273 | 526->241 | 291+285 | 30 | 40 | 10 | 20s | 1 unit | 2 | no |
| Test | 3 | B | 260 | 564->322 | 526->267 | 242+259 | 30 | 40 | 9 | 0s | 0 | 0 | no |
| Vaslui | 1 | B Ottoman | 720 | 644->383 | 832->490 | 261+342 | 10 | 30 | 23 | 20s | 0 | 7 | no |
| Vaslui | 2 | B Ottoman | 350 | 644->411 | 832->639 | 233+193 | 10 | 20 | 21 | 10s | 0 | 4 | no |
| Vaslui | 3 | B Ottoman | 720 | 644->366 | 832->571 | 278+261 | 10 | 20 | 19 | 80s | 0 | 2 | no |
| Plevna | 1 | B Ottoman | 255 | 781->273 | 552->204 | 508+348 | 80 | 20 | 17 | 0s | 0 | 0 | no |
| Plevna | 2 | B Ottoman | 188 | 781->219 | 552->258 | 562+294 | 80 | 20 | 17 | 0s | 0 | 0 | no |
| Plevna | 3 | B Ottoman | 429 | 781->223 | 552->202 | 558+350 | 90 | 20 | 19 | 70s | 0 | 0 | no |

\* corrected stuck counts (see detector honesty above).

**Determinism: identical.** Plevna s1 re-run reproduced winner,
duration, end men, casualties and rout episodes exactly; the seed-1
screenshot replay then reproduced all five seed-1 outcomes exactly
(winner/duration/end men/casualties). Explicit seeds work; the
non-determinism in `docs/BALANCE.md` predates the seed API + reseed
fix in `battle.ts`.

## Findings

1. **Nothing crashed, hung or NaN'd.** 15/15 resolved inside the cap,
   zero console/page errors, zero NaN, longest casualty stall 80s
   (Vaslui s3). No unresolved-at-cap games in this set.
2. **Three scenarios are one-sided AI-vs-AI at n=3:** Plevna B 3/3
   (Romanians lose 508-562 of 781 and never take/hold Grivita 1;
   first rout at t=20 every seed, before first melee contact at
   t=80-90 - rifle/artillery fire breaks the assault waves),
   Vaslui B 3/3 (Ottomans win despite losing more men in s1/s3;
   s1 and s3 only decided by the 720s adjudication), Hastings A 3/3
   on the survive timer (Normans lose 241-293 vs Saxon 144-157;
   historical result inverted, as in BALANCE.md). Agincourt (A 2/3)
   and Test (A 2/3) flip by seed - genuinely seed-sensitive.
3. **Duration variance is large where the objective is break-the-army:**
   Test 260-720s, Vaslui 350-720s, Plevna 188-429s. Single-seed
   balance rows (BALANCE.md style) will mislead; use >=3 seeds.
4. **Circling/milling is concentrated in command, skirmish and
   missile units**, not line infantry: General & Staff (Test, up to
   path 75m/net 8m in 70s, 14 episodes in s1), Stefan/Suleiman guard
   units (Vaslui, whole-battle path 782m/net 48m for Stefan's guard
   s1), Handgunners (725m/40m s1), Saxon Archers (Hastings s3,
   path ~50m/net 0m repeatedly), Housecarls/Fyrd early (Hastings,
   t=30-150), Camoys/Mounted Horn/Constable guard (Agincourt,
   small). Plevna had zero circling episodes in all seeds. This is
   the sampled-centre view of the idle-circling class fixed for
   Agincourt pairs in c4c2bae; command/skirmisher milling remains.
5. **Real stuck is rare:** only Test s2 Light Infantry #20
   (wavering, ~5m path over 300-400s with a far destination).
   Reserves that never engage are a separate pattern: e.g. Plevna
   Russian support battalions path=0m all battle s1 (63 men steady,
   never engaged), Hastings Breton Knights #18 37/37 men, never
   engaged, all three seeds; William's household never engaged s1
   but destroyed s3.
6. **Sim cost profile** (`perfMs` deltas, page CPU seconds): medieval
   battles are movement+separation bound (Hastings ~170+165s,
   Vaslui ~145-190+130-175s per game); Plevna is physics bound
   (Rapier 195-278s of ~320-410s wall). `perfMs` is never reset by
   the engine, so the script reports per-game deltas.
7. **Screenshots eyeballed (15/15):** formations, stakes, redoubts,
   squares, fog/marsh and dead-body fields all render coherently at
   contact/rout/end; no visual corruption, no backward-facing mass
   formations obvious at 384x256. One recurring minor artifact: a
   small white rectangle near the camera focus in several rout shots
   (Plevna s1 rout, Hastings s1 rout, Test s1 rout) - looks like a
   marker/label rendering as a white box at quality=low.

## Rebase smoke (main 965ad72)

Plevna s1 + Agincourt s1 re-run on the rebased branch (965ad72),
exit 0, no NaN/errors, stuck=0 both:

- Plevna s1 **identical** to b92bd83: winner B, t=255, 781->273 vs
  552->204, cas 508+348, rout eps 17.
- Agincourt s1 **changed by main**: winner A still, but t=223 (was
  312), 614->530 vs 791->516, cas 84+275 (was 119+288), first rout
  t=100 (was 120), rout eps 15 (was 13), circling 3. Woods
  LOS/concealment (terrain Lane C) and/or observer-mode sim changes
  moved this battle; the English win got faster and cheaper.

Branch diff vs main is only `scripts/qa-observer-games.mjs`,
additive `src/debug.ts` probes, this report and the changelog
fragment, so outcome changes on re-run are main's. Full matrix
re-run on 965ad72 was not done; the table above is b92bd83 evidence
plus this 2-game smoke.

## Gate

`npm run build` clean (b92bd83 and 965ad72 bases);
`npm run gate:fast` exit 0 on the b92bd83 base (243 tests pass;
check-imports report-only, terrain-field size fail pre-existing)
and on the rebased 965ad72 branch (262 tests pass).

## Reproduce / resume

```
npm run build
OBS_OUT=$PWD/docs/qa/observer-qa-results.json OBS_RESUME=1 \
  node scripts/qa-observer-games.mjs        # 5 scenarios x seeds 1,2,3 + re-run
OBS_SHOTS=0 ...                              # data only (faster, no shot risk)
OBS_SEEDS=1 OBS_SHOT_TIMEOUT=180 ...         # screenshot replay (contact/rout/end)
OBS_ONLY=plevna OBS_SEEDS=1 OBS_STOP_AFTER_SHOTS=1 \
  OBS_OUT=/tmp/obs-shots.json node scripts/qa-observer-games.mjs
```
