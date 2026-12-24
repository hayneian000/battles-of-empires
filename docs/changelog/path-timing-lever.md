## agent/path-timing-lever - AI hold-until-routed

The perf lane's time-sliced A* (3000 expansions/sim tick, units
marching a provisional straight leg while their search resolved)
inverted the assault-side historical battles (observer recheck
2026-12-23: Plevna Romanian 2/6, Hastings Norman 2/6 at n=6;
Vaslui/Grunwald 3/6 coin flips; defender-historical battles
improved). Diagnosis there: provisional-leg marching desyncs
assault waves - early-resolving units march the routed line,
queued units march straight at the destination through bad
ground - and stationary defenders pay nothing. Budget 4000 fixed
Hastings' majority, not Plevna's, so budget alone was not the
lever. No balance data touched in this lane.

### Lever shipped: AI hold-until-routed (candidate A)

AI-controlled units (both sides in AI-vs-AI, the enemy side
against a human) now HOLD POSITION while their routed path is
queued, then march the routed line from the order point when it
lands - the pre-queue synchronous behaviour, minus queue delay.
Player orders are unchanged: immediate provisional leg, feel
first. Bounds and guards (src/pathfind.ts `shouldHoldForPath`,
src/orders.ts wiring):

- Bounded: max `AI_PATH_HOLD_MAX_S` = 2.5 sim-seconds per pending
  chain, then release to the provisional leg (queue starvation
  can never freeze a unit). The deadline is anchored at the
  chain's first hold; re-issued orders with a shifting
  destination restart the search but inherit the deadline, so
  they cannot extend the hold.
- Engaged units never hold (melee movement owns them); a unit
  that becomes engaged while holding releases.
- Blockage repaths hold the same way (the unit was jammed
  anyway); attack/halt/routing cancel the hold with the job.
- Determinism: hold/release is a pure function of sim-time and
  sim state; budget, queue selection and path results unchanged.
  Pause invariance unchanged (battleTime frozen while paused).
- Frame cost: zero added expansions - same 3000/tick pool
  (~3.3-5.1ms VM CPU/tick as measured by the perf lane). The
  cost is sim-time tempo: an AI unit may start its march up to
  2.5 sim-seconds after the order instead of marching the wrong
  line immediately.

### Lever tried and reverted: queue fairness + assault priority (C)

Capping the immediate slice when the queue is non-empty
(2000-expansion pump reserve so new orders cannot starve queued
wave leaders) plus AI assault/maneuver plans at queue priority 1
was implemented and observer-run, then reverted on evidence:
Plevna Romanian 3/6 (hold-only 6/6), Hastings Norman 0/6 all
timer (hold-only 3/6). Delaying resolution lengthens holds and
the assault tempo loss outweighs the fairness gain. Wave
synchronization (B) and provisional-leg smoothing (D) were not
needed for Plevna/Vaslui and remain the next hypothesis for
Hastings (below).

### Observer before/after (OBS_SHOTS=0, OBS_CAP=900, dt=1/20)

Baseline reproduced on main 28270c6 first, exact recheck rows
(Plevna 2/6, Hastings 2/6). Artifacts:
`~/workspace/empire-qa-artifacts/pathlever/{baseline,hold25,holdfair}-*.json`.

| Battle (historical) | Before | Hold-until-routed | Shape after |
|---|---|---|---|
| Plevna (Romania) seeds 1-6 | 2/6, three 840s deadline losses | **6/6** | decisive 144-235s, stall <=10s, stuck 0 |
| Hastings (Normandy) seeds 1-6 | 2/6, Saxon 600s timer x4 | **3/6** | Norman wins decisive 166/168/424s; losses still 600s timer |
| Vaslui (Moldavia) seeds 1-3 | 1/3 (3/6 at n=6) | **3/3** | 155/474/156s, stuck 0 |
| Grunwald (Poland-Lithuania) seeds 1-3 | 1/3 (3/6 at n=6) | 1/3 | unchanged coin flip; both armies shatter fast |
| Agincourt (England) seeds 1-3 | 2/3 | 2/3 | held; s3 France 607s, circling 12 |
| Crecy (England, control) seeds 1-3 | 3/3 | 3/3 | held; s2 long (595s, stall 100s) |
| Bannockburn (Scotland, control) seeds 1-3 | 3/3 | 2/3 | majority held; s3 flipped to England 89s |

Zero NaN/console errors in all runs. Determinism: Plevna seed 1
re-run in a separate invocation identical in every sim field
(winner a, 161s, 396v147; only wall-clock perf marks differ).
Unit tests (tests/path-timing-lever.test.mjs): hold decision
(AI holds, player/engaged never, deadline release), 24-unit
order burst through the real queue at shipped budget (no unit
marches provisional before resolution/deadline, per-tick spend
within the shipped ~budget semantics), identical
resolution/release ticks across runs and under wall-clock
jitter. Existing perf-path-queue tests unchanged and green
(chunk invariance intact).

### Honest gaps

- Hastings is a 3/6 coin flip, not a restored majority. The
  Norman wins are now decisive and fast when the wave lands
  together; the losses are still survive-timer stalls. Next
  hypothesis if Ian/coordinator wants it: wave synchronization
  (side-level release barrier for units ordered in the same AI
  think cycle), which attacks the remaining release stagger
  directly - or accept Hastings at coin-flip, since balance2
  only ever measured it 2/3 at n=3.
- Grunwald unchanged 1/3 on seeds 1-3 (3/6 overall): its
  advance is mostly direct attack orders, few routed moves for
  the hold to protect. Larger n before touching it.
- Bannockburn s3 flipped (2/3, majority held) and Crecy s2
  stretched to 595s: hold timing reshuffles chaos everywhere,
  as any path-timing change does. A full 12-battle table re-run
  is owed before merge claims beyond the seven battles above.
- AI units visibly pause up to ~2.5 sim-seconds after an order
  when the queue is contended (vs marching the provisional line
  before). In AI-vs-AI and for the enemy AI this reads as
  forming up; player units never pause. Device frame cost
  unchanged by construction (same expansion budget) but still
  unmeasured on Ian's iPhone 17 / MacBook, as before.
