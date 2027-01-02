// pathfind.ts - Terrain parity Lane E (TERRAIN_PARITY_SPEC s3.6):
// least-cost movement orders over the Lane A TerrainField bake.
//
// PURE: imports nothing at runtime (node --test loads this file directly,
// extensionless relative imports do not resolve there - same rule as
// terrain-field.ts). The field is a structural interface; TerrainField
// satisfies it, tests pass synthetic bakes. Surface ids mirror
// terrain-field.ts Surface - keep in sync.
//
// Model (spec s3.6):
// - Cost grid 4m cells over the bake, cost per move class from
//   moveCostAt (surface/slope/canopy/water already folded in by Lane A)
//   plus a directional grade factor from slopeAlong/heightAt (Lane A
//   left directional grade to this lane) plus an optional dynamic stamp
//   (friendly units soft, enemy threat for AI - caller supplies it).
// - A* (8-connected, no corner cutting), then cost-aware string pulling:
//   a pulled segment must not cost materially more than the grid
//   subpath it replaces, so pulling never undoes the routing.
// - Formation width is a clearance radius against IMPASSABLE ground
//   (deep water, walls, buildings): a wide line cannot thread a narrow
//   lane. Soft ground (marsh/woods) is charged across the footprint
//   (centre + flank samples), not treated as a wall. If full clearance
//   has no route, or only a gross detour, clearance narrows in steps
//   and the result is flagged `narrowed` - the unit columns through,
//   disordered, telegraphed in the tooltip (TW behaviour).
// - Unreachable destination: status 'unreachable', destination is the
//   nearest reachable point, reason explains itself. No orbiting: the
//   caller orders to that point and stops.
// - Direct mode: straight line regardless of cost (player control),
//   still costed and explained for the preview.
// - Placed deployable works (deployment phase, after the bake) arrive
//   as oriented-rect obstacles in PathOptions.works, snapshot at order
//   time (destroyed works omitted / flagged and ignored = rubble).
//   Crossing is charged analytically (exact chord through the rect,
//   centre + flank lines), so a thin cheval line cannot be jumped by
//   the 4m grid or shortcut back over by string pulling. Finite cost
//   = climb/pick through, dearer than a nearby gap; Infinity = no
//   climb for that class (generic; placed works are finite by design,
//   deployment-core pathCost table).
//
// Perf lane (spec s5 queue): the search is a resumable PathJob.
// createPathJob returns an immediate provisional straight-line result
// (or the final result for the already/direct/clean-shortcut fast
// paths); job.step(budgetUnits) advances the A* ladder + string pull
// by at most ~budgetUnits node expansions. orders.ts pumps jobs from
// a PathQueue with a fixed expansion budget per SIM TICK (never
// wall-clock), so path resolution timing is a deterministic function
// of sim state - observer same-seed determinism holds regardless of
// frame rate or VM load. findPath() is the synchronous wrapper (run
// job to completion) and returns bit-identical results to the
// pre-queue search (hash-verified over all battles/routes).

export type MoveClass = 'foot' | 'mounted' | 'artillery' | 'wheeled';

/** Structural subset of TerrainField (Lane A) this lane reads. */
export interface CostField {
  readonly minX: number; readonly maxX: number;
  readonly minZ: number; readonly maxZ: number;
  moveCostAt(x: number, z: number, cls: MoveClass): number;
  slopeAlong(x: number, z: number, heading: number): number;
  surfaceAt?(x: number, z: number): number;
  canopyAt?(x: number, z: number): number;
  hedgeAt?(x: number, z: number): number;
  heightAt?(x: number, z: number): number;
  /** Optional bake grids (TerrainField): when the path cell is an
   *  integer multiple of the bake cell, grid build samples these
   *  directly instead of per-node moveCostAt/heightAt calls. Values
   *  are identical (path nodes sit on bake lattice points). */
  readonly cell?: number;
  readonly nx?: number; readonly nz?: number;
  readonly moveCost?: Record<MoveClass, Float32Array>;
  readonly height?: Float32Array;
}

// Surface ids, mirror of terrain-field.ts Surface (keep in sync).
export const SURF = {
  Grass: 0, DryGrass: 1, Plough: 2, Mud: 3, Marsh: 4, Sand: 5,
  Scree: 6, Rock: 7, Snow: 8, Road: 9, Track: 10, Ford: 11,
  BridgeDeck: 12, ShallowWater: 13, DeepWater: 14,
} as const;
const SURFACE_NAMES: readonly string[] = [
  'grass', 'dry grass', 'plough', 'mud', 'marsh', 'sand', 'scree', 'rock',
  'snow', 'road', 'track', 'ford', 'bridge', 'shallow water', 'deep water',
];

export interface PathPoint { x: number; z: number }

export type CostTint = 'good' | 'ok' | 'slow' | 'bad' | 'blocked';
export interface PathSegmentPreview {
  from: PathPoint; to: PathPoint;
  length: number;
  /** Effective metres per metre (1 = open flat grass). */
  costPerM: number;
  tint: CostTint;
  /** Hex colour for the order-preview line. */
  color: number;
}

export type PathStatus = 'ok' | 'direct' | 'unreachable' | 'already';

export interface PathResult {
  status: PathStatus;
  /** String-pulled waypoints, excludes start, includes destination.
   *  Empty when already there. For unreachable, ends at the nearest
   *  reachable point instead of the requested one. */
  points: PathPoint[];
  requested: PathPoint;
  destination: PathPoint;
  /** Route length (m) and effective cost (cost-metres). */
  length: number;
  cost: number;
  /** Straight-line length / sampled cost (Infinity if impassable). */
  directLength: number;
  directCost: number;
  /** Clearance radius actually used (m). */
  clearance: number;
  /** True when the formation had to narrow (column) to get through. */
  narrowed: boolean;
  /** Human explanation, '' for a plain clear route. */
  reason: string;
  /** Order-preview tooltip text (reason + distance). */
  tooltip: string;
  segments: PathSegmentPreview[];
  /** A* node expansions (perf accounting, spec s5 budget). */
  expansions: number;
  /** True while this is the straight-line placeholder for a queued
   *  search; the resolved result replaces it within a few sim ticks. */
  provisional?: boolean;
  /** Footprint-weighted metres of route over placed field works
   *  (full-width crossing = rect depth + pad); 0 = through gaps. */
  worksMetres: number;
  /** Label of the work crossed most, null when worksMetres is ~0. */
  worksLabel: string | null;
}

/** One placed field work as a path obstacle: oriented rect (hw across
 *  the frontage, hd front-to-back, facing compass radians like
 *  deployment-core ORect) plus the crossing cost multiplier for the
 *  moving class (1 = free, Infinity = cannot climb). */
export interface PathWorkObstacle {
  x: number; z: number; hw: number; hd: number; facing: number;
  cost: number;
  label?: string;
  destroyed?: boolean;
}

export interface PathOptions {
  cls?: MoveClass;
  /** Formation frontage width (m); clearance radius derives from it. */
  width?: number;
  /** Explicit clearance radius (m); overrides width. */
  clearance?: number;
  /** Straight line regardless of cost (direct-order modifier). */
  direct?: boolean;
  /** Cost-grid cell (m), spec default 4. */
  cell?: number;
  maxExpansions?: number;
  /** Dynamic stamp: cost multiplier at a point (1 = none, Infinity =
   *  blocked). Friendly units soft / enemy threat (AI) per spec s3.6. */
  extraCostAt?: (x: number, z: number) => number;
  /** Placed deployable works snapshot (see header). */
  works?: readonly PathWorkObstacle[];
}

const clamp = (v: number, a: number, b: number) =>
  Math.min(b, Math.max(a, v));
/** Shared empty surface tally for light/no-surface segmentCost calls.
 *  Callers only read it (buildResult iterates entries). */
const EMPTY_SURFACES: Map<number, number> = new Map();

/** Clearance radius for a formation width. Capped: a 64m drag line is
 *  ~49m of men, but a 24m hard radius would seal every gate/bridge on
 *  the map and force a full-map failed search before narrowing; past
 *  the cap the flank cost samples still charge the width. */
export function clearanceForWidth(width: number): number {
  return clamp(width / 2, 2, 12);
}
/** Footprint flank sample distance for a clearance (segmentCost/A*). */
function clearanceDist(clearance: number): number {
  return clearance > 3 ? Math.min(clearance * 0.7, 14) : 0;
}

/** First impassable ground on the straight line start -> target,
 *  named for the player (lane 3l: a no-route order must name the
 *  obstacle, not just say "cut off"). The bake knows surfaces, not
 *  feature labels, so a wall/building/parapet reads as "a wall or
 *  building" here and orders.ts refines it to the actual feature
 *  ("the Grivita 1 parapet") when it can. Null when the straight
 *  line itself is walkable (the blockage is off-line). */
export function obstacleOnLine(
    field: CostField, sx: number, sz: number,
    tx: number, tz: number, cls: MoveClass):
    { x: number; z: number; name: string } | null {
  const length = Math.hypot(tx - sx, tz - sz);
  const n = Math.max(1, Math.ceil(length / 2));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = sx + (tx - sx) * t, z = sz + (tz - sz) * t;
    if (isFinite(field.moveCostAt(x, z, cls))) continue;
    const surf = field.surfaceAt ? field.surfaceAt(x, z) : -1;
    const name = surf === SURF.DeepWater ? 'deep water'
      : surf === SURF.ShallowWater ? 'shallow water (too deep for guns and wagons)'
      : surf === SURF.Rock ? 'bare rock'
      : field.hedgeAt && field.hedgeAt(x, z) > 0 ? 'a hedge bank'
      : 'a wall or building';
    return { x, z, name };
  }
  return null;
}

export function costTint(costPerM: number):
    { tint: CostTint; color: number; label: string } {
  if (!isFinite(costPerM)) return { tint: 'blocked', color: 0x8f1d1d, label: 'impassable' };
  if (costPerM < 0.95) return { tint: 'good', color: 0x7dd87d, label: 'fast ground' };
  if (costPerM < 1.25) return { tint: 'ok', color: 0xd8e6a0, label: 'open ground' };
  if (costPerM < 1.8) return { tint: 'slow', color: 0xe8b34b, label: 'slow ground' };
  return { tint: 'bad', color: 0xe4572e, label: 'bad ground' };
}

/** Directional grade cost factor. Lane A moveCost already carries a
 *  scalar steepness penalty; this adds direction only: uphill dearer,
 *  downhill slightly cheaper (spec s3.1 speed ratios, softened to avoid
 *  double-charging the scalar term). */
export function gradeCostFactor(grade: number): number {
  if (grade > 0) return Math.min(1.8, 1 + 1.6 * grade);
  return Math.max(0.88, 1 + 0.7 * grade);
}

