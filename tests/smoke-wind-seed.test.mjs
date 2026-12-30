// BOE-142: smoke wind must come from the battle seed, not a per-session
// construction serial. densityAt() feeds musket accuracy, so two runs of
// the same seed in one session (after other battles) must see the same
// wind and the same smoke density, or same-seed rematches diverge.
import { test } from 'node:test';
import assert from 'node:assert/strict';

// SmokeBank builds a canvas texture in its constructor; stub just enough
// DOM for node. The texture pixels are not under test.
globalThis.document = {
  createElement: () => ({
    width: 0, height: 0,
    getContext: () => ({
      createRadialGradient: () => ({ addColorStop() {} }),
      beginPath() {}, arc() {}, fill() {},
    }),
  }),
};
const { SmokeBank, smokeWindForSeed } = await import('../src/art/smoke.ts');
const THREE = await import('three');

test('same seed gives the same wind after other battles in the session', () => {
  const first = new SmokeBank(200, 4242);
  for (const seed of [1, 2, 3, 99, 123456]) new SmokeBank(200, seed);
  const rematch = new SmokeBank(200, 4242);
  assert.equal(rematch.wind.x, first.wind.x);
  assert.equal(rematch.wind.z, first.wind.z);
  assert.deepEqual(smokeWindForSeed(4242), { x: first.wind.x, z: first.wind.z });
});

test('same seed gives the same smoke density (the accuracy input)', () => {
  const run = () => {
    const bank = new SmokeBank(400, 777);
    const muzzle = new THREE.Vector3(0, 2, 0);
    const dir = new THREE.Vector3(1, 0.04, 0);
    for (let i = 0; i < 20; i++) bank.musketShot(10, muzzle, dir);
    return bank.densityAt(new THREE.Vector3(15, 2, 3), 14);
  };
  const a = run();
  for (const seed of [5, 6, 7]) new SmokeBank(50, seed); // other battles between
  const b = run();
  assert.ok(a > 0, 'density probe should see smoke');
  assert.equal(b, a);
});

test('wind still varies by seed and stays in the tuned band', () => {
  const winds = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    const w = smokeWindForSeed(seed);
    const spd = Math.hypot(w.x, w.z);
    assert.ok(spd >= 0.55 && spd <= 0.85, `seed ${seed} speed ${spd}`);
    winds.add(`${w.x.toFixed(4)},${w.z.toFixed(4)}`);
  }
  assert.ok(winds.size >= 35, `only ${winds.size} distinct winds in 40 seeds`);
});
