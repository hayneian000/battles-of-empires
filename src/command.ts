// command.ts - pure command rules (target discipline, ammunition
// choices, the general's radius, army-rout collapse) plus the small
// per-unit command state shared by combat / ai / hud / render.
//
// Lane Q (target/ammo/general/army rout). Everything here is pure and
// imports nothing, so tests/target-ammo-general.test.mjs exercises the
// exact functions the game runs (same pattern as ballistics.ts).
// Era/scenario appropriateness lives in the inputs the callers pass
// (weapon arc/smoke, plan, objective type, wagon ownership), not in
// per-battle special cases here.

// ============================================================ general
/** Rally/aura radius in metres. One number everywhere: morale target,
 *  rally check, HUD tooltip and the rendered ring all read this. */
export const GENERAL_RADIUS_M = 78;
/** Morale-target bonus inside the radius (ballistics moraleTarget). */
export const GENERAL_MORALE_BONUS = 10;
/** Ongoing morale-target penalty once the general is dead. */
export const GENERAL_DEATH_TARGET_PENALTY = 16;
/** Rout seconds before a unit may rally, general near / not near. */
export const RALLY_SECONDS_NEAR_GENERAL = 24;
export const RALLY_SECONDS_ALONE = 42;
/** Morale a routing unit must recover to before it rallies. */
export const RALLY_MORALE_NEAR_GENERAL = 34;
export const RALLY_MORALE_ALONE = 42;

/** Effective radius: faction aura trait scales it; a routing general
 *  steadies nobody beyond his own escort (halved, and no rally bonus
 *  is granted by rallyReady's caller when he is routing). */
export function generalRadius(auraMult = 1, generalRouting = false): number {
  return GENERAL_RADIUS_M * (auraMult || 1) * (generalRouting ? 0.5 : 1);
}

/** Instant morale shock when the general falls, by distance: the men
 *  who saw it (-16, inside the radius) break harder than the far wing
 *  that only hears the rumour (-6). The ongoing -16 target penalty
 *  (moraleTarget generalDead) then keeps the army shaken. */
export function generalDeathShock(distM: number, radiusM = GENERAL_RADIUS_M): number {
  if (distM <= radiusM) return -16;
  if (distM <= radiusM * 2.1) return -10;
  return -6;
}

export interface RallyRead {
  ready: boolean; neededSeconds: number; moraleNeeded: number;
  /** Seconds of rout still to run before rally is possible. */
  waitSeconds: number;
}

/** May a routing unit rally now? Under the general's eye it rallies
 *  sooner (24s vs 42s) and at lower recovered morale (34 vs 42), and
 *  his presence overrides a nearby enemy; alone, an enemy within
 *  pursuit distance keeps it running. Shattered units never rally. */
export function rallyReady(opts: {
  routSeconds: number; morale: number; generalNear: boolean;
  enemyNear: boolean; shattered: boolean; alive: number;
}): RallyRead {
  const neededSeconds = opts.generalNear
    ? RALLY_SECONDS_NEAR_GENERAL : RALLY_SECONDS_ALONE;
  const moraleNeeded = opts.generalNear
    ? RALLY_MORALE_NEAR_GENERAL : RALLY_MORALE_ALONE;
  const ready = !opts.shattered && opts.alive > 5
    && opts.routSeconds > neededSeconds
    && opts.morale > moraleNeeded
    && (!opts.enemyNear || opts.generalNear);
  return {
    ready, neededSeconds, moraleNeeded,
    waitSeconds: Math.max(0, Math.ceil(neededSeconds - opts.routSeconds)),
  };
}

// ============================================================ rout / flee
/** Map half-extents the sim clamps unit centres to (movement.ts). A
 *  router despawns (state 'escaped') just inside its own edge, so the
 *  flee target sits beyond the clamp and the unit never arrives and
 *  stops on the field. */
export const ROUT_EDGE_X = 228;
export const ROUT_EDGE_Z = 168;
/** Within this distance of its own edge a broken unit is committed to
 *  leaving: no rally, even under the general's eye (he had his chance
 *  further up the field; men at the edge are already going home). */
export const ROUT_NO_RALLY_EDGE_M = 42;

