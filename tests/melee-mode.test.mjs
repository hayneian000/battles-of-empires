// Melee mode for ranged troops (lane G): panel + card + M semantics
// for every missile def, mixed-selection toggle scope, artillery
// exclusion, fire-at-will suppression while ON (idle/moving too),
// bayonet attack closing instead of stopping to shoot.
// Pure core extracted from hud.ts and exercised exactly as the game
// runs it; panel, card and M key asserted on the running app
// (tests/app-harness.mjs). The combat/orders/movement half is still a
// source check: sim code, outside the UI conversion. Live seeded
// behaviour: scripts/qa-melee-mode.mjs.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { closeApp, openApp } from './app-harness.mjs';
import { UNITS } from '../src/data/units/index.ts';

const hud = readFileSync(new URL('../src/hud.ts', import.meta.url), 'utf8');
const combat = readFileSync(new URL('../src/combat.ts', import.meta.url), 'utf8');
const orders = readFileSync(new URL('../src/orders.ts', import.meta.url), 'utf8');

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
const core = extract(hud, '// === PURE MELEE MODE CORE BEGIN ===',
  '// === PURE MELEE MODE CORE END ===');
const { isMeleeModeEligible, isFireAtWillEligible, attackOrderIsMelee,
  meleeModeSuppressesFire, meleeModeSummary, fireAtWillSummary,
  meleeModeLabel, fireAtWillLabel, meleeModeBadge } = core;

const ranged = (meleeMode = false, extra = {}) =>
  ({ def: { missile: 'musket' }, meleeMode, fireAtWill: true, order: 'idle', ...extra });
const gun = (extra = {}) =>
  ({ def: { artillery: 'cannon1700' }, meleeMode: false, fireAtWill: true, order: 'idle', ...extra });
const meleeTroop = (extra = {}) =>
  ({ def: {}, meleeMode: false, fireAtWill: true, order: 'idle', ...extra });

test('every ranged def is melee-mode eligible with panel label + card badge', () => {
  const rangedDefs = Object.entries(UNITS)
    .filter(([, d]) => d.missile && !d.artillery);
  assert.ok(rangedDefs.length >= 30, `ranged defs found: ${rangedDefs.length}`);
  for (const [key, def] of rangedDefs) {
    const off = { def, meleeMode: false, fireAtWill: true, order: 'idle' };
    const on = { ...off, meleeMode: true };
    assert.equal(isMeleeModeEligible(off), true, `${key} eligible`);
    assert.equal(meleeModeLabel(meleeModeSummary([off])),
      '\u2694 Melee mode: OFF (fire mode)', `${key} OFF label`);
    assert.equal(meleeModeLabel(meleeModeSummary([on])),
      '\u2694 Melee mode: ON', `${key} ON label`);
    assert.equal(meleeModeBadge(on), '\u2694 MELEE MODE', `${key} card badge`);
    assert.equal(meleeModeBadge(off), null, `${key} no badge in fire mode`);
    assert.equal(attackOrderIsMelee(on), true, `${key} bayonet attack closes`);
    assert.equal(attackOrderIsMelee(off), false, `${key} fire attack stops to shoot`);
    for (const order of ['idle', 'move', 'attack', 'melee'])
      assert.equal(meleeModeSuppressesFire({ ...on, order }), true,
        `${key} no fire-at-will while ON (${order})`);
    assert.equal(meleeModeSuppressesFire({ ...off, order: 'idle' }), false,
      `${key} fire resumes when OFF`);
  }
  // The named families Ian called out all exist in the table.
  for (const key of ['lineInfRed', 'lineInfBlue', 'grenadierRed', 'grenadierBlue',
    'rifleLightRed', 'romanianInf1877', 'romanianHunter1877', 'janissary',
    'janissaryBow', 'wallachianArcher', 'longbowman', 'dragoonRed', 'dragoonBlue'])
    assert.ok(UNITS[key]?.missile, `${key} present and ranged`);
});

test('artillery and melee troops have no melee mode, even if flagged', () => {
  const gunDefs = Object.entries(UNITS).filter(([, d]) => d.artillery);
  assert.ok(gunDefs.length >= 8, `artillery defs: ${gunDefs.length}`);
  for (const [key, def] of gunDefs) {
    const u = { def, meleeMode: true, fireAtWill: true, order: 'attack' };
    assert.equal(isMeleeModeEligible(u), false, `${key} not eligible`);
    assert.equal(meleeModeBadge(u), null, `${key} no badge`);
    assert.equal(attackOrderIsMelee(u), false, `${key} never charges`);
    assert.equal(meleeModeSuppressesFire(u), false,
      `${key} guns keep firing (flag is inert)`);
    assert.equal(isFireAtWillEligible(u), true, `${key} hold-fire applies`);
  }
  const foot = meleeTroop({ meleeMode: true });
  assert.equal(isMeleeModeEligible(foot), false);
  assert.equal(attackOrderIsMelee(foot), true, 'melee troops close as always');
  assert.equal(meleeModeLabel(meleeModeSummary([gun()])),
    '\u2694 Melee mode: n/a');
});

