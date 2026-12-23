// movement.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import { spawnDebris, spawnParticles } from './combat';
import { G, angDiff, clamp, lerp, traitMods, type Soldier, type Unit } from './core';
import { ARTILLERY, WEAPONS, bracedFormation } from './data/weapons/index';
import { emitToast } from './contracts/events';
import { haltUnit } from './orders';
import { MAT, WALK_INNER_LIMIT, WALK_OUTER_LIMIT } from './scene';
import { WALL_H } from './sim';
import { Surface, groundH, slopeAlong, terrainField } from './terrain';
import {
  chooseRoutX, hedgeDisorder, hedgeSpeedFactor, isCrossingSurface,
  isImpassableSample, sampleAt,
  sideSlopeSpeedFactor, slopeRecoveryFactor, slopeSpeedFactor,
  surfaceSpeedFactor, terrainFatigueFactor, type MoveClass,
} from './terrain-combat';
import { rectDepth } from './woods';
import { aliveMen, formationSlots, slotWorld, unitVisible, unitWidth } from './units';
import { segmentAt } from './walls';
import * as THREE from 'three';

export function onRoad(x: number, z: number): boolean {
  return terrainField().roadClassAt(x, z) !== null;
}

export function moveClassOf(u: Unit): MoveClass {
  if (u.def.artillery) return 'artillery';
  if (u.def.mounted && !u.dismounted) return 'mounted';
  return 'foot';
}

/** Sim crossing/slope speed from the bake (Terrain Lane F, spec
 *  s3.1/s3.3/s3.4): surface factor from WATER_SPEED / ROAD_CLASS /
 *  marsh-mud wetness / canopy, sampled over the footprint (centre +
 *  front rank + flanks, so a 60m line half in marsh no longer moves
 *  at centre speed), times continuous grade via slopeAlong and the
 *  side-slope factor. Deep water at the centre is a wall (factor
 *  floor + positional guard in updateUnitMovement), at a flank it
 *  is disorder/slow, not a stop - a column on a bridge still crosses. */
export function terrainSpeedFactor(u: Unit, x: number, z: number): number {
  const field = terrainField();
  const cls = moveClassOf(u);
  const heading = u.facing;
  const fwdX = Math.sin(heading), fwdZ = -Math.cos(heading);
  const latX = Math.cos(heading), latZ = Math.sin(heading);
  const halfW = Math.min(14, unitWidth(u) / 2);
  const sampleF = (sx: number, sz: number, centre: boolean): number => {
    const s = sampleAt(field, sx, sz);
    if (isImpassableSample(s, cls)) return centre ? 0.05 : 0.35;
    return surfaceSpeedFactor(s, cls);
  };
  let f = 0.4 * sampleF(x, z, true)
    + 0.3 * sampleF(x + fwdX * 4, z + fwdZ * 4, false)
    + 0.15 * sampleF(x + fwdX * 2 + latX * halfW,
                     z + fwdZ * 2 + latZ * halfW, false)
    + 0.15 * sampleF(x + fwdX * 2 - latX * halfW,
                     z + fwdZ * 2 - latZ * halfW, false);
  // Fence/stakes crossing (destroyed-aware, feature rects).
  for (const ft of G.features) {
    if (ft.destroyed || (ft.def.kind!=='fence' && ft.def.kind!=='stakes')) continue;
    if (Math.abs(x-ft.def.x) < ft.def.w/2 && Math.abs(z-ft.def.z) < ft.def.d/2+2.5) { f *= .5; break; }
  }
  // Hedge crossing (spec s3.4): bake bank cells, centre or front
  // rank in the hedge charges the class factor (foot x0.45, cavalry
  // x0.3, guns x0.2). Indestructible, so no destroyed check.
  if (field.hedgeAt(x, z) > 0
      || field.hedgeAt(x + fwdX * 3, z + fwdZ * 3) > 0)
    f *= hedgeSpeedFactor(cls);
  // Continuous grade (spec s3.1): sampled at the front rank, not the
  // old >30%-only centre rule. Bridge decks are engineered flat.
  const centreSurface = field.surfaceAt(x, z);
  if (centreSurface !== Surface.BridgeDeck) {
    const grade = slopeAlong(x + fwdX * 3, z + fwdZ * 3, heading);
    f *= slopeSpeedFactor(grade, cls === 'mounted');
    f *= sideSlopeSpeedFactor(slopeAlong(x, z, heading + Math.PI / 2));
  }
  return Math.max(0.04, f);
}

/** Fatigue rate multiplier from ground + grade (spec s3.1/s3.3). */
export function terrainFatigueRate(u: Unit, running: boolean): number {
  const field = terrainField();
  return terrainFatigueFactor(sampleAt(field, u.x, u.z),
    slopeAlong(u.x, u.z, u.facing), running);
}

/** Deep-water wall for a moving point (unit centre or soldier):
 *  if the step lands on impassable ground for this class and the
 *  previous point was passable, slide along the bank (x-only, then
 *  z-only) or stay. Spawned/placed inside impassable ground can
 *  always leave - the guard only blocks entry. */
export function guardImpassable(m: { x: number; z: number },
                                prevX: number, prevZ: number,
                                cls: MoveClass) {
  const field = terrainField();
  const imp = (x: number, z: number) =>
    isImpassableSample(sampleAt(field, x, z), cls);
  if (!imp(m.x, m.z) || imp(prevX, prevZ)) return;
  if (!imp(m.x, prevZ)) { m.z = prevZ; return; }
  if (!imp(prevX, m.z)) { m.x = prevX; return; }
  m.x = prevX; m.z = prevZ;
}

// ---- collision: oriented feature rects, tree trunks, soldier separation ----
export const BLOCKING = new Set(['wall','building','tower','tent','supply','gate']);

/** Mounted centre clearance vs features. The old .75 let the horse body
 *  (rendered ~1.3x, muzzle ~2.5m ahead of the soldier centre, rump/tail
 *  ~1.8m behind) clip through wall faces (Ian screenshot, Dec 21). */
export const MOUNTED_FEATURE_RADIUS = 1.15;
// Oriented horse capsule samples along the facing axis: nose, centre,
// rump. A plain circle either clips the muzzle head-on or hovers metres
// off the wall side-on; samples keep the whole length out of the rect.
const HORSE_SAMPLES = [
  { along: 2.0, r: .62 },                    // muzzle reach 2.62
  { along: 0, r: MOUNTED_FEATURE_RADIUS },   // centre / flank
  { along: -1.25, r: .6 },                   // rump+tail reach 1.85
];

// Last resolved position per body, for swept entry-side push-out. A gallop
// step is small (fastest horse 5.7 m/s, slot step <= ~0.4m per 1/30s
// substep, separation push <= .32m), far under a wall's 5m depth, so a
// body cannot tunnel in one step; but slot catch-up / separation can land
// a body past a rect centreline, where min-penetration push-out would
// eject it through the far face. Remembering where it came from lets us
// push back out the entry face instead. Steps over 2.6m are teleports /
// spawns / ladder placements, not movement: no sweep for those.
const lastResolved = new WeakMap<object, {x:number;z:number}>();
function sweptPrev(m: {x:number;z:number}): {x:number;z:number} | undefined {
  const prev = lastResolved.get(m);
  if (!prev || Math.hypot(m.x - prev.x, m.z - prev.z) > 2.6) return undefined;
  return prev;
}

function resolvePointCollision(m: {x:number;z:number}, radius: number,
  checkFeatures: boolean, checkTrees: boolean,
  prev?: {x:number;z:number}) {
  for (const f of checkFeatures ? G.features : []) {
    if (f.destroyed || !BLOCKING.has(f.def.kind)) continue;
    const dx = m.x - f.def.x, dz = m.z - f.def.z;
    if (Math.abs(dx) > f.def.w/2 + radius + 2.6 ||
        Math.abs(dz) > f.def.d/2 + radius + 2.6) continue;
    const rot = f.def.rot || 0;
    const cos = Math.cos(-rot), sin = Math.sin(-rot);
    let lx = dx*cos - dz*sin, lz = dx*sin + dz*cos;
    const hx = f.def.w/2 + radius, hz = f.def.d/2 + radius;
    const inside = Math.abs(lx) < hx && Math.abs(lz) < hz;
    let resolved = false;
    if (prev) {
      const pdx = prev.x - f.def.x, pdz = prev.z - f.def.z;
      const plx = pdx*cos - pdz*sin, plz = pdx*sin + pdz*cos;
      const prevOutside = Math.abs(plx) >= hx || Math.abs(plz) >= hz;
      if (prevOutside && (lx !== plx || lz !== plz)) {
        // slab entry/exit times for the prev->current segment
        const vx = lx - plx, vz = lz - plz;
        const txa = vx ? (-hx - plx) / vx : -Infinity, txb = vx ? (hx - plx) / vx : Infinity;
        const tza = vz ? (-hz - plz) / vz : -Infinity, tzb = vz ? (hz - plz) / vz : Infinity;
        const tEnter = Math.max(Math.min(txa, txb), Math.min(tza, tzb));
        const tExit = Math.min(Math.max(txa, txb), Math.max(tza, tzb));
        // crossed the interior (not just grazed a face while sliding along it)
        const tm = (Math.max(tEnter, 0) + Math.min(tExit, 1)) / 2;
        const crossed = tEnter < tExit && tExit > 0 && tEnter < 1 &&
          Math.abs(plx + vx * tm) < hx && Math.abs(plz + vz * tm) < hz;
        if (inside || crossed) {
          // push back out the entry face, keeping the tangential slide
          const entryAxisX = tEnter > 1e-6
            ? Math.min(txa, txb) > Math.min(tza, tzb)
            : Math.abs(plx) - hx > Math.abs(plz) - hz;
          if (entryAxisX) lx = Math.sign(plx || lx || 1) * hx;
          else lz = Math.sign(plz || lz || 1) * hz;
          resolved = true;
        }
      }
    }
    if (!resolved && inside) {
      const pushX = hx - Math.abs(lx), pushZ = hz - Math.abs(lz);
      if (pushX < pushZ) lx = Math.sign(lx || 1) * hx;
      else lz = Math.sign(lz || 1) * hz;
      resolved = true;
    }
    if (resolved) {
      const c2 = Math.cos(rot), s2 = Math.sin(rot);
      m.x = f.def.x + lx*c2 - lz*s2;
      m.z = f.def.z + lx*s2 + lz*c2;
    }
  }
  // tree trunks via static spatial hash (cell 4m)
  if (!checkTrees) return;
  const tcx = Math.floor(m.x/4), tcz = Math.floor(m.z/4);
  for (let gx = tcx-1; gx <= tcx+1; gx++) for (let gz = tcz-1; gz <= tcz+1; gz++) {
    const arr = G.treeGrid.get(gx+','+gz); if (!arr) continue;
    for (const t of arr) {
      if (t.fallT > 0) continue;
      const dx = m.x - t.x, dz = m.z - t.z;
      if (Math.abs(dx) > radius + 1.2 || Math.abs(dz) > radius + 1.2) continue;
      const d2 = dx*dx + dz*dz, rr = radius + .34*t.s;
      if (d2 < rr*rr && d2 > 0.0001) {
        const d = Math.sqrt(d2);
        m.x = t.x + dx/d*rr; m.z = t.z + dz/d*rr;
      }
    }
  }
}

export function resolveFeatureCollision(m: {x:number;z:number}, radius: number, checkFeatures = true, checkTrees = true) {
  resolvePointCollision(m, radius, checkFeatures, checkTrees, sweptPrev(m));
  lastResolved.set(m, { x: m.x, z: m.z });
}

/** Mounted collision: resolve every horse-capsule sample, translating the
 *  soldier centre by each sample's correction, so nose and rump stay out
 *  of wall faces at any approach angle. */
export function resolveMountedCollision(m: {x:number;z:number}, facing: number,
  checkFeatures = true, checkTrees = true) {
  const prev = sweptPrev(m);
  const fx = Math.sin(facing), fz = -Math.cos(facing);
  const applied = { x: 0, z: 0 };
  for (let pass = 0; pass < 2; pass++) {
    for (const s of HORSE_SAMPLES) {
      const p = { x: m.x + fx * s.along, z: m.z + fz * s.along };
      const before = { ...p };
      // prev sample shifted by corrections already applied, so the swept
      // segment is the body's own movement, not movement + correction
      const prevP = prev && pass === 0
        ? { x: prev.x + fx * s.along + applied.x, z: prev.z + fz * s.along + applied.z }
        : undefined;
      resolvePointCollision(p, s.r, checkFeatures, checkTrees, prevP);
      applied.x += p.x - before.x; applied.z += p.z - before.z;
      m.x += p.x - before.x; m.z += p.z - before.z;
    }
  }
  lastResolved.set(m, { x: m.x, z: m.z });
}

