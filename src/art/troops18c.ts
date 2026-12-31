// Troops of the 1700s, second look: sculpted bodies wearing a painted uniform.
//
// Shapes are lofted (one skin over a few rings) instead of stacked boxes and
// balls. Lapels, buttons, belts, folds and faces are paint on one small
// texture per uniform, so detail costs no triangles. Every shape comes in
// three detail levels: 0 close, 1 middle, 2 far.
//
// Joints match art.ts, so every pose, drill and test contract still applies.
import * as THREE from 'three';
import { MAT, P, mulberry32, type Part } from './geo.ts';
import type { Kit } from './kits.ts';

export type Lod = 0 | 1 | 2;

/** Every unit of the 1700s in European dress. Native nations keep their own. */
export function isLinear(kit: Kit): boolean {
  return !kit.dress && (kit.era === '1750' || /^(us|gb|de|fr)[A-Z]/.test(kit.id));
}

// ------------------------------------------------------------ texture layout
const TEX = 512;
type Region = readonly [number, number, number, number];
const R = {
  torso: [0, 0, 256, 176], skirt: [256, 0, 256, 176],
  arm: [0, 176, 128, 176], leg: [128, 176, 128, 176], head: [256, 176, 256, 176],
  hat: [0, 352, 128, 96], pack: [128, 352, 96, 96], hide: [224, 352, 64, 96],
  plain: [480, 480, 32, 32],
} as const satisfies Record<string, Region>;
type RegionName = keyof typeof R;
// Vertex class, carried as the whole part of u: what the man's own tint does.
const CLOTH = 0, SKIN = 1, HAIR = 2, HORSE = 3;

/** Build: 1 is a lean man. Far off, a little extra keeps a line readable. */
const BUILD = [1.11, 1.12, 1.2] as const;
interface Ring { y: number; rx: number; rz: number; x?: number; z?: number; v?: number; ao?: number; /** lift the front of this ring, for a coat hooked open */ up?: number }
const _c = new THREE.Color();

function toUV(region: RegionName, cls: number, u: number, v: number): [number, number] {
  const [x, y, w, h] = R[region];
  return [cls + (x + 1.5 + u * (w - 3)) / TEX, 1 - (y + 1.5 + v * (h - 3)) / TEX];
}

/** One skin over a stack of rings, top ring first. u=0 back seam, .5 front. */
function loft(rings: Ring[], seg: number, region: RegionName, color = 0xffffff, cls = CLOTH, wobble = 0, arc: [number, number] = [0, Math.PI * 2]): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
  const y0 = rings[0].y, y1 = rings[rings.length - 1].y, rng = mulberry32(seg * 31 + rings.length);
  _c.setHex(color);
  rings.forEach((r, i) => {
    const row: number[] = [];
    for (let s = 0; s <= seg; s++) {
      const a = arc[0] + s / seg * (arc[1] - arc[0]), k = s === seg ? row[0] : 1 + (rng() - .5) * wobble;
      row.push(k);
      pos.push((r.x ?? 0) + Math.sin(a) * r.rx * k, r.y + (r.up ?? 0) * Math.pow(Math.max(0, -Math.cos(a)), 2.2), (r.z ?? 0) + Math.cos(a) * r.rz * k);
      uv.push(...toUV(region, cls, s / seg, r.v ?? (y0 - r.y) / (y0 - y1)));
      const ao = r.ao ?? 1; col.push(_c.r * ao, _c.g * ao, _c.b * ao);
      if (i && s < seg) { const b = i * (seg + 1) + s, t = b - seg - 1; idx.push(t, b, t + 1, t + 1, b, b + 1); }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const n = g.getAttribute('normal'); // close the lighting seam up the back
  if (arc[1] - arc[0] > 6.2) rings.forEach((_, i) => {
    const a = i * (seg + 1), b = a + seg;
    const x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b), l = Math.hypot(x, y, z) || 1;
    n.setXYZ(a, x / l, y / l, z / l); n.setXYZ(b, x / l, y / l, z / l);
  });
  return g;
}
const place = (g: THREE.BufferGeometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) =>
  g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z));

/** Plain coloured parts (straps, metal, wood) in the same format. */
function solid(parts: Part[], cls = CLOTH, region: RegionName = 'plain'): THREE.BufferGeometry[] {
  return parts.map(p => {
    const g = p.geo;
    g.scale(p.sx ?? 1, p.sy ?? 1, p.sz ?? 1);
    place(g, p.x, p.y, p.z, p.rx, p.ry, p.rz);
    const n = g.getAttribute('position').count, uv: number[] = [], col: number[] = [], old = g.getAttribute('uv');
    _c.setHex(p.color);
    for (let i = 0; i < n; i++) {
      uv.push(...(region === 'plain' ? toUV('plain', cls, .5, .5) : toUV(region, cls, old.getX(i), 1 - old.getY(i))));
      col.push(_c.r, _c.g, _c.b);
    }
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return g;
  });
}

