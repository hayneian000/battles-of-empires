# Flag front/back, tree canopy, square ground contact

Ian test-deployment screenshots (British line from the front):

- Own banner was a blank white rectangle under a correct Union Jack
  icon. Root cause: the own-flag outline was a solid white plane offset
  behind the cloth; from the front it sat in front of the cloth and
  covered it. Cloth texture was already DoubleSide. Outline is now a
  rim-only frame texture (transparent centre, alphaTest), cloth side is
  explicitly DoubleSide for every faction, and blank white remains
  routing-flash only (cloth + icon, movement.ts).
- Tree canopies read as dark flattened discs hiding units: canopy
  material colour multiplied the per-instance species HSL a second
  time (near-black), and oak crowns were wider than tall. Material base
  is white now, crowns are rounder/taller/narrower, and canopy fades to
  45% during deployment so men at a wood edge stay visible; battle
  restores full opacity.
- Deployment zone marker is labelled ("YOUR DEPLOYMENT ZONE" billboard
  on the forward edge) instead of an unexplained gold wash.
- Whole square floated above ground/canopy: `manStandH` applied
  `- slotZ * 0.3` unconditionally, and a square's front face sits at
  slotZ = -side/2, lifting it ~3.7m with no works manned. New pure
  `standHeight()` in earthworks.ts: step taper only while manning,
  only for rank depth behind the parapet (slotZ > 0); profile alone
  otherwise (ditch bottoms sink, canopy is never a platform).

Tests: flags.test.mjs (outline frame, DoubleSide, routing-only white,
canopy colour/fade, zone label), square-facing.test.mjs (feet contact
sampled vs terrain in all formations incl. square corners, standHeight
taper, canopy no surface height). QA: scripts/qa-flag-trees.mjs -
front/back deployment banners for redcoats, England, Teutonic; wide
deployment both sides; square ground-contact shot.
