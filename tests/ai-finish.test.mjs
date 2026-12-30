// AI finishing (Job 2): against an idle second army the AI won only at
// dusk in 2/6 idle-b scorer seeds (720.05s) and after 695s in 2 more:
// once ahead it sat at volley standoff and ground slowly instead of
// closing in. finishLevel is the pure trigger for pressing a decided
// battle home; wiring in updateAI is asserted as a static contract
// (ai.ts cannot be imported by node, same pattern as ai-stall.test.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

function extract(file, beginMark, endMark) {
  const src = readFileSync(new URL(file, import.meta.url), 'utf8');
  const begin = src.indexOf(beginMark);
  const end = src.indexOf(endMark);
  assert.ok(begin > 0 && end > begin, `pure core markers present in ${file}`);
  const js = ts.transpileModule(src.slice(begin, end), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  new Function('module', 'exports', js)(mod, mod.exports);
  return mod.exports;
}

const ai = extract('../src/ai.ts',
  '// === PURE FINISH CORE BEGIN ===', '// === PURE FINISH CORE END ===');
const aiSrc = readFileSync(new URL('../src/ai.ts', import.meta.url), 'utf8');

test('finishLevel: presses a decided rout battle home instead of dusk', () => {
  const { finishLevel } = ai;
  // idle-b seed 3 at t=540: us 70% fighting, idle foe 50% - decided,
  // and the old AI still shot from standoff until dusk adjudication.
  assert.equal(finishLevel(540, 0.70, 0.50, 'even', 'rout'), 2);
  assert.equal(finishLevel(400, 0.75, 0.45, 'attacker', 'rout'), 2);
  // Late and clearly ahead, foe not yet half gone: still close in.
  assert.equal(finishLevel(620, 0.72, 0.58, 'even', 'rout'), 2);
});

test('finishLevel: never throws away an even or losing battle', () => {
  const { finishLevel } = ai;
  assert.equal(finishLevel(540, 0.60, 0.55, 'even', 'rout'), 0); // near even
  assert.equal(finishLevel(620, 0.50, 0.58, 'even', 'rout'), 0); // behind
  assert.equal(finishLevel(200, 0.85, 0.45, 'even', 'rout'), 0); // too early: approach/firefight first
  assert.equal(finishLevel(540, 0.60, 0.50, 'even', 'rout'), 0); // ahead but not decided, not late
});

test('finishLevel: designated defender and non-rout objectives keep their ground', () => {
  const { finishLevel } = ai;
  assert.equal(finishLevel(620, 0.80, 0.40, 'defender', 'rout'), 0);
  assert.equal(finishLevel(620, 0.80, 0.40, 'even', 'capture'), 0);
  assert.equal(finishLevel(620, 0.80, 0.40, 'even', 'escape'), 0);
});

test('wiring: finish pressure runs before the commander standoff', () => {
  const finishAt = aiSrc.indexOf('finishLevel(G.battleTime');
  const commanderAt = aiSrc.indexOf('if (commanderTick(u, knownEnemy)) return;');
  assert.ok(finishAt > 0, 'updateAI consults finishLevel');
  assert.ok(commanderAt > finishAt, 'finish check precedes commanderTick');
});
