// Observer AI vs AI mode (Ian): watch any battle, inspect any unit
// with no orders, strength+morale graphs, event journal, take
// control either side, rematch same/new seed. Pure cores extracted
// from hud.ts/battle.ts and exercised exactly as the game runs them;
// DOM wiring asserted as static contract (hud/menu cannot be
// imported by node). Live behaviour: scripts/qa-observer.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const hud = readFileSync(new URL('../src/hud.ts', import.meta.url), 'utf8');
const battle = readFileSync(new URL('../src/battle.ts', import.meta.url), 'utf8');
const menu = readFileSync(new URL('../src/menu.ts', import.meta.url), 'utf8');
const debug = readFileSync(new URL('../src/debug.ts', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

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
const { weightedMorale, diffObserverEvents, observerGraphPoints } =
  extract(hud, '// === PURE OBSERVER CORE BEGIN ===',
    '// === PURE OBSERVER CORE END ===');
const { battleSeed, nextSeed } =
  extract(battle, '// === PURE SEED CORE BEGIN ===',
    '// === PURE SEED CORE END ===');

const U = (id, name, side, state, extra = {}) => ({ id, name, side, state,
  shattered: false, generalDead: false, general: false, ...extra });
const W = (extra = {}) => ({ engagedAny: false, ambush: false, gatehouse: false,
  gateDestroyed: false, objectivePhase: 0, supplies: 0, sultan: false,
  winner: '', alarmBand: 0, ...extra });

test('journal: rout, rally, shattered, banner falls, escaped', () => {
  const prev = [U(1, 'Line A', 'a', 'steady'), U(2, 'Cav B', 'b', 'routing'),
    U(3, 'Guns A', 'a', 'steady'), U(4, 'King B', 'b', 'steady', { general: true })];
  const curr = [U(1, 'Line A', 'a', 'routing', { shattered: true }),
    U(2, 'Cav B', 'b', 'wavering'), U(3, 'Guns A', 'a', 'destroyed'),
    U(4, 'King B', 'b', 'escaped')];
  const ev = diffObserverEvents(prev, curr, W(), W(), 123, 'Wallachia', 'Hungary');
  const kinds = ev.map(e => e.kind);
  assert.ok(kinds.includes('rout') && kinds.includes('shattered'));
  assert.ok(kinds.includes('rally') && kinds.includes('banner'));
  assert.ok(kinds.includes('escaped'));
  assert.ok(ev.every(e => e.t === 123));
  assert.match(ev.find(e => e.kind === 'banner').text, /banner falls/);
});

test('journal: general down outranks banner; general rout named', () => {
  const prev = [U(1, 'Gen A', 'a', 'steady', { general: true }),
    U(2, 'Gen B', 'b', 'steady', { general: true })];
  const curr = [U(1, 'Gen A', 'a', 'destroyed', { general: true, generalDead: true }),
    U(2, 'Gen B', 'b', 'routing', { general: true })];
  const ev = diffObserverEvents(prev, curr, W(), W(), 50, 'Aland', 'Bland');
  assert.equal(ev.filter(e => e.kind === 'general').length, 1);
  assert.match(ev.find(e => e.kind === 'general').text, /Aland general has fallen/);
  assert.ok(!ev.some(e => e.kind === 'banner'), 'no double banner event for general');
  assert.match(ev.find(e => e.kind === 'rout').text, /general flees/);
});

test('journal: world events fire once on transition only', () => {
  const ev = diffObserverEvents([], [], W(), W({ engagedAny: true, ambush: true,
    gateDestroyed: true, gatehouse: true, objectivePhase: 1, supplies: 2,
    sultan: true, alarmBand: 2, winner: 'b' }), 300, 'Aland', 'Bland');
  assert.deepEqual(ev.map(e => e.kind),
    ['contact', 'ambush', 'objective', 'objective', 'objective', 'objective',
     'objective', 'objective', 'winner']);
  assert.match(ev.at(-1).text, /Bland wins/);
  // steady state: no repeats
  const again = diffObserverEvents([], [], W({ engagedAny: true, winner: 'b' }),
    W({ engagedAny: true, winner: 'b' }), 301, 'Aland', 'Bland');
  assert.equal(again.length, 0);
  // first sample (no prev world) invents nothing
  assert.equal(diffObserverEvents([], [], null, W({ engagedAny: true }), 0, 'A', 'B').length, 0);
});

test('weighted morale + graph scaling', () => {
  assert.equal(weightedMorale([{ men: 100, morale: 80 }, { men: 50, morale: 20 }]), 60);
  assert.equal(weightedMorale([]), 0);
  const samples = [{ t: 0, aFight: 500, bFight: 480, aMorale: 70, bMorale: 65 },
    { t: 120, aFight: 300, bFight: 400, aMorale: 40, bMorale: 55 }];
  const pts = observerGraphPoints(samples, 'aFight', 640, 100, 500);
  assert.equal(pts.length, 2);
  assert.ok(pts[0].y < pts[1].y, 'falling strength falls on graph');
  assert.ok(pts[1].x > pts[0].x && pts[1].x <= 640);
  assert.deepEqual(observerGraphPoints([], 'aFight', 640, 100, 500), []);
  assert.deepEqual(observerGraphPoints(samples, 'aFight', 640, 100, 0), []);
});

test('seed plumbing: explicit seed wins, nextSeed distinct + stable', () => {
  assert.equal(battleSeed('vaslui', 'a', 424242), 424242);
  assert.equal(battleSeed('vaslui', 'a'), battleSeed('vaslui', 'a'));
  assert.notEqual(nextSeed(424242), 424242);
  assert.equal(nextSeed(424242), nextSeed(424242));
  assert.notEqual(nextSeed(1), nextSeed(2));
});

test('entry points: menu, briefing, test, siege, custom all watch', () => {
  for (const id of ['testWatchBtn', 'siegeWatchBtn', 'customWatchBtn',
    'customSetupWatchBtn', 'briefWatchBtn'])
    assert.ok(html.includes(`id="${id}"`), id);
  assert.match(html, /Watch AI vs AI/);
  for (const id of ['testWatchBtn', 'siegeWatchBtn', 'customSetupWatchBtn',
    'customWatchBtn', 'briefWatchBtn'])
    assert.ok(menu.includes(`$('${id}')`), `${id} wired`);
  assert.match(menu, /startBattle\(sc, side, true, watchSeed\(\)\)/,
    'watch starts aiVsAi with a shown seed');
  assert.match(menu, /G\.difficulty = 'normal'; \/\/ even terms/);
  assert.match(menu, /buildCustom\(true\)/, 'custom watch is even, difficulty-free');
});

test('inspect any unit, no orders while watching', () => {
  assert.match(hud, /return G\.aiVsAi \? \[\.\.\.G\.units\]/, 'cards both armies');
  assert.match(hud, /function observerUnitAt/, 'either-side picking');
  assert.match(hud, /const inspectOnly = G\.aiVsAi \|\| u\.side !== G\.playerSide/);
  assert.match(hud, /if \(inspectOnly\) \{[\s\S]*?btn\('takecontrol'/,
    'inspect panel offers take control, not orders');
  assert.match(hud, /let formSelect = '';/);
  assert.match(hud, /formSelect = u\.def\.formations\.length > 1/,
    'formation dropdown only in the orders branch');
  assert.match(hud, /Watching AI vs AI: inspect only, no orders/);
  assert.match(hud, /const list = G\.selected\.filter\(u => isPlayer\(u\)\);/,
    'order buttons never act for AI units');
  assert.ok(!hud.includes('isPlayer(u) || G.aiVsAi'), 'old aiVsAi order leak gone');
  assert.match(battle, /\$\('boxBtn'\)\.classList\.toggle\('hidden', ai\)/);
});

test('take control either side stops AI for that side', () => {
  assert.match(battle, /export function takeControl\(side: Side\): boolean/);
  assert.match(battle, /if \(!G\.aiVsAi \|\| G\.phase !== 'battle' \|\| G\.winner\) return false/);
  assert.match(battle, /G\.playerSide = side;\s*\n\s*G\.aiVsAi = false;/);
  assert.match(battle, /buildUnitCards\(\);\s*\n\s*updateSelPanel\(\); updateHUD\(true\)/);
  assert.match(hud, /requestTakeControl\(u\.side\)/, 'panel take control via contracts port');
  assert.ok(!hud.includes("from './battle'"), 'no hud -> battle import (code-split direction)');
  assert.match(battle, /registerTakeControlHandler\(takeControl\)/);
  for (const id of ['obsTakeA', 'obsTakeB'])
    assert.ok(html.includes(`id="${id}"`) && menu.includes(`$('${id}')`), id);
});

test('graphs + journal in pause and results, modal-stable', () => {
  for (const id of ['obsBox', 'obsGraph', 'obsJournal', 'resObsBox',
    'resObsGraph', 'resObsJournal', 'obsRematchSameBtn', 'obsRematchNewBtn',
    'resRematchSameBtn', 'resRematchNewBtn'])
    assert.ok(html.includes(`id="${id}"`), id);
  assert.match(html, /\.obs-journal\{[^}]*overscroll-behavior:contain/);
  assert.match(html, /\.obs-journal\{[^}]*max-height:min\(220px,32svh\)/);
  assert.match(html, /\.obs-graph\{[^}]*width:100%/);
  assert.ok(!/\dvh/.test(html.replaceAll('dvh', '').replaceAll('svh', '')),
    'no bare vh (modal stability)');
  assert.match(hud, /export function sampleObserver/);
  assert.match(hud, /export function renderObserverPanels/);
  assert.match(menu, /renderObserverPanels\(\); \}/, 'pause opens render graphs/journal');
  assert.match(debug, /stepSim\(1\/20\); sampleObserver\(\);/,
    'fast-forward keeps true journal timestamps');
});

test('rematch same/new seed + restart preserve seed', () => {
  assert.match(menu, /rematchWatch\(getBattleSeed\(\)\)/);
  assert.match(menu, /rematchWatch\(nextSeed\(getBattleSeed\(\)\)\)/);
  // Restart/rematch keep the seed; player restarts re-enter the
  // deployment phase, observer restarts skip it (deploy gated on
  // !G.aiVsAi so the observer table never sees AI deployment plans).
  assert.match(menu, /startBattle\(G\.scenario, G\.playerSide, G\.aiVsAi, getBattleSeed\(\),\s*G\.aiVsAi \? \{\} : \{ deploy: true/);
  assert.match(battle, /resetObserver\(seedValue, ai\)/);
  assert.match(debug, /startObserver:/);
  assert.match(debug, /takeControl:/);
  assert.match(debug, /observerState:/);
});
