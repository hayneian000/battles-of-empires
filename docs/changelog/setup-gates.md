## agent/setup-gates - PR checks, test groups, battle scorer, agent rules

- Tests split into unit, app and replay groups that together run all suites.
- `Checks` runs on every PR; `gate` is the single result to require.
- `Battle score` replays the same seeds on staging and the PR (advisory).
- `publish.py` retired; agent rules in AGENTS.md.
- No game code changed.
