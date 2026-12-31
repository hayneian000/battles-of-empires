// Issue #27: c.1750 soldiers and uniforms. Pins the uniform table Ian
// decided (red = British, blue = French, French line in pale grey-white,
// red gunners in red with blue cuffs), that no man wears the other side's
// main colour, the living-men triangle budget for the custom battle, that
// hands still meet the musket in aim/fire with the slimmer shoulders, that
// historical kits keep their own uniforms, and the two flag changes
// (pre-1801 Union flag, French blue quarters with white cross).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { KIT_BY_ID, kitFromUnitDef } from '../src/art/kits.ts';
import { buildSoldier, soldierGeometry } from '../src/art/art.ts';
import { triCount } from '../src/art/geo.ts';
import { drawFlag } from '../src/flags.ts';
import { UNITS } from '../src/data/units/index.ts';

const RED = 0xb0241c, BLUE = 0x2450a4;
// defKey -> [coat, facings, hat] from the Issue #27 table.
const TABLE = {
  lineInfRed: [RED, 0xd9c48c, 'tricorn'],          // red, buff trim
  lineInfBlue: [0xcfcabb, BLUE, 'tricorn'],        // pale grey-white, blue trim
  grenadierRed: [RED, 0xd9c48c, 'mitre'],          // red, tall cloth cap
  grenadierBlue: [BLUE, 0xa8322a, 'furCap'],       // blue, red trim, fur cap
  lightInfRed: [RED, 0x4c6b3a, 'tricorn'],         // red, green trim
  lightInfBlue: [BLUE, 0xd0a93c, 'tricorn'],       // blue, yellow trim
  rifleLightRed: [0x46603a, 0xa32b22, 'tricorn'],  // green, clearer from far
  heavyCavRed: [0xa32b22, 0xd9c48c, 'tricorn'],
  heavyCavBlue: [BLUE, 0xa8322a, 'tricorn'],       // blue, red trim
  dragoonRed: [RED, 0xd9c48c, 'tricorn'],
  dragoonBlue: [BLUE, 0xe9e2cf, 'tricorn'],
  artilleryRed: [RED, 0x2f4a86, 'tricorn'],        // red coat, blue cuffs
  artilleryBlue: [BLUE, 0xa8322a, 'tricorn'],      // blue, red trim
  horseArtilleryBlue: [BLUE, 0xa8322a, 'tricorn'],
  generalRed: [RED, 0xd9c48c, 'tricorn'],
  generalBlue: [BLUE, 0xe9e2cf, 'tricorn'],
};

test('1750 uniforms match the decided table, one row per def', () => {
  for (const [defKey, [coat, facings, hat]] of Object.entries(TABLE)) {
    const kit = kitFromUnitDef(defKey, UNITS[defKey]);
    assert.equal(kit.era, '1750', `${defKey} on a 1750 row, got ${kit.id}`);
    assert.equal(kit.coat, coat, `${defKey} coat`);
    assert.equal(kit.facings, facings, `${defKey} facings`);
    assert.equal(kit.hat, hat, `${defKey} hat (no shako/crested helm c.1750)`);
    assert.equal(!!kit.mounted, !!UNITS[defKey].mounted, `${defKey} mounted agrees`);
  }
  // the old shared-kit bug: red and blue grenadiers/gunners differ
  assert.notEqual(kitFromUnitDef('grenadierRed', UNITS.grenadierRed).id,
    kitFromUnitDef('grenadierBlue', UNITS.grenadierBlue).id);
});

test('no 1750 man wears the other side main colour as his coat', () => {
  const isRed = c => ((c >> 16) & 255) > 120 && ((c >> 8) & 255) < 90 && (c & 255) < 90;
  const isBlue = c => (c & 255) > 110 && ((c >> 16) & 255) < 90;
  for (const defKey of Object.keys(TABLE)) {
    const kit = kitFromUnitDef(defKey, UNITS[defKey]);
    if (defKey.endsWith('Red')) assert.ok(!isBlue(kit.coat), `${defKey} blue coat`);
    if (defKey.endsWith('Blue')) assert.ok(!isRed(kit.coat), `${defKey} red coat`);
  }
});

test('custom battle living men total at most 1.5M triangles', () => {
  // customBattleScenario composition, both sides, 1,090 men.
  const plan = [['lineInfRed', 256], ['grenadierRed', 52], ['lightInfRed', 80],
    ['heavyCavRed', 36], ['dragoonRed', 38], ['rifleLightRed', 36],
    ['artilleryRed', 52], ['generalRed', 14], ['lineInfBlue', 256],
    ['grenadierBlue', 52], ['lightInfBlue', 80], ['heavyCavBlue', 36],
    ['dragoonBlue', 38], ['horseArtilleryBlue', 24], ['artilleryBlue', 26],
    ['generalBlue', 14]];
  let total = 0, men = 0;
  for (const [defKey, n] of plan) {
    const kit = kitFromUnitDef(defKey, UNITS[defKey]);
    total += triCount(soldierGeometry(kit, kit.mounted ? 'charge' : 'stand')) * n;
    men += n;
  }
  assert.equal(men, 1090);
  console.log(`[uniforms] living men ${total} triangles (was 2,734,856)`);
  assert.ok(total <= 1_500_000, `${total} > 1.5M budget`);
});

