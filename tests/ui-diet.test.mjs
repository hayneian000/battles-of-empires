// UI diet regression guards (Attila/Empire footage): battlefield-dominant
// HUD zones, asserted on the running app (tests/app-harness.mjs).
// No-overlap geometry at MacBook 16 / iPhone 17 sizes is
// tests/ui-diet-geometry.mjs, run manually (browser lane).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, LANDSCAPE, openApp, PORTRAIT } from './app-harness.mjs';

/** performance.now() plus a skew the test can add (idle fade is 4s). */
const skewClock = () => { const real = performance.now.bind(performance);
  window.skew = 60e3; // as if the page had been open a minute
  performance.now = () => real() + window.skew; };
const app = {};
before(async () => {
  app.desktop = await openApp({ before: skewClock });
  app.portrait = await openApp({ ...PORTRAIT, before: skewClock });
  app.landscape = await openApp({ ...LANDSCAPE, before: skewClock });
});
after(closeApp);
const visibleIds = (a, root) => a.eval(r => [...document.querySelectorAll(`${r} [id]`)]
  .filter(e => e.checkVisibility() && e.getBoundingClientRect().height > 0).map(e => e.id), root);
const EXTRAS = ['soundBtn', 'qualityBtn', 'helpBtn', 'boxesBtn', 'restartBtn', 'menuBtn', 'fps'];

test('top-center cluster holds only balance, clock, objective; no buttons over the field', async () => {
  for (const [size, a] of Object.entries(app)) {
    await a.battle('custom');
    const top = (await visibleIds(a, '#topbar')).filter(id => !/^bal(anceBar|Text|Player|Enemy|Mid)/.test(id));
    assert.deepEqual(top.sort(), ['balanceWrap', 'clock', 'objectiveBar', 'objectiveText'], size);
    const all = await visibleIds(a, 'body');
    // pause/speed are shown once, in the tray (lane S), not here
    for (const id of [...EXTRAS, 'pauseBtn', 'speedBtn'])
      assert.ok(!all.includes(id), `${size}: ${id} stays off the battlefield`);
  }
});

test('every moved control is reachable in the pause sheet, exit included', async () => {
  for (const [size, a] of Object.entries(app)) {
    await a.battle('custom');
    await a.eval(() => { window.T.G.simming = false; });
    await a.key(' ');
    const shown = await visibleIds(a, '#pauseSheet');
    for (const id of ['resumeBtn', ...EXTRAS]) assert.ok(shown.includes(id), `${size}: pause sheet shows ${id}`);
    await a.click('#soundBtn');
    assert.equal(await a.text('#soundBtn'), 'Muted', `${size}: a moved control still works`);
    await a.click('#soundBtn');
    await a.click('#resumeBtn');
    assert.deepEqual(await a.eval(() => [window.T.G.paused, window.T.G.phase]), [false, 'battle'], `${size}: resume`);
    await a.key(' ');
    assert.equal(await a.text('#menuBtn'), 'Exit to Main Menu', 'exit is labeled, not an icon');
    await a.click('#menuBtn');
    assert.equal(await a.eval(() => window.T.G.phase), 'battle', 'one tap does not lose the battle');
    await a.click('#menuBtn');
    assert.equal(await a.eval(() => window.T.G.phase), 'menu', 'the second tap exits');
    assert.ok((await a.box('#menu')).shown);
  }
});

test('advisor and toasts stack top-left; minimap top-right; panel bottom-left', async () => {
  const a = app.desktop;
  await a.battle('custom');
  await a.eval(() => { const { G, hud, input } = window.T;
    G.battleTime = 20; hud.advise('Advisor: test?', () => {}); hud.toast('A toast');
    hud.selectUnits([G.units[0]]); document.getElementById('hint').classList.remove('hidden'); });
  const [w, h] = [1440, 900], b = {};
  for (const id of ['advisor', 'toasts', 'minimapWrap', 'selPanel', 'topbar', 'unitCards', 'hint'])
    b[id] = await a.box('#' + id);
  for (const id in b) assert.ok(b[id].shown, `${id} shown`);
  for (const id of ['advisor', 'toasts'])
    assert.ok(b[id].right < w * 0.3 && b[id].bottom < h / 2, `${id} top-left`);
  assert.ok(b.toasts.y >= b.advisor.bottom, 'toasts flow under the advisor');
  assert.ok(b.minimapWrap.x > w * 0.8 && b.minimapWrap.bottom < h / 2, 'minimap top-right');
  assert.ok(b.selPanel.x < 20 && b.selPanel.bottom > h * 0.7, 'selected panel bottom-left');
  assert.ok(Math.abs(b.topbar.x + b.topbar.w / 2 - w / 2) < 1 && b.topbar.w < w / 2,
    'balance cluster top-center, not a full-width bar');
  assert.ok(b.unitCards.right <= b.hint.x && b.selPanel.bottom <= b.unitCards.y,
    'card strip leaves the corner zones free');
});

