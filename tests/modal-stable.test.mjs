// Modal-stability regression guards (Ian: modals slip like the
// flip/rotate popup on mobile). Static CSS/JS contract; live rotate
// geometry (portrait -> landscape -> portrait, rects inside viewport,
// no drift) is tests/modal-rotate-geometry.mjs, run manually because
// it needs the browser lane.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const hud = readFileSync(new URL('../src/hud.ts', import.meta.url), 'utf8');
const menu = readFileSync(new URL('../src/menu.ts', import.meta.url), 'utf8');
const block = html.slice(html.indexOf('modal stability (Ian'));
assert.ok(block.length > 1000, 'modal stability CSS block present');

test('no bare vh anywhere: modal heights use stable svh, widths dvw', () => {
  const bare = html.replaceAll('dvh', '').replaceAll('svh', '');
  assert.ok(!/\dvh/.test(bare), 'bare vh (large viewport) slips as chrome shows/hides');
  assert.match(block, /height:min\(100svh,var\(--vv-height,100svh\)\)/);
  assert.match(block, /max-height:min\(calc\(100svh - env\(safe-area-inset-top\)/);
  assert.match(block, /100dvw - env\(safe-area-inset-left\)/);
});

test('every modal layer pins to the visual viewport with 4-side safe areas', () => {
  for (const sel of ['.overlay,#setup{', '#menu,#briefing{'])
    assert.ok(block.includes(sel), sel);
  assert.match(block, /top:var\(--vv-top,0px\);left:var\(--vv-left,0px\)/);
  assert.match(block, /width:var\(--vv-width,100dvw\)/);
  for (const side of ['top', 'right', 'bottom', 'left'])
    assert.ok(block.includes(`env(safe-area-inset-${side})`), `safe-area ${side}`);
  // bottom popups lift above browser chrome via --vv-bottom
  for (const sel of ['#selPanel{bottom:calc(8px', '#infoBar{bottom:calc(124px',
                     '#formationDragLabel{width:fit-content'])
    assert.ok(block.includes(sel), sel);
  assert.ok((block.match(/var\(--vv-bottom,0px\)/g) || []).length >= 6,
    'selPanel/infoBar/formation label/hint lift by --vv-bottom in every breakpoint');
});

test('cards cap inside svh and scroll internally; backdrop covers full screen', () => {
  assert.match(block, /\.overlay \.card,\.setup-card\{[^}]*margin:auto/);
  assert.match(block, /\.overlay \.card,\.setup-card\{[^}]*overflow-y:auto/);
  assert.match(block, /\.overlay \.card,\.setup-card\{[^}]*overscroll-behavior:contain/);
  assert.match(block, /\.overlay::before,#setup::before\{[^}]*position:fixed;inset:0/);
  assert.match(block, /body\.modal-open\{overflow:hidden/);
  assert.match(block, /@media \(max-height:500px\)/, 'small-landscape modal fit');
});

test('transform centering replaced; rotate hint hidden in landscape', () => {
  assert.match(block, /#banner\{[^}]*transform:none/);
  assert.match(block, /#infoBar,#formationDragLabel\{[^}]*margin-inline:auto;transform:none/);
  assert.match(block, /#rotateHint\{display:none!important\}/);
});

test('formation dropdown cannot trigger iOS focus zoom', () => {
  assert.match(block, /@media \(pointer:coarse\)\{\s*\/\* iOS Safari auto-zooms[^}]*\.form-dd select\{font-size:16px\}/);
  assert.ok(hud.includes('ae instanceof HTMLSelectElement'), 'open picker blurred on rotate');
});

test('hud publishes visualViewport vars and locks body scroll', () => {
  assert.match(hud, /export function syncModalStability\(\)/);
  for (const v of ['--vv-top', '--vv-left', '--vv-width', '--vv-height', '--vv-bottom'])
    assert.ok(hud.includes(`'${v}'`), v);
  assert.match(hud, /visualViewport\?\.addEventListener\('resize'/);
  assert.match(hud, /visualViewport\?\.addEventListener\('scroll'/);
  assert.match(hud, /addEventListener\('orientationchange'/);
  assert.match(hud, /setTimeout\(syncModalStability, 350\)/, 'post-rotate settle re-pin');
  assert.match(hud, /classList\.toggle\('modal-open', open\)/);
  assert.match(hud, /new MutationObserver\(syncModalStability\)/);
});

test('rotate hint: one timer, armed on show edge, cancelled in landscape', () => {
  assert.match(hud, /if \(show && !rotateHintTimer\)/);
  assert.match(hud, /else if \(!show && rotateHintTimer\)/);
  assert.match(hud, /visualViewport/, 'portrait judged by visual viewport');
  assert.ok(!/if \(show\) window\.setTimeout/.test(hud), 'old per-resize timer stacking gone');
});

test('menu/hud reset modal scroll and pin before reveal', () => {
  assert.ok(menu.includes('syncModalStability'), 'menu pins modals');
  assert.match(menu, /\$\('briefing'\)\.scrollLeft = 0/);
  assert.match(hud, /card\.scrollTop = 0;\s*\n\s*\$\('results'\)\.classList\.remove\('hidden'\)/);
});
