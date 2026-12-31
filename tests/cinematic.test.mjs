// Cinematic intro data + pure engine helpers. Agincourt geography/
// deployment gate tests removed under #45 PR2 (historical layout not
// protected); intro engine checks kept.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AGINCOURT_INTRO, HASTINGS_INTRO, INTRO_BY_SCENARIO, introForScenario } from './data-helper.mjs';
import { sampleCam, shotAt, introDuration, validateIntro }
  from '../src/cinematic.ts';

test('both intros validate; Agincourt respects the 30-45s spec length', () => {
  assert.deepEqual(validateIntro(AGINCOURT_INTRO), []);
  assert.deepEqual(validateIntro(HASTINGS_INTRO), []);
  const total = introDuration(AGINCOURT_INTRO);
  console.log(`[cinematic] agincourt ${total}s, hastings ${introDuration(HASTINGS_INTRO)}s`);
  assert.ok(total >= 30 && total <= 45, `agincourt intro ${total}s`);
  assert.equal(introForScenario({ id: 'agincourt' }), AGINCOURT_INTRO);
  assert.equal(introForScenario({ id: 'vaslui' }), null);
  assert.ok(INTRO_BY_SCENARIO.hastings, 'second battle is data-only');
});

test('camera spline hits its keys and takes the short yaw arc', () => {
  const keys = [
    { x: 0, z: 0, yaw: 3.0, dist: 50, pitch: .4 },
    { x: 10, z: -10, yaw: -3.0, dist: 80, pitch: .6 },
    { x: 20, z: -20, yaw: -2.8, dist: 120, pitch: .8 },
  ];
  const start = sampleCam(keys, 0), end = sampleCam(keys, 1), mid = sampleCam(keys, .5);
  assert.ok(Math.abs(start.x) < 2 && Math.abs(start.dist - 50) < 3, 'starts at first key');
  assert.ok(Math.abs(end.x - 20) < 2 && Math.abs(end.dist - 120) < 3, 'ends at last key');
  // yaw wraps through pi, never swings the long way through 0
  for (let t = 0; t <= 1; t += .05)
    assert.ok(Math.abs(sampleCam(keys, t).yaw) > 2.4, `yaw short arc at t=${t}`);
  assert.ok(mid.dist > start.dist && mid.dist < end.dist, 'monotonic-ish dolly');
});

test('shotAt walks the timeline; side-b variant data exists', () => {
  assert.equal(shotAt(AGINCOURT_INTRO, 0).shot.id, 'title');
  assert.equal(shotAt(AGINCOURT_INTRO, introDuration(AGINCOURT_INTRO) - .1).shot.id, 'mud');
  assert.deepEqual(AGINCOURT_INTRO.swapForSideB, ['english', 'french']);
  const last = AGINCOURT_INTRO.shots[AGINCOURT_INTRO.shots.length - 1];
  assert.ok(last.subtitleB?.includes('nightfall'), 'French final caption');
  assert.ok(last.endAtPlayerCam, 'ends at player camera');
  assert.ok(AGINCOURT_INTRO.shots.some(s => s.volley), 'volley silhouette shot');
  assert.ok(AGINCOURT_INTRO.shots.some(s => s.titleCard), 'title card shot');
  assert.ok(AGINCOURT_INTRO.shots.filter(s => s.bannerSide).length >= 2, 'banner close-ups both sides');
});
