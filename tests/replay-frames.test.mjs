// The real main.ts frame loop at any frame rate and speed produces the same
// battle as the recording made in fast-forward. (replay-battles covers live
// play through to the winner.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { record, replay } from './replay-helper.mjs';

let recording;
const scripted = () => recording ??= record({ id: 'posada', seed: 1777 }, 20, [
  [1, { type: 'move', units: [9, 10], x: 0, z: -80 }],
  [3.35, { type: 'attack', units: [1, 2], target: 18 }],
  [6, { type: 'formation', units: [9], formation: 'shieldwall' }],
]);

for (const fps of [30, 60, 120]) for (const speed of [1, 3])
  test(`scripted battle: ${fps}fps ${speed}x is identical`, async () => {
    const r = await scripted();
    assert.ok(r.result.casualties.a + r.result.casualties.b > 0, 'the armies fought');
    assert.deepEqual(await replay(r, fps, speed), []);
  });

test('gunpowder battle: 30fps 3x is identical', async () => {
  const r = await record({ id: 'custom', seed: 1777 }, 12, [
    [1, { type: 'move', units: [6, 7], x: 0, z: 40 }],
    [2, { type: 'shot', units: [11, 12], shot: 'canister' }],
  ]);
  assert.deepEqual(await replay(r, 30, 3), []);
});