// ---- melee collision framework ----
// Individual bodies, not unit rectangles: every alive man (and riderless
// horse) is a disc with a radius and an inverse mass. Contact men seek a
// ring at weapon-reach spacing around their nearest enemy; a multi-
// iteration positional solver then removes interpenetration, propagating
// push through the blob so lines bulge, deep formations shove shallow
// ones, cavalry stalls in depth and wraps around flanks, and a surrounded
// unit is engaged on every side instead of stalling against one centre.
//
// Decisions, tested in tests/collision.test.mjs:
// - Dead bodies are NOT obstacles. Corpses lie flat; men step over them.
//   Solid corpses would wall off every melee with its own dead and stall
//   pathing absurdly. The solver skips kind:'corpse' outright.
// - Riderless horses ARE soft bodies (r=.70, high inverse mass): they
//   step aside when pushed, so they read as animals in the way without
//   blocking a charge or a rout like a wall.
// - No enemy unit-centre repulsion (the old flat 7.5m): it forbade wrap
//   and surround and bounced charges off an invisible circle. Stall is
//   physical now - aggregate solver pressure opposing the unit's facing
//   drags its speed (pressureSpeedFactor), so depth/brace stall a charge
//   and a thin line lets it burst through.
//
// The block between the PURE markers has no imports and no game state so
// tests/collision.test.mjs can extract, transpile and simulate it
// directly (same reason ballistics.ts / walls.ts are pure; co-located
// here because movement/collision owns this one file).

// === PURE COLLISION CORE BEGIN ===
export interface CollisionBody {
  x: number; z: number; y?: number;
  r: number; invMass: number;
  side: string; kind: 'man' | 'horse' | 'corpse';
  weapon?: string; mounted?: boolean;
  idx: number;
  corrX: number; corrZ: number; // solver correction accumulated this call
  maxCorrection?: number;       // per-call correction budget (m)
  spread?: number;              // -1..1 tangential bias when seeking contact
  contact?: boolean;            // enemy within weapon reach (set by caller scan)
}

/** Foot disc radius. Diameter .68 < shieldwall file spacing .72 and line
 *  spacing .82 (units.ts), so a dressed formation is not born overlapping
 *  (the old .38 made every shieldwall man interpenetrate his neighbours). */
export const FOOT_RADIUS = .34;
/** Horse disc radius. Diameter 1.60 < mounted file spacing 1.7. */
export const MOUNTED_RADIUS = .80;
/** Riderless horse: smaller, and yields readily (see invMassFor). */
export const RIDERLESS_HORSE_RADIUS = .70;

/** Centre-to-centre fighting spacing a weapon wants, metres. Spear/pike
 *  holds men off, gladius/short sword works chest-to-chest, lance longest
 *  of all (but only until the charge stalls and swords come out - combat
 *  owner's call; spacing follows the weapon it reports). */
export function weaponReach(weapon: string | undefined, mounted = false): number {
  switch (weapon) {
    case 'lance': return 2.05;
    case 'spear': return 1.55;
    case 'falx': case 'axe': return 1.28;
    case 'musket': case 'rifle': case 'handgun': return 1.32; // bayonet fencing
    case 'sword': return mounted ? 1.5 : .98;
    case 'club': return .92;
    case 'bow': case 'crossbow': return .9; // caught in melee, no reach weapon
    default: return 1.0;
  }
}

/** Desired centre spacing for a fighting pair: weighted toward the longer
 *  weapon (the spearman mostly keeps his distance, the swordsman still
 *  closes part of it), never inside body contact. */
export function contactDistance(a: CollisionBody, b: CollisionBody): number {
  const ra = weaponReach(a.weapon, a.mounted), rb = weaponReach(b.weapon, b.mounted);
  const reach = .65 * Math.max(ra, rb) + .35 * Math.min(ra, rb);
  return Math.max(a.r + b.r + .04, reach);
}

/** Inverse mass = how easily a body is shoved. A horse at speed ploughs;
 *  braced shieldwall/square/schiltron foot barely gives; routing men are
 *  bowled over; a riderless horse steps aside. */
export function invMassFor(o: {
  kind?: string; mounted?: boolean; formation?: string;
  routing?: boolean; speedNow?: number;
}): number {
  if (o.kind === 'horse') return 2.6;
  if (o.kind === 'corpse') return 0;
  if (o.mounted) {
    const momentum = Math.max(1, (o.speedNow ?? 0) / 3.1); // charge ploughs
    return .2 / momentum;
  }
  let im = 1;
  const f = o.formation;
  if (f === 'shieldwall' || f === 'square' || f === 'schiltron' || f === 'testudo') im = .42;
  else if (f === 'column') im = .8;
  else if (f === 'loose') im = 1.2;
  if (o.routing) im = 1.5;
  return im;
}

export interface OverlapStats {
  men: number; pairs: number; severe: number;
  maxOverlap: number; interpenetrating: number; pctInterpenetrating: number;
}

/** Measurable interpenetration: pairs closer than body contact, severe =
 *  centres inside half the contact distance, % of men overlapped by >2cm. */
export function overlapStats(bodies: CollisionBody[]): OverlapStats {
  const live = bodies.filter(b => b.kind !== 'corpse');
  const cell = 2.6, grid = new Map<number, CollisionBody[]>();
  for (const b of live) {
    const k = (Math.floor(b.x / cell) + 200) * 1000 + (Math.floor(b.z / cell) + 200);
    const arr = grid.get(k); if (arr) arr.push(b); else grid.set(k, [b]);
  }
  let pairs = 0, severe = 0, maxOverlap = 0;
  const bad = new Set<number>();
  for (const b of live) {
    const cx = Math.floor(b.x / cell), cz = Math.floor(b.z / cell);
    for (let gx = cx - 1; gx <= cx + 1; gx++) for (let gz = cz - 1; gz <= cz + 1; gz++) {
      const arr = grid.get((gx + 200) * 1000 + (gz + 200)); if (!arr) continue;
      for (const n of arr) {
        if (n.idx <= b.idx) continue;
        if (Math.abs((b.y ?? 0) - (n.y ?? 0)) > 2.5) continue; // wall walk vs ground
        const d = Math.hypot(n.x - b.x, n.z - b.z), rr = b.r + n.r;
        if (d >= rr) continue;
        pairs++; maxOverlap = Math.max(maxOverlap, rr - d);
        if (d < rr * .5) severe++;
        if (rr - d > .02) { bad.add(b.idx); bad.add(n.idx); }
      }
    }
  }
  const men = live.filter(b => b.kind === 'man').length;
  return { men, pairs, severe, maxOverlap,
    interpenetrating: bad.size,
    pctInterpenetrating: men ? bad.size / men * 100 : 0 };
}

/** Positional separation solver (Gauss-Seidel projection, spatial hash).
 *  Iterations are the push-propagation mechanism: a shove at the contact
 *  line travels rank to rank within one call, so the blob bulges instead
 *  of the front rank absorbing everything and interpenetrating. Each
 *  body has a per-call correction budget so nothing teleports; a body
 *  that exhausts its budget hands its share to the other body. Coincident
 *  men (the old solver skipped d~0 forever - a permanent stall) split
 *  along a deterministic direction. Corpses never participate. */
export function solveSeparation(bodies: CollisionBody[],
  opts: { iterations?: number; maxCorrection?: number } = {}): OverlapStats {
  const iterations = opts.iterations ?? 4;
  const live = bodies.filter(b => b.kind !== 'corpse');
  for (const b of live) { b.corrX = 0; b.corrZ = 0; }
  const cell = 2.6;
  for (let it = 0; it < iterations; it++) {
    const grid = new Map<number, CollisionBody[]>();
    for (const b of live) {
      const k = (Math.floor(b.x / cell) + 200) * 1000 + (Math.floor(b.z / cell) + 200);
      const arr = grid.get(k); if (arr) arr.push(b); else grid.set(k, [b]);
    }
    let any = false;
    for (const b of live) {
      const cx = Math.floor(b.x / cell), cz = Math.floor(b.z / cell);
      for (let gx = cx - 1; gx <= cx + 1; gx++) for (let gz = cz - 1; gz <= cz + 1; gz++) {
        const arr = grid.get((gx + 200) * 1000 + (gz + 200)); if (!arr) continue;
        for (const n of arr) {
          if (n.idx <= b.idx) continue;
          if (Math.abs((b.y ?? 0) - (n.y ?? 0)) > 2.5) continue;
          let dx = n.x - b.x, dz = n.z - b.z;
          const rr = b.r + n.r;
          const d2 = dx * dx + dz * dz;
          if (d2 >= (rr - .002) * (rr - .002)) continue;
          const d = Math.sqrt(d2);
          let ux: number, uz: number, overlap: number;
          if (d < 1e-4) { // coincident: deterministic split, never stall
            // The split direction must be a UNIT vector: the old code set
            // dx=cos(a) with d=1e-4, so ux=dx/d was ~10000x and men were
            // flung kilometres in one call (square/schiltron corner men
            // spawn coincident, so this fired at battle start).
            const a = ((b.idx * 73856093) ^ (n.idx * 19349663)) % 628 / 100;
            ux = Math.cos(a); uz = Math.sin(a); overlap = rr;
          } else {
            ux = dx / d; uz = dz / d; overlap = rr - d;
          }
          const wSum = b.invMass + n.invMass;
          if (wSum <= 0) continue;
          let moveB = overlap * b.invMass / wSum;
          let moveN = overlap * n.invMass / wSum;
          // per-call budgets: exhausted body hands its share across
          const budgetB = (b.maxCorrection ?? opts.maxCorrection ?? .6) - Math.sqrt(b.corrX * b.corrX + b.corrZ * b.corrZ);
          const budgetN = (n.maxCorrection ?? opts.maxCorrection ?? .6) - Math.sqrt(n.corrX * n.corrX + n.corrZ * n.corrZ);
          if (moveB > budgetB) { moveN += moveB - Math.max(0, budgetB); moveB = Math.max(0, budgetB); }
          if (moveN > budgetN) { moveB += moveN - Math.max(0, budgetN); moveN = Math.max(0, budgetN); }
          moveB = Math.min(moveB, Math.max(0, budgetB));
          moveN = Math.min(moveN, Math.max(0, budgetN));
          if (moveB <= 0 && moveN <= 0) continue;
          any = true;
          b.x -= ux * moveB; b.z -= uz * moveB; b.corrX -= ux * moveB; b.corrZ -= uz * moveB;
          n.x += ux * moveN; n.z += uz * moveN; n.corrX += ux * moveN; n.corrZ += uz * moveN;
        }
      }
    }
    if (!any) break;
  }
  return overlapStats(bodies);
}

/** One step of contact seeking: move to the weapon-reach ring around the
 *  nearest enemy, arriving gently (no overshoot into interpenetration),
 *  backing out if crushed inside it, with a small tangential drift so
 *  several attackers spread around a defender instead of stacking on one
 *  point. Routing enemies are closed on tighter (cut down from behind). */
export function seekContactStep(man: CollisionBody, enemy: CollisionBody,
  dt: number, maxSpeed: number, enemyRouting = false,
  ally?: CollisionBody): { x: number; z: number; dist: number; desired: number } {
  const dx = enemy.x - man.x, dz = enemy.z - man.z;
  const dist = Math.hypot(dx, dz) || 1e-4;
  const desired = contactDistance(man, enemy) * (enemyRouting ? .82 : 1);
  const ux = dx / dist, uz = dz / dist;
  const gap = dist - desired;
  let step: number;
  if (gap > 0) {
    step = Math.min(gap, maxSpeed * dt * Math.max(enemyRouting ? .55 : .16, Math.min(1, gap / 1.1)));
    // Never seek-step inside body contact: between 10Hz separation solves
    // a fast seeker (and his target closing too) could transiently
    // interpenetrate by ~20cm. The ring is the floor, bodies are the wall.
    step = Math.min(step, Math.max(0, dist - (man.r + enemy.r + .03)));
  } else step = Math.max(gap, -maxSpeed * .55 * dt); // crushed: give ground slowly, solver does the rest
  let x = man.x + ux * step, z = man.z + uz * step;
  if (Math.abs(gap) < 1.6 && man.spread) {
    const tang = man.spread * .15 * dt * Math.max(0, 1 - Math.abs(gap) / 1.6);
    x += -uz * tang; z += ux * tang;
  }
  // Two seekers converging on one enemy must not step through each other
  // between solves (the worst transient overlap was own-side, .20m).
  if (ally) {
    // Cap the step so it does not worsen ally overlap (already-compressed
    // men may still creep apart / along), never a hard freeze.
    const rr = man.r + ally.r;
    const d0 = Math.hypot(ally.x - man.x, ally.z - man.z);
    const floor = Math.min(rr, d0) - .005;
    let scale = 1;
    while (scale > .25 && Math.hypot(ally.x - (man.x + (x - man.x) * scale),
        ally.z - (man.z + (z - man.z) * scale)) < floor) scale -= .25;
    x = man.x + (x - man.x) * scale; z = man.z + (z - man.z) * scale;
  }
  return { x, z, dist, desired };
}

