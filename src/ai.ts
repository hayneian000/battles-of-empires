// ai.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import { nearestEnemy, setFormation } from './combat';
import { G, angDiff, clamp, type Unit } from './core';
import { ARTILLERY, WEAPONS, bracedFormation } from './data/weapons/index';
import { emitToast } from './contracts/events';
import { generalOf, sideStrength } from './morale';
import { haltUnit, orderAttack, orderMove } from './orders';
import { leaveWallTo, orderToWall, wallOccupant } from './siege';
import { Surface, slopeAlong, terrainField } from './terrain';
import {
  bestGroundNear, difficultyTerrainScale, isCrossingSurface,
  routeBadness, sampleAt, scoreGround, type AiRole,
} from './terrain-combat';
import { isConcealed, spottingRangeFor, unitWidth } from './units';
import { segmentAt } from './walls';

// ============================================================ AI
export function aiControlled(u: Unit): boolean { return G.aiVsAi || u.side !== G.playerSide; }

// === PURE ANTI-STALL CORE BEGIN ===
// Anti-stall decision core (docs/BALANCE.md stall pattern: hastings,
// rovine, agincourt and both siege idle routes had multi-minute stretches
// with zero casualties; sarmizegetusa + siege idle never resolved).
// Pure so tests/ai-stall.test.mjs can extract and exercise it exactly as
// the game runs it (ai.ts itself cannot be imported by node).
//
// Level 1 (50 sim-s with no casualties anywhere): mobile plans commit -
// reserves, screens, flankers and counterattackers advance on the enemy,
// assault/ladder troops press the objective. Hold/defend/wall troops keep
// their ground, so a defender on a crest or a wall is not dragged off it
// by the first lull.
// Level 2 (110 sim-s): even hold/defend troops advance and wall troops
// sally. By then the battle has plainly stopped; somebody has to move.
// Ambush/raid/escape/column/decoy plans never take pressure orders (their
// movement IS the objective, and an un-sprung ambush must stay hidden),
// and generals never charge on a stall timer.
// Before first blood the timer only arms at 240s, so the approach march
// and a waiting ambush are never mistaken for a stall.
export const STALL_LEVEL1_S = 50;
export const STALL_LEVEL2_S = 110;
export const STALL_ARM_S = 240;

export function stallLevel(battleTime: number, lastCasualtyAt: number,
                           everCasualties: boolean): 0 | 1 | 2 {
  if (!everCasualties && battleTime < STALL_ARM_S) return 0;
  const quiet = battleTime - lastCasualtyAt;
  return quiet >= STALL_LEVEL2_S ? 2 : quiet >= STALL_LEVEL1_S ? 1 : 0;
}

export type PressureAction = 'none' | 'advance' | 'objective' | 'sally';

export function pressureAction(plan: string, level: number,
                               general: boolean): PressureAction {
  if (level <= 0 || general) return 'none';
  switch (plan) {
    case 'ambush': case 'raid': case 'escape': case 'column': case 'decoy':
      return 'none';
    case 'wall': return level >= 2 ? 'sally' : 'none';
    case 'hold': case 'defend': return level >= 2 ? 'advance' : 'none';
    case 'assault': case 'ladder': return 'objective';
    default: return 'advance'; // advance/flank/screen/skirmish/reserve/counterattack
  }
}
// === PURE ANTI-STALL CORE END ===

// === PURE OBJECTIVE CORE BEGIN ===
// Objective-commit decision core (balance2 engine bugs). Pure so
// tests/ai-objective.test.mjs can extract and exercise it exactly as
// the game runs it.
//
// Escape/raid/withdraw movement IS the objective, so those plans are
// exempt from anti-stall pressure above - but their orders must agree
// with objectives.ts: drive THROUGH the exit line (arrival tolerance
// stops a unit ~2m short of its ordered point; ordering to the line
// itself halted the Posada king intact at -148 vs a -150 check), and
// the raid exit vector comes from the objective's exit definition,
// not a hardcoded opposite direction (raid AI ordered z=+168 south
// through the camp while the objective checked Vlad out north).
export function exitDriveThrough(
    exit: { x?: number; z?: number; r?: number }, dirZ: number,
    overshoot = 34): { x: number; z: number } {
  return { x: exit.x ?? 0, z: (exit.z ?? 0) + dirZ * overshoot };
}

