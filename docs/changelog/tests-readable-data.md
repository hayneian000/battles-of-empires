## agent/tests-readable-data - plain unit/weapon/gun rows, no fingerprints (#43 step 2)

- Tests only, no `src/` change. `tests/data-snapshot.json`: the
  `units`/`weapons`/`artillery` hash fingerprints are replaced by plain
  rows (`unitRows` 183, `weaponRows` 17, `artilleryRows` 9), one named
  row per def with every field the hash covered. Battle, scenario,
  history, intro, siege, custom and faction-trait hashes unchanged.
- `tests/data-registry.test.mjs`: the one combined parity test splits
  into unit/weapon/artillery plain-row tests plus a factions/history
  test. A changed field fails as
  `unit lineInfRed "Line Infantry" morale: expected 80, actual 74`.
- Throwaway-break proof (reverted, not committed): lineInfRed morale
  80 to 74, musket range 145 to 150 and cannon1700 range 520 to 500
  each fail only their own row test with the readable diff above.
