// Playtest bug lane R regressions:
// 1. Withdraw direction was hardcoded (Targoviste raiders ordered
//    south through the camp; objective checks Vlad out north) and
//    only side 'a' got the button.
// 2. The gold objective ring sat on the sultan's tent, revealing it
//    among the decoy grand tents (3D marker + minimap).
// 3. Full alarm had no bite: everyone woke at 22-58 and sat on plan.
//    Ian's pick: camp wakes in waves, then hunts. No new dawn timer.
// 4. Square advisor named/squared the first threatened unit in spawn
//    order, not the most threatened.
// 5. WebGL unavailable threw at renderer creation (module import)
//    and left a dead menu.
// 6. Ctrl+A selected page text (and panned the camera) instead of
//    selecting the army.
// 7. HUD layout shifted: speed button resized with its label and the
//    formation dropdown shrank/rebuilt when the cavalry hint appeared.
// 8. Dev notes in player text (iteration surface, proving ground,
//    work in progress, AI plan, collision boxes, Test/Siege Test).
// Pure cores are extracted exactly as the game runs them; wiring is
// asserted as a static contract (same pattern as ai-objective).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { ALL_SCENARIOS, SCENARIOS } from './data-helper.mjs';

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
const read = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
const obj = extract('../src/objectives.ts',
  '// === PURE EXIT CORE BEGIN ===', '// === PURE EXIT CORE END ===');
const hudCore = extract('../src/hud.ts',
  '// === PURE ADVISOR CORE BEGIN ===', '// === PURE ADVISOR CORE END ===');
const inputCore = extract('../src/input.ts',
  '// === PURE SELECT-ARMY CORE BEGIN ===', '// === PURE SELECT-ARMY CORE END ===');
const hudSrc = read('../src/hud.ts');
const objSrc = read('../src/objectives.ts');
const inputSrc = read('../src/input.ts');
const sceneSrc = read('../src/scene.ts');
const menuSrc = read('../src/menu.ts');
const indexHtml = read('../index.html');
const sc = (id) => SCENARIOS.find(s => s.id === id);

test('withdraw: Targoviste main force north, Gales south, defenders south', () => {
  const o = sc('targoviste').objective;
  const main = obj.withdrawPlan(o, 'a', 'general');
  assert.equal(main.dirZ, -1, 'Vlad withdraws north');
  assert.ok(main.destZ < o.exitZ, `dest ${main.destZ} driven through exit ${o.exitZ}`);
  assert.equal(main.label, 'Withdraw north');
  const gales = obj.withdrawPlan(o, 'a', 'exitSouth');
  assert.equal(gales.dirZ, 1, 'Gales retires south, the way he entered');
  assert.ok(gales.destZ > 140);
  assert.equal(gales.label, 'Withdraw south');
  const defender = obj.withdrawPlan(o, 'b', 'general');
  assert.equal(defender.dirZ, 1, 'Ottoman player withdraws to his own rear (south)');
  // The destination actually satisfies the objective exit check.
  assert.equal(obj.exitReached(main.destX, main.destZ,
    { x: o.exitX, z: o.exitZ, r: o.exitR }, -1), true);
});

test('withdraw: Calugareni per side; no plan where no withdrawal is marked', () => {
  const o = sc('calugareni').objective; // flipped: marker z<0 (north)
  assert.ok(o.z < 0, `calugareni marker north, z=${o.z}`);
  const a = obj.withdrawPlan(o, 'a', '');
  assert.equal(a.dirZ, -1);
  assert.ok(a.destZ < o.z, 'driven through the withdrawal line');
  assert.equal(a.label, 'Withdraw north');
  const b = obj.withdrawPlan(o, 'b', '');
  assert.equal(b.dirZ, 1, 'Ottomans retire south toward the Danube');
  assert.equal(b.label, 'Withdraw south');
  assert.equal(obj.withdrawPlan(
    ALL_SCENARIOS.find(s => s.id === 'hastings').objective, 'a', ''), null,
    'rout battle: no scripted withdrawal button');
  assert.equal(obj.withdrawPlan({ type: 'capture', x: 0, z: -50 }, 'a', ''), null);
  // Wiring: hud derives label + orders from withdrawPlan, no hardcoded z.
  assert.ok(hudSrc.includes('withdrawPlan(G.scenario.objective'),
    'hud button/handler read withdrawPlan');
  assert.ok(!hudSrc.includes("G.scenario.id==='calugareni' ? -158 : 158"),
    'hardcoded withdraw z gone');
  assert.ok(!hudSrc.includes("'Withdraw south'"),
    'hardcoded withdraw label gone');
});