/** Charge/advance drag from aggregate contact pressure: oppVel is the
 *  mean solver correction opposing the unit's facing, m/s. A thin line
 *  barely registers; a deep braced block pushes back as fast as the
 *  charge advances and the unit stalls physically, then wraps. */
export function pressureSpeedFactor(oppVel: number, speed: number): number {
  if (oppVel <= 0) return 1;
  return Math.max(.12, Math.min(1, 1 - oppVel / Math.max(1.2, speed * 1.15)));
}

/** Overhang fold (footage clip 4, INFANTRY_DEPTH_EVAL): a wide unit in
 *  melee with a narrow one must not leave its wing files dressed in
 *  empty air 10-19m past the enemy flank. Men beyond the enemy
 *  half-width get a target on the enemy footprint perimeter - edge
 *  files take the front flank, farther files walk deeper along the
 *  flank face, wing tips come around the rear corner and across the
 *  rear face - so the line visibly curls into a U and contactMen
 *  (who combat/morale read) reflects frontage, not just headcount.
 *  Pure: frame/target/step here, game wiring in updateUnitMovement,
 *  acceptance sim in tests/overhang-fold.test.mjs. */
export interface FoldFrame {
  cx: number; cz: number;                 // enemy men centroid
  rightX: number; rightZ: number;         // enemy local +lat axis
  fwdX: number; fwdZ: number;             // enemy local +dep axis, toward the attacker (front)
  halfWidth: number;                      // robust enemy half frontage, m
  front: number; rear: number;            // robust dep extremes rel centroid (front > rear)
  depth: number;                          // front - rear
}
export interface FoldTarget {
  x: number; z: number; lat: number; dep: number;
  side: -1 | 1; rear: boolean;            // rear = target is on/behind the rear face
}

function foldQuantile(sorted: number[], q: number): number {
  if (!sorted.length) return 0;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.floor(q * sorted.length)));
  return sorted[i];
}

/** Enemy footprint frame from its alive men. Extremes are robust
 *  quantiles, not max: one enemy man seeking out past his flank must
 *  not inflate the half-width and switch the fold off, and the frame
 *  must not jump as flank men die. Front is whichever dep extreme
 *  faces the attacker, so the fold wraps the footprint actually being
 *  fought, whatever the slot/facing convention that placed the men. */
export function foldFrameFor(enemyMen: { x: number; z: number }[],
  enemyFacing: number, attackerX: number, attackerZ: number): FoldFrame | null {
  if (enemyMen.length < 6) return null;
  let cx = 0, cz = 0;
  for (const m of enemyMen) { cx += m.x; cz += m.z; }
  cx /= enemyMen.length; cz /= enemyMen.length;
  const rightX = Math.cos(enemyFacing), rightZ = Math.sin(enemyFacing);
  let fwdX = Math.sin(enemyFacing), fwdZ = -Math.cos(enemyFacing);
  if ((attackerX - cx) * fwdX + (attackerZ - cz) * fwdZ < 0) { fwdX = -fwdX; fwdZ = -fwdZ; }
  const absLat: number[] = [], deps: number[] = [];
  for (const m of enemyMen) {
    const dx = m.x - cx, dz = m.z - cz;
    absLat.push(Math.abs(dx * rightX + dz * rightZ));
    deps.push(dx * fwdX + dz * fwdZ);
  }
  absLat.sort((a, b) => a - b); deps.sort((a, b) => a - b);
  const halfWidth = foldQuantile(absLat, .92) + .25;
  const front = foldQuantile(deps, .95), rear = foldQuantile(deps, .05);
  return { cx, cz, rightX, rightZ, fwdX, fwdZ,
    halfWidth, front, rear, depth: Math.max(1, front - rear) };
}

export function foldLocal(frame: FoldFrame, x: number, z: number): { lat: number; dep: number } {
  const dx = x - frame.cx, dz = z - frame.cz;
  return { lat: dx * frame.rightX + dz * frame.rightZ,
    dep: dx * frame.fwdX + dz * frame.fwdZ };
}
export function foldWorld(frame: FoldFrame, lat: number, dep: number): { x: number; z: number } {
  return { x: frame.cx + lat * frame.rightX + dep * frame.fwdX,
    z: frame.cz + lat * frame.rightZ + dep * frame.fwdZ };
}

/** Gate + frame in one call: fold only on a clear frontage overhang
 *  (own span projected on the enemy lat axis beats the enemy span by
 *  35% + 2m) with the two frontages actually overlapping. Wide-vs-wide
 *  and narrow-vs-narrow (span ratio ~1) return null and keep the old
 *  seek/slot behaviour exactly; a pure flank/rear attack (no lat
 *  overlap) also returns null - normal contact seeking already owns it.
 *  dressedSpan is the caller's formation width: the gate must read the
 *  dressed frontage, not the live span, or the fold self-extinguishes -
 *  a successful wrap shrinks the live span to the enemy's, the gate
 *  closes, and non-contact wing men walk back to their dressed slots
 *  (measured: 32x3 vs 16x6 span fully rebounded to dressed by +20s). */
export function overhangFoldFrame(ownMen: { x: number; z: number }[],
  enemyMen: { x: number; z: number }[], enemyFacing: number,
  ownX: number, ownZ: number, dressedSpan?: number): FoldFrame | null {
  const frame = foldFrameFor(enemyMen, enemyFacing, ownX, ownZ);
  if (!frame || ownMen.length < 6) return null;
  const lats = ownMen.map(m => foldLocal(frame, m.x, m.z).lat).sort((a, b) => a - b);
  const ownLo = foldQuantile(lats, .04), ownHi = foldQuantile(lats, .96);
  const ownSpan = dressedSpan ?? (ownHi - ownLo), enemySpan = frame.halfWidth * 2;
  if (ownSpan < enemySpan * 1.35 + 2) return null;
  if (ownHi < -frame.halfWidth || ownLo > frame.halfWidth) return null; // no frontage overlap
  return frame;
}

/** Perimeter target for one overhang man, or null if he is inside the
 *  enemy frontage (normal contact seek owns him). How far past the
 *  flank his DRESSED file stands maps to how far around the perimeter
 *  he aims: edge files -> front flank, mid wing -> flank face, wing
 *  tips -> rear corner and across the rear face (second row behind it
 *  if the wing is longer than flank + rear). dressedLat is his slot's
 *  lat in the enemy frame; it must not be his live lat, or the target
 *  collapses back to the front corner as soon as he reaches the flank
 *  face (|lat| ~ halfWidth + reach reads as a barely-overhanging edge
 *  file) and nobody ever reaches the rear - measured 0 men at the rear
 *  at +20s with live-lat targets. alongOffset queues rear ranks /
 *  jittered men along the perimeter instead of stacking every rank of
 *  a file on one point. Targets sit one weapon-reach outside the
 *  footprint faces, i.e. exactly where contactMen counts him. */
export function overhangFoldTarget(man: { x: number; z: number }, frame: FoldFrame,
  opts: { reach?: number; spacing?: number; alongOffset?: number;
    dressedLat?: number } = {}): FoldTarget | null {
  const reach = opts.reach ?? .98, spacing = opts.spacing ?? .82;
  const lat = opts.dressedLat ?? foldLocal(frame, man.x, man.z).lat;
  const over = Math.abs(lat) - frame.halfWidth;
  if (over < .55) return null;
  const side: -1 | 1 = lat >= 0 ? 1 : -1;
  // Perimeter targets are packed slightly tighter than dressed file
  // spacing (.95): the queue behind compresses the ring toward body
  // spacing, which is how a real wrap puts more men in contact than
  // the defender's perimeter file count, without collapsing to a blob
  // at the front corner (measured: .8 underfills the rear, 1.05
  // spreads targets past the rear face into a second row).
  const along = Math.max(0, (over - .55) * .95 + (opts.alongOffset ?? 0));
  const flankRun = frame.depth + reach * .6;
  let tLat: number, tDep: number, rear = false;
  if (along <= flankRun) {
    tLat = side * (frame.halfWidth + reach);
    tDep = frame.front + reach * .35 - along;
  } else {
    rear = true;
    const past = along - flankRun;
    if (past <= frame.halfWidth * 2) {
      tDep = frame.rear - reach;
      tLat = side * (frame.halfWidth - past);
    } else { // rear face full: second row behind it, folding back out
      const past2 = past - frame.halfWidth * 2;
      tDep = frame.rear - reach - spacing;
      tLat = side * Math.min(frame.halfWidth, past2 - frame.halfWidth);
    }
  }
  const w = foldWorld(frame, tLat, tDep);
  return { x: w.x, z: w.z, lat: tLat, dep: tDep, side, rear };
}

/** One step toward a fold target. Rear-face targets route via the
 *  rear corner on the man's own side: the straight line from a wing
 *  tip to the rear face cuts through the enemy block, and shoving
 *  through its ranks is interpenetration, not a wrap. Flank targets
 *  are safe straight (both endpoints outside the flank face). Arrival
 *  eases off; the ally cap mirrors seekContactStep so two folders
 *  converging between 10Hz solves do not step through each other. */
export function foldStep(man: CollisionBody, target: FoldTarget, frame: FoldFrame,
  dt: number, maxSpeed: number, ally?: CollisionBody):
  { x: number; z: number; dist: number; viaCorner: boolean } {
  const reach = Math.abs(target.lat) - frame.halfWidth > .2
    ? Math.abs(target.lat) - frame.halfWidth : .98;
  let tx = target.x, tz = target.z, viaCorner = false;
  if (target.rear) {
    const { lat, dep } = foldLocal(frame, man.x, man.z);
    if (dep > frame.rear - reach * .5 && Math.abs(lat) > frame.halfWidth) {
      const corner = foldWorld(frame,
        target.side * (frame.halfWidth + reach), frame.rear - reach);
      if (Math.hypot(corner.x - man.x, corner.z - man.z) > .8) {
        tx = corner.x; tz = corner.z; viaCorner = true;
      }
    }
  }
  const dx = tx - man.x, dz = tz - man.z;
  const dist = Math.hypot(dx, dz) || 1e-4;
  const ease = viaCorner ? 1 : Math.max(.25, Math.min(1, dist / 1.4));
  const step = Math.min(dist, maxSpeed * dt * ease);
  let x = man.x + dx / dist * step, z = man.z + dz / dist * step;
  if (ally) {
    const rr = man.r + ally.r;
    const d0 = Math.hypot(ally.x - man.x, ally.z - man.z);
    const floor = Math.min(rr, d0) - .005;
    let scale = 1;
    while (scale > .25 && Math.hypot(ally.x - (man.x + (x - man.x) * scale),
        ally.z - (man.z + (z - man.z) * scale)) < floor) scale -= .25;
    x = man.x + (x - man.x) * scale; z = man.z + (z - man.z) * scale;
  }
  return { x, z, dist, viaCorner };
}

/** Friendly unit-centre avoidance (formations shoulder aside instead of
 *  passing through each other). Pure so tests/idle-circles.test.mjs can
 *  simulate it exactly as applySeparation runs it.
 *
 *  ROOT CAUSE of the Agincourt idle circles (Ian, Dec 22): the old inline
 *  push gave a `+perp*1.15 - u*.25` and b `-perp*1.15 - u*.25` (b's radial
 *  term had the wrong sign - toward a, not away). In the relative frame
 *  the radial terms cancel exactly and the tangential terms add, so the
 *  separation vector purely ROTATED at constant length: any friendly
 *  pair inside minD orbited each other forever at up to ~4 m/s, never
 *  resolving. Agincourt spawns Henry 7m behind the Centre Battle with
 *  minD floored at 9m, so it fired at t=0 with no command, then the
 *  orbiting pair drifted into neighbours and chained.
 *
 *  Fix, three parts:
 *  - Radial separation is truly radial (a away from b, b away from a),
 *    split by mobility, so overlap shrinks monotonically and settles.
 *  - Two idle units are never pushed at all: a deployment is authored
 *    (general behind the line, echelon behind a wing) and men-level
 *    separation already keeps bodies apart. No command, no motion.
 *  - Passage of lines: a unit that is actually closing on a friendly
 *    sidesteps to its OWN right (facing-based, so head-on units step
 *    opposite ways in world space and relative lateral separation
 *    grows) while the radial term fades, instead of the old
 *    separation-perpendicular shear that orbited. An idle unit is an
 *    anchor (low mobility): the mover does the avoiding. The one
 *    exception is an unstoppable router (active, mobility 0): the idle
 *    unit steps aside out of his path.
 *  active = has an order/destination, is routing, or is already moving.
 *  mobility = 0 routing (never pushed), 1 active, .08 idle anchor. */
