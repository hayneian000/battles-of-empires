// Dress for the Native nations' fighters (Six Nations, Cherokee), c.1776.
// First version, agreed with Ian on 31 Dec 2026. It still needs an advisor
// from each nation: colours and unit differences are our choice, not a record.
//
// No uniform. Every man has one of LOOKS outfits, so neighbours differ. The
// outfit number travels in his instance tint (red = brightness, green =
// outfit), which every pose, melee role and fallen body already copies. So a
// man keeps his clothes for the whole battle at no extra draw call.
//
// Left out on purpose: Plains war bonnets, sacred items, face paint, scalps.
import * as THREE from 'three';
import { P, type Part } from './geo.ts';

export type Dress = 'sixNations' | 'cherokee';
/** What sets a unit apart: scouts carry little, veterans wear more silver,
 *  leaders a blanket and gorget, volunteers are half Loyalist. */
export type DressRole = 'warrior' | 'scout' | 'veteran' | 'leader' | 'volunteers';
export const LOOKS = 8;

// Part slots; the colour comes from the man's outfit.
const SHIRT = 0, LEGGING = 1, FLAP = 2, SASH = 3, BLANKET = 4, CLOTH = 5, SKIN = 6, FEATHER = 7;
const SLOTS = 8;
const ALL = 0xff;

const SKINS = [0xb07850, 0xa06a45, 0xba8259, 0x94603f, 0xb07850, 0xba8259, 0xa06a45, 0xa9724b];
const FEATHERS = [0xefe9da, 0x6b5138, 0xefe9da, 0x3f342b, 0xd8cdb6, 0x6b5138, 0xefe9da, 0x3f342b];
/** Shared accent, so a unit can be found: scarlet leggings for the Six
 *  Nations, rust sash and head cloth for the Cherokee. */
const PALETTE: Record<Dress, number[][]> = {
  sixNations: [
    [0xece5d3, 0xd9cdb0, 0x5f7896, 0xf1ece0, 0xa9835a, 0xe3dac4, 0x7e8b74, 0xc9b48c],   // linen, some dyed
    [0xa3281f, 0xb23a26, 0x9a2420, 0xa3281f, 0xb23a26, 0x9a2420, 0xa3281f, 0xb23a26],   // scarlet
    [0x23385f, 0x2b2b33, 0x23385f, 0x5a3a24, 0x23385f, 0x2f4a3c, 0x5a3a24, 0x23385f],
    [0x7b2748, 0x3b4f78, 0xb98a2f, 0x7b2748, 0x2f4a3c, 0x3b4f78, 0x7b2748, 0xb98a2f],
    [0x23385f, 0x2f4a3c, 0x23385f, 0x8a6a34, 0x2f4a3c, 0x23385f, 0xc9bfa6, 0x23385f],   // never red: British coats
    [0x3b4f78, 0x7b2748, 0x3b4f78, 0xb98a2f, 0x7b2748, 0x3b4f78, 0xd9cdb0, 0x7b2748],
    SKINS, FEATHERS],
  cherokee: [
    [0x3e6a8c, 0xe4d9bd, 0x7a5a3a, 0x4d6b52, 0xcdb98c, 0x35506f, 0xe4d9bd, 0x8c6f45],
    [0x2e4a3c, 0x8d6a43, 0x23304d, 0x8d6a43, 0x2e4a3c, 0x4c3a2a, 0x23304d, 0x8d6a43],
    [0x23304d, 0x8e2a23, 0x23304d, 0x2b2b33, 0x8e2a23, 0x23304d, 0x2e4a3c, 0x23304d],
    [0xb5532b, 0xc4632f, 0xa84a26, 0xb5532b, 0xc4632f, 0xa84a26, 0xb5532b, 0xc4632f],   // rust
    [0x2e4a3c, 0x23304d, 0x23304d, 0xc9bfa6, 0x2e4a3c, 0x8a6a34, 0xc9bfa6, 0x23304d],
    [0xc7502f, 0xb5532b, 0xd07a3a, 0xc7502f, 0xa84a26, 0xd07a3a, 0xc7502f, 0xb5532b],   // rust head cloth
    SKINS, FEATHERS],
};
// Loyalist half of Brant's Volunteers: green jackets, plain hats.
const LOYALIST = 0xf0;

