// Equipment & camp props for battles-of-empires: weapons, artillery, banners,
// tents and field fortifications. Everything procedural, stylized low-poly,
// silhouette-first. Built on the shared geo.ts core (vertex-colored merged
// parts, one or two draw calls per prop).
import * as THREE from 'three';
import { P, MAT, meshOf, shade, mix, mulberry32, canvasTex, triCount, type Part } from './geo.ts';

// ---------------------------------------------------------------- palette
const WOOD_D = 0x5d3f26, WOOD = 0x7d5732, WOOD_L = 0x9c7443, WOOD_PALE = 0xb08c58;
const STOCK = 0x6e4525, STOCK_L = 0x8a5a30;
const STEEL = 0xb9c2cb, STEEL_D = 0x6a737d, IRON = 0x3d4249, IRON_L = 0x565d66;
const BRONZE = 0xa9742f, BRONZE_D = 0x7e551f, BRASS = 0xc9a227, GOLD = 0xd8b04a;
const LEATHER = 0x6b3d22, LEATHER_D = 0x4c2b16, ROPE = 0xb59a6a, ROPE_D = 0x8f7648;
const BONE = 0xe4d8bc, HORN = 0x3a2e22, CANVAS = 0xd9c9a3, CANVAS_D = 0xbfae87;
const STONE = 0x8d8d90, STONE_D = 0x6e6f73, CHAR = 0x2b2320;
const RED = 0x9c2b23, CREAM = 0xe9dcbc;

type V3 = [number, number, number];

/** Cylinder beam between two points (r0 at a, r1 at b). The workhorse for
 *  spokes, strings, ropes, limbs, logs — anything not axis-aligned. */
function beam(parts: Part[], a: V3, b: V3, r0: number, r1: number, color: number, seg = 7, jitter = 0) {
  const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
  const dir = vb.clone().sub(va);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(r1, r0, len, seg);
  geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  const mid = va.add(vb).multiplyScalar(0.5);
  parts.push({ geo, color, x: mid.x, y: mid.y, z: mid.z, jitter });
}

/** Box beam between two points; w = width across, d = depth. */
function beamBox(parts: Part[], a: V3, b: V3, w: number, d: number, color: number, jitter = 0) {
  const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
  const dir = vb.clone().sub(va);
  const len = dir.length();
  const geo = new THREE.BoxGeometry(w, len, d);
  geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  const mid = va.add(vb).multiplyScalar(0.5);
  parts.push({ geo, color, x: mid.x, y: mid.y, z: mid.z, jitter });
}

/** Flat triangle part (tent ends, flaps). Winding decides the visible side. */
function tri(parts: Part[], a: V3, b: V3, c: V3, color: number) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c], 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0.5, 1], 2));
  geo.computeVertexNormals();
  parts.push({ geo, color });
}

/** Assemble a prop from matte parts + metal parts (<= 2 draw calls). */
function assemble(vc: Part[], steel: Part[] = [], seed = 11): THREE.Group {
  const g = new THREE.Group();
  if (vc.length) g.add(meshOf(vc, MAT.vc, seed));
  if (steel.length) g.add(meshOf(steel, MAT.steel, seed + 1));
  return g;
}

// ================================================================= weapons
export const WEAPON_KINDS = [
  'musket', 'rifle', 'falx', 'gladius', 'pilum', 'spear', 'pike', 'bow',
  'crossbow', 'lance', 'saber', 'sword', 'axe', 'handgun',
  // Reload-cycle variants (Lane H): the missile key, not the kit,
  // picks these, so arquebusiers/handgunners/longbowmen stop aiming
  // pistols and recurves, and gun crews get a sponge-rammer staff.
  // Buildable catalog entries; no kit names them as its weapon.
  'arquebus', 'handCannon', 'longbow', 'rammer',
] as const;
export type WeaponKind = typeof WEAPON_KINDS[number];

/** Straight flattened blade from y0 to y1 with a pointed tip; ridge down the middle. */
function straightBlade(steel: Part[], y0: number, y1: number, w0: number, w1: number, thick = 0.16) {
  const len = y1 - y0;
  steel.push(P.taper(w1, w0, len, STEEL, { y: y0 + len / 2, sz: thick }));
  steel.push(P.cone(w1 * 0.72, 0.14, STEEL, { y: y1 + 0.07, sz: thick, ry: Math.PI / 4 }, 4));
  steel.push(P.box(0.012, len * 0.92, 0.02, shade(STEEL, 0.82), { y: y0 + len / 2, z: 0.004 }));
}

/** Curved blade made of segments bending toward +X (bend>0) or -X (bend<0).
 *  Returns the tip point and final angle so callers can cap it. */
function curvedBlade(steel: Part[], start: V3, segs: number, segLen: number,
  bend: number, w0: number, w1: number, edgeSide: 1 | -1) {
  let p: V3 = [...start];
  let ang = 0;
  for (let i = 0; i < segs; i++) {
    const t = i / segs;
    const w = w0 + (w1 - w0) * t;
    const dir: V3 = [Math.sin(ang), Math.cos(ang), 0];
    const q: V3 = [p[0] + dir[0] * segLen, p[1] + dir[1] * segLen, 0];
    beamBox(steel, p, q, w, 0.014, mix(STEEL, STEEL_D, t * 0.35));
    // bright cutting edge along one side
    const perp: V3 = [Math.cos(ang) * edgeSide, -Math.sin(ang) * edgeSide, 0];
    const off = w / 2 - 0.004;
    beam(steel,
      [p[0] + perp[0] * off, p[1] + perp[1] * off, 0],
      [q[0] + perp[0] * off, q[1] + perp[1] * off, 0],
      0.007, 0.005, 0xe8eef4, 5);
    p = q;
    ang += bend;
  }
  // pointed tip continuing the curve
  const dir: V3 = [Math.sin(ang), Math.cos(ang), 0];
  const tip: V3 = [p[0] + dir[0] * 0.13, p[1] + dir[1] * 0.13, 0];
  beamBox(steel, p, tip, w1 * 0.55, 0.012, STEEL);
  return { tip, ang };
}

/** Leather-wrapped grip along Y with ring ridges. */
function grip(vc: Part[], y0: number, y1: number, r: number, color = LEATHER) {
  // 6 sides and fewer wrap rings (Issue #27 triangle budget): a grip is
  // a few pixels at battle zoom, the rings were most of a sword's cost.
  vc.push(P.cyl(r, r * 1.05, y1 - y0, color, { y: (y0 + y1) / 2 }, 6));
  const n = Math.max(2, Math.round((y1 - y0) / 0.055));
  for (let i = 0; i <= n; i++) {
    vc.push(P.cyl(r + 0.004, r + 0.004, 0.009, shade(color, 0.75),
      { y: y0 + ((y1 - y0) * i) / n }, 6));
  }
}

/** Flintlock furniture shared by musket & pistol: lock plate, cock, pan, trigger. */
function flintlock(vc: Part[], steel: Part[], y: number, s = 1) {
  steel.push(P.box(0.014, 0.13 * s, 0.055 * s, STEEL_D, { x: 0.034 * s, y, z: 0.01 }));
  // cock (hammer) curving back, holding a flint
  beam(steel, [0.04 * s, y + 0.03 * s, 0.01], [0.045 * s, y + 0.1 * s, -0.03 * s], 0.011 * s, 0.008 * s, STEEL_D, 6);
  vc.push(P.box(0.02 * s, 0.03 * s, 0.025 * s, 0x4a4a50, { x: 0.045 * s, y: y + 0.11 * s, z: -0.035 * s, rx: 0.4 }));
  steel.push(P.box(0.012, 0.05 * s, 0.02, STEEL_D, { x: 0.04 * s, y: y + 0.07 * s, z: 0.045 * s, rx: -0.5 })); // frizzen
  // trigger + guard bow
  steel.push(P.torus(0.045 * s, 0.007 * s, BRASS, { y: y - 0.1 * s, z: -0.04 * s, ry: Math.PI / 2, rz: -Math.PI / 2 }, Math.PI));
  beam(steel, [0, y - 0.05 * s, -0.04 * s], [0, y - 0.1 * s, -0.055 * s], 0.006, 0.006, IRON, 5);
  void vc;
}

/** Long-arm stock + barrel. Butt at yBot, muzzle at yMuz; grip origin = trigger. */
function longArm(vc: Part[], steel: Part[], o: {
  yBot: number; yMuz: number; barrelR: number; bands: number; ramrod: boolean;
}) {
  const { yBot, yMuz } = o;
  // butt: deep, slightly kicked back (-Z), with a steel butt plate
  vc.push(P.taper(0.052, 0.06, 0.34, STOCK, { y: yBot + 0.17, z: -0.035, rx: 0.1, sz: 1.9, jitter: 0.08 }));
  steel.push(P.box(0.058, 0.03, 0.13, STEEL_D, { y: yBot + 0.005, z: -0.055, rx: 0.1 }));
  // wrist + fore-end running up to near the muzzle
  vc.push(P.taper(0.045, 0.055, yMuz - yBot - 0.28, STOCK_L,
    { y: (yBot + 0.3 + yMuz - 0.02) / 2 + 0.02, z: -0.005, sz: 1.35, jitter: 0.08 }));
  // barrel on the +Z face of the stock
  const bLen = yMuz + 0.06;
  steel.push(P.cyl(o.barrelR * 0.85, o.barrelR, bLen, STEEL_D, { y: yMuz - bLen / 2, z: 0.045 }, 9));
  steel.push(P.cyl(o.barrelR * 1.15, o.barrelR * 1.15, 0.05, IRON_L, { y: 0.02, z: 0.045 }, 9)); // breech plug
  steel.push(P.box(0.008, 0.035, 0.012, IRON, { y: yMuz - 0.05, z: 0.045 + o.barrelR + 0.012 })); // front sight
  steel.push(P.box(0.02, 0.03, 0.014, IRON, { y: 0.14, z: 0.045 + o.barrelR + 0.01 })); // rear sight
  // barrel bands wrapping stock + barrel
  for (let i = 0; i < o.bands; i++) {
    const y = 0.28 + (yMuz - 0.42) * (o.bands === 1 ? 0.5 : i / (o.bands - 1));
    steel.push(P.box(0.062, 0.032, 0.125, BRASS, { y, z: 0.012 }));
  }
  if (o.ramrod) {
    steel.push(P.cyl(0.007, 0.007, yMuz - 0.12, STEEL, { y: (yMuz - 0.02) / 2 + 0.04, z: 0.062 }, 6));
    steel.push(P.cyl(0.012, 0.009, 0.05, BRASS, { y: yMuz - 0.06, z: 0.062 }, 7)); // ramrod tip
  }
}

