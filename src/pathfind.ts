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
}

const clamp = (v: number, a: number, b: number) =>
  Math.min(b, Math.max(a, v));

/** Clearance radius for a formation width. Capped: a 64m drag line is
 *  ~49m of men, but a 24m hard radius would seal every gate/bridge on
 *  the map and force a full-map failed search before narrowing; past
 *  the cap the flank cost samples still charge the width. */
export function clearanceForWidth(width: number): number {
  return clamp(width / 2, 2, 12);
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
}

/** Sampled cost of a straight segment, footprint-wide: centre plus
 *  flank samples at +-min(clearance*0.7, 14)m when clearance > 3. */
export function segmentCost(
  field: CostField, ax: number, az: number, bx: number, bz: number,
  cls: MoveClass, clearance: number,
  extraCostAt?: (x: number, z: number) => number, step = 2,
  light = false,
): SegmentCost {
  const dx = bx - ax, dz = bz - az;
  const length = Math.hypot(dx, dz);
  const surfaceMetres = new Map<number, number>();
  if (length < 1e-6)
    return { cost: 0, length: 0, avg: 1, maxSample: 1, blocked: false,
             clearanceBlocked: false, surfaceMetres, canopyMetres: 0,
             hedgeMetres: 0 };
  const ux = dx / length, uz = dz / length;
  const px = -uz, pz = ux; // perpendicular
  // Cost flanks sit inside the formation edge (0.7r); the edge itself
  // (r) is only checked for impassable ground - charging cost at r
  // would double-charge the clearance the A* already enforced.
  const flank = clearance > 3 ? Math.min(clearance * 0.7, 14) : 0;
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
      surfaceMetres.set(s, (surfaceMetres.get(s) ?? 0) + segLen);
    }
    if (!light && field.canopyAt && field.canopyAt(x, z) > 0.4)
      canopyMetres += segLen;
    if (field.hedgeAt && field.hedgeAt(x, z) > 0)
      hedgeMetres += segLen;
  }
  return {
    cost: blocked ? Infinity : cost,
    length, avg: blocked ? Infinity : cost / length,
    maxSample, blocked, clearanceBlocked, surfaceMetres, canopyMetres,
    hedgeMetres,
  };
}

// ------------------------------------------------------------ cost grid

interface GridCache {
  nx: number; nz: number; cell: number;
  /** Metres from node centre to nearest impassable node centre. */
  distImp: Float32Array;
  impassable: Uint8Array;
  /** Centre moveCost per node (Infinity = impassable). */
  baseCost: Float32Array;
  /** Node heights when the field exposes heightAt (grade per edge). */
  height: Float32Array | null;
}
const gridCaches = new WeakMap<CostField, Map<string, GridCache>>();

function gridFor(field: CostField, cls: MoveClass, cell: number): GridCache {
  let byKey = gridCaches.get(field);
  if (!byKey) { byKey = new Map(); gridCaches.set(field, byKey); }
  const key = `${cls}|${cell}`;
  const hit = byKey.get(key);
  if (hit) return hit;
  const nx = Math.floor((field.maxX - field.minX) / cell) + 1;
  const nz = Math.floor((field.maxZ - field.minZ) / cell) + 1;
  const impassable = new Uint8Array(nx * nz);
  const baseCost = new Float32Array(nx * nz);
  const height = field.heightAt ? new Float32Array(nx * nz) : null;
  const distImp = new Float32Array(nx * nz).fill(Infinity);
  // Multi-source chamfer distance transform from impassable nodes.
  const heap: number[] = []; // node indices, keyed by distImp
  const push = (i: number) => {
    heap.push(i);
    let c = heap.length - 1;
    while (c > 0) {
      const p = (c - 1) >> 1;
      if (distImp[heap[p]] <= distImp[heap[c]]) break;
      [heap[p], heap[c]] = [heap[c], heap[p]]; c = p;
    }
  };
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
    const x = field.minX + ix * cell, z = field.minZ + iz * cell;
    const i = iz * nx + ix;
    baseCost[i] = field.moveCostAt(x, z, cls);
    if (height) height[i] = field.heightAt!(x, z);
    if (!isFinite(baseCost[i])) {
      impassable[i] = 1; distImp[i] = 0; push(i);
    }
  }
  while (heap.length) {
    const top = heap[0], last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let c = 0;
      for (;;) {
        const l = c * 2 + 1, r = l + 1;
        let m = c;
        if (l < heap.length && distImp[heap[l]] < distImp[heap[m]]) m = l;
        if (r < heap.length && distImp[heap[r]] < distImp[heap[m]]) m = r;
        if (m === c) break;
        [heap[m], heap[c]] = [heap[c], heap[m]]; c = m;
      }
    }
    const ix = top % nx, iz = (top / nx) | 0, d0 = distImp[top];
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dz) continue;
      const jx = ix + dx, jz = iz + dz;
      if (jx < 0 || jz < 0 || jx >= nx || jz >= nz) continue;
      const j = jz * nx + jx;
      const nd = d0 + cell * (dx && dz ? Math.SQRT2 : 1);
      if (nd < distImp[j] - 1e-6) { distImp[j] = nd; push(j); }
    }
  }
  const grid = { nx, nz, cell, distImp, impassable, baseCost, height };
  byKey.set(key, grid);
  return grid;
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