test('hands still meet the musket in aim and fire (slim shoulders)', () => {
  for (const id of ['lineRed', 'lineBlue', 'grenadierRed', 'grenadierBlue']) {
    const rig = buildSoldier(KIT_BY_ID[id], { reloadVariant: 'musket', seed: 3 });
    const weapon = rig.group.getObjectByName('weapon');
    for (const [pose, t] of [['aim', 0], ['fire', 0.1], ['reload', 0]]) {
      rig.setPose(pose, t);
      rig.group.updateMatrixWorld(true);
      const hand = rig.sockets.handR.getWorldPosition(new THREE.Vector3());
      const w = weapon.getWorldPosition(new THREE.Vector3());
      const axis = new THREE.Vector3(0, 1, 0)
        .applyQuaternion(weapon.getWorldQuaternion(new THREE.Quaternion()));
      const v = hand.clone().sub(w);
      const s = Math.max(-0.47, Math.min(1.12, v.dot(axis)));
      const d = hand.distanceTo(w.clone().addScaledVector(axis, s));
      assert.ok(d < 0.12, `${id} ${pose}: right hand ${d.toFixed(2)}m from musket axis`);
    }
    // marching/standing/melee: weapon rides the hand socket itself
    for (const pose of ['stand', 'march', 'melee']) {
      rig.setPose(pose, 0.3);
      assert.equal(weapon.parent, rig.sockets.handR, `${id} ${pose} weapon in hand`);
    }
  }
});

test('historical kits keep their own uniforms', () => {
  const want = {
    legionary: [0xa32c22, 'galea'], knight: [0xb8bcc2, 'greatHelm'],
    wallachian: [0x7a3b2e, 'kettle'], janissary: [0x2e4a6b, 'janissary'],
    vlad: [0x2b2b30, 'furCap'], romanian1877: [0x2e3d5c, 'kepi'],
    ottoman1877: [0x3a4250, 'fez'],
  };
  for (const [id, [coat, hat]] of Object.entries(want)) {
    assert.equal(KIT_BY_ID[id].coat, coat, `${id} coat unchanged`);
    assert.equal(KIT_BY_ID[id].hat, hat, `${id} hat unchanged`);
    assert.notEqual(KIT_BY_ID[id].era, '1750', `${id} not on 1750 proportions`);
  }
});

// Recording 2D context: enough of the canvas API for drawFlag.
function fakeCtx() {
  const ops = [];
  const g = { ops, fillStyle: '', strokeStyle: '', lineWidth: 1, font: '',
    textAlign: '', lineCap: '',
    fillRect: (x, y, w, h) => ops.push(['fillRect', g.fillStyle, x, y, w, h]),
    strokeRect: () => ops.push(['strokeRect', g.strokeStyle]),
    beginPath: () => {}, closePath: () => {}, moveTo: () => {}, lineTo: () => {},
    quadraticCurveTo: () => {}, ellipse: () => {}, arc: () => {},
    fill: () => ops.push(['fill', g.fillStyle]),
    stroke: () => ops.push(['stroke', g.strokeStyle, g.lineWidth]),
    fillText: () => {},
    createLinearGradient: () => ({ addColorStop: () => {} }) };
  return g;
}

test('British flag has no red diagonal (pre-1801), French is mostly blue', () => {
  const brit = fakeCtx(); drawFlag(brit, 'redcoats', 256, 160);
  const redStrokes = brit.ops.filter(o => o[0] === 'stroke' && o[1] === '#a52a22');
  assert.deepEqual(redStrokes, [], 'no red saltire stroke');
  assert.ok(brit.ops.some(o => o[0] === 'stroke' && o[1] === '#f2ead8'),
    'white saltire still drawn');
  assert.ok(brit.ops.some(o => o[0] === 'fillRect' && o[1] === '#a52a22'),
    'red cross still drawn');

  const fr = fakeCtx(); drawFlag(fr, 'bluecoats', 256, 160);
  const rects = fr.ops.filter(o => o[0] === 'fillRect');
  assert.equal(rects[0][1], '#23468f', 'blue field first');
  const white = rects.filter(o => o[1] === '#f2ead8');
  assert.equal(white.length, 2, 'white cross = two bars');
  for (const [, , , , w, h] of white)
    assert.ok(Math.min(w, h) <= 160 * 0.16, 'white cross stays narrow, not a routing flash');
  assert.ok(fr.ops.some(o => o[0] === 'fill' && o[1] === '#e3c26a'), 'gold lilies');
});
