// orders.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
//
// Terrain Lane E (TERRAIN_PARITY_SPEC s3.6): move orders are least-cost
// by default over the Lane A bake (pathfind.ts A* + string pull,
// formation-width clearance), direct with the modifier (input passes
// {direct:true}, Shift+order). The pather moves the unit anchor:
// destX/destZ always hold the current waypoint, so movement.ts slot
// steering is unchanged. A generation-guarded follower rides the
// existing G.pendingOrders sim hook (no core/movement contract change):
// it advances waypoints, repaths on blockage, and on arrival locks the
// idle anchor - hasDest cleared, dest = anchor, one bounded drift
// correction - so an arrived unit never orbits its destination.
// Unreachable destinations explain themselves and order to the nearest
// reachable point instead (no circling at a wall/deep-water edge).
import { G, clamp, type Unit } from './core';
import { ARTILLERY, WEAPONS } from './data/weapons/index';
import { emitToast } from './contracts/events';
import {
  findPath, idleAnchorCorrection, waypointArrival,
  type MoveClass, type PathPoint, type PathResult,
} from './pathfind';
import { terrainField } from './terrain';
import {
  difficultyTerrainScale, threatCostAt, type ThreatSource,
} from './terrain-combat';
import { isConcealed, isPlayer, spottingRangeFor, unitWidth } from './units';

export interface MoveOrderOptions {
  /** Straight line regardless of cost (direct-order modifier). */
  direct?: boolean;
}

export function moveClassForUnit(u: Unit): MoveClass {
  if (u.def.artillery) return 'artillery';
  if (u.def.mounted && !u.dismounted) return 'mounted';
  return 'foot';
}

interface PathState {
  gen: number;
  result: PathResult;
  points: PathPoint[];
  idx: number;
  final: PathPoint;
  facing: number | null;
  width: number;
  direct: boolean;
  cls: MoveClass;
  /** Locked idle anchor after arrival/halt; null while marching. */
  anchor: PathPoint | null;
  anchorCorrections: number;
  repaths: number;
  lastX: number; lastZ: number; lastProgressAt: number;
  computedAt: number;
}

const pathStates = new WeakMap<Unit, PathState>();
let nextGen = 1;

/** Current/last path for a unit (input preview line, QA probes). */
export function lastPathFor(u: Unit):
    { result: PathResult; idx: number; anchor: PathPoint | null } | null {
  const st = pathStates.get(u);
  return st ? { result: st.result, idx: st.idx, anchor: st.anchor } : null;
}

/** Locked idle anchor, or null while the unit has a live order. */
export function idleAnchorFor(u: Unit): PathPoint | null {
  return pathStates.get(u)?.anchor ?? null;
}

function clearPath(u: Unit) {
  const st = pathStates.get(u);
  if (st) st.gen = -1; // stale follower ticks no-op
  pathStates.delete(u);
  u.waypoint = null;
}

/** Friendly-unit soft stamp (spec s3.6 dynamic stamp): routes bend
 *  around formed friends instead of marching through them. Enemy
 *  threat weighting is Lane F (AI terrain use) via extraCostAt. */
function friendlyStamp(u: Unit): (x: number, z: number) => number {
  const friends = G.units.filter(f => f !== u && f.side === u.side
    && f.state !== 'destroyed' && f.state !== 'escaped');
  if (!friends.length) return () => 1;
  return (x, z) => {
    let m = 1;
    for (const f of friends) {
      const dx = x - f.x, dz = z - f.z;
      if (dx > 22 || dx < -22 || dz > 22 || dz < -22) continue;
      const d2 = dx * dx + dz * dz;
      if (d2 < 100) m = Math.max(m, 1.35);
      else if (d2 < 484) m = Math.max(m, 1.12);
    }
    return m;
  };
}

/** Combined dynamic stamp for an order: friendly soft stamp plus,
 *  for AI-controlled units, enemy-threat weighting (spec s3.6/s3.7).
 *  Threat reads only known enemies (hidden/concealed beyond spotting
 *  range do not bend AI routes - no x-ray), scaled by the difficulty
 *  terrain dial (easy: none, normal: partial, hard/AI-vs-AI: full).
 *  Player orders/previews never pay threat cost: Ian's route is his. */
