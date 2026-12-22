# Rolling changelog

## Dec 22, 2026 - parallel-agent batch (Ian dogfood fixes + footage gaps)

Architecture: src/main.ts 4,682 -> 84 lines; 18 owned modules (core, terrain,
heightmap, scene, render, units, orders, combat, movement, morale, ai,
objectives, siege, sim, battle, hud, menu, input, debug). Worktree per agent,
one integrator, docs/OWNERSHIP.md + docs/PARALLEL_AGENTS.md. 14 agent branches
merged this batch.

Ian-reported fixes:
- Run is the player default; walk is a deliberate per-unit toggle.
- Dead troops freeze where they fell (deadFacing, static fall pose, no slot
  following/bob/rotation); riderless horses stand, then wander off grazing.
- Wall archers stand on the wall walk (slab top = WALL_H, parapet/merlons on
  outer edge, on-wall clamp, separation keeps wall height).
- Stairs inside along curtain walls, never in the gate passage; cavalry
  oriented capsule collision vs walls (no clipping into wall face).
- Flag rig: vertical pole, horizontal crossbar, cloth hangs/waves from top
  edge, no roll/skew; routing droop + white flash.
- Right-drag camera tilt (no selection or Alt; formation preview kept when
  selected; middle-drag tilt; right-click always orders).
- Hastings house foundation plinth (floor at max footprint ground, stone
  skirt below min); towers same.
- Terrain apron rebuilt as rings from the map border, same texture/UVs,
  vertex tint fade - no two-color seam. Base rings subtle faction ellipses.
- Hastings Senlac relief: crest ~11m, relief ~10.5m crest-to-foot, slope
  break, marsh/stream foot, height/slope tint + contour banding.

Footage gaps (Empire + Attila reference):
- Per-soldier desync: 4 phase groups per unit, neighbours never share phase,
  idle sway, aim/fire synced.
- Charge/melee dissolution: cohesion/disorder model, engaged units become a
  crowd, routing strings out, ordered lines stay ordered.
- Smoke bank: per-shooter puffs merging to a drifting bank, 8-12s life;
  missile lines default 2 ranks, ragged ends, terrain bend.
- Arrow trails: pooled shader ribbons, dark streak + faint arc ghost,
  longbow signature.
- Thin destination order lines, small selected foot markers, small floating
  banner icons (routing white kept).
- UI diet: bottom-center card strip anchor, top bar into pause sheet, tiny
  unit panel, advisor top-left, overlap geometry tests.

Known owed proof: flag closeup, camera-tilt scripted pointer QA, arrow-trail
screenshot, contact sheet completion (Crecy/Grunwald/Agincourt/test/siege
starts missing - visual-QA agent died in VM restart; 40 before-shots saved).
Balance re-check owed for Hastings relief + thinner lines. Ian device
re-test is the release gate for mobile gestures.
