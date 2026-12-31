// Procedural troop art for battles-of-empires.
// Local space matches the game: soldier faces -Z, feet at y=0, ~1.95 tall
// before the game's 1.16 render scale. Older eras keep heroic proportions
// (big head/hat, wide coat block); c.1750 kits (era '1750', Issue #27) use
// natural build with a slightly large head, so gaps show between men in
// line and hats no longer merge into a black bar.
import * as THREE from 'three';
import { P, MAT, mergeParts, meshOf, shade, mulberry32, triCount, type Part } from './geo.ts';
import { KITS, SKIN_TONES, kitSignature, type Kit, type HatKind, type ShieldKind } from './kits.ts';
import { buildWeapon, type WeaponKind } from './equipment.ts';
import { applyStance, type Stance } from './woodland-stance.ts';
import { dressForearm, dressHead, dressShin, dressThigh, dressTorso, dressUpperArm } from './woodland-dress.ts';
import {
  HORSE_SEAT, flattenPainted, isLinear, isPainted, linearForearm, linearHat, linearHead, linearHorse,
  linearMusket, linearShin, linearSword, linearThigh, linearTorso, linearUpperArm, type Lod,
} from './troops18c.ts';
import { drill, type Limbs } from './drill18c.ts';
import type { ReloadVariant } from './reload.ts';
import { sampleReloadPose, presentPose, propsFor, type PoseState, type PropKind } from './reload-pose.ts';

export type Pose = 'stand' | 'idle' | 'march' | 'aim' | 'fire' | 'reload' | 'melee' | 'thrust' | 'point' | 'rout' | 'fall' | 'charge' | 'seated';

const STEEL = 0xb9bec6, STEEL_D = 0x8b929c, GOLD = 0xd8b95a, LEATHER = 0x5d4630, WOOD = 0x7a5a38;

// ---------------------------------------------------------------- hats
export function hatParts(kind: HatKind, color: number, facings: number): Part[] {
  switch (kind) {
    case 'galea': return [
      P.sphere(0.24, color, { y: 0.06, sy: 0.82 }, 12, 9),
      P.box(0.4, 0.05, 0.34, shade(color, 0.85), { y: -0.02, z: 0.14, rx: 0.5 }),       // neck guard
      P.box(0.44, 0.04, 0.2, shade(color, 0.9), { y: 0.1, z: -0.2, rx: -0.25 }),        // brow guard
      P.sphere(0.07, shade(color, 1.1), { y: 0.26 }),                                     // knob
    ];
    case 'galeaCrest': return [
      ...hatParts('galea', color, facings),
      P.box(0.56, 0.2, 0.07, 0xa82c26, { y: 0.34 }),                                      // transverse crest
      P.box(0.56, 0.07, 0.09, GOLD, { y: 0.23 }),
    ];
    case 'dacianCap': return [
      P.cone(0.23, 0.42, color, { y: 0.2, rz: 0.16, rx: -0.1 }, 10),
      P.torus(0.21, 0.05, shade(color, 0.8), { y: 0.02, rx: Math.PI / 2 }),
    ];
    case 'kettle': return [
      P.sphere(0.23, color, { y: 0.08, sy: 0.8 }, 12, 9),
      P.cyl(0.36, 0.38, 0.045, shade(color, 0.88), { y: 0.02 }, 14),                     // wide brim
    ];
    case 'greatHelm': return [
      P.cyl(0.24, 0.26, 0.46, color, { y: 0.1 }, 12),
      P.box(0.3, 0.045, 0.03, 0x1c1c20, { y: 0.16, z: -0.245 }),                         // eye slit
      P.box(0.045, 0.3, 0.03, 0x1c1c20, { y: 0.02, z: -0.25 }),
      P.cyl(0.27, 0.27, 0.06, GOLD, { y: 0.34 }, 12),
    ];
    case 'cap': return [
      P.sphere(0.23, color, { y: 0.07, sy: 0.78 }, 11, 8),
      P.torus(0.215, 0.045, shade(color, 0.75), { y: 0.0, rx: Math.PI / 2 }),
    ];
    case 'furCap': return [
      P.cyl(0.23, 0.25, 0.34, color, { y: 0.14, jitter: 0.25 }, 11),
      P.sphere(0.23, shade(color, 1.12), { y: 0.31, sy: 0.55, jitter: 0.25 }, 11, 8),
      P.sphere(0.055, 0xc93a30, { y: 0.16, z: -0.24 }),                                  // jewel/brooch
    ];
    case 'janissary': return [
      P.cyl(0.17, 0.21, 0.58, color, { y: 0.3 }, 11),                                    // tall bork
      P.box(0.2, 0.5, 0.05, shade(color, 0.92), { y: 0.08, z: 0.2, rx: 0.12 }),          // back flap
      P.torus(0.2, 0.05, GOLD, { y: 0.04, rx: Math.PI / 2 }),
      P.sphere(0.06, GOLD, { y: 0.62 }),
    ];
    case 'turban': return [
      P.sphere(0.26, color, { y: 0.1, sy: 0.8 }, 12, 9),
      P.torus(0.23, 0.075, shade(color, 0.9), { y: 0.05, rx: Math.PI / 2, rz: 0.15 }),
      P.cone(0.09, 0.24, facings, { y: 0.34 }, 8),
    ];
    case 'tricorn': { // cocked hat c.1750: three upturned brim panels, pale edging
      const parts: Part[] = [P.sphere(0.155, color, { y: 0.03, sy: 0.8 }, 7, 5)];
      const pts = [[0, -0.27], [-0.25, 0.15], [0.25, 0.15]];
      for (const [i, j] of [[0, 1], [1, 2], [2, 0]]) {
        const [ax, az] = pts[i], [bx, bz] = pts[j];
        const mx = (ax + bx) / 2, mz = (az + bz) / 2;
        const len = Math.hypot(bx - ax, bz - az), ry = -Math.atan2(bz - az, bx - ax);
        parts.push(P.box(len, 0.135, 0.03, color, { x: mx * .93, y: 0.075, z: mz * .93, ry }));
        parts.push(P.box(len, 0.02, 0.022, 0x7d745f, { x: mx * .93, y: 0.15, z: mz * .93, ry })); // hat edging
      }
      parts.push(P.box(0.07, 0.09, 0.03, facings, { x: -0.13, y: 0.14, z: -0.09, ry: 1.05 }));   // cockade
      return parts;
    }
    case 'mitre': return [ // tall cloth grenadier cap, front plate in facings colour
      P.cyl(0.05, 0.17, 0.42, color, { y: 0.22, z: -0.09, sz: 0.35 }, 7),
      P.cyl(0.165, 0.17, 0.09, color, { y: 0.02 }, 7),
      P.cone(0.15, 0.4, shade(color, .75), { y: 0.2, z: 0.02 }, 6),
      P.sphere(0.045, 0xe9e2cf, { y: 0.44, z: -0.05 }, 5, 4),                              // pompom
    ];
    case 'shako': return [
      P.cyl(0.21, 0.19, 0.36, color, { y: 0.2 }, 12),
      P.box(0.3, 0.04, 0.18, 0x1c1c20, { y: 0.05, z: -0.24 }),                           // peak
      P.sphere(0.06, GOLD, { y: 0.24, z: -0.2 }),
    ];
    case 'busby': return [
      P.cyl(0.22, 0.24, 0.38, color, { y: 0.2, jitter: 0.3 }, 11),
      P.box(0.16, 0.34, 0.05, facings, { x: 0.24, y: 0.02, rz: 0.1 }),                   // hanging bag
      P.sphere(0.06, GOLD, { y: 0.42 }),
    ];
    case 'cuirassHelm': return [
      P.sphere(0.24, color, { y: 0.08, sy: 0.85 }, 12, 9),
      P.box(0.07, 0.2, 0.52, shade(color, 0.8), { y: 0.3 }),                             // comb
      P.box(0.42, 0.05, 0.3, shade(color, 0.88), { y: 0.0, z: 0.16, rx: 0.45 }),
      P.box(0.36, 0.04, 0.16, shade(color, 0.92), { y: 0.08, z: -0.22, rx: -0.2 }),
    ];
    case 'kepi': return [
      P.cyl(0.22, 0.2, 0.26, color, { y: 0.16 }, 12),
      P.cyl(0.225, 0.225, 0.09, facings, { y: 0.06 }, 12),                               // red band
      P.box(0.3, 0.04, 0.18, 0x1c1c20, { y: 0.03, z: -0.24 }),
    ];
    case 'fez': return [
      P.cyl(0.19, 0.22, 0.34, color, { y: 0.2 }, 12),
      P.cyl(0.02, 0.02, 0.2, 0x26221e, { x: 0.16, y: 0.3, rz: 0.35 }, 6),                // tassel cord
      P.sphere(0.05, 0x26221e, { x: 0.2, y: 0.18 }),
    ];
    case 'hood': return [
      P.cone(0.27, 0.5, color, { y: 0.16, rx: 0.12 }, 11),
      P.torus(0.22, 0.05, shade(color, 0.8), { y: -0.02, rx: Math.PI / 2 }),
    ];
  }
}

