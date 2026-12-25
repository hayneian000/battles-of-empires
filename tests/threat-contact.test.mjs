// Lane 2d threat-contact: rear/flank morale penalty tiers.
// Full -14/-24 only on actual contact or a charge coming at that
// face; a close but unengaged enemy is a small penalty; an idle
// enemy 40m behind a fresh unit costs nothing and cannot rout it.
// 'hit in the rear' / 'flanked' wording only for actual contact.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { moraleTarget, routReasons, mulberry32 } from '../src/ballistics.ts';
import {
  threatContactRead, CLOSE_THREAT_RADIUS,
  FULL_FLANK_PENALTY, FULL_REAR_PENALTY,
  CLOSE_FLANK_PENALTY, CLOSE_REAR_PENALTY,
} from '../src/threat-contact.ts';

const morale = readFileSync(new URL('../src/morale.ts', import.meta.url), 'utf8');
const hud = readFileSync(new URL('../src/hud.ts', import.meta.url), 'utf8');

// Unit at origin facing -z (facing 0). Behind = +z, flank = +x, front = -z.
const self = { x: 0, z: 0, facing: 0 };
const foe = (x, z, extra = {}) => ({ x, z, state: 'steady', mounted: false,
  hidden: false, revealed: true, contact: false, chargingAtSelf: false,
  ...extra });
const fresh = { base: 72, lossFraction: 0, recentCasualties: 0, men: 120,
  flankThreat: false, rearThreat: false, nearbyRouting: 0,
  generalNear: false, generalDead: false, fatigue: 0,
  winningMelee: false, inSquareVsCav: false };
const targetWith = read => moraleTarget({ ...fresh,
  flankPenalty: read.flankPenalty, rearPenalty: read.rearPenalty });
const reasonsWith = (read, extra = {}) => routReasons({
  lossFraction: 0, recentCasualties: 0, men: 120,
  flankThreat: false, rearThreat: false, nearbyRouting: 0,
  generalDead: false, fatigue: 0,
  flankPenalty: read.flankPenalty, rearPenalty: read.rearPenalty,
  flankHit: read.flankHit, rearHit: read.rearHit,
  flankCharge: read.flankCharge, rearCharge: read.rearCharge, ...extra });

test('idle enemy 40m behind: no penalty, fresh unit nowhere near rout', () => {
  const read = threatContactRead(self, [foe(0, 40)]);
  assert.deepEqual(read, { flankPenalty: 0, rearPenalty: 0,
    flankHit: false, rearHit: false, flankCharge: false, rearCharge: false,
    cavNear: false });
  assert.equal(targetWith(read), 72, 'target untouched by a bystander');
  // rout threshold is morale < 17 (+trait); drift toward 72 never routs
  assert.ok(targetWith(read) > 17 + 40);
  assert.deepEqual(reasonsWith(read), [], 'no invented hit wording');
  // same on the flank at 40m, and idle mounted behind at 40m
  assert.equal(threatContactRead(self, [foe(40, 0)]).flankPenalty, 0);
  const cav = threatContactRead(self, [foe(0, 40, { mounted: true })]);
  assert.equal(cav.rearPenalty, 0);
  assert.equal(cav.cavNear, true, 'cavNear (square read) still registers');
});

test('close unengaged enemy: small penalty only, no hit wording', () => {
  assert.equal(CLOSE_THREAT_RADIUS, 34);
  const rear = threatContactRead(self, [foe(0, 20)]);
  assert.equal(rear.rearPenalty, CLOSE_REAR_PENALTY);
  assert.ok(CLOSE_REAR_PENALTY > 0 && CLOSE_REAR_PENALTY < FULL_REAR_PENALTY / 2);
  assert.equal(rear.rearHit, false);
  assert.equal(targetWith(rear), 72 - CLOSE_REAR_PENALTY);
  // named only as presence, never as a hit
  assert.deepEqual(reasonsWith(rear), ['enemy in the rear']);
  const flank = threatContactRead(self, [foe(20, 0)]);
  assert.equal(flank.flankPenalty, CLOSE_FLANK_PENALTY);
  assert.ok(CLOSE_FLANK_PENALTY > 0 && CLOSE_FLANK_PENALTY < FULL_FLANK_PENALTY / 2);
  assert.equal(flank.flankHit, false);
  assert.ok(!reasonsWith(flank).includes('flanked'));
  // boundary: just inside close radius counts, just outside does not
  assert.equal(threatContactRead(self, [foe(0, 33)]).rearPenalty, CLOSE_REAR_PENALTY);
  assert.equal(threatContactRead(self, [foe(0, 35)]).rearPenalty, 0);
});

test('actual contact: full penalty and hit wording', () => {
  const rear = threatContactRead(self, [foe(0, 12, { contact: true })]);
  assert.equal(rear.rearPenalty, FULL_REAR_PENALTY);
  assert.equal(rear.rearHit, true);
  assert.equal(targetWith(rear), 72 - 24);
  assert.deepEqual(reasonsWith(rear), ['hit in the rear']);
  const flank = threatContactRead(self, [foe(12, 0, { contact: true })]);
  assert.equal(flank.flankPenalty, FULL_FLANK_PENALTY);
  assert.equal(flank.flankHit, true);
  assert.equal(targetWith(flank), 72 - 14);
  assert.deepEqual(reasonsWith(flank), ['flanked']);
  // stale contact flag at range is not contact: falls back to tiers
  assert.equal(threatContactRead(self, [foe(0, 50, { contact: true })]).rearPenalty, 0);
  assert.equal(threatContactRead(self, [foe(0, 50, { contact: true })]).rearHit, false);
});

