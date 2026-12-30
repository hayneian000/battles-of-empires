// AI battle length (Job 3): 11/24 AI-vs-AI scorer seeds ran past
// 600s, 4 to dusk. Timeline probe (seed 14): after ~400s both armies
// regroup toward their own edges (centroids z=+91 / z=-99 at t=600,
// units on move orders, ammo plentiful, morale steady) and re-approach
// so slowly the clock decides. reengageWanted is the pure trigger for
// ordering separated late-battle armies back into contact; wiring in
// updateAI is asserted statically (ai.ts cannot be imported by node).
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
  '// === PURE REENGAGE CORE BEGIN ===', '// === PURE REENGAGE CORE END ===');
const aiSrc = readFileSync(new URL('../src/ai.ts', import.meta.url), 'utf8');

test('reengageWanted: separated armies late in a rout battle close again', () => {
  const { reengageWanted } = ai;
  // seed 14 at t=600: armies at opposite edges, nobody engaged.
  assert.equal(reengageWanted(600, 190, false, 'even', 'rout', 0.55, 0.5), 1);
  assert.equal(reengageWanted(500, 160, false, 'attacker', 'rout', 0.55, 0.5), 1);
});

test('reengageWanted: early, in contact, defender and non-rout stay put', () => {
  const { reengageWanted } = ai;
  assert.equal(reengageWanted(300, 190, false, 'even', 'rout'), 0); // approach/bombard phase
  assert.equal(reengageWanted(500, 120, false, 'even', 'rout', 0.55, 0.5), 0); // commander owns volley range
  assert.equal(reengageWanted(500, 190, true, 'even', 'rout'), 0); // friends fighting: commander owns it
  assert.equal(reengageWanted(600, 190, false, 'defender', 'rout', 0.55, 0.5), 0);
  assert.equal(reengageWanted(600, 190, false, 'even', 'capture', 0.55, 0.5), 0);
});

test('wiring: reengage pressure runs before the commander regroup', () => {
  const at = aiSrc.indexOf('reengageWanted(G.battleTime');
  const commanderAt = aiSrc.indexOf('if (commanderTick(u, knownEnemy)) return;');
  assert.ok(at > 0, 'updateAI consults reengageWanted');
  assert.ok(commanderAt > at, 'reengage check precedes commanderTick');
});

test('reengageWanted: weaker or nearly-broken army does not press (seed 16001)', () => {
  const { reengageWanted } = ai;
  // The old unconditional 540s press collapsed a winning AI into an
  // idle-player loss. No level 2 exists any more, and even the march
  // back into contact is strength-guarded.
  assert.equal(reengageWanted(600, 190, false, 'even', 'rout', 0.38, 0.49), 0); // behind
  assert.equal(reengageWanted(600, 190, false, 'even', 'rout', 0.30, 0.28), 0); // near collapse
  assert.equal(reengageWanted(700, 190, false, 'even', 'rout', 0.26, 0.38), 0); // seed 16001 end state
});
