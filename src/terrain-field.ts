// terrain-field.ts - Terrain parity Lane A keystone + Lane D water/roads
// + Lane C woods canopy/concealment bake.
// (TERRAIN_PARITY_SPEC s2.1, s3.1, s3.3, s3.4, s3.5, s6, s7). Lane D:
// river meander/width/depth per vertex, ford/wade/deep classes, banks,
// water level following terrain, marsh polygon wetness gradient, road
// classes track/road/paved/causeway with corridor benching, bridge
// capacity cost. One sampled terrain contract baked at battle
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

// Imports only the pure earthworks model (with .ts extension so node
// --test resolves it): parapet/ditch/banquette bands stamp cover,
// crossing and per-class parapet impassability from the same geometry
// the art builder draws (earthworks.ts).

import { alignEarthworkGuns, bandAtFeature, coveredApproach, type EWSpawnLike } from './earthworks.ts';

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

/** Woods authoring (Lane C, spec s3.2): species/density/undergrowth.
 *  Structural twin of data/types WoodsSpec - this file stays import-free
 *  for node --test, so the species numbers are duplicated in
 *  WOODS_BAKE_TABLE below; tests/woods.test.mjs pins them in sync. */
export interface BakeWoodsSpec {
  species?: string; density?: number; undergrowth?: number;
}
export interface BakeZone {
  x: number; z: number; r: number; kind: string;
  /** Lane C woods species/density (kind 'woods' only). */
  woods?: BakeWoodsSpec;
  /** Lane D marsh/mud polygon (bake only; x/z/r stay the legacy zone
   *  circle for zoneAt consumers). Wetness fades across `falloff`. */
  points?: [number, number][];
  /** Peak wetness 0..1 at the polygon/circle core (default marsh .9,
   *  mud .75). */
  wetness?: number;
  /** Soft-edge width in metres for the wetness gradient (default 10). */
  falloff?: number;
}
/** Lane D river segment: a meander polyline is a chain of these, with
 *  width/depth varying per vertex (width/depth at (x1,z1), width2/depth2
 *  at (x2,z2), interpolated along the segment). Depth classes (s3.3):
 *  ford <= 0.6m, wade 0.6-1.1m, deep > 1.1m (impassable except bridge/
 *  ford). `ford: true` marks an authored crossing span (gravel sill,
 *  gentle banks) even where the reach either side is deep. Absent depth
 *  = legacy behaviour (shallow water, ford where a road crosses, macro
 *  bed trusted - no bake carve). Authored depth drives the bake carve:
 *  bed = waterLevel - depth, waterLevel from the lower bank. */
export interface BakeRiverSeg {
  x1: number; z1: number; x2: number; z2: number; width: number;
  width2?: number; depth?: number; depth2?: number;
  ford?: boolean;
  /** Downstream current m/s (s3.3: 0.2-0.8 in wade/deep). */
  current?: number;
  name?: string;
}
export type RoadClass = 'track' | 'road' | 'paved' | 'causeway';
/** Lane D road segment. cls absent = 'road'. width = corridor full
 *  width in metres (default by class); the surface radius is width/2.
 *  'causeway' is a road carried over marsh/mud: corridor surface wins
 *  and the bake raises it above the wet floor. */
export interface BakeRoadSeg {
  x1: number; z1: number; x2: number; z2: number;
  cls?: RoadClass; width?: number;
}
export interface BakeFeature {
  kind: string; x: number; z: number; w: number; d: number; rot?: number;
  /** Lane C woods species/density (kind 'woods' only). */
  woods?: BakeWoodsSpec;
  /** Bridge only: men abreast the deck carries (capacity bottleneck
   *  cost); absent = wide legacy deck, no bottleneck. */
  capacity?: number;
  /** Bridge only: deck height above water level (m, default 1.6).
   *  Absent on a ford feature: no deck is raised. */
  deckH?: number;
  /** Bridge-kind feature that is really a ford (Bannockburn): bake
   *  surface is Ford, no deck raise, scene renders a low sill. */
  ford?: boolean;
  /** Feature hit points where authored (bridge HP data, s3.3). */
  hp?: number;
}

/** Depth class of a river reach (spec s3.3). */
export type WaterClass = 'ford' | 'wade' | 'deep';
export function waterClass(depth: number): WaterClass {
  return depth <= 0.6 ? 'ford' : depth <= 1.1 ? 'wade' : 'deep';
}
/** Road class table (spec s3.4): speed factor, fatigue factor, default
 *  corridor width. Movement/fatigue consumers read this via the bake
 *  moveCost today; the table is the contract for Lane E/F wiring. */
export const ROAD_CLASS: Record<RoadClass,
  { speed: number; fatigue: number; width: number }> = {
  track:    { speed: 1.1, fatigue: 0.8,  width: 6 },
  road:     { speed: 1.2, fatigue: 0.7,  width: 8 },
  paved:    { speed: 1.3, fatigue: 0.65, width: 9 },
  causeway: { speed: 1.2, fatigue: 0.7,  width: 8 },
};
/** Crossing speed factors by water class (spec s3.3): ford/wade foot
 *  x0.45 mounted x0.5 artillery x0.3 at a ford; artillery/wheeled
 *  cannot cross wade or deep without a bridge; deep is a wall. */
export const WATER_SPEED: Record<WaterClass, Record<MoveClass, number>> = {
  ford: { foot: 0.45, mounted: 0.5, artillery: 0.3, wheeled: 0.28 },
  wade: { foot: 0.45, mounted: 0.5, artillery: 0, wheeled: 0 },
  deep: { foot: 0, mounted: 0, artillery: 0, wheeled: 0 },
};
/** Bridge bottleneck cost factor from capacity (men abreast). A wide
 *  deck (>=10) is free; a 4-abreast timber bridge costs x1.32 - still
 *  far cheaper than a ford (x2.22 foot), which is the A/B point. */
export function bridgeCostFactor(capacity?: number): number {
  if (capacity === undefined || capacity >= 10) return 1;
  if (capacity >= 8) return 1.08;
  if (capacity >= 6) return 1.18;
  if (capacity >= 4) return 1.32;
  return 1.5;
}

/** Hedge (spec s3.4): linear feature authored as a thin rect
 *  (kind 'hedge', ~5m bank so the 4m path grid cannot step over it).
 *  coverHeight 1.8m (spec band 1.2-1.8) blocks eye-level flat-fire
 *  LOS; directional cover 0.4 and concealment 0.5 behind it are
 *  charged by combat/exposureRead and the conceal stamp below;
 *  crossing speed x0.45 foot (spec) + disorder (movement), cavalry
 *  x0.3 and no charge through an intact hedge (combat), guns/wagons
 *  x0.2 - spec is silent past foot/cavalry-charge, these are the
 *  smallest consistent extensions (gap/gate is the intended route,
 *  moveCost makes the pather prefer it). Indestructible: spec calls
 *  the fence destructible, not the hedge. */
