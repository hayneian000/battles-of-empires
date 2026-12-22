// Pure gesture classification for touch/mouse input. Kept dependency-free so
// tests/gestures.test.mjs can pin the thresholds a real finger produces:
// jitter of a few px, taps of 60-400ms, drags that ease in and out.

export const TAP_MAX_MS = 700;      // longer than this is a press, not a tap
export const TAP_MAX_DIST = 11;     // px of finger wander still counted a tap
export const PAN_START_DIST = 9;    // px before a drag becomes a pan
export const PINCH_ROTATE_DEADBAND = 0.045; // rad of twist before yaw follows
export const TILT_START_DIST = 9;   // px before a right/middle drag tilts (same as pan)
export const TILT_PITCH_PER_PX = 0.005; // rad of pitch per px of vertical drag
export const TILT_YAW_PER_PX = 0.006;   // rad of yaw per px of horizontal drag

export interface PointerTrack {
  startX: number; startY: number; startT: number;
  x: number; y: number;
  maxDist: number;      // furthest the finger wandered from its start
  tainted: boolean;     // was part of a multi-touch gesture: never a tap
  panning: boolean;     // crossed the drag threshold (pan or tilt)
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

/**
 * What a right-button drag means, decided at press time so the gesture
 * cannot change meaning mid-drag: with a selection it sets formation
 * facing/width, unless Alt is held; with nothing selected there is no
 * formation to set, so it tilts/rotates the camera. A right-click that
 * never crosses TILT_START_DIST is an order in both modes.
 */
export function rightDragMode(hasSelection: boolean, alt: boolean): 'tilt' | 'formation' {
  return hasSelection && !alt ? 'formation' : 'tilt';
}

/**
 * Camera tilt/rotate delta for a move event, mirroring panDelta: null
 * until the drag crosses TILT_START_DIST, then the full accumulated delta
 * from the start point, then per-event deltas. Look-direction signs:
 * drag down looks down (pitch up, more top-down), drag up looks toward
 * the horizon (pitch down), drag right looks right (yaw up). Pitch is
 * clamped by applyCamera in scene.ts, not here.
 */
export function tiltDelta(p: PointerTrack, nx: number, ny: number): { dPitch: number; dYaw: number } | null {
  const dist = Math.hypot(nx - p.startX, ny - p.startY);
  if (!p.panning) {
    if (dist < TILT_START_DIST) return null;
    p.panning = true;
    return { dPitch: (ny - p.startY) * TILT_PITCH_PER_PX, dYaw: (nx - p.startX) * TILT_YAW_PER_PX };
  }
  return { dPitch: (ny - p.y) * TILT_PITCH_PER_PX, dYaw: (nx - p.x) * TILT_YAW_PER_PX };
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

/**
 * Vertical FOV for a viewport aspect. The fixed 50deg vertical FOV gives a
 * portrait phone (aspect ~0.46) only ~24deg horizontally, so a deployed
 * line wider than ~120m is clipped at both edges no matter the distance
 * (QA-B defect 2). Widen the vertical FOV as aspect narrows, capped at
 * 68deg so portrait distortion stays tolerable; landscape/desktop keep
 * the original 50deg framing exactly.
 */
export function fovForAspect(aspect: number): number {
  if (!isFinite(aspect) || aspect >= 1.15) return 50;
  return Math.max(50, Math.min(68, 50 * Math.pow(1.15 / Math.max(0.3, aspect), 0.62)));
}

export interface FramePoint { x: number; z: number; w?: number }
export interface StartFrame { x: number; z: number; yaw: number; dist: number; pitch: number }

/**
 * Default battle-start camera (QA-B defect 2): frame the player's line
 * with the enemy in the look direction, per battle deployment and
 * viewport orientation. Pure projection search over pitch / target
 * advance toward the enemy / distance, scoring weighted friendly units
 * inside a HUD-safe screen rect, enemy units visible ahead, and a
 * preference for closer, less top-down shots. Flat-ground pinhole model
 * matching scene.applyCamera (target + yaw/pitch/dist, lookAt target).
 *
 * `toward` is an optional fallback aim point (objective) for deployments
 * whose centroids nearly coincide (Posada ambush around the column).
 */
export function startCameraFrame(mine: FramePoint[], foe: FramePoint[],
                                 aspect: number, fovDeg: number,
                                 toward?: FramePoint): StartFrame | null {
  if (!mine.length || !foe.length) return null;
  const centroid = (pts: FramePoint[]) => {
    let sw = 0, sx = 0, sz = 0;
    for (const p of pts) { const w = Math.sqrt(Math.max(1, p.w ?? 1)); sw += w; sx += p.x * w; sz += p.z * w; }
    return { x: sx / sw, z: sz / sw };
  };
  const pc = centroid(mine), fc = centroid(foe);
  let dx = fc.x - pc.x, dz = fc.z - pc.z;
  let sep = Math.hypot(dx, dz);
  if (sep < 55 && toward) { dx = toward.x - pc.x; dz = toward.z - pc.z; sep = Math.hypot(dx, dz); }
  if (sep < 12) {
    // Centroids coincide (ambush around a column): look along the
    // combined deployment's long axis, toward the enemy centroid side.
    let sxx = 0, szz = 0, sxz = 0;
    for (const p of [...mine, ...foe]) { const ax = p.x - pc.x, az = p.z - pc.z;
      sxx += ax * ax; szz += az * az; sxz += ax * az; }
    const theta = 0.5 * Math.atan2(2 * sxz, sxx - szz);
    dx = Math.cos(theta); dz = Math.sin(theta);
    if (dx * (fc.x - pc.x) + dz * (fc.z - pc.z) < 0) { dx = -dx; dz = -dz; }
    sep = 90;
  }
  dx /= Math.hypot(dx, dz); dz /= Math.hypot(dx, dz);
  // applyCamera: look direction xz = (sin yaw, -cos yaw)
  const yaw = Math.atan2(dx, -dz);
  const portrait = aspect < 1;
  // HUD-safe rect in screen fractions: top cluster/stack and the bottom
  // card strip + selected panel own the rest.
  const safe = portrait
    ? { x0: 0.03, x1: 0.97, y0: 0.15, y1: 0.81 }
    : { x0: 0.05, x1: 0.95, y0: 0.13, y1: 0.73 };
  const tanV = Math.tan((fovDeg * Math.PI / 180) / 2), tanH = tanV * aspect;
  const project = (pts: FramePoint[], tx: number, tz: number, dist: number, pitch: number) => {
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const cx = tx - Math.sin(yaw) * cp * dist, cy = sp * dist, cz = tz + Math.cos(yaw) * cp * dist;
    let fx = tx - cx, fy = 2 - cy, fz = tz - cz;
    const fl = Math.hypot(fx, fy, fz); fx /= fl; fy /= fl; fz /= fl;
    let rx = -fz, rz = fx; const rl = Math.hypot(rx, rz) || 1; rx /= rl; rz /= rl;
    // camera up = right x forward (y component of the cross product set)
    const ux = -rz * fy, uy = rz * fx - rx * fz, uz = rx * fy;
    return pts.map(p => {
      const vx = p.x - cx, vy = 2 - cy, vz = p.z - cz;
      const zc = vx * fx + vy * fy + vz * fz;
      if (zc <= 1) return { sx: 9, sy: 9, w: Math.sqrt(Math.max(1, p.w ?? 1)) };
      return { sx: ((vx * rx + vz * rz) / zc) / tanH * 0.5 + 0.5,
               sy: 0.5 - ((vx * ux + vy * uy + vz * uz) / zc) / tanV * 0.5,
               w: Math.sqrt(Math.max(1, p.w ?? 1)) };
    });
  };
  const fracIn = (pts: { sx: number; sy: number; w: number }[],
                  x0: number, x1: number, y0: number, y1: number) => {
    let sw = 0, si = 0;
    for (const p of pts) { sw += p.w; if (p.sx >= x0 && p.sx <= x1 && p.sy >= y0 && p.sy <= y1) si += p.w; }
    return sw ? si / sw : 0;
  };
  let best: StartFrame | null = null, bestScore = -Infinity;
  for (const pitch of [0.8, 0.88, 0.96]) {
    for (const advFrac of [0.12, 0.22, 0.32, 0.42]) {
      const adv = Math.min(70, Math.max(10, sep * advFrac));
      const tx = pc.x + dx * adv, tz = pc.z + dz * adv;
      for (let dist = 130; dist <= 340; dist += 10) {
        const mp = project(mine, tx, tz, dist, pitch);
        const fp = project(foe, tx, tz, dist, pitch);
        const mineSafe = fracIn(mp, safe.x0, safe.x1, safe.y0, safe.y1);
        const mineIn = fracIn(mp, 0, 1, 0, 1);
        const foeIn = fp.filter(p => p.sx >= 0 && p.sx <= 1 && p.sy >= 0 && p.sy <= 1).length;
        let sw = 0, sy = 0;
        for (const p of mp) { if (p.sy < 2) { sw += p.w; sy += p.sy * p.w; } }
        const mineY = sw ? sy / sw : 1;
        const score = mineSafe * 110 + mineIn * 30 + Math.min(foeIn, 5) * 5
          - Math.abs(mineY - (portrait ? 0.6 : 0.56)) * 34
          - Math.max(0, dist - 170) * 0.055
          - Math.max(0, pitch - 0.88) * 26;
        if (score > bestScore) { bestScore = score; best = { x: tx, z: tz, yaw, dist, pitch }; }
      }
    }
  }
  return best;
}