function orderStamp(u: Unit): (x: number, z: number) => number {
  const friendly = friendlyStamp(u);
  const aiUnit = G.aiVsAi || u.side !== G.playerSide;
  if (!aiUnit) return friendly;
  const strength = difficultyTerrainScale(G.difficulty, G.aiVsAi);
  if (strength <= 0) return friendly;
  const threats: ThreatSource[] = [];
  for (const e of G.units) {
    if (e.side === u.side || e.state === 'destroyed'
        || e.state === 'escaped' || e.state === 'routing') continue;
    if (e.hidden && !e.revealed) continue;
    const d = Math.hypot(e.x - u.x, e.z - u.z);
    if (isConcealed(e) && d > spottingRangeFor(e)) continue;
    if (e.def.artillery)
      threats.push({ x: e.x, z: e.z,
        range: ARTILLERY[e.def.artillery].range * 0.8, power: 0.9 });
    else if (e.def.missile)
      threats.push({ x: e.x, z: e.z,
        range: WEAPONS[e.def.missile].range, power: 0.65 });
    else if (e.def.mounted)
      threats.push({ x: e.x, z: e.z, range: 70, power: 0.5 });
    else threats.push({ x: e.x, z: e.z, range: 45, power: 0.35 });
  }
  if (!threats.length) return friendly;
  return (x, z) => friendly(x, z) * threatCostAt(threats, x, z, strength);
}

/** Order-preview data for a hypothetical move (input lane): same
 *  search, class, width and stamp as the order itself. No state change. */
export function previewMoveOrder(
  u: Unit, x: number, z: number, width = 0, opts: MoveOrderOptions = {},
): PathResult {
  return findPath(terrainField(), u.x, u.z,
    clamp(x, -225, 225), clamp(z, -165, 165), {
      cls: moveClassForUnit(u),
      width: width > 0 ? width : unitWidth(u),
      direct: !!opts.direct,
      extraCostAt: orderStamp(u),
    });
}

function scheduleFollower(u: Unit, gen: number, delay = 0.25) {
  G.pendingOrders.push({
    at: G.battleTime + delay,
    run: () => followPath(u, gen),
  });
}

function lockIdleAnchor(u: Unit, st: PathState) {
  st.anchor = { x: u.x, z: u.z };
  st.idx = st.points.length;
  u.hasDest = false;
  u.order = 'idle';
  u.target = null;
  u.destX = st.anchor.x; u.destZ = st.anchor.z;
  u.waypoint = null;
  if (st.facing !== null) u.destFacing = st.facing;
  // Bounded drift watch: separation/feature push-out may shove an idle
  // anchor; one correction back, only while still idle and unengaged.
  // A new order/halt/attack bumps the generation and cancels this.
  scheduleFollower(u, st.gen, 2);
}

