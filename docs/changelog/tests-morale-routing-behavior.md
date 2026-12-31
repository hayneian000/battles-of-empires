## agent/tests-morale-routing-behavior - morale/routing behavior tests (#43 step 5)

- Tests only, no game code change.
- Source-text wiring tests in `rout-flee`, `morale-threats`,
  `threat-contact` and `regiment-breaking` replaced by
  `tests/morale-routing-behavior.test.mjs`: rout entry drops
  posture, router flees own edge and escapes, rally gate
  (shattered never), pursuit, rear-threat morale cost, square vs
  cavalry, recentCasualties drain, sudden-casualty morale drop,
  winning-melee exchange. Each drives the real game and checks
  what the regiment does.
- Pure rule tests in those files unchanged.
- Review round: seven rules the old wiring tests guarded had lost
  their check; each now has a behavior test in the same file:
  rear melee contact costs far more morale than front contact,
  rout reason says "hit in the rear" only on rear contact, rout
  entry clears the ammunition mode, the general rides only to
  rallyable routers, a routing square counts as loose, routing
  men reach full disorder in movement, and an Agincourt horn
  that routs off is shattered.
