// One jointed body per kit for close-up drawing. Every pose of the art rig is
// baked as a row of joint matrices in a small texture, and the graphics chip
// bends each man from it. So men in one regiment share a single draw call
// while each has his own pose, his own moment in it, and his own legs.
// Poses still come from art.ts (setPose / setGait): change them there.
import * as THREE from 'three';
import { buildHorse, buildSoldier, type Pose, type SoldierRig } from './art.ts';
import { kitSignature, type Kit } from './kits.ts';
import type { ReloadVariant } from './reload.ts';
import { applyStance, type Stance } from './woodland-stance.ts';

export interface Clip {
  /** First texture row, and frames in it (a loop has one more row, a copy
   *  of its first, so the chip can blend across the seam). */
  row: number; n: number; loop: boolean;
  /** Whole-body lean per row, applied by the CPU. */
  lean: Float32Array;
}
export interface CrowdRig {
  geometry: THREE.BufferGeometry;
  clips: Map<string, Clip>;
  texture: THREE.DataTexture;
  joints: number;
  mounted: boolean;
}

/** Leg swings baked for walking to running; the nearest is used. */
export const PACES = [.2, .32, .44, .56, .68, .8, .92];
export const paceOf = (swing: number) =>
  Math.max(0, Math.min(PACES.length - 1, Math.round((swing - PACES[0]) / (PACES[1] - PACES[0]))));

/** Texture row of a clip at 0..1 through it. */
export function rowAt(c: Clip, at: number): number {
  const t = c.loop ? at - Math.floor(at) : Math.max(0, Math.min(1, at));
  return c.row + t * (c.loop ? c.n : c.n - 1);
}
/** Whole-body lean at a row of that clip. */
export function leanAt(c: Clip, row: number): number {
  const last = c.lean.length - 1, r = Math.max(0, Math.min(last, row - c.row)), a = Math.floor(r);
  return c.lean[a] + (c.lean[Math.min(a + 1, last)] - c.lean[a]) * (r - a);
}

const TAU = Math.PI * 2;
interface Joint { mesh: THREE.Mesh; lower: boolean }
interface Shot { name: string; n: number; loop: boolean; pose: (t: number) => { root: THREE.Object3D; meshes: (THREE.Mesh | null)[] } }

const meshesOf = (o: THREE.Object3D) => {
  const out: THREE.Mesh[] = [];
  o.traverse(c => { if ((c as THREE.Mesh).isMesh) out.push(c as THREE.Mesh); });
  return out;
};
const under = (o: THREE.Object3D, name: string) => {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p.name === name) return true;
  return false;
};

/** Hips and knees of a man at a walk or run, `s`/`c` = sine/cosine of his
 *  stride. Same sign rule as art.ts: the standing foot moves back. */
function stepLegs(g: THREE.Object3D, ph: number, A: number) {
  const run = Math.max(0, (A - .4) / .5);
  for (const [side, off] of [['L', 0], ['R', Math.PI]] as const) {
    const s = Math.sin(ph + off), c = Math.cos(ph + off);
    const lift = Math.max(0, -c);                                          // foot is off the ground
    g.getObjectByName(`leg${side}.hip`)!.rotation.set(-s * A + lift * (.12 + run * .3), 0, side === 'L' ? .03 : -.03);
    g.getObjectByName(`leg${side}.knee`)!.rotation.x = -(.06 + run * .12) - lift * (.45 + A * 1.1);
  }
}

