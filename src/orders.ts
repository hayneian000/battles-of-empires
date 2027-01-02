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
//
// Path-timing lever (docs/changelog/path-timing-lever.md):
// provisional-leg marching desynced AI assault waves (observer
// recheck: Plevna/Hastings historical majorities inverted), so
// AI-controlled units now hold position while their routed path is
// queued (bounded AI_PATH_HOLD_MAX_S sim-seconds per pending chain,
// then release to the provisional leg) and march the routed line
// from the order point when it lands. Player orders are unchanged:
// immediate provisional leg, feel first.
import { clearAmmoMode, commandState } from './command';
import { G, clamp, type Unit } from './core';
import { ARTILLERY, WEAPONS } from './data/weapons/index';
import { emitToast } from './contracts/events';
import {
  AI_PATH_HOLD_MAX_S, createPathJob, EXACT_FINISH_RADIUS,
  idleAnchorCorrection, PathQueue, PATH_BUDGET_PER_TICK,
  prebuildPathGrids, setExactFinish, setFormationNarrowHalfWidth,
  shouldHoldForPath, sidestepWaypoint, stuckRecovery, waypointArrival,
  type MoveClass, type PathJob, type PathPoint, type PathResult,
  type PathWorkObstacle,
} from './pathfind';
import { terrainField } from './terrain';
import {
  DEPLOYABLES, deployablePathCost, isDeployableKind,
} from './deployment-core';
import {
  difficultyTerrainScale, threatCostAt, type ThreatSource,
} from './terrain-combat';
import { isPlayer, unitWidth, unseenBy } from './units';
import { isBastionFeature, isBatterableFeature } from './fort';


// === PURE ORDER ACK CORE BEGIN ===
// Order acknowledgement text (lane O). Before: a tap-move acked with
// marker+drum only - no destination distance, path cost or blocked
// reason unless the route was bad enough to toast; attack acked the
// target name only. These pure builders turn the SAME PathResult the
// order runs on into one short line for the info bar (wraps on
// mobile, auto-hides, never stacks like toasts). Extracted by
// tests/ai-order-feedback.test.mjs exactly as run.
export interface AckPath {
  status: string; length: number; cost: number; reason: string;
  tooltip: string; narrowed: boolean; provisional?: boolean;
}
export function facingDeg(facing: number): number {
  return Math.round(((facing * 180 / Math.PI) % 360 + 360) % 360);
}
/** Move ack: who, how far, route cost/reason, facing when ordered.
 *  Blocked/unreachable names the reason and where they will stop. */
export function moveAckText(name: string, count: number,
                            path: AckPath | null,
                            facing: number | null): string {
  const who = count > 1 ? `${count} units` : name;
  const face = facing !== null ? `, facing ${facingDeg(facing)}\u00b0` : '';
  if (!path) return `${who}: moving${face}.`;
  const dist = Math.round(path.length);
  if (path.status === 'unreachable')
    return `${who}: blocked - ${path.reason || 'no route there'}`
      + ` (${dist}m to nearest reachable ground${face}).`;
  if (path.status === 'already' || dist < 3)
    return `${who}: already there${face}.`;
  const costRatio = path.cost / Math.max(1, path.length);
  const slow = costRatio >= 1.6 ? ', slow going'
    : costRatio >= 1.25 ? ', rough going' : '';
  const why = path.reason ? ` - ${path.reason}` : '';
  const routing = path.provisional ? ' (routing\u2026)' : '';
  return `${who}: moving ${dist}m${slow}${why}${face}${routing}.`;
}
/** Attack ack: target, distance, melee/fire and range state. */
export function attackAckText(name: string, count: number,
                              targetName: string, distM: number,
                              melee: boolean,
                              weaponRange: number | null): string {
  const who = count > 1 ? `${count} units` : name;
  const d = Math.round(distM);
  if (melee) return `${who}: charging ${targetName} (${d}m).`;
  if (weaponRange !== null && distM > weaponRange)
    return `${who}: advancing on ${targetName} (${d}m, range ${weaponRange}m).`;
  return `${who}: firing on ${targetName} (${d}m, in range).`;
}
/** Structural feature subset the obstacle naming reads. */
export interface ObstacleFeature {
  kind: string; x: number; z: number; w: number; d: number;
  rot?: number; label?: string; destroyed: boolean;
}
export interface ObstacleRiver {
  x1: number; z1: number; x2: number; z2: number;
  width: number; width2?: number; name?: string;
}
/** Player name for a blocking feature (lane 3l): the authored label
 *  when there is one ("Grivita 1 parapet", "Grivita village"), else
 *  the kind in plain words. Null for kinds that never block a route
 *  (woods, fence, stakes slow a march; they do not seal it off). */