// ---------------------------------------------------------------- shields
export function buildShield(kind: ShieldKind, color: number): THREE.Group {
  const g = new THREE.Group();
  if (kind === 'none') return g;
  const parts: Part[] = [];
  if (kind === 'scutum') {
    // curved shell, wings + boss + rim: the Roman wall
    parts.push(P.shell(0.85, 1.32, 0.95, color, { y: 0.68, z: 0.62, ry: Math.PI, jitter: 0.08 }));
    parts.push(P.shell(0.87, 0.1, 0.95, GOLD, { y: 1.32, z: 0.62, ry: Math.PI }));
    parts.push(P.shell(0.87, 0.1, 0.95, GOLD, { y: 0.05, z: 0.62, ry: Math.PI }));
    parts.push(P.sphere(0.13, GOLD, { y: 0.68, z: -0.24, sz: 0.55 }));
    for (const s of [-1, 1]) {
      parts.push(P.box(0.34, 0.09, 0.04, GOLD, { x: s * 0.22, y: 0.95, z: -0.2, rz: s * -0.5, ry: s * 0.35 }));
      parts.push(P.box(0.34, 0.09, 0.04, GOLD, { x: s * 0.22, y: 0.42, z: -0.2, rz: s * 0.5, ry: s * 0.35 }));
      parts.push(P.box(0.07, 0.5, 0.04, shade(color, 1.25), { x: s * 0.3, y: 0.68, z: -0.17, ry: s * 0.4 }));
    }
  } else if (kind === 'round') {
    parts.push(P.cyl(0.46, 0.46, 0.07, color, { y: 0.85, rx: Math.PI / 2, jitter: 0.1 }, 16));
    parts.push(P.torus(0.46, 0.035, shade(color, 0.7), { y: 0.85 }));
    parts.push(P.sphere(0.14, STEEL, { y: 0.85, z: -0.06, sz: 0.6 }));
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      parts.push(P.box(0.1, 0.34, 0.03, shade(color, 1.3),
        { x: Math.cos(a) * 0.27, y: 0.85 + Math.sin(a) * 0.27, z: -0.045, rz: a + Math.PI / 2 }));
    }
  } else if (kind === 'kite') {
    const shape = new THREE.Shape();
    shape.moveTo(-0.34, 0.55); shape.lineTo(0.34, 0.55); shape.lineTo(0.32, -0.1);
    shape.quadraticCurveTo(0.3, -0.55, 0, -0.85);
    shape.quadraticCurveTo(-0.3, -0.55, -0.32, -0.1); shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.07, bevelEnabled: false });
    parts.push({ geo, color, y: 0.95, z: -0.04, jitter: 0.06 });
    parts.push(P.box(0.13, 1.15, 0.04, 0xe8e2d2, { y: 0.82, z: -0.09 }));
    parts.push(P.box(0.56, 0.13, 0.04, 0xe8e2d2, { y: 1.18, z: -0.09 }));
    parts.push(P.sphere(0.09, GOLD, { y: 1.18, z: -0.12, sz: 0.6 }));
  } else if (kind === 'pavise') {
    parts.push(P.box(0.78, 1.42, 0.09, color, { y: 0.72, jitter: 0.14 }));
    parts.push(P.box(0.12, 1.42, 0.05, shade(color, 0.72), { y: 0.72, z: -0.06 }));
    parts.push(P.box(0.78, 0.16, 0.05, shade(color, 1.2), { y: 1.28, z: -0.06 }));
    parts.push(P.box(0.5, 0.5, 0.04, 0xe8e2d2, { y: 0.95, z: -0.07, rz: Math.PI / 4 }));
  }
  const m = meshOf(parts, MAT.vc, 31);
  m.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, flatShading: true, side: THREE.DoubleSide });
  g.add(m);
  return g;
}

// ---------------------------------------------------------------- body parts

