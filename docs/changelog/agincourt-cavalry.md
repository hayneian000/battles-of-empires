## agent/agincourt-cavalry - Agincourt mounted horns: wood-edge lane, stakes check, panic through the front

Base: `agent/path-timing-lever` (3ad21f3), so AI hold-until-routed
is included and not regressed. Owned files only: `src/ai.ts`,
`tests/agincourt-cavalry.test.mjs`, this fragment. No orders.ts /
movement.ts change was needed: the existing direct-order modifier
(`orderMove(..., {direct:true})`) carries the authored lane legs,
and movement's routing/rally machinery is reused for rout-off.

- Scenario-aware horn state machine in `src/ai.ts`, ahead of
  anti-stall pressure, terrain shifts and the generic flank plan
  (which is unchanged elsewhere, square penalty and idle-square
  formation handling verbatim). Identification is the layout
  contract first - tags `agincourt-horn-west/east`, names Rambures
  (west) / Cligny de Brabant (east), plan flank, mounted, French
  side - with a Mounted Horn name/position fallback so the
  behaviour is live on pre-layout data too.
- Advance: each horn rides its own wood-edge lane
  (|x| 58-88, own side only, direct legs so the least-cost router
  cannot cut the mud centre) at the nearest same-side archer wing.
  Target is locked with an incumbent bonus; centre, general,
  artillery, mounted and square-like targets are never chosen.
- Check/repulse: the horn halts at a check point just north of
  its wing's stakes and breaks off on stakes proximity plus
  longbow effect (loss >=3.5% at the stakes, recent casualties,
  morale <58), earlier on heavier loss/morale collapse, or after
  a bounded 9s check dwell (16s absolute) so it never mills or
  orbits at the stakes. Stakes destroyed with the wing in reach
  is a bounded 40s charge instead. Named toasts for check,
  repulse, disorder and rally.
- Retire: back along the wood edge, then bending in through the
  French vanguard/main-battle flank to a rally point behind the
  French line. Friendly dismounted units it passes take bounded
  disorder once per unit per horn (morale -7, fatigue +9,
  radius 27m), including while the horn itself is routing.
  Behind the line it rallies/reforms (morale +8, facing the
  English, fights only what reaches it) or, if shattered/broken,
  routs off north. Phases/waypoints only move forward: heading
  total variation is one wheeling-about at the repulse plus
  gentle lane bends, no circling.
- Tests: `tests/agincourt-cavalry.test.mjs` (8 tests) extracts
  the pure horn core exactly as run - identification gates
  (generic flank / idle square untouched), target choice and
  lock stability, lane x bounds and monotonic z, repulse trigger
  matrix, bounded once-only disorder, rally outcome, and a
  deterministic seeded follower (8 seeds x both horns: repulse,
  disorder on the front flank only, rally behind the line,
  heading total variation <4.8 rad, net winding <2pi, per-step
  turn within the mounted cap).
- Observer Agincourt seeds 1-3 (OBS_SHOTS=0, cap 900, rerun
  skipped; artifact `/tmp/agincourt-cavalry-observer.json`):
  England 3/3 - 123s, 148s, 669s; stuck 2, circling 4 (all late
  English longbowmen, no horn flagged), stall <=20s, no
  NaN/errors. Path-timing baseline was England 2/3 (seed 3
  France 607s, circling 12), so the historical majority improves
  and horn circling is gone, but seeds 1-2 now collapse fast:
  the horns no longer grind the archer wings and their panic
  disorders the vanguard, so the French front routs from ~80s.
  Balance follow-up for the integrator/balance lane if 2-minute
  collapses are unwanted (soften disorder, or let reformed horns
  rejoin as reserve after a dwell) - not tuned here, the lane
  spec is check/repulse/disorder/rally.
- Gate: `npm run gate:fast` 322/323 with the perf-path-queue
  tick-slice ceiling failing at 72.8ms under parallel-lane load;
  rerun isolated it passes (3.89ms slice, 7/7), so the suite is
  green modulo that load flake. Build passes.
- Gap: layout lane data (tags/Rambures/Cligny names, archer
  wedges) is not on this base; identification and target/lane
  derivation are written against that contract with the
  pre-layout fallback, and should be re-verified once the layout
  branch merges. Player-commanded French horns are manual (AI
  only), so a player-ordered retirement inflicts no scripted
  disorder.
