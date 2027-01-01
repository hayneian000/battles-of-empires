// Close-up soldiers: every man of a unit in one mesh, each with his own
// pose, steps and body weight (soldier-motion.ts, crowd-rig.ts). render.ts
// decides what each man is doing and hands it over; past the profile's
// distance it goes back to the simpler shared poses, which cost less.
// Pictures only: nothing here is read by the battle.
import * as THREE from 'three';
import { crowdMaterials, crowdRig, PACES, leanAt, paceOf, rowAt, type Clip, type CrowdRig } from './crowd-rig.ts';
import type { Kit } from './kits.ts';
import type { Stance } from './woodland-stance.ts';
import { groupOffset, kneelsFrontRank, reloadProgress, type ReloadVariant } from './reload.ts';
import {
  FALL_TIME, blowAt, bodyBob, fallAt, horseRock, newMotion, quirk, stepMotion, type ManMotion, type MotionInput,
} from './soldier-motion.ts';

/** What the unit as a whole is doing this frame. */
export interface UnitScene {
  /** Battle clock, smooth between sim ticks. */
  time: number;
  pose: string; mounted: boolean; variant: ReloadVariant;
  formation: string; routing: boolean; engaged: boolean; square: boolean; onWall: boolean;
  /** The cavalry has an enemy to ride down: lances and sabres come down. */
  charging: boolean;
  reload: number; reloadTotal?: number; volleyAt: number; scale: number;
}
/** What render.ts worked out for one man. */
export interface ManScene {
  x: number; y: number; z: number; face: number; group: number; slotZ: number;
  /** Pose of his rank in a fight, else the unit's. */
  pose: string;
  /** His place in the strike clock (-1: nobody in reach). */
  strike: number;
  /** Knocked back or flinching (radians), and his step into a blow. */
  jolt: number; lungeX: number; lungeZ: number;
  /** Keeping low, and down on a knee to load and fire. */
  stance?: Stance; kneel: boolean;
}
type Ground = (x: number, z: number) => number;

interface Man {
  m: ManMotion; at: number;
  clip: string; row: number; old: number; oldPitch: number; oldFace: number; since: number; fade: number;
  next: string; nextAt: number;
  idle: string;
  /** When he was hit, or 0. */
  fell: number;
}

/** Hide a mesh from the camera and the sun without touching `visible`,
 *  which the shared-pose path owns. */
const HIDDEN_LAYER = 31;
export const showShared = (im: THREE.Object3D, on: boolean) => im.layers.set(on ? 0 : HIDDEN_LAYER);

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => t * t * (3 - 2 * t);

export class UnitCrowd {
  readonly mesh: THREE.InstancedMesh;
  private readonly rig: CrowdRig;
  private readonly rows: THREE.InstancedBufferAttribute;
  private readonly legs: THREE.InstancedBufferAttribute;
  private readonly men: (Man | undefined)[] = [];
  private readonly o = new THREE.Object3D();
  /** Leg clips, slow walk to run. */
  private readonly paces: Clip[];
  private n = 0;
  private s!: UnitScene;
  private readonly inp: MotionInput = { x: 0, z: 0, face: 0, mounted: false, tight: false, free: false, routing: false };

  constructor(kit: Kit, variant: ReloadVariant, body: THREE.Material, size: number,
              private readonly seed: number, private readonly ground: Ground, shadows: boolean) {
    this.rig = crowdRig(kit, variant);
    this.paces = PACES.map((_, i) => this.rig.clips.get('legs' + i)!);
    const g = new THREE.BufferGeometry();
    for (const k of ['position', 'normal', 'color', 'joint']) g.setAttribute(k, this.rig.geometry.getAttribute(k));
    this.rows = new THREE.InstancedBufferAttribute(new Float32Array(size * 4), 4);
    this.legs = new THREE.InstancedBufferAttribute(new Float32Array(size), 1);
    for (const a of [this.rows, this.legs]) a.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('poseRows', this.rows); g.setAttribute('legWeight', this.legs);
    const mat = crowdMaterials(this.rig, body);
    this.mesh = new THREE.InstancedMesh(g, mat.body, size);
    this.mesh.name = 'crowd';
    this.mesh.customDepthMaterial = mat.shadow;
    this.mesh.castShadow = shadows; this.mesh.count = 0;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    this.mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    this.mesh.raycast = () => {}; // clicks go by unit, not by mesh
  }

  begin(s: UnitScene) { this.s = s; this.n = 0; }

