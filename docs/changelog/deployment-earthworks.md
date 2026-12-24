# Deployment phase + deployable earthworks (lane J)

## Deployment phase (Phase 1, owed since the TW parity audit)

- Player battles from the menu (historical briefing, custom, test
  battle, siege, restart, rematch) now open in a deployment phase:
  `startBattle(sc, side, ai, seed, { deploy: true, onExit, onBattleStart })`.
  Observer (AI vs AI) and the QA/debug default start skip deployment
  entirely, so the observer balance table is untouched. Debug gains
  additive `startDeployment`, `deploymentInfo`, `deployPlace`,
  `deployDig`, `deployUndig`, `finishDeployment`.
- Zone: oriented rectangle hugging each side's authored spawns
  (20m past the foremost spawn, 30m behind the rearmost, 22m past
  the flanks), gold terrain-following overlay for the player.
  Placement validity: inside zone, map bounds, terrain (no water,
  marsh, bridge deck, steep slope, solid features), unit/work
  overlap, and a 24m standoff from every enemy unit so ambush
  setups (Posada column) cannot be deployed onto. On-wall units
  are locked.
- Interaction: drag own units (mouse/touch, group drag preserves
  offsets, all-or-nothing validity), tap unit/card to select, tap
  ground to place, right-click to place, right-drag / long-press
  formation drag sets facing + width, panel rotate buttons and
  `[` `]` keys (15 degrees), formation dropdown / `g`, Enter or
  the Start Battle button begins. Auto-deploy and Historical
  reset in the panel. Cinematic intro plays after Start Battle,
  over the player's arrangement.
- AI deployment plans, seeded and difficulty-weighted: historical,
  dig-in, refused-flank, forward-guns, deep. AI deploys first;
  defender works are visible while the player arranges. Every AI
  move is validated with planned / half-way / stay fallback.

## Deployable field works

Era-scoped defender tools only. Agincourt/Crecy stakes and Plevna
abatis stay authored; no deployable stakes/abatis.

- Custom 1700s (defender side a, 10 pts): line infantry/militia
  earthwork (3 pts) or cheval de frise (2 pts), artillery
  gabionade (2 pts).
- Plevna 1877 (defender side b, 9 pts): Ottoman line earthwork,
  artillery gabionade. No cheval in 1877.
- One work per unit, remove refunds. Length stretches with the
  regiment frontage (earthwork/cheval 10-52m, gabionade covers
  battery frontage 16-44m) and re-stretches on move/rotate/
  formation/width change during deployment.
- Cover model (Ian's rule): earthwork 72% and gabionade 78% vs
  direct fire (musket/rifle/flat crossbow, arc < 0.6) from the
  front while tucked behind the crest; exactly 0 vs arcing fire
  (bow/javelin), exactly 0 in melee, 0 from flank/rear or after
  leaving the work. Cheval 18% vs shot. Applied after
  exposureRead so arcing works-scaling cannot leak arrow cover.
- Cavalry: earthwork charge x0.82 +3% impact losses (checked, not
  stopped), gabionade x0.90 +1%, cheval x0.25 +12%.
- Crossing: earthwork foot x0.55 / horse x0.35 / guns x0.25
  (gabion and cheval similar). Morale works bonus for earthwork/
  gabion like trench/redoubt.
- Destructible by artillery: earthwork 1400hp, gabion 520,
  cheval 260. Rapier colliders (2.0/2.2/1.6m crest band) stop
  round shot and canister; destruction slumps earth/gabions to
  rubble, removes the collider, toasts, and cover stops.
  `buildPhysics` now iterates live `G.features` and keeps the
  body handle on `FeatureRT.physBody`.

## Visual contract for the earthworks lane

New feature kinds `earthwork | gabion | cheval` (data/types.ts):
`w` = length across frontage, `d` = depth, `facing` = compass
radians toward the enemy, `rot = -facing` (local +x = owner's
right, local -z = front), `side` = owner, `tag =
deploy:<side>:<unitId>:<kind>`. Numbers in deployment-core.ts.
Current visuals are simple placeholders reusing the trench/redoubt
parapet ribbon, gabion cylinders with embrasure gaps, and a
spiked-beam cheval - flagged for the visual lane to replace.

## Named gaps / stretch

- Pathfinding cost grid and terrain bake do not know placed works
  (deployment happens after the bake): routes may cross works and
  pay the crossing slowdown in movement, but the pather will not
  route around a cheval line. Bake-in at Start Battle is the fix.
- Balance unproven: custom defender can put 2 earthworks +
  gabionade + cheval on the line; Plevna Ottomans dig on top of
  authored redoubts. Needs player/observer follow-up before any
  tuning - observer table deliberately unchanged this lane.
- No deployable stakes/abatis (authored already), no works for
  grenadiers/light infantry/cavalry/general, no mid-battle digging.
- Formation-drag preview label in deployment does not re-validate
  against the zone live; release validates and explains.

## Finish-pass fixes + evidence (Dec 24, 2026)

- Tap/click-select in deployment no longer self-cancels: the press
  selects for the drag, release only deselects when the press began
  on the sole selected unit (wasSoleSelected). QA canvas click
  select + click-again deselect PASS.
- Destroyed earthwork/gabionade slumps to a visible rubble bank
  (generic hide branch no longer hides it); artillery damage on
  placed works tests the oriented rect, not the axis-aligned box.
- Deployment panel refreshes every frame (sig-gated), not on the
  frameDt-capped HUD timer, so dig buttons appear promptly on slow
  devices. Mobile panel bottom raised to clear unit cards
  (start button bottom 714 vs cards top 727 at 390x844).
- AI fallback digs: a validity-rejected planned work (Plevna seed
  11 centre-battery gabionade overlapping the earthwork ahead)
  spends leftover points on the next eligible units; second
  battery dug the gabionade, spent 8/9.
- QA: scripts/qa-deployment-earthworks.mjs ALL PASS (custom dig/
  place/rotate/start + 20s sim, Plevna AI works, mobile panel +
  tap dig + start, observer skips). Screenshots in
  ~/workspace/empire-qa-artifacts/deployment-earthworks/
  (deployment-custom-desktop/battle/mobile, deployment-plevna-
  desktop). QA evaluates are batched per section because each
  round trip queues behind swiftshader frames under VM load.
- tests/deployment-earthworks.test.mjs: 12 tests.
- gate:fast PASS 324/324 (tsc, imports, ownership, full suite).