function search(
  field: CostField, grid: GridCache, cls: MoveClass, clearance: number,
  sx: number, sz: number, tx: number, tz: number,
  extraCostAt: ((x: number, z: number) => number) | undefined,
  maxExpansions: number,
): SearchResult {
  const { nx, nz, cell } = grid;
  const nodeX = (i: number) => field.minX + (i % nx) * cell;
  const nodeZ = (i: number) => field.minZ + ((i / nx) | 0) * cell;
  const snap = (x: number, z: number) => {
    const ix = clamp(Math.round((x - field.minX) / cell), 0, nx - 1);
    const iz = clamp(Math.round((z - field.minZ) / cell), 0, nz - 1);
    return iz * nx + ix;
  };
  const start = snap(sx, sz), goal = snap(tx, tz);
  // A node is enterable when its centre is passable and impassable
  // ground is outside the clearance radius. Endpoint exemption: a unit
  // deployed beside a wall, or ordered to ground beside one, is not
  // sealed in/out by its own clearance (base impassable still bars).
  const exemptR = clearance + cell;
  const passable = (i: number): boolean => {
    if (grid.impassable[i]) return i === start;
    if (grid.distImp[i] >= clearance + cell / 2) return true;
    const x = nodeX(i), z = nodeZ(i);
    if (Math.abs(x - sx) > exemptR && Math.abs(x - tx) > exemptR) return false;
    if (Math.abs(z - sz) > exemptR && Math.abs(z - tz) > exemptR) return false;
    return Math.hypot(x - sx, z - sz) <= exemptR
        || Math.hypot(x - tx, z - tz) <= exemptR;
  };
  // Footprint node cost from the cached grid (centre + flank nodes
  // perpendicular to travel); only the dynamic stamp is sampled live,
  // cached per node. No field calls in the A* inner loop.
  const stamp = extraCostAt ? new Float32Array(nx * nz).fill(NaN) : null;
  const flankCells = clearance > 3
    ? Math.max(1, Math.round(Math.min(clearance * 0.7, 14) / cell)) : 0;
  const costAt = (i: number, dx: number, dz: number): number => {
    let base = grid.baseCost[i];
    if (!isFinite(base)) return base;
    if (stamp) {
      let e = stamp[i];
      if (Number.isNaN(e)) {
        e = extraCostAt!(nodeX(i), nodeZ(i));
        stamp[i] = e;
      }
      if (!isFinite(e)) return Infinity;
      base *= clamp(e, 0.5, 4);
    }
    if (!flankCells) return base;
    const ix = i % nx, iz = (i / nx) | 0;
    const k = dx && dz ? Math.max(1, Math.round(flankCells / Math.SQRT2))
                       : flankCells;
    const ox = -dz * k, oz = dx * k;
    const flankCost = (jx: number, jz: number): number => {
      if (jx < 0 || jz < 0 || jx >= nx || jz >= nz) return base;
      const c = grid.baseCost[jz * nx + jx];
      return isFinite(c) ? c : Math.max(base, 2.5);
    };
    return base * 0.5 + flankCost(ix + ox, iz + oz) * 0.25
                      + flankCost(ix - ox, iz - oz) * 0.25;
  };

  const g = new Float32Array(nx * nz).fill(Infinity);
  const came = new Int32Array(nx * nz).fill(-1);
  const closed = new Uint8Array(nx * nz);
  const gx = nodeX(goal), gz = nodeZ(goal);
  // Weighted A* (epsilon 1.3 on an admissible 0.7/m bound): route cost
  // stays within a few % of optimal, expansions drop sharply - the
  // spec s5 budget is a 2ms/frame queue, orders are synchronous here.
  const heur = (i: number) =>
    Math.hypot(nodeX(i) - gx, nodeZ(i) - gz) * 0.91;
  // Binary heap of [f, node], tie-break node index (deterministic).
  const heapF: number[] = [], heapN: number[] = [];
  const heapPush = (f: number, i: number) => {
    heapF.push(f); heapN.push(i);
    let c = heapF.length - 1;
    while (c > 0) {
      const p = (c - 1) >> 1;
      if (heapF[p] < heapF[c]
          || (heapF[p] === heapF[c] && heapN[p] <= heapN[c])) break;
      [heapF[p], heapF[c]] = [heapF[c], heapF[p]];
      [heapN[p], heapN[c]] = [heapN[c], heapN[p]];
      c = p;
    }
  };
  const heapPop = (): number => {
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
        [heapF[m], heapF[c]] = [heapF[c], heapF[m]];
        [heapN[m], heapN[c]] = [heapN[c], heapN[m]];
        c = m;
      }
    }
    return top;
  };

  g[start] = 0;
  heapPush(heur(start), start);
  let expansions = 0, found = false;
  let bestNode = start, bestScore = Infinity, bestDist = Infinity;
  while (heapF.length && expansions < maxExpansions) {
    const cur = heapPop();
    if (closed[cur]) continue;
    closed[cur] = 1;
    expansions++;
    const cx = nodeX(cur), cz = nodeZ(cur);
    const dTarget = Math.hypot(cx - tx, cz - tz);
    const score = dTarget + 0.12 * g[cur];
    if (score < bestScore) { bestScore = score; bestNode = cur; bestDist = dTarget; }
    if (cur === goal) { found = true; break; }
    const cix = cur % nx, ciz = (cur / nx) | 0;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dz) continue;
      const jx = cix + dx, jz = ciz + dz;
      if (jx < 0 || jz < 0 || jx >= nx || jz >= nz) continue;
      const j = jz * nx + jx;
      if (closed[j] || !passable(j)) continue;
      // No corner cutting: a diagonal may not slip between two
      // impassable orthogonal neighbours.
      if (dx && dz && grid.impassable[ciz * nx + jx]
          && grid.impassable[jz * nx + cix]) continue;
      const stepLen = cell * (dx && dz ? Math.SQRT2 : 1);
      const ca = costAt(cur, dx, dz), cb = costAt(j, dx, dz);
      if (!isFinite(ca) || !isFinite(cb)) continue;
      let grade: number;
      if (grid.height) {
        grade = (grid.height[j] - grid.height[cur]) / stepLen;
      } else {
        grade = field.slopeAlong((cx + nodeX(j)) / 2, (cz + nodeZ(j)) / 2,
          Math.atan2(dx, -dz));
      }
      const ng = g[cur] + stepLen * (ca + cb) / 2 * gradeCostFactor(grade);
      if (ng < g[j] - 1e-9) {
        g[j] = ng; came[j] = cur;
        heapPush(ng + heur(j), j);
      }
    }
  }
  const nodes: number[] = [];
  if (found) {
    let cur = goal;
    while (cur !== -1) { nodes.push(cur); cur = came[cur]; }
    nodes.reverse();
  }
  return { found, nodes, cost: found ? g[goal] : Infinity,
           expansions, bestNode, bestDist };
}