export function featureObstacleName(f: ObstacleFeature): string | null {
  const label = f.label?.trim();
  switch (f.kind) {
    case 'wall': return label ?? 'the wall';
    case 'gate': return label ?? 'the gate';
    case 'tower': return label ?? 'the tower';
    case 'building': return label ?? 'a building';
    case 'tent': return label ?? 'the camp tents';
    case 'supply': return label ?? 'the supply wagons';
    case 'redoubt': case 'earthwork':
      return label ? `the ${label} parapet` : 'the redoubt parapet';
    case 'trench': return label ? `the ${label}` : 'the trench';
    case 'gabion': return 'the gabionade';
    case 'cheval': return 'the cheval de frise';
    default: return null;
  }
}
function inFeature(f: ObstacleFeature, x: number, z: number): boolean {
  let dx = x - f.x, dz = z - f.z;
  if (f.rot) {
    const c = Math.cos(f.rot), s = Math.sin(f.rot);
    const lx = dx * c + dz * s, lz = -dx * s + dz * c;
    dx = lx; dz = lz;
  }
  return Math.abs(dx) < f.w / 2 && Math.abs(dz) < f.d / 2;
}
/** Why a preview footprint centre is blocked, named (was a bare
 *  BLOCKED). Rotation and authored labels honoured (lane 3l). */
export function blockedReasonAt(
    x: number, z: number,
    features: ObstacleFeature[],
    inRiver: boolean): string | null {
  if (Math.abs(x) > 228 || Math.abs(z) > 168) return 'off the field';
  for (const f of features) {
    if (f.destroyed) continue;
    const name = featureObstacleName(f);
    if (name && inFeature(f, x, z)) return name;
  }
  if (inRiver) return 'deep water';
  return null;
}
/** First named obstacle on the straight line start -> target: a
 *  blocking feature the line crosses, or a named river it fords
 *  into. This is what seals a cut-off destination off, so the
 *  no-route reason can name it (lane 3l). */
export function obstacleBetween(
    sx: number, sz: number, tx: number, tz: number,
    features: ObstacleFeature[],
    rivers: ObstacleRiver[]): string | null {
  const length = Math.hypot(tx - sx, tz - sz);
  const n = Math.max(1, Math.ceil(length / 2));
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const x = sx + (tx - sx) * t, z = sz + (tz - sz) * t;
    for (const f of features) {
      if (f.destroyed) continue;
      const name = featureObstacleName(f);
      if (name && inFeature(f, x, z)) return name;
    }
    for (const r of rivers) {
      if (!r.name) continue;
      const dx = r.x2 - r.x1, dz = r.z2 - r.z1;
      const len2 = dx * dx + dz * dz || 1;
      const u = Math.max(0, Math.min(1,
        ((x - r.x1) * dx + (z - r.z1) * dz) / len2));
      const halfW = ((r.width + (r.width2 ?? r.width)) / 2) / 2 + 1;
      if (Math.hypot(x - (r.x1 + dx * u), z - (r.z1 + dz * u)) < halfW)
        return `the ${r.name} (deep water)`;
    }
  }
  return null;
}
/** Refine a pathfind no-route reason with the actual feature/river
 *  name when the straight line crosses one. Idempotent: a reason
 *  that already names a feature is left alone. */
export function namedObstacleReason(
    reason: string, sx: number, sz: number, tx: number, tz: number,
    features: ObstacleFeature[], rivers: ObstacleRiver[]): string {
  if (!reason.startsWith('No route')) return reason;
  const name = obstacleBetween(sx, sz, tx, tz, features, rivers);
  if (!name || reason.includes(name)) return reason;
  const inside = features.some(f => !f.destroyed
    && featureObstacleName(f) === name && inFeature(f, tx, tz));
  return inside
    ? `No route - that ground is inside ${name}; nearest reachable ground marked`
    : `No route - ${name} blocks the way; nearest reachable ground marked`;
}
/** Lane 3k: mounted troops on the ground cannot melee men on a wall
 *  walk or parapet firing step - horses do not climb. Dismounted
 *  cavalry is foot and may assault; a unit already on the works may
 *  fight along them. Missile fire at men on the works stays legal:
 *  this gates melee/charge orders and melee contact only. */