test('mixed selection: label counts, toggle scope, unify-ON-first', () => {
  const mixed = [ranged(true), ranged(false), ranged(false), gun(), meleeTroop()];
  const s = meleeModeSummary(mixed);
  assert.deepEqual(
    { eligible: s.eligible, on: s.on, excluded: s.excluded, state: s.state, next: s.next },
    { eligible: 3, on: 1, excluded: 2, state: 'mixed', next: true });
  assert.equal(meleeModeLabel(s), '\u2694 Melee mode: MIXED (1/3 on)');
  // first unit is a gun: summary must not key off selected[0]
  const gunFirst = meleeModeSummary([gun(), ranged(false), ranged(true)]);
  assert.equal(gunFirst.state, 'mixed');
  assert.equal(meleeModeLabel(gunFirst), '\u2694 Melee mode: MIXED (1/2 on)');
  const allOn = meleeModeSummary([ranged(true), ranged(true), gun()]);
  assert.equal(allOn.state, 'on'); assert.equal(allOn.next, false);
  assert.equal(meleeModeLabel(allOn), '\u2694 Melee mode: ON (2/2)');
  const allOff = meleeModeSummary([gun(), ranged(false)]);
  assert.equal(allOff.state, 'off'); assert.equal(allOff.next, true);
  assert.equal(meleeModeLabel(allOff), '\u2694 Melee mode: OFF (fire mode)');
  assert.equal(meleeModeSummary([gun(), meleeTroop()]).state, 'none');
  // fire-at-will mixed semantics mirror it, scoped to shooters
  const f = fireAtWillSummary([ranged(false, { fireAtWill: false }),
    gun(), meleeTroop({ fireAtWill: false })]);
  assert.deepEqual(
    { eligible: f.eligible, on: f.on, excluded: f.excluded, state: f.state, next: f.next },
    { eligible: 2, on: 1, excluded: 1, state: 'mixed', next: true });
  assert.equal(fireAtWillLabel(f), 'Fire at will: MIXED (1/2 on)');
});

test('combat suppresses fire-at-will in melee mode, reload still ticks', () => {
  const fire = combat.slice(combat.indexOf('export function updateFire'),
    combat.indexOf('// ============================================================ charge state'));
  assert.match(fire,
    /u\.order === 'melee' \|\| \(u\.meleeMode && u\.def\.missile && !u\.def\.artillery\)/,
    'idle/moving melee-mode units do not shoot');
  assert.match(fire, /u\.reload -= dt; return;/,
    'reload ticks while suppressed so OFF resumes at once');
  // suppression is before the square-face and volley paths
  assert.ok(fire.indexOf('u.meleeMode') < fire.indexOf('squareFaceReload.get'),
    'square faces also hold in melee mode');
  assert.ok(fire.indexOf('u.meleeMode') < fire.indexOf('fireVolley(u, target)'));
});

let app;
before(async () => { app = await openApp(); });
after(closeApp);
/** Select units of the custom battle by arm, e.g. ['gun', 'line']. */
const pick = arms => app.eval(list => { const { G, hud } = window.T, used = new Set();
  const is = { gun: u => u.def.artillery, line: u => u.def.missile && !u.def.mounted, cav: u => u.def.mounted && !u.def.missile && !u.def.general };
  hud.selectUnits(list.map(k => { const u = G.units.find(x => x.side === 'a' && is[k](x) && !used.has(x)); used.add(u); return u; }));
}, arms);
const sel = keys => app.eval(ks => window.T.G.selected.map(u => ks.map(k => u[k])), keys);
const button = act => app.eval(a => { const b = document.querySelector(`#selPanel button[data-act="${a}"]`);
  return b && { text: b.textContent, aria: b.getAttribute('aria-label'), mixed: b.classList.contains('mixed'),
    dashed: getComputedStyle(b).borderStyle }; }, act);
const lastToast = () => app.eval(() => [...document.querySelectorAll('.toast')].at(-1)?.textContent);

