# Rules for every agent on this repo

1. Fetch first. Branch from `origin/staging`. One small change per PR, into
   `staging`.
2. Never push to `main` and never merge into it. `main` is the live site,
   and Ian approves each release.
3. Never run `scripts/publish.py`. It replaces the whole tree with a local
   copy and can erase merged work.
4. Game code (`src/`, `index.html`) and its judges (`eval/`, `.github/`,
   `scripts/run-tests.mjs`, `scripts/replay-*`) never change in one PR.
   Adding tests is always welcome. Editing or deleting an existing test
   beside game code needs Ian to add the `tests-approved` label.
5. At most three open PRs at a time. Stop and report if `staging` is red,
   or after three rejected changes in a row.
6. A merge needs a green `gate` check and a review by an agent that did not
   write the change. A battle change also needs a score that is not REJECT.
7. Report what you did not test. Do not mark a bug fixed on tests alone when
   its ledger row asks for Ian's eyes or a device.

File ownership and worktrees: `docs/PARALLEL_AGENTS.md`. Scorer:
`eval/README.md`.
