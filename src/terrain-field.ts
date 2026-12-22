// terrain-field.ts - Terrain parity Lane A keystone (TERRAIN_PARITY_SPEC
// s2.1, s3.1, s3.5, s6, s7). One sampled terrain contract baked at battle
// load: rendering, movement, combat, AI and pathfinding (lanes B-F) all
// read this bake, so what the player sees is what the sim charges for.
//
// PURE: imports nothing (no core.G / three / DOM), so the bake
// and every query are node-testable and deterministic per seed. The macro
// height source is injected (heightAt) - terrain.ts passes the analytic
// profile+shaping height, tests pass synthetic ground for A/B cases.
//
// Grid: 2m cells over the playable rect (default x -260..260, z -200..200
// = 261x201 samples). groundH(x,z) in terrain.ts is a bilinear sample of
// `height`; outside the rect it falls back to macro + micro-relief so the
// apron keeps its old analytic shape with no seam step > micro amplitude.
//
// Stretch ruled out by Ian (Dec 22): no fire/garrison/ice/demolition/
// seasonal/vault/tracks in this lane. Weather input only seeds wetness /
// snow surface; gameplay weather is a later lane.

// No imports: node --test loads this file directly and extensionless
// relative imports do not resolve there (heightmap.ts is import-free for
// the same reason). distToSegment is duplicated from heightmap.ts - keep
// the two in sync.
function dist2ToSegment(px: number, pz: number, x1: number, z1: number, x2: number, z2: number): number {
  const dx = x2 - x1, dz = z2 - z1, L2 = dx * dx + dz * dz || 1;
  const t = Math.min(1, Math.max(0, ((px - x1) * dx + (pz - z1) * dz) / L2));
  const ex = px - (x1 + dx * t), ez = pz - (z1 + dz * t);
  return ex * ex + ez * ez;
}

// ---------------------------------------------------------------- types

/** Surface classes (spec s2.1 enum). Stored as Uint8 codes in the grid. */
export const Surface = {
  Grass: 0, DryGrass: 1, Plough: 2, Mud: 3, Marsh: 4, Sand: 5,
  Scree: 6, Rock: 7, Snow: 8, Road: 9, Track: 10, Ford: 11,
  BridgeDeck: 12, ShallowWater: 13, DeepWater: 14,
} as const;
export type SurfaceId = typeof Surface[keyof typeof Surface];
export const SURFACE_NAMES: readonly string[] = [
  'grass', 'dryGrass', 'plough', 'mud', 'marsh', 'sand', 'scree', 'rock',
  'snow', 'road', 'track', 'ford', 'bridgeDeck', 'shallowWater', 'deepWater',
];

export type MoveClass = 'foot' | 'mounted' | 'artillery' | 'wheeled';
export const MOVE_CLASSES: readonly MoveClass[] =
  ['foot', 'mounted', 'artillery', 'wheeled'];

/** moveCost sentinel for cells a class cannot enter (deep water, walls). */
export const IMPASSABLE = Infinity;

export interface BakeZone { x: number; z: number; r: number; kind: string }
/** depth (m) / ford are Lane D extensions; absent = today's behaviour
 *  (every river crossable shallow water, ford only where a road crosses). */
export interface BakeRiverSeg {
  x1: number; z1: number; x2: number; z2: number; width: number;
  depth?: number; ford?: boolean;
}
/** cls is a Lane D extension; absent = 'road' (today's x1.18). */
export interface BakeRoadSeg {
  x1: number; z1: number; x2: number; z2: number;
  cls?: 'track' | 'road' | 'paved'; width?: number;
}
export interface BakeFeature {
  kind: string; x: number; z: number; w: number; d: number; rot?: number;
}

