// Drawn smoke and fire (src/art/powder-fx.ts) must stay a picture only:
// it may never change the smoke density that musket accuracy reads.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SmokeBank } from '../src/art/smoke.ts';
import { POWDER_CAPS } from '../src/art/powder-fx.ts';

const DIR = new THREE.Vector3(0, .04, -1);
const man = i => new THREE.Vector3(i * .8, 1.5, 0);

function fight(quality, shots = 60) {
  const bank = new SmokeBank(2400, 777);
  bank.fx.quality = quality;
  for (let i = 0; i < shots; i++) bank.musketShot(10 + i * .01, man(i % 40), DIR);
  bank.rifleShot1877(10.5, man(3), DIR);
  bank.cannonShot(11, man(20), DIR);
  return bank;
}
const DENSITY_AT = [[4, 2, -3, 11], [12, 2, -4, 13], [20, 2, -8, 12], [16, 3, -6, 18]];
const densities = bank => DENSITY_AT.map(([x, y, z, t]) => +bank.densityAt(new THREE.Vector3(x, y, z), t).toFixed(9));
const picture = bank => Object.values(bank.fx.mesh.geometry.attributes)
  .filter(a => a.isInstancedBufferAttribute).map(a => [...a.array.slice(0, bank.fx.drawn * 4)]);

test('smoke density is the same as before the drawing was split off', () => {
  // recorded from the old smoke.ts at staging 3df6aa5
  assert.deepEqual(densities(fight('high')), [3.214897812, 10.928067417, 0.639470803, 2.198743729]);
});

test('graphics quality and drawing never change the density', () => {
  const high = fight('high'), low = fight('low');
  for (let t = 10; t < 13; t += .1) high.update(t);
  assert.deepEqual(densities(high), densities(low));
});

test('the same shots draw the same picture', () => {
  const a = fight('high'), b = fight('high');
  a.update(12); b.update(12);
  assert.ok(a.fx.drawn > 100);
  assert.deepEqual(picture(a), picture(b));
});

test('low quality draws less smoke', () => {
  const high = fight('high'), low = fight('low');
  high.update(12); low.update(12);
  assert.ok(low.fx.drawn < high.fx.drawn * .75, `${low.fx.drawn} of ${high.fx.drawn}`);
});

test('smoke clears once the firing stops', () => {
  const bank = fight('high');
  bank.update(30);
  assert.equal(bank.fx.drawn, 0);
});

test('a huge battle stays inside the smoke limit', () => {
  const bank = new SmokeBank(2400, 1);
  for (let i = 0; i < 6000; i++) bank.musketShot(i * .002, man(i % 200), DIR);
  bank.update(12);
  assert.ok(bank.fx.drawn > 1000);
  assert.ok(bank.fx.drawn <= POWDER_CAPS.smoke + POWDER_CAPS.brief);
});

test('puffs are drawn back to front', () => {
  const bank = fight('high');
  bank.update(12.5); // no camera yet: depth runs along +z; every flash is over
  const { iPos, iState } = bank.fx.mesh.geometry.attributes;
  let last = -Infinity;
  for (let i = 0; i < bank.fx.drawn; i++) {
    if (iState.getY(i) !== 0) continue;
    assert.ok(iPos.getZ(i) >= last - .05, `puff ${i} out of order`);
    last = Math.max(last, iPos.getZ(i));
  }
});
