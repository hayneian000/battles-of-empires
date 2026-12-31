// Shared procedural-geometry core for battles-of-empires art.
// Everything is built from primitives merged into vertex-colored geometries,
// so one material serves almost the whole game and every merged geometry can
// be drawn with InstancedMesh (one draw call per kit/part, hundreds of men).
import * as THREE from 'three';

export type Col = number;

export const MAT = {
  // The one workhorse: vertex colors + flat shading reads as painted low-poly.
  vc: new THREE.MeshLambertMaterial({ vertexColors: true }),
  vcSmooth: new THREE.MeshLambertMaterial({ vertexColors: true }),
  steel: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.72, flatShading: true }),
  ground: new THREE.MeshLambertMaterial({ vertexColors: true }),
  water: new THREE.MeshStandardMaterial({ color: 0x3d6b7a, roughness: 0.18, metalness: 0.1, transparent: true, opacity: 0.88 }),
  glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
};

export interface Part {
  geo: THREE.BufferGeometry;
  color: Col;
  x?: number; y?: number; z?: number;
  rx?: number; ry?: number; rz?: number;
  sx?: number; sy?: number; sz?: number;
  /** per-vertex color jitter amount 0..1 (breaks up flat faces) */
  jitter?: number;
  /** Coloured by the man's outfit, not by `color` (woodland-dress.ts). */
  dress?: { slot: number; looks: number; dim: number };
  /** Fixed colour, but worn only in these outfits (bit per outfit). */
  looks?: number;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();

/** Deterministic RNG so screenshots are stable between runs. */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Shade a hex color by factor f (1 = unchanged). */
export function shade(hex: Col, f: number): Col {
  _c.setHex(hex).multiplyScalar(f);
  return _c.getHex();
}

/** Mix two hex colors, t=0 -> a, t=1 -> b. */
export function mix(a: Col, b: Col, t: number): Col {
  const ca = new THREE.Color(a), cb = new THREE.Color(b);
  return ca.lerp(cb, t).getHex();
}

/**
 * Merge primitive parts into one vertex-colored BufferGeometry.
 * This is the instancing unit: build once per kit, instance hundreds of times.
 */
export function mergeParts(parts: Part[], seed = 7): THREE.BufferGeometry {
  const rng = mulberry32(seed);
  const pos: number[] = [], nor: number[] = [], col: number[] = [], uv: number[] = [];
  for (const p of parts) {
    if (p.looks === 0 || p.dress?.looks === 0) continue; // nobody wears it
    const g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
    _e.set(p.rx ?? 0, p.ry ?? 0, p.rz ?? 0);
    _q.setFromEuler(_e);
    _v.set(p.x ?? 0, p.y ?? 0, p.z ?? 0);
    _s.set(p.sx ?? 1, p.sy ?? 1, p.sz ?? 1);
    _m.compose(_v, _q, _s);
    g.applyMatrix4(_m);
    const pa = g.getAttribute('position'), na = g.getAttribute('normal');
    const ua = g.getAttribute('uv');
    _c.setHex(p.color);
    const jit = p.jitter ?? 0;
    // one jitter value per face keeps flat-shaded facets coherent
    for (let i = 0; i < pa.count; i++) {
      if (jit > 0 && i % 3 === 0) _c.setHex(p.color).multiplyScalar(1 - jit / 2 + rng() * jit);
      pos.push(pa.getX(i), pa.getY(i), pa.getZ(i));
      nor.push(na.getX(i), na.getY(i), na.getZ(i));
      if (p.dress) col.push(2 + p.dress.slot, p.dress.dim, p.dress.looks);
      else col.push(_c.r, _c.g, _c.b + 2 * (p.looks ?? 0));
      uv.push(ua ? ua.getX(i) : 0, ua ? ua.getY(i) : 0);
    }
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.computeBoundingSphere();
  return out;
}

export function triCount(geo: THREE.BufferGeometry): number {
  const p = geo.getAttribute('position');
  return Math.round((geo.index ? geo.index.count : p.count) / 3);
}

// ---- primitive part factories (all centered at origin unless noted) ----
export const P = {
  box: (w: number, h: number, d: number, color: Col, o: Partial<Part> = {}): Part =>
    ({ geo: new THREE.BoxGeometry(w, h, d), color, ...o }),
  /** tapered box (4-sided cylinder), radiusTop/Bottom are half-widths */
  taper: (wTop: number, wBot: number, h: number, color: Col, o: Partial<Part> = {}): Part => {
    const g = new THREE.CylinderGeometry(wTop * 0.7071, wBot * 0.7071, h, 4, 1);
    g.rotateY(Math.PI / 4);
    return { geo: g, color, ...o };
  },
  // Segment caps (Issue #27): at battle zoom a man is ~20px, so round
  // parts past 7-8 sides are invisible triangles. Caps keep every kit
  // (all eras) inside the phone triangle budget; silhouettes unchanged.
  cyl: (rTop: number, rBot: number, h: number, color: Col, o: Partial<Part> = {}, seg = 10): Part =>
    ({ geo: new THREE.CylinderGeometry(rTop, rBot, h, Math.min(seg, 7)), color, ...o }),
  sphere: (r: number, color: Col, o: Partial<Part> = {}, w = 10, h = 8): Part =>
    ({ geo: new THREE.SphereGeometry(r, Math.min(w, 8), Math.min(h, 6)), color, ...o }),
  ico: (r: number, color: Col, o: Partial<Part> = {}, detail = 0): Part =>
    ({ geo: new THREE.IcosahedronGeometry(r, detail), color, ...o }),
  cone: (r: number, h: number, color: Col, o: Partial<Part> = {}, seg = 10): Part =>
    ({ geo: new THREE.ConeGeometry(r, h, Math.min(seg, 6)), color, ...o }),
  torus: (r: number, tube: number, color: Col, o: Partial<Part> = {}, arc = Math.PI * 2): Part =>
    ({ geo: new THREE.TorusGeometry(r, tube, 4, Math.min(14, 10), arc), color, ...o }),
  /** open curved shell (scutum, roof tiles, tent flap) */
  shell: (r: number, h: number, theta: number, color: Col, o: Partial<Part> = {}): Part => {
    const g = new THREE.CylinderGeometry(r, r, h, 8, 1, true, -theta / 2, theta);
    return { geo: g, color, ...o };
  },
};

/** A mesh from parts, shadow-ready. */
export function meshOf(parts: Part[], mat: THREE.Material = MAT.vc, seed = 7): THREE.Mesh {
  const m = new THREE.Mesh(mergeParts(parts, seed), mat);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** Canvas texture helper (banner glyphs, smoke, labels). Original drawing only. */
export function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Floating text label sprite (showcase captions; not for in-game use). */
export function labelSprite(text: string, scale = 1, fg = '#fff7e6', bg = 'rgba(24,20,14,0.82)'): THREE.Sprite {
  const fs = 44;
  const meas = document.createElement('canvas').getContext('2d')!;
  meas.font = `600 ${fs}px Georgia, serif`;
  const tw = Math.ceil(meas.measureText(text).width) + 36;
  const tex = canvasTex(tw, 72, (g, w, h) => {
    g.fillStyle = bg;
    g.beginPath(); g.roundRect(2, 6, w - 4, h - 12, 12); g.fill();
    g.strokeStyle = 'rgba(216,185,120,0.9)'; g.lineWidth = 2;
    g.beginPath(); g.roundRect(2, 6, w - 4, h - 12, 12); g.stroke();
    g.font = `600 ${fs}px Georgia, serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = fg;
    g.fillText(text, w / 2, h / 2 + 2);
  });
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  sp.scale.set((tw / 72) * 0.62 * scale, 0.62 * scale, 1);
  sp.renderOrder = 20;
  return sp;
}

/** Soft round smoke/dust sprite texture, shared. */
let _smokeTex: THREE.CanvasTexture | null = null;
export function smokeTexture(): THREE.CanvasTexture {
  if (_smokeTex) return _smokeTex;
  _smokeTex = canvasTex(128, 128, (g, w, h) => {
    const rng = mulberry32(99);
    for (let i = 0; i < 26; i++) {
      const x = w / 2 + (rng() - 0.5) * w * 0.55;
      const y = h / 2 + (rng() - 0.5) * h * 0.55;
      const r = 14 + rng() * 30;
      const grad = g.createRadialGradient(x, y, 1, x, y, r);
      grad.addColorStop(0, 'rgba(255,255,255,0.24)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
  });
  return _smokeTex;
}

/** A cluster of smoke sprites; animate by drifting +x and growing. */
export function smokeCluster(n: number, spread: number, size: number, opacity = 0.55, tint = 0xf2ede2): THREE.Group {
  const grp = new THREE.Group();
  const rng = mulberry32(1234 + n);
  for (let i = 0; i < n; i++) {
    const m = new THREE.SpriteMaterial({ map: smokeTexture(), transparent: true, opacity: opacity * (0.5 + rng() * 0.7), color: tint, depthWrite: false });
    const s = new THREE.Sprite(m);
    s.position.set((rng() - 0.5) * spread, rng() * size * 0.5, (rng() - 0.5) * spread * 0.5);
    const sc = size * (0.6 + rng() * 0.9);
    s.scale.set(sc, sc * 0.72, 1);
    s.userData.drift = 0.25 + rng() * 0.5;
    grp.add(s);
  }
  grp.userData.isSmoke = true;
  return grp;
}
