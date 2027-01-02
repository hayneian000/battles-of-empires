// BOE-060: a cavalry charge into the flank should break a steady
// regiment more believably, even with a general nearby. Lab before:
// flank 60 cav vs 120 foot, morale 88 (steady+general folded in),
// defLoss 21.9% at +2s, morale 45 at +15s, routs 0/3 - the shock is
// transient and morale recovers once cavalry bursts through, because
// nothing models the rolled-up formation. Front held (morale 63),
// square cavalry lost 61%. Fix model: flank/rear impact disorders the
// formation for a redress window; morale target drops while disordered,
// scaled by impact casualties. No magic rout flag.
//
// Ian's verdicts (Dec 30): first version too strong for disciplined
// infantry; no quality/discipline field - different units should
// start with more or less morale, and the line/light gap should be a
// little wider than 2 points. So the penalty is uniform and morale
// level decides: line infantry starts at 80, light at 70, militia
// (fyrd) 60, grenadiers 84, housecarls 88. Lab (general folded in,
// seeds 11/22/33/44): 60 heavy cav vs 120 foot flank - light routs
// 4/4, line 3/4 at ~7s after contact, grenadiers 1/4; rear line 4/4.
// Normal sizes (36 cav vs lineInfBlue): flank vs 64 holds 0/4
// (morale15 41), flank vs half-strength 32 routs 4/4, rear vs 64
// routs 4/4. Disorder prices the approach angle (wheeling to face a
// flank charge still disorders) and scales up against smaller
// regiments. Loose-order troops take far less disorder (no dressed
// ranks to roll up); casualties and shock still land in full.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chargeDisorder, moraleTarget, noteChargeDisorder, disorderPenaltyAt, routReasons } from '../src/ballistics.ts';

const lab = { flank: true, rear: false, square: false, bracedSpears: false, impactCasFrac: 0.22 };

test('flank impact disorders; rear worse; front slight; square/braced none', () => {
  const flank = chargeDisorder(lab);
  const rear = chargeDisorder({ ...lab, rear: true, impactCasFrac: 0.31 });
  const front = chargeDisorder({ ...lab, flank: false, impactCasFrac: 0.12 });
  assert.ok(flank.moralePenalty >= 18, `flank penalty ${flank.moralePenalty}`);
  assert.ok(flank.seconds >= 15, `flank redress ${flank.seconds}s`);
  assert.ok(rear.moralePenalty > flank.moralePenalty, 'rear worse than flank');
  assert.ok(front.moralePenalty <= 6, `front penalty ${front.moralePenalty} - steady front must hold`);
  assert.equal(chargeDisorder({ ...lab, square: true }).moralePenalty, 0);
  assert.equal(chargeDisorder({ ...lab, bracedSpears: true, flank: false }).moralePenalty, 0);
});

test('disorder scales with impact; loose order takes far less', () => {
  const light = chargeDisorder({ ...lab, impactCasFrac: 0.07 });
  const heavy = chargeDisorder(lab);
  assert.ok(light.moralePenalty < heavy.moralePenalty * 0.55,
    `light ${light.moralePenalty} vs heavy ${heavy.moralePenalty}`);
  assert.equal(chargeDisorder({ ...lab, impactCasFrac: 0 }).moralePenalty, 0);
  const loose = chargeDisorder({ ...lab, loose: true });
  assert.ok(loose.moralePenalty < heavy.moralePenalty * 0.4,
    `loose ${loose.moralePenalty} vs formed ${heavy.moralePenalty}`);
});

test('same flank hit, starting morale decides: militia breaks, disciplined holds', () => {
  // Lab flank at +2s: 22% lost, ~26 recent casualties, flank contact,
  // general near. Only the base (starting) morale differs.
  const at = (base, generalNear = true) => moraleTarget({
    base, lossFraction: 0.22, recentCasualties: 26, men: 94,
    flankThreat: true, rearThreat: false, nearbyRouting: 0,
    generalNear, generalDead: false, fatigue: 0,
    winningMelee: false, inSquareVsCav: false,
    disorderPenalty: chargeDisorder(lab).moralePenalty });
  // #103: threat/disorder no longer stack, so targets sit ~7
  // higher; the impact shock itself is what drops militia under
  // the rout line. Ordering by starting morale is the invariant.
  assert.ok(at(60) < 25, `militia (60) target ${at(60)} should be near rout even with general`);
  assert.ok(at(70) < at(80), 'light (70) below line (80)');
  const line = at(80), grenadier = at(84);
  assert.ok(line < 45 && line > at(70), `line (80) target ${line}: wavering, above light`);
  assert.ok(grenadier > line, 'grenadiers (84) above line');
  // General still matters at every level: help, not immunity.
  assert.ok(at(80, false) < line);
  assert.ok(at(70, false) < at(70) || at(70) === 0);
});

