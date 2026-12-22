## agent/terrain-b - Terrain Lane B surface/visual (spec s2.3/s3.4/s4/s5)

- One splat material shared by battlefield mesh + horizon apron,
  sampled in world space from Lane A's bake: grass/dirt/scree/plough/
  wet layers + road crown/ruts, wet gloss in marsh/mud/banks/hollows.
  Same material + shared border heights/normals = no apron seam;
  surface detail fades to horizon grass, roads extrapolate to the
  horizon, steep scree faces continue.
- Slope/aspect shading, dry crest, contour banding, hollow wetness
  and wood-floor darkening on every battle (generalizes the old
  Hastings-only tint). Mesh 196x150 desktop (2.65m, 58.8k tris) /
  148x114 mobile (3.51m, 33.7k tris) resolves bake micro-relief.
- Field parcels (plough furrows rotated per parcel, dry/pasture
  tints, dark boundary line) + low hedge scrub on parcel edges in
  fields/redoubt country only, gated by slope/canopy/wet/works/
  deployments. Visual only: no cover/speed claim the sim does not
  charge for (hedge gameplay stays Lane F/spec s3.4 future).
- Backdrop hills + clouds merged to one draw call each (was 26+64),
  treeline speckle + height-graded vertex colour, snow caps on
  mountainous battles.
- Merge resolution vs main (Lane C woods, Lane D water/roads,
  code-split registry, events): kept Lane D water ribbon/bridge
  decks and Lane C tree plan/undergrowth untouched; folded Lane D
  semantics into the splat (road class strength/width, paved pale,
  ford gravel bank, marsh/mud polygon edges, per-vertex river
  width) and Vaslui snow tint. Apron vertices no longer inherit
  clamped border-cell surface/canopy/wetness.
- Pure half in src/art/terrain-surface.ts, pinned by
  tests/terrain-surface.test.mjs (weights sum/priority, shading,
  parcels, mesh budget, Lane D preservation). Proof script
  scripts/qa-terrain-surface.mjs; screenshots gitignored under
  docs/qa/screenshots/terrain-b-*.png.
- Proof eyeball (Hastings/Agincourt/Plevna/Posada tactical + seam,
  scripts/qa-terrain-surface.mjs, ERRORS []): first pass caught
  ghost parallel roads on the Posada apron (every segment
  extrapolated), a road gap+resume at the Hastings border, and a
  merged cloud occluding the seam view; fixed by chain-terminal-only
  road extrapolation, denser hedge scrub, clouds above camera
  height, toned snow caps, then re-shot the three seam views clean.
- Remaining: river ribbons still end at their authored endpoints
  short of the border (Lane D geometry, pre-existing on main);
  parcel rectangles read regular/graph-paper at tactical zoom;
  device (iPhone 17/MacBook) perf retest is the spec s5
  gate - headless numbers only here. Splat is 5 albedo layers vs
  spec s5 "3 layers" wording; apron adds ~12.5k tris desktop on top
  of the 58.8k battlefield mesh.
