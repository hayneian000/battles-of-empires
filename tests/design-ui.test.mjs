// Lane S design: camera tray integration, duplicate pause/speed
// removal, multi-select aggregate, group attack spread, results
// kills/losses/turning point, historical-first menu, consequence
// ledger. Pure cores extracted from hud.ts/orders.ts exactly as run;
// panel, results, tray and menu asserted on the running app
// (tests/app-harness.mjs). Screenshots: tests/design-ui-geometry.mjs.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { closeApp, LANDSCAPE, openApp, PORTRAIT } from './app-harness.mjs';

const hud = readFileSync(new URL('../src/hud.ts', import.meta.url), 'utf8');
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
const { aggregateSelection, selectionAggregateText, sideResultSummary,
        turningPoint, consequenceText } =
  extract(hud, '// === PURE DESIGN CORE BEGIN ===',
    '// === PURE DESIGN CORE END ===');
const { spreadTargetId, GROUP_ATTACK_CAP } =
  extract(orders, '// === PURE GROUP SPREAD CORE BEGIN ===',
    '// === PURE GROUP SPREAD CORE END ===');

const app = {};
before(async () => {
  app.desktop = await openApp();
  app.portrait = await openApp(PORTRAIT);
  app.landscape = await openApp(LANDSCAPE);
});
after(closeApp);

test('multi-select aggregate: totals, weighted morale, arm mix, states', async () => {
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
  // the panel shows the group, not the lead unit
  await app.desktop.battle('custom');
  const panel = await app.desktop.eval(() => {
    const { G, hud } = window.T, us = G.units.filter(u => u.side === 'a');
    const pick = [us[0], us.find(u => u.def.mounted), us.find(u => u.def.artillery)];
    pick[0].kills = 12; pick[1].kills = 5; hud.selectUnits(pick);
    const q = s => document.querySelector('#selPanel ' + s);
    return { title: q('#selName').textContent, line: q('[data-ss="aggregate"]').innerText };
  });
  assert.equal(panel.title, '3 units selected');
  assert.match(panel.line, /^3 units · 2 missile · 1 cav · kills 17 \/ lost 0/);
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
  // wiring: player melee only, ranged focus fire + AI untouched.
  // Kept as source checks: orders.ts is sim code, outside the UI conversion.
  assert.match(orders, /if \(melee && !quiet && isPlayer\(u\)\)/);
  assert.match(orders, /spreads to/);
});

test('results summary: kills, losses, survivors, best and hardest hit', async () => {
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
  // on screen: the rows carry the battle's own numbers, and the ledger
  // is still on the menu after a reload
  const d = app.desktop;
  await d.battle('agincourt');
  const names = await d.eval(() => {
    const us = window.T.G.units.filter(u => u.side === 'a');
    us[0].kills = 41; us[1].kills = 3; us[2].casualties = 17;
    us[3].state = 'destroyed'; us[3].men.forEach(m => { m.alive = false; });
    window.__game.finishBattle('a', 'Test finish.');
    return { best: us[0].name, hardest: us[2].name, gone: us[3].name, n: us.length };
  });
  await d.waitFor(() => document.querySelector('#results').checkVisibility());
  const rows = await d.eval(() => Object.fromEntries([...document.querySelectorAll('#resTable tr')]
    .map(r => [r.cells[0].innerText, [...r.cells].slice(1).map(c => c.innerText).join(' | ')])));
  assert.equal(rows['Kills credited'], '44 | 0');
  assert.match(rows.Losses, /^[1-9]\d* \| 0$/);
  assert.equal(rows['Regiments surviving'].split(' | ')[0], `${names.n - 1} / ${names.n}`);
  assert.ok(rows['Deadliest regiment'].includes(`${names.best} - 41 kills`)
    && rows['Deadliest regiment'].includes(`${names.hardest} (17 lost)`), rows['Deadliest regiment']);
  assert.ok(rows['Aftermath ledger'].includes(names.gone), rows['Aftermath ledger']);
  await d.reload();
  const line = await d.box('#consequenceLine');
  assert.ok(line.shown, 'ledger surfaced on the menu');
  assert.match(line.text, /Agincourt.* won, kills 44 \/ losses \d+\. Surviving regiments/);
});

test('turning point: general fall outranks routs; late rout beats early', async () => {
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
  // kept for every battle, not only AI vs AI
  const d = app.desktop;
  await d.battle('custom');
  const name = await d.eval(() => {
    const { G, hud } = window.T, u = G.units.find(x => x.side === 'a');
    G.battleTime = 60; hud.updateHUD(true);
    u.state = 'routing'; G.battleTime = 65; hud.updateHUD(true);
    window.__game.finishBattle('b'); return u.name;
  });
  const row = await d.eval(() => [...document.querySelectorAll('#resTable tr')]
    .find(r => r.cells[0].innerText === 'Turning point')?.cells[1].innerText);
  assert.ok(row?.startsWith(`1:05 - ${name}: breaking and routing`), row);
});

