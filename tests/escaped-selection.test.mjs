// Issue #70 follow-up (PR #80 review): an escaped unit's men, horses,
// guns and flag leave the map, but its selection markers must leave
// too - yellow foot triangles, multi-select range rings, the
// general's rally ring, and the selection panel. Real game in
// headless Chrome, same escape setup as tests/escaped-gone.test.mjs.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';

let app;
before(async () => { app = await openApp(); });
after(async () => { await closeApp(app); });

/** Put a side-a unit at its own edge routing off the map. Page-side. */
const ESCAPE_SETUP = `(() => {
  const placeAtEdge = (u) => {
    Object.assign(u, { x: 0, z: 165, facing: Math.PI,
      state: 'routing', morale: 5, fireAtWill: false });
    u.men.forEach((m, i) => {
      if (m.alive) { m.x = (i % 10) * 1.7 - 8; m.z = 165 + Math.floor(i / 10) * 2; }
    });
  };
  const footMarkers = () => {
    const group = G.rangeRing?.parent?.children
      .find(c => c.name === 'orderOverlays');
    const im = group?.children.find(c => c.isInstancedMesh);
    return im ? { count: im.count, visible: im.visible } : null;
  };
  return { placeAtEdge, footMarkers };
})()`;

test('selected regiment that escapes drops its foot markers, range ring and selection', async () => {
  const r = await app.eval(async (setup) => {
    await window.__game.startScenario('custom', 'a', 5);
    const G = window.T.G;
    const { placeAtEdge, footMarkers } = eval(setup);
    G.units.forEach(x => { x.fireAtWill = false; x.morale = Math.max(x.morale, 90); });
    const missileFoot = G.units.filter(x => x.side === 'a' && x.def.missile &&
      !x.def.mounted && !x.def.artillery && !x.def.general);
    const [steady, escaper] = missileFoot;
    if (!steady || !escaper) return { missing: true };
    window.T.hud.selectUnits([steady, escaper]);
    placeAtEdge(escaper);
    window.__game.simulate(2);
    window.T.render.renderMen();
    const markers = footMarkers();
    const extraRingVisible = G.extraRings[0] ? G.extraRings[0].visible : null;
    const visited = window.T.render.visitSelectedFootMarkers(
      [escaper], 8192, () => {});
    window.T.hud.updateSelPanel();
    return {
      name: escaper.name, state: escaper.state,
      steadyAlive: steady.men.filter(m => m.alive).length,
      markers, extraRingVisible, visited,
      stillSelected: G.selected.includes(escaper),
      steadyStillSelected: G.selected.includes(steady),
    };
  }, ESCAPE_SETUP);
  assert.ok(!r.missing, 'expected two missile foot units in custom battle');
  assert.equal(r.state, 'escaped', `expected ${r.name} escaped, actual ${r.state}`);
  assert.ok(r.markers, 'expected foot marker mesh in order overlays');
  assert.equal(r.markers.count, r.steadyAlive,
    `expected markers only under the steady unit (${r.steadyAlive}), actual ${r.markers.count}`);
  assert.equal(r.visited, 0,
    `expected no foot markers visited for escaped unit, actual ${r.visited}`);
  assert.equal(r.extraRingVisible, false,
    'expected multi-select range ring hidden for escaped unit, actual visible');
  assert.equal(r.stillSelected, false,
    'expected escaped unit dropped from selection, actual still selected');
  assert.equal(r.steadyStillSelected, true,
    'expected steady unit to stay selected, actual dropped');
});

test("escaped general's rally ring is not drawn", async () => {
  const r = await app.eval(async (setup) => {
    await window.__game.startScenario('custom', 'a', 5);
    const G = window.T.G;
    const { placeAtEdge, footMarkers } = eval(setup);
    G.units.forEach(x => { x.fireAtWill = false; x.morale = Math.max(x.morale, 90); });
    const gen = G.units.find(x => x.side === 'a' && x.def.general);
    if (!gen) return { missing: true };
    // Ian Dec 31: the rally ring shows only when that general is
    // selected, so select him - his ring is the main range ring.
    // No other ring mesh may show for him before or after escape.
    const otherRingsVisible = () => (G.rangeRing?.parent?.children ?? [])
      .filter(c => c.isMesh && c !== G.rangeRing && c.name === 'rangeRing'
        && c.visible).length;
    window.T.hud.selectUnits([gen]);
    window.T.render.renderMen();
    const beforeVisible = G.rangeRing ? G.rangeRing.visible : null;
    const beforeOthers = otherRingsVisible();
    placeAtEdge(gen);
    window.__game.simulate(2);
    window.T.render.renderMen();
    return {
      name: gen.name, state: gen.state, beforeVisible, beforeOthers,
      afterVisible: G.rangeRing ? G.rangeRing.visible : null,
      afterOthers: otherRingsVisible(),
    };
  }, ESCAPE_SETUP);
  assert.ok(!r.missing, 'expected a side-a general in custom battle');
  assert.equal(r.beforeVisible, true,
    'expected selected general rally ring drawn before escape (sanity), actual hidden');
  assert.equal(r.beforeOthers, 0,
    'expected no second rally ring before escape, actual one drawn');
  assert.equal(r.state, 'escaped', `expected ${r.name} escaped, actual ${r.state}`);
  assert.equal(r.afterVisible, false,
    "expected escaped general's rally ring hidden, actual visible");
  assert.equal(r.afterOthers, 0,
    'expected no rally ring left after escape, actual one drawn');
});

test('selected general that escapes closes the selection panel', async () => {
  const r = await app.eval(async (setup) => {
    await window.__game.startScenario('custom', 'a', 5);
    const G = window.T.G;
    const { placeAtEdge, footMarkers } = eval(setup);
    G.units.forEach(x => { x.fireAtWill = false; x.morale = Math.max(x.morale, 90); });
    const gen = G.units.find(x => x.side === 'a' && x.def.general);
    if (!gen) return { missing: true };
    window.T.hud.selectUnits([gen]);
    placeAtEdge(gen);
    window.__game.simulate(2);
    window.T.render.renderMen();
    const rangeRingVisible = G.rangeRing ? G.rangeRing.visible : null;
    window.T.hud.updateSelPanel();
    const panel = document.getElementById('selPanel');
    return {
      name: gen.name, state: gen.state, rangeRingVisible,
      stillSelected: G.selected.includes(gen),
      panelHidden: panel ? panel.classList.contains('hidden') : null,
    };
  }, ESCAPE_SETUP);
  assert.ok(!r.missing, 'expected a side-a general in custom battle');
  assert.equal(r.state, 'escaped', `expected ${r.name} escaped, actual ${r.state}`);
  assert.equal(r.rangeRingVisible, false,
    "expected selected escaped general's range ring hidden, actual visible");
  assert.equal(r.stillSelected, false,
    'expected escaped general dropped from selection, actual still selected');
  assert.equal(r.panelHidden, true,
    'expected selection panel closed after general escapes, actual open');
});
