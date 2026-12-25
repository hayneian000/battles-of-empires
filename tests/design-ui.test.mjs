// Lane S design: camera tray integration, duplicate pause/speed
// removal, multi-select aggregate, group attack spread, results
// kills/losses/turning point, historical-first menu, consequence
// ledger. Pure cores extracted from hud.ts/orders.ts exactly as run;
// DOM/CSS wiring asserted as static contract. Live tap/screenshot
// proof: tests/design-ui-geometry.mjs (manual browser lane).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const hud = readFileSync(new URL('../src/hud.ts', import.meta.url), 'utf8');
const orders = readFileSync(new URL('../src/orders.ts', import.meta.url), 'utf8');
const menu = readFileSync(new URL('../src/menu.ts', import.meta.url), 'utf8');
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
const { aggregateSelection, selectionAggregateText, sideResultSummary,
        turningPoint, consequenceText } =
  extract(hud, '// === PURE DESIGN CORE BEGIN ===',
    '// === PURE DESIGN CORE END ===');
const { spreadTargetId, GROUP_ATTACK_CAP } =
  extract(orders, '// === PURE GROUP SPREAD CORE BEGIN ===',
    '// === PURE GROUP SPREAD CORE END ===');

test('multi-select aggregate: totals, weighted morale, arm mix, states', () => {
  const agg = aggregateSelection([
    { name: '1st Line', alive: 40, initial: 50, morale: 80, fatigue: 10,
      kills: 12, casualties: 10, state: 'steady', arm: 'missile' },
    { name: 'Spears', alive: 30, initial: 60, morale: 20, fatigue: 40,
      kills: 5, casualties: 30, state: 'wavering', arm: 'melee' },
    { name: 'Hussars', alive: 20, initial: 24, morale: 60, fatigue: 20,
      kills: 9, casualties: 4, state: 'routing', arm: 'cav' },
  ]);
  assert.equal(agg.count, 3);
  assert.equal(agg.alive, 90); assert.equal(agg.initial, 134);
  assert.equal(agg.kills, 26); assert.equal(agg.losses, 44);
  assert.equal(agg.morale, Math.round((80 * 40 + 20 * 30 + 60 * 20) / 90));
  assert.equal(agg.routing, 1); assert.equal(agg.wavering, 1);
  assert.equal(agg.weakest, 'Spears');
  const text = selectionAggregateText(agg);
  assert.match(text, /3 units/); assert.match(text, /1 melee/);
  assert.match(text, /kills 26 \/ lost 44/); assert.match(text, /1 routing/);
  assert.equal(selectionAggregateText(aggregateSelection([
    { name: 'Solo', alive: 1, initial: 1, morale: 50, fatigue: 0,
      kills: 0, casualties: 0, state: 'steady', arm: 'melee' }])), '',
    'single selection keeps the lead-unit panel, no aggregate line');
  assert.match(hud, /data-ss="aggregate"/, 'panel carries aggregate line');
  assert.match(hud, /units selected/, 'panel title is the group, not lead+more');
});

test('group attack spread: third melee attacker takes a nearby enemy', () => {
  const U = (id, x, z, side, targetId = null, state = 'steady') =>
    ({ id, x, z, side, state, targetId });
  const units = [
    U(1, 0, 0, 'a', 10), U(2, 5, 0, 'a', 10), U(3, 10, 0, 'a'),
    U(10, 40, 0, 'b'), U(11, 55, 8, 'b'), U(12, 200, 0, 'b'),
  ];
  assert.equal(GROUP_ATTACK_CAP, 2);
  assert.equal(spreadTargetId(units[2], 10, units), 11,
    'cap reached on primary: spread to nearest under-attacked neighbour');
  assert.equal(spreadTargetId(units[0], 10, units), 10,
    're-ordering an existing attacker does not spread itself');
  const fresh = [U(1, 0, 0, 'a'), U(10, 40, 0, 'b'), U(11, 55, 0, 'b')];
  assert.equal(spreadTargetId(fresh[0], 10, fresh), 10,
    'under cap: clicked target stands');
  const far = [U(1, 0, 0, 'a', 10), U(2, 5, 0, 'a', 10),
               U(3, 10, 0, 'a'), U(10, 40, 0, 'b'), U(12, 200, 0, 'b')];
  assert.equal(spreadTargetId(far[2], 10, far), 10,
    'no neighbour inside radius: pile on rather than wander off');
  const routed = [U(1, 0, 0, 'a', 10), U(2, 5, 0, 'a', 10),
    U(3, 10, 0, 'a'), U(10, 40, 0, 'b'),
    U(11, 55, 0, 'b', null, 'routing')];
  assert.equal(spreadTargetId(routed[2], 10, routed), 10,
    'routing enemies are not spread targets');
  // wiring: player melee only, ranged focus fire + AI untouched
  assert.match(orders, /if \(melee && !quiet && isPlayer\(u\)\)/);
  assert.match(orders, /spreads to/);
});