/** Raid exit direction from the objective exit definition. The tagged
 *  second force (Gales at Targoviste) entered from the opposite side
 *  and retires that way; it never crosses the camp to the main exit. */
export function raidExitDir(
    objective: { z?: number; exitZ?: number }, tag: string): number {
  if (tag === 'exitSouth') return 1;
  const exitZ = objective.exitZ ?? -152;
  return Math.sign(exitZ - (objective.z ?? 0)) || -1;
}

/** Escape pace: the king marches with his column deep in the pass and
 *  runs only the breakout leg. Sprinting from spawn put him out in
 *  36-38s with the column barely engaged (balance2). */
export const ESCAPE_RUN_WITHIN_M = 85;
export function escapeRun(distToExit: number): boolean {
  return distToExit <= ESCAPE_RUN_WITHIN_M;
}

/** Objective-commit escalation for battles the zero-casualty clock
 *  cannot resolve: trickle casualties reset that clock forever.
 *  checkWithdraw phase 2 is an order to withdraw, executed by AI;
 *  a capture assault commits on a deadline. Hold/survive/rout shapes
 *  are never dragged off their ground by this. */
/** Raid withdrawal is objective-aware, not alarm-alone: alarm saturates
 *  (melee contact +7/s, volleys +3) within ~15s of first contact, long
 *  before raiders reach the tents, so alarm>78 ordered Vlad out at
 *  22-23s with score 0 - a failed raid by the objective's own check
 *  (observer aifix obs1, seeds 1-2). The south-exit bug masked this by
 *  forcing raiders through the camp. Leave when the raid has done its
 *  work (tent struck or score at the objectives.ts win threshold), or
 *  on a deadline under full alarm so the force is not destroyed in the
 *  camp chasing the last tent. */
export const RAID_SCORE_WIN = 2.2; // matches objectives.ts raid win check
export const RAID_DEADLINE_S = 170;
export function raidLeaving(alarm: number, tentStruck: boolean,
                            raidScore: number, battleTime: number): boolean {
  if (tentStruck || raidScore >= RAID_SCORE_WIN) return true;
  return alarm >= 95 && battleTime >= RAID_DEADLINE_S;
}

export const CAPTURE_COMMIT_S = 420;
export function objectiveCommit(objectiveType: string, battleTime: number,
                                objectivePhase: number): 'none' | 'withdraw' | 'assault' {
  if (objectiveType === 'checkWithdraw' && objectivePhase >= 2) return 'withdraw';
  // capture only, not captureHold: Plevna already resolves 3/3 on its
  // hold timer (balance2) and a deadline assault there is unscoped
  // cross-battle risk; Sarmizegetusa capture is the non-resolving case.
  if (objectiveType === 'capture' && battleTime >= CAPTURE_COMMIT_S) return 'assault';
  return 'none';
}
// === PURE OBJECTIVE CORE END ===

// Stall tracker: module state, reset by resetAIState() from startBattle
// (battle.ts) so no quiet-clock leaks between battles in one page.
let lastCasualtyAt = 0;
let lastCasualtyTotal = 0;
let lastStallCheckAt = -1;


// ---- Terrain Lane F: AI terrain use (spec s3.7) ----
// Deployment scoring, maneuver routing, reserve dead ground, threat
// weighting (orders.ts stamp). Historical deployments stay authored:
// a unit only shifts pre-contact, once (deployment) or on a long
// cooldown (reserve/screen), and only to ground that scores clearly
// better. Difficulty is the dial: easy ignores ground entirely.
const terrainRedeployed = new WeakSet<Unit>();
const terrainShiftAt = new WeakMap<Unit, number>();

