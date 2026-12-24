// earthworks-art.ts - procedural field fortifications (render domain).
// Geometry/positions come from src/earthworks.ts (pure model shared
// with bake/combat/movement); this file only turns runs into meshes:
// woven gabion baskets (redoubt, Ian's battery reference), timber-
// revetted parapet (trench, Ian's firing-step reference), sandbag
// crest, fascines, traverses, gun platforms + ramps at embrasures,
// rifle pits, wire, covered approach, abatis/stakes angled ~45deg
// toward the attacker. Everything instanced or merged: one draw call
// per part type per feature. Materials are per-feature clones so the
// camera cutaway fade (scene.ts) can fade one work at a time.
import {
  EW, PROFILE_OFFSETS, coveredApproach, earthworkRuns, inEmbrasure,
  inEntrance, profileH, stakesOutward, worldToLocal,
  type EWFeatureLike, type EWRun,
} from '../earthworks';
import * as THREE from 'three';

export interface EWArtCtx {
  /** Ground Y relative to feature centre ground, feature-local coords. */
  groundAtLocal: (lx: number, lz: number) => number;
  rng: () => number;
  /** Barbed wire shown (earthworks.wireEntanglement: never 1877). */
  wire: boolean;
  /** Artillery spawns behind/inside this work, feature-local. */
  guns: { lx: number; lz: number }[];
  /** All scenario features (covered approach target) + this index. */
  features: EWFeatureLike[]; featureIdx: number;
  /** Unit spawns (stakes outward audit). */
  spawns: { x: number; z: number; side: string }[];
  objective?: { x?: number; z?: number };
  roads?: { x1: number; z1: number; x2: number; z2: number }[];
  mats: { earth: THREE.Material; wood: THREE.Material;
          woodDark: THREE.Material; rock: THREE.Material };
}

// ------------------------------------------------------------ textures
function canvasTex(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
let texCache: Record<string, THREE.Texture> | null = null;
function textures() {
  if (texCache) return texCache;
  const rnd = (seed: number) => { let a = seed; return () =>
    { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; };
  // Woven wicker: horizontal withies over vertical stakes, shaded rows.
  const woven = canvasTex(256, (g, s) => {
    const r = rnd(71); g.fillStyle = '#8a6f47'; g.fillRect(0, 0, s, s);
    const rows = 9, cols = 7;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const over = (x + y) % 2 === 0;
      const v = over ? 150 + r() * 42 : 104 + r() * 30;
      g.fillStyle = `rgb(${v},${v * 0.78},${v * 0.5})`;
      const w = s / cols, h = s / rows;
      g.beginPath();
      g.roundRect(x * w + 1, y * h + 1.5, w - 2, h - 3, 5); g.fill();
      g.fillStyle = 'rgba(255,240,200,.20)';
      g.fillRect(x * w + 3, y * h + 3, w - 6, 3);
      g.fillStyle = 'rgba(40,26,12,.45)';
      g.fillRect(x * w + 2, (y + 1) * h - 4, w - 4, 3);
    }
    for (let i = 0; i < 700; i++) { g.fillStyle = `rgba(60,42,20,${r() * .35})`;
      g.fillRect(r() * s, r() * s, 2, 1.4); }
  });
  // Timber revetment: horizontal planks + vertical posts (image 2).
  const timber = canvasTex(256, (g, s) => {
    const r = rnd(97); g.fillStyle = '#6d5433'; g.fillRect(0, 0, s, s);
    const rows = 6;
    for (let y = 0; y < rows; y++) {
      const v = 96 + r() * 36;
      g.fillStyle = `rgb(${v + 18},${v * 0.82},${v * 0.52})`;
      g.fillRect(0, y * s / rows + 1, s, s / rows - 2);
      for (let i = 0; i < 26; i++) { g.strokeStyle = `rgba(52,36,16,${.25 + r() * .3})`;
        g.lineWidth = 1 + r() * 1.6; const yy = y * s / rows + 4 + r() * (s / rows - 8);
        g.beginPath(); g.moveTo(0, yy); g.bezierCurveTo(s * .3, yy + r() * 4 - 2, s * .7, yy + r() * 4 - 2, s, yy); g.stroke(); }
      g.fillStyle = 'rgba(30,20,8,.65)'; g.fillRect(0, (y + 1) * s / rows - 2, s, 2.5);
    }
    for (const px of [0.08, 0.5, 0.92]) { // posts
      g.fillStyle = '#54401f'; g.fillRect(px * s - 7, 0, 14, s);
      g.fillStyle = 'rgba(255,230,180,.14)'; g.fillRect(px * s - 7, 0, 3, s);
      g.fillStyle = 'rgba(20,12,4,.5)'; g.fillRect(px * s + 4, 0, 3, s);
    }
  });
  const sandbag = canvasTex(128, (g, s) => {
    const r = rnd(53); g.fillStyle = '#9a8a68'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 2600; i++) { const v = 118 + r() * 62;
      g.fillStyle = `rgba(${v},${v * .9},${v * .68},.8)`;
      g.fillRect(r() * s, r() * s, 2.4, 1.6); }
    g.strokeStyle = 'rgba(70,60,40,.55)'; g.lineWidth = 2;
    g.strokeRect(5, 5, s - 10, s - 10);
  });
  const brush = canvasTex(128, (g, s) => {
    const r = rnd(31); g.fillStyle = '#5d4a2c'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 240; i++) { const v = 70 + r() * 70;
      g.strokeStyle = `rgba(${v + 30},${v * .8},${v * .45},.85)`; g.lineWidth = 1.6;
      const y = r() * s; g.beginPath(); g.moveTo(0, y);
      g.lineTo(s, y + r() * 10 - 5); g.stroke(); }
  });
  texCache = { woven, timber, sandbag, brush };
  return texCache;
}