export function buildWeapon(kind: WeaponKind, bayonet = true): THREE.Group {
  const vc: Part[] = [], steel: Part[] = [];
  switch (kind) {
    case 'musket': {
      // Slim c.1750 musket (Issue #27): same grip origin and overall
      // length as before (butt -0.47, muzzle 0.90, bayonet tip 1.12) so
      // every pose still meets the hands, at a fraction of the triangles.
      vc.push(P.box(0.04, 1.02, 0.045, 0x5a3a22, { y: 0.24 }));                 // stock
      vc.push(P.taper(0.05, 0.05, 0.34, 0x5a3a22, { y: -0.3, z: 0.02, sz: 1.6 })); // butt
      steel.push(P.cyl(0.016, 0.02, 1.0, 0x9aa0a6, { y: 0.4, z: 0.035 }, 5));    // barrel
      steel.push(P.box(0.03, 0.06, 0.06, 0xb08d46, { y: -0.02, z: 0.03 }));      // lock
      if (bayonet) steel.push(P.box(0.014, 0.26, 0.02, 0xd5dadf, { y: 0.99, z: 0.045 }));     // bayonet
      break;
    }
    case 'rifle': {
      // 1877 breech-loader: shorter, heavier barrel, lever under the wrist, no ramrod
      longArm(vc, steel, { yBot: -0.42, yMuz: 0.72, barrelR: 0.028, bands: 2, ramrod: false });
      steel.push(P.box(0.05, 0.16, 0.09, IRON_L, { y: 0.06, z: 0.03 })); // receiver / breech block
      steel.push(P.box(0.03, 0.05, 0.05, STEEL_D, { x: 0.04, y: 0.1, z: 0.03 })); // breech lever boss
      steel.push(P.torus(0.075, 0.011, STEEL_D, { y: -0.09, z: -0.04, ry: Math.PI / 2, rz: -Math.PI / 2 }, Math.PI)); // under-lever
      steel.push(P.cyl(0.006, 0.006, 0.55, STEEL, { y: 0.42, z: 0.068 }, 6)); // cleaning rod
      // short sword bayonet
      steel.push(P.cyl(0.034, 0.036, 0.07, STEEL_D, { y: 0.73, z: 0.045 }, 9));
      steel.push(P.taper(0.02, 0.04, 0.16, STEEL, { y: 0.84, z: 0.045, sz: 0.3 }));
      steel.push(P.cone(0.014, 0.06, STEEL, { y: 0.95, z: 0.045, sz: 0.3, ry: Math.PI / 4 }, 4));
      break;
    }
    case 'falx': {
      // Dacian two-hander: long haft, blade hooking hard forward (+X), edge inside the hook
      vc.push(P.cyl(0.026, 0.03, 0.62, WOOD_D, { y: -0.02, jitter: 0.1 }, 9));
      grip(vc, -0.3, 0.02, 0.032, LEATHER_D);
      steel.push(P.sphere(0.04, BRONZE, { y: -0.36 }, 9, 7));
      steel.push(P.cyl(0.036, 0.04, 0.09, IRON, { y: 0.32 }, 9)); // socket collar
      curvedBlade(steel, [0, 0.34, 0], 7, 0.145, 0.24, 0.105, 0.04, 1);
      break;
    }
    case 'gladius': {
      grip(vc, -0.09, 0.07, 0.027, BONE);
      vc.push(P.sphere(0.045, WOOD_D, { y: -0.14 }, 10, 8)); // pommel ball
      vc.push(P.cyl(0.055, 0.06, 0.045, WOOD, { y: 0.095, sz: 0.62 }, 10)); // guard block
      steel.push(P.cyl(0.058, 0.058, 0.014, BRASS, { y: 0.07, sz: 0.62 }, 10));
      straightBlade(steel, 0.12, 0.62, 0.072, 0.05, 0.2);
      break;
    }
    case 'pilum': {
      // wooden shaft below, long soft-iron shank above, pyramidal head
      vc.push(P.taper(0.055, 0.045, 1.05, WOOD, { y: -0.48, jitter: 0.08 }));
      vc.push(P.box(0.075, 0.22, 0.075, WOOD_D, { y: 0.1 })); // junction block
      steel.push(P.box(0.085, 0.03, 0.085, IRON_L, { y: 0.0 }));
      steel.push(P.cyl(0.011, 0.014, 0.72, STEEL_D, { y: 0.56 }, 7));
      steel.push(P.cone(0.032, 0.13, STEEL, { y: 0.98, ry: Math.PI / 4 }, 4));
      steel.push(P.cone(0.02, 0.09, IRON, { y: -1.05, rx: Math.PI, ry: Math.PI / 4 }, 4)); // butt spike
      break;
    }
    case 'spear': {
      vc.push(P.cyl(0.02, 0.026, 2.05, WOOD_L, { y: -0.12, jitter: 0.1 }, 8));
      grip(vc, -0.18, 0.12, 0.027, LEATHER);
      steel.push(P.cyl(0.028, 0.033, 0.2, STEEL_D, { y: 0.98 }, 8)); // socket
      steel.push(P.taper(0.016, 0.075, 0.34, STEEL, { y: 1.24, sz: 0.22 })); // leaf blade
      steel.push(P.cone(0.016, 0.12, STEEL, { y: 1.47, sz: 0.22, ry: Math.PI / 4 }, 4));
      steel.push(P.box(0.014, 0.3, 0.02, shade(STEEL, 0.85), { y: 1.24, z: 0.006 })); // midrib
      steel.push(P.cone(0.024, 0.14, IRON, { y: -1.2, rx: Math.PI }, 8)); // butt spike
      break;
    }
    case 'pike': {
      // 12 ft (3.66 m) schiltron long spear, slightly exaggerated
      // for readability: butt spike -1.24, point +2.71 from the grip. Long ash shaft, small leaf head, langets down
      // the top of the shaft (anti-cut), butt spike to plant/brace.
      // Deliberately much longer than 'spear' (~2.8 m) so ranks of
      // points read at battle zoom. Shaft/head thickened Dec 24: at
      // deployment/battle zoom the levelled hedge vanished into
      // hairlines against the ground.
      vc.push(P.cyl(0.024, 0.036, 3.3, WOOD_L, { y: 0.57, jitter: 0.08 }, 8));
      grip(vc, -0.22, 0.18, 0.034, LEATHER_D);
      steel.push(P.cyl(0.03, 0.038, 0.22, STEEL_D, { y: 2.28 }, 8)); // socket
      steel.push(P.taper(0.016, 0.075, 0.26, STEEL, { y: 2.5, sz: 0.22 })); // leaf head
      steel.push(P.cone(0.016, 0.1, STEEL, { y: 2.66, sz: 0.22, ry: Math.PI / 4 }, 4));
      steel.push(P.box(0.012, 0.24, 0.018, shade(STEEL, 0.85), { y: 2.5, z: 0.005 })); // midrib
      for (const sx of [-1, 1]) // langets
        steel.push(P.box(0.014, 0.55, 0.03, STEEL_D, { x: sx * 0.026, y: 1.95 }));
      steel.push(P.cone(0.022, 0.16, IRON, { y: -1.16, rx: Math.PI }, 8)); // butt spike
      break;
    }
    case 'bow': {
      // Recurve composite bow, ~1.5 m tip to tip, string on the -X side
      const upper: V3[] = [[0, 0.02, 0], [-0.035, 0.19, 0], [-0.105, 0.38, 0], [-0.175, 0.55, 0], [-0.215, 0.66, 0], [-0.2, 0.75, 0]];
      const widths = [0.05, 0.046, 0.04, 0.034, 0.028];
      for (const s of [1, -1]) {
        for (let i = 0; i < upper.length - 1; i++) {
          const a: V3 = [upper[i][0], upper[i][1] * s, 0];
          const b: V3 = [upper[i + 1][0], upper[i + 1][1] * s, 0];
          beamBox(vc, a, b, widths[i], 0.026, i >= 3 ? HORN : WOOD_D, 0.06);
          // pale horn belly strip on the string side
          beam(vc, [a[0] - 0.014, a[1], 0], [b[0] - 0.014, b[1], 0], 0.009, 0.007, BONE, 5);
        }
        vc.push(P.sphere(0.02, BONE, { x: -0.2, y: 0.75 * s }, 8, 6)); // nock cap
      }
      grip(vc, -0.11, 0.11, 0.03, LEATHER_D);
      beam(vc, [-0.2, -0.75, 0], [-0.2, 0.75, 0], 0.0045, 0.0045, 0xe8e0cc, 5); // string
      beam(vc, [-0.2, -0.09, 0], [-0.2, 0.09, 0], 0.008, 0.008, ROPE_D, 5); // serving
      break;
    }
    case 'crossbow': {
      // stock along +Y, prod across X at the top, string drawn to the nut
      vc.push(P.taper(0.05, 0.075, 0.98, STOCK, { y: 0.13, sz: 1.5, jitter: 0.08 }));
      vc.push(P.box(0.045, 0.5, 0.02, WOOD_D, { y: 0.36, z: 0.045 })); // bolt groove rail
      const prod: V3[] = [[-0.58, 0.44, 0], [-0.34, 0.55, 0], [0, 0.59, 0], [0.34, 0.55, 0], [0.58, 0.44, 0]];
      for (let i = 0; i < prod.length - 1; i++) {
        beamBox(steel, prod[i], prod[i + 1], 0.055 - Math.abs(i - 1.5) * 0.008, 0.02, STEEL_D);
      }
      vc.push(P.box(0.14, 0.1, 0.09, WOOD_D, { y: 0.57 })); // prod lashing block
      beam(vc, [-0.58, 0.44, 0.01], [0, 0.17, 0.05], 0.005, 0.005, 0xe8e0cc, 5);
      beam(vc, [0.58, 0.44, 0.01], [0, 0.17, 0.05], 0.005, 0.005, 0xe8e0cc, 5);
      steel.push(P.cyl(0.035, 0.035, 0.07, BONE, { y: 0.17, z: 0.04, rz: Math.PI / 2 }, 9)); // rolling nut
      // loaded bolt
      vc.push(P.cyl(0.011, 0.013, 0.58, WOOD_PALE, { y: 0.46, z: 0.062 }, 7));
      steel.push(P.cone(0.026, 0.1, STEEL, { y: 0.8, z: 0.062, sz: 0.4, ry: Math.PI / 4 }, 4));
      vc.push(P.box(0.07, 0.09, 0.008, CREAM, { y: 0.21, z: 0.062 })); // fletching
      steel.push(P.torus(0.085, 0.012, IRON_L, { y: 0.7, z: -0.01 })); // stirrup
      beam(steel, [0, 0.05, -0.06], [0, -0.3, -0.1], 0.012, 0.009, IRON, 6); // trigger lever
      break;
    }
    case 'lance': {
      vc.push(P.cyl(0.016, 0.03, 2.9, WOOD_L, { y: 0.25, jitter: 0.08 }, 8));
      grip(vc, -0.16, 0.14, 0.032, LEATHER_D);
      steel.push(P.cone(0.11, 0.16, STEEL_D, { y: 0.24, rx: Math.PI }, 12)); // vamplate
      steel.push(P.cyl(0.024, 0.03, 0.16, STEEL_D, { y: 1.74 }, 8));
      steel.push(P.taper(0.008, 0.045, 0.3, STEEL, { y: 1.96, sz: 0.3 }));
      steel.push(P.cone(0.01, 0.1, STEEL, { y: 2.16, sz: 0.3, ry: Math.PI / 4 }, 4));
      steel.push(P.cone(0.03, 0.16, IRON, { y: -1.28, rx: Math.PI }, 8)); // butt spike
      // swallowtail pennon under the head
      vc.push(P.cone(0.085, 0.58, RED, { x: 0.3, y: 1.56, rz: -Math.PI / 2 - 0.12, sz: 0.1 }, 8));
      vc.push(P.cone(0.06, 0.44, CREAM, { x: 0.23, y: 1.44, rz: -Math.PI / 2 - 0.18, sz: 0.1 }, 8));
      break;
    }
    case 'saber': {
      // curved blade sweeping back (-X), edge on the convex +X side
      grip(vc, -0.1, 0.05, 0.026, LEATHER_D);
      steel.push(P.sphere(0.036, BRASS, { y: -0.135, sy: 0.8 }, 9, 7)); // pommel cap
      steel.push(P.box(0.15, 0.024, 0.045, BRASS, { y: 0.07 })); // crossguard
      steel.push(P.torus(0.085, 0.009, BRASS, { x: 0.01, y: -0.02, rz: -Math.PI / 2 }, Math.PI)); // knuckle bow
      curvedBlade(steel, [0, 0.09, 0], 7, 0.125, -0.085, 0.052, 0.026, 1);
      break;
    }
    case 'sword': {
      grip(vc, -0.1, 0.06, 0.027, LEATHER);
      steel.push(P.cyl(0.05, 0.05, 0.032, STEEL_D, { y: -0.135, rx: Math.PI / 2 }, 12)); // disc pommel
      steel.push(P.box(0.24, 0.028, 0.04, STEEL_D, { y: 0.085 })); // crossguard
      steel.push(P.sphere(0.024, BRASS, { x: 0.125, y: 0.085 }, 8, 6));
      steel.push(P.sphere(0.024, BRASS, { x: -0.125, y: 0.085 }, 8, 6));
      straightBlade(steel, 0.1, 0.92, 0.06, 0.038, 0.18);
      break;
    }
    case 'axe': {
      vc.push(P.cyl(0.024, 0.03, 0.92, WOOD, { y: 0.14, jitter: 0.1 }, 9));
      grip(vc, -0.3, -0.02, 0.031, LEATHER);
      steel.push(P.sphere(0.034, IRON, { y: -0.35 }, 8, 6));
      // head: eye block, bearded blade flaring +X, spike behind
      steel.push(P.box(0.09, 0.13, 0.055, IRON_L, { y: 0.52 }));
      steel.push(P.taper(0.13, 0.34, 0.3, STEEL_D, { x: 0.13, y: 0.5, rz: Math.PI / 2, sz: 0.32 }));
      beamBox(steel, [0.24, 0.58, 0], [0.3, 0.34, 0], 0.07, 0.016, STEEL); // beard edge
      beam(steel, [0.27, 0.6, 0], [0.33, 0.33, 0], 0.008, 0.006, 0xe8eef4, 5);
      steel.push(P.cone(0.032, 0.2, STEEL_D, { x: -0.13, y: 0.54, rz: Math.PI / 2, sz: 0.55 }, 6)); // back spike
      steel.push(P.box(0.03, 0.3, 0.058, IRON, { y: 0.32 })); // langets
      steel.push(P.torus(0.034, 0.008, BRASS, { y: 0.62, rx: Math.PI / 2 }));
      break;
    }
    case 'handgun': {
      // flintlock pistol: barrel up, grip raked back
      vc.push(P.taper(0.045, 0.055, 0.3, STOCK, { y: 0.12, z: -0.01, sz: 1.4, jitter: 0.08 }));
      beamBox(vc, [0, 0.02, -0.03], [0, -0.17, -0.11], 0.05, 0.075, STOCK_L, 0.08); // grip
      steel.push(P.sphere(0.042, BRASS, { y: -0.19, z: -0.125, sy: 0.75 }, 9, 7)); // butt cap
      steel.push(P.cyl(0.02, 0.024, 0.42, STEEL_D, { y: 0.2, z: 0.04 }, 9)); // barrel
      steel.push(P.cyl(0.027, 0.027, 0.045, IRON_L, { y: 0.4, z: 0.04 }, 9)); // muzzle swell
      steel.push(P.box(0.008, 0.03, 0.01, IRON, { y: 0.4, z: 0.075 }));
      steel.push(P.cyl(0.006, 0.006, 0.3, STEEL, { y: 0.16, z: 0.058 }, 6)); // ramrod
      flintlock(vc, steel, 0.03, 0.85);
      break;
    }
    case 'arquebus': {
      // matchlock: longer and slimmer than the musket, serpentine + pan,
      // fork rest lashed under the fore-end (planted while loading)
      longArm(vc, steel, { yBot: -0.48, yMuz: 0.95, barrelR: 0.019, bands: 2, ramrod: true });
      steel.push(P.box(0.014, 0.11, 0.05, STEEL_D, { x: 0.032, y: 0.02, z: 0.01 })); // lock plate
      beam(steel, [0.04, 0.05, 0.01], [0.05, 0.16, 0.05], 0.009, 0.006, STEEL_D, 6); // serpentine
      vc.push(P.cyl(0.008, 0.008, 0.09, 0xc93a30, { x: 0.05, y: 0.19, z: 0.055, rx: 0.4 }, 6)); // match cord tip
      steel.push(P.cyl(0.03, 0.03, 0.025, BRASS, { x: 0.035, y: 0.075, z: 0.045 }, 9)); // priming pan
      vc.push(P.cyl(0.014, 0.017, 1.05, WOOD_D, { x: 0.09, y: 0.05, z: -0.02 }, 7)); // fork rest pole
      beam(steel, [0.09, 0.56, -0.02], [0.05, 0.68, 0.0], 0.008, 0.006, IRON, 5);
      beam(steel, [0.09, 0.56, -0.02], [0.13, 0.68, 0.0], 0.008, 0.006, IRON, 5);
      break;
    }
    case 'handCannon': {
      // early handgun: bronze tube socketed on a long wooden tiller,
      // touch-hole on top, no lock - primed and touched off with a match
      vc.push(P.cyl(0.026, 0.034, 1.15, WOOD_D, { y: -0.28, jitter: 0.08 }, 9)); // tiller, butt -0.85
      vc.push(P.torus(0.04, 0.012, LEATHER_D, { y: -0.05, rx: Math.PI / 2 })); // grip wrap
      steel.push(P.cyl(0.052, 0.066, 0.58, BRONZE, { y: 0.42, z: 0.02 }, 11)); // tube, muzzle 0.71
      steel.push(P.cyl(0.072, 0.072, 0.07, BRONZE_D, { y: 0.68, z: 0.02 }, 11)); // muzzle swell
      steel.push(P.cyl(0.075, 0.075, 0.09, BRONZE_D, { y: 0.16, z: 0.02 }, 11)); // breech reinforce
      steel.push(P.sphere(0.035, BRONZE, { y: 0.1, z: 0.02 }, 9, 7)); // cascabel
      steel.push(P.cyl(0.012, 0.012, 0.05, IRON, { y: 0.2, z: 0.085 }, 6)); // touch-hole vent
      steel.push(P.cyl(0.006, 0.006, 0.5, STEEL, { y: 0.35, z: 0.085 }, 6)); // ramrod in pipes
      break;
    }
    case 'longbow': {
      // six-foot yew stave: near-straight limbs, horn nocks, string -X
      for (const s of [1, -1]) {
        const pts: V3[] = [[0, 0, 0], [-0.02, 0.34 * s, 0], [-0.055, 0.66 * s, 0], [-0.1, 0.95 * s, 0]];
        for (let i = 0; i < pts.length - 1; i++)
          beamBox(vc, pts[i], pts[i + 1], 0.042 - i * 0.008, 0.03 - i * 0.005, WOOD_PALE, 0.05);
        vc.push(P.cone(0.018, 0.07, HORN, { x: -0.105, y: 0.98 * s, rz: s > 0 ? 0.1 : Math.PI - 0.1 }, 7));
      }
      grip(vc, -0.1, 0.1, 0.028, LEATHER_D);
      beam(vc, [-0.1, -0.95, 0], [-0.1, 0.95, 0], 0.0045, 0.0045, 0xe8e0cc, 5); // string
      break;
    }
    case 'rammer': {
      // artillery sponge-rammer staff: sponge head one end, rammer the other
      vc.push(P.cyl(0.02, 0.02, 1.7, WOOD_L, { y: 0 }, 8));
      vc.push(P.cyl(0.075, 0.075, 0.3, 0x8a7a5a, { y: 0.92, jitter: 0.3 }, 10)); // sponge
      vc.push(P.cyl(0.07, 0.07, 0.16, WOOD_D, { y: -0.9 }, 10)); // rammer head
      break;
    }
  }
  return assemble(vc, steel, 21);
}

