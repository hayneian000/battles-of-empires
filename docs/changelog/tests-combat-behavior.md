## agent/tests-combat-behavior - #43 step 5: combat wiring tests become behaviour tests

Source-text wiring tests removed from `tests/melee-mode.test.mjs`
(fire suppression, attack-order toast/stop tail),
`tests/cav-arty.test.mjs` ('combat and AI actually run the model')
and `tests/terrain-combat.test.mjs` ('wiring: combat/movement/AI/HUD
consume the exposure model'). Their rules now run in the real game
in `tests/combat-behavior.test.mjs` (8 tests): melee-mode fire
suppression incl. square faces with reload ticking and OFF resuming;
fire-mode attack stopping at 80% musket range vs melee-mode closing
to contact; cavalry mauling/routing/silencing/capturing a battery;
AI canister discipline with player ammunition manual; gun traverse
onto a flank target; dead-ground and wall-cover exposure; slope
charge/march and marsh melee. Pure models stay unit-tested in the
original files.

Review fix (#64): three rules the first version left unchecked now
have behaviour tests, each mutation-checked (break the rule, the
matching test fails): horse among the guns cuts the crew down far
faster than foot (gunCrewMeleeFactor, grind only, no charge);
downhill charge vs the same charge on the flat, averaged over six
seeds (chargeSlopeFactor; down-vs-up passed on slope speed alone);
60m march through marsh vs open (surfaceSpeedFactor). Marsh melee
also re-isolated (already in contact, morale pinned) so it fails
without surfaceMeleeFactor. Five rules keep their old source-check
lines until their area PR replaces them: deep-water
guardImpassable, threatCostAt and HUD coverLabel in
terrain-combat.test.mjs; AI artillerySupport scoring and
artilleryDiscipline in cav-arty.test.mjs. Tests/docs only.
