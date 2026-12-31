## agent/tests-screens-behavior - #43 step 5: screens wiring tests become behaviour tests

Source-text wiring tests removed from
`tests/visibility-hysteresis.test.mjs` ('units.ts wiring: observer
all-visible, close/melee strong, ghost frozen' and 'parapet wiring:
shared sight heights, no flat fire in or out ducked'). Their rules
now run in the real game in `tests/screens-behavior.test.mjs`
(6 tests): own side/observer see everyone and a scripted ambush
stays hidden with no ghost; weak sightings need the confirm dwell
while firing/melee/rout spot at once; a lost enemy leaves a fading
ghost frozen at last-known, drawn on the minimap while the unseen
enemy is not; the minimap draws a spotted enemy and hides an
ambush; the selected panel names the same cover the volley math
uses (the HUD coverLabel leftover from terrain-combat's wiring
test, removed by the combat area); a ducked parapet defender is
hidden and flat-fire proof with lowered sight height, stepping up
exposes him, and moving through a work is not ducking. The pure
visibility tracker stays unit-tested in visibility-hysteresis.
Tests/docs only.

Review fix (#65): the first version deleted checks for eleven rules
nothing else covered. Ten now have behaviour tests in
screens-behavior (16 tests), each mutation-checked (break the rule
in src, the matching test fails, revert, src clean): firing reveal
from cold beyond fog sight (the old firing/melee/rout test also
cold-starts its trackers now - it passed with firing reveal
removed); ducked just-fired stays hidden; close-range exit margin
(kept at 35m ducked, not spotted cold); spotting-range exit margin
in deep oak (kept at 52m, not spotted cold); visibility-range exit
margin in fog (kept at 110m, not spotted cold); spotting sight
heights at both ends (step target over a hedge, ducked spotter
behind a fence); shooting shooter height and target height over a
hedge; loaded regiment moving through a work holds fire (open and
on-step controls fire); ghost ring drawn on the field at
last-known and gone next battle. The eleventh, clearing the ghost
ring map when the battle world swaps, has no visible behaviour
(the old world is removed wholesale; a stale entry only leaks
memory), so its old source-check line stays in
visibility-hysteresis, mutation-checked the same way.

Review fix round 2 (#65): three more rules from the old
visibility-hysteresis wiring test were uncovered. All three now
have behaviour tests in screens-behavior (19 tests),
mutation-checked the same way: firing reveal duration follows
weapon reload (musket regiment still revealed 15s after its
volley beyond fog sight, bow regiment hidden again - a flat 6s
reveal fails the musket half); observer/own-side sightings keep
the tracker current (after taking control / flipping the view,
the ghost sits at the latest seen position, not where the unit
was first seen, and does not blink out); the 300/340m
dead-ground margin (320m over a crest does not spot a cold
enemy, but keeps a seen one). Tests/docs only.
