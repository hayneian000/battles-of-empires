## agent/troop-density - troops per unit 1x / 1.5x / 2x, deep formations

Ian: more troops per unit if performance permits. A player setting
(Standard 1x / Large 1.5x / Huge 2x) multiplies every unit's men at
battle creation, both armies alike, army ratios preserved. Formations
get DEEPER, not wider and not denser. Default stays Standard (1x) in
this branch pending Ian's iPhone 17 gate; Large/Huge are explicit
opt-in and the default flip is one line in core.ts. Not published,
not merged.

### Footprint decision: deep

- Wide (files x scale): frontage doubles. Authored deployments space
  units 18-24m apart with 16-31m widths already; measured Agincourt
  2x spawn overlap 4.07/100 men (wide) and 3.21 (sqrt) vs 0.00 deep.
  Friendly avoidance minD (from unitWidth) churns, flank/wrap caps
  (14m wrap target, 26m edge-contact cap) stop meaning what balance
  tuned. Wide step cost measured lower (shallower contact) but the
  deployment/balance breakage rejects it.
- Denser (same footprint, spacing /sqrt): foot spacing 0.58m inside
  the 0.68m body diameter - constant solver pressure, interpenetration,
  missile target density up (geometric shot resolution), separation
  neighbours up. Rejected on mechanism, not benched.
- Deep (ranks x scale, files ~unchanged): frontage exact as authored;
  deployment spacing, friendly minD, contact edge, charge lane width,
  missile target width unchanged. Depth extends rearward from the
  front rank. Square/schiltron split sqrt (side x sqrt, spacing
  /sqrt: 0.60m at 2x); column (6 files), wedge (sqrt ranks) and
  artillery crews (3-wide grid per gun) already scale that way.
  Grunwald spawn overlap 9.86/100 at 1x -> 10.49 at 2x deep (authored
  cavalry lines already overlap; deep adds ~nothing). Slot-geometry
  tests pin frontage preservation across formations + width-drag.
- Artillery crews and generals' retinues scale fully. Guns are fixed,
  but an unscaled crew dies fractionally scale-times faster under
  scaled missile fire and the battery silences early; an unscaled
  retinue shrinks against every cavalry unit around it.
