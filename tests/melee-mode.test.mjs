// Melee mode for ranged troops (lane G): panel + card + M semantics
// for every missile def, mixed-selection toggle scope, artillery
// exclusion, fire-at-will suppression while ON (idle/moving too),
// bayonet attack closing instead of stopping to shoot.
// Pure core extracted from hud.ts and exercised exactly as the game
// runs it; DOM/combat wiring asserted as static contract (hud/combat
// cannot be imported by node). Live seeded behaviour:
// scripts/qa-melee-mode.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { UNITS } from '../src/data/units/index.ts';

const hud = readFileSync(new URL('../src/hud.ts', import.meta.url), 'utf8');
const combat = readFileSync(new URL('../src/combat.ts', import.meta.url), 'utf8');
const input = readFileSync(new URL('../src/input.ts', import.meta.url), 'utf8');
const orders = readFileSync(new URL('../src/orders.ts', import.meta.url), 'utf8');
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

test('panel/card/M wiring: whole selection, scoped toggles, explained n/a', () => {
  // panel controls derive from the whole selection, never selected[0]
  assert.match(hud, /const meleeSum = meleeModeSummary\(sel\)/);
  assert.match(hud, /meleeSum\.eligible\) grp\.fire \+= btn\('meleemode',[\s\S]*?meleeModeLabel\(meleeSum\)\)/);
  assert.ok(!hud.includes("if (w && !art) btns += btn('meleemode'"),
    'old selected[0]-keyed toggle gone');
  assert.ok(!hud.includes('!list[0].meleeMode'), 'toggle not keyed to first unit');
  assert.ok(!hud.includes('!list[0].fireAtWill'), 'hold-fire not keyed to first unit');
  // unambiguous labels, no bare Melee/Fire
  assert.ok(!hud.includes("'\\u2694 Melee'"), 'ambiguous Melee label gone');
  assert.ok(!hud.includes("'\\u2694 Fire'"), 'ambiguous Fire label gone');
  // artillery explained in panel, toast and help; M changes nothing for guns
  assert.match(hud, /Melee mode: n\/a \(artillery\)/);
  assert.match(hud, /Artillery has no melee mode: guns never charge and M does not affect them/);
  assert.match(html, /Artillery and melee troops have no melee mode/);
  // toggle touches eligible units only and retargets their live attack
  const handler = hud.slice(hud.indexOf("act === 'meleemode'"),
    hud.indexOf("act === 'melee')"));
  assert.match(handler, /if \(!isMeleeModeEligible\(u\)\) continue;/);
  assert.match(handler, /u\.order = v \? 'melee' : 'attack';/);
  assert.match(handler, /no fire at will while ON/);
  assert.match(handler, /fire at will resumes/);
  // V charge excludes artillery, sets stance only on ranged troops
  const charge = hud.slice(hud.indexOf("act === 'melee')"),
    hud.indexOf("act.startsWith('form:')"));
  assert.match(charge, /if \(u\.def\.artillery\) \{ guns\+\+; continue; \}/);
  assert.match(charge, /if \(isMeleeModeEligible\(u\)\) u\.meleeMode = true;/);
  // persistent card badge, sig-diffed, styled
  assert.match(hud, /class="uc-mode hidden"/);
  assert.match(hud, /const badge = meleeModeBadge\(u\)/);
  assert.ok(hud.includes("|${badge || ''}"), 'card sig includes badge');
  assert.match(html, /\.uc-mode\{/);
  assert.match(html, /\.obtn\.mixed\{/);
  // state word never claims firing while melee mode suppresses it
  assert.match(hud, /return 'Melee mode - no fire'/);
});

test('attack orders: bayonet closes, fire mode stops, guns advance to range', () => {
  assert.match(input, /orderAttack\(u, enemy, attackOrderIsMelee\(u\)\)/);
  assert.ok(!input.includes('u.meleeMode || !u.def.missile'),
    'old flag-trusting attack order gone');
  assert.match(orders, /closing to melee - will not stop to fire/);
  // movement: melee order stop distance is contact, attack+missile
  // stops at 80% weapon range (the bayonet charge does not stop)
  const movement = readFileSync(new URL('../src/movement.ts', import.meta.url), 'utf8');
  assert.match(movement, /let stopAt = 4\.5;/);
  assert.match(movement,
    /u\.order === 'attack' && u\.def\.missile\) stopAt = WEAPONS\[u\.def\.missile\]\.range \* \.8;/);
});
