## agent/bug-ledger - bug ledger + test audit (lane P)

- New docs/BUG_LEDGER.md: every Ian bug Dec 21-24 in the records
  (BOE-001..070), external-playtest items relayed Dec 24
  (BOE-071..080: AI passivity idle wins, withdraw north, objective
  ring Sultan, alarm, advisor square, WebGL dead menu, Ctrl+A, HUD
  shifts, dev text, design items - lanes Q/R/S fixing, OPEN, no
  root/test/proof/commit claimed until those lanes fill their rows),
  lane-found orphan CSS brace BOE-081, features BOE-101..110.
  ID/status/root/regression/proof/commit/owed per row. Closure rule:
  no CLOSED without red-green regression where feasible + visual or
  integration proof + commit (+ Ian device where relevant).
  Headline: 81 bug rows, OPEN 21, VERIFIED 8, FIXED-UNVERIFIED 51,
  REJECTED 1, CLOSED 0 - fixes landed fast, proof did not keep up.
- New docs/TEST_AUDIT.md: honest counts (58 suites/491 static
  test() /506 runtime at base, no coverage % claimed - no
  instrumentation), executed-vs-grep-vs-never-named src map
  (39/82 files executed; hud/combat/movement/ai/render grep-only;
  siege.ts named by zero suites), domain audit
  movement/combat/morale/AI/orders/UI/render/invariants, and gate
  definitions fast/full/observer/browser + closure gate.
- New tests/bug-ledger.test.mjs (6) enforces ledger schema,
  sequential IDs, closure rule, external rows present/unlanded.
- New tests/invariants-integration.test.mjs (8): CSS brace/media
  scope (BOE-064 regression + BOE-081 known-bad ceiling),
  duplicate-id ceiling (BOE-065 customCard x3), DOM-id contract,
  stepSim tick order, WALL_H single source, player-formation
  automation boundary, siege order guards, wall/earthwork
  segment-id namespaces.
- Docs + tests only. No src/index.html edits, no publish.
  Integrator owed: raise run-tests suite floor 30 to 60; index.html
  lane owed BOE-065/081 fixes, then tighten ceilings to zero.