- Combat ranks (ballistics formationRanks, not this lane's file)
  deliberately stay at base depth: the multiplier is a representation
  scale, not a depth order, so charge-depth/push factors do not
  silently rebalance foot vs cavalry. A player width-drag still
  deepens for real. CONTRACT FLAG: if depth should count in combat,
  formationRanks needs the density snapshot - chargeDepthFactor
  3r 0.77 -> 6r 0.35 would roughly halve cavalry impact vs foot at 2x.
- Known fractional-rate shifts at scale: melee contact men (front
  1-2 ranks) do not scale, so melee casualty fraction rate falls;
  missile (shooters scale, ammo per-volley) and charge (momentum/
  defender both scale) fraction rates preserved; artillery kills are
  per-gun absolute, so cannon fraction rate falls; ladder climbing is
  1 man/1.4s per unit (movement.ts), so a 2x unit takes 2x to get up
  a wall - CONTRACT FLAG, siege/Sarmizegetusa only.

### Setting semantics

- Pause sheet button + briefing seg + custom-setup seg (injected from
  menu.ts; index.html untouched). Labels state deeper-not-wider, both
  armies, applies next battle. Custom builder shows scaled men.
- Read once in createUnits and snapshotted (units.activeMenScale);
  toggling mid-battle cannot reshape units on the field. Persisted
  localStorage boe-men-scale; ?men=1|1.5|2 overrides for QA/bench.
  ?menfp=wide|sqrt / debug.setMenFootprint exist only so the bench
  measures rejected footprints in the same build; shipped is deep.
- Custom battle size Large (spawn scale 1.5) stacks with density by
  design - the explicit biggest-battle choice (3270 men at Huge).
- CONTRACT CHANGE: core.ts G.menScale field (integrator merges first).
  debug.ts additive benchRender/setMenScale/setMenFootprint probes.
  tests/move-anim-harness.mjs updated to extract the density pure
  block (stubs 1x deep; movement suites keep authored geometry).

### Perf (scripts/qa-troop-density.mjs TD_MODE=perf)

Seeded observer battles, render frozen, 60-120 sim-s in 10s blocks,
2 reps for agincourt/plevna/test deep (rep order rotated). Headline
is CDP TaskDuration per sim step (1/20s). VM caveat, stated plainly:
the shared VM ran load 0.3-128 from parallel lanes across the session
(two VM restarts); absolutes include descheduling waits and are
inflated, single-rep ratios are noisy. Portable signal: rep ratios,
phase shares, overlap, tris/calls. SwiftShader GL is not iPhone.

cpu/step ms, reps listed; ratio vs 1x from the quieter rep1 where
available (agincourt/plevna), else rep0:

| battle | 1x men0 / cpu | 1.5x men0 / cpu | 2x men0 / cpu | ratio 1.5 / 2 | sep share 1->2 | ovl0/100 1->2 |
|---|---|---|---|---|---|---|
| agincourt | 1405 / 99.8, 51.3 | 2094 / 111.6, 62.6 | 2801 / 157.7, 85.1 | 1.22 / 1.66 | 45%->62% | 0 -> 0 |
| plevna | 1300 / 584*, 98.3 | 1943 / 188, 100.8 | 2592 / 177, 114.9 | 1.03 / 1.17 | 15%->34% | 0.62 -> 1.08 |
| test | 1090 / 83.5, 34.4 | 1635 / 73.9, 77.7 | 2180 / 104.5, 80.7 | ~0.9 / 1.25 | 33%->51% | 0 -> 0 |
| grunwald | 1481 / 126.0 | - | 2966 / 169.3 | - / 1.34 | 49%->65% | 9.86 -> 10.49 |
| custom-large | - | - | 3270 / 193.4 | - | 52% | 0 |
| agincourt 2x wide/sqrt | - | - | 2801 / 116.0, 129.1 | 1.16 / 1.29 vs 1x | 58% / 61% | 4.07 / 3.21 |

*plevna 1x rep0 ran at load 39; rep1 is the baseline.
Wall block med/p95 track cpu/step (e.g. agincourt 2x 183/225ms
rep0, 91/91 rep1). Separation is the largest phase everywhere and
its share grows with men; movement second (26-43%); fire/melee/
aiMorale/physics small. renderMen steady-state instance update:
~1-10ms typical after warm-up, spikes to 40-51ms at first contact
(role-mesh/pose-geometry creation, pre-existing, grows with men).
Draw calls ~441-453 regardless of scale (instancing per unit/phase
group); tris scale with men: Agincourt 7.7-7.9M at 1x -> 14.9M at
2x. Frame proxy: rAF produced 0 frames/10s under SwiftShader at
1440x900 high (GL queue backlog, 55.8ms/render at 1x) - frame ms on
this VM say nothing about a phone; mobile/throttle frame rows were
cut for the same reason. Device frame feel is Ian's gate.

Read: 1.5x men costs roughly +0-22% sim step, 2x roughly +17-66%
(battle-dependent; Agincourt/Grunwald melee+cavalry worst, Plevna
missile/trench cheapest). Nothing breaks structurally at 2x: spawn
overlap unchanged deep, no solver blowup. Whether iPhone 17 holds
2x at speed 2 in Agincourt is exactly the device question.

### Observer balance (seed1 deep, cap 720s; baseline main seeds1-3)

1x rows reproduce main baselines exactly (Agincourt England 176s
544v599; Grunwald Teutonic 113s) - density code does not perturb
Standard battles.

| battle | 1x | 1.5x | 2x |
|---|---|---|---|
| agincourt | a 176s cas262 | a 143s cas269 | a 458s cas744 |
| grunwald | b 113s cas441 | a 51s cas391 | a 121s cas828 |
| plevna | a 774s (main) | a 178s cas1086 | a 428s cas1435 (seed2 a 196s) |
| test | b 392s cas535 | - | deadline 720s cas1336 |

Winner preserved at both scales in Agincourt and Plevna. Grunwald
flips to Poland-Lithuania at both scales (baseline Teutonic 2/3,
durations 113/69 vs 102 - a coin-flip battle; the larger army,
804v677, gains when melee fraction rates fall). Test at 2x hits the
720s deadline undecided (61% casualties). Durations are
non-monotonic and seed-sensitive; single-seed rows are direction,
not verdicts. Pattern matches mechanism: missile-heavy Plevna
decides faster (scaled volleys), melee/artillery test grinds longer.

### Gate

- gate:full green: build + tsc + imports + ownership + 326/326 tests
  (incl. tests/troop-density.test.mjs 14: pure helpers, extracted
  slot geometry, snapshot + label contracts).
- No agincourt data / ai.ts edits.

### Ian gate (device)

1. Toggle Troops per unit LARGE then HUGE (pause sheet or briefing),
   restart Agincourt + Plevna on iPhone 17, speed 1 and 2: frame
   feel, heat, readability of deeper blocks, mobile clutter.
2. Same on MacBook at HUGE + custom Large army size (3270 men worst
   case).
3. If Huge holds on phone, flip default (one line, core.ts menScale
   init): Large everywhere, or Huge desktop / Large phone. If it
   chugs, Standard stays default and Huge remains the opt-in.
   Balance note for the call: Grunwald flips at scale, test battle
   lengthens to deadline at 2x.

### Honest gaps

- Single observer seed per config (plevna 2x has seed2); no seed2/3
  majority check at scale, no wide/sqrt observer rows.
- Frame proxy on device: none (SwiftShader rAF null). Screenshots
  of deep vs wide deployments not taken.
- Perf absolutes load-inflated; ratios are ranges, not constants.
- Melee/artillery fractional lethality falls at scale; no combat
  retune in this lane.
- Resume/extend bench: TD_MODE=perf|observer|frame TD_RESUME=1
  TD_OUT=~/workspace/... node scripts/qa-troop-density.mjs
  (after npm run build; /tmp wipes on VM restart).
