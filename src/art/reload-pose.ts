// Keyframed reload poses (Lane H). Pure numbers, no THREE: art.ts applies
// a sampled PoseState to the soldier rig. Weapon transform is body-space
// (soldier faces -Z, feet y=0): w = [x,y,z, rotX,rotY,rotZ] of the weapon
// grip origin, barrel along +Y in weapon space, so rotX=-PI/2 is muzzle
// forward, rotX~0 muzzle up with the butt grounded. Arms are
// [shoulderX, shoulderZ, elbowX] (shoulderX>0 raises the arm forward/up),
// legs [hipX, kneeX], head [pitch, yaw], lean = torso pitch forward.
import { RELOAD_PHASES, RAM_STROKES, phaseAt, type ReloadVariant } from './reload.ts'; // .ts extension: node tests import this file directly

export interface PoseState {
  w: [number, number, number, number, number, number];
  armL: [number, number, number]; armR: [number, number, number];
  head: [number, number]; lean: number; yaw: number;
  legL: [number, number]; legR: [number, number];
  /** 1 while the butt/stirrup is on the ground (kneeling men keep the
   *  weapon at ground height instead of dropping it with the body). */
  grounded: number;
}

const S = (o: Partial<PoseState>): PoseState => ({
  w: [.16, 1.44, -.28, -Math.PI / 2, 0, 0],
  armL: [1.3, .3, .35], armR: [1.0, -.25, 1.0],
  head: [0, .35], lean: .04, yaw: .3,
  legL: [.28, -.12], legR: [-.22, -.05], grounded: 0, ...o,
});

// Shared muzzle-loader states. Grounded weapon on the man's left, muzzle
// at chest/head height; left hand steadies the fore-end, right hand works.
const AIM = S({});
const GROUNDED = S({
  w: [-.24, .47, -.4, -.1, 0, .06], grounded: 1, yaw: .12, lean: .1,
  armL: [.8, .38, .4], armR: [.5, -.2, .5], head: [.32, .1],
  legL: [.32, -.15], legR: [-.28, -.08],
});
const POUCH = S({ ...GROUNDED, armR: [-.55, -.35, .35], head: [.25, -.3] }); // reach cartridge box
const MOUTH = S({ ...GROUNDED, armR: [.75, -.5, 2.25], head: [.18, -.15] }); // bite cartridge
const POUR = S({ ...GROUNDED, armR: [1.85, .55, .25], head: [.38, .15] });   // hand over muzzle
const RAM = S({ ...GROUNDED, armR: [1.95, .35, .45], head: [.3, .12], lean: .14 });
const PRIME = S({ ...GROUNDED, armR: [.85, -.1, 1.25], head: [.45, .2], lean: .18 });
const SHOULDER = S({
  w: [.32, 1.02, -.08, -.05, 0, -.04], yaw: .1, lean: .02,
  armL: [.25, .2, .5], armR: [.45, -.3, .7], head: [.05, .1],
  legL: [.15, -.06], legR: [-.12, -.04],
});

type Key = [number, PoseState];
/** Hand-cannon grounded states: tiller butt is 0.85 below the grip origin,
 *  so the whole drill sits higher than the musket's. */
const HG = (st: PoseState): PoseState =>
  ({ ...st, w: [-.26, .87, -.42, -.14, 0, .08] });
