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
//
// Perf lane (spec s5 queue): orders no longer search synchronously.
// createPathJob returns a provisional straight leg immediately (unit
// marches it, preview shows it cost-tinted); the routed result
// resolves through a PathQueue pumped once per sim tick via the
// pendingOrders hook with a fixed expansion budget per tick
// (PATH_BUDGET_PER_TICK, ~3.3-5.1ms VM CPU). Budget is expansions per
// sim tick, never wall-clock, so resolution timing is a deterministic
// function of sim state (observer same-seed determinism holds at any
// frame rate / VM load). An order issued inside a tick may spend that
// tick's remaining pool immediately, so short searches still land
// before the movement phase exactly as the synchronous search did;
// player orders outrank AI repaths/threat-stamp routes, stale jobs
// are cancelled on new order/attack/halt/routing/death. The drag
// preview steps its own job in bounded slices per pointermove and
// never touches the sim budget pool, so previewing cannot change
// sim outcomes.
import { G, clamp, type Unit } from './core';
import { ARTILLERY, WEAPONS } from './data/weapons/index';
import { emitToast } from './contracts/events';
import {
  createPathJob, idleAnchorCorrection, PathQueue, PATH_BUDGET_PER_TICK,
  prebuildPathGrids, waypointArrival,
  type MoveClass, type PathJob, type PathPoint, type PathResult,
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
  /** True while the routed result is still in the path queue; the
   *  unit marches the provisional straight leg meanwhile. */
  pending: boolean;
}

const pathStates = new WeakMap<Unit, PathState>();
let nextGen = 1;

// ---------------------------------------------------------- path queue
interface QueuedOrder {
  unit: Unit;
  gen: number;
  quiet: boolean;
}
const pathQueue = new PathQueue<QueuedOrder>();
let simTick = 0;
let pumpScheduled = false;
/** Per-tick expansion pool, keyed by battleTime: every order issued
 *  during one stepSim (AI phase) plus the end-of-tick pump share one
 *  PATH_BUDGET_PER_TICK pool. Player orders between frames draw on
 *  the last tick's remaining pool for their immediate slice; the
 *  queued remainder resolves on following ticks. While paused the
 *  pool does not refill (battleTime frozen), so queued routes resolve
 *  on unpause - pause duration cannot change sim outcomes. */
let poolTime = -1;
let poolSpent = 0;
function poolRemaining(): number {
  if (G.battleTime !== poolTime) { poolTime = G.battleTime; poolSpent = 0; }
  return Math.max(0, PATH_BUDGET_PER_TICK - poolSpent);
}
function ensurePumpScheduled() {
  if (pumpScheduled || !pathQueue.size) return;
  pumpScheduled = true;
  G.pendingOrders.push({ at: G.battleTime, run: pumpPaths });
}
function pumpPaths() {
  pumpScheduled = false;
  simTick++;
  const { spent } = pathQueue.pump(poolRemaining(), simTick);
  poolSpent += spent;
  ensurePumpScheduled();
}
/** Battle setup: drop any queued searches from the previous battle.
 *  Called by battle.ts startBattle. */
export function resetPathQueue() {
  pathQueue.clear();
  pumpScheduled = false;
  poolTime = -1;
  poolSpent = 0;
  previewJob?.job.cancel();
  previewJob = null;
}
/** Battle setup: prebuild the per-class cost grids so no order pays
 *  grid construction inside a frame. Called by battle.ts. */
export function prebuildBattlePathGrids() {
  prebuildPathGrids(terrainField());
}
/** QA/debug probe: queued searches waiting on the budget. */
export function pendingPathCount(): number { return pathQueue.size; }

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
  // Stale queued search for this unit (new order/attack/halt/routing
  // supersedes it): cancel so it never spends budget or lands late.
  pathQueue.cancelWhere(e => e.payload.unit === u);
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

/** Drag-preview search state: one job at a time, stepped in bounded
 *  slices on each previewMoveOrder call (pointermove-driven). It
 *  deliberately does NOT draw on the sim tick budget pool or the
 *  path queue: previewing is UI work and must not delay queued
 *  orders or change sim outcomes. While unresolved the provisional
 *  straight leg is returned (flagged provisional); input re-queries
 *  on the next pointermove and picks up the routed result. */
