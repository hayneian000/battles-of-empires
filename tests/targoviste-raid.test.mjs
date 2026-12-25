// Targoviste raid shape (Dec 25 tuning, Ian: exception 2-4 min median,
// raiders fight through pickets and the waking camp to the sultan's
// tent, not ride straight; staged alarm + distance/blockers, no unit
// slowing, no new timer; Wallachia 40-60% AI-vs-AI over 20 seeds).
// Baseline at c58533d (commander custom-only): see
// docs/qa/targoviste-dec25.md. Root causes pinned here:
//  - pickets sat south (z=74) behind the camp, awake but irrelevant to
//    a north raid; the guard-line stakes gap was 43m wide directly in
//    front of the sultan's tent with nobody standing in it;
//  - alarm saturated in ~12s of contact (melee +7/s per contact pair),
//    so the 25/50/75 waking waves were not staged in time;
//  - raid AI ordered every raider straight to the tent area and only
//    fought the sultan himself; tents burned by proximity even while
//    the raider beside them was in melee with the guard.
// Pure cores extracted exactly as run; wiring asserted statically.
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
const combatSrc = readFileSync(new URL('../src/combat.ts', import.meta.url), 'utf8');
const sc = SCENARIOS.find(s => s.id === 'targoviste');
const stakes = sc.features.filter(f => f.kind === 'stakes')
  .sort((a, b) => a.x - b.x);
const gap = stakes.length === 2
  ? { lo: stakes[0].x + stakes[0].w / 2, hi: stakes[1].x - stakes[1].w / 2 }
  : null;

test('pickets stand north of the guard line, awake, covering the gap', () => {
  const pickets = sc.units.find(u => (u.name || '').includes('Camp pickets'));
  assert.ok(pickets, 'pickets in order of battle');
  assert.equal(pickets.plan, 'screen', 'screen plan = alarm wave 0, awake');
  assert.ok(pickets.z < stakes[0].z,
    `pickets z=${pickets.z} north of guard line z=${stakes[0].z} (was south z=74)`);
  assert.ok(pickets.x > gap.lo - 20 && pickets.x < gap.hi + 20,
    `pickets x=${pickets.x} cover gap ${gap.lo}..${gap.hi}`);
});

test('guard line gap is a funnel with infantry blockers on both flanks', () => {
  assert.ok(gap && gap.hi - gap.lo <= 24,
    `stakes gap ${gap && (gap.hi - gap.lo)}m wide (was 43m, straight at the tent)`);
  assert.ok(sc.objective.x > gap.lo && sc.objective.x < gap.hi + 10,
    'gap still leads to the grand-tent area, not a sealed wall');
  const blockers = sc.units.filter(u => u.side === 'b' && u.plan === 'hold'
    && Math.abs(u.z - stakes[0].z) <= 14);
  assert.ok(blockers.length >= 2,
    `camp infantry on the guard line: ${blockers.map(u => u.name || u.def)}`);
  assert.ok(blockers.some(u => u.x < gap.lo), 'west flank blocker');
  assert.ok(blockers.some(u => u.x > gap.hi), 'east flank blocker');
  // Reserve cavalry close enough to intercept the north exit once awake.
  const sipahi = sc.units.filter(u => u.def === 'sipahi');
  for (const s of sipahi)
    assert.ok(Math.hypot(s.x - sc.objective.x, s.z - sc.objective.z) <= 105,
      `sipahi at ${s.x},${s.z} within intercept distance of the tent`);
});

