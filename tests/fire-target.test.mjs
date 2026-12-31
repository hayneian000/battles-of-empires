// Split from target-ammo-general.test.mjs (#43 step 4): target switch/hold + friendly-fire hold.
// Tests moved without changing them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fireTargetScore, friendlyFireHold, pickFireTarget, segmentDistance, TARGET_DWELL_S } from '../src/command.ts';
import { mulberry32 } from '../src/ballistics.ts';


const cand = (id, over = {}) => ({
  id, dist: 100, men: 50, state: 'steady', artillery: false,
  general: false, mounted: false, dense: false,
  engagedWithFriendly: false, exposure: 1, ...over,
});

test('target: ordered target is held against a better challenger', () => {
  const pick = pickFireTarget(
    [cand(1, { dist: 140, men: 30 }), cand(2, { dist: 50, men: 90 })],
    { rangeM: 165, now: 100, incumbentId: 2, incumbentSince: 0, orderedId: 1 });
  assert.deepEqual(pick, { id: 1, switched: true, reason: 'ordered' });
});

test('target: incumbent held through dwell, switches on clear score edge', () => {
  const cands = [cand(1, { dist: 130, men: 40 }), cand(2, { dist: 60, men: 80 })];
  const early = pickFireTarget(cands, {
    rangeM: 165, now: 5, incumbentId: 1, incumbentSince: 0 });
  assert.equal(early.id, 1, 'dwell holds the incumbent');
  assert.equal(early.reason, 'hold-incumbent');
  const late = pickFireTarget(cands, {
    rangeM: 165, now: TARGET_DWELL_S + 1, incumbentId: 1, incumbentSince: 0 });
  assert.equal(late.id, 2, 'clearly better target steals the volleys');
  assert.equal(late.reason, 'switch-score');
  // Marginal challenger never steals, even after the dwell.
  const marginal = pickFireTarget(
    [cand(1, { dist: 100, men: 50 }), cand(2, { dist: 95, men: 52 })],
    { rangeM: 165, now: 100, incumbentId: 1, incumbentSince: 0 });
  assert.equal(marginal.id, 1, 'no flip-flop on a marginal edge');
});

test('target: closing cavalry switches immediately, routers deprioritised', () => {
  const threat = pickFireTarget(
    [cand(1, { dist: 140 }), cand(2, { dist: 40, mounted: true })],
    { rangeM: 165, now: 2, incumbentId: 1, incumbentSince: 0 });
  assert.deepEqual(threat, { id: 2, switched: true, reason: 'switch-threat' });
  // Incumbent routed, formed enemy in range: stop shooting routers.
  const offRouters = pickFireTarget(
    [cand(1, { dist: 70, state: 'routing' }), cand(2, { dist: 110 })],
    { rangeM: 165, now: 30, incumbentId: 1, incumbentSince: 0 });
  assert.equal(offRouters.id, 2);
  // Routers alone still get shot (pursuit fire), gone target re-picks.
  assert.equal(pickFireTarget([cand(3, { state: 'routing' })],
    { rangeM: 165, now: 0 }).id, 3);
  const gone = pickFireTarget([cand(4)],
    { rangeM: 165, now: 0, incumbentId: 9, incumbentSince: 0 });
  assert.equal(gone.reason, 'target-gone');
  assert.equal(pickFireTarget([], { rangeM: 165, now: 0 }).id, null);
  assert.ok(fireTargetScore(cand(1, { state: 'wavering' }), 165)
    > fireTargetScore(cand(1), 165), 'wavering worth finishing');
  assert.ok(fireTargetScore(cand(1, { engagedWithFriendly: true }), 165)
    < fireTargetScore(cand(1), 165) * 0.4, 'melee-masked target poor value');
});

test('target seeded sweep: pick is always valid, ordered always wins', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const rng = mulberry32(seed * 7919);
    const cands = Array.from({ length: 8 }, (_, i) => cand(i + 1, {
      dist: 20 + rng() * 220, men: 5 + rng() * 110,
      state: ['steady', 'wavering', 'routing', 'destroyed'][Math.floor(rng() * 4)],
      artillery: rng() < 0.2, mounted: rng() < 0.3, dense: rng() < 0.2,
      engagedWithFriendly: rng() < 0.3, exposure: rng(),
    }));
    const ordered = cands.find(c => c.state !== 'destroyed' && c.dist <= 165);
    const pick = pickFireTarget(cands, {
      rangeM: 165, now: rng() * 60,
      incumbentId: 1 + Math.floor(rng() * 8), incumbentSince: 0,
      orderedId: ordered?.id ?? null,
    });
    if (ordered) assert.equal(pick.id, ordered.id, `seed ${seed}: ordered held`);
    if (pick.id != null) {
      const got = cands.find(c => c.id === pick.id);
      assert.ok(got.state !== 'destroyed' && got.dist <= 165 * 1.02,
        `seed ${seed}: pick valid`);
    }
    // No flip-flop: re-picking with the winner as fresh incumbent
    // inside the dwell keeps the same target (unless ordered away).
    if (pick.id != null && !ordered) {
      const again = pickFireTarget(cands, {
        rangeM: 165, now: 3, incumbentId: pick.id, incumbentSince: 0 });
      assert.equal(again.id, pick.id, `seed ${seed}: dwell stability`);
    }
  }
});

test('friendly-fire hold: flat strict, bows over, canister strictest', () => {
  const base = { friendlyNearTargetM: Infinity, friendlyInCorridorM: Infinity };
  const musket = { arc: 0, smoke: 1, artillery: false, canister: false };
  assert.equal(friendlyFireHold({ ...musket, ...base }).hold, false);
  assert.match(friendlyFireHold({ ...musket, ...base, friendlyNearTargetM: 12 }).reason,
    /friends in the melee/);
  assert.match(friendlyFireHold({ ...musket, ...base, friendlyInCorridorM: 6 }).reason,
    /line of fire/);
  const bow = { arc: 1, smoke: 0, artillery: false, canister: false };
  assert.equal(friendlyFireHold({ ...bow, ...base, friendlyNearTargetM: 14 }).hold,
    false, 'archers shoot over friends into the press flank');
  assert.equal(friendlyFireHold({ ...bow, ...base, friendlyInCorridorM: 3 }).hold,
    false, 'arcing fire ignores the corridor');
  assert.equal(friendlyFireHold({ ...bow, ...base, friendlyNearTargetM: 8 }).hold,
    true, 'intermingled friends hold even bows');
  const crossbow = { arc: 0.35, smoke: 0, artillery: false, canister: false };
  assert.equal(friendlyFireHold({ ...crossbow, ...base, friendlyNearTargetM: 13 }).hold, true);
  const canister = { arc: 0, smoke: 1, artillery: true, canister: true };
  assert.equal(friendlyFireHold({ ...canister, ...base, friendlyNearTargetM: 26 }).hold, true);
  const round = { ...canister, canister: false };
  assert.equal(friendlyFireHold({ ...round, ...base, friendlyNearTargetM: 26 }).hold,
    false, 'round shot looser than canister');
  assert.equal(friendlyFireHold({ ...round, ...base, friendlyNearTargetM: 20 }).hold, true);
  // Corridor geometry: between counts, behind the target does not.
  assert.ok(segmentDistance(50, 3, 0, 0, 100, 0).dist < 4);
  assert.equal(segmentDistance(130, 0, 0, 0, 100, 0).t, 1);
});