// c.1750 coat (Issue #27): slim body, coat skirts with facings turnbacks,
// waistcoat panel, lapels, crossbelt + cartridge box + hide pack for foot,
// waist belt for horse, queue and neck stock. Trim is in large solid
// blocks (lapels/turnbacks/cuffs), never pale speckle, so regiments read
// as solid colour on an upright phone.
function torso1750(kit: Kit, coat: number): Part[] {
  const f = kit.facings, belt = 0xe6dcc0, p: Part[] = [];
  p.push(P.cyl(0.225, 0.185, 0.6, coat, { y: 0.32, sz: 0.68 }, 7));
  p.push(P.sphere(0.225, coat, { y: 0.6, sy: 0.42, sz: 0.68 }, 7, 5));                 // shoulders
  p.push(P.cyl(0.085, 0.1, 0.13, 0xefe8d8, { y: 0.7 }, 6));                           // neck stock
  if (!kit.mounted) p.push(P.cyl(0.19, 0.31, 0.46, shade(coat, 0.93), { y: -0.19, z: 0.03, sz: 0.74 }, 7)); // coat skirts
  else p.push(P.cyl(0.19, 0.28, 0.24, shade(coat, 0.93), { y: -0.08, z: 0.05, sz: 0.8 }, 7));
  p.push(P.box(0.13, 0.62, 0.03, kit.waistcoat ?? kit.legs, { y: 0.25, z: -0.148 })); // waistcoat
  for (const s of [-1, 1]) {
    p.push(P.box(0.065, 0.44, 0.03, f, { x: s * 0.115, y: 0.37, z: -0.142, rz: s * 0.1, ry: -s * 0.35 })); // lapels
    if (!kit.mounted) {
      p.push(P.box(0.09, 0.3, 0.03, f, { x: s * 0.2, y: -0.25, z: -0.14, rz: s * 0.25, ry: -s * 0.75 })); // turnbacks
      p.push(P.box(0.05, 0.3, 0.03, f, { x: s * 0.07, y: -0.25, z: 0.245, rz: s * 0.12, rx: -0.2 }));   // coat tails
    }
  }
  if (kit.crossbelt) {
    p.push(P.box(0.065, 0.74, 0.02, belt, { y: 0.3, z: -0.172, rz: 0.55 }));           // crossbelt, front
    p.push(P.box(0.065, 0.7, 0.02, belt, { y: 0.33, z: 0.158, rz: -0.55 }));           // crossbelt, back
    p.push(P.box(0.2, 0.16, 0.09, 0x2a211a, { x: 0.17, y: -0.03, z: 0.21 }));          // cartridge box
    p.push(P.box(0.3, 0.27, 0.15, 0x54391f, { x: -0.02, y: 0.4, z: 0.22, jitter: 0.12 })); // hide pack
    p.push(P.box(0.31, 0.09, 0.16, 0x6e6048, { x: -0.02, y: 0.55, z: 0.22 }));         // pack flap
  } else {
    p.push(P.box(0.4, 0.06, 0.3, belt, { y: 0.06 }));                                  // waist belt
  }
  p.push(P.cyl(0.025, 0.035, 0.24, 0x4a3524, { y: 0.66, z: 0.17 }, 5));                // queue
  if (kit.armor === 'cuirass')
    p.push(P.cyl(0.235, 0.2, 0.46, 0x3b3f45, { y: 0.36, sz: 0.72 }, 7));               // dark cuirass over coat
  if (kit.commander)
    p.push(P.box(0.08, 0.8, 0.02, 0xc9a24b, { y: 0.3, z: -0.18, rz: -0.55 }));         // gold sash
  return p;
}
function torsoParts(kit: Kit, coat: number): Part[] {
  if (kit.dress) return dressTorso(kit.dress, kit.dressRole ?? 'warrior');
  if (kit.era === '1750') return torso1750(kit, coat);
  const parts: Part[] = [];
  const f = kit.facings;
  // coat body: wide shoulders tapering to waist, skirt flare below belt
  parts.push(P.taper(0.64, 0.5, 0.62, coat, { y: 0.31, sz: 0.62, jitter: 0.05 }));
  parts.push(P.taper(0.52, 0.66, 0.34, shade(coat, 0.94), { y: -0.14, sz: 0.66, jitter: 0.05 })); // skirt/tunic
  parts.push(P.box(0.54, 0.11, 0.36, LEATHER, { y: 0.02 }));                                        // belt
  parts.push(P.box(0.14, 0.09, 0.04, GOLD, { y: 0.02, z: -0.19 }));                                 // buckle
  if (kit.armor === 'lorica') {
    for (let i = 0; i < 4; i++)
      parts.push(P.taper(0.68 - i * 0.015, 0.7 - i * 0.015, 0.13, i % 2 ? STEEL_D : STEEL,
        { y: 0.52 - i * 0.14, sz: 0.66 }));
    parts.push(P.box(0.5, 0.1, 0.4, LEATHER, { y: -0.3 }));                                         // pteruges base
    for (let i = -2; i <= 2; i++)
      parts.push(P.box(0.09, 0.26, 0.04, shade(LEATHER, 1.15), { x: i * 0.11, y: -0.42, z: -0.18 }));
  } else if (kit.armor === 'mail') {
    parts.push(P.taper(0.67, 0.54, 0.6, 0x7d848e, { y: 0.32, sz: 0.64, jitter: 0.22 }));
    parts.push(P.taper(0.55, 0.64, 0.3, 0x6e757f, { y: -0.12, sz: 0.66, jitter: 0.22 }));
  } else if (kit.armor === 'plate' || kit.armor === 'cuirass') {
    const pc = kit.armor === 'cuirass' ? 0xcdd2da : STEEL;
    parts.push(P.sphere(0.36, pc, { y: 0.34, sx: 0.95, sy: 1.05, sz: 0.62 }, 12, 10));               // breastplate
    parts.push(P.box(0.05, 0.55, 0.05, shade(pc, 0.82), { y: 0.34, z: -0.22 }));                    // central ridge
    parts.push(P.torus(0.3, 0.045, GOLD, { y: 0.58, rx: Math.PI / 2, sz: 0.7 }));                   // gorget trim
    for (const s of [-1, 1])
      parts.push(P.sphere(0.17, pc, { x: s * 0.36, y: 0.56, sy: 0.8 }, 10, 8));                     // pauldrons
  } else if (kit.armor === 'coat') {
    for (const s of [-1, 1])
      parts.push(P.box(0.17, 0.5, 0.05, f, { x: s * 0.14, y: 0.34, z: -0.2, rz: s * 0.18 }));       // lapels
    for (let i = 0; i < 4; i++)
      parts.push(P.sphere(0.035, GOLD, { y: 0.5 - i * 0.13, z: -0.215 }));
    parts.push(P.box(0.4, 0.1, 0.34, f, { y: 0.63 }));                                              // collar
  }
  if (kit.crossbelt) {
    parts.push(P.box(0.13, 0.85, 0.04, 0xf2ecdc, { y: 0.3, z: -0.215, rz: 0.62 }));                 // white crossbelt
    parts.push(P.box(0.2, 0.24, 0.1, 0x2b2620, { x: 0.3, y: -0.02, z: 0.12 }));                     // cartridge box
  }
  if (kit.cloak !== undefined) {
    parts.push(P.taper(0.55, 0.85, 1.05, kit.cloak, { y: 0.05, z: 0.3, sz: 0.34, rx: 0.1, jitter: 0.08 }));
    parts.push(P.torus(0.26, 0.07, shade(kit.cloak, 1.5), { y: 0.62, rx: Math.PI / 2, sz: 0.75 })); // fur collar
  }
  // sash for hajduk / janissary flavor
  if (kit.id === 'hajduk' || kit.id === 'janissary')
    parts.push(P.box(0.56, 0.16, 0.38, kit.id === 'hajduk' ? 0xa82c26 : 0xc9a24b, { y: 0.1, rz: 0.06 }));
  return parts;
}

const SHOULDER_X = 0.235;
function armMesh(kit: Kit, coat: number, skin: number, side: 1 | -1, lod: Lod = 1): { shoulder: THREE.Group; elbow: THREE.Group; hand: THREE.Group } {
  const slim = kit.era === '1750', linear = isLinear(kit);
  const shoulder = new THREE.Group();
  const upper = linear ? linearUpperArm(lod) : meshOf(kit.dress ? dressUpperArm() : slim ? [
    P.cyl(0.085, 0.07, 0.36, coat, { y: -0.16 }, 6),
    P.sphere(0.09, coat, {}, 6, 4),
  ] : [
    P.cyl(0.105, 0.09, 0.36, coat, { y: -0.16, jitter: 0.05 }, 8),
    P.sphere(0.13, coat, { y: 0.0 }, 9, 7),
  ]);
  shoulder.add(upper);
  const elbow = new THREE.Group();
  elbow.position.y = -0.34;
  const fore = linear ? linearForearm(lod) : meshOf(kit.dress ? dressForearm(kit.dressRole ?? 'warrior') : slim ? [
    P.cyl(0.068, 0.06, 0.28, coat, { y: -0.13 }, 6),
    P.cyl(0.095, 0.088, 0.14, kit.facings, { y: -0.27 }, 6),                                        // cuff in facings
    P.cyl(0.05, 0.05, 0.08, 0xefe8d8, { y: -0.36 }, 5),                                             // shirt cuff
    P.sphere(0.06, skin, { y: -0.42, sz: 1.2 }, 5, 4),                                              // hand
  ] : [
    P.cyl(0.085, 0.075, 0.32, coat, { y: -0.14 }, 8),
    P.cyl(0.11, 0.1, 0.13, kit.facings, { y: -0.3 }, 9),                                            // cuff
    P.sphere(0.085, skin, { y: -0.42, sz: 1.15 }, 8, 7),                                            // hand
  ]);
  elbow.add(fore);
  const hand = new THREE.Group();
  hand.position.y = -0.44;
  elbow.add(hand);
  shoulder.add(elbow);
  // 1750 shoulders sit on the slim torso; hand-to-weapon distances in the
  // reload/aim poses are pinned by tests/uniforms-1750.test.mjs.
  shoulder.position.set(side * (linear ? SHOULDER_X : slim ? 0.29 : 0.37), linear ? 1.43 : 1.46, 0);
  shoulder.rotation.z = side * -0.12;
  return { shoulder, elbow, hand };
}

function legMesh(kit: Kit, side: 1 | -1, lod: Lod = 1): { hip: THREE.Group; knee: THREE.Group } {
  const slim = kit.era === '1750', linear = isLinear(kit);
  const hip = new THREE.Group();
  const boot = kit.armor === 'plate' || kit.armor === 'cuirass' ? STEEL_D : 0x33291f;
  const thigh = linear ? linearThigh(lod) : meshOf(kit.dress ? dressThigh() : slim ? [
    P.cyl(0.105, 0.078, 0.44, kit.legs, { y: -0.2 }, 6),
  ] : [
    P.cyl(0.125, 0.1, 0.42, kit.legs, { y: -0.2, jitter: 0.05 }, 8),
  ]);
  hip.add(thigh);
  const knee = new THREE.Group();
  knee.position.y = -0.42;
  const shin = linear ? linearShin(kit, side, lod) : meshOf(kit.dress ? dressShin() : slim ? [
    // foot: pale gaiter with dark garter; mounted: tall black boot
    P.cyl(0.078, 0.052, 0.4, kit.mounted ? 0x1f1813 : 0xe6e0d0, { y: -0.18 }, 6),
    P.cyl(0.08, 0.08, 0.03, 0x241c16, { y: -0.01 }, 6),
    P.box(0.095, 0.08, 0.25, 0x1f1813, { y: -0.385, z: -0.06 }),                                    // shoe, toe -Z
  ] : [
    P.cyl(0.095, 0.08, 0.38, kit.mounted ? 0x2e2620 : kit.legs, { y: -0.17 }, 8),                   // boot top if mounted
    P.box(0.15, 0.09, 0.3, boot, { y: -0.38, z: -0.06 }),                                           // foot, toe -Z
  ]);
  knee.add(shin);
  hip.add(knee);
  hip.position.set(side * (linear ? 0.1 : slim ? 0.105 : 0.15), 0.84, 0);
  return { hip, knee };
}