// ------------------------------------------------------------ instancing
type Inst = { x: number; y: number; z: number; ry: number; rx?: number; rz?: number;
              sx: number; sy: number; sz: number; tint?: number };
class InstBag {
  list: Inst[] = [];
  add(i: Inst) { this.list.push(i); }
  build(geo: THREE.BufferGeometry, mat: THREE.Material, name: string): THREE.InstancedMesh | null {
    if (!this.list.length) return null;
    const m = new THREE.InstancedMesh(geo, mat, this.list.length);
    m.name = name; m.castShadow = true; m.receiveShadow = true;
    const d = new THREE.Object3D(); const col = new THREE.Color();
    this.list.forEach((it, i) => {
      d.position.set(it.x, it.y, it.z);
      d.rotation.set(it.rx || 0, it.ry, it.rz || 0);
      d.scale.set(it.sx, it.sy, it.sz);
      d.updateMatrix(); m.setMatrixAt(i, d.matrix);
      const t = it.tint ?? 1; col.setRGB(t, t * 0.985, t * 0.96); m.setColorAt(i, col);
    });
    return m;
  }
}
const rotYForDir = (dx: number, dz: number) => Math.atan2(-dz, dx);

// Earth ribbon geometry for one run (profile swept along crest line),
// crest lowered at embrasures (sill) and entrance (ramp), ends taper.
function ribbonGeo(f: EWFeatureLike, run: EWRun, ctx: EWArtCtx): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
  const stations = Math.max(2, Math.ceil(run.length / 1.75) + 1);
  for (let si = 0; si < stations; si++) {
    const along = (si / (stations - 1) - 0.5) * run.length;
    const taper = Math.min(1, Math.min(along + run.length / 2, run.length / 2 - along) / 5 + 0.25);
    const emb = inEmbrasure(run, along), ent = inEntrance(run, along);
    for (const off of PROFILE_OFFSETS) {
      const lx = run.cx + run.dx * along + run.nx * off;
      const lz = run.cz + run.dz * along + run.nz * off;
      let h = profileH(run, off);
      if (h > 0) h *= taper;
      if (emb && off > -1.9 && off < 2.2) h = Math.min(h, run.crestH * EW.embrasureSillFrac);
      if (ent && h > 0) h = Math.min(h, 0.22);
      const y = ctx.groundAtLocal(lx, lz) + h - 0.05;
      pos.push(lx, y, lz); uv.push(along / 5, off / 5);
      const v = off > 3 ? 0.66 : off > -1 ? 1.08 : off > -4.5 ? 0.9 : 0.78;
      col.push(v, v * 0.97, v * 0.92);
    }
    if (si > 0) {
      const a = (si - 1) * PROFILE_OFFSETS.length;
      for (let pi = 0; pi < PROFILE_OFFSETS.length - 1; pi++)
        idx.push(a + pi, a + PROFILE_OFFSETS.length + pi, a + pi + 1,
                 a + pi + 1, a + PROFILE_OFFSETS.length + pi, a + PROFILE_OFFSETS.length + pi + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx); geo.computeVertexNormals();
  return geo;
}
// Traverse: earth spur perpendicular to parapet, rearward.
function traverseGeo(run: EWRun, along: number, ctx: EWArtCtx): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
  const len = 8.5, hMax = run.crestH * 0.82;
  const across: [number, number][] = [[-2.6, -0.2], [-1.5, hMax * 0.75], [0, hMax], [1.5, hMax * 0.75], [2.6, -0.2]];
  const stations = 6;
  for (let si = 0; si < stations; si++) {
    const t = si / (stations - 1);
    const off = -1.2 - t * len; // from behind crest rearward
    const hScale = 1 - t * 0.35;
    for (const [side, h] of across) {
      const lx = run.cx + run.dx * (along + side) + run.nx * off;
      const lz = run.cz + run.dz * (along + side) + run.nz * off;
      pos.push(lx, ctx.groundAtLocal(lx, lz) + h * hScale - 0.05, lz);
      uv.push(along / 5, off / 5); col.push(0.95, 0.92, 0.87);
    }
    if (si > 0) { const a = (si - 1) * across.length;
      for (let pi = 0; pi < across.length - 1; pi++)
        idx.push(a + pi, a + across.length + pi, a + pi + 1,
                 a + pi + 1, a + across.length + pi, a + across.length + pi + 1); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx); geo.computeVertexNormals();
  return geo;
}
function mergeGeos(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
  let base = 0;
  for (const g of geos) {
    const p = g.attributes.position, u = g.attributes.uv, c = g.attributes.color;
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      uv.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0);
      col.push(c ? c.getX(i) : 1, c ? c.getY(i) : 1, c ? c.getZ(i) : 1);
    }
    const ix = g.index!;
    for (let i = 0; i < ix.count; i++) idx.push(ix.getX(i) + base);
    base += p.count;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx); geo.computeVertexNormals();
  return geo;
}