// ================================================================= artillery
/** Spoked wheel in the YZ plane, axle along X, centered (x, r, z). */
function wheel(vc: Part[], steel: Part[], x: number, z: number, r: number, wood: number, spokes = 12) {
  steel.push(P.torus(r - 0.035, 0.035, IRON, { x, y: r, z, ry: Math.PI / 2 })); // iron tire
  vc.push(P.torus(r - 0.075, 0.055, wood, { x, y: r, z, ry: Math.PI / 2, jitter: 0.1 })); // felloe rim
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * Math.PI * 2;
    beam(vc, [x, r + Math.cos(a) * 0.1, z + Math.sin(a) * 0.1],
      [x, r + Math.cos(a) * (r - 0.1), z + Math.sin(a) * (r - 0.1)], 0.032, 0.026, shade(wood, 1.08), 6, 0.1);
  }
  vc.push(P.cyl(0.15, 0.15, 0.24, shade(wood, 0.85), { x, y: r, z, rz: Math.PI / 2, jitter: 0.08 }, 10)); // hub
  for (const dx of [-0.09, 0.09]) {
    steel.push(P.cyl(0.158, 0.158, 0.035, IRON_L, { x: x + dx, y: r, z, rz: Math.PI / 2 }, 10)); // hub bands
  }
  steel.push(P.cyl(0.055, 0.055, 0.3, IRON, { x, y: r, z, rz: Math.PI / 2 }, 8)); // axle cap
}

/** Cannonball pyramid (triangular stack) centered at (x, z) on the ground. */
function ballPyramid(steel: Part[], x: number, z: number, r: number, color = IRON) {
  const s = r * 2.02;
  const rows: [number, number][] = [[0, 0], [1, 0], [2, 0], [0.5, 0.87], [1.5, 0.87], [1, 1.73]];
  for (const [i, j] of rows) {
    steel.push(P.sphere(r, shade(color, 0.92 + ((i + j) % 3) * 0.07),
      { x: x + (i - 1) * s, y: r, z: z + (j - 0.58) * s }, 9, 7));
  }
  for (const [i, j] of [[0.5, 0.29], [1.5, 0.29], [1, 1.16]] as [number, number][]) {
    steel.push(P.sphere(r, shade(color, 1.05), { x: x + (i - 1) * s, y: r + r * 1.62, z: z + (j - 0.58) * s }, 9, 7));
  }
  steel.push(P.sphere(r, shade(color, 1.12), { x, y: r + r * 3.24, z }, 9, 7));
}

/** Powder barrel: bulged staves, iron hoops, lid. */
function powderBarrel(vc: Part[], steel: Part[], x: number, z: number, r = 0.27, h = 0.62) {
  vc.push(P.cyl(r * 0.88, r * 0.92, h * 0.34, WOOD, { x, y: h * 0.17, z, jitter: 0.12 }, 11));
  vc.push(P.cyl(r, r * 0.9, h * 0.36, shade(WOOD, 1.08), { x, y: h * 0.51, z, jitter: 0.12 }, 11));
  vc.push(P.cyl(r * 0.86, r, h * 0.32, WOOD, { x, y: h * 0.84, z, jitter: 0.12 }, 11));
  vc.push(P.cyl(r * 0.84, r * 0.84, 0.035, WOOD_PALE, { x, y: h + 0.01, z }, 11));
  for (const [fy, fr] of [[0.14, 0.94], [0.5, 1.01], [0.86, 0.92]] as [number, number][]) {
    steel.push(P.cyl(r * fr + 0.012, r * fr + 0.012, 0.032, IRON, { x, y: h * fy, z }, 12));
  }
  // stave seams
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    beam(vc, [x + Math.cos(a) * r * 0.93, 0.03, z + Math.sin(a) * r * 0.93],
      [x + Math.cos(a) * r * 0.88, h - 0.03, z + Math.sin(a) * r * 0.88], 0.006, 0.006, shade(WOOD, 0.7), 4);
  }
}