export interface SegmentCost {
  cost: number; length: number; avg: number; maxSample: number;
  /** Impassable centre (or dynamic stamp): segment cannot be walked. */
  blocked: boolean;
  /** Impassable flank inside the clearance: walkable only narrowed
   *  (column), charged as disordered ground, not Infinity. */
  clearanceBlocked: boolean;
  surfaceMetres: Map<number, number>;
  canopyMetres: number;
  hedgeMetres: number;
  /** Weighted metres over placed works (see PathResult.worksMetres). */
  worksMetres: number;
  /** Centreline chord over works (0 = centre threaded a gap). */
  worksCentreMetres: number;
  worksLabel: string | null;
}

// ------------------------------------------------------ placed works
interface PreparedWork {
  x: number; z: number; hw: number; hd: number;
  cos: number; sin: number; cost: number; label: string;
  radius: number;
}
const NO_WORKS: readonly PreparedWork[] = [];
/** Pad matches movement.ts crossing (pointInRect pad ~1.2): the work
 *  plus its ditch/spoil shoulder is what a formation must cross. */
const WORK_PAD = 0.8;
function prepareWorks(
  works: readonly PathWorkObstacle[] | undefined,
): readonly PreparedWork[] {
  if (!works?.length) return NO_WORKS;
  const out: PreparedWork[] = [];
  for (const w of works) {
    if (w.destroyed || !(w.cost > 1)) continue;
    const hw = w.hw + WORK_PAD, hd = w.hd + WORK_PAD;
    out.push({
      x: w.x, z: w.z, hw, hd,
      cos: Math.cos(w.facing), sin: Math.sin(w.facing),
      cost: w.cost, label: w.label ?? 'field works',
      radius: Math.hypot(hw, hd),
    });
  }
  return out.length ? out : NO_WORKS;
}
/** Exact chord length of segment a->b inside one oriented rect
 *  (slab clip in the rect frame: lat across, dep toward the front,
 *  deployment-core rectLocal convention). */
function workChord(w: PreparedWork, ax: number, az: number,
                   bx: number, bz: number): number {
  const dax = ax - w.x, daz = az - w.z, dbx = bx - w.x, dbz = bz - w.z;
  let lo = 0, hi = 1;
  // lat = dx*cos + dz*sin ; dep = dx*sin - dz*cos
  const axes: [number, number, number][] = [
    [dax * w.cos + daz * w.sin, dbx * w.cos + dbz * w.sin, w.hw],
    [dax * w.sin - daz * w.cos, dbx * w.sin - dbz * w.cos, w.hd],
  ];
  for (const [va, vb, half] of axes) {
    const d = vb - va;
    if (Math.abs(d) < 1e-12) { if (Math.abs(va) > half) return 0; continue; }
    let t0 = (-half - va) / d, t1 = (half - va) / d;
    if (t0 > t1) { const t = t0; t0 = t1; t1 = t; }
    lo = Math.max(lo, t0); hi = Math.min(hi, t1);
    if (hi <= lo) return 0;
  }
  return (hi - lo) * Math.hypot(bx - ax, bz - az);
}
interface WorksCharge {
  surcharge: number; metres: number; centreMetres: number; blocked: boolean;
  clearanceBlocked: boolean; label: string | null; maxMult: number;
}
const NO_CHARGE: WorksCharge = {
  surcharge: 0, metres: 0, centreMetres: 0, blocked: false, clearanceBlocked: false,
  label: null, maxMult: 1,
};
/** Analytic works charge for a segment: centre line (weight 1, or 0.5
 *  when flank lines are sampled) + flank lines at +-flank (0.25 each),
 *  mirroring segmentCost's footprint weighting. Surcharge per chord
 *  metre is (cost-1) cost-metres over open ground. Infinity cost
 *  blocks the centre / clearance-blocks a flank, unless infiniteCost
 *  caps it (endpoint exemption: a unit standing in/behind its own
 *  work can always leave, a destination on a work can be reached). */
function worksCharge(
  works: readonly PreparedWork[], ax: number, az: number,
  bx: number, bz: number, flank: number,
  infiniteCost: number | null = null,
): WorksCharge {
  if (!works.length) return NO_CHARGE;
  const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
  if (len < 1e-6) return NO_CHARGE;
  const px = flank > 0 ? -dz / len * flank : 0;
  const pz = flank > 0 ? dx / len * flank : 0;
  const midX = (ax + bx) / 2, midZ = (az + bz) / 2;
  let surcharge = 0, metres = 0, centreMetres = 0;
  let blocked = false, clearanceBlocked = false;
  let label: string | null = null, bestChord = 0, maxMult = 1;
  let any = false;
  for (const w of works) {
    // Squared-distance bbox reject: this runs per A* edge when works
    // exist, most edges are nowhere near a work.
    const reach = w.radius + len / 2 + flank;
    const mdx = midX - w.x, mdz = midZ - w.z;
    if (mdx * mdx + mdz * mdz > reach * reach) continue;
    const centre = workChord(w, ax, az, bx, bz);
    const fl = flank > 0 ? workChord(w, ax + px, az + pz, bx + px, bz + pz) : 0;
    const fr = flank > 0 ? workChord(w, ax - px, az - pz, bx - px, bz - pz) : 0;
    if (centre + fl + fr <= 0.01) continue;
    any = true;
    let mult = w.cost;
    if (!isFinite(mult)) {
      if (infiniteCost === null) {
        if (centre > 0.5) blocked = true;
        if (fl > 0.5 || fr > 0.5) clearanceBlocked = true;
        const weighted = (flank > 0 ? 0.5 : 1) * centre + 0.25 * (fl + fr);
        metres += weighted; centreMetres += centre;
        if (weighted > bestChord) { bestChord = weighted; label = w.label; }
        maxMult = Infinity;
        continue;
      }
      mult = infiniteCost;
    }
    const wCentre = flank > 0 ? 0.5 : 1;
    surcharge += (mult - 1) * (wCentre * centre + 0.25 * (fl + fr));
    const weighted = wCentre * centre + 0.25 * (fl + fr);
    metres += weighted; centreMetres += centre;
    if (weighted > bestChord) { bestChord = weighted; label = w.label; }
    if (centre > 0.01 && mult > maxMult) maxMult = mult;
  }
  if (!any) return NO_CHARGE;
  return { surcharge, metres, centreMetres, blocked, clearanceBlocked, label, maxMult };
}
function workPointInside(w: PreparedWork, x: number, z: number): boolean {
  const dx = x - w.x, dz = z - w.z;
  return Math.abs(dx * w.cos + dz * w.sin) <= w.hw
      && Math.abs(dx * w.sin - dz * w.cos) <= w.hd;
}

/** Unit-centre collision radius against blocking features
 *  (movement.ts resolveFeatureCollision(u, 2.2)): the planner must
 *  keep route points and pulled segments at least this far from
 *  blocked ground, or the centre snags on a corner the route
 *  thought it had rounded (#75 review). */
export const COLLISION_RADIUS = 2.2;

/** Is (x,z) within the collision radius of blocked ground? Blocked
 *  ground is the bake squares around impassable samples (half a bake
 *  cell each way); a feature face can sit up to half a cell beyond
 *  its square, so keep COLLISION_RADIUS + half a cell from a square
 *  edge, i.e. COLLISION_RADIUS + one cell from its centre, measured
 *  Chebyshev (collision inflates feature rects on both axes, square
 *  corners included). */
function nearBlockedGround(
  field: CostField, x: number, z: number, cls: MoveClass,
): boolean {
  const mc = field.moveCost?.[cls];
  if (mc && field.cell && field.nx && field.nz) {
    const bc = field.cell, reach = COLLISION_RADIUS + bc;
    const ix0 = Math.round((x - field.minX) / bc);
    const iz0 = Math.round((z - field.minZ) / bc);
    const r = Math.ceil(reach / bc);
    for (let iz = iz0 - r; iz <= iz0 + r; iz++) {
      if (iz < 0 || iz >= field.nz) continue;
      const cz = field.minZ + iz * bc;
      if (Math.abs(cz - z) >= reach) continue;
      for (let ix = ix0 - r; ix <= ix0 + r; ix++) {
        if (ix < 0 || ix >= field.nx) continue;
        if (Math.abs(field.minX + ix * bc - x) < reach
            && !isFinite(mc[iz * field.nx + ix])) return true;
      }
    }
    return false;
  }
  // No bake grids exposed (synthetic fields): probe the ring at the
  // collision radius; a blocked probe means blocked ground is
  // within the radius in that direction.
  for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1],
      [1, 1], [1, -1], [-1, 1], [-1, -1]] as const)
    if (!isFinite(field.moveCostAt(
        x + ox * COLLISION_RADIUS, z + oz * COLLISION_RADIUS, cls)))
      return true;
  return false;
}

/** Sampled cost of a straight segment, footprint-wide: centre plus
 *  flank samples at +-min(clearance*0.7, 14)m when clearance > 3. */