const ATTRS = [['position', 3], ['normal', 3], ['color', 3], ['uv', 2]] as const;
function join(gs: { g: THREE.BufferGeometry; m?: THREE.Matrix4 }[]): THREE.BufferGeometry {
  let nv = 0, ni = 0;
  for (const { g } of gs) { const c = g.getAttribute('position').count; nv += c; ni += g.index ? g.index.count : c; }
  const out = new THREE.BufferGeometry(), idx = nv < 65536 ? new Uint16Array(ni) : new Uint32Array(ni);
  const arr = ATTRS.map(([, s]) => new Float32Array(nv * s));
  const plain = toUV('plain', CLOTH, .5, .5), nm = new THREE.Matrix3(), v = new THREE.Vector3();
  let at = 0, ii = 0;
  for (const { g, m } of gs) {
    const c = g.getAttribute('position').count, own = !!g.userData.painted;
    if (m) nm.getNormalMatrix(m);
    ATTRS.forEach(([name, s], k) => {
      const a = g.getAttribute(name);
      if (name === 'uv' && !own) { for (let i = 0; i < c; i++) arr[k].set(plain, (at + i) * 2); return; }
      if (!m || k > 1) { arr[k].set((a.array as Float32Array).subarray(0, c * s), at * s); return; }
      for (let i = 0; i < c; i++) {
        v.fromBufferAttribute(a, i);
        if (k) v.applyMatrix3(nm).normalize(); else v.applyMatrix4(m);
        arr[k][(at + i) * 3] = v.x; arr[k][(at + i) * 3 + 1] = v.y; arr[k][(at + i) * 3 + 2] = v.z;
      }
    });
    if (g.index) for (let i = 0; i < g.index.count; i++) idx[ii++] = g.index.getX(i) + at;
    else for (let i = 0; i < c; i++) idx[ii++] = i + at;
    at += c;
  }
  ATTRS.forEach(([name, s], k) => out.setAttribute(name, new THREE.BufferAttribute(arr[k], s)));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  out.userData.painted = true;
  return out;
}
function mesh(gs: THREE.BufferGeometry[]): THREE.Mesh {
  gs.forEach(g => { g.userData.painted = true; });
  const m = new THREE.Mesh(join(gs.map(g => ({ g }))), MAT.vc);
  m.castShadow = m.receiveShadow = true;
  return m;
}
export const isPainted = (root: THREE.Object3D): boolean => {
  let yes = false;
  root.traverse(o => { if ((o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry.userData.painted) yes = true; });
  return yes;
};
/** Bake a posed rig into one indexed geometry that keeps its paint. `turn`
 *  keeps the body's own turn and lean, which art.ts otherwise drops. */
export function flattenPainted(root: THREE.Object3D, turn = false): THREE.BufferGeometry {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(), list: { g: THREE.BufferGeometry; m: THREE.Matrix4 }[] = [];
  root.traverse(o => {
    const me = o as THREE.Mesh;
    if (me.isMesh && me.visible) list.push({ g: me.geometry, m: new THREE.Matrix4().multiplyMatrices(inv, me.matrixWorld) });
  });
  const out = join(list);
  if (turn) out.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(root.rotation));
  out.computeBoundingSphere();
  return out;
}

// ------------------------------------------------------------------- the man
const stout = (gs: THREE.BufferGeometry[], w: number, d = w) => { gs.forEach(g => g.scale(w, 1, d)); return gs; };
const BROWN = 0x2a1d14, BRASS = 0xb8924a, STEEL = 0x8e949b, WOOD = 0x4a2d19;
const thin = <T>(rings: T[], lod: Lod): T[] => lod < 2 ? rings : rings.filter((_, i) => i === rings.length - 1 || i % 2 === 0);

/** Origin at the hips, 0.86 up. */
export function linearTorso(kit: Kit, lod: Lod): THREE.Mesh {
  const seg = [12, 9, 6][lod], o = .86, gs: THREE.BufferGeometry[] = [];
  const t = (y: number) => (1.53 - y) / .47, k = (y: number) => (1.06 - y) / .56;
  gs.push(loft(thin([
    { y: 1.545 - o, rx: .05, rz: .052, z: .008, v: 0 },
    { y: 1.495 - o, rx: .082, rz: .07, z: .01, v: t(1.5) },
    { y: 1.465 - o, rx: .15, rz: .092, z: .012, v: t(1.465) },
    { y: 1.42 - o, rx: .19, rz: .112, z: .01, v: t(1.42) },
    { y: 1.32 - o, rx: .188, rz: .13, z: 0, v: t(1.32) },
    { y: 1.19 - o, rx: .17, rz: .127, z: -.004, v: t(1.19) },
    { y: 1.06 - o, rx: .152, rz: .115, z: 0, v: 1 },
  ], lod), seg, 'torso'));
  const hem = kit.mounted ? .74 : .5;
  gs.push(loft(thin([
    { y: 1.07 - o, rx: .154, rz: .117, v: 0 },
    { y: .97 - o, rx: .176, rz: .135, z: .01, v: k(.97) },
    { y: .8 - o, rx: .198, rz: .16, z: .02, v: k(.8) },
    { y: hem - o, rx: kit.mounted ? .23 : .232, rz: .2, z: .035, v: 1, ao: .82, up: kit.mounted ? .02 : .17 },
    { y: hem + .06 - o, rx: .12, rz: .1, z: .03, v: .97, ao: .18, up: kit.mounted ? .02 : .15 },                     // dark inside of the coat
  ], lod === 2 ? 0 : lod), seg, 'skirt'));
  const foot = !kit.mounted;
  if (foot && kit.crossbelt) {
    // knapsack with a rolled blanket, cartridge box on the right hip
    gs.push(...solid([P.box(.27, .27, .12, lod === 2 ? 0x8a6f62 : 0xffffff, // darker far off: no pale speckle on the coats
      { y: 1.31 - o, z: .19, rx: -.05 })], CLOTH, 'hide'));
    if (lod < 2) {
      const roll = loft([{ y: .16, rx: .012, rz: .012 }, { y: .155, rx: .05, rz: .05 }, { y: -.155, rx: .05, rz: .05 }, { y: -.16, rx: .012, rz: .012 }], [8, 5][lod], 'plain', 0x6f6650);
      gs.push(place(roll, 0, 1.485 - o, .195, 0, 0, Math.PI / 2));
    }
    gs.push(...solid([P.box(.17, .13, .07, BROWN, { x: .15, y: .93 - o, z: .16, ry: .7, rx: -.1 })]));
  }
  if (foot && lod < 2) gs.push(...solid([
    P.box(.2, .19, .05, 0x9a8a68, { x: -.2, y: .9 - o, z: .09, ry: -1.15, rz: .06 }),     // linen haversack
    P.box(.028, .36, .022, 0x17120e, { x: -.215, y: .77 - o, z: .15, rx: .28 }),          // scabbard
  ]));
  if (foot && lod === 0) gs.push(place(loft([{ y: .03, rx: .01, rz: .01 }, { y: .03, rx: .072, rz: .072 }, { y: -.03, rx: .072, rz: .072 }, { y: -.03, rx: .01, rz: .01 }], 9, 'plain', 0x6f7378), -.225, .98 - o, .12, 0, 0, Math.PI / 2 - .12));
  if (kit.armor === 'cuirass') gs.push(loft([
    { y: 1.44 - o, rx: .15, rz: .125 }, { y: 1.34 - o, rx: .197, rz: .152, z: -.008 }, { y: 1.2 - o, rx: .182, rz: .152, z: -.012 }, { y: 1.07 - o, rx: .164, rz: .128 }],
    seg, 'plain', 0x3d3c3b));
  return mesh(stout(gs, BUILD[lod], BUILD[lod] * 1.03));
}