export interface RoutExit {
  axis: 'x' | 'z';
  /** +1 = flee toward +axis, -1 = toward -axis. */
  dir: 1 | -1;
  /** Signed coordinate of the despawn edge on `axis`. */
  edge: number;
}

/** Which edge is this side's own? Derived from the authored spawns
 *  (already flipNS-mirrored in G.scenario.units): the vector from the
 *  enemy spawn centroid to the own spawn centroid, dominant axis
 *  wins. The old hardcoded scenario list sent Hastings/Crecy side a
 *  (deployed north) fleeing south THROUGH the enemy, where they
 *  rallied at the enemy rear and sat aiming; Bannockburn's armies
 *  deploy east-west, so its routers leave by the x edges. A side
 *  with no spawns (degenerate) falls back to a-south / b-north. */
export function routExitFor(
  spawns: { side: string; x: number; z: number; tag?: string }[],
  side: 'a' | 'b',
): RoutExit {
  let ox = 0, oz = 0, on = 0, ex = 0, ez = 0, en = 0;
  for (const s of spawns) {
    if (s.tag === 'exitSouth') continue; // second force exits opposite the main body (Targoviste Gales)
    if (s.side === side) { ox += s.x; oz += s.z; on++; }
    else { ex += s.x; ez += s.z; en++; }
  }
  if (!on || !en)
    return side === 'a'
      ? { axis: 'z', dir: 1, edge: ROUT_EDGE_Z }
      : { axis: 'z', dir: -1, edge: -ROUT_EDGE_Z };
  const dx = ox / on - ex / en, dz = oz / on - ez / en;
  if (Math.abs(dx) > Math.abs(dz)) {
    const dir = dx >= 0 ? 1 : -1;
    return { axis: 'x', dir, edge: dir * ROUT_EDGE_X };
  }
  const dir = dz >= 0 ? 1 : -1;
  return { axis: 'z', dir, edge: dir * ROUT_EDGE_Z };
}

/** Metres from (x,z) to the despawn edge along the exit axis.
 *  Negative once past it. */
export function routEdgeDistance(exit: RoutExit, x: number, z: number): number {
  return (exit.edge - (exit.axis === 'x' ? x : z)) * exit.dir;
}

/** Flee target: beyond the own edge (never an arrival point on the
 *  field), at the chosen lane on the perpendicular axis. The lane is
 *  clamped inside the field so the run stays a run for the edge, not
 *  a diagonal across a corner. */
export function routFleeTarget(
  exit: RoutExit, lane: number,
): { x: number; z: number } {
  const clampLane = (v: number, lim: number) =>
    Math.max(-lim, Math.min(lim, v));
  return exit.axis === 'z'
    ? { x: clampLane(lane, 215), z: exit.edge + exit.dir * 14 }
    : { x: exit.edge + exit.dir * 14, z: clampLane(lane, 155) };
}

/** May this router rally at all (before rallyReady's timers)? Only
 *  unshattered, only with the general at hand (or the router IS the
 *  general), and only before it reaches the no-rally band at its own
 *  edge. Shattered never rallies; a router nobody rallies flees off
 *  the field and despawns - it does not stop at the back and aim. */
export function routRallyGate(opts: {
  shattered: boolean; generalNear: boolean; isGeneral: boolean;
  edgeDistanceM: number;
}): { allowed: boolean; reason: string } {
  if (opts.shattered) return { allowed: false, reason: 'shattered' };
  if (opts.edgeDistanceM < ROUT_NO_RALLY_EDGE_M)
    return { allowed: false, reason: 'at the edge, leaving the field' };
  if (!opts.generalNear && !opts.isGeneral)
    return { allowed: false, reason: 'no general at hand to rally them' };
  return { allowed: true, reason: '' };
}

/** Anti-stall lane after the n-th blocked check (movement.ts checks
 *  displacement every 2s): sidestep alternating sides by
 *  growing offsets from the current perpendicular position, so a
 *  router pressed on a wall/river bank slides along it to a gap
 *  instead of sitting in the back field. */
export function routStallLane(perp: number, stalls: number): number {
  return perp + (stalls % 2 ? 34 : -34) * Math.ceil(stalls / 2);
}