function bakeShots(kit: Kit, variant: ReloadVariant): { joints: Joint[]; shots: Shot[] } {
  const plain = buildSoldier(kit, { seed: 3 });
  const G = plain.group, at = (n: string) => G.getObjectByName(n)!;
  const drill = variant !== 'none' ? buildSoldier(kit, { seed: 3, reloadVariant: variant }) : null;
  const base = meshesOf(G);
  const isWeapon = (m: THREE.Mesh) => under(m, 'weapon');
  const joints: Joint[] = base.map(m => ({ mesh: m, lower: under(m, 'legL.hip') || under(m, 'legR.hip') }));
  // The loading rig shares the body; its own weapon (when it is another
  // one) and the ramrod, cartridge and so on are extra joints.
  let drillMap: (THREE.Mesh | null)[] = [];
  const extra: THREE.Mesh[] = [];
  if (drill) {
    const all = meshesOf(drill.group), props = all.filter(m => !m.visible && m.parent === drill.group);
    const body = all.filter(m => !isWeapon(m) && !props.includes(m)), arms = all.filter(isWeapon);
    const baseArms = base.filter(isWeapon);
    const same = arms.length === baseArms.length && arms.every((m, i) =>
      m.geometry.getAttribute('position').count === baseArms[i].geometry.getAttribute('position').count);
    let b = 0, w = 0;
    drillMap = base.map(m => isWeapon(m) ? (same ? arms[w++] : null) : body[b++]);
    extra.push(...(same ? [] : arms), ...props);
    for (const m of extra) joints.push({ mesh: m, lower: false });
  }
  const torso = at('socket:torso');
  /** Set a pose, then adjust it by hand. */
  const man = (fn: (t: number) => void) => (t: number) => {
    torso.rotation.set(0, 0, 0);
    for (const n of ['socket:torso', 'socket:head', 'armL.shoulder', 'armR.shoulder']) at(n).position.z = 0; // a stance moves these
    fn(t);
    return { root: G, meshes: [...base, ...extra.map(() => null)] };
  };
  const loop = (name: string, n: number, fn: (t: number) => void): Shot => ({ name, n, loop: true, pose: man(fn) });
  const still = (name: string, pose: Pose): Shot => ({ name, n: 1, loop: false, pose: man(() => plain.setPose(pose)) });

  const idle = (name: string, look: number, shift: number, fidget: number) => loop(name, 32, t => {
    plain.setPose('stand');
    const breath = Math.sin(t * TAU * 2), turn = Math.sin(t * TAU), rest = Math.sin(t * TAU + 1);
    torso.rotation.set(breath * .012, turn * .03, rest * shift * .5);
    const head = at('socket:head');
    // Look one way, hold, look the other: not a steady pendulum.
    head.rotation.y = look * Math.sign(turn) * Math.pow(Math.abs(turn), .45);
    head.rotation.x = -.05 * Math.max(0, Math.sin(t * TAU * 3));
    at('armL.shoulder').rotation.x += breath * .02 + fidget * Math.pow(Math.max(0, Math.sin(t * TAU + 2.6)), 6) * 1.1;
    at('armL.elbow').rotation.x += fidget * Math.pow(Math.max(0, Math.sin(t * TAU + 2.6)), 6) * 1.5;
    at('armR.shoulder').rotation.x += breath * .012;
    // Weight on one leg, the other knee slack.
    at('legL.knee').rotation.x = -Math.max(0, rest) * shift * 5; at('legL.hip').rotation.x = Math.max(0, rest) * shift * 2.5;
    at('legR.knee').rotation.x = -Math.max(0, -rest) * shift * 5; at('legR.hip').rotation.x = Math.max(0, -rest) * shift * 2.5;
  });
  /** Weapon up, waiting his turn: knees bent, shifting, small feints. */
  const ready = (name: string, pose: Pose) => loop(name, 32, t => {
    plain.setPose(pose);
    const a = Math.sin(t * TAU * 2), b = Math.sin(t * TAU + 1.2), feint = Math.pow(Math.max(0, Math.sin(t * TAU + 3)), 10);
    torso.rotation.set(-.05 + a * .012, b * .06 - feint * .12, 0);
    at('armR.shoulder').rotation.x += a * .035 + b * .03; at('armR.elbow').rotation.x += a * .03 - feint * .2;
    at('armL.shoulder').rotation.x += .35 + a * .03; at('armL.elbow').rotation.x = .7;
    at('socket:head').rotation.y = b * .22;
    at('legL.hip').rotation.x = .3 + b * .05; at('legL.knee').rotation.x = -.32 - b * .06;
    at('legR.hip').rotation.x = -.18 + b * .05; at('legR.knee').rotation.x = -.2 + b * .06;
  });
  /** At ease, crouched or on one knee (woodland-stance.ts), keeping watch. */
  const wary = (stance: Stance) => loop(stance, 32, t => {
    plain.setPose('stand'); applyStance(G, stance);
    const breath = Math.sin(t * TAU * 2), turn = Math.sin(t * TAU);
    torso.rotation.x += breath * .012; torso.rotation.y = turn * .05;
    at('socket:head').rotation.y = .6 * Math.sign(turn) * Math.pow(Math.abs(turn), .4);
    at('armL.shoulder').rotation.x += breath * .02; at('armR.shoulder').rotation.x += breath * .02;
  });
  const stride = (name: string, A: number, arms: number) => loop(name, 16, t => {
    plain.setPose('march', t * TAU / 7.5);
    const s = Math.sin(t * TAU), run = Math.max(0, (A - .4) / .5);
    stepLegs(G, t * TAU, A);
    torso.rotation.y = s * .07 * arms; torso.rotation.z = Math.cos(t * TAU) * .025;
    at('socket:head').rotation.y = -s * .03;
    at('armL.shoulder').rotation.x = s * (.3 + A * .6) * arms + run * .15;
    at('armL.elbow').rotation.x = .2 + run * 1.05;
  });

  const shots: Shot[] = [
    idle('idle0', .35, .035, 0), idle('idle1', .6, .05, 1), idle('idle2', .15, .03, 0),
    still('stand', 'stand'), ready('point', 'point'), ready('guard', 'aim'),
    stride('march', .44, 1), stride('run', .8, 1.15),
    ...PACES.map((A, i) => stride('legs' + i, A, 1)),
    wary('ease'), wary('crouch'), wary('kneel'),
    loop('low', 16, t => { plain.setPose('march', t * TAU / 7.5); stepLegs(G, t * TAU, .6); applyStance(G, 'run'); }),
    loop('rout', 16, t => { plain.setPose('rout', t * TAU / 11); stepLegs(G, t * TAU, .8);
      torso.rotation.y = Math.sin(t * TAU) * .12; at('socket:head').rotation.y = .5 * Math.max(0, Math.sin(t * TAU)); }),
    loop('melee', 24, t => { plain.setPose('melee', t * TAU / 7); torso.rotation.y = Math.sin(t * TAU) * .22; }),
    loop('thrust', 24, t => { plain.setPose('thrust', t * TAU / 6); torso.rotation.y = -Math.sin(t * TAU) * .16; }),
    { name: 'die', n: 16, loop: false, pose: man(t => {
      // Knees buckle, arms fly up, then the limbs settle as the fallen body.
      plain.setPose('fall');
      const give = Math.sin(Math.min(1, t * 1.25) * Math.PI), k = 1 - t;
      at('legL.hip').rotation.x += give * .9; at('legR.hip').rotation.x += give * .6;
      at('legL.knee').rotation.x = -give * 1.5; at('legR.knee').rotation.x = -give * 1.25;
      at('armL.shoulder').rotation.x -= k * 2.2; at('armR.shoulder').rotation.x += give * 1.1;
      at('socket:head').rotation.x = give * .5; torso.rotation.x = give * .16;
      at('weapon').rotation.z *= t;
    }) },
  ];
  if (drill) {
    const load = (name: string, n: number, pose: Pose, kneel: boolean, crewRole: number): Shot => {
      // The rig reads its loading options when built, so build one per use.
      const r = kneel || crewRole ? buildSoldier(kit, { seed: 3, reloadVariant: variant, kneel, crewRole }) : drill;
      const map = r === drill ? drillMap.concat(extra) : (() => {
        const from = meshesOf(drill.group), to = meshesOf(r.group);
        return drillMap.concat(extra).map(m => m && to[from.indexOf(m)]);
      })();
      return { name, n, loop: false, pose: t => { r.setPose(pose, pose === 'fire' ? t * .45 : t); return { root: r.group, meshes: map }; } };
    };
    const kinds: [string, boolean, number][] = variant === 'artillery'
      ? [0, 1, 2, 3].map(c => [String(c), false, c]) : variant === 'musket' || variant === 'rifle1877' ? [['', false, 0], ['k', true, 0]] : [['', false, 0]];
    for (const [tag, kneel, crew] of kinds) shots.push(load('load' + tag, 81, 'reload', kneel, crew),
      load('aim' + tag, 1, 'aim', kneel, crew), load('fire' + tag, 11, 'fire', kneel, crew));
  }
  return { joints, shots };
}

