// agincourt-field.ts - Agincourt readability pass: the look of the
// funnel woods, the churned plough and the deployment framing.
//
// VISUAL ONLY and PURE (no three / DOM / core.G imports). Nothing here
// feeds the sim: movement, cover, concealment, trunk colliders and
// round shot keep reading woods.ts planTrees and the terrain bake. The
// fill trees planned here are never pushed into G.trees.

export const FIELD_ID = 'agincourt';

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const hash = (ix: number, iz: number, k = 0): number => {
  let h = (Math.imul(ix, 0x27d4eb2d) ^ Math.imul(iz, 0x165667b1)
    ^ Math.imul(k + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** Value noise 0..1; `wrap` (lattice cells) makes it tile. */
function noise(x: number, z: number, k: number, wrap = 0): number {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const w = (n: number) => wrap ? ((n % wrap) + wrap) % wrap : n;
  const a = hash(w(ix), w(iz), k), b = hash(w(ix + 1), w(iz), k);
  const c = hash(w(ix), w(iz + 1), k), d = hash(w(ix + 1), w(iz + 1), k);
  return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
}

/** Fractal noise, about 0.2..0.8 around 0.5. */
export function fbm(x: number, z: number, k = 0, octaves = 4, wrap = 0): number {
  let sum = 0, amp = 0.5, total = 0, f = 1;
  for (let o = 0; o < octaves; o++) {
    sum += amp * noise(x * f, z * f, k + o * 17, wrap ? wrap * f : 0);
    total += amp; amp *= 0.5; f *= 2;
  }
  return sum / total;
}

// ------------------------------------------------------------- funnel
// The authored woods are three stepped rects a side (inner edges x =
// -95/-85/-73 west, +99/+89/+77 east). The drawn edge is one taper
// through the middle of those steps, so it stays within ~7m of the
// ground the sim treats as wood while reading as a funnel narrowing
// toward the English end.
export const WOOD_Z0 = -140, WOOD_Z1 = 120, WOOD_OUTER = 205;

/** Inner wood edge x at depth z; side -1 Azincourt, +1 Tramecourt. */
export function funnelEdge(z: number, side: -1 | 1): number {
  const taper = 85 - (z + 10) * 0.15 + (side > 0 ? 4 : 0);
  const ragged = (fbm(z / 17, side * 9.3, 5, 3) - 0.5) * 7;
  return side * (taper + ragged);
}

/** Metres into the drawn wood (+ inside, - out on the field/pasture). */
export function woodDepth(x: number, z: number): number {
  const side = x < 0 ? -1 : 1;
  const inner = side * (x - funnelEdge(z, side));
  // Outer three sides wander so the far edge is not a ruled rectangle.
  const lobe = (fbm(x / 26 + 3, z / 26, 9, 3) - 0.5) * 26;
  return Math.min(inner, WOOD_OUTER + lobe - Math.abs(x),
    z - WOOD_Z0 + lobe * 0.6, WOOD_Z1 - lobe * 0.5 - z);
}

export interface FillTree {
  x: number; z: number; s: number; rot: number;
  /** Working-space HSL: late October beech, olive through russet. */
  hue: number; sat: number; light: number;
}
export interface FunnelFill {
  /** Field-facing rows: trunk + crown, seen side-on. */
  edge: FillTree[];
  /** Closed canopy behind them: crown only. */
  mass: FillTree[];
}

/** Late October beech/oak colour for one tree. */
export function autumnHsl(x: number, z: number): [number, number, number] {
  const a = hash(Math.round(x * 10), Math.round(z * 10), 31);
  const b = hash(Math.round(x * 10), Math.round(z * 10), 32);
  const stand = fbm(x / 30, z / 30, 41, 2); // neighbours turn together
  const turn = clamp01((stand - 0.42) * 2.2 + (a - 0.5) * 0.7);
  return [0.235 - turn * 0.125, 0.40 + turn * 0.14, 0.062 + b * 0.040 + turn * 0.022];
}

/** Trees that close the canopy. `clear` = feature footprints (villages,
 *  baggage, camp) left open. Low quality spaces the mass wider and
 *  draws bigger crowns: same cover, fewer instances. */
export function planFunnelFill(quality: 'high' | 'low',
    clear: readonly { x: number; z: number; w: number; d: number }[]): FunnelFill {
  const edge: FillTree[] = [], mass: FillTree[] = [];
  const blocked = (x: number, z: number) => clear.some(f =>
    Math.abs(x - f.x) < f.w / 2 + 7 && Math.abs(z - f.z) < f.d / 2 + 7);
  const tree = (x: number, z: number, s: number, k: number): FillTree => {
    const [hue, sat, light] = autumnHsl(x, z);
    return { x, z, s, rot: hash(Math.round(x * 10), Math.round(z * 10), k) * Math.PI * 2, hue, sat, light };
  };
  for (const side of [-1, 1] as const)
    for (let row = 0; row < 2; row++)
      for (let z = WOOD_Z0 + 3 + row * 2.4, i = 0; z < WOOD_Z1; z += 4.8, i++) {
        const jz = z + (hash(i, row, 50 + side) - 0.5) * 2.6;
        const x = funnelEdge(jz, side)
          + side * (1.8 + row * 4.4 + hash(i, row, 60 + side) * 2.2);
        if (woodDepth(x, jz) < 0.8 || blocked(x, jz)) continue;
        edge.push(tree(x, jz, 0.80 + hash(i, row, 70 + side) * 0.34, 71));
      }
  const step = quality === 'high' ? 6.0 : 7.2;
  const size = quality === 'high' ? 1 : 1.2;
  for (let gx = Math.ceil(-222 / step); gx * step < 222; gx++)
    for (let gz = Math.ceil(-156 / step); gz * step < 136; gz++) {
      const x = (gx + (gz & 1) * 0.5 + (hash(gx, gz, 80) - 0.5) * 0.7) * step;
      const z = (gz + (hash(gx, gz, 81) - 0.5) * 0.7) * step;
      if (woodDepth(x, z) < 8 && Math.abs(x) < 130) continue; // edge rows own this
      if (woodDepth(x, z) < 1.5 || blocked(x, z)) continue;
      mass.push(tree(x, z, (0.86 + hash(gx, gz, 82) * 0.36) * size, 83));
    }
  return { edge, mass };
}

// ------------------------------------------------------------- ground
export interface FieldGround {
  /** 0..1 open ploughland between the woods. */
  plough: number;
  /** 0..1 saturation: drives mud colour and standing water. */
  wet: number;
  /** 0..1 leaf-litter wood floor. */
  floor: number;
  /** Vertex tint multiplier. */
  tint: [number, number, number];
}

/** Ground dressing. `mudEdge` = metres inside the authored mud zones,
 *  so the darkest ground is still where the sim charges for mud; the
 *  noise only frays the rim. `height` picks out the shallow dip and
 *  the two drier rises the armies stand on. */
export function fieldGround(x: number, z: number, height: number, mudEdge: number): FieldGround {
  const depth = woodDepth(x, z);
  const broad = fbm(x / 31, z / 31, 101) - 0.5;
  const fine = fbm(x / 9, z / 9, 102, 3) - 0.5;
  const floor = smooth(-1.5, 3.5, depth + fine * 5);
  const ends = smooth(-172, -146, z + broad * 40) * (1 - smooth(108, 136, z + broad * 40));
  const plough = (1 - floor) * ends * (1 - smooth(112, 132, Math.abs(x) + fine * 14));
  const low = 1 - smooth(-0.6, 1.9, height);
  const rim = smooth(-15, 17, mudEdge + broad * 58 + fine * 26);
  const wet = clamp01(rim * (0.62 + 0.38 * low) + (0.10 + broad * 0.35) * (1 - rim))
    * plough;
  const dry = (1 - rim) * plough * smooth(0.4, 2.4, height);
  const mottle = 1 + broad * 0.22 + fine * 0.12;
  return {
    plough, wet, floor,
    tint: [
      mottle * (1 + 0.42 * dry - 0.42 * floor - 0.36 * wet),
      mottle * (1 + 0.37 * dry - 0.46 * floor - 0.37 * wet),
      mottle * (1 + 0.24 * dry - 0.50 * floor - 0.36 * wet),
    ],
  };
}

// ----------------------------------------------------- deployment view
export interface DeployFramePoint { x: number; y: number; z: number; w: number }
export interface Rect { x0: number; y0: number; x1: number; y1: number }
export interface DeployFrame { x: number; z: number; dist: number; pitch: number }

/** Frame both armies in the part of the screen the HUD leaves open.
 *  Same pinhole model as scene.applyCamera. `covered` = panels, in 0..1
 *  screen fractions. Searches only inside the existing camera limits
 *  (dist <= 340, pitch 0.32..1.25) and prefers the closest view. */
export function deployFrame(mine: DeployFramePoint[], foe: DeployFramePoint[],
    yaw: number, aspect: number, fovDeg: number, covered: readonly Rect[]): DeployFrame | null {
  if (!mine.length || !foe.length) return null;
  const tanV = Math.tan(fovDeg * Math.PI / 360), tanH = tanV * aspect;
  const sy = Math.sin(yaw), cy = Math.cos(yaw);
  const sum = (l: DeployFramePoint[]) => l.reduce((s, p) => s + p.w, 0);
  const sets = [mine, foe].map(l => ({ total: sum(l), pts: l.map(p => ({
    // along = toward the enemy, across = screen right
    along: p.x * sy - p.z * cy, across: p.x * cy + p.z * sy, y: p.y, w: p.w })) }));
  const all = sets.flatMap(s => s.pts);
  const a0 = Math.min(...all.map(p => p.along)), a1 = Math.max(...all.map(p => p.along));
  const c0 = (Math.min(...all.map(p => p.across)) + Math.max(...all.map(p => p.across))) / 2;
  const score = (pitch: number, dist: number, along: number, off: number): number => {
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    let total = -(dist * 0.05 + Math.abs(off) * 0.03 + Math.abs(pitch - 0.76) * 9);
    for (const set of sets) {
      let seen = 0;
      for (const p of set.pts) {
        const da = p.along - along, dc = p.across - c0 - off, dy = p.y - 2;
        const depth = dist + da * cp - dy * sp;
        const px = 0.5 + dc / depth / tanH * 0.5;
        const py = 0.5 - (da * sp + dy * cp) / depth / tanV * 0.5;
        if (px < 0.02 || px > 0.98 || py < 0.03 || py > 0.97) continue;
        if (covered.some(r => px > r.x0 - 0.01 && px < r.x1 + 0.01
          && py > r.y0 - 0.02 && py < r.y1 + 0.02)) continue;
        seen += p.w;
      }
      total += 100 * seen / set.total;
    }
    return total;
  };
  // Coarse sweep, then a local refine: a few ms, not a frame hitch.
  let bs = -Infinity, bp = 0.76, bd = 200, ba = (a0 + a1) / 2, bo = 0;
  const sweep = (ps: number[], ds: number[], as: number[], os: number[]) => {
    for (const p of ps) for (const d of ds) for (const a of as) for (const o of os) {
      if (p < 0.5 || p > 1.02 || d < 150 || d > 340) continue;
      const v = score(p, d, a, o);
      if (v > bs) { bs = v; bp = p; bd = d; ba = a; bo = o; }
    }
  };
  const range = (a: number, b: number, step: number) => {
    const out: number[] = [];
    for (let v = a; v <= b + 1e-6; v += step) out.push(v);
    return out;
  };
  sweep(range(0.5, 1.02, 0.13), range(150, 340, 19), range(a0 - 70, a1, 15), range(-48, 48, 24));
  for (const k of [1, 0.5]) {
    const [p, d, a, o] = [bp, bd, ba, bo];
    sweep(range(p - 0.08 * k, p + 0.08 * k, 0.04 * k), range(d - 12 * k, d + 12 * k, 6 * k),
      range(a - 10 * k, a + 10 * k, 5 * k), range(o - 12 * k, o + 12 * k, 6 * k));
  }
  const across = c0 + bo;
  return { x: across * cy + ba * sy, z: across * sy - ba * cy, dist: bd, pitch: bp };
}
