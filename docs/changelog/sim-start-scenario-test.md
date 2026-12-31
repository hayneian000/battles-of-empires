## agent/sim-start-scenario-test - BOE-143: startScenario('test') loads the field battle

- `startScenario('test')` (and `startDeployment`) silently fell back to
  the first menu battle; `startObserver` already mapped 'test' to the
  menu Field Battle (1700s custom scenario).
- One shared `resolveScenarioId` in `src/data/custom.ts` for all three
  debug entry points: 'test'/'custom' -> field battle, 'siege' -> siege,
  registered ids -> themselves, unknown ids throw naming the id.
- New `tests/start-scenario-id.test.mjs` (4 tests). No existing test edited.
