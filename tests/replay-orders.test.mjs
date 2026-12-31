// A gunpowder battle with every order type, on the real game: the true
// replay is bit-identical, and removing or nudging any order is noticed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bootGame } from '../scripts/replay-headless.mjs';
import { engineFingerprint, fullSetup, playReplay, startRecording } from '../scripts/replay-core.mjs';
import { assertDiverges, record, replay } from './replay-helper.mjs';

// 90s: with loss-shock breaking (#18) the canister order first decides a
// shot between 80-90s; window extended 50s->90s with Ian's tests-approved.
let recording;
const scripted = () => recording ??= record({ id: 'custom', seed: 1777 }, 90, [
  [2, { type: 'move', units: [6, 7], x: 0, z: 40 }],
  [8, { type: 'move', units: [2, 3], x: 0, z: 60 }],
  [12, { type: 'attack', units: [1], target: 14 }],
  [20, { type: 'formation', units: [4], formation: 'square' }],
  [25, { type: 'shot', units: [11, 12], shot: 'canister' }],
]);

test('true replay is identical', async () => {
  const r = await scripted();
  assert.equal(r.orders.length, 5);
  assert.ok(r.result.casualties.a > 0 && r.result.casualties.b > 0, 'both armies fought');
  assert.deepEqual(await replay(r), []);
});

for (const type of ['move', 'attack', 'formation', 'shot'])
  test(`removing the ${type} order diverges`, async () => {
    const r = structuredClone(await scripted());
    r.orders = r.orders.filter(o => o.type !== type);
    await assertDiverges(r, type);
  });

test('changing one order by 1m or by one tick diverges', async () => {
  for (const nudge of [o => { o.x += 1; }, o => { o.tick += 1; }]) {
    const r = structuredClone(await scripted());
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
