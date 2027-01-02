## agent/sim-infantry-turn-about - infantry turns about on the spot (#23)

- Foot in line, column or loose ordered more than 135 degrees from
  its facing (march, attack or facing-only order) now turns about
  where it stands over ~1.3 s, matching the men's visible turn.
  Until they finish the regiment counts as facing the old way in
  the battle: it cannot fire, does not march off, and a hit from
  behind is a rear hit (charge, melee, morale and cover all read
  the old facing). It turns exactly 180 degrees, then wheels any
  remainder as normal; a new turn order waits for the current
  one. The slot frame holds the old facing until the turn
  completes, then each man is reassigned the slot nearest where
  he already stands, so the rear rank becomes the front rank and
  the line keeps its width.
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
- Tests: `tests/infantry-turn-about.test.mjs` (22) - line/grenadier/
  light infantry in each formation they have, facing-only turn,
  90-degree wheel and cavalry guards, plus one no-flip test each for
  guns, pike blocks, men on walls, units in contact and routing
  troops, the slower first steps while men come round, and the
  round-3 rule tests: late turn order still takes the rear
  charge (early order meets it), no backwards volley, no cliff
  in time-to-face 90-180 degrees, no spinning under alternating
  orders, drill at 40% losses for 140/160-degree turns, and
  picture-vs-battle facing. The
  rear-enemy morale test now collects the HUD factor each step and
  expects 'Flanked' among them (it reads 'In melee' by 4 s).
- Pictures: desktop and phone sequences (before / turning / turned /
  marching) in `docs/qa/turn-about-23/`, embedded in PR #87.
