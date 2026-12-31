// Sea battle rules, played without drawing (src/naval/battle.ts, captains.ts, lines.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEG, MAPS, SIZES } from '../src/naval/data.ts';
import { createBattle, fire, pickTarget, rakeOf, shotValue, stepBattle, windFactor } from '../src/naval/battle.ts';
import { createMinds } from '../src/naval/captains.ts';
import { beginBattle, deployEnemy, resetFleet } from '../src/naval/deploy.ts';
import { linesOf, orderTo, shipsIn } from '../src/naval/lines.ts';
import { FACTIONS, fleetList, suggestFleet } from '../src/naval/navies.ts';

const PAIR = ['britain-third', 'britain-frigate'];
function ready({ size, map = 'islet', seed = 1, factions = ['britain', 'france'], fleets } = {}) {
  const b = createBattle({ map, seed, factions, fleets: fleets ?? (size ? factions.map(f => fleetList(suggestFleet(f, size))) : [PAIR, PAIR]) });
  resetFleet(b, 0); deployEnemy(b); beginBattle(b);
  return b;
}
function play(options, limit = 1500) {
  const b = ready(options), minds = createMinds(true);
  while (b.phase === 'fight' && b.t < limit) { stepBattle(b, minds, 1 / 20); b.events.length = 0; }
  return b;
}
const state = b => JSON.stringify([b.t, b.result, b.ships.map(o => [o.x, o.z, o.h, o.hull, o.crew, o.state])]);
/** Two ships alone in open water, `o` heading north and `e` to its port side. */
function duel(heading, d = 80, seed = 5) {
  const b = ready({ seed }), [o, , e] = b.ships;
  b.ships.forEach((s, i) => Object.assign(s, { x: -300 + i * 40, z: 380 }));
  Object.assign(o, { x: -250, z: -200, h: 0 });
  Object.assign(e, { x: -250 + d, z: -200, h: heading });
  return { b, o, e };
}