test('objective ring never reveals the sultan tent among decoys', () => {
  assert.equal(obj.objectiveMarkerVisible(sc('targoviste').objective), false,
    'raid objective (x/z = sultan tent) is not ringed');
  const capture = SCENARIOS.map(s => s.objective)
    .find(o => o.type === 'capture' && o.x !== undefined);
  assert.equal(obj.objectiveMarkerVisible(capture), true,
    'capture objectives still ring');
  assert.equal(obj.objectiveMarkerVisible({ type: 'rout' }), false);
  assert.ok(sceneSrc.includes("o.type !== 'raid'"),
    '3D objective marker gated for raid');
  assert.ok(hudSrc.includes('objectiveMarkerVisible(o)'),
    'minimap ring gated by the same contract');
});

test('alarm: camp wakes in waves, then hunts (no new dawn timer)', () => {
  // Waves by plan, against the real Targoviste order of battle.
  const b = sc('targoviste').units.filter(u => u.side === 'b');
  const waveOf = (name) => {
    const u = b.find(x => (x.name || '').includes(name));
    assert.ok(u, `${name} in Targoviste b units`);
    return obj.alarmWave(u.plan, u.tag === 'general');
  };
  assert.equal(waveOf('Camp pickets'), 0, 'pickets awake from the start');
  assert.equal(waveOf('Sultan'), 1, "sultan's janissaries wave 1");
  assert.equal(waveOf('Mehmed'), 1, 'Mehmed wave 1');
  assert.deepEqual(obj.ALARM_WAKE_AT, [0, 25, 50, 75]);
  // Thresholds are exact and staged, not the old 22-58 id stagger.
  assert.equal(obj.alarmAwake('defend', false, 24), false);
  assert.equal(obj.alarmAwake('defend', false, 25), true, 'guard at 25');
  assert.equal(obj.alarmAwake('hold', false, 49), false,
    'camp infantry still asleep at 49');
  assert.equal(obj.alarmAwake('hold', false, 50), true, 'infantry at 50');
  assert.equal(obj.alarmAwake('reserve', false, 74), false,
    'reserve cavalry still asleep at 74');
  assert.equal(obj.alarmAwake('reserve', false, 75), true, 'cavalry at 75');
  assert.equal(obj.alarmAwake('screen', false, 0), true);
  // Hunting radii grow with alarm; guard holds tents until full alarm.
  assert.equal(obj.alarmHuntRadius('defend', false, 50), 0,
    'guard holds the tents at 50');
  assert.equal(obj.alarmHuntRadius('defend', false, 100), 999,
    'guard hunts at full alarm');
  assert.equal(obj.alarmHuntRadius('hold', false, 49), 0, 'asleep: no hunt');
  assert.equal(obj.alarmHuntRadius('hold', false, 50), 100,
    'infantry hunts near its tents at 50');
  assert.ok(obj.alarmHuntRadius('hold', false, 75)
    > obj.alarmHuntRadius('hold', false, 50), 'infantry hunt widens at 75');
  assert.equal(obj.alarmHuntRadius('hold', false, 100), 999);
  assert.equal(obj.alarmHuntRadius('reserve', false, 75), 999,
    'cavalry hunts across the camp once awake');
  assert.equal(obj.alarmHuntRadius('defend', true, 100), 0,
    'the general never hunts');
  assert.deepEqual([0, 24, 25, 50, 75, 99, 100].map(a => obj.alarmStage(a)),
    [0, 0, 1, 2, 3, 3, 4]);
  // Wiring: waking applied for both controllers in objectives, ai
  // sleep gate + hunt dispatch read the same pure core, and the only
  // dawn adjudication is the pre-existing 660s one.
  assert.ok(objSrc.includes('alarmAwake(u.plan, !!u.def.general, G.alarm)'),
    'objectives applies waking waves');
  const aiSrc = read('../src/ai.ts');
  assert.ok(aiSrc.includes('alarmAwake(u.plan, !!u.def.general, G.alarm)'),
    'ai sleep gate reads wave thresholds');
  assert.ok(!aiSrc.includes('22 + (u.id%5)*9'), 'old id-stagger waking gone');
  assert.ok(aiSrc.includes('alarmHuntRadius(u.plan, !!u.def.general, G.alarm)'),
    'ai hunt dispatch reads hunt radius');
  assert.ok(objSrc.includes('G.battleTime > 660'),
    'existing dawn adjudication kept');
  assert.ok(!objSrc.includes('alarmDeadline'), 'no invented alarm timer');
});

