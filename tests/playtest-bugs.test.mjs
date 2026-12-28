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
// Pure cores are extracted exactly as the game runs them; the screens,
// keys and buttons are used on the running app (tests/app-harness.mjs).
// Wiring inside ai.ts/objectives.ts is still a source check (sim code).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { closeApp, DESKTOP, openApp } from './app-harness.mjs';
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
const menuSrc = read('../src/menu.ts');
const indexHtml = read('../index.html');
const sc = (id) => SCENARIOS.find(s => s.id === id);
let app;
before(async () => { app = await openApp(); });
after(closeApp);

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

test('withdraw: Calugareni per side; no plan where no withdrawal is marked', async () => {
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
  // The button in the panel: label and march follow objective + side.
  const press = (id, side, tags) => app.battle(id, side).then(() => app.eval(ts => {
    const { G, hud } = window.T, mine = G.units.filter(u => u.side === G.playerSide);
    hud.selectUnits(ts.map(t => mine.find(u => u.tag === t && !u.def.artillery)));
    const btn = document.querySelector('#selPanel button[data-act="withdraw"]');
    if (!btn) return null;
    const label = btn.textContent; btn.click();
    return [label, ...G.selected.map(u => Math.sign((u.waypoint ?? { z: u.destZ }).z - u.z)), G.selected.some(u => u.run)];
  }, tags));
  assert.deepEqual(await press('calugareni', 'a', ['']), ['Withdraw north', -1, false], 'a deliberate walk');
  assert.deepEqual(await press('calugareni', 'b', ['']), ['Withdraw south', 1, false]);
  assert.deepEqual(await press('targoviste', 'a', ['general']), ['Withdraw north', -1, false]);
  assert.deepEqual(await press('targoviste', 'a', ['general', 'exitSouth']), ['Withdraw home', -1, 1, false],
    'mixed picks each retire their own way');
  assert.equal(await press('custom', 'a', ['']), null, 'no button without a withdrawal');
});

