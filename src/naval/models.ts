// models.ts - ship models built in code: a hull painted for its navy, one of
// seven rigs, rigging lines and sails. Each ship type is merged into a few
// meshes once and shared, so a full battle stays cheap to draw.
// Hull paint is our own choice per navy, picked to tell them apart at sea.
import * as THREE from 'three';
import type { FactionId, Rig, ShipType } from './navies.ts';

export interface Paint { side: string; wale: string; upper: string; trim: string; sail: string; deck: string }
export const PAINT: Record<FactionId, Paint> = {
  britain: { side: '#d9a441', wale: '#211d1c', upper: '#27406b', trim: '#e5bd5c', sail: '#f3ead4', deck: '#c49a62' },
  us: { side: '#a8703a', wale: '#1d1b1b', upper: '#2a2624', trim: '#d8cfb8', sail: '#e9dcc0', deck: '#b88c56' },
  france: { side: '#b9502f', wale: '#1f1c20', upper: '#2c4f8f', trim: '#e8c25a', sail: '#f8f1de', deck: '#cba36b' },
  spain: { side: '#8f2a22', wale: '#1c1818', upper: '#7a221c', trim: '#ecb93c', sail: '#efe2c2', deck: '#bd9058' },
  dutch: { side: '#c98f4a', wale: '#3a2a1d', upper: '#2f5a43', trim: '#e9dfc4', sail: '#e6d2a8', deck: '#c99f68' },
};
const SPAR = '#76522f', IRON = '#17161a';