// ---------------------------------------------------------- string pull

function stringPull(
  field: CostField, raw: PathPoint[], cls: MoveClass, clearance: number,
  extraCostAt: ((x: number, z: number) => number) | undefined,
): PathPoint[] {
  if (raw.length <= 2) return raw.slice(1);
  // Cumulative sampled cost along the raw polyline, for accept tests.
  const cum = [0], cumHedge = [0];
  for (let i = 1; i < raw.length; i++) {
    const s = segmentCost(field, raw[i - 1].x, raw[i - 1].z,
      raw[i].x, raw[i].z, cls, clearance, extraCostAt, 4, true);
    cum.push(cum[i - 1] + (isFinite(s.cost) ? s.cost
      : Math.hypot(raw[i].x - raw[i - 1].x, raw[i].z - raw[i - 1].z) * 3));
    cumHedge.push(cumHedge[i - 1] + s.hedgeMetres);
  }
  const out: PathPoint[] = [];
  let anchor = 0;
  while (anchor < raw.length - 1) {
    let best = anchor + 1;
    // Greedy furthest acceptable; cap probes per anchor (perf s5).
    let probes = 0;
    for (let j = anchor + 2; j < raw.length && probes < 28; j++, probes++) {
      const probeLen = Math.hypot(raw[j].x - raw[anchor].x,
        raw[j].z - raw[anchor].z);
      const s = segmentCost(field, raw[anchor].x, raw[anchor].z,
        raw[j].x, raw[j].z, cls, clearance, extraCostAt,
        Math.max(4, probeLen / 40), true);
      // Hedge guard (spec s3.4/s3.6): the 8% cost tolerance must not
      // shortcut a gap route back through the hedge bank - crossing
      // disorder/charge-block is not captured by cost-metres alone.
      if (!s.blocked && !s.clearanceBlocked
          && s.hedgeMetres <= (cumHedge[j] - cumHedge[anchor]) + 2
          && s.cost <= (cum[j] - cum[anchor]) * 1.08 + 3)
        best = j;
      else if (j > best + 6) break; // well past the bend; stop probing
    }
    out.push(raw[best]);
    anchor = best;
  }
  return out;
}

