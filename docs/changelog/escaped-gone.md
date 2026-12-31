## agent/render-escaped-gone - #70: escaped units leave the map

A routing regiment that reached its own edge became `escaped` but
its living men stayed drawn, frozen at the edge, for the rest of
the battle (flag hidden, men/guns/marker not). `renderMen` now
hides an escaped unit's living meshes, flag, guns, base marker and
range ring, while its dead meshes keep plain visibility so bodies
of men who died earlier stay where they fell (and are still packed
for drawing). Selection, targeting and separation already excluded
escaped units; escaped men still count as alive/escaped, not
casualties. New `tests/escaped-gone.test.mjs` (7 tests, real game):
foot, cavalry, guns and general escape within 2 s and are gone
with 3 earlier bodies still drawn; enemy side and AI-vs-AI too;
counts/selection/targeting checked.

Review fix: selection leftovers of an escaped unit are gone too -
foot triangles (`visitSelectedFootMarkers`/`updateOrderOverlays`),
multi-select range rings and the general's rally ring skip escaped
units, and `updateSelPanel` drops an escaped unit from the
selection so its panel closes. New
`tests/escaped-selection.test.mjs` (3 tests, real game): selected
regiment escaping, escaped general's rally ring, selected general
escaping.
