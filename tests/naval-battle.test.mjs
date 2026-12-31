// Sea battle rules, played without drawing (src/naval/battle.ts, captains.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { BATTLES, DEG } from '../src/naval/data.ts';
import { createBattle, fire, pickTarget, rakeOf, shotValue, stepBattle, windFactor } from '../src/naval/battle.ts';
import { createMinds } from '../src/naval/captains.ts';
import { beginBattle, deployEnemy, resetFleet } from '../src/naval/deploy.ts';

function ready(id, seed) {
  const b = createBattle(id, seed);
  resetFleet(b, 0); deployEnemy(b); beginBattle(b);
  return b;
}
function play(id, seed, limit = 1500) {
  const b = ready(id, seed), minds = createMinds(true);
  while (b.phase === 'fight' && b.t < limit) { stepBattle(b, minds, 1 / 20); b.events.length = 0; }
  return b;
}
const state = b => JSON.stringify([b.t, b.result, b.ships.map(o => [o.x, o.z, o.h, o.hull, o.crew, o.state])]);
/** Two ships alone in open water, `o` heading north and `e` to its port side. */
function duel(heading, d = 80) {
  const b = ready('skirmish', 5), [o, , e] = b.ships;
  b.ships.forEach((s, i) => Object.assign(s, { x: -300 + i * 5, z: 380 }));
  Object.assign(o, { x: -250, z: -200, h: 0 });
  Object.assign(e, { x: -250 + d, z: -200, h: heading });
  return { b, o, e };
}

test('every ship can always make some way, and wind abeam beats sailing into it', () => {
  for (let a = 0; a < 360; a += 5) assert.ok(windFactor(1, a * DEG) >= .28, `stuck at ${a}`);
  assert.ok(windFactor(0, Math.PI) < windFactor(0, Math.PI / 2) / 2);
});

test('a shot along the length of a ship rakes it, across it does not', () => {
  assert.equal(rakeOf(0, 0), 'stern');
  assert.equal(rakeOf(0, Math.PI), 'bow');
  assert.equal(rakeOf(0, Math.PI / 2), '');
});

test('guns only bear on the side facing the enemy', () => {
  const { b, o, e } = duel(0);
  assert.equal(pickTarget(b, o, 0), e);
  assert.equal(pickTarget(b, o, 1), null);
  o.h = Math.PI / 2; // bow on
  assert.equal(pickTarget(b, o, 0), null);
});

test('raking does about twice the damage of a plain broadside', () => {
  const total = heading => {
    let sum = 0;
    for (let i = 0; i < 40; i++) {
      const { b, o, e } = duel(heading);
      for (let k = 0; k < i; k++) b.rnd();
      b.ships.forEach(s => { s.hold = true; });
      assert.ok(fire(b, o, 0));
      const still = { think() {}, steer: (_, s) => s.h };
      for (let t = 0; t < 80; t++) stepBattle(b, still, 1 / 20);
      sum += 1 - e.hull;
    }
    return sum;
  };
  const ratio = total(Math.PI / 2) / total(0);
  assert.ok(ratio > 1.7 && ratio < 3.2, `ratio ${ratio}`);
});

test('islands and friendly ships block a shot', () => {
  const { b, o, e } = duel(0);
  assert.ok(shotValue(b, o, 0, e) > 0);
  Object.assign(b.ships[1], { x: -210, z: -200 });
  assert.equal(shotValue(b, o, 0, e), 0);
  Object.assign(b.ships[1], { x: -300, z: 380 });
  Object.assign(o, { x: 20, z: 0 }); Object.assign(e, { x: 150, z: 0 });
  assert.equal(shotValue(b, o, 0, e), 0);
});

test('a two-decker ordered onto a shoal runs aground and floats off, a frigate crosses', () => {
  const run = index => {
    const b = ready('skirmish', 9), o = b.ships[index], shoal = b.map.shoals[1], minds = createMinds();
    b.ships.forEach((s, i) => { s.hold = true; if (i !== index) Object.assign(s, { x: 380, z: (i - 2) * 60 - 150 }); });
    b.squadrons[1].forEach(q => { q.ids.length = 0; });
    b.ships.filter(s => s.team).forEach(s => { s.solo = true; });
    Object.assign(o, { x: shoal.x, z: shoal.z - 110, h: 0, order: { k: 'go', x: shoal.x, z: shoal.z } });
    let hit = 0;
    for (let t = 0; t < 1600; t++) { stepBattle(b, minds, 1 / 20); hit += b.events.filter(e => e.k === 'ground' && e.id === o.id).length; b.events.length = 0; }
    return { hit, o };
  };
  const big = run(0), small = run(1);
  assert.ok(big.hit >= 1, 'two-decker crossed the shoal');
  assert.ok(big.o.aground <= 0, 'still aground after 80 seconds');
  assert.equal(small.hit, 0);
});

test('the same seed plays the same battle, another seed does not', () => {
  assert.equal(state(play('squadron', 11)), state(play('squadron', 11)));
  assert.notEqual(state(play('squadron', 11)), state(play('squadron', 12)));
});

test('every battle size reaches a result with sane numbers', () => {
  for (const id of Object.keys(BATTLES)) for (const seed of [3, 4]) {
    const b = play(id, seed);
    assert.ok(b.result, `${id} seed ${seed} never ended`);
    for (const o of b.ships) assert.ok([o.x, o.z, o.h, o.v, o.hull, o.crew].every(Number.isFinite), `${id} ship ${o.id}`);
  }
});

test('ships under orders follow their leader in line', () => {
  const b = ready('fleet', 21), minds = createMinds(), line = b.squadrons[0][0].ids.map(i => b.ships[i]);
  b.squadrons[1].forEach(q => { q.think = Infinity; });
  line[0].order = { k: 'go', x: -200, z: -240 };
  for (let t = 0; t < 20 * 14; t++) stepBattle(b, minds, 1 / 20);
  for (let i = 1; i < line.length; i++) {
    const d = Math.hypot(line[i].x - line[i - 1].x, line[i].z - line[i - 1].z);
    assert.ok(d > 35 && d < 130, `gap ${i} is ${d}`);
  }
});
