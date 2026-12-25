// PR5 phone defects D01-D04/D18/D19/D23/D24 static geometry contract.
// Live tap/screenshot proof: scripts/qa-phone-defects.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const deploy = readFileSync(new URL('../src/deployment.ts', import.meta.url), 'utf8');
const menu = readFileSync(new URL('../src/menu.ts', import.meta.url), 'utf8');
const block = html.slice(html.indexOf('phone defects PR5'));

test('D01 order groups stack full width, no 3-column squeeze', () => {
  assert.match(block, /body #orderBtns\{display:block\}/);
  assert.match(block, /grid-template-columns:repeat\(auto-fit,minmax\(92px,1fr\)\)/);
  assert.match(block, /body #selPanel #selStats\{flex:0 1 auto;min-height:40px\}/);
});

test('D02/D04 every tray control has a named grid area both orientations', () => {
  assert.match(block, /grid-template-areas:"left med clear" "cam tabs tabs"/,
    'portrait rows');
  assert.match(block, /grid-template-areas:"left cam med tabs clear"/, 'landscape row');
  for (const area of ['left', 'cam', 'med', 'tabs', 'clear'])
    assert.match(block, new RegExp(`grid-area:${area}`), area);
});

test('D03 deployment Start is pinned outside the scroll area', () => {
  assert.match(deploy, /<div class="deploy-scroll">/);
  assert.ok(deploy.indexOf('data-act="auto"') < deploy.indexOf('deployStartBtn'));
  assert.match(block, /#deployStartBtn\{position:static;flex:none\}/);
  assert.match(block, /\.deploy-scroll\{overflow-y:auto/);
});

test('D18/D19/D24 targets and sticky actions', () => {
  assert.match(block, /\.sc-chip\{min-height:44px\}/);
  assert.match(block, /\.brief-actions\{position:fixed;/);
  assert.match(block, /\.res-actions\{flex:none/);
  assert.match(html, /class="brief-actions"/);
  assert.match(html, /class="res-actions"/);
});

test('D23 coarse-pointer help swaps desktop wording', () => {
  assert.match(menu, /swap\(\$\('help'\)\); swap\(\$\('setup'\)\)/);
  assert.match(menu, /replace\(\/left-click\/gi, 'tap'\)/);
  assert.match(menu, /replace\(\/WASD\/g, 'Drag'\)/);
});