test('rear/flank charge incoming: full penalty, charge wording not hit', () => {
  const rear = threatContactRead(self,
    [foe(0, 45, { mounted: true, chargingAtSelf: true })]);
  assert.equal(rear.rearPenalty, FULL_REAR_PENALTY);
  assert.equal(rear.rearHit, false, 'not hit yet');
  assert.equal(rear.rearCharge, true);
  assert.deepEqual(reasonsWith(rear), ['enemy charging the rear']);
  const flank = threatContactRead(self,
    [foe(45, 0, { mounted: true, chargingAtSelf: true })]);
  assert.equal(flank.flankPenalty, FULL_FLANK_PENALTY);
  assert.deepEqual(reasonsWith(flank), ['enemy charging the flank']);
  // charge from beyond threat range has not registered yet
  assert.equal(threatContactRead(self,
    [foe(0, 70, { mounted: true, chargingAtSelf: true })]).rearPenalty, 0);
  // frontal contact/charge is the normal grind: no flank/rear penalty
  assert.deepEqual(threatContactRead(self,
    [foe(0, -12, { contact: true })]).rearPenalty, 0);
  assert.equal(threatContactRead(self,
    [foe(0, -45, { mounted: true, chargingAtSelf: true })]).flankPenalty, 0);
});

test('routing/destroyed/escaped/hidden enemies threaten nobody', () => {
  for (const extra of [{ state: 'routing' }, { state: 'destroyed' },
      { state: 'escaped' }, { hidden: true, revealed: false }]) {
    const read = threatContactRead(self,
      [foe(0, 12, { contact: true, mounted: true, ...extra })]);
    assert.equal(read.rearPenalty, 0, JSON.stringify(extra));
    assert.equal(read.cavNear, false, JSON.stringify(extra));
  }
});

test('seeded sweep: penalty is monotone in tier, capped, wording gated', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const rng = mulberry32(seed * 7919);
    const ang = 1.3 + rng() * 1.8;          // flank..rear sector
    const d = 8 + rng() * 60;               // 8..68m
    const x = Math.sin(ang) * d, z = -Math.cos(ang) * d;
    const idle = threatContactRead(self, [foe(x, z)]);
    const charge = threatContactRead(self, [foe(x, z, { chargingAtSelf: true })]);
    const contact = threatContactRead(self,
      [foe(Math.sin(ang) * 12, -Math.cos(ang) * 12, { contact: true })]);
    const pen = r => r.flankPenalty + r.rearPenalty;
    assert.ok(pen(idle) <= pen(charge), `seed ${seed}: idle <= charge`);
    assert.ok(pen(charge) <= pen(contact) || d >= 62,
      `seed ${seed}: charge <= contact inside threat range`);
    assert.ok(pen(contact) === FULL_FLANK_PENALTY || pen(contact) === FULL_REAR_PENALTY,
      `seed ${seed}: contact is exactly full`);
    if (d >= CLOSE_THREAT_RADIUS) assert.equal(pen(idle), 0,
      `seed ${seed}: idle beyond close radius is free`);
    // hit wording iff contact flag on that face
    for (const r of [idle, charge]) {
      assert.ok(!reasonsWith(r).includes('hit in the rear'), `seed ${seed}`);
      assert.ok(!reasonsWith(r).includes('flanked'), `seed ${seed}`);
    }
    // fresh unit + idle enemy never routs on this factor alone
    assert.ok(targetWith(idle) > 60, `seed ${seed}: fresh target ${targetWith(idle)}`);
  }
});

test('legacy boolean threat still means full actual (back-compat)', () => {
  assert.equal(moraleTarget({ ...fresh, rearThreat: true }), 72 - 24);
  assert.equal(moraleTarget({ ...fresh, flankThreat: true }), 72 - 14);
  const base = { lossFraction: 0, recentCasualties: 0, men: 120,
    flankThreat: false, rearThreat: false, nearbyRouting: 0,
    generalDead: false, fatigue: 0 };
  assert.deepEqual(routReasons({ ...base, rearThreat: true }), ['hit in the rear']);
  assert.deepEqual(routReasons({ ...base, flankThreat: true }), ['flanked']);
  // numeric penalty overrides boolean and clamps to the full tier
  assert.equal(moraleTarget({ ...fresh, rearThreat: true, rearPenalty: 8 }), 72 - 8);
  assert.equal(moraleTarget({ ...fresh, rearPenalty: 99 }), 72 - 24);
  assert.equal(moraleTarget({ ...fresh, flankPenalty: -5 }), 72);
});

test('morale.ts wires tiered read; HUD flanked is contact-or-close only', () => {
  assert.match(morale, /threatContactRead\(u,/);
  assert.match(morale, /flankPenalty: threat\.flankPenalty, rearPenalty: threat\.rearPenalty/);
  assert.match(morale, /rearHit: threat\.rearHit/);
  // contact = both engaged, linked by target or point-blank; charge =
  // attacking this unit at charge speed (mounted 3.1, foot 2.2)
  assert.match(morale, /contact: u\.engaged && e\.engaged/);
  assert.match(morale, /chargingAtSelf: e\.target === u/);
  assert.doesNotMatch(morale, /flankThreat: flank, rearThreat: rear/);
  const flanked = hud.slice(hud.indexOf('function flankedNow'),
    hud.indexOf('export function moraleRead'));
  assert.match(flanked, /threatContactRead\(u,/);
  assert.doesNotMatch(flanked, /u\.engaged \? nearest < 62/);
});