let previewJob: {
  unit: Unit; x: number; z: number; width: number; direct: boolean;
  sx: number; sz: number; job: PathJob;
} | null = null;
const PREVIEW_SLICE_UNITS = 1500;

/** Order-preview data for a hypothetical move (input lane): same
 *  search, class, width and stamp as the order itself. No sim state
 *  change; returns the provisional leg until the search resolves. */
export function previewMoveOrder(
  u: Unit, x: number, z: number, width = 0, opts: MoveOrderOptions = {},
): PathResult {
  const destX = clamp(x, -225, 225), destZ = clamp(z, -165, 165);
  const effWidth = width > 0 ? width : unitWidth(u);
  const direct = !!opts.direct;
  if (!previewJob || previewJob.unit !== u
      || previewJob.x !== destX || previewJob.z !== destZ
      || previewJob.width !== effWidth || previewJob.direct !== direct
      || Math.hypot(previewJob.sx - u.x, previewJob.sz - u.z) > 5) {
    previewJob?.job.cancel();
    previewJob = {
      unit: u, x: destX, z: destZ, width: effWidth, direct,
      sx: u.x, sz: u.z,
      job: createPathJob(terrainField(), u.x, u.z, destX, destZ, {
        cls: moveClassForUnit(u), width: effWidth, direct,
        extraCostAt: orderStamp(u),
      }),
    };
  }
  const job = previewJob.job;
  if (!job.done) job.step(PREVIEW_SLICE_UNITS);
  return job.done ? job.result! : job.provisional;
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

/** Land a resolved routed result on a marching unit: swap the
 *  provisional leg for the real waypoints (or lock the anchor when
 *  already there / nowhere nearer), toast the explanation for player
 *  orders. The existing follower chain picks the new points up; no
 *  second chain is scheduled here. */
function applyRoutedResult(u: Unit, st: PathState, result: PathResult,
                           quiet: boolean) {
  st.pending = false;
  st.result = result;
  st.points = result.points;
  st.idx = 0;
  st.final = result.destination;
  st.anchor = null;
  st.computedAt = G.battleTime;
  st.lastX = u.x; st.lastZ = u.z; st.lastProgressAt = G.battleTime;
  u.order = 'move'; u.target = null;
  if (!result.points.length) {
    lockIdleAnchor(u, st);
  } else {
    u.destX = result.points[0].x; u.destZ = result.points[0].z;
    u.hasDest = true;
    u.waypoint = result.destination;
  }
  if (!quiet && isPlayer(u) && result.reason
      && (result.status === 'unreachable' || result.narrowed
        || result.cost / Math.max(1, result.length) >= 1.6)) {
    emitToast(`${u.name}: ${result.reason}.`,
      result.status === 'unreachable' ? 'bad' : '');
  }
}

/** Spend this tick's remaining pool on the job immediately (short
 *  searches land before the movement phase, as the synchronous
 *  search did); queue the remainder at player/AI priority. */
function submitJob(u: Unit, st: PathState, job: PathJob, quiet: boolean) {
  const used = job.step(poolRemaining());
  poolSpent += used;
  if (job.done) {
    applyRoutedResult(u, st, job.result!, quiet);
    return;
  }
  const priority = isPlayer(u) && !G.aiVsAi ? 0 : 2;
  pathQueue.enqueue(job, priority, { unit: u, gen: st.gen, quiet },
    (payload, result) => {
      const cur = pathStates.get(payload.unit);
      if (!cur || cur.gen !== payload.gen) return; // superseded
      if (payload.unit.state === 'routing'
          || payload.unit.state === 'destroyed'
          || payload.unit.state === 'escaped'
          || payload.unit.onWall || payload.unit.wallPath.length) {
        clearPath(payload.unit);
        return;
      }
      applyRoutedResult(payload.unit, cur, result, payload.quiet);
    }, simTick);
  ensurePumpScheduled();
}

function followPath(u: Unit, gen: number) {
  const st = pathStates.get(u);
  if (!st || st.gen !== gen) return;
  if (u.state === 'routing' || u.state === 'destroyed'
      || u.state === 'escaped' || u.onWall || u.wallPath.length) {
    clearPath(u);
    return;
  }
  if (st.pending) {
    // Marching (or waiting at) the provisional leg while the routed
    // result resolves: no waypoint advance, no blockage repath, no
    // anchor lock until it lands. Keep the chain alive and the
    // blockage clock reset so it starts at resolution.
    st.lastX = u.x; st.lastZ = u.z; st.lastProgressAt = G.battleTime;
    scheduleFollower(u, gen);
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
    // Repath through the queue like any order (AI priority unless a
    // player unit): provisional straight leg meanwhile, routed
    // result lands via applyRoutedResult.
    const job = createPathJob(terrainField(), u.x, u.z,
      st.final.x, st.final.z, {
        cls: st.cls, width: st.width, direct: st.direct,
        extraCostAt: orderStamp(u),
      });
    const initial = job.done ? job.result! : job.provisional;
    st.result = initial;
    st.points = initial.points;
    st.idx = 0;
    st.final = initial.destination;
    st.pending = !job.done;
    if (!initial.points.length) { lockIdleAnchor(u, st); return; }
    u.destX = initial.points[0].x; u.destZ = initial.points[0].z;
    u.hasDest = true; u.order = 'move';
    u.waypoint = st.final;
    if (!job.done) submitJob(u, st, job, true);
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
  const prev = pathStates.get(u);
  // Same order re-issued while its search is still queued (AI orders
  // ~1/s per unit): keep the job and provisional leg instead of
  // cancelling and restarting the search every second.
  if (prev && prev.pending && prev.direct === direct && prev.cls === cls
      && Math.abs(prev.width - effWidth) < 4
      && Math.hypot(prev.final.x - destX, prev.final.z - destZ) < 6) {
    prev.facing = facing;
    return true;
  }
  // Reuse: AI re-issues near-identical move orders ~1/s per unit. Same
  // destination neighbourhood, same class/width/mode, still marching:
  // keep the route (spec s5 perf budget) instead of re-searching.
  let result: PathResult | null = null;
  let job: PathJob | null = null;
  if (prev && !prev.pending && !prev.anchor && prev.direct === direct
      && prev.cls === cls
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
    job = createPathJob(terrainField(), u.x, u.z, destX, destZ, {
      cls, width: effWidth, direct, extraCostAt: orderStamp(u),
    });
  }
  clearPath(u);
  const initial = result ?? (job!.done ? job!.result! : job!.provisional);
  const st: PathState = {
    gen: nextGen++, result: initial, points: initial.points, idx: 0,
    final: initial.destination, facing, width: effWidth, direct, cls,
    anchor: null, anchorCorrections: 0, repaths: 0,
    lastX: u.x, lastZ: u.z, lastProgressAt: G.battleTime,
    computedAt: G.battleTime,
    pending: !!job && !job.done,
  };
  pathStates.set(u, st);
  u.order = 'move'; u.target = null; // meleeMode stance persists
  if (!initial.points.length) {
    // Already there, or unreachable with nowhere nearer to offer:
    // stop here, anchor locked, explanation toasted below.
    lockIdleAnchor(u, st);
  } else {
    u.destX = initial.points[0].x; u.destZ = initial.points[0].z;
    u.hasDest = true;
    u.waypoint = initial.destination;
    scheduleFollower(u, st.gen);
  }
  if (job && !job.done) {
    // Immediate slice of this tick's pool, remainder queued; the
    // routed result (and its toast) lands via applyRoutedResult.
    submitJob(u, st, job, quiet);
  } else if (!quiet && isPlayer(u) && initial.reason
      && (initial.status === 'unreachable' || initial.narrowed
        || initial.cost / Math.max(1, initial.length) >= 1.6)) {
    emitToast(`${u.name}: ${initial.reason}.`,
      initial.status === 'unreachable' ? 'bad' : '');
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
    computedAt: G.battleTime, pending: false,
  });
}
