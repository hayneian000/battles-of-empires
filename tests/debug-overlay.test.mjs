// Lane L debug overlay: default off, ?debug=1 session-only, pause
// toggle is the only remembered opt-in, diagnostics fields present,
// selected panel untouched (no debug duplicates in player UI).
// Pure core extracted from debug-overlay.ts exactly as the game runs
// it; DOM wiring asserted as static contract (module cannot be
// imported by node). Live DOM/screenshots: scripts/qa-debug-overlay.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const src = readFileSync(new URL('../src/debug-overlay.ts', import.meta.url), 'utf8');
const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
const hud = readFileSync(new URL('../src/hud.ts', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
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

test('storage is written only on the explicit remember path', () => {
  // Exactly one setItem/removeItem pair, inside setDebugOverlay's
  // opts.remember guard; the URL init path never writes.
  assert.equal(src.match(/localStorage\.setItem/g).length, 1);
  assert.equal(src.match(/localStorage\.removeItem/g).length, 1);
  const guard = src.indexOf('if (opts.remember)');
  assert.ok(guard > 0 && guard < src.indexOf('localStorage.setItem'),
    'setItem behind remember guard');
  // Pause toggle is the caller that passes remember:true.
  assert.match(src, /setDebugOverlay\(!enabled, \{ remember: true, source: 'pause-toggle' \}\)/);
  // Hide button is session-only (no remember), URL init neither.
  assert.match(src, /hideBtn\.addEventListener\('click', \(\) => setDebugOverlay\(false\)\)/);
  assert.match(src, /setDebugOverlay\(true, \{ source: init\.source \}\)/);
});

test('snapshot filename carries scenario, seed, battle time', () => {
  assert.equal(debugSnapshotFilename('agincourt', 12345, 67.4),
    'boe-debug-agincourt-seed12345-t67.json');
  assert.equal(debugSnapshotFilename('Charge Lab!', 0, -3),
    'boe-debug-charge-lab--seed0-t0.json');
});

test('snapshot + overlay carry every required diagnostic field', () => {
  for (const field of [
    // battle header: state / FPS / seed
    'scenario', 'phase', 'battleTime', 'paused', 'seed', 'fps', 'perfMs',
    // unit state
    'state:', 'men', 'morale', 'fatigue', 'formation', 'engaged',
    // order
    'order:', 'plan', 'hasDest', 'dest', 'waypoint', 'run',
    // target
    'target:', 'fireTarget', 'orderedTarget', 'holdReason', 'ammo',
    'reload', 'fireAtWill', 'meleeMode',
    // morale factors
    'moraleFactors', 'lossFraction', 'recentCasualties', 'flankThreat',
    'rearThreat', 'nearbyRouting', 'generalNear', 'generalDead',
    'winningMelee', 'inSquareVsCav', 'terrainMorale', 'routReason',
    // path
    'path:', 'lastPathFor', 'pendingPathCount', 'clearance', 'anchor',
    // collision
    'collision:', 'contactMen', 'pressure', 'soldierRadius',
    'lastCollisionStats', 'collisionGlobal',
    // visibility
    'visibility:', 'unitVisible', 'unitGhost', 'concealed',
    'spottingRange', 'onFiringStep', 'duckedBehindParapet',
    // export
    'boe-debug-snapshot-v1', 'exportSnapshot', 'application/json',
    'debugSnapshotFilename',
  ]) assert.ok(src.includes(field), `field ${field} present`);
  // morale target comes from the shared model, not a copy
  assert.match(src, /import \{ moraleTarget \} from '\.\/ballistics'/);
  assert.match(src, /moraleTarget\(\{/);
  assert.match(src, /getBattleSeed\(\)/);
});

test('player UI clean: overlay owns DOM, selected panel untouched', () => {
  assert.ok(!src.includes('selPanel'), 'debug overlay never writes #selPanel');
  assert.ok(!hud.includes('debugOverlay') && !hud.includes('debug-overlay'),
    'hud.ts carries no debug fields');
  assert.ok(!html.includes('debugOverlay'),
    'index.html carries no debug DOM/CSS (injected by the module)');
  // one side-effect import hook, after ./debug so __game exists
  const dbg = main.indexOf("import './debug';");
  const ovl = main.indexOf("import './debug-overlay';");
  assert.ok(dbg >= 0 && ovl > dbg, 'main imports debug-overlay after debug');
  assert.equal(main.match(/debug-overlay/g).length, 1, 'single hook line');
});

test('no duplicates: overlay, style and pause toggle are id-guarded', () => {
  for (const id of ['debugOverlay', 'debugOverlayStyle', 'debugToggleBtn',
                    'debugExportBtn', 'debugHideBtn', 'debugOverlayBody'])
    assert.ok(src.includes(id), `id ${id}`);
  assert.match(src, /getElementById\('debugOverlay'\)/);
  assert.match(src, /getElementById\('debugToggleBtn'\)/);
  assert.match(src, /MutationObserver/, 'toggle re-ensured if pause sheet rebuilt');
  // refresh timer exists only while enabled
  assert.match(src, /setInterval\(render, 250\)/);
  assert.match(src, /clearInterval\(timer\)/);
});

test('additive __game probes for the harness', () => {
  for (const probe of ['game.debugOverlay', 'game.debugSnapshot',
                       'game.setDebugOverlay', 'game.exportDebugSnapshot'])
    assert.ok(src.includes(probe), probe);
});

test('ownership map covers the new module exactly once', () => {
  const hits = Object.entries(ownership.domains)
    .filter(([, d]) => d.paths.includes('src/debug-overlay.ts'))
    .map(([name]) => name);
  assert.deepEqual(hits, ['app']);
});