export const HEDGE = {
  coverH: 1.8, cover: 0.4, conceal: 0.5,
  speed: { foot: 0.45, mounted: 0.3, artillery: 0.2, wheeled: 0.2 },
  // Path-cost charge on top of the speed inverse: crossing disorder
  // must be re-dressed (~4s at the marching reform rate, ~6 cost-
  // metres over a 5m bank = x1.6 on the foot crossing cost). Without
  // it a thin hedge is always cheaper than any detour to a gap and
  // the pather never prefers the gate the spec intends.
  costFactor: 1.6,
} as const;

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
  /** Artillery spawns: embrasure alignment for earthwork bands. */
  gunSpawns?: EWSpawnLike[];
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
  /** Lane D: water depth at the point in metres (0 = dry). On a bridge
   *  deck this is the depth below the deck, surface stays BridgeDeck. */
  waterDepth: number;
  /** Lane D: water surface height (m), following the banks along the
   *  reach; null where dry. Scene ribbon + Lane F read this. */
  waterLevel: number | null;
  /** Lane D: downstream current m/s (0 = dry/still). */
  current: number;
  /** Lane D: flow heading rad (0=north, clockwise); null where dry. */
  flowHeading: number | null;
  /** Lane D: road class under the point, null off-road. */
  roadClass: RoadClass | null;
  /** 1 inside an authored hedge bank (spec s3.4), else 0. */
  hedge: number;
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
  stakes: 1.2, hedge: HEDGE.coverH, supply: 2.4, rockpile: 1.5, // trench/redoubt: band stamps below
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
  [Surface.BridgeDeck]: [1, 1, 1, 1],          // x bridgeCostFactor(capacity)
  // Wade (0.6-1.1m): foot/mounted as ford, guns/wagons cannot cross
  // without a bridge (spec s3.3). Legacy depth-less rivers bake as
  // wade away from road crossings - authored fords are the gun route.
  [Surface.ShallowWater]: [2.22, 2, IMPASSABLE, IMPASSABLE],
  [Surface.DeepWater]: [IMPASSABLE, IMPASSABLE, IMPASSABLE, IMPASSABLE],
};
/** Road move cost by class [foot, mounted, artillery, wheeled]:
 *  inverses of ROAD_CLASS speeds, wagons gain most on paved. */
const ROAD_COST: Record<RoadClass, [number, number, number, number]> = {
  track: [0.91, 0.91, 0.95, 0.95],
  road: [0.83, 0.83, 0.85, 0.8],
  paved: [0.77, 0.77, 0.8, 0.74],
  causeway: [0.83, 0.83, 0.88, 0.85],
};
const ROAD_CLASS_ID: Record<RoadClass, number> =
  { track: 1, road: 2, paved: 3, causeway: 4 };
const ROAD_CLASS_BY_ID: (RoadClass | null)[] =
  [null, 'track', 'road', 'paved', 'causeway'];
const SURFACE_WET: Record<number, number> = {
  [Surface.Mud]: 0.7, [Surface.Marsh]: 0.85, [Surface.Ford]: 0.9,
  [Surface.ShallowWater]: 1, [Surface.DeepWater]: 1, [Surface.Sand]: 0.35,
};
/** Flat cost/wet tables for the bake final pass (perf lane: no
 *  record lookups or per-cell array alloc; values copied verbatim). */
const SURFACE_COST_FLAT = new Float64Array(15 * 4);
for (let surf = 0; surf < 15; surf++)
  for (let c = 0; c < 4; c++)
    SURFACE_COST_FLAT[surf * 4 + c] = SURFACE_COST[surf][c];
const ROAD_COST_FLAT = new Float64Array(5 * 4);
for (const cls of ['track', 'road', 'paved', 'causeway'] as RoadClass[])
  for (let c = 0; c < 4; c++)
    ROAD_COST_FLAT[ROAD_CLASS_ID[cls] * 4 + c] = ROAD_COST[cls][c];
