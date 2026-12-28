import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { problems } from '../eval/check-protected.mjs';
import { compare, parts, score } from '../eval/metrics.mjs';

const cfg = JSON.parse(readFileSync(new URL('../eval/config.json', import.meta.url), 'utf8'));
const other = m => (m.endsWith('-a') ? 'b' : 'a');
const set = (time, idleWinner = other, rushWinner = other) => [
  ...Array.from({ length: 24 }, (_, i) => ({ mode: 'ai', seed: i, winner: i % 2 ? 'a' : 'b', endTime: time(i) })),
  ...['idle-a', 'idle-b'].flatMap(mode => Array.from({ length: 8 }, (_, i) => ({ mode, seed: i, winner: idleWinner(mode), endTime: 300 }))),
  ...['rush-a', 'rush-b'].flatMap(mode => Array.from({ length: 12 }, (_, i) => ({ mode, seed: i, winner: rushWinner(mode), endTime: 300 }))),
];

test('eval: weights add up to 1 and an on-target set scores 100', () => {
  assert.ok(Math.abs(Object.values(cfg.weights).reduce((a, b) => a + b) - 1) < 1e-9);
  assert.equal(Math.round(score(set(() => 450), cfg)), 100);
});
test('eval: overlong battles, dusk endings and unpunished idling each cost points', () => {
  assert.equal(parts(set(() => 660), cfg).length, .5);
  assert.equal(parts(set(() => 721), cfg).resolved, 0);
  assert.equal(parts(set(() => 450, m => m.slice(-1)), cfg).punishesIdle, 0);
});
test('eval: one side always winning scores zero balance', () => {
  assert.equal(parts(set(() => 450).map(g => g.mode === 'ai' ? { ...g, winner: 'a' } : g), cfg).balance, 0);
});
test('eval: a clear gain is kept, a clear loss rejected, no change is inconclusive', () => {
  const slow = set(i => 640 + i), good = set(i => 440 + i);
  assert.equal(compare(slow, good, cfg).verdict, 'KEEP');
  assert.equal(compare(good, slow, cfg).verdict, 'REJECT');
  assert.equal(compare(good, good, cfg).verdict, 'INCONCLUSIVE');
});
test('eval: a gain in one part cannot buy a collapse in another', () => {
  const r = compare(set(i => 690 + i), set(() => 450, m => m.slice(-1)), cfg);
  assert.deepEqual(r.fell, ['punishesIdle']);
  assert.equal(r.verdict, 'REJECT');
});
test('eval: losing to a mindless rush costs a third of the score', () => {
  const r = score(set(() => 450, other, m => m.slice(-1)), cfg);
  assert.equal(Math.round(r), 65);
});
test('eval: different seeds cannot be compared', () => {
  assert.throws(() => compare(set(() => 450), set(() => 450).map(g => ({ ...g, seed: g.seed + 1 })), cfg), /same seeds/);
});
test('protected paths: the game and its judges never change together', () => {
  assert.equal(problems([['M', 'src/ai.ts'], ['M', 'eval/config.json']]).length, 1);
  assert.equal(problems([['M', 'src/ai.ts'], ['M', 'tests/combat.test.mjs']]).length, 1);
  assert.equal(problems([['M', 'src/ai.ts'], ['D', 'tests/combat.test.mjs']], true).length, 0);
  assert.equal(problems([['M', 'src/ai.ts'], ['A', 'tests/new.test.mjs']]).length, 0);
  assert.equal(problems([['M', 'eval/config.json'], ['M', '.github/workflows/checks.yml']]).length, 0);
});
