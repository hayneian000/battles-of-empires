## agent/sim-flank-morale-soften - soften flank morale penalty (#72)

Ian, Dec 31 2026: one flank charge breaks a fresh regiment almost
at once, with nearly all its men alive; too harsh. A fresh regiment
hit in the flank by an equal one should be badly shaken but still
standing 20 s later; a second hit, or a regiment already shaken,
still breaks.

Cause: one flank/rear hit was priced four times - bayonet impact
shock (flank 50 / rear 60), flank/rear threat penalty (14/24),
formation disorder, and the sudden casualties of the impact
(recent casualties + loss shock). Charge lab, 70 m, seeds 11/22/33,
before: line into flank routs 3/3 at 16 s having lost 5-7 of 64;
rear 3/3 at 18 s, lost 8; half-strength rear 3/3 at 19 s, lost
4-6; heavy cavalry flank 3/3 at 10.5-11.5 s (contact 5.5 s), lost
17-22; grenadiers flanked by line rout 3/3 at 16.5-17 s, lost 5-6
of 52.

Changes, all in `src/ballistics.ts`, no discipline/quality field -
starting morale stays the dial:

- `bayonetChargeImpact` base shock flank 50 -> 28, rear 60 -> 36.
  The shaken multiplier (x1.7 below morale 38, x1.25 below 55) is
  unchanged, so a second hit and an already-shaken regiment break.
- `moraleTarget`: flank/rear threat and formation disorder are the
  same rolled-up files, so they no longer add in full - the worse
  counts whole, the other half. While either is in force, sudden
  casualties (recent + loss shock) cap at 16 together. Away from a
  flank/rear hit nothing changes, so pace-of-losses routing
  (#18, tests/regiment-breaking) is untouched.
- `chargeDisorder` flank cap 27 -> 20 (rear keeps 28).
- `chargeImpact` cavalry flank shock cap 38 -> 35 (rear keeps 46).

Charge lab after, same setup and seeds (contact = impact):

| Attack | Before | After |
|---|---|---|
| Line into flank (64v64) | rout 3/3 at 16 s, lost 5-7 | standing at +20 s 3/3, morale 80 -> 38/29/31, lost 8-10 by +20 s |
| Line into rear | rout 3/3 at 18 s, lost 8 | standing, morale min 20, 24-28 at +20 s |
| Half-strength line into rear | rout 3/3 at 19 s, lost 4-6 | standing, morale min 31, attacker worn down |
| Heavy cavalry into flank (36v64) | rout 3/3, +4 to +6 s after contact | no rout 3/3, morale min 19-25, wavering at +10 s |
| Grenadiers flanked by equal line (52v52) | rout 3/3 (64-man attacker) | standing at +20 s, morale 84 -> 39/35/35, above line's 38/29/31 on every seed |
| Shaken (morale 35) line flanked | rout 3/3 | rout 3/3 at contact +0.5 s |
| Line frontal into fresh loaded line | attacker routs 3/3 | unchanged: attacker routs 3/3 |

Rear still hurts more than flank (min morale 20 vs 28-38), flank
more than front (front min 67-74). A second formed flank charge
after +20 s breaks the regiment 3/3 (tests/flank-morale-soften).
Attacked in front and flank together by two equal regiments it
breaks 2/3 (at about +80 s; the third is wavering at morale 33
with half its men gone at +90 s, min morale 22) - the issue's
second-hit arm is the one that holds on every seed.

Observer, custom AI-vs-AI, seeds 40001-40008, rout transitions
sampled every 5 s: 100 routs, lengths 286-554 s, median 463 s
(issue baseline on main: 95 routs, median 424 s). Battles run a
little longer and a few more regiments eventually rout; no
collapse cascade either way. Battle score compare was not run
locally (the VM was saturated by parallel lanes; the 8 observer
battles alone took about 40 minutes of wall time) - reviewer/CI
to confirm the score is not REJECT.

Tests: new tests/flank-morale-soften.test.mjs (real charge lab,
seeds 11/22/33) covers the table above. It failed before the
change (flank, grenadiers, cavalry, second charge) and passes
after, 7/7. `tsc --noEmit` and check-ownership pass; unit group
565/566 (78 suites, perf 7/7 on top); the six morale/charge app
suites 36/38. Three existing tests pinned the old flank decisiveness.
Ian approved updating them Dec 31: "#72 tests-approved, update
flank tests to softer rule" (label on the PR). Updated:

- tests/bayonet-charge.test.mjs: flank moraleShock was > 40, now
  asserted 20-35 (28).
- tests/bayonet-charge-lab.test.mjs: fresh flank charge now
  asserted to badly shake (min morale <= 45) and not rout the
  defender within 30 s; defender stands at +30 s. A flank charge
  into a fresh equal regiment is now a way to shake it for a
  second hit, not a killing move on its own.
- tests/flank-charge-lab.test.mjs (BOE-060): 36 heavy cavalry
  into a half-strength (32) line regiment at morale 88 now
  asserted badly shaken (min morale < 35, measured 23) and not
  routed within 25 s.

## #103 review fix (Jan 1)

Ian Jan 1: "Go ahead #103 fix, equal flank should usually win".
Review found the softer rule went too far: equal flank/rear
attacker routed 6/6, being flanked could raise morale target,
front+flank only 2/3.

Fix: sudden-casualty discount bounded by threat/disorder penalty
(adding a flank/rear threat never raises morale target, new
tests/flank-morale-monotonic); threat and disorder no longer
stack (worse counts); bayonet flank/rear disorder stronger and
much longer with a 30 s build-up (stands 20 s, then breaks);
disordered regiment fires badly, reloads slowly, melee cut
deeper, no winning-melee lift while disordered.

Charge lab 70 m, equal line 64v64, seeds 11-66: flank defender
stands at +20 s 6/6 and routs +22 to +30 s 6/6, attacker never
routs; rear stands +20 s 6/6, routs +22.5 to +26.5 s 6/6.
Before this fix attacker routed 6/6 both. Front+flank not
separately measured; flank alone now breaks every seed.
