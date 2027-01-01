// The baked field sounds and how they reach the ear. What the numbers
// cannot say is whether they sound right: that stays with Ian's ears.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BAKES, SR, bakeAll } from '../src/sound-bake.ts';
import { hear } from '../src/audio.ts';

const bank = new Map();
for (const { name, take } of bakeAll()) bank.set(name, [...(bank.get(name) ?? []), take]);
const peak = d => d.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

test('every sound bakes: all takes, no silence, no clipping, no broken samples', () => {
  for (const b of BAKES) {
    const takes = bank.get(b.name);
    assert.equal(takes?.length, b.takes, b.name);
    for (const take of takes) {
      assert.ok(take.length === 1 || take.length === 2, `${b.name} channels`);
      assert.ok(take.every(c => c.every(Number.isFinite)), `${b.name} has a broken sample`);
      const p = Math.max(...take.map(peak));
      assert.ok(p > .2, `${b.name} is nearly silent (${p})`);
      if (b.name !== 'echo') assert.ok(p <= 1, `${b.name} clips (${p})`); // the echo is a filter, not played
    }
  }
});

test('the same sound bakes the same way every time', () => {
  const again = BAKES.find(b => b.name === 'cannon').make(0, []);
  assert.deepEqual(again[0], bank.get('cannon')[0][0]);
});

test('no sound stops with a click, and the wind loop has no seam', () => {
  for (const [name, takes] of bank) for (const take of takes) for (const c of take) {
    if (name === 'wind') {
      const biggest = c.reduce((m, v, i) => i ? Math.max(m, Math.abs(v - c[i - 1])) : 0, 0);
      assert.ok(Math.abs(c[0] - c[c.length - 1]) <= biggest * 2, 'wind jumps where it loops');
    } else assert.ok(Math.abs(c[c.length - 1]) < .02, `${name} ends at ${c[c.length - 1]}`);
  }
});

/** How far single notes stand above the rest between 800 and 8000 Hz, in dB. */
function ringing(x) {
  const N = 1024, hop = 2048, out = [];
  const lo = Math.ceil(800 * N / SR), hi = Math.floor(8000 * N / SR);
  let loudest = 0;
  for (let s = 0; s + N < x.length; s += hop) {
    const p = [];
    for (let k = lo; k < hi; k++) {
      let re = 0, im = 0;
      for (let i = 0; i < N; i++) { const v = x[s + i] * (.5 - .5 * Math.cos(2 * Math.PI * i / N)), a = 2 * Math.PI * k * i / N; re += v * Math.cos(a); im += v * Math.sin(a); }
      p.push(re * re + im * im);
    }
    const sum = p.reduce((a, b) => a + b, 0), mid = [...p].sort((a, b) => a - b)[p.length >> 1];
    loudest = Math.max(loudest, sum); out.push([sum, 10 * Math.log10(Math.max(...p) / (mid + 1e-9))]);
  }
  const heard = out.filter(o => o[0] > loudest * 1e-3).map(o => o[1]).sort((a, b) => a - b);
  return heard[heard.length >> 1];
}
test('steel, buckles and ramrods clatter, they do not chime (Ian, Dec 31)', () => {
  // the old pure-note steel measured about 30 dB on this kind of scale, noise about 10
  for (const name of ['melee', 'step', 'reload']) {
    const db = bank.get(name).slice(0, 3).map(t => ringing(t[0]));
    const mean = db.reduce((a, b) => a + b, 0) / db.length;
    assert.ok(mean < 22, `${name} rings: ${mean.toFixed(1)} dB`);
  }
  const chime = Float32Array.from({ length: SR }, (_, i) => Math.sin(2 * Math.PI * 2100 * i / SR) * Math.exp(-i / SR / .1) + (i * 7919 % 1000 / 1000 - .5) * .01);
  assert.ok(ringing(chime) > 22, 'the check itself must catch a chime');
});

test('sound comes from where it is on screen, whichever way the camera faces', () => {
  const ear = { x: 0, y: 60, z: 0, yaw: 0 };
  assert.ok(hear('cannon', 100, 0, ear).pan > .3);
  assert.ok(hear('cannon', -100, 0, ear).pan < -.3);
  assert.ok(hear('cannon', 100, 0, { ...ear, yaw: Math.PI }).pan < -.3, 'turned round, right becomes left');
  assert.ok(hear('cannon', 0, 100, { ...ear, yaw: Math.PI / 2 }).pan > .3, 'same right-hand side as the camera keys');
});

test('further away is quieter, duller, later and more echoing, and zoom counts', () => {
  const ear = { x: 0, y: 15, z: 0, yaw: 0 };
  for (const name of ['volley', 'cannon', 'melee', 'step']) {
    const near = hear(name, 0, -20, ear), far = hear(name, 0, -200, ear), high = hear(name, 0, -20, { ...ear, y: 200 });
    assert.ok(far.gain < near.gain * .5 && far.cutoff < near.cutoff && far.delay > near.delay && far.echo > near.echo, name);
    assert.ok(high.gain < near.gain * .5, `${name} ignores zoom`);
  }
  assert.ok(hear('cannon', 0, -343, { ...ear, y: 0 }).delay === 1, 'sound covers 343 metres a second');
});
