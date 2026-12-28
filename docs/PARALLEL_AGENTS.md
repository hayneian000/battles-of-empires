# Parallel agents: how many agents work on this game at once

> **Changed Dec 28 2026:** `AGENTS.md` wins where this file disagrees. Work
> goes through PRs into `staging`, `publish.py` is retired, and only Ian
> releases to `main`.

Problem this solves: everything used to live in src/main.ts (4,682 lines),
so every fix serialized through one build queue and any two agents editing
at once clobbered each other. Now main.ts is ~80 lines (loop + init), each
system is an owned module (docs/OWNERSHIP.md), and shared state is one
explicit contract object `G` in src/core.ts.

## The system in one paragraph

Local git is the merge machinery (the tree was not a repo; publishing to
GitHub still happens through scripts/publish.py, which uploads a glob
(src/**, docs/**, scripts/**, tests/**) and never sees .git). Each agent works in its own git worktree on
a branch named `agent/<system>-<slug>`, editing only its owned files. One
integrator agent owns main, core.ts contracts, sim.ts tick order, and the
merge queue: it merges branches one at a time, runs the gates, publishes
rolling batches, and is the only agent that runs publish.py.

## Dispatching an agent (task template)

Every task brief must state:

```
System: <owner system from OWNERSHIP.md>
Branch/worktree: agent/<system>-<slug> in ~/workspace/boe-wt/<slug>
Owned files (edit only these): src/<...>.ts, tests/<...>.test.mjs
Read-only context: <files to read>
Contract changes needed (if any): <new G field / signature / DOM id>
  -> stop and report; integrator lands the contract first.
Acceptance: <observable behavior> + fast gate green + <specific test/probe>
Do not: edit other modules, run publish.py, touch index.html unless owned.
Report: files changed, tests run, screenshots/probes, remaining gaps.
```

Setup per agent (integrator or the agent itself):

```sh
cd ~/workspace/empire-battle
git worktree add ~/workspace/boe-wt/<slug> -b agent/<system>-<slug> main
ln -s ~/workspace/empire-battle/node_modules ~/workspace/boe-wt/<slug>/node_modules
```

Worktrees share one .git, so branches are cheap and merges are real git
merges with conflict detection, unlike copying folders around.

## Conflict rules

1. Touch only owned files. If the fix needs another system's file, that is
   either a second task for that owner or a contract change (rule 2).
2. Contract changes (G fields, core types, cross-module signatures,
   stepSim order, __game probes, DOM ids) land first as a tiny integrator
   commit on main; dependent branches rebase onto it. Never smuggle a
   contract change inside a system branch.
3. index.html is the one shared hot file: at most one in-flight branch
   edits it; integrator merges that branch first.
4. Same-file branches are allowed only if they touch disjoint functions
   and the integrator agrees up front; otherwise serialize those two.
5. No agent runs publish.py except the integrator, and only from the main
   tree after gates pass. Rolling publishes stay small: merge 1-3
   branches, gate, publish, changelog for Ian, repeat.

## Merge queue (integrator)

Order: contract commits -> index.html branch -> system branches (any order,
they are file-disjoint) -> docs/ledger. For each merge:

```sh
git merge --no-ff agent/<system>-<slug>   # expect zero conflicts
npm run gate:fast                          # tsc + unit tests
```

After the batch: `npm run build`, browser QA lane(s) for touched systems,
publish, live-verify, remove merged worktrees
(`git worktree remove ~/workspace/boe-wt/<slug>`).

If a merge conflicts, the branch owner rebases and resolves in their
worktree; the integrator never hand-edits a system branch's files.

## QA lanes (parallel-safe)

- Fast gate (every branch, ~30s): `npm run gate:fast` = tsc + unit tests.
- Per-system unit suites: `node --test tests/<suite>.test.mjs`
  (physics, combat, terrain, medieval, gestures, walls).
- Browser lanes (integrator, or owner with a unique QA_PORT):
  `QA_ONLY=<scenario ids> QA_PORT=<unique> node scripts/qa.mjs`,
  scripts/qa-double.mjs (touch/laptop), qa-siege-walls.mjs,
  qa-melee-flags.mjs, mobile-qa.mjs. Each lane serves its own dist on its
  own port, so lanes can run in parallel worktrees; screenshots land in
  that worktree's docs/qa/screenshots (not published).
- Full gate (before publish): build + fast gate + qa.mjs on touched
  scenarios + zero console errors.

VM reality: 1.5 CPUs shared with other projects. Parallel agents are
parallel in editing; builds/QA still contend for CPU. Keep browser lanes
to 1-2 at a time, prefer fast gates per branch, batch browser QA at merge.

## How the split was done (and how to redo it)

scripts/split-main.mjs is a deterministic, checker-resolved transform:
state globals -> core.G, each top-level declaration -> its owning module,
cross-references -> generated imports. It is behavior-preserving
(tsc + 34 unit tests + browser QA green on the split). If a future
monolith regrows, extend the range table and re-run; do not hand-split.

## Proof run

First fan-out after the split: three agents in three worktrees on
disjoint systems (HUD, flags, terrain) merged by the integrator with
zero conflicts, then published rolling. Details in the integrator report
for that batch; the pattern above is the standing workflow.

## Code-split guardrails (phase 0, Dec 22 2026)

- Domains, not just files: `docs/ownership.json` assigns every src file to
  contracts/data/sim/render/ui/app. Task briefs name a domain;
  `node scripts/check-ownership.mjs --domain <name>` verifies the branch
  diff stayed inside it (tests/** and docs/changelog/** are universal;
  contracts/core/main/sim/index.html are integrator-only).
- `gate:fast` runs check-imports (cycles/arrows/size, report-only until
  phase 3) + check-ownership (map completeness) + glob-discovered tests
  (`scripts/run-tests.mjs`, count floor asserted; no tests/index.mjs
  registry - adding a suite is just adding the file).
- Changelog: agents write `docs/changelog/<branch>.md` fragments, never
  ROLLING_CHANGELOG.md/GAPS.md directly; integrator folds + deletes at
  merge. QA artifacts (result JSON, screenshots, videos) stay out of git.
  See docs/changelog/README.md.
- Branch naming carries the domain where practical:
  `agent/<domain>-<slug>`; integrator merges contracts -> data -> sim ->
  render -> ui -> app/docs.
