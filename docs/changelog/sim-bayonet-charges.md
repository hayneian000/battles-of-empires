## agent/sim-bayonet-charges - bayonet charges work (#17)

- Foot had no charge impact at all (cavalry only), and a shaken
  regiment regained morale while bayonets closed (25 -> 57 in lab).
- New pure `bayonetChargeImpact` (ballistics): shock priced by
  angle (front 6 / flank 50 / rear 60), relative men, defender
  morale state (shaken x1.7), square/braced faces ~2, loose order
  half, run-up scale so a point-blank lunge stays weak. Modest
  casualties; formation disorder reused, harder/longer for foot
  flank/rear (body stays in the rolled-up files). Disorder also
  cuts melee power while it lasts.
- Morale: shaken regiment (morale <38) does not regain morale
  while a formed enemy charges it inside 70 m.
- Lab (seeds 11/22/33, 64 lineInfRed from 70 m): shaken 32-man
  morale-25 defender routs 3/3 by ~22 s, max pre-contact morale
  25-26; fresh flank defender routs 3/3 at decision point ~16 s;
  fresh loaded front still fails 3/3 (attacker routs, 19-34 men
  left vs 52-55). Before: shaken morale regained to 57, flank
  attacker 21 vs 57 men at contact+30 and routed.
- Tests: `tests/bayonet-charge-lab.test.mjs` (3, app),
  `tests/bayonet-charge.test.mjs` (3, unit). AI using bayonet
  charges is the follow-up, out of scope per #17.
- Review fix (PR #54): disorder melee cut was inverted - it read
  the opponent's disorder, so a charged defender's attacker hit
  softer. Now reads the regiment whose power it is. Charge toast
  says "bayonet charge" only for musket/rifle foot; Falxmen,
  Longbowmen etc. announce a plain "charge". Regression:
  `tests/bayonet-charge-disorder.test.mjs` (2, app) - flank charge,
  morale held >= 75, early (disordered) vs late (redressed) damage
  double ratio seeds 11/22/33: 1.75 before the fix, 0.77 after.
