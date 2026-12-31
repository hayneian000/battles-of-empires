// Boarding: who can, what it costs and how it ends (src/naval/battle.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { board, boardTarget } from '../src/naval/battle.ts';
import { duel, run } from './naval-helper.mjs';

test('ships within 45 m can board', () => {
  const { b, o, e } = duel({ d: 45 });
  assert.equal(boardTarget(b, o), e);
});
test('ships 47 m apart cannot board', () => {
  const { b, o } = duel({ d: 47 });
  assert.equal(boardTarget(b, o), null);
});
test('both crews lose men while boarding', () => {
  const { b, o, e } = duel({ d: 25 });
  board(b, o); run(b, 4);
  assert.ok(o.crew < .95 && e.crew < .95, `crews ${o.crew.toFixed(2)} and ${e.crew.toFixed(2)}`);
});
test('the weaker crew gives in, and the other ship is free again', () => {
  const { b, o, e } = duel({ d: 25, theirs: 'france-sloop' });
  board(b, o); run(b, 60);
  assert.deepEqual([e.state, o.state, o.boarding], ['struck', 'ok', null]);
});
test('American crews fight harder hand to hand than their numbers', () => {
  const { b, o, e } = duel({ d: 25, mine: 'us-frigate', theirs: 'france-frigate' });
  board(b, o); run(b, 5);
  assert.ok((1 - o.crew) < (1 - e.crew) * .85, `lost ${(1 - o.crew).toFixed(2)} against ${(1 - e.crew).toFixed(2)}`);
});
