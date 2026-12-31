// T2 morale behavior as merged with lane 2d (threat-contact): the
// tiered threatContactRead owns flank/rear/cavNear (routing enemies
// threaten nobody, cavNear full 72m - see threat-contact.test.mjs);
// T2's winningMelee/recentKills exchange gate is kept. T2's original
// proximity-only threatRead was dropped at merge (superseded).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { winningMeleeRead, recentKillsStep } from '../src/ballistics.ts';

test('winningMelee follows recent kills vs casualties, not morale', () => {
  const w = (engaged, recentKills, recentCasualties) =>
    winningMeleeRead({ engaged, recentKills, recentCasualties });
  assert.equal(w(true, 9, 1), true);
  assert.equal(w(true, 4, 1), true);
  assert.equal(w(true, 3, 1), false);
  assert.equal(w(true, 1, 9), false);
  assert.equal(w(true, 0, 0), false);
  assert.equal(w(false, 20, 0), false);
});

test('recentKills decays on the same clock as recentCas (1.1/s)', () => {
  assert.equal(recentKillsStep(0, 5, 0), 5);
  assert.ok(Math.abs(recentKillsStep(5, 0, 1) - 3.9) < 1e-9);
  assert.equal(recentKillsStep(1, 0, 10), 0);
  assert.equal(recentKillsStep(2, -3, 0), 2);
});
// Wiring (threat read, winningMelee, recentKills fed into morale)
// is behavior-tested in tests/morale-routing-behavior.test.mjs
// (#43 step 5).
