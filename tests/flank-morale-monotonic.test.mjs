// Issue #72/#103 review: adding a flank or rear threat (or charge
// disorder) must never RAISE a regiment's morale target, at any
// level of sudden losses. The sudden-casualty cap that softens one
// flank hit must not outweigh the threat itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moraleTarget } from '../src/ballistics.ts';

const base = {
  base: 80, lossFraction: 0, recentCasualties: 0, men: 54,
  flankThreat: false, rearThreat: false, nearbyRouting: 0,
  generalNear: false, generalDead: false, fatigue: 0,
  winningMelee: false, inSquareVsCav: false,
};

test('flank/rear threat or disorder never raises morale target', () => {
  for (const recentCasualties of [0, 2, 4, 6, 8, 10, 14, 20, 30]) {
    for (const lossShock of [0, 5, 10, 14, 18, 25, 40]) {
      for (const lossFraction of [0, 0.1, 0.25, 0.4]) {
        const o = { ...base, recentCasualties, lossShock, lossFraction };
        const plain = moraleTarget(o);
        const variants = {
          'slight flank': { flankPenalty: 5 },
          'full flank': { flankThreat: true },
          'slight rear': { rearPenalty: 8 },
          'full rear': { rearThreat: true },
          'flank+rear': { flankThreat: true, rearThreat: true },
          'disorder 10': { disorderPenalty: 10 },
          'disorder 40': { disorderPenalty: 40 },
          'flank+disorder': { flankThreat: true, disorderPenalty: 20 },
        };
        for (const [name, v] of Object.entries(variants)) {
          const got = moraleTarget({ ...o, ...v });
          assert.ok(got <= plain + 1e-9,
            `${name} raised morale ${plain.toFixed(1)} -> ${got.toFixed(1)} ` +
            `(recent ${recentCasualties}, shock ${lossShock}, lossFrac ${lossFraction})`);
        }
        // Worse threat never helps either: full <= slight <= none.
        assert.ok(moraleTarget({ ...o, flankThreat: true })
          <= moraleTarget({ ...o, flankPenalty: 5 }) + 1e-9,
          `full flank above slight flank (recent ${recentCasualties}, shock ${lossShock})`);
        assert.ok(moraleTarget({ ...o, rearThreat: true })
          <= moraleTarget({ ...o, rearPenalty: 8 }) + 1e-9,
          `full rear above slight rear (recent ${recentCasualties}, shock ${lossShock})`);
      }
    }
  }
});