export function segmentCost(
  field: CostField, ax: number, az: number, bx: number, bz: number,
  cls: MoveClass, clearance: number,
  extraCostAt?: (x: number, z: number) => number, step = 2,
  light = false,
  works: readonly (PathWorkObstacle | PreparedWork)[] = NO_WORKS,
): SegmentCost {
  const dx = bx - ax, dz = bz - az;
  const length = Math.hypot(dx, dz);
  let surfaceMetres: Map<number, number> | null = null;
  if (length < 1e-6)
    return { cost: 0, length: 0, avg: 1, maxSample: 1, blocked: false,
             clearanceBlocked: false, surfaceMetres: EMPTY_SURFACES,
             canopyMetres: 0, hedgeMetres: 0,
             worksMetres: 0, worksCentreMetres: 0, worksLabel: null };
  const ux = dx / length, uz = dz / length;
  const px = -uz, pz = ux; // perpendicular
  // Cost flanks sit inside the formation edge (0.7r); the edge itself
  // (r) is only checked for impassable ground - charging cost at r
  // would double-charge the clearance the A* already enforced.
  const flank = clearanceDist(clearance);
  const edgeR = clearance > 3 ? Math.min(clearance, 14) : 0;
  const heading = Math.atan2(dx, -dz);
  const n = Math.max(1, Math.ceil(length / step));
  const segLen = length / n;
  let cost = 0, maxSample = 0, blocked = false, clearanceBlocked = false, canopyMetres = 0, hedgeMetres = 0;
  let prevH = field.heightAt ? field.heightAt(ax, az) : 0;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const x = ax + dx * t, z = az + dz * t;
    const centre = field.moveCostAt(x, z, cls);
    if (!isFinite(centre)) blocked = true;
    let sample = isFinite(centre) ? centre : 0;
    if (flank > 0) {
      const l = field.moveCostAt(x + px * flank, z + pz * flank, cls);
      const r = field.moveCostAt(x - px * flank, z - pz * flank, cls);
      if (!isFinite(l) || !isFinite(r)) clearanceBlocked = true;
      if (edgeR > flank && (!isFinite(field.moveCostAt(
            x + px * edgeR, z + pz * edgeR, cls))
          || !isFinite(field.moveCostAt(
            x - px * edgeR, z - pz * edgeR, cls))))
        clearanceBlocked = true;
      const edge = Math.max(sample, 2.5); // column/disorder charge
      sample = sample * 0.5
        + (isFinite(l) ? l : edge) * 0.25
        + (isFinite(r) ? r : edge) * 0.25;
    }
    let grade: number;
    if (field.heightAt) {
      const h = field.heightAt(x + ux * segLen / 2, z + uz * segLen / 2);
      grade = (h - prevH) / segLen;
      prevH = h;
    } else {
      grade = field.slopeAlong(x, z, heading);
    }
    sample *= gradeCostFactor(grade);
    if (extraCostAt) {
      const e = extraCostAt(x, z);
      if (!isFinite(e)) blocked = true;
      else sample *= clamp(e, 0.5, 4);
    }
    cost += sample * segLen;
    if (sample > maxSample) maxSample = sample;
    if (!light && field.surfaceAt) {
      const s = field.surfaceAt(x, z);
      if (!surfaceMetres) surfaceMetres = new Map();
      surfaceMetres.set(s, (surfaceMetres.get(s) ?? 0) + segLen);
    }
    if (!light && field.canopyAt && field.canopyAt(x, z) > 0.4)
      canopyMetres += segLen;
    if (field.hedgeAt && field.hedgeAt(x, z) > 0)
      hedgeMetres += segLen;
  }
  // #75: cost sampling at step 4 can jump a 3m wall between samples
  // and string pulling then shortcuts through it. Blocked ground is
  // checked at 1m regardless of the cost step. A segment that merely
  // passes within the unit-centre collision radius of blocked
  // ground is clearance-blocked: string pulling must not shortcut
  // round a wall end 2m out when collision holds the centre 2.2m
  // off, and a straight shortcut that grazes a corner is not clean.
  // Samples within the radius of either endpoint are exempt, so a
  // unit beside a wall can leave and a destination at its foot can
  // be reached (the A* endpoint exemption, same shape).
  if (!blocked || !clearanceBlocked) {
    const nb = Math.ceil(length);
    for (let i = 0; i < nb; i++) {
      const t = (i + 0.5) / nb;
      const x = ax + dx * t, z = az + dz * t;
      if (!isFinite(field.moveCostAt(x, z, cls))) blocked = true;
      else if (!clearanceBlocked
          && Math.hypot(x - ax, z - az) > COLLISION_RADIUS
          && Math.hypot(x - bx, z - bz) > COLLISION_RADIUS
          && nearBlockedGround(field, x, z, cls))
        clearanceBlocked = true;
      if (blocked && clearanceBlocked) break;
    }
  }
  const prepared = works.length && 'cos' in works[0]
    ? works as readonly PreparedWork[]
    : prepareWorks(works as readonly PathWorkObstacle[]);
  const wc = worksCharge(prepared, ax, az, bx, bz, flank);
  if (wc.blocked) blocked = true;
  if (wc.clearanceBlocked) clearanceBlocked = true;
  cost += wc.surcharge;
  if (wc.maxMult > maxSample) maxSample = wc.maxMult;
  return {
    cost: blocked ? Infinity : cost,
    length, avg: blocked ? Infinity : cost / length,
    maxSample, blocked, clearanceBlocked,
    surfaceMetres: surfaceMetres ?? EMPTY_SURFACES, canopyMetres,
    hedgeMetres, worksMetres: wc.metres,
    worksCentreMetres: wc.centreMetres, worksLabel: wc.label,
  };
}

// ------------------------------------------------------------ cost grid

interface GridCache {
  nx: number; nz: number; cell: number;
  /** Metres from node centre to nearest impassable bake sample
   *  centre (between-row bake cells included, #75). */
  distImp: Float32Array;
  /** Half the square distImp is measured to (bake cell when the
   *  bake transform ran, else path cell): a node is clear when
   *  distImp >= clearance + distPad, i.e. clearance from the square
   *  edge, not from its centre. */
  distPad: number;
  impassable: Uint8Array;
  /** Centre moveCost per node (Infinity = impassable). */
  baseCost: Float32Array;
  /** Node heights when the field exposes heightAt (grade per edge). */
  height: Float32Array | null;
  /** Edges to the E/S/SE/SW neighbour crossing an impassable bake
   *  cell between node centres (#75 thin wall between path rows).
   *  Null when path nodes sit on every bake cell. */
  blockE: Uint8Array | null; blockS: Uint8Array | null;
  blockSE: Uint8Array | null; blockSW: Uint8Array | null;
}
const gridCaches = new WeakMap<CostField, Map<string, GridCache>>();

/** Chamfer distance transform from the zero cells of `dist`:
 *  two-pass DP (forward/backward) is exact for weights 1 / sqrt(2)
 *  (Borgefors: a <= b <= 2a) and bit-identical to the multi-source
 *  Dijkstra it replaces - same recurrence dist = min(dist[neighbour]
 *  + w*cell), same additions along the optimal path. The Dijkstra
 *  heap version cost 8-60ms on first order per class (duplicate
 *  pushes); this is O(nx*nz) with no allocation. */
function chamferDist(dist: Float32Array, nx: number, nz: number,
                     cell: number): void {
  const diag = cell * Math.SQRT2;
  for (let iz = 0; iz < nz; iz++) {
    const row = iz * nx;
    for (let ix = 0; ix < nx; ix++) {
      const i = row + ix;
      let d = dist[i];
      if (d === 0) continue;
      if (ix > 0) d = Math.min(d, dist[i - 1] + cell);
      if (iz > 0) {
        d = Math.min(d, dist[i - nx] + cell);
        if (ix > 0) d = Math.min(d, dist[i - nx - 1] + diag);
        if (ix < nx - 1) d = Math.min(d, dist[i - nx + 1] + diag);
      }
      dist[i] = d;
    }
  }
  for (let iz = nz - 1; iz >= 0; iz--) {
    const row = iz * nx;
    for (let ix = nx - 1; ix >= 0; ix--) {
      const i = row + ix;
      let d = dist[i];
      if (d === 0) continue;
      if (ix < nx - 1) d = Math.min(d, dist[i + 1] + cell);
      if (iz < nz - 1) {
        d = Math.min(d, dist[i + nx] + cell);
        if (ix < nx - 1) d = Math.min(d, dist[i + nx + 1] + diag);
        if (ix > 0) d = Math.min(d, dist[i + nx - 1] + diag);
      }
      dist[i] = d;
    }
  }
}

function gridFor(field: CostField, cls: MoveClass, cell: number):
    { grid: GridCache; built: boolean } {
  let byKey = gridCaches.get(field);
  if (!byKey) { byKey = new Map(); gridCaches.set(field, byKey); }
  const key = `${cls}|${cell}`;
  const hit = byKey.get(key);
  if (hit) return { grid: hit, built: false };
  const nx = Math.floor((field.maxX - field.minX) / cell) + 1;
  const nz = Math.floor((field.maxZ - field.minZ) / cell) + 1;
  const impassable = new Uint8Array(nx * nz);
  const baseCost = new Float32Array(nx * nz);
  const height = field.heightAt ? new Float32Array(nx * nz) : null;
  const distImp = new Float32Array(nx * nz).fill(Infinity);
  // Fast path: path nodes on the bake lattice (cell multiple) sample
  // the bake grids directly - identical values to moveCostAt (nearest
  // index is exact) and to heightAt bilinear at lattice points,
  // except the east/south edge where bilinear extrapolates a+(b-a);
  // those edge nodes still go through heightAt for bit-identity.
  const ratio = field.cell && field.moveCost && field.nx && field.nz
    ? cell / field.cell : 0;
  const lattice = Number.isInteger(ratio) && ratio >= 1
    && (nx - 1) * ratio < field.nx! && (nz - 1) * ratio < field.nz!;
  let distDone = false;
  let distPad = cell / 2;
  let blockE: Uint8Array | null = null, blockS: Uint8Array | null = null;
  let blockSE: Uint8Array | null = null, blockSW: Uint8Array | null = null;
  if (lattice) {
    const mc = field.moveCost![cls], fnx = field.nx!;
    const fh = height && field.height ? field.height : null;
    for (let iz = 0; iz < nz; iz++) {
      const rowBake = iz * ratio * fnx, row = iz * nx;
      for (let ix = 0; ix < nx; ix++) {
        const i = row + ix;
        baseCost[i] = mc[rowBake + ix * ratio];
        if (height) {
          height[i] = fh && ix < nx - 1 && iz < nz - 1
            ? fh[rowBake + ix * ratio]
            : field.heightAt!(field.minX + ix * cell, field.minZ + iz * cell);
        }
        if (!isFinite(baseCost[i])) { impassable[i] = 1; distImp[i] = 0; }
      }
    }
    if (ratio > 1) {
      // #75: a 3m stone wall at z 32.5..35.5 blocks bake row 34 but
      // neither path row 32 nor 36, so A* stepped straight through
      // it. Bar any edge whose interior bake cells are impassable.
      blockE = new Uint8Array(nx * nz); blockS = new Uint8Array(nx * nz);
      blockSE = new Uint8Array(nx * nz); blockSW = new Uint8Array(nx * nz);
      const edgeBlocked = (ix: number, iz: number, dx: number, dz: number) => {
        for (let k = 1; k < ratio; k++) {
          const bx = ix * ratio + k * dx, bz = iz * ratio + k * dz;
          if (bx < 0 || bz < 0 || bx >= fnx || bz >= field.nz!) return 0;
          if (!isFinite(mc[bz * fnx + bx])) return 1;
        }
        return 0;
      };
      for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
        const i = iz * nx + ix;
        if (ix < nx - 1) blockE[i] = edgeBlocked(ix, iz, 1, 0);
        if (iz < nz - 1) blockS[i] = edgeBlocked(ix, iz, 0, 1);
        if (ix < nx - 1 && iz < nz - 1) blockSE[i] = edgeBlocked(ix, iz, 1, 1);
        if (ix > 0 && iz < nz - 1) blockSW[i] = edgeBlocked(ix, iz, -1, 1);
      }
      // #75 review: clearance distances must also see the between-
      // row bake cells. distImp from impassable path nodes alone
      // left nodes 2m from a wall end "infinitely clear", so routes
      // rounded the end inside the 2.2m centre-collision radius
      // and snagged. Distance-transform the bake itself and sample
      // it at the path nodes.
      const fnz = field.nz!;
      const bakeDist = new Float32Array(fnx * fnz).fill(Infinity);
      for (let i = 0; i < mc.length; i++)
        if (!isFinite(mc[i])) bakeDist[i] = 0;
      chamferDist(bakeDist, fnx, fnz, field.cell!);
      for (let iz = 0; iz < nz; iz++)
        for (let ix = 0; ix < nx; ix++)
          distImp[iz * nx + ix] = bakeDist[iz * ratio * fnx + ix * ratio];
      distDone = true;
      distPad = field.cell! / 2;
    }
  } else {
    for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
      const x = field.minX + ix * cell, z = field.minZ + iz * cell;
      const i = iz * nx + ix;
      baseCost[i] = field.moveCostAt(x, z, cls);
      if (height) height[i] = field.heightAt!(x, z);
      if (!isFinite(baseCost[i])) { impassable[i] = 1; distImp[i] = 0; }
    }
  }
  // Hash-verified when introduced: findPath results over all 14
  // scenarios x 64 routes unchanged by the chamfer transform.
  if (!distDone) chamferDist(distImp, nx, nz, cell);
  const grid = { nx, nz, cell, distImp, distPad, impassable, baseCost, height,
    blockE, blockS, blockSE, blockSW };
  byKey.set(key, grid);
  return { grid, built: true };
}

