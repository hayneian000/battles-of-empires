// Posada Dec 25 (BOE-095): the pass must actually block. Felled-tree
// barricades/abatis are solid until foot troops halt and clear them
// (HP/work), the Hungarian column and king move at defile pace, and
// Wallachia wins on >=60% Hungarian casualties even if the king gets
// out. Pure cores extracted exactly as run (movement.ts /
// objectives.ts cannot be imported by node), wiring pinned statically.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { SCENARIOS } from './data-helper.mjs';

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

const move = extract('../src/movement.ts',
  '// === PURE BARRICADE CORE BEGIN ===', '// === PURE BARRICADE CORE END ===');
const obj = extract('../src/objectives.ts',
  '// === PURE EXIT CORE BEGIN ===', '// === PURE EXIT CORE END ===');
const moveSrc = readFileSync(new URL('../src/movement.ts', import.meta.url), 'utf8');
const objSrc = readFileSync(new URL('../src/objectives.ts', import.meta.url), 'utf8');
const aiSrc = readFileSync(new URL('../src/ai.ts', import.meta.url), 'utf8');
const sc = SCENARIOS.find(s => s.id === 'posada');

test('posada data: tagged clearable barricades segment the pass, king behind them', () => {
  const bars = sc.features.filter(f => f.tag === 'barricade');
  console.log(`[posada bars] ${bars.map(f => `${f.label}@z=${f.z},w=${f.w},hp=${f.hp}`).join(' | ')}`);
  assert.ok(bars.length >= 3, 'north exit + mid-pass abatis + south entry');
  assert.ok(bars.every(f => f.kind === 'fence' && f.hp > 0 && f.w >= 36),
    'every barricade carries explicit HP and spans the track');
  const king = sc.units.find(u => u.def === 'kingGuard');
  const exitZ = sc.objective.z;
  const between = bars.filter(f =>
    (f.z - king.z) * Math.sign(exitZ - king.z) > 0 &&
    Math.abs(f.z - king.z) < Math.abs(exitZ - king.z));
  assert.ok(between.length >= 2,
    `king must clear through >=2 barricades to escape, got ${between.length}`);
  // Objective text states the 60% rule to both players.
  assert.match(sc.objective.textA, /60%/);
  assert.match(sc.objective.textB, /60%/);
});

test('barricade work: foot halted at the trees clears by HP, horse cannot', () => {
  assert.equal(move.isBarricadeFeature({ kind: 'fence', tag: 'barricade' }), true);
  assert.equal(move.isBarricadeFeature({ kind: 'fence' }), false, 'plain fences stay fences');
  assert.equal(move.isBarricadeFeature({ kind: 'wall', tag: 'barricade' }), false);
  // One formed foot unit (~60 men) needs tens of seconds, not 1-2s.
  const hp = 900;
  const rate = move.barricadeClearRate([{ men: 60, mounted: false, missile: false }]);
  console.log(`[posada work] 60 foot clear rate=${rate.toFixed(2)} hp/s, ${hp}hp=${(hp / rate).toFixed(0)}s`);
  assert.ok(hp / rate >= 45 && hp / rate <= 150, 'single-unit clear is a real halt');
  // Mounted troops (the king, knights) cannot clear felled trees.
  assert.equal(move.barricadeClearRate([{ men: 36, mounted: true, missile: false }]), 0);
  // More hands help but with diminishing returns (frontage at the trees).
  const two = move.barricadeClearRate([
    { men: 60, mounted: false, missile: false },
    { men: 60, mounted: false, missile: false }]);
  assert.ok(two > rate && two < rate * 2, 'second unit helps, frontage caps it');
  // Work step: HP falls only while workers are present; destroyed at 0.
  let step = move.barricadeWorkStep(hp, [], 10);
  assert.equal(step.hp, hp, 'no workers, no clearing');
  assert.equal(step.destroyed, false);
  step = move.barricadeWorkStep(10, [{ men: 60, mounted: false, missile: false }], 10);
  assert.equal(step.hp, 0);
  assert.equal(step.destroyed, true);
});