function bakeMounted(kit: Kit): { joints: Joint[]; shots: Shot[] } {
  const h = buildHorse(kit, { seed: 3 }), rider = h.rider as SoldierRig;
  const all = meshesOf(h.group), at = (n: string) => h.group.getObjectByName(n)!;
  const joints = all.map(m => ({ mesh: m, lower: !under(m, 'soldier') }));
  const leg = (i: number, hip: number, bend: number) => {
    at(`leg${i}.hip`).rotation.x = hip; at(`leg${i}.knee`).rotation.x = i < 2 ? -bend : bend * .85;
  };
  /** The horse at rest: breathing, ears down to graze a little, tail. */
  const rest = (t: number) => {
    h.setGait('stand');
    const s = Math.sin(t * TAU);
    at('neck').rotation.x = -.6 - .28 * Math.pow(Math.max(0, s), 3); at('neck').rotation.y = .12 * Math.sin(t * TAU + 1.3);
    at('tail').rotation.z = .3 * Math.sin(t * TAU * 3) * Math.max(0, Math.sin(t * TAU + 2));
    const paw = Math.pow(Math.max(0, Math.sin(t * TAU + 4)), 8);
    leg(0, paw * .45, paw * 1);
  };
  const sit = (pose: Pose, t: number) => {
    rider.setPose(pose, t);
    for (const [s, z] of [['L', .42], ['R', -.42]] as const) { // legs stay in the stirrups
      rider.group.getObjectByName(`leg${s}.hip`)!.rotation.set(1.15, 0, z);
      rider.group.getObjectByName(`leg${s}.knee`)!.rotation.x = -1.25;
    }
  };
  const shot = (name: string, n: number, loop: boolean, fn: (t: number) => void): Shot =>
    ({ name, n, loop, pose: t => { fn(t); return { root: h.group, meshes: all }; } });
  const gait = (name: string, A: number, bend: number, lag: number[]) => shot(name, 16, true, t => {
    rest(0); sit('seated', 0);
    lag.forEach((o, i) => { const p = (t + o) * TAU; leg(i, -Math.sin(p) * A, Math.max(0, -Math.cos(p)) * bend); });
    at('neck').rotation.x = -.6 + Math.sin(t * TAU * 2) * .05; at('neck').rotation.y = 0;
    at('tail').rotation.x = Math.PI + .5;
  });
  const riderIdle = (t: number) => {
    sit('seated', 0);
    rider.group.getObjectByName('socket:head')!.rotation.y = .5 * Math.sin(t * TAU + .7);
    rider.group.rotation.x = Math.sin(t * TAU * 2) * .012;
  };
  return { joints, shots: [
    shot('ride', 32, true, t => { rest(t); riderIdle(t); }),
    shot('charge', 16, true, t => {
      rest(0);
      const lance = ['lance', 'spear', 'pike'].includes(kit.weapon), s = Math.sin(t * TAU);
      sit(lance ? 'charge' : 'seated', 0);
      if (!lance) { // sabre high and pointing on, clear of the horse's neck
        rider.group.rotation.x = -.24;
        rider.group.getObjectByName('weapon')!.rotation.x -= .3 + s * .1;
        rider.group.getObjectByName('armR.shoulder')!.rotation.x += s * .07;
      }
      rider.group.position.y = Math.abs(s) * .03;
    }),
    shot('flee', 1, false, () => { rest(0); sit('seated', 0); rider.group.rotation.x = -.42; }),
    shot('blow', 24, true, t => { rest(0); sit('melee', t * TAU / 7);
      rider.group.getObjectByName('socket:torso')!.rotation.y = Math.sin(t * TAU) * .25; }),
    // Legs: 0 left fore, 1 right fore, 2 left hind, 3 right hind.
    gait('walk', .36, .55, [.25, .75, 0, .5]),
    gait('trot', .5, .95, [0, .5, .5, 0]),
    shot('gallop', 16, true, t => { rest(0); h.setGait('gallop', t * TAU / 14); sit('seated', 0); }),
  ] };
}