interface Part { geo: THREE.BufferGeometry; color?: string; at?: [number, number, number] }
function merge(parts: Part[]): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], col: number[] = [], k = new THREE.Color();
  for (const { geo, color, at } of parts) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (at) g.translate(...at);
    if (!g.attributes.normal) g.computeVertexNormals();
    for (const v of g.attributes.position.array) pos.push(v);
    for (const v of g.attributes.normal.array) nor.push(v);
    if (color) { k.set(color); for (let i = 0; i < g.attributes.position.count; i++) col.push(k.r, k.g, k.b); }
    else for (const v of g.attributes.color.array) col.push(v);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return out;
}
const boxAt = (w: number, h: number, d: number, color: string, x: number, y: number, z: number): Part => ({ geo: new THREE.BoxGeometry(w, h, d), color, at: [x, y, z] });
type P3 = [number, number, number];
/** Triangles from corner lists, given a thickness of nothing (drawn both sides). */
function panel(...quads: P3[][]): THREE.BufferGeometry {
  const pos = quads.flatMap(q => (q.length === 3 ? q : [q[0], q[1], q[2], q[0], q[2], q[3]])).flat();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------- hull

interface Shape { L: number; B: number; H: number; half(t: number, y: number): number; sheer(t: number): number }
function shapeOf(L: number, B: number, H: number, sharp: number): Shape {
  return {
    L, B, H,
    /** Half breadth at t (-1 stern to 1 bow), height y. */
    half(t, y) {
      const f = y / H, tumble = f < 0 ? 1 + f * 1.5 : f < .3 ? .95 + f * .3 : 1.04 - (f - .3) * .26, low = Math.max(0, 1 - Math.max(f, 0) * 2.2);
      const bow = t > .3 ? Math.sqrt(Math.max(0, 1 - ((t - .3) / .7) ** (2.5 - sharp - low * .7))) : 1;
      const stern = t < -.55 ? 1 - (-.55 - t) * (.42 + low * 1.1) : 1;
      return B / 2 * Math.max(0, tumble) * bow * stern;
    },
    sheer: t => t * t * H * (t < 0 ? .3 : .17),
  };
}
/** Side strips from the keel up: each has a top height (share of H) and a colour. */
function hullParts(s: Shape, p: Paint, decks: number, quarterdeck: boolean): Part[] {
  const strips: [number, string][] = [[-.28, '#4a3428'], [.02, '#4a3428'], [.17, p.wale]];
  const top = quarterdeck ? .8 : .84, tall = (top - .17) / Math.max(1, decks);
  for (let d = 0; d < Math.max(1, decks); d++) strips.push([.17 + tall * (d + .74), p.side], [.17 + tall * (d + 1), p.wale]);
  strips.push([.97, p.upper], [1.02, p.trim]);
  const n = 28, pos: number[] = [], col: number[] = [], k = new THREE.Color();
  const at = (t: number, f: number, side: number): P3 => {
    const y = f * s.H, lift = f > .05 ? s.sheer(t) * Math.min(1, f * 1.15) : 0;
    // Raised quarterdeck and a lower forecastle.
    const step = f > .9 ? (quarterdeck && t < -.28 ? s.H * .2 : 0) + (quarterdeck && t > .58 ? s.H * .08 : 0) : 0;
    const rake = f > .1 ? (t > .8 ? (t - .8) * f * s.H * .9 : t < -.9 ? -(f * s.H * .16) : 0) : 0;
    return [side * s.half(t, y), y + lift + step, t * s.L / 2 + rake];
  };
  const quad = (a: P3, b: P3, c: P3, d: P3, color: string) => { k.set(color); for (const v of [a, b, c, a, c, d]) { pos.push(...v); col.push(k.r, k.g, k.b); } };
  for (let i = 0; i < n; i++) {
    const a = -1 + 2 * i / n, b = -1 + 2 * (i + 1) / n;
    for (let l = 1; l < strips.length; l++) {
      const [lo] = strips[l - 1], [hi, color] = strips[l];
      quad(at(a, lo, 1), at(b, lo, 1), at(b, hi, 1), at(a, hi, 1), color);
      quad(at(b, lo, -1), at(a, lo, -1), at(a, hi, -1), at(b, hi, -1), color);
    }
    const deck = (t: number, side: number): P3 => { const v = at(t, .92, side); return [v[0] * .97, v[1] - s.H * .1, v[2]]; };
    quad(deck(a, -1), deck(a, 1), deck(b, 1), deck(b, -1), p.deck);
  }
  for (let l = 1; l < strips.length; l++) quad(at(-1, strips[l - 1][0], -1), at(-1, strips[l - 1][0], 1), at(-1, strips[l][0], 1), at(-1, strips[l][0], -1), strips[l][1] === p.side ? p.upper : strips[l][1]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  const out: Part[] = [{ geo: g }], stern = -s.L / 2;
  // Stern windows, gilt rails and lanterns; carved head at the bow.
  for (let d = 0; d < Math.max(1, decks); d++) {
    const y = s.H * (.17 + tall * (d + .55)) + s.sheer(-1) * .8, wide = s.half(-1, s.H * .6) * 1.7;
    if (d || decks < 2) for (let i = 0; i < 5; i++) out.push(boxAt(wide / 6.4, s.H * tall * .5, .4, '#f0cf7d', (i - 2) * wide / 5, y, stern - s.H * .1));
    out.push(boxAt(wide * 1.12, .35, .6, p.trim, 0, y - s.H * tall * .42, stern - s.H * .1));
  }
  if (quarterdeck) for (const x of decks > 1 ? [-1, 0, 1] : [0]) out.push(boxAt(.9, 1.5, .9, '#ffdf8a', x * s.B * .22, s.H * 1.45 + 1.4, stern - s.H * .2));
  out.push({ geo: new THREE.ConeGeometry(.9, s.H * .55, 6).rotateX(1.1), color: p.trim, at: [0, s.H * .86, s.L * .5 + s.H * .32] });
  for (let d = 0; d < decks; d++) {
    const ports = Math.max(4, Math.round(s.L / 4.1) - d % 2), y = s.H * (.17 + tall * (d + .37));
    for (let j = 0; j < ports; j++) for (const side of [-1, 1]) {
      const t = -.8 + 1.52 * j / (ports - 1), h = y + s.sheer(t) * y / s.H * 1.1, x = side * s.half(t, y), z = t * s.L / 2;
      out.push(boxAt(.5, 1.25, 1.3, IRON, x, h, z), boxAt(1.5, .5, .5, IRON, x + side * .7, h - .1, z), boxAt(.9, .18, 1.35, '#8d2b22', x + side * .5, h + .85, z));
    }
  }
  return out;
}

// ---------------------------------------------------------------- sails

/** A square sail bellied forward by the wind. `foot` is wider than `head`. */
function square(foot: number, head: number, h: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(1, h, 6, 5), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) * 2, y = p.getY(i) / h + .5, w = foot + (head - foot) * y;
    p.setXYZ(i, u * w / 2, p.getY(i) + (y < .01 ? (1 - u * u) * h * .07 : 0), (1 - u * u * .85) * Math.sin(Math.PI * Math.min(1, y * .85 + .14)) * h * .3);
  }
  g.computeVertexNormals();
  return g;
}
/** A fore-and-aft sail: corners in the ship's length, bellied to one side. */
function foreAndAft(corners: [number, number][], belly: number): THREE.BufferGeometry {
  const [a, b, c, d = c] = corners, n = 5, quads: P3[][] = [];
  const at = (u: number, v: number): P3 => {
    const z = (a[0] * (1 - u) + b[0] * u) * (1 - v) + (d[0] * (1 - u) + c[0] * u) * v, y = (a[1] * (1 - u) + b[1] * u) * (1 - v) + (d[1] * (1 - u) + c[1] * u) * v;
    return [Math.sin(Math.PI * u) * Math.sin(Math.PI * Math.min(1, v * .8 + .15)) * belly, y, z];
  };
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) quads.push([at(i / n, j / n), at((i + 1) / n, j / n), at((i + 1) / n, (j + 1) / n), at(i / n, (j + 1) / n)]);
  return panel(...quads);
}
const yard = (w: number, y: number, z = .5): Part => ({ geo: new THREE.CylinderGeometry(.2, .2, w, 5).rotateZ(Math.PI / 2), color: SPAR, at: [0, y, z] });