export function buildCannon(style: '1700' | '1877' | 'bombard'): THREE.Group {
  const vc: Part[] = [], steel: Part[] = [];
  const P1700 = style === '1700', P1877 = style === '1877';
  const wheelR = P1700 ? 0.78 : P1877 ? 0.7 : 0.58;
  const wheelX = P1700 ? 0.88 : P1877 ? 0.82 : 0.78;
  const carriage = P1877 ? 0x4c5a44 : P1700 ? 0x7a4a28 : WOOD_D; // green / russet / dark oak
  const barrelCol = P1700 ? BRONZE : P1877 ? 0x4e565e : IRON_L;
  const barrelLen = P1700 ? 2.35 : P1877 ? 2.55 : 1.7;
  const rBreech = P1700 ? 0.235 : P1877 ? 0.17 : 0.44;
  const rMuzzle = P1700 ? 0.165 : P1877 ? 0.115 : 0.4;
  const elev = P1700 ? 0.07 : P1877 ? 0.05 : 0.2;
  const axleY = wheelR;

  wheel(vc, steel, -wheelX, 0, wheelR, carriage);
  wheel(vc, steel, wheelX, 0, wheelR, carriage);
  vc.push(P.cyl(0.085, 0.085, wheelX * 2, shade(carriage, 0.8), { y: axleY, rz: Math.PI / 2, jitter: 0.08 }, 9)); // axle

  // carriage cheeks: stepped solid cheeks flanking the barrel
  for (const s of [-1, 1]) {
    vc.push(P.box(0.13, 0.52, 1.35, carriage, { x: s * 0.3, y: axleY + 0.12, z: 0.12, jitter: 0.07 }));
    vc.push(P.box(0.13, 0.3, 0.8, shade(carriage, 1.07), { x: s * 0.3, y: axleY + 0.42, z: -0.05, jitter: 0.07 }));
    vc.push(P.box(0.13, 0.2, 0.45, shade(carriage, 0.92), { x: s * 0.3, y: axleY + 0.55, z: 0.28, jitter: 0.07 }));
    for (const bz of [-0.35, 0.15, 0.55]) {
      steel.push(P.sphere(0.032, IRON, { x: s * 0.375, y: axleY + 0.18, z: bz }, 7, 6)); // cheek bolts
    }
  }
  vc.push(P.box(0.5, 0.16, 0.9, shade(carriage, 0.85), { y: axleY - 0.12, z: 0.2 })); // transom bed

  // trail(s) running back to the ground at +Z
  if (P1877) {
    for (const s of [-1, 1]) {
      beamBox(vc, [s * 0.26, axleY + 0.05, 0.45], [s * 0.52, 0.1, 2.15], 0.13, 0.2, carriage, 0.06);
      steel.push(P.box(0.2, 0.05, 0.34, IRON, { x: s * 0.53, y: 0.075, z: 2.22, rx: 0.25 })); // spade
    }
    vc.push(P.box(0.85, 0.09, 0.14, shade(carriage, 0.9), { y: 0.34, z: 1.72 })); // trail crossbar
  } else {
    beamBox(vc, [0, axleY + 0.02, 0.4], [0, 0.12, 2.05], P1700 ? 0.3 : 0.44, 0.24, carriage, 0.06);
    steel.push(P.box(0.34, 0.05, 0.4, IRON, { y: 0.09, z: 2.12, rx: 0.3 }));
    for (const s of [-1, 1]) {
      steel.push(P.torus(0.09, 0.016, IRON_L, { x: s * 0.2, y: 0.3, z: 1.78, ry: Math.PI / 2 })); // trail handles
    }
  }
  // elevating screw under the breech
  steel.push(P.cyl(0.035, 0.035, 0.34, STEEL_D, { y: axleY + 0.28, z: 0.52 }, 8));
  beam(steel, [-0.16, axleY + 0.16, 0.52], [0.16, axleY + 0.16, 0.52], 0.014, 0.014, IRON, 6);

  // ---- barrel: axis from breech base toward -Z, elevated
  const dir: V3 = [0, Math.sin(elev), -Math.cos(elev)];
  const base: V3 = [0, axleY + (style === 'bombard' ? 0.42 : 0.52), 0.62];
  const at = (d: number): V3 => [base[0] + dir[0] * d, base[1] + dir[1] * d, base[2] + dir[2] * d];
  const seg = (d0: number, d1: number, r0: number, r1: number, color: number, segN = 14) => {
    const a = at(d0), b = at(d1);
    beam(steel, a, b, r0, r1, color, segN);
  };
  const L = barrelLen;
  seg(0, L * 0.34, rBreech, rBreech * 0.92, barrelCol);                    // first reinforce
  seg(L * 0.34, L * 0.68, rBreech * 0.88, rMuzzle * 1.12, shade(barrelCol, 1.05)); // second reinforce
  seg(L * 0.68, L * 0.96, rMuzzle * 1.08, rMuzzle, barrelCol);              // chase
  seg(L * 0.96, L, rMuzzle * 1.22, rMuzzle * 1.28, shade(barrelCol, 1.1));  // muzzle swell
  // reinforcing rings
  for (const [d, rr] of [[0.06, 1.1], [L * 0.34, 1.13], [L * 0.68, 1.14], [L * 0.9, 1.1]] as [number, number][]) {
    const rHere = rBreech + (rMuzzle - rBreech) * (d / L);
    seg(d - 0.045, d + 0.045, rHere * rr, rHere * rr, shade(barrelCol, 0.88));
  }
  // bore: dark disc just inside the muzzle face
  const muz = at(L + 0.002);
  steel.push(P.cyl(rMuzzle * 0.68, rMuzzle * 0.68, 0.03, 0x14100c,
    { x: muz[0], y: muz[1], z: muz[2], rx: elev - Math.PI / 2 }, 14));
  // trunnions
  const tr = at(L * 0.42);
  steel.push(P.cyl(0.075, 0.075, 0.78, shade(barrelCol, 0.9), { x: 0, y: tr[1], z: tr[2], rz: Math.PI / 2 }, 10));
  // cascabel: neck + ball behind the breech (small knob on the 1877 steel gun)
  const casR = P1877 ? 0.07 : style === 'bombard' ? 0.16 : 0.13;
  const neckA = at(-0.02), neckB = at(-0.2);
  beam(steel, neckA, neckB, rBreech * 0.55, casR * 0.8, shade(barrelCol, 0.95), 10);
  const cas = at(-0.2 - casR * 0.7);
  steel.push(P.sphere(casR, shade(barrelCol, 1.08), { x: cas[0], y: cas[1], z: cas[2] }, 11, 9));
  if (P1877) {
    // breech block + lever (Krupp sliding wedge suggestion)
    const bb = at(0.05);
    steel.push(P.box(0.3, 0.34, 0.3, IRON_L, { x: 0, y: bb[1] + 0.03, z: bb[2] + 0.08 }));
    beam(steel, [0.16, bb[1] + 0.1, bb[2] + 0.1], [0.42, bb[1] - 0.08, bb[2] + 0.3], 0.02, 0.016, STEEL_D, 6);
    steel.push(P.sphere(0.04, WOOD_D, { x: 0.44, y: bb[1] - 0.1, z: bb[2] + 0.32 }, 8, 6));
  }
  if (P1700) {
    // dolphin lifting handles on top of the barrel
    for (const d of [L * 0.3, L * 0.62]) {
      const p = at(d);
      const rHere = rBreech + (rMuzzle - rBreech) * (d / L);
      steel.push(P.torus(0.085, 0.022, shade(BRONZE, 1.12),
        { x: 0, y: p[1] + rHere + 0.02, z: p[2], ry: Math.PI / 2 }, Math.PI));
    }
    // vent field + touch hole
    const v = at(0.18);
    steel.push(P.cyl(0.035, 0.05, 0.07, BRONZE_D, { x: 0, y: v[1] + rBreech, z: v[2] }, 8));
  }
  if (style === 'bombard') {
    // rope + iron hoop bindings around the staves of the great barrel
    for (let i = 0; i < 7; i++) {
      const d = 0.15 + i * (L - 0.3) / 6;
      const p = at(d);
      const rHere = rBreech + (rMuzzle - rBreech) * (d / L);
      const parts = i % 2 ? vc : steel;
      parts.push(P.torus(rHere + 0.015, 0.032, i % 2 ? ROPE_D : IRON,
        { x: 0, y: p[1], z: p[2], rx: elev }, 14));
    }
    // massive bed beams under the barrel
    for (const s of [-1, 1]) {
      vc.push(P.box(0.24, 0.34, 1.7, WOOD_D, { x: s * 0.42, y: axleY + 0.28, z: -0.1, jitter: 0.1 }));
    }
  }

  // ---- kit beside the gun: shot pyramid, powder barrel, ramrod, bucket
  const ballR = style === 'bombard' ? 0.27 : P1700 ? 0.145 : 0.125;
  ballPyramid(steel, wheelX + 0.85, -0.35, ballR, style === 'bombard' ? STONE_D : IRON);
  powderBarrel(vc, steel, -wheelX - 0.8, 0.55);
  // ramrod with sponge head leaning on the right wheel
  beam(vc, [wheelX + 0.32, 0.02, -1.15], [wheelX - 0.05, wheelR * 1.72, -0.28], 0.024, 0.02, WOOD_PALE, 7);
  vc.push(P.sphere(0.075, CANVAS_D, { x: wheelX - 0.07, y: wheelR * 1.78, z: -0.24, sy: 1.25 }, 9, 7));
  steel.push(P.cyl(0.055, 0.045, 0.09, BRONZE_D, { x: wheelX + 0.34, y: 0.06, z: -1.18, rx: 0.5 }, 9));
  // water bucket by the trail
  vc.push(P.cyl(0.17, 0.14, 0.3, WOOD, { x: -0.62, y: 0.15, z: 1.55, jitter: 0.1 }, 10));
  steel.push(P.cyl(0.175, 0.175, 0.03, IRON, { x: -0.62, y: 0.27, z: 1.55 }, 11));
  steel.push(P.torus(0.15, 0.011, IRON_L, { x: -0.62, y: 0.3, z: 1.55 }, Math.PI));
  vc.push(P.cyl(0.155, 0.155, 0.02, 0x3d5a66, { x: -0.62, y: 0.28, z: 1.55 }, 10));

  return assemble(vc, steel, style === '1700' ? 31 : style === '1877' ? 37 : 41);
}

