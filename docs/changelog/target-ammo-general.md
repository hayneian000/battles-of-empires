## agent/target-ammo-general - Lane Q: target / ammo / general / army rout

New pure core `src/command.ts` (imports nothing, seeded tests in
`tests/target-ammo-general.test.mjs`) plus wiring in combat, ai,
morale, objectives, orders, hud, render, debug. No core.ts/sim.ts/
index.html contract change; per-unit command state is a WeakMap in
command.ts. Player ammunition stays manual (advisor + panel
buttons); the AI executes the same choices itself.

### Target rules: switch / hold / friendly-fire hold
- Explicit player attack orders are held until the target is gone or
  out of range (`orders.ts` records `orderedTargetId`; AI orders stay
  switchable). Fire control otherwise holds the incumbent through a
  9s dwell and a 1.35x score margin - no flip-flop between wings.
- Switching: clearly better target, closing cavalry (<48m vs a
  distant incumbent, dwell ignored), or incumbent routed while a
  formed enemy stands (routers score x0.3, wavering x1.25, guns
  x1.35, dense square/schiltron x1.5 for artillery, melee-masked
  x0.25, exposure-scaled). Artillery counter-battery uses the same
  pick (min 26m, dead-ground skip kept).
- Friendly-fire hold: flat fire (muskets/corridor, crossbows,
  canister strictest, round shot) holds when friends are in the
  beaten zone or line of fire; arcing bows shoot over friends and
  hold only when intermingled (<11m centres) - Agincourt archers
  keep shooting the press flank, musketeers hold. Free shooters
  switch to the best clear target; ordered targets hold and the
  state word/panel names the reason ("Holding fire - friends in
  the melee", "shooting at X (ordered, held)").

### Ammunition choices: melee / withdraw / resupply at wagons
- `ammoChoice` (era/scenario shaped): pilum spent = charge, no
  wagon trip; dry longbow/crossbow/musket troops with own wagons
  in reach (180m, guns 220m) fall back and refill beside the park
  (arrows 0.45 volleys/s, cartridges 0.34, shot 0.25); enemy close
  or wavering in front = sidearms; dry weak troops with no wagons
  withdraw on the general; wall/hold troops stay on their ground;
  raid/escape/column/decoy/ladder/ambush plans never detour.
- Wagon ownership by spawn centroid (baggage behind its own army):
  raiders cannot resupply in the camp they are burning; burned
  wagons stop resupply. Scenarios with no own supply feature simply
  have no resupply choice (button disabled, tooltip says why).
- AI executes it (`aiAmmoTick`, before plan/anti-stall, contact or
  240s stuck cancels). Player gets contextual panel buttons when
  ammo <= 25% (Resupply: <wagon label> / Fight in melee / Withdraw
  dry) and the advisor recommends + executes the same choice.
  Fresh orders/halt cancel the mode. State words + observer journal
  name resupply/withdraw; toast on refill complete.

### General: radius rally / death penalty, visible
- One radius (78m x faction aura trait) for morale bonus (+10),
  rally, HUD tooltip/panel line and the rendered ring. Routing
  units rally in 24s at morale 34+ inside it (enemy pursuit
  overridden) vs 42s/42 alone; a routing general's radius halves
  and grants no rally bonus. AI general rides to routers first.
- Death: instant shock by distance (-16 inside radius, -10 to
  ~164m, -6 far off) plus the existing -16 ongoing target penalty;
  toast, journal and panel all name the numbers.
- Ring: player's general always faint, enemy's when selected or
  AI-vs-AI, bright labelled ring ("Rally radius 78m - +10 morale")
  when the general is selected; panel shows inside/outside distance
  for any selected unit; card tooltip carries the full read;
  journal distinguishes "rallies under the general's eye".

### Army rout: collapse adjudication, no straggler hunt
- `armyCollapse` after the objective switch (escape/raid/withdrawal
  reached the same tick still wins): fighting fraction at the
  objective threshold (rout 30%, survive 24/28%, capture 20/22%,
  escape/raid/withdraw 12% backstop), routing cascade (>=45%
  routing and <=45% fighting), or general dead with <=40% fighting
  (story objectives exempt from cascade/general rules). Mutual
  break adjudged to more men fighting. Reason text names the
  percentages; balance bar warns "near breaking" inside 10 points;
  rout objective text states the break point.
- Replaces rout 28% and the generic 10%-vs-18% straggler hunt;
  survive thresholds fold into the same adjudication.

### Balance risk / owed
- Threshold and friendly-fire-hold changes move observer outcomes;
  spot-checks in the lane report, full 12-battle table owed at
  merge. Longbowmen holding only when intermingled is deliberate;
  musket lines behind a melee will hold/switch instead of shooting
  through friends, which should lengthen melee-decided phases.

### Verification (Dec 24, 2026)
- `npm run gate:fast`: pass, 348/348 tests (incl. 18 new in
  tests/target-ammo-general.test.mjs). `npm run build`: pass.
- `node scripts/qa-target-ammo.mjs`: 15/15 pass, zero console/page
  errors. Screenshots (gitignored) in docs/qa/screenshots/:
  target-ammo-general-ring.png (Henry selected, rally ring +
  label), target-ammo-choices.png, target-ammo-resupplying.png
  (Crecy longbowmen ammo 2 -> 16.2 at the arrow wagons),
  target-ammo-ai-hold.png (AI-vs-AI Line Infantry holding fire,
  "friends in the line of fire", t=20), target-ammo-collapse.png
  (staged French rout adjudged: "France is broken: only 7% still
  fight (break point 30%)... England holds the field").
- QA harness fixes while finishing: re-freeze render after every
  scenario start (startBattle resets G.simming), quiet sampled sim
  chunks, snapshotPng at 384x256, non-fatal shot timeouts, collapse
  staging past the 45s no-verdict gate.
- Full 12-battle observer balance table still owed at merge
  (threshold + friendly-fire-hold changes move outcomes).
