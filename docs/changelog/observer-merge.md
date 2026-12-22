## agent/observer-merge - Observer AI vs AI merged into codesplit2/terrain/events main

- Merged agent/observer (4498cf5, base d32d14d) into main (5c2a296:
  codesplit2 data registry, terrain C/D/E, contracts/events,
  proof/QA harnesses). Conflicts in src/battle.ts, src/hud.ts,
  src/menu.ts resolved as unions: observer imports/features kept,
  main's registry paths kept (data/units/index, data/index,
  data/points, data/types; no ./data, ./history, ./medieval or
  ./scenarios imports survive). index.html and src/debug.ts
  auto-merged cleanly onto the registry paths; observer pause/
  results sections sit inside the existing svh-capped modal cards
  (modal-stable preserved, no bare vh), and hud's onGameEvent
  subscription (toast/advisor/sound/marker/results) is kept ahead
  of the observer block. No terrain files touched.
- Integrator adaptation: hud's inspect-panel take-control no longer
  imports battle (that added a ui -> app arrow and a battle <-> hud
  cycle, against code-split phase 1 direction). It goes through a
  new additive take-control port in src/contracts/events.ts
  (registerTakeControlHandler/requestTakeControl; battle registers
  takeControl at module load, menu/debug keep their direct app-layer
  calls). Pinned in tests/observer.test.mjs. check-imports vs main:
  cycles 39 -> 39, arrow violations 64 -> 64, edges 275 -> 276
  (battle -> contracts).
- tests/index.mjs modify/delete resolved by deletion: glob
  discovery (scripts/run-tests.mjs) picks up tests/observer.test.mjs;
  floor raised 29 -> 30 suites.
- Gate: gate:fast full pass (tsc + check-imports report-only +
  check-ownership OK + 30 suites, 262 tests, 262 pass, 0 fail/todo)
  and npm run build pass.
- QA: scripts/qa-observer.mjs on the merged build passed its first
  11 desktop checks (briefing watch entry, both-army cards, box
  select hidden, side-b inspect with take-control only, no
  formation dropdown, right-click issues no order) and reached
  sim t=15 in simulate(45) before a 600s timeout under parallel
  VM load (other agents' headless Chrome contending); remaining
  pause/graph/journal/take-control/rematch/mobile phases not
  re-verified on the merged build in this run.