test('standing UX rules survive the diet', async () => {
  const a = app.desktop;
  await a.battle('custom');
  // no Charge button for any arm (attack orders charge by themselves)
  const buttons = await a.eval(() => window.T.G.units.filter(u => u.side === 'a').flatMap(u => {
    window.T.hud.selectUnits([u]);
    return [...document.querySelectorAll('#selPanel button[data-act]')].map(b => b.dataset.act + ' ' + b.textContent);
  }));
  assert.ok(buttons.length > 50);
  assert.deepEqual(buttons.filter(b => /charge/i.test(b)), []);

  // formation is a dropdown, and picking from it forms the unit
  assert.equal(await a.eval(() => { const { G, hud } = window.T; hud.selectUnits([G.units[0]]);
    const s = document.querySelector('#formSelect'); s.value = 'column';
    s.dispatchEvent(new Event('change')); return s.tagName + ' ' + G.units[0].formation; }), 'SELECT column');
  assert.equal((await a.box('#selPanel .sc-details'))?.shown ?? false, false, 'detail hidden at first');
  await a.click('#orderBtns [data-act="expand"]');
  assert.ok((await a.box('#selPanel .sc-details')).shown, 'More opens it');
  await a.click('#orderBtns [data-act="collapse"]');
  assert.equal((await a.box('#selPanel .sc-details'))?.shown ?? false, false, 'Less closes it');

  // advisor: dismiss silences it for 3 minutes, not forever
  const advice = t => a.eval(at => { window.T.G.battleTime = at;
    window.T.hud.advise('Advisor: square?', () => {});
    return !document.getElementById('advisor').classList.contains('hidden'); }, t);
  assert.equal(await advice(20), true);
  await a.click('#advisorDismiss');
  assert.deepEqual([await advice(100), await advice(195)], [false, false]);
  assert.equal(await advice(201), true);

  // the controls hint, once dismissed, stays away next visit
  await a.battle('custom');
  assert.ok((await a.box('#hint')).shown, 'first visit shows the hint');
  await a.click('#hintDismiss');
  await a.reload(); await a.battle('custom');
  assert.equal((await a.box('#hint')).shown, false);
});