/** Build the per-class cost grids up front (battle load) so the first
 *  order of each class never pays grid construction inside a frame.
 *  Returns how many grids were newly built. */
export function prebuildPathGrids(
  field: CostField,
  classes: readonly MoveClass[] = ['foot', 'mounted', 'artillery'],
  cell = 4,
): number {
  let built = 0;
  for (const cls of classes) if (gridFor(field, cls, cell).built) built++;
  return built;
}

// ------------------------------------------------------------------ A*

interface SearchResult {
  found: boolean;
  nodes: number[];       // start..goal node indices when found
  cost: number;          // grid cost (cost-metres)
  expansions: number;
  bestNode: number;      // nearest-to-target visited node (unreachable)
  bestDist: number;
}

/** Scratch buffers for one in-flight search, pooled by grid size.
 *  A queued job holds its set across sim ticks; the pool caps at 4
 *  sets per size so priority preemption cannot grow memory. Buffers
 *  are fully reinitialised on acquire, so reuse cannot leak state
 *  between searches (determinism). */
interface SearchBuffers {
  g: Float32Array; came: Int32Array; closed: Uint8Array;
  stamp: Float32Array; heapF: number[]; heapN: number[];
}
const bufferPool = new Map<number, SearchBuffers[]>();
function acquireBuffers(n: number): SearchBuffers {
  const pooled = bufferPool.get(n)?.pop();
  if (pooled) return pooled;
  return {
    g: new Float32Array(n), came: new Int32Array(n),
    closed: new Uint8Array(n), stamp: new Float32Array(n),
    heapF: [], heapN: [],
  };
}
function releaseBuffers(n: number, buf: SearchBuffers) {
  buf.heapF.length = 0; buf.heapN.length = 0;
  let list = bufferPool.get(n);
  if (!list) { list = []; bufferPool.set(n, list); }
  if (list.length < 4) list.push(buf);
}

/** One resumable A* search (one clearance-ladder rung). step(budget)
 *  expands at most `budget` nodes and returns expansions consumed;
 *  the expansion order, tie-breaks and arithmetic are exactly the
 *  pre-queue synchronous search, so chunking cannot change the
 *  result (pinned by tests/perf-path-queue). */
class SearchState {
  expansions = 0;
  done = false;
  result: SearchResult | null = null;
  private buf: SearchBuffers;
  private found = false;
  private bestNode: number;
  private bestScore = Infinity;
  private bestDist = Infinity;
  private field: CostField;
  private grid: GridCache;
  private clearance: number;
  private sx: number; private sz: number;
  private tx: number; private tz: number;
  private extraCostAt: ((x: number, z: number) => number) | undefined;
  private works: readonly PreparedWork[];
  private maxExpansions: number;
  private readonly start: number;
  private readonly goal: number;
  private readonly gx: number;
  private readonly gz: number;
  private readonly flankCells: number;
  private readonly exemptR: number;

  constructor(
    field: CostField, grid: GridCache, clearance: number,
    sx: number, sz: number, tx: number, tz: number,
    extraCostAt: ((x: number, z: number) => number) | undefined,
    maxExpansions: number,
    works: readonly PreparedWork[] = NO_WORKS,
  ) {
    this.works = works;
    this.field = field; this.grid = grid; this.clearance = clearance;
    this.sx = sx; this.sz = sz; this.tx = tx; this.tz = tz;
    this.extraCostAt = extraCostAt; this.maxExpansions = maxExpansions;
    const { nx, nz, cell } = grid;
    const snap = (x: number, z: number) => {
      const ix = clamp(Math.round((x - field.minX) / cell), 0, nx - 1);
      const iz = clamp(Math.round((z - field.minZ) / cell), 0, nz - 1);
      return iz * nx + ix;
    };
    this.start = snap(sx, sz);
    this.goal = snap(tx, tz);
    this.gx = field.minX + (this.goal % nx) * cell;
    this.gz = field.minZ + ((this.goal / nx) | 0) * cell;
    this.exemptR = clearance + cell;
    this.flankCells = clearance > 3
      ? Math.max(1, Math.round(Math.min(clearance * 0.7, 14) / cell)) : 0;
    this.bestNode = this.start;
    this.buf = acquireBuffers(nx * nz);
    this.buf.g.fill(Infinity);
    this.buf.came.fill(-1);
    this.buf.closed.fill(0);
    if (extraCostAt) this.buf.stamp.fill(NaN);
    this.buf.g[this.start] = 0;
    this.heapPush(this.heur(this.start % nx, (this.start / nx) | 0), this.start);
  }

  private heur(ix: number, iz: number): number {
    // Weighted A* (epsilon 1.3 on an admissible 0.7/m bound): route
    // cost stays within a few % of optimal, expansions drop sharply.
    const { cell } = this.grid;
    return Math.hypot(this.field.minX + ix * cell - this.gx,
      this.field.minZ + iz * cell - this.gz) * 0.91;
  }

  private heapPush(f: number, i: number) {
    const { heapF, heapN } = this.buf;
    heapF.push(f); heapN.push(i);
    let c = heapF.length - 1;
    while (c > 0) {
      const p = (c - 1) >> 1;
      if (heapF[p] < heapF[c]
          || (heapF[p] === heapF[c] && heapN[p] <= heapN[c])) break;
      const tf = heapF[p]; heapF[p] = heapF[c]; heapF[c] = tf;
      const tn = heapN[p]; heapN[p] = heapN[c]; heapN[c] = tn;
      c = p;
    }
  }

  private heapPop(): number {
    const { heapF, heapN } = this.buf;
    const top = heapN[0];
    const lf = heapF.pop()!, ln = heapN.pop()!;
    if (heapF.length) {
      heapF[0] = lf; heapN[0] = ln;
      let c = 0;
      for (;;) {
        const l = c * 2 + 1, r = l + 1;
        let m = c;
        if (l < heapF.length && (heapF[l] < heapF[m]
            || (heapF[l] === heapF[m] && heapN[l] < heapN[m]))) m = l;
        if (r < heapF.length && (heapF[r] < heapF[m]
            || (heapF[r] === heapF[m] && heapN[r] < heapN[m]))) m = r;
        if (m === c) break;
        const tf = heapF[m]; heapF[m] = heapF[c]; heapF[c] = tf;
        const tn = heapN[m]; heapN[m] = heapN[c]; heapN[c] = tn;
        c = m;
      }
    }
    return top;
  }

  /** A node is enterable when its centre is passable and impassable
   *  ground is outside the clearance radius. Endpoint exemption: a
   *  unit deployed beside a wall, or ordered to ground beside one,
   *  is not sealed in/out by its own clearance (base impassable
   *  still bars). */
  private passable(i: number, ix: number, iz: number): boolean {
    const { grid, field, clearance, sx, sz, tx, tz, exemptR } = this;
    if (grid.impassable[i]) return i === this.start;
    // No-climb works bar their rect, endpoint exemption aside (a unit
    // behind its own cheval line is not sealed in by it).
    for (const w of this.works) {
      if (isFinite(w.cost)) continue;
      const wx = field.minX + ix * grid.cell, wz = field.minZ + iz * grid.cell;
      if (workPointInside(w, wx, wz)
          && Math.hypot(wx - sx, wz - sz) > exemptR
          && Math.hypot(wx - tx, wz - tz) > exemptR) return false;
    }
    if (grid.distImp[i] >= clearance + grid.distPad) return true;
    const x = field.minX + ix * grid.cell, z = field.minZ + iz * grid.cell;
    if (Math.abs(x - sx) > exemptR && Math.abs(x - tx) > exemptR) return false;
    if (Math.abs(z - sz) > exemptR && Math.abs(z - tz) > exemptR) return false;
    return Math.hypot(x - sx, z - sz) <= exemptR
        || Math.hypot(x - tx, z - tz) <= exemptR;
  }

  /** Footprint node cost from the cached grid (centre + flank nodes
   *  perpendicular to travel); only the dynamic stamp is sampled
   *  live, cached per node. No field calls in the A* inner loop. */
  private costAt(i: number, ix: number, iz: number,
                 dx: number, dz: number): number {
    const { grid, field } = this;
    let base = grid.baseCost[i];
    if (!isFinite(base)) return base;
    if (this.extraCostAt) {
      let e = this.buf.stamp[i];
      if (Number.isNaN(e)) {
        e = this.extraCostAt(field.minX + ix * grid.cell,
          field.minZ + iz * grid.cell);
        this.buf.stamp[i] = e;
      }
      if (!isFinite(e)) return Infinity;
      base *= clamp(e, 0.5, 4);
    }
    if (!this.flankCells) return base;
    const { nx, nz } = grid;
    const k = dx && dz
      ? Math.max(1, Math.round(this.flankCells / Math.SQRT2))
      : this.flankCells;
    const ox = -dz * k, oz = dx * k;
    const flankCost = (jx: number, jz: number): number => {
      if (jx < 0 || jz < 0 || jx >= nx || jz >= nz) return base;
      const c = grid.baseCost[jz * nx + jx];
      return isFinite(c) ? c : Math.max(base, 2.5);
    };
    return base * 0.5 + flankCost(ix + ox, iz + oz) * 0.25
                      + flankCost(ix - ox, iz - oz) * 0.25;
  }