// ------------------------------------------------------------ main build
export function buildEarthwork(f: EWFeatureLike, ctx: EWArtCtx): THREE.Group {
  const g = new THREE.Group();
  const tex = textures();
  const r = ctx.rng;
  const fade = (m: THREE.MeshStandardMaterial) => { m.transparent = true; return m; };
  const gabionMat = fade(new THREE.MeshStandardMaterial({ map: tex.woven, roughness: 1 }));
  const timberMat = fade(new THREE.MeshStandardMaterial({ map: tex.timber, roughness: 0.95 }));
  const sandMat = fade(new THREE.MeshStandardMaterial({ map: tex.sandbag, roughness: 1 }));
  const brushMat = new THREE.MeshStandardMaterial({ map: tex.brush, roughness: 1 });
  const earthMat = new THREE.MeshStandardMaterial({
    map: (ctx.mats.earth as THREE.MeshStandardMaterial).map, roughness: 1, vertexColors: true });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x2e2416, roughness: 1 });

  const runs = earthworkRuns(f, ctx.featureIdx); // aligned embrasures (alignEarthworkGuns)

  const gabions = new InstBag(), caps = new InstBag(), timbers = new InstBag();
  const sandbags = new InstBag(), fascines = new InstBag(), planks = new InstBag();
  const posts = new InstBag(), boxes = new InstBag(), shells = new InstBag();
  const pits = new InstBag(), stakes = new InstBag();
  const geos: THREE.BufferGeometry[] = [];
  const wirePts: number[] = [];

  const at = (run: EWRun, along: number, off: number) => ({
    lx: run.cx + run.dx * along + run.nx * off,
    lz: run.cz + run.dz * along + run.nz * off,
  });

  for (const run of runs) {
    geos.push(ribbonGeo(f, run, ctx));
    const ry = rotYForDir(run.dx, run.dz);
    const isTrench = run.kind === 'trench';
    // --- revetment row: gabion baskets (redoubt) / timber (trench)
    const bayW = isTrench ? 5.5 : EW.gabionW;
    const nBay = Math.max(1, Math.floor(run.length / bayW));
    for (let i = 0; i < nBay; i++) {
      const along = -run.length / 2 + (i + 0.5) * (run.length / nBay);
      if (inEntrance(run, along)) continue;
      const emb = inEmbrasure(run, along);
      const p = at(run, along, EW.gabionOff);
      const crestGround = ctx.groundAtLocal(at(run, along, 0).lx, at(run, along, 0).lz);
      const top = crestGround + (emb ? run.crestH * EW.embrasureSillFrac
                                     : run.crestH - 0.5);
      const base = Math.min(ctx.groundAtLocal(p.lx, p.lz), crestGround) - 0.55;
      const h = Math.max(0.5, top - base);
      const bag = isTrench ? timbers : gabions;
      bag.add({ x: p.lx, y: base + h / 2, z: p.lz, ry: ry + (r() - 0.5) * 0.02,
        sx: run.length / nBay - 0.07, sy: h, sz: EW.gabionD,
        tint: 0.92 + r() * 0.16 });
      if (!isTrench) // earth fill cap on each basket (image 1 flat tops)
        caps.add({ x: p.lx, y: top + 0.09, z: p.lz, ry,
          sx: run.length / nBay - 0.16, sy: 0.18, sz: EW.gabionD - 0.18,
          tint: 0.9 + r() * 0.2 });
      if (isTrench && !emb) { // revetment posts + top rail
        const pp = at(run, along - bayW / 2, EW.gabionOff + 1.0);
        posts.add({ x: pp.lx, y: base + h / 2, z: pp.lz, ry,
          sx: 0.34, sy: h + 0.25, sz: 0.34, tint: 0.85 + r() * 0.2 });
      }
    }
    // --- sandbag crest (two staggered rows; cheeks at embrasures)
    const nBag = Math.floor(run.length / 1.18);
    for (let i = 0; i < nBag; i++) {
      const along = -run.length / 2 + (i + 0.5) * (run.length / nBag);
      if (inEntrance(run, along)) continue;
      const emb = inEmbrasure(run, along);
      for (let row = 0; row < 2; row++) {
        if (emb && row === 0) continue; // open lane, sill bags only
        const off = emb ? 0.55 : (row ? -0.55 : 0.35);
        const p = at(run, along + (row ? 0.55 : 0), off);
        const cg = ctx.groundAtLocal(at(run, along, 0).lx, at(run, along, 0).lz);
        const y = cg + (emb ? run.crestH * EW.embrasureSillFrac + 0.18
                            : run.crestH - 0.32 + row * 0.3);
        sandbags.add({ x: p.lx, y, z: p.lz, ry: ry + (r() - 0.5) * 0.22,
          sx: 1.22, sy: 0.44, sz: 0.8, tint: 0.88 + r() * 0.24 });
      }
    }
    // --- traverses between bays (front/trench/flank), fascine caps
    if (run.side !== 'rear') {
      const nTrav = Math.max(1, Math.floor(run.length / 23));
      for (let i = 0; i <= nTrav; i++) {
        const along = -run.length / 2 + 4 + i * ((run.length - 8) / nTrav);
        if (inEmbrasure(run, along)) continue;
        geos.push(traverseGeo(run, along, ctx));
        const p = at(run, along, -4.6);
        fascines.add({ x: p.lx, y: ctx.groundAtLocal(p.lx, p.lz) + run.crestH * 0.62,
          z: p.lz, ry: ry + Math.PI / 2, rx: Math.PI / 2,
          sx: 0.5, sy: 4.2, sz: 0.5, tint: 0.9 + r() * 0.2 });
      }
    }
    // --- fascines in the ditch + wire (post-1898 only) on the glacis
    if (run.side === 'front' || run.side === 'trench') {
      const nF = Math.floor(run.length / 7);
      for (let i = 0; i < nF; i++) {
        const along = -run.length / 2 + (i + 0.5) * (run.length / nF) + (r() - 0.5) * 2;
        const p = at(run, along, 5.6 + (r() - 0.5) * 1.6);
        fascines.add({ x: p.lx, y: ctx.groundAtLocal(p.lx, p.lz) - 0.55,
          z: p.lz, ry: ry + (r() - 0.5) * 0.5, rx: Math.PI / 2,
          sx: 0.48, sy: 4.6, sz: 0.48, tint: 0.85 + r() * 0.25 });
      }
      if (ctx.wire) {
        const nW = Math.floor(run.length / 4.4);
        let prev: { x: number; y: number; z: number }[] = [];
        for (let i = 0; i <= nW; i++) {
          const along = -run.length / 2 + i * (run.length / nW);
          const p = at(run, along, 10.6 + (i % 2 ? 0.8 : -0.8));
          const gy = ctx.groundAtLocal(p.lx, p.lz);
          posts.add({ x: p.lx, y: gy + 0.55, z: p.lz, ry: r() * 3,
            sx: 0.16, sy: 1.5, sz: 0.16, tint: 0.8 });
          const cur = [0.55, 1.05].map(h => ({ x: p.lx, y: gy + h, z: p.lz }));
          if (prev.length) cur.forEach((c, k) =>
            wirePts.push(prev[k].x, prev[k].y, prev[k].z, c.x, c.y, c.z));
          prev = cur;
        }
      }
      // --- rifle pits forward of the ditch, staggered
      const nP = Math.floor(run.length / 12);
      for (let i = 0; i < nP; i++) {
        const along = -run.length / 2 + (i + 0.5) * (run.length / nP) + (i % 2 ? 2.4 : -2.4);
        const p = at(run, along, 14.5);
        const gy = ctx.groundAtLocal(p.lx, p.lz);
        pits.add({ x: p.lx, y: gy - 0.28, z: p.lz, ry,
          sx: 3.4, sy: 0.55, sz: 2.4, tint: 0.75 + r() * 0.2 });
        for (let k = -2; k <= 2; k++) { // sandbag crescent on enemy lip
          const q = at(run, along + k * 0.95, 15.9 - Math.abs(k) * 0.32);
          sandbags.add({ x: q.lx, y: ctx.groundAtLocal(q.lx, q.lz) + 0.32, z: q.lz,
            ry: ry + k * 0.24, sx: 1.15, sy: 0.42, sz: 0.75, tint: 0.9 + r() * 0.2 });
        }
      }
    }
    // --- gun platforms + ramps at embrasures
    for (const embAlong of run.embrasures) {
      // Platform hard behind the embrasure; garrison guns snap onto it
      // in assignEarthworkGarrison (siege.ts), same centre.
      const pc = at(run, embAlong, -7.5);
      const gy = ctx.groundAtLocal(pc.lx, pc.lz);
      for (let i = 0; i < 7; i++) { // plank deck under the gun (image 1)
        const off = -3.3 + i * 1.1;
        const p = { lx: pc.lx + run.nx * off, lz: pc.lz + run.nz * off };
        planks.add({ x: p.lx, y: ctx.groundAtLocal(p.lx, p.lz) + 0.16, z: p.lz,
          ry, sx: 7.6, sy: 0.22, sz: 1.02, tint: 0.9 + r() * 0.2 });
      }
      // ramp up from interior ground to deck rear edge
      const rp = { lx: pc.lx - run.nx * 5.6, lz: pc.lz - run.nz * 5.6 };
      planks.add({ x: rp.lx, y: gy + 0.1, z: rp.lz, ry,
        rx: run.nz !== 0 ? -run.nz * 0.1 : 0, rz: run.nx !== 0 ? run.nx * 0.1 : 0,
        sx: 5.4, sy: 0.18, sz: 4.4, tint: 0.85 });
      for (let i = 0; i < 3; i++) { // ammo boxes + shell stack beside gun
        const q = { lx: pc.lx + run.dx * (4.6 + i * 0.4) - run.nx * (1 + i * 1.3),
                    lz: pc.lz + run.dz * (4.6 + i * 0.4) - run.nz * (1 + i * 1.3) };
        boxes.add({ x: q.lx, y: ctx.groundAtLocal(q.lx, q.lz) + 0.55, z: q.lz,
          ry: ry + r() * 0.5, sx: 1.5, sy: 1.05, sz: 1.1, tint: 0.9 + r() * 0.2 });
        shells.add({ x: q.lx - run.dx * 1.6, y: ctx.groundAtLocal(q.lx, q.lz) + 0.32,
          z: q.lz - run.dz * 1.6, ry: 0, sx: 0.62, sy: 0.62, sz: 0.62, tint: 0.55 });
      }
    }
  }

  // --- redoubt interior: powder magazine (sandbag ring) + reserve ammo
  if (f.kind === 'redoubt') {
    const s = f.z > 0 ? -1 : 1;
    const mx = -f.w / 4, mz = -s * f.d / 5;
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const lx = mx + Math.cos(a) * 3.1, lz = mz + Math.sin(a) * 3.1;
      for (let row = 0; row < 3; row++)
        sandbags.add({ x: lx, y: ctx.groundAtLocal(lx, lz) + 0.35 + row * 0.42, z: lz,
          ry: -a, sx: 1.35, sy: 0.44, sz: 0.85, tint: 0.88 + r() * 0.2 });
    }
    pits.add({ x: mx, y: ctx.groundAtLocal(mx, mz) - 0.2, z: mz, ry: 0,
      sx: 5.6, sy: 0.5, sz: 5.6, tint: 0.7 });
    for (let i = 0; i < 5; i++)
      boxes.add({ x: f.w / 4 + (r() - 0.5) * 4, y: ctx.groundAtLocal(f.w / 4, mz) + 0.55,
        z: mz + (r() - 0.5) * 4, ry: r() * 3, sx: 1.7, sy: 1.1, sz: 1.2, tint: 0.95 });
    // covered approach to support trench (zigzag communication trench)
    const approach = coveredApproach(ctx.features, ctx.featureIdx);
    if (approach.length > 1) {
      const pts = approach.map(p => worldToLocal(f, p.x, p.z));
      const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
      const across: [number, number][] = [[-2.7, 0.55], [-1.5, -0.55], [0, -0.8], [1.5, -0.55], [2.7, 0.55]];
      pts.forEach((p, i) => {
        const q = pts[Math.min(i + 1, pts.length - 1)], o = pts[Math.max(i - 1, 0)];
        let dx = q.lx - o.lx, dz = q.lz - o.lz;
        const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
        for (const [side, h] of across) {
          const lx = p.lx - dz * side, lz = p.lz + dx * side;
          pos.push(lx, ctx.groundAtLocal(lx, lz) + h, lz);
          uv.push(i * 3, side / 4); col.push(0.8, 0.78, 0.74);
        }
        if (i > 0) { const a = (i - 1) * across.length;
          for (let pi = 0; pi < across.length - 1; pi++)
            idx.push(a + pi, a + across.length + pi, a + pi + 1,
                     a + pi + 1, a + across.length + pi, a + across.length + pi + 1); }
      });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      geo.setIndex(idx); geo.computeVertexNormals();
      geos.push(geo);
    }
  }

  const earth = new THREE.Mesh(mergeGeos(geos), earthMat);
  earth.name = 'ew-earth'; earth.castShadow = true; earth.receiveShadow = true;
  g.add(earth);
  const addBag = (bag: InstBag, geo: THREE.BufferGeometry, mat: THREE.Material, name: string) => {
    const m = bag.build(geo, mat, name); if (m) g.add(m); return m;
  };
  addBag(gabions, new THREE.BoxGeometry(1, 1, 1), gabionMat, 'ew-gabions');
  addBag(timbers, new THREE.BoxGeometry(1, 1, 1), timberMat, 'ew-timber');
  addBag(caps, new THREE.BoxGeometry(1, 1, 1), ctx.mats.earth, 'ew-caps');
  const crest = addBag(sandbags, new THREE.SphereGeometry(0.5, 7, 5), sandMat, 'ew-sandbags');
  if (crest) crest.name = 'ew-crest';
  addBag(fascines, new THREE.CylinderGeometry(0.5, 0.5, 1, 7), brushMat, 'ew-fascines');
  addBag(planks, new THREE.BoxGeometry(1, 1, 1), ctx.mats.wood, 'ew-platforms');
  addBag(posts, new THREE.BoxGeometry(1, 1, 1), ctx.mats.woodDark, 'ew-posts');
  addBag(boxes, new THREE.BoxGeometry(1, 1, 1), ctx.mats.wood, 'ew-ammo');
  addBag(shells, new THREE.SphereGeometry(0.5, 8, 6),
    new THREE.MeshStandardMaterial({ color: 0x33363c, roughness: 0.45, metalness: 0.7 }), 'ew-shells');
  addBag(pits, new THREE.CylinderGeometry(0.5, 0.62, 1, 9), darkMat, 'ew-pits');
  if (wirePts.length) {
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.Float32BufferAttribute(wirePts, 3));
    const wire = new THREE.LineSegments(wg,
      new THREE.LineBasicMaterial({ color: 0x3a3a40, transparent: true, opacity: 0.85 }));
    wire.name = 'ew-wire'; g.add(wire);
  }
  // damage state (hidden until combat hp stage flips it)
  const dmg = new THREE.Group(); dmg.name = 'ew-damage'; dmg.visible = false;
  const front = runs[0];
  for (let i = 0; i < 9; i++) {
    const along = (r() - 0.5) * front.length * 0.8;
    const p = at(front, along, 0.6 + (r() - 0.5) * 2.4);
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.9 + r() * 1.3, 0),
      ctx.mats.earth);
    rock.position.set(p.lx, ctx.groundAtLocal(p.lx, p.lz) + front.crestH * 0.42, p.lz);
    rock.scale.y = 0.55; rock.rotation.set(r() * 3, r() * 3, r() * 3);
    rock.castShadow = true; dmg.add(rock);
    const slump = new THREE.Mesh(new THREE.BoxGeometry(EW.gabionW * 0.9, 1.5, EW.gabionD),
      gabionMat);
    const q = at(front, along + 3, 2.6);
    slump.position.set(q.lx, ctx.groundAtLocal(q.lx, q.lz) + 0.5, q.lz);
    slump.rotation.set(0.5, rotYForDir(front.dx, front.dz), 0.22);
    slump.castShadow = true; dmg.add(slump);
  }
  g.add(dmg);
  return g;
}