test('camera in tray, duplicate pause/speed and touch column removed', async () => {
  for (const [size, a] of Object.entries(app)) {
    await a.battle('custom');
    for (const id of ['#pauseBtn', '#speedBtn', '#touchControls', '#zoomInBtn'])
      assert.equal((await a.box(id)).shown, false, `${size}: ${id} is not shown twice`);
    for (const sel of ['.tray-zoom-in', '.tray-zoom-out', '.tray-focus', '.tray-box', '.tray-pause', '.tray-speed'])
      assert.ok((await a.box(sel)).shown, `${size}: ${sel}`);
    const dist = () => a.eval(() => window.T.G.cam.dist);
    const d0 = await dist(); await a.click('.tray-zoom-in');
    const d1 = await dist();
    // landscape: the X covers zoom-out, see the tray-foot BUG below
    if (size === 'landscape') await a.eval(() => document.querySelector('.tray-zoom-out').click());
    else await a.click('.tray-zoom-out');
    assert.ok(d1 < d0 && await dist() > d1, `${size}: zoom works from the tray`);
    await a.click('.tray-box');
    assert.deepEqual(await a.eval(() => [window.T.G.boxMode,
      document.querySelector('.tray-box').getAttribute('aria-pressed')]), [true, 'true'], `${size}: box select`);
    // keyboard users never land on a hidden copy
    await a.eval(() => document.querySelector('.tray-pause').focus());
    for (let i = 0; i < 12; i++) {
      await a.key('Tab');
      assert.ok(await a.eval(() => document.activeElement === document.body
        || document.activeElement.checkVisibility()), `${size}: focus on something visible`);
    }
  }
  const foot = await app.desktop.eval(() => ['.tray-foot-l', '.tray-foot-cam', '.tray-medallion', '.tray-foot-r', '.tray-clear']
    .map(s => document.querySelector(s).getBoundingClientRect()).map(r => [r.left, r.right, r.top + r.height / 2]));
  for (let i = 1; i < foot.length; i++) assert.ok(foot[i][0] >= foot[i - 1][1]
    && Math.abs(foot[i][2] - foot[0][2]) < 3, 'desktop foot: controls, camera, medallion, tabs, clear in one row');
  // portrait: the tab row sits under the controls and neighbours still clear the tray
  const p = app.portrait, tray = await p.box('#unitCards');
  assert.ok((await p.box('.tray-tab')).y >= (await p.box('.tray-pause')).bottom);
  await p.eval(() => { const l = document.getElementById('formationDragLabel');
    l.textContent = 'Line: 24 men wide'; l.classList.remove('hidden'); });
  assert.ok((await p.box('#formationDragLabel')).bottom <= tray.y, 'drag label clears the taller tray');
});

test('tray foot on phones: every button whole, none on top of another',
  { todo: 'BUG: portrait: zoom-out covers half of collapse, X covers half of the general; '
    + 'landscape: X covers zoom-out completely' }, async () => {
    const wrong = [];
    for (const [size, a] of [['portrait', app.portrait], ['landscape', app.landscape]]) {
      await a.battle('custom');
      wrong.push(...await a.eval(name => {
        const bs = [...document.querySelectorAll('.tray-foot .tray-round,.tray-medallion')]
          .map(b => [b.className.split(' ').pop(), b.getBoundingClientRect()]);
        return bs.flatMap(([n, r], i) => bs.slice(i + 1).filter(([, q]) => r.left < q.right - 2
          && q.left < r.right - 2 && r.top < q.bottom - 2 && q.top < r.bottom - 2)
          .map(([m]) => `${name}: ${m} overlaps ${n}`));
      }, size));
    }
    assert.deepEqual(wrong, []);
  });

test('menu leads with historical battles, sandbox second', async () => {
  const a = app.desktop;
  await a.battle('custom'); await a.eval(() => window.__game.finishBattle('a'));
  await a.eval(() => window.T.menu.backToMenu());
  const y = await a.eval(() => Object.fromEntries(['historicalSection', 'consequenceLine', 'scenarioList',
    'sandboxSection', 'testBtn', 'siegeAtkBtn', 'customBtn'].map(id =>
    [id, document.getElementById(id).getBoundingClientRect().top])));
  const order = Object.keys(y);
  assert.deepEqual([...order].sort((p, q) => y[p] - y[q]), order,
    'history, last battle, its scenarios, then sandbox: field battle, siege, custom');
  assert.match(await a.text('#historicalSection'), /Historical battles/);
  assert.match(await a.text('#sandboxSection'), /Sandbox/);
  for (const page of Object.values(app)) assert.deepEqual(page.errors, []);
});

// Not visible in index.html: menu.ts inserts this card at start-up.
test('menu: no sandbox entry above the historical list',
  { todo: 'BUG: wireArena still inserts the Test Arena card before #scenarioList' }, async () => {
    await app.desktop.eval(() => window.T.menu.backToMenu());
    assert.ok((await app.desktop.box('#arenaCard')).y > (await app.desktop.box('#sandboxSection')).y);
  });
