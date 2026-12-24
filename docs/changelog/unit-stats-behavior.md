## agent/unit-stats-behavior - unit stats export + default behavior matrix

- Unit stats: `src/data/unit-stats.ts` (schema dictionary, full
  validation incl. duplicate-key-across-eras and orphan weapons,
  JSON/CSV builders) + `scripts/export-unit-stats.mjs` generating
  `docs/unit-stats.json` / `docs/unit-stats.csv` /
  `docs/weapon-stats.csv` / `docs/artillery-stats.csv` (117 units,
  11 weapons, 5 artillery). Read-only projection, no balance number
  authored; points reuse `points.ts unitValue`. Gate test fails when
  committed exports go stale. Docs: `docs/UNIT_STATS.md`.
- Default behavior (player units only, AI/observer untouched):
  pure matrix in `src/behavior.ts`, glue in `ai.ts` AI phase.
  Return fire + face flank threat, melee guard (default) / chase
  stance toggle, skirmisher auto-retreat finally wired (was a dead
  toggle; loose formation only), artillery traverse + real target
  word via extracted `combat.pickArtilleryTarget` (shared by firing
  and HUD). Formation and artillery ammo stay manual.
- HUD: behavior line on selected panel (icon + word + toggles),
  behavior words/icons on unit cards, Stance + Skirmish retreat
  toggles in compact row, hold-fire/artillery-target state-word
  precedence fixed. Docs: `docs/DEFAULT_BEHAVIOR.md`.
- Tests: `tests/unit-stats.test.mjs`,
  `tests/default-behavior.test.mjs` (seeded scenario sims).
- Ownership: `src/behavior.ts` added to sim domain.
- Evidence: gate:fast 345/345 pass, npm run build green,
  scripts/qa-unit-stats-behavior.mjs 13/13 (seeded custom battle:
  guard panel, artillery Firing at Line Infantry with round shot
  manual, skirmishers fell back z70->91 unprompted, cards words,
  zero console errors). Screenshots behavior-*.png in QA artifacts.