export interface TerrainBakeInput {
  /** Scenario id; seeds micro-relief (same battle = same ground). */
  id?: string;
  /** Explicit micro-relief seed; overrides the id hash. */
  seed?: number;
  /** Macro (authored) height: profile + shaping + carves, NO micro. */
  heightAt: (x: number, z: number) => number;
  zones?: BakeZone[];
  river?: BakeRiverSeg[];
  road?: BakeRoadSeg[];
  features?: BakeFeature[];
  /** Scenario weather string; only wetness/snow seeding in this lane. */
  weather?: string;
  bounds?: { minX: number; maxX: number; minZ: number; maxZ: number };
  /** Grid spacing in metres (default 2). */
  cell?: number;
  /** Micro-relief amplitude scale; 0 disables (pure macro bake). */
  microScale?: number;
}

export interface TerrainSample {
  height: number;
  /** Gradient magnitude, rise/run (0.15 = 15% grade). */
  slope: number;
  /** Heading of steepest descent, rad, 0 = north(-z), clockwise. */
  aspect: number;
  surface: SurfaceId;
  surfaceName: string;
  /** 0 dry .. 1 saturated. */
  wetness: number;
  /** 0 open .. ~0.85 deep wood interior (edge ramps over ~8m). */
  canopy: number;
  /** Effective obstruction height above ground (hedge/fence/wall...), m. */
  coverHeight: number;
  /** 0 exposed .. 1 fully hidden ground (canopy/reeds). */
  conceal: number;
  /** Cost multiplier per class; 1 = open flat grass, IMPASSABLE = wall. */
  moveCost: Record<MoveClass, number>;
}

export interface LosOptions {
  /** Canopy at/above this density blocks eye-level sight (default .5). */
  canopyBlock?: number;
  /** Metres at each end exempt from canopy block (wood-edge rule, def 6). */
  canopyEndExempt?: number;
  /** Ray-march step in metres (default = cell). */
  step?: number;
}
export interface LosBlocker {
  x: number; z: number; dist: number;
  kind: 'height' | 'cover' | 'canopy';
  obstruction: number; sightline: number;
}

export interface ExposureOptions extends LosOptions {
  eyeH?: number;    // shooter eye above ground (default 1.7)
  targetH?: number; // target top above ground (default 1.7)
  /** Target frontage width sampled for partial exposure (default 0). */
  frontage?: number;
  /** Target facing, rad 0=north; frontage runs perpendicular (default:
   *  perpendicular to the shot line). */
  facing?: number;
}
export interface ExposureDetail {
  /** 0..1 fraction of target effectively exposed to flat fire. */
  exposure: number;
  /** Fraction of sampled rank points with a clear height/cover line. */
  clearFrac: number;
  /** Integral of canopy along the shot line, capped (0..1 at 30m). */
  canopyDepth: number;
  /** Cover from canopy depth: .15 + .45*depth when depth > 0 (spec 3.2). */
  canopyCover: number;
  /** Cover from the target's own surface (marsh .10, mud .05). */
  surfaceCover: number;
}

// ------------------------------------------------------- micro-relief
// Two octaves of seeded value noise (spec s2.3): +-0.25m at 18m,
// +-0.08m at 6m. Worst-case micro-only gradient ~8% (< 12% cap), so it
// can make dead ground and hull-down crests but never a charge wall, and
// |micro| <= 0.33m can never invert a historical transect (macro gaps
// are metres). Suppressed on roads/river/bridge/works in the bake.
export const MICRO_MAX = 0.33;

