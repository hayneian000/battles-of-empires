// Issue #19: upright phone (402x874) selecting a regiment must not
// hide the regiment or most of the field. Real Chrome geometry via
// the app harness: custom battle seed 5 (Red), opening camera,
// one regiment (first unit card tap, as a player) and five
// regiments selected. "Clear" = share of the screen not under any
// visible HUD zone (topbar, left stack/hint, minimap, selected
// panel, unit tray, info bar), sampled on a 4px grid.
// Sideways must stay >=40% clear; laptop keeps cards + full panel.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { DESKTOP, LANDSCAPE, PORTRAIT, closeApp, openApp } from './app-harness.mjs';

after(closeApp);

const measure = () => {
  const T = window.T, G = T.G;
  T.frame();
  const zones = [];
  const rects = {};
  for (const id of ['topbar', 'leftStack', 'minimapWrap', 'selPanel',
    'unitCards', 'infoBar', 'hint']) {
    const el = document.getElementById(id);
    if (!el) continue;
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    if (r.width > 0 && r.height > 0 && cs.display !== 'none' &&
        cs.visibility !== 'hidden') {
      rects[id] = { x: r.x, y: r.y, w: r.width, h: r.height,
        right: r.right, bottom: r.bottom };
      zones.push(rects[id]);
    }
  }
  let clear = 0, total = 0;
  for (let y = 2; y < innerHeight; y += 4)
    for (let x = 2; x < innerWidth; x += 4) {
      total++;
      if (!zones.some(z => x >= z.x && x < z.right && y >= z.y && y < z.bottom))
        clear++;
    }
  const cam = T.scene.camera;
  const proj = u => {
    const v = new T.THREE.Vector3(u.x, 0, u.z).project(cam);
    return { name: u.name, x: (v.x + 1) / 2 * innerWidth,
      y: (1 - v.y) / 2 * innerHeight };
  };
  const panel = rects.selPanel || null;
  const btns = [...document.querySelectorAll('#selPanel button, #selPanel select')]
    .map(b => {
      const r = b.getBoundingClientRect();
      const cs = getComputedStyle(b);
      const cx = r.x + r.width / 2, cy = r.y + r.height / 2;
      const top = r.width && r.height ? document.elementFromPoint(cx, cy) : null;
      return { act: b.dataset?.act || b.id, cls: b.className,
        text: b.textContent.trim().slice(0, 28),
        w: r.width, h: r.height, x: r.x, y: r.y,
        right: r.right, bottom: r.bottom,
        shown: r.width > 0 && r.height > 0 && cs.display !== 'none',
        reachable: !!top && (b.contains(top) || top === b),
        clipped: b.scrollWidth > b.clientWidth + 1 ||
          b.scrollHeight > b.clientHeight + 1 };
    });
  // Stat figures (men/morale/fatigue/ammo values) with their rects,
  // so the test can prove no button sits on top of a figure. A
  // scroll check alone misses an absolutely-positioned button
  // (the close button) covering the last figure.
  const figures = [...document.querySelectorAll('#selPanel .sc-bar-row b')]
    .map(b => {
      const r = b.getBoundingClientRect();
      return { text: b.textContent.trim(), x: r.x, y: r.y,
        right: r.right, bottom: r.bottom, w: r.width, h: r.height };
    }).filter(f => f.w > 0 && f.h > 0);
  const stats = document.getElementById('selStats');
  const trayScroll = document.querySelector('.tray-scroll');
  return { vw: innerWidth, vh: innerHeight,
    clearPct: 100 * clear / total, rects, panel,
    sel: G.selected.map(proj), btns, figures,
    statsClipped: !!stats && stats.scrollHeight > stats.clientHeight + 1,
    trayCardsShown: !!trayScroll &&
      getComputedStyle(trayScroll).display !== 'none' &&
      trayScroll.getBoundingClientRect().height > 0 };
};

function assertPanelUsable(m, tag, minClear) {
  assert.ok(m.panel, `${tag}: selected panel is shown`);
  assert.ok(m.clearPct >= minClear,
    `${tag}: ${m.clearPct.toFixed(1)}% clear battlefield, need >=${minClear}% ` +
    `(panel ${JSON.stringify(m.panel)}, tray ${JSON.stringify(m.rects.unitCards)})`);
  for (const s of m.sel)
    assert.ok(!(s.x >= m.panel.x && s.x < m.panel.right &&
                s.y >= m.panel.y && s.y < m.panel.bottom),
      `${tag}: selected ${s.name} centre (${s.x.toFixed(0)},${s.y.toFixed(0)}) ` +
      `is under the panel ${JSON.stringify(m.panel)}`);
  for (const act of ['run', 'halt', 'meleemode', 'fire', 'formSelect', 'expand']) {
    const b = m.btns.find(x => x.act === act);
    assert.ok(b?.shown, `${tag}: ${act} button shown`);
    assert.ok(b.reachable && b.x >= 0 && b.y >= 0 &&
      b.right <= m.vw + 1 && b.bottom <= m.vh + 1,
      `${tag}: ${act} reachable without scrolling (${JSON.stringify(b)})`);
  }
  for (const b of m.btns.filter(x => x.shown)) {
    assert.ok(b.w >= 44 && b.h >= 44,
      `${tag}: button "${b.text}" is ${b.w.toFixed(0)}x${b.h.toFixed(0)}, need >=44x44`);
    assert.ok(!b.clipped, `${tag}: button "${b.text}" text is clipped`);
  }
  assert.ok(!m.statsClipped, `${tag}: stat rows are cut off (selStats scrolls)`);
  assert.ok(m.figures.length > 0, `${tag}: stat figures are shown`);
  for (const f of m.figures)
    for (const b of m.btns.filter(x => x.shown)) {
      const ox = Math.min(f.right, b.right) - Math.max(f.x, b.x);
      const oy = Math.min(f.bottom, b.bottom) - Math.max(f.y, b.y);
      assert.ok(ox <= 1 || oy <= 1,
        `${tag}: stat figure "${f.text}" (${f.x.toFixed(0)},${f.y.toFixed(0)}-` +
        `${f.right.toFixed(0)},${f.bottom.toFixed(0)}) is under button ` +
        `"${b.text || b.act}" (${b.x.toFixed(0)},${b.y.toFixed(0)}-` +
        `${b.right.toFixed(0)},${b.bottom.toFixed(0)})`);
    }
}