/** Pursuit melee multipliers: men running away are cut down from
 *  behind and barely fight back. `attacker` scales the pursuer's
 *  grind rate against a routing defender (mounted pursuit is the
 *  historical killer); `defender` scales a routing unit's own
 *  return grind (was a flat 0.35 - routers duelled their pursuers). */
export function pursuitMeleeMult(opts: {
  attackerMounted: boolean; defenderRouting: boolean;
  attackerRouting: boolean;
}): { attacker: number; defender: number } {
  return {
    attacker: opts.defenderRouting && !opts.attackerRouting
      ? (opts.attackerMounted ? 2.6 : 1.9) : 1,
    defender: opts.attackerRouting ? 0.08 : 1,
  };
}

// ============================================================ targeting
export interface FireCandidate {
  id: number;
  dist: number;
  men: number;
  state: string; // steady | wavering | routing | destroyed | escaped
  artillery: boolean;
  general: boolean;
  mounted: boolean;
  /** Dense target (square / schiltron): artillery food. */
  dense: boolean;
  /** In melee contact with a friendly unit (shooting in = friendly fire). */
  engagedWithFriendly: boolean;
  /** Terrain exposure 0..1 (1 = fully exposed); default 1. */
  exposure?: number;
}

/** How much a shooter wants this target. Distance and mass dominate;
 *  routers are poor value while formed enemies stand (do not waste
 *  volleys hunting stragglers), wavering troops are worth finishing,
 *  closing cavalry is an emergency, guns are counter-battery value. */
export function fireTargetScore(c: FireCandidate, rangeM: number,
                                artilleryShooter = false): number {
  const rangeFrac = Math.min(1.15, c.dist / Math.max(1, rangeM));
  let s = (0.35 + Math.min(1.1, c.men / 110)) * (1.3 - rangeFrac);
  s *= 0.3 + 0.7 * (c.exposure ?? 1);
  if (c.state === 'routing') s *= 0.3;
  else if (c.state === 'wavering') s *= 1.25;
  if (c.artillery) s *= 1.35;
  if (c.general) s *= 0.9; // no deliberate general-sniping by fire control
  if (c.mounted && c.dist < 75) s *= 1.8; // cavalry about to arrive
  else if (c.mounted) s *= 1.1;
  if (c.dense) s *= artilleryShooter ? 1.5 : 1.15;
  if (c.engagedWithFriendly) s *= 0.25;
  return s;
}

export type FireTargetReason =
  | 'ordered' | 'hold-incumbent' | 'switch-threat' | 'switch-score'
  | 'new-target' | 'target-gone' | 'none';

export interface FireTargetPick {
  id: number | null; switched: boolean; reason: FireTargetReason;
}

/** Minimum seconds a shooter keeps a target before a merely-better
 *  one may steal the volleys (one reload-ish). Ordered targets and
 *  closing-cavalry emergencies ignore the dwell. */
export const TARGET_DWELL_S = 9;
/** A challenger must outscore the incumbent by this factor to switch. */
export const TARGET_SWITCH_MARGIN = 1.35;

/** Target switch/hold rule. An explicit order is held until the
 *  target is gone or out of range. Otherwise the incumbent is held
 *  through the dwell and against marginal challengers (no flip-flop
 *  between two wings every volley); switching happens for a clearly
 *  better target, a closing mounted threat, or when the incumbent
 *  routs and a formed enemy is in range. */