export function linearHead(kit: Kit, lod: Lod): THREE.Mesh {
  const seg = [12, 9, 6][lod], gs = [loft(thin([
    { y: .13, rx: .03, rz: .04, v: 0 },
    { y: .105, rx: .066, rz: .085, v: .1 },
    { y: .05, rx: .08, rz: .102, v: .33 },
    { y: 0, rx: .079, rz: .1, z: -.002, v: .52 },
    { y: -.055, rx: .07, rz: .088, z: -.009, v: .73 },
    { y: -.1, rx: .052, rz: .066, z: -.026, v: .9 },
    { y: -.132, rx: .022, rz: .026, z: -.045, v: 1 },
  ], lod), seg, 'head', 0xffffff, SKIN)];
  if (lod === 0) gs.push(loft([                                                        // nose
    { y: .026, rx: .008, rz: .008, z: -.098, v: .5 }, { y: -.022, rx: .015, rz: .026, z: -.098, v: .56 }, { y: -.036, rx: .005, rz: .006, z: -.096, v: .6 }],
    5, 'head', 0xffffff, SKIN));
  // hair drawn back into a tied queue, a roll over each ear
  gs.push(loft([
    { y: .115, rx: .05, rz: .05, z: .03 }, { y: .06, rx: .087, rz: .084, z: .03 }, { y: -.03, rx: .085, rz: .076, z: .038 }, { y: -.085, rx: .05, rz: .04, z: .062 }],
    [10, 7, 5][lod], 'hat', 0xffffff, HAIR));
  if (lod < 2) gs.push(place(loft([{ y: 0, rx: .02, rz: .02 }, { y: -.05, rx: .024, rz: .022 }, { y: -.23, rx: .009, rz: .009 }], 5, 'hat', 0xffffff, HAIR), 0, -.06, .098, .12));
  if (lod === 0) gs.push(...solid([P.box(.055, .03, .02, 0x15110f, { y: -.082, z: .11 })]));
  return mesh(stout(gs, 1.05));
}

