// Split from target-ammo-general.test.mjs (#43 step 4): wiring of command rules into combat/ai/morale/objectives/orders (static contract).
// Tests moved without changing them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';


const src = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
const combat = src('../src/combat.ts');
const ai = src('../src/ai.ts');
const morale = src('../src/morale.ts');
const objectives = src('../src/objectives.ts');
const orders = src('../src/orders.ts');

test('wiring: combat fire control, resupply tick, general shock', () => {
  assert.match(combat, /pickFireTarget\(fireCandidates/);
  assert.match(combat, /friendlyFireCheck\(u, target/);
  assert.match(combat, /clearAlternateTarget/);
  assert.match(combat, /if \(updateResupply\(u, dt\)\) return;/);
  assert.match(combat, /supplyOwnerSide\(f\.def\.x, f\.def\.z, ca, cb\) !== u\.side/);
  assert.match(combat, /generalDeathShock\(Math\.hypot\(f\.x - u\.x/);
  assert.match(combat, /export function assignFireTarget/);
  assert.ok(!combat.includes('target = nearestEnemy(u, Math.min(w.range'),
    'nearest-enemy flip-flop target selection gone');
});

test('wiring: AI executes ammo choices and rallies routers', () => {
  assert.match(ai, /function aiAmmoTick/);
  assert.match(ai, /if \(aiAmmoTick\(u, enemy, dEnemy\)\) return;/);
  assert.match(ai, /cs\.ammoMode = 'resupply'/);
  assert.match(ai, /cs\.ammoMode = 'withdraw'/);
  assert.match(ai, /assignFireTarget\(u\)/);
  assert.match(ai, /Rally first: ride to routing troops/);
  // player units never reach the AI ammo decision
  assert.match(ai, /aiControlled\(u\)/);
});

test('wiring: morale/objectives/orders share the command rules', () => {
  assert.match(morale, /rallyReady\(\{/);
  assert.match(morale, /generalRadius\(traitMods\(u\.side\)\.auraRadius/);
  assert.ok(!morale.includes('routSince > 42'), 'old flat rally timer gone');
  assert.match(objectives, /armyCollapse\(\{/);
  assert.match(objectives, /collapseReasonText\(collapse/);
  assert.ok(!objectives.includes("initialMen.a * .1"),
    'old 10% straggler-hunt collapse gone');
  assert.match(orders, /orderedTargetId = melee \|\| quiet \? null : target\.id/);
  assert.match(orders, /clearAmmoMode\(u\)/);
});
