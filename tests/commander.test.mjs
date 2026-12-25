// Army commander: behaviour of the pure decision core.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CMD, approachAngle, formArmy, fromFrame, mainBody,
  placeAttack, planCharge, reviewArmy, rideNext, spreadTargets, stepOut, toFrame,
} from '../src/commander-core.ts';

// facing 0 looks towards -z, PI towards +z (game convention).
const unit = (id, role, x, z, over = {}) => ({
  id, role, x, z, men: 60, initial: 60, morale: 75, able: true, engaged: false,
  square: false, width: 30, facing: 0, ammo: 1, ...over,
});
const own = () => [
  unit(1, 'line', -60, -90, { facing: Math.PI }), unit(2, 'line', -20, -90, { facing: Math.PI }),
  unit(3, 'line', 20, -90, { facing: Math.PI }), unit(4, 'reserve', 0, -120, { facing: Math.PI }),
  unit(5, 'guns', 40, -105, { facing: Math.PI }), unit(6, 'wing', 100, -95, { facing: Math.PI }),
];
const foes = () => [
  unit(11, 'line', -60, 90), unit(12, 'line', -20, 90), unit(13, 'line', 20, 90),
  unit(14, 'guns', 0, 110), unit(15, 'screen', 0, 40), unit(16, 'general', 0, 130),
];

test('frame conversion round-trips', () => {
  const a = formArmy(own(), foes(), false, 0);
  const q = toFrame(a, 33, -12), p = fromFrame(a, q.s, q.t);
  assert.ok(Math.hypot(p.x - 33, p.z + 12) < 1e-9);
});

test('main body ignores skirmishers, guns and the general', () => {
  assert.deepEqual(mainBody(foes()).map(f => f.id), [11, 12, 13]);
  // ...but never comes back empty while anyone still stands.
  assert.deepEqual(mainBody([unit(14, 'guns', 0, 0)]).map(f => f.id), [14]);
});

test('targets are spread, and an invisible enemy is never chosen', () => {
  const A = [unit(1, 'line', -20, 0), unit(2, 'line', 0, 0), unit(3, 'line', 20, 0)];
  const F = [unit(11, 'line', -10, 70), unit(12, 'line', 10, 70)];
  const t = spreadTargets(A, F, new Map(), () => 1);
  assert.equal(new Set(t.values()).size, 2);
  const h = spreadTargets(A, F, new Map(), id => id === 11 ? 0.05 : 1);
  assert.ok([...h.values()].every(id => id === 12));
});

test('attack ground is on the map, one lane each, nobody crosses', () => {
  const A = own(), F = foes(), a = formArmy(A, F, false, 0);
  const front = A.filter(u => u.role === 'line');
  assert.ok(placeAttack(a, front, mainBody(F), F, () => 1) > -Infinity);
  const lanes = [...a.lanes.values()].sort((p, q) => p - q);
  for (let i = 1; i < lanes.length; i++) assert.equal(lanes[i] - lanes[i - 1], CMD.LANE_M);
  const byStart = [...front].sort((p, q) => toFrame(a, p.x, p.z).t - toFrame(a, q.x, q.z).t);
  const order = byStart.map(u => a.lanes.get(u.id));
  assert.deepEqual(order, [...order].sort((p, q) => p - q));
});

test('attack ground avoids a slope the enemy cannot be seen from', () => {
  const A = own(), F = foes(), a = formArmy(A, F, false, 0);
  const front = A.filter(u => u.role === 'line');
  placeAttack(a, front, mainBody(F), F, (_id, x) => (x < 0 ? 0.05 : 1)); // west is blind
  const x = front.reduce((s, u) => {
    const q = mainBody(F).map(f => toFrame(a, f.x, f.z).s);
    return s + fromFrame(a, Math.min(...q) - CMD.STANDOFF_M, a.lanes.get(u.id) + a.laneShift).x;
  }, 0) / front.length;
  assert.ok(x > 0, `line centre at x=${x.toFixed(0)}`);
});

test('cavalry picks a back or flank with a clear run, and leaves squares alone', () => {
  const u = unit(6, 'wing', 160, 60);
  const lone = [unit(11, 'line', 0, 0)];
  const p = planCharge(u, lone, new Set([11]), new Map(), -1);
  assert.ok(p && p.angle !== 'front');
  assert.ok(approachAngle(p.from, lone[0]) > 1.2);
  assert.equal(planCharge(u, [unit(11, 'line', 0, 0, { square: true })], new Set(), new Map(), -1), null);
});