/** Cocked hat: a round brim folded up on three sides, laced along the edge. */
function cocked(lod: Lod, felt: number, lace: number, facings: number): THREE.BufferGeometry[] {
  const seg = [18, 9, 6][lod], gs = [loft([
    { y: .1, rx: .02, rz: .025 }, { y: .092, rx: .06, rz: .072 }, { y: .055, rx: .083, rz: .102 }, { y: -.02, rx: .09, rz: .11 }], [10, 8, 6][lod], 'hat', felt)];
  const edge = (a: number, up: number) => { // corner forward and at both back sides; a=0 is +z
    const c = Math.pow((1 + Math.cos(3 * (a - Math.PI))) / 2, 1.5);
    const r = (.092 + (.022 + .1 * c) * up), h = -.022 + (.118 - .075 * c) * up;
    return [Math.sin(a) * r * .98, h, Math.cos(a) * r * 1.1] as const;
  };
  const strip = (lo: number, hi: number, color: number, inside: boolean, off = 0) => {
    const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
    _c.setHex(color);
    for (let i = 0; i <= seg; i++) for (const up of [hi, lo]) {
      const [x, y, z] = edge(i / seg * Math.PI * 2, up), k = 1 + off;
      pos.push(x * k, y, z * k); uv.push(...toUV('hat', CLOTH, i / seg, 1 - up)); col.push(_c.r, _c.g, _c.b);
      if (i < seg && up === hi) { const t = i * 2; if (inside) idx.push(t, t + 2, t + 1, t + 2, t + 3, t + 1); else idx.push(t, t + 1, t + 2, t + 2, t + 1, t + 3); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
    return g;
  };
  gs.push(strip(0, 1, felt, false), strip(0, 1, felt, true, -.012));
  if (lod < 2) gs.push(strip(.86, 1.01, lace, false, .008));
  if (lod === 0) gs.push(...solid([P.cyl(.026, .026, .01, facings, { x: -.082, y: .062, z: -.098, rx: Math.PI / 2, ry: 0, rz: .75 }, 7)]));
  return gs;
}

/** Hat mesh, local origin 0.1 above the head centre. */
export function linearHat(kit: Kit, lod: Lod): THREE.Mesh {
  const seg = [12, 8, 6][lod], c = kit.hatColor, id = kit.id;
  const lace = kit.commander ? 0xc9a24b : /^us/.test(id) ? 0x4c4436 : 0xb9b09a;
  let gs: THREE.BufferGeometry[];
  if (kit.hat === 'mitre') {
    gs = [loft([{ y: .265, rx: .006, rz: .01, z: -.03 }, { y: .2, rx: .045, rz: .025, z: -.045 }, { y: .1, rx: .085, rz: .06, z: -.035 }, { y: .03, rx: .097, rz: .1 }, { y: -.035, rx: .092, rz: .112 }], seg, 'hat', c)];
    gs.push(...solid([P.cyl(.004, .082, .23, kit.facings, { y: .1, z: -.098, rx: -.18, sz: .12 }, 5)]));
    gs.push(...solid([P.cyl(.099, .098, .06, kit.facings, { y: -.005, sz: 1.14 }, seg)]));
    if (lod < 2) gs.push(...solid([P.sphere(.02, 0xd8cfb8, { y: .272, z: -.03 }, 5, 4)]));
  } else if (kit.hat === 'furCap' || kit.hat === 'busby') {
    const h = kit.hat === 'busby' ? .2 : .27;
    gs = [loft([{ y: h, rx: .03, rz: .04 }, { y: h - .02, rx: .09, rz: .1 }, { y: h * .55, rx: .118, rz: .13 }, { y: .03, rx: .108, rz: .125 }, { y: -.035, rx: .092, rz: .112 }], seg, 'hide', c, CLOTH, .1)];
    if (lod < 2) gs.push(...solid([P.cone(.055, .13, BRASS, { y: .1, z: -.132, sz: .16, rx: -.04 }, 4)]));
    if (kit.hat === 'busby') gs.push(...solid([P.box(.07, .17, .02, kit.facings, { x: .125, y: .07, rz: .1, ry: Math.PI / 2 })]));
  } else if (kit.hat === 'greatHelm' || kit.hat === 'cuirassHelm') {                     // crested dragoon helmet
    gs = [loft([{ y: .115, rx: .02, rz: .03 }, { y: .1, rx: .06, rz: .075 }, { y: .04, rx: .092, rz: .113 }, { y: -.03, rx: .095, rz: .116 }], seg, 'plain', 0x26221f)];
    gs.push(...solid([P.box(.028, .06, .2, 0x7a2a20, { y: .125, z: .03, rx: .2 }), P.box(.16, .012, .07, 0x1b1714, { y: -.022, z: -.135, rx: .25 }),
      P.cyl(.099, .1, .03, BRASS, { y: -.01, sz: 1.2 }, seg)]));
  } else if (kit.hat === 'tricorn') gs = cocked(lod, c, lace, /^us/.test(id) ? 0x16120f : kit.facings);
  else {                                                                                 // light cap or bonnet
    const bonnet = /Highland/.test(id), col = bonnet ? 0x22304f : 0x1d1916;
    gs = [loft([{ y: .1, rx: .02, rz: .02 }, { y: .085, rx: bonnet ? .105 : .07, rz: bonnet ? .12 : .085 }, { y: .03, rx: bonnet ? .115 : .09, rz: bonnet ? .13 : .11 }, { y: -.03, rx: .09, rz: .111 }], seg, 'hat', col)];
    gs.push(...solid(bonnet ? [P.cyl(.094, .094, .03, 0x9c3a2e, { y: -.015, sz: 1.23 }, seg)]
      : [P.box(.13, .12, .012, 0x1d1916, { y: .055, z: -.118, rx: -.08 }), P.box(.05, .05, .01, 0xcfc6ae, { y: .06, z: -.127, rx: -.08 })]));
  }
  return mesh(stout(gs, lod === 2 ? 1.12 : 1.05));
}

export function linearUpperArm(lod: Lod): THREE.Mesh {
  return mesh(stout([loft(thin([
    { y: .045, rx: .02, rz: .02, v: 0 }, { y: .02, rx: .044, rz: .05, v: .04 }, { y: -.05, rx: .061, rz: .068, v: .1 }, { y: -.15, rx: .059, rz: .064, v: .25 },
    { y: -.3, rx: .051, rz: .054, v: .42 }, { y: -.37, rx: .047, rz: .048, v: .48 }], lod), [8, 6, 4][lod], 'arm')], 1.14 + lod * .03));
}
export function linearForearm(lod: Lod): THREE.Mesh {
  const seg = [8, 6, 4][lod], gs = [loft(thin([
    { y: .035, rx: .03, rz: .03, v: .45 }, { y: 0, rx: .05, rz: .053, v: .5 }, { y: -.12, rx: .048, rz: .051, v: .62 }, { y: -.2, rx: .046, rz: .048, v: .7 }], lod === 2 ? 1 : lod), seg, 'arm')];
  gs.push(loft([{ y: -.185, rx: .052, rz: .054, v: .72 }, { y: -.195, rx: .068, rz: .07, v: .74 }, { y: -.325, rx: .058, rz: .06, v: .95 }, { y: -.32, rx: .03, rz: .03, v: .99, ao: .5 }], seg, 'arm'));
  if (lod < 2) gs.push(loft([{ y: -.31, rx: .035, rz: .036 }, { y: -.365, rx: .041, rz: .044 }], seg, 'plain', 0xd9d2c0));
  gs.push(loft([{ y: -.34, rx: .027, rz: .03 }, { y: -.385, rx: .034, rz: .044 }, { y: -.44, rx: .032, rz: .045, z: -.008 }, { y: -.475, rx: .012, rz: .02, z: -.01 }], [7, 5, 4][lod], 'plain', 0xc99a78, SKIN));
  return mesh(stout(gs, 1.12 + lod * .03));
}
export function linearThigh(lod: Lod): THREE.Mesh {
  return mesh(stout([loft([{ y: .06, rx: .08, rz: .09, v: 0 }, { y: -.15, rx: .078, rz: .088, v: .15 }, { y: -.36, rx: .06, rz: .066, v: .34 }, { y: -.45, rx: .054, rz: .056, v: .42 }], [8, 6, 4][lod], 'leg')], 1.16 + lod * .03));
}
export function linearShin(kit: Kit, side: 1 | -1, lod: Lod): THREE.Mesh {
  const b = kit.mounted ? 1.16 : 1;
  const gs = [loft(thin([
    { y: .035, rx: .045 * b, rz: .047 * b, v: .44 }, { y: 0, rx: .056 * b, rz: .06 * b, v: .48 }, { y: -.1, rx: .056 * b, rz: .066 * b, z: .01, v: .6 }, { y: -.19, rx: .05 * b, rz: .058 * b, z: .008, v: .72 },
    { y: -.31, rx: .037 * b, rz: .041 * b, v: .88 }, { y: -.375, rx: .043, rz: .052, z: -.006, v: 1 }], lod), [8, 6, 4][lod], 'leg')];
  const shoe = new THREE.BoxGeometry(.084, .066, .25), p = shoe.getAttribute('position');
  for (let i = 0; i < p.count; i++) if (p.getZ(i) < 0) { if (p.getY(i) > 0) p.setY(i, .004); p.setX(i, p.getX(i) * .78); } // toe slopes and narrows
  gs.push(...solid([{ geo: shoe, color: 0x1c1612, y: -.385, z: -.055, ry: -side * .22 }]));
  return mesh(stout(gs, 1.17 + lod * .03, 1.12));
}

/** Same grip, butt and muzzle as the 'musket' in equipment.ts. */
export function linearMusket(lod: Lod, bayonet: boolean): THREE.Group {
  const gs: THREE.BufferGeometry[] = [];
  gs.push(place(loft([
    { y: .82, rx: .013, rz: .016 }, { y: .2, rx: .019, rz: .024 }, { y: .02, rx: .021, rz: .03, z: -.004 }, { y: -.13, rx: .017, rz: .024, z: -.014 },
    { y: -.26, rx: .021, rz: .044, z: -.03 }, { y: -.465, rx: .024, rz: .062, z: -.045 }, { y: -.47, rx: .004, rz: .01, z: -.045 }], [6, 5, 3][lod], 'plain', WOOD)));
  gs.push(...solid([P.cyl(.011, .015, .98, STEEL, { y: .41, z: .022 }, [6, 4, 3][lod])]));
  if (lod < 2) gs.push(...solid([P.box(.018, .1, .035, 0x9b9fa4, { x: .02, y: .02, z: .012 }), P.box(.012, .09, .02, BRASS, { y: -.05, z: -.05 })]));
  if (lod === 0) gs.push(...solid([P.box(.03, .022, .05, 0xa5824a, { y: .33, z: .004 }), P.box(.03, .022, .046, 0xa5824a, { y: .6, z: .006 }),
    P.box(.016, .05, .045, 0x6e7277, { x: .024, y: .055, z: .038 }), P.cyl(.005, .005, .8, 0xaab0b5, { y: .45, z: -.017 }, 3)]));
  if (bayonet) gs.push(...solid([P.cone(.013, .34, 0xc3c9ce, { y: 1.02, z: .038, sx: .7 }, 3)]));
  const g = new THREE.Group();
  g.add(mesh(gs));
  return g;
}

/** Light stand-in for the sword and saber, same grip and length. */
export function linearSword(lod: Lod): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(solid([P.box(.012, .74, .034, 0xb4bbc1, { y: .46 }), P.cone(.017, .08, 0xb4bbc1, { y: .87, sx: .4 }, 4),
    P.box(.1, .02, .05, BRASS, { y: .085 }), ...(lod < 2 ? [P.cyl(.016, .016, .16, 0x2a1c12, { y: 0 }, 5), P.sphere(.024, BRASS, { y: -.09 }, 5, 4)] : [])])));
  return g;
}

