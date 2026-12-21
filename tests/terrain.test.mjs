// Terrain heightfield tests: finite everywhere, hill worth fighting for,
// variant features (ridge / valley) actually present.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { terrainHeight } from '../src/ballistics.ts';

const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;

test('terrainHeight is finite and sane over the whole battlefield, all variants', () => {
  for (const variant of [0, 1, 2]) {
    let min = Infinity, max = -Infinity, samples = 0;
    for (let x = -220; x <= 220; x += 2) {
      for (let z = -160; z <= 160; z += 2) {
        const h = terrainHeight(x, z, variant);
        assert.ok(Number.isFinite(h), `variant ${variant} non-finite at (${x},${z})`);
        min = Math.min(min, h); max = Math.max(max, h); samples++;
      }
    }
    console.log(
      `[terrain v${variant}] ${samples} samples, height range ${min.toFixed(1)}m .. ${max.toFixed(1)}m`,
    );
    // A battlefield, not the Alps or a sinkhole: relief a general can read.
    assert.ok(min > -15 && max < 25,
      `variant ${variant} relief ${min}..${max} outside sane bounds`);
    assert.ok(max - min > 5, `variant ${variant} should have real relief, got ${max - min}m`);
  }
});

test('the main hill stands above both deployment zones, all variants', () => {
  for (const variant of [0, 1, 2]) {
    const hill = [], deployment = [];
    for (let x = -220; x <= 220; x += 4) {
      for (let z = -160; z <= 160; z += 4) {
        const h = terrainHeight(x, z, variant);
        if (Math.hypot(x + 55, z + 28) <= 30) hill.push(h); // around (-55,-28)
        if (Math.abs(z) >= 120 && Math.abs(z) <= 150) deployment.push(h);
      }
    }
    const hillMean = mean(hill), depMean = mean(deployment);
    const peak = terrainHeight(-55, -28, variant);
    console.log(
      `[terrain v${variant}] hill mean=${hillMean.toFixed(1)}m, peak=${peak.toFixed(1)}m, ` +
      `deployment zones mean=${depMean.toFixed(1)}m`,
    );
    assert.ok(hillMean > depMean + 3,
      `variant ${variant}: hill ${hillMean}m should stand >3m over deployment ${depMean}m`);
    assert.ok(peak > depMean + 3,
      `variant ${variant}: hill peak ${peak}m should dominate deployment ${depMean}m`);
  }
});

test('variants differ as advertised: northern ridge (1), central valley (2)', () => {
  const ridgeNorth = terrainHeight(0, -120, 1);
  const rollingNorth = terrainHeight(0, -120, 0);
  const valleyCentre = terrainHeight(0, 0, 2);
  const rollingCentre = terrainHeight(0, 0, 0);
  console.log(
    `[terrain variants] north edge ridge=${ridgeNorth.toFixed(1)}m vs rolling=${rollingNorth.toFixed(1)}m; ` +
    `centre valley=${valleyCentre.toFixed(1)}m vs rolling=${rollingCentre.toFixed(1)}m`,
  );
  assert.ok(ridgeNorth > rollingNorth + 3,
    `ridge variant should raise the north (${ridgeNorth} vs ${rollingNorth})`);
  assert.ok(valleyCentre < rollingCentre - 2,
    `valley variant should cut the centre (${valleyCentre} vs ${rollingCentre})`);
});