export interface FriendlyBody {
  x: number; z: number; vx: number; vz: number; facing: number;
  mobility: number; active: boolean;
}
export function friendlyAvoidanceStep(a: FriendlyBody, b: FriendlyBody,
  minD: number, dt: number): { ax: number; az: number; bx: number; bz: number } {
  const zero = { ax: 0, az: 0, bx: 0, bz: 0 };
  if (dt <= 0) return zero;
  let dx = b.x - a.x, dz = b.z - a.z;
  let d = Math.hypot(dx, dz);
  // A routing unit is a dissolving crowd, not a dressed block: its centre
  // bubble shrinks so friendlies step aside a few metres instead of being
  // snowploughed ahead of it at full minD.
  const unstoppable = (a.active && a.mobility === 0) || (b.active && b.mobility === 0);
  const overlap = minD * (unstoppable ? .55 : 1) - d;
  if (overlap <= 0) return zero;
  if (!a.active && !b.active) return zero; // authored deployment: hold still
  if (d < .01) { // coincident centres: split along a's right, deterministic
    dx = Math.cos(a.facing) * .01; dz = Math.sin(a.facing) * .01; d = .01;
  }
  const ux = dx / d, uz = dz / d;
  // Closing speed along the centre line (a toward b plus b toward a).
  const closing = (a.vx - b.vx) * ux + (a.vz - b.vz) * uz;
  const headOn = Math.max(0, Math.min(1, closing / 2.5));
  // Radial separation: exponential settle, capped; fades when head-on so
  // passage is a sidestep, not a bounce back along the line of march.
  // Against a router the radial term is nearly all snowplough (it pushes
  // the idle unit ahead of him); the sidestep below does the clearing.
  const sepRate = Math.min(overlap * 1.8, 2.6) * (1 - .75 * headOn) *
    (unstoppable ? .25 : 1);
  const sep = Math.min(overlap, sepRate * dt);
  const mobSum = a.mobility + b.mobility;
  const shareA = mobSum > 0 ? a.mobility / mobSum : .5;
  let ax = -ux * sep * shareA, az = -uz * sep * shareA;
  let bx = ux * sep * (1 - shareA), bz = uz * sep * (1 - shareA);
  // Lateral sidestep, own right = (cos facing, sin facing) (slotWorld's
  // local +x). Only a closing unit steps; an idle unit steps only to
  // clear an unstoppable router, away from his line of flight.
  const latRate = Math.min(overlap * 2.2, 3.2) * headOn;
  if (latRate > 0) {
    const lat = latRate * dt;
    const stepAside = (self: FriendlyBody, other: FriendlyBody) => {
      if (self.active && self.mobility > 0)
        return { x: Math.cos(self.facing) * lat, z: Math.sin(self.facing) * lat };
      if (!self.active && other.active && other.mobility === 0) {
        // perpendicular to the router's velocity, signed away from him
        const sp = Math.hypot(other.vx, other.vz) || 1;
        let px = -other.vz / sp, pz = other.vx / sp;
        if (px * (self.x - other.x) + pz * (self.z - other.z) < 0) { px = -px; pz = -pz; }
        return { x: px * lat, z: pz * lat };
      }
      return { x: 0, z: 0 };
    };
    const la = stepAside(a, b), lb = stepAside(b, a);
    ax += la.x; az += la.z; bx += lb.x; bz += lb.z;
  }
  // Per-unit correction budget, same spirit as the men solver: a hitch
  // in dt must not teleport a formation centre.
  const cap = 3.2 * dt + .02;
  const capVec = (x: number, z: number) => {
    const m = Math.hypot(x, z);
    return m > cap ? { x: x / m * cap, z: z / m * cap } : { x, z };
  };
  const ca = capVec(ax, az), cb = capVec(bx, bz);
  return { ax: ca.x, az: ca.z, bx: cb.x, bz: cb.z };
}
// === PURE COLLISION CORE END ===

export function soldierRadius(u: Unit): number {
  return u.def.mounted ? MOUNTED_RADIUS : FOOT_RADIUS;
}

// ---- wall walk: keep on-wall soldiers on the slab (scene.ts WALK_*) ----
// A man on the walk is INSIDE the wall/gate feature rect by design, so
// feature collision must not run on him: it used to eject men (and the
// unit centre) to rect edge + radius, i.e. past the slab edge, leaving
// archers floating beside the wall at WALL_H (Ian's screenshot).
export function onWalk(u: Unit): boolean { return u.onWall || u.wallBlend > .5; }

interface WallWalkFrame { cx: number; cz: number; outX: number; outZ: number }
function wallWalkFrame(u: Unit): WallWalkFrame | null {
  const seg = G.wallSegments.find(s => s.id === u.wallSeg)
    ?? segmentAt(G.wallSegments, u.x, u.z, 30);
  if (!seg) return null;
  // outwardFacing is a game facing (0=north/-z, PI=south/+z)
  return { cx: seg.cx, cz: seg.cz,
    outX: Math.sin(seg.outwardFacing), outZ: -Math.cos(seg.outwardFacing) };
}
/** Signed offset from the walk centreline, positive toward the parapet. */
function walkOffset(fr: WallWalkFrame, x: number, z: number): number {
  return (x - fr.cx) * fr.outX + (z - fr.cz) * fr.outZ;
}
/** Hard-clamp a point's walk offset onto the slab (separation drift). */
function clampToWalk(fr: WallWalkFrame, m: {x:number;z:number}) {
  const o = walkOffset(fr, m.x, m.z);
  const c = clamp(o, -WALK_INNER_LIMIT, WALK_OUTER_LIMIT);
  if (c !== o) { m.x += fr.outX * (c - o); m.z += fr.outZ * (c - o); }
}

// ---- contact cache / pressure (combat contract) ----
// Refreshed by applySeparation (10Hz). Combat owner: use unitContactInfo
// instead of centre-distance contact + min(men,34) grind cap - contactMen
// is who is actually within weapon reach, so a surrounded unit takes
// losses from every side within seconds and rear ranks only count as
// they feed in. pressure is aggregate push opposing the unit's facing.
export interface UnitContactInfo {
  contactMen: number; pressure: number;
  centroidX: number; centroidZ: number; // where the fighting is (flank read)
}
const contactInfoState = new WeakMap<Unit, UnitContactInfo>();
export function unitContactInfo(u: Unit): UnitContactInfo {
  return contactInfoState.get(u) || { contactMen: 0, pressure: 0, centroidX: u.x, centroidZ: u.z };
}
const nearestEnemyState = new WeakMap<Soldier, { enemy: Soldier; dist: number }>();
const nearestAllyState = new WeakMap<Soldier, Soldier>();
let lastStats: OverlapStats = { men: 0, pairs: 0, severe: 0, maxOverlap: 0, interpenetrating: 0, pctInterpenetrating: 0 };
/** Latest measurable interpenetration (debug/QA contract). */
export function lastCollisionStats(): OverlapStats { return lastStats; }

/** Overhang-fold context for one unit this tick, or null. Foot only:
 *  cavalry wrap is the charge-stall mechanism (combat), braced shapes
 *  (square/shieldwall/testudo/schiltron) hold their faces by design,
 *  and a routing enemy is pursued, not enveloped. The enemy is the
 *  ordered target when valid, else the nearest enemy centre - engaged
 *  with no target (defender caught in melee) folds too. Wings start
 *  curling once the frontages are close (centroid dep gap < 12m), not
 *  during the dressed approach: footage shows the line straight until
 *  contact, dissolution/wrap after it. */
function foldFrameForUnit(u: Unit): FoldFrame | null {
  if (u.def.mounted || u.def.artillery || u.state === 'routing' || u.onWall) return null;
  const f = u.formation;
  if (f === 'square' || f === 'schiltron' || f === 'testudo' || f === 'shieldwall') return null;
  if (!(u.engaged || u.order === 'melee' || (u.order === 'attack' && !u.def.missile))) return null;
  let enemy: Unit | null = null;
  const valid = (e: Unit | null): e is Unit => !!e && e.side !== u.side &&
    !e.def.mounted && !e.def.artillery && !e.onWall &&
    e.state !== 'routing' && e.state !== 'destroyed' && e.state !== 'escaped';
  if (valid(u.target)) enemy = u.target;
  else {
    let bestD = 34;
    for (const e of G.units) {
      if (!valid(e)) continue;
      const d = Math.hypot(e.x - u.x, e.z - u.z);
      if (d < bestD) { bestD = d; enemy = e; }
    }
  }
  if (!enemy) return null;
  const ownMen = u.men.filter(m => m.alive);
  const enemyMen = enemy.men.filter(m => m.alive);
  const frame = overhangFoldFrame(ownMen, enemyMen, enemy.facing, u.x, u.z, unitWidth(u));
  if (!frame) return null;
  const ownDep = foldLocal(frame, u.x, u.z).dep;
  if (ownDep - frame.front > 12) return null; // still closing dressed
  return frame;
}

interface BodyRef { body: CollisionBody; man?: Soldier; horse?: RiderlessHorse; unit: Unit }