  /** Expand up to `budget` nodes; returns expansions consumed. */
  step(budget: number): number {
    if (this.done) return 0;
    const { field, grid } = this;
    const { nx, nz, cell } = grid;
    const { g, came, closed, heapF } = this.buf;
    let used = 0;
    while (heapF.length && this.expansions < this.maxExpansions
        && used < budget) {
      const cur = this.heapPop();
      if (closed[cur]) continue;
      closed[cur] = 1;
      this.expansions++;
      used++;
      const cix = cur % nx, ciz = (cur / nx) | 0;
      const cx = field.minX + cix * cell, cz = field.minZ + ciz * cell;
      const dTarget = Math.hypot(cx - this.tx, cz - this.tz);
      const score = dTarget + 0.12 * g[cur];
      if (score < this.bestScore) {
        this.bestScore = score; this.bestNode = cur; this.bestDist = dTarget;
      }
      if (cur === this.goal) { this.found = true; break; }
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const jx = cix + dx, jz = ciz + dz;
        if (jx < 0 || jz < 0 || jx >= nx || jz >= nz) continue;
        const j = jz * nx + jx;
        if (closed[j] || !this.passable(j, jx, jz)) continue;
        // No corner cutting: a diagonal may not slip between two
        // impassable orthogonal neighbours.
        if (dx && dz && grid.impassable[ciz * nx + jx]
            && grid.impassable[jz * nx + cix]) continue;
        // #75: edge crossing impassable bake ground between nodes.
        if (grid.blockE) {
          const barred = dz === 0 ? (dx > 0 ? grid.blockE[cur] : grid.blockE[j])
            : dx === 0 ? (dz > 0 ? grid.blockS![cur] : grid.blockS![j])
            : dx === dz ? (dx > 0 ? grid.blockSE![cur] : grid.blockSE![j])
            : (dz > 0 ? grid.blockSW![cur] : grid.blockSW![j]);
          if (barred) continue;
        }
        const stepLen = cell * (dx && dz ? Math.SQRT2 : 1);
        const ca = this.costAt(cur, cix, ciz, dx, dz);
        const cb = this.costAt(j, jx, jz, dx, dz);
        if (!isFinite(ca) || !isFinite(cb)) continue;
        let grade: number;
        if (grid.height) {
          grade = (grid.height[j] - grid.height[cur]) / stepLen;
        } else {
          grade = field.slopeAlong(
            (cx + (field.minX + jx * cell)) / 2,
            (cz + (field.minZ + jz * cell)) / 2, Math.atan2(dx, -dz));
        }
        let ng = g[cur] + stepLen * (ca + cb) / 2 * gradeCostFactor(grade);
        if (this.works.length) {
          // Analytic chord charge per edge: a 4m grid step (5.7m
          // diagonal) must not jump a 4m-deep cheval line for free.
          const jx2 = field.minX + jx * cell, jz2 = field.minZ + jz * cell;
          const exemptEdge =
            Math.hypot(cx - this.sx, cz - this.sz) <= this.exemptR
            || Math.hypot(cx - this.tx, cz - this.tz) <= this.exemptR
            || Math.hypot(jx2 - this.sx, jz2 - this.sz) <= this.exemptR
            || Math.hypot(jx2 - this.tx, jz2 - this.tz) <= this.exemptR;
          const flankDist = clearanceDist(this.clearance);
          const wc = worksCharge(this.works, cx, cz, jx2, jz2,
            flankDist, exemptEdge ? 8 : null);
          if (wc.blocked) continue;
          ng += wc.surcharge;
        }
        if (ng < g[j] - 1e-9) {
          g[j] = ng; came[j] = cur;
          this.heapPush(ng + this.heur(jx, jz), j);
        }
      }
    }
    if (this.found || !heapF.length
        || this.expansions >= this.maxExpansions) this.finish();
    return used;
  }

  private finish() {
    const nodes: number[] = [];
    if (this.found) {
      let cur = this.goal;
      while (cur !== -1) { nodes.push(cur); cur = this.buf.came[cur]; }
      nodes.reverse();
    }
    this.result = {
      found: this.found, nodes,
      cost: this.found ? this.buf.g[this.goal] : Infinity,
      expansions: this.expansions,
      bestNode: this.bestNode, bestDist: this.bestDist,
    };
    this.done = true;
    this.dispose();
  }

  /** Release scratch buffers (completion or cancellation). */
  dispose() {
    if (this.buf) {
      releaseBuffers(this.grid.nx * this.grid.nz, this.buf);
      this.buf = null as unknown as SearchBuffers;
    }
  }
}

// ---------------------------------------------------------- string pull

/** Resumable cost-aware string pulling: a pulled segment must not
 *  cost materially more than the grid subpath it replaces, so
 *  pulling never undoes the routing. step(budget) runs probes,
 *  charging PULL_PROBE_UNITS per segmentCost probe (a probe samples
 *  <=40 points at ~1/4 the per-sample cost of an A* expansion on the
 *  VM; the charge keeps pull inside the same per-tick budget). */
export const PULL_PROBE_UNITS = 10;

class StringPullState {
  done = false;
  points: PathPoint[] = [];
  private cum: number[] = [0];
  private cumHedge: number[] = [0];
  private cumWorks: number[] = [0];
  private anchor = 0;
  private best = 1;
  private probes = 0;
  private j = 2;
  private out: PathPoint[] = [];
  private field: CostField;
  private raw: PathPoint[];
  private cls: MoveClass;
  private clearance: number;
  private extraCostAt: ((x: number, z: number) => number) | undefined;
  private works: readonly PreparedWork[];
  private grid: GridCache | null;

  constructor(
    field: CostField, raw: PathPoint[], cls: MoveClass, clearance: number,
    extraCostAt: ((x: number, z: number) => number) | undefined,
    works: readonly PreparedWork[] = NO_WORKS,
    grid: GridCache | null = null,
  ) {
    this.works = works;
    this.grid = grid;
    this.field = field; this.raw = raw; this.cls = cls;
    this.clearance = clearance; this.extraCostAt = extraCostAt;
    if (raw.length <= 2) {
      this.points = raw.slice(1);
      this.done = true;
      return;
    }
    // Cumulative sampled cost along the raw polyline, for accept tests.
    for (let i = 1; i < raw.length; i++) {
      const s = segmentCost(field, raw[i - 1].x, raw[i - 1].z,
        raw[i].x, raw[i].z, cls, clearance, extraCostAt, 4, true, works);
      this.cum.push(this.cum[i - 1] + (isFinite(s.cost) ? s.cost
        : Math.hypot(raw[i].x - raw[i - 1].x, raw[i].z - raw[i - 1].z) * 3));
      this.cumHedge.push(this.cumHedge[i - 1] + s.hedgeMetres);
      this.cumWorks.push(this.cumWorks[i - 1] + s.worksMetres);
    }
  }

  /** Does the pulled segment dip inside the formation clearance of
   *  blocked ground? A* nodes keep clearance + distPad from the
   *  nearest impassable bake centre, but a pulled diagonal between
   *  two clear nodes can pass closer to a corner than either node
   *  (flank sampling in segmentCost steps over the corner), and
   *  the formation's flank then sweeps the obstacle. Exact
   *  segment-to-centre distance against the impassable bake
   *  centres in the segment's bounding box; a centre whose closest
   *  point is within the collision radius of an endpoint is exempt
   *  like segmentCost's margin. Without bake grids, sample the
   *  path grid's distance field along the segment instead. */
  private dipsInsideClearance(a: PathPoint, b: PathPoint): boolean {
    const grid = this.grid;
    if (!grid) return false;
    const dx = b.x - a.x, dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    const need = this.clearance + grid.distPad;
    const mc = this.field.moveCost?.[this.cls];
    if (mc && this.field.cell && this.field.nx && this.field.nz) {
      const bc = this.field.cell;
      const ix0 = Math.max(0, Math.floor(
        (Math.min(a.x, b.x) - need - this.field.minX) / bc));
      const ix1 = Math.min(this.field.nx - 1, Math.ceil(
        (Math.max(a.x, b.x) + need - this.field.minX) / bc));
      const iz0 = Math.max(0, Math.floor(
        (Math.min(a.z, b.z) - need - this.field.minZ) / bc));
      const iz1 = Math.min(this.field.nz - 1, Math.ceil(
        (Math.max(a.z, b.z) + need - this.field.minZ) / bc));
      const len2 = len * len || 1;
      for (let iz = iz0; iz <= iz1; iz++) {
        const cz = this.field.minZ + iz * bc;
        for (let ix = ix0; ix <= ix1; ix++) {
          if (isFinite(mc[iz * this.field.nx + ix])) continue;
          const cx = this.field.minX + ix * bc;
          const t = clamp(((cx - a.x) * dx + (cz - a.z) * dz) / len2, 0, 1);
          if (t * len <= COLLISION_RADIUS
              || (1 - t) * len <= COLLISION_RADIUS) continue;
          if (Math.hypot(a.x + dx * t - cx, a.z + dz * t - cz) < need)
            return true;
        }
      }
      return false;
    }
    const n = Math.ceil(len);
    for (let i = 0; i <= n; i++) {
      const t = n ? i / n : 0;
      if (t * len <= COLLISION_RADIUS
          || (1 - t) * len <= COLLISION_RADIUS) continue;
      const x = a.x + dx * t, z = a.z + dz * t;
      const ix = clamp(Math.round((x - this.field.minX) / grid.cell),
        0, grid.nx - 1);
      const iz = clamp(Math.round((z - this.field.minZ) / grid.cell),
        0, grid.nz - 1);
      if (grid.distImp[iz * grid.nx + ix] < need) return true;
    }
    return false;
  }

  /** Run probes within `budget` units; returns units consumed. */
  step(budget: number): number {
    if (this.done) return 0;
    const { field, raw, cls, clearance, extraCostAt } = this;
    let used = 0;
    while (this.anchor < raw.length - 1) {
      // Greedy furthest acceptable; cap probes per anchor (perf s5).
      let anchorDone = false;
      while (this.j < raw.length && this.probes < 28) {
        if (used + PULL_PROBE_UNITS > budget && used > 0) return used;
        const j = this.j;
        const probeLen = Math.hypot(raw[j].x - raw[this.anchor].x,
          raw[j].z - raw[this.anchor].z);
        const s = segmentCost(field, raw[this.anchor].x, raw[this.anchor].z,
          raw[j].x, raw[j].z, cls, clearance, extraCostAt,
          Math.max(4, probeLen / 40), true, this.works);
        used += PULL_PROBE_UNITS;
        this.j++; this.probes++;
        // Hedge guard (spec s3.4/s3.6): the 8% cost tolerance must not
        // shortcut a gap route back through the hedge bank - crossing
        // disorder/charge-block is not captured by cost-metres alone.
        // Works guard, same shape as the hedge guard: pulling must
        // not shortcut a gap route back over the parapet/cheval.
        if (!s.blocked && !s.clearanceBlocked
            && !this.dipsInsideClearance(raw[this.anchor], raw[j])
            && s.worksMetres <= (this.cumWorks[j] - this.cumWorks[this.anchor]) + 2
            && s.hedgeMetres <= (this.cumHedge[j] - this.cumHedge[this.anchor]) + 2
            && s.cost <= (this.cum[j] - this.cum[this.anchor]) * 1.08 + 3)
          this.best = j;
        else if (j > this.best + 6) { anchorDone = true; break; }
      }
      if (!anchorDone && this.j < raw.length && this.probes >= 28)
        anchorDone = true;
      if (!anchorDone && this.j >= raw.length) anchorDone = true;
      if (!anchorDone) return used; // budget exhausted mid-anchor
      this.out.push(raw[this.best]);
      this.anchor = this.best;
      this.best = this.anchor + 1;
      this.j = this.anchor + 2;
      this.probes = 0;
    }
    this.points = this.out;
    this.done = true;
    return used;
  }
}