test('cavalry rides round formed infantry rather than through it', () => {
  const F = [-60, -20, 20, 60].map((x, i) => unit(20 + i, 'line', x, 0));
  const next = rideNext({ x: 0, z: -110 }, { x: 0, z: 110 }, F, -1);
  assert.ok(Math.abs(next.x) > 60, `goes to x=${next.x}`);
});

function run(a, A, F, from, to) {
  for (let t = from; t <= to; t += CMD.REVIEW_S) reviewArmy(a, A, F, t);
}
test('attacker always attacks in the end; a holding army also comes out', () => {
  for (const defend of [false, true]) {
    const A = own(), F = foes(), a = formArmy(A, F, defend, 0);
    run(a, A, F, 0, (defend ? CMD.HOLD_MAX_S : CMD.BOMBARD_MAX_S) + 100);
    assert.equal(a.attacking, true, `defend=${defend}`);
  }
});

test('no guns: no waiting about', () => {
  const A = own().filter(u => u.role !== 'guns'), F = foes(), a = formArmy(A, F, false, 0);
  run(a, A, F, 0, 100);
  assert.equal(a.attacking, true);
});

test('a broken line regiment is replaced; an idle reserve joins the firing line', () => {
  let A = own(), F = foes(), a = formArmy(A, F, false, 0);
  A[1].able = false; const lane = a.lanes.get(2);
  reviewArmy(a, A, F, 0);
  assert.equal(a.lanes.has(2), false);
  assert.equal(a.lanes.get(4), lane);

  A = own(); a = formArmy(A, F, false, 0);
  F = F.map(f => ({ ...f, z: f.z - 110 })); // 70 m away: firefight
  run(a, A, F, 0, 4); assert.equal(a.phase, 'firefight'); assert.equal(a.lanes.has(4), false);
  run(a, A, F, 6, 6 + CMD.RESERVE_JOIN_S * 2); assert.equal(a.lanes.has(4), true);
});

test('only broken foot left: pursue', () => {
  const A = own(), a = formArmy(A, foes(), false, 0);
  reviewArmy(a, A, [unit(14, 'guns', 0, 110)], 10);
  assert.equal(a.phase, 'pursue');
});

test('same inputs, same decisions', () => {
  const go = () => { const A = own(), F = foes(), a = formArmy(A, F, false, 0); run(a, A, F, 0, 260);
    return JSON.stringify([a.phase, a.lineS, [...a.lanes]]); };
  assert.equal(go(), go());
});

test('enemy comes on: stop, dress and receive him; he stops far off: attack', () => {
  const A = own(), F = foes(), a = formArmy(A, F, false, 0);
  let t = 0;
  for (; t <= 30; t += CMD.REVIEW_S) { for (const f of F) f.z -= 2; reviewArmy(a, A, F, t); }
  assert.equal(a.phase, 'receive');
  const lanes = [...a.lanes.values()].sort((p, q) => p - q);
  for (let i = 1; i < lanes.length; i++) assert.ok(lanes[i] - lanes[i - 1] >= CMD.LANE_M - 1e-9);
  run(a, A, F, t, t + CMD.RECEIVE_WAIT_S + 12);
  assert.equal(a.phase, 'approach');
});

test('a unit whose shots stay blocked is given the open end of the line', () => {
  const A = own(), a = formArmy(A, foes(), false, 0);
  assert.equal(stepOut(a, A[1], foes()), true);
  const t = a.lanes.get(2), rest = [a.lanes.get(1), a.lanes.get(3)];
  assert.ok(t > Math.max(...rest) || t < Math.min(...rest));
});

test('stepping out never walks the line off past the enemy', () => {
  const A = own(), F = foes(), a = formArmy(A, F, false, 0);
  const his = mainBody(F).map(f => toFrame(a, f.x, f.z).t - a.laneShift);
  for (let i = 0; i < 30; i++) stepOut(a, A[i % 3], F);
  for (const t of a.lanes.values()) {
    assert.ok(t <= Math.max(...his) + CMD.STEP_LIMIT_M + 1e-9 && t >= Math.min(...his) - CMD.STEP_LIMIT_M - 1e-9);
  }
});