  end() {
    this.mesh.count = this.n; this.mesh.visible = this.n > 0;
    this.mesh.instanceMatrix.needsUpdate = true; this.mesh.instanceColor!.needsUpdate = true;
    this.rows.needsUpdate = true; this.legs.needsUpdate = true;
  }

  private clip(name: string): Clip { return this.rig.clips.get(name) ?? this.rig.clips.get(this.rig.mounted ? 'ride' : 'stand')!; }

  /** Name of the clip a man should be in, and how far through it he is. */
  private choose(i: number, d: ManScene, m: ManMotion): string {
    const s = this.s;
    if (s.mounted) {
      if (s.routing) return 'flee';
      if (s.engaged && d.strike >= 0) return 'blow';
      return s.charging && m.gait !== 'walk' ? 'charge' : 'ride';
    }
    const drill = d.pose === 'reload' || d.pose === 'aim' || d.pose === 'fire';
    if (drill && s.variant !== 'none' && !s.engaged) {
      const tag = s.variant === 'artillery' ? String(d.group % 4)
        : (d.kneel || kneelsFrontRank(s.variant, s.formation, d.slotZ)) && m.legs < .3 && this.rig.clips.has('aimk') ? 'k' : '';
      // A volley is a ripple of men, not one man copied.
      if (d.pose === 'fire' && s.time - s.volleyAt < m.q[8] * .2) return 'aim' + tag;
      return (d.pose === 'reload' ? 'load' : d.pose) + tag;
    }
    if (d.stance && !s.engaged && !s.routing) {
      if (d.stance === 'run') return 'low';
      return d.stance === 'kneel' && m.legs > .3 ? 'crouch' : d.stance; // on his feet to move
    }
    if (d.pose === 'march') return Math.hypot(m.vx, m.vz) > (this.men[i]?.clip === 'run' ? 1.7 : 2.05) ? 'run' : 'march';
    if (d.pose === 'aim') return 'guard';
    if (d.pose === 'stand' || d.pose === 'idle') return s.formation === 'testudo' ? 'stand' : this.men[i]!.idle;
    return this.rig.clips.has(d.pose) ? d.pose : 'stand';
  }

  private through(name: string, d: ManScene, m: ManMotion): number {
    const s = this.s, own = m.q[6], c = this.clip(name);
    if (name === 'march' || name === 'run' || name === 'low' || name === 'rout') return m.stride;
    if (name === 'melee' || name === 'thrust' || name === 'blow') {
      const sway = Math.sin(s.time * (2 + own) + own * 20);
      const at = d.strike >= 0 ? blowAt(d.strike, sway) : .06 + sway * .03;
      // In a thrust the arm is back at .75 and out at .25: half a turn on.
      return name === 'thrust' ? at + .5 : at;
    }
    if (name.startsWith('load')) {
      const p = reloadProgress(s.reload, s.reloadTotal);
      // Quick hands and slow hands; all are done when the unit is loaded.
      return Math.max(0, Math.min(1, p + groupOffset(d.group, s.variant) + (own - .5) * .12 * Math.sin(p * Math.PI)));
    }
    if (name.startsWith('fire')) return (s.time - s.volleyAt - m.q[8] * .2) / .45;
    if (name === 'charge') return m.stride;
    return c.loop ? own * 9 + s.time / (name === 'point' || name === 'guard' ? 3.2 + own * 2 : 7 + own * 5) : 0;
  }

  private write(k: number, now: number, before: number, blend: number, legRow: number, legW: number, tint: THREE.BufferAttribute | null, slot: number) {
    this.o.updateMatrix();
    this.mesh.setMatrixAt(k, this.o.matrix);
    this.rows.setXYZW(k, now, before, blend, legRow); this.legs.setX(k, legW);
    const c = this.mesh.instanceColor!;
    if (tint) c.setXYZ(k, tint.getX(slot), tint.getY(slot), tint.getZ(slot)); else c.setXYZ(k, 1, 1, 1);
  }

