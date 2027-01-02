// Split from target-ammo-general.test.mjs (#43 step 4): HUD and render half in the real app.
// Tests moved without changing them.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';

let app;
before(async () => { app = await openApp(); });
after(closeApp);

test('wiring: HUD ring/tooltip/journal/state words and ammo buttons', async () => {
  await app.battle('custom');
  // the general: rally ring only when he is selected (Ian Dec 31:
  // nothing/other selected = no ring, no faint colours)
  const rings = await app.eval(() => { const { G, hud, command, core } = window.T;
    const gen = G.units.find(u => u.side === 'a' && u.def.general);
    const want = command.generalRadius(core.traitMods('a').auraRadius || 1);
    const around = () => G.rangeRing.parent.children.filter(o => o.isMesh && o.visible && o.name === 'rangeRing')
      .filter(o => { const p = o.geometry.attributes.position;
        const mid = (Math.hypot(p.getX(1) - gen.x, p.getZ(1) - gen.z)
          + Math.hypot(p.getX(2) - gen.x, p.getZ(2) - gen.z)) / 2;
        return p.count === 388 && Math.abs(mid - want) < .5; })
      .map(o => ({ bright: o === G.rangeRing, opacity: o.material.opacity }));
    hud.selectUnits([]); window.T.frame(); const idle = around();
    const other = G.units.find(u => u.side === 'a' && !u.def.general);
    hud.selectUnits([other]); window.T.frame(); const otherPicked = around();
    G.aiVsAi = true; hud.selectUnits([]); window.T.frame();
    const aiVsAi = around(); G.aiVsAi = false;
    hud.selectUnits([gen]); document.querySelector('#selPanel [data-act="expand"]').click(); window.T.frame();
    return { want: Math.round(want), idle, otherPicked, aiVsAi, picked: around(),
      panel: document.querySelector('#selPanel').textContent }; });
  assert.deepEqual(rings.idle, [], 'no rally ring with nothing selected');
  assert.deepEqual(rings.otherPicked, [], 'no rally ring when another unit is selected');
  assert.deepEqual(rings.aiVsAi, [], 'no rally ring in AI vs AI');
  assert.deepEqual(rings.picked, [{ bright: true, opacity: .95 }], 'selected: the one bright ring');
  // Issue #67: no floating label; the panel keeps the full
  // rally-radius explanation.
  assert.ok(rings.panel.includes(`Rally radius ${rings.want}m`), `panel: ${rings.panel}`);

  // a regiment low on powder: three choices, and each one does its job
  const unit = `window.T.G.units.find(u => u.side === 'a' && u.defKey === 'lineInfRed')`;
  const low = over => app.eval((u, o) => { const { G, hud, command, input } = window.T; const x = eval(u);
    Object.assign(x, { ammo: 1, meleeMode: false, engaged: false, state: 'steady', morale: 80 }, o);
    Object.assign(command.commandState(x), { ammoMode: null, holdReason: '', fireTargetId: null });
    hud.selectUnits([x]); hud.updateSelPanel(); }, unit, over);
  const button = act => app.eval(a => { const b = document.querySelector(`#selPanel button[data-act="${a}"]`);
    return b && { text: b.textContent.trim(), aria: b.getAttribute('aria-label'), off: b.disabled }; }, act);
  await low({ ammo: 20 });
  assert.equal(await button('ammomelee'), null, 'full pouches: no ammunition choices');
  await low();
  assert.deepEqual(await button('ammomelee'), { text: '\u2694 Fight', aria: 'Fight in melee', off: false });
  assert.deepEqual(await button('ammowithdraw'), { text: '\u21a9 Withdraw', aria: 'Withdraw dry', off: false });
  assert.deepEqual(await button('resupply'), { text: '\u21ba No wagons', aria: 'Resupply: no wagons', off: true });
  const after = async act => { await app.click(`#selPanel button[data-act="${act}"]`);
    return app.eval(u => { const x = eval(u); return { mode: window.T.command.peekCommandState(x)?.ammoMode ?? null,
      melee: x.meleeMode, order: x.order, attacks: !!x.target }; }, unit); };
  assert.deepEqual(await after('ammomelee'), { mode: null, melee: true, order: 'melee', attacks: true });
  await low();
  assert.deepEqual(await after('ammowithdraw'), { mode: 'withdraw', melee: false, order: 'move', attacks: false });

  // what the regiment is doing, in words
  const reads = over => app.eval((u, o) => { const { G, hud, command } = window.T; const x = eval(u);
    Object.assign(command.commandState(x), { ammoMode: null, holdReason: '', fireTargetId: null, orderedTargetId: null });
    x.ammo = 20; x.order = 'idle'; x.target = null; x.hasDest = false; x.speedNow = 0;
    const foe = G.units.find(e => e.side === 'b'); if (o.shoot) o = { fireTargetId: foe.id };
    Object.assign(command.commandState(x), o); hud.updateHUD(true); hud.updateSelPanel();
    return { panel: document.querySelector('#selPanel').textContent, foe: foe.name,
      card: document.querySelector(`.unit-card[data-unit-id="${x.id}"]`).textContent }; }, unit, over);
  const shooting = await reads({ shoot: true });
  assert.ok(shooting.panel.includes(`shooting at ${shooting.foe}`), shooting.panel);
  const held = await reads({ holdReason: 'friends in the line of fire' });
  assert.ok(held.panel.includes('Holding fire - friends in the line of fire'), held.panel);

  // the balance bar warns before the army breaks
  const mid = await app.eval(() => { const { G, hud } = window.T; G.battleTime = 60;
    hud.updateHUD(true); const fresh = document.querySelector('#balMid').textContent;
    const was = G.initialMen.b; G.initialMen.b = was * 3; hud.updateHUD(true);
    const thin = document.querySelector('#balMid').textContent; G.initialMen.b = was; return { fresh, thin }; });
  assert.doesNotMatch(mid.fresh, /near breaking/);
  assert.match(mid.thin, /^Enemy near breaking \(\d+% fighting, breaks at \d+%\)$/);

  // the journal names the wagons and the general's eye
  const journal = await app.eval(u => { const { G, hud, command } = window.T; const x = eval(u);
    const gen = G.units.find(g => g.side === 'a' && g.def.general);
    const far = G.units.find(g => g.side === 'a' && !g.def.general && g !== x);
    far.name = 'Far Foot';
    command.commandState(x).ammoMode = null; hud.resetObserver(1, true);
    x.state = far.state = 'routing'; x.x = gen.x + 5; x.z = gen.z; far.x = gen.x + 400;
    hud.sampleObserver(true); G.battleTime += 1;
    x.state = far.state = 'wavering'; command.commandState(x).ammoMode = 'resupply'; hud.sampleObserver(true);
    return { events: hud.observerInfo().events.map(e => e.text), x: x.name, far: far.name }; }, unit);
  assert.ok(journal.events.includes(`${journal.x}: rallying under the general's eye.`), journal.events.join('\n'));
  assert.ok(journal.events.includes(`${journal.x}: falling back to the wagons to resupply.`));
  assert.ok(!journal.events.includes(`${journal.far}: rallying under the general's eye.`), 'he cannot see that far');
  assert.deepEqual(app.errors, []);
});

test("the general's card tooltip still gives his rally radius once the battle runs", async () => {
  await app.battle('custom');
  const tip = await app.eval(() => { const { G } = window.T;
    const gen = G.units.find(u => u.side === 'a' && u.def.general);
    return document.querySelector(`.unit-card[data-unit-id="${gen.id}"]`).title; });
  assert.match(tip, /Rally radius \d+m/);
});