export function buildBallista(): THREE.Group {
  const vc: Part[] = [], steel: Part[] = [];
  const frameY = 0.82, skeinY = 1.08;
  // splayed legs + ground sills
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    beamBox(vc, [sx * 0.52, frameY, sz * 0.72], [sx * 0.78, 0.02, sz * 1.0], 0.13, 0.13, WOOD_D, 0.08);
  }
  for (const s of [-1, 1]) {
    vc.push(P.box(0.16, 0.12, 2.2, WOOD_D, { x: s * 0.78, y: 0.06, jitter: 0.08 })); // sills
    vc.push(P.box(0.15, 0.16, 1.9, WOOD, { x: s * 0.52, y: frameY, jitter: 0.08 })); // side rails
    beamBox(vc, [s * 0.55, 0.15, -0.85], [s * 0.52, frameY, 0.55], 0.09, 0.09, shade(WOOD, 0.9)); // braces
  }
  for (const z of [-0.78, 0.05, 0.82]) {
    vc.push(P.box(1.25, 0.15, 0.16, shade(WOOD, 1.05), { y: frameY - 0.02, z, jitter: 0.08 })); // cross beams
  }
  // front uprights carrying the torsion frame
  for (const s of [-1, 1]) {
    vc.push(P.box(0.15, 0.78, 0.15, WOOD, { x: s * 0.58, y: frameY + 0.3, z: -0.72, jitter: 0.08 }));
    vc.push(P.box(0.15, 0.5, 0.15, shade(WOOD, 0.92), { x: s * 0.58, y: frameY + 0.16, z: -0.3, jitter: 0.08 }));
  }
  vc.push(P.box(1.45, 0.14, 0.18, WOOD_D, { y: skeinY + 0.38, z: -0.72, jitter: 0.06 })); // top crossbar
  vc.push(P.box(1.45, 0.13, 0.18, WOOD_D, { y: skeinY - 0.38, z: -0.72, jitter: 0.06 })); // bottom crossbar

  // torsion skeins: vertical rope bundles with iron washers
  const armTips: V3[] = [];
  for (const s of [-1, 1]) {
    const x = s * 0.58;
    vc.push(P.cyl(0.185, 0.185, 0.62, ROPE_D, { x, y: skeinY, z: -0.72, jitter: 0.15 }, 12));
    for (let i = 0; i < 6; i++) {
      vc.push(P.cyl(0.196, 0.196, 0.05, i % 2 ? ROPE : shade(ROPE_D, 0.85),
        { x, y: skeinY - 0.26 + i * 0.105, z: -0.72 }, 12));
    }
    for (const dy of [-0.35, 0.35]) {
      steel.push(P.cyl(0.21, 0.21, 0.045, IRON_L, { x, y: skeinY + dy, z: -0.72 }, 12)); // washer
      beam(steel, [x - 0.24, skeinY + dy + 0.05, -0.72], [x + 0.24, skeinY + dy + 0.05, -0.72], 0.018, 0.018, IRON, 6); // tension pin
    }
    // arm thrust through the skein, angled out and forward
    const root: V3 = [x, skeinY + 0.02, -0.72];
    const tip: V3 = [s * 1.28, skeinY + 0.1, -1.28];
    armTips.push(tip);
    beam(vc, [x - s * 0.12, skeinY, -0.6], tip, 0.075, 0.042, WOOD_L, 8, 0.06);
    steel.push(P.sphere(0.052, IRON, { x: tip[0], y: tip[1], z: tip[2] }, 8, 6)); // arm cap / string nock
    void root;
  }
  // bowstring drawn back to the slider
  const slider: V3 = [0, skeinY + 0.06, 0.32];
  for (const tip of armTips) beam(vc, tip, slider, 0.013, 0.013, 0xd9cba6, 5);

  // central trough with groove, slider block, loaded bolt pointing -Z
  vc.push(P.box(0.2, 0.13, 2.15, WOOD_L, { y: skeinY - 0.04, z: -0.05, jitter: 0.06 }));
  vc.push(P.box(0.07, 0.03, 2.0, WOOD_D, { y: skeinY + 0.035, z: -0.1 }));
  vc.push(P.box(0.16, 0.11, 0.3, WOOD_D, { y: skeinY + 0.05, z: 0.42 })); // slider
  steel.push(P.box(0.05, 0.09, 0.05, IRON, { y: skeinY + 0.12, z: 0.34 })); // trigger claw
  vc.push(P.cyl(0.028, 0.033, 1.55, WOOD_PALE, { y: skeinY + 0.07, z: -0.55, rx: Math.PI / 2 }, 8)); // bolt shaft
  steel.push(P.cone(0.055, 0.24, STEEL, { y: skeinY + 0.07, z: -1.44, rx: -Math.PI / 2, sz: 0.45 }, 6)); // bolt head
  vc.push(P.box(0.16, 0.02, 0.22, CREAM, { y: skeinY + 0.07, z: 0.18 })); // fletching
  vc.push(P.box(0.02, 0.16, 0.22, shade(CREAM, 0.9), { y: skeinY + 0.07, z: 0.18 }));

  // rear winch with handspikes + ratchet
  vc.push(P.cyl(0.09, 0.09, 1.0, WOOD_D, { y: frameY + 0.08, z: 0.88, rz: Math.PI / 2 }, 10));
  for (let i = 0; i < 5; i++) {
    vc.push(P.torus(0.095, 0.016, ROPE, { x: -0.14 + i * 0.07, y: frameY + 0.08, z: 0.88, ry: Math.PI / 2 }));
  }
  for (const s of [-1, 1]) {
    steel.push(P.cyl(0.16, 0.16, 0.04, IRON_L, { x: s * 0.46, y: frameY + 0.08, z: 0.88, rz: Math.PI / 2 }, 10));
    beam(vc, [s * 0.55, frameY + 0.08, 0.88], [s * 0.72, frameY + 0.52, 0.7], 0.026, 0.02, WOOD_L, 7); // handspike
  }
  beam(vc, [0, skeinY + 0.02, 0.55], [0, frameY + 0.14, 0.86], 0.014, 0.014, ROPE, 5); // draw rope

  // spare bolts leaning on the frame + rope coil
  for (let i = 0; i < 3; i++) {
    const x = 0.95 + i * 0.09;
    beam(vc, [x, 0.02, 0.55], [x - 0.18, 1.18, 0.28], 0.024, 0.02, WOOD_PALE, 7);
    steel.push(P.cone(0.04, 0.16, STEEL_D, { x: x - 0.2, y: 1.26, z: 0.26, rz: 0.15, sz: 0.5 }, 6));
  }
  vc.push(P.torus(0.24, 0.055, ROPE, { x: -1.05, y: 0.06, z: 0.5, rx: Math.PI / 2, jitter: 0.1 }));
  vc.push(P.torus(0.18, 0.05, shade(ROPE, 0.9), { x: -1.05, y: 0.15, z: 0.5, rx: Math.PI / 2, jitter: 0.1 }));

  return assemble(vc, steel, 43);
}

export function buildMortar(): THREE.Group {
  const vc: Part[] = [], steel: Part[] = [];
  // heavy timber bed: base planks + angled cheeks
  for (let i = -1; i <= 1; i++) {
    vc.push(P.box(0.34, 0.14, 1.5, shade(WOOD_D, 1 + i * 0.06), { x: i * 0.36, y: 0.07, jitter: 0.1 }));
  }
  for (const s of [-1, 1]) {
    beamBox(vc, [s * 0.36, 0.12, 0.55], [s * 0.36, 0.78, -0.28], 0.17, 0.3, WOOD, 0.08);
    vc.push(P.box(0.17, 0.5, 0.24, shade(WOOD, 0.92), { x: s * 0.36, y: 0.36, z: 0.5, jitter: 0.08 }));
    for (const [by, bz] of [[0.3, 0.42], [0.55, 0.05]] as [number, number][]) {
      steel.push(P.sphere(0.035, IRON, { x: s * 0.46, y: by, z: bz }, 7, 6));
    }
  }
  vc.push(P.box(0.9, 0.14, 0.2, shade(WOOD, 0.88), { y: 0.2, z: -0.55, jitter: 0.08 })); // front transom
  // elevating wedge under the breech
  vc.push(P.taper(0.1, 0.34, 0.42, WOOD_L, { y: 0.32, z: 0.42, rx: 0.5, jitter: 0.08 }));

  // stubby barrel at ~55 degrees, muzzle up and toward -Z
  const elev = 0.96;
  const dir: V3 = [0, Math.sin(elev), -Math.cos(elev)];
  const base: V3 = [0, 0.42, 0.3];
  const at = (d: number): V3 => [0, base[1] + dir[1] * d, base[2] + dir[2] * d];
  beam(steel, at(-0.05), at(0.4), 0.3, 0.33, BRONZE_D, 14);          // chamber
  beam(steel, at(0.4), at(0.92), 0.33, 0.29, BRONZE, 14);             // bore section
  beam(steel, at(0.92), at(1.02), 0.35, 0.36, shade(BRONZE, 1.1), 14); // muzzle ring
  beam(steel, at(0.36), at(0.46), 0.37, 0.37, shade(BRONZE, 0.85), 14); // reinforce ring
  const muz = at(1.025);
  steel.push(P.cyl(0.24, 0.24, 0.04, 0x14100c, { x: 0, y: muz[1], z: muz[2], rx: elev - Math.PI / 2 }, 14)); // bore
  const tr = at(0.22);
  steel.push(P.cyl(0.07, 0.07, 0.92, BRONZE_D, { y: tr[1], z: tr[2], rz: Math.PI / 2 }, 10)); // trunnions
  const cas = at(-0.22);
  beam(steel, at(-0.05), cas, 0.16, 0.09, BRONZE_D, 10);
  steel.push(P.sphere(0.12, BRONZE, { x: 0, y: cas[1], z: cas[2] }, 10, 8)); // cascabel
  const vent = at(0.12);
  steel.push(P.cyl(0.03, 0.045, 0.08, BRONZE_D, { x: 0.2, y: vent[1] + 0.18, z: vent[2] + 0.1, rz: -0.7 }, 8));

  // shells beside the bed, one with its fuse showing
  const shellAt = (x: number, z: number, y: number, fuse: boolean) => {
    steel.push(P.sphere(0.2, IRON, { x, y, z }, 11, 9));
    steel.push(P.cyl(0.202, 0.202, 0.018, IRON_L, { x, y, z }, 12));
    if (fuse) {
      vc.push(P.cyl(0.035, 0.045, 0.12, WOOD_PALE, { x, y: y + 0.22, z, rz: 0.15 }, 8));
      vc.push(P.sphere(0.028, 0xd8c9a0, { x: x - 0.02, y: y + 0.3, z }, 7, 6));
    }
  };
  shellAt(0.92, -0.25, 0.2, true);
  shellAt(1.32, 0.12, 0.2, false);
  shellAt(0.98, 0.32, 0.2, false);
  shellAt(1.13, 0.03, 0.52, true);
  powderBarrel(vc, steel, -0.95, 0.45, 0.24, 0.55);
  // ramrod / sponge staff leaning on the bed
  beam(vc, [-0.72, 0.02, -0.75], [-0.4, 1.05, -0.15], 0.022, 0.018, WOOD_PALE, 7);
  vc.push(P.sphere(0.07, CANVAS_D, { x: -0.39, y: 1.1, z: -0.13, sy: 1.3 }, 9, 7));

  return assemble(vc, steel, 47);
}

// ================================================================= banners
export type BannerGlyph = 'aurochs' | 'eagle' | 'crescent' | 'spqr' | 'cross' | 'draco' | 'tugh';

function css(hex: number): string {
  return '#' + hex.toString(16).padStart(6, '0');
}

function star(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string) {
  g.fillStyle = color;
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
    if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
  }
  g.closePath(); g.fill();
}

function crescent(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, fg: string, bg: string) {
  g.fillStyle = fg;
  g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
  g.fillStyle = bg;
  g.beginPath(); g.arc(cx + r * 0.42, cy - r * 0.12, r * 0.86, 0, Math.PI * 2); g.fill();
}