const worn = (part: Part, slot: number, looks = ALL, dim = 1): Part => ({ ...part, dress: { slot, looks, dim } });
const only = (part: Part, looks: number): Part => ({ ...part, looks });
const SILVER = 0xd3d9de, HAIR = 0x1b1512, HIDE = 0x8a6039, HIDE_D = 0x6b4728;

/** Cloth hung over the left shoulder and round the back, wider at the hem. */
const drape = (top: number, hem: number, h: number, y: number, color = 0): Part => {
  const geo = new THREE.CylinderGeometry(top, hem, h, 8, 1, true, -2.35, 3.5);
  return { geo, color, x: -0.04, y, z: 0.02, sz: 0.74 };
};

/** Neighbours in line get different outfits. No sim randomness is used. */
export const lookOf = (unitId: number, man: number): number =>
  (unitId * 3 + man * 5 + Math.floor(man / 7) * 2) % LOOKS;

export function dressTorso(d: Dress, role: DressRole): Part[] {
  const six = d === 'sixNations', p: Part[] = [];
  const loyal = role === 'volunteers' ? LOYALIST : 0, native = ALL & ~loyal;
  // Loose shirt to mid thigh, no waistcoat or lapels.
  p.push(worn(P.cyl(0.215, 0.21, 0.6, 0, { y: 0.32, sz: 0.7 }, 7), SHIRT));
  p.push(worn(P.sphere(0.213, 0, { y: 0.6, sy: 0.3, sz: 0.7 }, 7, 5), SHIRT));
  // Shoulders slope from the neck and end at the sleeve's own width.
  for (const s of [-1, 1])
    p.push(worn(P.cyl(0.088, 0.078, 0.24, 0, { x: s * 0.18, y: 0.6, rz: s * 1.2, sz: 0.96 }, 6), SHIRT));
  const hem = six ? 0.34 : 0.4;
  p.push(worn(P.cyl(0.21, 0.275, hem, 0, { y: 0.02 - hem / 2, sz: 0.76 }, 7), SHIRT, ALL, 0.9));
  p.push(worn(P.cyl(0.08, 0.1, 0.12, 0, { y: 0.71 }, 6), SKIN));                         // bare neck
  p.push(worn(P.cone(0.06, 0.15, 0, { y: 0.6, z: -0.125, rx: Math.PI, sz: 0.45 }, 4), SKIN)); // open collar
  if (!six) {                                                                              // wrapped, fringed shirt
    p.push(only(P.box(0.03, 0.44, 0.02, 0xe6dbc0, { x: 0.05, y: 0.28, z: -0.152 }), native));
    p.push(only(P.box(0.03, 0.34, 0.02, 0xe6dbc0, { x: 0.05, y: -0.17, z: -0.2, rx: -0.12 }), native));
    p.push(only(P.cyl(0.29, 0.295, 0.05, 0xe6dbc0, { y: -0.385, sz: 0.76 }, 7), native));
    p.push(only(P.cyl(0.245, 0.27, 0.05, 0xe6dbc0, { y: 0.5, sz: 0.7 }, 7), native));     // shoulder cape edge
  }
  // Sash with hanging ends, and a tomahawk through it.
  p.push(worn(P.cyl(0.225, 0.225, 0.085, 0, { y: 0.05, sz: 0.74 }, 7), SASH));
  p.push(worn(P.box(0.06, 0.3, 0.02, 0, { x: -0.15, y: -0.12, z: -0.18, rz: -0.12 }), SASH, ALL, 0.9));
  p.push(P.box(0.025, 0.36, 0.025, HIDE_D, { x: 0.19, y: 0.04, z: 0.13, rz: 0.35 }));
  p.push(P.box(0.11, 0.06, 0.02, 0xaab0b6, { x: 0.15, y: 0.2, z: 0.13, rz: 0.35 }));
  // Shot pouch on a strap.
  p.push(P.box(0.024, 0.66, 0.02, HIDE, { x: 0.02, y: 0.33, z: -0.16, rz: 0.42 }));
  p.push(P.box(0.024, 0.62, 0.02, HIDE, { x: 0.02, y: 0.34, z: 0.158, rz: -0.42 }));
  p.push(P.box(0.17, 0.18, 0.07, HIDE, { x: 0.22, y: -0.06, z: 0.03, ry: 1.2 }));
  // Breechcloth ends, front and back.
  p.push(worn(P.box(0.18, 0.3, 0.02, 0, { y: -0.3, z: -0.215 }), FLAP, native));
  p.push(worn(P.box(0.18, 0.3, 0.02, 0, { y: -0.3, z: 0.215 }), FLAP, native));
  // Blanket over the left shoulder.
  if (role !== 'scout') {
    const who = role === 'leader' ? ALL : role === 'volunteers' ? 0x05 : six ? 0x2a : 0x22;
    p.push(worn(drape(0.31, 0.43, 0.92, 0.2), BLANKET, who));
    p.push(only(drape(0.421, 0.431, 0.07, -0.2, 0xd9b64e), who));                        // striped edge
    p.push(worn(P.sphere(0.17, 0, { x: -0.22, y: 0.6, sy: 0.55, sz: 0.9 }, 7, 5), BLANKET, who));
    p.push(worn(P.taper(0.2, 0.09, 0.5, 0, { x: -0.1, y: 0.46, z: -0.155, rz: 0.62, sz: 0.25 }), BLANKET, who, 0.92));
  }
  // Trade silver: brooches, more for veterans; a gorget for leaders.
  const brooch = (x: number, y: number, who: number) =>
    p.push(only(P.box(0.05, 0.05, 0.015, SILVER, { x, y, z: y > 0.45 ? -0.128 : -0.14, rz: Math.PI / 4, ry: -x * 4 }), who));
  const some = role === 'scout' ? 0 : role === 'veteran' || role === 'leader' ? ALL : 0x4d & native;
  if (some) for (const y of [0.24, 0.38]) for (const x of [-0.1, 0.1]) brooch(x, y, some);
  if (role === 'veteran' || role === 'leader') for (const x of [-0.1, 0.1]) brooch(x, 0.5, ALL);
  if (role === 'leader')
    p.push(P.torus(0.1, 0.022, SILVER, { y: 0.6, z: -0.15, rz: Math.PI, sy: 0.8 }, Math.PI));
  return p;
}

