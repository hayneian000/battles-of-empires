## agent/siege-bench - siege test script with targets (#32)

- New `scripts/siege-bench.mjs`: plays seeded AI sieges headless through
  `scripts/replay-headless.mjs` (used, not changed) and the `window.__game`
  API only. Default 24 AI seeds (101-124) plus idle attacker and idle
  defender, 3 seeds each; options for scenario (`siege` today, `fort`
  once #30 lands), seeds, parallel jobs, sampling, JSON save and
  `--compare` of two saved files.
- Per run: winner, route (breach/gate/ladder/collapse/nightfall), length,
  losses per side, first breach, gate forced, first attacker on wall,
  first attacker inside, stuck units (ordered to move to a destination
  more than 3 m away, within 2 m for 60 s, not fighting; the 3 m
  exemption covers a unit standing at its ordered spot, e.g. wall
  archers at their post keeping `hasDest` set, and sits just over the
  sim's 2.2 m arrival radius). A run reaching 900 s is always route
  `nightfall` (headcount at the clock), whatever entry came earlier, so
  early gate/breach entries do not inflate entry-route wins.
- Summary marks each #25 section 10 target met, missed or not
  measurable yet. Gate-rush, breach-crossing cohesion and
  ladder-vs-held-wall are not measurable through the current API (no
  scripted orders, no per-man positions) and say so.
- "Inside" comes from the wall outline: when segments stand on all four
  sides (fort, siege town), inside is that rectangle shrunk 6 m from the
  outermost segment centres, past the inner walkway row. The fort's gate
  is in the back wall, so the old past-the-gate rule counted attackers
  as inside from the first second; a single wall line keeps that rule.
- New `tests/siege-bench.test.mjs` pins the counting (seed parsing,
  stuck episodes, win route, inside test incl. back-gate fort, target
  verdicts, JSON compare). No `src/`, `eval/`, `.github/` or protected
  script edits.
- Gate falls are read from `wallInfo().gate[].destroyed` every sample,
  not only from the objective text: that text says Gate FORCED / BREACH
  OPEN only on siege and sarmizegetusa, so on the fort every gate fall
  was missed and routes were misnamed (review on #102). GATEHOUSE TAKEN
  in the text still counts. There is no destroyed-wall probe on the
  fort yet, so its breach rows read "not measurable yet" instead of
  scoring an unseen breach as missed.