test('results summary: kills, losses, survivors, best and hardest hit', () => {
  const r = sideResultSummary([
    { name: '1st Line', alive: 42, initial: 50, kills: 31, casualties: 8, state: 'steady' },
    { name: 'Guns', alive: 12, initial: 16, kills: 18, casualties: 4, state: 'steady' },
    { name: 'Militia', alive: 0, initial: 60, kills: 3, casualties: 60, state: 'destroyed' },
  ]);
  assert.equal(r.kills, 52); assert.equal(r.losses, 72);
  assert.equal(r.surviving.length, 2); assert.equal(r.regiments, 3);
  assert.equal(r.surviving[0].name, '1st Line', 'survivors sorted by strength left');
  assert.equal(r.best, '1st Line'); assert.equal(r.hardest, 'Militia');
  assert.deepEqual(r.destroyed, ['Militia']);
  const text = consequenceText(r, 'Redcoats');
  assert.match(text, /would march on: 1st Line \(42\/50\)/);
  assert.match(text, /need rebuilding: Militia/);
  for (const row of ['Kills credited', 'Losses', 'Regiments surviving',
                     'Turning point', 'Aftermath ledger'])
    assert.ok(hud.includes(row), `results row: ${row}`);
  assert.match(hud, /boe-consequence-ledger/, 'ledger saved at results');
  assert.match(menu, /boe-consequence-ledger/, 'ledger surfaced on menu');
});

test('turning point: general fall outranks routs; late rout beats early', () => {
  assert.equal(turningPoint([]), null);
  assert.equal(turningPoint([{ t: 5, kind: 'start', text: 'x' },
                             { t: 90, kind: 'winner', text: 'y' }]), null,
    'start/winner are not turning points');
  const tp = turningPoint([
    { t: 60, kind: 'contact', text: 'First contact' },
    { t: 120, kind: 'rout', text: 'Militia breaks' },
    { t: 200, kind: 'rout', text: 'Spears break' },
    { t: 150, kind: 'general', text: 'General down' },
  ]);
  assert.equal(tp.t, 150);
  const late = turningPoint([
    { t: 120, kind: 'rout', text: 'early' },
    { t: 200, kind: 'rout', text: 'late' }]);
  assert.equal(late.text, 'late');
  assert.match(hud, /sampleResultsJournal/,
    'journal kept for every battle, not only AI vs AI');
});

test('camera in tray, duplicate pause/speed and touch column removed', () => {
  for (const cls of ['tray-foot-cam', 'tray-zoom-in', 'tray-zoom-out',
                     'tray-focus', 'tray-box'])
    assert.ok(hud.includes(cls), cls);
  for (const id of ['zoomInBtn', 'zoomOutBtn', 'focusBtn', 'boxBtn'])
    assert.ok(hud.includes(`'${id}'`), `tray proxies ${id}`);
  assert.match(html, /#pauseBtn,#speedBtn\{display:none!important\}/,
    'topbar pause/speed no longer shown (tray is the only copy)');
  assert.match(html, /#touchControls\{display:none!important\}/,
    'floating touch column no longer shown (camera is in the tray)');
  assert.match(html, /id="pauseBtn" tabindex="-1" aria-hidden="true"/,
    'hidden proxy is not focusable or announced');
  assert.match(html, /grid-template-areas:"left cam med tabs clear"/,
    'desktop tray foot: controls, camera, medallion, tabs, clear');
  assert.match(html, /body\{--tray-h:268px\}/,
    'portrait tray grows by the tab row, neighbours still clear it');
});

test('menu leads with historical battles, sandbox second', () => {
  const hist = html.indexOf('id="historicalSection"');
  const list = html.indexOf('id="scenarioList"');
  const sandbox = html.indexOf('id="sandboxSection"');
  const testBtn = html.indexOf('id="testBtn"');
  const customBtn = html.indexOf('id="customBtn"');
  assert.ok(hist >= 0 && hist < list && list < sandbox,
    'historical section and scenario list come first');
  assert.ok(sandbox < testBtn && testBtn < customBtn,
    'test/siege/custom live in the sandbox section');
  assert.match(html, /Historical battles/);
  assert.match(html, />Sandbox</);
  assert.ok(html.indexOf('id="consequenceLine"') > hist &&
            html.indexOf('id="consequenceLine"') < sandbox,
    'consequence ledger sits under Historical battles');
});