export interface SoldierRig {
  group: THREE.Group;
  kit: Kit;
  setPose: (pose: Pose, t?: number) => void;
  /** Named attachment points (asset skeleton contract,
   *  docs/ASSET_SKELETON.md). head carries the hat mesh; handR the
   *  weapon; shieldMount the shield group (null when shield 'none');
   *  torso the uniform/armor mesh. Node names mirror these keys, so
   *  getObjectByName('socket:handR') works on any rig. */
  sockets: {
    head: THREE.Group;
    torso: THREE.Mesh;
    handL: THREE.Group;
    handR: THREE.Group;
    shieldMount: THREE.Group | null;
  };
}

export interface SoldierOpts {
  pose?: Pose; seed?: number; variant?: number;
  /** Reload-cycle variant (Lane H): swaps in the era-correct weapon and
   *  drives aim/fire/reload from the reload-pose timelines. */
  reloadVariant?: ReloadVariant;
  /** Front-rank kneel (1700s line infantry reload/present). */
  kneel?: boolean;
  /** Gun-crew role 0-3 for the artillery variant. */
  crewRole?: number;
  /** Detail level, 0 close to 2 far (troops18c.ts kits only). */
  lod?: Lod;
}
const VARIANT_WEAPON: Partial<Record<ReloadVariant, WeaponKind>> = {
  musket: 'musket', rifle1877: 'rifle', arquebus: 'arquebus', handgun: 'handCannon',
  crossbow: 'crossbow', longbow: 'longbow', bow: 'bow', artillery: 'rammer', thrown: 'pilum',
};
export function buildSoldier(kit: Kit, opts: SoldierOpts = {}): SoldierRig {
  const rng = mulberry32(opts.seed ?? 42);
  const linear = isLinear(kit), lod = opts.lod ?? 1;
  const variant = opts.variant ?? rng();
  const coat = shade(kit.coat, 0.88 + variant * 0.24);
  const skin = SKIN_TONES[Math.floor(rng() * SKIN_TONES.length)];
  const g = new THREE.Group();

  g.name = 'soldier';
  const torso = linear ? linearTorso(kit, lod) : meshOf(torsoParts(kit, coat), MAT.vc, 11);
  torso.name = 'socket:torso';
  torso.position.y = 0.86;
  g.add(torso);

  const headG = new THREE.Group();
  headG.name = 'socket:head';
  headG.position.y = 1.66;
  const headParts: Part[] = kit.dress ? dressHead(kit.dress, kit.dressRole ?? 'warrior') : kit.era === '1750' ? [
    // natural head, slightly large; hair mass behind, queue on the torso
    P.sphere(0.135, skin, { sy: 1.2 }, 7, 6),
    P.sphere(0.145, 0x6d5842, { y: 0.03, z: 0.03, sy: 1.02 }, 7, 5),
    P.box(0.035, 0.06, 0.05, shade(skin, 0.9), { y: -0.01, z: -0.135 }),                            // nose
    P.box(0.026, 0.02, 0.02, 0x241d18, { x: -0.05, y: 0.03, z: -0.122 }),                           // eyes
    P.box(0.026, 0.02, 0.02, 0x241d18, { x: 0.05, y: 0.03, z: -0.122 }),
  ] : [
    P.sphere(0.21, skin, { sy: 1.08 }, 12, 10),
    P.box(0.07, 0.1, 0.07, shade(skin, 0.92), { y: -0.03, z: -0.2 }),                               // nose
    P.box(0.045, 0.045, 0.03, 0x241d18, { x: -0.075, y: 0.04, z: -0.19 }),                          // eyes
    P.box(0.045, 0.045, 0.03, 0x241d18, { x: 0.075, y: 0.04, z: -0.19 }),
  ];
  if (kit.id === 'vlad' || kit.id === 'stephen' || kit.id === 'hajduk' || kit.id === 'falxman')
    headParts.push(P.sphere(0.17, 0x2c2119, { y: -0.13, z: -0.07, sy: 0.85, sz: 0.8 }, 10, 8));      // beard
  const head = linear ? linearHead(kit, lod) : meshOf(headParts, MAT.vcSmooth, 13);
  head.name = 'head';
  headG.add(head);
  const hat = linear ? linearHat(kit, lod) : meshOf(kit.dress ? [] : hatParts(kit.hat, kit.hatColor, kit.facings), MAT.vc, 17);
  hat.name = 'hat';
  hat.position.y = 0.1;
  headG.add(hat);
  g.add(headG);

  const armL = armMesh(kit, coat, skin, -1, lod);
  const armR = armMesh(kit, coat, skin, 1, lod);
  armL.shoulder.name = 'armL.shoulder'; armL.elbow.name = 'armL.elbow';
  armL.hand.name = 'socket:handL';
  armR.shoulder.name = 'armR.shoulder'; armR.elbow.name = 'armR.elbow';
  armR.hand.name = 'socket:handR';
  g.add(armL.shoulder, armR.shoulder);
  const legL = legMesh(kit, -1, lod);
  const legR = legMesh(kit, 1, lod);
  legL.hip.name = 'legL.hip'; legL.knee.name = 'legL.knee';
  legR.hip.name = 'legR.hip'; legR.knee.name = 'legR.knee';
  g.add(legL.hip, legR.hip);

  const weaponKind = (opts.reloadVariant && VARIANT_WEAPON[opts.reloadVariant]) || kit.weapon;
  const weapon = linear && (weaponKind === 'musket' || weaponKind === 'rifle') ? linearMusket(lod, !kit.mounted && kit.weapon === 'musket')
    : linear && (weaponKind === 'sword' || weaponKind === 'saber') ? linearSword(lod)
    : buildWeapon(weaponKind, !kit.dress); // no bayonets on trade guns
  weapon.name = 'weapon';
  if (weaponKind === 'falx') weapon.scale.setScalar(1.4);
  if (weaponKind === 'gladius' || weaponKind === 'saber') weapon.scale.setScalar(1.2);
  armR.hand.add(weapon);
  // Reload hand props (ramrod, cartridge, bolt, arrow...), body-space,
  // hidden unless the current reload phase calls for them.
  const propMeshes = new Map<PropKind, THREE.Object3D>();
  if (opts.reloadVariant && opts.reloadVariant !== 'none') {
    const mk = (parts: Part[]) => { const m = meshOf(parts, MAT.vc, 23); m.visible = false; g.add(m); return m; };
    propMeshes.set('ramrod', mk([P.cyl(.011, .011, .85, 0xc8ccd2, {}, 6),
      P.cyl(.02, .014, .07, 0xc9a227, { y: .45 }, 7)]));
    propMeshes.set('cartridge', mk([P.cyl(.028, .032, .17, 0xf2ecdc, {}, 8)]));
    propMeshes.set('flask', mk([P.cone(.07, .24, 0x7a5a38, { rx: Math.PI }, 9),
      P.cyl(.02, .02, .07, 0xc9a227, { y: .15 }, 7)]));
    propMeshes.set('ball', mk([P.sphere(.13, 0x2b2b30, {}, 11, 9)]));
    propMeshes.set('bolt', mk([P.cyl(.013, .015, .55, 0xb08c58, {}, 7),
      P.cone(.028, .1, 0xb9bec6, { y: .32 }, 7),
      P.box(.08, .1, .01, 0xe9dcbc, { y: -.22 })]));
    propMeshes.set('arrow', mk([P.cyl(.011, .013, .85, 0xb08c58, {}, 7),
      P.cone(.024, .09, 0xb9bec6, { y: .47 }, 7),
      P.box(.09, .12, .01, 0xe9dcbc, { y: -.36 })]));
    propMeshes.set('match', mk([P.cyl(.012, .012, .4, 0x5d4630, {}, 6),
      P.sphere(.028, 0xff7a30, { y: .21 }, 8, 6)]));
  }

  let shield: THREE.Group | null = null;
  if (kit.shield !== 'none') {
    shield = buildShield(kit.shield, kit.shieldColor);
    shield.name = 'socket:shield';
    shield.position.set(-0.46, 0.02, -0.3);
    shield.rotation.y = 0.22;
    g.add(shield);
  }
  if (kit.scale) g.scale.setScalar(kit.scale);

  // Musket men of the 1700s: the drill places the musket and solves the arms.
  const limbs: Limbs | null = linear && !kit.mounted && (weaponKind === 'musket' || weaponKind === 'rifle')
    ? { g, torso, head: headG, weapon, armL, armR, legL, legR } : null;
  const rig: SoldierRig = {
    group: g, kit,
    sockets: {
      head: headG, torso, handL: armL.hand, handR: armR.hand,
      shieldMount: shield,
    },
    setPose(pose: Pose, t = 0) {
      // reset
      g.rotation.set(0, 0, 0); g.position.y = 0;
      armL.shoulder.rotation.set(0, 0, 0.12); armR.shoulder.rotation.set(0, 0, -0.12);
      armL.elbow.rotation.set(-0.15, 0, 0); armR.elbow.rotation.set(-0.15, 0, 0);
      legL.hip.rotation.set(0, 0, 0.03); legR.hip.rotation.set(0, 0, -0.03);
      legL.knee.rotation.set(0, 0, 0); legR.knee.rotation.set(0, 0, 0);
      weapon.rotation.set(0, 0, 0); weapon.position.set(0, 0, 0);
      if (weapon.parent !== armR.hand) armR.hand.add(weapon);
      for (const m of propMeshes.values()) m.visible = false;
      torso.position.y = 0.86; headG.position.y = 1.66;
      armL.shoulder.position.y = armR.shoulder.position.y = linear ? 1.43 : 1.46;
      legL.hip.position.y = 0.84; legR.hip.position.y = 0.84;
      headG.rotation.set(0, 0, 0);
      const gun = weaponKind === 'musket' || weaponKind === 'rifle' || weaponKind === 'handgun' ||
        weaponKind === 'arquebus' || weaponKind === 'handCannon';
      const bladed = kit.weapon === 'saber' || kit.weapon === 'sword' ||
        kit.weapon === 'gladius' || kit.weapon === 'falx' || kit.weapon === 'axe';
      // Weapon orientation convention (round 2 fix - Ian: "swords are backwards"):
      // weapons are built blade-up along +Y, flat width along X, soldier faces -Z.
      // A blade angle A is the total X-rotation of the blade axis in body space:
      // A=0 blade up, A=-PI/2 point forward (-Z), A=+0.5 up-back (raised guard),
      // A=-2.1 down-forward (end of a chop). The arm chain contributes
      // B = shoulder.x + elbow.x, so the grip rotation is A-B. The extra
      // rotation.y = PI/2 (Euler XYZ composes Rx*Ry) rolls the blade flat into
      // the swing plane so the cutting edge (+X local: saber convex edge, falx
      // inner hook) leads the swing instead of pointing sideways.
      const setBlade = (A: number) => {
        const B = armR.shoulder.rotation.x + armR.elbow.rotation.x;
        weapon.rotation.set(A - B, Math.PI / 2, 0);
      };
      // Reload-cycle poses (Lane H): aim/fire/reload for a missile variant
      // come from the reload-pose timelines, sampled at cycle progress
      // (reload: t = 0..1 of the actual timer; fire: t = seconds since
      // the shot, recoil decay; aim: the present/hold end state).
      const rv = opts.reloadVariant;
      if (rv && rv !== 'none' && (pose === 'reload' || pose === 'aim' || pose === 'fire')) {
        const role = opts.crewRole ?? 0;
        const shift = opts.kneel ? -0.37 : 0;
        let st: PoseState;
        let propP = -1;
        if (pose === 'reload') { st = sampleReloadPose(rv, t, role); propP = t; }
        else if (pose === 'aim') st = presentPose(rv, role);
        else {
          st = presentPose(rv, role);
          const k = Math.exp(-t * 9); // recoil kick, decays over ~0.45 s
          if (rv === 'longbow' || rv === 'bow') st = sampleReloadPose(rv, .04 + (1 - k) * .04, role);
          else if (rv !== 'artillery' && rv !== 'thrown') {
            st.w[2] += k * .13; st.w[1] += k * .045; st.w[3] += k * .2; // back + muzzle rise
            st.lean -= k * .07; st.head[0] += k * .06;
          } else st.lean -= k * .05;
        }
        torso.position.y += shift; headG.position.y += shift;
        armL.shoulder.position.y += shift; armR.shoulder.position.y += shift;
        legL.hip.position.y += shift; legR.hip.position.y += shift;
        g.add(weapon); // body-space: butt grounded / barrel level exactly
        weapon.position.set(st.w[0], st.w[1] + shift * (1 - st.grounded), st.w[2]);
        weapon.rotation.set(st.w[3], st.w[4], st.w[5]);
        armL.shoulder.rotation.set(st.armL[0], 0, st.armL[1]); armL.elbow.rotation.x = st.armL[2];
        armR.shoulder.rotation.set(st.armR[0], 0, st.armR[1]); armR.elbow.rotation.x = st.armR[2];
        headG.rotation.set(-st.head[0], st.head[1], 0); // pitch down = -x in rig space
        g.rotation.set(-st.lean, st.yaw, 0); // lean forward = -x (faces -Z)
        if (opts.kneel) {
          legL.hip.rotation.x = 1.35; legL.knee.rotation.x = -1.35; // foot planted forward
          legR.hip.rotation.x = -0.3; legR.knee.rotation.x = -1.3;  // knee down, shin back
        } else {
          legL.hip.rotation.x = st.legL[0]; legL.knee.rotation.x = st.legL[1];
          legR.hip.rotation.x = st.legR[0]; legR.knee.rotation.x = st.legR[1];
        }
        if (propP >= 0) for (const prop of propsFor(rv, propP, role)) {
          const m = propMeshes.get(prop.kind);
          if (!m) continue;
          m.visible = true;
          const drop = opts.kneel && prop.kind !== 'ramrod' ? shift * .7 : 0;
          m.position.set(prop.pos[0], prop.pos[1] + drop, prop.pos[2]);
          m.rotation.set(prop.rot[0], prop.rot[1], prop.rot[2]);
        }
        if (shield) shield.visible = true;
        if (limbs) {
          const rod = propMeshes.get('ramrod'), round = propMeshes.get('cartridge');
          if (rod?.visible) rod.position.y += (opts.kneel ? shift * .1 : 0) - .1;
          const held = rod?.visible ? rod : round?.visible ? round : null;
          drill(limbs, pose, t, st, opts.kneel, held);
        }
        return;
      }
      switch (pose) {
        case 'stand':
          if (gun) { armR.shoulder.rotation.x = 0.25; weapon.rotation.z = 0.12; }                    // shouldered
          else if (kit.weapon === 'falx') {
            armR.shoulder.rotation.x = 2.55; armR.elbow.rotation.x = 0.45;
            setBlade(0.55);                                                                          // hook raised, curving forward
          }
          else if (bladed) setBlade(0.4);                                                            // blade up, slight back tilt
          else if (kit.weapon === 'bow') { armL.shoulder.rotation.x = 0.5; weapon.rotation.z = 0.2; }
          else if (kit.weapon === 'pike') { // upright, butt grounded, slight forward rake
            weapon.rotation.x = -0.06; armL.shoulder.rotation.x = 0.35;
          }
          break;
        case 'idle': {
          const br = Math.sin(t * 1.7) * 0.03;
          armL.shoulder.rotation.x = br; armR.shoulder.rotation.x = gun ? 0.25 : -br;
          headG.rotation.y = Math.sin(t * 0.45) * 0.22;
          if (gun) { weapon.rotation.x = -0.1; weapon.position.y = 0.6; }
          else if (kit.weapon === 'pike') { weapon.rotation.x = -0.06 + br; armL.shoulder.rotation.x = 0.35; }
          else if (bladed) setBlade(0.4 + br);
          g.position.y = Math.abs(Math.sin(t * 1.7)) * 0.012;
          break;
        }
        case 'point':
          armR.shoulder.rotation.set(1.5, 0, -0.15); armR.elbow.rotation.x = 0.05;
          setBlade(-Math.PI / 2);                                                                    // point forward, edge down
          headG.rotation.y = -0.15;
          break;
        case 'fire':
          // aim pose + recoil kick (t = seconds since shot, decays)
          armL.shoulder.rotation.set(1.25, 0, 0.45); armL.elbow.rotation.x = 0.5;
          armR.shoulder.rotation.set(1.05, 0, -0.35); armR.elbow.rotation.x = 0.9;
          weapon.rotation.x = -Math.PI / 2 - 1.95 + 0.04 + Math.exp(-t * 9) * 0.22;
          weapon.position.set(-0.18, 0.32 + Math.exp(-t * 9) * 0.05, -0.1 + Math.exp(-t * 9) * 0.12);
          headG.rotation.y = 0.35;
          g.rotation.y = 0.3; g.rotation.x = Math.exp(-t * 9) * 0.05;
          break;
        case 'thrust': {
          const s = Math.sin(t * 6);
          armR.shoulder.rotation.x = 1.35 + s * 0.35;
          armR.elbow.rotation.x = 0.25 - s * 0.2;
          armL.shoulder.rotation.x = 0.9 - s * 0.3;
          setBlade(-Math.PI / 2);                                                                    // point stays forward all cycle
          legL.hip.rotation.x = 0.5; legR.hip.rotation.x = -0.4;
          g.rotation.x = -0.12 - Math.max(0, s) * 0.08;
          break;
        }
        case 'march': {
          // Locomotion phase (round 2 fix - Ian: "march in reverse"): soldier
          // faces -Z and travels -Z. Hip angle theta>0 swings the foot forward
          // (-Z). During stance the foot must travel BACKWARD (+Z) relative to
          // the body, so theta decreases through zero: theta = -A*sin(wt).
          // Knee flexes (shin back, negative x) during the forward swing.
          // Stride: A=0.62, leg ~0.84 -> ~1.96 units/cycle at w=7.5 -> the
          // body must translate ~2.34 units/s to match (no moonwalking).
          const ph = t * 7.5, s = Math.sin(ph), c = Math.cos(ph);
          legL.hip.rotation.x = -s * 0.62; legR.hip.rotation.x = s * 0.62;
          legL.knee.rotation.x = -Math.max(0, -c) * 0.75;
          legR.knee.rotation.x = -Math.max(0, c) * 0.75;
          armL.shoulder.rotation.x = s * 0.55;                                                       // counter-swing vs left leg
          armR.shoulder.rotation.x = gun ? 0.25 : -s * 0.55;
          g.position.y = 0.02 + Math.abs(c) * 0.045;                                                 // high at passing, low at double support
          if (gun) { weapon.rotation.x = -0.12; weapon.position.y = 0.62; } // shouldered, barrel above head
          else if (kit.weapon === 'falx') {
            armR.shoulder.rotation.x = 2.55; armR.elbow.rotation.x = 0.45;
            setBlade(0.55 + s * 0.06);
          }
          else if (bladed) setBlade(0.45 + s * 0.08);                                                // carried blade-up
          else if (kit.weapon === 'pike') { // slope arms: shaft near-vertical, bobbing with stride
            weapon.rotation.x = -0.14 + s * 0.05; armR.shoulder.rotation.x = -0.15;
            armL.shoulder.rotation.x = 0.4;
          }
          break;
        }
        case 'aim':
          if (kit.weapon === 'bow') {
            armL.shoulder.rotation.set(1.5, 0, 0.5); armL.elbow.rotation.x = 0;
            armR.shoulder.rotation.set(1.35, 0, -0.9); armR.elbow.rotation.x = 0.6 + Math.min(1, (t % 2.4) / 1.6) * 1.35; // draw over time, loose at cycle end
            weapon.rotation.set(0, Math.PI / 2, 0);
            // bow goes to left hand visually via rotation trick: keep in right, angled
            weapon.position.set(-0.55, 0.25, -0.35);
          } else if (gun || kit.weapon === 'crossbow') {
            armL.shoulder.rotation.set(1.25, 0, 0.45); armL.elbow.rotation.x = 0.5;
            armR.shoulder.rotation.set(1.05, 0, -0.35); armR.elbow.rotation.x = 0.9;
            weapon.rotation.x = -Math.PI / 2 - 1.95 + 0.04; // cancel shoulder+elbow so barrel ends horizontal
            weapon.position.set(-0.18, 0.32, -0.1);
            headG.rotation.y = 0.35;
          } else {
            armR.shoulder.rotation.x = 2.6; armR.elbow.rotation.x = 0.5;
            if (bladed) setBlade(0.6);                                                               // raised guard, blade up-back
          }
          g.rotation.y = 0.3;
          break;
        case 'reload':
          armL.shoulder.rotation.set(0.85, 0, 0.3); armL.elbow.rotation.x = 0.4;
          armR.shoulder.rotation.x = 1.9 + Math.sin(t * 5) * 0.55;                                   // ramming
          armR.elbow.rotation.x = 0.3;
          weapon.rotation.x = 0.1; weapon.position.set(-0.3, -0.55, -0.42);
          headG.rotation.x = 0.3;
          break;
        case 'melee': {
          // Overhead chop choreographed by blade angle, not just arm angle:
          // u=+1 windup (arm up-back, blade up-back A=+0.6), u=-1 strike
          // (arm forward, blade down-forward A=-2.1, edge leading). Previously
          // the weapon had no grip rotation, so the blade trailed behind the
          // hand pointing back at the soldier - the backwards sword Ian saw.
          const u = Math.sin(t * 7);
          armR.shoulder.rotation.x = 2.0 + u * 0.9;
          armR.elbow.rotation.x = 0.45 + Math.max(0, u) * 0.3;
          armL.shoulder.rotation.x = 0.7 - u * 0.4;
          const A = -0.75 + u * 1.35;
          if (bladed) setBlade(A);
          else if (gun) weapon.rotation.x = A - (armR.shoulder.rotation.x + armR.elbow.rotation.x); // bayonet/butt stroke, point leading
          else if (kit.weapon === 'spear' || kit.weapon === 'lance' || kit.weapon === 'pilum' || kit.weapon === 'pike')
            weapon.rotation.x = (-1.25 + u * 0.3) - (armR.shoulder.rotation.x + armR.elbow.rotation.x);
          legL.hip.rotation.x = 0.45; legR.hip.rotation.x = -0.35;
          legL.knee.rotation.x = -0.25;
          g.rotation.x = -0.08 - Math.max(0, -u) * 0.12;                                             // lean into the chop
          break;
        }
        case 'rout': {
          // Same phase convention as march, bigger amplitude: feet push
          // backward relative to travel, knees flex on the forward swing.
          const ph = t * 11, s = Math.sin(ph), c = Math.cos(ph);
          legL.hip.rotation.x = -s * 0.95; legR.hip.rotation.x = s * 0.95;
          legL.knee.rotation.x = -Math.max(0, -c) * 1.15;
          legR.knee.rotation.x = -Math.max(0, c) * 1.15;
          armL.shoulder.rotation.x = s * 0.9; armR.shoulder.rotation.x = -s * 0.9;
          if (bladed) setBlade(0.95);                                                                // blade trails up-back
          else weapon.rotation.z = 0.9;
          g.rotation.x = -0.32;
          g.position.y = 0.03 + Math.abs(c) * 0.08;
          break;
        }
        case 'fall':
          g.rotation.x = -Math.PI / 2 * 0.94;
          g.position.y = 0.28;
          armL.shoulder.rotation.x = 2.8; armR.shoulder.rotation.x = 0.4;
          legL.hip.rotation.x = 0.2; legR.hip.rotation.x = -0.15;
          weapon.rotation.z = 1.3;
          break;
        case 'charge': {
          armR.shoulder.rotation.set(1.25, 0, -0.25); armR.elbow.rotation.x = 0.25;
          const B = armR.shoulder.rotation.x + armR.elbow.rotation.x;
          if (kit.weapon === 'lance' || kit.weapon === 'spear' || kit.weapon === 'pike')
            weapon.rotation.x = (-Math.PI / 2 + 0.14) - B;                                           // couched: point forward, slight rise
          else if (bladed) setBlade(-0.85);                                                          // saber/sword point forward-up, edge down-forward
          armL.shoulder.rotation.x = 0.55;
          g.rotation.x = -0.18;
          if (kit.mounted) {                                                                         // rider legs stay in stirrups
            legL.hip.rotation.set(1.15, 0, 0.42); legR.hip.rotation.set(1.15, 0, -0.42);
            legL.knee.rotation.x = -1.25; legR.knee.rotation.x = -1.25;
          }
          break;
        }
        case 'seated':
          legL.hip.rotation.set(1.15, 0, 0.42); legR.hip.rotation.set(1.15, 0, -0.42);
          legL.knee.rotation.x = -1.25; legR.knee.rotation.x = -1.25;
          if (kit.weapon === 'lance') { armR.shoulder.rotation.x = 0.35; }                           // lance carried upright - was already correct
          else if (bladed) {
            armR.shoulder.rotation.x = 2.45; armR.elbow.rotation.x = 0.35;
            setBlade(0.35);                                                                          // raised saber/sword, blade up (was down-back)
          }
          armL.shoulder.rotation.x = 0.6; armL.elbow.rotation.x = 0.7;                               // reins hand
          break;
      }
      if (shield) shield.visible = pose !== 'fall';
      if (limbs) drill(limbs, pose, t);
    },
  };
  rig.setPose(opts.pose ?? 'stand');
  return rig;
}