test('objective ring never reveals the sultan tent among decoys', async () => {
  assert.equal(obj.objectiveMarkerVisible(sc('targoviste').objective), false,
    'raid objective (x/z = sultan tent) is not ringed');
  const capture = SCENARIOS.map(s => s.objective)
    .find(o => o.type === 'capture' && o.x !== undefined);
  assert.equal(obj.objectiveMarkerVisible(capture), true,
    'capture objectives still ring');
  assert.equal(obj.objectiveMarkerVisible({ type: 'rout' }), false);
  // On the field and on the minimap: gold ring pixels at the objective radius.
  const rings = id => app.battle(id).then(() => app.eval(() => {
    const { G, hud } = window.T, o = G.scenario.objective, cv = document.getElementById('minimap');
    G.units.forEach(u => { u.state = 'escaped'; }); G.cam.x = G.cam.z = 999; hud.drawMinimap();
    const at = a => { const x = (o.x + Math.cos(a) * (o.r || 24) + 230) / 460 * cv.width;
      const z = (o.z + 170) / 340 * cv.height + Math.sin(a) * (o.r || 24) / 460 * cv.width;
      const [r, g, b] = cv.getContext('2d').getImageData(Math.round(x), Math.round(z), 1, 1).data;
      return r > 200 && g > 150 && b < 190; };
    let gold = 0; for (let i = 0; i < 64; i++) if (at(i / 64 * Math.PI * 2)) gold++;
    return { field: !!G.objectiveMarker, gold };
  }));
  const raid = await rings('targoviste'), hold = await rings('plevna');
  assert.equal(raid.field, false, 'no 3D ring round the tent'); assert.equal(raid.gold, 0, 'none on the minimap');
  assert.equal(hold.field, true); assert.ok(hold.gold > 30, `Plevna objective is ringed (${hold.gold}/64)`);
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

test('advisor squares the most threatened named unit, not the first', async () => {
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
  // In play: two of our units, two enemy cavalry, one about to hit a rear.
  const advice = hide => app.battle('custom').then(() => app.eval(hidden => {
    const { G, hud } = window.T;
    G.units.forEach((u, i) => { u.x = -200 + (i % 20) * 4; u.z = u.side === 'a' ? 165 : -165; });
    const [first, second] = G.units.filter(u => u.side === 'a' && u.def.formations.includes('square'));
    const [far, close] = G.units.filter(u => u.side === 'b' && u.def.mounted);
    Object.assign(first, { x: -100, z: 0, facing: 0, name: 'First In Line' });
    Object.assign(second, { x: 100, z: 0, facing: 0, name: 'Rear Victim' });
    Object.assign(far, { x: -100, z: -78, name: 'Far Horse' });
    Object.assign(close, { x: 100, z: 25, name: 'Close Horse' });
    if (hidden) Object.assign(close, { hidden: true, revealed: false });
    G.battleTime = 20; G.advisorCooldownUntil = 0; hud.updateHUD(true);
    G.battleTime = 21; hud.updateHUD(true); // spotted by now
    const text = document.getElementById('advisor').classList.contains('hidden') ? '' : document.getElementById('advisorText').textContent;
    if (text) document.getElementById('advisorDo').click();
    return { text, squares: G.units.filter(u => u.formation === 'square').map(u => u.name) };
  }, hide));
  const told = await advice(false);
  assert.equal(told.text, 'Advisor: Close Horse 25m from Rear Victim, on its rear. Form square?');
  assert.deepEqual(told.squares, ['Rear Victim'], 'Do it squares that unit');
  assert.doesNotMatch((await advice(true)).text, /Close Horse/, 'the advisor does not see through fog of war');
});

test('WebGL unavailable shows an error, not a dead menu', async () => {
  assert.equal((await app.box('#webglError')).shown, false, 'nothing to see on a working browser');
  const a = await openApp({ ...DESKTOP, webgl: false });
  const check = async () => {
    const e = await a.box('#webglError');
    assert.ok(e.shown && e.w === 1440 && e.h === 900, 'the message covers the page');
    assert.match(e.text, /WebGL unavailable/);
    assert.match(e.text, /hardware acceleration/, 'and says how to fix it');
    assert.equal((await a.box('#menu')).shown, false, 'no dead menu behind it');
  };
  await check();
  // the bundle may die on renderer creation: message and Reload must not need it
  await a.send('Network.enable'); await a.send('Network.setBlockedURLs', { urls: ['*.js'] });
  const reload = async () => { await a.eval(() => { window.oldPage = true; }); await a.click('#webglReload');
    await a.waitFor(() => !window.oldPage && document.readyState === 'complete'); };
  await reload();
  assert.equal(await a.eval(() => typeof window.T), 'undefined', 'fixture: no bundle this time');
  await check(); await reload(); await check();
  await a.close();
});

test('Ctrl+A selects the army and never the page text', async () => {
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
  for (const mod of [{ ctrl: true }, { meta: true }]) {
    await app.battle('custom');
    const want = await app.eval(() => { const us = window.T.G.units.filter(u => u.side === 'a');
      us[0].state = 'routing'; return us.slice(1).map(u => u.id); });
    await app.eval(() => { window.held = null; // read while the key is still down
      addEventListener('keydown', () => { window.held = window.T.G.keys.has('a'); }, { once: true }); });
    await app.key('a', mod);
    assert.deepEqual(await app.eval(() => ({ ids: window.T.G.selected.map(u => u.id),
      text: getSelection().toString(), panning: window.held })),
    { ids: want, text: '', panning: false });
  }
  // text fields keep native select-all
  await app.eval(() => { window.T.hud.clearSelection(); window.T.menu.openArenaSetup();
    document.getElementById('arenaMapJson').focus(); });
  await app.key('a', { ctrl: true });
  assert.deepEqual(await app.eval(() => { const t = document.getElementById('arenaMapJson');
    return [t.selectionEnd - t.selectionStart === t.value.length, window.T.G.selected.length]; }), [true, 0]);
  await app.eval(() => { document.getElementById('arenaSetup').classList.add('hidden');
    document.getElementById('help').classList.remove('hidden'); });
  assert.match((await app.box('#help')).text, /Ctrl\+A to select your whole army/);
  await app.eval(() => document.getElementById('help').classList.add('hidden'));
});

test('HUD fixed geometry: speed/dropdown never resize', async () => {
  await app.battle('custom');
  const layout = () => app.eval(() => ['.tray-speed', '#clock', '#balanceWrap', '#topbar'].map(s => {
    const r = document.querySelector(s).getBoundingClientRect(); return [r.x, r.width, r.height]; }));
  const start = await layout();
  const labels = [];
  for (let i = 0; i < 4; i++) { await app.click('.tray-speed'); labels.push(await app.text('.tray-speed'));
    assert.deepEqual(await layout(), start, `speed label ${labels.at(-1)} moves nothing`); }
  assert.deepEqual(labels, ['2x', '3x', '0.5x', '1x']);
  await app.eval(() => { window.T.G.battleTime = 754; window.T.hud.updateHUD(true); });
  assert.equal(await app.text('#clock'), '12:34');
  assert.deepEqual((await layout()).slice(0, 2), start.slice(0, 2), 'a two-digit minute moves nothing');

  // cavalry coming near: same label, same dropdown, no rebuild mid-press
  const row = near => app.eval(on => { const { G, hud } = window.T;
    const u = G.units.find(x => x.side === 'a' && x.def.formations.includes('square'));
    const cav = G.units.find(x => x.side === 'b' && x.def.mounted);
    if (!on) { cav.z = -160; hud.selectUnits([u]); window.sel = document.querySelector('#formSelect'); }
    else { cav.x = u.x; cav.z = u.z - 40; hud.updateSelPanel(); }
    const s = document.querySelector('#formSelect'), r = s.getBoundingClientRect(), dd = s.closest('.form-dd');
    return { rect: [r.x, r.width, r.height], label: dd.querySelector('span').textContent,
      same: s === window.sel, builds: G.panelBuilds }; }, near);
  const calm = await row(false);
  assert.equal(calm.label, 'Formation');
  assert.ok(calm.same);
  assert.deepEqual(await row(true), calm);
  assert.equal(await app.eval(() => { window.T.G.panelStructSig = ''; window.T.hud.updateSelPanel();
    return document.querySelector('.form-dd span').textContent; }), 'Formation', 'nor when it is built near cavalry');
  // Kept as source checks: these two buttons are display:none since the
  // tray became their only copy, so their size has no visible effect.
  assert.match(indexHtml, /#speedBtn\{flex:none;width:56px/,
    'speed button fixed width for 0.5x..3x');
  assert.match(indexHtml, /#pauseBtn\{flex:none;width:44px/);
});

// Passed as a grep for `select{width:100%`. The stat card hides the label
// span, so the select falls into the grid's 78px label column.
test('formation dropdown is wide enough to read the current formation', async () => {
    await app.battle('custom');
    const m = await app.eval(() => { const { G, hud } = window.T; hud.selectUnits([G.units[0]]);
      const s = document.querySelector('#formSelect'), c = getComputedStyle(s);
      const g = document.createElement('canvas').getContext('2d'); g.font = c.font;
      return { box: s.getBoundingClientRect().width, text: g.measureText(s.selectedOptions[0].textContent).width }; });
    assert.ok(m.box >= m.text, `${m.box}px box for ${Math.round(m.text)}px of text`);
  });

// Kept as a source check: "no such word in any string" covers branches a
// rendered page would only show in rare states.
test('dev notes scrubbed from player text', () => {
  const playerText = indexHtml + menuSrc + hudSrc;
  for (const dev of ['Test Battle', 'Siege Test', 'work in progress',
    'iteration surface', 'proving ground', 'AI plan:',
    'collision boxes', 'collision footprints', 'Test Arena',
    'Debug URL', 'stress-testing the engine', 'trying the engine',
    'siege test', 'test arena', 'docs/MAP_FORMAT', 'Map editor (JSON)']) {
    assert.ok(!playerText.includes(dev), `player text free of "${dev}"`);
  }
  assert.ok(indexHtml.includes('Field Battle'));
  assert.ok(indexHtml.includes('Fortress Siege'));
});
