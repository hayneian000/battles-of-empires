// AI vs AI to the winner, and every battle in scope starting and replaying.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BATTLES } from '../scripts/replay-core.mjs';
import { record, replay } from './replay-helper.mjs';

test('AI vs AI, no orders: identical to the winner, fast-forward and live', async () => {
  const r = await record({ id: 'targoviste', side: 'ai', seed: 42 }, 1800);
  assert.ok(r.result.winner, 'fought to a result');
  assert.equal(r.orders.length, 0);
  assert.deepEqual(await replay(r), []);
  assert.deepEqual(await replay(r, 30, 3), []);
  r.battle.seed = 43;
  assert.notDeepEqual(await replay(r), [], 'another seed is another battle');
});

for (const id of BATTLES)
  test(`${id} records and replays`, async () => {
    const r = await record({ id, seed: 7, difficulty: 'hard' }, 2);
    assert.deepEqual(await replay(r), []);
  });

test('denser armies, recorded as the second battle on the page, replay', async () => {
  const r = await record({ id: 'siege', seed: 9, density: 1.5, battleNumber: 2 }, 10);
  assert.deepEqual(await replay(r), []);
});