export function canMeleeTarget(
    attacker: { mounted: boolean; dismounted: boolean; onWall: boolean },
    target: { onWall: boolean }): boolean {
  return !(attacker.mounted && !attacker.dismounted
    && !attacker.onWall && target.onWall);
}
export function meleeRejectText(name: string, worksName: string): string {
  return `${name}: cavalry cannot charge men on ${worksName}. `
    + 'Dismount first, or send infantry.';
}
// === PURE ORDER ACK CORE END ===

// === PURE GROUP SPREAD CORE BEGIN ===
// Lane S: group attack target spread. A group melee order used to
// pile every attacker onto the one clicked enemy, so rear units
// queued behind the front pair and never fought. Melee attackers
// beyond CAP on one target spread to the nearest under-attacked
// enemy near that target. Ranged fire is untouched: focus fire and
// the ordered-target hold (command.ts) stay exactly as ordered.
// Pure so tests/design-ui.test.mjs extracts it exactly as run.
export interface SpreadUnit { id: number; x: number; z: number;
  side: string; state: string; targetId: number | null }
export const GROUP_ATTACK_CAP = 2;
export const GROUP_SPREAD_RADIUS = 95;
export function spreadTargetId(attacker: SpreadUnit, primaryId: number,
    units: SpreadUnit[], cap = GROUP_ATTACK_CAP,
    radius = GROUP_SPREAD_RADIUS): number {
  const primary = units.find(u => u.id === primaryId);
  if (!primary) return primaryId;
  const attackersOn = (enemyId: number) => units.filter(u =>
    u.id !== attacker.id && u.side === attacker.side &&
    u.targetId === enemyId && u.state !== 'routing' &&
    u.state !== 'destroyed' && u.state !== 'escaped').length;
  if (attackersOn(primaryId) < cap) return primaryId;
  const candidates = units
    .filter(u => u.side !== attacker.side && u.id !== primaryId &&
      u.state !== 'routing' && u.state !== 'destroyed' &&
      u.state !== 'escaped' &&
      Math.hypot(u.x - primary.x, u.z - primary.z) <= radius &&
      attackersOn(u.id) < cap)
    .sort((a, b) => attackersOn(a.id) - attackersOn(b.id) ||
      Math.hypot(a.x - attacker.x, a.z - attacker.z) -
      Math.hypot(b.x - attacker.x, b.z - attacker.z));
  return candidates.length ? candidates[0].id : primaryId;
}
// === PURE GROUP SPREAD CORE END ===


