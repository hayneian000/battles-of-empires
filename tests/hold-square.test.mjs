// Issue #31: siege win rule. The old capture objective gave the win
// at 900s to the side with more men, so an idle attacker (who starts
// with more) won 3/3. holdSquare: attacker must hold the square with
// clearly more formed, steady men for 90s; contested pauses; leaving
// drains; at the time limit the defender wins whatever the numbers.
// Pure core extracted exactly as the game runs it (objectives.ts
// cannot be imported by node), same pattern as ai-objective.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { OBJECTIVE_TYPES, validateMap } from '../src/data/map-format.ts';
import { collapseThreshold } from '../src/command.ts';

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
const hs = extract('../src/objectives.ts',
  '// === PURE HOLD SQUARE CORE BEGIN ===', '// === PURE HOLD SQUARE CORE END ===');
const objSrc = readFileSync(new URL('../src/objectives.ts', import.meta.url), 'utf8');
const typesSrc = readFileSync(new URL('../src/data/types.ts', import.meta.url), 'utf8');

const step = (state, attacker, defender, dt = 1, battleTime = 100, timeLimit = 900) =>
  hs.holdSquareStep(state, { attacker, defender, dt, battleTime, timeLimit });
const run = (state, attacker, defender, seconds, startT = 100) => {
  let s = state, out;
  for (let t = 0; t < seconds; t++) { out = step(s, attacker, defender, 1, startT + t); s = out; }
  return out;
};

test('idle attacker loses at the time limit, numbers do not matter', () => {
  // Nobody in the square for the whole battle: defender wins at 900s
  // even though the attacker starts (and stays) the larger army.
  const out = run({ timer: 0, phase: 'idle' }, 0, 0, 10, 895);
  assert.equal(out.winner, 'b');
  assert.equal(out.timer, 0);
});

test('a clean 90s hold wins, 89s does not', () => {
  const at89 = run({ timer: 0, phase: 'idle' }, 120, 20, 89);
  assert.equal(at89.winner, null);
  assert.equal(Math.round(at89.timer), 89);
  const at90 = step(at89, 120, 20, 1, 189);
  assert.equal(at90.winner, 'a');
});

test('countdown starts with an event and text shows seconds left', () => {
  const out = step({ timer: 0, phase: 'idle' }, 120, 20);
  assert.equal(out.event, 'started');
  assert.equal(out.phase, 'holding');
  assert.match(hs.holdSquareText(out), /89s left/);
});

test('contested square pauses the countdown', () => {
  const holding = run({ timer: 0, phase: 'idle' }, 120, 20, 30);
  const contested = run(holding, 120, 100, 20, 130);
  assert.equal(contested.phase, 'contested');
  assert.equal(Math.round(contested.timer), 30, 'timer frozen while both sides are really there');
  assert.equal(contested.winner, null);
  assert.match(hs.holdSquareText(contested), /paused/);
  // Driving the defender down resumes from where it paused.
  const resumed = run(contested, 120, 20, 60, 150);
  assert.equal(resumed.winner, 'a');
});

test('leaving or being driven out drains the countdown', () => {
  const holding = run({ timer: 0, phase: 'idle' }, 120, 20, 40);
  const left = run(holding, 0, 20, 15, 140);
  assert.equal(left.phase, 'draining');
  assert.equal(Math.round(left.timer), 25);
  const drivenOut = run(holding, 30, 120, 10, 140);
  assert.equal(Math.round(drivenOut.timer), 30);
  const empty = run(holding, 0, 0, 45, 140);
  assert.equal(empty.timer, 0);
  assert.equal(empty.phase, 'idle');
});

test('scattered, routing, wavering and unformed men do not count', () => {
  const unit = (over) => ({ side: 'a', state: 'steady', morale: 70, formed: true,
    alive: 64, inSquare: 64, ...over });
  assert.equal(hs.holdSquareCount([unit({})], 'a'), 64, 'formed steady regiment counts');
  assert.equal(hs.holdSquareCount([unit({ inSquare: 6 })], 'a'), 0,
    'a few men ahead of their regiment do not');
  assert.equal(hs.holdSquareCount([unit({ state: 'routing' })], 'a'), 0);
  assert.equal(hs.holdSquareCount([unit({ state: 'wavering', morale: 30 })], 'a'), 0);
  assert.equal(hs.holdSquareCount([unit({ formed: false })], 'a'), 0,
    'still forming up does not count');
  assert.equal(hs.holdSquareCount([unit({ side: 'b' })], 'a'), 0, 'other side');
});

test('a token force in the square does not start the countdown', () => {
  const out = run({ timer: 0, phase: 'idle' }, 30, 0, 120);
  assert.equal(out.timer, 0);
  assert.equal(out.winner, null);
});