test('fresh vs weakened: same rear hit, half-strength regiment breaks first', () => {
  const pen = chargeDisorder({ ...lab, rear: true, impactCasFrac: 0.25 }).moralePenalty;
  const at = lossFraction => moraleTarget({
    base: 80, lossFraction, recentCasualties: 20, men: 90,
    flankThreat: false, rearThreat: true, nearbyRouting: 0,
    generalNear: true, generalDead: false, fatigue: 0,
    winningMelee: false, inSquareVsCav: false, disorderPenalty: pen });
  assert.ok(at(0.5) < at(0.1), 'weakened target below fresh');
  assert.ok(at(0.5) < 17, `half-strength target ${at(0.5)} should rout`);
});

test('wiring: noted disorder decays and rout message can name it', () => {
  const unit = {};
  const d = chargeDisorder(lab);
  noteChargeDisorder(unit, d.moralePenalty, d.seconds, 100);
  assert.ok(disorderPenaltyAt(unit, 101) < d.moralePenalty * 0.3, 'disorder builds, not instant');
  assert.ok(disorderPenaltyAt(unit, 106) >= d.moralePenalty * 0.95, 'full disorder by ~6s');
  assert.ok(disorderPenaltyAt(unit, 100 + d.seconds) === 0, 'redressed after window');
  const reasons = routReasons({
    lossFraction: 0.22, recentCasualties: 26, men: 94,
    flankThreat: true, rearThreat: false, nearbyRouting: 0,
    generalDead: false, fatigue: 0, disorderPenalty: d.moralePenalty });
  assert.ok(reasons.includes('formation disordered'), `reasons: ${reasons}`);
});

test('second charge never cancels disorder from the first', () => {
  const unit = {};
  noteChargeDisorder(unit, 24, 22, 100);
  // Weak frontal hit 0.5s later, while the first is still building:
  noteChargeDisorder(unit, 1, 6, 100.5);
  assert.ok(disorderPenaltyAt(unit, 106) >= 24 * 0.95,
    `weak second hit capped penalty at ${disorderPenaltyAt(unit, 106)}`);
  // Second solid flank hit at full build-up must not drop it either:
  noteChargeDisorder(unit, 20, 22, 106);
  assert.ok(disorderPenaltyAt(unit, 106) >= 20,
    `second flank dropped penalty to ${disorderPenaltyAt(unit, 106)}`);
  assert.ok(disorderPenaltyAt(unit, 112) >= 20 * 0.8,
    'penalty survives the second hit window');
});

test('equal or stronger second charge never resets disorder to zero', () => {
  // Review Dec 30: the weaker-hit path was fixed, but an equal/stronger
  // hit replaced the first and restarted the 6s build-up (27 -> 0).
  const equal = {};
  noteChargeDisorder(equal, 27, 22, 100);
  assert.ok(disorderPenaltyAt(equal, 106) >= 27 * 0.95);
  noteChargeDisorder(equal, 27, 22, 106);
  assert.ok(disorderPenaltyAt(equal, 106) >= 27 * 0.95,
    `equal second hit reset penalty to ${disorderPenaltyAt(equal, 106)}`);
  assert.ok(disorderPenaltyAt(equal, 109) >= 27 * 0.95,
    'penalty stays up through the second build-up');
  const rear = {};
  noteChargeDisorder(rear, 28, 18, 100);
  const atFour = disorderPenaltyAt(rear, 104);
  assert.ok(atFour > 15, `rear build-up at 4s: ${atFour}`);
  noteChargeDisorder(rear, 28, 18, 104);
  assert.ok(disorderPenaltyAt(rear, 104) >= atFour,
    `equal second rear hit dropped ${atFour} to ${disorderPenaltyAt(rear, 104)}`);
  assert.ok(disorderPenaltyAt(rear, 110) >= 28 * 0.95,
    'second rear hit reaches full penalty');
  const stronger = {};
  noteChargeDisorder(stronger, 20, 22, 100);
  noteChargeDisorder(stronger, 28, 18, 106);
  assert.ok(disorderPenaltyAt(stronger, 106) >= 20 * 0.95,
    `stronger second hit reset penalty to ${disorderPenaltyAt(stronger, 106)}`);
  assert.ok(disorderPenaltyAt(stronger, 112) >= 28 * 0.9,
    'stronger hit builds to its own penalty');
});

test('size scaling is for foot regiments, not small cavalry regiments', () => {
  const foot = chargeDisorder({ ...lab, rear: true, impactCasFrac: 0.4, defenderMen: 36 });
  const horse = chargeDisorder({ ...lab, rear: true, impactCasFrac: 0.4,
    defenderMen: 36, defenderMounted: true });
  assert.ok(foot.moralePenalty > 28, `small foot regiment ${foot.moralePenalty}`);
  assert.ok(horse.moralePenalty <= 28,
    `36-man cavalry regiment took ${horse.moralePenalty}, above the 28 cap`);
});

test('smaller regiment is disordered harder by the same flank hit', () => {
  const big = chargeDisorder({ ...lab, defenderMen: 120 });
  const normal = chargeDisorder({ ...lab, defenderMen: 64 });
  const half = chargeDisorder({ ...lab, defenderMen: 32 });
  assert.ok(normal.moralePenalty > big.moralePenalty);
  assert.ok(half.moralePenalty > normal.moralePenalty);
});