/** Original bold glyph drawings, one per banner tradition. */
function drawGlyph(g: CanvasRenderingContext2D, w: number, h: number,
  glyph: BannerGlyph, bg: string, fg: string) {
  const cx = w / 2, cy = h / 2 + 6;
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  // double border + corner studs
  g.strokeStyle = fg; g.lineWidth = 7; g.strokeRect(14, 14, w - 28, h - 28);
  g.lineWidth = 2.5; g.strokeRect(30, 30, w - 60, h - 60);
  for (const [x, y] of [[14, 14], [w - 14, 14], [14, h - 14], [w - 14, h - 14]] as [number, number][]) {
    g.fillStyle = fg; g.beginPath(); g.arc(x, y, 9, 0, Math.PI * 2); g.fill();
  }
  // fringe ticks along the bottom edge
  g.fillStyle = fg;
  for (let x = 34; x < w - 30; x += 26) {
    g.beginPath(); g.moveTo(x, h - 16); g.lineTo(x + 13, h - 16); g.lineTo(x + 6.5, h - 34); g.closePath(); g.fill();
  }

  if (glyph === 'aurochs') {
    // great curved horns
    g.strokeStyle = fg; g.lineCap = 'round';
    for (const s of [-1, 1]) {
      g.lineWidth = 30;
      g.beginPath();
      g.moveTo(cx + s * 52, cy - 42);
      g.quadraticCurveTo(cx + s * 150, cy - 78, cx + s * 168, cy - 158);
      g.stroke();
      // ear
      g.fillStyle = fg;
      g.beginPath();
      g.ellipse(cx + s * 88, cy - 6, 34, 15, s * 0.55, 0, Math.PI * 2);
      g.fill();
    }
    // head: broad forehead tapering to the muzzle
    g.fillStyle = fg;
    g.beginPath();
    g.moveTo(cx - 68, cy - 68); g.lineTo(cx + 68, cy - 68);
    g.lineTo(cx + 50, cy + 52); g.lineTo(cx + 27, cy + 118);
    g.lineTo(cx - 27, cy + 118); g.lineTo(cx - 50, cy + 52);
    g.closePath(); g.fill();
    // forelock tuft + eyes cut in bg
    g.fillStyle = bg;
    g.beginPath();
    g.moveTo(cx - 30, cy - 66); g.lineTo(cx + 30, cy - 66); g.lineTo(cx, cy - 18);
    g.closePath(); g.fill();
    for (const s of [-1, 1]) {
      g.beginPath(); g.arc(cx + s * 36, cy - 8, 9, 0, Math.PI * 2); g.fill();
    }
    // muzzle + nostrils
    g.beginPath(); g.ellipse(cx, cy + 92, 30, 24, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = fg;
    for (const s of [-1, 1]) {
      g.beginPath(); g.ellipse(cx + s * 14, cy + 92, 6, 9, s * 0.4, 0, Math.PI * 2); g.fill();
    }
    star(g, cx, cy - 128, 30, fg); // the star between the horns
  } else if (glyph === 'eagle') {
    // spread wings with feather scallops
    g.fillStyle = fg;
    for (const s of [-1, 1]) {
      g.beginPath();
      g.moveTo(cx + s * 22, cy - 44);
      g.lineTo(cx + s * 178, cy - 132);
      g.lineTo(cx + s * 188, cy - 58);
      g.lineTo(cx + s * 132, cy - 40);
      g.lineTo(cx + s * 148, cy + 4);
      g.lineTo(cx + s * 92, cy - 8);
      g.lineTo(cx + s * 98, cy + 46);
      g.lineTo(cx + s * 38, cy + 34);
      g.closePath(); g.fill();
      // feather separations
      g.strokeStyle = bg; g.lineWidth = 5;
      for (let i = 0; i < 3; i++) {
        g.beginPath();
        g.moveTo(cx + s * (52 + i * 34), cy - 30 - i * 16);
        g.lineTo(cx + s * (92 + i * 36), cy + 18 - i * 6);
        g.stroke();
      }
    }
    // tail fan
    g.fillStyle = fg;
    g.beginPath();
    g.moveTo(cx - 26, cy + 58); g.lineTo(cx + 26, cy + 58);
    g.lineTo(cx + 44, cy + 128); g.lineTo(cx - 44, cy + 128);
    g.closePath(); g.fill();
    g.strokeStyle = bg; g.lineWidth = 4;
    for (const dx of [-22, 0, 22]) {
      g.beginPath(); g.moveTo(cx + dx * 0.5, cy + 66); g.lineTo(cx + dx, cy + 122); g.stroke();
    }
    // body
    g.fillStyle = fg;
    g.beginPath(); g.ellipse(cx, cy + 8, 36, 66, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = bg; g.lineWidth = 4;
    for (let i = 0; i < 3; i++) {
      g.beginPath(); g.arc(cx, cy - 18 + i * 30, 20, 0.25, Math.PI - 0.25); g.stroke();
    }
    // crowned head in profile, cross in the beak (Wallachia)
    g.fillStyle = fg;
    g.beginPath(); g.arc(cx + 6, cy - 76, 27, 0, Math.PI * 2); g.fill();
    g.beginPath(); // beak
    g.moveTo(cx + 28, cy - 88); g.lineTo(cx + 62, cy - 72); g.lineTo(cx + 28, cy - 60);
    g.closePath(); g.fill();
    for (let i = -1; i <= 1; i++) { // crown points
      g.beginPath();
      g.moveTo(cx + 6 + i * 20 - 9, cy - 98);
      g.lineTo(cx + 6 + i * 20, cy - 128);
      g.lineTo(cx + 6 + i * 20 + 9, cy - 98);
      g.closePath(); g.fill();
    }
    g.fillStyle = bg;
    g.beginPath(); g.arc(cx + 14, cy - 80, 6, 0, Math.PI * 2); g.fill();
    // cross held ahead of the beak
    g.fillStyle = fg;
    g.fillRect(cx + 68, cy - 104, 11, 52);
    g.fillRect(cx + 54, cy - 90, 39, 11);
    // legs + talons
    g.strokeStyle = fg; g.lineWidth = 9; g.lineCap = 'round';
    for (const s of [-1, 1]) {
      g.beginPath(); g.moveTo(cx + s * 24, cy + 62); g.lineTo(cx + s * 52, cy + 104); g.stroke();
      for (let i = -1; i <= 1; i++) {
        g.lineWidth = 6;
        g.beginPath();
        g.moveTo(cx + s * 52, cy + 104);
        g.lineTo(cx + s * 52 + i * 16, cy + 122);
        g.stroke();
      }
    }
  } else if (glyph === 'crescent') {
    crescent(g, cx - 34, cy - 6, 112, fg, bg);
    star(g, cx + 66, cy - 22, 40, fg);
  } else if (glyph === 'spqr') {
    // laurel wreath: two branches of leaves sweeping up from the bottom
    g.fillStyle = fg;
    for (const s of [-1, 1]) {
      for (let i = 0; i < 9; i++) {
        const a = (80 - i * 20) * Math.PI / 180; // bottom -> side -> top of the ellipse
        const x = cx + s * Math.cos(a) * 198;
        const y = cy + 18 + Math.sin(a) * 128;
        g.save();
        g.translate(x, y);
        g.rotate(s * (0.5 + i * 0.16));
        g.beginPath(); g.ellipse(0, 0, 13, 30, 0, 0, Math.PI * 2); g.fill();
        g.restore();
      }
    }
    // small eagle silhouette above the letters
    g.beginPath();
    g.moveTo(cx - 74, cy - 118); g.lineTo(cx - 14, cy - 92); g.lineTo(cx, cy - 122);
    g.lineTo(cx + 14, cy - 92); g.lineTo(cx + 74, cy - 118); g.lineTo(cx + 60, cy - 84);
    g.lineTo(cx + 12, cy - 74); g.lineTo(cx, cy - 58); g.lineTo(cx - 12, cy - 74);
    g.lineTo(cx - 60, cy - 84);
    g.closePath(); g.fill();
    g.font = '700 104px Georgia, "Times New Roman", serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('SPQR', cx, cy + 22);
    g.fillRect(cx - 120, cy + 92, 240, 7);
    star(g, cx, cy + 122, 15, fg);
  } else if (glyph === 'cross') {
    g.strokeStyle = fg; g.lineWidth = 8;
    g.beginPath(); g.arc(cx, cy - 4, 118, 0, Math.PI * 2); g.stroke();
    g.fillStyle = fg;
    // flared-arm cross
    g.beginPath();
    const t = 21, L = 104, F = 40;
    g.moveTo(cx - F, cy - 4 - L); g.lineTo(cx + F, cy - 4 - L); g.lineTo(cx + t, cy - 4 - t);
    g.lineTo(cx + L, cy - 4 - F); g.lineTo(cx + L, cy - 4 + F); g.lineTo(cx + t, cy - 4 + t);
    g.lineTo(cx + F, cy - 4 + L); g.lineTo(cx - F, cy - 4 + L); g.lineTo(cx - t, cy - 4 + t);
    g.lineTo(cx - L, cy - 4 + F); g.lineTo(cx - L, cy - 4 - F); g.lineTo(cx - t, cy - 4 - t);
    g.closePath(); g.fill();
    g.fillStyle = bg;
    g.beginPath(); g.arc(cx, cy - 4, 17, 0, Math.PI * 2); g.fill();
    for (const [dx, dy] of [[-168, -104], [168, -104], [-168, 96], [168, 96]] as [number, number][]) {
      star(g, cx + dx, cy + dy, 19, fg);
    }
  } else if (glyph === 'draco') {
    // striped, scaled windsock body
    for (let i = 0; i < 6; i++) {
      g.fillStyle = i % 2 ? fg : bg;
      g.fillRect(30, 30 + i * ((h - 60) / 6), w - 60, (h - 60) / 6);
    }
    g.strokeStyle = bg; g.lineWidth = 4;
    for (let row = 0; row < 5; row++) {
      for (let col = 0; col < 9; col++) {
        const x = 62 + col * 52 + (row % 2) * 26;
        const y = 66 + row * 56;
        g.beginPath(); g.arc(x, y, 24, 0.15, Math.PI - 0.15); g.stroke();
      }
    }
    g.fillStyle = fg;
    g.fillRect(30, 30, 26, h - 60); // hoist band
  } else { // tugh pennant
    crescent(g, cx - 26, cy - 10, 78, fg, bg);
    star(g, cx + 52, cy - 24, 30, fg);
    g.fillStyle = fg;
    for (let i = 0; i < 5; i++) g.fillRect(cx - 90 + i * 42, cy + 96, 22, 34);
  }
}

export function buildBanner(glyph: BannerGlyph, bg: number, fg?: number): THREE.Group {
  const vc: Part[] = [], steel: Part[] = [];
  // default foreground: gold on dark grounds, deep red on light ones
  const lum = ((bg >> 16 & 255) * 0.3 + (bg >> 8 & 255) * 0.59 + (bg & 255) * 0.11) / 255;
  const fgCol = fg ?? (lum < 0.5 ? 0xe3c26a : 0x7e1f1a);

  // pole ~3.4 m with a ground spike and a wrapped grip section
  vc.push(P.cyl(0.032, 0.042, 3.4, WOOD_D, { y: 1.7, jitter: 0.08 }, 9));
  steel.push(P.cone(0.045, 0.22, IRON, { y: 0.11, rx: Math.PI }, 8));
  vc.push(P.cyl(0.05, 0.05, 0.5, LEATHER_D, { y: 1.15 }, 9));
  for (let i = 0; i < 5; i++) {
    vc.push(P.cyl(0.054, 0.054, 0.016, shade(LEATHER, 1.25), { y: 0.95 + i * 0.1 }, 9));
  }

  const isDraco = glyph === 'draco', isTugh = glyph === 'tugh';
  const clothW = isTugh ? 0.72 : 1.28;
  const clothH = isTugh ? 0.46 : 0.88;
  const clothX = (isDraco ? 0.24 : 0.07) + clothW / 2;
  const clothTop = 3.26; // cloth hangs clothTop-clothH .. clothTop

  // crossbar the cloth hangs from, with end knobs and hanging cords
  if (!isDraco) {
    vc.push(P.cyl(0.024, 0.024, clothW + 0.22, WOOD, { x: clothX - 0.02, y: clothTop + 0.045, rz: Math.PI / 2 }, 8));
    steel.push(P.sphere(0.042, GOLD, { x: clothX + clothW / 2 + 0.1, y: clothTop + 0.045 }, 9, 7));
    for (const fx of [0.12, 0.5, 0.88]) {
      const x = clothX - clothW / 2 + clothW * fx;
      beam(vc, [x, clothTop + 0.045, 0], [x, clothTop - 0.01, 0], 0.007, 0.007, ROPE, 5);
    }
  }

  // finial per tradition
  if (glyph === 'crescent' || isTugh) {
    steel.push(P.torus(0.13, 0.028, GOLD, { y: 3.56, rz: Math.PI * 0.72 }, Math.PI * 1.55));
    steel.push(P.sphere(0.045, GOLD, { y: 3.44 }, 9, 7));
  } else if (glyph === 'cross') {
    steel.push(P.box(0.045, 0.34, 0.045, GOLD, { y: 3.56 }));
    steel.push(P.box(0.2, 0.045, 0.045, GOLD, { y: 3.62 }));
    steel.push(P.sphere(0.05, GOLD, { y: 3.4 }, 9, 7));
  } else if (glyph === 'spqr' || glyph === 'eagle') {
    steel.push(P.sphere(0.07, GOLD, { y: 3.46 }, 10, 8));
    for (const s of [-1, 1]) {
      steel.push(P.box(0.3, 0.05, 0.02, GOLD, { x: s * 0.16, y: 3.56, rz: s * 0.5 }));
      steel.push(P.box(0.22, 0.04, 0.02, shade(GOLD, 0.9), { x: s * 0.14, y: 3.47, rz: s * 0.28 }));
    }
    steel.push(P.cone(0.05, 0.14, GOLD, { y: 3.62 }, 8)); // eagle head suggestion
  } else if (glyph === 'aurochs') {
    steel.push(P.sphere(0.065, GOLD, { y: 3.45 }, 10, 8));
    for (const s of [-1, 1]) {
      steel.push(P.torus(0.11, 0.02, GOLD, { x: s * 0.1, y: 3.52, rz: s > 0 ? -0.5 : 0.97 }, Math.PI * 0.85));
    }
  }

  if (isDraco) {
    // wolf-head windsock mouth at the top of the pole, jaws agape toward +X
    const hy = 3.22;
    steel.push(P.box(0.3, 0.2, 0.18, BRONZE, { x: 0.1, y: hy }));
    steel.push(P.taper(0.09, 0.16, 0.34, BRONZE, { x: 0.38, y: hy + 0.03, rz: -Math.PI / 2, sz: 0.85 })); // upper snout
    steel.push(P.taper(0.06, 0.12, 0.3, shade(BRONZE, 0.85), { x: 0.34, y: hy - 0.14, rz: -Math.PI / 2 + 0.38, sz: 0.7 })); // lower jaw
    steel.push(P.sphere(0.045, 0x8c1f1f, { x: 0.16, y: hy + 0.06, z: 0.1 }, 8, 6)); // eyes
    steel.push(P.sphere(0.045, 0x8c1f1f, { x: 0.16, y: hy + 0.06, z: -0.1 }, 8, 6));
    for (const s of [-1, 1]) {
      steel.push(P.cone(0.055, 0.2, BRONZE_D, { x: 0.0, y: hy + 0.18, z: s * 0.07, rz: 0.25, rx: s * 0.2 }, 6)); // ears
    }
    for (let i = 0; i < 4; i++) { // fangs
      steel.push(P.cone(0.016, 0.07, BONE, { x: 0.34 + i * 0.07, y: hy - 0.045, z: 0.045, rx: Math.PI }, 5));
      steel.push(P.cone(0.016, 0.07, BONE, { x: 0.34 + i * 0.07, y: hy - 0.045, z: -0.045, rx: Math.PI }, 5));
    }
    for (let i = 0; i < 4; i++) { // crest spikes down the neck
      steel.push(P.cone(0.04, 0.15 - i * 0.02, BRONZE_D, { x: 0.05 - i * 0.02, y: hy + 0.14 - i * 0.015, rz: 0.5 + i * 0.15 }, 6));
    }
    steel.push(P.torus(0.14, 0.025, BRONZE_D, { x: 0.22, y: hy - 0.02, ry: Math.PI / 2 })); // mouth ring
  }

  if (isTugh) {
    // three tiers of hanging horsetail hair under gilt caps
    const hair = 0x2e2118;
    for (let tier = 0; tier < 3; tier++) {
      const capY = 3.18 - tier * 0.52;
      const r = 0.3 - tier * 0.03;
      steel.push(P.cyl(r * 0.72, r * 0.85, 0.09, GOLD, { y: capY }, 12));
      steel.push(P.sphere(0.05, GOLD, { y: capY + 0.07 }, 8, 6));
      vc.push(P.cone(r, 0.52, shade(hair, 1 + tier * 0.12), { y: capY - 0.3, rx: Math.PI, jitter: 0.18 }, 12));
      // strand lines over the cone surface
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 + tier * 0.3;
        beam(vc, [Math.cos(a) * r * 0.8, capY - 0.06, Math.sin(a) * r * 0.8],
          [Math.cos(a) * r * 0.18, capY - 0.54, Math.sin(a) * r * 0.18],
          0.008, 0.005, shade(hair, 1.5), 4);
      }
      vc.push(P.torus(r * 0.55, 0.018, RED, { y: capY - 0.2, rx: Math.PI / 2 })); // binding cord
    }
  }

  const group = assemble(vc, steel, 53);

  // Cloth rig: pole is vertical, crossbar horizontal along X at
  // clothTop + 0.045. The cloth mesh origin is its TOP EDGE (geometry
  // translated down by clothH/2), so the mesh sits at clothTop hanging
  // from the crossbar: rotation.x swings it about the crossbar axis and
  // scale grows downward, never detaching the top edge. Wave is CPU
  // vertex z-displacement from userData.base (see movement.ts); the
  // static bulge is scaled by v so the top edge (v = 0) stays on the bar.
  const tex = canvasTex(512, Math.round(512 * clothH / clothW), (g, w, h) =>
    drawGlyph(g, w, h, glyph, css(bg), css(fgCol)));
  const geo = new THREE.PlaneGeometry(clothW, clothH, 18, 12);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const u = (pos.getX(i) + clothW / 2) / clothW; // 0 at hoist, 1 at fly
    const v = (clothH / 2 - pos.getY(i)) / clothH; // 0 at top edge, 1 at bottom
    if (isDraco) pos.setY(i, pos.getY(i) * (1 - u * 0.72)); // taper to the tail
    pos.setZ(i, (Math.sin(u * Math.PI) * 0.035 + Math.sin(u * 9) * 0.008 * u) * v);
  }
  geo.translate(0, -clothH / 2, 0); // top edge at local y = 0
  geo.computeVertexNormals();
  const cloth = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
    map: tex, side: THREE.DoubleSide, roughness: 0.92, metalness: 0,
  }));
  cloth.name = 'cloth';
  cloth.position.set(clothX, clothTop, 0);
  cloth.castShadow = true;
  cloth.receiveShadow = true;
  cloth.userData.base = new Float32Array(pos.array);
  cloth.userData.clothW = clothW;
  cloth.userData.clothH = clothH;
  group.add(cloth);
  return group;
}