// --------------------------------------------------------------- reason

function routeReason(
  agg: { surfaceMetres: Map<number, number>; canopyMetres: number;
         hedgeMetres: number },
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
    | 'reason' | 'tooltip'> & { reason?: string },
  cls: MoveClass, clearance: number,
  extraCostAt: ((x: number, z: number) => number) | undefined,
): PathResult {
  const segments: PathSegmentPreview[] = [];
  const agg = { surfaceMetres: new Map<number, number>(), canopyMetres: 0,
    hedgeMetres: 0 };
  let length = 0, cost = 0, prev = { x: sx, z: sz };
  for (const p of points) {
    const s = segmentCost(field, prev.x, prev.z, p.x, p.z,
      cls, clearance, extraCostAt);
    const tint = costTint(s.avg);
    segments.push({ from: prev, to: p, length: s.length,
      costPerM: s.avg, tint: tint.tint, color: tint.color });
    length += s.length;
    cost += isFinite(s.cost) ? s.cost : s.length * 3;
    for (const [surf, metres] of s.surfaceMetres)
      agg.surfaceMetres.set(surf, (agg.surfaceMetres.get(surf) ?? 0) + metres);
    agg.canopyMetres += s.canopyMetres;
    agg.hedgeMetres += s.hedgeMetres;
    prev = p;
  }
  const reason = base.reason ?? routeReason(
    agg, length, base.directLength, base.narrowed, cost, base.directCost);
  const tooltip = `${reason || (base.status === 'direct'
    ? 'direct route' : 'clear route')} · ${Math.round(length)}m`;
  return { ...base, points, length, cost, segments, reason, tooltip };
}

// ----------------------------------------------------------------- main