// ---------------------------------------------------------------- horse + rider
export interface HorseRig {
  group: THREE.Group;
  setGait: (gait: 'stand' | 'gallop', t?: number) => void;
  /** Rider attachment point (the rider group sits here when present). */
  saddle: THREE.Group;
  rider: SoldierRig | null;
}

export function buildHorse(kit: Kit, opts: { rider?: boolean; seed?: number; riderPose?: Pose; lod?: Lod } = {}): HorseRig {
  const linear = isLinear(kit);
  const rng = mulberry32(opts.seed ?? 5);
  const coat = shade(kit.horse ?? 0x6b4a2e, 0.88 + rng() * 0.24);
  const dark = shade(coat, 0.55);
  const g = new THREE.Group();
  const body = meshOf([
    P.sphere(0.62, coat, { y: 1.42, sx: 0.72, sy: 0.78, sz: 1.55 }, 12, 10),                        // barrel
    P.sphere(0.44, coat, { y: 1.48, z: -0.78, sx: 0.78, sy: 0.9, sz: 0.9 }, 11, 9),                 // chest
    P.sphere(0.46, coat, { y: 1.5, z: 0.8, sx: 0.8, sy: 0.92, sz: 0.9 }, 11, 9),                    // rump
    P.box(0.78, 0.16, 0.95, kit.coat, { y: 1.78, z: 0.05, jitter: 0.06 }),                          // saddle blanket
    P.box(0.56, 0.14, 0.62, LEATHER, { y: 1.9, z: 0.05 }),                                          // saddle
    P.box(0.5, 0.2, 0.12, shade(LEATHER, 1.2), { y: 1.98, z: -0.28, rx: -0.4 }),                    // pommel
  ], MAT.vc, 21);
  g.add(body);

  const neck = new THREE.Group();
  neck.position.set(0, 1.62, -0.95);
  const neckMesh = meshOf([
    P.taper(0.34, 0.52, 0.95, coat, { y: 0.38, sz: 0.72 }),
    P.box(0.1, 0.95, 0.34, dark, { y: 0.42, z: 0.3, rx: 0.15, jitter: 0.2 }),                       // mane
  ]);
  neck.add(neckMesh);
  const headG = new THREE.Group();
  headG.position.set(0, 0.86, -0.12);
  const headMesh = meshOf([
    P.taper(0.26, 0.4, 0.72, coat, { y: -0.08, z: -0.26, rx: -2.05, sz: 0.78 }),                      // head angled down-forward
    P.box(0.24, 0.22, 0.3, shade(coat, 0.8), { y: -0.34, z: -0.52 }),                               // muzzle
    P.cone(0.07, 0.24, coat, { x: -0.13, y: 0.22, z: 0.02, rz: 0.2 }, 7),                           // ears
    P.cone(0.07, 0.24, coat, { x: 0.13, y: 0.22, z: 0.02, rz: -0.2 }, 7),
    P.box(0.05, 0.05, 0.05, 0x1c1410, { x: -0.17, y: 0.02, z: -0.3 }),                              // eyes
    P.box(0.05, 0.05, 0.05, 0x1c1410, { x: 0.17, y: 0.02, z: -0.3 }),
    P.torus(0.2, 0.03, LEATHER, { y: -0.3, z: -0.48, rx: 0.5 }),                                    // noseband
  ]);
  headG.add(headMesh);
  neck.add(headG);
  neck.rotation.x = -0.55;
  g.add(neck);

  let tail = meshOf([
    P.cone(0.16, 0.95, dark, { y: -0.42, jitter: 0.25 }, 8),
  ]);
  tail.position.set(0, 1.72, 1.18);
  tail.rotation.x = Math.PI + 0.35;
  g.add(tail);

  const legs: { hip: THREE.Group; knee: THREE.Group; front: boolean }[] = [];
  for (const [sx, sz, front] of [[-1, -0.72, true], [1, -0.72, true], [-1, 0.78, false], [1, 0.78, false]] as const) {
    const hip = new THREE.Group();
    hip.position.set(sx * 0.26, 1.28, sz);
    const upper = meshOf([
      P.cyl(front ? 0.13 : 0.17, 0.09, 0.66, coat, { y: -0.3 }, 8),
      P.sphere(front ? 0.15 : 0.2, coat, { y: -0.05, sz: 1.2 }, 9, 7),
    ]);
    hip.add(upper);
    const knee = new THREE.Group();
    knee.position.y = -0.62;
    const lower = meshOf([
      P.cyl(0.075, 0.06, 0.58, shade(coat, 0.9), { y: -0.27 }, 8),
      P.box(0.15, 0.1, 0.2, 0x2c2620, { y: -0.6, z: -0.03 }),                                        // hoof
    ]);
    knee.add(lower);
    hip.add(knee);
    g.add(hip);
    legs.push({ hip, knee, front });
  }

  if (linear) { // sculpted horse on the same joints, saddle at a real withers height
    const h = linearHorse(kit, opts.lod ?? 1);
    const swap = (at: THREE.Object3D, m: THREE.Mesh) => {
      const old = at.children.find(c => (c as THREE.Mesh).isMesh); if (old) at.remove(old); at.add(m);
    };
    g.remove(body, tail); g.add(h.body);
    swap(neck, h.neck); neck.position.set(0, 1.42, -0.72);
    swap(headG, h.head); headG.position.set(0, 0.9, -0.03);
    tail = h.tail; tail.position.set(0, 1.5, 1.0); g.add(tail);
    for (const l of legs) {
      const m = h.leg(l.front);
      l.hip.position.x = Math.sign(l.hip.position.x) * 0.135; l.hip.position.z = l.front ? -0.64 : 0.74;
      swap(l.hip, m.upper); swap(l.knee, m.lower);
    }
  }
  g.name = 'horse';
  neck.name = 'neck'; headG.name = 'horseHead'; tail.name = 'tail';
  legs.forEach((l, i) => {
    l.hip.name = `leg${i}.hip`; l.knee.name = `leg${i}.knee`;
  });
  const saddle = new THREE.Group();
  saddle.name = 'socket:saddle';
  saddle.position.set(0, linear ? HORSE_SEAT : 1.08, 0.05);
  g.add(saddle);
  let rider: SoldierRig | null = null;
  if (opts.rider !== false) {
    rider = buildSoldier(kit, { pose: opts.riderPose ?? 'seated', seed: (opts.seed ?? 5) + 100, lod: opts.lod });
    rider.group.position.set(0, 0, 0);
    saddle.add(rider.group);
  }

  return {
    group: g, saddle, rider,
    setGait(gait, t = 0) {
      if (gait === 'stand') {
        legs.forEach((l, i) => { l.hip.rotation.x = i === 1 ? 0.06 : 0; l.knee.rotation.x = 0; });
        neck.rotation.x = -0.55; g.position.y = 0; g.rotation.x = 0;
        if (linear) tail.rotation.x = -0.16;
        if (rider) { rider.group.rotation.x = 0; rider.group.position.y = 0; }
      } else {
        // Gallop phase (round 2 fix): horse faces -Z, travels -Z. Same rule
        // as the march - during stance the hoof moves backward (+Z) relative
        // to the body, so hip angle decreases through zero. Sequence reads
        // hind pair -> front pair -> suspension: hind phase leads by ~2.2 rad.
        // Front knee (carpus) flexes shin-back (negative), hind hock flexes
        // cannon-forward (positive), both during the forward swing.
        // Stride match (lane N): cycle w=14 (2.23 Hz); at the 10.6 m/s
        // gallop that is a 4.8 m extended stride. Old w=9 matched
        // ~4.6 m/s, so legs ran in slow motion under an 8.3 m/s gallop.
        const ph = t * 14;
        legs.forEach((l, i) => {
          const p = ph - (l.front ? 0 : 2.2) + (i % 2) * 0.35;                                       // slight lead-leg offset
          l.hip.rotation.x = -Math.sin(p) * 0.72;
          const swing = Math.max(0, -Math.cos(p));
          l.knee.rotation.x = l.front ? -swing * 0.95 : swing * 0.8 - 0.12;
        });
        neck.rotation.x = -0.64 + Math.sin(ph + 0.4) * 0.13;                                         // reach forward in suspension, gather at landing
        g.position.y = 0.05 + (Math.sin(ph + 0.9) * 0.5 + 0.5) * 0.13;                               // suspension peak after front push-off
        g.rotation.x = Math.sin(ph - 0.8) * 0.05;                                                    // rock: nose down at front landing, up at hind drive
        tail.rotation.x = linear ? -0.8 + Math.sin(ph) * 0.12 : Math.PI + 0.75;
        if (rider) {
          rider.group.rotation.x = -0.14 + Math.sin(ph - 0.5) * 0.04;                                // lean into the motion
          rider.group.position.y = Math.sin(ph + 0.6) * 0.035;
        }
      }
    },
  };
}