// ================================================================= tents
/** Ridge tent (roman leather / campaign canvas). Ridge runs along Z, door at -Z. */
function ridgeTent(w: number, h: number, len: number, roof: number, wall: number,
  seam: number, poles: boolean): THREE.Group {
  const vc: Part[] = [], steel: Part[] = [];
  const slope = Math.hypot(w / 2, h);
  const ang = Math.atan2(h, w / 2);
  for (const s of [-1, 1]) {
    vc.push(P.box(slope + 0.12, 0.055, len + 0.18, roof,
      { x: s * w / 4, y: h / 2, rz: -s * ang, jitter: 0.07 }));
    // seams running down the slope
    for (let i = 0; i < 4; i++) {
      const z = -len / 2 + (len * (i + 0.5)) / 4;
      const nx = Math.sin(ang) * s, ny = Math.cos(ang);
      beam(vc, [s * 0.04 + nx * 0.04, h - 0.03 + ny * 0.04, z],
        [s * (w / 2 + 0.03) + nx * 0.04, 0.04 + ny * 0.04, z], 0.013, 0.013, seam, 5);
    }
    // seam along the eave
    beam(vc, [s * (w / 2 + 0.02), 0.1, -len / 2], [s * (w / 2 + 0.02), 0.1, len / 2], 0.016, 0.016, seam, 5);
    // guy ropes to stakes
    for (const gz of [-len / 2 + 0.25, 0, len / 2 - 0.25]) {
      beam(vc, [s * (w / 2 - 0.05), 0.32, gz], [s * (w / 2 + 0.75), 0.03, gz + (gz === 0 ? 0 : Math.sign(gz) * 0.3)],
        0.009, 0.009, ROPE, 5);
      vc.push(P.cyl(0.025, 0.035, 0.3, WOOD_D,
        { x: s * (w / 2 + 0.78), y: 0.14, z: gz + (gz === 0 ? 0 : Math.sign(gz) * 0.32), rz: s * 0.35 }, 6));
    }
  }
  // triangular ends (front has the door)
  tri(vc, [-w / 2, 0, -len / 2], [0, h, -len / 2], [w / 2, 0, -len / 2], wall);
  tri(vc, [-w / 2, 0, len / 2], [w / 2, 0, len / 2], [0, h, len / 2], shade(wall, 0.94));
  // dark door opening + one flap tied back, one rolled
  const dw = w * 0.21, dh = h * 0.78;
  tri(vc, [-dw, 0.01, -len / 2 - 0.012], [0, dh, -len / 2 - 0.012], [dw, 0.01, -len / 2 - 0.012], 0x1e1712);
  tri(vc, [dw, 0.01, -len / 2 - 0.03], [0, dh, -len / 2 - 0.03], [dw + 0.34, 0.12, -len / 2 - 0.3], shade(wall, 1.06));
  vc.push(P.cyl(0.055, 0.055, dh * 0.92, shade(wall, 0.9),
    { x: -dw - 0.05, y: dh * 0.46, z: -len / 2 - 0.06, rz: 0.22 }, 8)); // rolled flap
  // ridge pole + end uprights
  vc.push(P.cyl(0.035, 0.035, len + 0.5, WOOD_D, { y: h + 0.02, rx: Math.PI / 2 }, 8));
  for (const s of [-1, 1]) {
    vc.push(P.cyl(0.04, 0.045, h + (poles ? 0.34 : 0.1), WOOD,
      { y: (h + (poles ? 0.34 : 0.1)) / 2, z: s * (len / 2 + 0.12), jitter: 0.06 }, 8));
    if (poles) steel.push(P.sphere(0.05, BRASS, { y: h + 0.38, z: s * (len / 2 + 0.12) }, 8, 6));
  }
  // groundsheet edge peeking out
  vc.push(P.box(w + 0.24, 0.035, len + 0.24, shade(seam, 0.8), { y: 0.018, jitter: 0.1 }));
  return assemble(vc, steel, 59);
}

export function buildTent(style: 'ottoman' | 'roman' | 'campaign'): THREE.Group {
  if (style === 'roman') {
    // legionary leather tent: tan panels, dark seams, no finials
    return ridgeTent(2.5, 1.75, 2.9, 0xb08a5a, 0xa37c4e, 0x77552f, false);
  }
  if (style === 'campaign') {
    return ridgeTent(2.1, 1.5, 2.5, CANVAS, shade(CANVAS, 0.94), CANVAS_D, true);
  }
  // ---- ottoman pavilion: round, striped cone roof, ~3.2 m tall
  const vc: Part[] = [], steel: Part[] = [], glow: Part[] = [];
  const R = 1.6, wallH = 1.45, roofH = 1.45;
  const panels = 12, step = (Math.PI * 2) / panels;
  for (let i = 0; i < panels; i++) {
    const ry = i * step;
    // leave the front (-Z) panel out for the entrance
    const facing = Math.atan2(Math.sin(ry), Math.cos(ry));
    if (Math.abs(Math.abs(facing) - Math.PI) < 0.01) continue;
    vc.push(P.shell(R, wallH, step + 0.02, i % 2 ? CREAM : shade(CREAM, 0.9),
      { y: wallH / 2, ry, jitter: 0.05 }));
    // vertical seam cord between panels
    const a = ry + step / 2;
    beam(vc, [Math.sin(a) * R, 0.04, Math.cos(a) * R], [Math.sin(a) * R, wallH - 0.02, Math.cos(a) * R],
      0.014, 0.014, RED, 5);
  }
  // dark interior mass so the doorway reads deep, not hollow
  vc.push(P.cyl(1.32, 1.38, wallH, 0x2a1d16, { y: wallH / 2, z: 0.28 }, 12));
  // base + top bands
  vc.push(P.cyl(R + 0.03, R + 0.03, 0.13, RED, { y: 0.09 }, 24));
  vc.push(P.cyl(R + 0.035, R + 0.035, 0.12, RED, { y: wallH - 0.04 }, 24));
  // striped cone roof, one wedge per panel
  for (let i = 0; i < panels; i++) {
    const geo = new THREE.CylinderGeometry(0.1, R + 0.38, roofH, 3, 1, false, -step / 2, step + 0.015);
    vc.push({ geo, color: i % 2 ? RED : CREAM, y: wallH + roofH / 2, ry: i * step, jitter: 0.05 });
  }
  // scalloped valance around the eave
  vc.push(P.torus(R + 0.34, 0.07, RED, { y: wallH + 0.03, rx: Math.PI / 2, sz: 0.62 }));
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    vc.push(P.ico(0.075, i % 2 ? GOLD : shade(RED, 1.15),
      { x: Math.sin(a) * (R + 0.34), y: wallH - 0.07, z: Math.cos(a) * (R + 0.34), sy: 1.3 }));
  }
  // finial: pole, gilt ball, crescent
  vc.push(P.cyl(0.03, 0.04, 0.5, WOOD_D, { y: wallH + roofH + 0.12 }, 8));
  steel.push(P.sphere(0.1, GOLD, { y: wallH + roofH + 0.3 }, 11, 9));
  steel.push(P.torus(0.14, 0.03, GOLD, { y: wallH + roofH + 0.52, rz: Math.PI * 0.72 }, Math.PI * 1.55));
  // entrance: frame poles, tied-back flaps, rug, hanging lantern
  for (const s of [-1, 1]) {
    vc.push(P.cyl(0.04, 0.045, wallH + 0.15, WOOD, { x: s * 0.48, y: (wallH + 0.15) / 2, z: -R + 0.06 }, 8));
    steel.push(P.sphere(0.055, GOLD, { x: s * 0.48, y: wallH + 0.2, z: -R + 0.06 }, 8, 6));
    const flapCol = s > 0 ? shade(RED, 1.05) : RED;
    if (s > 0) {
      tri(vc, [0.46, wallH - 0.05, -R + 0.04], [1.05, 0.35, -R + 0.42], [0.46, 0.05, -R + 0.04], flapCol);
    } else {
      tri(vc, [-0.46, wallH - 0.05, -R + 0.04], [-0.46, 0.05, -R + 0.04], [-1.05, 0.35, -R + 0.42], flapCol);
    }
  }
  vc.push(P.box(1.15, 0.16, 0.06, RED, { y: wallH + 0.02, z: -R + 0.02 })); // door lintel band
  vc.push(P.box(1.3, 0.03, 1.15, 0x7e2a30, { y: 0.02, z: -R - 0.55 })); // rug
  vc.push(P.box(1.08, 0.035, 0.93, 0xa03a34, { y: 0.025, z: -R - 0.55 }));
  vc.push(P.box(0.5, 0.04, 0.45, GOLD, { y: 0.03, z: -R - 0.55 }));
  beam(steel, [0, wallH + 0.05, -R - 0.05], [0, wallH - 0.22, -R - 0.18], 0.008, 0.008, IRON, 5);
  steel.push(P.cone(0.09, 0.09, BRASS, { y: wallH - 0.26, z: -R - 0.2 }, 8));
  glow.push(P.sphere(0.055, 0xffc46a, { y: wallH - 0.36, z: -R - 0.2, sy: 1.3 }, 8, 7));
  steel.push(P.cyl(0.05, 0.065, 0.04, BRASS, { y: wallH - 0.46, z: -R - 0.2 }, 8));
  // guy ropes + stakes (skip the entrance sector)
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    if (Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) > Math.PI - 0.45) continue;
    const ex = Math.sin(a) * (R + 0.3), ez = Math.cos(a) * (R + 0.3);
    const gx = Math.sin(a) * (R + 1.05), gz = Math.cos(a) * (R + 1.05);
    beam(vc, [ex, wallH + 0.02, ez], [gx, 0.04, gz], 0.009, 0.009, ROPE, 5);
    vc.push(P.cyl(0.025, 0.04, 0.34, WOOD_D, { x: gx, y: 0.15, z: gz, rx: Math.cos(a) * 0.4, rz: -Math.sin(a) * 0.4 }, 6));
  }
  const group = assemble(vc, steel, 61);
  const lamp = meshOf(glow, MAT.glow, 62);
  lamp.castShadow = false;
  group.add(lamp);
  return group;
}

