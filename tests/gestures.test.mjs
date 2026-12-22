// Gesture classifier tests: thresholds a real finger produces.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyRelease, panDelta, rightDragMode, tiltDelta, worldPerPixel,
  twistDelta, pinchRatio, wheelZoomFactor, fovForAspect, startCameraFrame,
  TAP_MAX_MS, TAP_MAX_DIST,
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

// QA-B defect 2: mobile start framing. Deployments mirror the real
// custom / siege / agincourt / posada spawns (src/data).
const pts = list => list.map(([x, z]) => ({ x, z, w: 100 }));
const CUSTOM_A = pts([[-78,92],[-26,92],[26,92],[78,92],[0,112],[-52,70],[52,70],
  [-118,98],[118,98],[0,62],[-34,108],[34,108],[0,126]]);
const CUSTOM_B = CUSTOM_A.map(p => ({ ...p, z: -p.z }));
const SIEGE_A = pts([[-58,52],[58,52],[-18,66],[18,66],[-38,84],[38,84],
  [-24,102],[24,102],[-104,72],[104,72],[0,118]]);
const SIEGE_B = pts([[-62,-70],[62,-70],[0,-76],[-34,-88],[34,-88],[0,-96],[72,-104],[0,-112]]);
const AGIN_A = pts([[-62,62],[-44,66],[44,66],[62,62],[-24,70],[0,70],[24,70],[0,77]]);
const AGIN_B = pts([[-86,-42],[86,-42],[0,-68],[-62,-104],[62,-104],[0,-104],[-40,-60],[40,-60],[0,-50]]);

// Independent pinhole projection (flat ground) to score a frame.
function screenFrac(frame, list, aspect, fov) {
  const cp = Math.cos(frame.pitch), sp = Math.sin(frame.pitch);
  const C = [frame.x - Math.sin(frame.yaw) * cp * frame.dist, sp * frame.dist,
             frame.z + Math.cos(frame.yaw) * cp * frame.dist];
  let f = [frame.x - C[0], 2 - C[1], frame.z - C[2]];
  const fl = Math.hypot(...f); f = f.map(v => v / fl);
  let r = [-f[2], 0, f[0]]; const rl = Math.hypot(r[0], r[2]); r = [r[0] / rl, 0, r[2] / rl];
  const u = [-r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1]];
  const tv = Math.tan(fov * Math.PI / 360), th = tv * aspect;
  const proj = list.map(p => {
    const v = [p.x - C[0], 2 - C[1], p.z - C[2]];
    const zc = v[0] * f[0] + v[1] * f[1] + v[2] * f[2];
    return { sx: ((v[0] * r[0] + v[2] * r[2]) / zc) / th * .5 + .5,
             sy: .5 - ((v[0] * u[0] + v[1] * u[1] + v[2] * u[2]) / zc) / tv * .5 };
  });
  return { proj, inFrac: proj.filter(p => p.sx >= 0 && p.sx <= 1 && p.sy >= 0 && p.sy <= 1).length / list.length };
}

test('fovForAspect: landscape/desktop keep 50, portrait widens capped', () => {
  assert.equal(fovForAspect(874 / 402), 50);
  assert.equal(fovForAspect(1728 / 1117), 50);
  assert.ok(fovForAspect(402 / 874) > 64 && fovForAspect(402 / 874) <= 68);
  assert.ok(fovForAspect(0.8) > 50 && fovForAspect(0.8) < fovForAspect(402 / 874));
  assert.equal(fovForAspect(NaN), 50);
});

test('startCameraFrame: player line framed + enemy ahead, both orientations', () => {
  for (const [name, mine, foe] of [['custom', CUSTOM_A, CUSTOM_B],
                                   ['siege', SIEGE_A, SIEGE_B],
                                   ['agincourt', AGIN_A, AGIN_B]]) {
    for (const [orient, aspect] of [['portrait', 402 / 874], ['landscape', 874 / 402]]) {
      const fov = fovForAspect(aspect);
      const frame = startCameraFrame(mine, foe, aspect, fov);
      assert.ok(frame, `${name} ${orient} frame`);
      const m = screenFrac(frame, mine, aspect, fov);
      const e = screenFrac(frame, foe, aspect, fov);
      assert.ok(m.inFrac >= 0.7, `${name} ${orient} friendly in frame ${m.inFrac}`);
      assert.ok(e.proj.some(p => p.sx >= 0 && p.sx <= 1 && p.sy >= 0 && p.sy <= 1),
        `${name} ${orient} enemy visible ahead`);
      // tappable: at least 3 friendly centres clear of HUD edges
      const tappable = m.proj.filter(p => p.sx >= 0.08 && p.sx <= 0.92 &&
        p.sy >= 0.18 && p.sy <= (orient === 'portrait' ? 0.82 : 0.72)).length;
      assert.ok(tappable >= 3, `${name} ${orient} tappable ${tappable}`);
      assert.ok(frame.dist >= 130 && frame.dist <= 340, `${name} ${orient} dist ${frame.dist}`);
      // looking toward the enemy (north, -z, for these deployments)
      assert.ok(Math.abs(frame.yaw) < 0.35, `${name} ${orient} yaw ${frame.yaw}`);
    }
  }
});

test('startCameraFrame: coincident centroids aim at objective (posada)', () => {
  const mine = pts([[-58,-70],[58,-28],[-58,22],[58,66],[-56,-16],[56,34],
    [-52,-132],[52,-132],[0,120],[-30,110],[30,110]]);
  const foe = pts([[0,-100],[0,-60],[0,-20],[0,20],[0,60],[0,95]]);
  const frame = startCameraFrame(mine, foe, 402 / 874, fovForAspect(402 / 874), { x: 0, z: 150 });
  assert.ok(frame);
  // look direction (sin yaw, -cos yaw) points north up the pass (+z)
  assert.ok(-Math.cos(frame.yaw) > 0.8, `yaw ${frame.yaw} looks north`);
  const m = screenFrac(frame, mine, 402 / 874, fovForAspect(402 / 874));
  assert.ok(m.inFrac >= 0.6, `posada friendly in frame ${m.inFrac}`);
});

test('startCameraFrame: empty side is null, reversed sides flip yaw', () => {
  assert.equal(startCameraFrame([], CUSTOM_B, 1, 50), null);
  assert.equal(startCameraFrame(CUSTOM_A, [], 1, 50), null);
  const frame = startCameraFrame(CUSTOM_B, CUSTOM_A, 874 / 402, 50);
  assert.ok(Math.abs(Math.abs(frame.yaw) - Math.PI) < 0.35, `yaw ${frame.yaw} looks south`);
});
