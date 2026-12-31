// How a man's body follows his place in the battle (art/soldier-motion.ts),
// and that the close-up body is the same man as the shared one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import * as M from '../src/art/soldier-motion.ts';
import { crowdRig } from '../src/art/crowd-rig.ts';
import { soldierGeometry } from '../src/art/art.ts';
import { KITS } from '../src/art/kits.ts';

const DT = 1 / 60;
const still = { x: 0, z: 0, face: 0, mounted: false, tight: false, free: true, routing: false };
/** March `men` straight ahead (north, -z) between two times; log each frame. */
function march(speed, { men = 40, secs = 8, from = 1, to = 5, over = {} } = {}) {
  const out = [];
  for (let i = 0; i < men; i++) {
    const inp = { ...still, ...over }, s = M.newMotion(inp, 500 + i), log = [];
    for (let t = DT; t < secs; t += DT) {
      if (t > from && t < to) inp.z -= speed * DT;
      M.stepMotion(s, inp, DT, t);
      log.push({ t, speed: Math.hypot(s.vx, s.vz), off: Math.hypot(s.x - inp.x, s.z - inp.z), stride: s.stride, z: s.z, legs: s.legs, swing: s.swing });
    }
    out.push(log);
  }
  return out;
}

test('the drawn man never strays past his limit, however hard he is thrown about', () => {
  for (const mounted of [false, true]) for (const tight of [false, true]) {
    const inp = { ...still, mounted, tight }, s = M.newMotion(inp, 7);
    for (let i = 1; i < 1200; i++) {
      const sp = mounted ? 11 : 4;
      inp.x += Math.sign(Math.sin(i / 23)) * sp * DT; inp.z += Math.sign(Math.cos(i / 31)) * sp * DT;
      M.stepMotion(s, inp, DT, i * DT);
      const off = Math.hypot(s.x - inp.x, s.z - inp.z);
      assert.ok(off <= M.strayCap(mounted, tight) + 1e-6, `${off.toFixed(3)} m off (mounted ${mounted}, tight ${tight})`);
    }
  }
});

test('a line steps off man by man, then all march and all halt', () => {
  const logs = march(1.6);
  const starts = logs.map(l => l.find(f => f.t > 1 && f.speed > .8).t).sort((a, b) => a - b);
  assert.ok(starts.at(-1) - starts[0] > .08, `all within ${(starts.at(-1) - starts[0]).toFixed(3)} s: one plank`);
  assert.ok(starts.at(-1) < 2, 'nobody is left behind');
  for (const l of logs) {
    assert.ok(l.find(f => f.t > 4).legs > .95, 'legs going on the march');
    assert.ok(l.at(-1).legs < .05 && l.at(-1).speed < .05, 'standing at the end');
  }
});

test('feet grip: ground covered per stride matches the length of the steps', () => {
  for (const speed of [1.2, 2, 3.2]) {
    const l = march(speed, { men: 1 })[0].filter(f => f.t > 2.5 && f.t < 4.5);
    let strides = 0;
    for (let i = 1; i < l.length; i++) strides += (l[i].stride - l[i - 1].stride + 1.5) % 1 - .5;
    const ratio = Math.abs(l.at(-1).z - l[0].z) / strides / M.footStride(l[0].swing);
    assert.ok(ratio > .9 && ratio < 1.1, `${speed} m/s slides: ${ratio.toFixed(2)}`);
  }
});

test('walking backwards runs the legs backwards', () => {
  const l = march(1.4, { men: 1, over: { face: Math.PI, free: false } })[0].filter(f => f.t > 3 && f.t < 3.3);
  assert.ok(((l.at(-1).stride - l[0].stride + 1.5) % 1) - .5 < 0);
});

test('a man sent far to the side faces his way, then dresses to the front', () => {
  const inp = { ...still }, s = M.newMotion(inp, 11);
  let t = 0, most = 0;
  for (; t < 4; t += DT) { inp.x += 1.8 * DT; M.stepMotion(s, inp, DT, t); most = Math.max(most, s.face); }
  assert.ok(most > 1.3, `turned only ${most.toFixed(2)} rad`);
  for (; t < 7; t += DT) M.stepMotion(s, inp, DT, t);
  assert.ok(Math.abs(s.face) < .05, 'back to the front');
});

test('a skipped or paused battle never streaks or moves him', () => {
  const inp = { ...still }, s = M.newMotion(inp, 3);
  M.stepMotion(s, inp, DT, 1);
  const was = { ...s }; M.stepMotion(s, inp, 0, 1); assert.deepEqual({ ...s }, was, 'paused');
  inp.x = 60; M.stepMotion(s, inp, 30, 31);
  assert.equal(s.x, 60); assert.equal(s.vx, 0);
});

