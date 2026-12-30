## agent/data-army-lists - six army lists for the American war (#33, part 1)

- New folder `src/data/armies/`: United States, Great Britain, German states,
  France, Six Nations, Cherokee. 66 units with a price, limit, first year and
  dress, plus 6 weapon rows and 4 lighter guns.
- Pure helpers: `checkArmy` (budget, limits, year, 3 batteries, 16 units),
  `buyArmy` (the computer's army, repeatable) and `deployArmy` (placement by
  role, not by key name).
- **Nothing in the game uses it yet, so battles are unchanged.** No existing
  file or test is edited. Part 2 registers the units and adds the picker.
- French dragoons and heavy cavalry never came to America. They are in the
  list but hidden unless asked for.
- Not enforced yet: Brant's Volunteers fight only on the British side.
- Prices are first guesses. Settle them after #17 and #18.
