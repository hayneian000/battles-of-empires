// How one man's body follows the place the battle has put him: weight,
// steps, turning, leaning. Pictures only. The sim position is read, never
// written, and the drawn man never strays further than `cap` from it, so
// hits, reach and collisions are untouched. Pure math, no THREE.

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const wrap = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
const smooth = (a: number, b: number, v: number) => {
  const k = clamp((v - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
};
/** Fixed 0..1 numbers per man, so his habits never change. */
export const quirk = (seed: number, n: number): number => {
  const v = Math.sin(seed * 127.1 + n * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

export type Gait = 'foot' | 'walk' | 'trot' | 'gallop';

export interface ManMotion {
  /** Drawn position and velocity. */
  x: number; z: number; vx: number; vz: number;
  /** Last sim position, facing and smoothed velocity. */
  simX: number; simZ: number; simFace: number; simVx: number; simVz: number;
  /** Drawn heading and its turn rate. */
  face: number; turn: number;
  /** Stride position in cycles; moves with ground covered, so feet grip. */
  stride: number;
  /** 0 = standing on both feet, 1 = fully walking. */
  legs: number;
  gait: Gait;
  /** Hip swing in radians for the current pace. */
  swing: number;
  /** Seconds spent heading well away from his front. */
  astray: number;
  /** Lean from speeding up, slowing and cornering (radians). */
  pitch: number; roll: number;
  seed: number;
  /** His habits, quirk(seed, 0..9), worked out once. */
  q: number[];
}

export interface MotionInput {
  /** Where the sim has him now (already interpolated between ticks). */
  x: number; z: number;
  /** Where he should face when standing in rank. */
  face: number;
  mounted: boolean;
  /** In contact or on a wall: keep the drawn man close to his real spot. */
  tight: boolean;
  /** May turn his body to walk where he is going (not when fighting,
   *  loading or holding a square). */
  free: boolean;
  /** Running for his life. */
  routing: boolean;
}

export const SOLDIER_SCALE = 1.3;
const LEG = .84;
/** Ground covered by one full foot cycle (two steps). */
export const footStride = (swing: number) => 4 * LEG * Math.sin(swing) * SOLDIER_SCALE;
/** Longer steps as he speeds up: a stroll, a march, then a run. */
export const footSwing = (speed: number) => clamp(.17 + .115 * speed, .2, .9);
export const HORSE_STRIDE: Record<Exclude<Gait, 'foot'>, number> = { walk: 2.4, trot: 3.5, gallop: 5.2 };

/** Pace of the horse, with a margin so it does not flicker between gaits. */
export function horseGait(speed: number, was: Gait): Exclude<Gait, 'foot'> {
  const up = was === 'gallop' ? 6 : 6.8, mid = was === 'walk' || was === 'foot' ? 2.7 : 2.1;
  return speed > up ? 'gallop' : speed > mid ? 'trot' : 'walk';
}

/** How far the drawn man may be from his real position. */
export const strayCap = (mounted: boolean, tight: boolean) =>
  tight ? (mounted ? .35 : .16) : mounted ? .8 : .42;

export function newMotion(input: MotionInput, seed: number): ManMotion {
  return { x: input.x, z: input.z, vx: 0, vz: 0, simX: input.x, simZ: input.z, simFace: input.face, simVx: 0, simVz: 0,
    face: input.face, turn: 0, stride: quirk(seed, 1), legs: 0,
    gait: input.mounted ? 'walk' : 'foot', swing: .2, astray: 0, pitch: 0, roll: 0, seed,
    q: Array.from({ length: 10 }, (_, n) => quirk(seed, n)) };
}

const MAX_GAP = 3;     // further than this in a frame: moved by hand, not marched
const MAX_DT = .6;     // longer than this: the battle was skipped forward
const STEP = 1 / 40;

export function stepMotion(s: ManMotion, i: MotionInput, dt: number, time: number): void {
  if (dt < -.25 || dt > MAX_DT || Math.hypot(i.x - s.simX, i.z - s.simZ) > MAX_GAP) {
    const keep = s.stride;
    Object.assign(s, newMotion(i, s.seed), { stride: keep });
    return;
  }
  if (dt < 0) return; // drawn clock stepped back (resume): leave him be
  if (dt <= 0) {
    // No battle time passed (deployment, where battleTime stays 0 while
    // placeUnit moves and turns men at once): if his spot or facing input
    // changed, he was moved by hand, so put him there at once instead of
    // leaving the drawn man behind. Unchanged input (a paused battle)
    // still leaves him exactly as he was.
    if (i.x !== s.simX || i.z !== s.simZ || wrap(i.face - s.simFace) !== 0) {
      const keep = s.stride;
      Object.assign(s, newMotion(i, s.seed), { stride: keep });
    }
    return;
  }
  const q1 = s.q[2], q2 = s.q[3], q3 = s.q[4];
  // What the sim is doing with him. Each man reads it a little late, by his
  // own amount: a line steps off and halts man by man, not as one plank.
  const rawVx = (i.x - s.simX) / dt, rawVz = (i.z - s.simZ) / dt;
  s.simX = i.x; s.simZ = i.z; s.simFace = i.face;
  const late = i.tight ? .05 : .06 + q1 * .5;
  const k = dt / (late + dt);
  s.simVx += (rawVx - s.simVx) * k; s.simVz += (rawVz - s.simVz) * k;

  const n = Math.max(1, Math.ceil(dt / STEP)), h = dt / n;
  const pull = i.tight ? 10 : (i.mounted ? 3.5 : 2.4) + q2 * 3;
  const maxAcc = i.mounted ? 11 : i.tight ? 16 : 3.6 + q3 * 2.4;
  const cap = strayCap(i.mounted, i.tight);
  let accX = 0, accZ = 0;
  for (let j = 0; j < n; j++) {
    const back = (n - 1 - j) * h;
    // Nobody stands or marches exactly on his mark.
    const pace = Math.hypot(s.simVx, s.simVz), on = i.tight ? .3 : 1;
    const wander = (i.mounted ? .22 : .09) * on * smooth(.3, 1.4, pace);
    const w = time * (.35 + q3 * .4) + q1 * 40;
    const tx = i.x - rawVx * back + on * ((q1 - .5) * .12 + Math.sin(w) * wander);
    const tz = i.z - rawVz * back + on * ((q2 - .5) * .12 + Math.cos(w * .8 + 2) * wander);
    let ax = (tx - s.x) * pull * pull + (s.simVx - s.vx) * 2 * pull;
    let az = (tz - s.z) * pull * pull + (s.simVz - s.vz) * 2 * pull;
    const a = Math.hypot(ax, az);
    if (a > maxAcc) { ax *= maxAcc / a; az *= maxAcc / a; }
    s.vx += ax * h; s.vz += az * h;
    s.x += s.vx * h; s.z += s.vz * h;
    const ox = s.x - (i.x - rawVx * back), oz = s.z - (i.z - rawVz * back), off = Math.hypot(ox, oz);
    if (off > cap) {
      s.x -= ox * (1 - cap / off); s.z -= oz * (1 - cap / off);
      // At the limit he goes at the sim's pace, or he would be dragged.
      const m = 1 - Math.exp(-h * 10);
      s.vx += (rawVx - s.vx) * m; s.vz += (rawVz - s.vz) * m;
    }
    accX += ax / n; accZ += az / n;
  }

  // Turning: a man with ground to cover faces where he walks, then dresses
  // back to the front. Short shuffles are done sideways or backwards.
  const speed = Math.hypot(s.vx, s.vz);
  let goal = i.face;
  if (speed > .7 && (i.free || i.routing)) {
    const going = Math.atan2(s.vx, -s.vz), away = Math.abs(wrap(going - i.face));
    s.astray = away > (i.mounted ? .25 : .6) ? Math.min(1, s.astray + dt) : Math.max(0, s.astray - dt * 2);
    if (i.routing || i.mounted ? speed > 1 : s.astray > .18 + q1 * .25) goal = going;
  } else s.astray = Math.max(0, s.astray - dt * 2);
  if (i.routing) goal += (q2 - .5) * .3;
  const stiff = i.mounted ? 5 : 8 + q3 * 4, maxTurn = i.mounted ? 2.6 : 6.5;
  for (let j = 0; j < n; j++) {
    s.turn += (wrap(goal - s.face) * stiff * stiff - s.turn * 2 * stiff) * h;
    s.turn = clamp(s.turn, -maxTurn, maxTurn);
    s.face = wrap(s.face + s.turn * h);
  }

  // Feet. The stride advances by ground covered along his facing; walking
  // backwards runs it backwards, sidestepping and turning take small steps.
  const fx = Math.sin(s.face), fz = -Math.cos(s.face);
  const ahead = s.vx * fx + s.vz * fz, side = s.vx * -fz + s.vz * fx;
  const spin = Math.abs(s.turn);
  if (i.mounted) {
    s.gait = horseGait(speed, s.gait);
    s.stride += (ahead + Math.abs(side) * .6 + spin * .5) / HORSE_STRIDE[s.gait] * dt;
  } else {
    s.swing += (footSwing(speed) + (i.routing ? .1 : 0) - s.swing) * (1 - Math.exp(-dt * 6));
    s.stride += (ahead + (ahead < -.2 ? -1 : 1) * (Math.abs(side) * .8 + spin * .16)) / footStride(s.swing) * dt;
  }
  s.stride -= Math.floor(s.stride);
  const wantLegs = Math.max(smooth(.12, .6, speed), .55 * smooth(.7, 2, spin));
  s.legs += (wantLegs - s.legs) * (1 - Math.exp(-dt * (wantLegs > s.legs ? 11 : 7)));

  // Weight: lean into a start, back into a halt, inward on a corner.
  const e = 1 - Math.exp(-dt * 7);
  const push = clamp(accX * fx + accZ * fz, -6, 6), corner = clamp(speed * s.turn, -9, 9);
  const lean = i.mounted ? -push * .012 : -push * .028 - smooth(1.4, 3.6, ahead) * .13;
  s.pitch += (clamp(lean, -.3, .2) - s.pitch) * e;
  s.roll += (-corner * (i.mounted ? .024 : .03) - s.roll) * e;
}

/** Rise and fall of the body over one stride, in metres. */
export function bodyBob(s: ManMotion): number {
  const c = Math.cos(s.stride * Math.PI * 2);
  if (s.gait === 'foot') return s.legs * Math.abs(c) * (.03 + s.swing * .09);
  if (s.gait === 'walk') return s.legs * .02 * Math.abs(c);
  if (s.gait === 'trot') return s.legs * .1 * Math.abs(c);
  return s.legs * .15 * (Math.sin(s.stride * Math.PI * 2 + .9) * .5 + .5);
}
/** A galloping horse rocks nose to tail. */
export const horseRock = (s: ManMotion): number =>
  s.gait === 'gallop' ? s.legs * .055 * Math.sin(s.stride * Math.PI * 2 - .8) : 0;

/** Where in the blow he is (0..1 of the swing cycle, .25 = weapon drawn
 *  back, .75 = blow landed) for a strike clock that lands at .38 to .58:
 *  wait on guard, wind up, strike fast, recover. */
export function blowAt(phase: number, sway: number): number {
  if (phase < .16) return .06 + sway * .03;
  if (phase < .36) return .06 + .19 * smooth(.16, .36, phase);
  if (phase < .46) return .25 + .5 * ((phase - .36) / .1);
  if (phase < .56) return .75;
  return .75 + .31 * smooth(.56, .9, phase);
}

export const FALL_TIME = .95;
/** How far over a dying man is (0 upright, 1 down): knees go first, then
 *  he drops with a small bounce. */
export function fallAt(t: number): number {
  const k = clamp(t / FALL_TIME, 0, 1);
  if (k < .72) { const f = k / .72; return .12 * f + .88 * f * f * f; }
  return 1 - .05 * Math.sin((k - .72) / .28 * Math.PI);
}