function followPath(u: Unit, gen: number) {
  const st = pathStates.get(u);
  if (!st || st.gen !== gen) return;
  if (u.state === 'routing' || u.state === 'destroyed'
      || u.state === 'escaped' || u.onWall || u.wallPath.length) {
    clearPath(u);
    return;
  }
  if (st.anchor) {
    // Idle-anchor watch (see lockIdleAnchor).
    if (idleAnchorCorrection(st.anchor, u.x, u.z, {
          order: u.order, hasDest: u.hasDest, engaged: u.engaged,
          hasTarget: !!u.target, corrections: st.anchorCorrections,
        })) {
      st.anchorCorrections++;
      const anchor = st.anchor;
      st.anchor = null;
      st.points = [anchor];
      st.idx = 0;
      st.final = anchor;
      u.destX = anchor.x; u.destZ = anchor.z;
      u.hasDest = true; u.order = 'move';
      st.lastX = u.x; st.lastZ = u.z; st.lastProgressAt = G.battleTime;
      scheduleFollower(u, gen);
    }
    return;
  }
  if (u.order === 'idle' && !u.hasDest) {
    // movement.ts arrival idled us at the waypoint between ticks.
    const adv = waypointArrival(st.points, st.idx, u.x, u.z, st.width, 4.5);
    if (adv.arrived) {
      st.idx = adv.idx;
      if (adv.done || !adv.next) { lockIdleAnchor(u, st); return; }
      u.destX = adv.next.x; u.destZ = adv.next.z;
      u.hasDest = true; u.order = 'move'; u.waypoint = st.final;
      st.lastX = u.x; st.lastZ = u.z; st.lastProgressAt = G.battleTime;
      scheduleFollower(u, gen);
    }
    return; // halted/attacked elsewhere: generation guard owns cleanup
  }
  if (u.order !== 'move' || !u.hasDest) return; // superseded elsewhere
  if (!st.points[st.idx]) { lockIdleAnchor(u, st); return; }
  const adv = waypointArrival(st.points, st.idx, u.x, u.z, st.width);
  if (adv.arrived) {
    st.idx = adv.idx;
    st.lastX = u.x; st.lastZ = u.z; st.lastProgressAt = G.battleTime;
    if (adv.done || !adv.next) { lockIdleAnchor(u, st); return; }
    u.destX = adv.next.x; u.destZ = adv.next.z;
    u.waypoint = st.final;
    scheduleFollower(u, gen);
    return;
  }
  // Blockage repath: no progress toward the waypoint for 4s while not
  // engaged (a formed friend, a shut gate, collision jam). Repath from
  // here; after two failures accept the nearest reachable point / halt
  // rather than orbit the obstacle forever.
  const progressed = Math.hypot(u.x - st.lastX, u.z - st.lastZ);
  if (progressed > 1.5) {
    st.lastX = u.x; st.lastZ = u.z; st.lastProgressAt = G.battleTime;
  } else if (!u.engaged && G.battleTime - st.lastProgressAt > 4) {
    if (st.repaths >= 2) { lockIdleAnchor(u, st); return; }
    st.repaths++;
    st.lastX = u.x; st.lastZ = u.z; st.lastProgressAt = G.battleTime;
    const result = findPath(terrainField(), u.x, u.z,
      st.final.x, st.final.z, {
        cls: st.cls, width: st.width, direct: st.direct,
        extraCostAt: orderStamp(u),
      });
    st.result = result;
    st.points = result.points;
    st.idx = 0;
    st.final = result.destination;
    if (!result.points.length) { lockIdleAnchor(u, st); return; }
    u.destX = result.points[0].x; u.destZ = result.points[0].z;
    u.waypoint = st.final;
  }
  scheduleFollower(u, gen);
}