const TIMELINES: Partial<Record<ReloadVariant, Key[]>> = {
  musket: [
    [0, AIM], [.03, S({ ...AIM, lean: -.06, head: [.05, .4] })], // recoil rock back
    [.10, GROUNDED], [.16, POUCH], [.21, MOUTH], [.26, POUR],
    [.36, RAM], [.58, RAM], [.68, PRIME], [.78, PRIME],
    [.88, SHOULDER], [1, AIM],
  ],
  arquebus: [
    [0, AIM], [.03, S({ ...AIM, lean: -.07 })],
    [.12, S({ ...GROUNDED, w: [-.24, .5, -.42, -.12, 0, .06] })],
    [.20, POUCH], [.30, POUR], [.40, RAM], [.62, RAM],
    [.72, PRIME], [.84, S({ ...PRIME, head: [.2, .3] })], // blow the match
    [.92, SHOULDER], [1, AIM],
  ],
  handgun: [
    // tiller gun: grounded butt far below grip origin, muzzle at .47+.71
    [0, S({ ...AIM, w: [.18, 1.38, -.15, -Math.PI / 2 + .06, 0, 0], armL: [1.15, .35, .5] })],
    [.04, S({ ...AIM, lean: -.1, yaw: .38 })],
    [.14, HG(GROUNDED)], [.24, HG(POUCH)], [.34, HG(POUR)],
    [.44, HG(RAM)], [.64, HG(RAM)], [.74, HG(PRIME)], [.86, HG(PRIME)],
    [.93, SHOULDER],
    [1, S({ ...AIM, w: [.18, 1.38, -.15, -Math.PI / 2 + .06, 0, 0], armL: [1.15, .35, .5] })],
  ],
  rifle1877: [
    [0, AIM], [.06, S({ ...AIM, lean: -.05 })],
    [.20, S({ w: [-.1, .98, -.38, -.5, 0, .25], yaw: .18, lean: .16, // waist carry, muzzle up-forward
      armL: [.7, .4, .6], armR: [.6, -.3, .8], head: [.4, .15] })],
    [.38, S({ w: [-.1, .98, -.38, -.5, 0, .25], yaw: .18, lean: .2,
      armL: [.7, .4, .6], armR: [.25, -.45, 1.5], head: [.45, .15] })], // lever down
    [.48, POUCH_RIFLE()], [.60, S({ w: [-.1, .98, -.38, -.5, 0, .25], yaw: .18, lean: .2,
      armL: [.7, .4, .6], armR: [.9, .2, 1.1], head: [.45, .15] })],   // insert round
    [.76, S({ w: [-.05, 1.05, -.35, -.7, 0, .15], yaw: .2, lean: .1,
      armL: [.9, .35, .5], armR: [.7, -.3, 1.2], head: [.25, .2] })],  // lever up, cock
    [.88, SHOULDER], [1, AIM],
  ],
  crossbow: [
    [0, S({ ...AIM, w: [.14, 1.42, -.2, -Math.PI / 2, 0, 0] })],
    [.03, S({ ...AIM, lean: -.03 })],
    // prod down, stirrup under the left foot, stock inverted
    [.14, S({ w: [-.18, .68, -.45, Math.PI - .14, 0, .05], grounded: 1, yaw: .05, lean: .5,
      armL: [.45, .3, .25], armR: [.45, -.3, .25], head: [.5, 0],
      legL: [.55, -.3], legR: [-.35, -.1] })],
    [.34, S({ w: [-.18, .68, -.45, Math.PI - .14, 0, .05], grounded: 1, yaw: .05, lean: .62,
      armL: [.3, .3, .15], armR: [.3, -.3, .15], head: [.55, 0],
      legL: [.55, -.3], legR: [-.35, -.1] })],                          // hook the string
    [.52, S({ w: [-.18, .68, -.45, Math.PI - .1, 0, .05], grounded: 1, yaw: .05, lean: .12,
      armL: [1.0, .3, .5], armR: [1.0, -.3, .5], head: [.35, 0],
      legL: [.4, -.2], legR: [-.3, -.08] })],                           // haul up to the nut
    [.68, S({ w: [-.15, .95, -.4, -.35, 0, .1], yaw: .1, lean: .22,
      armL: [.8, .35, .5], armR: [1.2, .1, .7], head: [.45, .1] })],   // lay the bolt
    [.84, SHOULDER],
    [1, S({ ...AIM, w: [.14, 1.42, -.2, -Math.PI / 2, 0, 0] })],
  ],
  longbow: [
    [0, BOW_HOLD()], [.08, BOW_LOOSE()],
    [.34, S({ w: [-.34, .92, -.38, .18, Math.PI / 2, .1], yaw: .15, lean: .12,
      armL: [.75, .45, .35], armR: [.7, -.2, 1.1], head: [.35, .1] })], // nock at waist
    [.52, S({ w: [-.44, 1.42, -.55, .03, Math.PI / 2, 0], yaw: .35, lean: .05,
      armL: [1.5, .5, 0], armR: [1.1, -.5, .9], head: [0, .4] })],      // raise
    [.84, BOW_HOLD()], [1, BOW_HOLD()],
  ],
  bow: [
    [0, BOW_HOLD()], [.08, BOW_LOOSE()],
    [.30, S({ w: [-.34, .92, -.38, .18, Math.PI / 2, .1], yaw: .15, lean: .12,
      armL: [.75, .45, .35], armR: [.7, -.2, 1.1], head: [.35, .1] })],
    [.46, S({ w: [-.44, 1.42, -.55, .03, Math.PI / 2, 0], yaw: .35, lean: .05,
      armL: [1.5, .5, 0], armR: [1.1, -.5, .9], head: [0, .4] })],
    [.80, BOW_HOLD()], [1, BOW_HOLD()],
  ],
  thrown: [
    [0, S({ w: [.3, 1.7, .15, .5, 0, -.2], yaw: .3, lean: .18,
      armL: [.8, .4, .4], armR: [2.5, -.4, .5], head: [0, .3] })],
    [.10, S({ w: [.3, 1.2, .3, .3, 0, -.3], yaw: .1, lean: .05,
      armL: [.3, .2, .4], armR: [-.4, -.4, .5], head: [.2, -.2] })],    // reach to bundle
    [.45, S({ w: [.35, .9, -.1, -.2, 0, -.15], yaw: .15, lean: .08,
      armL: [.4, .3, .5], armR: [.5, -.4, .9], head: [.15, .1] })],
    [.75, S({ w: [.3, 1.65, .1, .45, 0, -.2], yaw: .3, lean: -.04,
      armL: [.9, .45, .3], armR: [2.45, -.45, .55], head: [0, .3],
      legL: [.4, -.15], legR: [-.35, -.08] })],                         // raised to throw
    [1, S({ w: [.3, 1.65, .1, .45, 0, -.2], yaw: .3, lean: -.04,
      armL: [.9, .45, .3], armR: [2.45, -.45, .55], head: [0, .3],
      legL: [.4, -.15], legR: [-.35, -.08] })],
  ],
};
function POUCH_RIFLE(): PoseState {
  return S({ w: [-.1, .98, -.38, -.5, 0, .25], yaw: .18, lean: .18,
    armL: [.7, .4, .6], armR: [-.5, -.4, .4], head: [.3, -.25] });
}
function BOW_HOLD(): PoseState {
  return S({ w: [-.46, 1.46, -.58, .02, Math.PI / 2, 0], yaw: .38, lean: .06,
    armL: [1.52, .52, 0], armR: [1.25, -1.05, 2.0], head: [0, .42],
    legL: [.3, -.1], legR: [-.25, -.06] });
}
function BOW_LOOSE(): PoseState {
  return S({ ...BOW_HOLD(), armR: [.9, -1.3, 1.2], head: [.02, .42] }); // string hand flung back
}

