// Issue #70: a unit that flees off the edge must leave the map.
// Real game in headless Chrome: put a routing regiment just inside
// its own edge, let it escape, then check what is drawn and what
// still counts. Bodies of men who died earlier stay where they fell.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';

let app;
before(async () => { app = await openApp(); });
after(async () => { await closeApp(app); });

/** Escape one unit of the given kind/side; returns what is drawn. */
const escapeOne = (kind, side = 'a', aiVsAi = false) => app.eval(async (o) => {
  await window.__game.startScenario('custom', o.aiVsAi ? 'ai' : 'a', 5);
  const G = window.T.G;
  G.units.forEach(x => { x.fireAtWill = false; x.morale = Math.max(x.morale, 90); });
  const pick = {
    foot: x => !x.def.mounted && !x.def.artillery && !x.def.general,
    cavalry: x => x.def.mounted && !x.def.general,
    guns: x => x.def.artillery,
    general: x => x.def.general,
  }[o.kind];
  const u = G.units.find(x => x.side === o.side && pick(x));
  if (!u) return { missing: o.kind };
  // Three men died earlier, away from the edge: their bodies stay.
  const dead = u.men.slice(0, 3);
  dead.forEach((m, i) => { m.alive = false; m.deadT = 1; m.x = 40 + i * 2; m.z = 40; });
  const edgeZ = o.side === 'a' ? 165 : -165; // own edge
  Object.assign(u, { x: 0, z: edgeZ, facing: o.side === 'a' ? Math.PI : 0,
    state: 'routing', morale: 5, fireAtWill: false });
  u.men.forEach((m, i) => {
    if (m.alive) { m.x = (i % 10) * 1.7 - 8; m.z = edgeZ + (o.side === 'a' ? 1 : -1) * Math.floor(i / 10) * 2; }
  });
  const menBefore = u.men.filter(m => m.alive).length;
  const casBefore = u.casualties;
  window.__game.simulate(2);
  window.T.render.renderMen();
  const um = G.unitMeshes.get(u.id);
  const foe = G.units.find(x => x.side !== o.side && x.state !== 'destroyed');
  Object.assign(foe, { x: u.x + 10, z: u.z, state: 'steady' });
  return {
    name: u.name, state: u.state, menBefore, casBefore,
    men: u.men.filter(m => m.alive).length, casualties: u.casualties,
    aliveDrawn: um ? um.aliveIms.some(im => im.visible) : null,
    deadDrawn: um ? um.deadIm.visible : null,
    deadCount: um ? um.deadIm.count : null,
    bannerDrawn: u.banner ? u.banner.visible : false,
     gunsDrawn: u.guns.some(g => g.group.visible),
    baseRingDrawn: u.baseRing ? u.baseRing.visible : false,
    selectable: window.T.input.selectArmyUnits(G.units, o.side).includes(u),
    targeted: window.T.combat.nearestEnemy(foe, 500, false) === u,
  };
}, { kind, side, aiVsAi });

for (const kind of ['foot', 'cavalry', 'guns', 'general']) {
  test(`escaped ${kind} is gone from the map within 2 s, bodies stay`, async () => {
    const r = await escapeOne(kind);
    assert.ok(!r.missing, `expected a ${kind} unit in custom battle`);
    assert.equal(r.state, 'escaped', `expected ${r.name} escaped, actual ${r.state}`);
    assert.equal(r.aliveDrawn, false,
      `expected no living ${kind} drawn after escape, actual alive meshes visible`);
    assert.equal(r.bannerDrawn, false,
      `expected no flag drawn after escape, actual banner visible`);
    assert.equal(r.gunsDrawn, false,
      `expected no guns drawn after escape, actual gun group visible`);
    assert.equal(r.baseRingDrawn, false,
      'expected no base marker drawn after escape, actual ring visible');
    assert.equal(r.deadCount, 3,
      `expected 3 earlier bodies still packed for drawing, actual ${r.deadCount}`);
    assert.equal(r.deadDrawn, true,
      'expected earlier bodies still drawn where they fell, actual dead mesh hidden');
  });
}

test('escaped enemy regiment is gone too', async () => {
  const r = await escapeOne('foot', 'b');
  assert.equal(r.state, 'escaped', `expected enemy escaped, actual ${r.state}`);
  assert.equal(r.aliveDrawn, false,
    'expected no living enemy drawn after escape, actual alive meshes visible');
  assert.equal(r.bannerDrawn, false, 'expected enemy flag gone, actual visible');
});

test('escaped regiment is gone in AI against AI', async () => {
  const r = await escapeOne('cavalry', 'a', true);
  assert.equal(r.state, 'escaped', `expected escaped in AI vs AI, actual ${r.state}`);
  assert.equal(r.aliveDrawn, false,
    'expected no living men drawn in AI vs AI after escape, actual alive meshes visible');
});

test('escaped men count as escaped, not killed, and cannot be selected or targeted', async () => {
  const r = await escapeOne('cavalry');
  assert.equal(r.state, 'escaped', `expected escaped, actual ${r.state}`);
  assert.equal(r.men, r.menBefore,
    `expected escaped men still alive in the count (${r.menBefore}), actual ${r.men}`);
  assert.equal(r.casualties, r.casBefore,
    `expected casualties unchanged by escaping (${r.casBefore}), actual ${r.casualties}`);
  assert.equal(r.selectable, false, 'expected escaped unit not selectable, actual selectable');
  assert.equal(r.targeted, false, 'expected escaped unit not targeted, actual nearest enemy');
});