  /** Draw a living man. */
  man(i: number, d: ManScene, tint: THREE.BufferAttribute | null, slot: number) {
    const s = this.s, inp = this.inp, t = s.time;
    inp.x = d.x; inp.z = d.z; inp.face = d.face; inp.mounted = s.mounted; inp.routing = s.routing;
    inp.tight = s.onWall || (s.engaged && !s.routing);
    inp.free = !s.square && !s.engaged && (s.mounted || d.pose === 'march' || d.pose === 'stand');
    let man = this.men[i];
    if (!man) {
      const m = newMotion(inp, this.seed * 131 + i);
      man = this.men[i] = { m, at: t, clip: '', row: 0, old: 0, oldPitch: 0, oldFace: 0, since: -9, fade: .2, next: '', nextAt: 0, fell: 0,
        idle: 'idle' + Math.floor(m.q[5] * 2.999) };
    }
    const m = man.m;
    if (Math.abs(t - man.at) > .6) man.clip = ''; // battle skipped ahead: no fade from long ago
    man.fell = 0;
    stepMotion(m, inp, t - man.at, t); man.at = t;

    // Change of pose: he takes a moment to act on it, then moves into it.
    const want = this.choose(i, d, m);
    if (!man.clip) man.clip = want;
    else if (want !== man.clip) {
      if (want !== man.next) {
        man.next = want;
        const sharp = s.engaged || s.routing || /^(fire|aim)/.test(want) || /^(march|run)$/.test(want + man.clip);
        man.nextAt = t + quirk(m.seed + Math.floor(t), 9) * (sharp ? .05 : .32);
      }
      if (t >= man.nextAt) {
        man.old = man.row; man.oldPitch = leanAt(this.clip(man.clip), man.row);
        man.since = t; man.fade = /^fire/.test(want) ? .05 : s.engaged ? .16 : .26 + m.q[7] * .14;
        man.clip = want; man.next = '';
      }
    } else man.next = '';
    const c = this.clip(man.clip);
    man.row = rowAt(c, this.through(man.clip, d, m));
    const blend = ease(Math.max(0, Math.min(1, (t - man.since) / man.fade)));
    const pitch = lerp(man.oldPitch, leanAt(c, man.row), blend);

    const legs = s.mounted ? this.clip(m.gait) : this.paces[paceOf(m.swing)];
    const legRow = rowAt(legs, m.stride);
    // The ground under the drawn man, not under his exact spot.
    const off = Math.abs(m.x - d.x) + Math.abs(m.z - d.z);
    let y = d.y + bodyBob(m) * s.scale, slope = 0;
    if (off > .06 && !s.onWall) y += this.ground(m.x, m.z) - this.ground(d.x, d.z);
    if (s.mounted && !s.onWall) { // a horse stands along the hill, a man upright
      const fx = Math.sin(m.face), fz = -Math.cos(m.face);
      slope = Math.atan2(this.ground(m.x + fx, m.z + fz) - this.ground(m.x - fx, m.z - fz), 2) * .85;
    }
    const breath = Math.sin(t * 1.3 + m.seed) * .012 * (1 - m.legs);
    this.o.position.set(m.x + d.lungeX, y, m.z + d.lungeZ);
    this.o.rotation.set(pitch + m.pitch + horseRock(m) + slope + d.jolt, -m.face, m.roll + breath, 'YXZ');
    this.o.scale.setScalar(s.scale);
    this.write(this.n++, man.row, man.old, blend, legRow, m.legs, tint, slot);
  }

  /** A man on his way down. False once he is: the still body takes over.
   *  `lie` is that body's place, so the two match when they swap. */
  falling(i: number, x: number, y: number, z: number, lie: { facing: number; pitch: number; roll: number; lift: number },
          deadT: number, tint: THREE.BufferAttribute | null, slot: number): boolean {
    const man = this.men[i], t = this.s.time;
    if (!man || this.rig.mounted) return false;
    if (!man.fell) {
      if (deadT >= 1 || t - man.at > .6) return false; // he fell while nobody was looking
      man.fell = t; man.old = man.row;
      man.oldPitch = leanAt(this.clip(man.clip), man.row) + man.m.pitch; man.oldFace = man.m.face;
    }
    const age = t - man.fell;
    if (age < 0 || age >= FALL_TIME) return false;
    man.at = t;
    const k = fallAt(age), c = this.clip('die'), m = man.m, turn = ease(Math.min(1, age / .5));
    man.row = rowAt(c, age / FALL_TIME);
    // Carried on by his own stride, then to where the body lies.
    const carry = Math.min(1, age / FALL_TIME), dYaw = Math.atan2(Math.sin(lie.facing - man.oldFace), Math.cos(lie.facing - man.oldFace));
    this.o.position.set(lerp(m.x, x, ease(carry)), y + lie.lift * k, lerp(m.z, z, ease(carry)));
    this.o.rotation.set(lerp(man.oldPitch, lie.pitch, k), -(man.oldFace + dYaw * turn), lie.roll * k, 'YXZ');
    this.o.scale.setScalar(this.s.scale);
    this.write(this.n++, man.row, man.old, ease(Math.min(1, age / .18)), man.row, 0, tint, slot);
    return true;
  }

  /** Where he is drawn, for markers at his feet. */
  shown(i: number): ManMotion | null { return this.men[i]?.m ?? null; }
}
