// Range label (Issue #21): the selected unit's floating label is a
// small screen-space chip - distance only ("147 m"), plus "rally" for
// the general and "canister"/"round shot" for guns, never the weapon
// name. Same small size at every zoom (<=120px wide on laptop and
// upright phone), text measured to fit its canvas, faded out close in
// over the troops. Ring arc and the "Range rings" switch unchanged.
// Drives the real app (tests/app-harness.mjs); screen width is the
// sprite's world width projected through the live camera.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, openApp, DESKTOP, PORTRAIT } from './app-harness.mjs';

let app;
before(async () => { app = await openApp(DESKTOP); await app.battle('custom'); });
after(closeApp);

// Select a unit of the given kind, put the camera dist from it, draw a
// frame, and report the label as the player would see it.
const probe = (kind, dist) => app.eval((k, d) => {
  const { G, hud } = window.T;
  const mine = G.units.filter(u => u.side === 'a');
  const u = k === 'general' ? mine.find(x => x.def.general)
    : k === 'missile' ? mine.find(x => x.defKey === 'lineInfRed')
    : mine.find(x => x.def.artillery);
  if (k === 'canister' || k === 'round') u.artilleryMode = k;
  G.showRangeRings = true;
  hud.selectUnits([u]);
  Object.assign(G.cam, { x: u.x, z: u.z, dist: d, yaw: 0, pitch: .92 });
  window.T.frame();
  const l = G.rangeLabel, cam = window.T.scene.camera;
  const distCam = cam.position.distanceTo(l.position);
  return {
    text: G.rangeLabelText, visible: l.visible,
    opacity: l.material.opacity, ringVisible: G.rangeRing.visible,
    metrics: l.userData.rangeLabel,
    screenPx: l.scale.x * window.innerHeight
      / (2 * distCam * Math.tan(cam.fov * Math.PI / 360)),
    viewport: [window.innerWidth, window.innerHeight], fov: cam.fov,
  };
}, kind, dist);

test('label words: distance only, rally/canister/round shot, no weapon name', async () => {
  assert.match((await probe('missile', 160)).text, /^\d+ m$/);
  assert.match((await probe('general', 160)).text, /^\d+ m rally$/);
  assert.match((await probe('round', 160)).text, /^\d+ m round shot$/);
  assert.match((await probe('canister', 160)).text, /^\d+ m canister$/);
  const fmt = await app.eval(() => {
    const r = window.T.render;
    return [r.formatRangeLabel(147.4), r.formatRangeLabel(60, 'rally'),
      r.formatRangeLabel(700, 'round shot')];
  });
  assert.deepEqual(fmt, ['147 m', '60 m rally', '700 m round shot']);
});

test('text fits its canvas, measured not assumed, longest label capped', async () => {
  for (const kind of ['missile', 'general', 'round', 'canister']) {
    const p = await probe(kind, 160);
    const { textW, canvasW, padX } = p.metrics;
    assert.ok(textW + 2 * padX <= canvasW + 1,
      `${kind} "${p.text}": text ${textW.toFixed(1)}px in ${canvasW}px canvas`);
    assert.ok(textW < canvasW, `${kind}: text wider than its box`);
  }
  // Longest label the game can show (1877 guns, 700m round shot),
  // measured with the label font on this device.
  const longest = await app.eval(() => {
    const cv = document.createElement('canvas');
    const g = cv.getContext('2d');
    g.font = 'bold 44px Georgia, serif';
    const textW = g.measureText('700 m round shot').width;
    const aspect = (Math.ceil(textW) + 36) / 68;
    return { textW, targetPx: window.T.render.rangeLabelTargetPx(aspect) };
  });
  assert.ok(longest.targetPx <= 120,
    `longest label target ${longest.targetPx}px > 120px cap`);
});

test('same small screen size at far and mid zoom, faded out close in', async () => {
  const far = await probe('missile', 300);
  const mid = await probe('missile', 110);
  for (const p of [far, mid]) {
    assert.ok(p.visible && p.opacity === 1, `label shown at full strength: ${JSON.stringify(p)}`);
    assert.ok(p.screenPx <= 120, `label ${p.screenPx.toFixed(1)}px wide > 120px`);
    assert.ok(p.ringVisible, 'range arc still drawn');
  }
  assert.ok(Math.abs(far.screenPx - mid.screenPx) < 1,
    `width changes with zoom: far ${far.screenPx.toFixed(1)}px, mid ${mid.screenPx.toFixed(1)}px`);
  const close = await probe('missile', 28);
  assert.equal(close.opacity, 0, 'label fully faded close in');
  assert.equal(close.visible, false, 'label not drawn close in');
  const half = await probe('missile', 55);
  assert.ok(half.opacity > .4 && half.opacity < .6,
    `mid-fade opacity ${half.opacity}`);
  console.log(`[range-label] missile "${far.text}" far ${far.screenPx.toFixed(1)}px`
    + ` mid ${mid.screenPx.toFixed(1)}px close opacity ${close.opacity}`);
});

test('upright phone: same capped width', async () => {
  await app.viewport(PORTRAIT.width, PORTRAIT.height, true);
  await app.eval(() => window.dispatchEvent(new Event('resize')));
  try {
    const p = await probe('round', 260);
    assert.deepEqual(p.viewport, [PORTRAIT.width, PORTRAIT.height]);
    assert.ok(p.screenPx <= 120, `phone label ${p.screenPx.toFixed(1)}px > 120px`);
    console.log(`[range-label] phone "${p.text}" ${p.screenPx.toFixed(1)}px`
      + ` at fov ${p.fov.toFixed(1)}`);
  } finally {
    await app.viewport(DESKTOP.width, DESKTOP.height, false);
    await app.eval(() => window.dispatchEvent(new Event('resize')));
  }
});

test('"Range rings" switch still hides ring and label together', async () => {
  await probe('missile', 160);
  const off = await app.eval(() => {
    const { G } = window.T;
    G.showRangeRings = false; window.T.frame();
    return { ring: G.rangeRing.visible, label: G.rangeLabel.visible };
  });
  assert.deepEqual(off, { ring: false, label: false });
  const on = await probe('missile', 160);
  assert.ok(on.ringVisible && on.visible, 'both back when switched on');
});