test('pausing and resuming a marching regiment: nobody jumps, turns or stops walking', () => {
  // March east, across the facing, so each man has turned to walk his way
  // and a reset would visibly snap him back to the front.
  const men = [];
  for (let i = 0; i < 40; i++) {
    const inp = { ...still }, s = M.newMotion(inp, 700 + i);
    men.push({ inp, s });
  }
  let t = 0;
  for (; t < 4; t += DT) for (const { inp, s } of men) { inp.x += 1.6 * DT; M.stepMotion(s, inp, DT, t); }
  for (const { s } of men) assert.ok(s.legs > .9 && Math.hypot(s.vx, s.vz) > 1.2, 'marching before the pause');
  const before = men.map(({ s }) => ({ x: s.x, z: s.z, face: s.face, legs: s.legs, speed: Math.hypot(s.vx, s.vz) }));
  // Paused: no battle time passes, input unchanged.
  for (let i = 0; i < 30; i++) for (const { inp, s } of men) M.stepMotion(s, inp, 0, t);
  // Resume: the drawn clock steps part of a step back, so the first frame
  // has slightly negative dt and the input sits a little behind where it
  // was. That is interpolation rewinding, not men moved by hand.
  for (const { inp, s } of men) { inp.x -= 1.6 * .008; M.stepMotion(s, inp, -.008, t - .008); }
  men.forEach(({ s }, i) => {
    const b = before[i];
    assert.ok(Math.hypot(s.x - b.x, s.z - b.z) < .01, `man ${i} jumped on resume`);
    assert.ok(Math.abs(s.face - b.face) < .01, `man ${i} turned ${(Math.abs(s.face - b.face) * 180 / Math.PI).toFixed(0)} degrees on resume`);
    assert.ok(s.legs > .9 && Math.hypot(s.vx, s.vz) > 1.2, `man ${i} stopped walking on resume`);
  });
  // And they march on from there, frame by frame, without a lurch.
  for (let i = 0; i < 60; i++) for (const { inp, s } of men) {
    const was = { x: s.x, z: s.z };
    inp.x += 1.6 * DT; M.stepMotion(s, inp, DT, t + i * DT);
    assert.ok(Math.hypot(s.x - was.x, s.z - was.z) < .1, 'lurch after resume');
  }
  for (const { s } of men) assert.ok(s.legs > .9 && Math.hypot(s.vx, s.vz) > 1.2, 'still marching after resume');
});

test('a blow lands inside the strike clock window, and a dying man ends down', () => {
  let landed = 0;
  for (let p = 0; p < 1; p += .01) if (Math.abs(M.blowAt(p, 0) - .75) < .02) { landed++; assert.ok(p > .38 && p < .62, `lands at ${p}`); }
  assert.ok(landed > 5);
  assert.equal(M.fallAt(0), 0); assert.ok(Math.abs(M.fallAt(M.FALL_TIME) - 1) < 1e-9);
});

test('every kit: the close-up body standing is the same body as the far one', () => {
  const half = THREE.DataUtils.fromHalfFloat, v = new THREE.Vector3();
  for (const kit of KITS.filter(k => !k.mounted)) {
    const rig = crowdRig(kit, 'none'), a = rig.geometry, b = soldierGeometry(kit, 'stand').getAttribute('position');
    const p = a.getAttribute('position'), j = a.getAttribute('joint'), d = rig.texture.image.data, w = rig.texture.image.width;
    assert.equal(p.count, b.count, kit.id);
    const row = rig.clips.get('stand').row;
    for (let i = 0; i < p.count; i += 7) {
      v.fromBufferAttribute(p, i);
      const at = (row * w + Math.floor(j.getX(i) / 2) * 3) * 4;
      ['x', 'y', 'z'].forEach((k, r) => {
        const e = [0, 1, 2, 3].map(c => half(d[at + r * 4 + c]));
        const got = e[0] * v.x + e[1] * v.y + e[2] * v.z + e[3];
        assert.ok(Math.abs(got - b[`get${k.toUpperCase()}`](i)) < .01, `${kit.id} vertex ${i}.${k}`);
      });
    }
  }
});

test('every kit bakes its cavalry gaits or foot clips, in a texture phones accept', () => {
  for (const kit of KITS) {
    const rig = crowdRig(kit, kit.mounted ? 'none' : 'musket');
    for (const c of kit.mounted ? ['ride', 'charge', 'blow', 'walk', 'trot', 'gallop'] : ['idle0', 'march', 'run', 'legs0', 'melee', 'die', 'load', 'loadk', 'aim', 'fire'])
      assert.ok(rig.clips.has(c), `${kit.id} ${c}`);
    assert.ok(rig.texture.image.height <= 2048 && rig.texture.image.width <= 2048);
  }
});