// ----------------------------------------------------------------- the horse
/** A stack of rings laid along the horse, tail end first. */
const along = (rings: [z: number, y: number, rx: number, ry: number, ao?: number][], seg: number, color = 0xffffff, cls = HORSE, region: RegionName = 'plain', arc?: [number, number]) =>
  place(loft(rings.map(([z, y, rx, ry, ao]) => ({ y: z, rx, rz: ry, z: -y, ao })), seg, region, color, cls, 0, arc), 0, 0, 0, Math.PI / 2);

export const HORSE_SEAT = .88;
export function linearHorse(kit: Kit, lod: Lod) {
  const seg = [12, 8, 6][lod], coat = 0xffffff, dark = 0x2b2521;
  const cloth = kit.coat, trim = kit.facings; // the cloth shows whose horse it is from far off
  const body = mesh([
    along(thin([[1.0, 1.42, .05, .08], [.94, 1.38, .17, .2], [.74, 1.36, .245, .285], [.42, 1.31, .245, .28, .92], [.05, 1.27, .27, .315, .9], [-.35, 1.28, .26, .33, .92], [-.66, 1.34, .215, .315], [-.88, 1.38, .13, .21], [-.95, 1.38, .03, .05]] as [number, number, number, number, number?][], lod), seg, coat),
    // cloth, saddle and holsters follow the back
    along([[.62, 1.31, .262, .302], [.6, 1.31, .27, .312], [.0, 1.28, .29, .336], [-.28, 1.29, .285, .348], [-.3, 1.29, .27, .335]].map(r => r as [number, number, number, number]), [8, 6, 4][lod], cloth, CLOTH, 'plain', [Math.PI - 1.75, Math.PI + 1.75]),
    ...(lod < 2 ? [along([[.63, 1.31, .268, .309], [.565, 1.31, .275, .318]], [8, 6, 4][lod], trim, CLOTH, 'plain', [Math.PI - 1.78, Math.PI + 1.78])] : []),
    ...solid([P.box(.25, .09, .46, 0x4a2f1c, { y: 1.63, z: .06 }), P.box(.22, .1, .06, 0x3a2415, { y: 1.69, z: -.17, rx: -.3 }), P.box(.22, .1, .06, 0x3a2415, { y: 1.69, z: .28, rx: .3 }),
      ...(lod < 2 ? [P.box(.09, .24, .12, kit.coat, { x: .24, y: 1.52, z: -.3, rz: .3 }), P.box(.09, .24, .12, kit.coat, { x: -.24, y: 1.52, z: -.3, rz: -.3 }),
        P.cyl(.07, .07, .42, kit.coat, { y: 1.68, z: .42, rz: Math.PI / 2 }, 7)] : [])]),
  ]);
  const neck = mesh([
    loft([{ y: .92, rx: .055, rz: .085, z: -.02 }, { y: .8, rx: .07, rz: .115 }, { y: .5, rx: .088, rz: .16, z: .02 }, { y: .2, rx: .125, rz: .225, z: .05 }, { y: -.14, rx: .165, rz: .29, z: .06 }], seg, 'plain', coat, HORSE),
    loft([{ y: .97, rx: .02, rz: .03, z: .06 }, { y: .8, rx: .035, rz: .05, z: .105 }, { y: .45, rx: .04, rz: .06, z: .165 }, { y: .1, rx: .02, rz: .04, z: .25 }], lod === 2 ? 3 : 5, 'plain', dark, CLOTH, .25),
  ]);
  const head = mesh([
    place(loft([{ y: .07, rx: .035, rz: .05 }, { y: .02, rx: .072, rz: .092 }, { y: -.12, rx: .085, rz: .128, z: .018 }, { y: -.3, rx: .06, rz: .088, z: .004 }, { y: -.47, rx: .05, rz: .064 }, { y: -.55, rx: .047, rz: .058, ao: .7 }, { y: -.59, rx: .02, rz: .026, ao: .5 }],
      seg, 'plain', coat, HORSE), 0, 0, 0, 1.32),
    ...solid([P.cone(.028, .13, 0xffffff, { x: -.05, y: .13, z: .01, rz: .12 }, 4), P.cone(.028, .13, 0xffffff, { x: .05, y: .13, z: .01, rz: -.12 }, 4)], HORSE),
    ...solid(lod ? [] : [P.sphere(.018, 0x0e0a08, { x: -.076, y: .055, z: -.14 }, 5, 4), P.sphere(.018, 0x0e0a08, { x: .076, y: .055, z: -.14 }, 5, 4)]),
    ...(lod < 2 ? [place(loft([{ y: -.36, rx: .06, rz: .084 }, { y: -.39, rx: .059, rz: .081 }], 8, 'plain', BROWN), 0, 0, 0, 1.32), place(loft([{ y: -.02, rx: .082, rz: .108 }, { y: -.045, rx: .084, rz: .112 }], 8, 'plain', BROWN), 0, 0, 0, 1.32)] : []),
  ]);
  const tail = mesh([loft([{ y: .03, rx: .03, rz: .03 }, { y: -.12, rx: .05, rz: .05 }, { y: -.45, rx: .07, rz: .07 }, { y: -.8, rx: .02, rz: .025 }], lod === 2 ? 3 : 6, 'plain', dark, CLOTH, .3)]);
  const leg = (front: boolean) => {
    const s = [8, 6, 4][lod];
    return {
      upper: mesh([loft(front
        ? [{ y: .12, rx: .06, rz: .11 }, { y: -.05, rx: .085, rz: .13 }, { y: -.3, rx: .075, rz: .09 }, { y: -.64, rx: .052, rz: .058 }]
        : [{ y: .16, rx: .07, rz: .15 }, { y: -.05, rx: .115, rz: .215 }, { y: -.3, rx: .08, rz: .125, z: .02 }, { y: -.62, rx: .046, rz: .062, z: .02 }], s, 'plain', coat, HORSE)]),
      lower: mesh([loft([{ y: .04, rx: .044, rz: .05, ao: .8 }, { y: -.06, rx: .04, rz: .046, ao: .7 }, { y: -.24, rx: .035, rz: .042, ao: .45 }, { y: -.44, rx: .035, rz: .042, ao: .35 }, { y: -.56, rx: .045, rz: .052, ao: .3 }], s, 'plain', coat, HORSE),
        loft([{ y: -.525, rx: .046, rz: .054 }, { y: -.65, rx: .058, rz: .07, z: -.02 }], s, 'plain', 0x2a231d)]),
    };
  };
  return { body, neck, head, tail, leg };
}