/** Sails turning together about one mast. `cuts` counts vertices with 0, 1, 2... sails still standing. */
export interface SailSet { z: number; y: number; kind: 'square' | 'fore'; geo: THREE.BufferGeometry; cuts: number[] }
export interface Model { L: number; B: number; H: number; top: number; hull: THREE.BufferGeometry; rigging: THREE.BufferGeometry; sails: SailSet[]; oars: THREE.BufferGeometry | null; flag: P3; pennant: P3; sail: string }

interface Mast { z: number; h: number }
interface Rigged { hull: Part[]; lines: P3[]; sails: SailSet[]; masts: Mast[] }
function sailSet(z: number, y: number, kind: SailSet['kind'], sails: Part[][]): SailSet {
  const cuts = [0];
  for (const s of sails) cuts.push(cuts[cuts.length - 1] + s.reduce((n, p) => n + (p.geo.index ? p.geo.index.count : p.geo.attributes.position.count), 0));
  return { z, y, kind, geo: merge(sails.flat()), cuts };
}
/** One mast with its square sails, lowest first. */
function squareMast(r: Rigged, s: Shape, p: Paint, z: number, h: number, wide: number, course = true): void {
  const foot = s.H * .75, rail = s.H * 1.15;
  r.masts.push({ z, h: foot + h });
  r.hull.push({ geo: new THREE.CylinderGeometry(.42, .7, h * .5, 7), color: SPAR, at: [0, foot + h * .25, z] },
    { geo: new THREE.CylinderGeometry(.16, .42, h * .55, 6), color: SPAR, at: [0, foot + h * .72, z] },
    boxAt(3.2, .4, 2.4, '#4d3521', 0, foot + h * .47, z), boxAt(1.8, .3, 1.4, '#4d3521', 0, foot + h * .76, z));
  const out: Part[][] = [], room = foot + h - rail;
  let y = rail + 1.4;
  for (const [f, foot2, head, on] of [[.31, 1, .96, course], [.35, .92, .66, true], [.2, .62, .46, true]] as const) {
    const tall = room * f, w = s.B * wide;
    if (on) out.push([{ geo: square(w * foot2, w * head, tall), color: p.sail, at: [0, y + tall / 2 - rail, .7] }, yard(w * head * 1.08, y + tall - rail)]);
    y += tall + .7;
  }
  r.sails.push(sailSet(z, rail, 'square', out));
}
/** Shrouds each side, and stays running forward from mast to mast. */
function rigLines(r: Rigged, s: Shape, bow: P3): void {
  r.masts.forEach((m, i) => {
    for (const side of [-1, 1]) for (let k = 0; k < 4; k++) {
      const z = m.z - 1.5 - k * 1.7, x = side * s.half(z / (s.L / 2), s.H * .8);
      r.lines.push([x, s.H * .98, z], [side * .4, m.h * (k % 2 ? .52 : .8), m.z]);
    }
    const ahead = r.masts[i + 1];
    r.lines.push([0, m.h * .97, m.z], ahead ? [0, ahead.h * .72, ahead.z] : bow, [0, m.h * .55, m.z], ahead ? [0, s.H * 1.1, ahead.z] : bow);
  });
}
function rigShip(r: Rigged, s: Shape, p: Paint, rig: Rig): void {
  const { L, B, H } = s, bow: P3 = [0, H * 1.5, L * .5 + L * .27], tall = L * (rig === 'brig' ? 1.04 : .98);
  const sprit = () => r.hull.push({ geo: new THREE.CylinderGeometry(.18, .5, L * .33, 6).rotateX(1.22), color: SPAR, at: [0, H * 1.2, L * .5 + L * .12] });
  const jibs = (mast: Mast, n = 2) => {
    const sets = Array.from({ length: n }, (_, i): Part[] => {
      const k = i / Math.max(1, n), tip = bow[2] - (bow[2] - mast.z) * k * .42, y = bow[1] - H * .25 * k;
      return [{ geo: foreAndAft([[tip - mast.z, y - H], [L * .06 + (tip - mast.z) * .16, H * .35], [1.2, mast.h * (.74 - k * .2) - H], [1.2, mast.h * (.74 - k * .2) - H]], 1.6), color: p.sail }];
    });
    r.sails.push(sailSet(mast.z, H, 'fore', sets));
  };
  const spanker = (z: number, h: number, long: number) => {
    const y = H * .55;
    r.sails.push(sailSet(z - .6, H, 'fore', [[
      { geo: foreAndAft([[0, y], [-long, y + 1], [-long * .8, y + h], [0, y + h * .72]], 1.8), color: p.sail },
      { geo: new THREE.CylinderGeometry(.18, .24, long, 5).rotateX(Math.PI / 2), color: SPAR, at: [0, y - .3, -long / 2] },
    ]]));
  };
  if (rig === 'ship') {
    sprit();
    squareMast(r, s, p, -L * .31, tall * .74, 1.5, false);
    squareMast(r, s, p, -L * .02, tall, 2.05);
    squareMast(r, s, p, L * .28, tall * .9, 1.9);
    spanker(-L * .31, tall * .3, L * .24);
    jibs(r.masts[2]);
  } else if (rig === 'brig') {
    sprit();
    squareMast(r, s, p, -L * .16, tall, 2.1, false);
    squareMast(r, s, p, L * .24, tall * .92, 2.1);
    spanker(-L * .16, tall * .42, L * .42);
    jibs(r.masts[1]);
  } else if (rig === 'schooner' || rig === 'cutter') {
    sprit();
    const masts: [number, number, number][] = rig === 'cutter' ? [[L * .1, L * 1.38, L * .66]] : [[-L * .14, L * 1.12, L * .42], [L * .2, L * 1.02, L * .3]];
    for (const [z, h, long] of masts) {
      r.masts.push({ z, h: H * .75 + h });
      r.hull.push({ geo: new THREE.CylinderGeometry(.16, .5, h, 7), color: SPAR, at: [0, H * .75 + h / 2, z] });
      spanker(z, h * .62, long);
    }
    const fore = r.masts[r.masts.length - 1], w = B * 1.8, y = fore.h * .74 - H;
    r.sails.push(sailSet(fore.z, H, 'square', [[{ geo: square(w, w * .72, fore.h * .2), color: p.sail, at: [0, y + fore.h * .1, .7] }, yard(w * 1.05, y), yard(w * .78, y + fore.h * .2)]]));
    jibs(fore, rig === 'cutter' ? 3 : 2);
  } else {
    // Lateen sails on long slanting yards.
    const masts: [number, number][] = rig === 'xebec' ? [[-L * .33, .62], [-L * .02, .92], [L * .3, .84]] : rig === 'galley' ? [[-L * .1, .85], [L * .24, .8]] : [[L * .08, 1.05]];
    for (const [z, k] of masts) {
      const h = L * k * .78, low: [number, number] = [L * .24 * k + 1, H * .3], high: [number, number] = [-L * .3 * k, h * 1.12];
      r.masts.push({ z, h: H * .75 + h });
      r.hull.push({ geo: new THREE.CylinderGeometry(.22, .5, h, 7), color: SPAR, at: [0, H * .75 + h / 2, z] });
      const long = Math.hypot(high[0] - low[0], high[1] - low[1]);
      r.sails.push(sailSet(z, H, 'fore', [[
        { geo: foreAndAft([low, [-L * .3 * k, H * .35], high, high], 1.8), color: p.sail },
        { geo: new THREE.CylinderGeometry(.12, .22, long, 5).rotateX(Math.atan2(high[0] - low[0], high[1] - low[1])), color: SPAR, at: [0, (low[1] + high[1]) / 2, (low[0] + high[0]) / 2] },
      ]]));
    }
  }
  rigLines(r, s, rig === 'xebec' || rig === 'galley' || rig === 'gunboat' ? [0, H * 1.1, L * .52] : bow);
}
function oarBank(s: Shape, pairs: number): THREE.BufferGeometry {
  const parts: Part[] = [];
  for (let i = 0; i < pairs; i++) for (const side of [-1, 1]) {
    const z = -s.L * .32 + s.L * .56 * i / (pairs - 1), long = s.B * 1.15;
    parts.push({ geo: new THREE.BoxGeometry(long, .16, .3).rotateZ(-side * .3), color: '#c9a064', at: [side * (s.B / 2 + long * .42), s.H * .5, z] });
  }
  return merge(parts);
}

