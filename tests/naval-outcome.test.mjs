// How a sea battle is won and lost (src/naval/battle.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { duel, open, run } from './naval-helper.mjs';

for (const [loser, winner] of [[1, 0], [0, 1]]) test(`side ${winner} wins when side ${loser} has no ship left`, () => {
  const { b } = duel({ d: 400 });
  b.ships[loser].state = 'sunk';
  run(b, .1);
  assert.deepEqual([b.phase, b.result], ['over', { win: winner, broke: false }]);
});
test('nobody wins when the last two ships go together', () => {
  const { b } = duel({ d: 400 });
  b.ships.forEach(o => { o.state = 'sunk'; });
  run(b, .1);
  assert.equal(b.result.win, -1);
});
/** Four against four, `lost` of the first side gone. */
function fleet(lost, alsoTheirs = 0) {
  const b = open(Array(4).fill('britain-third'), Array(4).fill('france-third'));
  for (let i = 0; i < lost; i++) b.ships[i].state = 'struck';
  for (let i = 0; i < alsoTheirs; i++) b.ships[4 + i].state = 'struck';
  run(b, .1);
  return b;
}
test('a fleet down to a quarter of its guns breaks off, and loses', () => {
  assert.deepEqual(fleet(3).result, { win: 1, broke: true });
});
test('a fleet with half its guns fights on', () => assert.equal(fleet(2).result, null));
test('a fleet down to a quarter fights on while the enemy is as badly off', () => assert.equal(fleet(3, 3).result, null));
test('a small squadron fights to the last ship', () => {
  const b = open(Array(3).fill('britain-frigate'), Array(3).fill('france-frigate'));
  b.ships[0].state = b.ships[1].state = 'struck';
  run(b, .1);
  assert.equal(b.result, null);
});