export interface MoveOrderOptions {
  /** Straight line regardless of cost (direct-order modifier). */
  direct?: boolean;
  /** Finish on the exact destination, not inside the normal 2.2m
   *  arrival radius. Formation-drag orders only (input.ts). */
  exact?: boolean;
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
  /** Best distance to current waypoint (stuck = no improvement). */
  bestDist: number;
  computedAt: number;
  /** True while the routed result is still in the path queue. */
  pending: boolean;
  /** AI hold-until-routed (path-timing lever): while pending, an
   *  AI-controlled unit holds position instead of marching the
   *  provisional straight leg, until the routed result lands or
   *  holdUntil (sim-time, anchored at the pending chain's first
   *  hold so re-issued orders cannot extend it) passes and it
   *  releases to the provisional leg. Player units never hold. */
  holding: boolean;
  holdUntil: number;
  /** Exact-finish (formation drag); exactCorrections bounds re-marches
   *  if the unit idles short of the planned place (feature push-out). */
  exact: boolean;
  exactCorrections: number;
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

/** Remaining route for the order line (#115): every bend still to
 *  walk plus the final spot the unit will really end at (the nearest
 *  reachable point when the ordered spot cannot be reached). Null
 *  once arrived/halted (anchor locked) or with no live path, so the
 *  drawing clears itself. destX/destZ hold only the current
 *  waypoint; drawing from them showed the next bend, not the order. */
export function remainingRouteFor(u: Unit):
    { points: PathPoint[]; final: PathPoint } | null {
  const st = pathStates.get(u);
  if (!st || st.anchor || st.idx >= st.points.length) return null;
  const points = st.points.slice(st.idx);
  const last = points[points.length - 1];
  if (Math.hypot(last.x - st.final.x, last.z - st.final.z) > .01)
    points.push(st.final);
  return { points, final: st.final };
}

/** Locked idle anchor, or null while the unit has a live order. */
export function idleAnchorFor(u: Unit): PathPoint | null {
  return pathStates.get(u)?.anchor ?? null;
}

/** AI-controlled for path-timing purposes: both sides in AI-vs-AI,
 *  the enemy side against a human. Player units keep the immediate
 *  provisional leg (feel first). */
function aiControlledUnit(u: Unit): boolean { return !isPlayer(u); }

/** Enter the hold state for a pending AI order: stand at the order
 *  point (order stays 'move', no destination) until the routed
 *  result lands or the chain deadline passes. */
function beginHold(u: Unit, st: PathState) {
  st.holding = true;
  u.hasDest = false;
  u.destX = u.x; u.destZ = u.z;
  u.waypoint = st.final;
}

function clearPath(u: Unit) {
  setFormationNarrowHalfWidth(u, null); // reform: no lane, no fold
  setExactFinish(u, null); // a superseding order owns its own finish
  const st = pathStates.get(u);
  if (st) st.gen = -1; // stale follower ticks no-op
  pathStates.delete(u);
  u.waypoint = null;
  // Stale queued search for this unit (new order/attack/halt/routing
  // supersedes it): cancel so it never spends budget or lands late.
  pathQueue.cancelWhere(e => e.payload.unit === u);
}

/** Friendly-unit soft stamp (spec s3.6 dynamic stamp): routes bend
 *  around formed friends instead of marching through them. The
 *  inner cost must be steep: at 1.35x the clean-straight-line
 *  shortcut accepted a route straight through a friend and only
 *  separation pushed the regiments apart (#74, #110 review). Enemy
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
      if (d2 < 100) m = Math.max(m, 2.5);
      else if (d2 < 484) m = Math.max(m, 1.3);
    }
    return m;
  };
}

/** Placed deployable works snapshot for the pather (lane D): the
 *  bake predates deployment, so live works ride every order/preview/
 *  repath as oriented-rect obstacles with the class climb cost
 *  (deployment-core pathCost). Destroyed works are rubble and drop
 *  out; a work destroyed mid-route is re-read on the next repath. */
function worksForPath(cls: MoveClass): PathWorkObstacle[] {
  const out: PathWorkObstacle[] = [];
  for (const f of G.features) {
    if (f.destroyed || !isDeployableKind(f.def.kind)) continue;
    out.push({
      x: f.def.x, z: f.def.z, hw: f.def.w / 2, hd: f.def.d / 2,
      facing: f.def.facing ?? 0,
      cost: deployablePathCost(f.def.kind, cls),
      label: DEPLOYABLES[f.def.kind].label.toLowerCase(),
    });
  }
  return out;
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
    if (unseenBy(u, e, d)) continue;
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
        works: worksForPath(moveClassForUnit(u)),
      }),
    };
  }
  const job = previewJob.job;
  if (!job.done) job.step(PREVIEW_SLICE_UNITS);
  const result = job.done ? job.result! : job.provisional;
  if (job.done) enrichObstacleReason(u, result);
  return result;
}

/** Lane 3l: refine a no-route reason from the bake's surface name
 *  ("a wall or building") to the actual feature/river sealing the
 *  destination off ("the Grivita 1 parapet", "the Racova"). Runs
 *  once per result; the preview and the order share the text. */
function enrichObstacleReason(u: Unit, result: PathResult): void {
  if (result.status !== 'unreachable' || !result.reason) return;
  result.reason = namedObstacleReason(result.reason, u.x, u.z,
    result.requested.x, result.requested.z,
    G.features.map(f => ({ ...f.def, destroyed: f.destroyed })),
    G.scenario.river ?? []);
  result.tooltip = `${result.reason} · ${Math.round(result.length)}m`;
}

/** Record/clear the lane fold from a path result: narrowed routes
 *  (and direct orders through a lane narrower than the formation)
 *  fold the men to the clearance the route actually has; anything
 *  else reforms to full width. movement.ts owns the slot fold. */
function applyNarrowing(u: Unit, result: PathResult) {
  if (result.narrowed)
    setFormationNarrowHalfWidth(u, Math.min(6, Math.max(2.5, result.clearance)));
  else if (result.reason.includes('will column'))
    setFormationNarrowHalfWidth(u, 4.5); // direct: lane width unknown, column
  else setFormationNarrowHalfWidth(u, null);
}

function scheduleFollower(u: Unit, gen: number, delay = 0.25) {
  G.pendingOrders.push({
    at: G.battleTime + delay,
    run: () => followPath(u, gen),
  });
}