export function pickFireTarget(cands: FireCandidate[], opts: {
  rangeM: number; now: number;
  incumbentId?: number | null; incumbentSince?: number;
  orderedId?: number | null; artilleryShooter?: boolean;
}): FireTargetPick {
  const valid = cands.filter(c =>
    c.state !== 'destroyed' && c.state !== 'escaped'
    && c.dist <= opts.rangeM * 1.02);
  if (!valid.length)
    return { id: null, switched: opts.incumbentId != null, reason: 'none' };
  const score = (c: FireCandidate) =>
    fireTargetScore(c, opts.rangeM, opts.artilleryShooter);
  const best = valid.reduce((a, b) => (score(b) > score(a) ? b : a));

  if (opts.orderedId != null) {
    const ordered = valid.find(c => c.id === opts.orderedId);
    if (ordered) return {
      id: ordered.id, switched: ordered.id !== opts.incumbentId,
      reason: 'ordered',
    };
  }
  const incumbent = opts.incumbentId != null
    ? valid.find(c => c.id === opts.incumbentId) : undefined;
  if (!incumbent) return {
    id: best.id, switched: opts.incumbentId != null,
    reason: opts.incumbentId != null ? 'target-gone' : 'new-target',
  };
  if (best.id === incumbent.id)
    return { id: incumbent.id, switched: false, reason: 'hold-incumbent' };

  // Emergency: mounted troops about to hit us while we shoot at
  // something distant. Switch now, dwell or not.
  if (best.mounted && best.dist < 48 && incumbent.dist > 85
      && best.state !== 'routing')
    return { id: best.id, switched: true, reason: 'switch-threat' };

  const dwell = opts.now - (opts.incumbentSince ?? -Infinity);
  if (dwell < TARGET_DWELL_S)
    return { id: incumbent.id, switched: false, reason: 'hold-incumbent' };

  // Incumbent routed: stop wasting volleys on routers when a formed
  // enemy is in range, even on a modest score edge.
  const margin = incumbent.state === 'routing' && best.state !== 'routing'
    ? 1.05 : TARGET_SWITCH_MARGIN;
  if (score(best) > score(incumbent) * margin)
    return { id: best.id, switched: true, reason: 'switch-score' };
  return { id: incumbent.id, switched: false, reason: 'hold-incumbent' };
}

/** Distance from point (px,pz) to segment (ax,az)-(bx,bz), plus the
 *  projection parameter t (0 at a, 1 at b) so callers can tell
 *  "between shooter and target" from "behind the target". */
export function segmentDistance(px: number, pz: number,
                                ax: number, az: number,
                                bx: number, bz: number):
    { dist: number; t: number } {
  const dx = bx - ax, dz = bz - az;
  const len2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2));
  return { dist: Math.hypot(px - (ax + dx * t), pz - (az + dz * t)), t };
}

export interface FriendlyFireRead { hold: boolean; reason: string }

/** Friendly-fire hold: when friends are in the beaten zone or the
 *  line of fire, the volley is held (state word names it) instead of
 *  shooting through our own men. Flat fire (muskets, crossbows,
 *  canister, round shot) is strict; arcing fire (bows) may shoot
 *  over friends and only holds when they are intermingled with the
 *  target - the Agincourt archers shooting the flank of the press
 *  while musketeers a century later must hold. Distances are unit
 *  centre to target centre / to the shot line, in metres. */
export function friendlyFireHold(opts: {
  arc: number; smoke: number; artillery: boolean; canister: boolean;
  /** Nearest friendly centre to the target centre (Infinity = none). */
  friendlyNearTargetM: number;
  /** Nearest friendly centre to the shooter->target line, only
   *  counting friendlies between the two (Infinity = none). */
  friendlyInCorridorM: number;
}): FriendlyFireRead {
  const near = opts.friendlyNearTargetM;
  const corr = opts.friendlyInCorridorM;
  if (opts.artillery) {
    if (opts.canister) {
      if (near < 30 || corr < 14)
        return { hold: true, reason: 'friends in the canister beaten zone' };
    } else if (near < 24 || corr < 10) {
      return { hold: true, reason: 'friends under the shot' };
    }
    return { hold: false, reason: '' };
  }
  if (opts.arc >= 0.4) { // bows: shoot over, hold only if intermingled
    if (near < 11)
      return { hold: true, reason: 'friends intermingled with the target' };
    return { hold: false, reason: '' };
  }
  if (opts.smoke > 0) { // muskets / arquebus / rifles: flat, strict
    if (near < 18)
      return { hold: true, reason: 'friends in the melee' };
    if (corr < 11)
      return { hold: true, reason: 'friends in the line of fire' };
    return { hold: false, reason: '' };
  }
  // crossbow / arbalest: flat-ish bolts, slightly looser than muskets
  if (near < 15)
    return { hold: true, reason: 'friends in the melee' };
  if (corr < 9)
    return { hold: true, reason: 'friends in the line of fire' };
  return { hold: false, reason: '' };
}