test('alarm gains stage the waking waves in time, not seconds', () => {
  // Pure rates: a single melee contact must not saturate the meter.
  assert.ok(obj.ALARM_MELEE_PER_S <= 0.6,
    `melee alarm ${obj.ALARM_MELEE_PER_S}/s per contact (was 7)`);
  assert.ok(obj.ALARM_ENGAGED_PER_S <= 0.4,
    `engaged alarm ${obj.ALARM_ENGAGED_PER_S}/s (was 1.25)`);
  assert.ok(obj.ALARM_VOLLEY <= 1, `volley alarm ${obj.ALARM_VOLLEY} (was 3)`);
  // Time for one contact + engaged tick to wake each wave from 0:
  // guard (25) is a fight, infantry (50) and reserve (75) come later
  // still - staging by distance/blockers, no timer added.
  const rate = obj.ALARM_MELEE_PER_S + obj.ALARM_ENGAGED_PER_S;
  assert.ok(25 / rate >= 25, `guard wakes after >=25s of one contact (${(25 / rate).toFixed(0)}s)`);
  assert.ok(75 / rate >= 75, `reserve wakes after >=75s of one contact (${(75 / rate).toFixed(0)}s)`);
  // Wiring: combat.ts Targoviste alarm lines use the staged rates.
  // Literals there, not an import: objectives.ts imports combat.ts
  // (spawnParticles), so combat importing the constants back would
  // close a cycle. This test pins the literals to the constants.
  assert.ok(!combatSrc.includes('G.alarm + dt*7'), 'melee +7/s alarm gone');
  assert.ok(combatSrc.includes(`G.alarm + dt*${obj.ALARM_MELEE_PER_S}`),
    'combat melee alarm literal matches ALARM_MELEE_PER_S');
  assert.ok(combatSrc.includes(`G.alarm + (w.smoke>0 ? 2 : ${obj.ALARM_VOLLEY})`),
    'combat volley alarm literal matches ALARM_VOLLEY');
  assert.ok(objSrc.includes('ALARM_ENGAGED_PER_S'), 'objectives reads staged engaged rate');
});

test('raiders fight blockers on the way in, not ride past them', () => {
  // Blocker = enemy close ahead of the raider (between raider and the
  // tent, or guarding it). Leaving raiders and distant/south camp
  // units do not divert the raid.
  assert.equal(ai.raidBlocker(30, false, -70, -55), true,
    'guard-line infantry ahead: fight');
  assert.equal(ai.raidBlocker(44, false, -68, -55), true, 'sultan guard at tent: fight');
  assert.equal(ai.raidBlocker(80, false, -70, -55), false, 'too far: press on');
  assert.equal(ai.raidBlocker(30, true, -70, -55), false,
    'leaving: ride out, do not turn back for blockers');
  assert.equal(ai.raidBlocker(30, false, 40, -55), false,
    'deep-south camp unit behind the tent does not pull raiders south');
  assert.ok(aiSrc.includes('raidBlocker('), 'raid plan wires blocker engagement');
});

test('pickets delay: shoot, fall back to the guard line, then hunt', () => {
  assert.equal(ai.picketAction(90, 0), 'hold', 'no raider in reach: watch');
  assert.equal(ai.picketAction(70, 10), 'shoot', 'raiders closing: horse-archer fire');
  assert.equal(ai.picketAction(25, 10), 'fallback',
    'raiders on top of them: fall back to the guard line, not flee the camp');
  assert.equal(ai.picketAction(70, 80), 'hunt',
    'camp awake: pickets join the hunt');
  assert.ok(aiSrc.includes('picketAction('), 'targoviste dispatch wires pickets');
});

test('tents burn fast unengaged, slow in melee: clear the guard first', () => {
  // V1 observer seeds 1-8: tent struck only 2/8, Wallachia 2/8 -
  // unengaged-only burning was too hard under the tent guard.
  // Engaged raiders still set fires, at a third of the rate.
  assert.equal(obj.raidBurnRate([{ engaged: false }]), 1);
  assert.ok(obj.raidBurnRate([{ engaged: true }]) > 0
    && obj.raidBurnRate([{ engaged: true }]) <= 0.4,
    'raider in melee burns slowly, not at full rate');
  assert.equal(obj.raidBurnRate([{ engaged: true }, { engaged: false }]), 1,
    'a second raider through the guard burns at full rate');
  assert.equal(obj.raidBurnRate([]), 0);
  assert.ok(objSrc.includes('raidBurnRate('), 'raid burn check wires the pure core');
});