export function dressHead(d: Dress, role: DressRole): Part[] {
  const loyal = role === 'volunteers' ? LOYALIST : 0;
  // Who wears a head cloth; everyone else has a scalplock with feathers.
  const cloth = (d === 'cherokee' ? 0xb7 : 0x2c) & ~loyal, lock = ALL & ~cloth & ~loyal;
  const p: Part[] = [
    worn(P.sphere(0.138, 0, { sy: 1.2 }, 7, 6), SKIN),
    worn(P.box(0.035, 0.06, 0.05, 0, { y: -0.01, z: -0.135 }), SKIN, ALL, 0.88),
    P.box(0.026, 0.02, 0.02, 0x17110e, { x: -0.05, y: 0.03, z: -0.124 }),
    P.box(0.026, 0.02, 0.02, 0x17110e, { x: 0.05, y: 0.03, z: -0.124 }),
  ];
  for (const s of [-1, 1]) p.push(only(P.box(0.02, 0.05, 0.02, SILVER, { x: s * 0.14, y: -0.05, z: 0.01 }), ALL & ~loyal));
  if (lock) {
    p.push(only(P.sphere(0.075, HAIR, { y: 0.14, z: 0.05, sy: 0.7 }, 6, 4), lock));
    p.push(only(P.cyl(0.022, 0.012, 0.24, HAIR, { y: 0.03, z: 0.15, rx: -0.2 }, 5), lock));
    p.push(worn(P.box(0.055, 0.29, 0.012, 0, { x: 0.06, y: 0.23, z: 0.15, rx: 0.95, rz: -0.35 }), FEATHER, lock));
    p.push(worn(P.box(0.05, 0.24, 0.012, 0, { x: 0.1, y: 0.17, z: 0.15, rx: 1.2, rz: -0.7 }), FEATHER, lock & 0x51, 0.8));
  }
  if (cloth) {
    p.push(worn(P.sphere(0.158, 0, { y: 0.09, z: 0.01, sy: 0.72 }, 8, 5), CLOTH, cloth));
    p.push(worn(P.torus(0.135, 0.042, 0, { y: 0.075, rx: Math.PI / 2 + 0.12 }), CLOTH, cloth, 0.86));
    p.push(worn(P.box(0.07, 0.2, 0.02, 0, { x: 0.05, y: -0.05, z: 0.165, rz: 0.15 }), CLOTH, cloth, 0.8)); // tied ends
    p.push(worn(P.box(0.05, 0.26, 0.012, 0, { x: 0.12, y: 0.24, z: 0.04, rz: -0.45, rx: 0.25 }), FEATHER, cloth & 0x15));
  }
  if (loyal) {
    p.push(only(P.sphere(0.146, 0x4c3a2a, { y: 0.03, z: 0.03 }, 7, 5), loyal));
    p.push(only(P.cyl(0.235, 0.235, 0.025, 0x1f1b19, { y: 0.1 }, 7), loyal));
    p.push(only(P.cyl(0.12, 0.14, 0.13, 0x1f1b19, { y: 0.17 }, 7), loyal));
  }
  return p;
}