export function orderMove(u: Unit, x: number, z: number, facing: number | null = null, width = 0, quiet = false, opts: MoveOrderOptions = {}): boolean {
  if (u.state === 'routing') { if (!quiet && isPlayer(u)) emitToast(`${u.name} is routing and will not obey orders.`, 'bad'); return false; }
  if (u.state === 'destroyed' || u.state === 'escaped') return false;
  if (!u.awake) { if (!quiet && isPlayer(u)) emitToast(`${u.name} is asleep. The alarm must rise before they can act.`, 'bad'); return false; }
  const destX = clamp(x, -225, 225), destZ = clamp(z, -165, 165);
  u.destFacing = facing; if (width > 0) u.width = width;
  u.revealed = true;
  // Wall walk owns its own routing (siege.ts); ground pather must not
  // route an on-wall unit off the walk through impassable wall cells.
  if (u.onWall || u.wallPath.length) {
    clearPath(u);
    u.destX = destX; u.destZ = destZ;
    u.hasDest = true; u.order = 'move'; u.target = null;
    return true;
  }
  const effWidth = width > 0 ? width : unitWidth(u);
  const cls = moveClassForUnit(u);
  const direct = !!opts.direct;
  // Reuse: AI re-issues near-identical move orders ~1/s per unit. Same
  // destination neighbourhood, same class/width/mode, still marching:
  // keep the route (spec s5 perf budget) instead of re-searching.
  const prev = pathStates.get(u);
  let result: PathResult;
  if (prev && !prev.anchor && prev.direct === direct && prev.cls === cls
      && Math.abs(prev.width - effWidth) < 4
      && G.battleTime - prev.computedAt < 3
      && Math.hypot(prev.final.x - destX, prev.final.z - destZ) < 6
      && prev.result.status !== 'unreachable'
      && prev.idx < prev.points.length) {
    const remaining = prev.points.slice(prev.idx);
    remaining[remaining.length - 1] = { x: destX, z: destZ };
    result = { ...prev.result, points: remaining,
               destination: { x: destX, z: destZ } };
  } else {
    result = findPath(terrainField(), u.x, u.z, destX, destZ, {
      cls, width: effWidth, direct, extraCostAt: orderStamp(u),
    });
  }
  clearPath(u);
  const st: PathState = {
    gen: nextGen++, result, points: result.points, idx: 0,
    final: result.destination, facing, width: effWidth, direct, cls,
    anchor: null, anchorCorrections: 0, repaths: 0,
    lastX: u.x, lastZ: u.z, lastProgressAt: G.battleTime,
    computedAt: G.battleTime,
  };
  pathStates.set(u, st);
  u.order = 'move'; u.target = null; // meleeMode stance persists
  if (!result.points.length) {
    // Already there, or unreachable with nowhere nearer to offer:
    // stop here, anchor locked, explanation toasted below.
    lockIdleAnchor(u, st);
  } else {
    u.destX = result.points[0].x; u.destZ = result.points[0].z;
    u.hasDest = true;
    u.waypoint = result.destination;
    scheduleFollower(u, st.gen);
  }
  if (!quiet && isPlayer(u) && result.reason
      && (result.status === 'unreachable' || result.narrowed
        || result.cost / Math.max(1, result.length) >= 1.6)) {
    emitToast(`${u.name}: ${result.reason}.`,
      result.status === 'unreachable' ? 'bad' : '');
  }
  return true;
}

export function orderAttack(u: Unit, target: Unit, melee = false, quiet = false): boolean {
  if (u.state === 'routing') { if (!quiet && isPlayer(u)) emitToast(`${u.name} is routing and will not obey orders.`, 'bad'); return false; }
  if (!u.awake) { if (!quiet && isPlayer(u)) emitToast(`${u.name} is asleep and cannot attack yet.`, 'bad'); return false; }
  clearPath(u);
  u.target = target; u.order = melee ? 'melee' : 'attack'; u.hasDest = false;
  u.revealed = true;
  if (!quiet && isPlayer(u)) {
    const friendNear = G.units.find(f => f.side === u.side && f !== u && f.state !== 'destroyed' &&
      Math.hypot(f.x-target.x, f.z-target.z) < 14);
    if (friendNear && u.def.missile && !melee)
      emitToast(`Warning: ${friendNear.name} is in the beaten zone - friendly fire risk!`, 'bad');
    const d = Math.hypot(u.x-target.x, u.z-target.z);
    if (u.def.missile && !melee && d > WEAPONS[u.def.missile].range)
      emitToast(`${u.name} advancing into range (${Math.round(d)}m, weapon range ${WEAPONS[u.def.missile].range}m).`);
  }
  return true;
}

export function haltUnit(u: Unit) {
  clearPath(u);
  u.hasDest = false; u.order = 'idle'; u.target = null;
  u.destX = u.x; u.destZ = u.z; u.waypoint = null;
  // Anchor locked where halted: record it so idle drift is visible to
  // QA/input and no stale path can resurrect movement.
  pathStates.set(u, {
    gen: nextGen++,
    result: {
      status: 'already', points: [], requested: { x: u.x, z: u.z },
      destination: { x: u.x, z: u.z }, length: 0, cost: 0,
      directLength: 0, directCost: 0, clearance: 0, narrowed: false,
      reason: '', tooltip: 'halted · 0m', segments: [], expansions: 0,
    },
    points: [], idx: 0, final: { x: u.x, z: u.z }, facing: u.destFacing,
    width: unitWidth(u), direct: false, cls: moveClassForUnit(u),
    anchor: { x: u.x, z: u.z }, anchorCorrections: 1, repaths: 0,
    lastX: u.x, lastZ: u.z, lastProgressAt: G.battleTime,
    computedAt: G.battleTime,
  });
}