// ============================================================ ammunition
export type AmmoChoice = 'fight' | 'melee' | 'withdraw' | 'resupply' | 'none';

export interface AmmoChoiceRead { choice: AmmoChoice; reason: string }

/** Plans whose movement IS the objective never detour for ammunition. */
const AMMO_EXEMPT_PLANS = new Set(
  ['raid', 'escape', 'column', 'decoy', 'ladder', 'ambush']);

/** What a missile/artillery unit does as its ammunition runs out.
 *  The AI executes this; for the player it is the advisor's
 *  recommendation and the panel buttons (ammunition stays manual).
 *
 *  Era/scenario shape: a pilum (one throw) is spent then the legion
 *  charges - no wagon trip. Longbowmen/crossbowmen/musketeers with
 *  their own wagons or baggage in reach go back for arrows, bolts or
 *  cartridges; with the enemy already on them, or wavering in front
 *  of them, they fight with sidearms (Agincourt hatchets, bayonets).
 *  Weak melee troops with no wagons fall back on the general rather
 *  than be ridden down dry. Guns limber to the wagon park or retire;
 *  they never charge. Troops holding a wall/works stay on them. */
export function ammoChoice(opts: {
  ammo: number; maxAmmo: number; weaponAmmo: number;
  artillery: boolean; mounted: boolean; melee: number;
  plan: string; objectiveType: string;
  enemyDist: number; enemyWavering: boolean; engaged: boolean;
  /** Distance to the nearest intact own-side wagon/baggage, or null. */
  wagonDist: number | null;
  morale: number; onWall: boolean;
}): AmmoChoiceRead {
  if (AMMO_EXEMPT_PLANS.has(opts.plan))
    return { choice: 'none', reason: 'objective movement owns this unit' };
  const lowAt = Math.max(2, opts.maxAmmo * 0.25);
  if (opts.ammo > lowAt)
    return { choice: 'fight', reason: 'ammunition still in hand' };
  const dry = opts.ammo <= 0;
  if (!dry && opts.ammo > 1) {
    // Top up in a lull only when the wagons are close behind and no
    // enemy is pressing; otherwise spend the last volleys in place.
    if (opts.wagonDist !== null && opts.wagonDist <= 45
        && opts.enemyDist > 110 && !opts.engaged
        && (opts.plan === 'hold' || opts.plan === 'defend'
            || opts.plan === 'screen' || opts.plan === 'skirmish'))
      return { choice: 'resupply', reason: 'wagons close behind, lull to top up' };
    return { choice: 'fight', reason: 'spend the last volleys in place' };
  }
  // Dry (or one volley left).
  if (opts.weaponAmmo <= 2)
    return { choice: 'melee', reason: 'thrown weapon spent: charge' };
  if (opts.engaged)
    return { choice: 'melee', reason: 'already in contact: sidearms' };
  if (opts.onWall || opts.plan === 'wall')
    return { choice: 'fight', reason: 'hold the wall; fight in place if reached' };
  if (opts.enemyDist < 38) {
    if (opts.morale < 30 && !opts.enemyWavering)
      return { choice: 'withdraw', reason: 'dry, shaken, enemy on top of us' };
    if (opts.melee >= 0.5 || opts.mounted || opts.enemyWavering)
      return { choice: 'melee', reason: 'enemy close: fight with sidearms' };
    return { choice: 'withdraw', reason: 'dry and weak in melee: fall back' };
  }
  const wagonReach = opts.artillery ? 220 : 180;
  if (opts.wagonDist !== null && opts.wagonDist <= wagonReach
      && opts.enemyDist > 55)
    return {
      choice: 'resupply',
      reason: opts.artillery
        ? 'limber back to the wagon park for shot'
        : 'back to the wagons/baggage for ammunition',
    };
  if (opts.artillery)
    return opts.enemyDist < 150
      ? { choice: 'withdraw', reason: 'guns dry and no wagon park: retire' }
      : { choice: 'fight', reason: 'guns dry but unpressed: hold the position' };
  if (opts.enemyWavering && opts.enemyDist < 85)
    return { choice: 'melee', reason: 'enemy wavering in front: finish it by hand' };
  if (opts.melee >= 0.8
      && (opts.plan === 'advance' || opts.plan === 'assault'
          || opts.plan === 'counterattack' || opts.plan === 'flank'))
    return { choice: 'melee', reason: 'strong in melee and advancing: close' };
  if (opts.plan === 'hold' || opts.plan === 'defend')
    return { choice: 'fight', reason: 'hold the ground dry; sidearms if reached' };
  return { choice: 'withdraw', reason: 'dry, no wagons in reach: fall back on the general' };
}

