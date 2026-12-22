// UI diet regression guards (Attila/Empire footage): battlefield-dominant
// HUD zones. Static DOM/CSS contract checks; live geometry (no-overlap at
// 1440x900 / 390x844 / 844x390) is tests/ui-diet-geometry.mjs, run manually
// because it needs the browser lane.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const menu = readFileSync(new URL('../src/menu.ts', import.meta.url), 'utf8');
const hud = readFileSync(new URL('../src/hud.ts', import.meta.url), 'utf8');

// Slice of markup between two markers, for zone-membership assertions.
const between = (a, b) => {
  const i = html.indexOf(a), j = html.indexOf(b, i);
  assert.ok(i >= 0 && j > i, `markers ${a} .. ${b}`);
  return html.slice(i, j);
};

test('top-center cluster holds only balance, clock, pause, speed, objective', () => {
  const top = between('<div id="topbar"', '<div id="leftStack">');
  for (const id of ['balanceWrap', 'clock', 'pauseBtn', 'speedBtn', 'objectiveBar'])
    assert.ok(top.includes(`id="${id}"`), `topbar has ${id}`);
  for (const id of ['soundBtn', 'qualityBtn', 'helpBtn', 'boxesBtn', 'restartBtn', 'menuBtn', 'fps'])
    assert.ok(!top.includes(`id="${id}"`), `topbar must not hold ${id} (pause sheet only)`);
});

test('every moved control is reachable in the pause sheet, exit included', () => {
  const sheet = between('<div id="pauseSheet"', '<div id="minimapWrap"');
  for (const id of ['resumeBtn', 'soundBtn', 'qualityBtn', 'helpBtn', 'boxesBtn',
                    'restartBtn', 'menuBtn', 'fps'])
    assert.ok(sheet.includes(`id="${id}"`), `pause sheet has ${id}`);
  assert.ok(sheet.includes('Exit to Main Menu'), 'exit is labeled, not an icon');
  assert.ok(menu.includes("$('resumeBtn')"), 'resume button is wired');
});

test('advisor and toasts stack top-left; minimap top-right; panel bottom-left', () => {
  const stack = between('<div id="leftStack">', '<div id="pauseSheet"');
  for (const id of ['advisor', 'advisorDo', 'advisorDismiss', 'toasts', 'hint', 'hintDismiss'])
    assert.ok(stack.includes(`id="${id}"`), `left stack has ${id}`);
  const diet = html.slice(html.indexOf('UI diet (Attila/Empire footage)'));
  assert.match(diet, /#leftStack\{position:fixed;top:/, 'left stack anchored top-left');
  assert.match(diet, /#advisor\{position:static/, 'advisor flows in the stack, not bottom-center');
  assert.match(diet, /#minimapWrap\{top:[^}]*right:/, 'minimap top-right');
  assert.match(diet, /#selPanel\{left:[^}]*bottom:/, 'selected panel bottom-left');
  assert.match(diet, /#topbar\{top:[^}]*left:50%/, 'balance cluster top-center, not a full-width bar');
  assert.match(diet, /#unitCards\{left:calc\(272px/, 'card strip reserves the side zones');
});

test('standing UX rules survive the diet', () => {
  assert.ok(!/data-act="charge"|>Charge</.test(hud), 'no Charge button');
  assert.ok(hud.includes('id="formSelect"'), 'formation stays a dropdown in the panel');
  assert.ok(hud.includes("G.selExpanded?'Less':'More'"), 'detail stays behind More');
  assert.ok(menu.includes("localStorage.setItem('boe-hint-dismissed'"),
    'hint dismissal is remembered');
  assert.ok(hud.includes('advisorDismissedUntil'), 'advisor stays dismissible/capped');
});
