// Lane L debug overlay: default off, ?debug=1 session-only, pause
// toggle is the only remembered opt-in, diagnostics fields present,
// selected panel untouched (no debug duplicates in player UI).
// Pure core extracted from debug-overlay.ts exactly as the game runs
// it; the overlay itself is asserted on the running app
// (tests/app-harness.mjs). Screenshots: scripts/qa-debug-overlay.mjs.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { closeApp, openApp } from './app-harness.mjs';
import { moraleTarget } from '../src/ballistics.ts';

const src = readFileSync(new URL('../src/debug-overlay.ts', import.meta.url), 'utf8');
const ownership = JSON.parse(readFileSync(
  new URL('../docs/ownership.json', import.meta.url), 'utf8'));

function extract(begin, end) {
  const a = src.indexOf(begin), b = src.indexOf(end);
  assert.ok(a >= 0 && b > a, `pure core markers ${begin}`);
  const js = ts.transpileModule(src.slice(a, b), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  new Function('module', 'exports', js)(mod, mod.exports);
  return mod.exports;
}
const { DEBUG_STORAGE_KEY, resolveDebugEnabled, debugSnapshotFilename } =
  extract('// === PURE DEBUG-OVERLAY CORE BEGIN ===',
    '// === PURE DEBUG-OVERLAY CORE END ===');

test('default off: no param, no stored opt-in', () => {
  assert.deepEqual(resolveDebugEnabled('', null),
    { enabled: false, source: 'default' });
  assert.deepEqual(resolveDebugEnabled('?quality=low', null),
    { enabled: false, source: 'default' });
  assert.deepEqual(resolveDebugEnabled('', '0'),
    { enabled: false, source: 'default' });
  assert.deepEqual(resolveDebugEnabled('?debug=', null),
    { enabled: false, source: 'default' });
  assert.deepEqual(resolveDebugEnabled('?debug=banana', null),
    { enabled: false, source: 'default' });
});

test('?debug=1 enables for the session, aliases accepted', () => {
  for (const q of ['?debug=1', '?debug=true', '?debug=on', '?quality=low&debug=1'])
    assert.deepEqual(resolveDebugEnabled(q, null),
      { enabled: true, source: 'url' }, q);
});

test('remembered only from explicit opt-in storage value', () => {
  assert.deepEqual(resolveDebugEnabled('', '1'),
    { enabled: true, source: 'remembered' });
  assert.equal(DEBUG_STORAGE_KEY, 'boe-debug-overlay');
});

test('?debug=0 forces off over a remembered opt-in', () => {
  for (const q of ['?debug=0', '?debug=false', '?debug=off'])
    assert.deepEqual(resolveDebugEnabled(q, '1'),
      { enabled: false, source: 'url-off' }, q);
});

let app;
before(async () => { app = await openApp(); });
after(closeApp);
const state = () => app.eval(() => window.__game.debugOverlay());
const stored = () => app.eval(() => localStorage.getItem('boe-debug-overlay'));
const toggle = async () => { // the way a player does it: pause sheet button
  await app.eval(() => window.T.G.paused || window.T.menu.togglePause());
  await app.click('#debugToggleBtn');
  await app.eval(() => window.T.menu.togglePause());
};

test('storage is written only on the explicit remember path', async () => {
  await app.battle('custom');
  assert.deepEqual([(await state()).enabled, await stored()], [false, null], 'off by default');
  await toggle();
  assert.deepEqual([(await state()).enabled, await stored()], [true, '1'], 'pause toggle is remembered');
  await app.click('#debugHideBtn');
  assert.deepEqual([(await state()).enabled, await stored()], [false, '1'], 'Hide is for this session only');
  await app.reload(); await app.battle('custom');
  assert.equal((await state()).source, 'remembered');
  assert.ok((await app.box('#debugOverlay')).shown, 'back on the next visit');
  await toggle();
  assert.deepEqual([(await state()).enabled, await stored()], [false, null], 'toggling off forgets it');

  const link = await openApp({ query: '?debug=1' });
  assert.deepEqual(await link.eval(() => [window.__game.debugOverlay().enabled,
    localStorage.getItem('boe-debug-overlay')]), [true, null], 'a shared ?debug=1 link never sticks');
  await link.close();
});

test('snapshot filename carries scenario, seed, battle time', () => {
  assert.equal(debugSnapshotFilename('agincourt', 12345, 67.4),
    'boe-debug-agincourt-seed12345-t67.json');
  assert.equal(debugSnapshotFilename('Charge Lab!', 0, -3),
    'boe-debug-charge-lab--seed0-t0.json');
});

test('snapshot + overlay carry every required diagnostic', async () => {
  await app.battle('custom', 'a', 4242);
  await app.eval(() => { const { G, hud, input } = window.T;
    G.battleTime = 67.4; hud.selectUnits([G.units[0]]);
    input.issueOrderAt(G.units[0].x + 40, G.units[0].z - 30);
    Object.assign(G.units[0], { morale: 41, fatigue: 33 });
    G.units[0].men.slice(0, 16).forEach(m => { m.alive = false; });
    window.__game.setDebugOverlay(true); });
  const snap = await app.eval(() => window.__game.debugSnapshot());
  assert.equal(snap.schema, 'boe-debug-snapshot-v1');
  const need = {
    battle: ['scenario', 'phase', 'battleTime', 'paused', 'seed', 'fps', 'perfMs'],
    'unit.state': ['state', 'men', 'morale', 'fatigue', 'formation', 'engaged'],
    'unit.order': ['order', 'plan', 'hasDest', 'dest', 'waypoint', 'run'],
    'unit.target': ['fireTarget', 'orderedTarget', 'holdReason', 'ammo', 'reload', 'fireAtWill', 'meleeMode'],
    'unit.morale': ['target', 'factors', 'routReason'],
    'unit.morale.factors': ['lossFraction', 'recentCasualties', 'flankThreat', 'rearThreat', 'nearbyRouting',
      'generalNear', 'generalDead', 'winningMelee', 'inSquareVsCav', 'terrainMorale'],
    'unit.path': ['status', 'clearance', 'anchor'],
    'unit.collision': ['contactMen', 'pressure', 'soldierRadius'],
    'unit.visibility': ['visible', 'ghost', 'concealed', 'spottingRange', 'onFiringStep', 'duckedBehindParapet'],
    collisionGlobal: ['men', 'maxOverlap'], pathQueue: ['pending'],
  };
  for (const [at, keys] of Object.entries(need)) {
    const o = at.split('.').reduce((x, k) => x?.[k], snap);
    for (const k of keys) assert.ok(o && k in o, `${at}.${k}`);
  }
  // live values, not placeholders
  const u = snap.unit;
  assert.deepEqual([snap.battle.scenario, snap.battle.seed, snap.battle.battleTime], ['custom', 4242, 67.4]);
  assert.deepEqual([u.state.men, u.state.morale, u.state.fatigue, u.order.order], [48, 41, 33, 'move']);
  // the morale target is the shared model's own answer for those factors
  assert.ok(Math.abs(u.morale.target - moraleTarget(u.morale.factors)) < 0.02,
    `${u.morale.target} vs ${moraleTarget(u.morale.factors)}`);
  const panel = await app.text('#debugOverlayBody');
  for (const read of ['seed 4242', 'fps ', 'men 48/64', 'order move', 'target ', 'morale 41 -> target', 'path status',
    'collision contactMen', 'visibility visible true']) assert.ok(panel.includes(read), `overlay shows "${read}"`);

  // Export JSON downloads that same snapshot
  await app.eval(() => { window.saved = null;
    HTMLAnchorElement.prototype.click = function () { window.saved = { name: this.download, url: this.href }; }; });
  await app.click('#debugExportBtn');
  const file = await app.eval(async () => ({ name: window.saved.name,
    json: await (await fetch(window.saved.url)).json() }));
  assert.equal(file.name, 'boe-debug-custom-seed4242-t67.json');
  assert.deepEqual([file.json.schema, file.json.unit.state], [snap.schema, u.state]);
  await app.eval(() => window.__game.setDebugOverlay(false));
});

test('player UI clean: overlay owns DOM, selected panel untouched', async () => {
  await app.battle('custom');
  const player = on => app.eval(v => { const { G, hud } = window.T; hud.selectUnits([G.units[0]]);
    hud.handleOrderButton('expand'); window.__game.setDebugOverlay(v); hud.updateHUD(true);
    return ['selPanel', 'topbar', 'unitCards'].map(id => document.getElementById(id).innerHTML); }, on);
  const off = await player(false);
  assert.deepEqual(await player(true), off, 'turning it on changes nothing in the player HUD');
  assert.doesNotMatch(off.join(), /debug/i);
  await app.eval(() => window.__game.setDebugOverlay(false));
  const plain = await openApp(); await plain.battle('custom');
  assert.equal(await plain.eval(() => document.querySelectorAll('#debugOverlay,#debugOverlayStyle').length), 0,
    'a plain visit never even builds it');
  await plain.close();
});

test('no duplicates: overlay, style and pause toggle are id-guarded', async () => {
  await app.battle('custom');
  const count = () => app.eval(() => ['debugOverlay', 'debugOverlayStyle', 'debugToggleBtn', 'debugExportBtn',
    'debugHideBtn', 'debugOverlayBody'].map(id => document.querySelectorAll('#' + id).length));
  await app.eval(() => { for (const on of [true, true, false, true]) window.__game.setDebugOverlay(on); });
  assert.deepEqual(await count(), [1, 1, 1, 1, 1, 1]);
  await app.eval(() => { document.getElementById('debugToggleBtn').remove(); });
  await app.waitFor(() => document.querySelectorAll('#debugToggleBtn').length === 1);
  assert.match(await app.text('#debugToggleBtn'), /ON$/, 'a rebuilt pause sheet gets its toggle back, in sync');

  // it refreshes by itself while on, and costs nothing while off
  const body = t => app.eval(async at => { window.T.G.battleTime = at; await new Promise(r => setTimeout(r, 400));
    return document.getElementById('debugOverlayBody').textContent.includes(`t ${at}s`); }, t);
  assert.equal(await body(71), true);
  await app.eval(() => window.__game.setDebugOverlay(false));
  assert.equal(await body(72), false);
});

test('additive __game probes for the harness', async () => {
  await app.battle('custom');
  assert.deepEqual(await app.eval(() => ['debugOverlay', 'debugSnapshot', 'setDebugOverlay',
    'exportDebugSnapshot'].filter(k => typeof window.__game[k] !== 'function')), [], 'missing probes');
  assert.deepEqual(await app.eval(() => { const g = window.__game;
    const on = g.setDebugOverlay(true), off = g.setDebugOverlay(false);
    return [on.enabled, off.enabled, g.debugOverlay().enabled, g.debugSnapshot().schema, g.exportDebugSnapshot().schema,
      typeof g.getState]; }),
  [true, false, false, 'boe-debug-snapshot-v1', 'boe-debug-snapshot-v1', 'function']);
  assert.deepEqual(app.errors, []);
});

test('ownership map covers the new module exactly once', () => {
  const hits = Object.entries(ownership.domains)
    .filter(([, d]) => d.paths.includes('src/debug-overlay.ts'))
    .map(([name]) => name);
  assert.deepEqual(hits, ['app']);
});
