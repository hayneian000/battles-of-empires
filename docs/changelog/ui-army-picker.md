## agent/ui-army-picker - pick any two American war armies (#33, part 2)

Custom Battle has a new choice, **Armies: Red and Blue | American war**. The
American war lets you pick your army, the enemy, a year from 1776 to 1781 and
your troops, or take a suggested army. The computer buys its own army for
about the same points.

- Red and Blue is still the default and plays exactly as before: same
  `stateHash()` after 120 s as staging on seeds 5, 11 and 22.
- The 66 units, 6 weapons and 4 guns are now in the game's tables. Existing
  rows are untouched: the old hashes still match with the new rows taken out.
- No doctrine bonus for these armies. A battle can now carry its own
  `factionIds` instead of using the ones registered for its id.
- Cavalry with carbines and the Brunswick dragoons start ready to charge, like
  dragoons today. Ordinary foot of all four regular armies can dig in.
- Americans fly the Grand Union (Ian, 30 Dec 2026). German states, Six Nations
  and Cherokee have plain cloth until their flags are researched.
- Brant's Volunteers are not offered against Britain or the German states.
- `docs/unit-stats.*` show the old formula price for these units, because a
  test pins that column. The real price is on the unit card and in the picker.

- **Weapon rules now go by kind, not by name.** Line depth, loading drill and
  crossbelts listed `musket` by name, so British and militia muskets stood three
  deep with no drill. A weapon row can now say `like: 'musket'`.

- **From the review of #34:** light troops no longer start on top of guns when
  there is no line infantry, big cavalry wings stand two regiments wide so they
  stay on the field, and a year must be a whole number. A new test places 20,000
  random legal armies.

- **From the review of this change:** the United States and Great Britain both
  showed red on the strength bar and small map, because those take the flag's
  main colour. Chosen armies now use the battle's own two colours everywhere,
  and a test checks every pairing, each army against itself included.

Battles through the real screen after that fix, computer against computer, 1780,
random seeds: Britain beat France 2 of 2, Six Nations 2 of 2, Cherokee 2 of 3,
the United States 1 of 2, and lost both to the German states. Too few to price by.

Not tested: a real phone, frame rate, more than 11 battles, forest or siege.

Existing tests changed: `tests/data-snapshot.json` (new rows), the flag list in
`tests/flags.test.mjs`, the gun list and count in
`tests/artillery-deployment.test.mjs`, and the weapon table handed to two
helpers (`tests/move-anim-harness.mjs`, `tests/troop-density.test.mjs`). No check
was loosened. Needs `tests-approved`.
