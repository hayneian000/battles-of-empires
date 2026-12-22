// Gesture classifier tests: thresholds a real finger produces.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyRelease, panDelta, worldPerPixel, twistDelta, pinchRatio,
  wheelZoomFactor, TAP_MAX_MS, TAP_MAX_DIST,
} from '../src/gestures.ts';

const track = (over = {}) => ({ startX: 100, startY: 100, startT: 0, x: 100, y: 100,
  maxDist: 0, tainted: false, panning: false, ...over });

test('tap: short and still, jitter tolerated', () => {
  assert.equal(classifyRelease(track({ maxDist: 3 }), 120), 'tap');
  assert.equal(classifyRelease(track({ maxDist: TAP_MAX_DIST }), TAP_MAX_MS), 'tap');
  assert.equal(classifyRelease(track({ maxDist: 8 }), 450), 'tap'); // slow thumb
});

test('drag and press are not taps', () => {
  assert.equal(classifyRelease(track({ maxDist: TAP_MAX_DIST + 1 }), 150), 'drag');
  assert.equal(classifyRelease(track({ maxDist: 2 }), TAP_MAX_MS + 1), 'press');
});

test('tainted pointer (was in a pinch) can never tap, however still', () => {
  assert.equal(classifyRelease(track({ tainted: true, maxDist: 0 }), 80), 'tainted');
  assert.equal(classifyRelease(track({ tainted: true, maxDist: 60 }), 900), 'tainted');
});

test('pan starts after threshold and returns accumulated delta (no lag-jump)', () => {
  const p = track();
  assert.equal(panDelta(p, 104, 102), null);
  p.x = 104; p.y = 102;
  const first = panDelta(p, 112, 100); // 12px from start
  assert.deepEqual(first, { dx: 12, dy: 0 });
  p.x = 112; p.y = 100;
  assert.deepEqual(panDelta(p, 122, 106), { dx: 10, dy: 6 });
});

test('worldPerPixel matches fov geometry', () => {
  // dist 225, 844px tall, fov 50: visible height 2*225*tan25 = 209.8 world
  assert.ok(Math.abs(worldPerPixel(225, 844) - 209.8 / 844) < 0.002);
  // landscape phone: same dist over 390px is coarser per pixel
  assert.ok(worldPerPixel(145, 390) > worldPerPixel(145, 844));
});

test('twist deadband: incidental rotation ignored, deliberate twist follows', () => {
  let acc = 0, applied = 0;
  for (let i = 0; i < 5; i++) { const r = twistDelta(acc, 0.006); acc = r.accumulated; applied += r.apply; }
  assert.equal(applied, 0); // 0.03 rad of finger wobble: no yaw
  const r = twistDelta(acc, 0.05);
  assert.ok(r.apply > 0 && r.apply < 0.05); // damped
});

test('pinch ratio clamped per event', () => {
  assert.equal(pinchRatio(100, 100), 1);
  assert.ok(pinchRatio(100, 1000) >= 0.82);
  assert.ok(pinchRatio(1000, 10) <= 1.22);
  assert.equal(pinchRatio(0, 50), 1);
});

test('wheel: mouse notch vs trackpad pinch', () => {
  const notch = wheelZoomFactor(120, 0, false);
  assert.ok(notch > 1.1 && notch < 1.35, `notch ${notch}`);
  const pinch = wheelZoomFactor(8, 0, true); // one ctrl+wheel pinch tick
  assert.ok(pinch > 1 && pinch < 1.12, `pinch tick ${pinch}`);
  assert.ok(wheelZoomFactor(-120, 0, false) < 1);
  assert.ok(wheelZoomFactor(3, 1, false) > 1.1); // line-mode delta
});
