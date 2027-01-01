// Range ring (Issues #67 + #73): selecting a unit shows no floating
// distance label - the panel carries the range - and the outer ring
// is a red ground ribbon about 3px wide with a dark edge at every
// zoom, same full-strength red for extra units in a multi-select
// (Ian Dec 31: no faint colours; a general's rally ring shows only
// when that general is selected). The green inner ring and the
// "Range rings" switch stay.
// Ian Dec 31: "67 test approved" - replaces tests/range-label.test.mjs,
// which protected the label being removed.
// Drives the real app (tests/app-harness.mjs); ribbon width is the
// geometry's radial span projected through the live camera.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, openApp, DESKTOP, PORTRAIT } from './app-harness.mjs';

let app;
before(async () => { app = await openApp(DESKTOP); await app.battle('custom'); });
after(closeApp);

// Select a unit of the given kind, put the camera dist from it, draw a
// frame, and report the ring as the player would see it.
const probe = (kind, dist) => app.eval((k, d) => {
  const { G, hud } = window.T;
  const mine = G.units.filter(u => u.side === 'a');
  const u = k === 'general' ? mine.find(x => x.def.general)
    : k === 'missile' ? mine.find(x => x.defKey === 'lineInfRed')
    : mine.find(x => x.def.artillery);
  G.showRangeRings = true;
  hud.selectUnits([u]);
  document.querySelector('#selPanel [data-act="expand"]')?.click();
  Object.assign(G.cam, { x: u.x, z: u.z, dist: d, yaw: 0, pitch: .92 });
  window.T.frame();
  const ring = G.rangeRing, cam = window.T.scene.camera;
  const p = ring.geometry.attributes.position;
  const c = ring.geometry.attributes.color;
  // Project the actual ribbon vertices through the live camera
  // and measure the on-screen pixel distance between the band
  // edges. (The old probe converted world width at the
  // regiment's camera distance, which reported 3px even where
  // the far side of the ring drew far thinner - PR #93 review.)
  // At close zoom / gun range most of the ring is outside the
  // viewport with the unit centred, so measure the far point
  // (away from camera, where the old width collapsed) and a side
  // point directly, plus percentiles over points in the viewport
  // when there are enough of them.
  const THREE = window.T.THREE;
  const screen = j => {
    const v = new THREE.Vector3(p.getX(j), p.getY(j), p.getZ(j));
    const front = v.clone().applyMatrix4(cam.matrixWorldInverse).z < 0;
    v.project(cam);
    return { front, x: (v.x + 1) / 2 * window.innerWidth,
      y: (1 - v.y) / 2 * window.innerHeight };
  };
  const inView = q => q.front && q.x >= 0 && q.x <= window.innerWidth
    && q.y >= 0 && q.y <= window.innerHeight;
  const rows = [];
  for (let i = 0; i < p.count / 4; i++) {
    const a = screen(i * 4), b = screen(i * 4 + 1);
    const cc = screen(i * 4 + 2), e = screen(i * 4 + 3);
    rows.push({ wx: p.getX(i * 4 + 1), wz: p.getZ(i * 4 + 1),
      red: Math.hypot(cc.x - b.x, cc.y - b.y),
      total: Math.hypot(e.x - a.x, e.y - a.y),
      view: inView(b) && inView(cc) });
  }
  const far = rows.reduce((m, r) => r.wz < m.wz ? r : m);
  const side = rows.reduce((m, r) => r.wx > m.wx ? r : m);
  const view = rows.filter(r => r.view);
  const pct = (arr, q) => arr.length
    ? [...arr].sort((x, y) => x - y)[Math.min(arr.length - 1,
        Math.floor(q * arr.length))] : 0;
  return {
    hasLabel: 'rangeLabel' in G || 'rangeLabelText' in G,
    labelSprites: ring.parent.children
      .filter(o => o.isSprite && o.visible && o.renderOrder >= 20).length,
    ringVisible: ring.visible, isMesh: !!ring.isMesh,
    opacity: ring.material.opacity,
    innerVisible: G.rangeRingInner.visible,
    farPx: far.red, sidePx: side.red, farTotalPx: far.total,
    viewPts: view.length,
    viewP10: pct(view.map(r => r.red), .1),
    viewP90: pct(view.map(r => r.red), .9),
    red: [c.getX(1), c.getY(1), c.getZ(1)],
    edge: [c.getX(0), c.getY(0), c.getZ(0)],
    panel: document.querySelector('#selPanel').textContent,
  };
}, kind, dist);

test('no floating label for line, gun or general; panel shows range', async () => {
  for (const kind of ['missile', 'gun', 'general']) {
    const p = await probe(kind, 200);
    assert.equal(p.hasLabel, false, `${kind}: label state still in G`);
    assert.equal(p.labelSprites, 0, `${kind}: floating label sprite drawn`);
    assert.ok(p.ringVisible && p.innerVisible, `${kind}: rings still drawn`);
    assert.match(p.panel, /range \d+m|Rally radius \d+m/,
      `${kind}: panel range read: ${p.panel.slice(0, 200)}`);
  }
});

