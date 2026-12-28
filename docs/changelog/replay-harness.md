## agent/replay-harness - seeded replay and determinism harness

- New: `scripts/replay-{core,headless,cli}.mjs`, four `tests/replay-*` suites
  plus helper, `docs/REPLAY.md`, `docs/replays/example-custom.json`. No
  production code touched.
- Records setup + timestamped orders through `window.__game`, replays in plain
  Node, compares winner, end time, casualties and bit-exact final state.
- Found: smoke wind depends on battles started per page, not the seed, and
  changes musket accuracy (Calugareni seed 42, AI vs AI: 511.6s as a page's
  first battle, 524.2s as its eighth; identical with the counter held still).
- Found: `startScenario('test')` starts Sarmizegetusa.
- Gap: a real player's orders cannot be recorded yet; hooks listed in
  `docs/REPLAY.md`.