// Gun-crew timelines by role (phase group): 0 sponge/ram, 1 loader,
// 2 second rammer/charge carrier, 3 vent/prime/lay. Staff is the weapon.
const STAFF_IN = S({ w: [.05, 1.08, -.75, -1.18, 0, .08], yaw: .1, lean: .22,
  armL: [1.15, .25, .4], armR: [1.0, -.3, .7], head: [.3, .1],
  legL: [.4, -.18], legR: [-.35, -.1] });
const STAFF_OUT = S({ ...STAFF_IN, w: [.05, 1.02, -.35, -1.05, 0, .08], lean: .08,
  armL: [.9, .25, .6], armR: [.75, -.3, .9] });
const STAFF_GROUND = S({ w: [.38, .88, -.3, -.08, 0, -.05], grounded: 1, yaw: .05, lean: .06,
  armL: [.3, .2, .5], armR: [.55, -.3, .45], head: [.15, .1] });
const CARRY = S({ w: [.42, .8, .1, .25, 0, -.35], yaw: .05, lean: .18,
  armL: [.85, .35, .95], armR: [.85, -.35, .95], head: [.3, 0],
  legL: [.35, -.15], legR: [-.3, -.08] });                              // shot/charge in both hands
const CREW: Key[][] = [
  [[0, STAFF_OUT], [.04, STAFF_OUT], [.28, STAFF_IN], [.50, STAFF_GROUND],
   [.72, STAFF_IN], [.86, STAFF_GROUND], [1, STAFF_GROUND]],
  [[0, CARRY], [.28, CARRY], [.50, S({ ...CARRY, lean: .34, armL: [1.2, .3, .4], armR: [1.2, -.3, .4] })],
   [.72, STAFF_GROUND], [.86, STAFF_GROUND], [1, STAFF_GROUND]],
  [[0, STAFF_GROUND], [.28, CARRY], [.50, STAFF_OUT], [.72, STAFF_IN],
   [.86, STAFF_GROUND], [1, STAFF_GROUND]],
  [[0, STAFF_GROUND], [.04, STAFF_GROUND], [.28, STAFF_GROUND],
   [.50, S({ ...STAFF_GROUND, armR: [.9, -.15, 1.1], head: [.4, .15] })], // thumb the vent
   [.72, S({ ...STAFF_GROUND, armR: [.9, -.15, 1.1], head: [.4, .15] })],
   [.86, S({ ...STAFF_GROUND, armR: [1.5, -.2, .3], head: [.1, .2] })],  // prime, linstock up
   [1, STAFF_GROUND]],
];

