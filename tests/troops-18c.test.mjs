// Sculpted 1700s troops: hands stay on the musket, muskets point where the
// man faces, and detail falls with distance without flickering.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { KIT_BY_ID, kitFromUnitDef } from '../src/art/kits.ts';
import { buildSoldier, soldierGeometry } from '../src/art/art.ts';
import { triCount } from '../src/art/geo.ts';
import { isLinear, lodFor, LOD_NEAR, LOD_FAR } from '../src/art/troops18c.ts';
import { UNITS } from '../src/data/units/index.ts';

const at = o => o.getWorldPosition(new THREE.Vector3());
function offStock(rig, hand) {
  const w = rig.group.getObjectByName('weapon'), o = at(w);
  const axis = new THREE.Vector3(0, 1, 0).applyQuaternion(w.getWorldQuaternion(new THREE.Quaternion()));
  const h = at(rig.sockets[hand]), s = Math.max(-.47, Math.min(.9, h.clone().sub(o).dot(axis)));
  return { d: h.distanceTo(o.addScaledVector(axis, s)), axis };
}
const pose = (p, t) => {
  const rig = buildSoldier(KIT_BY_ID.lineRed, { reloadVariant: 'musket', seed: 3 });
  rig.setPose(p, t); rig.group.updateMatrixWorld(true); return rig;
};

test('both hands hold the musket to aim, fire and fight', () => {
  for (const [p, t] of [['aim', 0], ['fire', .05], ['idle', .4], ['point', 0], ['melee', 0], ['melee', .22], ['melee', .67], ['thrust', .26]])
    for (const hand of ['handL', 'handR']) {
      const { d } = offStock(pose(p, t), hand);
      assert.ok(d < .05, `${p} ${t} ${hand} is ${d.toFixed(2)} m off the musket`);
    }
});

test('the left hand carries a shouldered musket', () => {
  for (const [p, t] of [['stand', 0], ['stand', .5], ['march', 0], ['march', .3]])
    assert.ok(offStock(pose(p, t), 'handL').d < .05, `${p} ${t}`);
});

test('an aimed musket points where the man faces, not off to one side', () => {
  const { axis } = offStock(pose('aim', 0), 'handR');
  assert.ok(axis.z < -.97 && Math.abs(axis.x) < .1, `points ${axis.x.toFixed(2)}, ${axis.z.toFixed(2)}`);
});

test('detail falls with distance, and does not flicker on the line', () => {
  const kit = kitFromUnitDef('lineInfRed', UNITS.lineInfRed);
  const [near, mid, far] = [0, 1, 2].map(lod => triCount(soldierGeometry(kit, 'stand', 0, { lod })));
  assert.ok(near > mid && mid > far && far < near * .45, `${near} ${mid} ${far}`);
  assert.equal(lodFor(0, 20), 0); assert.equal(lodFor(0, 70), 1); assert.equal(lodFor(1, 200), 2);
  for (const edge of [LOD_NEAR, LOD_FAR]) for (const from of [0, 1, 2]) {
    const a = lodFor(from, edge - 1), b = lodFor(a, edge + 1), c = lodFor(b, edge - 1);
    assert.equal(b, a, `steady going out at ${edge}`); assert.equal(c, a, `steady coming back at ${edge}`);
  }
});

test('every European army of the 1700s wears it; Native nations and older eras do not', () => {
  for (const id of ['lineInfRed', 'usContinental', 'gbLine', 'deJager', 'frLine'])
    assert.ok(isLinear(kitFromUnitDef(id, UNITS[id])), id);
  for (const id of ['snWarrior', 'ckWarrior', 'legionary'])
    assert.ok(!isLinear(kitFromUnitDef(id, UNITS[id])), id);
});
