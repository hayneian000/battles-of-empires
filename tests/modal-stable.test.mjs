// Modal-stability regression guards (Ian: modals slip like the
// flip/rotate popup on mobile), asserted on the running app
// (tests/app-harness.mjs). The visual viewport is replaced by one the
// test can move, because desktop Chrome has no URL bar to show or hide.
// Longer rotate soak: tests/modal-rotate-geometry.mjs (manual lane).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { closeApp, DESKTOP, LANDSCAPE, openApp, PORTRAIT } from './app-harness.mjs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const block = html.slice(html.indexOf('modal stability (Ian'));
assert.ok(block.length > 1000, 'modal stability CSS block present');

// Kept as a source check: vh and svh are the same length in desktop
// Chrome (no collapsing URL bar), so the difference cannot be observed.
// The heights themselves are asserted on the running app below.
test('no bare vh anywhere: modal heights use stable svh, widths dvw', () => {
  const bare = html.replaceAll('dvh', '').replaceAll('svh', '');
  assert.ok(!/\dvh/.test(bare), 'bare vh (large viewport) slips as chrome shows/hides');
  assert.match(block, /height:min\(100svh,var\(--vv-height,100svh\)\)/);
  assert.match(block, /max-height:min\(calc\(100svh - env\(safe-area-inset-top\)/);
  assert.match(block, /100dvw - env\(safe-area-inset-left\)/);
  // Also not observable: html,body already carry the same two properties.
  assert.match(block, /body\.modal-open\{overflow:hidden/);
});

/** A visualViewport the test drives; 7s timers (the rotate tip) are held
 *  so the test can count and fire them. */
const fakes = () => {
  const vv = new EventTarget();
  Object.assign(vv, { offsetTop: 0, offsetLeft: 0, scale: 1, size: null });
  for (const [k, inner] of [['width', 'innerWidth'], ['height', 'innerHeight']])
    Object.defineProperty(vv, k, { get: () => vv.size?.[k] ?? window[inner] });
  Object.defineProperty(window, 'visualViewport', { value: vv });
  window.setVV = (o, event = 'resize') => { Object.assign(vv, { offsetTop: 0, offsetLeft: 0, size: null }, o);
    if (event) vv.dispatchEvent(new Event(event)); };
  const real = window.setTimeout, stop = window.clearTimeout;
  window.held = new Map(); let id = 1e9;
  window.setTimeout = (fn, ms, ...a) => ms === 7000 ? (window.held.set(++id, fn), id) : real(fn, ms, ...a);
  window.clearTimeout = t => { window.held.delete(t); stop(t); };
};
const app = {};
before(async () => {
  app.desktop = await openApp({ ...DESKTOP, before: fakes });
  app.portrait = await openApp({ ...PORTRAIT, before: fakes });
  app.landscape = await openApp({ ...LANDSCAPE, before: fakes });
});
after(closeApp);
const show = (a, id, on = true) => a.eval((i, v) =>
  document.getElementById(i).classList.toggle('hidden', !v), id, on);

test('every modal layer pins to the visual viewport with 4-side safe areas', async () => {
  const a = app.portrait;
  await a.battle('custom');
  await a.eval(() => window.setVV({ offsetTop: 40, offsetLeft: 12, size: { width: 380, height: 600 } }));
  for (const id of ['pauseSheet', 'help', 'results', 'setup', 'briefing', 'menu']) {
    await show(a, id);
    const b = await a.box('#' + id);
    assert.deepEqual([b.x, b.y, b.w, b.h], [12, 40, 380, 600], `#${id} covers exactly what is visible`);
    await show(a, id, false);
  }
  await a.eval(() => window.setVV({}));

  // cards stay clear of a notch / home bar on any side
  const inset = { top: 59, right: 21, bottom: 34, left: 47 };
  await a.safeArea(inset); await show(a, 'help');
  const card = await a.box('#help .card');
  assert.ok(card.x >= inset.left && card.y >= inset.top
    && card.right <= 402 - inset.right && card.bottom <= 874 - inset.bottom, JSON.stringify(card));
  await show(a, 'help', false); await a.safeArea({});

  // bottom popups lift above browser chrome, by exactly its height
  for (const [size, page] of Object.entries(app)) {
    await page.battle('custom');
    await page.eval(() => { const { hud, input, G } = window.T; hud.selectUnits([G.units[0]]);
      input.showInfo('hello'); for (const id of ['formationDragLabel', 'hint']) {
        document.getElementById(id).classList.remove('hidden');
        if (id === 'formationDragLabel') document.getElementById(id).textContent = 'Line: 24m'; } });
    const bottoms = () => page.eval(() => Object.fromEntries(
      ['selPanel', 'infoBar', 'formationDragLabel', 'hint', 'unitCards'].flatMap(id => {
        const el = document.getElementById(id);
        return getComputedStyle(el).position === 'fixed' && el.checkVisibility()
          ? [[id, el.getBoundingClientRect().bottom]] : []; })));
    const flat = await bottoms();
    await page.eval(() => window.setVV({ size: { width: innerWidth, height: innerHeight - 50 } }));
    const lifted = await bottoms();
    await page.eval(() => window.setVV({}));
    assert.ok(Object.keys(flat).length >= 3, `${size}: ${Object.keys(flat)}`);
    for (const id in flat) assert.equal(flat[id] - lifted[id], 50, `${size}: #${id} lifts`);
  }
});

test('cards cap inside svh and scroll internally; backdrop covers full screen', async () => {
  for (const [size, a] of Object.entries(app)) {
    await a.battle('custom');
    const [w, h] = await a.eval(() => [innerWidth, innerHeight]);
    for (const id of ['help', 'setup', 'pauseSheet']) {
      await show(a, id);
      const m = await a.eval(i => {
        const layer = document.getElementById(i), c = layer.querySelector('.card,.setup-card');
        c.scrollTop = 1e6;
        const last = c.lastElementChild.getBoundingClientRect(), r = c.getBoundingClientRect();
        const back = getComputedStyle(layer, '::before');
        return { r: r.toJSON(), endReachable: last.bottom <= r.bottom + 1,
          contained: getComputedStyle(c).overscrollBehaviorY,
          back: [parseFloat(back.width), parseFloat(back.height)],
          field: getComputedStyle(document.getElementById('app')).pointerEvents };
      }, id);
      const tag = `${size} #${id}`;
      assert.ok(m.r.top >= 0 && m.r.bottom <= h && m.r.left >= 0 && m.r.right <= w, `${tag} card inside the screen`);
      assert.ok(Math.abs((m.r.top + m.r.bottom) / 2 - h / 2) < 1, `${tag} centred`);
      assert.ok(m.endReachable, `${tag} scrolls to its last line`);
      assert.equal(m.contained, 'contain', `${tag} swipe does not scroll the page behind`);
      assert.deepEqual(m.back, [w, h], `${tag} backdrop covers the full screen`);
      assert.equal(m.field, 'none', `${tag} the battlefield behind takes no taps`);
      await show(a, id, false);
    }
  }
  assert.equal(await app.landscape.css('#pauseSheet .card', 'padding-top'), '14px', 'small-landscape modal fit');
});

test('transform centering replaced; rotate hint hidden in landscape', async () => {
  const a = app.portrait;
  await a.battle('custom');
  await a.eval(() => { for (const [id, text] of [['banner', 'Victory'], ['formationDragLabel', 'Line: 24m']]) {
    const el = document.getElementById(id); el.textContent = text; el.classList.remove('hidden'); }
  window.T.input.showInfo('hello'); });
  for (const [w, h] of [[402, 874], [874, 402]]) {
    await a.viewport(w, h);
    for (const id of ['banner', 'formationDragLabel', ...(w > h ? ['infoBar'] : [])]) {
      const b = await a.box('#' + id);
      assert.ok(Math.abs(b.x + b.w / 2 - w / 2) < 1, `#${id} centred at ${w}x${h}`);
      assert.equal(await a.css('#' + id, 'transform'), 'none', `#${id} never re-centres by transform`);
    }
    await a.eval(() => window.T.hud.updateRotateHint());
    assert.equal((await a.box('#rotateHint')).shown, h > w, `rotate hint at ${w}x${h}`);
  }
  // CSS alone keeps it out of landscape, even before the script reacts
  await show(a, 'rotateHint');
  assert.equal((await a.box('#rotateHint')).shown, false);
  await a.viewport(402, 874);
});

test('formation dropdown cannot trigger iOS focus zoom', async () => {
  for (const a of [app.portrait, app.landscape]) {
    await a.battle('custom');
    await a.eval(() => window.T.hud.selectUnits([window.T.G.units[0]]));
    assert.ok(parseFloat(await a.css('#formSelect', 'font-size')) >= 16, 'iOS zooms a focused control under 16px');
    const focused = await a.eval(() => { const s = document.querySelector('#formSelect'); s.focus();
      const was = document.activeElement === s;
      window.dispatchEvent(new Event('orientationchange'));
      return [was, document.activeElement === s]; });
    assert.deepEqual(focused, [true, false], 'open picker closed on rotate');
  }
});

test('hud publishes visualViewport vars and locks body scroll', async () => {
  const a = app.portrait;
  await a.battle('custom');
  const vars = () => a.eval(() => ['top', 'left', 'width', 'height', 'bottom'].map(k =>
    parseFloat(document.documentElement.style.getPropertyValue(`--vv-${k}`))));
  for (const event of ['resize', 'scroll']) {
    const top = event === 'resize' ? 30 : 60;
    await a.eval((t, e) => window.setVV({ offsetTop: t, offsetLeft: 5, size: { width: 390, height: 700 } }, e), top, event);
    assert.deepEqual(await vars(), [top, 5, 390, 700, 874 - top - 700], `follows a ${event}`);
  }
  // iOS reports the old size at orientationchange and settles later, silently
  await a.eval(() => { window.setVV({}, null); window.dispatchEvent(new Event('orientationchange'));
    setTimeout(() => window.setVV({ offsetTop: 11 }, null), 150); });
  await a.waitFor(() => window.visualViewport.offsetTop === 11);
  await a.waitFor(() => document.documentElement.style.getPropertyValue('--vv-top') === '11px');
  await a.eval(() => window.setVV({}));

  const locked = () => a.eval(() => new Promise(r => setTimeout(() =>
    r(document.body.classList.contains('modal-open')))));
  assert.equal(await locked(), false, 'battlefield alone does not lock');
  for (const id of ['pauseSheet', 'help', 'results', 'setup', 'briefing', 'menu']) {
    await show(a, id); assert.equal(await locked(), true, `#${id} locks, whoever opened it`);
    await show(a, id, false); assert.equal(await locked(), false, `#${id} unlocks`);
  }
});

test('rotate hint: one timer, armed on show edge, cancelled in landscape', async () => {
  const a = app.portrait;
  await a.battle('custom');
  const state = () => a.eval(() => { window.T.hud.updateRotateHint();
    return [window.held.size, !document.getElementById('rotateHint').classList.contains('hidden')]; });
  await a.eval(() => { window.held.clear(); });
  await a.viewport(874, 402); assert.deepEqual(await state(), [0, false], 'landscape: no tip, no timer');
  await a.viewport(402, 874); assert.deepEqual(await state(), [1, true], 'portrait: one timer');
  for (let i = 0; i < 5; i++) await a.eval(() => window.dispatchEvent(new Event('resize')));
  assert.deepEqual(await state(), [1, true], 'URL-bar resizes do not stack timers');
  // judged by the visible area, not the layout viewport
  await a.eval(() => window.setVV({ size: { width: 402, height: 300 } }));
  assert.deepEqual(await state(), [0, false], 'cancelled as soon as the view is wide');
  await a.eval(() => window.setVV({}));
  assert.deepEqual(await state(), [1, true]);
  await a.eval(() => { const [[id, fire]] = window.held; window.held.delete(id); fire(); });
  assert.deepEqual(await state(), [0, false], 'after 7s it goes and stays gone');
});

test('menu/hud reset modal scroll and pin before reveal', async () => {
  const a = app.landscape;
  await a.eval(() => window.T.menu.backToMenu());
  const open = async () => { await a.eval(() => window.T.menu.openBriefing('posada'));
    return a.eval(() => { const b = document.getElementById('briefing'), was = [b.scrollLeft, b.scrollTop];
      b.scrollTop = 200; return { was, moved: b.scrollTop }; }); };
  assert.equal((await open()).moved, 200, 'the briefing does scroll');
  await a.click('#briefBack');
  assert.deepEqual((await open()).was, [0, 0], 'reopened at the top');
  await a.click('#briefBack');

  await reopens(a, '#pauseSheet .card', () => window.T.menu.togglePause());
  await a.eval(() => window.T.menu.backToMenu());
  await reopens(a, '#setup .setup-card', () => { window.T.menu.backToMenu();
    document.getElementById('customBtn').click(); });
  for (const page of Object.values(app)) assert.deepEqual(page.errors, []);
});

/** Open a card, scroll it, close it, open it again: it must start at the top. */
async function reopens(a, card, reveal) {
  await a.viewport(667, 300); // short enough that every card has to scroll
  try {
    const open = async () => { await a.battle('custom'); await a.eval(reveal);
      await a.waitFor(c => document.querySelector(c).checkVisibility(), card); };
    await open();
    assert.equal(await a.eval(s => { const c = document.querySelector(s); c.scrollTop = 40;
      const y = c.scrollTop; c.closest('.overlay,#setup').classList.add('hidden'); return y; }, card),
    40, `${card} is long enough to scroll`);
    await open();
    assert.equal(await a.eval(s => document.querySelector(s).scrollTop, card), 0, `${card} opens at the top`);
  } finally {
    await a.eval(s => document.querySelector(s).closest('.overlay,#setup').classList.add('hidden'), card);
    await a.viewport(874, 402);
  }
}

// Passed as a grep for `card.scrollTop = 0` directly above the reveal. That
// order is the bug: a hidden card ignores scrollTop and restores the old one.
for (const [card, reveal] of [
  ['#results .card', () => window.__game.finishBattle('a')],
  ['#help .card', () => document.getElementById('helpBtn').click()]])
  test(`${card} reopens at the top`,
    { todo: 'BUG: scroll is reset while the card is still hidden, so it has no effect' },
    () => reopens(app.landscape, card, reveal));
