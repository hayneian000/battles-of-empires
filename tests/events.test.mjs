// Contracts event bus (code-split phase 1): sim emits, hud subscribes.
// events.ts imports nothing, so it loads headless in node.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { emit, emitSound, emitToast, onGameEvent } from '../src/contracts/events.ts';

test('emit delivers typed events synchronously, unsubscribe stops them', () => {
  const seen = [];
  const off = onGameEvent(e => seen.push(e));
  emitToast('routing!', 'bad');
  emitSound({ kind: 'bugle', good: true });
  emit({ type: 'marker', x: 1, z: -2, color: 0xffd98a });
  emit({ type: 'results', playerWon: true, stars: 3, menFrac: .8, foe: { total: 10 } });
  let acted = false;
  emit({ type: 'advisor', text: 'form square?', action: () => { acted = true; } });
  seen.at(-1).action();
  assert.equal(acted, true);
  assert.deepEqual(seen.slice(0, 4), [
    { type: 'toast', msg: 'routing!', kind: 'bad' },
    { type: 'sound', cue: { kind: 'bugle', good: true } },
    { type: 'marker', x: 1, z: -2, color: 0xffd98a },
    { type: 'results', playerWon: true, stars: 3, menFrac: .8, foe: { total: 10 } },
  ]);
  off();
  emitToast('dropped');
  assert.equal(seen.length, 5);
});

test('sim modules do not import hud or touch G.audio (phase 1 seam)', () => {
  for (const name of ['ai', 'combat', 'morale', 'movement', 'objectives', 'orders', 'siege']) {
    const src = readFileSync(new URL(`../src/${name}.ts`, import.meta.url), 'utf8');
    assert.ok(!src.includes("from './hud'"), `${name} imports hud`);
    assert.ok(!src.includes('G.audio'), `${name} touches G.audio`);
    assert.ok(src.includes("from './contracts/events'"), `${name} does not emit via contracts`);
  }
  const hud = readFileSync(new URL('../src/hud.ts', import.meta.url), 'utf8');
  assert.match(hud, /onGameEvent\(event =>/);
  const events = readFileSync(new URL('../src/contracts/events.ts', import.meta.url), 'utf8');
  assert.ok(!/^import /m.test(events), 'contracts/events must import nothing');
});
