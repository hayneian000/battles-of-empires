## agent/sim-siege-batter-114 - guns batter a wall section, men drop off (#114, siege step 4)

- Batter order: with guns selected, clicking a wall section or gate
  orders the batteries to batter it (info-bar ack with % standing,
  unit card reads "battering the wall section (N% standing)").
  Out of range they advance into gun range first, then batter.
  Foot in the same selection still man the wall. Bastions refuse:
  "too strong to breach - batter a straight wall section" (Ian
  Dec 30). A fresh move/attack/halt order clears the batter target;
  canister discipline still saves the load for closing cavalry.
- Sections fall: fort curtain/gate shot damage now absorbs like
  earth (timber and earth), section health 420 -> 1400 and gate
  1800 so two batteries open a section in the 2-4 minute target
  (bench below; at 420 it fell to the second salvo, 0:45).
  Half-wrecked sections slump to 72% height with a toast (stage
  read as an hp fraction; the old absolute hp<450 staged a fresh
  fort section as damaged on the first hit). A fallen section
  leaves rubble, is cut out of the walk graph (neighbours unlink,
  its ramps go), and men standing on it take ~8% losses and drop
  back inside - nobody floats on a missing wall. Bastion hp never
  falls to shot. Objective text on the fort reads breaches open /
  weakest section %. Old siege walls/gate batter the same way.
- Bench: `scripts/siege-bench.mjs --scenario fort --batter` plays
  scripted batter runs (both batteries on the south section) and
  `wallInfo().walls[]` is the destroyed-wall probe, so first
  breach is measurable on the fort. Seeds 101-104: breach
  2:35 / 2:45 / 2:35 / 2:40, median 2:38 - met (target 2-4 min).
- Tests: new `tests/siege-batter.test.mjs` (2, real game): batter
  order ack + target held, section falls, rubble low, wall line
  dropped inside off the walk graph; bastion refuses with no
  batter target. No existing tests edited.
- Found, not fixed here: the fort objective type is still
  `capture` from #30, so the #31 `holdSquare` countdown /
  defender-wins-at-limit never runs on the fort. Switching it is
  pinned by tests/fort.test.mjs, so it needs Ian's tests-approved
  label - flagged in the PR.
- Not in this step: storming the breach in column (step 5),
  defending/attacking AI battering (steps 6-7), wall guns (step 8).
  Pathing through a fresh breach still rides the static terrain
  bake until step 5; movement collision already opens.
- Review fix round (a11cdf5 CHANGES NEEDED): a regiment with any
  man or formation slot over a fallen section drops inside, not
  just one whose centre is on it (flank overhang beside the centre
  floated); a regiment walking the wall whose path crosses the gap
  halts clear of it (path cleared, re-anchored to a standing
  segment) instead of crossing in mid-air, and ladder climbers
  against a fallen section come back down; the drop shifts inward
  by the wall's thickness, so men land near where they stood (the
  110m siege curtain no longer teleports its archers 64m);
  ballista bolts now damage features at an earth-absorb rate, so
  battering works on the siege map instead of being accepted and
  doing nothing; `orderBatter` refuses the garrison's own wall;
  the batter queue is cleared when a new battle starts. Tests:
  three added to `tests/siege-batter.test.mjs` (section beside the
  centre, regiment in transit incl. sent to the fallen section,
  siege-map ballistae + own-wall refusal + drop-near-where-they-
  stood), all failing before, passing after.
