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

test('hastings: Senlac crest reads as a hill above the marsh foot', () => {
  const crest = h('hastings', 0, -72);
  const crestW = h('hastings', -94, -72);
  const crestE = h('hastings', 94, -72);
  const harold = h('hastings', 0, -86);
  const foot = h('hastings', 0, 20);
  const valley = h('hastings', 0, 38);
  const william = h('hastings', 0, 108);
  const telham = h('hastings', 150, 108);
  console.log(
    `[heightmap hastings] crest(0,-72)=${crest.toFixed(2)}m ` +
    `crestW(-94,-72)=${crestW.toFixed(2)}m crestE(94,-72)=${crestE.toFixed(2)}m ` +
    `harold(0,-86)=${harold.toFixed(2)}m foot(0,20)=${foot.toFixed(2)}m ` +
    `valley(0,38)=${valley.toFixed(2)}m william(0,108)=${william.toFixed(2)}m ` +
    `telhamFarms(150,108)=${telham.toFixed(2)}m`,
  );
  // Readable relief, not the old ~5m uniform ramp (audit scale ~11m).
  assert.ok(crest - foot >= 8,
    `crest ${crest}m should stand >=8m above slope foot ${foot}m`);
  assert.ok(foot < 1.5, `marsh/stream foot ${foot}m should be valley-low`);
  // West (Breton-facing) wing lower and gentler than east, per audit.
  assert.ok(crestE - crestW >= 1,
    `east crest ${crestE}m should stand above west crest ${crestW}m`);
  const dropW = crestW - h('hastings', -94, 20);
  const dropE = crestE - h('hastings', 94, 20);
  assert.ok(dropW < dropE,
    `west drop ${dropW}m should be gentler than east drop ${dropE}m`);
  // Slope break below the crest: mid-slope gradient beats both the
  // crest plateau gradient and the concave foot gradient.
  const grad = (z1, z2) => (h('hastings', 0, z1) - h('hastings', 0, z2)) / (z2 - z1);
  assert.ok(grad(-40, -16) > grad(-84, -60) * 2,
    `mid-slope gradient ${grad(-40, -16)} should dwarf crest gradient ${grad(-84, -60)}`);
  assert.ok(grad(-40, -16) > grad(8, 32) * 2,
    `mid-slope gradient ${grad(-40, -16)} should dwarf foot gradient ${grad(8, 32)}`);
  // Harold on the crest, not in a dip behind it.
  assert.ok(harold >= crest - 0.5,
    `Harold ${harold}m should not sit below the crest ${crest}m`);
  // Telham Hill opposite, south-east: a real opposing rise, still
  // below Senlac (was -4.0m, the lowest ground on the field).
  assert.ok(telham > valley + 4,
    `Telham farms ${telham}m should rise above valley ${valley}m`);
  assert.ok(william > valley + 2,
    `William ${william}m should stand on the Telham rise above valley ${valley}m`);
  assert.ok(crest > telham + 3,
    `Senlac crest ${crest}m should remain the high ground over Telham ${telham}m`);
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