// ------------------------------------------------------------ stakes/abatis
export function buildStakes(f: EWFeatureLike, ctx: EWArtCtx): THREE.Group {
  const g = new THREE.Group();
  const tex = textures(); const r = ctx.rng;
  const out = stakesOutward(f, ctx.spawns, ctx.objective, ctx.roads);
  // outward in feature-local coords
  const rot = f.rot || 0;
  const lox = out.x * Math.cos(rot) - out.z * Math.sin(rot);
  const loz = out.x * Math.sin(rot) + out.z * Math.cos(rot);
  const label = (f.label || '').toLowerCase();
  const isAbatis = label.includes('abatis');
  const isPits = label.includes('pit');
  const stakes = new InstBag(), trunks = new InstBag(), branches = new InstBag();
  const fascines = new InstBag(), pits = new InstBag(), posts = new InstBag();
  const wirePts: number[] = [];
  const tilt = Math.PI / 4; // ~45deg toward attacker, points outward
  // cone axis +y; rotate about local x/z so tip leans outward
  const rx = loz * tilt, rz = -lox * tilt;
  const rows = isPits ? 2 : 3;
  for (let row = 0; row < rows; row++) {
    const off = (row - (rows - 1) / 2) * (f.d / rows) * 1.15;
    const n = Math.max(3, Math.floor(f.w / 1.55));
    for (let i = 0; i < n; i++) {
      const lx = -f.w / 2 + (i + (row % 2 ? 0.5 : 0.05)) * (f.w / n) + (r() - 0.5) * 0.7;
      const lz = loz !== 0 ? off * Math.sign(loz) + (r() - 0.5) * 0.6 : (r() - 0.5) * f.d;
      const px = lox !== 0 ? off * Math.sign(lox) : lx;
      const pz = lox !== 0 ? lx : lz;
      const gy = ctx.groundAtLocal(px, pz);
      const len = 3.1 + r() * 0.7;
      stakes.add({ x: px + lox * 0.75, y: gy + len * 0.3, z: pz + loz * 0.75,
        ry: r() * 0.6, rx, rz, sx: 0.34, sy: len, sz: 0.34, tint: 0.82 + r() * 0.3 });
    }
  }
  if (isAbatis) { // felled trees: trunks along the line, branches outward
    const n = Math.max(3, Math.floor(f.w / 6.5));
    for (let i = 0; i < n; i++) {
      const lx = -f.w / 2 + (i + 0.5) * (f.w / n);
      const lz = (r() - 0.5) * 1.6;
      const gy = ctx.groundAtLocal(lx, lz);
      trunks.add({ x: lx, y: gy + 0.55, z: lz, ry: (r() - 0.5) * 0.24,
        rz: Math.PI / 2, sx: 0.85, sy: 7.2, sz: 0.85, tint: 0.85 + r() * 0.25 });
      for (let k = 0; k < 6; k++) {
        const bx = lx + (r() - 0.5) * 6;
        branches.add({ x: bx + lox * 1.1, y: gy + 0.85 + r() * 0.5, z: lz + loz * 1.1,
          ry: r() * 3, rx: loz * 1.05, rz: -lox * 1.05,
          sx: 0.2, sy: 2.6 + r(), sz: 0.2, tint: 0.8 + r() * 0.3 });
      }
    }
  }
  if (isPits) {
    const n = Math.max(3, Math.floor(f.w / 5.2));
    for (let i = 0; i < n; i++) {
      const lx = -f.w / 2 + (i + 0.5) * (f.w / n);
      pits.add({ x: lx, y: ctx.groundAtLocal(lx, 0) - 0.3, z: 0, ry: 0,
        sx: 3.6, sy: 0.6, sz: 3.0, tint: 0.72 + r() * 0.2 });
    }
  }
  // fascine bundles laid before the line; wire post-1898 only
  const nF = Math.floor(f.w / 8);
  for (let i = 0; i < nF; i++) {
    const lx = -f.w / 2 + (i + 0.5) * (f.w / Math.max(1, nF));
    const lz = loz * (f.d / 2 + 1.6);
    fascines.add({ x: lx, y: ctx.groundAtLocal(lx, lz) + 0.4, z: lz,
      ry: (r() - 0.5) * 0.4, rz: Math.PI / 2, sx: 0.5, sy: 5.0, sz: 0.5,
      tint: 0.88 + r() * 0.2 });
  }
  if (ctx.wire) {
    const nW = Math.floor(f.w / 4.4);
    let prev: { x: number; y: number; z: number }[] = [];
    for (let i = 0; i <= nW; i++) {
      const lx = -f.w / 2 + i * (f.w / nW);
      const lz = loz * (f.d / 2 + 3.4 + (i % 2 ? 0.8 : -0.8));
      const gy = ctx.groundAtLocal(lx, lz);
      posts.add({ x: lx, y: gy + 0.55, z: lz, ry: r() * 3, sx: 0.16, sy: 1.5, sz: 0.16, tint: 0.8 });
      const cur = [0.55, 1.05].map(h => ({ x: lx, y: gy + h, z: lz }));
      if (prev.length) cur.forEach((c, k) => wirePts.push(prev[k].x, prev[k].y, prev[k].z, c.x, c.y, c.z));
      prev = cur;
    }
  }
  const brushMat = new THREE.MeshStandardMaterial({ map: tex.brush, roughness: 1 });
  const addBag = (bag: InstBag, geo: THREE.BufferGeometry, mat: THREE.Material, name: string) => {
    const m = bag.build(geo, mat, name); if (m) g.add(m);
  };
  addBag(stakes, new THREE.ConeGeometry(0.5, 1, 6), ctx.mats.woodDark, 'ew-stakes');
  addBag(trunks, new THREE.CylinderGeometry(0.5, 0.62, 1, 7), brushMat, 'ew-abatis');
  addBag(branches, new THREE.ConeGeometry(0.5, 1, 5), brushMat, 'ew-branches');
  addBag(fascines, new THREE.CylinderGeometry(0.5, 0.5, 1, 7), brushMat, 'ew-fascines');
  addBag(pits, new THREE.CylinderGeometry(0.5, 0.62, 1, 9),
    new THREE.MeshStandardMaterial({ color: 0x2e2416, roughness: 1 }), 'ew-pits');
  addBag(posts, new THREE.BoxGeometry(1, 1, 1), ctx.mats.woodDark, 'ew-posts');
  if (wirePts.length) {
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.Float32BufferAttribute(wirePts, 3));
    const wire = new THREE.LineSegments(wg,
      new THREE.LineBasicMaterial({ color: 0x3a3a40, transparent: true, opacity: 0.85 }));
    wire.name = 'ew-wire'; g.add(wire);
  }
  const dmg = new THREE.Group(); dmg.name = 'ew-damage'; dmg.visible = false; g.add(dmg);
  return g;
}

/** Damage-stage visual flip (combat calls on hp thresholds). */
export function setEarthworkDamage(group: THREE.Group, stage: 'intact' | 'damaged' | 'breached') {
  group.traverse(o => {
    if (o.name === 'ew-damage') o.visible = stage !== 'intact';
    if (o.name === 'ew-crest') o.visible = stage === 'intact';
    if ((o.name === 'ew-gabions' || o.name === 'ew-timber' || o.name === 'ew-stakes')
        && o instanceof THREE.InstancedMesh)
      o.scale.y = stage === 'breached' ? 0.42 : stage === 'damaged' ? 0.78 : 1;
  });
}
