// Height-profile geography audit (Dec 21 2026): the pure profiles in
// src/heightmap.ts must keep the historically right side uphill -
// Agincourt/Plevna/Hastings were inverted by generic procedural hills,
// and Grunwald must stay near-flat (no fake 12m hill). groundH layers
// terrain-kind shaping on profileHeight; these pin the profile branch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HEIGHT_PROFILES, profileHeight } from '../src/heightmap.ts';

const h = (id, x, z) => profileHeight(x, z, HEIGHT_PROFILES[id]);

test('agincourt: English end above the mid-field dip, French end not higher', () => {
  const english = h('agincourt', 0, 72);
  const dip = h('agincourt', 0, 0);
  const french = h('agincourt', 0, -82);
  console.log(
    `[heightmap agincourt] english(0,72)=${english.toFixed(2)}m ` +
    `dip(0,0)=${dip.toFixed(2)}m french(0,-82)=${french.toFixed(2)}m`,
  );
  assert.ok(english > dip,
    `English end ${english}m should stand above mid-field dip ${dip}m`);
  assert.ok(french <= english,
    `French end ${french}m should not be higher than English end ${english}m`);
});

test('plevna: redoubt hill above the assault start', () => {
  const redoubt = h('plevna', 0, 86);
  const assault = h('plevna', 0, -60);
  console.log(
    `[heightmap plevna] redoubt(0,86)=${redoubt.toFixed(2)}m ` +
    `assault(0,-60)=${assault.toFixed(2)}m`,
  );
  assert.ok(redoubt > assault,
    `redoubt hill ${redoubt}m should stand above assault start ${assault}m`);
});

test('hastings: crest above the slope foot', () => {
  const crest = h('hastings', 0, -72);
  const foot = h('hastings', 0, 60);
  console.log(
    `[heightmap hastings] crest(0,-72)=${crest.toFixed(2)}m ` +
    `foot(0,60)=${foot.toFixed(2)}m`,
  );
  assert.ok(crest > foot,
    `crest ${crest}m should stand above slope foot ${foot}m`);
});

test('grunwald: near-flat, no fake hill', () => {
  let min = Infinity, max = -Infinity;
  for (let x = -220; x <= 220; x += 2) {
    for (let z = -160; z <= 160; z += 2) {
      const v = h('grunwald', x, z);
      min = Math.min(min, v); max = Math.max(max, v);
    }
  }
  console.log(
    `[heightmap grunwald] field range ${min.toFixed(2)}m .. ${max.toFixed(2)}m ` +
    `(relief ${(max - min).toFixed(2)}m)`,
  );
  assert.ok(max - min < 3,
    `Grunwald relief ${max - min}m should stay under 3m`);
});

test('all profiles finite over the battlefield grid', () => {
  for (const [id, profile] of Object.entries(HEIGHT_PROFILES)) {
    let samples = 0;
    for (let x = -220; x <= 220; x += 2) {
      for (let z = -160; z <= 160; z += 2) {
        const v = profileHeight(x, z, profile);
        assert.ok(Number.isFinite(v), `${id} non-finite at (${x},${z})`);
        samples++;
      }
    }
    console.log(`[heightmap ${id}] ${samples} samples, all finite`);
  }
});
