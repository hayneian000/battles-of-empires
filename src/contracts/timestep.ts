// contracts/timestep.ts - fixed-timestep clock + render interpolation
// (T1). Integrator-owned contract: imports nothing.
//
// One tick length for every path that advances the battle: the live
// rAF loop (accumulator below), __game.simulate()/simulateSampled()/
// chargeLabStep() and every QA script driving them. Before this, live
// play split frameDt*speedMul into variable substeps capped at 1/30
// (1/60 at 60fps/1x, 0.025 at 60fps/3x) while simulate() stepped a
// fixed 1/20, so identical seed+orders diverged by frame rate, speed
// and fast-forward. Now the tick sequence is a function of sim time
// alone; wall-clock only decides how many whole ticks run per frame.

/** Sim seconds per tick, everywhere. */
export const FIXED_DT = 1 / 20;

/** Long-frame / hidden-tab cap, in real seconds before speedMul.
 *  Returning to a tab credits at most this much wall time (times
 *  speed), never the whole absence - the battle slows instead of
 *  fast-forwarding or spiralling. Same 0.1s cap the old loop had. */
export const MAX_FRAME_DT = 0.1;

/** Spiral guard: ticks per frame ceiling. Normal play peaks at
 *  MAX_FRAME_DT*4/FIXED_DT = 8 (observer 4x after a long frame); the
 *  ceiling only bites on an absurd debug setSpeed, where excess
 *  credited time is dropped rather than banked. */
export const MAX_STEPS_PER_FRAME = 20;

const EPS = 1e-9;

export class FixedStepAccumulator {
  private acc = 0;

  /** Fraction of a tick credited but not yet stepped, in [0, 1):
   *  the render interpolation factor between the previous tick's
   *  state and the current one. */
  get alpha(): number {
    return Math.min(1, Math.max(0, this.acc / FIXED_DT));
  }

  reset(): void { this.acc = 0; }

  /**
   * Credit one rendered frame and run whole ticks.
   * - paused: wall time is discarded, the sub-tick remainder is kept,
   *   so resume continues the same tick sequence with no burst.
   * - speedMul scales credited time only; the remainder is already in
   *   sim seconds, so switching speed mid-battle keeps the sequence.
   * - step() returns false to stop the batch (battle ended): the
   *   accumulator clears, so no post-winner ticks run at any fps -
   *   matching simulate(), which stops at the winner.
   * Returns ticks run.
   */
  advance(frameDt: number, speedMul: number, paused: boolean,
          step: () => boolean): number {
    if (paused) return 0;
    if (!Number.isFinite(frameDt) || frameDt <= 0) return 0;
    if (!Number.isFinite(speedMul) || speedMul <= 0) return 0;
    this.acc += Math.min(frameDt, MAX_FRAME_DT) * speedMul;
    let steps = 0;
    while (this.acc >= FIXED_DT - EPS && steps < MAX_STEPS_PER_FRAME) {
      this.acc -= FIXED_DT;
      steps++;
      if (!step()) { this.acc = 0; return steps; }
    }
    if (this.acc < 0) this.acc = 0; // epsilon overshoot
    if (this.acc >= FIXED_DT) this.acc %= FIXED_DT; // spiral guard drop
    return steps;
  }
}

// ---------------------------------------------------------- interpolation
// Previous-tick positions, snapshotted by the stepper before each
// tick (sim.ts stepFixed). Render reads prev->curr at alpha and
// writes only to THREE objects / scratch - never back into sim
// state, so interpolation cannot perturb the tick sequence.
interface PrevPos { x: number; y: number; z: number; facing: number;
  cx: number; cy: number; cz: number; cfacing: number; hasCurr: boolean }
const prevPos = new WeakMap<object, PrevPos>();
let interpAlpha = 1;

/** A man/unit moving further than this in one tick was teleported,
 *  respawned or recycled, not simulated: snap, never streak. Real
 *  per-tick motion is well under 1m (charge ~12m/s * 1/20 = 0.6m). */
const MAX_INTERP_JUMP = 4;

