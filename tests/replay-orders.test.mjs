// Replay orders, one rule each (#43 step 3): every order kind gets its
// own short setup, so a balance change elsewhere cannot fail a test about
// a different order. One whole-battle test keeps "a true replay is
// identical" over a battle where every order type lands.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bootGame } from '../scripts/replay-headless.mjs';
import { engineFingerprint, fullSetup, playReplay, startRecording } from '../scripts/replay-core.mjs';
import { assertDiverges, record, replay } from './replay-helper.mjs';

const custom = { id: 'custom', seed: 1777 };

// All five orders land and both armies fight; replaying the
// recording on a fresh page reproduces it exactly.
test('true replay of a battle with all five orders is identical', async () => {
  const r = await record(custom, 31, [
    [2, { type: 'move', units: [6, 7], x: 0, z: 40 }],
    [8, { type: 'move', units: [2, 3], x: 0, z: 60 }],
    [12, { type: 'attack', units: [1], target: 14 }],
    [20, { type: 'formation', units: [4], formation: 'square' }],
    [25, { type: 'shot', units: [11, 12], shot: 'canister' }],
  ]);
  assert.equal(r.orders.length, 5);
  assert.ok(r.result.casualties.a > 0 && r.result.casualties.b > 0, 'both armies fought');
  assert.deepEqual(await replay(r), []);
});

// Each order kind alone: record just that order, then replay with it
// removed. The replay must diverge, proving the order is recorded and
// replayed. Setups are short (11s: one 10s checkpoint after the order)
// and start from deployment, not from wherever a long battle drifted.
let moveCache;
const moveRecording = async () => structuredClone(await (moveCache ??= record(custom, 11, [
  [2, { type: 'move', units: [6, 7], x: 0, z: 40 }],
])));

test('removing the move order diverges', async () => {
  const r = await moveRecording();
  assert.deepEqual(await replay(r), [], 'true replay identical before removing the order');
  r.orders = [];
  await assertDiverges(r, 'move');
});

test('removing the attack order diverges', async () => {
  const r = await record(custom, 11, [
    [2, { type: 'attack', units: [1], target: 14 }],
  ]);
  assert.deepEqual(await replay(r), [], 'true replay identical before removing the order');
  r.orders = [];
  await assertDiverges(r, 'attack');
});

test('removing the formation order diverges', async () => {
  const r = await record(custom, 11, [
    [2, { type: 'formation', units: [4], formation: 'square' }],
  ]);
  assert.deepEqual(await replay(r), [], 'true replay identical before removing the order');
  r.orders = [];
  await assertDiverges(r, 'formation');
});

// Plevna's field guns start 139-144m from the nearest garrisons, inside
// their 140m canister range, so the canister order decides a shot in the
// first checkpoint instead of waiting for a battle to close the range
// (the old shared setup needed 80-90s for this, #41).
test('removing the shot order diverges', async () => {
  const r = await record({ id: 'plevna', seed: 1777 }, 11, [
    [2, { type: 'shot', units: [10, 11], shot: 'canister' }],
  ]);
  assert.deepEqual(await replay(r), [], 'true replay identical before removing the order');
  r.orders = [];
  await assertDiverges(r, 'shot');
});

test('changing one order by 1m or by one tick diverges', async () => {
  for (const nudge of [o => { o.x += 1; }, o => { o.tick += 1; }]) {
    const r = await moveRecording();
    nudge(r.orders[0]);
    await assertDiverges(r, String(nudge));
  }
});

test('orders that do not land are refused, not recorded', async () => {
  const battle = fullSetup({ id: 'custom', seed: 1777 });
  const { game } = await bootGame(battle);
  const rec = await startRecording(game, battle);
  assert.throws(() => rec.order({ type: 'attack', units: [1], target: 25 }), /did not land/); // unseen general
  assert.throws(() => rec.order({ type: 'move', units: [14], x: 0, z: 0 }), /not a living player unit/);
  assert.throws(() => rec.order({ type: 'formation', units: [1], formation: 'testudo' }), /did not form/);
  assert.throws(() => rec.order({ type: 'shot', units: [11], shot: 'round' }), /already loaded/);
  assert.equal(rec.orders.length, 0);
});

// First minute only, to keep npm test quick; the whole battle is
// `node scripts/replay-cli.mjs verify docs/replays/example-custom.json`.
test('example replay file reproduces its first 60s checkpoints', async t => {
  const r = JSON.parse(readFileSync(new URL('../docs/replays/example-custom.json', import.meta.url), 'utf8'));
  const { game, fingerprint } = await bootGame(r.battle);
  // Any src change alters the fingerprint and may legitimately change this
  // battle. The other tests still prove determinism; see `rerecord`.
  if (fingerprint !== r.recordedOn.game) return t.skip('game code changed since the example was recorded');
  if (engineFingerprint() !== r.recordedOn.engineMath) return t.skip('this JavaScript engine rounds Math differently');
  const minute = { ...r, endTick: 1200, result: null, orders: r.orders.filter(o => o.tick < 1200) };
  const got = await playReplay(game, minute);
  assert.deepEqual(got.orderErrors, []);
  assert.equal(got.checkpoints.length, 6);
  assert.deepEqual(got.checkpoints, r.checkpoints.slice(0, 6));
});