function aiRole(u: Unit): AiRole {
  if (u.def.artillery) return 'artillery';
  if (u.def.general) return 'general';
  if (u.plan === 'reserve') return 'reserve';
  if (u.def.mounted) return 'cavalry';
  if (u.plan === 'screen' || u.plan === 'skirmish'
      || u.formation === 'loose') return 'skirmish';
  if (u.def.missile) return 'missile';
  return 'line';
}
function terrainScale(): number {
  return difficultyTerrainScale(G.difficulty, G.aiVsAi);
}
/** Enemy this AI unit can honestly know about (no x-ray targeting). */
function knownEnemy(u: Unit, e: Unit): boolean {
  if (e.hidden && !e.revealed) return false;
  const d = Math.hypot(e.x - u.x, e.z - u.z);
  return !(isConcealed(e) && d > spottingRangeFor(e));
}
function scoreOpts(u: Unit, enemy: Unit | null, facing = u.facing) {
  return {
    role: aiRole(u), facing,
    enemyX: enemy?.x, enemyZ: enemy?.z,
    width: unitWidth(u), difficulty: G.difficulty, aiVsAi: G.aiVsAi,
  };
}
/** Shift to clearly better ground nearby. Returns true if ordered. */
function maybeTerrainShift(u: Unit, enemy: Unit | null, opts: {
  radius: number; threshold: number; once?: boolean; cooldown?: number;
}): boolean {
  if (terrainScale() <= 0 || u.engaged || u.onWall || u.wallPath.length)
    return false;
  // Authored works/objective guard: never abandon a trench, redoubt,
  // wall line or the objective point for prettier ground.
  for (const f of G.features) {
    if (f.destroyed) continue;
    if ((f.def.kind === 'trench' || f.def.kind === 'redoubt'
        || f.def.kind === 'wall' || f.def.kind === 'tower')
        && Math.abs(u.x - f.def.x) < f.def.w / 2 + 9
        && Math.abs(u.z - f.def.z) < f.def.d / 2 + 9) return false;
  }
  const obj = G.scenario.objective;
  if (obj && obj.x !== undefined && obj.z !== undefined
      && Math.hypot(u.x - obj.x, u.z - obj.z) < 45) return false;
  if (opts.once && terrainRedeployed.has(u)) return false;
  const last = terrainShiftAt.get(u) ?? -999;
  if (G.battleTime - last < (opts.cooldown ?? 0)) return false;
  // Cooldown gates the CHECK, not just the shift: scoreGround does
  // exposure marches, so re-scoring every AI tick is a frame sink.
  terrainShiftAt.set(u, G.battleTime);
  const field = terrainField();
  const so = scoreOpts(u, enemy);
  const cur = scoreGround(field, u.x, u.z, so);
  const best = bestGroundNear(field, u.x, u.z,
    { ...so, radius: opts.radius, step: 14 });
  if (best.score <= cur.score + opts.threshold) {
    if (opts.once) terrainRedeployed.add(u); // authored ground is good
    return false;
  }
  if (Math.hypot(best.x - u.x, best.z - u.z) < 10) return false;
  if (opts.once) terrainRedeployed.add(u);
  orderMove(u, best.x, best.z, u.facing, 0, true);
  return true;
}
/** Advance on an enemy, routing via the pather (least cost + threat
 *  stamp) when the direct line crosses bad ground - marsh, river
 *  without a ford, steep slope - instead of steering straight
 *  through it. Open ground keeps the direct attack order, and
 *  close range always closes directly (anti-stall timing intact). */
function aiAdvance(u: Unit, enemy: Unit, melee: boolean): void {
  const d = Math.hypot(enemy.x - u.x, enemy.z - u.z);
  const cls = u.def.artillery ? 'artillery'
    : u.def.mounted && !u.dismounted ? 'mounted' : 'foot';
  if (terrainScale() > 0 && d > 85
      && routeBadness(terrainField(), u.x, u.z, enemy.x, enemy.z, cls).bad) {
    const dirX = (enemy.x - u.x) / (d || 1), dirZ = (enemy.z - u.z) / (d || 1);
    const stop = melee ? 20
      : u.def.artillery ? ARTILLERY[u.def.artillery].range * 0.7
      : u.def.missile ? WEAPONS[u.def.missile].range * 0.72 : 20;
    const ax = enemy.x - dirX * stop, az = enemy.z - dirZ * stop;
    const facing = Math.atan2(dirX, -dirZ);
    const best = scoredPoint(u, enemy, ax, az, 36);
    orderMove(u, best.x, best.z, facing, 0, true);
    return;
  }
  orderAttack(u, enemy, melee, true);
}
/** Scored maneuver waypoint near a desired point (flank/retreat).
 *  Cached per unit: flank waypoints re-score at most every 6s or
 *  when the desired point moves >18m (no per-tick exposure marches,
 *  no waypoint jitter). */
const scoredCache = new WeakMap<Unit,
  { at: number; tx: number; tz: number; x: number; z: number }>();