/** Volleys regained per second beside the wagons. Arrows/bolts come
 *  in bundles (fast), cartridges slower, shot and shell slowest. */
export function resupplyRatePerS(opts: {
  artillery: boolean; smoke: number;
}): number {
  if (opts.artillery) return 0.25;
  return opts.smoke > 0 ? 0.34 : 0.45;
}

/** Which side a supply feature belongs to: the baggage sits behind
 *  its own army, so the nearer spawn centroid owns it. This keeps
 *  raiders from resupplying in the enemy camp they are burning, and
 *  needs no per-battle side tag on features. */
export function supplyOwnerSide(
    fx: number, fz: number,
    centroidA: { x: number; z: number },
    centroidB: { x: number; z: number }): 'a' | 'b' {
  const da = Math.hypot(fx - centroidA.x, fz - centroidA.z);
  const db = Math.hypot(fx - centroidB.x, fz - centroidB.z);
  return da <= db ? 'a' : 'b';
}

// ============================================================ army rout
/** Fighting fraction (men still fighting / men fielded) at which an
 *  army is adjudged broken, by objective shape. Rout battles are
 *  decided by the break itself; capture/survive defenders get more
 *  rope (works, walls, a ridge to die on); escape/raid/withdraw
 *  objectives are decided by their own checks first, so collapse
 *  there is only the extreme backstop and never steals the story
 *  (Posada king out with the column wrecked is still a king out). */
export function collapseThreshold(objectiveType: string,
                                  side: 'a' | 'b'): number {
  switch (objectiveType) {
    // Tuning-longer: break points a few points deeper so the
    // adjudication does not end battles the armies are still
    // fighting; story objectives keep the extreme backstop.
    case 'rout': return 0.26;
    case 'survive': return side === 'a' ? 0.20 : 0.24;
    case 'capture': return side === 'a' ? 0.17 : 0.19;
    case 'captureHold': return side === 'a' ? 0.17 : 0.19;
    // holdSquare replaces the capture siege (Issue #31), so it keeps
    // the siege break points instead of the 25% default (review #99).
    case 'holdSquare': return side === 'a' ? 0.17 : 0.19;
    case 'escape': case 'raid': case 'checkWithdraw': return 0.12;
    default: return 0.25;
  }
}

export type CollapseKind = 'threshold' | 'routing-cascade' | 'general-dead';

export interface CollapseRead {
  collapsedSide: 'a' | 'b'; winner: 'a' | 'b'; kind: CollapseKind;
  fightingFrac: number; routingFrac: number; threshold: number;
}

/** Army-rout adjudication: the battle ends when an army breaks, not
 *  when the last straggler is hunted down. A side collapses when
 *  its fighting fraction falls to the objective threshold, when
 *  routing men are 52% of the army with 40% or fewer fighting
 *  (cascade), or when its general is dead and 34% or fewer still fight
 *  (command collapse - Grunwald, Hastings). Objective-specific
 *  checks run before this in objectives.ts, so an escape/raid/
 *  withdrawal reached the same tick still wins. Mutual collapse is
 *  adjudged to the side with more men still fighting. */