export function applySeparation(dt: number) {
  // Build one body per alive man plus riderless horses. Dead men are not
  // bodies at all (decision above: corpses are stepped over, never move).
  const refs: BodyRef[] = [];
  const bodies: CollisionBody[] = [];
  let idx = 0;
  for (const u of G.units) {
    if (u.state === 'destroyed' || u.state === 'escaped') continue;
    for (const m of u.men) {
      if (!m.alive) continue;
      const body: CollisionBody = {
        x: m.x, z: m.z, y: m.y, r: soldierRadius(u),
        invMass: invMassFor({ mounted: u.def.mounted, formation: u.formation,
          routing: u.state === 'routing', speedNow: u.speedNow }),
        side: u.side, kind: 'man', weapon: u.def.weapon, mounted: !!u.def.mounted,
        idx: idx++, corrX: 0, corrZ: 0,
        maxCorrection: u.def.mounted ? .85 : .6,
        spread: (hash01(m.phase * 53.7 + u.id * 3.1) - .5) * 2,
      };
      bodies.push(body); refs.push({ body, man: m, unit: u });
    }
    if (u.def.mounted && !u.dismounted) {
      for (const m of u.men) {
        const h = riderlessHorse(m);
        if (!h) continue;
        const body: CollisionBody = {
          x: h.x, z: h.z, y: groundH(h.x, h.z), r: RIDERLESS_HORSE_RADIUS,
          invMass: invMassFor({ kind: 'horse' }), side: u.side, kind: 'horse',
          mounted: true, idx: idx++, corrX: 0, corrZ: 0, maxCorrection: .5,
        };
        bodies.push(body); refs.push({ body, horse: h, unit: u });
      }
    }
  }
  // Nearest-enemy + contact scan (hash cell 2.6, 5x5 cells covers the
  // 6.5m mounted seek radius). Feeds contact seeking in updateUnitMovement
  // and the combat contract counts.
  const cell = 2.6, grid = new Map<number, BodyRef[]>();
  for (const ref of refs) {
    const k = (Math.floor(ref.body.x / cell) + 200) * 1000 + (Math.floor(ref.body.z / cell) + 200);
    const arr = grid.get(k); if (arr) arr.push(ref); else grid.set(k, [ref]);
  }
  const perUnit = new Map<Unit, { contact: number; cx: number; cz: number; opp: number; men: number }>();
  for (const u of G.units) perUnit.set(u, { contact: 0, cx: 0, cz: 0, opp: 0, men: 0 });
  for (const ref of refs) {
    if (!ref.man) continue;
    const agg = perUnit.get(ref.unit)!; agg.men++;
    const cx = Math.floor(ref.body.x / cell), cz = Math.floor(ref.body.z / cell);
    let best: Soldier | null = null, bestD = 7;
    let bestAlly: Soldier | null = null, bestAllyD = 2.2;
    let inContact = false;
    for (let gx = cx - 2; gx <= cx + 2; gx++) for (let gz = cz - 2; gz <= cz + 2; gz++) {
      const arr = grid.get((gx + 200) * 1000 + (gz + 200)); if (!arr) continue;
      for (const other of arr) {
        if (!other.man || other.man === ref.man) continue;
        if (Math.abs((ref.body.y ?? 0) - (other.body.y ?? 0)) > 2.5) continue;
        const d = Math.hypot(other.body.x - ref.body.x, other.body.z - ref.body.z);
        if (other.unit.side === ref.unit.side) {
          if (d < bestAllyD) { bestAllyD = d; bestAlly = other.man; }
          continue;
        }
        if (d < bestD) { bestD = d; best = other.man; }
        if (!inContact && d < contactDistance(ref.body, other.body) + .35) inContact = true;
      }
    }
    if (best) nearestEnemyState.set(ref.man, { enemy: best, dist: bestD });
    else nearestEnemyState.delete(ref.man);
    if (bestAlly) nearestAllyState.set(ref.man, bestAlly);
    else nearestAllyState.delete(ref.man);
    ref.body.contact = inContact;
    if (inContact) { agg.contact++; agg.cx += ref.body.x; agg.cz += ref.body.z; }
  }
  lastStats = solveSeparation(bodies, { iterations: 6 });
  // Copy corrections back, respecting walls / walk slab / features.
  for (const ref of refs) {
    const { body } = ref;
    const moved = Math.hypot(body.corrX, body.corrZ);
    const agg = perUnit.get(ref.unit)!;
    if (ref.man) {
      const fx = Math.sin(ref.unit.facing), fz = -Math.cos(ref.unit.facing);
      agg.opp += Math.max(0, -(body.corrX * fx + body.corrZ * fz));
      if (moved < .001) continue;
      const m = ref.man;
      const prevMX = m.x, prevMZ = m.z;
      m.x = body.x; m.z = body.z;
      if (!onWalk(ref.unit))
        guardImpassable(m, prevMX, prevMZ, moveClassOf(ref.unit));
      if (onWalk(ref.unit)) {
        const fr = wallWalkFrame(ref.unit);
        if (fr) clampToWalk(fr, m);
        m.y = groundH(m.x, m.z) + WALL_H * ref.unit.wallBlend;
      } else {
        if (ref.unit.def.mounted) resolveMountedCollision(m, ref.unit.facing);
        else resolveFeatureCollision(m, soldierRadius(ref.unit));
        m.y = groundH(m.x, m.z);
      }
    } else if (ref.horse && moved >= .001) {
      ref.horse.x = body.x; ref.horse.z = body.z;
      resolveFeatureCollision(ref.horse, RIDERLESS_HORSE_RADIUS);
    }
  }
  for (const [u, agg] of perUnit) {
    contactInfoState.set(u, {
      contactMen: agg.contact,
      pressure: agg.men && dt > 0 ? agg.opp / agg.men / dt : 0,
      centroidX: agg.contact ? agg.cx / agg.contact : u.x,
      centroidZ: agg.contact ? agg.cz / agg.contact : u.z,
    });
  }
  // Friendly unit footprint avoidance only: formations shoulder each other
  // aside instead of passing through. Enemy centres are NOT repelled -
  // that flat 7.5m circle forbade wrap/surround and bounced charges;
  // individual bodies + pressure drag stall/wrap physically now.
  // The step itself is friendlyAvoidanceStep (pure core above): radial
  // separation that settles, idle pairs never pushed (authored
  // deployments hold still - the old shear push orbited them, see the
  // root-cause note there), closing units sidestep to their own right.
  const friendlyBody = (u: Unit): FriendlyBody => {
    const routing = u.state === 'routing';
    const active = routing || u.hasDest || u.order === 'attack' ||
      u.order === 'melee' || u.speedNow > .5;
    return { x: u.x, z: u.z,
      vx: Math.sin(u.facing) * u.speedNow, vz: -Math.cos(u.facing) * u.speedNow,
      facing: u.facing, mobility: routing ? 0 : active ? 1 : .08, active };
  };
  const centrePrev = new Map<Unit, { x: number; z: number }>();
  for (const u of G.units) centrePrev.set(u, { x: u.x, z: u.z });
  for (let i = 0; i < G.units.length; i++) for (let j = i + 1; j < G.units.length; j++) {
    const a = G.units[i], b = G.units[j];
    if (a.side !== b.side) continue;
    if (a.state==='destroyed'||b.state==='destroyed'||a.state==='escaped'||b.state==='escaped') continue;
    if (!aliveMen(a) || !aliveMen(b)) continue;
    const minD = Math.max(9, (unitWidth(a)+unitWidth(b))*.30);
    if (Math.hypot(b.x-a.x, b.z-a.z) < minD) {
      const s = friendlyAvoidanceStep(friendlyBody(a), friendlyBody(b), minD, dt);
      a.x += s.ax; a.z += s.az; b.x += s.bx; b.z += s.bz;
    }
  }
  for (const u of G.units) {
    const prev = centrePrev.get(u);
    if (prev && !onWalk(u)) guardImpassable(u, prev.x, prev.z, moveClassOf(u));
  }
  // gates can be forced by infantry at close quarters
  for (const f of G.features) {
    if (f.destroyed || f.def.kind !== 'gate') continue;
    const attackers = G.units.filter(u => u.state!=='routing' && u.state!=='destroyed' &&
      !u.def.mounted && !u.def.artillery && Math.hypot(u.x-f.def.x, u.z-f.def.z) < 15);
    if (attackers.length) {
      f.hp -= dt * 5 * attackers.length;
      if (G.rng() < dt*2) spawnParticles(f.def.x, groundH(f.def.x,f.def.z)+2.5, f.def.z, 3, 1, 3, 1.2, .9);
      if (f.hp <= 0) {
        f.destroyed = true; f.group.visible = false;
        spawnDebris(f.def.x, groundH(f.def.x,f.def.z)+2.5, f.def.z, 12, MAT.wood);
        emitToast('The gate is forced!', 'good');
      }
    }
  }
}

// ---- cohesion / post-impact dissolution (footage gap #4) ----
// Disorder is implicit, derived from state/engaged/recentCas (charge impact
// spikes recentCas on both sides and sets engaged, so no combat trigger or
// core field is needed) and smoothed per unit: rises fast on impact/melee/
// rout, recovers slowly only when steady and disengaged (idle or marching
// formed), so a charge aftermath stays a loose crowd for ~15s, not a
// rectangle that snaps back. Visual only: casualties/morale untouched.
const disorderState = new WeakMap<Unit, number>();
const routLanes = new WeakMap<Unit, { at: number; x: number }>();
export function unitDisorder(u: Unit): number { return disorderState.get(u) || 0; }

function disorderTarget(u: Unit): number {
  if (u.def.artillery) return 0; // crews stay at their guns
  let t: number;
  if (u.state === 'routing') t = 1;
  else if (u.engaged) t = (u.def.mounted ? .8 : .6) + Math.min(.2, u.recentCas * .04);
  else if (u.state === 'wavering') t = .45 + Math.min(.25, u.recentCas * .04);
  else t = Math.min(.45, u.recentCas * .045); // under fire loosens, formed march ~0
  // Terrain cohesion (spec s3.1/s3.2/s3.3): woods/marsh/crossing and
  // steep side/downhill slopes break formations, cavalry especially.
  if (!u.onWall && u.state !== 'routing') {
    const ground = sampleAt(terrainField(), u.x, u.z);
    if (isCrossingSurface(ground.surface)) t = Math.max(t, .55);
    else if (ground.surface === Surface.Marsh
             || ground.surface === Surface.Mud)
      t = Math.max(t, u.def.mounted ? .5 : .35);
    if (ground.canopy > 0.3)
      t = Math.max(t, u.def.mounted ? .45 : .28);
    // Hedge crossing disorder (spec s3.4): pushing through the bank
    // breaks dressing, cavalry worse; recovery is the slow reform
    // rate, so a unit that crossed arrives disordered.
    if (ground.hedge > 0)
      t = Math.max(t, hedgeDisorder(!!u.def.mounted));
    const side = Math.abs(slopeAlong(u.x, u.z, u.facing + Math.PI / 2));
    if (side > 0.12) t = Math.max(t, .22);
    if (u.def.mounted && u.speedNow > 2.6
        && slopeAlong(u.x, u.z, u.facing) < -0.18)
      t = Math.max(t, .4); // downhill gallop disorder (s3.1)
  }
  const f = u.formation;
  if (f === 'square' || f === 'shieldwall' || f === 'schiltron' || f === 'testudo') t *= .35;
  else if (f === 'column') t *= .7;
  else if (f === 'loose') t = Math.min(1, t * 1.15);
  if (u.onWall) t *= .25; // wall walk stays dressed
  return clamp(t, 0, 1);
}

function updateDisorder(u: Unit, dt: number): number {
  const cur = disorderState.get(u) || 0;
  const target = disorderTarget(u);
  let next: number;
  if (target > cur) next = cur + (target - cur) * Math.min(1, dt * (u.state === 'routing' ? 1.5 : 2.4));
  else {
    // reforming is slow work, faster standing still than on the march
    const rate = u.speedNow < .3 ? .2 : .11;
    next = Math.max(target, cur - dt * rate);
  }
  disorderState.set(u, next);
  return next;
}

// deterministic per-man seed from phase (stable for the man's whole life,
// survives slot reassignment)
const hash01 = (n: number) => { const s = Math.sin(n) * 43758.5453; return s - Math.floor(s); };

// ---- riderless horses ----
// A dead rider's horse wanders: stands a few seconds, then walks off at an
// individual heading/speed with pauses, milling within ~26m of where the
// rider fell. State lives here (movement owns positions); the dead body
// itself never moves (m.x/m.z stay frozen for the bodies branch).
// RENDER CONTRACT (integrator / dead-bodies branch): in renderMen, for a
// dead mounted man, draw the rider parts at the frozen body anchor with
// deadFacing, but draw horseBody/horseNeck/horseLegF/horseLegB/saddle at
// riderlessHorse(m) {x,z,heading,speed} (heading uses unit-facing
// convention: 0 = north/-z, rotation.y = -heading; y = groundH(x,z);
// leg swing from speed, neck down when speed ~ 0). Null until the rider
// has fallen (deadT >= 1), so the horse starts at the body.
export interface RiderlessHorse { x: number; z: number; heading: number; speed: number; anchorX: number; anchorZ: number }
interface HorseState extends RiderlessHorse { waitUntil: number; walkSpeed: number }
const horseState = new WeakMap<Soldier, HorseState>();
export function riderlessHorse(m: Soldier): RiderlessHorse | null {
  if (m.alive || !m.unit.def.mounted) return null;
  return horseState.get(m) || null;
}

function updateRiderlessHorses(u: Unit, dt: number) {
  if (!u.def.mounted || u.dismounted) return;
  for (const m of u.men) {
    if (m.alive || m.deadT < 1) continue; // rider still falling: horse stands
    let h = horseState.get(m);
    if (!h) {
      h = { x: m.x, z: m.z, anchorX: m.x, anchorZ: m.z,
        heading: u.facing + (hash01(m.phase * 91.7) - .5) * 2.4,
        speed: 0, walkSpeed: .55 + hash01(m.phase * 47.3) * .6,
        waitUntil: G.battleTime + 1 + hash01(m.phase * 13.9) * 3.5 };
      horseState.set(m, h);
      continue;
    }
    if (G.battleTime < h.waitUntil) { h.speed = 0; continue; }
    // individual turning wander with graze pauses (seeded by phase)
    const turn = Math.sin(G.battleTime * (.16 + hash01(m.phase * 7.1) * .22) + m.phase * 3.1);
    h.heading += turn * dt * .55;
    const dxa = h.anchorX - h.x, dza = h.anchorZ - h.z;
    const dAnchor = Math.hypot(dxa, dza);
    if (dAnchor > 26) { // drift back toward the battlefield, don't leave it
      const home = Math.atan2(dxa, -dza);
      h.heading += clamp(angDiff(home, h.heading), -dt * .8, dt * .8);
    }
    const grazing = Math.sin(G.battleTime * .11 + m.phase * 5.3) < -.45;
    const wantSpeed = grazing ? .06 : h.walkSpeed;
    h.speed = lerp(h.speed, wantSpeed, Math.min(1, dt * .8));
    h.x += Math.sin(h.heading) * h.speed * dt;
    h.z += -Math.cos(h.heading) * h.speed * dt;
    h.x = clamp(h.x, -232, 232); h.z = clamp(h.z, -172, 172);
    resolveFeatureCollision(h, .82);
  }
}