const BEAM: Record<Rig, number> = { ship: .272, brig: .3, schooner: .28, cutter: .37, xebec: .25, galley: .24, gunboat: .32 };
const models = new Map<string, Model>();
export function modelOf(c: ShipType): Model {
  const known = models.get(c.id);
  if (known) return known;
  const p = PAINT[c.colours], L = c.len * .84, B = L * BEAM[c.rig] * (c.decks > 1 ? 1.04 : 1), small = c.rig !== 'ship';
  const H = c.decks > 1 ? 5.4 + c.decks * 2.5 : small ? (c.decks ? 3.2 + L * .05 : 2.6) : 4.2 + L * .075;
  const s = shapeOf(L, B, H, c.rig === 'xebec' || c.rig === 'galley' ? .9 : c.decks > 1 ? 0 : .4);
  const r: Rigged = { hull: hullParts(s, p, c.decks, c.rig === 'ship'), lines: [], sails: [], masts: [] };
  rigShip(r, s, p, c.rig);
  // Boats and hatches amidships; a heavy gun in the bow of oared craft.
  if (c.rig === 'ship') r.hull.push(boxAt(B * .22, 1, L * .13, '#7a5532', -B * .16, H * 1.02, L * .12), boxAt(B * .22, 1, L * .13, '#e9dfc8', B * .16, H * 1.02, L * .12), boxAt(B * .3, .4, L * .08, '#3a2a1e', 0, H * .92, -L * .13));
  if (!c.decks) r.hull.push({ geo: new THREE.CylinderGeometry(.5, .75, L * .24, 7).rotateX(Math.PI / 2), color: IRON, at: [0, H * 1.12, L * .4] });
  const lines = new THREE.BufferGeometry();
  lines.setAttribute('position', new THREE.Float32BufferAttribute(r.lines.flat(), 3));
  const main = r.masts.reduce((a, m) => (m.h > a.h ? m : a)), stern = H * (c.rig === 'ship' ? 1.5 : 1.3);
  const model: Model = {
    L, B, H, top: main.h, hull: merge(r.hull), rigging: lines, sails: r.sails,
    oars: c.oars ? oarBank(s, c.rig === 'galley' ? 9 : 6) : null, flag: [0, stern + 1, -L * .52], pennant: [0, main.h, main.z], sail: p.sail,
  };
  models.set(c.id, model);
  return model;
}
