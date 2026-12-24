// AI/objective root-cause fixes (balance2 documented engine bugs):
// 1. Posada escape: objective check was genB.z < -150 strict while the
//    escape AI ordered the king TO objective z and arrival tolerance
//    stopped him ~2m short, intact, and army-rout adjudication stole
//    the escape win. Data workaround moved the objective to -158 and
//    the king was out in 36-38s. Fix: exit-zone semantics (corridor +
//    line with stop-margin) in objectives.ts, AI drives THROUGH the
//    exit, king marches with the column until the breakout leg.
// 2. Targoviste raid: raid AI ordered exit south z=+168 through the
//    camp while objectives checked Vlad out north z<-152; raiders
//    milled and won at dawn. Fix: exit defined once in objective data,
//    AI exit vector derived from it (Gales second force, tagged
//    exitSouth, retires south and never crosses the camp).
// 3. Calugareni/Sarmizegetusa non-resolution: checkWithdraw phase 2
//    (withdraw) was never executed by any AI plan, and capture
//    assaults could trickle casualties forever under the zero-
//    casualty anti-stall clock. Fix: objective-commit escalation.
// Pure cores are extracted exactly as the game runs them (ai.ts /
// objectives.ts cannot be imported by node), same pattern as
// tests/ai-stall.test.mjs. Wiring is asserted as a static contract.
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

const ai = extract('../src/ai.ts',
  '// === PURE OBJECTIVE CORE BEGIN ===', '// === PURE OBJECTIVE CORE END ===');
const obj = extract('../src/objectives.ts',
  '// === PURE EXIT CORE BEGIN ===', '// === PURE EXIT CORE END ===');
const aiSrc = readFileSync(new URL('../src/ai.ts', import.meta.url), 'utf8');
const objSrc = readFileSync(new URL('../src/objectives.ts', import.meta.url), 'utf8');
const sc = (id) => SCENARIOS.find(s => s.id === id);

test('escape: unit reaching the exit zone triggers, 2m stop-short included', () => {
  const exit = { x: 0, z: -150, r: 26 }; // Posada spec exit (0,-150) r=26
  // The documented bug position: king halted intact at z=-148.
  assert.equal(obj.exitReached(0, -148, exit, -1), true, 'stop-short at the line counts');
  assert.equal(obj.exitReached(0, -150, exit, -1), true, 'on the line');
  assert.equal(obj.exitReached(0, -170, exit, -1), true, 'driven through');
  assert.equal(obj.exitReached(20, -155, exit, -1), true, 'inside corridor r=26');
  // Not yet out: still in the pass, or out over the cliffs off-corridor.
  assert.equal(obj.exitReached(0, -140, exit, -1), false, '10m short is not out');
  assert.equal(obj.exitReached(0, -124, exit, -1), false,
    'zone edge (r from centre) alone is not out: exit block stands there');
  assert.equal(obj.exitReached(60, -160, exit, -1), false, 'off-corridor is not the exit');
  assert.equal(obj.exitReached(0, 66, exit, -1), false, 'king start is not out');
});

test('escape AI drives through the exit, never stops at it', () => {
  const dest = ai.exitDriveThrough({ x: 0, z: -150, r: 26 }, -1);
  assert.ok(dest.z < -150 - 20, `drive-through dest z=${dest.z} is past the line`);
  assert.equal(dest.x, 0);
  // Arrival tolerance (~2m) at the drive-through point still crosses.
  assert.equal(obj.exitReached(dest.x, dest.z + 2, { x: 0, z: -150, r: 26 }, -1), true);
  assert.ok(aiSrc.includes('exitDriveThrough'), 'ai.ts escape plan uses drive-through');
  assert.ok(!aiSrc.includes("orderMove(u, obj.x ?? 0, obj.z ?? -162"),
    'old stop-at-objective escape order gone');
});

test('escape pace: king marches with the column, runs the breakout leg', () => {
  // King starts 216m from the exit; sprinting from t=0 gave 36-38s.
  assert.equal(ai.escapeRun(216), false, 'column pace deep in the pass');
  assert.equal(ai.escapeRun(90), false, 'still with the column at 90m out');
  assert.equal(ai.escapeRun(85), true, 'breakout leg runs');
  assert.equal(ai.escapeRun(30), true, 'final leg runs');
});

