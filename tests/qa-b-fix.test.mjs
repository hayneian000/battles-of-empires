// QA-B defects 1+2 regression guards on the running app
// (tests/app-harness.mjs): portrait 402x874 / landscape 874x402 with
// notch insets, and the coarse-pointer start framing. The larger matrix
// + screenshots is tests/qa-b-fix-geometry.mjs (manual browser lane).
// Framing math itself is unit-tested in gestures.test.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, LANDSCAPE, openApp, PORTRAIT } from './app-harness.mjs';

const app = {};
before(async () => {
  app.desktop = await openApp();
  app.portrait = await openApp(PORTRAIT);
  app.landscape = await openApp(LANDSCAPE);
});
after(closeApp);
const overlap = (a, b) => a.shown && b.shown && a.x < b.right - 1 && b.x < a.right - 1
  && a.y < b.bottom - 1 && b.y < a.bottom - 1;
/** Every transient the left stack can carry, at once. */
const crowd = a => a.eval(() => { const { hud, input, G } = window.T; G.battleTime = 20;
  document.getElementById('toasts').innerHTML = '';
  for (const t of ['First toast.', 'Second toast.', 'Third toast.']) hud.toast(t);
  input.showInfo('Unit selected. Tap ground to move, tap an enemy to attack.');
  document.getElementById('hint').classList.remove('hidden'); hud.updateHUD(true); });
const toasts = a => a.eval(() => [...document.querySelectorAll('.toast')]
  .filter(t => t.checkVisibility()).map(t => t.getBoundingClientRect().toJSON()));

test('defect 1: portrait stack flows below measured topbar, safe-area included', async () => {
  const a = app.portrait;
  for (const inset of [{}, { top: 47, bottom: 34 }]) {
    await a.safeArea(inset); await a.battle('posada'); await crowd(a);
    const top = await a.box('#topbar'), stack = await a.box('#leftStack');
    assert.ok(top.h > 70, 'fixture: a wrapped objective row makes the cluster tall');
    assert.ok(stack.y >= top.bottom && stack.y < top.bottom + 12, `stack ${stack.y} right below topbar ${top.bottom}`);
    for (const id of ['#infoBar', '#hint']) assert.ok(!overlap(await a.box(id), top), `${id} clear of the topbar`);
    assert.ok(stack.bottom <= (await a.box('#unitCards')).y - 200, 'and stops above the selected-panel reserve');
    assert.equal((await toasts(a)).length, 2, 'a third toast cannot push the stack into the panel');
    // the objective row goes away at 25s: the stack moves up with it
    const later = await a.eval(() => { window.T.G.battleTime = 30; window.T.hud.updateHUD(true);
      return ['topbar', 'leftStack'].map(id => document.getElementById(id).getBoundingClientRect())
        .map(r => [r.top, r.bottom]); });
    assert.ok(later[1][0] < stack.y - 20 && later[1][0] >= later[0][1], 'measured, not a fixed offset');
  }
  await a.safeArea({});
});

test('defect 1: landscape stack clears the centered top cluster', async () => {
  const a = app.landscape;
  for (const inset of [{}, { left: 47, right: 47, bottom: 21 }]) {
    await a.safeArea(inset); await a.battle('posada');
    await a.eval(() => { window.T.G.battleTime = 20; window.T.hud.advise('Advisor: cavalry near. Form square?', () => {}); });
    const stack = await a.box('#leftStack'), top = await a.box('#topbar');
    assert.ok((await a.box('#advisor')).w > 100, 'fixture: the stack has content');
    assert.ok(stack.right <= top.x, `stack ends ${stack.right}, cluster starts ${top.x}`);
  }
  await a.safeArea({});
});

test('defect 1: landscape toasts top-center below topbar, one at a time', async () => {
  const a = app.landscape;
  await a.battle('posada'); await crowd(a);
  const [toast, ...more] = await toasts(a), top = await a.box('#topbar');
  assert.equal(more.length, 0, 'a second toast would reach the info bar');
  assert.ok(toast.top >= top.bottom && toast.top < top.bottom + 20, 'right below the topbar');
  const column = await a.box('#toasts'); // the toast itself is still sliding in
  assert.ok(Math.abs(column.x + column.w / 2 - 437) < 1, 'centred');
  assert.ok(toast.bottom <= (await a.box('#infoBar')).y, 'clear of the info bar');
});