// --------------------------------------------------------------- reason

function routeReason(
  agg: { surfaceMetres: Map<number, number>; canopyMetres: number;
         hedgeMetres: number; worksMetres: number;
         worksCentreMetres: number;
         worksLabel: string | null; worksAvoided: boolean },
  length: number, directLength: number, narrowed: boolean,
  cost = 0, directCost = 0,
): string {
  const m = (s: number) => agg.surfaceMetres.get(s) ?? 0;
  const parts: string[] = [];
  if (narrowed)
    parts.push('lane narrower than formation - will column, disordered');
  if (m(SURF.Marsh) > 12) parts.push('through marsh - slow, disordered');
  else if (m(SURF.Mud) > 12) parts.push('through mud - slow, tiring');
  if (m(SURF.ShallowWater) + m(SURF.Ford) > 6)
    parts.push('river crossing - slow, disordered');
  if (agg.canopyMetres > 18) parts.push('through woods - slow, disordered');
  if (agg.hedgeMetres > 2)
    parts.push('through hedge - slow, disordered, no charge');
  if (agg.worksCentreMetres > 2)
    parts.push(`over ${agg.worksLabel ?? 'field works'} - climb, disordered`);
  else if (agg.worksMetres > 1.2)
    parts.push(`flanks over ${agg.worksLabel ?? 'field works'} - disordered`);
  else if (agg.worksAvoided)
    parts.push('around field works, through the gap');
  if (!parts.length && length > 0
      && (m(SURF.Road) + m(SURF.Track) + m(SURF.BridgeDeck)) > length * 0.5)
    parts.push('via road');
  if (!parts.length && (length > directLength * 1.25 + 8
      || (length > directLength * 1.04 && cost < directCost * 0.92)))
    parts.push('least-cost route around bad ground');
  return parts.join('; ');
}

function buildResult(
  field: CostField, sx: number, sz: number, points: PathPoint[],
  base: Omit<PathResult, 'points' | 'length' | 'cost' | 'segments'
    | 'reason' | 'tooltip' | 'worksMetres' | 'worksLabel'>
    & { reason?: string; directWorksMetres?: number },
  cls: MoveClass, clearance: number,
  extraCostAt: ((x: number, z: number) => number) | undefined,
  works: readonly PreparedWork[] = NO_WORKS,
): PathResult {
  const segments: PathSegmentPreview[] = [];
  const agg = { surfaceMetres: new Map<number, number>(), canopyMetres: 0,
    hedgeMetres: 0, worksMetres: 0, worksCentreMetres: 0,
    worksLabel: null as string | null,
    worksAvoided: false };
  let length = 0, cost = 0, prev = { x: sx, z: sz };
  let bestWorksSeg = 0;
  for (const p of points) {
    const s = segmentCost(field, prev.x, prev.z, p.x, p.z,
      cls, clearance, extraCostAt, 2, false, works);
    const tint = costTint(s.avg);
    segments.push({ from: prev, to: p, length: s.length,
      costPerM: s.avg, tint: tint.tint, color: tint.color });
    length += s.length;
    cost += isFinite(s.cost) ? s.cost : s.length * 3;
    for (const [surf, metres] of s.surfaceMetres)
      agg.surfaceMetres.set(surf, (agg.surfaceMetres.get(surf) ?? 0) + metres);
    agg.canopyMetres += s.canopyMetres;
    agg.hedgeMetres += s.hedgeMetres;
    agg.worksMetres += s.worksMetres;
    agg.worksCentreMetres += s.worksCentreMetres;
    if (s.worksMetres > bestWorksSeg) {
      bestWorksSeg = s.worksMetres; agg.worksLabel = s.worksLabel;
    }
    prev = p;
  }
  agg.worksAvoided = (base.directWorksMetres ?? 0) > 2
    && agg.worksMetres <= 2;
  const reason = base.reason ?? routeReason(
    agg, length, base.directLength, base.narrowed, cost, base.directCost);
  const tooltip = `${reason || (base.status === 'direct'
    ? 'direct route' : 'clear route')} · ${Math.round(length)}m`;
  const { directWorksMetres: _dw, ...rest } = base;
  return { ...rest, points, length, cost, segments, reason, tooltip,
    worksMetres: agg.worksMetres,
    worksLabel: agg.worksMetres > 0.5 ? agg.worksLabel : null };
}

// ----------------------------------------------------------------- main

/** Expansion budget per sim tick for the path queue (orders.ts).
 *  Measured headless VM: 1.1-1.7us per expansion warm (min-of-15,
 *  cross-map routes, Dec 23 2026), so 3000 expansions ~= 3.3-5.1ms
 *  of VM CPU per tick. Spec s5 asks ~2ms/frame on device; the VM is
 *  slower per core than Ian's iPhone 17 / MacBook 16, so device cost
 *  should land nearer spec (device numbers still owed; estimate, not
 *  a device claim). 2000/tick was tried first: observer seed 1
 *  flipped Agincourt and Hastings vs balance2 - provisional-leg
 *  marching lasted long enough to matter - so the budget sits at
 *  3000, where both directions restored (chaos-level time shifts
 *  remain; see docs/changelog/perf-astar-bake.md). A typical
 *  cross-map search (5-9k expansions) resolves in 2-3 ticks; the
 *  worst unreachable ladder (~39k) in ~13 ticks, marching on the
 *  provisional straight leg meanwhile. Budget is in expansions per
 *  sim tick, never wall-clock: resolution tick is a deterministic
 *  function of sim state. */
export const PATH_BUDGET_PER_TICK = 3000;

/** A resumable least-cost path request. `provisional` is available
 *  immediately (straight leg to the destination, cost-tinted, flagged
 *  provisional) so the unit starts moving sensibly and the preview
 *  shows today; fast paths (already there / direct / clean straight
 *  shortcut) complete synchronously with done=true. Otherwise
 *  step(budgetUnits) advances the clearance-ladder A* + string pull
 *  by at most ~budgetUnits expansions per call until `result` lands.
 *  Chunking never changes the result: expansion order and arithmetic
 *  are the synchronous search's, pinned by tests. */
export interface PathJob {
  readonly done: boolean;
  readonly cancelled: boolean;
  /** Expansions consumed so far (perf accounting). */
  readonly expansions: number;
  readonly provisional: PathResult;
  readonly result: PathResult | null;
  /** Advance by up to `budgetUnits` expansions; returns units used. */
  step(budgetUnits: number): number;
  /** Abandon the search and release scratch buffers. */
  cancel(): void;
}

class PathJobImpl implements PathJob {
  done = false;
  cancelled = false;
  expansions = 0;
  provisional: PathResult;
  result: PathResult | null = null;

  private cls: MoveClass;
  private cell: number;
  private clearance: number;
  private requested: PathPoint;
  private directLength: number;
  private common: {
    requested: PathPoint; directLength: number; directCost: number;
    clearance: number; narrowed: boolean; expansions: number;
    directWorksMetres: number;
  };
  private grid: GridCache | null = null;
  private gridBuildUnits = 0;
  private ladder: number[] = [];
  private ladderIdx = 0;
  private search: SearchState | null = null;
  /** Ladder state machine: searching rung ladderIdx, or the narrower
   *  comparison search after a gross-detour full-clearance hit. */
  private searchPurpose: 'ladder' | 'narrower' = 'ladder';
  private narrowerIdx = 1;
  private fullRes: SearchResult | null = null;
  private lastRes: SearchResult | null = null;
  private chosen: { res: SearchResult; clearance: number } | null = null;
  private pull: StringPullState | null = null;
  private usedClearance = 0;
  private field: CostField;
  private works: readonly PreparedWork[];
  private sx: number;
  private sz: number;
  private opts: PathOptions;

  constructor(
    field: CostField, sx: number, sz: number,
    tx: number, tz: number, opts: PathOptions,
  ) {
    this.field = field; this.sx = sx; this.sz = sz; this.opts = opts;
    this.works = prepareWorks(opts.works);
    this.cls = opts.cls ?? 'foot';
    this.cell = opts.cell ?? 4;
    this.clearance = opts.clearance ?? clearanceForWidth(opts.width ?? 12);
    this.requested = {
      x: clamp(tx, field.minX, field.maxX),
      z: clamp(tz, field.minZ, field.maxZ),
    };
    this.directLength = Math.hypot(this.requested.x - sx, this.requested.z - sz);
    const directSeg = segmentCost(field, sx, sz,
      this.requested.x, this.requested.z,
      this.cls, this.clearance, opts.extraCostAt, 2, false, this.works);
    this.common = {
      requested: this.requested, directLength: this.directLength,
      directCost: directSeg.cost, clearance: this.clearance,
      narrowed: false, expansions: 0,
      directWorksMetres: directSeg.worksMetres,
    };
    if (this.directLength < 2.2) {
      this.result = buildResult(field, sx, sz, [], {
        ...this.common, status: 'already', destination: { x: sx, z: sz },
        reason: '',
      }, this.cls, this.clearance, opts.extraCostAt, this.works);
      this.provisional = this.result;
      this.done = true;
      return;
    }
    if (opts.direct) {
      const directObstacle = directSeg.blocked
        ? obstacleOnLine(field, sx, sz,
            this.requested.x, this.requested.z, this.cls) : null;
      const reason = directSeg.blocked
        ? `direct - crosses ${directObstacle?.name ?? 'impassable ground'}, may stall`
        : directSeg.worksMetres > 2
          ? `direct - over ${directSeg.worksLabel ?? 'field works'}, climb disordered`
          : directSeg.clearanceBlocked
            ? 'direct - lane narrower than formation, will column, disordered'
            : undefined;
      this.result = buildResult(field, sx, sz, [this.requested], {
        ...this.common, status: 'direct', destination: this.requested, reason,
      }, this.cls, this.clearance, opts.extraCostAt, this.works);
      this.provisional = this.result;
      this.done = true;
      return;
    }
    // Least-cost shortcut: a clean straight line needs no search. This
    // is also the AI-order fast path (orders re-issued ~1/s per unit).
    if (!directSeg.blocked && !directSeg.clearanceBlocked
        && directSeg.avg <= 1.12
        && directSeg.maxSample <= 1.75) {
      this.result = buildResult(field, sx, sz, [this.requested], {
        ...this.common, status: 'ok', destination: this.requested,
      }, this.cls, this.clearance, opts.extraCostAt, this.works);
      this.provisional = this.result;
      this.done = true;
      return;
    }
    // Provisional: straight leg, cost-tinted like the preview, flagged
    // so callers know the routed result is still coming. The unit
    // marches this leg for the few ticks the search needs.
    this.provisional = {
      ...buildResult(field, sx, sz, [this.requested], {
        ...this.common, status: 'ok', destination: this.requested,
        reason: 'routing',
      }, this.cls, this.clearance, opts.extraCostAt, this.works),
      provisional: true,
    };
    this.ladder = [this.clearance];
    for (const r of [6, 2.5])
      if (r < this.ladder[this.ladder.length - 1] - 0.5) this.ladder.push(r);
  }