const smooth = (t: number) => t * t * (3 - 2 * t);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
function blend(a: PoseState, b: PoseState, t: number): PoseState {
  const t3 = (x: readonly number[], y: readonly number[]) =>
    [lerp(x[0], y[0], t), lerp(x[1], y[1], t), lerp(x[2], y[2], t)] as [number, number, number];
  return {
    w: [...t3(a.w, b.w), ...t3(a.w.slice(3), b.w.slice(3))] as PoseState['w'],
    armL: t3(a.armL, b.armL), armR: t3(a.armR, b.armR),
    head: [lerp(a.head[0], b.head[0], t), lerp(a.head[1], b.head[1], t)],
    lean: lerp(a.lean, b.lean, t), yaw: lerp(a.yaw, b.yaw, t),
    legL: [lerp(a.legL[0], b.legL[0], t), lerp(a.legL[1], b.legL[1], t)],
    legR: [lerp(a.legR[0], b.legR[0], t), lerp(a.legR[1], b.legR[1], t)],
    grounded: lerp(a.grounded, b.grounded, t),
  };
}

/** Sample the reload pose at cycle progress p. Ram/span/draw strokes are
 *  procedural overlays on the keyframed states, phase-locked to the table
 *  in reload.ts so stroke count survives any timer length. */
export function sampleReloadPose(variant: ReloadVariant, p: number, role = 0): PoseState {
  const keys = variant === 'artillery' ? CREW[((role % 4) + 4) % 4] : TIMELINES[variant];
  if (!keys) return AIM;
  const c = Math.max(0, Math.min(1, p));
  let i = 0;
  while (i < keys.length - 2 && c > keys[i + 1][0]) i++;
  const [p0, a] = keys[i], [p1, b] = keys[i + 1];
  const st = blend(a, b, smooth(p1 > p0 ? (c - p0) / (p1 - p0) : 1));
  const ph = phaseAt(variant, c);
  if (ph) {
    const local = (c - ph.from) / (ph.to - ph.from);
    if (ph.name === 'ram' || ph.name === 'sponge') {
      const strokes = RAM_STROKES[variant] ?? 3;
      const s = Math.sin(local * strokes * Math.PI * 2);
      if (variant === 'artillery') { st.w[2] += s * .22; st.lean += s * .07; }
      else { st.armR[0] += s * .38; st.armR[2] += Math.max(0, s) * .3; st.lean += s * .045; }
    } else if (ph.name === 'span') {
      st.lean += Math.sin(local * Math.PI) * .1; // heave at mid-span
    } else if (ph.name === 'draw') {
      st.armR[2] = lerp(.9, 2.0, smooth(local)); // string hand to the cheek
    }
  }
  return st;
}

/** Present/hold state = end of the cycle; aim and fire reuse it so the
 *  weapon never teleports between reload, aim and the shot. */
export function presentPose(variant: ReloadVariant, role = 0): PoseState {
  return sampleReloadPose(variant, 1, role);
}

export type PropKind = 'ramrod' | 'cartridge' | 'flask' | 'ball' | 'bolt' | 'arrow' | 'match';
export interface PropSpec {
  kind: PropKind;
  pos: [number, number, number]; rot: [number, number, number];
}