export function dressUpperArm(): Part[] {
  return [worn(P.cyl(0.076, 0.082, 0.31, 0, { y: -0.185 }, 6), SHIRT), worn(P.sphere(0.079, 0, { y: -0.03 }, 6, 4), SHIRT)];
}
export function dressForearm(role: DressRole): Part[] {
  const p = [
    worn(P.cyl(0.082, 0.07, 0.27, 0, { y: -0.12 }, 6), SHIRT, ALL, 0.95),
    worn(P.cyl(0.046, 0.044, 0.14, 0, { y: -0.32 }, 5), SKIN),
    worn(P.sphere(0.06, 0, { y: -0.42, sz: 1.2 }, 5, 4), SKIN),
  ];
  if (role === 'veteran' || role === 'leader') p.push(P.cyl(0.056, 0.056, 0.06, SILVER, { y: -0.31 }, 6));
  return p;
}
export function dressThigh(): Part[] {
  return [worn(P.cyl(0.1, 0.08, 0.2, 0, { y: -0.08 }, 6), SKIN),
    worn(P.cyl(0.108, 0.088, 0.26, 0, { y: -0.29 }, 6), LEGGING)];
}
export function dressShin(): Part[] {
  return [worn(P.cyl(0.09, 0.066, 0.36, 0, { y: -0.17 }, 6), LEGGING),
    worn(P.cyl(0.096, 0.094, 0.035, 0, { y: -0.03 }, 6), SASH),                           // garter
    worn(P.box(0.012, 0.36, 0.09, 0, { x: 0.085, y: -0.17 }), LEGGING, ALL, 0.75),         // outer seam flap
    P.box(0.095, 0.075, 0.24, HIDE, { y: -0.385, z: -0.055 })];                            // moccasin
}

const mats = new Map<string, THREE.Material>();
/** The soldier material plus the outfit table for one nation. */
export function dressMaterial(d: Dress, role: DressRole): THREE.Material {
  const half = role === 'volunteers', key = d + (half ? ':half' : '');
  let mat = mats.get(key);
  if (mat) return mat;
  const table = PALETTE[d].map(row => row.slice());
  if (half) for (let i = 4; i < LOOKS; i++) {
    table[SHIRT][i] = [0x3d5a3a, 0x45633f][i % 2]; table[LEGGING][i] = [0x8a7a5c, 0x6e5a40][i % 2];
    table[SKIN][i] = [0xe0ae86, 0xd29a6c][i % 2]; table[SASH][i] = 0x3a2a1c;
  }
  const colours = table.flat().map(c => new THREE.Color(c));
  mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }); // blankets have an inside
  mat.onBeforeCompile = shader => {
    shader.uniforms.outfit = { value: colours };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform vec3 outfit[${SLOTS * LOOKS}];`)
      .replace('#include <color_vertex>', `
        int look = 0; float light = 1.0;
        #ifdef USE_INSTANCING_COLOR
          look = int(instanceColor.g + .5); light = instanceColor.r;
        #endif
        bool isWorn = color.r > 1.5;
        vColor = (isWorn ? outfit[(int(color.r + .5) - 2) * ${LOOKS} + look] * color.g
          : vec3(color.r, color.g, mod(color.b, 2.0))) * light;`)
      // Another outfit's part: shrink it to nothing.
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        int looks = isWorn ? int(color.b + .5) : int(floor(color.b / 2.0));
        if (looks > 0 && ((looks >> look) & 1) == 0) transformed = vec3(0.0);`);
  };
  mat.customProgramCacheKey = () => 'woodland-dress';
  mats.set(key, mat);
  return mat;
}