test('red ribbon about 3px with dark edge, far and close', async () => {
  for (const dist of [110, 160, 300]) {
    const p = await probe('missile', dist);
    assert.ok(p.isMesh, 'ring is a ribbon mesh, not a 1px line');
    assert.ok(p.farPx > 2.6 && p.farPx < 3.4,
      `dist ${dist}: far red ${p.farPx.toFixed(2)}px`);
    assert.ok(p.sidePx > 2.6 && p.sidePx < 3.4,
      `dist ${dist}: side red ${p.sidePx.toFixed(2)}px`);
    assert.ok(p.farTotalPx > 4.4 && p.farTotalPx < 5.6,
      `dist ${dist}: far band+edge ${p.farTotalPx.toFixed(2)}px`);
    if (p.viewPts >= 8)
      assert.ok(p.viewP10 > 2.6 && p.viewP90 < 3.4,
        `dist ${dist}: in-view red p10 ${p.viewP10.toFixed(2)}px`
        + ` p90 ${p.viewP90.toFixed(2)}px (${p.viewPts} pts)`);
    assert.ok(p.red[0] > .9 && p.red[1] < .2 && p.red[2] < .2,
      `dist ${dist}: band colour ${p.red}`);
    assert.ok(p.edge[0] < .3, `dist ${dist}: dark edge ${p.edge}`);
    assert.ok(p.opacity > .9, `dist ${dist}: opacity ${p.opacity}`);
    console.log(`[range-ring] laptop dist ${dist} far`
      + ` ${p.farPx.toFixed(2)}px side ${p.sidePx.toFixed(2)}px`
      + ` farTotal ${p.farTotalPx.toFixed(2)}px in-view`
      + ` ${p.viewPts} pts p10 ${p.viewP10.toFixed(2)}px`
      + ` p90 ${p.viewP90.toFixed(2)}px`);
  }
});

test('upright phone: same red width', async () => {
  await app.viewport(PORTRAIT.width, PORTRAIT.height, true);
  await app.eval(() => window.dispatchEvent(new Event('resize')));
  try {
    for (const dist of [110, 160, 300]) {
      const p = await probe('gun', dist);
      assert.ok(p.farPx > 2.6 && p.farPx < 3.4,
        `phone dist ${dist}: far red ${p.farPx.toFixed(2)}px`);
      assert.ok(p.sidePx > 2.6 && p.sidePx < 3.4,
        `phone dist ${dist}: side red ${p.sidePx.toFixed(2)}px`);
      if (p.viewPts >= 8)
        assert.ok(p.viewP10 > 2.6 && p.viewP90 < 3.4,
          `phone dist ${dist}: in-view red p10`
          + ` ${p.viewP10.toFixed(2)}px p90 ${p.viewP90.toFixed(2)}px`
          + ` (${p.viewPts} pts)`);
      assert.equal(p.labelSprites, 0, 'phone: no label');
      console.log(`[range-ring] phone gun dist ${dist} far`
        + ` ${p.farPx.toFixed(2)}px side ${p.sidePx.toFixed(2)}px`
        + ` in-view ${p.viewPts} pts p10 ${p.viewP10.toFixed(2)}px`
        + ` p90 ${p.viewP90.toFixed(2)}px`);
    }
  } finally {
    await app.viewport(DESKTOP.width, DESKTOP.height, false);
    await app.eval(() => window.dispatchEvent(new Event('resize')));
  }
});

test('multi-select: extra rings same full-strength red', async () => {
  const r = await app.eval(() => {
    const { G, hud } = window.T;
    const mine = G.units.filter(u => u.side === 'a' && u.def.missile).slice(0, 3);
    G.showRangeRings = true;
    hud.selectUnits(mine);
    Object.assign(G.cam, { x: mine[0].x, z: mine[0].z, dist: 260, yaw: 0, pitch: .92 });
    window.T.frame();
    return {
      main: G.rangeRing.material.opacity,
      extra: G.extraRings.filter(e => e.visible).map(e => ({
        opacity: e.material.opacity, isMesh: !!e.isMesh,
        red: e.geometry.attributes.color.getX(1),
      })),
    };
  });
  assert.equal(r.extra.length, 2, `extra rings: ${JSON.stringify(r)}`);
  for (const e of r.extra) {
    assert.ok(e.isMesh && e.red > .9, `extra ring red ribbon: ${JSON.stringify(e)}`);
    assert.equal(e.opacity, r.main, `extra not fainter: ${e.opacity} vs ${r.main}`);
  }
});

test('"Range rings" switch still hides and shows the ring', async () => {
  await probe('missile', 200);
  const off = await app.eval(() => {
    const { G } = window.T;
    G.showRangeRings = false; window.T.frame();
    return { ring: G.rangeRing.visible, inner: G.rangeRingInner.visible };
  });
  assert.deepEqual(off, { ring: false, inner: false });
  const on = await probe('missile', 200);
  assert.ok(on.ringVisible && on.innerVisible, 'both back when switched on');
});

test('general rally ring only when that general is selected', async () => {
  const r = await app.eval(() => {
    const { G, hud } = window.T;
    const gen = G.units.find(u => u.side === 'a' && u.def.general);
    const other = G.units.find(u => u.side === 'a' && !u.def.general);
    G.showRangeRings = true;
    const visibleRings = () => G.rangeRing.parent.children
      .filter(o => o.isMesh && o.visible && o.name === 'rangeRing').length;
    hud.selectUnits([]); window.T.frame();
    const nothing = visibleRings();
    hud.selectUnits([other]); window.T.frame();
    const otherPicked = { total: visibleRings(),
      mainIsGeneral: false };
    G.aiVsAi = true; hud.selectUnits([]); window.T.frame();
    const aiVsAi = visibleRings(); G.aiVsAi = false;
    hud.selectUnits([gen]); window.T.frame();
    const generalPicked = visibleRings();
    hud.selectUnits([]);
    return { nothing, otherPicked: otherPicked.total, aiVsAi,
      generalPicked };
  });
  assert.equal(r.nothing, 0, `no ring, nothing selected: ${JSON.stringify(r)}`);
  assert.equal(r.aiVsAi, 0, `no ring in AI vs AI: ${JSON.stringify(r)}`);
  assert.equal(r.generalPicked, 1,
    `exactly one ring when general selected: ${JSON.stringify(r)}`);
});