function lockIdleAnchor(u: Unit, st: PathState) {
  setFormationNarrowHalfWidth(u, null); // arrived: reform full width
  st.anchor = { x: u.x, z: u.z };
  // Exact-finish: drift correction marches back onto the anchor exactly.
  if (st.exact) setExactFinish(u, st.anchor);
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
  enrichObstacleReason(u, result);
  st.pending = false;
  st.holding = false;
  st.holdUntil = 0;
  st.result = result;
  st.points = result.points;
  st.idx = 0;
  st.final = result.destination;
  st.anchor = null;
  st.computedAt = G.battleTime;
  st.lastX = u.x; st.lastZ = u.z; st.lastProgressAt = G.battleTime;
  st.bestDist = result.points.length
    ? Math.hypot(result.points[0].x - u.x, result.points[0].z - u.z) : 0;
  applyNarrowing(u, result);
  if (st.exact) setExactFinish(u, result.destination);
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
    // Waiting for the routed result: AI units hold position (see
    // beginHold), player units march the provisional leg. Either
    // way: no waypoint advance, no blockage repath, no anchor lock
    // until it lands. Keep the chain alive and the blockage clock
    // reset so it starts at resolution. A hold whose bounded
    // deadline passes (queue starvation) or whose unit gets engaged
    // releases to the provisional leg here.
    if (st.holding && !shouldHoldForPath({
          aiControlled: aiControlledUnit(u), engaged: u.engaged,
          now: G.battleTime, holdUntil: st.holdUntil })) {
      st.holding = false;
      if (st.points.length) {
        u.destX = st.points[0].x; u.destZ = st.points[0].z;
        u.hasDest = true; u.order = 'move'; u.waypoint = st.final;
      }
    }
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
      st.bestDist = Math.hypot(anchor.x - u.x, anchor.z - u.z);
      scheduleFollower(u, gen);
    }
    return;
  }
  if (u.order === 'idle' && !u.hasDest) {
    // movement.ts arrival idled us at the waypoint between ticks.
    // Exact-finish gets no 4.5m floor: idle short of the planned place
    // re-marches onto it, bounded (a place in a building cannot loop).
    const adv = waypointArrival(st.points, st.idx, u.x, u.z, st.width,
      st.exact ? 0 : 4.5, st.exact ? EXACT_FINISH_RADIUS : 2.2);
    if (adv.arrived) {
      st.idx = adv.idx;
      if (adv.done || !adv.next) { lockIdleAnchor(u, st); return; }
      u.destX = adv.next.x; u.destZ = adv.next.z;
      u.hasDest = true; u.order = 'move'; u.waypoint = st.final;
      st.lastX = u.x; st.lastZ = u.z; st.lastProgressAt = G.battleTime;
      st.bestDist = Math.hypot(adv.next.x - u.x, adv.next.z - u.z);
      scheduleFollower(u, gen);
    } else if (st.exact && !u.engaged && !u.target
        && st.idx === st.points.length - 1) {
      if (st.exactCorrections >= 3) { lockIdleAnchor(u, st); return; }
      st.exactCorrections++;
      u.destX = st.final.x; u.destZ = st.final.z;
      u.hasDest = true; u.order = 'move'; u.waypoint = st.final;
      st.lastX = u.x; st.lastZ = u.z; st.lastProgressAt = G.battleTime;
      st.bestDist = Math.hypot(st.final.x - u.x, st.final.z - u.z);
      scheduleFollower(u, gen);
    }
    return; // halted/attacked elsewhere: generation guard owns cleanup
  }
  if (u.order !== 'move' || !u.hasDest) return; // superseded elsewhere
  if (!st.points[st.idx]) { lockIdleAnchor(u, st); return; }
  const adv = waypointArrival(st.points, st.idx, u.x, u.z, st.width, 0,
    st.exact ? EXACT_FINISH_RADIUS : 2.2);
  if (adv.arrived) {
    st.idx = adv.idx;
    st.lastX = u.x; st.lastZ = u.z; st.lastProgressAt = G.battleTime;
    if (adv.done || !adv.next) { lockIdleAnchor(u, st); return; }
    u.destX = adv.next.x; u.destZ = adv.next.z;
    u.waypoint = st.final;
    st.bestDist = Math.hypot(adv.next.x - u.x, adv.next.z - u.z);
    scheduleFollower(u, gen);
    return;
  }
  // Stuck recovery (pathfind.stuckRecovery): no distance-to-waypoint
  // improvement for 4s while unengaged. Escalates sidestep+narrow ->
  // repath narrower/routed -> repath minimum width -> halt with an
  // explanation, instead of the old same-parameters repath x2 then a
  // silent stop (and displacement-based progress that circling reset
  // forever). Attempts are bounded per order (st.repaths).
  const wp = st.points[st.idx];
  const verdict = stuckRecovery({
    dist: Math.hypot(wp.x - u.x, wp.z - u.z), now: G.battleTime,
    bestDist: st.bestDist, since: st.lastProgressAt,
    attempts: st.repaths, engaged: u.engaged,
  });
  st.bestDist = verdict.bestDist; st.lastProgressAt = verdict.since;
  st.lastX = u.x; st.lastZ = u.z;
  if (verdict.action === 'sidestep') {
    st.repaths++;
    setFormationNarrowHalfWidth(u, 4);
    const side = sidestepWaypoint(u.x, u.z, wp, u.id % 2 ? 1 : -1);
    st.points.splice(st.idx, 0, side);
    u.destX = side.x; u.destZ = side.z; u.hasDest = true; u.order = 'move';
    st.bestDist = Math.hypot(side.x - u.x, side.z - u.z);
    if (isPlayer(u)) emitToast(
      `${u.name}: jammed, sidestepping and narrowing to get through.`);
  } else if (verdict.action === 'repath-narrow'
      || verdict.action === 'repath-route') {
    st.repaths++;
    const width = verdict.action === 'repath-narrow'
      ? Math.max(6, st.width * .45) : 6;
    st.width = width;
    // Routed, never direct: a direct leg is what jammed. Provisional
    // straight leg meanwhile, routed result via applyRoutedResult.
    const job = createPathJob(terrainField(), u.x, u.z,
      st.final.x, st.final.z, {
        cls: st.cls, width, direct: false, extraCostAt: orderStamp(u),
        works: worksForPath(st.cls),
      });
    const initial = job.done ? job.result! : job.provisional;
    st.result = initial;
    st.points = initial.points;
    st.idx = 0;
    st.final = initial.destination;
    if (st.exact) setExactFinish(u, st.final);
    st.pending = !job.done;
    st.direct = false;
    if (!initial.points.length) { lockIdleAnchor(u, st); return; }
    applyNarrowing(u, initial);
    if (!initial.narrowed) setFormationNarrowHalfWidth(u, width / 2);
    u.order = 'move';
    st.bestDist = Math.hypot(initial.points[0].x - u.x,
      initial.points[0].z - u.z);
    if (isPlayer(u)) emitToast(
      `${u.name}: still jammed, re-routing in column.`);
    // AI units hold for the routed path (path-timing lever); player
    // units march the provisional leg immediately.
    if (st.pending && shouldHoldForPath({
          aiControlled: aiControlledUnit(u), engaged: u.engaged,
          now: G.battleTime,
          holdUntil: G.battleTime + AI_PATH_HOLD_MAX_S })) {
      st.holdUntil = G.battleTime + AI_PATH_HOLD_MAX_S;
      beginHold(u, st);
    } else {
      u.destX = initial.points[0].x; u.destZ = initial.points[0].z;
      u.hasDest = true;
      u.waypoint = st.final;
    }
    if (!job.done) submitJob(u, st, job, true);
  } else if (verdict.action === 'halt') {
    if (isPlayer(u)) emitToast(
      `${u.name} cannot get through - halting here.`, 'bad');
    lockIdleAnchor(u, st);
    return;
  }
  scheduleFollower(u, gen);
}

