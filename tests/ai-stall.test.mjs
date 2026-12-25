// AI anti-stall + battle determinism (ai/battle owner).
// ai.ts and battle.ts cannot be imported by node (extensionless module
// imports, DOM), so their pure cores are extracted between PURE markers
// and transpiled exactly as the game runs them (same pattern as
// collision.test.mjs); wiring is asserted as a static contract.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { mulberry32 } from '../src/ballistics.ts';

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
  '// === PURE ANTI-STALL CORE BEGIN ===', '// === PURE ANTI-STALL CORE END ===');
const battle = extract('../src/battle.ts',
  '// === PURE SEED CORE BEGIN ===', '// === PURE SEED CORE END ===');
const aiSrc = readFileSync(new URL('../src/ai.ts', import.meta.url), 'utf8');
const battleSrc = readFileSync(new URL('../src/battle.ts', import.meta.url), 'utf8');

test('stallLevel: quiet clock thresholds, approach march never arms early', () => {
  const { stallLevel, STALL_LEVEL1_S, STALL_LEVEL2_S } = ai;
  // before first blood: no pressure during the approach, arms at 240s
  assert.equal(stallLevel(120, 0, false), 0);
  assert.equal(stallLevel(239, 0, false), 0);
  assert.equal(stallLevel(240, 0, false), 2); // armies never met in 4 min
  // after first blood at t=100: level 1 at +50 quiet, level 2 at +110
  assert.equal(stallLevel(100 + STALL_LEVEL1_S - 1, 100, true), 0);
  assert.equal(stallLevel(100 + STALL_LEVEL1_S, 100, true), 1);
  assert.equal(stallLevel(100 + STALL_LEVEL2_S - 1, 100, true), 1);
  assert.equal(stallLevel(100 + STALL_LEVEL2_S, 100, true), 2);
  console.log(`[stall] level1=${STALL_LEVEL1_S}s quiet, level2=${STALL_LEVEL2_S}s quiet`);
});

test('pressureAction: attacking/even armies commit at L1, designated defender never', () => {
  const { pressureAction } = ai;
  // Lane Q posture: hold/defend plans of an attacking or even-terms
  // army are line troops and advance at L1 with the mobile plans.
  for (const plan of ['advance', 'flank', 'screen', 'skirmish', 'reserve',
    'counterattack', 'hold', 'defend'])
    for (const posture of ['attacker', 'even'])
      assert.equal(pressureAction(plan, 1, false, posture), 'advance',
        `${posture} ${plan} L1`);
  for (const plan of ['assault', 'ladder'])
    assert.equal(pressureAction(plan, 1, false), 'objective', `${plan} L1`);
  assert.equal(pressureAction('wall', 1, false, 'attacker'), 'none');
  assert.equal(pressureAction('wall', 2, false, 'attacker'), 'sally');
  // A scenario-designated defender is never dragged off crest/wall/
  // works by the quiet clock: an idle attacker loses to the timer.
  for (const plan of ['hold', 'defend', 'wall', 'advance', 'flank',
    'reserve', 'counterattack', 'screen', 'skirmish'])
    for (const level of [1, 2])
      assert.equal(pressureAction(plan, level, false, 'defender'), 'none',
        `defender ${plan} L${level}`);
});

test('pressureAction: objective plans and generals are never overridden', () => {
  const { pressureAction } = ai;
  for (const plan of ['ambush', 'raid', 'escape', 'column', 'decoy'])
    for (const level of [1, 2])
      assert.equal(pressureAction(plan, level, false), 'none', `${plan} L${level}`);
  for (const plan of ['advance', 'reserve', 'hold', 'wall', 'assault'])
    assert.equal(pressureAction(plan, 2, true), 'none', `general ${plan}`);
  assert.equal(pressureAction('advance', 0, false), 'none');
});

test('battleSeed: stable per scenario+side, distinct across scenarios, explicit wins', () => {
  const { battleSeed } = battle;
  assert.equal(battleSeed('vaslui', 'a'), battleSeed('vaslui', 'a'));
  assert.notEqual(battleSeed('vaslui', 'a'), battleSeed('vaslui', 'b'));
  // old id.length formula collided these (both length 6)
  assert.notEqual(battleSeed('vaslui', 'a'), battleSeed('rovine', 'a'));
  assert.notEqual(battleSeed('siege', 'a'), battleSeed('crecy', 'a'));
  assert.equal(battleSeed('vaslui', 'a', 424242), 424242);
  assert.equal(battleSeed('vaslui', 'a', -1), 0xffffffff);
  // same seed -> identical RNG stream (the determinism contract startBattle
  // relies on; full same-seed-twice battle reruns are headless QA)
  const a = mulberry32(battleSeed('hastings', 'a') ^ 0x9e3779b9);
  const b = mulberry32(battleSeed('hastings', 'a') ^ 0x9e3779b9);
  for (let i = 0; i < 1000; i++) assert.equal(a(), b());
});

test('startBattle resets per-battle state and reseeds after visual setup', () => {
  for (const field of ['pendingOrders', 'orderLog', 'sepAcc', 'simming',
    'scheduledHits', 'gunQueue', 'physBodies', 'markers', 'particles',
    'advisorCooldownUntil', 'advisorDismissedUntil', 'hudCache', 'selSig',
    'extraRings', 'objectiveMarker', 'rangeRing', 'previewState',
    'initialMen', 'nextUnitId', 'usedPartKeys', 'unitMeshes', 'trees'])
    assert.match(battleSrc, new RegExp(`G\\.${field} =`),
      `startBattle resets G.${field}`);
  assert.match(battleSrc, /G\.pointers\.clear\(\)/);
  assert.match(battleSrc, /G\.keys\.clear\(\)/);
  assert.match(battleSrc, /resetAIState\(\)/);
  // sim stream reseeded after attachUnitVisuals/buildPhysics visual draws
  const attach = battleSrc.indexOf('attachUnitVisuals(G.worldGroup)');
  const reseed = battleSrc.indexOf('G.rng = mulberry32(seedValue ^ 0x9e3779b9)');
  assert.ok(attach > 0 && reseed > attach, 'reseed after visual setup');
  // lastT=0: first frame dt caps at 0.1s. performance.now() here can
  // postdate the queued rAF timestamp after a slow build, making
  // frameDt/battleTime negative (clock showed -1:-2 in observer QA).
  assert.match(battleSrc, /G\.lastT = 0;/);
});

test('anti-stall wiring: AI-only, gate-aware, sally via stairs', () => {
  // pressure only ever runs inside updateAI's aiControlled guard:
  // player units get no movement/formation/ammo automation from this lane
  assert.match(aiSrc, /if \(!aiControlled\(u\)/);
  assert.match(aiSrc, /applyPressure\(u, enemy, level, posture\)/);
  // earthworks lane: leaveWorksTo = wall stairs or earthwork rear slope
  assert.match(aiSrc, /leaveWorksTo\(u, tx, tz\)/);
  assert.match(aiSrc, /gateBetween\(u, tx, tz\)/);
  assert.match(aiSrc, /export function resetAIState\(\)/);
  // stall clock is casualty-driven, not contact-flag driven
  assert.match(aiSrc, /total \+= u\.casualties/);
});
