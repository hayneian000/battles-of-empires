## agent/sim-smoke-wind-seed - BOE-142: smoke wind seeded from the battle seed

- `SmokeBank` wind was picked from a module-level construction serial, so
  the same seed drifted differently after other battles in one session.
  `densityAt()` feeds musket accuracy, so same-seed rematches could differ.
- Wind is now `smokeWindForSeed(seed)`, a pure function of the battle seed;
  `startBattle` passes `seedValue`. Same tuned band (0.55-0.85 u/s, +-50deg
  swing around the prevailing direction).
- New `tests/smoke-wind-seed.test.mjs`: same seed after intervening battles
  gives identical wind and identical `densityAt`; 40 seeds stay in band
  and vary.
