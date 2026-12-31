// Split from target-ammo-general.test.mjs (#43 step 4): general radius rally/death.
// Tests moved without changing them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generalDeathShock, generalRadius, rallyReady, GENERAL_RADIUS_M } from '../src/command.ts';
import { mulberry32 } from '../src/ballistics.ts';

test('general: one radius, rally sooner under his eye, death shock by distance', () => {
  assert.equal(GENERAL_RADIUS_M, 78);
  assert.equal(generalRadius(1), 78);
  assert.equal(generalRadius(1.25), 97.5, 'faction aura trait scales it');
  assert.equal(generalRadius(1, true), 39, 'routing general: halved');
  assert.equal(generalDeathShock(30), -16, 'saw him fall');
  assert.equal(generalDeathShock(120), -10);
  assert.equal(generalDeathShock(260), -6, 'far wing hears the rumour');
  const near = rallyReady({ routSeconds: 26, morale: 36, generalNear: true,
    enemyNear: true, shattered: false, alive: 30 });
  assert.equal(near.ready, true, 'rallies at 24s/morale 34 under his eye, enemy or not');
  const alone = rallyReady({ routSeconds: 26, morale: 36, generalNear: false,
    enemyNear: false, shattered: false, alive: 30 });
  assert.equal(alone.ready, false, 'alone needs 42s and morale 42');
  assert.equal(alone.waitSeconds, 16);
  assert.equal(rallyReady({ routSeconds: 90, morale: 80, generalNear: true,
    enemyNear: false, shattered: true, alive: 30 }).ready, false,
    'shattered never rallies');
  assert.equal(rallyReady({ routSeconds: 90, morale: 80, generalNear: false,
    enemyNear: true, shattered: false, alive: 30 }).ready, false,
    'pursuit keeps routers running');
});

test('general seeded sweep: near-general rally dominates alone', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const rng = mulberry32(seed * 31);
    const base = {
      routSeconds: rng() * 80, morale: rng() * 90,
      enemyNear: rng() < 0.5, shattered: rng() < 0.2,
      alive: 3 + Math.floor(rng() * 60),
    };
    const near = rallyReady({ ...base, generalNear: true });
    const alone = rallyReady({ ...base, generalNear: false });
    if (alone.ready) assert.ok(near.ready, `seed ${seed}: eye never hurts`);
    assert.ok(near.neededSeconds < alone.neededSeconds);
    assert.ok(generalDeathShock(rng() * 300) <= -6);
  }
});
