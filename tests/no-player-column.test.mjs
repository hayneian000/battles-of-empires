// Issue #83 (Ian Dec 31): column is not a player formation choice.
// Scenario/AI road columns (Posada) keep their shape and plan.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';

let app;
before(async () => { app = await openApp(); });
after(closeApp);

test('player formation controls never offer or order column', async () => {
  await app.battle('custom');
  const r = await app.eval(() => {
    const T = window.T, G = T.G;
    const u = G.units.find(x => x.side === G.playerSide && !x.def.mounted
      && !x.def.artillery && x.def.formations.includes('column'));
    T.hud.selectUnits([u]);
    const opts = [...document.querySelectorAll('#formSelect option')]
      .map(o => o.value);
    // cycle through every formation the control can reach
    const cycled = [];
    for (let i = 0; i < 8; i++) {
      T.hud.handleOrderButton('formcycle');
      cycled.push(u.formation);
    }
    // a direct form order for column is refused
    u.formation = 'line';
    T.hud.handleOrderButton('form:column');
    return { opts, cycled, afterDirect: u.formation,
      defHasColumn: u.def.formations.includes('column') };
  });
  assert.ok(r.defHasColumn, 'def still knows column (AI/scenario shape)');
  assert.ok(!r.opts.includes('column'), `dropdown offers ${r.opts}`);
  assert.ok(r.opts.includes('line') && r.opts.includes('loose'),
    `dropdown keeps real choices: ${r.opts}`);
  assert.ok(!r.cycled.includes('column'), `cycle reached ${r.cycled}`);
  assert.equal(r.afterDirect, 'line', 'form:column order refused');
});

test('a player unit already in column shows it, then cannot return', async () => {
  await app.battle('custom');
  const r = await app.eval(() => {
    const T = window.T, G = T.G;
    const u = G.units.find(x => x.side === G.playerSide && !x.def.mounted
      && !x.def.artillery && x.def.formations.includes('column'));
    u.formation = 'column';
    T.hud.selectUnits([u]);
    const sel = document.querySelector('#formSelect');
    const shown = { value: sel.value,
      opts: [...sel.options].map(o => o.value) };
    T.hud.handleOrderButton('form:line');
    T.hud.handleOrderButton('form:column');
    return { shown, after: u.formation };
  });
  assert.equal(r.shown.value, 'column', 'current column state is shown');
  assert.equal(r.after, 'line', 'once out of column, no way back');
});

test('Posada AI road column still spawns in column on column plan', async () => {
  await app.battle('posada');
  const r = await app.eval(() => {
    const G = window.T.G;
    const col = G.units.filter(u => u.plan === 'column');
    return { n: col.length,
      formations: [...new Set(col.map(u => u.formation))] };
  });
  assert.ok(r.n >= 5, `column-plan units: ${r.n}`);
  assert.deepEqual(r.formations, ['column']);
});