export function armyCollapse(opts: {
  objectiveType: string; battleTime: number;
  fightingFracA: number; fightingFracB: number;
  routingFracA: number; routingFracB: number;
  generalDeadA: boolean; generalDeadB: boolean;
}): CollapseRead | null {
  if (opts.battleTime <= 45) return null; // no spawn-instant verdicts
  const storyObjective = opts.objectiveType === 'escape'
    || opts.objectiveType === 'raid'
    || opts.objectiveType === 'checkWithdraw';
  const judge = (side: 'a' | 'b'): CollapseRead | null => {
    const fighting = side === 'a' ? opts.fightingFracA : opts.fightingFracB;
    const routing = side === 'a' ? opts.routingFracA : opts.routingFracB;
    const foeFighting = side === 'a' ? opts.fightingFracB : opts.fightingFracA;
    const generalDead = side === 'a' ? opts.generalDeadA : opts.generalDeadB;
    const threshold = collapseThreshold(opts.objectiveType, side);
    const base = {
      collapsedSide: side, winner: (side === 'a' ? 'b' : 'a') as 'a' | 'b',
      fightingFrac: fighting, routingFrac: routing, threshold,
    };
    if (fighting <= threshold && foeFighting > fighting + 0.04)
      return { ...base, kind: 'threshold' };
    if (!storyObjective && routing >= 0.52 && fighting <= 0.40
        && foeFighting > fighting + 0.04)
      return { ...base, kind: 'routing-cascade' };
    if (!storyObjective && generalDead && fighting <= 0.34
        && foeFighting > fighting + 0.08)
      return { ...base, kind: 'general-dead' };
    return null;
  };
  const a = judge('a'), b = judge('b');
  if (a && b) {
    // Both broken the same tick: the army with more men still
    // fighting holds the field; the other is adjudged collapsed.
    return opts.fightingFracA >= opts.fightingFracB ? b : a;
  }
  return a || b;
}

/** End-of-battle sentence naming the break, so the result reads as
 *  adjudication, not annihilation. */
export function collapseReasonText(read: CollapseRead,
                                   collapsedName: string,
                                   winnerName: string): string {
  const pct = Math.round(read.fightingFrac * 100);
  switch (read.kind) {
    case 'routing-cascade':
      return `${collapsedName} breaks: ${Math.round(read.routingFrac * 100)}% of the army is routing and only ${pct}% still fight. The field is ${winnerName}'s - no hunting stragglers.`;
    case 'general-dead':
      return `With its general dead and only ${pct}% still fighting, ${collapsedName} loses heart and quits the field to ${winnerName}.`;
    default:
      return `${collapsedName} is broken: only ${pct}% still fight (break point ${Math.round(read.threshold * 100)}%), the rest routed or down. ${winnerName} holds the field.`;
  }
}

// ============================================================ shared state
/** Per-unit command state shared across modules without a core.ts
 *  contract change. Keyed by unit object, so a new battle's units
 *  start clean. Combat writes target/hold; ai and hud write ammo
 *  mode; hud/render read for state words, buttons and rings. */
export interface CommandState {
  fireTargetId: number | null;
  fireTargetSince: number;
  /** Explicit attack-order target (orders.ts sets, move/halt clear).
   *  Held by fire control until gone/out of range; AI-assigned
   *  targets are not ordered and obey the switch rules. */
  orderedTargetId: number | null;
  /** Explicit batter order (siege step 4, #114): index into
   *  G.features of the wall section/gate the guns are ordered to
   *  batter, or null. Held until the section falls or a fresh
   *  move/attack/halt order clears it (orders.ts). */
  batterFeature: number | null;
  /** Friendly-fire / hold reason for the state word, '' = firing. */
  holdReason: string;
  ammoMode: 'resupply' | 'withdraw' | null;
  ammoModeSince: number;
  wagonX: number; wagonZ: number; wagonLabel: string;
  /** Ammo fraction when the mode started (resupply completes at full). */
  resupplyAnnounced: boolean;
}

const commandStates = new WeakMap<object, CommandState>();

export function commandState(u: object): CommandState {
  let s = commandStates.get(u);
  if (!s) {
    s = {
      fireTargetId: null, fireTargetSince: -Infinity, orderedTargetId: null,
      batterFeature: null,
      holdReason: '',
      ammoMode: null, ammoModeSince: 0,
      wagonX: 0, wagonZ: 0, wagonLabel: '', resupplyAnnounced: false,
    };
    commandStates.set(u, s);
  }
  return s;
}

export function peekCommandState(u: object): CommandState | undefined {
  return commandStates.get(u);
}

/** A fresh player/AI order that is not the resupply/withdraw order
 *  itself cancels the mode (orders.ts calls this). */
export function clearAmmoMode(u: object) {
  const s = commandStates.get(u);
  if (s) { s.ammoMode = null; s.resupplyAnnounced = false; }
}
