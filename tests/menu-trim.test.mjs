// Menu scope trim (Ian, Dec 25 2026): the historical menu shows exactly
// five battles - Agincourt, Plevna, Calugareni, Posada, Targoviste.
// Sarmizegetusa, Rovine, Vaslui, Bannockburn, Crecy, Grunwald and
// Hastings are archived: hidden from the menu, NOT deleted. Their data
// stays in the registry (scenario/history/factions/intro) and stays
// loadable by debug/direct id; removing an id from
// ARCHIVED_BATTLE_IDS (src/data/registry.ts) restores it to the menu.
// Custom / test (field battle + arena) / siege surfaces stay.
// No balance/QA scope on the archived seven beyond compile + this
// menu regression suite.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ALL_SCENARIOS, HISTORY, INTRO_BY_SCENARIO, REGISTRY, FACTION_IDS,
  MENU_SCENARIOS, ARCHIVED_SCENARIOS, MENU_IDS, ARCHIVED_IDS,
} from './data-helper.mjs';
import { buildRegistry, ARCHIVED_BATTLE_IDS } from '../src/data/registry.ts';
import { SIEGE, customBattleScenario } from '../src/data/custom.ts';

const KEPT = ['posada', 'targoviste', 'calugareni', 'plevna', 'agincourt'];
const ARCHIVED = ['sarmizegetusa', 'rovine', 'vaslui', 'hastings',
  'bannockburn', 'crecy', 'grunwald'];

const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('menu list is exactly the kept five, in menu order', () => {
  assert.deepEqual(MENU_IDS, KEPT);
  assert.deepEqual(MENU_SCENARIOS.map(s => s.id), KEPT);
  assert.deepEqual(REGISTRY.menuIds, KEPT);
  assert.deepEqual(REGISTRY.menuScenarios.map(s => s.id), KEPT);
  // Chronological menu sort (menu.ts) over the same five.
  const chrono = [...MENU_SCENARIOS]
    .sort((a, b) => parseInt(a.year) - parseInt(b.year)).map(s => s.id);
  assert.deepEqual(chrono,
    ['posada', 'agincourt', 'targoviste', 'calugareni', 'plevna']);
});

test('archived seven are hidden from menu but retained in full', () => {
  assert.deepEqual(ARCHIVED_IDS, ARCHIVED);
  assert.deepEqual(ARCHIVED_SCENARIOS.map(s => s.id), ARCHIVED);
  assert.deepEqual([...ARCHIVED_BATTLE_IDS], ARCHIVED);
  // Disjoint, and together still the full 12-battle registry.
  assert.equal(ALL_SCENARIOS.length, 12);
  assert.deepEqual([...MENU_IDS, ...ARCHIVED_IDS].sort(),
    ALL_SCENARIOS.map(s => s.id).sort());
  for (const id of ARCHIVED) {
    assert.ok(!MENU_IDS.includes(id), `${id} leaked into menu`);
    // Direct-id lookup (the debug startScenario/openBriefing path)
    // still resolves scenario + history + factions, units intact.
    const sc = ALL_SCENARIOS.find(s => s.id === id);
    assert.ok(sc, `${id} scenario deleted`);
    assert.ok(sc.units.length > 0, `${id} units empty`);
    assert.ok(HISTORY[id]?.briefing?.length, `${id} history deleted`);
    assert.ok(FACTION_IDS[id]?.a && FACTION_IDS[id]?.b,
      `${id} faction ids deleted`);
  }
  // Hastings intro survives archiving (data retained, not stripped).
  assert.ok(INTRO_BY_SCENARIO.hastings?.shots?.length,
    'hastings intro deleted');
});

test('archiving is reversible: empty list restores all 12 to menu', () => {
  const modules = REGISTRY.battles.map(b => ({ default: b }));
  const restored = buildRegistry(modules, []);
  assert.deepEqual(restored.menuIds, ALL_SCENARIOS.map(s => s.id));
  assert.deepEqual(restored.archivedIds, []);
  // A different archive list archives exactly that battle.
  const one = buildRegistry(modules, ['agincourt']);
  assert.deepEqual(one.archivedIds, ['agincourt']);
  assert.equal(one.menuIds.length, 11);
  assert.ok(!one.menuIds.includes('agincourt'));
  // Duplicate archive ids are a loud registry error, not silent.
  assert.throws(() => buildRegistry(modules, ['rovine', 'rovine']),
    /duplicate archived battle id/);
});

test('menu wiring: buildMenu renders MENU_SCENARIOS only', () => {
  const menu = read('src/menu.ts');
  assert.match(menu, /MENU_SCENARIOS/);
  const menuFn = menu.slice(menu.indexOf('export function menuScenarios'),
    menu.indexOf('export function buildMenu'));
  assert.match(menuFn, /MENU_SCENARIOS/);
  assert.doesNotMatch(menuFn, /ALL_SCENARIOS/);
  // Briefing by direct id still resolves archived battles (debug QA),
  // unknown ids fall back to a menu battle, never an archived one.
  assert.match(menu, /ALL_SCENARIOS\.find\(s => s\.id === id\) \|\| MENU_SCENARIOS\[0\]/);
  // Chronological label matches the kept range.
  assert.match(menu, /chronological \(1330-1877\)/);
});

test('custom/test/siege surfaces stay on the menu', () => {
  const html = read('index.html');
  for (const id of ['scenarioList', 'sortToggle',
    'testBtn', 'testWatchBtn',                       // field-battle test
    'siegeAtkBtn', 'siegeDefBtn', 'siegeWatchBtn',   // siege
    'customBtn', 'customWatchBtn'])                  // custom
    assert.ok(html.includes(`id="${id}"`), `menu surface #${id} gone`);
  const menu = read('src/menu.ts');
  assert.match(menu, /arenaCard/, 'test arena card gone');
  assert.match(menu, /Quick Arena/, 'test arena quick start gone');
  assert.equal(SIEGE.id, 'siege');
  assert.equal(customBattleScenario(1, 0, false, 1).id, 'custom');
  // Menu copy names the kept scope, not the archived seven.
  assert.match(html, /Five historical battles, 1330 to 1877/);
  const sub = html.slice(html.indexOf('menu-sub'), html.indexOf('historicalSection'));
  for (const name of ['Sarmizegetusa', 'Rovine', 'Vaslui', 'Bannockburn',
    'Crecy', 'Grunwald', 'Hastings', 'Twelve'])
    assert.ok(!sub.includes(name), `menu copy still promises ${name}`);
});

test('defaults/backdrop are kept battles, debug direct-id retained', () => {
  const main = read('src/main.ts');
  assert.doesNotMatch(main, /vaslui/, 'menu backdrop is archived Vaslui');
  assert.match(main, /MENU_SCENARIOS\.find\(s => s\.id==='calugareni'\)/);
  const core = read('src/core.ts');
  assert.doesNotMatch(core, /ALL_SCENARIOS\[0\]/,
    'initial scenario is archived ALL_SCENARIOS[0]');
  assert.match(core, /MENU_SCENARIOS\[0\]/);
  const debug = read('src/debug.ts');
  // Debug/QA can still list + start archived battles by direct id,
  // and can report the menu/archived split.
  assert.match(debug, /listScenarios: \(\) => \[\.\.\.ALL_SCENARIOS\.map/);
  assert.match(debug, /menuScenarios:/);
  assert.match(debug, /archivedScenarios:/);
  assert.doesNotMatch(debug, /\|\| ALL_SCENARIOS\[0\]/,
    'unknown debug id falls back to an archived battle');
});