// ---------------------------------------------------------------- instancing
/** Flatten a rig group into one vertex-colored geometry (for InstancedMesh). */
export function flattenGroup(root: THREE.Group): THREE.BufferGeometry {
  if (isPainted(root)) return flattenPainted(root);
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const pos: number[] = [], nor: number[] = [], col: number[] = [];
  const nm = new THREE.Matrix3();
  const v = new THREE.Vector3(), n = new THREE.Vector3();
  root.traverse(o => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.visible) return;
    const geo = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
    const m = new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld);
    nm.getNormalMatrix(m);
    const pa = geo.getAttribute('position'), na = geo.getAttribute('normal'), ca = geo.getAttribute('color');
    const matCol = (mesh.material as THREE.MeshStandardMaterial).color;
    for (let i = 0; i < pa.count; i++) {
      v.fromBufferAttribute(pa, i).applyMatrix4(m);
      n.fromBufferAttribute(na, i).applyMatrix3(nm).normalize();
      pos.push(v.x, v.y, v.z); nor.push(n.x, n.y, n.z);
      if (ca) col.push(ca.getX(i), ca.getY(i), ca.getZ(i));
      else col.push(matCol.r, matCol.g, matCol.b);
    }
  });
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  out.computeBoundingSphere();
  return out;
}

