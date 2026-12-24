## agent/square-facing - square/schiltron per-face outward facing

- Ian screenshot fix: square men all pointed the unit's way. Now each
  perimeter man faces out of his own face (units.soldierFacing):
  square face normals, corner men diagonal, schiltron radial ring.
  One baked geometry per man, so model/weapon/shield turn together;
  foot markers point out of the face; corpses freeze per-man facing.
- Render: bounded-rate turn onto the new face on formation change
  (~1.3s for 180deg, no snap/twist), idle target constant. Melee:
  only the bearing face + corners fight/lunge (bent from their own
  facing), other faces hold ready facing out.
- Combat: volley shooters/smoke/flash from the bearing face only
  (17/64 at face bearings), per-face reloads now schiltron too,
  shield-frontal reads the victim's face, no flank/rear multiplier
  vs square/schiltron, perimeter spears brace on every face.
- Movement: contact-seek front arc reads the man's own facing and
  every perimeter man is his face's front rank (rear/side men step
  to their enemy, never through the hollow centre); square<->schiltron
  keeps each man on his face instead of re-matching round the ring.
- Tests: tests/square-facing.test.mjs (5) - dot(facing,radial) min
  0.743 square / 1.000 schiltron, corners diagonal, face selection,
  transition/idle stability, wiring contracts. One stale pin updated
  in tests/animation-units.test.mjs (deadFacing per-man).
- Evidence: gate + close square/schiltron screenshots in branch report.

Integrator merge (batch B): conflicts with batch A/earthworks
resolved combining intents - pooled volley/smoke arrays kept with
bearing-face shooters and per-shooter smoke facing; parapet
fire discipline kept ahead of per-face reloads; perimeter spear
brace unioned with pike brace; contactRole keeps weapon (pike
ranks) with perimeter face gate; keepSlots keeps square<->schiltron
face retention plus same-formation turn-epoch guard. units helper
renamed turnFacingToward -> turnManFacingToward (movement.ts has
a same-named helper with a different (dt, rate) signature).
