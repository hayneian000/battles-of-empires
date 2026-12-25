## agent/threat-contact - flank/rear threat tiers (lane 2d)

- Confirmed bug: proximity alone (any enemy <62m off the front
  face, idle/unengaged included) cost the full morale-target
  flank/rear penalty (-14/-24), and routReasons said 'flanked' /
  'hit in the rear' for enemies that had never touched the unit.
- New pure src/threat-contact.ts threatContactRead: full penalty
  only on actual contact on that face or a charge coming at that
  face; small penalty (flank 5 / rear 8) for a close (<34m)
  unengaged enemy; none further off - an idle enemy 40m behind a
  fresh unit costs nothing and cannot rout it. Routing/destroyed/
  escaped/hidden-unrevealed excluded; cavNear is the full 72m
  mounted radius (was nested inside the 62m check in morale.ts).
- ballistics moraleTarget/routReasons take tiered
  flankPenalty/rearPenalty + hit/charge flags; legacy booleans
  still mean full actual. 'hit in the rear' / 'flanked' only on
  contact; charge reads 'enemy charging the rear/flank', close
  presence 'enemy in the rear' / 'enemy on the flank'.
- morale.ts + hud flankedNow wire the same read (contact = both
  engaged and target-linked or point-blank; charge = attacking
  this unit at charge speed, mounted >3.1 / foot >2.2). HUD no
  longer reads Flanked for an idle enemy 40m+ off the flank/rear
  of a frontally-engaged unit.
- Tests: tests/threat-contact.test.mjs - idle-40m fresh no-rout,
  close-small, contact-full + hit wording, charge-full + charge
  wording, exclusions, 40-seed sweep (tier monotonicity, wording
  gates), legacy back-compat, wiring contracts.

Integrator merge note (T2 morale, agent/t2-morale): T2's
ballistics threatRead is the proximity subset of this read (same
62m/72m radii, angle gates, routing exclusion). Keep
threatContactRead as the morale.ts/hud.ts call for
flank/rear/cavNear; keep T2's winningMelee/recentKills wiring in
morale.ts and drop its threatRead call (or keep threatRead unused
only if another consumer appears). Expected textual conflicts:
morale.ts threat block + imports, hud.ts flankedNow, ballistics.ts
adjacent to moraleTarget.
