## design/naval - lines that sail and fight like lines

Follow-up to the sea battle MVP (#61), from Ian's note that lines felt janky
and from that PR's review.

- **Sailing:** followers sail in their leader's wake instead of cutting
  corners. A line that arrives sails on slowly; a new Stop button (X) heaves
  to. Lines are under way from the start of a battle. A line drawn in battle is
  sailed along the way it was drawn.
- **Attack in line:** right-click (or tap) an enemy. The leader takes the whole
  line past her with guns bearing, then turns on the next nearest.
- **Cover:** ships in a closed line cover each other's bow and stern, so only
  the two ends can be raked. A gap of more than 105 m opens both sides of it.
  Ships let loose cover nobody.
- **Enemy:** big ships fight in line until half of them are gone.
- **Fixed:** Space pressed the last clicked button instead of pausing. An
  attack click went to the sea when your own sails overlapped the enemy.
- **Cleaner:** one shared firing arc for a line; controls take 22% of a
  sideways phone, down from 40%.
- **Tests from the review of #61:** direct tests for the 22 rules it could break
  unnoticed, ship numbers locked in plain rows (`tests/naval-numbers.json`),
  and a page test from the menu link to a running battle.
- **Balance:** British reload edge cut from 12% to 6%; small lifts for France
  and the Dutch.

Simulated, 40 fleet battles each against the new enemy: attacking in line won
28, letting every captain loose won 33. Holding a line used to win 2.

Gaps: letting captains loose is still a little stronger. Nerve is not in yet.
No real phone or laptop tested.