test('no course leaves a ship without wind', () => {
  for (let a = 0; a < 360; a += 5) assert.ok(windFactor(1, a * DEG) >= .28, `${windFactor(1, a * DEG)} at ${a} degrees`);
});
test('wind on the beam is more than twice as fast as sailing into it', () => {
  const into = windFactor(0, Math.PI), beam = windFactor(0, Math.PI / 2);
  assert.ok(beam > into * 2, `beam ${beam}, into ${into}`);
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
    for (let i = 1; i <= 40; i++) {
      const { b, o, e } = duel(heading, 80, i * 31);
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

test('a friendly ship in the way blocks a shot', () => {
  const { b, o, e } = duel(0), clear = shotValue(b, o, 0, e);
  Object.assign(b.ships[1], { x: -210, z: -200 });
  assert.deepEqual([clear > 0, shotValue(b, o, 0, e)], [true, 0]);
});
test('an island in the way blocks a shot', () => {
  const { b, o, e } = duel(0);
  Object.assign(o, { x: 20, z: 0 }); Object.assign(e, { x: 150, z: 0 });
  assert.equal(shotValue(b, o, 0, e), 0);
});

/** Sail one ship of the first fleet over the middle of a shoal; returns how often it struck. */
function overShoal(id) {
  const b = ready({ fleets: [[id, 'britain-sloop'], ['france-sloop']], seed: 9 }), o = b.ships.find(s => s.c.id === id), shoal = b.map.shoals[1], minds = createMinds();
  b.ships.forEach((s, i) => { s.hold = true; if (s !== o) Object.assign(s, { x: 400, z: i * 60 - 150 }); });
  b.lines = b.lines.filter(l => !l.team && l.ids.includes(o.id));
  b.lines.forEach(l => { l.ids = [o.id]; });
  b.ships = b.ships.map(s => (s === o ? s : { ...s, state: 'struck', v: 0 }));
  b.ships.push({ ...b.ships.find(s => s.team), id: b.ships.length, state: 'ok', line: o.line, x: 420, z: 200, hold: true }); // keeps the battle open
  Object.assign(o, { x: shoal.x, z: shoal.z - 110, h: 0, order: { k: 'go', x: shoal.x, z: shoal.z } });
  let hit = 0;
  for (let t = 0; t < 1600; t++) { stepBattle(b, { ...minds, think() {} }, 1 / 20); hit += b.events.filter(e => e.k === 'ground' && e.id === o.id).length; b.events.length = 0; }
  return { hit, o };
}
test('a deep ship ordered onto a shoal runs aground', () => {
  const { hit } = overShoal('britain-third');
  assert.ok(hit >= 1, `struck ${hit} times`);
});
test('a ship aground floats off again', () => {
  const { o } = overShoal('britain-third');
  assert.ok(o.aground <= 0, `${o.aground} seconds still to go after 80`);
});
for (const id of ['britain-frigate', 'dutch-fifty']) test(`a shallow ship crosses a shoal: ${id}`, () => {
  assert.equal(overShoal(id).hit, 0);
});

test('oars drive a galley straight into the wind faster than a frigate can sail there', () => {
  const speed = id => {
    const b = ready({ fleets: [[id], ['france-sloop']], seed: 3 }), o = b.ships[0];
    Object.assign(o, { x: -200, z: -300, h: b.windTo + Math.PI, order: { k: 'head', h: b.windTo + Math.PI, sail: 1 } });
    for (let t = 0; t < 200; t++) stepBattle(b, { think() {}, steer: (_, s, want) => want }, 1 / 20);
    return o.v;
  };
  assert.ok(speed('us-galley') > speed('us-frigate') * 1.3);
});

test('the same seed plays the same battle', () => {
  assert.equal(state(play({ size: 'squadron', seed: 11 })), state(play({ size: 'squadron', seed: 11 })));
});

test('every navy, size and sea reaches a result with sane numbers', () => {
  const maps = Object.keys(MAPS), sizes = Object.keys(SIZES);
  FACTIONS.forEach((f, i) => sizes.forEach((size, k) => {
    const what = `${f} ${size} ${maps[(i + k) % 3]}`, b = play({ size, map: maps[(i + k) % 3], seed: 40 + i, factions: [f, FACTIONS[(i + 1 + k) % 5]] });
    assert.ok(b.result, `${what} never ended`);
    for (const o of b.ships) assert.ok([o.x, o.z, o.h, o.v, o.hull, o.crew].every(Number.isFinite), `${what} ship ${o.id}`);
  }));
});

test('ships under orders follow their leader in line', () => {
  const b = ready({ size: 'fleet', map: 'strait', seed: 21 }), minds = createMinds(), l = linesOf(b, 0)[0], line = shipsIn(b, l);
  linesOf(b, 1).forEach(q => { q.think = Infinity; });
  orderTo(b, [l], { x: -200, z: -190 });
  for (let t = 0; t < 20 * 14; t++) stepBattle(b, minds, 1 / 20);
  assert.ok(Math.hypot(line[0].x + 200, line[0].z + 190) < 200, 'the leader is on his way');
  for (let i = 1; i < line.length; i++) {
    const d = Math.hypot(line[i].x - line[i - 1].x, line[i].z - line[i - 1].z);
    assert.ok(d > 35 && d < 135, `gap ${i} is ${d}`);
  }
});

test('ships sent to places of their own arrive and take the heading asked for', () => {
  const b = ready({ size: 'squadron', map: 'strait', seed: 4 }), minds = createMinds(), l = linesOf(b, 0)[0];
  b.ships.forEach(o => { o.hold = true; if (o.team) o.z += 60; });
  linesOf(b, 1).forEach(q => { q.think = Infinity; });
  l.form = 'abreast';
  orderTo(b, [l], { x: 40, z: -150 });
  for (let t = 0; t < 20 * 60; t++) stepBattle(b, minds, 1 / 20);
  for (const o of shipsIn(b, l)) assert.equal(o.order.k, 'stop', `${o.name} is still circling`);
});