test('barricade geometry: worker must be at the face, on the approach side', () => {
  const bar = { x: 0, z: -40, w: 40, d: 3 };
  assert.equal(move.barricadeWorkerAt(bar, 0, -28), true, 'foot at the south face');
  assert.equal(move.barricadeWorkerAt(bar, 0, -52), true, 'foot at the north face');
  assert.equal(move.barricadeWorkerAt(bar, 0, 0), false, '40m away is not clearing');
  assert.equal(move.barricadeWorkerAt(bar, 60, -40), false, 'off the flank is not clearing');
});

test('defile pace: column and king slowed in the pass, routers exempt', () => {
  const col = move.defileSpeedFactor({ scenarioId: 'posada', plan: 'column', routing: false });
  const king = move.defileSpeedFactor({ scenarioId: 'posada', plan: 'escape', routing: false });
  console.log(`[posada pace] column x${col} king x${king}`);
  assert.ok(col <= 0.65 && col > 0.3, 'column marches at defile pace');
  assert.ok(king <= 0.5 && king > 0.2, 'king cannot gallop the defile');
  assert.equal(move.defileSpeedFactor({ scenarioId: 'posada', plan: 'column', routing: true }), 1,
    'routers still flee at full pace');
  assert.equal(move.defileSpeedFactor({ scenarioId: 'posada', plan: 'ambush', routing: false }), 1,
    'Wallachian ambushers on their own paths are not slowed');
  assert.equal(move.defileSpeedFactor({ scenarioId: 'hastings', plan: 'column', routing: false }), 1,
    'other battles untouched');
});

test('escape adjudication: 60% Hungarian casualties beats a king escape', () => {
  const base = { kingEscaped: true, kingDead: false, initialB: 367,
    fightingB: 200, battleTime: 320 };
  // King out with the army mostly intact: Hungary wins (historical shape
  // is king out, army wrecked - but wrecked now has a number).
  assert.equal(obj.escapeOutcome({ ...base, aliveB: 200 }), 'b');
  // Exactly 60% casualties (alive = 40%): Wallachia wins even though out.
  assert.equal(obj.escapeOutcome({ ...base, aliveB: Math.floor(367 * 0.4) }), 'a');
  assert.equal(obj.escapeOutcome({ ...base, aliveB: 100 }), 'a');
  // Casualty rule fires before the escape: mid-pass, threshold crossed.
  assert.equal(obj.escapeOutcome({ ...base, kingEscaped: false, aliveB: 140 }), 'a');
  assert.equal(obj.escapeOutcome({ ...base, kingEscaped: false, aliveB: 200 }), null);
  // King dead / column destroyed / timeout still Wallachia.
  assert.equal(obj.escapeOutcome({ ...base, kingEscaped: false, kingDead: true, aliveB: 300 }), 'a');
  assert.equal(obj.escapeOutcome({ ...base, kingEscaped: false, aliveB: 300, fightingB: 40 }), 'a');
  assert.equal(obj.escapeOutcome({ ...base, kingEscaped: false, aliveB: 300, battleTime: 900 }), 'a');
  assert.equal(obj.ESCAPE_CASUALTY_WIN_FRAC, 0.6);
});

test('wiring: barricades block movement, clearing runs, commander hook untouched', () => {
  assert.ok(moveSrc.includes('isBarricadeFeature'), 'movement reads the barricade tag');
  assert.ok(moveSrc.includes('updateBarricades'), 'clearing work runs in movement');
  assert.ok(moveSrc.includes('defileSpeedFactor'), 'defile pace applied in movement');
  assert.ok(objSrc.includes('escapeOutcome'), 'objectives adjudicate via the pure core');
  // Commander integration preserved exactly: hook call still present.
  assert.ok(aiSrc.includes('if (commanderTick(u, knownEnemy)) return;'),
    'commander hook exact');
});
