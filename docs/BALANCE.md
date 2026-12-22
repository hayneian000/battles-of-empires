# AI-vs-AI balance

**Status: COMPLETE first table, 2026-12-22.** All 14 scenarios (12 historical
+ siege + custom) plus both siege idle-side routes were run AI-vs-AI to a
winner or the 900 sim-second cap, in batches against a fresh `dist/` build of
main c2695c4 (headless Chromium, `quality=low`, `node scripts/balance.mjs
<subset>` per batch; the script rewrites this file per batch, so rows were
merged by hand - do not regenerate with a subset argument or rows are lost).
VM load during the runs was 0.7-4.7 (vs 12-22 when earlier attempts starved);
wall time per row ranged 25s (posada) to 724s (vaslui first run).

Sample honesty: the engine has no seed API (`rng = mulberry32(1000 +
scenario.id.length * 777 + ...)`), so each row is nominally one deterministic
sample. In practice determinism is **broken**: of five exact re-runs, three
DIFFERED (vaslui, posada, custom - same winner, different duration/men) and
two reproduced exactly (sarmizegetusa, bannockburn); the hastings re-run died
with the browser (GPU process exit) after its row was written. Treat every
row as n=1 from a distribution of unknown width. Winner was stable across
all five re-runs; duration was not (custom 251s vs 715s).

## Results, 2026-12-22 (main c2695c4)

| Scenario | Winner | Duration (sim-s) | Men left A (of start) | Men left B (of start) | Casualties A | Casualties B | Flags |
|---|---|---:|---:|---:|---:|---:|---|
| sarmizegetusa | **none (cap)** | 900 | 348 / 628 | 324 / 628 | 280 | 304 | UNRESOLVED at 900s cap; near-even attrition |
| posada | Kingdom of Hungary (B) | 41 | 528 / 564 | 248 / 352 | 36 | 104 | very fast; escape objective - column gets out despite 30% losses |
| rovine | Wallachia (A) | 540 | 292 / 532 | 622 / 681 | 240 | 59 | survive-timer win; A loses 45% vs B 9% and still "wins" |
| targoviste | Ottoman Empire (B) | 126 | 135 / 232 | 457 / 508 | 97 | 51 | night raid broken up fast |
| vaslui | Ottoman Empire (B) | 429 | 334 / 595 | 587 / 773 | 261 | 186 | re-run: B at 221s, 419 / 629 left (DIFFERS) |
| calugareni | Ottoman Empire (B) | 193 | 437 / 598 | 560 / 681 | 161 | 121 | Kiraly reserve included in start counts |
| plevna | Ottoman Empire (B) | 154 | 183 / 695 | 350 / 614 | 512 | 264 | one-sided in effect: A keeps 26% of men (script flag threshold missed it: winner kept 57%, under its 60% bar) |
| hastings | Anglo-Saxon England (A) | 600 | 433 / 560 | 291 / 578 | 127 | 287 | survive-timer win; zero casualties 360-540s (no-contact stall), winner declared at 600s |
| bannockburn | Scotland (A) | 128 | 283 / 446 | 498 / 680 | 163 | 182 | re-run IDENTICAL |
| crecy | England (A) | 89 | 550 / 688 | 651 / 810 | 138 | 159 | very fast resolution |
| grunwald | Poland-Lithuania (A) | 148 | 503 / 762 | 485 / 712 | 259 | 227 | - |
| agincourt | France (B) | 720 | 372 / 548 | 576 / 852 | 176 | 276 | long grind; historical loser wins |
| siege | Defenders (B) | 519 | 202 / 464 | 247 / 336 | 262 | 89 | attackers mauled (44% left vs 74%) |
| siege (idle attacker) | **none (cap)** | 900 | 392 / 464 | 285 / 336 | 72 | 51 | UNRESOLVED; AI defenders never finish an idle attacker; no casualties after 600s |
| siege (idle defender) | **none (cap)** | 900 | 272 / 464 | 168 / 336 | 192 | 168 | UNRESOLVED; AI attackers halve the garrison but never take it; no casualties after 660s |
| custom | Redcoats (A) | 251 | 385 / 564 | 264 / 526 | 179 | 262 | re-run: A at 715s, 303 / 167 left (DIFFERS) |