const _geoCache = new Map<string, THREE.BufferGeometry>();
// Dominant cycle frequency (rad/s) of each time-parameterised pose, matching
// the sin(t*w) inside setPose / setGait. `phase` below is a true cycle
// fraction for every animated pose (previously only march was exact: rout,
// melee and thrust were scaled by march's 7.5 and the gallop took phase as
// raw seconds), so phase-group offsets of 1/4 land a quarter cycle apart
// in stride, chop and thrust alike. Reload/fire are NOT in this table:
// their phase is cycle progress on the unit's actual reload timer
// (reload.ts), quantized in soldierGeometry below.
const POSE_FREQ: Partial<Record<Pose, number>> = {
  march: 7.5, rout: 11, melee: 7, thrust: 6, idle: 1.7,
};
const GALLOP_FREQ = 14; // = render charge cycleW; stride-matched to 10.6 m/s gallop (lane N)
/** Whole-soldier merged geometry for a kit+pose at a cycle-fraction phase.
 *  Static poses (stand/aim/fire/point/fall/charge-on-foot/seated) ignore
 *  phase and share one cached geometry across phase groups. */
export interface GeometryOpts {
  /** Native nations' men: how they hold themselves (woodland-stance.ts). */
  stance?: Stance;
  reloadVariant?: ReloadVariant;
  kneel?: boolean;
  crewRole?: number;
  /** Detail level; only the sculpted 1700s troops have more than one. */
  lod?: Lod;
}
/** Whole-soldier merged geometry for a kit+pose at a cycle-fraction phase.
 *  Static poses (stand/point/fall/charge-on-foot/seated) ignore phase and
 *  share one cached geometry across phase groups. For reload, phase is
 *  progress 0..1 on the unit's reload timer, quantized to 40 steps (a
 *  musket step is ~0.65 s of drill; ram strokes still read); for fire it
 *  is recoil age as a fraction of the 0.45 s fire window, 10 steps. */
