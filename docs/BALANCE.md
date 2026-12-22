# AI-vs-AI balance

**Status: PARTIAL - no completed balance table yet.** Generated framework is
`node scripts/balance.mjs` (run after `npm run build`); it writes this file
after every completed row, so a full run replaces this notice with the table.

Why partial: on 2026-12-21/22 this VM was heavily CPU-contended by parallel
jobs (load average 9-14 on 1.5 shared CPUs). `__game.simulate()` costs roughly
1 wall-second per sim-second uncontended and far more under that load: the
first 60 sim-seconds of the custom AI-vs-AI run took ~7-8 wall-minutes, so a
full 14-scenario table (12 scenarios + custom + siege, plus siege idle-side
routes and a determinism re-run, each to resolution or the 900 sim-second cap)
could not finish before publish. Run it on an idle machine; expect it to be
slow (tens of minutes), not a quick gate.

## Verified data points so far

From `node scripts/balance.mjs custom,siege` against the local `dist/` build
(headless Chromium, `quality=low`), stopped during the first run:

| Scenario | Mode | At sim-time | Men left A | Men left B | Casualties | Winner |
|---|---|---:|---:|---:|---:|---|
| custom | AI-vs-AI | 60s | 457 | 458 | 175 | none yet |

Custom starts 564 vs 526 (side A has an extra unit), and at 60s the armies are
nearly even in remaining men - no early blowout in the one sample observed.
No other scenario has a verified AI-vs-AI result yet; in particular there is
**no verified winner/duration for any scenario**, and no scenario can yet be
called unresolved or one-sided from balance data.

## Method (what the script does)

Every id from `__game.listScenarios()` (12 scenarios + siege + custom at time
of writing; future battles auto-include) is run AI-vs-AI
(`startScenario(id, 'ai')` / `startBattle({ aiVsAi: true })`) and
fast-forwarded with `__game.simulate()` in 60s chunks until a winner or the
900 sim-second cap (`BALANCE_CAP` env to change; subset ids as an argument,
e.g. `node scripts/balance.mjs custom,siege`). It records winner, duration,
men remaining and casualties per side, flags unresolved/one-sided/fast
results, prints a markdown table, and rewrites this file after each row.
Exit code is nonzero if any run is unresolved at the cap, reports NaN, or logs
a console/page error.

## Seeding / determinism

The engine has no seed API: `startBattle()` seeds
`rng = mulberry32(1000 + scenario.id.length * 777 + (side === 'b' ? 31 : 0))`,
so each AI-vs-AI run is a single deterministic sample, not a distribution.
The script proves this with one exact re-run (winner, duration, men and
casualties must match) - that re-run has not completed yet. Add a seed
parameter to the debug API before drawing statistical conclusions.

## Siege routes

`startScenario('siege', 'ai')` is AI-vs-AI from the attacker side; the API
cannot start AI-vs-AI as the defender. The script therefore also runs both
forced-side routes with the human idle: *idle attacker* = AI defenders vs an
attacker that never orders; *idle defender* = AI attackers vs a garrison that
never orders (wall archers still shoot). Those rows measure the AI against a
static opponent, not a fair fight. Neither has completed yet.

## Hastings recheck attempt, 2026-12-22 (relief + thinner lines)

`BALANCE_PORT=4205 node scripts/balance.mjs hastings` against a fresh
`dist/` build of main c8cbb3c + agent/ui-balance2 (Hastings Senlac relief
7c328c2 and thinner 2-rank missile lines 3a80b25 are both in main).
Sample size honesty: even a completed run is n=1 - the engine seed is
fixed per scenario, so the script's re-run only proves determinism, it
is not an independent sample.

Result: **no completed row.** The page loaded and the AI-vs-AI run
started (`AI-vs-AI balance: hastings (cap 900 sim-s each)`), but the
first 60 sim-second `simulate()` chunk had not returned after ~12
wall-minutes (VM load average 12-22 on 1.5 shared CPUs, parallel agent
batch), so the run was stopped. No winner, duration, or men-left figure
for Hastings exists yet; do not cite one. Re-run on an idle machine:
`npm run build && node scripts/balance.mjs hastings`.