export function findPath(
  field: CostField, sx: number, sz: number, tx: number, tz: number,
  opts: PathOptions = {},
): PathResult {
  const cls = opts.cls ?? 'foot';
  const cell = opts.cell ?? 4;
  const clearance = opts.clearance ?? clearanceForWidth(opts.width ?? 12);
  const requested = {
    x: clamp(tx, field.minX, field.maxX),
    z: clamp(tz, field.minZ, field.maxZ),
  };
  const directLength = Math.hypot(requested.x - sx, requested.z - sz);
  const directSeg = segmentCost(field, sx, sz, requested.x, requested.z,
    cls, clearance, opts.extraCostAt);
  const common = {
    requested, directLength, directCost: directSeg.cost,
    clearance, narrowed: false, expansions: 0,
  };
  if (directLength < 2.2) {
    return buildResult(field, sx, sz, [], {
      ...common, status: 'already', destination: { x: sx, z: sz },
      reason: '',
    }, cls, clearance, opts.extraCostAt);
  }
  if (opts.direct) {
    const reason = directSeg.blocked
      ? 'direct - crosses impassable ground, may stall'
      : directSeg.clearanceBlocked
        ? 'direct - lane narrower than formation, will column, disordered'
        : undefined;
    return buildResult(field, sx, sz, [requested], {
      ...common, status: 'direct', destination: requested, reason,
    }, cls, clearance, opts.extraCostAt);
  }
  // Least-cost shortcut: a clean straight line needs no search. This is
  // also the AI-order fast path (orders re-issued ~1/s per unit).
  if (!directSeg.blocked && !directSeg.clearanceBlocked
      && directSeg.avg <= 1.12
      && directSeg.maxSample <= 1.75) {
    return buildResult(field, sx, sz, [requested], {
      ...common, status: 'ok', destination: requested,
    }, cls, clearance, opts.extraCostAt);
  }

  const grid = gridFor(field, cls, cell);
  const maxExp = opts.maxExpansions ?? 24000;
  // Clearance ladder: full, then narrowing steps (column through).
  const ladder = [clearance];
  for (const r of [6, 2.5])
    if (r < ladder[ladder.length - 1] - 0.5) ladder.push(r);

  let expansions = 0;
  let chosen: { res: SearchResult; clearance: number } | null = null;
  let lastRes: SearchResult | null = null;
  for (let li = 0; li < ladder.length; li++) {
    const r = ladder[li];
    const res = search(field, grid, cls, r, sx, sz,
      requested.x, requested.z, opts.extraCostAt, maxExp);
    expansions += res.expansions;
    lastRes = res;
    if (!res.found) continue;
    if (li === 0) {
      // Full clearance found. Accept unless it is a gross detour that
      // a narrower (column) route beats by a wide margin.
      if (res.cost <= Math.max(directLength * 1.45, directLength + 60)
          || ladder.length === 1) {
        chosen = { res, clearance: r };
        break;
      }
      const narrower = search(field, grid, cls, ladder[1], sx, sz,
        requested.x, requested.z, opts.extraCostAt, maxExp);
      expansions += narrower.expansions;
      // Column only when the formed detour is gross (>2.2x the column
      // route, or >1.9x the direct distance - marching to the map edge
      // to avoid a bridge): a modest flank march keeps the line dressed.
      if (narrower.found && (narrower.cost * 2.2 < res.cost
          || res.cost > directLength * 1.9)) {
        chosen = { res: narrower, clearance: ladder[1] };
      } else {
        chosen = { res, clearance: r };
      }
      break;
    }
    chosen = { res, clearance: r };
    break;
  }

  if (!chosen) {
    // Unreachable: offer the nearest reachable point from the widest
    // (narrowest-clearance) search, explain why. Destination is a grid
    // node centre the unit can actually stand on.
    const res = lastRes!;
    const dest = {
      x: field.minX + (res.bestNode % grid.nx) * cell,
      z: field.minZ + ((res.bestNode / grid.nx) | 0) * cell,
    };
    const targetCost = field.moveCostAt(requested.x, requested.z, cls);
    const surf = field.surfaceAt
      ? field.surfaceAt(requested.x, requested.z) : -1;
    const why = !isFinite(targetCost)
      ? (surf === SURF.DeepWater
        ? 'No route - deep water is impassable'
        : `No route - that ground is blocked (${SURFACE_NAMES[surf] ?? 'impassable'})`)
      : 'No route - destination is cut off';
    const points = Math.hypot(dest.x - sx, dest.z - sz) < 2.2 ? [] : [dest];
    return buildResult(field, sx, sz, points, {
      ...common, status: 'unreachable', destination: dest,
      clearance: ladder[ladder.length - 1], expansions,
      reason: `${why}; nearest reachable ground marked`,
    }, cls, ladder[ladder.length - 1], opts.extraCostAt);
  }

  const { res, clearance: usedClearance } = chosen;
  const raw: PathPoint[] = [{ x: sx, z: sz }];
  for (const node of res.nodes) {
    const p = {
      x: field.minX + (node % grid.nx) * cell,
      z: field.minZ + ((node / grid.nx) | 0) * cell,
    };
    const last = raw[raw.length - 1];
    if (Math.hypot(p.x - last.x, p.z - last.z) > 1) raw.push(p);
  }
  const lastRaw = raw[raw.length - 1];
  if (Math.hypot(requested.x - lastRaw.x, requested.z - lastRaw.z) > 1)
    raw.push(requested);
  else raw[raw.length - 1] = requested;
  const points = stringPull(field, raw, cls, usedClearance, opts.extraCostAt);
  return buildResult(field, sx, sz, points, {
    ...common, status: 'ok', destination: requested,
    clearance: usedClearance, narrowed: usedClearance < clearance - 0.5,
    expansions,
  }, cls, usedClearance, opts.extraCostAt);
}

/** Order-preview data for a hypothetical move (input lane): same search
 *  as findPath; named for the preview call site. */
export function previewPath(
  field: CostField, sx: number, sz: number, tx: number, tz: number,
  opts: PathOptions = {},
): PathResult {
  return findPath(field, sx, sz, tx, tz, opts);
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
 *  covers movement-arrival idling between follower ticks. */
export function waypointArrival(
  points: PathPoint[], idx: number, x: number, z: number,
  width: number, radiusFloor = 0,
): WaypointAdvance {
  const wp = points[idx];
  if (!wp) return { arrived: true, idx, next: null, done: true };
  const isFinal = idx === points.length - 1;
  const arriveR = Math.max(radiusFloor,
    isFinal ? 2.2 : clamp(width * 0.18, 3, 7));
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
