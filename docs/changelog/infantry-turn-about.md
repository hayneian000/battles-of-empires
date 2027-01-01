## agent/sim-infantry-turn-about - infantry turns about on the spot (#23)

- Foot in line, column or loose ordered more than 135 degrees from
  its facing (march order or facing-only order) now turns about
  where it stands: the unit facing flips, each man is reassigned the
  slot nearest where he already stands, so the rear rank becomes
  the front rank and the line keeps its width. Men visibly turn
  (per-man render facing turns at 2.4 rad/s) and the centre checks
  pace for ~0.7 s while they come round, then marches off.
- Unchanged: cavalry (still rides round in an arc), guns, pike
  blocks, square/shieldwall/testudo/schiltron, routing troops, men
  on walls, units already in contact, and turns of 135 degrees or
  less (still wheel as before).
- Measured in the charge lab, order 45 m straight behind: line
  infantry 25.4 m wide stays 25.4 m, worst man carried 0.03 m
  sideways (was 25 m wide collapsing to 5 m, men carried 25 m);
  grenadiers 20.5 m stays 20.5 m; light infantry loose 39.9 m stays
  39.9 m. Heavy cavalry unchanged: narrows to 6.5 m, 3.9 s to face
  the rear.
- Tests: `tests/infantry-turn-about.test.mjs` (16) - line/grenadier/
  light infantry in each formation they have, facing-only turn,
  90-degree wheel and cavalry guards, plus one no-flip test each for
  guns, pike blocks, men on walls, units in contact and routing
  troops, and the slower first steps while men come round. The
  rear-enemy morale test now collects the HUD factor each step and
  expects 'Flanked' among them (it reads 'In melee' by 4 s).
- Pictures: desktop and phone sequences (before / turning / turned /
  marching) in `docs/qa/turn-about-23/`, embedded in PR #87.