  step(budgetUnits: number): number {
    if (this.done || this.cancelled) return 0;
    let budget = Math.max(0, Math.floor(budgetUnits));
    let used = 0;
    // Grid build (first search of this class on this field) is charged
    // against the budget so a cold grid cannot silently blow the tick;
    // battle load prebuilds the grids, so this is a fallback path.
    if (!this.grid) {
      const { grid, built } = gridFor(this.field, this.cls, this.cell);
      this.grid = grid;
      if (built) this.gridBuildUnits = Math.ceil(grid.nx * grid.nz / 8);
    }
    if (this.gridBuildUnits > 0) {
      const charge = Math.min(budget, this.gridBuildUnits);
      this.gridBuildUnits -= charge;
      budget -= charge; used += charge;
      if (budget <= 0) return used;
    }
    while (budget > 0 && !this.done) {
      if (this.pull) {
        const u = this.pull.step(budget);
        budget -= u; used += u;
        if (this.pull.done) this.finishRouted(this.pull.points);
        else if (u === 0) break;
        continue;
      }
      if (!this.search) {
        if (this.chosen || this.ladderIdx >= this.ladder.length) {
          this.beginFinish();
          continue;
        }
        const r = this.searchPurpose === 'narrower'
          ? this.ladder[this.narrowerIdx] : this.ladder[this.ladderIdx];
        this.search = new SearchState(this.field, this.grid, r,
          this.sx, this.sz, this.requested.x, this.requested.z,
          this.opts.extraCostAt, this.opts.maxExpansions ?? 24000,
          this.works);
      }
      const before = this.search.expansions;
      const u = this.search.step(budget);
      this.expansions += this.search.expansions - before;
      budget -= u; used += u;
      if (this.search.done) {
        const res = this.search.result!;
        this.search = null;
        this.onSearchDone(res);
      } else if (u === 0) break;
    }
    return used;
  }

  cancel() {
    this.cancelled = true;
    this.search?.dispose();
    this.search = null;
    this.pull = null;
  }

  /** Clearance-ladder decisions, exactly the synchronous findPath's:
   *  full clearance unless unreachable or a gross detour a column
   *  route beats by a wide margin; narrowing steps flagged. */
  private onSearchDone(res: SearchResult) {
    if (this.searchPurpose === 'narrower') {
      const full = this.fullRes!;
      // Column only when the formed detour is gross (>2.2x the column
      // route, or >1.9x the direct distance - marching to the map edge
      // to avoid a bridge): a modest flank march keeps the line dressed.
      // A narrower rung that is itself still a gross detour has not
      // found the lane (a bridge the 6m rung cannot thread but the
      // 2.5m rung can, #75 review): try the next rung down before
      // settling for marching round the end of the obstacle.
      if (res.found && res.cost > this.directLength * 1.9
          && this.narrowerIdx + 1 < this.ladder.length) {
        this.narrowerIdx++;
      } else if (res.found && (res.cost * 2.2 < full.cost
          || full.cost > this.directLength * 1.9)) {
        this.chosen = { res, clearance: this.ladder[this.narrowerIdx] };
      } else {
        this.chosen = { res: full, clearance: this.ladder[0] };
      }
      return;
    }
    this.lastRes = res;
    const li = this.ladderIdx;
    if (!res.found) { this.ladderIdx++; return; }
    if (li === 0) {
      // Full clearance found. Accept unless it is a gross detour that
      // a narrower (column) route beats by a wide margin.
      if (res.cost <= Math.max(this.directLength * 1.45,
            this.directLength + 60)
          || this.ladder.length === 1) {
        this.chosen = { res, clearance: this.ladder[0] };
      } else {
        this.fullRes = res;
        this.searchPurpose = 'narrower';
      }
      return;
    }
    this.chosen = { res, clearance: this.ladder[li] };
  }

  private beginFinish() {
    const { field, sx, sz } = this;
    if (!this.chosen) {
      // Unreachable: offer the nearest reachable point from the widest
      // (narrowest-clearance) search, explain why. Destination is a
      // grid node centre the unit can actually stand on.
      const res = this.lastRes!;
      const grid = this.grid!;
      const dest = {
        x: field.minX + (res.bestNode % grid.nx) * this.cell,
        z: field.minZ + ((res.bestNode / grid.nx) | 0) * this.cell,
      };
      const targetCost = field.moveCostAt(
        this.requested.x, this.requested.z, this.cls);
      const surf = field.surfaceAt
        ? field.surfaceAt(this.requested.x, this.requested.z) : -1;
      // Name the obstacle (lane 3l): destination ground itself when
      // impassable, else the first impassable ground on the straight
      // line (the river/wall/parapet sealing the destination off).
      const obstacle = obstacleOnLine(field, sx, sz,
        this.requested.x, this.requested.z, this.cls);
      const why = !isFinite(targetCost)
        ? (surf === SURF.DeepWater
          ? 'No route - that ground is deep water'
          : `No route - that ground is blocked by ${obstacle?.name ?? SURFACE_NAMES[surf] ?? 'impassable ground'}`)
        : obstacle
          ? `No route - ${obstacle.name} blocks the way`
          : 'No route - destination is cut off';
      const points = Math.hypot(dest.x - sx, dest.z - sz) < 2.2 ? [] : [dest];
      const lastClearance = this.ladder[this.ladder.length - 1];
      this.result = buildResult(field, sx, sz, points, {
        ...this.common, status: 'unreachable', destination: dest,
        clearance: lastClearance, expansions: this.expansions,
        reason: `${why}; nearest reachable ground marked`,
      }, this.cls, lastClearance, this.opts.extraCostAt, this.works);
      this.done = true;
      return;
    }
    const { res, clearance: usedClearance } = this.chosen;
    this.usedClearance = usedClearance;
    const grid = this.grid!;
    const raw: PathPoint[] = [{ x: sx, z: sz }];
    for (const node of res.nodes) {
      const p = {
        x: field.minX + (node % grid.nx) * this.cell,
        z: field.minZ + ((node / grid.nx) | 0) * this.cell,
      };
      const last = raw[raw.length - 1];
      if (Math.hypot(p.x - last.x, p.z - last.z) > 1) raw.push(p);
    }
    const lastRaw = raw[raw.length - 1];
    if (Math.hypot(this.requested.x - lastRaw.x,
          this.requested.z - lastRaw.z) > 1)
      raw.push(this.requested);
    else raw[raw.length - 1] = this.requested;
    this.pull = new StringPullState(field, raw, this.cls,
      usedClearance, this.opts.extraCostAt, this.works, grid);
    if (this.pull.done) this.finishRouted(this.pull.points);
  }

  private finishRouted(points: PathPoint[]) {
    this.result = buildResult(this.field, this.sx, this.sz, points, {
      ...this.common, status: 'ok', destination: this.requested,
      clearance: this.usedClearance,
      narrowed: this.usedClearance < this.clearance - 0.5,
      expansions: this.expansions,
    }, this.cls, this.usedClearance, this.opts.extraCostAt, this.works);
    this.pull = null;
    this.done = true;
  }
}

export function createPathJob(
  field: CostField, sx: number, sz: number, tx: number, tz: number,
  opts: PathOptions = {},
): PathJob {
  return new PathJobImpl(field, sx, sz, tx, tz, opts);
}

/** Synchronous least-cost path: run the job to completion. Kept for
 *  tests, QA probes and any caller that truly needs the answer now;
 *  game orders go through the queue (orders.ts). */
export function findPath(
  field: CostField, sx: number, sz: number, tx: number, tz: number,
  opts: PathOptions = {},
): PathResult {
  const job = createPathJob(field, sx, sz, tx, tz, opts);
  while (!job.done) job.step(Infinity);
  return job.result!;
}

/** Order-preview data for a hypothetical move (input lane): same
 *  search as findPath; named for the preview call site. */
export function previewPath(
  field: CostField, sx: number, sz: number, tx: number, tz: number,
  opts: PathOptions = {},
): PathResult {
  return findPath(field, sx, sz, tx, tz, opts);
}

// ------------------------------------------------------------ path queue

export interface QueuedPath<T> {
  job: PathJob;
  /** Lower runs first: 0 player order, 1 preview, 2 AI/repath. */
  priority: number;
  payload: T;
  onDone: (payload: T, result: PathResult) => void;
  seq: number;
  enqueuedTick: number;
}

/** Deterministic time-sliced path queue. pump(budgetUnits, tick)
 *  spends at most ~budgetUnits expansions, highest priority first
 *  (FIFO within a priority), with aging so a low-priority job is
 *  promoted one level per 120 ticks waited and cannot starve under
 *  a stream of player orders. Selection depends only on (priority,
 *  seq, tick) - all sim-time quantities - never on wall clock, so
 *  completion ticks are reproducible run to run. */
export class PathQueue<T> {
  private entries: QueuedPath<T>[] = [];
  private nextSeq = 1;

  get size(): number { return this.entries.length; }

  enqueue(job: PathJob, priority: number, payload: T,
          onDone: (payload: T, result: PathResult) => void,
          tick: number): QueuedPath<T> {
    const entry: QueuedPath<T> = {
      job, priority, payload, onDone,
      seq: this.nextSeq++, enqueuedTick: tick,
    };
    this.entries.push(entry);
    return entry;
  }

  /** Cancel and drop every entry matching `pred`; returns count. */
  cancelWhere(pred: (entry: QueuedPath<T>) => boolean): number {
    let dropped = 0;
    this.entries = this.entries.filter(e => {
      if (!pred(e)) return true;
      e.job.cancel();
      dropped++;
      return false;
    });
    return dropped;
  }

  clear() {
    for (const e of this.entries) e.job.cancel();
    this.entries = [];
  }

  private effectivePriority(e: QueuedPath<T>, tick: number): number {
    const aged = Math.floor(Math.max(0, tick - e.enqueuedTick) / 120);
    return Math.max(0, e.priority - aged);
  }

