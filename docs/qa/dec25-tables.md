# Dec 25 tables - harness placeholder (no full run yet)

Status: harness built and smoke-tested only. The full tables run
later, by the coordinator, in the main tree after the
Posada/Targoviste merge. This file is overwritten by the harness
(`--md` default) when that run happens; do not quote smoke numbers
below as table results.

## Scope (Ian, Dec 25 trim)

Kept: Agincourt, Plevna, Calugareni, Posada, Targoviste (5
historical) + custom + siege = 7 battles. Cut from full/idle
defaults: Sarmizegetusa, Rovine, Vaslui, Bannockburn, Crecy,
Grunwald, Hastings (`--battles` can still name them explicitly).
No separate `test` row: the menu Test Battle is the custom 1700s
battle, reported as its own `custom` row.

- Full (step d): AI-vs-AI both sides, seeds 1-20, 140 games.
- Idle (step e): same 7 battles, seeds 1-10, 70 games. Idle side
  is A: human playerSide, never ordered/selected, AI controls B
  only; default return-fire/face-threat behaviour still runs.
  Custom idle A = Redcoats vs AI Bluecoats. Siege idle A =
  attackers who never order vs AI defenders (assault never
  happens; passive-attacker punishment, not a fair siege).
- Custom 720 cutoff (step f): counted from full - custom is a rout
  objective ending at battleTime > 720 (dusk rule), so full-mode
  custom duration >= 720s means cutoff-resolved, not rout-resolved.
- Step time at ~3000 men (step f): existing scaling-bench config,
  12 units/side x 128 men/unit = 3072 men, normanInfantry vs
  englishInfantry1314, separation 70, seed 7, CDP TaskDuration
  ms/tick over 10s blocks (median, contact median t>=20, worst
  block). Shared-CPU VM: upper bound, not a device claim.

Stuck definition: >=60s window of 10s samples, unit alive, never
routing/destroyed/escaped/engaged, destination >10m away (or melee
order) in >=half the samples, net displacement <3m and path <6m
(same as scripts/qa-observer-games.mjs). Reported as distinct
stuck units per game summed over games (max/game) + episodes.

Output per battle/mode: wins A/B counts, unresolved/cutoff,
duration median/range (resolved only), casualties A/B
median/range, stuck units/episodes, NaN games, error count, plus
git commit/branch/dirty and dist path/mtime in the header. Raw
per-game rows (seed, winner, duration, men, casualties, first
contact/casualty, stuck/circling episodes, errors, wall time) are
in the JSON.

## Usage (main tree, after merge)

```sh
npm run build
node scripts/dec25-tables.mjs --dry-run   # plan: 140 full + 70 idle + perf
node scripts/dec25-tables.mjs             # full + idle + perf
# outputs: /tmp/dec25-tables.json, docs/qa/dec25-tables.md (this file)
```

Parallel/shard/resume:

```sh
# parallel pages in one process (sim results seed-deterministic):
node scripts/dec25-tables.mjs --jobs 2
# or shards (own --port/--out each; perf runs on shard 0 only):
node scripts/dec25-tables.mjs --shard 0/4 --port 4261 --out /tmp/dec25-s0.json --md /tmp/dec25-s0.md
node scripts/dec25-tables.mjs --shard 1/4 --port 4262 --out /tmp/dec25-s1.json --md /tmp/dec25-s1.md
# ... 2/4, 3/4 ...
node scripts/dec25-tables.mjs --merge /tmp/dec25-s0.json,/tmp/dec25-s1.json,/tmp/dec25-s2.json,/tmp/dec25-s3.json \
  --out /tmp/dec25-tables.json --md docs/qa/dec25-tables.md
# resume a killed run (JSON checkpoints after every game):
node scripts/dec25-tables.mjs --resume
```

Other flags: `--mode full|idle|perf`, `--battles a,b`,
`--seeds 1,2` / `--full-seeds 1-20` / `--idle-seeds 1-10`,
`--cap 960`, `--wall-cap 1800`, `--dist PATH` (serve another
tree's build), `--perf-seconds/--perf-seed/--perf-reps`,
`--allow-unresolved`. Run perf alone (no --jobs >1, no sibling
shards) for a valid step time. Exit code nonzero on
unresolved/NaN/errors/crash/wall-timeout unless
`--allow-unresolved`.

## Smoke evidence (partial, pre-merge tree c58533d + harness)

`--battles posada,custom --seeds 1,2 --jobs 2` (killed during
perf after all 6 games checkpointed; merge of that JSON verified):

| Mode | Battle | Wins A | Wins B | Duration s med (range) | Cas A med | Cas B med | Stuck | NaN/err |
|---|---|---:|---:|---|---:|---:|---:|---|
| full | posada | 0/2 | 2/2 | 45 (43-47) | 28 | 97 | 0 | 0 |
| full | custom | 1/2 | 1/2 | 655 (590-720) | 386.5 | 347 | 0 | 0 |
| idle | posada | 0/2 | 2/2 | 44.5 (44-45) | 9.5 | 68 | 0 | 0 |

Custom 720 cutoff in that smoke: 1/2 (seed 2, winner a at 720s).
Minimal smoke `--battles posada --seeds 1 --jobs 2 --perf-seconds 20`
exit 0: full posada s1 winner b, 43s, cas 24/98 (identical to the
earlier smoke's s1 row - parallel jobs do not change results);
idle posada s1 winner b, 44s, cas 8/72; stuck 0, NaN/errors 0.
Perf plumbing row: 3072 men, 20 sim-s, CPU ms/tick median 141.5 /
contact 185.4 - measured at VM load 13-17 right after parallel
games, so NOT a valid step-time number; coordinator re-runs perf
alone at the default 60s.
