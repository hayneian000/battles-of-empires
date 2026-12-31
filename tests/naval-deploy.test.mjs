// Sea battle deployment and lines: the zone, legal places, drawing, joining and splitting.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEG, MAPS, SIZES } from '../src/naval/data.ts';
import { createBattle, fire, stepBattle } from '../src/naval/battle.ts';
import { createMinds } from '../src/naval/captains.ts';
import { beginBattle, deployEnemy, inZone, intoZone, makeRoom, place, problemAt, problemWith, resetFleet } from '../src/naval/deploy.ts';
import { claimLines, drawnPoses, formLine, linePoses, linesOf, shift, shipsIn, splitUp, turnedPoses } from '../src/naval/lines.ts';
import { FACTIONS, fleetList, suggestFleet } from '../src/naval/navies.ts';

function fresh({ size = 'fleet', map = 'strait', seed = 1, factions = ['britain', 'france'] } = {}) {
  const b = createBattle({ map, seed, factions, fleets: factions.map(f => fleetList(suggestFleet(f, size))) });
  resetFleet(b, 0); deployEnemy(b);
  return b;
}
const spots = b => JSON.stringify(b.ships.map(o => [o.x, o.z, o.h]));
const poseOf = ships => ships.map(o => ({ o, x: o.x, z: o.z, h: o.h }));
const lines = b => linesOf(b, 0).map(l => l.ids);

test('every fleet starts on legal water, on every sea and with every enemy plan', () => {
  const plans = new Set();
  for (const map of Object.keys(MAPS)) for (const size of Object.keys(SIZES)) for (const f of FACTIONS) for (let seed = 1; seed <= 6; seed++) {
    const b = createBattle({ map, seed, factions: [f, f], fleets: [0, 1].map(() => fleetList(suggestFleet(f, size))) });
    resetFleet(b, 0); plans.add(deployEnemy(b));
    for (const o of b.ships) assert.equal(problemAt(b, o, o), '', `${f} ${size} ${map} seed ${seed} ship ${o.id} at ${o.x},${o.z}`);
  }
  assert.deepEqual([...plans].sort(), [0, 1, 2]);
});

test('nothing moves or fires until the battle starts', () => {
  const b = fresh(), before = spots(b);
  for (let i = 0; i < 200; i++) stepBattle(b, createMinds(), 1 / 20);
  assert.equal(spots(b), before);
  assert.equal(fire(b, b.ships[0], 0), false);
  assert.equal(b.t, 0);
  assert.ok(beginBattle(b));
  assert.equal(beginBattle(b), false);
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

test('land is refused to all, shoals only to deep ships', () => {
  const b = fresh(), deep = b.ships[0], frigate = b.ships.find(o => o.c.hullId === 'frigate' && !o.team);
  assert.equal(problemAt(b, frigate, b.map.islands[0]), 'land');
  const clear = b.map.shoals.find(s => b.map.islands.every(c => Math.hypot(c.x - s.x, c.z - s.z) > c.r + 12));
  assert.equal(problemAt(b, deep, clear), 'shoal');
  assert.equal(problemAt(b, frigate, clear), 'zone');
});

test('split, join and part of a line keep every ship in exactly one line, in order', () => {
  const b = fresh(), all = lines(b).flat(), whole = lines(b)[0], ships = shipsIn(b, linesOf(b, 0)[0]);
  const sound = () => {
    assert.deepEqual([...lines(b).flat()].sort((p, q) => p - q), [...all].sort((p, q) => p - q));
    for (const l of b.lines) for (const i of l.ids) assert.equal(b.ships[i].line, l.id);
  };
  splitUp(b, ships); sound();
  assert.deepEqual(lines(b).slice(0, whole.length), whole.map(i => [i]));
  formLine(b, ships); sound();
  assert.deepEqual(lines(b)[0], whole);
  claimLines(b, [ships[1]]); sound(); // one ship picked out of the middle
  assert.deepEqual(lines(b).slice(0, 2), [whole.filter(i => i !== ships[1].id), [ships[1].id]]);
  const mixed = [ships[0], b.ships[lines(b).at(-1)[0]]];
  formLine(b, mixed); sound();
  const count = lines(b).length;
  claimLines(b, mixed); // already a whole line
  assert.equal(lines(b).length, count);
});

test('a drawn line astern lies along the drag, leader at the end, sailing the way it was drawn', () => {
  const b = fresh(), ships = shipsIn(b, linesOf(b, 0)[0]), a = { x: -200, z: -300 }, z = { x: 200, z: -300 };
  const poses = drawnPoses([{ ships, form: 'astern' }], a, z, 0);
  assert.equal(poses[0].o, ships[0]);
  assert.ok(poses.every(p => Math.abs(p.z + 300) < 1e-6 && Math.abs(p.h - Math.PI / 2) < 1e-6));
  for (let i = 1; i < poses.length; i++) assert.ok(poses[i].x < poses[i - 1].x);
  assert.ok(Math.abs(poses.at(-1).x + 200) < 1e-6, 'the last ship is where the drag began');
  const wide = drawnPoses([{ ships, form: 'astern' }], a, { x: 330, z: -300 }, 0);
  assert.ok(wide[0].x - wide[1].x > poses[0].x - poses[1].x, 'a longer drag spaces ships out');
});

test('a drawn line abreast faces away from the camera, whichever way it is drawn', () => {
  const b = fresh(), ships = shipsIn(b, linesOf(b, 0)[0]), l = { x: -150, z: -300 }, r = { x: 150, z: -300 };
  for (const yaw of [0, Math.PI]) for (const [from, to] of [[l, r], [r, l]]) {
    const poses = drawnPoses([{ ships, form: 'abreast' }], from, to, yaw);
    assert.ok(poses.every(p => Math.cos(p.h - yaw) > .99), `yaw ${yaw}`);
    assert.ok(Math.abs(poses[0].x - from.x) < 1e-6 && Math.sign(poses.at(-1).x - from.x) === Math.sign(to.x - from.x), 'ships stand along the drag');
  }
});

test('several lines drawn together form rows behind, never on top of each other', () => {
  const b = fresh(), groups = linesOf(b, 0).map(l => ({ ships: shipsIn(b, l), form: l.form }));
  const poses = drawnPoses(groups, { x: -180, z: -260 }, { x: 100, z: -260 }, 0);
  assert.equal(poses.length, groups.reduce((n, g) => n + g.ships.length, 0));
  for (const p of poses) for (const q of poses) if (p !== q) assert.ok(Math.hypot(p.x - q.x, p.z - q.z) >= 28);
  assert.equal(place(b, makeRoom(b, poses)), '');
});

test('turning a line keeps its middle and its spacing', () => {
  const b = fresh({ size: 'squadron' }), ships = shipsIn(b, linesOf(b, 0)[0]);
  const mid = p => [p.reduce((n, q) => n + q.x, 0) / p.length, p.reduce((n, q) => n + q.z, 0) / p.length];
  for (const form of ['astern', 'abreast']) {
    const flat = linePoses(ships, form, 0, 0, 0), poses = turnedPoses(ships, form, 90 * DEG), [x, z] = mid(ships), [x2, z2] = mid(poses);
    assert.ok(Math.hypot(x - x2, z - z2) < 1e-6);
    assert.ok(Math.abs(Math.hypot(poses[0].x - poses[1].x, poses[0].z - poses[1].z) - Math.hypot(flat[0].x - flat[1].x, flat[0].z - flat[1].z)) < 1e-6);
  }
});
