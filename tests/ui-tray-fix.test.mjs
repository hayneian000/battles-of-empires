// Lane C UI tray/mobile/arena: tray no longer covers the bottom
// quarter, card text fits without clamp truncation, mobile selected
// panel controls are pinned in view (never below the fold), arena
// stats panel clears hint/tray/minimap/panel. Pure camera-offset
// core exercised exactly as hud.ts runs it; DOM/CSS wiring asserted
// as static contract. Live geometry + screenshots + real taps:
// tests/ui-tray-fix-geometry.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const hud = readFileSync(new URL('../src/hud.ts', import.meta.url), 'utf8');
const menu = readFileSync(new URL('../src/menu.ts', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const laneC = html.slice(html.indexOf('lane C: tray / mobile panel / arena'));

function extract(src, begin, end) {
  const a = src.indexOf(begin), b = src.indexOf(end);
  assert.ok(a >= 0 && b > a, `pure core markers ${begin}`);
  const js = ts.transpileModule(src.slice(a, b), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  new Function('module', 'exports', js)(mod, mod.exports);
  return mod.exports;
}
const { trayCameraOffset } = extract(hud,
  '// === PURE CARD TRAY CORE BEGIN ===', '// === PURE CARD TRAY CORE END ===');

test('camera offset: proportional to dist and tray share, capped, zero-safe', () => {
  assert.equal(trayCameraOffset(180, 0, 900), 0, 'hidden tray: no shift');
  assert.equal(trayCameraOffset(0, 196, 900), 0);
  assert.equal(trayCameraOffset(180, 196, 0), 0);
  const desktop = trayCameraOffset(180, 196, 900);
  assert.ok(desktop > 15 && desktop < 40, `desktop shift ${desktop}m`);
  assert.ok(trayCameraOffset(360, 196, 900) > desktop * 1.9,
    'scales with camera distance');
  assert.ok(trayCameraOffset(180, 98, 402) > trayCameraOffset(180, 98, 900),
    'bigger tray share shifts more');
  assert.equal(trayCameraOffset(180, 900, 900), trayCameraOffset(180, 270, 900),
    'share capped at 30% of viewport');
  assert.ok(trayCameraOffset(180, 62, 900) < desktop,
    'collapsed tray shifts less');
});

test('tray heights: <=25% of viewport at desktop/portrait/landscape', () => {
  assert.ok(laneC.length > 1000, 'lane C CSS block present');
  const trayH = (re) => Number(html.match(re)[1]);
  const desktop = trayH(/body\{--tray-h:(\d+)px\}/);
  assert.ok(desktop <= 900 * 0.25, `desktop tray ${desktop}px at 900 tall`);
  const short = trayH(/max-height:840px\) and \(pointer:fine\)\{\s*body\{--tray-h:(\d+)px\}/);
  assert.ok(short <= 720 * 0.25, `short desktop tray ${short}px at 720 tall`);
  const portrait = trayH(/@media \(max-width:760px\)\{\s*body\{--tray-h:(\d+)px\}/);
  assert.ok(portrait <= 874 * 0.25, `portrait tray ${portrait}px at 874 tall`);
  const portraitSmall = trayH(/max-height:760px\) and \(orientation:portrait\)\{\s*body\{--tray-h:(\d+)px\}/);
  assert.ok(portraitSmall <= 640 * 0.25,
    `small portrait tray ${portraitSmall}px at 640 tall`);
  const landscape = trayH(/orientation:landscape\) and \(pointer:coarse\)\{\s*body\{--tray-h:(\d+)px/);
  assert.ok(landscape <= 402 * 0.25, `landscape tray ${landscape}px at 402 tall`);
  assert.match(html, /\.unit-card\{[^}]*width:100px;height:124px/,
    'compact desktop cards');
  assert.match(laneC, /\.unit-card\{display:grid;width:140px;height:70px/,
    'landscape horizontal cards');
  assert.ok(!/\.uc-name\{display:none\}/.test(html.slice(html.indexOf('bottom unit-card tray'))),
    'card name never hidden (landscape truncation)');
  assert.match(html, /\.uc-state\{font-size:9\.5px[^}]*padding:0 3px/,
    'state text gets full card width');
  assert.match(html, /\.uc-role\{position:absolute;right:3px;top:2px/,
    'role tile rides count band, not state line');
});

test('selected panel: stats scroll, formation + buttons pinned', () => {
  assert.match(laneC, /#selPanel\{display:flex;flex-direction:column/);
  assert.match(laneC, /#selStats\{flex:1 1 auto;min-height:0;overflow-y:auto/,
    'stats are the only scrolling part');
  assert.match(laneC, /#selPanel \.form-wrap\{flex:none\}/);
  assert.match(laneC, /#orderBtns\{flex:none\}/);
  assert.match(hud, /class="form-wrap"/, 'hud renders form wrap');
  assert.match(hud, /panel\.classList\.toggle\('expanded', G\.selExpanded\)/);
  // mobile compact hides secondary lines; expanded brings them back
  for (const k of ['behavior', 'mode', 'general', 'ground'])
    assert.ok(laneC.includes(`#selPanel:not(.expanded) [data-ss="${k}"]`), k);
  assert.match(laneC, /#orderBtns\{display:grid;grid-template-columns:repeat\(3,1fr\)/,
    'portrait button grid');
  assert.match(laneC, /#orderBtns\{grid-template-columns:repeat\(3,1fr\)\}/,
    'landscape button grid');
  assert.match(laneC, /--panel-reserve:244px/, 'portrait panel reserve');
  assert.match(laneC, /--panel-reserve:277px/, 'landscape panel reserve');
  assert.match(laneC, /#deployStartBtn\{position:sticky;bottom:0/,
    'deploy start pinned in view');
});

test('camera: centre/focus/initial framing offset above the tray', () => {
  assert.match(hud, /export function centerOnUnit\(u: Unit\) \{\s*G\.cam\.x = u\.x; G\.cam\.z = u\.z;\s*offsetCameraForTray\(\);/);
  assert.match(hud, /maybeOffsetInitialCamera\(\);\s*updateHUD\(true\);/,
    'initial own-line framing in buildUnitCards');
  assert.match(hud, /trayFramedUnits === G\.units/,
    'once per battle, take-control never re-frames');
  assert.match(menu, /centerOnUnit\(u\); showInfo\(`Focused/,
    'focus button uses tray-offset centre');
  assert.match(menu, /offsetCameraForTray\(\);\s*\}/, 'arena framing offset');
});

test('arena: stats panel styled in CSS, hint suppressed, setup scrolls', () => {
  assert.match(laneC, /#arenaPanel\{position:fixed;z-index:36;display:flex;flex-direction:column/);
  assert.match(laneC, /#arenaStats\{flex:1 1 auto;min-height:0;overflow-y:auto/,
    'stats scroll, buttons pinned');
  assert.match(laneC, /\.arena-row\{flex:none/);
  assert.match(laneC, /body\.arena-on #hint\{display:none!important\}/,
    'hint never overlaps arena stats');
  assert.match(laneC, /body\.arena-on #leftStack\{display:none\}/,
    'portrait stack yields to arena panel');
  assert.ok(!menu.includes('bottom:118px'), 'old bottom-right arena panel gone');
  assert.match(menu, /document\.body\.classList\.add\('arena-on'\)/);
  assert.match(menu, /document\.body\.classList\.remove\('arena-on'\)/,
    'leaving to menu restores hint/stack');
  assert.match(menu, /row\.className = 'arena-row'/);
  assert.match(menu, /card\.className = 'arena-card'/);
  assert.match(laneC, /#arenaSetup \.arena-card\{[^}]*overflow-y:auto/,
    'arena setup card scrolls internally');
  assert.match(menu, /minmax\(min\(260px,100%\),1fr\)/,
    'arena setup grid stacks on portrait');
});