export function updateUnitMovement(u: Unit, dt: number) {
  updateRiderlessHorses(u, dt); // even if the unit is destroyed/escaped
  const alive = aliveMen(u);
  if (!alive || u.state === 'destroyed' || u.state === 'escaped') { u.speedNow = 0; return; }
  // --- ladders: infantry ordered beyond a wall climbs it
  if (!u.onWall && !u.def.mounted && !u.def.artillery && u.state !== 'routing') {
    const destZ = u.hasDest ? u.destZ : (u.target ? u.target.z : u.z);
    for (const f of G.features) {
      if (f.destroyed || f.def.kind !== 'wall' || (f.def.label||'').includes('Stone wall')) continue;
      const horiz = f.def.w > f.def.d;
      if (!horiz) continue;
      const nearFace = Math.abs(u.x - f.def.x) < f.def.w/2 && Math.abs(u.z - (f.def.z + f.def.d/2)) < 9 && u.z > f.def.z;
      const wantsBeyond = destZ < f.def.z - 4;
      if (nearFace && wantsBeyond && u.ladderT === 0) {
        u.ladderT = 0.0001; u.ladderX = u.x; u.ladderZ = f.def.z; u.climbed = 0;
        emitToast(`Ladders against the wall! ${u.name} climbs - one man every few seconds, defenseless.`,
          u.side===G.playerSide && !G.aiVsAi ? 'good' : 'bad');
        if (G.worldGroup) {
          const lad = new THREE.Group();
          for (const off of [-.55,.55]) {
            const rail = new THREE.Mesh(new THREE.BoxGeometry(.16,7.4,.16), MAT.woodDark);
            rail.position.set(off, 3.4, 0); lad.add(rail);
          }
          for (let i = 0; i < 9; i++) {
            const rung = new THREE.Mesh(new THREE.BoxGeometry(1.25,.13,.13), MAT.wood);
            rung.position.set(0, .6+i*.78, 0); lad.add(rung);
          }
          lad.position.set(u.x, groundH(u.x, f.def.z+f.def.d/2+1.6), f.def.z + f.def.d/2 + 1.6);
          lad.rotation.x = -.28;
          G.worldGroup.add(lad);
        }
      }
    }
  }
  if (u.ladderT > 0 && !u.onWall) {
    u.ladderT += dt;
    u.speedNow = 0;
    const menAlive = u.men.filter(m => m.alive);
    const shouldBeUp = Math.min(menAlive.length, Math.floor(u.ladderT / 1.4));
    menAlive.forEach((m, i) => {
      if (i < shouldBeUp) {
        const slot = formationSlots(u)[m.slotIdx] || {x:0,z:0};
        m.x = u.ladderX + slot.x*.55; m.z = u.ladderZ + slot.z*.4;
        m.y = groundH(m.x,m.z) + WALL_H;
      } else if (i === shouldBeUp) {
        const frac = (u.ladderT % 1.4) / 1.4;
        m.x = u.ladderX; m.z = u.ladderZ + 4.2 - frac*4.2;
        m.y = groundH(m.x,m.z) + WALL_H * frac;
      }
    });
    u.climbed = shouldBeUp;
    if (shouldBeUp >= Math.max(8, menAlive.length * .62)) {
      u.onWall = true; u.wallBlend = 1; u.ladderT = 0; u.x = u.ladderX; u.z = u.ladderZ;
      if (!u.wallSeg) u.wallSeg = segmentAt(G.wallSegments, u.x, u.z, 30)?.id ?? null;
      u.hasDest = false; u.order = 'idle';
      emitToast(`${u.name} is on the wall walk!`, u.side===G.playerSide && !G.aiVsAi ? 'good' : 'bad');
    }
    return;
  }
  // wall-walk path: stairs up, along segments, stairs down
  u.wallBlend = clamp(u.wallBlend + ((u.onWall ? 1 : 0) - u.wallBlend) * Math.min(1, dt*1.6), 0, 1);
  if (u.wallPath.length && u.state !== 'routing') {
    const wp = u.wallPath[0];
    const d = Math.hypot(wp.x-u.x, wp.z-u.z);
    if (d < 2.4) {
      u.wallPath.shift();
      u.onWall = wp.onWall;
      if (!u.wallPath.length) {
        u.order = 'idle';
        if (u.onWall && u.destFacing !== null) u.facing = u.destFacing;
      }
    } else {
      const wantFacing = Math.atan2(wp.x-u.x, -(wp.z-u.z));
      u.facing += clamp(angDiff(wantFacing, u.facing), -dt*1.6, dt*1.6);
      const speed = u.def.speed * (u.run ? 1.5 : 1) * (wp.onWall ? .92 : 1);
      u.x += (wp.x-u.x)/d * Math.min(d, speed*dt);
      u.z += (wp.z-u.z)/d * Math.min(d, speed*dt);
      u.speedNow = lerp(u.speedNow, speed, .2);
      u.onWall = wp.onWall || u.wallBlend > .5;
    }
    return;
  }
  // on-wall units ordered along the walk stay at wall z
  if (u.onWall && u.hasDest) { u.destZ = u.z; }
  let tx = u.x, tz = u.z, wantMove = false, wantRun = u.run;
  if (u.state === 'routing') {
    // Rout lane cached 4s: prefer road/ford/downhill exits (s3.7).
    const homeNorthA = ['rovine','vaslui','calugareni','plevna'].includes(G.scenario.id);
    const exitZ = u.side === 'a' ? (homeNorthA ? -175 : 175)
      : (G.scenario.id==='posada' || G.scenario.id==='sarmizegetusa' || G.scenario.id==='targoviste' || homeNorthA ? (homeNorthA ? 175 : -175) : -175);
    const exitDir = Math.sign(exitZ - u.z) || 1;
    let lane = routLanes.get(u);
    if (!lane || G.battleTime - lane.at > 4) {
      lane = { at: G.battleTime,
        x: chooseRoutX(terrainField(), u.x, u.z, exitDir, moveClassOf(u)) };
      routLanes.set(u, lane);
    }
    tx = lane.x; tz = exitZ; wantMove = true; wantRun = true;
    if (Math.abs(u.z) > 168) { u.state = 'escaped'; if (u.banner) u.banner.visible = false; return; }
  } else if (u.order === 'attack' || u.order === 'melee') {
    const t = u.target;
    if (!t || t.state === 'destroyed' || t.state === 'escaped') { haltUnit(u); }
    else {
      const d = Math.hypot(t.x-u.x, t.z-u.z);
      // melee stop distance is centre-to-centre; front ranks sit near the
      // centre, so 11m left an 11m no-contact gap (Ian Hastings stall)
      let stopAt = 4.5;
      if (u.order === 'attack' && u.def.missile) stopAt = WEAPONS[u.def.missile].range * .8;
      else if (u.order === 'attack' && u.def.artillery) stopAt = ARTILLERY[u.def.artillery].range * .75;
      else if (u.def.mounted) stopAt = 5;
      if (d > stopAt) { tx = t.x; tz = t.z; wantMove = true;
        if (u.order === 'melee' && (u.def.mounted ? d < 85 : d < 34)) wantRun = true; }
      else if (!bracedFormation(u.formation)) {
        // Braced formations keep their facing in contact: turning to track
        // a cavalry target centre as it wraps is the square twist.
        const wantFacing = Math.atan2(t.x-u.x, -(t.z-u.z));
        u.facing += clamp(angDiff(wantFacing, u.facing), -dt*1.4, dt*1.4);
      }
    }
  } else if (u.hasDest) {
    const d = Math.hypot(u.destX-u.x, u.destZ-u.z);
    if (d < 2.2) {
      u.hasDest = false; u.order = 'idle';
      if (u.destFacing !== null) u.facing = u.destFacing;
    } else { tx = u.destX; tz = u.destZ; wantMove = true; }
  }
  if (wantMove) {
    const wantFacing = Math.atan2(tx-u.x, -(tz-u.z));
    const turnRate = u.def.mounted ? 1.5 : 1.05;
    u.facing += clamp(angDiff(wantFacing, u.facing), -dt*turnRate, dt*turnRate);
    const aligned = Math.abs(angDiff(wantFacing, u.facing)) < .85;
    let speed = u.def.speed * (wantRun ? (u.def.mounted ? 1.62 : 1.95) : 1);
    if (u.formation === 'square' || u.formation === 'shieldwall' || u.formation === 'testudo') speed *= .52;
    if (u.formation === 'schiltron') speed *= .45;
    if (u.formation === 'column') speed *= 1.12;
    if (u.def.artillery) speed = Math.min(speed, 1.5);
    speed *= terrainSpeedFactor(u, u.x, u.z);
    { const tm = traitMods(u.side).terrainMult || 1;
      if (tm !== 1) speed *= 1; // terrain trait applied inside factor via speedMult below
      speed *= (traitMods(u.side).speedMult || 1); }
    if (u.dismounted) speed = Math.min(speed, 1.9);
    speed *= clamp(1 - u.fatigue*.0035, .62, 1);
    if (!aligned) speed *= .3;
    // Physical stall: aggregate solver pressure opposing the facing drags
    // the centre. Deep/braced blocks stall a charge; thin lines barely
    // register and are burst through. No invisible centre repulsion.
    if (u.state !== 'routing') speed *= pressureSpeedFactor(unitContactInfo(u).pressure, speed);
    // Engaged cavalry grinds/wraps at a trot: without this the centre
    // re-accelerates to a gallop after combat's impact speed cut and
    // snowploughs. Burst-through still reads via front horses already
    // past the rear rank when contact registers.
    if (u.engaged && u.def.mounted) speed = Math.min(speed, 3.0);
    const d = Math.hypot(tx-u.x, tz-u.z);
    const step = Math.min(d, speed*dt);
    if (d > .01) {
      const prevX = u.x, prevZ = u.z;
      u.x += (tx-u.x)/d * step; u.z += (tz-u.z)/d * step;
      // Deep water impassable in movement (s3.3), wall-walk exempt.
      if (!onWalk(u)) guardImpassable(u, prevX, prevZ, moveClassOf(u));
    }
    u.speedNow = lerp(u.speedNow, speed, .18);
    u.fatigue = clamp(u.fatigue + dt * (wantRun ? (u.def.mounted ? 1.05 : .8) : .16) * terrainFatigueRate(u, wantRun), 0, 100);
    if (u.def.mounted && u.speedNow > 4.4 && G.rng() < dt*7)
      spawnParticles(u.x, groundH(u.x,u.z)+.6, u.z, 2, 1, unitWidth(u)*.3, .8, 1.6);
  } else {
    u.speedNow = lerp(u.speedNow, 0, .2);
    if (u.speedNow < .25) { if (!u.stillSince) u.stillSince = G.battleTime; } else u.stillSince = 0;
    // Resting on a steep slope recovers at half rate (s3.1).
    u.fatigue = clamp(u.fatigue - dt * (u.engaged ? .12 : 1.05)
      * slopeRecoveryFactor(terrainField().slopeAt(u.x, u.z)), 0, 100);
    if (u.destFacing !== null && !u.hasDest) {
      u.facing += clamp(angDiff(u.destFacing, u.facing), -dt*1.2, dt*1.2);
    }
  }
  u.x = clamp(u.x, -232, 232); u.z = clamp(u.z, -172, 172);
  const nearBlocking = G.features.some(f => !f.destroyed && BLOCKING.has(f.def.kind) &&
    Math.abs(u.x-f.def.x) < f.def.w/2 + 26 && Math.abs(u.z-f.def.z) < f.def.d/2 + 26);
  // Rotated woods rects honoured (Lane C report item 2): signed
  // rectDepth, not the axis-aligned box - a rotated wood's corners
  // reach past w/2+24, and its trees there still need trunk
  // collision. rectDepth outside a corner overstates closeness
  // (min-axis, not Euclidean), which only costs a few hash probes.
  const nearTrees = G.scenario.zones.some(zn => zn.kind==='woods' &&
      Math.hypot(u.x-zn.x, u.z-zn.z) < zn.r + 24) ||
    G.features.some(f => f.def.kind==='woods' && rectDepth(f.def, u.x, u.z) > -24);
  // on-wall centre sits inside the wall rect on purpose; collision would
  // eject it to rect edge + 2.2, dragging the whole formation off the walk
  if (nearBlocking && !onWalk(u)) resolveFeatureCollision(u, 2.2, true, false);
  // soldiers to slots
  const slots = formationSlots(u);
  const aliveMenList = u.men.filter(m => m.alive);
  // stable slot assignment: when formation shape/count changes, each man
  // takes the nearest free slot instead of reshuffling by list index
  const assignKey = u.slotsKey + '|' + aliveMenList.length;
  if ((u as any)._assignKey !== assignKey) {
    (u as any)._assignKey = assignKey;
    const prevFormation = (u as any)._assignFormation;
    (u as any)._assignFormation = u.formation;
    const cosF = Math.cos(-u.facing), sinF = Math.sin(-u.facing);
    const localOf = (m: Soldier) => {
      const dx = m.x-u.x, dz = m.z-u.z;
      return { lx: dx*cosF - dz*sinF, lz: dx*sinF + dz*cosF };
    };
    if (u.formation === 'square' || u.formation === 'schiltron') {
      // Perimeter assignment by angular order: men and slots sorted by
      // angle around the centre, best rotation wins. Greedy nearest-slot
      // rotated men around the square after casualties (footprint twist,
      // p95 displacement ~16m under cavalry attack in harness measure);
      // angular matching preserves each man's place on the hedge.
      const keepSlots = prevFormation === u.formation &&
        aliveMenList.every(m => m.slotIdx >= 0 && m.slotIdx < slots.length) &&
        new Set(aliveMenList.map(m => m.slotIdx)).size === aliveMenList.length;
      if (!keepSlots) {
        // Formation change into square/schiltron: angular-order matching
        // onto an evenly spread subset of the fixed ring slots.
        const men = aliveMenList.map(m => ({ m, ...localOf(m) }))
          .sort((a, b) => Math.atan2(a.lz, a.lx) - Math.atan2(b.lz, b.lx));
        const ring = slots.map((s, i) => ({ s, i }))
          .sort((a, b) => Math.atan2(a.s.z, a.s.x) - Math.atan2(b.s.z, b.s.x));
        const pick = (k: number, r: number) =>
          ring[Math.floor((k * ring.length) / Math.max(1, men.length) + r) % ring.length];
        let bestRot = 0, bestCost = Infinity;
        for (let r = 0; r < ring.length; r++) {
          let cost = 0;
          for (let k = 0; k < men.length; k++) {
            const s = pick(k, r).s;
            cost += (s.x - men[k].lx) ** 2 + (s.z - men[k].lz) ** 2;
            if (cost >= bestCost) break;
          }
          if (cost < bestCost) { bestCost = cost; bestRot = r; }
        }
        men.forEach((e, k) => { e.m.slotIdx = pick(k, bestRot).i; });
      }
    } else {
      const free = new Set(slots.map((_, i) => i));
      const order = [...aliveMenList].sort((a,b) =>
        Math.hypot(a.x-u.x, a.z-u.z) - Math.hypot(b.x-u.x, b.z-u.z));
      for (const m of order) {
        const { lx, lz } = localOf(m);
        let best = -1, bestD = 1e9;
        for (const i of free) {
          const d = (slots[i].x-lx)**2 + (slots[i].z-lz)**2;
          if (d < bestD) { bestD = d; best = i; }
        }
        if (best >= 0) { m.slotIdx = best; free.delete(best); }
      }
    }
  }
  // On the wall walk, formation depth (rank gap x ranks, loose/shieldwall/
  // column especially) can exceed the slab depth and hang the rear rank
  // off the edge. Compress the slots' walk offsets onto the slab band
  // [-WALK_INNER_LIMIT, +WALK_OUTER_LIMIT]: scale only when the formation
  // is deeper than the band, shift only when it is displaced off it, so
  // rank spacing survives whenever it fits.
  const walkFr = onWalk(u) ? wallWalkFrame(u) : null;
  let walkScale = 1, walkShift = 0;
  if (walkFr && slots.length) {
    let lo = Infinity, hi = -Infinity;
    for (const s of slots) {
      const w = slotWorld(u, s), o = walkOffset(walkFr, w.x, w.z);
      if (o < lo) lo = o; if (o > hi) hi = o;
    }
    const band = WALK_INNER_LIMIT + WALK_OUTER_LIMIT;
    if (hi - lo > band) walkScale = band / (hi - lo);
    lo *= walkScale; hi *= walkScale;
    if (hi > WALK_OUTER_LIMIT) walkShift = WALK_OUTER_LIMIT - hi;
    if (lo + walkShift < -WALK_INNER_LIMIT) walkShift = -WALK_INNER_LIMIT - lo;
  }
  const disorder = updateDisorder(u, dt);
  const routing = u.state === 'routing';
  const halfWidth = unitWidth(u) / 2 + 1;
  // Overhang fold frame (null unless this unit clearly out-frontages
  // the enemy it is fighting; see foldFrameForUnit). Computed once per
  // unit per tick from live men positions, so it tracks the enemy
  // footprint as flank men die and the wrap deepens.
  const foldFrame = routing || walkFr ? null : foldFrameForUnit(u);
  const foldSpeed = Math.min(3.1, Math.max(2.1, u.def.speed * 1.75));
  for (const m of aliveMenList) {
    const s = slots[m.slotIdx] || slots[0] || {x:0,z:0};
    m.slotX = s.x; m.slotZ = s.z;
    // Contact seeking: a man with an enemy inside seek radius fights that
    // man, not his slot - he steps to weapon-reach spacing and spreads
    // around him. This is what wraps flanks, engages a surrounded unit
    // on every side, and stops the blob interpenetrating: only front
    // ranks seek at range (every man seeking piles the rear ranks into
    // the front and compresses the blob), any man fights an enemy right
    // on him (surrounded rear ranks), rear men keep their slots and feed
    // in as the front falls. Charging cavalry (speedNow > 3.1) does not
    // seek: it ploughs
    // through on momentum until pressure stalls it, then seeks/wraps.
    const near = nearestEnemyState.get(m);
    const canSeek = !routing && !walkFr && !u.def.artillery && near && near.enemy.alive &&
      (u.engaged || u.order === 'melee' ||
        (u.order === 'attack' && !u.def.missile)) &&
      !(u.def.mounted && u.speedNow > 3.1);
    // Overhang fold: a wing man past the enemy flank runs to his
    // perimeter target (flank/rear face) instead of holding his
    // dressed slot in empty air. Deliberately NOT gated on `near`:
    // nearestEnemyState only scans 7m, so the wing tips who most need
    // to fold have no near enemy at all. Fold owns him until he
    // ARRIVES at his target, even through contact: stopping at first
    // contact lets seek capture every folder at the front corner man
    // he passes, the flank/rear never fill, and the wrap is a pile at
    // the corner (measured 0 men at the rear). On arrival seek below
    // owns him and he fights the man in front of his spot.
    let foldMan = false;
    if (foldFrame) {
      const alongOffset = Math.min(s.z, 2.3) * .36 +
        (hash01(m.phase * 91.3 + u.id * 7.7) - .5) * .35;
      const slotW = slotWorld(u, s);
      const ft = overhangFoldTarget(m, foldFrame,
        { reach: weaponReach(u.def.weapon), alongOffset,
          dressedLat: foldLocal(foldFrame, slotW.x, slotW.z).lat });
      if (ft) {
        foldMan = true;
        if (Math.hypot(ft.x - m.x, ft.z - m.z) > .45) { // arrival: seek/spread owns him from here; .3 unreachable when his spot is taken, folders queue-push instead of interleaving
          const manBody: CollisionBody = { x: m.x, z: m.z, y: m.y, r: soldierRadius(u),
            invMass: 1, side: u.side, kind: 'man', weapon: u.def.weapon,
            mounted: false, idx: m.renderIdx, corrX: 0, corrZ: 0 };
          const allyMan = nearestAllyState.get(m);
          const allyBody: CollisionBody | undefined = allyMan && allyMan.alive
            ? { x: allyMan.x, z: allyMan.z, y: allyMan.y, r: soldierRadius(allyMan.unit),
                invMass: 1, side: u.side, kind: 'man', idx: allyMan.renderIdx, corrX: 0, corrZ: 0 }
            : undefined;
          const stepped = foldStep(manBody, ft, foldFrame, dt, foldSpeed, allyBody);
          const prevFX = m.x, prevFZ = m.z;
          m.x = stepped.x; m.z = stepped.z;
          guardImpassable(m, prevFX, prevFZ, moveClassOf(u));
          if (nearBlocking || nearTrees)
            resolveFeatureCollision(m, .5, nearBlocking, nearTrees);
          m.y = groundH(m.x, m.z) + WALL_H * u.wallBlend;
          continue;
        }
      }
    }
    // Formation discipline in melee (footage clip 4): seek-at-range is
    // the FRONT rank only (s.z < .6), rear ranks seek only an enemy
    // right on them (reach + .65, just outside contact - a spearman's
    // second rank still qualifies, reach 1.55), and a man seeks only
    // an enemy in his front arc (arcDot > .2), holding his dressing
    // against flank/rear contact instead of stepping out sideways to
    // meet a wrapper. Without this a deep block dissolves outward:
    // its second layer seeks through its own perimeter (old 2.3m
    // clause), its flank/rear men vacate their slots to chase the
    // ring, and contactMen shows no wrap advantage (measured 59 vs 52
    // for a full U-wrap; with discipline narrow caps near its
    // perimeter and the wrap registers). Depth stays depth: rear
    // ranks are the reserve, promoted to front slots as men fall.
    // Exempt: fold men (the wrap itself), mounted (charge-stall wrap
    // is theirs), and pursuit of a routing enemy.
    const arcDot = near && near.dist > .01
      ? ((near.enemy.x - m.x) * Math.sin(u.facing) -
         (near.enemy.z - m.z) * Math.cos(u.facing)) / near.dist : 0;
    if (canSeek && near.dist < (u.def.mounted ? 6.5 : 4.6) &&
        (foldMan || u.def.mounted || near.enemy.unit.state === 'routing' || arcDot > .2) &&
        (s.z < .6 || near.dist < weaponReach(u.def.weapon, u.def.mounted) + .65 || foldMan)) {
      const e = near.enemy;
      const manBody: CollisionBody = { x: m.x, z: m.z, y: m.y, r: soldierRadius(u),
        invMass: 1, side: u.side, kind: 'man', weapon: u.def.weapon,
        mounted: !!u.def.mounted, idx: m.renderIdx, corrX: 0, corrZ: 0,
        spread: (hash01(m.phase * 53.7 + u.id * 3.1) - .5) * 2 };
      const foeBody: CollisionBody = { x: e.x, z: e.z, y: e.y,
        r: soldierRadius(e.unit), invMass: 1, side: e.unit.side, kind: 'man',
        weapon: e.unit.def.weapon, mounted: !!e.unit.def.mounted,
        idx: e.renderIdx, corrX: 0, corrZ: 0 };
      const foeRouting = e.unit.state === 'routing';
      const seekSpeed = (u.def.mounted ? 3.1 : Math.max(1.7, u.def.speed * 1.6)) *
        (foeRouting ? 1.55 : 1);
      const allyMan = nearestAllyState.get(m);
      const allyBody: CollisionBody | undefined = allyMan && allyMan.alive
        ? { x: allyMan.x, z: allyMan.z, y: allyMan.y, r: soldierRadius(allyMan.unit),
            invMass: 1, side: u.side, kind: 'man', idx: allyMan.renderIdx, corrX: 0, corrZ: 0 }
        : undefined;
      const stepped = seekContactStep(manBody, foeBody, dt, seekSpeed, foeRouting, allyBody);
      const prevSX = m.x, prevSZ = m.z;
      m.x = stepped.x; m.z = stepped.z;
      guardImpassable(m, prevSX, prevSZ, moveClassOf(u));
      if (nearBlocking || nearTrees) {
        if (u.def.mounted) resolveMountedCollision(m, u.facing, nearBlocking, nearTrees);
        else resolveFeatureCollision(m, .5, nearBlocking, nearTrees);
      }
      m.y = groundH(m.x, m.z) + WALL_H * u.wallBlend;
      continue;
    }
    let lx = s.x, lz = s.z;
    let speedFactor = 1;
    if (disorder > .01) {
      // per-man scatter seeded by phase: direction/radius fixed per man,
      // angle drifts slowly so the crowd mills instead of jittering in place
      const h1 = hash01(m.phase * 127.1 + u.id * 17.3);
      const h2 = hash01(m.phase * 311.7 + u.id * 29.1);
      const h3 = hash01(m.phase * 74.7 + u.id * 7.7);
      const ang = h1 * Math.PI * 2 + G.battleTime * (h3 - .5) * .12 * disorder;
      // Engaged scatter is halved: contact men seek the ring above, and
      // rear men milling at full scatter was a main interpenetration
      // driver in the blob. Rout/aftermath keep the full dissolution.
      const mag = disorder * (u.def.mounted ? 3.8 : 2.0) * (routing ? 1.8 : 1) *
        (u.engaged && !routing ? .45 : 1) * (.25 + .75 * h2);
      lx += Math.cos(ang) * mag;
      lz += Math.sin(ang) * mag;
      if (routing) {
        // formation dissolves: men string out along the line of flight at
        // individual speeds/headings (lateral scatter above is the heading)
        lz += (h2 - .5) * 2 * disorder * (u.def.mounted ? 7 : 5.5);
        speedFactor = 1 + (h3 - .5) * .85;
      } else {
        speedFactor = 1 + disorder * (h3 - .5) * .45;
        if (u.engaged) {
          // melee front ranks push/bulge forward unevenly, centre most;
          // rear ranks stay back and scatter (still running in)
          const frontness = Math.exp(-Math.max(0, s.z) / 2.5);
          const centerness = 1 - Math.min(1, Math.abs(s.x) / halfWidth) * .45;
          lz -= disorder * (u.def.mounted ? 2.6 : 1.6) * frontness * centerness * (.4 + .9 * h1);
        }
      }
    }
    const w = slotWorld(u, { x: lx, z: lz });
    if (walkFr) {
      const o = walkOffset(walkFr, w.x, w.z);
      const c = clamp(o * walkScale + walkShift, -WALK_INNER_LIMIT, WALK_OUTER_LIMIT);
      w.x += walkFr.outX * (c - o); w.z += walkFr.outZ * (c - o);
    }
    const dx = w.x-m.x, dz = w.z-m.z, d = Math.hypot(dx,dz);
    let maxStep = (u.def.speed * (wantRun?1.95:1.35) + d*.55) * dt * speedFactor;
    // Near the enemy, slot catch-up is damped: rear men rushing their
    // slots between 10Hz separation solves was the main transient
    // interpenetration at the clash.
    if (near && near.dist < 3.5 && !routing) maxStep = Math.min(maxStep * .5, 1.05 * dt);
    // Idle jitter limit cycles (stacked spawns, rear ranks dressed into a
    // building/tent/wall behind the line): separation/feature collision
    // pushes a man out, slot seek rams him back in, repeat at full speed
    // forever with no command. Three dampers, all idle-only in effect:
    //  - dressed tolerance: an idle formed unit's men within .28m of slot
    //    hold still instead of fighting the solver for centimetres;
    //  - a slot inside a blocking feature is unreachable: hold at the
    //    face instead of seeking into the rect every tick;
    //  - a slot occupied by an ally's body: creep, don't ram.
    const idleFormed = !wantMove && !routing &&
      (disorder <= .01 || bracedFormation(u.formation));
    const deadband = idleFormed ? .28 : .03;
    let slotBlocked = false;
    if (nearBlocking && !walkFr) {
      const rr = u.def.mounted ? MOUNTED_FEATURE_RADIUS : .5;
      for (const f of G.features) {
        if (f.destroyed || !BLOCKING.has(f.def.kind)) continue;
        const fdx = w.x - f.def.x, fdz = w.z - f.def.z;
        if (Math.abs(fdx) > f.def.w/2 + rr || Math.abs(fdz) > f.def.d/2 + rr) continue;
        const rot = f.def.rot || 0, cos = Math.cos(-rot), sin = Math.sin(-rot);
        const lx2 = fdx*cos - fdz*sin, lz2 = fdx*sin + fdz*cos;
        if (Math.abs(lx2) < f.def.w/2 + rr && Math.abs(lz2) < f.def.d/2 + rr) {
          slotBlocked = true; break;
        }
      }
    }
    if (!slotBlocked && d < 1.1) {
      const ally = nearestAllyState.get(m);
      if (ally && ally.alive &&
          Math.hypot(w.x - ally.x, w.z - ally.z) <
            soldierRadius(u) + soldierRadius(ally.unit) - .05)
        maxStep *= .25;
      else if (near && near.enemy.alive &&
          Math.hypot(w.x - near.enemy.x, w.z - near.enemy.z) <
            soldierRadius(u) + soldierRadius(near.enemy.unit) - .05)
        maxStep *= .25; // slot under an enemy body: creep, don't ram/jitter
    }
    if (!slotBlocked && d > deadband) {
      const st = Math.min(d, maxStep);
      const prevPX = m.x, prevPZ = m.z;
      m.x += dx/d*st; m.z += dz/d*st;
      if (!walkFr) guardImpassable(m, prevPX, prevPZ, moveClassOf(u));
    }
    if (walkFr) clampToWalk(walkFr, m); // never end a tick hanging off the slab
    else if (nearBlocking || nearTrees) {
      if (u.def.mounted) resolveMountedCollision(m, u.facing, nearBlocking, nearTrees);
      else resolveFeatureCollision(m, .5, nearBlocking, nearTrees);
    }
    m.y = groundH(m.x, m.z) + WALL_H * u.wallBlend;
  }
  // guns follow battery slots
  if (u.def.artillery) {
    const art = ARTILLERY[u.def.artillery];
    u.guns.forEach((gun, gi) => {
      const local = { x: (gi-(art.guns-1)/2)*9, z: 0 };
      const w = slotWorld(u, local);
      if (gun.x === 0 && gun.z === 0) { gun.x = w.x; gun.z = w.z; }
      const gdx = w.x-gun.x, gdz = w.z-gun.z, gd = Math.hypot(gdx,gdz);
      const maxStep = 2.1 * dt + gd * dt * .8;
      if (gd > .02) { const st = Math.min(gd, maxStep); gun.x += gdx/gd*st; gun.z += gdz/gd*st; }
      resolveFeatureCollision(gun, 1.25);
      gun.recoil = Math.max(0, gun.recoil - dt*1.5);
      const back = gun.recoil * 1.15;
      gun.group.position.set(gun.x - Math.sin(u.facing)*back, groundH(gun.x,gun.z), gun.z + Math.cos(u.facing)*back);
      gun.group.rotation.y = -u.facing;
      gun.group.visible = aliveMen(u) > 2 && unitVisible(u);
    });
  }
  if (u.banner) {
    const back = slotWorld(u, { x: 0, z: u.def.mounted ? 2 : 3.2 });
    if (walkFr) clampToWalk(walkFr, back); // banner pole stands on the slab too
    u.banner.position.set(back.x, groundH(back.x,back.z) + WALL_H * u.wallBlend + (u.def.mounted?1.2:0), back.z);
    u.banner.rotation.y = -u.facing + Math.sin(G.battleTime*2.2+u.id)*.05;
    const own = u.side === G.playerSide && !G.aiVsAi;
    u.banner.visible = G.flagMode !== 'off' && aliveMen(u) > 0 && unitVisible(u);
    // Cloth stays small (Attila): mild zoom growth only, the floating
    // icon below carries readability at tactical zoom instead of giant
    // cloth. Shrink zoomed in so the pole does not swamp the men.
    const zoomScale = clamp(G.cam.dist / 170, .7, 1.3);
    const baseScale = (own ? 1.28 : 1.05) * (G.flagMode === 'subtle' ? .68 : 1);
    const bannerScale = baseScale * zoomScale;
    u.banner.scale.setScalar(bannerScale);
    // Floating faction icon: counter-scaled to a near-constant screen
    // size (world width grows with camera distance, capped both ends so
    // it neither balloons close up nor vanishes zoomed out), faded at
    // close zoom where the cloth itself is the read. Routing swaps in
    // the white flash chip on the same ~2Hz beat as the cloth flash;
    // wavering tints amber; missile melee-mode keeps its orange tell.
    const icon = u.banner.getObjectByName('bannerIcon') as THREE.Sprite | undefined;
    if (icon) {
      const iconMat = icon.material as THREE.SpriteMaterial;
      const worldW = clamp(G.cam.dist * .03, 1.7, 6.4) * (icon.userData.iconScale as number || 1)
        * (G.flagMode === 'subtle' ? .8 : 1);
      icon.scale.set(worldW / bannerScale, worldW * .7 / bannerScale, 1);
      const routingIcon = u.state === 'routing';
      const flashOn = routingIcon && (u.shattered ||
        Math.floor(G.battleTime * 2 + u.id * .37) % 2 === 0);
      const wantMap = flashOn ? icon.userData.flashMap : icon.userData.normalMap;
      if (iconMat.map !== wantMap) { iconMat.map = wantMap; iconMat.needsUpdate = true; }
      iconMat.color.set(routingIcon ? 0xffffff
        : u.state === 'wavering' ? 0xffcf8a
        : u.meleeMode && u.def.missile ? 0xffa07a : 0xffffff);
      iconMat.opacity = (own ? .97 : .88) * clamp((G.cam.dist - 30) / 45, .22, 1);
      icon.visible = u.banner.visible;
    }
    const cloth = u.banner.getObjectByName('cloth') as THREE.Mesh | undefined;
    if (cloth) {
      // Rig: cloth origin is its top edge on the horizontal crossbar.
      // NO roll (rotation.z) and no centre yaw ever - that skewed the
      // plane diagonally off the bar. Motion is (a) hang angle about
      // the crossbar axis (rotation.x on the top-edge pivot) and
      // (b) CPU vertex wave in z from userData.base, amplitude growing
      // toward fly (u) and lower edge (v), top edge fixed (v = 0).
      // Routing droop = limp reduced wave + bigger hang angle swinging
      // the lower edge back, plus the white flash below - not a roll.
      const routing = u.state === 'routing';
      cloth.rotation.set(routing ? .34 + Math.sin(G.battleTime*1.6+u.id)*.04
        : Math.sin(G.battleTime*1.7+u.id*2)*.05, 0, 0);
      // morale on the flag: wavering pulses (scale from the top edge,
      // outline child follows), routing droops and flashes white
      const flash = u.state==='wavering' ? 1 + Math.sin(G.battleTime*5)*.12 : 1;
      cloth.scale.set(flash, flash, 1);
      if (u.banner.visible) {
        const amp = routing ? .022 : u.state==='wavering' ? .11 : .085;
        const phase = G.battleTime * (routing ? 2.6 : 5.4) + u.id * 2.1;
        for (const mesh of [cloth,
          u.banner.getObjectByName('flagOutline') as THREE.Mesh | undefined]) {
          if (!mesh) continue;
          const base = mesh.userData.base as Float32Array;
          const w = mesh.userData.clothW as number, h = mesh.userData.clothH as number;
          const pos = mesh.geometry.getAttribute('position');
          for (let i = 0; i < pos.count; i++) {
            const bx = base[i*3], by = base[i*3+1];
            const uu = clamp((bx + w/2) / w, 0, 1); // hoist -> fly
            const vv = clamp(-by / h, 0, 1); // top edge -> lower edge
            const weight = (.2 + .8*uu) * vv;
            pos.setZ(i, base[i*3+2] * (routing ? .35 : 1)
              + Math.sin(phase - uu*5.2 - vv*1.3) * amp * weight
              + Math.sin(phase*1.7 - uu*9.0) * amp * .3 * weight);
          }
          pos.needsUpdate = true;
          if (mesh === cloth) mesh.geometry.computeVertexNormals();
        }
      }
      const mat = cloth.material as THREE.MeshStandardMaterial;
      if (u.state==='routing' && u.shattered) {
        // shattered: stays white and dim, no flash - they are done
        mat.emissive.set(0xffffff); mat.emissiveIntensity = .45;
      } else if (u.state==='routing') {
        // Total War routing tell: flag flashes white at ~2Hz, both sides
        const on = Math.floor(G.battleTime*2 + u.id*.37) % 2 === 0;
        mat.emissiveMap = null; // white flash overlays the faction flag
        mat.emissive.set(0xffffff); mat.emissiveIntensity = on ? 1.15 : 0;
      } else if (u.state==='wavering') {
        // wavering: slower amber pulse, distinct from routing white
        mat.emissive.set(0xffb03a);
        mat.emissiveIntensity = .3 + (Math.sin(G.battleTime*5)*.5+.5)*.45;
      }
      else if (own) { mat.emissiveMap = mat.map; mat.emissive.set(0xffffff);
        mat.emissiveIntensity = .32; }
      else { mat.emissiveMap = null; mat.emissiveIntensity = 0; }
    }
    const outline = u.banner.getObjectByName('flagOutline');
    if (outline) outline.visible = G.flagMode === 'obvious';
    // (Pennant beacon retired: the floating banner icon above replaces
    // it, including routing flash and melee-mode tint.)
  }
}
