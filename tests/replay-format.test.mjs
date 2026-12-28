// Replay file format: readable JSON, and refusal of anything the harness
// could not replay exactly. No game is booted here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { diffRuns, formatReplay, validateReplay } from '../scripts/replay-core.mjs';

const text = readFileSync(new URL('../docs/replays/example-custom.json', import.meta.url), 'utf8');
const example = () => JSON.parse(text);

test('example replay is valid and carries battle, seed, difficulty, density and orders', () => {
  const r = example();
  assert.deepEqual(validateReplay(r), []);
  for (const k of ['id', 'seed', 'difficulty', 'density']) assert.ok(k in r.battle, k);
  const types = new Set(r.orders.map(o => o.type));
  for (const t of ['move', 'attack', 'formation', 'shot']) assert.ok(types.has(t), t);
});

test('formatting round-trips with one order per line', () => {
  assert.equal(formatReplay(example()), text);
  assert.equal(text.split('\n').filter(l => l.includes('"type":')).length, example().orders.length);
});

test('files that cannot be replayed exactly are refused with a reason', () => {
  const cases = [
    [r => { r.battle.id = 'hastings'; }, /battle\.id/],
    [r => { delete r.battle.seed; }, /battle\.seed/],
    [r => { r.battle.density = 3; }, /battle\.density/],
    [r => { r.battle.side = 'ai'; }, /no player orders/],
    [r => { r.orders.reverse(); }, /out of time order/],
    [r => { r.orders[0].tick = r.endTick; }, /inside the battle/],
    [r => { r.orders[0].type = 'teleport'; }, /type must be one of/],
    [r => { r.orders[0].facing = 1.5; }, /reserved.*missing hooks/],
    [r => { r.orders[0].direct = true; }, /reserved.*missing hooks/],
    [r => { r.version = 99; }, /version 99/],
  ];
  for (const [damage, reason] of cases) {
    const r = example(); damage(r);
    assert.match(validateReplay(r).join('\n'), reason);
  }
});

test('every part of the result is compared', () => {
  const want = example();
  const same = () => ({ ...structuredClone(want), orderErrors: [] });
  assert.deepEqual(diffRuns(want, same()), []);
  const cases = [
    [r => { r.result.winner = want.result.winner === 'b' ? 'a' : 'b'; }, /winner/], [r => { r.endTick++; }, /end tick/],
    [r => { r.result.casualties.a++; }, /casualties side a/],
    [r => { r.result.casualties.b++; }, /casualties side b/],
    [r => { r.result.hash = '0'; }, /final state hash/],
    [r => { r.result.units[3].state = 'gone'; }, /state steady|state \w+ -> gone/],
    [r => { r.result.units.pop(); }, /unit count/],
    [r => { r.checkpoints[2].hash = '0'; }, /between 20s and 30s/],
    [r => { r.orderErrors.push('attack did not land'); }, /did not land/],
  ];
  for (const [damage, reason] of cases) {
    const got = same(); damage(got);
    assert.match(diffRuns(want, got).join('\n'), reason);
  }
});
