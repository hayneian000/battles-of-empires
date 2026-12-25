## agent/playtest2 - lane 3i-3m playtest fixes

- 3i Results "Against history": protagonist side is explicit data
  (`history.protagonistSide`, Sarmizegetusa = b, rest = a, registry
  validated); aftermath texts rewritten neutral third person so the
  same row is correct for a player on either side and for neutral
  AI-vs-AI, and the label names the actual winner. Posada's pair was
  mapped to the wrong winner (historical king-escape shown as the
  lose text) and Targoviste's win text asserted Mehmed's death;
  both fixed. Custom/siege/arena have no history and no row.
- 3j Vaslui Boyar cavalry seed 5: east Boyars spawned 12m from the
  hidden east archers (west 10m), inside friendly footprint minD;
  the radial separation push ran east into the Barlad while the
  flank march ran west, pinning the unit (stuck 10-190s, 11m path,
  never engaged; west push aligned with its march, so only east
  stuck). Fix: hidden archers and Boyars staggered to >=24m spawn
  separation, and movement reports active units' intended velocity
  floored at 1.6 m/s so a pinned mover still registers closing and
  the passage-of-lines sidestep fires.
- 3k Siege cavalry vs parapet: `orderAttack` rejects mounted melee
  vs men on a wall walk/parapet (missile fire stays legal,
  dismounted cavalry assaults as foot); wall/parapet segment clicks
  with a cavalry-only selection now reject with a named reason
  instead of falling through to a ground move; combat contact
  excludes ground-cavalry vs on-works pairs (no charge impact, grind
  or engaged flag); movement stops cavalry short if its target
  mounts the works after the order. ai.ts functional change is one
  line: flank target pick skips onWall enemies (plus 3m toast
  rewordings in the same file, no behaviour change).
- 3l No-route naming: pathfind names the first impassable ground on
  the straight line (deep water / rock / hedge / wall-or-building);
  orders refines it to the actual feature or river ("the Grivita 1
  parapet blocks the way", "the Racova (deep water)", "that ground
  is inside Grivita village") for the toast, move ack and formation
  preview. Preview centre naming honours labels and rotation.
- 3m Grammar: new pure `src/grammar.ts` pluralisation; all
  parenthesised-plural "unit(s)" strings, "1 charges/climbers/
  horsemen/volleys/ranks/units" templates and singular verbs after
  plural unit names ("Azaps is routing") fixed across HUD, toasts
  and the observer journal; dev wording removed from menu cards.
- Tests: `tests/playtest2.test.mjs` (3i every battle x both winners,
  3k canMeleeTarget + wiring, 3l obstacle naming, 3m plurals);
  data-snapshot history hashes regenerated for the aftermath edits;
  `src/grammar.ts` added to docs/ownership.json (ui domain).
- Evidence: tsc clean; vite build ok (87 modules); ownership map ok
  after adding grammar.ts; tests/playtest2.test.mjs 5/5. Full suite
  490/494: two stale wiring asserts for the 3m rewordings fixed and
  rerun green (agincourt horn, target-ammo HUD); perf bake ceiling
  (1179ms) and movement-units (OOM-killed, then 600s timeout at
  idle-all-battles) failed under VM load 25-53 from parallel lanes,
  not rerun to green. Screenshots NOT captured: scripts/
  qa-playtest2.mjs (Vaslui seed-5 Boyars, Plevna cavalry reject,
  Posada results) added but headless Chrome never reached __game /
  was OOM-closed twice under the same load; integrator should rerun
  it on a quiet VM before publish.
