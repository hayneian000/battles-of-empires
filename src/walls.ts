// Wall segment model + wall-walk graph (siege rework, Ian Dec 21 2026).
// Pure and dependency-free so tests/walls.test.mjs can pin segment
// derivation, graph routing and the sealed-gate sweep.

export interface WallFeatureLike {
  kind: string; x: number; z: number; w: number; d: number; label?: string;
}
export interface WallSegment {
  id: string;
  kind: 'curtain' | 'gatehouse';
  cx: number; cz: number;       // centre of the walk
  ax: number; az: number;       // centreline endpoints
  bx: number; bz: number;
  length: number;
  horiz: boolean;
  outwardFacing: number;        // game facing (0=north) away from fortress
  capacityMen: number;
  neighbours: string[];
}
export interface StairNode {
  id: string; segmentId: string;
  topX: number; topZ: number;       // on the walk
  groundX: number; groundZ: number; // inside ground
}

const SEG_LEN = 26;
/** Stair footprint width (m); siege.ts buildStairGeometry uses the same
 *  value so the path nodes and the visible steps cannot drift apart. */
export const STAIR_WIDTH = 4.6;
/** Inside-face offsets: top node on the walk, ground node at the stair foot. */
export const STAIR_TOP_INSET = 1.2;
export const STAIR_GROUND_INSET = 11;

/**
 * Derive walkable segments from wall/gate features. Long curtains split
 * into ~26m segments; the gate becomes a gatehouse segment above the
 * passage. insideZ is the fortress interior reference (objective z):
 * outward is away from it. Low field walls (label 'Stone wall') excluded.
 */
export function buildWallSegments(features: WallFeatureLike[], insideZ: number):
  { segments: WallSegment[]; stairs: StairNode[] } {
  const segments: WallSegment[] = [];
  let n = 0;
  for (const f of features) {
    if (f.kind === 'gate') {
      segments.push({
        id: `gate${n++}`, kind: 'gatehouse', cx: f.x, cz: f.z,
        ax: f.x - f.w / 2, az: f.z, bx: f.x + f.w / 2, bz: f.z,
        length: f.w, horiz: true,
        outwardFacing: insideZ < f.z ? Math.PI : 0,
        capacityMen: 48, neighbours: [],
      });
      continue;
    }
    if (f.kind !== 'wall' || (f.label || '').includes('Stone wall')) continue;
    const horiz = f.w >= f.d;
    const len = horiz ? f.w : f.d;
    const count = Math.max(1, Math.round(len / SEG_LEN));
    for (let i = 0; i < count; i++) {
      const t0 = -len / 2 + (len * i) / count, t1 = -len / 2 + (len * (i + 1)) / count;
      const mid = (t0 + t1) / 2;
      segments.push({
        id: `seg${n++}`, kind: 'curtain',
        cx: horiz ? f.x + mid : f.x, cz: horiz ? f.z : f.z + mid,
        ax: horiz ? f.x + t0 : f.x, az: horiz ? f.z : f.z + t0,
        bx: horiz ? f.x + t1 : f.x, bz: horiz ? f.z : f.z + t1,
        length: len / count, horiz,
        outwardFacing: horiz ? (insideZ < f.z ? Math.PI : 0)
          : (f.x < 0 ? -Math.PI / 2 : Math.PI / 2),
        capacityMen: Math.round((len / count) * 2.2), neighbours: [],
      });
    }
  }
  // neighbours: endpoints within 7m (covers corners and gate junctions)
  for (const a of segments) for (const b of segments) {
    if (a === b) continue;
    const ends: [number, number][] = [[a.ax, a.az], [a.bx, a.bz]];
    const bends: [number, number][] = [[b.ax, b.az], [b.bx, b.bz]];
    if (ends.some(([x, z]) => bends.some(([x2, z2]) => Math.hypot(x - x2, z - z2) < 7)))
      a.neighbours.push(b.id);
  }
  // Stairs: inside face of curtain segments ONLY. Never on the gatehouse:
  // a stair at the gate centre runs straight through the gate passage
  // (Ian screenshot, Dec 21). The gatehouse walk is reached along the wall
  // graph, so both curtain segments adjacent to a gate always get a stair
  // even when the every-other cadence would skip them; other horizontal
  // curtains keep the every-other cadence (side walls reached along walk).
  const gatehouses = segments.filter(s => s.kind === 'gatehouse');
  const gateAdjacent = new Set(gatehouses.flatMap(g => g.neighbours));
  const stairs: StairNode[] = [];
  segments.forEach((s, i) => {
    if (s.kind !== 'curtain' || !s.horiz) return;
    if (i % 2 !== 0 && !gateAdjacent.has(s.id)) return;
    // Keep the whole stair footprint clear of any gate passage on the same
    // wall line: shift along the segment, away from the gate centre, until
    // the footprint clears the passage width (plus a small margin). If the
    // segment is too short to clear it, drop the stair rather than block
    // the passage; the other gate-adjacent curtain still serves the walk.
    let x = s.cx;
    for (const g of gatehouses) {
      if (Math.abs(s.cz - g.cz) > 7) continue; // different wall line
      const clear = g.length / 2 + STAIR_WIDTH / 2 + 0.7;
      if (Math.abs(x - g.cx) >= clear) continue;
      const dir = x === g.cx ? (s.cx < g.cx ? -1 : 1) : Math.sign(x - g.cx);
      x = g.cx + dir * clear;
      const lo = Math.min(s.ax, s.bx) + STAIR_WIDTH / 2;
      const hi = Math.max(s.ax, s.bx) - STAIR_WIDTH / 2;
      x = Math.max(lo, Math.min(hi, x));
      if (Math.abs(x - g.cx) < g.length / 2 + STAIR_WIDTH / 2) return;
    }
    const insideSign = insideZ < s.cz ? -1 : 1;
    stairs.push({
      id: `stair${stairs.length}`, segmentId: s.id,
      topX: x, topZ: s.cz + insideSign * STAIR_TOP_INSET,
      groundX: x, groundZ: s.cz + insideSign * STAIR_GROUND_INSET,
    });
  });
  return { segments, stairs };
}