test('upright phone: one and five selected keep >=45% of the field clear', async () => {
  const app = await openApp(PORTRAIT);
  try {
    await app.battle('custom', 'a', 5);
    // Five front regiments at the opening camera.
    await app.eval(() => {
      const G = window.T.G;
      const mine = G.units.filter(u => u.side === G.playerSide && !u.def.general);
      window.T.hud.selectUnits(mine.slice(0, 5));
      window.T.hud.updateHUD(true);
    });
    assertPanelUsable(await app.eval(measure), 'portrait five', 45);
    // Deselect, then tap the first unit card like a player.
    await app.eval(() => { window.T.hud.clearSelection(); window.T.hud.updateHUD(true); });
    await app.click('.unit-card');
    await app.eval(() => window.T.hud.updateHUD(true));
    const one = await app.eval(measure);
    assertPanelUsable(one, 'portrait one', 45);
    // Every order stays one tap away; stat tiles live behind More.
    for (const act of ['skirmish', 'drill', 'stance'])
      assert.ok(one.btns.find(b => b.act === act)?.shown,
        `portrait one: ${act} shown without More`);
    assert.ok(!one.btns.some(b => b.cls.includes('sc-tile') && b.shown),
      'portrait one: stat tiles behind More');
    await app.click('#selPanel [data-act="expand"]');
    await app.eval(() => window.T.hud.updateHUD(true));
    const more = await app.eval(measure);
    for (const act of ['skirmish', 'drill', 'stance', 'collapse'])
      assert.ok(more.btns.find(b => b.act === act)?.shown,
        `portrait More: ${act} shown`);
    assert.ok(more.btns.some(b => b.cls.includes('sc-row') && b.shown),
      'portrait More: full stat card rows shown');
    await app.click('#selPanel [data-act="collapse"]');
    await app.eval(() => window.T.hud.updateHUD(true));
    assertPanelUsable(await app.eval(measure), 'portrait one after Less', 45);
    // Deselecting brings the unit cards back.
    await app.click('#selPanel [data-act="deselect"]');
    await app.eval(() => window.T.hud.updateHUD(true));
    const none = await app.eval(measure);
    assert.ok(!none.panel, 'portrait deselected: panel hidden');
    assert.ok(none.trayCardsShown, 'portrait deselected: unit cards back');
  } finally { await app.close(); }
});

test('sideways phone: selected stays >=40% clear', async () => {
  const app = await openApp(LANDSCAPE);
  try {
    await app.battle('custom', 'a', 5);
    await app.eval(() => {
      const G = window.T.G;
      const mine = G.units.filter(u => u.side === G.playerSide && !u.def.general);
      window.T.hud.selectUnits(mine.slice(0, 5));
      window.T.hud.updateHUD(true);
    });
    assertPanelUsable(await app.eval(measure), 'landscape five', 40);
    await app.eval(() => { window.T.hud.clearSelection(); window.T.hud.updateHUD(true); });
    await app.click('.unit-card');
    await app.eval(() => window.T.hud.updateHUD(true));
    assertPanelUsable(await app.eval(measure), 'landscape one', 40);
  } finally { await app.close(); }
});

test('laptop: tray cards and full panel unchanged when selected', async () => {
  const app = await openApp(DESKTOP);
  try {
    await app.battle('custom', 'a', 5);
    await app.click('.unit-card');
    await app.eval(() => window.T.hud.updateHUD(true));
    const m = await app.eval(measure);
    assert.ok(m.panel, 'desktop: panel shown');
    assert.ok(m.trayCardsShown, 'desktop: unit cards still shown');
    for (const act of ['run', 'halt', 'meleemode', 'fire', 'skirmish', 'drill', 'stance'])
      assert.ok(m.btns.find(b => b.act === act)?.shown,
        `desktop: ${act} shown without More`);
    assert.ok(m.btns.some(b => b.cls.includes('sc-tile') && b.shown),
      'desktop: stat tiles shown');
  } finally { await app.close(); }
});