function hash2(ix: number, iz: number, seed: number): number {
  let h = (seed ^ Math.imul(ix, 0x27d4eb2d) ^ Math.imul(iz, 0x165667b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  return ((h >>> 0) / 4294967296) * 2 - 1; // [-1, 1)
}
function valueNoise(x: number, z: number, wavelength: number, seed: number): number {
  const gx = x / wavelength, gz = z / wavelength;
  const ix = Math.floor(gx), iz = Math.floor(gz);
  const fx = gx - ix, fz = gz - iz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}
/** Deterministic seeded micro-relief height (m), |v| <= MICRO_MAX. */
export function microRelief(x: number, z: number, seed: number): number {
  return 0.25 * valueNoise(x, z, 18, seed)
       + 0.08 * valueNoise(x, z, 6, seed ^ 0x9e3779b9);
}
export function seedFromId(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// ------------------------------------------------------------- the bake

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const clamp01 = (v: number) => clamp(v, 0, 1);

/** coverHeight (m) by feature kind; mirrors combat.ts physics heights. */
const FEATURE_COVER_H: Record<string, number> = {
  wall: 5.2, building: 6, tower: 11, gate: 6, tent: 4, fence: 1.4,
  stakes: 1.2, trench: 1.8, redoubt: 3, supply: 2.4, rockpile: 1.5,
  bridge: 0.6, campfire: 0.4,
};
/** Features no class may enter (gate stays passable: it is the way in). */
const BLOCKING_FEATURES = new Set(['wall', 'building', 'tower', 'tent', 'supply']);

/** Base move cost by surface, [foot, mounted, artillery, wheeled].
 *  Inverses of today's speed factors / spec s3.3-s3.4 ratios. */
const SURFACE_COST: Record<number, [number, number, number, number]> = {
  [Surface.Grass]: [1, 1, 1, 1],
  [Surface.DryGrass]: [1, 1, 1.05, 1.05],
  [Surface.Plough]: [1.11, 1.18, 1.3, 1.4],
  [Surface.Mud]: [1.82, 2.86, 3.2, 3.6],       // today x.55 / x.35
  [Surface.Marsh]: [1.67, 2.5, 4, 4.5],        // spec x.6 / x.4 / x.25
  [Surface.Sand]: [1.25, 1.35, 1.6, 1.8],
  [Surface.Scree]: [1.5, 1.8, 2.4, 2.8],       // rough zone today x.66
  [Surface.Rock]: [2.2, 3, 4, 5],
  [Surface.Snow]: [1.11, 1.18, 1.3, 1.4],
  [Surface.Road]: [0.85, 0.85, 0.85, 0.8],     // today x1.18
  [Surface.Track]: [0.91, 0.91, 0.95, 0.95],   // spec x1.1
  [Surface.Ford]: [2.22, 2, 3.33, 3.6],        // spec x.45/.5/.3
  [Surface.BridgeDeck]: [1, 1, 1, 1],
  [Surface.ShallowWater]: [2.5, 2.5, 3.33, 3.6], // today river x.4
  [Surface.DeepWater]: [IMPASSABLE, IMPASSABLE, IMPASSABLE, IMPASSABLE],
};
const SURFACE_WET: Record<number, number> = {
  [Surface.Mud]: 0.7, [Surface.Marsh]: 0.85, [Surface.Ford]: 0.9,
  [Surface.ShallowWater]: 1, [Surface.DeepWater]: 1, [Surface.Sand]: 0.35,
};

export class TerrainField {
  readonly id: string;
  readonly seed: number;
  readonly cell: number;
  readonly minX: number; readonly maxX: number;
  readonly minZ: number; readonly maxZ: number;
  readonly nx: number; readonly nz: number;
  /** Wall-clock bake time (ms), measured in bakeTerrainField. */
  readonly bakeMs: number;
  // Grids, row-major [iz * nx + ix], sample points on the cell lattice.
  readonly height: Float32Array;
  readonly slope: Float32Array;
  readonly aspect: Float32Array;
  readonly surface: Uint8Array;
  readonly wetness: Float32Array;
  readonly canopy: Float32Array;
  readonly coverHeight: Float32Array;
  readonly conceal: Float32Array;
  readonly moveCost: Record<MoveClass, Float32Array>;
  private readonly macro: (x: number, z: number) => number;
  private readonly microScale: number;

  constructor(input: TerrainBakeInput, bakeMs: number, grids: {
    height: Float32Array; slope: Float32Array; aspect: Float32Array;
    surface: Uint8Array; wetness: Float32Array; canopy: Float32Array;
    coverHeight: Float32Array; conceal: Float32Array;
    moveCost: Record<MoveClass, Float32Array>;
  }) {
    this.id = input.id ?? 'custom';
    this.seed = input.seed ?? seedFromId(this.id);
    this.cell = input.cell ?? 2;
    const b = input.bounds ?? { minX: -260, maxX: 260, minZ: -200, maxZ: 200 };
    this.minX = b.minX; this.maxX = b.maxX; this.minZ = b.minZ; this.maxZ = b.maxZ;
    this.nx = Math.round((b.maxX - b.minX) / this.cell) + 1;
    this.nz = Math.round((b.maxZ - b.minZ) / this.cell) + 1;
    this.bakeMs = bakeMs;
    this.height = grids.height; this.slope = grids.slope;
    this.aspect = grids.aspect; this.surface = grids.surface;
    this.wetness = grids.wetness; this.canopy = grids.canopy;
    this.coverHeight = grids.coverHeight; this.conceal = grids.conceal;
    this.moveCost = grids.moveCost;
    this.macro = input.heightAt;
    this.microScale = input.microScale ?? 1;
  }

  /** Grid index of the nearest sample point (clamped to the rect). */
  indexAt(x: number, z: number): number {
    const ix = clamp(Math.round((x - this.minX) / this.cell), 0, this.nx - 1);
    const iz = clamp(Math.round((z - this.minZ) / this.cell), 0, this.nz - 1);
    return iz * this.nx + ix;
  }
  private bilinear(grid: Float32Array, x: number, z: number): number {
    const gx = clamp((x - this.minX) / this.cell, 0, this.nx - 1);
    const gz = clamp((z - this.minZ) / this.cell, 0, this.nz - 1);
    const ix = Math.min(Math.floor(gx), this.nx - 2);
    const iz = Math.min(Math.floor(gz), this.nz - 2);
    const fx = gx - ix, fz = gz - iz, i = iz * this.nx + ix;
    const a = grid[i], b = grid[i + 1], c = grid[i + this.nx], d = grid[i + this.nx + 1];
    return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
  }
  inBounds(x: number, z: number): boolean {
    return x >= this.minX && x <= this.maxX && z >= this.minZ && z <= this.maxZ;
  }

  /** Ground height: bilinear bake inside the rect; macro+micro outside. */
  heightAt(x: number, z: number): number {
    if (this.inBounds(x, z)) return this.bilinear(this.height, x, z);
    return this.macro(x, z) + this.microScale * microRelief(x, z, this.seed);
  }
  slopeAt(x: number, z: number): number {
    if (this.inBounds(x, z)) return this.bilinear(this.slope, x, z);
    const g = this.gradientAt(x, z);
    return Math.hypot(g.gx, g.gz);
  }
  aspectAt(x: number, z: number): number {
    if (this.inBounds(x, z)) return this.bilinear(this.aspect, x, z);
    const g = this.gradientAt(x, z);
    return Math.atan2(-g.gx, g.gz);
  }
  /** Height gradient (dh/dx, dh/dz), central difference on the bake. */
  gradientAt(x: number, z: number): { gx: number; gz: number } {
    const e = this.cell;
    return {
      gx: (this.heightAt(x + e, z) - this.heightAt(x - e, z)) / (2 * e),
      gz: (this.heightAt(x, z + e) - this.heightAt(x, z - e)) / (2 * e),
    };
  }
  /** Signed grade along a heading (0=north, clockwise): + uphill. */
  slopeAlong(x: number, z: number, heading: number): number {
    const { gx, gz } = this.gradientAt(x, z);
    return gx * Math.sin(heading) - gz * Math.cos(heading);
  }
  surfaceAt(x: number, z: number): SurfaceId {
    return this.surface[this.indexAt(x, z)] as SurfaceId;
  }
  canopyAt(x: number, z: number): number { return this.bilinear(this.canopy, x, z); }
  coverHeightAt(x: number, z: number): number { return this.bilinear(this.coverHeight, x, z); }
  concealAt(x: number, z: number): number { return this.bilinear(this.conceal, x, z); }
  wetnessAt(x: number, z: number): number { return this.bilinear(this.wetness, x, z); }
  moveCostAt(x: number, z: number, cls: MoveClass): number {
    return this.moveCost[cls][this.indexAt(x, z)];
  }

  /** Full sample at a point (spec s2.1 terrainAt). */
  terrainAt(x: number, z: number): TerrainSample {
    const surface = this.surfaceAt(x, z);
    return {
      height: this.heightAt(x, z),
      slope: this.slopeAt(x, z),
      aspect: this.aspectAt(x, z),
      surface, surfaceName: SURFACE_NAMES[surface],
      wetness: this.wetnessAt(x, z),
      canopy: this.canopyAt(x, z),
      coverHeight: this.coverHeightAt(x, z),
      conceal: this.concealAt(x, z),
      moveCost: {
        foot: this.moveCostAt(x, z, 'foot'),
        mounted: this.moveCostAt(x, z, 'mounted'),
        artillery: this.moveCostAt(x, z, 'artillery'),
        wheeled: this.moveCostAt(x, z, 'wheeled'),
      },
    };
  }

  /** First obstruction on the sightline a->b, or null if clear.
   *  Ray-marches height + coverHeight; canopy blocks eye-level sight
   *  where dense, exempt near both ends so a wood-edge unit sees out
   *  and can be seen at the edge (spec s3.2 edge rule). */
  losBlocker(ax: number, az: number, bx: number, bz: number,
             eyeH = 1.7, targetH = 1.7, opts: LosOptions = {}): LosBlocker | null {
    const dist = Math.hypot(bx - ax, bz - az);
    if (dist < 1e-6) return null;
    const ya = this.heightAt(ax, az) + eyeH;
    const yb = this.heightAt(bx, bz) + targetH;
    const step = opts.step ?? this.cell;
    const canopyBlock = opts.canopyBlock ?? 0.5;
    const exempt = opts.canopyEndExempt ?? 6;
    for (let d = step; d < dist; d += step) {
      const t = d / dist;
      const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      const sight = ya + (yb - ya) * t;
      const ground = this.heightAt(x, z);
      const cover = this.coverHeightAt(x, z);
      if (ground > sight) {
        return { x, z, dist: d, kind: 'height', obstruction: ground, sightline: sight };
      }
      if (ground + cover > sight) {
        return { x, z, dist: d, kind: 'cover', obstruction: ground + cover, sightline: sight };
      }
      if (d > exempt && d < dist - exempt) {
        const can = this.canopyAt(x, z);
        // Canopy top ~2m + 6m*density: scrub does not block, deep wood does.
        if (can >= canopyBlock && ground + 2 + 6 * can > sight) {
          return { x, z, dist: d, kind: 'canopy', obstruction: ground + 2 + 6 * can, sightline: sight };
        }
      }
    }
    return null;
  }
  losClear(ax: number, az: number, bx: number, bz: number,
           eyeH = 1.7, targetH = 1.7, opts: LosOptions = {}): boolean {
    return this.losBlocker(ax, az, bx, bz, eyeH, targetH, opts) === null;
  }

  /** Exposure of a target to flat fire from a shooter (spec s3.5):
   *  clear fraction over the sampled rank line (frontage x 3 heights,
   *  so hull-down behind a crest is a gradient, not binary) times
   *  canopy-depth and surface cover. 1 = fully exposed on open flat. */
  exposureDetail(tx: number, tz: number, fx: number, fz: number,
                 opts: ExposureOptions = {}): ExposureDetail {
    const eyeH = opts.eyeH ?? 1.7, targetH = opts.targetH ?? 1.7;
    const frontage = opts.frontage ?? 0;
    // Rank line direction: perpendicular to facing, else to the shot.
    let rx: number, rz: number;
    if (opts.facing !== undefined) {
      rx = Math.cos(opts.facing); rz = Math.sin(opts.facing);
    } else {
      const d = Math.hypot(tx - fx, tz - fz) || 1;
      rx = -(tz - fz) / d; rz = (tx - fx) / d;
    }
    const n = frontage > 0 ? Math.max(3, Math.round(frontage / 6) + 1) : 1;
    let clear = 0, total = 0;
    for (let i = 0; i < n; i++) {
      const off = n === 1 ? 0 : (i / (n - 1) - 0.5) * frontage;
      const px = tx + rx * off, pz = tz + rz * off;
      for (const hf of [0.3, 0.65, 1]) {
        total++;
        // Height/cover only here; canopy is the attenuation term below,
        // so deep wood is not double-counted (losClear owns canopy block).
        if (this.losClear(fx, fz, px, pz, eyeH, targetH * hf,
          { ...opts, canopyBlock: Infinity })) clear++;
      }
    }
    const clearFrac = clear / total;
    // Canopy depth integral along the shot line, capped at 30m (s3.2).
    const dist = Math.hypot(tx - fx, tz - fz);
    let integral = 0;
    const step = this.cell;
    for (let d = step; d < dist; d += step) {
      const t = d / dist;
      integral += this.canopyAt(fx + (tx - fx) * t, fz + (tz - fz) * t) * step;
    }
    const canopyDepth = clamp01(integral / 30);
    const canopyCover = canopyDepth > 0 ? 0.15 + 0.45 * canopyDepth : 0;
    const surf = this.surfaceAt(tx, tz);
    const surfaceCover = surf === Surface.Marsh ? 0.10
      : surf === Surface.Mud ? 0.05 : 0;
    return {
      exposure: clamp01(clearFrac * (1 - canopyCover) * (1 - surfaceCover)),
      clearFrac, canopyDepth, canopyCover, surfaceCover,
    };
  }
  exposure(tx: number, tz: number, fx: number, fz: number,
           opts: ExposureOptions = {}): number {
    return this.exposureDetail(tx, tz, fx, fz, opts).exposure;
  }
}

// ----------------------------------------------------------------- bake

function inFeature(f: BakeFeature, x: number, z: number): number {
  // Signed edge distance inside the (rotated) rect: >0 inside, metres
  // from the nearest edge; <0 outside by that margin.
  let dx = x - f.x, dz = z - f.z;
  if (f.rot) {
    const c = Math.cos(-f.rot), s = Math.sin(-f.rot);
    const lx = dx * c - dz * s, lz = dx * s + dz * c;
    dx = lx; dz = lz;
  }
  return Math.min(f.w / 2 - Math.abs(dx), f.d / 2 - Math.abs(dz));
}

export function bakeTerrainField(input: TerrainBakeInput): TerrainField {
  const t0 = performance.now();
  const cell = input.cell ?? 2;
  const b = input.bounds ?? { minX: -260, maxX: 260, minZ: -200, maxZ: 200 };
  const nx = Math.round((b.maxX - b.minX) / cell) + 1;
  const nz = Math.round((b.maxZ - b.minZ) / cell) + 1;
  const seed = input.seed ?? seedFromId(input.id ?? 'custom');
  const microScale = input.microScale ?? 1;
  const zones = input.zones ?? [], river = input.river ?? [];
  const road = input.road ?? [], features = input.features ?? [];
  const winter = input.weather === 'winter';
  const rainWet = input.weather === 'overcast' ? 0.15 : 0;

  // Feature bounding circles for a cheap per-cell reject.
  const featR = features.map(f => Math.hypot(f.w, f.d) / 2 + 8);
  const n = nx * nz;
  const macro = new Float32Array(n);
  const surface = new Uint8Array(n);
  const canopy = new Float32Array(n);
  const coverHeight = new Float32Array(n);
  const suppress = new Float32Array(n); // 1 = no micro-relief here
  const blocking = new Uint8Array(n);
  const crossing = new Float32Array(n); // fence/stakes/trench cost factor

  for (let iz = 0; iz < nz; iz++) {
    const z = b.minZ + iz * cell;
    for (let ix = 0; ix < nx; ix++) {
      const x = b.minX + ix * cell;
      const i = iz * nx + ix;
      macro[i] = input.heightAt(x, z);
      let surf: SurfaceId = winter ? Surface.Snow : Surface.Grass;
      let can = 0, cover = 0, supp = 0, block = 0, cross = 1;

      for (const zn of zones) {
        const zdx = x - zn.x, zdz = z - zn.z;
        if (zdx * zdx + zdz * zdz >= zn.r * zn.r) continue;
        const d = Math.sqrt(zdx * zdx + zdz * zdz);
        if (zn.kind === 'woods') {
          can = Math.max(can, clamp01((zn.r - d) / 8) * 0.85);
        } else if (zn.kind === 'marsh') surf = Surface.Marsh;
        else if (zn.kind === 'mud') surf = Surface.Mud;
        else if (zn.kind === 'rough') surf = Surface.Scree;
        else if (zn.kind === 'stream') surf = Surface.ShallowWater;
      }
      let roadDist2 = Infinity, roadCls: BakeRoadSeg['cls'];
      for (const r of road) {
        const d2 = dist2ToSegment(x, z, r.x1, r.z1, r.x2, r.z2);
        if (d2 < roadDist2) { roadDist2 = d2; roadCls = r.cls; }
      }
      const roadDist = Math.sqrt(roadDist2);
      for (const r of river) {
        const rw = r.width * 0.62;
        if (dist2ToSegment(x, z, r.x1, r.z1, r.x2, r.z2) >= rw * rw) continue;
        // Ford where a road crosses the water (or Lane D flags it);
        // deep only where Lane D supplies a depth over 1.1m.
        if (r.ford || roadDist < 5) surf = Surface.Ford;
        else if ((r.depth ?? 0) > 1.1) surf = Surface.DeepWater;
        else surf = Surface.ShallowWater;
        supp = 1;
      }
      if (roadDist < 4.5 && surf !== Surface.Ford
          && surf !== Surface.DeepWater && surf !== Surface.ShallowWater) {
        surf = roadCls === 'track' ? Surface.Track : Surface.Road;
        supp = 1; // road corridor is graded smooth (Lane D cut/fill later)
      }
      for (let fi = 0; fi < features.length; fi++) {
        const f = features[fi];
        const fdx = x - f.x, fdz = z - f.z, fr = featR[fi];
        if (fdx * fdx + fdz * fdz > fr * fr) continue;
        const edge = inFeature(f, x, z);
        if (f.kind === 'woods') {
          if (edge > -8) can = Math.max(can, clamp01(edge / 8) * 0.85);
          continue;
        }
        if (edge < 0) continue;
        const ch = FEATURE_COVER_H[f.kind];
        if (ch !== undefined) cover = Math.max(cover, ch);
        if (f.kind === 'bridge') { surf = Surface.BridgeDeck; supp = 1; }
        if (BLOCKING_FEATURES.has(f.kind)) block = 1;
        if (f.kind === 'fence' || f.kind === 'stakes') cross = Math.max(cross, 2);
        if (f.kind === 'trench' || f.kind === 'redoubt') { cross = Math.max(cross, 1.6); supp = 1; }
        if (f.kind === 'building' || f.kind === 'wall' || f.kind === 'tower') supp = 1;
      }
      surface[i] = surf; canopy[i] = can; coverHeight[i] = cover;
      suppress[i] = supp; blocking[i] = block; crossing[i] = cross;
    }
  }

  // Height = macro + micro, micro scaled down on steep macro ground so
  // gorge walls / redoubt faces keep their authored read. Noise lattices
  // are precomputed once (hash per lattice point, not per cell); values
  // are identical to the analytic microRelief().
  const lattice = (wavelength: number, sd: number) => {
    const ix0 = Math.floor(b.minX / wavelength), ix1 = Math.floor(b.maxX / wavelength) + 1;
    const iz0 = Math.floor(b.minZ / wavelength), iz1 = Math.floor(b.maxZ / wavelength) + 1;
    const w = ix1 - ix0 + 1, g = new Float32Array(w * (iz1 - iz0 + 1));
    for (let iz = iz0; iz <= iz1; iz++)
      for (let ix = ix0; ix <= ix1; ix++)
        g[(iz - iz0) * w + (ix - ix0)] = hash2(ix, iz, sd);
    return (x: number, z: number) => {
      const gx = x / wavelength, gz = z / wavelength;
      const ix = Math.floor(gx), iz = Math.floor(gz);
      const fx = gx - ix, fz = gz - iz;
      const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
      const i = (iz - iz0) * w + (ix - ix0);
      const a = g[i], bb = g[i + 1], c = g[i + w], d = g[i + w + 1];
      return a + (bb - a) * sx + (c - a) * sz + (a - bb - c + d) * sx * sz;
    };
  };
  const noise18 = lattice(18, seed), noise6 = lattice(6, seed ^ 0x9e3779b9);
  const height = new Float32Array(n);
  for (let iz = 0; iz < nz; iz++) {
    const z = b.minZ + iz * cell;
    for (let ix = 0; ix < nx; ix++) {
      const x = b.minX + ix * cell;
      const i = iz * nx + ix;
      const gx = (macro[iz * nx + Math.min(ix + 1, nx - 1)]
                - macro[iz * nx + Math.max(ix - 1, 0)]) / (2 * cell);
      const gz = (macro[Math.min(iz + 1, nz - 1) * nx + ix]
                - macro[Math.max(iz - 1, 0) * nx + ix]) / (2 * cell);
      const steep = clamp(1 - Math.hypot(gx, gz) * 1.2, 0.35, 1);
      height[i] = macro[i] + microScale * (1 - suppress[i]) * steep
        * (0.25 * noise18(x, z) + 0.08 * noise6(x, z));
    }
  }

  const slope = new Float32Array(n), aspect = new Float32Array(n);
  const wetness = new Float32Array(n), conceal = new Float32Array(n);
  const moveCost = {
    foot: new Float32Array(n), mounted: new Float32Array(n),
    artillery: new Float32Array(n), wheeled: new Float32Array(n),
  };
  const mcF = moveCost.foot, mcM = moveCost.mounted;
  const mcA = moveCost.artillery, mcW = moveCost.wheeled;
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      const i = iz * nx + ix;
      const gx = (height[iz * nx + Math.min(ix + 1, nx - 1)]
                - height[iz * nx + Math.max(ix - 1, 0)]) / (2 * cell);
      const gz = (height[Math.min(iz + 1, nz - 1) * nx + ix]
                - height[Math.max(iz - 1, 0) * nx + ix]) / (2 * cell);
      const sl = Math.hypot(gx, gz);
      slope[i] = sl;
      aspect[i] = Math.atan2(-gx, gz); // descent heading, 0=north
      // Steep open ground reads (and plays) as scree/rock (spec s2.3).
      if (surface[i] === Surface.Grass || surface[i] === Surface.DryGrass
          || surface[i] === Surface.Snow) {
        if (sl > 0.55) surface[i] = Surface.Rock;
        else if (sl > 0.35) surface[i] = Surface.Scree;
      }
      const surf = surface[i];
      wetness[i] = clamp01((SURFACE_WET[surf] ?? 0.12) + rainWet);
      conceal[i] = clamp01(Math.max(canopy[i] * 0.95,
        surf === Surface.Marsh ? 0.3 : 0));
      // Scalar steepness penalty; directional grade is slopeAlong's job
      // (Lane E/F add it per heading - a scalar cannot encode uphill).
      const slopeCost = 1 + 2.2 * Math.max(0, sl - 0.05);
      const can = canopy[i];
      const base = SURFACE_COST[surf];
      const k = slopeCost * crossing[i];
      if (blocking[i]) {
        mcF[i] = mcM[i] = mcA[i] = mcW[i] = IMPASSABLE;
      } else {
        mcF[i] = base[0] * k / (1 - 0.35 * can);   // foot spec s3.2
        mcM[i] = base[1] * k / (1 - 0.55 * can);   // mounted
        mcA[i] = base[2] * k * (can > 0.4 ? 1 / 0.45 : 1 / (1 - 0.5 * can));
        mcW[i] = base[3] * k * (can > 0.4 ? 1 / 0.4 : 1 / (1 - 0.5 * can));
      }
    }
  }

  return new TerrainField(input, performance.now() - t0, {
    height, slope, aspect, surface, wetness, canopy, coverHeight,
    conceal, moveCost,
  });
}
