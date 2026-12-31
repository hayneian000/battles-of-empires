// The custom battle screen's American war picker (#33), in the real app.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { DESKTOP, PORTRAIT, closeApp, openApp } from './app-harness.mjs';

after(closeApp);

const choose = (app, id, v) => app.eval((i, x) => {
  const el = document.getElementById(i); el.value = x; el.dispatchEvent(new Event('change'));
}, id, v);
const total = async app => Number((await app.text('#armyTotal')).match(/(\d+) of 1800/)[1]);

test('pick two armies, change the troops, and fight with exactly that army', async () => {
  const app = await openApp(DESKTOP);
  await app.click('#customBtn');
  assert.equal((await app.box('#armyPicker')).shown, false, 'Red and Blue is still the default');
  assert.equal((await app.box('#optSide')).shown, true);

  await app.click('#optWar [data-v="america"]');
  assert.equal((await app.box('#optSide')).shown, false);
  assert.equal((await app.box('#builderWrap')).shown, false);
  assert.ok(await total(app) > 1600, 'starts with a suggested army');
  assert.equal(await app.eval(() => !!document.querySelector('[data-unit="usVeteran"]')), false, '1776 hides 1778 troops');

  await choose(app, 'armyEnemy', 'france');
  assert.equal(await app.eval(() => document.getElementById('armyYear').value), '1778', 'France brings the year forward');
  assert.equal(await app.eval(() => !!document.querySelector('[data-unit="usVeteran"]')), true);

  await app.click('#armyClear');
  assert.equal(await total(app), 0);
  for (let i = 0; i < 3; i++) await app.click('[data-unit="usGuard"] [aria-label^="Add"]');
  assert.equal(await app.text('[data-unit="usGuard"] .army-count'), '1', 'the limit holds');
  for (const u of ['usContinental', 'usContinental', 'usRifle', 'usGun6']) await app.click(`[data-unit="${u}"] [aria-label^="Add"]`);
  await app.click('[data-unit="usContinental"] [aria-label^="Remove"]');
  assert.equal(await total(app), 110 + 140 + 115 + 110);

  await app.click('#startBtn');
  await app.waitFor(() => window.T.G.phase === 'deployment');
  const bar = await app.eval(() => { window.T.hud.updateHud?.();
    const s = document.getElementById('balanceWrap').style; return [s.getPropertyValue('--bal-a'), s.getPropertyValue('--bal-b')]; });
  assert.equal(bar[0], '#2e4a8a'); assert.equal(bar[1], '#9fc0ea');
  const b = await app.eval(() => ({
    a: window.T.G.scenario.factionA, b: window.T.G.scenario.factionB, year: window.T.G.scenario.year,
    mine: window.T.G.units.filter(u => u.side === 'a').map(u => u.defKey ?? u.spawnDef ?? u.def.name).sort(),
    enemy: window.T.G.units.filter(u => u.side === 'b').length,
    mods: [window.T.core.traitMods('a'), window.T.core.traitMods('b')],
  }));
  assert.deepEqual([b.a, b.b, b.year], ['United States', 'France', '1778']);
  assert.equal(b.mine.length, 5, `4 picked and the general: ${b.mine}`);
  assert.ok(b.enemy >= 3);
  assert.deepEqual(b.mods, [{}, {}], 'no Redcoat or Bluecoat bonus');
  assert.deepEqual(app.errors, []);
  await app.close();
});

test('Red against Blue keeps its bonuses after an American battle', async () => {
  const app = await openApp(DESKTOP);
  await app.click('#customBtn');
  await app.click('#optWar [data-v="america"]');
  await app.click('#customSetupWatchBtn');
  await app.waitFor(() => window.T.G.phase === 'battle' && window.T.G.scenario.factionA === 'United States');
  await app.battle('custom');
  assert.equal(await app.eval(() => window.T.core.traitMods('a').reloadMult), .92);
  await app.close();
});

test('upright phone: no sideways scroll, and every control is big enough to tap', async () => {
  const app = await openApp(PORTRAIT);
  await app.click('#customBtn');
  await app.click('#optWar [data-v="america"]');
  const m = await app.eval(() => {
    const card = document.querySelector('.setup-card'), out = [];
    for (const el of document.querySelectorAll('#armyPicker button, #armyPicker select')) {
      const r = el.getBoundingClientRect();
      if (r.height < 44 || r.width < 44 || r.left < 0 || r.right > innerWidth) out.push(`${el.textContent.slice(0, 20)} ${r.width}x${r.height} ${r.left}-${r.right}`);
    }
    return { out, card: card.scrollWidth - card.clientWidth, page: document.documentElement.scrollWidth - innerWidth };
  });
  assert.deepEqual(m.out, []);
  assert.ok(m.card <= 0 && m.page <= 0, JSON.stringify(m));
  await app.close();
});

test('every army fires in the same ranks and with the same drill as line infantry', async () => {
  const app = await openApp(DESKTOP);
  await app.click('#customBtn');
  await app.click('#optWar [data-v="america"]');
  await choose(app, 'armyMine', 'britain');
  for (const enemy of ['us', 'sixNations', 'german']) {
    await choose(app, 'armyEnemy', enemy);
    await app.eval(() => { document.getElementById('customSetupWatchBtn').click(); });
    await app.waitFor(() => window.T.G.phase === 'battle');
    const ranks = await app.eval(() => window.T.G.units
      .filter(u => !u.def.mounted && !u.def.artillery && !u.def.general && u.formation === 'line')
      .map(u => [u.defKey, new Set(window.T.units.formationSlots(u).map(s => Math.round(s.z * 10))).size]));
    assert.ok(ranks.length > 5);
    for (const [key, n] of ranks) assert.equal(n, 2, `${key} stands ${n} deep`);
  }
  await app.close();
});
