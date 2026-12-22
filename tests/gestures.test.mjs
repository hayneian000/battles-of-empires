// Gesture classifier tests: thresholds a real finger produces.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyRelease, panDelta, rightDragMode, tiltDelta, worldPerPixel,
  twistDelta, pinchRatio, wheelZoomFactor, TAP_MAX_MS, TAP_MAX_DIST,
  TILT_START_DIST, TILT_PITCH_PER_PX, TILT_YAW_PER_PX,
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

test('right-drag mode: formation only with selection and no Alt', () => {
  assert.equal(rightDragMode(true, false), 'formation');
  assert.equal(rightDragMode(true, true), 'tilt');   // Alt overrides selection
  assert.equal(rightDragMode(false, false), 'tilt'); // nothing to form
  assert.equal(rightDragMode(false, true), 'tilt');
});

test('tilt starts after threshold and returns accumulated delta (no lag-jump)', () => {
  const p = track();
  assert.equal(tiltDelta(p, 103, 105), null); // under TILT_START_DIST: still a click
  p.x = 103; p.y = 105;
  const first = tiltDelta(p, 100, 100 + TILT_START_DIST + 11); // 20px straight down
  assert.ok(Math.abs(first.dPitch - 20 * TILT_PITCH_PER_PX) < 1e-9);
  assert.equal(first.dYaw, 0);
  p.x = 100; p.y = 120;
  const next = tiltDelta(p, 150, 100); // 50px right, 20px up from last point
  assert.ok(Math.abs(next.dYaw - 50 * TILT_YAW_PER_PX) < 1e-9);
  assert.ok(Math.abs(next.dPitch - -20 * TILT_PITCH_PER_PX) < 1e-9);
});

test('tilt signs: drag down looks down, drag up toward horizon, drag right looks right', () => {
  const down = tiltDelta(track(), 100, 200);
  assert.ok(down.dPitch > 0 && down.dYaw === 0); // pitch up = more top-down
  const up = tiltDelta(track(), 100, 0);
  assert.ok(up.dPitch < 0); // pitch down = toward horizon
  const right = tiltDelta(track(), 200, 100);
  assert.ok(right.dYaw > 0 && right.dPitch === 0);
  const left = tiltDelta(track(), 0, 100);
  assert.ok(left.dYaw < 0);
});

test('tilt sensitivity: a 200px drag is a large but not full-range tilt', () => {
  // pitch range is 0.32..1.25 (applyCamera); 200px * 0.005 = 1.0 rad
  assert.ok(Math.abs(tiltDelta(track(), 100, 300).dPitch - 1.0) < 1e-9);
  assert.ok(Math.abs(tiltDelta(track(), 300, 100).dYaw - 1.2) < 1e-9);
});
