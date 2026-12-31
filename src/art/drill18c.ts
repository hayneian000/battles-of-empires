// How a man of the 1700s holds his musket. The musket is put where the drill
// wants it, then both arms are solved to reach it (shoulder, elbow, hand), so
// the hands stay on the stock in every pose and no angle is tuned by eye.
//
// Body space as in art.ts: he faces -Z, feet at y=0, +X is his right. Along
// the musket, y=-.47 is the butt, -.1 the wrist, .25 the fore-end.
import * as THREE from 'three';
import type { PoseState } from './reload-pose.ts';

export interface Limbs {
  g: THREE.Group; torso: THREE.Object3D; head: THREE.Object3D; weapon: THREE.Object3D;
  armL: { shoulder: THREE.Group; elbow: THREE.Group; hand: THREE.Group };
  armR: { shoulder: THREE.Group; elbow: THREE.Group; hand: THREE.Group };
  legL: { hip: THREE.Group; knee: THREE.Group }; legR: { hip: THREE.Group; knee: THREE.Group };
}
const UP = .34, LOW = .44;
type V3 = readonly [number, number, number];
const V = (v: V3) => new THREE.Vector3(...v);

/** Bend one arm so the hand reaches `to`, elbow kept toward `pole`. */
export function reach(arm: Limbs['armL'], to: THREE.Vector3, pole: V3) {
  const d = to.clone().sub(arm.shoulder.position);
  const len = Math.max(.16, Math.min(UP + LOW - .004, d.length()));
  const bend = Math.PI - Math.acos((UP * UP + LOW * LOW - len * len) / (2 * UP * LOW));
  d.normalize();
  const basis = (dir: THREE.Vector3, elbow: THREE.Vector3) => {
    const y = elbow.clone().addScaledVector(dir, -elbow.dot(dir)).normalize();
    return new THREE.Matrix4().makeBasis(dir, y, new THREE.Vector3().crossVectors(dir, y));
  };
  const rest = new THREE.Vector3(0, -UP - LOW * Math.cos(bend), -LOW * Math.sin(bend)).normalize();
  const m = basis(d, V(pole)).multiply(basis(rest, new THREE.Vector3(0, -1, .0001)).transpose());
  arm.shoulder.quaternion.setFromRotationMatrix(m);
  arm.elbow.rotation.set(bend, 0, 0);
}

interface Hold {
  /** Point on the musket (`at` along it) and where the muzzle points. */
  p: V3; at?: number; dir: V3; roll?: number;
  /** Hands: how far along the musket, or a free point. null leaves the arm. */
  right?: number | V3 | null; left?: number | V3 | null;
  poleR?: V3; poleL?: V3;
}
function hold(l: Limbs, h: Hold) {
  const dir = V(h.dir).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  if (h.roll) q.premultiply(new THREE.Quaternion().setFromAxisAngle(dir, h.roll));
  const o = V(h.p).addScaledVector(dir, -(h.at ?? 0));
  const spot = (s: number | V3) => typeof s === 'number' ? o.clone().addScaledVector(dir, s) : V(s);
  if (h.right != null) reach(l.armR, spot(h.right), h.poleR ?? [.75, -.6, .25]);
  if (h.left != null) reach(l.armL, spot(h.left), h.poleL ?? [-.6, -.8, .1]);
  if (l.weapon.parent === l.g) { l.weapon.position.copy(o); l.weapon.quaternion.copy(q); return; }
  // The musket hangs off the right hand: express the same place in its space.
  l.g.updateMatrixWorld(true);
  const hand = new THREE.Matrix4().copy(l.g.matrixWorld).invert().multiply(l.armR.hand.matrixWorld).invert();
  hand.multiply(new THREE.Matrix4().compose(o, q, new THREE.Vector3(1, 1, 1)))
    .decompose(l.weapon.position, l.weapon.quaternion, new THREE.Vector3());
}
const legs = (l: Limbs, lh: number, lk: number, rh: number, rk: number, spread = 0) => {
  l.legL.hip.rotation.set(lh, 0, .02 - spread); l.legL.knee.rotation.x = lk;
  l.legR.hip.rotation.set(rh, 0, -.02 + spread); l.legR.knee.rotation.x = rk;
};

/** Shouldered on the left, left hand under the butt, as in the manuals. */
function shouldered(l: Limbs, tilt: number, sway = 0) {
  hold(l, { p: [-.175 + sway * .01, 1, -.2], at: -.45, dir: [-.05, Math.cos(tilt), Math.sin(tilt)], roll: Math.PI, left: -.44, poleL: [-.35, -.5, 1] });
}

const AIM_YAW = -.42;
/** Along the barrel, eye behind the lock, left foot forward. `down` lowers the
 *  whole man for the kneeling front rank. */
function level(l: Limbs, kick: number, down: number) {
  const s = Math.sin(-AIM_YAW), c = Math.cos(AIM_YAW);
  hold(l, { p: [.15, 1.475 - down + kick * .02, -.1 + kick * .07], at: -.46, dir: [-s, .02 + kick * .12, -c],
    right: -.09, left: .2, poleR: [1, -.35, .2], poleL: [-.1, -1, -.1] });
  l.head.rotation.set(-.1 + kick * .06, -AIM_YAW - .05, -.2);
  l.head.position.x = .035;
}

/** `held` is the cartridge or ramrod in his right hand while loading.
 *  Overwrite the pose for a musket man. Returns false where art.ts's own pose
 *  should stand. t is what setPose gets: seconds, or progress for a reload. */