function scoredPoint(u: Unit, enemy: Unit | null, x: number, z: number,
                     radius = 42): { x: number; z: number } {
  if (terrainScale() <= 0) return { x, z };
  const hit = scoredCache.get(u);
  if (hit && G.battleTime - hit.at < 6
      && Math.hypot(x - hit.tx, z - hit.tz) < 18)
    return { x: hit.x, z: hit.z };
  const facing = enemy
    ? Math.atan2(enemy.x - x, -(enemy.z - z)) : u.facing;
  const best = bestGroundNear(terrainField(), x, z,
    { ...scoreOpts(u, enemy, facing), radius, step: 14 });
  scoredCache.set(u, { at: G.battleTime, tx: x, tz: z,
    x: best.x, z: best.z });
  return { x: best.x, z: best.z };
}

export function resetAIState() {
  lastCasualtyAt = 0; lastCasualtyTotal = 0; lastStallCheckAt = -1;
}

function currentStallLevel(): 0 | 1 | 2 {
  if (G.battleTime - lastStallCheckAt >= 1) {
    lastStallCheckAt = G.battleTime;
    let total = 0;
    for (const u of G.units) total += u.casualties;
    if (total > lastCasualtyTotal) {
      lastCasualtyTotal = total; lastCasualtyAt = G.battleTime;
    }
  }
  return stallLevel(G.battleTime, lastCasualtyAt, lastCasualtyTotal > 0);
}

/** Intact gate standing between u and (tx,tz), or null. Sallying and
 *  assaulting troops must force the gate instead of jamming against the
 *  curtain wall; cavalry cannot force it and waits at the gate mouth. */
function gateBetween(u: Unit, tx: number, tz: number) {
  if (G.gatehouseCaptured) return null;
  const gate = G.features.find(f => f.def.kind === 'gate' && !f.destroyed);
  if (!gate) return null;
  if ((u.z - gate.def.z) * (tz - gate.def.z) >= 0) return null; // same side
  if (Math.abs(u.x) > 140 || Math.abs(tx) > 140) return null; // round the flank
  return gate;
}

/** Execute a pressure order for one AI unit. Returns true if the unit was
 *  given a pressure order (caller skips its normal plan this tick).
 *  Movement/attack orders only: no formation or ammo automation, and
 *  updateAI's aiControlled guard means player units are never touched. */
function applyPressure(u: Unit, enemy: Unit | null, level: 0 | 1 | 2): boolean {
  const act = pressureAction(u.plan, level, !!u.def.general);
  if (act === 'none' || u.wallPath.length) return false;
  const obj = G.scenario.objective;
  const dEnemy = enemy ? Math.hypot(enemy.x - u.x, enemy.z - u.z) : Infinity;
  let tx: number | undefined, tz: number | undefined;
  if (act === 'objective' && obj.x !== undefined && obj.z !== undefined && dEnemy > 70) {
    tx = obj.x + (u.id % 5 - 2) * 14; tz = obj.z;
  } else if (enemy) { tx = enemy.x; tz = enemy.z; }
  else {
    // No visible enemy (concealed/routed off): march on the enemy army's
    // centroid - a general's rough knowledge, not a unit-level reveal.
    let cx = 0, cz = 0, n = 0;
    for (const e of G.units) {
      if (e.side === u.side || e.state === 'destroyed' || e.state === 'escaped' ||
          e.state === 'routing' || (e.hidden && !e.revealed)) continue;
      cx += e.x; cz += e.z; n++;
    }
    if (!n) return false;
    tx = cx / n; tz = cz / n;
  }
  u.committed = true;
  if (u.onWall) { leaveWallTo(u, tx, tz); return true; } // sally via the stairs
  const gate = gateBetween(u, tx, tz);
  // Missile troops shoot over the wall from either side, unless they are
  // sallying, out of ammo, or too far away to shoot at all - then they
  // must use the gate like everyone else instead of jamming on the wall.
  const missileMustUseGate = !u.def.missile || act === 'sally' || u.ammo <= 0 ||
    dEnemy > WEAPONS[u.def.missile].range;
  if (gate && missileMustUseGate) {
    if (u.def.mounted) {
      const sideSign = Math.sign(u.z - gate.def.z) || 1;
      orderMove(u, gate.def.x + (u.id % 3 - 1) * 10, gate.def.z + sideSign * 18, null, 0, true);
    } else {
      // infantry at the gate forces it (movement.ts gate forcing)
      orderMove(u, gate.def.x + (u.id % 3 - 1) * 6, gate.def.z, null, 0, true);
      u.run = true;
    }
    return true;
  }
  if (enemy && (act !== 'objective' || dEnemy <= 70)) {
    const melee = !u.def.missile || u.ammo <= 0 || dEnemy < 42;
    if (level >= 2) orderAttack(u, enemy, melee, true);
    else aiAdvance(u, enemy, melee);
    if (melee) u.run = true;
    return true;
  }
  orderMove(u, tx, tz, null, 0, true);
  u.run = !u.def.missile;
  return true;
}