test('help text matches current controls (run default, melee, tilt, formation, exit)', async () => {
  const a = app.desktop;
  await a.battle('custom');
  const { help, setup } = await a.eval(() => {
    document.getElementById('help').classList.remove('hidden');
    const help = document.querySelector('#help .card').innerText;
    document.getElementById('help').classList.add('hidden');
    document.getElementById('setup').classList.remove('hidden');
    const setup = document.querySelector('.setup-help').innerText;
    document.getElementById('setup').classList.add('hidden');
    return { help, setup };
  });
  // each claim, next to the behaviour it describes
  assert.match(help, /run is ON by default/i); assert.match(setup, /Run is the default pace/);
  assert.ok(await a.eval(() => window.T.G.units.filter(u => u.side === 'a').every(u => u.run)));
  assert.doesNotMatch(help + setup, /shakes formation/, 'no phantom formation-shake claim');

  assert.match(help, /Melee mode M /);
  await a.eval(() => window.T.hud.selectUnits([window.T.G.units[0]]));
  await a.key('m');
  assert.equal(await a.eval(() => window.T.G.units[0].meleeMode), true, 'M toggles melee mode');

  assert.match(help, /dropdown in the selected-unit panel/);
  assert.ok((await a.box('#selPanel #formSelect')).shown);

  assert.match(help, /tilts and rotates/);
  await a.eval(() => window.T.hud.clearSelection());
  const cam = () => a.eval(() => [window.T.G.cam.pitch, window.T.G.cam.yaw]);
  const was = await cam(); await a.drag([700, 300], [780, 360], { button: 'right' });
  const now = await cam();
  assert.ok(now[0] !== was[0] && now[1] !== was[1], 'right-drag with nothing selected tilts and rotates');

  assert.match(help, /Exit to Main Menu \(tap it twice to confirm/); // behaviour: pause sheet test above

  await app.portrait.eval(() => localStorage.removeItem('boe-hint-dismissed'));
  await app.portrait.reload();
  await app.portrait.battle('custom');
  assert.match(await app.portrait.text('#hint'),
    /Tap unit = select.*Run is default; walk, melee mode \(ranged troops\), formation in panel; exit in pause/,
    'touch gets the touch hint');
  assert.doesNotMatch(await app.portrait.text('#hint'), /click/, 'and no mouse instructions');
  assert.ok((await app.portrait.box('#hintDismiss')).shown, 'and can still dismiss it');
});

test('mobile diet pass 2: auto-fade idle, contextual objective, translucent', async () => {
  for (const [size, a] of [['portrait', app.portrait], ['landscape', app.landscape]]) {
    await a.battle('custom');
    await a.eval(() => { const { G, hud } = window.T; hud.selectUnits([G.units[0]]);
      hud.clearSelection(); G.cam.dist = 120; window.T.frame(); });
    const idle = () => a.eval(() => document.body.classList.contains('hud-idle'));
    const settle = ms => a.eval(t => { window.skew += t; return new Promise(r => setTimeout(r, 900)); }, ms);
    await settle(2000); assert.equal(await idle(), false, `${size}: still there after 3s`);
    await settle(2000); assert.equal(await idle(), true, `${size}: faded after 4s`);
    for (const id of ['#topbar', '#minimapWrap', '#unitCards'])
      assert.deepEqual([(+await a.css(id, 'opacity')).toFixed(2), await a.css(id, 'pointer-events')],
        ['0.13', 'none'], `${size}: ${id} ghosts and lets taps through`);

    // the wake tap must never become an order
    const at = await a.eval(() => { const { G } = window.T; G.selected = [G.units[0]];
      // open ground: canvas on top, nobody of either side under the finger
      for (let y = innerHeight * 0.6; y > 0; y -= 10) for (let x = 20; x < innerWidth; x += 20)
        if (document.elementFromPoint(x, y)?.tagName === 'CANVAS' && !window.T.input.unitAtScreen(x, y, 'a', 70)
          && !window.T.input.unitAtScreen(x, y, 'b', 70)) return [x, y]; });
    const orders = () => a.eval(() => window.T.G.orderLog.length);
    const n = await orders();
    await a.tapAt(...at);
    assert.deepEqual([await idle(), await orders()], [false, n], `${size}: first tap only wakes the HUD`);
    await a.tapAt(...at);
    assert.equal(await orders(), n + 1, `${size}: the next one orders`);
  }

  // objective row: first 25s, or while Targoviste's alarm is live; always on desktop
  const row = (a, t) => a.eval(at => { window.T.G.battleTime = at; window.T.hud.updateHUD(true);
    return document.getElementById('objectiveBar').checkVisibility(); }, t);
  await app.portrait.battle('custom');
  assert.deepEqual([await row(app.portrait, 24), await row(app.portrait, 26)], [true, false]);
  await app.portrait.battle('targoviste');
  assert.equal(await row(app.portrait, 26), true);
  await app.desktop.battle('custom');
  assert.equal(await row(app.desktop, 26), true);

  const a = app.portrait, map = await a.box('#minimap');
  assert.deepEqual([map.w, map.h], [72, 52], 'portrait minimap shrunk');
  assert.match(await a.css('#topbar', 'background-color'), /0\.55\)$/, 'topbar translucent');
  // (the selected panel's own targets: see the todo in ui-tray-fix)
  for (const page of [app.portrait, app.landscape]) {
    await page.battle('custom');
    await page.eval(() => { window.T.G.battleTime = 20; window.T.hud.advise('Advisor: square?', () => {}); });
    assert.deepEqual(await page.eval(() => [...document.querySelectorAll('button')].filter(b => {
      const r = b.getBoundingClientRect();
      return b.checkVisibility() && r.height > 0 && r.height < 44;
    }).map(b => b.id || b.className)), [], 'no sub-44px target');
    assert.deepEqual(page.errors, []);
  }
});
