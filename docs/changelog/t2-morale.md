# T2 morale threats

Three morale-read fixes, pure logic in `src/ballistics.ts`
(`threatRead`, `winningMeleeRead`, `recentKillsStep`), wired in
`src/morale.ts`, HUD mirror in `src/hud.ts`:

- Routing enemies threaten nobody. Flank/rear threat previously
  counted any non-destroyed enemy within 62m, so a broken unit
  streaming past your flank applied -14/-24 morale target. Routing,
  destroyed, escaped and hidden-unrevealed enemies are now excluded
  in morale and in the HUD `flankedNow` read.
- Cavalry-near uses its full 72m radius. The `cavNear` check was
  nested inside the 62m threat check, so mounted enemies at 62-72m
  never registered and the square-vs-cav bonus (+12) arrived late.
  `THREAT_RADIUS = 62`, `CAV_NEAR_RADIUS = 72`.
- Winning-melee bonus (+8) follows the recent kill/casualty
  exchange, not morale itself. The old gate `engaged && morale > 55`
  paid the bonus for already having morale and withheld it from a
  low-morale unit fighting well. Now: engaged and recent kills
  ahead of recent casualties by >= 3, the same edge
  `meleeMoraleRead` calls "winning". Recent kills are sampled from
  the cumulative `u.kills` counter (WeakMap in morale.ts, no core.ts
  contract change) and decay 1.1/s, the same clock as `recentCas`.
  Square bonus still requires the manually ordered square formation.

## Verification

- Red-green: `tests/morale-threats.test.mjs` (7 tests) fails on
  64ebda3 (new ballistics exports missing; old code had the circular
  winningMelee gate, nested cavNear, no routing exclusion) and
  passes with this change.
- `npx tsc --noEmit` clean (one fix while finishing:
  `mounted: !!e.def.mounted` in the threatRead map).
- `npm run gate:fast` (tsc + imports + ownership + full suite):
  513/513 pass, 59 suites discovered.
- `npx vite build` clean.

## Observer 20 seeds (rout / length)

Matrix: bannockburn, crecy, agincourt, hastings x seeds 1-5
(20 AI-vs-AI games, cap 900 sim-s, shots off), metrics duration,
firstRoutT, routEpisodes, unitsRouted vs the observer-overnight
before-table (Agincourt England 150-192s 6/6, Hastings Norman 2/6
132-203s + 600s timer, Bannockburn Scotland 5/6 67-111s, Crecy
England 3/3 75-103s).

**BLOCKED by VM contention on 2026-12-24; no after-table claimed.**
Attempts (all with the vite build above, shots off): stock harness
smoke agincourt/s1 and full 20-game matrix, then the lean harness
(tuning lane's qa-tuning-observer, 15-min page-ready) three times.
Load ran 50-117 for hours across parallel lanes (139 chrome
processes at peak). Page-ready took ~40 min on the two runs that
reached it; the first game (bannockburn/s1) then produced no
60 sim-s block in >10 min, and a VM restart killed one run
mid-game. Zero of 20 games completed, so rout/length after-numbers
do not exist yet; the checkpoint file
`docs/qa/t2-morale-results.json` (gitignored) is the resume point
once a run lands rows. Expected direction, not claimed: fewer
spurious flank/rear routs from routing passers-by and steadier
squares vs cavalry should lengthen battles slightly or hold them,
with rout episodes down; winning-melee now rewards units actually
winning their exchange instead of already-brave ones.

Rerun / resume (checkpoint drops timed-out rows):

    npm run build
    OBS_SHOTS=0 OBS_RERUN=0 OBS_RESUME=1 \
      OBS_ONLY=bannockburn,crecy,agincourt,hastings \
      OBS_SEEDS=1,2,3,4,5 OBS_PORT=4417 OBS_CAP=900 \
      OBS_OUT=$PWD/docs/qa/t2-morale-results.json \
      node scripts/qa-observer-games.mjs