test('raid: AI exit vector matches the objective exit side', () => {
  const s = sc('targoviste');
  assert.ok(s.objective.exitZ !== undefined, 'raid exit defined in objective data');
  assert.ok(s.objective.exitZ < -140, `Vlad exits north, exitZ=${s.objective.exitZ}`);
  assert.equal(ai.raidExitDir(s.objective, ''), -1, 'main raid force exits north');
  assert.equal(ai.raidExitDir(s.objective, 'general'), -1, 'Vlad exits north');
  assert.equal(ai.raidExitDir(s.objective, 'exitSouth'), 1,
    'Gales second force retires south, its entry side');
  // Objective check and AI order use the same exit definition.
  const regSrc = readFileSync(new URL('../src/data/registry.ts', import.meta.url), 'utf8');
  assert.ok(regSrc.includes('objective.exitZ = -out.objective.exitZ'),
    'flipNS mirrors exitZ with the rest of the objective');
  assert.ok(objSrc.includes('exitReached') && objSrc.includes('exitZ'),
    'objectives.ts raid check reads objective exitZ');
  assert.ok(!objSrc.includes('vlad.z < -152'), 'hardcoded raid exit line gone');
  assert.ok(!aiSrc.includes('orderMove(u, u.x*.6, 168'),
    'old south-through-the-camp raid exit order gone');
  // Vlad ordered through the exit line triggers the objective.
  const exit = { x: s.objective.exitX ?? 0, z: s.objective.exitZ, r: s.objective.exitR ?? 120 };
  const dest = ai.exitDriveThrough(exit, -1);
  assert.equal(obj.exitReached(dest.x, dest.z + 2, exit, -1), true);
  assert.equal(obj.exitReached(-60, -138, exit, -1), false, 'Vlad start is not out');
});

test('raid leaving is objective-aware, not alarm-alone', () => {
  // Alarm saturates ~15s after first contact (melee +7/s, volleys +3);
  // alarm>78 ordered Vlad out at 22-23s with score 0 (obs1 seeds 1-2),
  // a failed raid by the objective's own check.
  assert.equal(ai.raidLeaving(100, false, 0, 23), false, 'full alarm early: press on');
  assert.equal(ai.raidLeaving(100, false, 1.0, 90), false, 'some burning, not enough');
  assert.equal(ai.raidLeaving(40, true, 3, 60), true, 'tent struck: out');
  assert.equal(ai.raidLeaving(80, false, ai.RAID_SCORE_WIN, 80), true, 'score met: out');
  assert.equal(ai.raidLeaving(100, false, 0.6, ai.RAID_DEADLINE_S), true,
    'deadline under full alarm: out before destruction');
  assert.equal(ai.raidLeaving(50, false, 0.6, ai.RAID_DEADLINE_S + 60), false,
    'camp not fully alarmed: keep burning');
  assert.ok(objSrc.includes('raidScore >= 2.2'),
    'RAID_SCORE_WIN matches the objectives.ts win threshold');
  assert.ok(!aiSrc.includes('G.alarm > 78'), 'alarm-alone raid exit gone');
});

test('withdrawn count is a line crossing, not the marker corridor', () => {
  // Calugareni objective (-60,-138) r=40 is the marker; Kiraly reserve
  // withdraws NW at x=-150/-112. Corridor counting left 204 men
  // uncounted and the battle adjudicated at 780s (obs1 seed1).
  const line = { x: -60, z: -138, r: 10000 };
  assert.equal(obj.exitReached(-150, -145, line, -1), true, 'Kiraly NW counts');
  assert.equal(obj.exitReached(90, -140, line, -1), true, 'east wing counts');
  assert.equal(obj.exitReached(-60, -120, line, -1), false, 'not yet across');
  assert.ok(objSrc.includes('r: 10000'), 'objectives.ts withdrawn check is line-wide');
});

test('objective-commit: synthetic stall eventually commits', () => {
  // checkWithdraw: withdraw phase is executed, not just announced.
  assert.equal(ai.objectiveCommit('checkWithdraw', 200, 0), 'none');
  assert.equal(ai.objectiveCommit('checkWithdraw', 300, 1), 'none', 'countercharge phase fights');
  assert.equal(ai.objectiveCommit('checkWithdraw', 361, 2), 'withdraw');
  assert.equal(ai.objectiveCommit('checkWithdraw', 700, 2), 'withdraw');
  // capture: trickle casualties keep the zero-casualty clock at level 0
  // forever, so the assault commits on a deadline instead.
  assert.equal(ai.objectiveCommit('capture', 300, 0), 'none');
  assert.equal(ai.objectiveCommit('capture', ai.CAPTURE_COMMIT_S, 0), 'assault');
  assert.equal(ai.objectiveCommit('capture', 899, 0), 'assault');
  assert.equal(ai.objectiveCommit('captureHold', 800, 0), 'none',
    'captureHold resolves on its hold timer; no deadline assault');
  // Battles whose shape is holding/surviving are never dragged off it.
  for (const t of ['rout', 'survive', 'escape', 'raid'])
    assert.equal(ai.objectiveCommit(t, 800, 2), 'none', `${t} never objective-commits`);
  assert.ok(aiSrc.includes('objectiveCommit'), 'ai.ts wires objective-commit');
});

test('adjudication: generic collapse cannot pre-empt the objective', () => {
  // Balance2: army-rout adjudication stole a king halted at the exit.
  // The objective switch must run before generic collapse in
  // checkObjectives, so an escape/raid/withdraw reached this tick wins.
  const fn = objSrc.slice(objSrc.indexOf('export function checkObjectives'));
  const switchAt = fn.indexOf('switch (o.type)');
  const collapseAt = fn.indexOf('// Army-rout collapse adjudication (after');
  assert.ok(switchAt > 0 && collapseAt > switchAt,
    'objective switch precedes army-rout collapse adjudication');
});
