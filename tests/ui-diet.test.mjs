// UI diet regression guards (Attila/Empire footage): battlefield-dominant
// HUD zones. Static DOM/CSS contract checks; live geometry (no-overlap at
// MacBook 16 1728x1117 / iPhone 17 402x874 / 874x402) is
// tests/ui-diet-geometry.mjs, run manually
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

test('help text matches current controls (run default, melee, tilt, formation, exit)', () => {
  const help = between('<div id="help"', '<div id="results"');
  assert.match(help, /run is ON by default/i, 'run default stated');
  assert.ok(!/shakes formation/.test(html), 'no phantom formation-shake claim');
  assert.match(help, /<b>Melee mode<\/b> M /, 'melee mode M documented');
  assert.match(help, /dropdown in the selected-unit panel/, 'formation dropdown documented');
  assert.match(help, /tilts and rotates/, 'camera tilt documented');
  assert.match(help, /Exit to Main Menu \(tap it twice to confirm/, 'exit confirm documented');
  assert.match(html, /Run is the default pace/, 'setup help states run default');
  assert.match(menu, /Run is default; walk, melee mode \(ranged troops\), formation in panel; exit in pause/, 'touch hint current');
});

test('mobile diet pass 2: auto-fade idle, contextual objective, translucent', () => {
  assert.ok(hud.includes("classList.toggle('hud-idle'"), 'idle class toggled in hud');
  assert.ok(hud.includes('export function pokeHud'), 'pokeHud exported');
  assert.match(hud, /performance\.now\(\) - lastHudActivity > 4000/, '4s idle threshold');
  assert.match(hud, /ev\.stopPropagation\(\); ev\.preventDefault\(\);/,
    'wake tap swallowed, never an accidental order');
  assert.match(hud, /G\.battleTime > 25 && G\.scenario\.id !== 'targoviste'/,
    'objective contextual on mobile');
  const diet2 = html.slice(html.indexOf('mobile diet pass 2'), html.indexOf('modal stability'));
  assert.match(diet2, /body\.hud-idle #topbar/, 'top cluster fades');
  assert.match(diet2, /opacity:\.13;pointer-events:none/, 'zones ghost + pass through');
  assert.match(diet2, /#minimap\{width:72px;height:52px\}/, 'portrait minimap shrunk');
  assert.match(diet2, /background:rgba\(16,12,7,\.55\)/, 'topbar translucent');
  assert.ok(!/min-height:(3[0-9]|4[0-3])px/.test(diet2.replace(/min-height:64px/g,'').replace(/min-height:38px;line-height:1.2/,'')),
    'no sub-44px target introduced');
});