export function updateAI(u: Unit, dt: number) {
  if (!aiControlled(u) || u.state==='routing' || u.state==='destroyed' || u.state==='escaped') return;
  u.aiTimer -= dt;
  if (u.aiTimer > 0) return;
  const react = G.aiVsAi || u.side===G.playerSide ? 1 : G.difficulty==='hard' ? .55 : G.difficulty==='easy' ? 1.7 : 1;
  u.aiTimer = (0.85 + G.rng()*.5) * react;
  if (!u.awake) {
    if (G.alarm > 22 + (u.id%5)*9) { u.awake = true; if (u.side!==G.playerSide) emitToast(`${u.name} wakes and forms up!`, 'bad'); }
    else return;
  }
  const enemy = nearestEnemy(u, 900);
  const level = currentStallLevel();
  const dEnemy = enemy ? Math.hypot(enemy.x-u.x, enemy.z-u.z) : Infinity;
  const obj = G.scenario.objective;
  // Objective-commit (pure core above): withdraw phase executed, capture
  // assault commits on deadline. Before anti-stall pressure, which would
  // order a withdrawing army back into the enemy. Player units never
  // reach here (aiControlled guard); generals withdraw with their army
  // but never assault-commit.
  const commit = objectiveCommit(obj.type, G.battleTime, G.objectivePhase);
  if (commit === 'withdraw' && u.side === 'a') {
    const dirZ = Math.sign(obj.z ?? -138) || -1;
    const dest = exitDriveThrough(
      { x: (obj.x ?? 0) + (u.id % 5 - 2) * 12, z: obj.z, r: obj.r }, dirZ);
    orderMove(u, dest.x, dest.z, dirZ < 0 ? 0 : Math.PI, 0, true);
    // Retire at the walk (mounted run): running foot was tried and
    // flipped calugareni seed1 to an Ottoman 778s win (rout episodes
    // 13->17, army caught exhausted) vs walking adjudication a-win.
    u.run = !!u.def.mounted;
    return;
  }
  if (commit === 'assault' && u.side === 'a' && !u.def.general
      && !u.def.artillery && enemy && applyPressure(u, enemy, 2)) return;
  if (!enemy && level === 0) return;
  // ambush: wait hidden, spring when enemy close
  if (u.plan === 'ambush' && u.hidden && !u.revealed) {
    if (enemy && (dEnemy < 92 || G.ambushSprung)) {
      u.revealed = true; G.ambushSprung = true;
      emitToast(`${u.name} springs the ambush!`, u.side===G.playerSide ? 'good' : 'bad');
      if (u.def.missile) orderAttack(u, enemy, false, true);
      else orderAttack(u, enemy, true, true);
    }
    return;
  }
  // artillery handled by fire control; just choose ammo
  if (u.def.artillery) {
    const art = ARTILLERY[u.def.artillery];
    u.artilleryMode = art.canisterRange && dEnemy < art.canisterRange*.92 ? 'canister' : 'round';
    // Deployment: guns refuse dense wood/marsh and seek a crest with
    // a field of fire, pre-contact and once (authored good ground
    // stays). Assault guns limber to scored ground, not just forward.
    if (enemy && dEnemy > art.range * .55
        && maybeTerrainShift(u, enemy,
          { radius: 48, threshold: 10, once: true })) return;
    if (u.plan==='assault' && obj.x!==undefined && dEnemy > art.range*.8) {
      const dest = scoredPoint(u, enemy, u.x, u.z - 40*(u.side==='a'?1:-1), 36);
      orderMove(u, dest.x, dest.z, null, 0, true);
    }
    // anti-stall: guns out of range of a silent battlefield limber forward
    else if (level >= 1 && enemy && u.ammo > 0 && dEnemy > art.range*.8 &&
             pressureAction(u.plan, level, false) !== 'none')
      aiAdvance(u, enemy, false);
    return;
  }
  if (!enemy) { applyPressure(u, null, level); return; }
  // square vs cavalry (1700s infantry)
  if (!u.def.mounted && u.def.formations.includes('square')) {
    const cav = G.units.find(e => e.side!==u.side && e.def.mounted && e.state!=='routing' && knownEnemy(u, e) &&
      e.state!=='destroyed' && Math.hypot(e.x-u.x,e.z-u.z) < 88);
    if (cav && u.formation !== 'square') { setFormation(u,'square'); haltUnit(u); return; }
    if (!cav && u.formation === 'square' && dEnemy > 60) setFormation(u,'line');
  }
  // testudo/shieldwall under missile fire while advancing (Romans / shield infantry)
  if (u.def.formations.includes('testudo')) {
    const archers = G.units.some(e => e.side!==u.side && e.def.missile && e.state!=='destroyed' && knownEnemy(u, e) &&
      Math.hypot(e.x-u.x,e.z-u.z) < 175);
    setFormation(u, archers && dEnemy > 42 ? 'testudo' : 'line');
  }
  // anti-stall pressure overrides the plan while the battlefield is silent
  if (level >= 1 && applyPressure(u, enemy, level)) return;
  // Deployment scoring (s3.7): defenders/screens take clearly better
  // ground nearby before contact - crest, anchored flank, wood edge.
  // Authored historical positions that already score well do not move.
  if ((u.plan === 'hold' || u.plan === 'defend' || u.plan === 'screen')
      && dEnemy > 105
      && maybeTerrainShift(u, enemy,
        { radius: 42, threshold: 16, once: true })) return;
  const dirToEnemy = Math.sign(enemy.z - u.z) || (u.side === 'a' ? -1 : 1);
  switch (u.plan) {
    case 'wall': {
      if (u.def.missile) { u.target = enemy; u.order = 'attack'; }
      else if (dEnemy < 40) orderAttack(u, enemy, true, true);
      // shift along the wall walk toward ladder climbers / nearest threat sector
      const climber = G.units.find(e => e.side !== u.side && (e.ladderT > 0 || e.onWall) &&
        e.state !== 'destroyed');
      if (climber && Math.abs(climber.x - u.x) > 26) orderMove(u, clamp(climber.x, -105, 105), u.z, null, 0, true);
      return;
    }
    case 'ladder': {
      if (u.onWall) { orderAttack(u, enemy, true, true); return; }
      // head for wall face below objective, ladders trigger on arrival
      const wx = clamp(u.x, -100, 100);
      const wall = G.features.find(f => f.def.kind==='wall' && !f.destroyed && Math.abs(f.def.z+70)<3) ||
                   G.features.find(f => f.def.kind==='wall' && !f.destroyed);
      const wz = wall ? wall.def.z : -70;
      orderMove(u, wx, wz - 16, 0, 0, true); u.run = dEnemy < 120;
      return;
    }
    case 'hold': case 'defend': {
      // defender reserve mans the wall segment nearest a climber (graph AI)
      const climber2 = G.units.find(e => e.side !== u.side && e.ladderT > 0 && e.state !== 'destroyed');
      if (climber2 && !u.onWall && !u.def.mounted && !u.def.artillery && G.wallSegments.length) {
        const seg2 = segmentAt(G.wallSegments, climber2.ladderX, climber2.ladderZ, 40);
        if (seg2 && !wallOccupant(seg2.id, u)) { orderToWall(u, seg2, true); return; }
      }
      if (dEnemy < 46 && !u.def.missile) orderAttack(u, enemy, true, true);
      else if (u.def.missile && dEnemy < WEAPONS[u.def.missile].range) { u.target = enemy; u.order='attack'; }
      return;
    }
    case 'column': {
      // march south down the pass road, fight if blocked close
      if (dEnemy < 34 && enemy.revealed) { orderAttack(u, enemy, !u.def.missile, true); return; }
      const exitDir = Math.sign((obj.z ?? -150) - u.z) || -1;
      orderMove(u, clamp(u.x*.4,-8,8), clamp(u.z + exitDir*55, -158, 158), exitDir < 0 ? 0 : Math.PI, 0, true);
      u.run = G.ambushSprung;
      return;
    }
    case 'escape': {
      const dirZ = Math.sign((obj.z ?? -150) - u.z) || -1;
      const dest = exitDriveThrough(obj, dirZ);
      orderMove(u, dest.x, dest.z, dirZ < 0 ? 0 : Math.PI, 0, true);
      u.run = escapeRun(Math.abs((obj.z ?? -150) - u.z));
      return;
    }
    case 'raid': {
      const sultan = generalOf(u.side==='a'?'b':'a');
      const exitDir = raidExitDir(obj, u.tag);
      const leaving = raidLeaving(G.alarm, G.sultanTentStruck, G.raidScore, G.battleTime);
      if (exitDir > 0) {
        // Second force (Gales): hesitant, presses only to the camp's
        // south edge while the alarm is low, retires south the way it
        // came. It never crosses the camp to the main force's exit.
        if (leaving || G.alarm > 45) {
          orderMove(u, u.x*.7, 176, Math.PI, 0, true); u.run = true;
        } else {
          orderMove(u, u.x, 96, 0, 0, true); u.run = false;
        }
        return;
      }
      if (leaving) {
        // Out the way the objective checks: north, through the exit
        // line (drive-through dest, not a stop at the line).
        const dest = exitDriveThrough(
          { x: clamp(u.x*.6, -70, 70), z: obj.exitZ ?? -152, r: obj.exitR },
          exitDir);
        orderMove(u, dest.x, dest.z, 0, 0, true); u.run = true; return;
      }
      if (sultan && Math.hypot(sultan.x-u.x,sultan.z-u.z) < 58) { orderAttack(u, sultan, true, true); u.run = true; return; }
      // Press into the camp to the grand-tent area (objective x/z), not
      // the guard line: burning is by proximity, and stopping at -88
      // never struck a tent before the alarm saturated.
      orderMove(u, (obj.x ?? 24) + (u.id%3-1)*30, (obj.z ?? -55) + 8, 0, 0, true);
      u.run = G.alarm > 30;
      return;
    }
    case 'decoy': {
      if (G.battleTime < G.decoyActiveUntil + 40 && dEnemy > 95) { orderMove(u, 0, 6, Math.PI, 0, true); }
      else { orderMove(u, 0, -96, 0, 0, true); u.run = dEnemy < 80; }
      return;
    }
    case 'screen': case 'skirmish': {
      const cavThreat = G.units.find(e => e.side!==u.side && e.def.mounted && e.state!=='routing' &&
        knownEnemy(u, e) && Math.hypot(e.x-u.x,e.z-u.z) < 74);
      if (cavThreat) {
        const dest = scoredPoint(u, enemy, u.x, u.z - dirToEnemy*46, 36);
        orderMove(u, dest.x, dest.z, null, 0, true); u.run = true; return;
      }
      if (u.def.missile) {
        const want = WEAPONS[u.def.missile].range * .72;
        if (dEnemy > want + 14) aiAdvance(u, enemy, false);
        else if (dEnemy < want*.55) {
          const dest = scoredPoint(u, enemy, u.x, u.z - dirToEnemy*30, 30);
          orderMove(u, dest.x, dest.z, null, 0, true);
        }
        // Skirmishers seek the wood edge / hedge / crest (s3.7).
        else if (maybeTerrainShift(u, enemy,
          { radius: 36, threshold: 14, cooldown: 45 })) return;
        else { haltUnit(u); if (!bracedFormation(u.formation)) u.facing = Math.atan2(enemy.x-u.x, -(enemy.z-u.z)); }
      } else if (dEnemy < 60) orderAttack(u, enemy, true, true);
      return;
    }
    case 'flank': {
      if (!u.def.mounted) { orderAttack(u, enemy, !u.def.missile, true); return; }
      // pick exposed target: artillery, light troops, routers, flank of line
      let target: Unit | null = null, best = -1;
      for (const e of G.units) {
        if (e.side===u.side || e.state==='destroyed' || e.state==='escaped' || !knownEnemy(u, e)) continue;
        const d = Math.hypot(e.x-u.x,e.z-u.z);
        let score = 220 - d;
        // Cavalry avoids charging into marsh/woods/crossings and
        // uphill into formed troops (s3.7): target ground adjusts.
        if (terrainScale() > 0) {
          const tg = sampleAt(terrainField(), e.x, e.z);
          if (tg.surface === Surface.Marsh || tg.surface === Surface.Mud
              || isCrossingSurface(tg.surface)) score -= 70;
          if (tg.canopy > 0.4) score -= 60 * tg.canopy;
          const grade = slopeAlong(u.x, u.z,
            Math.atan2(e.x-u.x, -(e.z-u.z)));
          if (grade > 0.1) score -= 160 * grade;
        }
        if (e.def.artillery) score += 130;
        if (e.state==='routing') score += 110;
        if (e.formation==='loose') score += 60;
        if (e.formation==='square') score -= 220;
        const ang = Math.abs(angDiff(Math.atan2(u.x-e.x, -(u.z-e.z)), e.facing));
        if (ang > 1.25) score += 80;
        if (score > best) { best = score; target = e; }
      }
      if (!target) return;
      const td = Math.hypot(target.x-u.x, target.z-u.z);
      if (td < 95 || u.committed) {
        u.committed = true;
        if (td >= 60) aiAdvance(u, target, true);
        else orderAttack(u, target, true, true);
        u.run = true;
      } else {
        const sideX = target.x + (u.x < target.x ? -95 : 95);
        const dest = scoredPoint(u, target, sideX, target.z - dirToEnemy*10, 48);
        orderMove(u, dest.x, dest.z, null, 0, true); u.run = td < 170;
      }
      return;
    }
    case 'reserve': {
      const friendsEngaged = G.units.some(f => f.side===u.side && f.engaged);
      const myStrength = sideStrength(u.side), foeStrength = sideStrength(u.side==='a'?'b':'a');
      const losing = myStrength.fighting < foeStrength.fighting * .82;
      if (u.def.general) {
        // stay behind the line, near wavering troops
        const wavering = G.units.filter(f => f.side===u.side && f.state==='wavering')
          .sort((p,q) => p.morale-q.morale)[0];
        if (wavering) orderMove(u, wavering.x, wavering.z - dirToEnemy*26, null, 0, true);
        else if (dEnemy < 55) {
          const dest = scoredPoint(u, enemy, u.x, u.z - dirToEnemy*40, 36);
          orderMove(u, dest.x, dest.z, null, 0, true);
        }
        return;
      }
      if (friendsEngaged || losing || dEnemy < 85) {
        u.committed = true; aiAdvance(u, enemy, !u.def.missile);
        u.run = !!u.def.mounted; return;
      }
      // Reserves wait in dead ground (s3.7): shift behind the crest /
      // into concealment while uncommitted, on a long cooldown.
      maybeTerrainShift(u, enemy, { radius: 48, threshold: 12, cooldown: 35 });
      return;
    }
    case 'counterattack': {
      if (dEnemy < 78 || G.units.some(f => f.side===u.side && f.engaged)) {
        aiAdvance(u, enemy, true); u.run = true;
      }
      return;
    }
    case 'assault': {
      if (obj.x !== undefined && obj.z !== undefined &&
          Math.hypot(obj.x-u.x, obj.z-u.z) > (obj.r||30)*.7 && dEnemy > 52) {
        orderMove(u, obj.x + (u.id%5-2)*16, obj.z + 14, null, 0, true); u.run = dEnemy < 130;
      } else aiAdvance(u, enemy, (!u.def.missile && !u.def.artillery) || dEnemy < 42);
      return;
    }
    default: { // advance
      // Vaslui deception: Ottomans first march on decoy signals
      if (G.scenario.id==='vaslui' && u.side==='b' && G.battleTime < G.decoyActiveUntil) {
        const decoy = G.units.find(f => f.tag==='decoy' && f.state!=='destroyed');
        if (decoy && Math.hypot(decoy.x-u.x,decoy.z-u.z) > 70) {
          orderMove(u, decoy.x + (u.id%5-2)*18, decoy.z - 30, null, 0, true); return;
        }
      }
      if (u.def.missile && !u.def.mounted) {
        const want = WEAPONS[u.def.missile].range * (u.def.missile==='rifle1877' ? .52 : .64);
        if (dEnemy > want + 10) { aiAdvance(u, enemy, false); u.run = false; }
        else { haltUnit(u); if (!bracedFormation(u.formation)) u.facing = Math.atan2(enemy.x-u.x, -(enemy.z-u.z)); }
      } else if (u.def.mounted) {
        if (dEnemy < 105) { aiAdvance(u, enemy, true); u.run = true; }
        else {
          const dest = scoredPoint(u, enemy,
            enemy.x + (u.x<enemy.x?-55:55), enemy.z, 42);
          orderMove(u, dest.x, dest.z, null, 0, true);
        }
      } else {
        aiAdvance(u, enemy, true);
        u.run = dEnemy < 58;
      }
    }
  }
}
