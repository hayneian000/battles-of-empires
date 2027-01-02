// Issue #17 pure pricing: flank/rear/shaken shock >> steady front.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bayonetChargeImpact } from '../src/ballistics.ts';

const base = { attackerMen: 64, defenderMen: 64, flank: false,
  rear: false, defenderMorale: 80, square: false, braced: false };

test('steady front shock is small, flank/rear shake hard (#72 softer)', () => {
  assert.ok(bayonetChargeImpact(base).moraleShock < 10);
  const flank = bayonetChargeImpact({ ...base, flank: true }).moraleShock;
  assert.ok(flank > 20 && flank < 35, `flank shock ${flank}`);
  // #103: rear shock itself is now lower than flank; rear hurts
  // more through threat + disorder pricing, measured in the lab
  // (tests/flank-morale-soften rear morale at +20 s below flank).
  assert.ok(bayonetChargeImpact({ ...base, rear: true }).moraleShock > 20);
});

test('shaken half-size defender breaks frontally, square does not', () => {
  const shaken = bayonetChargeImpact({ ...base, defenderMen: 32,
    defenderMorale: 25 });
  assert.ok(shaken.moraleShock > 12);
  assert.ok(bayonetChargeImpact({ ...base, square: true }).moraleShock < 3);
  assert.ok(bayonetChargeImpact({ ...base, braced: true }).moraleShock < 3);
});

test('point-blank lunge is weak, loose order shrugs shock', () => {
  const full = bayonetChargeImpact({ ...base, flank: true });
  const lunge = bayonetChargeImpact({ ...base, flank: true, runUpScale: 0.3 });
  assert.ok(lunge.moraleShock < full.moraleShock * 0.4);
  assert.ok(bayonetChargeImpact({ ...base, flank: true, loose: true })
    .moraleShock < full.moraleShock * 0.6);
});
