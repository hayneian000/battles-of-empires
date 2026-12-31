// Native nations' fighters wear their own clothes, not a European uniform in
// brown, and no two neighbours look the same (Ian, 31 Dec 2026).
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { kitFromUnitDef, validateKit } from '../src/art/kits.ts';
import { buildSoldier, soldierGeometry } from '../src/art/art.ts';
import { triCount } from '../src/art/geo.ts';
import { LOOKS, lookOf } from '../src/art/woodland-dress.ts';
import { ARMIES } from '../src/data/armies/index.ts';
import { closeApp, openApp } from './app-harness.mjs';

after(closeApp);
const native = [...ARMIES.sixNations.units, ...ARMIES.cherokee.units];

test('all 13 Native units have their own dress: no uniform, belts or bayonet', () => {
  assert.equal(native.length, 13);
  for (const u of native) {
    const kit = kitFromUnitDef(u.key, u.def);
    assert.equal(kit.dress, u.key.startsWith('sn') ? 'sixNations' : 'cherokee', u.key);
    assert.deepEqual(validateKit(kit), [], u.key);
    assert.equal(kit.crossbelt, false, `${u.key}: no white cross belts`);
    const regiment = triCount(soldierGeometry(kit, 'stand')) * u.def.men;
    assert.ok(regiment <= 85000, `${u.key}: ${regiment} triangles, a line regiment is about 74,000`);
  }
  // The bayonet is the highest steel on a grounded musket.
  const top = kit => { const w = buildSoldier(kit).group.getObjectByName('weapon'); let y = 0;
    w.traverse(o => { if (o.geometry) { o.geometry.computeBoundingBox(); y = Math.max(y, o.geometry.boundingBox.max.y); } }); return y; };
  const foot = ARMIES.britain.units[0];
  assert.ok(top(kitFromUnitDef(foot.key, foot.def)) - top(kitFromUnitDef('snWarrior', native[0].def)) > .15);
  assert.equal(kitFromUnitDef(foot.key, foot.def).dress, undefined, 'other armies are untouched');
});

test('neighbours differ, and every outfit is used', () => {
  for (const id of [1, 2, 9]) {
    const looks = Array.from({ length: 48 }, (_, i) => lookOf(id, i));
    looks.forEach((l, i) => { if (i) assert.notEqual(l, looks[i - 1], `man ${i}`); });
    assert.equal(new Set(looks).size, LOOKS);
  }
});

test('a man keeps his outfit when he falls', async () => {
  const app = await openApp();
  const r = await app.eval(async () => {
    const { G, battle } = window.T;
    await window.__game.startBattle({ aiVsAi: true, seed: 5 });
    battle.startBattle({ ...G.scenario, features: [], zones: [], units: [
      { def: 'snWarrior', side: 'a', x: 0, z: 40, facing: 0, plan: 'hold' },
      { def: 'gbLine', side: 'b', x: 0, z: -40, facing: Math.PI, plan: 'hold' }] }, 'a', true, 5);
    const u = G.units.find(x => x.side === 'a'), um = G.unitMeshes.get(u.id);
    const look = i => um.aliveIms[um.aliveGroupOf[i]].instanceColor.getY(um.aliveIndexOf[i]);
    const before = [3, 10, 17].map(look);
    for (const i of [3, 10, 17]) { u.men[i].alive = false; u.men[i].deadT = 1; }
    window.__game.renderOnce();
    return { before, fallen: [0, 1, 2].map(i => um.deadIm.instanceColor.getY(i)), count: um.deadIm.count,
      own: um.deadIm.material === um.aliveIms[0].material };
  });
  assert.equal(r.count, 3);
  assert.deepEqual(r.fallen, r.before);
  assert.ok(r.own, 'the same outfit table draws him');
  assert.deepEqual(app.errors, []);
  await app.close();
});
