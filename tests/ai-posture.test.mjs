// AI posture (lane Q passivity): AI attacks by default - even terms
// or designated attacker - and only a scenario-designated defender
// holds ground. Pure cores extracted from ai.ts exactly as the game
// runs them; wiring asserted as static contract (ai.ts cannot be
// imported by node). Live proof: scripts/qa-idle-player.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { ALL_SCENARIOS } from './data-helper.mjs';
import { SIEGE, customBattleScenario } from '../src/data/custom.ts';

function extract(beginMark, endMark) {
  const src = readFileSync(new URL('../src/ai.ts', import.meta.url), 'utf8');
  const begin = src.indexOf(beginMark), end = src.indexOf(endMark);
  assert.ok(begin > 0 && end > begin, `pure core markers ${beginMark}`);
  const js = ts.transpileModule(src.slice(begin, end), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  new Function('module', 'exports', js)(mod, mod.exports);
  return mod.exports;
}
const posture = extract('// === PURE POSTURE CORE BEGIN ===',
  '// === PURE POSTURE CORE END ===');
const stall = extract('// === PURE ANTI-STALL CORE BEGIN ===',
  '// === PURE ANTI-STALL CORE END ===');
const aiSrc = readFileSync(new URL('../src/ai.ts', import.meta.url), 'utf8');
const debugSrc = readFileSync(new URL('../src/debug.ts', import.meta.url), 'utf8');

test('every scenario is designated; unknown scenarios attack by default', () => {
  const { postureOf, SCENARIO_POSTURE } = posture;
  const ids = [...ALL_SCENARIOS.map(s => s.id), SIEGE.id,
    customBattleScenario(1, 0, false, 1).id];
  for (const id of ids) {
    assert.ok(SCENARIO_POSTURE[id], `${id} designated in SCENARIO_POSTURE`);
    for (const side of ['a', 'b'])
      assert.ok(['attacker', 'defender', 'even'].includes(postureOf(id, side)),
        `${id}/${side} posture valid`);
    // Never both defensive: somebody has to make the battle.
    assert.ok(!(postureOf(id, 'a') === 'defender'
      && postureOf(id, 'b') === 'defender'), `${id} not both defender`);
  }
  // Decision: defensive only when scenario-designated. A future or
  // imported battle with no designation is even terms - both attack.
  assert.equal(postureOf('some-future-battle', 'a'), 'even');
  assert.equal(postureOf('some-future-battle', 'b'), 'even');
  assert.equal(postureOf('arena', 'a'), 'even');
});

test('designations match the authored battle shapes', () => {
  const { postureOf } = posture;
  // Ridge / stakes / works / marsh / camp defenders hold; the other
  // side must come and get them.
  const defender = {
    sarmizegetusa: 'b', posada: 'a', rovine: 'a', targoviste: 'b',
    vaslui: 'a', calugareni: 'a', plevna: 'b', hastings: 'a',
    crecy: 'a', grunwald: 'b', agincourt: 'a', siege: 'b',
  };
  for (const [id, side] of Object.entries(defender)) {
    assert.equal(postureOf(id, side), 'defender', `${id}/${side} defender`);
    assert.equal(postureOf(id, side === 'a' ? 'b' : 'a'), 'attacker',
      `${id} other side attacker`);
  }
  // Even terms: both armies attack (Bannockburn relief vs schiltrons,
  // 1700s line of battle).
  for (const id of ['bannockburn', 'custom'])
    for (const side of ['a', 'b'])
      assert.equal(postureOf(id, side), 'even', `${id}/${side} even`);
});

test('pressure: defender never dragged off ground, attacker commits at L1', () => {
  const { pressureAction } = stall;
  // Designated defender: no anti-stall advance/sally at any level -
  // an idle attacker cannot win by waiting for the ridge to empty.
  for (const plan of ['hold', 'defend', 'wall', 'advance', 'flank',
    'reserve', 'counterattack', 'screen', 'skirmish'])
    for (const level of [1, 2])
      assert.equal(pressureAction(plan, level, false, 'defender'), 'none',
        `defender ${plan} L${level}`);
  // Attacker/even: hold/defend plans are line troops, they advance
  // with the army at L1 instead of waiting for a second lull.
  for (const p of ['attacker', 'even']) {
    assert.equal(pressureAction('hold', 1, false, p), 'advance', `${p} hold L1`);
    assert.equal(pressureAction('defend', 1, false, p), 'advance', `${p} defend L1`);
    assert.equal(pressureAction('advance', 1, false, p), 'advance', `${p} advance L1`);
    assert.equal(pressureAction('wall', 2, false, p), 'sally', `${p} wall L2`);
  }
  // Objective-movement plans and generals stay exempt for everyone.
  for (const plan of ['ambush', 'raid', 'escape', 'column', 'decoy'])
    for (const p of ['attacker', 'defender', 'even'])
      assert.equal(pressureAction(plan, 2, false, p), 'none', `${p} ${plan}`);
  assert.equal(pressureAction('advance', 2, true, 'attacker'), 'none');
});

test('combined-arms commit: reserve and flank feed in on a clock', () => {
  const { commitTimeS, reserveAttackCommits, flankAttackCommits } = posture;
  assert.ok(commitTimeS('hard', false) < commitTimeS('normal', false));
  assert.ok(commitTimeS('normal', false) < commitTimeS('easy', false));
  assert.equal(commitTimeS('hard', true), commitTimeS('normal', false),
    'observer is even terms');
  const t = commitTimeS('normal', false);
  // Reserve: second wave on the clock even if the line is still
  // shooting; sooner if friends are engaged or enemy is close.
  assert.equal(reserveAttackCommits(false, false, t - 1, 'normal', false, 200), false);
  assert.equal(reserveAttackCommits(false, false, t, 'normal', false, 200), true);
  assert.equal(reserveAttackCommits(false, true, 5, 'normal', false, 200), true);
  assert.equal(reserveAttackCommits(true, false, 5, 'normal', false, 200), true,
    'latched');
  // Flank cavalry: waits for the line to pin or the target to waver,
  // but the clock commits it - no orbiting a flank point all battle.
  assert.equal(flankAttackCommits(false, false, false, 160, t - 1, 'normal', false), false);
  assert.equal(flankAttackCommits(false, false, false, 160, t, 'normal', false), true);
  assert.equal(flankAttackCommits(false, true, false, 160, 5, 'normal', false), true,
    'line engaged pins, cavalry goes');
  assert.equal(flankAttackCommits(false, false, true, 160, 5, 'normal', false), true,
    'wavering target is the cavalry moment');
  assert.equal(flankAttackCommits(false, false, false, 90, 5, 'normal', false), true,
    'close target');
});

test('defender counterpunch: local only, vs close or wavering enemy', () => {
  const { defenderCounterpunch } = posture;
  // Line holders fight contact and punish a wavering attacker in
  // reach; they never march across the field at a steady enemy.
  assert.equal(defenderCounterpunch('hold', 40, false, false), true);
  assert.equal(defenderCounterpunch('hold', 70, true, false), true);
  assert.equal(defenderCounterpunch('hold', 70, false, false), false);
  assert.equal(defenderCounterpunch('hold', 140, true, false), false);
  assert.equal(defenderCounterpunch('advance', 140, true, false), false,
    'advance-plan defender is restrained too');
  // Counterattack troops and flank cavalry reach further, still local.
  assert.equal(defenderCounterpunch('counterattack', 100, true, false), true);
  assert.equal(defenderCounterpunch('counterattack', 100, false, false), false);
  assert.equal(defenderCounterpunch('flank', 120, true, false), true);
  assert.equal(defenderCounterpunch('flank', 120, false, false), false);
  // Reserve plugs a engaged sector or punishes wavering, else stays.
  assert.equal(defenderCounterpunch('reserve', 70, false, true), true);
  assert.equal(defenderCounterpunch('reserve', 70, false, false), false);
  assert.equal(defenderCounterpunch('reserve', 160, true, true), false);
  // Exposed artillery/archers are a local sally target, not a chase.
  assert.equal(defenderCounterpunch('flank', 110, false, false, true), true);
  assert.equal(defenderCounterpunch('flank', 140, false, false, true), false);
  assert.equal(defenderCounterpunch('hold', 90, false, false, true), false,
    'line holders never leave ground for exposed guns');
});

test('line dressing, artillery displacement, missile conversion', () => {
  const { lineDressHold, artilleryAdvanceWanted, missileChargeWanted } = posture;
  // A line unit far ahead of its army dresses instead of trickling
  // alone into a prepared idle line; contact/wavering releases it.
  assert.equal(lineDressHold(50, 120, false), true);
  assert.equal(lineDressHold(50, 60, false), false);
  assert.equal(lineDressHold(50, 120, true), false);
  assert.equal(lineDressHold(10, 120, false), false);
  // Guns limber forward only for an attacking army out of effective
  // range; a defender's guns stay on their ground.
  assert.equal(artilleryAdvanceWanted('attacker', 300, 260, 10), true);
  assert.equal(artilleryAdvanceWanted('even', 300, 260, 10), true);
  assert.equal(artilleryAdvanceWanted('defender', 300, 260, 10), false);
  assert.equal(artilleryAdvanceWanted('attacker', 180, 260, 10), false);
  assert.equal(artilleryAdvanceWanted('attacker', 300, 260, 0), false);
  // Missile troops convert to melee on a wavering enemy in reach,
  // instead of shooting a beaten unit forever from range.
  assert.equal(missileChargeWanted(60, true, 0.8), true);
  assert.equal(missileChargeWanted(60, false, 0.8), false);
  assert.equal(missileChargeWanted(120, true, 0.8), false);
  assert.equal(missileChargeWanted(60, true, 0.2), false);
});

test('wiring: posture gates plan switch, pressure and artillery', () => {
  assert.match(aiSrc, /const posture = postureOf\(G\.scenario\.id, u\.side\)/);
  assert.match(aiSrc, /applyPressure\(u, enemy, level, posture\)/);
  assert.match(aiSrc, /defenderRestraint\(u, enemy, dEnemy, friendsEngaged\)/);
  assert.match(aiSrc, /artilleryAdvanceWanted\(posture, dEnemy, art\.range, u\.ammo\)/);
  assert.match(aiSrc, /reserveAttackCommits\(/);
  assert.match(aiSrc, /flankAttackCommits\(/);
  // Player units never reach posture logic (aiControlled guard first).
  const guard = aiSrc.indexOf('if (!aiControlled(u))');
  const postureAt = aiSrc.indexOf('const posture = postureOf');
  assert.ok(guard > 0 && postureAt > guard, 'posture after player guard');
  // Idle eval needs difficulty on historical battles (additive debug).
  assert.match(debugSrc, /startScenario: async \(id: string, side: string, seed\?: number, difficulty\?: string\)/);
});
