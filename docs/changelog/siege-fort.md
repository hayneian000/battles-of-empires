## agent/siege-fort - 1700s fort with bastions, ramps and a square (#30)

- New scenario id `fort`, started by `?fort` (`?fort=b` defends) and
  `startScenario('fort', side, seed)`. No menu button yet; the old
  medieval siege keeps its menu entry.
- Layout model in new `src/fort.ts` (pure data/geometry): four corner
  bastions projecting ~20m beyond the curtains, straight walls of
  ~12m sections each with own health and `breachable` mark (data
  only; gunnery is step 4), bastions marked not breachable, 10m
  two-row walkway (parapet regiment + second behind, both formed),
  one full line regiment per bastion, two broad 8m ramps per curtain,
  back gate, open square with flagpole. About 149m across.
- Armies per Issue #30 with existing units: attacker 5 line,
  2 grenadiers, 1 light, 2 foot batteries, 1 dragoons, 1 general;
  defender 4 line, 1 grenadiers, 1 light, 1 dragoons, 1 general.
  Existing `capture` objective centred on the square.
- Hooks (integrator files, kept small): `src/data/custom.ts` exports
  `FORT` and `resolveScenarioId` resolves `fort`; `src/menu.ts`
  `?fort` test link; `src/debug.ts` additive `fortInfo()` QA probe (fort stays out of
  `listScenarios`, whose exact list the idle-ceiling suite pins); `src/walls.ts` derives the fort
  walk graph; `src/siege.ts` wall orders use the outward vector so
  east/west curtains and bastions work. Ownership: `src/fort.ts`
  added to the data domain in `docs/ownership.json`/`OWNERSHIP.md`.
- QA fix on top: curtain segment wins the bastion overlap in
  `segmentAt` (0.5m tie-break) so men dressing on east/north
  curtains near a bastion are not clamped off the walkway.
- Tests: new `tests/fort.test.mjs` (9) pins size/bastion projection,
  12m breachable sections vs non-breachable bastions, walkway and
  bastion regiment fit, ramps per curtain, ramp redundancy with any
  one section removed, walk graph round bastions, sealed perimeter,
  and the order of battle. No existing tests edited.
- Evidence and gaps are in the PR body (gate counts, AI-vs-AI
  determinism, screenshots, untested list).