export function drill(l: Limbs, pose: string, t: number, st?: PoseState, kneel = false, held: THREE.Object3D | null = null): boolean {
  const { g, torso, head } = l;
  torso.rotation.set(0, 0, 0); head.position.x = 0;
  switch (pose) {
    case 'stand': {
      const e = EASE[Math.round(t * 4) % 4];
      head.rotation.set(-e.nod, e.yaw, 0); g.rotation.y = e.turn;
      legs(l, e.step, -Math.abs(e.step), -e.step, 0, .015);
      reach(l.armR, V([.285 + e.arm * .3, .7, -.02 - e.arm]), [.5, 0, 1]);
      shouldered(l, .16 + e.tilt * .6); return true;
    }
    case 'march': {
      const ph = t * 7.5, s = Math.sin(ph), c = Math.cos(ph); // stride and hip angle as in art.ts
      const swing = (k: number) => -Math.max(0, -k) * .85 - .14;
      legs(l, -s * .47 + .08, swing(c), s * .47 + .08, swing(-c));
      g.position.y = -.012 + Math.abs(c) * .045; g.rotation.set(-.05, 0, c * .018);
      torso.rotation.y = -s * .07; head.rotation.set(.04, 0, 0);
      reach(l.armR, V([.27, .72 + Math.abs(s) * .03, -.02 + s * .24]), [.4, 0, 1]);
      shouldered(l, .3, c); return true;
    }
    case 'aim': case 'fire': {
      const kick = pose === 'fire' ? Math.exp(-t * 9) : 0, down = kneel ? .37 : 0;
      g.rotation.set(-.05 + kick * .09, AIM_YAW, 0);
      if (!kneel) legs(l, .3, -.18, -.24, -.06, .05);
      level(l, kick, down); return true;
    }
    case 'reload': {
      if (!st) return false;
      // Musket grounded for the drill; near both ends it comes up to the aim.
      const e = Math.max(0, Math.min(1, t < .5 ? 1 - t / .1 : (t - .9) / .1)), k = e * e * (3 - 2 * e);
      if (k > .5) { drill(l, 'aim', 0, undefined, kneel); return true; }
      const down = kneel ? .37 : 0, up = 1 - st.grounded;
      const dir = new THREE.Vector3(0, 1, 0).applyEuler(new THREE.Euler(st.w[3], st.w[4], st.w[5]));
      const p: V3 = [st.w[0], st.w[1] - down * up, st.w[2]];
      const work = l.armR.shoulder.quaternion.clone(), elbow = l.armR.elbow.rotation.x;
      // Left hand steadies the barrel; the right does the loading, or grips.
      hold(l, { p, dir: [dir.x, dir.y, dir.z], right: up > .5 ? -.1 : null, left: up > .5 ? .2 : kneel ? .3 : .52, poleL: [-1, -.5, .2] });
      if (up <= .5 && held) {
        const to = held.position.clone(); if (held.position.y > 1.3 && Math.abs(held.position.x + .24) < .13) to.y -= .16; // low on the rod
        reach(l.armR, to, [.9, -.7, .1]);
      } else if (up <= .5) { l.armR.shoulder.quaternion.copy(work); l.armR.elbow.rotation.x = elbow; }
      return true;
    }
    case 'idle': { // ready behind the fight: musket across the body
      const br = Math.sin(t * 1.7) * .012;
      g.rotation.set(-.05, -.12, 0); legs(l, .16, -.2, -.18, -.12, .04); head.rotation.y = .12;
      hold(l, { p: [.1, 1.08 + br, -.27], dir: [-.5, 1, -.12], right: -.1, left: .27, poleL: [-1, -.7, 0] }); return true;
    }
    case 'point': case 'charge': { // bayonets levelled at the hip
      g.rotation.set(-.1, -.3, 0); legs(l, .42, -.35, -.38, -.08, .04); head.rotation.set(.05, .28, 0);
      hold(l, { p: [.19, 1.06, -.2], at: -.1, dir: [-.3, .13, -.94], right: -.1, left: .27, poleR: [.6, -.2, 1] }); return true;
    }
    case 'melee': case 'thrust': { // lunge and recover, point first
      const u = Math.sin(t * (pose === 'melee' ? 7 : 6)), f = Math.max(0, u), back = Math.max(0, -u);
      g.rotation.set(-.08 - f * .16 + back * .04, -.34 + f * .14, 0);
      legs(l, .4 + f * .3, -.4 - f * .2, -.34 - f * .14, -.1); head.rotation.set(.08, .28, 0);
      hold(l, { p: [.2 - f * .05, 1.12 + f * .14, -.1 - f * .24 + back * .08], at: -.1, dir: [-.3, .06 - f * .02, -.94], right: -.1, left: .25 - f * .05, poleR: [.7, 0, 1] });
      return true;
    }
    case 'rout': { // musket trailed in one hand, the other arm pumping
      const ph = t * 11, s = Math.sin(ph);
      const at: V3 = [.31, .78 + Math.abs(s) * .05, -.02 + s * .16];
      hold(l, { p: at, at: .1, dir: [.05, .16, -1], right: .1, poleR: [.3, 0, 1] });
      reach(l.armL, V([-.2, 1.05 - s * .1, -.14 - Math.max(0, s) * .22 + Math.max(0, -s) * .2]), [-.3, -.3, 1]);
      return true;
    }
  }
  return false;
}

/** Four easy ways to stand under arms, one per phase group: nobody in a rank
 *  is a copy of his neighbour, yet the line still looks drilled. */
const EASE = [
  { yaw: -.16, nod: .03, turn: .035, arm: .02, tilt: .05, step: .03 },
  { yaw: .24, nod: -.02, turn: -.05, arm: -.05, tilt: .12, step: -.04 },
  { yaw: .03, nod: .09, turn: .015, arm: .07, tilt: .0, step: .05 },
  { yaw: -.34, nod: 0, turn: -.02, arm: -.02, tilt: .17, step: -.02 },
] as const;