export function orderMove(u: Unit, x: number, z: number, facing: number | null = null, width = 0, quiet = false, opts: MoveOrderOptions = {}): boolean {
  if (u.state === 'routing') { if (!quiet && isPlayer(u)) emitToast(`${u.name}: routing, will not obey orders.`, 'bad'); return false; }
  if (u.state === 'destroyed' || u.state === 'escaped') return false;
  if (!u.awake) { if (!quiet && isPlayer(u)) emitToast(`${u.name}: asleep. The alarm must rise before they can act.`, 'bad'); return false; }
  const destX = clamp(x, -225, 225), destZ = clamp(z, -165, 165);
  u.destFacing = facing; if (width > 0) u.width = width;
  u.revealed = true;
  // A fresh order cancels resupply/withdraw mode and any ordered
  // fire target (the resupply order itself re-sets the mode after
  // calling orderMove - see ai.ts / hud.ts).
  clearAmmoMode(u); commandState(u).orderedTargetId = null;
  commandState(u).batterFeature = null;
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
    prev.exact = !!opts.exact;
    setExactFinish(u, opts.exact ? { x: destX, z: destZ } : null);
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
      works: worksForPath(cls),
    });
  }
  clearPath(u);
  const initial = result ?? (job!.done ? job!.result! : job!.provisional);
  if (!job || job.done) enrichObstacleReason(u, initial);
  const st: PathState = {
    gen: nextGen++, result: initial, points: initial.points, idx: 0,
    final: initial.destination, facing, width: effWidth, direct, cls,
    anchor: null, anchorCorrections: 0, repaths: 0,
    lastX: u.x, lastZ: u.z, lastProgressAt: G.battleTime,
    bestDist: initial.points.length
      ? Math.hypot(initial.points[0].x - u.x, initial.points[0].z - u.z) : 0,
    computedAt: G.battleTime,
    pending: !!job && !job.done,
    holding: false,
    exact: !!opts.exact, exactCorrections: 0,
    // Chain-anchored deadline: a restart while the previous search
    // was still pending inherits its deadline, so re-issued orders
    // with a shifting destination cannot hold the unit forever.
    holdUntil: prev && prev.pending && prev.holdUntil > 0
      ? prev.holdUntil
      : G.battleTime + AI_PATH_HOLD_MAX_S,
  };
  pathStates.set(u, st);
  if (st.exact) setExactFinish(u, initial.destination);
  if (!st.pending) applyNarrowing(u, initial);
  u.order = 'move'; u.target = null; // meleeMode stance persists
  if (!initial.points.length) {
    // Already there, or unreachable with nowhere nearer to offer:
    // stop here, anchor locked, explanation toasted below.
    lockIdleAnchor(u, st);
  } else if (st.pending && shouldHoldForPath({
        aiControlled: aiControlledUnit(u), engaged: u.engaged,
        now: G.battleTime, holdUntil: st.holdUntil })) {
    // AI order, routed path still queued: hold at the order point
    // instead of marching the provisional straight leg. submitJob
    // below may still land the result this tick (immediate slice),
    // which clears the hold and sets the routed destination.
    beginHold(u, st);
    scheduleFollower(u, st.gen);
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
  // Lane 3k: no ordering cavalry to charge/melee men on a wall walk
  // or parapet. Missile attack (melee=false) stays legal - dragoons
  // and horse archers may shoot up at the works.
  if (melee && !canMeleeTarget(
        { mounted: !!u.def.mounted, dismounted: u.dismounted, onWall: u.onWall },
        target)) {
    if (!quiet && isPlayer(u)) {
      const eseg = G.earthSegments.find(s2 => s2.id === target.wallSeg);
      const wseg = G.wallSegments.find(s2 => s2.id === target.wallSeg);
      const works = eseg ? `the ${eseg.label} parapet`
        : wseg?.kind === 'gatehouse' ? 'the gatehouse top' : 'the wall walk';
      emitToast(meleeRejectText(u.name, works), 'bad');
    }
    return false;
  }
  if (u.state === 'routing') { if (!quiet && isPlayer(u)) emitToast(`${u.name}: routing, will not obey orders.`, 'bad'); return false; }
  if (!u.awake) { if (!quiet && isPlayer(u)) emitToast(`${u.name}: asleep, cannot attack yet.`, 'bad'); return false; }
  // Group melee spread (player orders only; AI keeps its own target
  // choice): the third+ melee attacker on one enemy takes the
  // nearest under-attacked enemy beside it instead of queueing.
  // Sequential group orders (input.ts loops the selection) see each
  // earlier attacker's target, so no input contract change is needed.
  if (melee && !quiet && isPlayer(u)) {
    const spreadId = spreadTargetId(
      { id: u.id, x: u.x, z: u.z, side: u.side, state: u.state,
        targetId: u.target?.id ?? null },
      target.id,
      G.units.map(x => ({ id: x.id, x: x.x, z: x.z, side: x.side,
        state: x.state, targetId: x.target?.id ?? null })));
    if (spreadId !== target.id) {
      const spread = G.units.find(x => x.id === spreadId);
      if (spread && canMeleeTarget(
          { mounted: !!u.def.mounted, dismounted: u.dismounted, onWall: u.onWall }, spread)) {
        emitToast(`${u.name} spreads to ${spread.name} - ${target.name} already has ${GROUP_ATTACK_CAP} attackers.`);
        target = spread;
      }
    }
  }
  clearPath(u);
  u.target = target; u.order = melee ? 'melee' : 'attack'; u.hasDest = false;
  u.revealed = true;
  clearAmmoMode(u);
  // Explicit player order (quiet=false): fire control holds this
  // target (command.ts). AI attack orders stay switchable.
  commandState(u).orderedTargetId = melee || quiet ? null : target.id;
  commandState(u).batterFeature = null;
  if (!quiet && isPlayer(u)) {
    const friendNear = G.units.find(f => f.side === u.side && f !== u && f.state !== 'destroyed' &&
      Math.hypot(f.x-target.x, f.z-target.z) < 14);
    if (friendNear && u.def.missile && !melee)
      emitToast(`Warning: ${friendNear.name} is in the beaten zone - ${u.name} will hold fire until they clear.`, 'bad');
    const d = Math.hypot(u.x-target.x, u.z-target.z);
    if (u.def.missile && !u.def.artillery && melee)
      emitToast(`${u.name} closing to melee - will not stop to fire.`);
    else if (u.def.missile && !melee && d > WEAPONS[u.def.missile].range)
      emitToast(`${u.name} advancing into range (${Math.round(d)}m, weapon range ${WEAPONS[u.def.missile].range}m).`);
  }
  return true;
}

