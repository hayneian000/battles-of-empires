## agent/agincourt-layout-maps - Agincourt deployment rebuilt from Ian's maps

Source: Ian's three deployment maps (third, thehistoryofengland "two
armies assemble", clearest) + specs-western s1. Data-only lane:
`src/data/battles/agincourt.ts`, medieval/cinematic gate tests,
data snapshot hashes. Not published, not merged.

Orientation discrepancy, resolved explicitly: the maps are rotated
(Fawkes' north arrow points up-right, his English line runs SW-NE on
the page with Erpingham/Camoys labels that look swapped if page-left
is read as west; the third map's line also runs diagonally). The game
is north-up (x east, z south). Read by compass, the third map and
spec s1 agree: Camoys west/left, Henry centre in the line, York
east/right; Azincourt wood west, Tramecourt wood east, funnel
narrowing toward the English end. That is what ships; the same note
is in the file header and history.deployment. Army numbers stay
ranges, not settled counts (history.forces/uncertainty unchanged in
substance: Curry ~9k v ~12k, traditional wider ratios).

English (south, facing north):
- Three battles in one line z=70: Camoys x=-28, Henry x=0 (household
  just behind at z=77), York x=28.
- Archer wedges between the battles (x=-14/+14, z=64, angled toward
  centre, tagged agincourt-archer-wedge-west/east). Longbow def
  offers line/loose only, so the wedge is placement + facing angle,
  not the wedge formation (spawn formation must be in def.formations,
  medieval test).
- Larger flank wings: 3 units per side stepping forward/outward
  (x=42/58/71, z=66/59/50, facing angled 0.3-0.6 rad) into the wood
  edges, behind stake lines now angled to match (rot -0.42/+0.42,
  outer ends forward). Rear archer echelon deleted.
- Baggage (-52,134) and Maisoncelles (-24,144) south-west, baggage
  west of the village, camp tents with them.

French (north, facing south, successive lines):
- Front dismounted line z=-56, x=-78..78 (wider than the English
  142m archer span): Orleans west, d'Albret centre (commander unit
  at x=0,z=-68 with the line), Boucicault east.
- Alencon's main battle behind at z=-88; rearguard/valets z=-120.
- Mounted horns at the wood edges tasked against the archer wings:
  Rambures west (-88,-40, tag agincourt-horn-west), Cligny de
  Brabant east (88,-40, tag agincourt-horn-east) for the AI lane.
  Old Richemont/Vendome horn names removed (dismounted wing-battle
  leaders in other reconstructions, not the mounted horns here).
- Crossbowmen west rear only (x=-60/-36, z=-108/-112), guns behind
  them (-52,-128). No east crossbowmen.

Balance: men preserved exactly from the Dec 22 pass, 614 v 791,
same spawn count (30). Archers 2x50 wedges + 6x66 wings = 496 as
before; French men-at-arms 5x52 front + 43+43+43+44 main = 433 as
before. Composition unchanged, only positions/names/tags/scales
redistributed, so balance should hold; observer re-check still owed
by integrator before publish (archers now forward/angled, French
front wider and 2m closer).

Tests: medieval agincourt gate now asserts west-east order
Camoys/wedge/Henry/wedge/York, one battle line, wedges forward and
angled, wings larger/angled/wood-edge, no rear echelon, angled
stakes, Orleans/d'Albret/Boucicault order, Alencon behind, crossbow
west-only + guns behind, horn names/tags, baggage/Maisoncelles SW,
funnel, exact men. Cinematic gate updated for wedges/wings/crossbow
west. Snapshot: agincourt scenario/history hashes only. Evidence:
`npm run gate:fast` green, 312/312 (tsc + import/ownership checks +
full suite), Dec 23 2026 in this worktree.

Gaps: no screenshot proof in this lane (top-down deployment shot to
Ian is still the cinematic gate); wedge shape is angled line units,
not true triangles; horn tasking is tags + plan 'flank' only, AI
lane owns targeting; observer balance re-run owed.
