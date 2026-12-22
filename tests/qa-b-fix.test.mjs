// QA-B defects 1+2 regression guards. Static CSS/JS contract; live
// geometry + framing (portrait 402x874 / landscape 874x402, safe-area
// insets, selected+hint+advisor+toast, several battle starts) is
// tests/qa-b-fix-geometry.mjs, run manually because it needs the
// browser lane. Framing math itself is unit-tested in gestures.test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const hud = readFileSync(new URL('../src/hud.ts', import.meta.url), 'utf8');
const scene = readFileSync(new URL('../src/scene.ts', import.meta.url), 'utf8');
const input = readFileSync(new URL('../src/input.ts', import.meta.url), 'utf8');
const block = html.slice(html.indexOf('QA-B defect 1'));
assert.ok(block.length > 500, 'QA-B CSS block present');

test('defect 1: portrait stack flows below measured topbar, safe-area included', () => {
  assert.match(block, /#leftStack\{top:var\(--stack-top,calc\(146px \+ env\(safe-area-inset-top\)/,
    'stack top is the measured topbar bottom, fallback clears the tall cluster');
  assert.match(block, /max-height:calc\(100svh - var\(--stack-top/,
    'stack max-height shrinks with the same var (stops above selected panel)');
  assert.match(block, /env\(safe-area-inset-bottom\) - 362px/,
    'panel reserve includes safe-area bottom');
  assert.ok(hud.includes('export function syncLeftStackTop()'), 'hud measures topbar');
  assert.match(hud, /getBoundingClientRect\(\)\.bottom/, 'measured, not a fixed offset');
  assert.ok(hud.includes("'--stack-top'"), 'publishes --stack-top');
  // re-measured when the objective row toggles and on viewport syncs
  assert.ok((hud.match(/syncLeftStackTop\(\)/g) || []).length >= 3,
    'sync called from updateHUD + syncModalStability');
  assert.match(block, /#toasts \.toast:nth-child\(n\+3\)\{display:none\}/,
    'third toast cannot push the portrait stack into the panel');
});

test('defect 1: landscape stack clears the centered top cluster', () => {
  assert.match(block, /@media \(orientation:landscape\) and \(pointer:coarse\)\{\s*\/\*[^*]*\*\/\s*#leftStack\{width:min\(192px,23vw\)\}/,
    'stack width capped so its right edge clears the 42vw topbar + notch inset');
});

test('defect 1: landscape toasts top-center below topbar, one at a time', () => {
  assert.match(block, /#toasts\{position:fixed;top:var\(--stack-top,118px\)/,
    'toast column cannot reach the selected panel in the left stack');
  assert.match(block, /#toasts \.toast:nth-child\(n\+2\)\{display:none\}/,
    'second toast would reach the info bar');
});

test('defect 2: coarse-pointer start framing from deployment + aspect', () => {
  assert.ok(scene.includes('startCameraFrame'), 'scene frames via pure search');
  assert.ok(scene.includes('fovForAspect'), 'portrait FOV widens in resize');
  assert.match(scene, /camera\.fov = fovForAspect\(camera\.aspect\)/);
  assert.match(scene, /if \(!G\.aiVsAi && isCoarse\(\)\) frameStartCamera\(\)/,
    'mobile only; desktop + observer keep their existing cameras');
  assert.match(scene, /G\.units !== framedUnits/, 'once per battle (new units array)');
  assert.match(scene, /G\.battleTime < 25/, 'rotate reframe only in the opening');
  assert.match(scene, /clamp\(G\.cam\.dist, 20, 340\)/, 'dist clamp admits portrait frame');
  assert.match(input, /worldPerPixel\(G\.cam\.dist, window\.innerHeight, camera\.fov\)/,
    '1:1 pan uses the actual FOV');
  assert.ok(!/clamp\(G\.cam\.dist \* (wheelZoomFactor|pinchRatio)[^)]*20, 300\)/.test(input),
    'zoom clamps match the 340 start frame (no snap on first pinch)');
});
