## agent/dec25-targoviste - raid fights through pickets and waking camp

- Baseline c58533d AI-vs-AI seeds 1-5: Wallachia 5/5, median 22s,
  median casualties 7/6, alarm 100 by 20s, tent struck 20s, Vlad
  never left his start. Pickets were south of the camp, the stakes
  gap was 43m wide in front of the sultan's tent with nobody in it,
  raid AI rode straight to the tent, tents burned by proximity in
  melee, alarm +7/s per contact pair saturated the waking waves.
- Data: pickets north of the guard line (14,-94), Ottoman infantry
  as guard-line blockers flanking a narrowed 19m stakes gap, sipahi
  within intercept distance. Men unchanged 349v547, snapshot hash
  targoviste only.
- Alarm staged in time: melee +0.5/s per pair, engaged +0.35/s,
  volley +0.8 (objectives.ts constants; combat.ts Targoviste
  literals pinned by test). Tents burn only under an unengaged
  raider (`raidBurning`).
- Raid AI fights close blockers (`raidBlocker`); pickets shoot,
  fall back to the guard line, then hunt (`picketAction`). No unit
  slowing, no new timer, commander files untouched.
- Tests: tests/targoviste-raid.test.mjs 6 red-green; targeted
  ai-objective/playtest-bugs/balance/romanian/data-registry/
  earthworks/terrain/posture/stall suites green.
- QA: scripts/qa-targoviste.mjs (progress log + checkpoint/resume).
  V1 seeds 1-5: Wallachia 2/5, median 130s, cas 134/104. Seeds 1-8:
  Wallachia 2/8 (below 40-60% band), median 140.5s (in 2-4min band),
  cas 136.5/106, tent struck 2/8. Engaged burn softened to 0.35
  rate after measurement, unvalidated; coordinator 20-seed table
  is the validation. Detail in docs/qa/targoviste-dec25.md.