export function segmentAt(segments: WallSegment[], x: number, z: number,
  maxDist = 8): WallSegment | null {
  let best: WallSegment | null = null, bd = maxDist;
  for (const s of segments) {
    // distance point-to-centreline
    const vx = s.bx - s.ax, vz = s.bz - s.az;
    const t = Math.max(0, Math.min(1,
      ((x - s.ax) * vx + (z - s.az) * vz) / Math.max(1, vx * vx + vz * vz)));
    const d = Math.hypot(x - (s.ax + vx * t), z - (s.az + vz * t));
    if (d < bd) { bd = d; best = s; }
  }
  return best;
}

/** BFS route along the wall walk, segment ids inclusive. */
export function wallRoute(segments: WallSegment[], fromId: string, toId: string): string[] {
  if (fromId === toId) return [fromId];
  const byId = new Map(segments.map(s => [s.id, s]));
  const prev = new Map<string, string | null>([[fromId, null]]);
  const queue = [fromId];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const nb of byId.get(cur)?.neighbours ?? []) {
      if (prev.has(nb)) continue;
      prev.set(nb, cur);
      if (nb === toId) {
        const path = [nb];
        let p = cur;
        while (p) { path.unshift(p); p = prev.get(p)!; }
        return path;
      }
      queue.push(nb);
    }
  }
  return [];
}

/**
 * Sealed-gate sweep: sample both gate/wall junctions; every sample must lie
 * inside a blocking footprint (wall or gate rect). Returns leak points.
 */
export function gateLeaks(features: WallFeatureLike[]): { x: number; z: number }[] {
  const leaks: { x: number; z: number }[] = [];
  const blockers = features.filter(f => f.kind === 'wall' || f.kind === 'gate' || f.kind === 'tower');
  const inside = (x: number, z: number) => blockers.some(f =>
    Math.abs(x - f.x) <= f.w / 2 && Math.abs(z - f.z) <= f.d / 2);
  for (const g of features.filter(f => f.kind === 'gate')) {
    for (const side of [-1, 1]) {
      for (let dx = 0; dx <= 3; dx += 0.25) {
        const x = g.x + side * (g.w / 2 + dx);
        if (!inside(x, g.z)) leaks.push({ x, z: g.z });
      }
    }
  }
  return leaks;
}