// ---------------------------------------------------------------- the painter
const hex = (c: number, f = 1, warm = 0) => {
  const m = [122, 98, 74], ch = [16, 8, 0].map((s, i) => Math.max(0, Math.min(255, (((c >> s) & 255) * (1 - warm) + m[i] * warm) * f)));
  return `rgb(${ch.map(Math.round).join(',')})`;
};
/** Paint one uniform. Browser only: tests build shapes without it. */
function paintUniform(kit: Kit): HTMLCanvasElement {
  const cv = document.createElement('canvas'); cv.width = cv.height = TEX;
  const g = cv.getContext('2d')!, rng = mulberry32(kit.coat ^ kit.facings ^ 77);
  const coat = kit.coat, W = .1, f = kit.facings === kit.coat ? 0xb9ab8c : kit.facings, vest = kit.waistcoat ?? kit.legs;
  const rough = /^us(Militia|State|Rifle|Continental)|Rangers|LoyalMilitia/.test(kit.id), hunting = /^us(State|Rifle|Militia)/.test(kit.id);
  g.fillStyle = '#fff'; g.fillRect(0, 0, TEX, TEX);
  const box = (r: Region, draw: (w: number, h: number) => void) => {
    g.save(); g.beginPath(); g.rect(...r); g.clip(); g.translate(r[0], r[1]); draw(r[2], r[3]); g.restore();
  };
  const fill = (c: string, x: number, y: number, w: number, h: number) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
  const poly = (c: string, ...p: number[]) => { g.fillStyle = c; g.beginPath(); for (let i = 0; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); g.fill(); };
  const line = (c: string, w: number, ...p: number[]) => { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); for (let i = 0; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); g.stroke(); };
  const shadeAt = (x: number, half: number, h: number, a: number) => {
    const q = g.createLinearGradient(x - half, 0, x + half, 0);
    q.addColorStop(0, 'rgba(25,12,6,0)'); q.addColorStop(.5, `rgba(25,12,6,${a})`); q.addColorStop(1, 'rgba(25,12,6,0)');
    g.fillStyle = q; g.fillRect(x - half, 0, half * 2, h);
  };
  const folds = (n: number, w: number, h: number, dx: number, dy: number, a = .16) => { // soft creases, a light edge beside each dark one
    for (let i = 0; i < n; i++) {
      const x = rng() * w, y = rng() * h, k = .5 + rng(), b = (rng() - .5) * 14;
      for (const [o, c] of [[0, `rgba(22,10,6,${a})`], [2.4, `rgba(255,238,214,${a * .55})`]] as const) {
        g.strokeStyle = c; g.lineWidth = 1.5 + rng() * 2; g.beginPath(); g.moveTo(x + o, y + o * .6); g.quadraticCurveTo(x + dx * k * .5 + b + o, y + dy * k * .5, x + dx * k + o, y + dy * k); g.stroke();
      }
    }
  };
  const weave = (w: number, h: number, a = .05) => { for (let i = 0; i < w * h / 14; i++) fill(rng() < .5 ? `rgba(0,0,0,${a})` : `rgba(255,244,225,${a})`, rng() * w, rng() * h, 1 + rng() * 2, 1); };
  const button = (x: number, y: number, r = 2) => { g.fillStyle = 'rgba(30,18,8,.55)'; g.beginPath(); g.arc(x + .7, y + .9, r + .4, 0, 7); g.fill(); g.fillStyle = kit.commander ? '#d9b660' : '#cfc3a0'; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
  const belt = (x0: number, y0: number, x1: number, y1: number, w: number, c: string) => {
    for (const o of [-256, 0, 256]) { line('rgba(20,10,5,.5)', w + 3, x0 + o + 1, y0 + 1, x1 + o + 1, y1 + 1); line(c, w, x0 + o, y0, x1 + o, y1); line('rgba(255,255,255,.18)', 1, x0 + o - w * .35, y0, x1 + o - w * .35, y1); }
  };

  box(R.torso, (w, h) => {
    fill(hex(coat, .97, W), 0, 0, w, h); folds(16, w, h, 10, 34); weave(w, h);
    folds(7, 90, 60, -22, 36, .2); line('rgba(20,8,4,.35)', 1.5, 1, 0, 1, h); line('rgba(20,8,4,.35)', 1.5, 255, 0, 255, h);
    if (hunting) { // fringed hunting shirt, open at the neck
      line(hex(coat, .62), 2, 128, 10, 128, h); poly(hex(0xcab79a), 118, 0, 138, 0, 128, 34);
      for (let x = 0; x < w; x += 3) line(hex(coat, 1.2 + rng() * .2), 1.4, x, 48, x + rng() * 2 - 1, 58);
      line(hex(coat, .7), 1.5, 0, 48, w, 48);
    } else {
      poly(hex(vest, .95, W), 118, 0, 138, 0, 143, h, 113, h); line('rgba(20,8,4,.4)', 1.2, 128, 12, 128, h);
      for (let y = 26; y < h - 4; y += 15) button(130, y, 1.6);
      for (const s of [-1, 1]) { // lapels, buttons and buttonhole tape
        const x = (d: number) => 128 + s * d;
        poly('rgba(20,8,4,.45)', x(11), 10, x(33), 12, x(33), 122, x(16), 134);
        poly(hex(f, .96, .06), x(9), 9, x(31), 11, x(30), 118, x(14), 130);
        if (!rough) for (let y = 22; y < 116; y += 15) { line('rgba(255,250,235,.55)', 2, x(14), y, x(27), y); button(x(26), y, 1.9); }
      }
      fill(hex(f, .9, .06), 0, 6, 110, 9); fill(hex(f, .9, .06), 146, 6, 110, 9);
    }
    fill(kit.commander ? '#efe8da' : rough ? '#8a7a60' : '#d8d1c2', 0, 0, w, 6);          // neck cloth
    if (!hunting) poly('#e8e2d3', 121, 0, 135, 0, 132, 26, 124, 26);
    const strap = rough ? hex(0x6b4a2c) : hex(0xdcd2b8);
    if (kit.crossbelt) {
      belt(176, 6, 84, h, 13, strap); belt(208, 6, 298, h, 13, strap);
      belt(92, 8, 80, 90, 7, hex(0x8a7350)); belt(166, 8, 176, 90, 7, hex(0x8a7350));    // pack straps
      if (!rough) { fill('rgba(20,10,5,.5)', 123, 88, 13, 14); fill('#c9a75c', 122, 86, 12, 13); }
    } else if (!kit.mounted && !kit.commander) belt(176, 6, 84, h, 9, strap);
    if (kit.commander) belt(80, 8, 172, h, 15, '#a8782c');
    fill('rgba(20,10,5,.4)', 0, h - 11, w, 11); fill(kit.crossbelt || kit.mounted ? hex(0xcfc4a8) : hex(0x4a3320), 0, h - 10, w, 8);
    shadeAt(64, 34, h, .5); shadeAt(192, 34, h, .5);
  });
  box(R.skirt, (w, h) => {
    fill(hex(coat, .93, W), 0, 0, w, h); folds(18, w, h, 6, 60, .2); weave(w, h);
    for (const x of [40, 52, 64, 192, 204, 216]) { line('rgba(15,6,3,.42)', 2.5, x, 22, x + (x < 128 ? -3 : 3), h); line('rgba(255,235,210,.16)', 1.5, x + 3, 26, x + 2, h); }
    if (hunting) { for (let x = 0; x < w; x += 3) line(hex(coat, 1.2), 1.5, x, h - 14, x + rng() * 2 - 1, h); line('rgba(20,8,4,.5)', 1.5, 128, 0, 128, h); }
    else {
      poly('rgba(15,6,3,.5)', 111, 0, 145, 0, 150, h, 106, h); poly(hex(vest, .82, W), 114, 0, 142, 0, 146, h, 110, h); line('rgba(20,8,4,.55)', 1.5, 128, 0, 128, h);
      for (const s of [-1, 1]) { // skirts hooked back to show the lining
        const x = (d: number) => 128 + s * d;
        poly('rgba(15,6,3,.5)', x(17), 40, x(19), h, x(54), h); poly(hex(f, .92, .08), x(16), 36, x(18), h, x(49), h);
        const b = s < 0 ? 256 : 0; poly(hex(f, .88, .08), b, 70, b + s * 24, h, b, h);
        fill('rgba(20,8,4,.4)', x(68) - 13, 45, 28, 15); fill(hex(coat, 1.02, W), x(68) - 14, 43, 28, 14); // pocket flap
        if (!rough) for (const d of [-9, 0, 9]) button(x(68) + d, 53, 1.7);
      }
    }
    const q = g.createLinearGradient(0, h * .55, 0, h); q.addColorStop(0, 'rgba(84,64,42,0)'); q.addColorStop(1, 'rgba(84,64,42,.42)'); g.fillStyle = q; g.fillRect(0, 0, w, h);
    fill('rgba(15,6,3,.35)', 0, 0, w, 7);
  });
  box(R.arm, (w, h) => {
    fill(hex(coat, .97, W), 0, 0, w, h); folds(11, w, h * .7, 34, 14, .22); folds(6, w, 40, 30, -10, .2); weave(w, h);
    g.save(); g.translate(0, 80); folds(9, w, 22, 40, 3, .28); g.restore();               // elbow
    shadeAt(118, 30, h, .3); shadeAt(10, 24, h, .22);
    const y = h * .73; fill('rgba(15,6,3,.5)', 0, y - 4, w, 4);
    fill(hex(hunting ? coat : f, hunting ? 1.12 : .95, .06), 0, y, w, h - y); if (!rough) for (const x of [70, 84, 98]) { line('rgba(255,250,235,.5)', 2, x, y + 7, x, y + 28); button(x, y + 9, 2); }
  });
  box(R.leg, (w, h) => {
    fill(hex(kit.legs, .86, W), 0, 0, w, h); folds(8, w, 60, 26, 16, .16); weave(w, h);
    const y = h * .44;
    if (kit.mounted) { fill('#211a15', 0, y, w, h); folds(9, w, h, 20, 24, .4); fill('rgba(255,240,220,.16)', 50, y, 8, h); }
    else {
      fill(rough ? hex(0x9c8d70) : hex(0xd9d1bd), 0, y, w, h); folds(7, w, h, 14, 12, .16);
      fill('rgba(15,8,4,.3)', 0, y - 2, w, 3); if (!rough) { fill('#241b15', 0, h * .52, w, 5); for (let i = h * .58; i < h; i += 8) { button(34, i, 1.3); button(94, i, 1.3); } }
      const q = g.createLinearGradient(0, h * .6, 0, h); q.addColorStop(0, 'rgba(92,70,46,0)'); q.addColorStop(1, 'rgba(92,70,46,.6)'); g.fillStyle = q; g.fillRect(0, 0, w, h);
    }
  });
  box(R.head, (w, h) => {
    fill('#e6b996', 0, 0, w, h); const X = 128;
    const soft = (x: number, y: number, rx: number, ry: number, c: string) => { g.save(); g.translate(x, y); g.scale(rx, ry); const q = g.createRadialGradient(0, 0, 0, 0, 0, 1); q.addColorStop(0, c); q.addColorStop(1, c.replace(/[\d.]+\)$/, '0)')); g.fillStyle = q; g.beginPath(); g.arc(0, 0, 1, 0, 7); g.fill(); g.restore(); };
    shadeAt(66, 34, h, .4); shadeAt(190, 34, h, .4);
    fill('rgba(60,30,18,.24)', 0, 0, w, 62); soft(X, 66, 64, 22, 'rgba(60,30,18,.35)');     // hat shadow on the brow
    for (const s of [-1, 1]) {
      soft(X + s * 18, 84, 15, 9, 'rgba(92,46,30,.6)'); soft(X + s * 27, 110, 17, 13, 'rgba(196,92,72,.34)');
      line('#4a3324', 3, X + s * 9, 76, X + s * 18, 73, X + s * 27, 77);
      g.fillStyle = '#cfc2b2'; g.beginPath(); g.ellipse(X + s * 17, 85, 5.6, 2.6, 0, 0, 7); g.fill(); g.fillStyle = '#2a1c14'; g.beginPath(); g.arc(X + s * 17, 85, 2.6, 0, 7); g.fill();
      line('#5a3826', 1.6, X + s * 11, 82.5, X + s * 24, 82.5);
      line('rgba(110,60,42,.45)', 2, X + s * 11, 112, X + s * 17, 128);
    }
    soft(X, 120, 13, 6, 'rgba(110,56,40,.55)'); line('#96503f', 3, X - 12, 134, X, 132.5, X + 12, 134); line('rgba(70,30,20,.6)', 1.3, X - 11, 136, X + 11, 136);
    soft(X, 146, 20, 6, 'rgba(110,60,44,.4)'); soft(X, 160, 60, 22, 'rgba(92,72,62,.38)');  // jaw stubble
    weave(w, h, .03);
  });
  box(R.hat, (w, h) => { fill('#fff', 0, 0, w, h); weave(w, h, .12); folds(8, w, h, 30, 8, .2); });
  box(R.pack, (w, h) => { fill('#7c6140', 0, 0, w, h); });
  box(R.hide, (w, h) => {
    fill(kit.hat === 'furCap' || kit.hat === 'busby' ? '#c9b7a2' : '#67492d', 0, 0, w, h);
    for (let i = 0; i < 520; i++) { const x = rng() * w, y = rng() * h; line(rng() < .55 ? 'rgba(40,22,10,.4)' : 'rgba(200,165,120,.2)', 1.2, x, y, x + rng() * 4 - 2, y + 7); }
    if (kit.hat !== 'furCap' && kit.hat !== 'busby') { line('rgba(20,10,5,.6)', 2, 0, h * .44, w, h * .44); for (const x of [18, 46]) { fill('#cdbb92', x - 3, 0, 6, h); fill('#b8924a', x - 3, h * .5, 6, 6); } }
  });
  return cv;
}