// ================================================================= camp kit
export function buildCampfire(withLight = false): THREE.Group {
  const vc: Part[] = [], glow: Part[] = [];
  const rng = mulberry32(71);
  // ash bed + stone ring
  vc.push(P.cyl(0.52, 0.58, 0.07, 0x9a938a, { y: 0.035, jitter: 0.15 }, 12));
  vc.push(P.cyl(0.36, 0.42, 0.09, 0x4a4038, { y: 0.06, jitter: 0.15 }, 11));
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * Math.PI * 2 + rng() * 0.2;
    const r = 0.56 + rng() * 0.07;
    const s = 0.13 + rng() * 0.08;
    vc.push(P.ico(s, shade(STONE, 0.82 + rng() * 0.35),
      { x: Math.cos(a) * r, y: s * 0.74, z: Math.sin(a) * r, rx: rng() * 3, ry: rng() * 3, sy: 0.78, jitter: 0.12 }));
  }
  // criss-crossed logs, charred toward the middle
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.4;
    const tilt = 0.32 + rng() * 0.15;
    beam(vc, [Math.cos(a) * 0.44, 0.05, Math.sin(a) * 0.44],
      [Math.cos(a) * 0.06, 0.3 + tilt * 0.25, Math.sin(a) * 0.06],
      0.055, 0.042, i % 2 ? WOOD_D : shade(WOOD, 0.9), 7, 0.1);
    glow.push(P.sphere(0.045, i % 2 ? 0xd84e10 : 0xf07a18,
      { x: Math.cos(a) * 0.1, y: 0.3 + tilt * 0.22, z: Math.sin(a) * 0.1 }, 7, 6));
  }
  for (let i = 0; i < 3; i++) { // flat logs underneath
    const a = i * 1.05 + 0.2;
    beam(vc, [Math.cos(a) * -0.4, 0.09, Math.sin(a) * -0.4],
      [Math.cos(a) * 0.4, 0.11, Math.sin(a) * 0.4], 0.06, 0.055, CHAR, 7, 0.08);
  }
  // embers
  for (let i = 0; i < 9; i++) {
    const a = rng() * Math.PI * 2, r = rng() * 0.24;
    glow.push(P.ico(0.035 + rng() * 0.03, [0xc73e0c, 0xe85d12, 0xf59a1d][i % 3],
      { x: Math.cos(a) * r, y: 0.13 + rng() * 0.08, z: Math.sin(a) * r, rx: rng() * 3 }));
  }
  // layered flame cones: orange shell, amber, yellow, pale core
  const flames: [number, number, number, number][] = [
    // [radius, height, color, count]
    [0.27, 0.85, 0xe85d12, 5],
    [0.19, 0.7, 0xf59a1d, 4],
    [0.12, 0.55, 0xffd23e, 3],
    [0.07, 0.4, 0xfff3b0, 1],
  ];
  for (const [r, h, color, n] of flames) {
    for (let i = 0; i < n; i++) {
      const a = rng() * Math.PI * 2;
      const off = n === 1 ? 0 : 0.1 + rng() * 0.08;
      glow.push(P.cone(r * (0.8 + rng() * 0.4), h * (0.85 + rng() * 0.35), color,
        { x: Math.cos(a) * off, y: 0.22 + h / 2, z: Math.sin(a) * off,
          rx: (rng() - 0.5) * 0.35, rz: (rng() - 0.5) * 0.35 }, 7));
    }
  }
  const group = new THREE.Group();
  group.add(meshOf(vc, MAT.vc, 73));
  const fire = meshOf(glow, MAT.glow, 74);
  fire.castShadow = false;
  fire.receiveShadow = false;
  group.add(fire);
  if (withLight) {
    const light = new THREE.PointLight(0xff9a3c, 30, 26, 2);
    light.position.set(0, 1.2, 0);
    group.add(light);
  }
  return group;
}

export function buildPalisade(length: number): THREE.Group {
  const vc: Part[] = [], steel: Part[] = [];
  const rng = mulberry32(83 + Math.round(length * 10));
  const spacing = 0.27;
  const n = Math.max(2, Math.round(length / spacing));
  for (let i = 0; i < n; i++) {
    const x = -((n - 1) * spacing) / 2 + i * spacing;
    const h = 2.25 + rng() * 0.3;
    const tilt = (rng() - 0.5) * 0.035;
    const col = shade(WOOD, 0.82 + rng() * 0.36);
    vc.push(P.cyl(0.105, 0.125, h, col, { x, y: h / 2, rz: tilt, jitter: 0.12 }, 8));
    vc.push(P.cone(0.105, 0.34, shade(col, 1.18), { x: x - Math.sin(tilt) * h, y: h + 0.16, rz: tilt, jitter: 0.1 }, 8));
  }
  // cross rails behind (+Z) with rope lashings
  for (const ry of [0.65, 1.55]) {
    vc.push(P.cyl(0.055, 0.055, length + 0.15, WOOD_D, { y: ry, z: 0.16, rz: Math.PI / 2, jitter: 0.1 }, 8));
    const lash = Math.max(2, Math.round(length / 1.1));
    for (let i = 0; i < lash; i++) {
      const x = -length / 2 + (length * (i + 0.5)) / lash;
      vc.push(P.torus(0.085, 0.02, ROPE_D, { x, y: ry, z: 0.1, ry: Math.PI / 2 }));
    }
  }
  // diagonal brace posts every ~3 m
  const braces = Math.max(1, Math.round(length / 3));
  for (let i = 0; i < braces; i++) {
    const x = -length / 2 + (length * (i + 0.5)) / braces;
    beamBox(vc, [x, 0.02, 1.05], [x, 1.7, 0.18], 0.13, 0.13, shade(WOOD_D, 1.05), 0.08);
  }
  void steel;
  return assemble(vc, [], 89);
}

export function buildFence(length: number): THREE.Group {
  const vc: Part[] = [];
  const rng = mulberry32(97 + Math.round(length * 10));
  const bay = 1.9;
  const posts = Math.max(2, Math.round(length / bay) + 1);
  const span = length / (posts - 1);
  const postX: number[] = [];
  for (let i = 0; i < posts; i++) {
    const x = -length / 2 + i * span;
    postX.push(x);
    const h = 1.18 + rng() * 0.1;
    vc.push(P.box(0.15, h, 0.15, shade(WOOD_D, 0.9 + rng() * 0.25),
      { x, y: h / 2, rz: (rng() - 0.5) * 0.05, jitter: 0.12 }));
    vc.push(P.cone(0.11, 0.14, shade(WOOD_D, 1.1), { x, y: h + 0.06, ry: Math.PI / 4 }, 4));
  }
  // three split rails per bay, alternating faces of the posts, slight sag angles
  for (let i = 0; i < posts - 1; i++) {
    for (let r = 0; r < 3; r++) {
      const y = 0.34 + r * 0.34;
      const z = (r % 2 ? -1 : 1) * 0.11;
      const sag = (rng() - 0.5) * 0.045;
      vc.push(P.box(span + 0.22, 0.13, 0.055, shade(WOOD_L, 0.85 + rng() * 0.3),
        { x: (postX[i] + postX[i + 1]) / 2, y, z, rz: sag, rx: (rng() - 0.5) * 0.06, jitter: 0.14 }));
    }
  }
  return assemble(vc, [], 101);
}

export function buildStoneWall(length: number): THREE.Group {
  const vc: Part[] = [];
  const rng = mulberry32(103 + Math.round(length * 10));
  const rows = 4, rowH = 0.24;
  for (let row = 0; row < rows; row++) {
    let x = -length / 2 + (row % 2) * 0.18;
    while (x < length / 2 - 0.12) {
      const w = Math.min(0.34 + rng() * 0.34, length / 2 - x);
      const depth = 0.5 - row * 0.035 + rng() * 0.06;
      const mossy = rng() < 0.14;
      const col = mossy ? mix(STONE, 0x5c6e3e, 0.45) : shade(STONE, 0.8 + rng() * 0.42);
      vc.push(P.box(w - 0.025, rowH - 0.02, depth, col, {
        x: x + w / 2, y: rowH * (row + 0.5) + (rng() - 0.5) * 0.015,
        z: (rng() - 0.5) * 0.05, ry: (rng() - 0.5) * 0.05, rz: (rng() - 0.5) * 0.03,
        jitter: 0.14,
      }));
      x += w;
    }
  }
  // cap stones: slabs tilted alternately along the top
  let x = -length / 2;
  let flip = 1;
  while (x < length / 2 - 0.1) {
    const w = Math.min(0.4 + rng() * 0.25, length / 2 - x);
    vc.push(P.box(w - 0.03, 0.09, 0.52, shade(STONE_D, 0.95 + rng() * 0.3), {
      x: x + w / 2, y: rows * rowH + 0.06, rx: flip * (0.16 + rng() * 0.1),
      ry: (rng() - 0.5) * 0.06, jitter: 0.12,
    }));
    x += w;
    flip = -flip;
  }
  // a few fallen stones at the foot
  for (let i = 0; i < Math.max(2, Math.round(length / 1.6)); i++) {
    const fx = (rng() - 0.5) * length;
    const s = 0.11 + rng() * 0.1;
    vc.push(P.ico(s, shade(STONE, 0.85 + rng() * 0.3),
      { x: fx, y: s * 0.72, z: 0.48 + rng() * 0.3, rx: rng() * 3, ry: rng() * 3, sy: 0.75, jitter: 0.12 }));
  }
  return assemble(vc, [], 107);
}

// ================================================================= counts
export function equipmentTriCounts(): Record<string, number> {
  const count = (g: THREE.Group): number => {
    let n = 0;
    g.traverse((o) => {
      if (o instanceof THREE.Mesh) n += triCount(o.geometry);
    });
    return n;
  };
  return {
    cannon: count(buildCannon('1700')),
    cannon1877: count(buildCannon('1877')),
    bombard: count(buildCannon('bombard')),
    ballista: count(buildBallista()),
    mortar: count(buildMortar()),
    musket: count(buildWeapon('musket')),
    banner: count(buildBanner('aurochs', 0x274b73)),
    tent: count(buildTent('ottoman')),
    campfire: count(buildCampfire()),
  };
}