export function haltUnit(u: Unit) {
  clearPath(u);
  clearAmmoMode(u); commandState(u).orderedTargetId = null;
  commandState(u).batterFeature = null;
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
      worksMetres: 0, worksLabel: null,
    },
    points: [], idx: 0, final: { x: u.x, z: u.z }, facing: u.destFacing,
    width: unitWidth(u), direct: false, cls: moveClassForUnit(u),
    anchor: { x: u.x, z: u.z }, anchorCorrections: 1, repaths: 0,
    lastX: u.x, lastZ: u.z, lastProgressAt: G.battleTime, bestDist: 0,
    computedAt: G.battleTime, pending: false, holding: false, holdUntil: 0,
    exact: false, exactCorrections: 0,
  });
}

/** Batter order (siege step 4, #114): guns lay on one wall section
 *  or gate and keep firing at it until it falls (combat.ts
 *  updateFire). Out of range, the battery first advances to gun
 *  range like an attack order, then batters. Bastions refuse.
 *  Returns false with a reason toast. */
export function orderBatter(u: Unit, featureIdx: number, quiet = false): boolean {
  const say = (msg: string) => { if (!quiet && isPlayer(u)) emitToast(msg, 'bad'); };
  const f = G.features[featureIdx];
  if (!f || f.destroyed) { say('That section is already down.'); return false; }
  if (!u.def.artillery) { say(`${u.name}: only guns can batter a wall.`); return false; }
  if (isBastionFeature(f.def)) {
    say(`${u.name}: the bastion is too strong to breach - batter a straight wall section.`);
    return false;
  }
  if (!isBatterableFeature(f.def)) { say(`${u.name}: nothing there to batter.`); return false; }
  // Own wall: the garrison does not batter its own defences. Walls
  // carry no side in the data; the side that spawns manning them
  // owns them.
  const wallSide = f.def.side ?? G.scenario.units
    .find(sp => sp.onWall || sp.plan === 'wall')?.side;
  if (wallSide && wallSide === u.side) {
    say(`${u.name}: that is our own wall - we do not batter it.`);
    return false;
  }
  if (u.state === 'routing') { say(`${u.name}: routing, will not obey orders.`); return false; }
  const range = ARTILLERY[u.def.artillery].range;
  const d = Math.hypot(f.def.x - u.x, f.def.z - u.z);
  clearPath(u);
  u.target = null; u.hasDest = false; u.revealed = true;
  clearAmmoMode(u);
  commandState(u).orderedTargetId = null;
  if (d > range * 0.92) {
    // Advance into range first; orderMove clears the batter target,
    // so set it after. Arrival leaves the unit idle and battering.
    const t = (d - range * 0.75) / d;
    orderMove(u, u.x + (f.def.x - u.x) * t, u.z + (f.def.z - u.z) * t,
      null, 0, true);
  } else {
    u.order = 'idle'; u.destX = u.x; u.destZ = u.z; u.waypoint = null;
  }
  commandState(u).batterFeature = featureIdx;
  u.destFacing = Math.atan2(f.def.x - u.x, -(f.def.z - u.z));
  return true;
}