test('panel/card/M wiring: whole selection, scoped toggles, explained n/a', async () => {
  // a gun picked first must not hide or steer the toggle
  await app.battle('custom'); await pick(['gun', 'line', 'line', 'cav']);
  assert.equal((await button('meleemode')).aria, '⚔ Melee mode: OFF (fire mode) (0/2)');
  await app.eval(() => { window.T.G.selected[1].meleeMode = true; window.T.hud.updateSelPanel(); });
  const mixed = await button('meleemode');
  assert.deepEqual([mixed.text, mixed.aria, mixed.mixed, mixed.dashed],
    ['⚔ Melee 1/2', '⚔ Melee mode: MIXED (1/2 on)', true, 'dashed'], 'mixed stance is visible as mixed');
  await app.key('m');
  assert.deepEqual((await sel(['meleeMode'])).flat(), [false, true, true, false], 'M turns every ranged unit ON first');
  assert.match(await lastToast(), /ON for 2 ranged units: no fire at will while ON;.*2 artillery\/melee units unaffected/);
  await app.key('m');
  assert.deepEqual((await sel(['meleeMode'])).flat(), [false, false, false, false], 'then all OFF');
  assert.match(await lastToast(), /fire at will resumes/);

  // H is scoped the same way: a melee unit's flag is never touched
  await app.eval(() => { window.T.G.selected[0].fireAtWill = false; window.T.G.selected[3].fireAtWill = false; });
  await app.key('h');
  assert.deepEqual((await sel(['fireAtWill'])).flat(), [true, true, true, false], 'mixed fire unifies ON, not keyed to the first unit');

  // a live attack follows the stance at once
  await pick(['line']);
  await app.eval(() => { const { G, orders } = window.T;
    orders.orderAttack(G.selected[0], G.units.find(u => u.side === 'b'), false, true); });
  await app.key('m'); assert.deepEqual(await sel(['order', 'meleeMode']), [['melee', true]]);
  await app.key('m'); assert.deepEqual(await sel(['order', 'meleeMode']), [['attack', false]]);

  // no ranged unit: the button explains itself, M changes nothing
  await pick(['gun', 'gun']);
  assert.equal((await button('meleemode')).aria, '⚔ Melee mode: n/a (artillery)');
  await app.key('m');
  assert.deepEqual((await sel(['meleeMode'])).flat(), [false, false]);
  assert.match(await lastToast(), /Artillery has no melee mode: guns never charge and M does not affect them/);
  await pick(['cav']);
  assert.equal((await button('meleemode')).aria, '⚔ Melee mode: n/a (melee troops)');
  assert.match(await app.eval(() => document.querySelector('#help .card').textContent),
    /Artillery and melee troops have no melee mode/);

  // V charges with the foot and leaves the guns alone
  await pick(['gun', 'line', 'cav']); await app.key('v');
  assert.deepEqual(await sel(['order', 'meleeMode']), [['idle', false], ['melee', true], ['melee', false]]);
  assert.match(await lastToast(), /Charge! 1 artillery unit excluded/);

  // persistent card badge, whatever the unit is doing
  await app.battle('custom'); await pick(['line']); await app.key('m');
  const card = () => app.eval(() => { window.T.hud.updateHUD(true);
    const u = window.T.G.selected[0], b = document.querySelector(`.unit-card[data-unit-id="${u.id}"] .uc-mode`);
    return [b.checkVisibility(), b.textContent, window.T.hud.unitStateWord(u)]; });
  assert.deepEqual((await card()).slice(0, 2), [true, '⚔ MELEE MODE']);
  const marching = await app.eval(() => { Object.assign(window.T.G.selected[0], { order: 'move', hasDest: true, speedNow: 0, volleyAt: 0 }); })
    ?? await card();
  assert.deepEqual(marching, [true, '⚔ MELEE MODE', 'Melee mode - no fire'], 'never claims to be firing');
  await app.key('m');
  assert.equal((await card())[0], false, 'and it goes with the mode');
});

test('attack orders: bayonet closes, fire mode stops, guns advance to range', async () => {
  // the same click on an enemy, per stance; a stray flag on a gun is inert
  for (const [arm, meleeMode, want] of [['line', false, 'attack'], ['line', true, 'melee'],
    ['cav', false, 'melee'], ['gun', false, 'attack'], ['gun', true, 'attack']]) {
    await app.battle('custom');
    await app.eval(() => { window.__game.simulate(2); window.T.G.simming = true; }); // spot the enemy line
    await pick([arm]);
    const got = await app.eval(on => { const { G, input, units } = window.T;
      const e = G.units.find(u => u.side === 'b' && units.unitVisible(u));
      G.selected[0].meleeMode = on; input.issueOrderAt(e.x, e.z);
      return [G.selected[0].order, G.selected[0].target?.side]; }, meleeMode);
    assert.deepEqual(got, [want, 'b'], `${arm}, melee mode ${meleeMode}`);
  }
  assert.deepEqual(app.errors, []);
  assert.match(orders, /closing to melee - will not stop to fire/);
  // movement: melee order stop distance is contact, attack+missile
  // stops at 80% weapon range (the bayonet charge does not stop)
  const movement = readFileSync(new URL('../src/movement.ts', import.meta.url), 'utf8');
  assert.match(movement, /let stopAt = 4\.5;/);
  assert.match(movement,
    /u\.order === 'attack' && u\.def\.missile\) stopAt = WEAPONS\[u\.def\.missile\]\.range \* \.8;/);
});