test('defect 2: coarse-pointer start framing from deployment + aspect', async () => {
  const cam = a => a.eval(() => { window.T.frame(); const c = window.T.G.cam;
    return [c.x, c.z, c.yaw, c.dist, c.pitch].map(v => +v.toFixed(3)); });
  const fov = a => a.eval(() => window.T.scene.camera.fov);
  assert.equal(await fov(app.desktop), 50); assert.equal(await fov(app.landscape), 50);
  assert.ok(await fov(app.portrait) > 55, 'portrait FOV widens so the line fits');

  for (const [size, a] of [['portrait', app.portrait], ['landscape', app.landscape]])
    for (const id of ['custom', 'posada', 'targoviste', 'calugareni', 'plevna', 'agincourt', 'siege']) {
      await a.battle(id);
      const own = await a.eval(() => { window.T.frame();
        const us = window.T.G.units.filter(u => u.side === 'a');
        const ps = us.map((u, i) => window.__game.unitScreenPos(i));
        return ps.filter(p => p.x > 0 && p.x < innerWidth && p.y > 0 && p.y < innerHeight).length / us.length; });
      assert.ok(own >= 0.5, `${id} ${size}: ${Math.round(own * 100)}% of the player's units in frame at start`);
    }

  // mobile only: desktop and the observer keep the battle's own camera
  await app.portrait.battle('custom', 'ai');
  assert.equal((await cam(app.portrait))[4], 0.82, 'observer camera untouched');
  await app.desktop.battle('custom');
  assert.equal((await cam(app.desktop))[4], 0.74, 'desktop camera untouched');

  // once per battle: a camera the player moved is left alone, also across a rotate
  const a = app.portrait;
  await a.battle('custom'); await cam(a);
  await a.eval(() => { window.T.G.cam.x += 15; }); const panned = await cam(a);
  await a.viewport(874, 402); await a.eval(() => window.T.scene.resize());
  assert.deepEqual(await cam(a), panned);
  await a.viewport(402, 874); await a.eval(() => window.T.scene.resize());
  assert.deepEqual(await cam(a), panned);

  // the start frame can sit at 340m: the first zoom gesture must not snap it to 300
  const d = app.desktop;
  await d.battle('custom');
  await d.eval(() => { window.T.G.cam.dist = 336; window.T.frame(); });
  await d.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 700, y: 300, deltaX: 0, deltaY: 1 });
  await d.waitFor(() => window.T.G.cam.dist !== 336);
  assert.ok(await d.eval(() => window.T.G.cam.dist) > 330, 'wheel');
  const p = a, touch = (type, pts) => p.send('Input.dispatchTouchEvent',
    { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  await p.battle('custom');
  await p.eval(() => { window.T.G.cam.dist = 336; window.T.frame(); });
  await touch('touchStart', [[150, 400]]); await touch('touchStart', [[150, 400], [250, 400]]);
  await touch('touchMove', [[150, 400], [251, 400]]); await touch('touchEnd', []);
  const pinched = await p.eval(() => window.T.G.cam.dist);
  assert.ok(pinched !== 336 && pinched > 325, `pinch (${pinched})`);

  // 1:1 pan with the real FOV: the ground under the finger stays under it
  await p.battle('custom');
  const slip = await p.eval(() => { const { G, input } = window.T;
    G.cam.pitch = 1.25; window.T.frame();
    const from = input.groundPoint(200, 300); input.panCamera(60, 0); window.T.frame();
    const to = input.groundPoint(260, 300); return Math.hypot(from.x - to.x, from.z - to.z); });
  assert.ok(slip < 3, `60px pan slips ${slip}m`);
  for (const page of Object.values(app)) assert.deepEqual(page.errors, []);
});

// Passed as a grep for `G.battleTime < 25`. hud.ts shifts the start frame up
// for the tray, so scene.ts always sees a camera "the player has moved".
test('defect 2: rotating an untouched camera in the opening reframes it',
  { todo: 'BUG: the tray offset (lane C) defeats the rotate reframe' }, async () => {
    const a = app.portrait;
    await a.battle('custom');
    try {
      const x = () => a.eval(() => { window.T.scene.resize(); window.T.frame(); return window.T.G.cam.dist; });
      const upright = await x();
      await a.viewport(874, 402);
      assert.notEqual(await x(), upright, 'the wide view needs a different distance');
    } finally { await a.viewport(402, 874); }
  });
