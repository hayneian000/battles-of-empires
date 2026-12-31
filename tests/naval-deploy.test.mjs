// Sea battle deployment: the zone and where ships may start (src/naval/deploy.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAPS, SIZES } from '../src/naval/data.ts';
import { createBattle, fire, stepBattle } from '../src/naval/battle.ts';
import { createMinds } from '../src/naval/captains.ts';
import { beginBattle, deployEnemy, inZone, intoZone, makeRoom, place, problemAt, problemWith, resetFleet } from '../src/naval/deploy.ts';
import { drawnPoses, linesOf, shift, shipsIn } from '../src/naval/lines.ts';
import { FACTIONS, fleetList, suggestFleet } from '../src/naval/navies.ts';

function fresh({ size = 'fleet', map = 'strait', seed = 1, factions = ['britain', 'france'] } = {}) {
  const b = createBattle({ map, seed, factions, fleets: factions.map(f => fleetList(suggestFleet(f, size))) });
  resetFleet(b, 0); deployEnemy(b);
  return b;
}
const spots = b => JSON.stringify(b.ships.map(o => [o.x, o.z, o.h]));
const poseOf = ships => ships.map(o => ({ o, x: o.x, z: o.z, h: o.h }));

test('every navy, size and sea starts on legal water, whatever the enemy plan', () => {
  for (const map of Object.keys(MAPS)) for (const size of Object.keys(SIZES)) for (const f of FACTIONS) for (let seed = 1; seed <= 6; seed++) {
    const b = fresh({ map, size, seed, factions: [f, f] });
    for (const o of b.ships) assert.equal(problemAt(b, o, o), '', `${f} ${size} ${map} seed ${seed} ship ${o.id} at ${o.x},${o.z}`);
  }
});

test('the enemy admiral uses all three of his plans', () => {
  const plans = new Set();
  for (let seed = 1; seed <= 20; seed++) {
    const b = createBattle({ map: 'strait', seed, factions: ['britain', 'france'], fleets: [['britain-third'], ['france-third']] });
    plans.add(deployEnemy(b));
  }
  assert.deepEqual([...plans].sort(), [0, 1, 2]);
});

test('ships stay put until the battle starts', () => {
  const b = fresh(), before = spots(b);
  for (let i = 0; i < 200; i++) stepBattle(b, createMinds(), 1 / 20);
  assert.equal(spots(b), before);
});
test('guns stay silent until the battle starts', () => {
  const b = fresh();
  assert.equal(fire(b, b.ships[0], 0), false);
});
test('a battle can only be started once', () => {
  const b = fresh();
  assert.deepEqual([beginBattle(b), beginBattle(b)], [true, false]);
});

test('a refused move changes nothing', () => {
  const b = fresh(), ships = shipsIn(b, linesOf(b, 0)[0]), before = spots(b);
  assert.equal(place(b, shift(poseOf(ships), 0, 200)), 'zone');
  assert.equal(spots(b), before);
});

test('ships dragged past the edge slide along it instead of sticking', () => {
  const b = fresh(), ships = shipsIn(b, linesOf(b, 0)[1]);
  for (const [dx, dz] of [[0, 900], [900, 0], [-900, -900], [40, 300]]) {
    const poses = intoZone(b, shift(poseOf(ships), dx, dz));
    assert.ok(poses.every(p => inZone(b, 0, p.x, p.z) || Math.hypot(p.x, p.z) > b.map.bound), `${dx},${dz}`);
    assert.ok(Math.abs((poses[0].z - poses[1].z) - (ships[0].z - ships[1].z)) < 1e-6, 'the line kept its shape');
  }
});

test('a line dropped on another moves to free water close by', () => {
  const b = fresh(), [one, two] = linesOf(b, 0).map(l => shipsIn(b, l)), poses = shift(poseOf(two), one[0].x - two[0].x, one[0].z - two[0].z);
  assert.equal(problemWith(b, poses), 'crowded');
  const moved = makeRoom(b, poses);
  assert.equal(place(b, moved), '');
  assert.ok(Math.hypot(moved[0].x - poses[0].x, moved[0].z - poses[0].z) < 80);
});

test('land is refused, even to a small ship', () => {
  const b = fresh(), sloop = b.ships.find(o => o.c.hullId === 'sloop' && !o.team);
  assert.equal(problemAt(b, sloop, b.map.islands[0]), 'land');
});

/** The middle of a shoal with no island over it. */
const openShoal = b => b.map.shoals.find(s => b.map.islands.every(c => Math.hypot(c.x - s.x, c.z - s.z) > c.r + 12));
test('a shoal is refused to a deep ship', () => {
  const b = fresh();
  assert.equal(problemAt(b, b.ships[0], openShoal(b)), 'shoal');
});
test('a shoal is no obstacle to a shallow ship, which is only refused for leaving the zone', () => {
  const b = fresh(), frigate = b.ships.find(o => o.c.hullId === 'frigate' && !o.team);
  assert.equal(problemAt(b, frigate, openShoal(b)), 'zone');
});

test('the whole fleet drawn as rows finds room in the zone', () => {
  const b = fresh(), groups = linesOf(b, 0).map(l => ({ ships: shipsIn(b, l), form: l.form }));
  assert.equal(place(b, makeRoom(b, drawnPoses(groups, { x: -180, z: -260 }, { x: 100, z: -260 }, 0))), '');
});