const cache = new Map<string, CrowdRig>();

export function crowdRig(kit: Kit, variant: ReloadVariant): CrowdRig {
  const key = kitSignature(kit) + ':' + variant;
  let rig = cache.get(key);
  if (rig) return rig;
  const { joints, shots } = kit.mounted ? bakeMounted(kit) : bakeShots(kit, variant);

  // One body in pieces, each piece in its own joint's space.
  const pos: number[] = [], nor: number[] = [], col: number[] = [], joint: number[] = [];
  joints.forEach(({ mesh, lower }, j) => {
    const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
    const p = g.getAttribute('position'), n = g.getAttribute('normal'), c = g.getAttribute('color');
    const tint = (mesh.material as THREE.MeshStandardMaterial).color;
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i));
      if (c) col.push(c.getX(i), c.getY(i), c.getZ(i)); else col.push(tint.r, tint.g, tint.b);
      joint.push(j * 2 + (lower ? 1 : 0));
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geometry.setAttribute('joint', new THREE.Float32BufferAttribute(joint, 1));

  const rows = shots.reduce((s, c) => s + c.n + (c.loop ? 1 : 0), 0), width = joints.length * 3;
  const data = new Uint16Array(rows * width * 4);
  const clips = new Map<string, Clip>();
  const half = THREE.DataUtils.toHalfFloat;
  let row = 0;
  for (const s of shots) {
    const count = s.n + (s.loop ? 1 : 0);
    const clip: Clip = { row, n: s.n, loop: s.loop, lean: new Float32Array(count) };
    for (let f = 0; f < count; f++, row++) {
      const { root, meshes } = s.pose(s.loop ? (f % s.n) / s.n : s.n > 1 ? f / (s.n - 1) : 0);
      // Lift the lean out of the joints, so legs that are walking and a body
      // that is fighting stay joined at the hip. Turn, height and size are
      // dropped, as flattenGroup() does for the shared poses; a man taking
      // aim keeps his barrel level.
      clip.lean[f] = /^(aim|fire)/.test(s.name) ? 0 : root.rotation.x;
      root.rotation.set(0, 0, 0); root.position.set(0, 0, 0); root.scale.set(1, 1, 1);
      root.updateMatrixWorld(true);
      meshes.forEach((m, j) => {
        if (!m || !m.visible) return; // stays zero: this piece is not in the picture
        const e = m.matrixWorld.elements;
        for (let r = 0; r < 3; r++) for (let k = 0; k < 4; k++)
          data[(row * width + j * 3 + r) * 4 + k] = half(e[k * 4 + r]);
      });
    }
    clips.set(s.name, clip);
  }
  const texture = new THREE.DataTexture(data, width, rows, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.minFilter = texture.magFilter = THREE.LinearFilter; // blends between frames
  texture.generateMipmaps = false; texture.needsUpdate = true;
  rig = { geometry, clips, texture, joints: joints.length, mounted: !!kit.mounted };
  cache.set(key, rig);
  return rig;
}

// ------------------------------------------------------------- the shader
const DECLARE = `
uniform highp sampler2D poses;
attribute float joint;
attribute vec4 poseRows; // now, before, blend between them, legs
attribute float legWeight;
mat4 poseOf(float j, float row) {
  vec2 size = vec2(textureSize(poses, 0));
  float y = (row + .5) / size.y, x = j * 3. + .5;
  vec4 a = textureLod(poses, vec2(x / size.x, y), 0.);
  vec4 b = textureLod(poses, vec2((x + 1.) / size.x, y), 0.);
  vec4 c = textureLod(poses, vec2((x + 2.) / size.x, y), 0.);
  return mat4(a.x, b.x, c.x, 0., a.y, b.y, c.y, 0., a.z, b.z, c.z, 0., a.w, b.w, c.w, 1.);
}`;
const BEND = `
float jointId = floor(joint * .5);
mat4 bend = poseOf(jointId, poseRows.x);
if (poseRows.z < .999) { mat4 old = poseOf(jointId, poseRows.y); bend = old + (bend - old) * poseRows.z; }
if (legWeight > .001 && mod(joint, 2.) > .5) { mat4 walk = poseOf(jointId, poseRows.w); bend = bend + (walk - bend) * legWeight; }`;

function bendable<M extends THREE.Material>(mat: M, texture: THREE.Texture, base: string): M {
  const before = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    before.call(mat, shader, renderer);
    shader.uniforms.poses = { value: texture };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${DECLARE}`)
      .replace('#include <batching_vertex>', `#include <batching_vertex>\n${BEND}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        objectNormal = mat3(bend) * objectNormal;`)
      .replace('#include <project_vertex>', `transformed = (bend * vec4(transformed, 1.)).xyz;
        #include <project_vertex>`);
  };
  mat.customProgramCacheKey = () => 'crowd:' + base;
  return mat;
}

const mats = new WeakMap<THREE.Texture, { body: THREE.Material; shadow: THREE.Material }>();
/** The kit's own material and its shadow, bent by the pose texture. */
export function crowdMaterials(rig: CrowdRig, body: THREE.Material): { body: THREE.Material; shadow: THREE.Material } {
  let m = mats.get(rig.texture);
  if (!m) {
    const copy = body.clone(); // clone() leaves the shader hook behind
    copy.onBeforeCompile = body.onBeforeCompile;
    m = { body: bendable(copy, rig.texture, body.customProgramCacheKey()),
      shadow: bendable(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), rig.texture, 'shadow') };
    mats.set(rig.texture, m);
  }
  return m;
}