const SURFACE_WET_FLAT = new Float64Array(15).fill(0.12);
for (let surf = 0; surf < 15; surf++)
  if (SURFACE_WET[surf] !== undefined) SURFACE_WET_FLAT[surf] = SURFACE_WET[surf];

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
  /** Lane D grids: water depth m (0 dry), water surface height m
   *  (NaN dry), current m/s, flow heading rad (NaN dry), road class
   *  id (0 none, see ROAD_CLASS_ID). */
  readonly waterDepth: Float32Array;
  readonly waterLevel: Float32Array;
  readonly current: Float32Array;
  readonly flowHeading: Float32Array;
  readonly roadClassId: Uint8Array;
  /** Hedge bank cells (spec s3.4), 1 = inside an authored hedge. */
  readonly hedge: Uint8Array;
  private readonly macro: (x: number, z: number) => number;
  private readonly microScale: number;

  constructor(input: TerrainBakeInput, bakeMs: number, grids: {
    height: Float32Array; slope: Float32Array; aspect: Float32Array;
    surface: Uint8Array; wetness: Float32Array; canopy: Float32Array;
    coverHeight: Float32Array; conceal: Float32Array;
    moveCost: Record<MoveClass, Float32Array>;
    waterDepth: Float32Array; waterLevel: Float32Array;
    current: Float32Array; flowHeading: Float32Array;
    roadClassId: Uint8Array; hedge: Uint8Array;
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
    this.waterDepth = grids.waterDepth; this.waterLevel = grids.waterLevel;
    this.current = grids.current; this.flowHeading = grids.flowHeading;
    this.roadClassId = grids.roadClassId;
    this.hedge = grids.hedge;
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
  /** Lane D accessors. waterLevelAt is NaN where dry (bilinear over
   *  the wet cells only near a reach; sample the centreline). */
  waterDepthAt(x: number, z: number): number {
    return this.waterDepth[this.indexAt(x, z)];
  }
  waterLevelAt(x: number, z: number): number {
    return this.waterLevel[this.indexAt(x, z)];
  }
  currentAt(x: number, z: number): number {
    return this.current[this.indexAt(x, z)];
  }
  roadClassAt(x: number, z: number): RoadClass | null {
    return ROAD_CLASS_BY_ID[this.roadClassId[this.indexAt(x, z)]] ?? null;
  }
  /** 1 inside an authored hedge bank, else 0 (spec s3.4). Nearest
   *  cell, not bilinear: crossing is a step, not a gradient. */
  hedgeAt(x: number, z: number): number {
    return this.hedge[this.indexAt(x, z)];
  }
  /** True where the bake says this class cannot enter (deep water,
   *  wade for guns/wagons, blocking features). Lane E pathfinding
   *  treats these cells as walls; ford/bridge cells are the gates. */
  impassableAt(x: number, z: number, cls: MoveClass): boolean {
    return !Number.isFinite(this.moveCostAt(x, z, cls));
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
      waterDepth: this.waterDepthAt(x, z),
      waterLevel: Number.isNaN(this.waterLevelAt(x, z))
        ? null : this.waterLevelAt(x, z),
      current: this.currentAt(x, z),
      flowHeading: Number.isNaN(this.flowHeading[this.indexAt(x, z)])
        ? null : this.flowHeading[this.indexAt(x, z)],
      roadClass: this.roadClassAt(x, z),
      hedge: this.hedgeAt(x, z),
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

  /** How much wood stands between two points: metres of trees along the
   *  line, each weighted by how well that wood hides (concealAt), counting
   *  only where the line passes under the tree tops. Same both ways, and
   *  without an end exemption: a wood's edge is thin, so it adds little. */
  treeScreen(ax: number, az: number, bx: number, bz: number, eyeH = 1.7): number {
    const dist = Math.hypot(bx - ax, bz - az);
    if (dist < 1e-6) return 0;
    const ya = this.heightAt(ax, az) + eyeH, yb = this.heightAt(bx, bz) + eyeH;
    const n = Math.max(1, Math.ceil(dist / this.cell)), seg = dist / n;
    let screen = 0;
    for (let i = 0; i < n; i++) {
      const t = (i + .5) / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      const can = this.canopyAt(x, z);
      if (can <= 0.05) continue;
      // Tree tops as in losBlocker: about 2m + 6m x density.
      if (this.heightAt(x, z) + 2 + 6 * can > ya + (yb - ya) * t)
        screen += this.concealAt(x, z) * seg;
    }
    return screen;
  }

  /** Canopy-depth integral along the shot line (fx,fz)->(tx,tz),
   *  capped at 30m of canopy (spec s3.2), 0..1. The first 6m at the
   *  shooter end are exempt (wood-edge rule, as losClear): an edge
   *  unit shoots out unpenalised, a deep-wood shooter is blinded by
   *  his own trees, and a deep target is covered by the integral
   *  over the last stretch. Cover = .15 + .45*depth (woods.ts). */
  canopyDepth(tx: number, tz: number, fx: number, fz: number): number {
    const dist = Math.hypot(tx - fx, tz - fz);
    if (dist < 1e-6) return 0;
    let integral = 0;
    const step = this.cell;
    // Midpoint sampling incl. the final partial segment, so a target
    // 2m inside the edge still gets its edge cover (not step-aligned 0).
    for (let d = Math.max(step, 6); d < dist; d += step) {
      const seg = Math.min(step, dist - d);
      const t = (d + seg / 2) / dist;
      integral += this.canopyAt(fx + (tx - fx) * t, fz + (tz - fz) * t) * seg;
    }
    return clamp01(integral / 30);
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
    const canopyDepth = this.canopyDepth(tx, tz, fx, fz);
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

// ------------------------------------------------- woods species (Lane C)
// Duplicated from woods.ts SPECIES (canopyPeak / concealMul /
// undergrowth only - the bake needs nothing else). Keep in sync;
// tests/woods.test.mjs bakes every species and checks the peaks.
const WOODS_BAKE_TABLE: Record<string, [number, number, number]> = {
  pine: [0.90, 1.00, 0.30], oak: [0.85, 1.00, 0.55],
  beech: [0.80, 0.95, 0.35], coppice: [0.62, 1.40, 0.90],
  orchard: [0.38, 0.55, 0.15], poplar: [0.55, 0.70, 0.40],
};
/** Effective canopy peak + deep concealment for a woods spec.
 *  Absent spec = oak at density 1, but with the pre-Lane-C peak
 *  0.85 / conceal 0.81 preserved exactly (oak row). */
function woodsBake(spec?: BakeWoodsSpec): { peak: number; conceal: number } {
  const [peak0, concealMul, under0] =
    WOODS_BAKE_TABLE[spec?.species ?? 'oak'] ?? WOODS_BAKE_TABLE.oak;
  const density = clamp(spec?.density ?? 1, 0.3, 1.6);
  const undergrowth = clamp01(spec?.undergrowth ?? under0);
  const peak = clamp(peak0 * density, 0.05, 0.97);
  const conceal = clamp01(
    peak * 0.95 * concealMul * Math.sqrt(density) + undergrowth * 0.12);
  return { peak, conceal };
}

// ----------------------------------------------------------------- bake

const sstep = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t);
};
/** Signed distance to a polygon: >0 inside (metres from edge). */
function polygonSignedDist(points: [number, number][], x: number, z: number): number {
  let inside = false, minD = Infinity;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const xi = points[i][0], zi = points[i][1];
    const xj = points[j][0], zj = points[j][1];
    // projSegment distance inlined (perf lane: no per-edge array
    // alloc in the bake inner loop; arithmetic identical).
    const dx = xi - xj, dz = zi - zj, L2 = dx * dx + dz * dz || 1;
    const t = clamp01(((x - xj) * dx + (z - zj) * dz) / L2);
    const d = Math.hypot(x - (xj + dx * t), z - (zj + dz * t));
    if (d < minD) minD = d;
    if ((zi > z) !== (zj > z)
        && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside ? minD : -minD;
}

/** Pooled bake scratch (perf lane): buffers that never escape into
 *  the returned TerrainField are reused across bakes instead of
 *  allocating ~2MB of typed arrays per battle load (GC was ~8% of
 *  bake CPU). One set per grid size; an in-use guard keeps a
 *  reentrant bake (heightAt callback) on fresh buffers. Scratch is
 *  zeroed or fully overwritten per cell before any read, so reuse
 *  cannot change baked values (hash-verified). */
interface BakeScratch {
  macro: Float32Array; woodsConceal: Float32Array;
  suppress: Float32Array; crossing: Float32Array;
  hedgeConceal: Float32Array; blocking: Uint8Array;
  laneD: Float32Array; // 9 scratch grids (wet/road/carve/deck state)
}
const scratchPool = new Map<number, BakeScratch>();
const scratchInUse = new Set<number>();
function acquireScratch(n: number): BakeScratch {
  if (!scratchInUse.has(n)) {
    scratchInUse.add(n);
    const pooled = scratchPool.get(n);
    if (pooled) {
      pooled.laneD.fill(0);
      return pooled;
    }
  }
  return {
    macro: new Float32Array(n), woodsConceal: new Float32Array(n),
    suppress: new Float32Array(n), crossing: new Float32Array(n),
    hedgeConceal: new Float32Array(n), blocking: new Uint8Array(n),
    laneD: new Float32Array(n * 9),
  };
}
function releaseScratch(n: number, scratch: BakeScratch) {
  if (scratchInUse.delete(n)) scratchPool.set(n, scratch);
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
  if (input.gunSpawns) alignEarthworkGuns(features, input.gunSpawns);
  const winter = input.weather === 'winter';
  const rainWet = input.weather === 'overcast' ? 0.15 : 0;

  // Lane D river prep: water level stations along each segment. The
  // level follows the lower bank (sampled outside the macro carve at
  // two offsets, floodplain low point), minus freeboard by depth
  // class, then smoothed along the whole connected reach (chain of
  // segments sharing endpoints) with a grade cap, so the surface is
  // a river following terrain - never the old fixed y=-0.55 plane
  // that clipped/floated on any slope (spec s1.4/s3.3). A final cap
  // keeps the surface below the local bank (no flooded ribbon).
  const riverPrep = river.map(r => {
    const len = Math.hypot(r.x2 - r.x1, r.z2 - r.z1) || 1;
    const ux = (r.x2 - r.x1) / len, uz = (r.z2 - r.z1) / len;
    const nSt = Math.max(2, Math.ceil(len / 10) + 1);
    const levels = new Float32Array(nSt);
    const banks = new Float32Array(nSt);
    for (let s = 0; s < nSt; s++) {
      const t = s / (nSt - 1);
      const cx = r.x1 + (r.x2 - r.x1) * t, cz = r.z1 + (r.z2 - r.z1) * t;
      const w = r.width + ((r.width2 ?? r.width) - r.width) * t;
      const dep = r.depth === undefined && r.depth2 === undefined
        ? 0.8 : (r.depth ?? 0.8) + ((r.depth2 ?? r.depth ?? 0.8) - (r.depth ?? 0.8)) * t;
      let bank = Infinity;
      for (const off of [w * 1.1 + 2, w * 1.6 + 3]) {
        bank = Math.min(bank,
          input.heightAt(cx - uz * off, cz + ux * off),
          input.heightAt(cx + uz * off, cz - ux * off));
      }
      banks[s] = bank;
      const free = r.ford || dep <= 0.6 ? 0.25 : dep > 1.1 ? 0.45 : 0.35;
      levels[s] = bank - free;
    }
    const reach = Math.max(r.width, r.width2 ?? r.width) * 0.62 + 4;
    return { len, ux, uz, levels, banks, nSt,
      flowHeading: Math.atan2(ux, -uz),
      minX: Math.min(r.x1, r.x2) - reach, maxX: Math.max(r.x1, r.x2) + reach,
      minZ: Math.min(r.z1, r.z2) - reach, maxZ: Math.max(r.z1, r.z2) + reach };
  });
  {
    // Chain segments by shared endpoints, smooth levels along chain.
    const used = new Array(river.length).fill(false);
    const near = (ax: number, az: number, bx: number, bz: number) =>
      Math.hypot(ax - bx, az - bz) < 1.5;
    for (let start = 0; start < river.length; start++) {
      if (used[start]) continue;
      const chain: { ri: number; flip: boolean }[] = [{ ri: start, flip: false }];
      used[start] = true;
      for (let grew = true; grew;) {
        grew = false;
        const head = chain[0], tail = chain[chain.length - 1];
        const hr = river[head.ri], tr = river[tail.ri];
        const headPt = head.flip ? [hr.x2, hr.z2] : [hr.x1, hr.z1];
        const tailPt = tail.flip ? [tr.x1, tr.z1] : [tr.x2, tr.z2];
        for (let ri = 0; ri < river.length; ri++) {
          if (used[ri]) continue;
          const r = river[ri];
          if (near(r.x1, r.z1, tailPt[0], tailPt[1])) {
            chain.push({ ri, flip: false }); used[ri] = true; grew = true;
          } else if (near(r.x2, r.z2, tailPt[0], tailPt[1])) {
            chain.push({ ri, flip: true }); used[ri] = true; grew = true;
          } else if (near(r.x2, r.z2, headPt[0], headPt[1])) {
            chain.unshift({ ri, flip: false }); used[ri] = true; grew = true;
          } else if (near(r.x1, r.z1, headPt[0], headPt[1])) {
            chain.unshift({ ri, flip: true }); used[ri] = true; grew = true;
          }
        }
      }
      // Station sequence along the chain with cumulative distance.
      const seq: { ri: number; s: number; dist: number }[] = [];
      let dist = 0;
      for (const { ri, flip } of chain) {
        const p = riverPrep[ri];
        for (let k = 0; k < p.nSt; k++) {
          const s = flip ? p.nSt - 1 - k : k;
          if (seq.length && k === 0) continue; // shared vertex
          seq.push({ ri, s, dist: dist + p.len * k / (p.nSt - 1) });
        }
        dist += p.len;
      }
      const raw = seq.map(({ ri, s }) => riverPrep[ri].levels[s]);
      const smooth = raw.map((_, i) => {
        let sum = 0, wsum = 0;
        for (let j = 0; j < seq.length; j++) {
          const dd = Math.abs(seq[j].dist - seq[i].dist);
          if (dd > 40) continue;
          const w = 1 - dd / 45;
          sum += raw[j] * w; wsum += w;
        }
        return sum / wsum;
      });
      // Upper grade cap only: the surface may fall as fast as the
      // terrain does (mountain stream, bank cap below), but may not
      // rise faster than ~1% along the reach - that is the marsh-
      // river staircase the smoothing exists to prevent. A two-sided
      // cap would undo the bank cap wherever ground falls steeply.
      const gradeCap = (arr: number[], grade: number) => {
        for (let pass = 0; pass < 4; pass++) {
          for (let i = 1; i < arr.length; i++) {
            const maxD = (seq[i].dist - seq[i - 1].dist) * grade + 0.01;
            arr[i] = Math.min(arr[i], arr[i - 1] + maxD);
          }
          for (let i = arr.length - 2; i >= 0; i--) {
            const maxD = (seq[i + 1].dist - seq[i].dist) * grade + 0.01;
            arr[i] = Math.min(arr[i], arr[i + 1] + maxD);
          }
        }
      };
      gradeCap(smooth, 0.01);
      for (let i = 0; i < seq.length; i++)
        smooth[i] = Math.min(smooth[i], riverPrep[seq[i].ri].banks[seq[i].s] - 0.12);
      gradeCap(smooth, 0.01);
      // Freeboard bound last: never a canyon below the local bank.
      // On steep ground this re-steepens the fall, which is the
      // terrain-following behaviour a mountain stream needs; the
      // grade cap above still limits rises along the reach.
      for (let i = 0; i < seq.length; i++) {
        const bank = riverPrep[seq[i].ri].banks[seq[i].s];
        smooth[i] = clamp(smooth[i], bank - 1.25, bank - 0.12);
      }
      for (let i = 0; i < seq.length; i++)
        riverPrep[seq[i].ri].levels[seq[i].s] = smooth[i];
    }
  }
  const riverLevelAt = (ri: number, t: number): number => {
    const p = riverPrep[ri];
    const g = clamp01(t) * (p.nSt - 1), s = Math.min(Math.floor(g), p.nSt - 2);
    return p.levels[s] + (p.levels[s + 1] - p.levels[s]) * (g - s);
  };
  const roadPrep = road.map(r => {
    const cls: RoadClass = r.cls ?? 'road';
    const halfW = (r.width ?? ROAD_CLASS[cls].width) / 2;
    const reach = Math.max(halfW + 2.5, 5.5); // blend + legacy ford rule
    return { cls, halfW,
      minX: Math.min(r.x1, r.x2) - reach, maxX: Math.max(r.x1, r.x2) + reach,
      minZ: Math.min(r.z1, r.z2) - reach, maxZ: Math.max(r.z1, r.z2) + reach };
  });

  // Feature bounding circles for a cheap per-cell reject.
  const featR = features.map(f => Math.hypot(f.w, f.d) / 2 + (f.kind === 'trench' || f.kind === 'redoubt' ? 20 : 8));
  const n = nx * nz;
  const scratch = acquireScratch(n);
  const macro = scratch.macro;
  const surface = new Uint8Array(n);
  const canopy = new Float32Array(n);
  const woodsConceal = scratch.woodsConceal;
  const coverHeight = new Float32Array(n);
  const suppress = scratch.suppress; // 1 = no micro-relief here
  const blocking = scratch.blocking;
  const crossing = scratch.crossing; // fence/stakes/trench cost factor
  const hedge = new Uint8Array(n); // hedge bank cells (spec s3.4)
  const parapet = new Uint8Array(n); // earthwork parapet: 1 foot-only climb/lane, 2 solid
  const hedgeConceal = scratch.hedgeConceal; // 0.5 halo behind/inside hedge
  // Lane D returned grids share one fresh backing allocation; the
  // 9 scratch grids live in the pooled buffer (zeroed on acquire).
  const laneD = new Float32Array(n * 4);
  const laneDView = (k: number) => laneD.subarray(k * n, (k + 1) * n);
  const waterDepth = laneDView(0);
  const waterLevel = laneDView(1).fill(NaN);
  const current = laneDView(2);
  const flowHeading = laneDView(3).fill(NaN);
  const roadClassId = new Uint8Array(n);
  const scratchView = (k: number) =>
    scratch.laneD.subarray(k * n, (k + 1) * n);
  const wetFactor = scratchView(0);  // marsh/mud gradient 0..1
  const wetPeak = scratchView(1);
  const roadBlend = scratchView(2);  // corridor benching factor
  const roadTarget = scratchView(3); // centreline macro height
  const carveFactor = scratchView(4);
  const bedTarget = scratchView(5);
  const bridgeDelta = scratchView(6); // bridgeCostFactor - 1
  const deckFactor = scratchView(7); // bridge deck raise blend
  const deckTarget = scratchView(8);

  // Row-active lists: only segments/zones/features whose z-range
  // covers this row are tested per cell (bake perf, spec s5).
  const zoneReach = zones.map(zn => (zn.kind === 'marsh' || zn.kind === 'mud')
    ? zn.r * 1.3 + (zn.falloff ?? 10) : zn.r);
  // Perf lane: woods species numbers resolved once per zone/feature,
  // not per cell (woodsBake allocated an object per woods cell);
  // feature rotation trig + cover/blocking/crossing precomputed.
  // Values identical, only hoisted out of the cell loop.
  const zoneWoods = zones.map(zn =>
    zn.kind === 'woods' ? woodsBake(zn.woods) : null);
  const featWoods = features.map(f =>
    f.kind === 'woods' ? woodsBake(f.woods) : null);
  const featCos = features.map(f => f.rot ? Math.cos(-f.rot) : 1);
  const featSin = features.map(f => f.rot ? Math.sin(-f.rot) : 0);
  const featCover = features.map(f => FEATURE_COVER_H[f.kind]);
  const featBlock = features.map(f => BLOCKING_FEATURES.has(f.kind));
  const allZoneIdx = zones.map((_, zi) => zi);
  const allRoadIdx = road.map((_, ri) => ri);
  const allRiverIdx = river.map((_, ri) => ri);
  const allFeatIdx = features.map((_, fi) => fi);
  for (let iz = 0; iz < nz; iz++) {
    const z = b.minZ + iz * cell;
    const activeZones = zones.length
      ? allZoneIdx.filter(zi => Math.abs(z - zones[zi].z) <= zoneReach[zi]) : allZoneIdx;
    const activeRoad = road.length
      ? allRoadIdx.filter(ri => z >= roadPrep[ri].minZ && z <= roadPrep[ri].maxZ) : allRoadIdx;
    const activeRiver = river.length
      ? allRiverIdx.filter(ri => z >= riverPrep[ri].minZ && z <= riverPrep[ri].maxZ) : allRiverIdx;
    const activeFeat = features.length
      ? allFeatIdx.filter(fi => Math.abs(z - features[fi].z) <= featR[fi]) : allFeatIdx;
    for (let ix = 0; ix < nx; ix++) {
      const x = b.minX + ix * cell;
      const i = iz * nx + ix;
      macro[i] = input.heightAt(x, z);
      let surf: SurfaceId = winter ? Surface.Snow : Surface.Grass;
      let hedgeCell = 0, hedgeCon = 0;
      let can = 0, wcon = 0, cover = 0, supp = 0, block = 0, cross = 1;
      let wetF = 0, wetPk = 0;

      for (const zi of activeZones) {
        const zn = zones[zi];
        if (zn.kind === 'marsh' || zn.kind === 'mud') {
          // Lane D: polygon (or legacy circle) with a wetness
          // gradient - core saturated, rim merely damp, halo outside
          // the surface edge still wet underfoot (spec s3.3).
          const fall = zn.falloff ?? 10;
          const bound = zn.r * 1.3 + fall;
          if (Math.abs(x - zn.x) > bound || Math.abs(z - zn.z) > bound) continue;
          let f: number, inside: boolean;
          if (zn.points && zn.points.length >= 3) {
            const sd = polygonSignedDist(zn.points, x, z);
            if (sd < -fall) continue;
            f = sstep(-fall, fall * 0.8, sd);
            inside = sd > 0;
          } else {
            const d = Math.hypot(x - zn.x, z - zn.z);
            if (d > zn.r + fall) continue;
            f = sstep(1.12, 0.68, d / zn.r);
            inside = d < zn.r;
          }
          if (f > wetF) {
            wetF = f;
            wetPk = zn.wetness ?? (zn.kind === 'marsh' ? 0.9 : 0.75);
            if (inside) surf = zn.kind === 'marsh' ? Surface.Marsh : Surface.Mud;
          }
          continue;
        }
        const zdx = x - zn.x, zdz = z - zn.z;
        if (zdx * zdx + zdz * zdz >= zn.r * zn.r) continue;
        const d = Math.sqrt(zdx * zdx + zdz * zdz);
        if (zn.kind === 'woods') {
          // Lane C gradient: canopy (cover) ramps over 8m of depth,
          // concealment over 4m - step in and you are hidden before
          // you are protected; the edge keeps LOS out (losClear).
          // (marsh/mud zones are handled by the Lane D branch above.)
          const wb = zoneWoods[zi]!;
          const depth = zn.r - d;
          can = Math.max(can, clamp01(depth / 8) * wb.peak);
          wcon = Math.max(wcon, clamp01(depth / 4) * wb.conceal);
        } else if (zn.kind === 'rough') surf = Surface.Scree;
        else if (zn.kind === 'stream') surf = Surface.ShallowWater;
      }

      // Nearest road segment (class/width aware).
      let roadDist = Infinity, roadIdx = -1, roadCx = 0, roadCz = 0;
      for (const ri of activeRoad) {
        const bb = roadPrep[ri];
        if (x < bb.minX || x > bb.maxX || z < bb.minZ || z > bb.maxZ) continue;
        const r = road[ri];
        // projSegment inlined (no array alloc; arithmetic identical)
        const sdx = r.x2 - r.x1, sdz = r.z2 - r.z1;
        const sL2 = sdx * sdx + sdz * sdz || 1;
        const st = clamp01(((x - r.x1) * sdx + (z - r.z1) * sdz) / sL2);
        const cx = r.x1 + sdx * st, cz = r.z1 + sdz * st;
        const d = Math.hypot(x - cx, z - cz);
        if (d < roadDist) { roadDist = d; roadIdx = ri; roadCx = cx; roadCz = cz; }
      }
      const rp = roadIdx >= 0 ? roadPrep[roadIdx] : null;
      if (rp && roadDist <= rp.halfW) roadClassId[i] = ROAD_CLASS_ID[rp.cls];
      if (rp && roadDist < rp.halfW + 2.5) {
        roadBlend[i] = 0.92 * sstep(rp.halfW + 2.5, rp.halfW * 0.55, roadDist);
        roadTarget[i] = input.heightAt(roadCx, roadCz);
        if (roadDist <= rp.halfW) supp = 1;
      }

      // Best river reach: the segment the cell is deepest inside
      // (ford spans win over the deep reaches they interrupt).
      let rivIdx = -1, rivDist = Infinity, rivT = 0, rivWidth = 0;
      let rivDepth: number | undefined, rivInfluence = -Infinity;
      for (const ri of activeRiver) {
        const bb = riverPrep[ri];
        if (x < bb.minX || x > bb.maxX || z < bb.minZ || z > bb.maxZ) continue;
        const r = river[ri];
        const sdx = r.x2 - r.x1, sdz = r.z2 - r.z1;
        const sL2 = sdx * sdx + sdz * sdz || 1;
        const t = clamp01(((x - r.x1) * sdx + (z - r.z1) * sdz) / sL2);
        const d = Math.hypot(x - (r.x1 + sdx * t), z - (r.z1 + sdz * t));
        const w = r.width + ((r.width2 ?? r.width) - r.width) * t;
        const influence = w * 0.62 - d;
        if (influence > rivInfluence) {
          rivInfluence = influence; rivIdx = ri; rivDist = d; rivT = t;
          rivWidth = w;
          rivDepth = r.depth === undefined && r.depth2 === undefined
            ? undefined
            : (r.depth ?? 0.8) + ((r.depth2 ?? r.depth ?? 0.8) - (r.depth ?? 0.8)) * t;
        }
      }
      if (rivIdx >= 0) {
        const r = river[rivIdx];
        const rw = rivWidth * 0.62; // legacy inRiver radius
        const level = riverLevelAt(rivIdx, rivT);
        if (rivDist < rw) {
          const isFord = !!r.ford || (rivDepth !== undefined && rivDepth <= 0.6)
            || (rivDepth === undefined && roadDist < 5);
          const reachDepth = rivDepth ?? (isFord ? 0.45 : 0.8);
          surf = isFord ? Surface.Ford
            : reachDepth > 1.1 ? Surface.DeepWater : Surface.ShallowWater;
          // Cross profile: full depth mid-channel, shoaling to the
          // banks; a ford sill stays flatter (gravel bar).
          const u = rivDist / rw;
          const profile = isFord
            ? 1 - 0.5 * sstep(0.5, 1, u)
            : 1 - 0.75 * sstep(0.55, 1, u);
          waterDepth[i] = reachDepth * profile;
          waterLevel[i] = level;
          current[i] = r.current ?? (surf === Surface.DeepWater ? 0.5
            : surf === Surface.ShallowWater ? 0.35 : 0.2);
          flowHeading[i] = riverPrep[rivIdx].flowHeading;
          supp = 1;
          if (rivDepth !== undefined) {
            // Authored depth drives the carve: bed under the level,
            // bank blend by class (ford gentle apron, deep steep).
            bedTarget[i] = level - waterDepth[i];
            carveFactor[i] = isFord
              ? sstep(1.3, 0.45, rivDist / rivWidth)
              : surf === Surface.DeepWater
                ? sstep(0.98, 0.58, rivDist / rivWidth)
                : sstep(1.1, 0.5, rivDist / rivWidth);
          }
        } else if (rivDist < rw + 3.5
            && (surf === Surface.Grass || surf === Surface.Snow)) {
          // Wet margin / gravel bank band (reeds, spec s3.3): sand
          // surface, damp underfoot, micro suppressed so the bank
          // profile the carve made is the bank the player sees.
          surf = Surface.Sand;
          wetF = Math.max(wetF, 0.55 * sstep(rw + 3.5, rw, rivDist));
          wetPk = Math.max(wetPk, 0.6);
          supp = 1;
          if (rivDepth !== undefined) {
            const isFord = !!r.ford || rivDepth <= 0.6;
            bedTarget[i] = level - rivDepth * 0.25;
            carveFactor[i] = (isFord
              ? sstep(1.3, 0.45, rivDist / rivWidth)
              : sstep(0.98, 0.58, rivDist / rivWidth)) * 0.7;
          }
        }
      }

      // Road corridor surface wins over marsh/mud/sand (causeway,
      // spec s3.4) but never over water: a road meeting a river is a
      // ford, a bridge, or a mistake in the data - not a dry stripe.
      if (rp && roadDist <= rp.halfW
          && surf !== Surface.Ford && surf !== Surface.DeepWater
          && surf !== Surface.ShallowWater) {
        surf = rp.cls === 'track' ? Surface.Track : Surface.Road;
        supp = 1;
      }

      for (const fi of activeFeat) {
        const f = features[fi];
        const fdx = x - f.x, fdz = z - f.z, fr = featR[fi];
        if (fdx * fdx + fdz * fdz > fr * fr) continue;
        // featureLocal/inFeature inlined with precomputed trig
        // (no array alloc per feature-cell; arithmetic identical).
        let lx = fdx, lz = fdz;
        if (f.rot) {
          const c = featCos[fi], sn = featSin[fi];
          lx = fdx * c - fdz * sn;
          lz = fdx * sn + fdz * c;
        }
        const edge = Math.min(f.w / 2 - Math.abs(lx), f.d / 2 - Math.abs(lz));
        if (f.kind === 'woods') {
          if (edge > -8) {
            const wb = featWoods[fi]!;
            can = Math.max(can, clamp01(edge / 8) * wb.peak);
            wcon = Math.max(wcon, clamp01(edge / 4) * wb.conceal);
          }
          continue;
        }
        if (f.kind === 'bridge') {
          // Deck/ford rect, feathered a little past the authored
          // rect so the ramp meets the banks without a cliff cell.
          const u = Math.abs(lx) / (f.w / 2), v = Math.abs(lz) / (f.d / 2);
          if (u < 1.35 && v < 1.15) {
            supp = 1;
            if (u <= 1 && v <= 1) {
              surf = f.ford ? Surface.Ford : Surface.BridgeDeck;
              bridgeDelta[i] = bridgeCostFactor(f.capacity) - 1;
              if (f.ford && waterDepth[i] === 0) waterDepth[i] = 0.45;
            }
            if (!f.ford) {
              const wl = Number.isNaN(waterLevel[i])
                ? macro[i] - 1 : waterLevel[i];
              deckTarget[i] = Math.max(deckTarget[i], wl + (f.deckH ?? 1.6));
              deckFactor[i] = Math.max(deckFactor[i],
                sstep(1.12, 0.55, v) * (u <= 1 ? 1 : sstep(1.35, 1, u)));
            }
          }
          if (edge >= 0) {
            const ch = featCover[fi];
            if (ch !== undefined) cover = Math.max(cover, ch);
          }
          continue;
        }
        if (f.kind === 'hedge') {
          // Concealment halo: a unit tucked within 4m of the bank
          // reads concealed 0.5 (spec s3.4 "behind hedge"). The grid
          // has no facing, so the halo is symmetric - cover (the
          // directional half) is charged directionally in combat.
          if (edge >= -4) hedgeCon = Math.max(hedgeCon, HEDGE.conceal);
          if (edge < 0) continue;
          hedgeCell = 1;
          cover = Math.max(cover, HEDGE.coverH);
          supp = 1; // no micro-relief inside the bank
          continue;
        }
        if (f.kind === 'trench' || f.kind === 'redoubt') {
          // Band stamps (earthworks.ts): coverHeight only on the
          // parapet band at crest height, ditch/banquette crossing,
          // parapet impassable to mounted/guns/wagons (foot climbs
          // front/flank slow; rear parapet solid, entrance is the gap).
          // Interior stamps no cover/crossing - no invisible cover;
          // only micro-relief is suppressed (trampled work floor).
          if (edge >= 0) supp = 1;
          const band = bandAtFeature(f, fi, x, z);
          if (band.run) {
            cover = Math.max(cover, band.coverH);
            cross = Math.max(cross, band.cross);
            if (band.parapet || band.ditch) supp = 1;
            if (band.parapet)
              parapet[i] = Math.max(parapet[i], band.solid ? 2 : 1);
          }
          continue;
        }
        if (edge < 0) continue;
        const ch = featCover[fi];
        if (ch !== undefined) cover = Math.max(cover, ch);
        if (featBlock[fi]) block = 1;
        if (f.kind === 'fence' || f.kind === 'stakes') cross = Math.max(cross, 2);
        if (f.kind === 'building' || f.kind === 'wall' || f.kind === 'tower') supp = 1;
      }
      surface[i] = surf; canopy[i] = can; woodsConceal[i] = wcon;
      coverHeight[i] = cover;
      suppress[i] = supp; blocking[i] = block; crossing[i] = cross;
      wetFactor[i] = wetF; wetPeak[i] = wetPk;
      hedge[i] = hedgeCell; hedgeConceal[i] = hedgeCon;
    }
  }

  // Covered approaches (communication trenches): crossing charge along
  // the zigzag so pathing/movement slow in the sunken lane the art draws.
  features.forEach((f, fi) => {
    if (f.kind !== 'redoubt') return;
    const pts = coveredApproach(features, fi);
    for (let pi = 1; pi < pts.length; pi++) {
      const a = pts[pi - 1], bpt = pts[pi];
      const len = Math.hypot(bpt.x - a.x, bpt.z - a.z);
      for (let d = 0; d <= len; d += cell / 2) {
        const x = a.x + (bpt.x - a.x) * (d / (len || 1));
        const z = a.z + (bpt.z - a.z) * (d / (len || 1));
        const ix = Math.round((x - b.minX) / cell), iz = Math.round((z - b.minZ) / cell);
        if (ix < 0 || iz < 0 || ix >= nx || iz >= nz) continue;
        const i = iz * nx + ix;
        crossing[i] = Math.max(crossing[i], 1.3);
        suppress[i] = 1;
      }
    }
  });

  // Height = macro + micro, micro scaled down on steep macro ground so
  // gorge walls / redoubt faces keep their authored read. Noise lattices
  // are precomputed once (hash per lattice point, not per cell); values
  // are identical to the analytic microRelief().
  // Perf lane: lattice data + per-column/row smoothstep factors
  // precomputed once; per cell only gathers + the same interpolation
  // arithmetic as valueNoise (identical values).
  const lattice = (wavelength: number, sd: number) => {
    const ix0 = Math.floor(b.minX / wavelength), ix1 = Math.floor(b.maxX / wavelength) + 1;
    const iz0 = Math.floor(b.minZ / wavelength), iz1 = Math.floor(b.maxZ / wavelength) + 1;
    const w = ix1 - ix0 + 1, g = new Float32Array(w * (iz1 - iz0 + 1));
    for (let iz = iz0; iz <= iz1; iz++)
      for (let ix = ix0; ix <= ix1; ix++)
        g[(iz - iz0) * w + (ix - ix0)] = hash2(ix, iz, sd);
    const colI = new Int32Array(nx), colS = new Float64Array(nx);
    for (let ix = 0; ix < nx; ix++) {
      const gx = (b.minX + ix * cell) / wavelength;
      const li = Math.floor(gx), fx = gx - li;
      colI[ix] = li - ix0;
      colS[ix] = fx * fx * (3 - 2 * fx);
    }
    const rowI = new Int32Array(nz), rowS = new Float64Array(nz);
    for (let iz = 0; iz < nz; iz++) {
      const gz = (b.minZ + iz * cell) / wavelength;
      const li = Math.floor(gz), fz = gz - li;
      rowI[iz] = li - iz0;
      rowS[iz] = fz * fz * (3 - 2 * fz);
    }
    return { g, w, colI, colS, rowI, rowS };
  };
  const lat18 = lattice(18, seed), lat6 = lattice(6, seed ^ 0x9e3779b9);
  const noiseAt = (lat: typeof lat18, ix: number, iz: number): number => {
    const i = lat.rowI[iz] * lat.w + lat.colI[ix];
    const a = lat.g[i], bb = lat.g[i + 1];
    const c = lat.g[i + lat.w], d = lat.g[i + lat.w + 1];
    const sx = lat.colS[ix], sz = lat.rowS[iz];
    return a + (bb - a) * sx + (c - a) * sz + (a - bb - c + d) * sx * sz;
  };
  const height = new Float32Array(n);
  for (let iz = 0; iz < nz; iz++) {
    const rowOff = iz * nx;
    const rowUp = Math.min(iz + 1, nz - 1) * nx;
    const rowDn = Math.max(iz - 1, 0) * nx;
    for (let ix = 0; ix < nx; ix++) {
      const i = rowOff + ix;
      const gx = (macro[rowOff + Math.min(ix + 1, nx - 1)]
                - macro[rowOff + Math.max(ix - 1, 0)]) / (2 * cell);
      const gz = (macro[rowUp + ix] - macro[rowDn + ix]) / (2 * cell);
      const steep = clamp(1 - Math.hypot(gx, gz) * 1.2, 0.35, 1);
      let h = macro[i] + microScale * (1 - suppress[i]) * steep
        * (0.25 * noiseAt(lat18, ix, iz) + 0.08 * noiseAt(lat6, ix, iz));
      // Lane D road benching: lateral cut/fill toward the centreline
      // height, capped at +-1.5m (spec s2.2) so a track cannot slice
      // a gorge wall flat; longitudinal grade is the author's. A
      // causeway over wet ground is raised above the marsh floor.
      if (roadBlend[i] > 0 && surface[i] !== Surface.DeepWater
          && surface[i] !== Surface.ShallowWater) {
        let target = clamp(roadTarget[i], macro[i] - 1.5, macro[i] + 1.5);
        if (roadClassId[i] === ROAD_CLASS_ID.causeway && wetFactor[i] > 0.25)
          target = Math.max(target, macro[i] + 0.45 * wetFactor[i]);
        h = h + (target - h) * roadBlend[i];
      }
      // River carve (authored depth only): ford sill / wade bed /
      // deep channel under the bank-following water level. Runs
      // after road benching so the ford bed wins at a crossing.
      if (carveFactor[i] > 0) h = h + (bedTarget[i] - h) * carveFactor[i];
      // Bridge deck arch: raise only, ramps feather to the banks.
      if (deckFactor[i] > 0 && deckTarget[i] > h)
        h = h + (deckTarget[i] - h) * deckFactor[i];
      height[i] = h;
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
    const rowOff = iz * nx;
    const rowUp = Math.min(iz + 1, nz - 1) * nx;
    const rowDn = Math.max(iz - 1, 0) * nx;
    for (let ix = 0; ix < nx; ix++) {
      const i = rowOff + ix;
      const gx = (height[rowOff + Math.min(ix + 1, nx - 1)]
                - height[rowOff + Math.max(ix - 1, 0)]) / (2 * cell);
      const gz = (height[rowUp + ix] - height[rowDn + ix]) / (2 * cell);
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
      // Wetness: surface base, marsh/mud gradient peak, rain seed.
      // Road/bridge decks shed water; a causeway stays damp at edges.
      let wet = SURFACE_WET_FLAT[surf];
      if (wetFactor[i] > 0 && surf !== Surface.Road && surf !== Surface.Track
          && surf !== Surface.BridgeDeck)
        wet = Math.max(wet, wetPeak[i] * wetFactor[i] + 0.08);
      if (surf === Surface.Road || surf === Surface.Track)
        wet = roadClassId[i] === ROAD_CLASS_ID.causeway ? 0.3 : 0.15;
      if (surf === Surface.BridgeDeck) wet = 0.1;
      wetness[i] = clamp01(wet + rainWet);
      // Lane C woods concealment (species/undergrowth, 4m ramp) vs
      // Lane D marsh reeds graded by wetness - whichever hides more.
      conceal[i] = clamp01(Math.max(woodsConceal[i], hedgeConceal[i],
        surf === Surface.Marsh ? 0.3 * Math.max(wetFactor[i], 0.35) : 0));
      // Scalar steepness penalty; directional grade is slopeAlong's job
      // (Lane E/F add it per heading - a scalar cannot encode uphill).
      // Engineered surfaces (deck/ford) cap it: their cost table
      // already charges for the crossing.
      let slopeCost = 1 + 2.2 * Math.max(0, sl - 0.05);
      if (surf === Surface.BridgeDeck) slopeCost = Math.min(slopeCost, 1.1);
      if (surf === Surface.Ford) slopeCost = Math.min(slopeCost, 1.15);
      const can = canopy[i];
      const rcId = roadClassId[i];
      const baseOff = (surf === Surface.Road || surf === Surface.Track) && rcId > 0
        ? rcId * 4 : -1;
      let b0 = baseOff >= 0 ? ROAD_COST_FLAT[baseOff] : SURFACE_COST_FLAT[surf * 4];
      let b1 = baseOff >= 0 ? ROAD_COST_FLAT[baseOff + 1] : SURFACE_COST_FLAT[surf * 4 + 1];
      let b2 = baseOff >= 0 ? ROAD_COST_FLAT[baseOff + 2] : SURFACE_COST_FLAT[surf * 4 + 2];
      let b3 = baseOff >= 0 ? ROAD_COST_FLAT[baseOff + 3] : SURFACE_COST_FLAT[surf * 4 + 3];
      // Marsh/mud gradient: rim cheaper than core (spec s3.3).
      if (surf === Surface.Marsh || surf === Surface.Mud) {
        const g = 0.35 + 0.65 * wetFactor[i];
        b0 = 1 + (b0 - 1) * g; b1 = 1 + (b1 - 1) * g;
        b2 = 1 + (b2 - 1) * g; b3 = 1 + (b3 - 1) * g;
      }
      const k = slopeCost * crossing[i]
        * (surf === Surface.BridgeDeck || surf === Surface.Ford
          ? 1 + bridgeDelta[i] : 1);
      // Steep bank entry/exit (spec s3.3: >25% bank disorder/slow):
      // charged on the wet margin and ford edges, foot/mounted only.
      const bankK = surf === Surface.Sand && sl > 0.25 ? 1.25 : 1;
      // Damp halo outside the marsh surface still slows feet/horses.
      const haloK = surf === Surface.Grass && wetness[i] > 0.45
        ? 1 + 0.3 * (wetness[i] - 0.45) : 1;
      if (blocking[i] || parapet[i] === 2) {
        mcF[i] = mcM[i] = mcA[i] = mcW[i] = IMPASSABLE;
      } else if (parapet[i] === 1) {
        // Solid parapet: cavalry/guns/wagons cannot cross; foot climbs
        // the assault slope at crossing cost (slow, exposed - combat).
        mcF[i] = b0 * k * bankK * haloK / (1 - 0.35 * can);
        mcM[i] = mcA[i] = mcW[i] = IMPASSABLE;
      } else {
        mcF[i] = b0 * k * bankK * haloK / (1 - 0.35 * can);
        mcM[i] = b1 * k * bankK * haloK / (1 - 0.55 * can);
        mcA[i] = b2 * k * (can > 0.4 ? 1 / 0.45 : 1 / (1 - 0.5 * can));
        mcW[i] = b3 * k * (can > 0.4 ? 1 / 0.4 : 1 / (1 - 0.5 * can));
        // Hedge crossing cost per class (spec s3.4): inverse of the
        // crossing speed, so the pather prefers a gap/gate and AI
        // routeBadness bends around an intact hedge.
        if (hedge[i]) {
          mcF[i] *= HEDGE.costFactor / HEDGE.speed.foot;
          mcM[i] *= HEDGE.costFactor / HEDGE.speed.mounted;
          mcA[i] *= HEDGE.costFactor / HEDGE.speed.artillery;
          mcW[i] *= HEDGE.costFactor / HEDGE.speed.wheeled;
        }
      }
    }
  }

  releaseScratch(n, scratch);
  return new TerrainField(input, performance.now() - t0, {
    height, slope, aspect, surface, wetness, canopy, coverHeight,
    conceal, moveCost, waterDepth, waterLevel, current, flowHeading,
    roadClassId, hedge,
  });
}
