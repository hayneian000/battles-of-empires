# Lane O - AI commit / order feedback / rout explanations (branch agent/ai-order-feedback)

Base main 28270c6. No publish; coordinator integrates.

## Audit
- AI layers: strategic commit already latched by time (anti-stall
  levels, objective deadline); tactical plans authored/one-way
  (siege reserve -> flank). Unit layer re-decided every ~1s tick and
  flip-flopped: reserve set `committed=true` but its branch ignored
  the flag (un-committed when engagement ended / ratio crossed back
  over .82), counterattack had no latch, flank cavalry re-picked
  targets by raw score (near-equal targets swapped), square/testudo
  formed/unformed on one distance boundary (7s/5s forming each flip).
  Screen/skirmish range band and scored-point cache already damped.
- Order ack/preview: formation drag label already had width/ranks/
  facing/BLOCKED/route tooltip; tap-move acked marker+drum only (no
  distance, path cost, blocked reason), attack acked target name
  only, preview BLOCKED named no cause.
- Rout/rally: toast/journal named no cause; panel rally countdown
  promised a rally even when enemy proximity/low morale blocked it;
  moraleRead factor for routers was generic melee vocabulary.

## What changed
- src/ai.ts pure commit core + wiring: reserve/counterattack commit
  latch (enter thresholds unchanged), flank target stickiness
  (35-point margin), square (88/118m) and testudo (175/205m)
  formation hysteresis bands.
- src/orders.ts pure ack core: moveAckText (distance, slow/rough
  cost, route reason, facing, blocked+nearest reachable, routing
  provisional), attackAckText (charging/firing/advancing + range),
  blockedReasonAt (wall/gate/deep water/off field/...).
- src/input.ts: move ack on info bar (wraps, auto-hides, no toast
  stack), richer attack toast, wall-manning ack, preview label
  `BLOCKED: <cause>`.
- src/ballistics.ts: routReasons (top-2 adverse factors ranked by
  the same weights moraleTarget applies) + rallyRead (mirrors the
  42s/morale/enemy/general gate, blockers named).
- src/morale.ts: reason computed once at rout/rally transition,
  stored per unit (WeakMap, no core contract change), toasted:
  `X is routing - hit in the rear, heavy losses!`,
  `X rallies around the general!`.
- src/hud.ts: observer journal rout/rally entries carry the named
  reason; routing card/panel factor is the stored reason; expanded
  panel shows rally blocker + current order (distance to go, route
  reason, facing / attack target).
- tests/ai-order-feedback.test.mjs (10 tests) +
  scripts/qa-ai-order-feedback.mjs (mobile ack screenshot, observer
  rout-journal check; ephemeral port for parallel lanes).

## Verification (Dec 23-24, 2026)
- tests/ai-order-feedback.test.mjs: 10/10.
- gate:fast full suite run twice, 321/322 each, different sole
  failure, both resolved: run 1 perf bake ceiling (1011ms vs 900ms)
  under parallel-lane load (load avg >20 on 1.5 shared CPUs; same
  test isolated passes, bake 591ms; lane touches no terrain/
  pathfind code); run 2 a hud.ts import-merge broke hud-morale's
  static import regex - reverted, hud-morale + lane tests 17/17,
  tsc/imports/ownership clean. Every test passes across the runs.
- npm run build: clean.
- scripts/qa-ai-order-feedback.mjs exit 0, zero page errors:
  mobile landscape ack `Moldavian Infantry: moving 103m.` visible,
  overflow 0 (docs/qa/screenshots/lane-o-order-ack-mobile.png,
  gitignored); observer Agincourt seed 1 rout journal + toasts carry
  named reasons (`Mounted Horn (Richemont, west) breaks and routs -
  heavy losses, hit in the rear.`, `French Men-at-Arms (1415) is
  routing - hit in the rear, exhausted!`;
  lane-o-rout-journal.png). QA script hardened for shared-VM
  contention: stage logs, capture timeout race, pin+freezeRender in
  the ack evaluate (extra evaluate round-trips while the battle loop
  runs took minutes; ack auto-hides in 3.2s). Journal shot HUD looks
  faded - freeze-frame capture artifact, toast text legible.

## Honest gaps / risks
- Commit latch changes sim outcomes where a reserve/counterattack
  previously un-committed; observer balance (8/12 on main) not
  re-run in this lane - integrator should spot-check before publish.
- Reserve enter timing itself unchanged (any friend engaged still
  commits): deliberately not retuned without observer evidence.
- Order ack reads the lead unit's route for multi-unit orders.
