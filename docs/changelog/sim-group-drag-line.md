## agent/sim-group-drag-line - group drag lines units up with a fixed 4 m gap (#71)

- Multi-unit formation drag (battle, deployment, phone long-press)
  now forms one line: front ranks level, left-to-right order kept,
  gap always 4 m edge to edge (`GROUP_DRAG_GAP` in `src/input.ts`,
  one setting). The dragged length is shared between the units -
  each between half its natural frontage (or 10 m) and its natural
  frontage at normal spacing, fixed-frontage units (guns, loose,
  square) taking their real width - so a long drag no longer
  stretches men or thins a regiment to one rank. Too-short drags
  grow evenly at both ends, too-long drags centre at natural
  widths, and the line is shifted back inside the map at the edge.
  Group drag length cap raised 64 m to 320 m (three regiments at
  natural width need more than 64 m); single-unit drag and plain
  group clicks unchanged. One planner drives preview, orders and
  deployment, so the preview shows exactly where each unit stands.
- Before (two 64-man line regiments, centres 52 m apart, 18 m
  staggered): gap 38.0 / 15.1 / 3.6 m for 15 / 38 / 64 m drags,
  frontage stretched 25.5 m to 48.4 m. After: gap 4.0 / 3.9 /
  3.9 m, depth difference 0, frontage capped at natural 25.5 m,
  men at normal 0.82 m spacing.
- New `tests/group-drag-line.test.mjs` (10 tests: drag lengths,
  sharing, mixed cavalry/guns/infantry facing east, plain click,
  single unit, map edge, drag cap, preview footprints, deployment,
  phone long-press). Screenshots in `~/workspace/boe-shots-71/`.
- Review fix: dragged units now finish on their planned places.
  The normal 2.2 m arrival radius stopped each regiment ~2 m short
  on its approach side, so after marching the measured gaps ran
  5.3-8.0 m with fronts up to 4.7 m apart. Formation-drag orders
  (group and single) now carry `exact` through `orderMove`: the
  planned final point is recorded in `src/pathfind.ts`
  (`setExactFinish`), and movement + the orders follower tighten
  final arrival to 0.15 m for that point only. AI and plain-click
  orders never set it, so their movement is unchanged; a bounded
  re-march (3 tries) covers a unit idled short by feature push-out.
  Measured on the men after marching + 10 s dressing: two regiments
  closing in from the sides gap 7.8 m -> 3.7 m, fronts 0.8 -> 0.1 m
  apart; three spreading from a stack gaps 2.7/2.8 m -> 4.0/4.0 m,
  fronts 0.6 -> 0.3 m apart, centres on their planned places.
  `tests/group-drag-line.test.mjs` gains those two march-and-measure
  tests (12 total).
- Remaining: loose-order light infantry keep their wide fixed
  frontage in the line (width does not dress loose formation), so
  a group containing them grows past a short drag rather than
  squeezing them; real iPhone long-press feel untested.
