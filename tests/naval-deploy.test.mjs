// Sea battle deployment: the zone, legal places, moving and turning.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BATTLES } from '../src/naval/data.ts';
import { createBattle, fire, stepBattle } from '../src/naval/battle.ts';
import { createMinds } from '../src/naval/captains.ts';
import { beginBattle, deployEnemy, inLine, placeShip, placeSquadron, problemAt, resetFleet, turnShips } from '../src/naval/deploy.ts';

const fresh = (id, seed = 1) => { const b = createBattle(id, seed); resetFleet(b, 0); deployEnemy(b); return b; };
const spots = b => JSON.stringify(b.ships.map(o => [o.x, o.z, o.h]));

test('both fleets start on legal water for every battle and enemy plan', () => {
  const plans = new Set();
  for (const id of Object.keys(BATTLES)) for (let seed = 1; seed <= 20; seed++) {
    const b = createBattle(id, seed);
    resetFleet(b, 0); plans.add(deployEnemy(b));
    for (const o of b.ships) if (!o.battery) assert.equal(problemAt(b, o, o), '', `${id} seed ${seed} ship ${o.id} at ${o.x},${o.z}`);
  }
  assert.deepEqual([...plans].sort(), [0, 1, 2]);
});

test('nothing moves or fires until the battle starts', () => {
  const b = fresh('fleet'), before = spots(b);
  for (let i = 0; i < 200; i++) stepBattle(b, createMinds(), 1 / 20);
  assert.equal(spots(b), before);
  assert.equal(fire(b, b.ships[0], 0), false);
  assert.equal(b.t, 0);
  assert.ok(beginBattle(b));
  assert.equal(beginBattle(b), false);
});

test('a squadron moves as one line, and a refused move changes nothing', () => {
  const b = fresh('fleet'), line = inLine(b, b.squadrons[0][1]);
  assert.equal(placeSquadron(b, 0, 1, -250, -300), '');
  assert.deepEqual([line[0].x, line[0].z], [-250, -300]);
  assert.ok(line.every(o => o.x === -250));
  const before = spots(b);
  assert.equal(placeSquadron(b, 0, 1, -250, -100), 'zone');
  assert.equal(placeSquadron(b, 0, 1, b.ships[0].x + 5, b.ships[0].z), 'crowded');
  assert.equal(spots(b), before);
});

test('land is refused to all, shoals only to deep ships', () => {
  const b = fresh('fleet'), deep = b.ships[0], frigate = b.ships.find(o => o.cls === 'light' && !o.team);
  assert.equal(problemAt(b, frigate, b.map.islands[0]), 'land');
  const clear = b.map.shoals.find(s => b.map.islands.every(c => Math.hypot(c.x - s.x, c.z - s.z) > c.r + 12));
  assert.equal(problemAt(b, deep, clear), 'shoal');
  assert.equal(problemAt(b, frigate, clear), 'zone');
});

test('a ship placed alone leaves the line, and reset brings it back', () => {
  const b = fresh('fleet'), o = b.ships[b.squadrons[0][0].ids[2]], start = spots(b);
  assert.equal(placeShip(b, o, 40, -300), '');
  assert.ok(o.solo);
  assert.equal(inLine(b, b.squadrons[0][0]).length, 3);
  resetFleet(b, 0);
  assert.equal(o.solo, false);
  assert.equal(spots(b), start);
});

test('turning a line keeps its middle and its spacing', () => {
  const b = fresh('squadron'), line = inLine(b, b.squadrons[0][0]);
  const middle = () => [(line[0].x + line[1].x) / 2, (line[0].z + line[1].z) / 2];
  const gap = () => Math.hypot(line[0].x - line[1].x, line[0].z - line[1].z);
  const [x, z] = middle(), g = gap();
  assert.equal(turnShips(b, line, 90), '');
  assert.ok(Math.abs(middle()[0] - x) < 1e-6 && Math.abs(middle()[1] - z) < 1e-6);
  assert.ok(Math.abs(gap() - g) < 1e-6);
  assert.ok(Math.abs(line[0].h - Math.PI / 2) < 1e-6);
});