test('advisor squares the most threatened named unit, not the first', () => {
  const cands = [
    { id: 1, name: 'First In Spawn Order', cavName: 'Far Horse',
      cavDist: 79, cavMen: 30, flank: 0, morale: 80, men: 60 },
    { id: 2, name: 'Rear Charge Victim', cavName: 'Close Horse',
      cavDist: 25, cavMen: 45, flank: 2, morale: 45, men: 60 },
    { id: 3, name: 'Out Of Range', cavName: 'Distant Horse',
      cavDist: 120, cavMen: 60, flank: 2, morale: 20, men: 60 },
  ];
  const pick = hudCore.mostThreatenedSquare(cands);
  assert.equal(pick.name, 'Rear Charge Victim');
  assert.equal(pick.cavName, 'Close Horse');
  assert.equal(hudCore.mostThreatenedSquare([cands[2]]), null,
    'cavalry beyond advise range: no advice');
  assert.equal(hudCore.mostThreatenedSquare([]), null);
  // Flank approach outranks a slightly closer frontal threat.
  const flanked = hudCore.mostThreatenedSquare([
    { id: 4, name: 'Frontal', cavName: 'A', cavDist: 40, cavMen: 30,
      flank: 0, morale: 80, men: 60 },
    { id: 5, name: 'Flanked', cavName: 'B', cavDist: 52, cavMen: 30,
      flank: 1, morale: 80, men: 60 },
  ]);
  assert.equal(flanked.name, 'Flanked');
  // Wiring: visible cavalry only, advice names unit + cavalry + range.
  assert.ok(hudSrc.includes('mostThreatenedSquare(squareCands)'));
  assert.ok(hudSrc.includes('!unitVisible(e)'),
    'advisor does not cheat fog of war');
  assert.ok(hudSrc.includes('${threat.cavName}') && hudSrc.includes('${threat.name}'),
    'advice names the cavalry and the threatened unit');
});

test('WebGL unavailable shows an error, not a dead menu', () => {
  const probe = indexHtml.indexOf("getContext('webgl2')");
  const bundle = indexHtml.indexOf('<script type="module" src="/src/main.ts">');
  assert.ok(probe > 0 && bundle > probe,
    'inline WebGL probe runs before the module bundle');
  assert.ok(indexHtml.includes('id="webglError"'));
  assert.ok(indexHtml.includes('WebGL unavailable'));
  assert.ok(indexHtml.includes('hardware acceleration'),
    'error tells the player how to fix it');
  assert.ok(indexHtml.includes("getElementById('webglReload')"),
    'reload works without the bundle');
  assert.ok(indexHtml.includes("menu.classList.add('hidden')"),
    'dead menu is hidden behind the error');
});

test('Ctrl+A selects the army and never the page text', () => {
  assert.equal(inputCore.isSelectArmyKey('a', true, false, 'BODY'), true);
  assert.equal(inputCore.isSelectArmyKey('A', false, true, 'DIV'), true,
    'Cmd+A on macOS');
  assert.equal(inputCore.isSelectArmyKey('a', false, false, 'BODY'), false,
    'plain A still pans');
  assert.equal(inputCore.isSelectArmyKey('a', true, false, 'INPUT'), false,
    'text fields keep native select-all');
  assert.equal(inputCore.isSelectArmyKey('a', true, false, 'TEXTAREA'), false);
  const units = [
    { side: 'a', state: 'steady' }, { side: 'a', state: 'wavering' },
    { side: 'a', state: 'routing' }, { side: 'a', state: 'destroyed' },
    { side: 'a', state: 'escaped' }, { side: 'b', state: 'steady' },
  ];
  assert.equal(inputCore.selectArmyUnits(units, 'a').length, 2);
  assert.equal(inputCore.selectArmyUnits(units, 'b').length, 1);
  assert.ok(inputSrc.includes('ev.preventDefault()')
    && inputSrc.includes('removeAllRanges()'),
    'browser text selection suppressed');
  assert.ok(indexHtml.includes('Ctrl+A to select your whole army'),
    'help documents Ctrl+A');
});

test('HUD fixed geometry: speed/dropdown never resize', () => {
  assert.match(indexHtml, /#speedBtn\{flex:none;width:56px/,
    'speed button fixed width for 0.5x..3x');
  assert.match(indexHtml, /#pauseBtn\{flex:none;width:44px/);
  assert.match(indexHtml, /#clock\{flex:none;width:56px/);
  assert.match(indexHtml,
    /\.form-dd\{display:grid;grid-template-columns:78px minmax\(0,1fr\)/,
    'formation row is a fixed two-column grid');
  assert.match(indexHtml, /\.form-dd select\{width:100%;min-width:0;height:44px/,
    'dropdown fixed height, fills its column');
  assert.ok(hudSrc.includes('<span>Formation</span>'),
    'dropdown label text is constant');
  assert.ok(!hudSrc.includes('Formation${formHint}'),
    'cavalry hint no longer widens the label');
  assert.ok(!/structSig = \[[^\]]*formHint/.test(hudSrc),
    'hint appearance no longer rebuilds the panel');
});

test('dev notes scrubbed from player text', () => {
  const playerText = indexHtml + menuSrc + hudSrc;
  for (const dev of ['Test Battle', 'Siege Test', 'work in progress',
    'iteration surface', 'proving ground', 'AI plan:',
    'collision boxes', 'collision footprints']) {
    assert.ok(!playerText.includes(dev), `player text free of "${dev}"`);
  }
  assert.ok(indexHtml.includes('Field Battle'));
  assert.ok(indexHtml.includes('Fortress Siege'));
});
