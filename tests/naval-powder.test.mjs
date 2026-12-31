// Gunfire, explosions and wreckage at sea (src/naval/powder.ts, debris.ts):
// they clear up after themselves and stay inside their limits.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { POWDER_CAPS } from '../src/art/powder-fx.ts';
import { SeaPowder } from '../src/naval/powder.ts';

const STEP = 1 / 30;
const sea = (low = false) => new SeaPowder(new THREE.Scene(), low);
const run = (p, seconds) => { for (let i = 0; i < seconds / STEP; i++) p.update(STEP); };
const numbers = p => Object.values(p.fx.mesh.geometry.attributes)
  .filter(a => a.isInstancedBufferAttribute).flatMap(a => [...a.array.slice(0, p.fx.drawn * 4)]);

test('a broadside shows smoke, then clears', () => {
  const p = sea();
  for (let i = 0; i < 18; i++) p.gun(i * 2, 5, 0, 0, 1, 1);
  run(p, 1);
  assert.ok(p.fx.drawn > 50, `${p.fx.drawn} drawn`);
  run(p, 14);
  assert.equal(p.fx.drawn, 0);
});

test('an explosion throws wreckage that floats, then sinks', () => {
  const p = sea();
  p.explosion(0, 0, 0, 45, 10);
  run(p, .5);
  assert.ok(p.debris.live.some(o => o.y > 10), 'some of it flies up');
  assert.ok(numbers(p).every(Number.isFinite));
  run(p, 14);
  assert.ok(p.debris.live.length > 20);
  assert.ok(p.debris.live.every(o => o.afloat && Math.abs(o.y) < 1), 'all of it floats');
  run(p, 40);
  assert.equal(p.debris.live.length, 0);
  assert.equal(p.fx.drawn, 0);
});

test('a fleet all firing at once stays inside the limits', () => {
  const p = sea();
  for (let s = 0; s < 8; s++) {
    for (let i = 0; i < 300; i++) { p.gun(i, 5, 0, 0, 1, 1.2); p.hit(i, 5, 90, 0, -1, i % 2 === 0); p.splash(i, 80); }
    p.explosion(s * 40, 40, 1, 45, 10);
    run(p, .5);
  }
  assert.ok(p.fx.drawn <= POWDER_CAPS.smoke + POWDER_CAPS.brief + POWDER_CAPS.loose);
  assert.ok(p.debris.live.length <= 480);
  assert.ok(numbers(p).every(Number.isFinite));
});

test('phones draw less', () => {
  const [full, low] = [sea(), sea(true)].map(p => { p.explosion(0, 0, 0, 45, 10); run(p, 1); return p; });
  assert.ok(low.fx.drawn < full.fx.drawn * .75, `${low.fx.drawn} of ${full.fx.drawn}`);
  assert.ok(low.debris.live.length < full.debris.live.length);
});

test('a new battle starts with clear air', () => {
  const p = sea();
  p.explosion(0, 0, 0, 45, 10);
  run(p, 1);
  p.clear();
  p.update(0);
  assert.equal(p.fx.drawn, 0);
  assert.equal(p.debris.mesh.count, 0);
});