/** Hand props by phase: ramrod out of the pipes, over the muzzle, stroking;
 *  cartridge pouch->mouth->muzzle; bolt to the groove; arrow nocked and
 *  drawn; shot carried to the gun. Positions are body-space like PoseState. */
export function propsFor(variant: ReloadVariant, p: number, role = 0): PropSpec[] {
  const ph = phaseAt(variant, p);
  if (!ph) return [];
  const local = Math.max(0, Math.min(1, (p - ph.from) / (ph.to - ph.from)));
  const out: PropSpec[] = [];
  const muzzleY = variant === 'handgun' ? 1.58 : variant === 'arquebus' ? 1.45 : 1.32;
  if (variant === 'musket' || variant === 'arquebus' || variant === 'handgun') {
    if (ph.name === 'cartridge' || ph.name === 'powder') {
      // pouch -> mouth (musket bite) -> over the muzzle, pouring
      const path: [number, number, number][] = variant === 'musket'
        ? [[.38, .85, .15], [.18, 1.52, -.22], [-.24, muzzleY + .18, -.46]]
        : [[.38, .85, .15], [.3, 1.15, -.2], [-.24, muzzleY + .18, -.46]];
      const k = local < .5 ? 0 : 1, seg = smooth(local < .5 ? local * 2 : (local - .5) * 2);
      out.push({ kind: variant === 'musket' ? 'cartridge' : 'flask',
        pos: [lerp(path[k][0], path[k + 1][0], seg),
              lerp(path[k][1], path[k + 1][1], seg),
              lerp(path[k][2], path[k + 1][2], seg)],
        rot: [local * 2.4, 0, .3] });
    }
    if (ph.name === 'ramrod-draw' || ph.name === 'ram' || ph.name === 'ramrod-return') {
      // rod slides up out of the pipes beside the barrel, flips end-over,
      // then strokes in the muzzle; return reverses it
      const t = ph.name === 'ram' ? 1 : ph.name === 'ramrod-draw' ? local : 1 - local;
      const strokes = RAM_STROKES[variant] ?? 3;
      const stroke = ph.name === 'ram' ? Math.sin(local * strokes * Math.PI * 2) * .34 : 0;
      out.push({ kind: 'ramrod',
        pos: [lerp(-.13, -.24, smooth(t)), lerp(.95, muzzleY + .28 + stroke, smooth(t)), -.46],
        rot: [smooth(t) * Math.PI, 0, .05] });
    }
    if (ph.name === 'prime' && variant !== 'musket')
      out.push({ kind: 'match', pos: [.05, .78, -.42], rot: [.7, 0, -.4] });
  } else if (variant === 'crossbow' && ph.name === 'bolt') {
    out.push({ kind: 'bolt',
      pos: [lerp(.25, -.15, smooth(local)), lerp(1.0, 1.12, smooth(local)), -.55],
      rot: [-Math.PI / 2 + .3, 0, 0] });
  } else if ((variant === 'longbow' || variant === 'bow') &&
             (ph.name === 'nock' || ph.name === 'raise' || ph.name === 'draw' || ph.name === 'hold')) {
    const draw = ph.name === 'draw' ? smooth(local) : ph.name === 'hold' ? 1 : 0;
    const raise = ph.name === 'nock' ? 0 : ph.name === 'raise' ? smooth(local) : 1;
    out.push({ kind: 'arrow',
      pos: [lerp(-.3, -.44, raise), lerp(.98, 1.48, raise), lerp(-.55, -.62 + draw * .34, raise)],
      rot: [-Math.PI / 2, 0, 0] });
  } else if (variant === 'rifle1877' && ph.name === 'cartridge') {
    out.push({ kind: 'cartridge',
      pos: [lerp(.38, -.05, smooth(local)), lerp(.85, 1.12, smooth(local)), lerp(.15, -.4, smooth(local))],
      rot: [1.2, 0, .3] });
  } else if (variant === 'artillery' && role === 1 && (ph.name === 'sponge' || ph.name === 'load')) {
    out.push({ kind: 'ball', pos: [0, .92, -.42], rot: [0, 0, 0] });
  }
  void RELOAD_PHASES;
  return out;
}