export function setInterpAlpha(a: number): void {
  interpAlpha = Number.isFinite(a) ? Math.min(1, Math.max(0, a)) : 1;
}
export function getInterpAlpha(): number { return interpAlpha; }

export function snapshotPrevPos(key: object, x: number, y: number,
                                z: number, facing = 0): void {
  const p = prevPos.get(key);
  if (p) { p.x = x; p.y = y; p.z = z; p.facing = facing; p.hasCurr = false; }
  else prevPos.set(key, { x, y, z, facing, cx: x, cy: y, cz: z,
    cfacing: facing, hasCurr: false });
}

/** Post-tick curr for keys whose only curr lives in a THREE object
 *  (banner/gun/physics mesh position): render overwrites that
 *  position with the interpolated value, so re-reading it as curr
 *  would drift on every re-render. Stored prev+curr makes
 *  interpolation repeatable. Sim-state keys (men, particles) pass
 *  their true curr to interpPos instead and need no curr snapshot. */
export function snapshotCurrPos(key: object, x: number, y: number,
                                z: number, facing = 0): void {
  const p = prevPos.get(key);
  if (p) { p.cx = x; p.cy = y; p.cz = z; p.cfacing = facing; p.hasCurr = true; }
  else prevPos.set(key, { x, y, z, facing, cx: x, cy: y, cz: z,
    cfacing: facing, hasCurr: true });
}

/** Prev snapshot for stored-curr keys: prev is last tick's true
 *  curr, not the THREE position render interpolated last frame. */
export function snapshotPrevStored(key: object, x: number, y: number,
                                   z: number, facing = 0): void {
  const p = prevPos.get(key);
  if (p?.hasCurr) {
    p.x = p.cx; p.y = p.cy; p.z = p.cz; p.facing = p.cfacing;
    p.hasCurr = false;
  } else snapshotPrevPos(key, x, y, z, facing);
}

export function interpStoredPos(key: object,
                                out: { x: number; y: number; z: number }):
    boolean {
  const p = prevPos.get(key);
  // alpha=1: leave the THREE object exactly as sim/deployment left
  // it - stored curr may be stale (deployment drag, cinematic).
  if (!p || !p.hasCurr || interpAlpha >= 1) return false;
  if (Math.abs(p.cx - p.x) > MAX_INTERP_JUMP ||
      Math.abs(p.cy - p.y) > MAX_INTERP_JUMP ||
      Math.abs(p.cz - p.z) > MAX_INTERP_JUMP) {
    out.x = p.cx; out.y = p.cy; out.z = p.cz;
    return true;
  }
  out.x = p.x + (p.cx - p.x) * interpAlpha;
  out.y = p.y + (p.cy - p.y) * interpAlpha;
  out.z = p.z + (p.cz - p.z) * interpAlpha;
  return true;
}

export function interpStoredFacingOf(key: object, fallback: number): number {
  const p = prevPos.get(key);
  if (!p || !p.hasCurr || interpAlpha >= 1) return fallback;
  let d = p.cfacing - p.facing;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return p.facing + d * interpAlpha;
}

export function interpPos(key: object, cx: number, cy: number, cz: number,
                          out: { x: number; y: number; z: number }):
    { x: number; y: number; z: number } {
  const p = interpAlpha < 1 ? prevPos.get(key) : undefined;
  if (!p || Math.abs(cx - p.x) > MAX_INTERP_JUMP ||
      Math.abs(cy - p.y) > MAX_INTERP_JUMP ||
      Math.abs(cz - p.z) > MAX_INTERP_JUMP) {
    out.x = cx; out.y = cy; out.z = cz;
    return out;
  }
  out.x = p.x + (cx - p.x) * interpAlpha;
  out.y = p.y + (cy - p.y) * interpAlpha;
  out.z = p.z + (cz - p.z) * interpAlpha;
  return out;
}

/** Shortest-arc facing interpolation; curr facing is never written. */
export function interpFacingOf(key: object, currFacing: number): number {
  const p = interpAlpha < 1 ? prevPos.get(key) : undefined;
  if (!p) return currFacing;
  let d = currFacing - p.facing;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return p.facing + d * interpAlpha;
}