  /** Spend up to `budgetUnits` expansions at sim tick `tick`.
   *  Returns units consumed and jobs completed this pump. */
  pump(budgetUnits: number, tick: number):
      { spent: number; completed: number } {
    let budget = Math.max(0, Math.floor(budgetUnits));
    let spent = 0, completed = 0;
    while (budget > 0 && this.entries.length) {
      let bestIdx = 0;
      let bestPri = this.effectivePriority(this.entries[0], tick);
      for (let i = 1; i < this.entries.length; i++) {
        const pri = this.effectivePriority(this.entries[i], tick);
        if (pri < bestPri
            || (pri === bestPri && this.entries[i].seq < this.entries[bestIdx].seq)) {
          bestIdx = i; bestPri = pri;
        }
      }
      const entry = this.entries[bestIdx];
      const used = entry.job.step(budget);
      spent += used;
      budget -= used;
      if (entry.job.done) {
        this.entries.splice(bestIdx, 1);
        completed++;
        entry.onDone(entry.payload, entry.job.result!);
      } else if (used === 0) {
        break; // defensive: a job that cannot progress must not spin
      }
    }
    return { spent, completed };
  }
}

// ------------------------------------------- AI hold-until-routed
// Path-timing lever (docs/changelog/path-timing-lever.md): marching
// the provisional straight leg while a search resolves desyncs AI
// assault waves - units whose searches land early march the routed
// line, units queued behind a burst of orders march straight at the
// destination through bad ground, and stationary defenders pay
// nothing. AI-controlled units therefore HOLD POSITION until their
// routed path lands, then march it from the order point exactly as
// the pre-queue synchronous search had them do (minus the queue
// delay, which is the frame-budget price). Player orders keep the
// immediate provisional leg: feel first, the player chose the line.
// The hold is bounded in sim-time: a unit whose search is starved
// behind a long queue releases to the provisional leg after
// AI_PATH_HOLD_MAX_S so it can never freeze waiting on the queue,
// and re-issued orders during one pending chain do not extend the
// deadline (orders.ts anchors it at the chain's first hold).

/** Max sim-seconds an AI unit holds for its routed path before
 *  releasing to the provisional leg. Sized against the queue: a
 *  typical cross-map search (5-9k expansions) resolves in 2-3 ticks
 *  uncontended and a full-army order burst (~30 searches) drains in
 *  ~1-2 sim-seconds at PATH_BUDGET_PER_TICK, so 2.5s covers the
 *  burst case while bounding worst-case starvation delay. */
export const AI_PATH_HOLD_MAX_S = 2.5;

/** Should this unit hold position for its pending routed path?
 *  Pure sim-time decision: AI-controlled units hold until the
 *  chain deadline; player units never hold; engaged units never
 *  hold (melee movement owns them, a stop order mid-contact would
 *  read as a freeze). */
export function shouldHoldForPath(opts: {
  aiControlled: boolean;
  engaged: boolean;
  now: number;
  /** Sim-time deadline anchored at the pending chain's first hold. */
  holdUntil: number;
}): boolean {
  return opts.aiControlled && !opts.engaged && opts.now < opts.holdUntil;
}

// ------------------------------------------------- anchor / arrival
// Pure waypoint-advance + idle-anchor rules (spec s3.6: steering stays
// slot-based, pather moves the anchor; idle units anchor-locked).
// orders.ts follower is the only caller; pinned in tests/pathfind.

export interface WaypointAdvance {
  arrived: boolean;
  /** Index after advancing (== points.length when done). */
  idx: number;
  next: PathPoint | null;
  done: boolean;
}

/** Has the anchor reached points[idx]? Intermediate waypoints use a
 *  formation-scaled radius (a wide line need not centre on every bend);
 *  the final point uses movement.ts's 2.2m arrival radius so the unit
 *  settles on its destination, then stops - no orbit. radiusFloor
 *  covers movement-arrival idling between follower ticks. Exact-finish
 *  orders (a formation drag, below) pass a far smaller finalRadius so
 *  the unit finishes on its planned place instead of stopping ~2m
 *  short on the side it came from. */
export function waypointArrival(
  points: PathPoint[], idx: number, x: number, z: number,
  width: number, radiusFloor = 0, finalRadius = 2.2,
): WaypointAdvance {
  const wp = points[idx];
  if (!wp) return { arrived: true, idx, next: null, done: true };
  const isFinal = idx === points.length - 1;
  const arriveR = Math.max(radiusFloor,
    isFinal ? finalRadius : clamp(width * 0.18, 3, 7));
  if (Math.hypot(wp.x - x, wp.z - z) >= arriveR)
    return { arrived: false, idx, next: wp, done: false };
  const nextIdx = idx + 1;
  return {
    arrived: true, idx: nextIdx,
    next: points[nextIdx] ?? null, done: nextIdx >= points.length,
  };
}

/** Idle anchor locked: correct drift back to the anchor only while
 *  truly idle (no order/dest/target, unengaged), only past 2.5m, and
 *  only once - terrain/separation shoves get one return march, never
 *  a circling correction loop. */
export function idleAnchorCorrection(
  anchor: PathPoint, x: number, z: number,
  state: { order: string; hasDest: boolean; engaged: boolean;
           hasTarget: boolean; corrections: number },
): boolean {
  return state.order === 'idle' && !state.hasDest && !state.engaged
    && !state.hasTarget && state.corrections < 1
    && Math.hypot(x - anchor.x, z - anchor.z) > 2.5;
}

// ------------------------------------------------- exact finish
// A formation drag promises an exact line: 4m gaps, fronts level,
// preview showing where each unit will stand (issue #71). The normal
// 2.2m arrival radius broke that promise - every regiment stopped
// ~2m short on its approach side, so measured gaps ran 5.3-8.0m and
// fronts up to 4.7m apart. orders.ts records the planned final point
// here for drag orders only (MoveOrderOptions.exact); movement.ts
// tightens its arrival radius to EXACT_FINISH_RADIUS when the current
// destination is that point, and the orders follower does the same
// for its final waypoint. AI and plain-click orders never set it, so
// their movement is unchanged. WeakMap keyed by the unit object, no
// core.ts contract field (same pattern as narrowing below); orders
// clears it on any new order/attack/halt via clearPath.
export const EXACT_FINISH_RADIUS = .15;
const exactFinishByUnit = new WeakMap<object, PathPoint>();
export function setExactFinish(u: object, point: PathPoint | null): void {
  if (point) exactFinishByUnit.set(u, { x: point.x, z: point.z });
  else exactFinishByUnit.delete(u);
}
export function exactFinishPoint(u: object): PathPoint | null {
  return exactFinishByUnit.get(u) ?? null;
}

// ------------------------------------------------- formation narrowing
// The pather has always been able to SAY "lane narrower than formation
// - will column" (narrowed flag above), but nothing ever narrowed the
// men: slots stayed full width, flank men pressed into the gate/wall
// faces (slotBlocked hold) and the unit jammed or strung out around
// the obstacle while its centre threaded the gap. orders.ts now
// records the lane half-width here when a routed/direct result is
// narrowed; movement.ts folds slots to that width for the march and
// orders clears it on arrival/halt/new order, so the unit reforms on
// its destination (bounded: slot catch-up, no state to leak - a
// WeakMap keyed by the unit object, no core.ts contract field).
const narrowHalfByUnit = new WeakMap<object, number>();
export function setFormationNarrowHalfWidth(
  u: object, halfWidth: number | null,
): void {
  if (halfWidth === null || !isFinite(halfWidth) || halfWidth <= 0)
    narrowHalfByUnit.delete(u);
  else narrowHalfByUnit.set(u, clamp(halfWidth, 2, 12));
}
export function formationNarrowHalfWidth(u: object): number | null {
  return narrowHalfByUnit.get(u) ?? null;
}

/** Fold formation slots into a lane of half-width maxHalf: men re-lay
 *  into a column grid (front-to-back, left-to-right order preserved),
 *  depth growing as width shrinks. Pure and deterministic; returns
 *  the input array unchanged when it already fits. Slot i of the
 *  output is the folded position of slot i of the input, so slotIdx
 *  identity survives the fold/unfold. */
export function foldSlotsToWidth(
  slots: { x: number; z: number }[], maxHalf: number,
  spacing = .82, rankGap = 1.15,
): { x: number; z: number }[] {
  if (!slots.length || !isFinite(maxHalf) || maxHalf <= 0) return slots;
  let widest = 0;
  for (const s of slots) widest = Math.max(widest, Math.abs(s.x));
  if (widest <= maxHalf + .01) return slots;
  const files = clamp(Math.round((2 * maxHalf) / spacing) + 1, 2, slots.length);
  const order = slots.map((s, i) => ({ s, i }))
    .sort((a, b) => (a.s.z - b.s.z) || (a.s.x - b.s.x) || (a.i - b.i));
  const out = new Array<{ x: number; z: number }>(slots.length);
  order.forEach(({ i }, k) => {
    const file = k % files, rank = Math.floor(k / files);
    out[i] = { x: (file - (files - 1) / 2) * spacing, z: rank * rankGap };
  });
  return out;
}

// ---------------------------------------------------- stuck recovery
// Progress is distance-to-waypoint IMPROVEMENT, not displacement: the
// old follower reset its blockage clock whenever the centre moved
// >1.5m in any direction, so a unit circling/oscillating against a
// gate or a formed friend reset the clock forever and never
// recovered. Escalation is bounded and explains itself (orders.ts
// toasts player units): sidestep + narrow, repath narrower and
// routed (never direct - direct was the jam), repath at minimum
// width, then halt on the spot instead of orbiting.
export type StuckAction =
  'none' | 'sidestep' | 'repath-narrow' | 'repath-route' | 'halt';
export interface StuckVerdict {
  action: StuckAction;
  /** Best (smallest) distance to the waypoint seen since `since`. */
  bestDist: number;
  /** Time progress last improved by >=1m. */
  since: number;
}
export function stuckRecovery(input: {
  dist: number; now: number; bestDist: number; since: number;
  attempts: number; engaged: boolean;
}): StuckVerdict {
  const { dist, now, attempts, engaged } = input;
  let { bestDist, since } = input;
  if (engaged) return { action: 'none', bestDist: dist, since: now };
  if (dist < bestDist - 1) { bestDist = dist; since = now; }
  if (now - since <= 4)
    return { action: 'none', bestDist, since };
  const action: StuckAction = attempts <= 0 ? 'sidestep'
    : attempts === 1 ? 'repath-narrow'
    : attempts === 2 ? 'repath-route' : 'halt';
  return { action, bestDist: dist, since: now };
}

/** Temporary sidestep point beside the line to the waypoint (side
 *  +1 = own right of travel, -1 = left), far enough to clear a gate
 *  jamb / formed friend, near enough to stay on the route. */
export function sidestepWaypoint(
  x: number, z: number, wp: PathPoint, side: number, dist = 7,
): PathPoint {
  const dx = wp.x - x, dz = wp.z - z, d = Math.hypot(dx, dz) || 1;
  // Right of travel in game coords: forward (dx,dz)/d, right = (-dz,dx)/d
  // rotated the same way slotWorld maps local +x (cos,sin) for facing.
  const rx = -dz / d, rz = dx / d, s = side < 0 ? -1 : 1;
  return { x: x + rx * dist * s, z: z + rz * dist * s };
}