test('wiring: objective type, text and toasts are in the game', () => {
  assert.match(typesSrc, /'holdSquare'/, 'ObjectiveDef knows holdSquare');
  assert.match(objSrc, /case 'holdSquare'/, 'checkObjectives handles it');
  assert.match(objSrc, /holdSquareText/, 'objective text shows the countdown');
  assert.match(objSrc, /countdown (starts|has started)/i, 'start toast');
  assert.match(objSrc, /countdown paused/i, 'pause toast');
  assert.match(objSrc, /countdown (is )?lost/i, 'lost toast');
  // Old capture rule untouched: idle-attacker adjudication stays only
  // where it already was (old siege / Plevna unchanged, per issue).
  assert.match(objSrc, /o\.type==='capture' && G\.battleTime > 900/);
});

test('killing defenders never makes the countdown worse (review #99)', () => {
  // 65 attackers, 60s already held, 10 more seconds at each defender
  // count from 50 down to 0. The timer must never drop as defenders
  // fall: pause while the attacker is really there without a clear
  // lead, run once the lead is clear. It must never drain - the
  // attacker has not left or been driven out.
  let prev = -Infinity;
  for (let defender = 50; defender >= 0; defender--) {
    const out = run({ timer: 60, phase: 'holding' }, 65, defender, 10);
    assert.ok(out.timer >= prev,
      `65v${defender}: timer ${out.timer} worse than 65v${defender + 1} (${prev})`);
    assert.ok(out.timer >= 60, `65v${defender}: drained to ${out.timer}`);
    assert.notEqual(out.phase, 'draining', `65v${defender} draining`);
    prev = out.timer;
  }
  // The exact review case: 65v44 pauses, it does not say "Square lost".
  const at44 = run({ timer: 60, phase: 'holding' }, 65, 44, 10);
  assert.equal(at44.phase, 'contested');
  assert.equal(Math.round(at44.timer), 60);
  assert.match(hs.holdSquareText(at44), /paused/);
  // Attacker present but outnumbered also pauses (not driven out).
  const outnumbered = run({ timer: 60, phase: 'holding' }, 65, 100, 10);
  assert.equal(outnumbered.phase, 'contested');
  assert.equal(Math.round(outnumbered.timer), 60);
  // Below a real force the attacker has effectively left: drains.
  const gone = run({ timer: 60, phase: 'holding' }, 44, 0, 10);
  assert.equal(gone.phase, 'draining');
  assert.equal(Math.round(gone.timer), 50);
});

test('map checker accepts holdSquare and requires its x/z', () => {
  assert.ok(OBJECTIVE_TYPES.includes('holdSquare'),
    'OBJECTIVE_TYPES knows holdSquare');
  const map = {
    format: 'boe-map', version: 1, id: 'hold-square-test',
    title: 'Hold Square Test', year: '1800', era: 'test',
    factions: {
      a: { name: 'A', commander: 'A', banner: 'a', color: 0x111111 },
      b: { name: 'B', commander: 'B', banner: 'b', color: 0x222222 },
    },
    weather: 'clear', terrainKind: 'fields', fogDensity: 0, sunAngle: 0,
    features: [], zones: [],
    deploymentZones: [
      { side: 'a', x: 0, z: 100, w: 100, d: 40 },
      { side: 'b', x: 0, z: -100, w: 100, d: 40 },
    ],
    objective: { type: 'holdSquare', textA: 'Hold it', textB: 'Stop them',
      x: 0, z: -40, r: 30, seconds: 900 },
  };
  const ok = validateMap(map);
  assert.deepEqual(ok.errors, [], `holdSquare map refused: ${ok.errors.join('; ')}`);
  // Without x/z checkObjectives would skip the rule (incl. time limit),
  // so the checker must refuse it, same as capture.
  const noPoint = structuredClone(map);
  delete noPoint.objective.x; delete noPoint.objective.z;
  const bad = validateMap(noPoint);
  assert.ok(bad.errors.some(e => /holdSquare needs x\/z/.test(e)),
    `missing x/z not refused: ${bad.errors.join('; ') || 'no errors'}`);
});

test('holdSquare army-break thresholds mirror the old siege (capture)', () => {
  // Decision (review #99): holdSquare replaces the capture siege, so
  // it keeps capture's break points - 17% attackers / 19% defenders
  // still fighting - not the 25% default.
  assert.equal(collapseThreshold('holdSquare', 'a'), 0.17);
  assert.equal(collapseThreshold('holdSquare', 'b'), 0.19);
  assert.equal(collapseThreshold('holdSquare', 'a'),
    collapseThreshold('capture', 'a'));
  assert.equal(collapseThreshold('holdSquare', 'b'),
    collapseThreshold('capture', 'b'));
});
