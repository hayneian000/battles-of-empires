// Pure gesture classification for touch/mouse input. Kept dependency-free so
// tests/gestures.test.mjs can pin the thresholds a real finger produces:
// jitter of a few px, taps of 60-400ms, drags that ease in and out.

export const TAP_MAX_MS = 700;      // longer than this is a press, not a tap
export const TAP_MAX_DIST = 11;     // px of finger wander still counted a tap
export const PAN_START_DIST = 9;    // px before a drag becomes a pan
export const PINCH_ROTATE_DEADBAND = 0.045; // rad of twist before yaw follows

export interface PointerTrack {
  startX: number; startY: number; startT: number;
  x: number; y: number;
  maxDist: number;      // furthest the finger wandered from its start
  tainted: boolean;     // was part of a multi-touch gesture: never a tap
  panning: boolean;     // crossed the pan threshold
}

/** Classify a finished single-pointer gesture. */
export function classifyRelease(p: PointerTrack, now: number): 'tap' | 'drag' | 'press' | 'tainted' {
  if (p.tainted) return 'tainted';
  if (p.maxDist > TAP_MAX_DIST) return 'drag';
  if (now - p.startT > TAP_MAX_MS) return 'press';
  return 'tap';
}

/**
 * Pan delta for a move event. Returns null until the finger crosses the pan
 * threshold; on the crossing event the full accumulated delta from the start
 * point is returned so the ground does not lag then jump.
 */
export function panDelta(p: PointerTrack, nx: number, ny: number): { dx: number; dy: number } | null {
  const dist = Math.hypot(nx - p.startX, ny - p.startY);
  if (!p.panning) {
    if (dist < PAN_START_DIST) return null;
    p.panning = true;
    return { dx: nx - p.startX, dy: ny - p.startY };
  }
  return { dx: nx - p.x, dy: ny - p.y };
}

/** World units per screen pixel at the camera target, for 1:1 finger pan. */
export function worldPerPixel(camDist: number, viewportH: number, fovDeg = 50): number {
  return (2 * camDist * Math.tan((fovDeg * Math.PI / 180) / 2)) / Math.max(1, viewportH);
}

/**
 * Twist handling: accumulate angle change; only start rotating the camera
 * once the twist is clearly deliberate, then follow damped. Returns the yaw
 * delta to apply this event (0 inside the deadband).
 */
export function twistDelta(accumulated: number, delta: number): { apply: number; accumulated: number } {
  const total = accumulated + delta;
  if (Math.abs(total) < PINCH_ROTATE_DEADBAND) return { apply: 0, accumulated: total };
  // past the deadband: apply this event's delta damped, keep the accumulator
  // pinned at the deadband edge so reversing twist responds immediately
  return { apply: delta * 0.75, accumulated: Math.sign(total) * PINCH_ROTATE_DEADBAND };
}

/** Clamp a pinch zoom ratio so one coalesced event cannot teleport the camera. */
export function pinchRatio(prevDist: number, dist: number): number {
  if (prevDist <= 0 || dist <= 0) return 1;
  return Math.max(0.82, Math.min(1.22, prevDist / dist));
}

/** Wheel zoom factor: trackpad pinch (ctrl+wheel, tiny deltas) stays gentle. */
export function wheelZoomFactor(deltaY: number, deltaMode: number, ctrlKey: boolean): number {
  const px = deltaMode === 1 ? deltaY * 33 : deltaMode === 2 ? deltaY * 400 : deltaY;
  const k = ctrlKey ? 0.01 : 0.0016; // ctrl+wheel is a pinch gesture: delta is already scaled
  return Math.exp(Math.max(-0.35, Math.min(0.35, px * k)));
}
