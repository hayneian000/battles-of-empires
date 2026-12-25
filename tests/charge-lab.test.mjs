// Synced reactive combat model (Ian Dec 23 2026): one strike, multiple
// reactions, matched animation only for major kills.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { strikeCycle, strikeReaction, matchedKillAnimation, chargeGait, chargeTurnCap, sweptChargeEntry, momentumSpend, chargeKnockdowns, moraleRippleShock, chargeRefusal, chargeBonusFade, chargeImpact } from '../src/ballistics.ts';

test('first contact strikes immediately, no idle beat', () => {
  const c = strikeCycle({ pairSeed: 7, time: 10, contactAt: 10 });
  assert.ok(c.striking, `phase ${c.phase} should be in strike window at contact`);
  assert.equal(c.cycle, 0);
});

test('one strike, multiple reactions across cycles', () => {
  const seen = new Set();
  for (let i = 0; i < 200; i++)
    seen.add(strikeReaction({ seed: i * 1.37, shield: true }));
  assert.ok(seen.has('block') && seen.has('flinch') && seen.has('stagger'));
  assert.ok(!seen.has('death'), 'animation never decides death');
});

test('shield and brace block more; charge knocks down instead', () => {
  const rate = (opts, want) => {
    let n = 0; for (let i = 0; i < 500; i++)
      if (strikeReaction({ seed: i * 2.11, ...opts }) === want) n++;
    return n / 500;
  };
  assert.ok(rate({ shield: true, braced: true }, 'block') > rate({}, 'block') + 0.25);
  assert.ok(rate({ attackerCharging: true }, 'knockdown') > 0.3);
  assert.ok(rate({ attackerCharging: true }, 'block') < 0.15);
  assert.equal(strikeReaction({ seed: 1, lethal: true }), 'death');
});

test('reaction lands on the strike, then plays out', () => {
  const at = (t) => strikeCycle({ pairSeed: 3, time: t, contactAt: 0 });
  assert.ok(at(0).reactionPhase < 0.1);
  assert.ok(at(0.5).reactionPhase > at(0).reactionPhase);
});

test('matched animation only for major kills', () => {
  assert.ok(matchedKillAnimation({ victimGeneral: true }));
  assert.ok(matchedKillAnimation({ chargeImpact: true, casualtyJump: 9 }));
  assert.ok(!matchedKillAnimation({ chargeImpact: true, casualtyJump: 2 }));
  assert.ok(!matchedKillAnimation({}));
});


// Ian charge spec Dec 23 2026: 60 cav vs 120 foot goals.
const spec60 = (extra) => chargeImpact({ cavMen: 60, speed: 9.18,
  defenderMen: 120, square: false, flank: false, volleyAtPointBlank: false,
  defenderQuality: 0.882, defenderRanks: 4, burstFactor: 1, ...extra });
test('60v120 rear >> flank >> front; front costly not decisive', () => {
  const front = spec60({}), flank = spec60({ flank: true }),
        rear = spec60({ flank: true, rear: true });
  assert.ok(rear.casualties > flank.casualties * 1.2);
  assert.ok(flank.casualties > front.casualties * 1.4);
  assert.ok(rear.moraleShock > 38, `rear shock ${rear.moraleShock} routs steady in ~10s with grind`);
  assert.ok(front.moraleShock < 30, 'steady front holds through impact');
  assert.ok(front.casualties / 120 > 0.07, 'front still costly');
});
test('60v120 square: cavalry pays, square barely bleeds', () => {
  const sq = spec60({ square: true });
  assert.ok(sq.casualties / 120 < 0.03);
  assert.ok(sq.cavCasualties / 60 > 0.12);
});
test('gaits, turn cap, cohesion inputs', () => {
  assert.equal(chargeGait(1, 80, false), 'walk');
  assert.equal(chargeGait(5, 80, false), 'canter'); // def.speed approach (lane N)
  assert.equal(chargeGait(10.6, 80, false), 'gallop');
  assert.equal(chargeGait(10.6, 30, false), 'charge');
  assert.equal(chargeGait(2, 10, true), 'charge'); // 15m lock
  assert.ok(chargeTurnCap(10.6, true) < chargeTurnCap(3, true) / 2);
});
test('swept collision cannot tunnel a thin line', () => {
  const t = sweptChargeEntry(0, 20, 0, -20, 0, 0, Math.PI, 20, 2);
  assert.ok(t > 0.4 && t < 0.6, `entry ${t}`);
  assert.equal(sweptChargeEntry(60, 20, 60, -20, 0, 0, Math.PI, 20, 2), -1);
});
test('momentum spend: deep/square stop penetration', () => {
  const thin = momentumSpend({ momentum: 900, defenderRanks: 2, squareLike: false, casualties: 14, knockdowns: 12 });
  const deep = momentumSpend({ momentum: 900, defenderRanks: 6, squareLike: false, casualties: 8, knockdowns: 6 });
  const sq = momentumSpend({ momentum: 900, defenderRanks: 4, squareLike: true, casualties: 2, knockdowns: 0 });
  assert.ok(thin.penetrationRanks > deep.penetrationRanks);
  assert.equal(sq.penetrationRanks, 0);
});
test('knockdowns, ripple, refusal, bonus fade', () => {
  assert.ok(chargeKnockdowns({ casualties: 20, defenderMen: 120, squareLike: false, rear: true })
    > chargeKnockdowns({ casualties: 20, defenderMen: 120, squareLike: true }));
  assert.ok(moraleRippleShock({ shock: 40, distance: 20, defenderRouted: true })
    > moraleRippleShock({ shock: 40, distance: 80, defenderRouted: false }));
  assert.equal(moraleRippleShock({ shock: 40, distance: 120, defenderRouted: true }), 0);
  let refusals = 0;
  for (let i = 0; i < 100; i++)
    if (chargeRefusal({ squareLike: true, defenderMorale: 80, cavQuality: 1, seed: i })) refusals++;
  assert.ok(refusals > 25 && refusals < 85, `square refusals ${refusals}/100`);
  assert.equal(chargeRefusal({ squareLike: true, defenderMorale: 30, cavQuality: 1, seed: 3 }), false);
  assert.ok(chargeBonusFade({ secondsSinceContact: 20, distanceClear: 40, reformed: true })
    > chargeBonusFade({ secondsSinceContact: 20, distanceClear: 5, reformed: false }));
});