// --------------------------------------------------------------- the material
const SKINS = [0xffffff, 0xf8e8da, 0xecd2bc, 0xfff4ea, 0xe4c6ae, 0xf9eadd];
const HAIRS = [0x5a4430, 0x3a2a1e, 0x7c6242, 0x2a211b, 0x94826a, 0x64432c];
const HORSES = [0x6a4226, 0x59371f, 0x7b4a28, 0x4a3122, 0x6f4a2c, 0x3f2c20];
const mats = new Map<string, THREE.Material>();
/** One texture per uniform, one shared shader. A man's brightness tint, which
 *  every pose and body already copies, also picks his skin, hair, wear and
 *  mud, so each stays the same man all battle with no extra data. */
export function linearMaterial(kit: Kit): THREE.Material {
  const key = [kit.id, kit.coat, kit.facings, kit.legs, kit.waistcoat, kit.hat, kit.crossbelt].join(':');
  let mat = mats.get(key);
  if (mat) return mat;
  const map = new THREE.CanvasTexture(paintUniform(kit));
  map.colorSpace = THREE.SRGBColorSpace; map.wrapS = THREE.RepeatWrapping; map.anisotropy = 1;
  mat = new THREE.MeshLambertMaterial({ map, vertexColors: true });
  const pick = [...SKINS, ...HAIRS, ...HORSES].map(c => new THREE.Color(c));
  mat.onBeforeCompile = s => {
    s.uniforms.pick = { value: pick };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec3 pick[18];')
      .replace('#include <color_vertex>', `
        float lum = 1.0;
        #ifdef USE_INSTANCING_COLOR
          lum = instanceColor.r;
        #endif
        float h1 = fract(lum * 917.31), h2 = fract(lum * 3313.7), h3 = fract(lum * 7841.3);
        int cls = int(floor(uv.x));
        vColor = color;
        if (cls == 0) {
          vColor *= mix(vec3(.9, .88, .86), vec3(1.1, 1.07, 1.02), h1) * mix(1.0, lum, .5);
          vColor = mix(vColor, vColor * vec3(.72, .62, .5), h2 * .55 * smoothstep(.55, .05, position.y));
        } else vColor *= pick[(cls - 1) * 6 + int(h3 * 5.99)];`);
    // Fill light, so the side away from the sun keeps its colour.
    s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `
      outgoingLight += diffuseColor.rgb * (.13);
      #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'troops18c';
  mats.set(key, mat);
  return mat;
}

/** Troops draw before the ground. three.js otherwise sorts by material age,
 *  and every blade of grass behind the men would be painted, then covered. */
export const TROOPS_FIRST = -1;

/** Detail level by distance from the camera, with a dead band so a regiment
 *  on the line does not flicker between two shapes. */
export const LOD_NEAR = 36, LOD_FAR = 105;
export function lodFor(was: Lod, d: number, quality: 'high' | 'low' = 'high'): Lod {
  const k = quality === 'low' ? .6 : 1, a = LOD_NEAR * k, b = LOD_FAR * k, band = 6;
  if (d < a - (was > 0 ? band : 0)) return 0;
  if (d < b + (was === 2 ? -band : 0)) return was === 0 && d < a + band ? 0 : 1;
  return was === 1 && d < b + band ? 1 : 2;
}
