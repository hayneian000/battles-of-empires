// Sailing: wind, torn sails, land, the map edge and other ships (src/naval/battle.ts, captains.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMinds } from '../src/naval/captains.ts';
import { dist } from '../src/naval/battle.ts';
import { duel, open, run } from './naval-helper.mjs';

/** Speed after half a minute on one heading. */
function speed(id, change = {}) {
  const b = open([id], ['france-sloop']), o = b.ships[0];
  Object.assign(o, { x: 0, z: 0, h: b.windTo + 1.9, order: { k: 'head', h: b.windTo + 1.9, sail: 1 } }, change);
  run(b, 30);
  return o.v;
}
test('a ship with half her sails torn away sails a third slower', () => {
  const ratio = speed('britain-third', { sail: .5 }) / speed('britain-third');
  assert.ok(Math.abs(ratio - .675) < .02, `ratio ${ratio.toFixed(3)}`);
});
test('half sail is slower than full sail', () => {
  const go = set => speed('britain-third', { set, order: { k: 'go', x: 0, z: 5000 } });
  assert.ok(go(.5) < go(1) * .6, `${go(.5).toFixed(1)} against ${go(1).toFixed(1)}`);
});
/** One ship ordered straight across a circle of land; the closest she came to its middle. */
function past(minds) {
  const b = open(['britain-third'], ['france-sloop']), o = b.ships[0], land = { x: 0, z: 0, r: 60 };
  b.map = { ...b.map, islands: [land] };
  Object.assign(o, { x: 4, z: -260, h: 0, order: { k: 'go', x: 4, z: 260 } });
  let near = Infinity, touched = 0;
  for (let t = 0; t < 1800 && o.z < 200; t++) { run(b, .05, minds); near = Math.min(near, dist(o, land)); if (dist(o, land) < 70) touched++; }
  return { near, touched, o };
}
test('no ship can sail through an island, even steered straight at it', () => {
  const { near } = past({ think() {}, steer: (_, o, want) => want });
  assert.ok(near >= 60, `came within ${near.toFixed(1)} of the middle of a 60 m island`);
});
test('a captain steers round an island in his way', () => {
  const { touched, o } = past({ ...createMinds(), think() {} });
  assert.deepEqual([touched, o.z > 190], [0, true], `at ${o.x.toFixed(0)},${o.z.toFixed(0)}`);
});
test('two hulls cannot lie on top of each other', () => {
  const { b, o, e } = duel({ d: 2 });
  run(b, 2);
  assert.ok(dist(o, e) >= 18.5, `${dist(o, e).toFixed(1)} m apart`);
});
test('a ship sailing off the map comes about', () => {
  const b = open(['britain-frigate'], ['france-sloop']), o = b.ships[0];
  Object.assign(o, { x: b.map.bound - 40, z: 0, h: Math.PI / 2, order: { k: 'head', h: Math.PI / 2, sail: 1 } });
  let far = 0;
  for (let t = 0; t < 60; t++) { run(b, 1); far = Math.max(far, Math.hypot(o.x, o.z)); }
  assert.ok(far < b.map.bound + 120, `got ${far.toFixed(0)} out, edge ${b.map.bound}`);
  assert.ok(Math.hypot(o.x, o.z) < b.map.bound, 'back inside after a minute');
});
