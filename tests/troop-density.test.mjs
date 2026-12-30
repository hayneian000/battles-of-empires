// Troop density (men per unit 1x / 1.5x / 2x, deep footprint).
// Pure helpers + the real computeFormationSlots extracted from
// src/units.ts (three/scene imports keep node from importing it whole;
// same extraction pattern as tests/collision.test.mjs); the setting
// and its labels are used on the running app (tests/app-harness.mjs).
// Perf/balance evidence: docs/changelog/troop-density.md,
// scripts/qa-troop-density.mjs.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { closeApp, openApp } from './app-harness.mjs';
import { WEAPONS } from '../src/data/weapons/index.ts';

const units = readFileSync(new URL('../src/units.ts', import.meta.url), 'utf8');

function extract(src, begin, end) {
  const i = src.indexOf(begin), j = src.indexOf(end, i);
  assert.ok(i >= 0 && j > i, `extract ${begin} .. ${end}`);
  return src.slice(i, j);
}
function loadJs(code, params = {}) {
  const js = ts.transpileModule(code, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  const names = Object.keys(params);
  new Function('module', 'exports', ...names, js)(mod, mod.exports, ...names.map(n => params[n]));
  return mod.exports;
}

const pure = loadJs(extract(units, '// === PURE TROOP DENSITY BEGIN ===',
  '// === PURE TROOP DENSITY END ==='));
const { normalizeMenScale, menCountFor, rankScaleFor, scaledRanksFor, squareSideFor } = pure;

// computeFormationSlots with its three external deps stubbed; the
// density state (battleMenScale/Footprint) is injected per call via
// the scaledRanks/squareSideFor closures the real code closes over.
function slotsFor({ men, formation = 'line', def = {}, width = 0, scale = 1, fp = 'deep', initial = men }) {
  const code = extract(units, 'export function computeFormationSlots',
    '\nexport function slotWorld');
  const { computeFormationSlots } = loadJs(code, {
    WEAPONS,
    ARTILLERY: { cannon1700: { guns: 4 }, bombard: { guns: 2 } },
    clamp: (v, a, b) => Math.max(a, Math.min(b, v)),
    scaledRanks: base => scaledRanksFor(base, scale, fp),
    squareSideFor: per => squareSideFor(per, scale),
    battleMenScale: scale,
  });
  const u = {
    id: 7, formation, width, initial,
    def: { mounted: false, missile: null, artillery: null, ...def },
    men: Array.from({ length: men }, () => ({ alive: true })),
  };
  return computeFormationSlots(u);
}
const widthOf = slots => Math.max(...slots.map(s => Math.abs(s.x))) * 2;
const depthOf = slots => Math.max(...slots.map(s => s.z));

test('only 1 / 1.5 / 2 are legal scales', () => {
  assert.equal(normalizeMenScale(1), 1);
  assert.equal(normalizeMenScale(1.5), 1.5);
  assert.equal(normalizeMenScale(2), 2);
  for (const v of [0, 0.5, 1.25, 3, NaN, -2]) assert.equal(normalizeMenScale(v), 1, String(v));
});

test('men count multiplies def x spawn x difficulty x density, floor 6', () => {
  assert.equal(menCountFor(64, 1, 1, 1), 64);
  assert.equal(menCountFor(64, 1, 1, 1.5), 96);
  assert.equal(menCountFor(64, 1, 1, 2), 128);
  assert.equal(menCountFor(64, 1.2, 1.15, 2), Math.round(64 * 1.2 * 1.15 * 2));
  assert.equal(menCountFor(14, 1, 1, 2), 28); // general retinue scales too
  assert.equal(menCountFor(26, 1, 1, 2), 52); // artillery crew scales (guns fixed)
  assert.equal(menCountFor(12, 0.5, 0.85, 1), 6); // floor
  assert.equal(menCountFor(64, 1, 1, 7), 64); // illegal scale = standard
});

test('army ratios preserved: both sides scale by the same factor', () => {
  // Agincourt-ish authored totals scale without ratio drift beyond rounding.
  const a = [53, 53, 72, 72, 16], b = [57, 57, 57, 38, 54];
  for (const s of [1.5, 2]) {
    const sum = (xs, k) => xs.reduce((t, m) => t + menCountFor(m, 1, 1, k), 0);
    const ratio1 = sum(a, 1) / sum(b, 1), ratioS = sum(a, s) / sum(b, s);
    assert.ok(Math.abs(ratioS / ratio1 - 1) < 0.02, `scale ${s} ratio drift`);
  }
});

test('deep footprint: ranks scale, frontage preserved', () => {
  // Melee foot 60 men / 3 ranks = 20 files.
  const base = slotsFor({ men: 60 });
  const large = slotsFor({ men: 90, scale: 1.5 });
  const huge = slotsFor({ men: 120, scale: 2 });
  assert.equal(base.length, 60); assert.equal(large.length, 90); assert.equal(huge.length, 120);
  // Width within one file spacing of authored at both scales
  // (1.5x rounds 3 ranks to 5, so files 18 vs 20: slightly narrower).
  assert.ok(Math.abs(widthOf(huge) - widthOf(base)) <= 0.82,
    `huge width ${widthOf(huge)} vs base ${widthOf(base)}`);
  assert.ok(widthOf(large) <= widthOf(base) + 0.82 && widthOf(large) >= widthOf(base) - 2 * 0.82,
    `large width ${widthOf(large)} vs base ${widthOf(base)}`);
  // Depth grows instead: 3 ranks -> 5 -> 6.
  assert.ok(depthOf(large) > depthOf(base), 'large deeper');
  assert.ok(depthOf(huge) > depthOf(large), 'huge deeper still');
  assert.ok(Math.abs(depthOf(huge) - 5 * 1.15) < 0.4, `huge depth ${depthOf(huge)}`);
});

test('deep footprint: missile foot and cavalry keep frontage', () => {
  // Longbow/musket line 64 men / 2 ranks = 32 files (the widest lines).
  const bow = { missile: 'bow' };
  const b1 = slotsFor({ men: 64, def: bow });
  const b2 = slotsFor({ men: 128, def: bow, scale: 2 });
  assert.ok(Math.abs(widthOf(b2) - widthOf(b1)) <= 0.82,
    `missile width ${widthOf(b2)} vs ${widthOf(b1)}`);
  assert.ok(Math.abs(depthOf(b2) - 3 * 1.15) < 0.4, 'missile 4 ranks at 2x');
  // Cavalry 36 / 2 ranks at 1.7m spacing.
  const cav = { mounted: true };
  const c1 = slotsFor({ men: 36, def: cav });
  const c2 = slotsFor({ men: 72, def: cav, scale: 2 });
  assert.ok(Math.abs(widthOf(c2) - widthOf(c1)) <= 1.7,
    `cav width ${widthOf(c2)} vs ${widthOf(c1)}`);
  assert.ok(Math.abs(depthOf(c2) - 3 * 2.6) < 0.01, 'cav 4 ranks at 2x');
});

test('wide footprint (rejected variant) doubles frontage - bench only', () => {
  const base = slotsFor({ men: 60 });
  const wide = slotsFor({ men: 120, scale: 2, fp: 'wide' });
  assert.ok(widthOf(wide) > widthOf(base) * 1.9, 'wide frontage ~2x');
  assert.equal(rankScaleFor(2, 'wide'), 1);
  assert.equal(rankScaleFor(2, 'deep'), 2);
  assert.ok(Math.abs(rankScaleFor(2, 'sqrt') - Math.SQRT2) < 1e-9);
});

test('shieldwall/testudo/loose deepen; column and wedge already scale', () => {
  const sw1 = slotsFor({ men: 60, formation: 'shieldwall' });
  const sw2 = slotsFor({ men: 120, formation: 'shieldwall', scale: 2 });
  assert.ok(Math.abs(widthOf(sw2) - widthOf(sw1)) <= 0.72, 'shieldwall frontage');
  assert.ok(depthOf(sw2) > depthOf(sw1) * 1.8, 'shieldwall 4->8 ranks');
  const col2 = slotsFor({ men: 120, formation: 'column', scale: 2 });
  assert.ok(widthOf(col2) <= 5 * 0.85 + 0.01, 'column stays 6 files');
  const loose2 = slotsFor({ men: 96, formation: 'loose', def: { missile: 'bow' }, scale: 2 });
  const loose1 = slotsFor({ men: 48, formation: 'loose', def: { missile: 'bow' } });
  assert.ok(Math.abs(widthOf(loose2) - widthOf(loose1)) <= 2.1, 'loose frontage');
});

test('square side grows sqrt(scale), spacing stays outside body diameter-ish', () => {
  const sq1 = slotsFor({ men: 64, formation: 'square' });
  const sq2 = slotsFor({ men: 128, formation: 'square', scale: 2 });
  const ratio = widthOf(sq2) / widthOf(sq1);
  assert.ok(ratio > 1.3 && ratio < 1.55, `square side ratio ${ratio}`);
  // Perimeter spacing at 2x: 0.85/sqrt2 = 0.60m vs 0.68m body diameter:
  // mild contact the solver resolves, not the 0.425m of a fixed side.
  assert.ok(0.85 / Math.SQRT2 > 0.55);
  assert.equal(squareSideFor(16, 1), Math.max(9, 16 * 0.85));
});

test('artillery crew deepens behind fixed guns, width preserved', () => {
  const art = { artillery: 'cannon1700' };
  const a1 = slotsFor({ men: 26, def: art });
  const a2 = slotsFor({ men: 52, def: art, scale: 2 });
  assert.ok(Math.abs(widthOf(a2) - widthOf(a1)) < 0.01, 'gun line width fixed');
  assert.ok(depthOf(a2) > depthOf(a1), 'crew block deeper');
});

test('explicit width drag still sets files exactly at any scale', () => {
  const drag = slotsFor({ men: 128, def: { missile: 'musket' }, width: 16.4, scale: 2 });
  assert.ok(widthOf(drag) <= 16.4 + 0.82, `drag width ${widthOf(drag)}`);
  assert.ok(depthOf(drag) > 3 * 1.15, 'dragged narrow = deeper for real');
});

test('casualties: deep line keeps frontage as men fall (dressed strength)', () => {
  // 120-man unit at half strength: files shrink at ~half casualty rate,
  // same fractional behaviour as the 60-man unit at half strength.
  const full = slotsFor({ men: 120, scale: 2, initial: 120 });
  const half = slotsFor({ men: 60, scale: 2, initial: 120 });
  const baseHalf = slotsFor({ men: 30, initial: 60 });
  const baseFull = slotsFor({ men: 60, initial: 60 });
  assert.ok(widthOf(half) > widthOf(full) * 0.6, 'frontage held at half strength');
  assert.ok(Math.abs(widthOf(half) / widthOf(full)
    - widthOf(baseHalf) / widthOf(baseFull)) < 0.15, 'same fractional shrink as 1x');
});

let app;
before(async () => { app = await openApp(); });
after(closeApp);
const men = (a = app) => a.eval(() => { const { G } = window.T, u = G.units[0];
  u.slotsCache = null; const s = window.T.units.formationSlots(u);
  const span = k => Math.max(...s.map(p => p[k])) - Math.min(...s.map(p => p[k]));
  return { a: G.initialMen.a, b: G.initialMen.b, unit: u.men.length, width: span('x'), depth: span('z') }; });
const button = '#pauseBtns .tbtn[data-tip^="Men in every unit"]';

test('setting is snapshotted at battle creation, not read live by slots', async () => {
  await app.battle('custom'); const one = await men();
  await app.eval(() => { window.T.G.menScale = 2; });
  assert.deepEqual(await men(), one, 'changing it mid-battle touches nobody on the field');
  await app.battle('custom'); const two = await men();
  assert.deepEqual([two.unit, two.a, two.b], [one.unit * 2, one.a * 2, one.b * 2], 'the next battle has both armies doubled');
  await app.eval(() => { window.T.G.menScale = 1; });
});

test('core: ?men= override, saved choice, then default', async () => {
  const scale = a => a.eval(() => window.T.G.menScale);
  assert.equal(await scale(app), 1, 'default');
  const saved = await openApp({ before: () => localStorage.setItem('boe-men-scale', '1.5') });
  assert.equal(await scale(saved), 1.5, 'saved choice'); await saved.close();
  const url = await openApp({ query: '?men=2', before: () => localStorage.setItem('boe-men-scale', '1.5') });
  assert.equal(await scale(url), 2, 'URL override wins'); await url.close();
  const bad = await openApp({ query: '?men=7', before: () => localStorage.setItem('boe-men-scale', '9') });
  assert.equal(await scale(bad), 1, 'nonsense is ignored'); await bad.close();
});

test('player-facing semantics: deeper not wider, next battle, both armies', async () => {
  await app.battle('custom'); const one = await men();
  await app.eval(() => window.T.menu.togglePause());
  const labels = [await app.text(button)];
  for (let i = 0; i < 2; i++) { await app.click(button); labels.push(await app.text(button)); }
  assert.deepEqual(labels, ['STANDARD (1x)', 'LARGE (1.5x)', 'HUGE (2x)'].map(l => `Troops per unit: ${l}`));
  assert.match(await app.text('#infoBar'), /from the next battle.*2x men in deeper formations, both armies alike/);
  assert.match(await app.eval(s => document.querySelector(s).dataset.tip, button), /both armies.*deeper, not wider.*next battle/);
  assert.deepEqual(await men(), one, 'this battle is unchanged, as announced');
  // the choice survives a reload, and the promise holds
  await app.reload(); await app.battle('custom'); const two = await men();
  assert.equal(two.unit, one.unit * 2);
  assert.ok(Math.abs(two.width - one.width) < 1 && two.depth > one.depth * 1.8,
    `deeper, not wider: ${one.width}x${one.depth} -> ${two.width}x${two.depth}`);

  // the same choice sits in the briefing and in custom setup
  await app.eval(() => window.T.menu.backToMenu());
  for (const [open, root, back] of [['.sc-card[data-scenario="posada"]', '#briefing', '#briefBack'],
    ['#customBtn', '#setup', '#customBackBtn']]) {
    await app.click(open);
    const on = () => app.eval(r => [...document.querySelectorAll(`${r} [data-men-seg] button`)]
      .filter(b => b.classList.contains('on')).map(b => b.dataset.v), root);
    assert.deepEqual(await on(), ['2'], `${root} shows the current choice`);
    await app.click(`${root} [data-men-seg] [data-v="1"]`);
    assert.deepEqual([await on(), await app.eval(() => window.T.G.menScale)], [['1'], 1], `${root} sets it`);
    await app.eval(() => { document.querySelector('[data-men-seg] [data-v="2"]').click(); });
    await app.click(back);
  }
  assert.deepEqual(app.errors, []);
});