Side A is the first-listed faction (usually the Romanian / protagonist side;
attackers in the siege). Men left counts every living man including routing;
casualties are start minus remaining per side. Start counts reflect the
added contingents from the Dec 22 spec batches (e.g. calugareni 598v681 with
the Kiraly reserve, vaslui 595v773, rovine 532v681 with Serbian vassals,
posada 564v352) and supersede the start counts in
`docs/qa/qa-proof2-results.json`, which predates those merges (hastings there
is 616v578; current build is 560v578).

## Flags / reading

- **Unresolved:** sarmizegetusa (capture objective never taken; both sides
  grind to ~55% at the cap) and both siege idle routes. The siege AI-vs-AI
  row resolves (defenders win), but neither AI can finish a static opponent
  inside 900s - late-siege stall, casualties stop entirely for the last
  240-300 sim-seconds.
- **One-sided / lopsided:** plevna is the worst (A 26% left, casualty ratio
  ~1.9:1 against the attacker). Siege AI-vs-AI casualty ratio is ~2.9:1
  against the attackers. No row tripped the script's formal one-sided flag
  (winner >60% kept AND loser <35%); plevna slipped under it.
- **Protagonist (A) loses** posada, targoviste, vaslui, calugareni, plevna
  and agincourt; A wins hastings (historically a Norman win) only via the
  survive timer, and rovine the same way while losing the casualty exchange
  4:1. Several "wins" are objective/timer outcomes, not battlefield routs -
  check the objective type before tuning unit stats off this table.
- **Very fast:** posada 41s (escape), crecy 89s. Both resolve before a
  player could meaningfully intervene.
- **Stall pattern:** hastings (360-540s), rovine (420-480s), agincourt
  (600-660s) and both siege idle routes show multi-minute stretches with
  zero casualties before the timer/objective ends it. Armies stop engaging
  once broken down; the clock, not combat, closes these battles.
- **Hastings relief + thinner lines recheck (owed item):** done - Anglo-
  Saxons hold the Senlac crest and win on the survive timer at 600s,
  433/560 left vs Normans 291/578, casualty exchange 127:287 in England's
  favour. No early blowout; if anything the relief now favours the defence
  too much (historical result inverted), and the last 240s are a stall.
- **Determinism:** broken as noted above (3 of 5 re-runs differ). Cause not
  isolated; `simulate()` is fixed-step (1/20s) and `Math.random` appears
  only in audio/cinematic, so suspect un-reset state between battles in the
  same page. Fix or add a seed parameter before drawing statistical
  conclusions; until then re-runs are effectively extra samples.

## Method

`npm run build && node scripts/balance.mjs [id,id,...]` - every id from
`__game.listScenarios()` plus custom, run AI-vs-AI
(`startScenario(id, 'ai')` / `startBattle({ aiVsAi: true })`), fast-forwarded
with `__game.simulate()` in 60s chunks to a winner or the 900 sim-second cap
(`BALANCE_CAP` env to change). The script records winner, duration, men
remaining and casualties per side, flags unresolved/one-sided/fast results,
and rewrites this file after each row of its batch. Exit code is nonzero if
any run is unresolved at the cap, reports NaN, or logs a console/page error
(none logged in these runs).

## Siege routes

`startScenario('siege', 'ai')` is AI-vs-AI from the attacker side; the API
cannot start AI-vs-AI as the defender. The two extra siege rows force a side
with the human idle: *idle attacker* = AI defenders vs an attacker that never
orders; *idle defender* = AI attackers vs a garrison that never orders (wall
archers still shoot). They measure the AI against a static opponent, not a
fair fight.