export function soldierGeometry(kit: Kit, pose: Pose = 'stand', phase = 0,
                                opts: GeometryOpts = {}): THREE.BufferGeometry {
  const gallop = kit.mounted && (pose === 'charge' || pose === 'march');
  const freq = POSE_FREQ[pose];
  const variantPose = !!opts.reloadVariant && opts.reloadVariant !== 'none' &&
    (pose === 'reload' || pose === 'aim' || pose === 'fire');
  const linear = isLinear(kit), lod = linear ? opts.lod ?? 1 : 1;
  let effPhase: number;
  if (pose === 'reload' && variantPose) effPhase = Math.round(Math.max(0, Math.min(1, phase)) * 40) / 40;
  else if (pose === 'fire' && variantPose) effPhase = Math.round(Math.max(0, Math.min(1, phase)) * 10) / 10;
  else effPhase = gallop || freq ? ((phase % 1) + 1) % 1 : 0;
  // Four ways to stand at ease, one per phase group (troops18c.ts EASE).
  if (linear && pose === 'stand') effPhase = Math.round((((phase % 1) + 1) % 1) * 4) % 4 / 4;
  // Full visual signature, not kit.id alone: swapping a hat/coat/
  // weapon on a same-id kit must not return stale geometry (lane R).
  const key = (linear ? `${lod}|` : '') + (variantPose
    ? `${kitSignature(kit)}:${pose}:${effPhase}:${opts.reloadVariant}:${opts.kneel ? 'k' : ''}${opts.crewRole ?? ''}`
    : `${kitSignature(kit)}:${pose}:${effPhase}${opts.stance ? ':' + opts.stance : ''}`);
  let geo = _geoCache.get(key);
  if (!geo) {
    if (kit.mounted && !variantPose) {
      const h = buildHorse(kit, { seed: 3, lod });
      h.setGait(gallop ? 'gallop' : 'stand', effPhase * (Math.PI * 2 / GALLOP_FREQ));
      geo = flattenGroup(h.group);
    } else {
      const s = buildSoldier(kit, { seed: 3, lod,
        reloadVariant: variantPose ? opts.reloadVariant : undefined,
        kneel: variantPose ? opts.kneel : undefined,
        crewRole: variantPose ? opts.crewRole : undefined });
      if (pose === 'reload' && variantPose) s.setPose(pose, effPhase);
      else if (pose === 'fire' && variantPose) s.setPose(pose, effPhase * .45);
      else if (freq) s.setPose(pose, effPhase * (Math.PI * 2 / freq));
      else s.setPose(pose, effPhase);
      if (opts.stance && !variantPose) applyStance(s.group, opts.stance);
      // The renderer lays the fallen down itself; every other pose is turned here.
      geo = linear && pose !== 'fall' ? flattenPainted(s.group, true) : flattenGroup(s.group);
    }
    _geoCache.set(key, geo);
  }
  return geo;
}

export function kitTriCounts(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const k of KITS) out[k.id] = triCount(soldierGeometry(k, k.mounted ? 'charge' : 'aim'));
  return out;
}
