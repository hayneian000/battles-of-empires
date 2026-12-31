// BOE-143: startScenario('test') silently started the first menu battle
// (Posada today, Sarmizegetusa when found) because 'test' fell through to
// a MENU_SCENARIOS[0] fallback. 'test' is the menu Field Battle, i.e. the
// 1700s custom scenario (startObserver already mapped it that way).
// Unknown ids must fail loudly instead of starting the wrong battle.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolveScenarioId } from '../src/data/custom.ts';
import { ALL_SCENARIOS } from './data-helper.mjs';

test("'test' resolves to the field/custom battle, not a menu fallback", () => {
  assert.equal(resolveScenarioId('test', ALL_SCENARIOS).id, 'custom');
  assert.equal(resolveScenarioId('custom', ALL_SCENARIOS).id, 'custom');
  assert.equal(resolveScenarioId('siege', ALL_SCENARIOS).id, 'siege');
});

test('every registered battle id resolves to itself', () => {
  for (const sc of ALL_SCENARIOS)
    assert.equal(resolveScenarioId(sc.id, ALL_SCENARIOS).id, sc.id);
});

test('unknown id throws and names the id, never falls back', () => {
  assert.throws(() => resolveScenarioId('bogus', ALL_SCENARIOS), /bogus/);
  assert.throws(() => resolveScenarioId('', ALL_SCENARIOS), /unknown scenario/i);
  assert.throws(() => resolveScenarioId('Test', ALL_SCENARIOS), /unknown scenario/i);
});

test('debug entry points use the shared resolver, no silent fallback left', () => {
  const src = readFileSync(new URL('../src/debug.ts', import.meta.url), 'utf8');
  assert.ok(!src.includes('MENU_SCENARIOS[0]'),
    'debug.ts still has a MENU_SCENARIOS[0] fallback');
  for (const entry of ['startScenario', 'startObserver', 'startDeployment'])
    assert.ok(src.includes(entry), `${entry} missing`);
  assert.ok((src.match(/resolveScenarioId\(/g) || []).length >= 3,
    'startScenario/startObserver/startDeployment must all resolve via resolveScenarioId');
});
