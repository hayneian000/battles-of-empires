// ai.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import {
  BEHAVIOR, defaultBehavior, noteRetreat, sinceRetreat, stanceOf,
  type ThreatSnap,
} from './behavior';
import { cavalryThreatens, commanderTick, resetCommander } from './commander';
import {
  ammoChoice, commandState, routEdgeDistance, routExitFor, routRallyGate,
} from './command';
import {
  artilleryDiscipline, artillerySupport, assignFireTarget, maxAmmo,
  nearestEnemy, ownWagon, pickArtilleryTarget,
  setFormation, wagonStandPoint,
} from './combat';
import { G, angDiff, clamp, type Unit } from './core';
import { ARTILLERY, WEAPONS, bracedFormation } from './data/weapons/index';
import { emitToast } from './contracts/events';
import { beginRout, generalOf, sideStrength } from './morale';
import { alarmAwake, alarmHuntRadius } from './objectives';
import { haltUnit, orderAttack, orderMove } from './orders';
import { earthOccupant, leaveWorksTo, orderToEarthwork, orderToWall, wallOccupant } from './siege';
import { Surface, slopeAlong, terrainField } from './terrain';
import {
  bestGroundNear, difficultyTerrainScale, isCrossingSurface,
  routeBadness, sampleAt, scoreGround, type AiRole,
} from './terrain-combat';
import { aliveMen, isConcealed, spottingRangeFor, unitWidth } from './units';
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
// assault/ladder troops press the objective.
// Posture (lane Q, pure posture core below): an attacking or even-terms
// army's hold/defend plans are line troops and advance at level 1 with
// everyone else. A scenario-designated DEFENDER is never dragged off
// its ground by the quiet clock at any level - no advance, no sally -
// so an idle attacker cannot win by waiting for the ridge/works/stakes
// to empty themselves. The attacker has to come, or lose to the timer
// or the dusk adjudication. Wall troops of an attacking army sally at
// level 2 (they hold a taken wall, not a designated defence).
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
                               general: boolean,
                               posture: AiPosture = 'even'): PressureAction {
  if (level <= 0 || general) return 'none';
  switch (plan) {
    case 'ambush': case 'raid': case 'escape': case 'column': case 'decoy':
      return 'none';
    case 'assault': case 'ladder': return 'objective';
    case 'wall':
      return posture !== 'defender' && level >= 2 ? 'sally' : 'none';
    default:
      // hold/defend/advance/flank/screen/skirmish/reserve/counterattack:
      // attacking and even-terms armies advance; a designated defender
      // keeps its ground and lets the timer/dusk punish an idle attacker.
      return posture === 'defender' ? 'none' : 'advance';
  }
}
// === PURE ANTI-STALL CORE END ===

// === PURE FINISH CORE BEGIN ===
// Finishing a decided battle (Dec 30 idle-b scorer seeds 1-6: the AI
// won 2/6 only at dusk, 720.05s, and after 695s in 2 more). Once
// clearly ahead it held volley standoff and ground the idle army down
// too slowly to break it. When the battle is decided - foe at half
// strength or less and we outnumber his fighting men by 30% - or late
// and clearly ahead, close in and finish with the bayonet instead of
// waiting for dusk. A designated defender never leaves its ground
// (dusk punishes the idle attacker by design), and non-rout
// objectives keep their own win logic. Pure so
// tests/ai-finish.test.mjs can extract it exactly as the game runs it.
export function finishLevel(battleTime: number, ourFightingFrac: number,
                            foeFightingFrac: number, posture: AiPosture,
                            objectiveType: string): 0 | 2 {
  if (posture === 'defender' || objectiveType !== 'rout') return 0;
  if (battleTime < 300) return 0; // approach and firefight first
  const decided = foeFightingFrac <= 0.62
    && ourFightingFrac >= foeFightingFrac * 1.22;
  const lateAndAhead = battleTime >= 600 && foeFightingFrac <= 0.60
    && ourFightingFrac >= foeFightingFrac * 1.20;
  return decided || lateAndAhead ? 2 : 0;
}
// === PURE FINISH CORE END ===
// === PURE REENGAGE CORE BEGIN ===
// Late-battle re-engagement (Dec 30 AI-vs-AI scorer seeds 1-24:
// 11/24 past 600s, 4 to dusk; target band 300-600s). Timeline probe
// seed 14: after ~400s both armies regroup toward their own edges
// and re-approach so slowly the clock decides. So: from 480s in a
// rout battle, an attacking/even army with no foot engaged and the
// enemy beyond volley range marches back into contact instead of
// regrouping to its edge. That is all this does: closing to
// point-blank and finishing a decided battle is finishLevel's job
// (#15); the earlier 540s unconditional press here duplicated it
// and lost to an idle player (seed 16001 idle-a: pressed at 540s,
// collapsed 49% -> 26% fighting by 660s). Strength guard: a weaker
// or nearly-broken army does not march back in either - it keeps
// its ground and lets dusk judge. Designated defenders and non-rout
// objectives exempt. Pure so tests/ai-reengage.test.mjs extracts it.
export function reengageWanted(battleTime: number, dEnemy: number,
                               friendsEngaged: boolean, posture: AiPosture,
                               objectiveType: string,
                               ourFightingFrac = 1, foeFightingFrac = 1): 0 | 1 {
  if (objectiveType !== 'rout' || posture === 'defender') return 0;
  if (ourFightingFrac <= 0.32) return 0; // near the 26% collapse line
  if (ourFightingFrac < foeFightingFrac * 0.85) return 0; // clearly behind
  // Only truly separated armies (seed 14: centroids ~190m apart).
  // At volley-ish distances the commander owns it; marching in from
  // 90m flipped seed 16001 idle-a from an AI dusk win to a loss.
  return battleTime >= 480 && !friendsEngaged && dEnemy > 140 ? 1 : 0;
}
// === PURE REENGAGE CORE END ===

// === PURE POSTURE CORE BEGIN ===
// AI posture (lane Q passivity; external playtest: idle player won
// Normal 2/2, Hard 3/3, historical 9/24 - Agincourt idle England,
// Hastings idle Normans). Decision: the AI attacks by default, on
// even terms or as the designated attacker; a defensive posture
// exists only where the scenario designates that side the defender
// (ridge, stakes, works, marsh, camp, prepared line). Designation
// lives here, not in battle data, so balance tuning of the battle
// files cannot silently change who must attack, and a future or
// imported battle with no designation defaults to even/even - both
// armies attack, nobody sits. Pure so tests/ai-posture.test.mjs and
// scripts/qa-idle-player.mjs extract it exactly as the game runs it.
//
// Attacking/even army = combined arms on a clock: line (incl.
// hold/defend plans) advances dressed, missile troops advance to
// range and convert on a wavering enemy, artillery limbers into
// effective range, flank cavalry commits when the line pins or the
// target wavers, reserves feed in as a second wave. None of them
// wait forever for a trigger an idle opponent never provides.
// Designated defender = hold the ground, shoot, and counterpunch
// locally against a close or wavering attacker; never march across
// the field at a steady enemy, never leave on a quiet clock.
export type AiPosture = 'attacker' | 'defender' | 'even';

export const SCENARIO_POSTURE: Record<string, { a: AiPosture; b: AiPosture }> = {
  sarmizegetusa: { a: 'attacker', b: 'defender' }, // Romans storm the citadel
  posada: { a: 'defender', b: 'attacker' },        // ambush vs breakout column
  rovine: { a: 'defender', b: 'attacker' },        // marsh line vs Ottoman attack
  targoviste: { a: 'attacker', b: 'defender' },    // raid vs sleeping camp
  vaslui: { a: 'defender', b: 'attacker' },        // fog/marsh line vs Ottoman advance
  calugareni: { a: 'defender', b: 'attacker' },    // check the crossing, then withdraw
  plevna: { a: 'attacker', b: 'defender' },        // storm the redoubts
  hastings: { a: 'defender', b: 'attacker' },      // Senlac ridge vs Norman combined arms
  bannockburn: { a: 'even', b: 'even' },           // schiltrons advance, English relieve
  crecy: { a: 'defender', b: 'attacker' },         // herse on the slope vs French divisions
  grunwald: { a: 'attacker', b: 'defender' },      // allied attack vs prepared Order line
  agincourt: { a: 'defender', b: 'attacker' },     // stakes/longbows vs French vanguard+main
  siege: { a: 'attacker', b: 'defender' },
  custom: { a: 'even', b: 'even' },                // 1700s line of battle
  arena: { a: 'even', b: 'even' },
};

export function postureOf(scenarioId: string, side: string): AiPosture {
  const p = SCENARIO_POSTURE[scenarioId];
  if (!p) return 'even'; // undesignated: attack by default, never sit
  return side === 'b' ? p.b : p.a;
}

/** Second-wave / flank commit clock. Hard coordinates sooner, easy
 *  feeds in late and piecemeal; observer (aiVsAi) is even terms. */
export function commitTimeS(difficulty: string, aiVsAi: boolean): number {
  if (aiVsAi) return 95;
  return difficulty === 'hard' ? 65 : difficulty === 'easy' ? 140 : 95;
}

/** Attacking reserve commits: latched, on contact, or on the clock -
 *  a second wave that exists even against an opponent who never
 *  engages the first. */
export function reserveAttackCommits(committed: boolean,
    friendsEngaged: boolean, battleTime: number, difficulty: string,
    aiVsAi: boolean, dEnemy: number): boolean {
  return committed || friendsEngaged || dEnemy < 110
    || battleTime >= commitTimeS(difficulty, aiVsAi);
}

/** Attacking flank cavalry commits: line pinned the enemy, target
 *  wavering/routing, target close, or the clock - no orbiting a
 *  flank waypoint while the battle is decided without it. */
export function flankAttackCommits(committed: boolean,
    friendsEngaged: boolean, targetWavering: boolean, targetDist: number,
    battleTime: number, difficulty: string, aiVsAi: boolean): boolean {
  return committed || friendsEngaged || targetWavering || targetDist < 95
    || battleTime >= commitTimeS(difficulty, aiVsAi);
}

/** Designated-defender counterpunch reach, by plan. Local only:
 *  contact, or a wavering attacker inside the plan's reach, or (for
 *  reserves) plugging a sector where friends are already engaged.
 *  A steady enemy at distance is shot at, never chased. */
export function defenderCounterpunch(plan: string, dEnemy: number,
    enemyWavering: boolean, friendsEngaged: boolean,
    targetExposed = false): boolean {
  switch (plan) {
    case 'counterattack':
      return dEnemy < 60 || (enemyWavering && dEnemy < 105)
        || (targetExposed && dEnemy < 105);
    case 'flank':
      // Sally reach includes exposed artillery/archers (Sarmizegetusa
      // cavalry), still local - never a cross-field chase.
      return dEnemy < 55 || (enemyWavering && dEnemy < 125)
        || (targetExposed && dEnemy < 115);
    case 'reserve':
      return dEnemy < 50 || (friendsEngaged && dEnemy < 75)
        || (enemyWavering && dEnemy < 90)
        || (targetExposed && dEnemy < 90);
    default: // hold/defend/advance/screen/skirmish line troops
      return dEnemy < 46 || (enemyWavering && dEnemy < 80);
  }
}

/** Line dressing: an attacking line unit far ahead of its own army
 *  halts and dresses instead of trickling alone into a prepared
 *  line. Contact range or a wavering enemy releases it. */
export function lineDressHold(aheadOfLineM: number, dEnemy: number,
                              enemyWavering: boolean): boolean {
  return aheadOfLineM > 34 && dEnemy > 70 && !enemyWavering;
}

/** Artillery displacement: an attacking army's guns limber into
 *  effective range; a defender's guns stay on their ground. */
export function artilleryAdvanceWanted(posture: AiPosture, dEnemy: number,
                                       range: number, ammo: number): boolean {
  return posture !== 'defender' && ammo > 0 && dEnemy > range * 0.82;
}

/** Missile conversion: shoot a steady enemy, charge a wavering one
 *  in reach (archers becoming melee troops is the Agincourt lesson). */
export function missileChargeWanted(dEnemy: number, enemyWavering: boolean,
                                    melee: number): boolean {
  return enemyWavering && dEnemy < 72 && melee >= 0.45;
}
// === PURE POSTURE CORE END ===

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

/** Raiders fight through the camp's blockers (Dec 25 Targoviste):
 *  pickets north of the guard line, guard-line infantry flanking
 *  the stakes gap, the sultan's guard over the grand tents. Before,
 *  raid AI ordered every raider straight to the tent area and only
 *  fought the sultan himself, riding past/through everyone else
 *  (20/20 Wallachia, median 24s, 14 casualties at c58533d). A
 *  blocker is a close enemy at or north of the tent line - ahead
 *  of the raider or guarding the tents. Deep-south camp units do
 *  not pull raiders through the camp, and a leaving raid rides
 *  out instead of turning back. */
export const RAID_BLOCKER_RANGE_M = 46;
export function raidBlocker(dEnemy: number, leaving: boolean,
                            enemyZ: number, tentZ: number): boolean {
  if (leaving || dEnemy > RAID_BLOCKER_RANGE_M) return false;
  return enemyZ <= tentZ + 18;
}

/** Camp pickets delay the raid (Dec 25 Targoviste): awake north of
 *  the guard line, horse-archer fire while raiders close, fall
 *  back to the guard line when they are on top of them (a delaying
 *  screen, not the old screen-plan flight through the camp), and
 *  join the hunt once the camp is awake. */
export function picketAction(dEnemy: number, alarm: number):
    'hold' | 'shoot' | 'fallback' | 'hunt' {
  if (alarm >= 75 && dEnemy <= 120) return 'hunt';
  if (dEnemy <= 34) return 'fallback';
  if (dEnemy <= 85) return 'shoot';
  return 'hold';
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

// === PURE AGINCOURT HORN CORE BEGIN ===
// Agincourt mounted horns (layout contract: French horns tagged
// agincourt-horn-west/east, Rambures west, Cligny de Brabant east,
// plan flank at the wood edges; English archer wedges/wings behind
// stakes). Generic flank AI scored artillery/routers/flank angle and
// re-picked its target every tick, so the horns could cut for the
// centre, flip targets and orbit a formed wing. This core is the
// scenario-aware replacement, pure so tests/agincourt-cavalry.test.mjs
// extracts and exercises it exactly as the game runs it:
//   advance down its own wood-edge lane at the nearest same-side
//   archer wing (target locked, incumbent bonus kills flip-flop),
//   check at the stakes under longbow fire, break off on a bounded
//   stakes/casualty/morale/dwell trigger, retire back through the
//   French front disordering the dismounted units it passes (once
//   per unit, bounded), then rally/reform behind the French line
//   or rout off. Phases and waypoint indices only move forward, so
//   heading changes are one wheeling-about at the repulse plus
//   gentle lane bends - no circling, no square/archer orbiting.
export const HORN_CHECK_DWELL_S = 9;      // checked at stakes, then break
export const HORN_CHECK_DWELL_MAX_S = 16; // absolute check cap
export const HORN_ADVANCE_TIMEOUT_S = 95; // jammed in mud/woods: break off
export const HORN_ATTACK_TIMEOUT_S = 40;  // stakes gone: bounded melee
export const HORN_DISORDER_RADIUS = 27;
export const HORN_DISORDER_MORALE = 7;
export const HORN_DISORDER_FATIGUE = 9;

export type HornPhase = 'advance' | 'check' | 'attack' | 'retire'
  | 'done' | 'routoff';
export interface HornPoint { x: number; z: number }
export interface HornCandidate {
  id: number; x: number; z: number; missile: boolean;
  general: boolean; artillery: boolean; mounted: boolean;
  state: string; formation: string;
}

function clampH(v: number, a: number, b: number): number {
  return Math.max(a, Math.min(b, v));
}

/** -1 west horn, +1 east horn, 0 not an Agincourt horn. Tag is the
 *  layout contract; name/position fallback covers the pre-layout
 *  data (Mounted Horn names) so the behaviour is live either way.
 *  Scenario/side/plan/mounted gates keep generic flank AI elsewhere
 *  (and idle squares, which are foot) completely untouched. */
export function agincourtHornSide(u: {
  scenarioId: string; side: string; plan: string; mounted: boolean;
  tag: string; name: string; x: number;
}): number {
  if (u.scenarioId !== 'agincourt' || u.side !== 'b'
      || u.plan !== 'flank' || !u.mounted) return 0;
  if (u.tag === 'agincourt-horn-west') return -1;
  if (u.tag === 'agincourt-horn-east') return 1;
  if (/Rambures/i.test(u.name)) return -1;
  if (/Cligny/i.test(u.name)) return 1;
  if (/Mounted Horn/i.test(u.name)) return u.x < 0 ? -1 : 1;
  return 0;
}

/** Nearest same-side archer wing. Centre/general/artillery/mounted
 *  and formed square-like targets are never chosen; the incumbent
 *  gets a score bonus so a locked target cannot flip-flop between
 *  two wings as distances jitter. */
export function pickHornTarget(
    sign: number, hx: number, hz: number,
    candidates: HornCandidate[], incumbentId: number): number | null {
  let best: number | null = null, bestScore = Infinity;
  for (const c of candidates) {
    if (!c.missile || c.general || c.artillery || c.mounted) continue;
    if (c.state === 'routing' || c.state === 'destroyed'
        || c.state === 'escaped') continue;
    if (c.formation === 'square' || c.formation === 'schiltron'
        || c.formation === 'shieldwall') continue;
    if (sign * c.x < 20) continue; // own wing only, never the centre
    const d = Math.hypot(c.x - hx, c.z - hz);
    // Nearest wing, slight preference for the forward/outer wedge.
    let score = d - 0.15 * Math.abs(c.x) + 0.1 * c.z;
    if (c.id === incumbentId) score -= 18;
    if (score < bestScore) { bestScore = score; best = c.id; }
  }
  return best;
}

/** Wood-edge advance lane: |x| stays in [58, 88] on the horn's own
 *  side, converging gently from the wood edge to a check point just
 *  north of the stakes in front of the target wing. */
export function hornAdvanceLane(
    sign: number, startX: number, startZ: number,
    targetX: number, stakesZ: number): HornPoint[] {
  const outer = clampH(Math.abs(startX), 76, 88);
  const checkAbs = clampH(Math.abs(targetX) + 8, 58, 74);
  const checkZ = clampH(stakesZ - 13, 24, 48);
  const pts: HornPoint[] = [
    { x: sign * outer, z: -6 },
    { x: sign * (outer + checkAbs) / 2, z: 16 },
    { x: sign * checkAbs, z: checkZ },
  ];
  return pts.filter((p, i) => i === pts.length - 1 || p.z > startZ + 8);
}

/** Retire lane back through the French front: out along the wood
 *  edge, then bending in through the vanguard/main-battle flank
 *  (the panic-through-own-infantry of the sources), ending at a
 *  rally point behind the French line. */
export function hornRetireLane(sign: number): HornPoint[] {
  return [
    { x: sign * 76, z: 6 },
    { x: sign * 64, z: -34 },
    { x: sign * 58, z: -62 },
    { x: sign * 66, z: -96 },
    { x: sign * 68, z: -112 },
  ];
}

/** Repulse trigger: stakes proximity plus longbow-fire effect
 *  (casualties / recent casualties / morale), with a bounded dwell
 *  so a horn that takes no casualties still checks and breaks
 *  instead of milling at the stakes forever. */
export function hornRepulse(o: {
  distToStakes: number; lossFraction: number; recentCas: number;
  morale: number; checkDwellS: number;
}): string | null {
  if (o.morale < 30) return 'morale';
  if (o.lossFraction >= 0.16) return 'casualties';
  if (o.distToStakes <= 40 && o.lossFraction >= 0.10) return 'casualties';
  if (o.distToStakes <= 34 && o.morale < 38) return 'morale';
  if (o.distToStakes <= 15 && (o.lossFraction >= 0.035
      || o.recentCas >= 1.2 || o.morale < 58)) return 'stakes-fire';
  if (o.distToStakes <= 16 && o.checkDwellS >= HORN_CHECK_DWELL_S)
    return 'stakes-check';
  if (o.checkDwellS >= HORN_CHECK_DWELL_MAX_S) return 'stakes-check';
  return null;
}

/** Disorder a retiring horn inflicts on a friendly dismounted unit
 *  it passes: bounded, once per unit per horn (caller tracks). */
export function hornDisorder(
    dist: number, alreadyHit: boolean): { morale: number; fatigue: number } {
  if (alreadyHit || dist > HORN_DISORDER_RADIUS)
    return { morale: 0, fatigue: 0 };
  return { morale: HORN_DISORDER_MORALE, fatigue: HORN_DISORDER_FATIGUE };
}

/** Behind the French line: reform, or rout off the field. */
export function hornRallyOutcome(
    morale: number, lossFraction: number,
    shattered: boolean): 'rally' | 'rout' {
  return !shattered && morale >= 34 && lossFraction < 0.45
    ? 'rally' : 'rout';
}
// === PURE AGINCOURT HORN CORE END ===

// === PURE COMMIT CORE BEGIN ===
// AI commit hysteresis (lane O audit). Layers: strategic commit is
// already latched by time (anti-stall levels, objective deadline);
// tactical plans are authored and one-way (siege reserve -> flank).
// The flip-flop risk was unit-level, re-decided every ~1s AI tick:
// a reserve set committed=true but its branch ignored the flag, so
// when the trigger cleared (engagement ended, strength ratio crossed
// back over .82) it stopped advancing and terrain-shifted - commit
// then un-commit. Counterattack had no latch at all. Flank cavalry
// re-picked its target by raw score every tick, so two near-equal
// targets swapped back and forth. Square/testudo formed/unformed on
// a single distance boundary (7s/5s formation time each flip).
// Pure so tests/ai-order-feedback.test.mjs can extract it exactly.
export function reserveCommits(committed: boolean, friendsEngaged: boolean,
                               strengthRatio: number, dEnemy: number): boolean {
  // Latched: once committed a reserve stays committed (no un-commit
  // when the trigger clears). Enter thresholds unchanged from before.
  return committed || friendsEngaged || strengthRatio < 0.82 || dEnemy < 85;
}
export function counterattackCommits(committed: boolean, dEnemy: number,
                                     friendsEngaged: boolean): boolean {
  return committed || dEnemy < 78 || friendsEngaged;
}
/** Tuning-longer: share of a side's fighting men currently engaged.
 *  Reserves/counterattacks used to commit the moment ANY friend was
 *  engaged, so every wave arrived at first contact and broke
 *  together (Agincourt main battle). Callers now pass a men-weighted
 *  share threshold instead of any-engaged: reserves are a second
 *  wave, committed when the first is substantially in the fight
 *  (or the strength/enemy-distance triggers in reserveCommits). */
export function engagedMenShare(
    units: { side: string; engaged: boolean; state: string; men: number }[],
    side: string): number {
  let engaged = 0, fighting = 0;
  for (const f of units) {
    if (f.side !== side || f.state === 'destroyed' || f.state === 'escaped'
        || f.state === 'routing') continue;
    fighting += f.men;
    if (f.engaged) engaged += f.men;
  }
  return fighting > 0 ? engaged / fighting : 0;
}
export const RESERVE_ENGAGED_SHARE = 0.35;
export const COUNTERATTACK_ENGAGED_SHARE = 0.20;
/** Flank target stickiness: keep the current target unless another
 *  candidate beats it by more than the margin (score units ~ metres
 *  of distance in the flank scorer). A dead/gone current target
 *  (absent from candidates) never sticks. */
export const FLANK_STICKY_MARGIN = 35;
export function stickyTargetId(
    cands: { id: number; score: number }[], currentId: number | null,
    margin = FLANK_STICKY_MARGIN): number | null {
  if (!cands.length) return null;
  let best = cands[0];
  for (const c of cands) if (c.score > best.score) best = c;
  const cur = currentId === null ? undefined
    : cands.find(c => c.id === currentId);
  if (cur && best.score - cur.score <= margin) return cur.id;
  return best.id;
}
/** Formation hysteresis band: form at enterDist, unform only past
 *  exitDist, so a threat hovering on one boundary cannot flip the
 *  formation (and restart its forming timer) every AI tick. */
export function bracedWanted(active: boolean, threatDist: number,
                             enterDist: number, exitDist: number): boolean {
  return active ? threatDist < exitDist : threatDist < enterDist;
}
// === PURE COMMIT CORE END ===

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
  hornStates.clear();
  resetCommander();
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
function applyPressure(u: Unit, enemy: Unit | null, level: 0 | 1 | 2,
                       posture: AiPosture = 'even'): boolean {
  const act = pressureAction(u.plan, level, !!u.def.general, posture);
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
  if (u.onWall) { leaveWorksTo(u, tx, tz); return true; } // sally via stairs / rear slope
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

// ---- Agincourt horns: scenario state machine over the pure core ----
// One state per horn, keyed by unit id, cleared by resetAIState().
// Orders are direct lane legs (orders.ts direct modifier): the
// least-cost router would cut the corner through the mud centre or
// bend round the hedge, breaking the wood-edge lane; the authored
// lane IS the route. Waypoint/phase indices only advance, orders
// are issued on leg change (or if combat idled the unit), so there
// is no per-tick destination jitter to circle on.
interface HornState {
  sign: number; phase: HornPhase; targetId: number;
  lane: HornPoint[]; wpIdx: number; phaseSince: number;
  checkSince: number; disordered: Set<number>;
  toastedCheck: boolean; toastedRepulse: boolean;
  toastedDisorder: boolean; lastOrderKey: string;
  lastDisorderAt: number;
}
const hornStates = new Map<number, HornState>();

function hornSignOf(u: Unit): number {
  return agincourtHornSide({
    scenarioId: G.scenario.id, side: u.side, plan: u.plan,
    mounted: !!u.def.mounted && !u.dismounted,
    tag: u.tag, name: u.name, x: u.x,
  });
}
function hornToastKind(u: Unit): 'bad' | 'good' {
  return u.side === G.playerSide && !G.aiVsAi ? 'bad' : 'good';
}
/** Same-side intact stakes feature, or null (destroyed / none). */
function hornStakes(sign: number) {
  return G.features.find(f => !f.destroyed && f.def.kind === 'stakes'
    && sign * f.def.x > 0) || null;
}
function hornStakesDist(u: Unit, sign: number): number {
  const f = hornStakes(sign);
  if (!f) return Infinity;
  const dx = Math.max(Math.abs(u.x - f.def.x) - f.def.w / 2, 0);
  const dz = Math.max(Math.abs(u.z - f.def.z) - f.def.d / 2, 0);
  return Math.hypot(dx, dz);
}
function hornPickTarget(u: Unit, st: HornState): Unit | null {
  const id = pickHornTarget(st.sign, u.x, u.z,
    G.units.filter(e => e.side !== u.side).map(e => ({
      id: e.id, x: e.x, z: e.z, missile: !!e.def.missile,
      general: !!e.def.general, artillery: !!e.def.artillery,
      mounted: !!e.def.mounted, state: e.state,
      formation: e.formation,
    })), st.targetId);
  st.targetId = id ?? -1;
  return id === null ? null
    : G.units.find(e => e.id === id) || null;
}
function hornIssueMove(u: Unit, st: HornState, p: HornPoint,
                       facing: number | null) {
  const key = `${st.phase}:${st.wpIdx}:${Math.round(p.x)},${Math.round(p.z)}`;
  const d = Math.hypot(p.x - u.x, p.z - u.z);
  if (key !== st.lastOrderKey || u.target
      || (u.order === 'idle' && !u.hasDest && d > 15)) {
    st.lastOrderKey = key;
    orderMove(u, p.x, p.z, facing, 0, true, { direct: true });
  }
}
/** Panic through the French front: bounded disorder, once per
 *  friendly dismounted unit, named toast on first contact. Runs in
 *  retire/routoff including while the horn itself is routing
 *  (movement owns the rout path; this owns the collateral). */
function applyHornDisorder(u: Unit, st: HornState) {
  if (G.battleTime - st.lastDisorderAt < 0.45) return;
  st.lastDisorderAt = G.battleTime;
  for (const f of G.units) {
    if (f === u || f.side !== u.side || f.def.mounted && !f.dismounted
        || f.def.artillery || f.def.general
        || f.state === 'routing' || f.state === 'destroyed'
        || f.state === 'escaped') continue;
    const eff = hornDisorder(Math.hypot(f.x - u.x, f.z - u.z),
      st.disordered.has(f.id));
    if (!eff.morale) continue;
    st.disordered.add(f.id);
    f.morale = Math.max(5, f.morale - eff.morale);
    f.fatigue = clamp(f.fatigue + eff.fatigue, 0, 100);
    if (!st.toastedDisorder) {
      st.toastedDisorder = true;
      emitToast(`${u.name}: panicking back through the French front, disordering ${f.name}!`,
        hornToastKind(u));
    }
  }
}
function hornBeginRetire(u: Unit, st: HornState, reason: string) {
  st.phase = 'retire'; st.wpIdx = 0;
  st.lane = hornRetireLane(st.sign);
  st.phaseSince = G.battleTime; st.lastOrderKey = '';
  u.committed = false;
  if (!st.toastedRepulse) {
    st.toastedRepulse = true;
    const msg = reason === 'no-target'
      ? `${u.name} finds no archer wing standing and retires to reform.`
      : `${u.name}: breaking on the stakes and longbow fire, panicking back through the French front!`;
    emitToast(msg, hornToastKind(u));
  }
  if (u.state !== 'routing') {
    hornIssueMove(u, st, st.lane[0], null);
    u.run = true;
  }
}
function hornFinishRetire(u: Unit, st: HornState) {
  const loss = 1 - aliveMen(u) / Math.max(1, u.initial);
  if (hornRallyOutcome(u.morale, loss, u.shattered) === 'rally') {
    st.phase = 'done'; st.phaseSince = G.battleTime;
    st.lastOrderKey = '';
    haltUnit(u);
    u.destFacing = Math.PI; // reform facing the English (south)
    u.morale = Math.min(80, u.morale + 8);
    emitToast(`${u.name}: rallying and reforming behind the French line.`,
      u.side === G.playerSide && !G.aiVsAi ? 'good' : '');
  } else {
    st.phase = 'routoff'; st.phaseSince = G.battleTime;
    beginRout(u, true); // shattered: flees north off the field, never rallies
    emitToast(`${u.name}: routing from the field!`, hornToastKind(u));
  }
}
/** Routing horn: movement routes it north; keep the phase machine
 *  and front-disorder collateral alive while it goes. */
function hornRoutingTick(u: Unit) {
  if (u.state !== 'routing') return;
  const st = hornStates.get(u.id);
  if (!st) return;
  if (st.phase === 'advance' || st.phase === 'check'
      || st.phase === 'attack' || st.phase === 'done')
    hornBeginRetire(u, st, 'morale');
  if (st.phase === 'retire' || st.phase === 'routoff')
    applyHornDisorder(u, st);
}

/** Owns the Agincourt horns end to end (before anti-stall pressure,
 *  terrain shifts and the generic flank plan). Returns false for
 *  every other unit, which keeps its existing AI untouched. */
function updateAgincourtHorn(u: Unit): boolean {
  const sign = hornSignOf(u);
  if (!sign) return false;
  let st = hornStates.get(u.id);
  if (!st) {
    st = {
      sign, phase: 'advance', targetId: -1, lane: [], wpIdx: 0,
      phaseSince: G.battleTime, checkSince: 0,
      disordered: new Set(), toastedCheck: false,
      toastedRepulse: false, toastedDisorder: false,
      lastOrderKey: '', lastDisorderAt: -9,
    };
    hornStates.set(u.id, st);
    const target = hornPickTarget(u, st);
    const stakes = hornStakes(sign);
    st.lane = hornAdvanceLane(sign, u.x, u.z,
      target ? target.x : sign * 62,
      stakes ? stakes.def.z : (target ? target.z - 10 : 52));
  }
  const loss = 1 - aliveMen(u) / Math.max(1, u.initial);
  // Locked target; re-pick only when it is gone/routing (the pure
  // pick's incumbent bonus also guards any re-pick jitter).
  let target = G.units.find(e => e.id === st.targetId) || null;
  if (!target || target.state === 'routing'
      || target.state === 'destroyed' || target.state === 'escaped')
    target = hornPickTarget(u, st);

  if (st.phase === 'advance' || st.phase === 'check'
      || st.phase === 'attack') {
    const dwell = st.phase === 'check'
      ? G.battleTime - st.checkSince : 0;
    const reason = hornRepulse({
      distToStakes: hornStakesDist(u, sign), lossFraction: loss,
      recentCas: u.recentCas, morale: u.morale, checkDwellS: dwell,
    });
    if (reason) { hornBeginRetire(u, st, reason); return true; }
    if (!target) { hornBeginRetire(u, st, 'no-target'); return true; }
  }

  switch (st.phase) {
    case 'advance': {
      if (G.battleTime - st.phaseSince > HORN_ADVANCE_TIMEOUT_S) {
        hornBeginRetire(u, st, 'stakes-check'); return true;
      }
      // Stakes gone and wing in reach: charge it, bounded below.
      if (!hornStakes(sign) && target
          && Math.hypot(target.x - u.x, target.z - u.z) < 55) {
        st.phase = 'attack'; st.phaseSince = G.battleTime;
        st.lastOrderKey = '';
        orderAttack(u, target, true, true); u.run = true;
        return true;
      }
      while (st.wpIdx < st.lane.length) {
        const p = st.lane[st.wpIdx];
        const last = st.wpIdx === st.lane.length - 1;
        if (Math.hypot(p.x - u.x, p.z - u.z) < (last ? 14 : 13)
            || (!last && u.z > p.z + 6)) st.wpIdx++;
        else break;
      }
      if (st.wpIdx >= st.lane.length) {
        st.phase = 'check'; st.checkSince = G.battleTime;
        st.phaseSince = G.battleTime; st.lastOrderKey = '';
        haltUnit(u); u.run = false; u.destFacing = Math.PI;
        if (!st.toastedCheck) {
          st.toastedCheck = true;
          emitToast(`${u.name}: checking at the stakes before the longbow wing!`,
            hornToastKind(u));
        }
        return true;
      }
      u.committed = true;
      hornIssueMove(u, st, st.lane[st.wpIdx], null);
      u.run = true;
      return true;
    }
    case 'check': {
      if (!hornStakes(sign) && target) {
        st.phase = 'attack'; st.phaseSince = G.battleTime;
        orderAttack(u, target, true, true); u.run = true;
        return true;
      }
      // Checked: hold the anchor, face the wing, take the fire
      // until the repulse trigger above breaks the horn off.
      if (u.order !== 'idle' || u.hasDest || u.target) haltUnit(u);
      u.run = false; u.destFacing = Math.PI;
      return true;
    }
    case 'attack': {
      if (!target
          || G.battleTime - st.phaseSince > HORN_ATTACK_TIMEOUT_S) {
        hornBeginRetire(u, st, 'stakes-check'); return true;
      }
      if (u.target !== target || u.order === 'idle')
        orderAttack(u, target, true, true);
      u.run = true;
      return true;
    }
    case 'retire': {
      applyHornDisorder(u, st);
      while (st.wpIdx < st.lane.length) {
        const p = st.lane[st.wpIdx];
        const last = st.wpIdx === st.lane.length - 1;
        if (Math.hypot(p.x - u.x, p.z - u.z) < (last ? 15 : 14)
            || (!last && u.z < p.z - 6)) st.wpIdx++;
        else break;
      }
      const age = G.battleTime - st.phaseSince;
      if (st.wpIdx >= st.lane.length
          || (age > 90 && u.z < -84) || age > 150) {
        hornFinishRetire(u, st); return true;
      }
      hornIssueMove(u, st, st.lane[st.wpIdx],
        st.wpIdx === st.lane.length - 1 ? Math.PI : null);
      u.run = true;
      return true;
    }
    case 'done': {
      // Reformed behind the line: fight only what reaches it, then
      // return to the rally point. Never re-enters generic flank.
      const rally = hornRetireLane(sign)[4];
      const foe = nearestEnemy(u, 52);
      if (foe && foe.state !== 'routing') {
        if (u.target !== foe || u.order === 'idle')
          orderAttack(u, foe, true, true);
        u.run = true;
      } else if (Math.hypot(rally.x - u.x, rally.z - u.z) > 18) {
        st.wpIdx = 4;
        hornIssueMove(u, st, rally, Math.PI);
        u.run = false;
      } else {
        if (u.order !== 'idle' || u.hasDest || u.target) haltUnit(u);
        u.run = false; u.destFacing = Math.PI;
      }
      return true;
    }
    case 'routoff': {
      applyHornDisorder(u, st);
      return true;
    }
  }
}

/** Nearest honestly-visible enemy as a behavior threat snapshot.
 *  Non-routing enemies outrank routers (a router beside a charging
 *  squadron is not the threat); closing = moving and headed at us,
 *  both observable on the field. Artillery reads its real auto
 *  target (combat.pickArtilleryTarget) instead of the nearest. */
function threatFor(u: Unit): { unit: Unit; snap: ThreatSnap } | null {
  let best: Unit | null = null, bestD = Infinity, bestRouting = true;
  const consider = (e: Unit) => {
    const d = Math.hypot(e.x - u.x, e.z - u.z);
    const routing = e.state === 'routing';
    if ((bestRouting && !routing) || (routing === bestRouting && d < bestD)) {
      best = e; bestD = d; bestRouting = routing;
    }
  };
  if (u.def.artillery) {
    const t = pickArtilleryTarget(u);
    if (t) consider(t);
  } else {
    for (const e of G.units) {
      if (e.side === u.side || e.state === 'destroyed'
          || e.state === 'escaped' || (e.hidden && !e.revealed)) continue;
      const d = Math.hypot(e.x - u.x, e.z - u.z);
      if (d > 420) continue;
      if (isConcealed(e) && d > spottingRangeFor(e)) continue;
      consider(e);
    }
  }
  if (!best) return null;
  const e: Unit = best;
  const bearing = Math.atan2(e.x - u.x, -(e.z - u.z));
  const headingAtUs = Math.abs(angDiff(
    Math.atan2(u.x - e.x, -(u.z - e.z)), e.facing)) < 0.7;
  return { unit: e, snap: {
    dist: bestD,
    angleAbs: Math.abs(angDiff(bearing, u.facing)),
    mounted: !!e.def.mounted && !e.dismounted,
    routing: e.state === 'routing',
    missile: !!e.def.missile,
    artillery: !!e.def.artillery,
    closing: e.speedNow > 1.0 && headingAtUs,
    name: e.name,
  } };
}

/** Default behavior for player units with no explicit order
 *  (docs/DEFAULT_BEHAVIOR.md): return fire inside the firing arc,
 *  hold (anchor/facing/slots untouched) outside it, melee guard
 *  facing, guard/chase stance, skirmisher auto-retreat, bounded
 *  artillery traverse. FAW never turns the formation; only an
 *  explicit attack/move order may turn/move/face.
 *  Runs in the AI phase of stepSim; AI-controlled units never reach
 *  it, so enemy plans and observer balance are unchanged. Formation
 *  and artillery ammunition are manual and never touched here. */
export function updatePlayerDefaultBehavior(u: Unit, dt: number) {
  if (u.order !== 'idle' || u.hasDest || u.state === 'routing'
      || u.state === 'destroyed' || u.state === 'escaped' || !u.awake)
    return;
  const threat = threatFor(u);
  const decision = defaultBehavior({
    order: u.order, hasDest: u.hasDest, engaged: u.engaged,
    routing: false, destroyed: false, awake: u.awake,
    onWall: u.onWall, formation: u.formation,
    braced: bracedFormation(u.formation),
    mounted: !!u.def.mounted && !u.dismounted,
    general: !!u.def.general,
    hasMissile: !!u.def.missile,
    missileRange: u.def.missile ? WEAPONS[u.def.missile].range : 0,
    hasArtillery: !!u.def.artillery,
    artilleryRange: u.def.artillery ? ARTILLERY[u.def.artillery].range : 0,
    meleeMode: u.meleeMode, fireAtWill: u.fireAtWill,
    autoRetreat: u.autoRetreat, ammo: u.ammo,
    stance: stanceOf(u), sinceRetreat: sinceRetreat(u, G.battleTime),
    threat: threat?.snap ?? null,
  });
  if (!threat) return;
  const e = threat.unit;
  const bearing = Math.atan2(e.x - u.x, -(e.z - u.z));
  switch (decision.action) {
    case 'face-threat': {
      // destFacing too: movement's idle turn would otherwise rotate
      // the unit back to the player's old drag-facing next tick.
      u.destFacing = bearing;
      u.facing += clamp(angDiff(bearing, u.facing),
        -dt * BEHAVIOR.faceTurnRate, dt * BEHAVIOR.faceTurnRate);
      break;
    }
    case 'artillery-engage':
    case 'hold-arc':
      // FAW never writes facing/destFacing (Ian: no whole-formation
      // twist to face a fire-at-will target). Inside the arc the
      // guns traverse / men aim individually (movement/render);
      // outside it fire holds with the out-of-arc state word.
      // Re-laying onto a flank target is an explicit attack order.
      break;
    case 'skirmish-retreat': {
      const dx = u.x - e.x, dz = u.z - e.z;
      const dd = Math.hypot(dx, dz) || 1;
      const destX = clamp(u.x + dx / dd * BEHAVIOR.skirmishRetreatDist, -225, 225);
      const destZ = clamp(u.z + dz / dd * BEHAVIOR.skirmishRetreatDist, -165, 165);
      // Face the threat on arrival so return fire resumes at once.
      if (orderMove(u, destX, destZ, bearing, 0, true)) {
        u.run = true;
        noteRetreat(u, G.battleTime, G.battleTime + 9);
      }
      break;
    }
    case 'chase': {
      orderAttack(u, e, true, true);
      break;
    }
    default:
      break; // return-fire/hold/guard: updateFire + contact own it
  }
}

/** Ammunition choices (command.ts ammoChoice), executed by the AI:
 *  dry missile/artillery units fight in melee, withdraw on the
 *  general, or go back to their own wagons/baggage and refill,
 *  instead of standing dry or charging by default. Returns true
 *  when the unit's orders this tick are owned by the ammo decision.
 *  Player units never reach here (aiControlled guard in updateAI);
 *  their ammunition stays manual (advisor + panel buttons). */
function aiAmmoTick(u: Unit, enemy: Unit | null, dEnemy: number): boolean {
  if ((!u.def.missile && !u.def.artillery) || u.def.general) return false;
  const cs = commandState(u);
  if (cs.ammoMode) {
    const stuck = G.battleTime - cs.ammoModeSince > 240;
    if (u.engaged || stuck
        || (cs.ammoMode === 'resupply' && dEnemy < 34)) {
      cs.ammoMode = null; // contact/stuck: fall through to plan/melee
    } else if (cs.ammoMode === 'withdraw' && enemy && dEnemy < 38
        && u.def.melee >= 0.5) {
      cs.ammoMode = null;
      orderAttack(u, enemy, true, true); u.run = true; return true;
    } else {
      // Travelling to the wagons / fallen back on the general: hold
      // the decision, do not let plan or anti-stall re-order it.
      if (cs.ammoMode === 'withdraw' && !u.hasDest && u.order !== 'idle') {
        // Arrived: stay fallen back. Not haltUnit - that clears the
        // ammo mode and the choice would re-fire (and re-journal).
        u.order = 'idle'; u.target = null;
      }
      return true;
    }
  }
  if (!enemy) return false;
  const wagon = ownWagon(u);
  const weaponAmmo = u.def.missile ? WEAPONS[u.def.missile].ammo : 40;
  const read = ammoChoice({
    ammo: u.ammo, maxAmmo: maxAmmo(u), weaponAmmo,
    artillery: !!u.def.artillery, mounted: !!u.def.mounted && !u.dismounted,
    melee: u.def.melee, plan: u.plan,
    objectiveType: G.scenario.objective.type,
    enemyDist: dEnemy,
    enemyWavering: enemy.state === 'wavering' || enemy.state === 'routing',
    engaged: u.engaged, wagonDist: wagon ? wagon.dist : null,
    morale: u.morale, onWall: u.onWall,
  });
  switch (read.choice) {
    case 'melee':
      if (u.order !== 'melee' || u.target !== enemy)
        orderAttack(u, enemy, true, true);
      u.run = true; return true;
    case 'resupply': {
      if (!wagon) return false;
      const stand = wagonStandPoint(u, wagon);
      orderMove(u, stand.x, stand.z, null, 0, true);
      u.run = dEnemy < 95;
      cs.ammoMode = 'resupply'; cs.ammoModeSince = G.battleTime;
      cs.wagonX = wagon.x; cs.wagonZ = wagon.z; cs.wagonLabel = wagon.label;
      cs.resupplyAnnounced = false;
      return true;
    }
    case 'withdraw': {
      const gen = generalOf(u.side);
      const away = Math.sign(u.z - enemy.z) || (u.side === 'a' ? 1 : -1);
      const dest = gen && !gen.generalDead
        ? { x: gen.x + (u.id % 5 - 2) * 10, z: gen.z + away * 16 }
        : { x: u.x * 0.6, z: away * 148 };
      orderMove(u, dest.x, dest.z, null, 0, true);
      u.run = dEnemy < 75;
      cs.ammoMode = 'withdraw'; cs.ammoModeSince = G.battleTime;
      return true;
    }
    default:
      return false; // fight in place / objective movement: plan owns it
  }
}

/** How far (m) u stands ahead of its own line toward the enemy:
 *  median projection of friendly line-plan foot. 0 with too few
 *  line friends to dress on. */
function aheadOfLine(u: Unit, enemy: Unit): number {
  const dx = enemy.x - u.x, dz = enemy.z - u.z;
  const dd = Math.hypot(dx, dz) || 1;
  const proj: number[] = [];
  for (const f of G.units) {
    if (f === u || f.side !== u.side || f.def.mounted || f.def.artillery
        || f.def.general || f.state === 'routing'
        || f.state === 'destroyed' || f.state === 'escaped') continue;
    if (!['advance', 'hold', 'defend'].includes(f.plan)) continue;
    proj.push(((f.x - u.x) * dx + (f.z - u.z) * dz) / dd);
  }
  if (proj.length < 3) return 0;
  proj.sort((p, q) => p - q);
  return -proj[Math.floor(proj.length / 2)];
}

/** Attacking/even line advance, shared by advance plans and by
 *  hold/defend plans of an army that must attack (lane Q): missile
 *  foot advances to shooting range and converts on a wavering enemy,
 *  mounted troops commit with the line instead of waiting on a flank
 *  point, melee foot advances dressed on its own line. */
function advanceLine(u: Unit, enemy: Unit, dEnemy: number,
                     friendsEngaged: boolean): void {
  const wavering = enemy.state === 'wavering' || enemy.state === 'routing';
  if (u.def.missile && !u.def.mounted) {
    if (missileChargeWanted(dEnemy, wavering, u.def.melee)) {
      orderAttack(u, enemy, true, true); u.run = true; return;
    }
    const want = WEAPONS[u.def.missile].range * (u.def.missile==='rifle1877' ? .52 : .64);
    if (dEnemy > want + 10) { aiAdvance(u, enemy, false); u.run = false; }
    else if (!bracedFormation(u.formation)) {
      // Explicit AI attack order, not FAW twist (faw-arc lane):
      // movement turns the formation at its bounded rate.
      if (u.order !== 'attack' || u.target !== enemy)
        orderAttack(u, enemy, false, true);
    } else haltUnit(u);
    return;
  }
  if (u.def.mounted) {
    const clockOnly = !u.committed && !friendsEngaged && !wavering
      && dEnemy >= 95;
    if ((flankAttackCommits(u.committed, friendsEngaged, wavering, dEnemy,
        G.battleTime, G.difficulty, G.aiVsAi) || dEnemy < 105)
        && !(clockOnly && (enemy.onWall || bracedFormation(enemy.formation)))) {
      u.committed = true;
      aiAdvance(u, enemy, true); u.run = true;
    } else {
      const dest = scoredPoint(u, enemy,
        enemy.x + (u.x<enemy.x?-55:55), enemy.z, 42);
      orderMove(u, dest.x, dest.z, null, 0, true);
    }
    return;
  }
  // Dress the line: no lone battalion trickling into a prepared
  // position while its army is still marching up behind it.
  if (!friendsEngaged && !u.engaged
      && lineDressHold(aheadOfLine(u, enemy), dEnemy, wavering)) {
    haltUnit(u);
    if (!bracedFormation(u.formation))
      orderMove(u, u.x, u.z, Math.atan2(enemy.x-u.x, -(enemy.z-u.z)), 0, true);
    return;
  }
  aiAdvance(u, enemy, true);
  u.run = dEnemy < 58;
}

/** Designated-defender restraint for mobile plans (advance/flank/
 *  reserve/counterattack/screen/skirmish): hold the ground, shoot
 *  what is in range, fall back from cavalry, and counterpunch only
 *  a close or wavering attacker (defenderCounterpunch). Returns
 *  true when handled. Hold/defend/wall defenders keep their authored
 *  case below (earthworks, wall walk); objective-movement plans and
 *  generals are never restrained here. */
function defenderRestraint(u: Unit, enemy: Unit, dEnemy: number,
                           friendsEngaged: boolean): boolean {
  if (u.def.general) return false;
  if (!['advance', 'flank', 'reserve', 'counterattack', 'screen',
    'skirmish'].includes(u.plan)) return false;
  const dirToEnemy = Math.sign(enemy.z - u.z) || (u.side === 'a' ? -1 : 1);
  // Screen/skirmish foot falls back from cavalry, as in its plan case.
  if ((u.plan === 'screen' || u.plan === 'skirmish') && u.def.missile) {
    const cavThreat = G.units.find(e => e.side!==u.side && e.def.mounted
      && e.state!=='routing' && knownEnemy(u, e)
      && Math.hypot(e.x-u.x,e.z-u.z) < 74);
    if (cavThreat) {
      const dest = scoredPoint(u, enemy, u.x, u.z - dirToEnemy*46, 36);
      orderMove(u, dest.x, dest.z, null, 0, true); u.run = true; return true;
    }
  }
  if (u.def.missile && !u.def.mounted) {
    // Shoot from the designated ground; never advance into range.
    if (dEnemy < WEAPONS[u.def.missile].range) assignFireTarget(u);
    else {
      haltUnit(u);
      if (!bracedFormation(u.formation))
        orderMove(u, u.x, u.z, Math.atan2(enemy.x-u.x, -(enemy.z-u.z)), 0, true);
    }
    return true;
  }
  // Melee/mounted: counterpunch target is a wavering/routing enemy
  // in reach if one exists, else the nearest enemy at contact range.
  let target = enemy, td = dEnemy, waveringTd = Infinity;
  for (const e of G.units) {
    if (e.side === u.side || e.state === 'destroyed'
        || e.state === 'escaped' || !knownEnemy(u, e)) continue;
    const exposed = !!e.def.artillery
      || (u.plan === 'flank' && !!e.def.missile && !e.onWall);
    if (e.state !== 'wavering' && e.state !== 'routing' && !exposed) continue;
    const d = Math.hypot(e.x-u.x, e.z-u.z);
    // Wavering outranks merely exposed; nearest within each class.
    const rank = (e.state === 'wavering' || e.state === 'routing') ? d : d + 1000;
    if (rank < waveringTd) { waveringTd = rank; target = e; td = d; }
  }
  if (waveringTd === Infinity || (td > 125 && dEnemy < td)) {
    target = enemy; td = dEnemy;
  }
  const wavering = target.state === 'wavering' || target.state === 'routing';
  const exposed = !!target.def.artillery
    || (u.plan === 'flank' && !!target.def.missile && !target.onWall);
  if (defenderCounterpunch(u.plan, td, wavering, friendsEngaged, exposed)) {
    u.committed = true;
    orderAttack(u, target, true, true); u.run = true;
  } else {
    u.committed = false;
    haltUnit(u);
    if (!bracedFormation(u.formation))
      orderMove(u, u.x, u.z, Math.atan2(enemy.x-u.x, -(enemy.z-u.z)), 0, true);
  }
  return true;
}

export function updateAI(u: Unit, dt: number) {
  if (G.scenario.id === 'charge-lab') return; // private 1v1 lab: scripted orders only
  if (!aiControlled(u)) { updatePlayerDefaultBehavior(u, dt); return; }
  if (u.state==='routing' || u.state==='destroyed' || u.state==='escaped') {
    hornRoutingTick(u); return;
  }
  u.aiTimer -= dt;
  if (u.aiTimer > 0) return;
  const react = G.aiVsAi || u.side===G.playerSide ? 1 : G.difficulty==='hard' ? .55 : G.difficulty==='easy' ? 1.7 : 1;
  u.aiTimer = (0.85 + G.rng()*.5) * react;
  if (!u.awake) {
    // Staged waking (objectives.ts alarmAwake): guard 25, camp
    // infantry 50, reserve cavalry 75. objectives.ts applies the
    // same waves for player-controlled defenders; this gate is the
    // AI-side fallback and must not wake anyone early.
    if (alarmAwake(u.plan, !!u.def.general, G.alarm)) u.awake = true;
    else return;
  }
  if (updateAgincourtHorn(u)) return;
  const enemy = nearestEnemy(u, 900);
  const posture = postureOf(G.scenario.id, u.side);
  const friendsEngaged = G.units.some(f => f.side===u.side && f.engaged);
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
      && !u.def.artillery && enemy && applyPressure(u, enemy, 2, posture)) return;
  if (!enemy && level === 0) return;
  // ambush: wait hidden, spring when enemy close
  if (u.plan === 'ambush' && u.hidden && !u.revealed) {
    if (enemy && (dEnemy < 92 || G.ambushSprung)) {
      u.revealed = true; G.ambushSprung = true;
      emitToast(`${u.name}: ambush sprung!`, u.side===G.playerSide ? 'good' : 'bad');
      if (u.def.missile) orderAttack(u, enemy, false, true);
      else orderAttack(u, enemy, true, true);
    }
    return;
  }
  // Ammunition: dry units melee / withdraw / resupply at their own
  // wagons (command.ts) instead of standing dry.
  if (aiAmmoTick(u, enemy, dEnemy)) return;
  // artillery handled by fire control; just choose ammo. Closing
  // cavalry owns the choice (canister discipline, combat.ts): the
  // crew saves its load instead of spending round shot and being
  // overrun during the long reload. No mounted threat: old rule.
  if (u.def.artillery) {
    const art = ARTILLERY[u.def.artillery];
    const disc = art.canisterRange ? artilleryDiscipline(u) : null;
    u.artilleryMode = disc?.threat ? disc.mode
      : art.canisterRange && dEnemy < art.canisterRange*.92 ? 'canister' : 'round';
    if (disc?.threat && disc.holdFire)
      u.destFacing = Math.atan2(disc.threat.x - u.x, -(disc.threat.z - u.z));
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
    // Combined arms: an attacking army's guns limber into effective
    // range with the line instead of sitting out of the battle; a
    // designated defender's guns stay on their ground and shoot.
    else if (enemy && artilleryAdvanceWanted(posture, dEnemy, art.range, u.ammo))
      aiAdvance(u, enemy, false);
    // FAW traverse is bounded (behavior.artilleryArc): an AI battery
    // whose target sits outside it re-lays by explicit order (turn
    // in place at the artillery rate, movement idle turn), it does
    // not twist under fire-at-will. Player guns never get this -
    // re-laying them is the player's attack/move order.
    else if (enemy && u.order === 'idle' && !u.hasDest && u.ammo > 0
        && dEnemy < art.range && dEnemy >= 26) {
      const bearing = Math.atan2(enemy.x - u.x, -(enemy.z - u.z));
      if (Math.abs(angDiff(bearing, u.facing)) > BEHAVIOR.artilleryArc)
        orderMove(u, u.x, u.z, bearing, 0, true);
    }
    return;
  }
  if (!enemy) { applyPressure(u, null, level, posture); return; }
  // square vs cavalry (1700s infantry)
  if (!u.def.mounted && u.def.formations.includes('square')) {
    let cavDist = Infinity;
    for (const e of G.units) {
      if (e.side===u.side || !e.def.mounted || e.state==='routing'
          || e.state==='destroyed' || !knownEnemy(u, e)
          || !cavalryThreatens(u, e)) continue;
      cavDist = Math.min(cavDist, Math.hypot(e.x-u.x, e.z-u.z));
    }
    // hysteresis: form at 88m, unform only past 118m (lane O)
    const wantSquare = bracedWanted(u.formation === 'square', cavDist, 88, 118);
    if (wantSquare && u.formation !== 'square') { setFormation(u,'square'); haltUnit(u); return; }
    if (!wantSquare && u.formation === 'square' && dEnemy > 60) setFormation(u,'line');
  }
  // testudo/shieldwall under missile fire while advancing (Romans / shield infantry)
  if (u.def.formations.includes('testudo')) {
    let archerDist = Infinity;
    for (const e of G.units) {
      if (e.side===u.side || !e.def.missile || e.state==='destroyed'
          || !knownEnemy(u, e)) continue;
      archerDist = Math.min(archerDist, Math.hypot(e.x-u.x, e.z-u.z));
    }
    const wantTestudo = dEnemy > 42
      && bracedWanted(u.formation === 'testudo', archerDist, 175, 205);
    setFormation(u, wantTestudo ? 'testudo' : 'line');
  }
  // Pursuit: mounted troops with no formed enemy close ride down
  // routers before they reach their edge (combat pursuit multipliers
  // do the killing). Not the general, not uncommitted reserves, and
  // not into the edge band - routers about to despawn are let go
  // rather than dragging the squadron off the field.
  if (u.def.mounted && !u.dismounted && !u.def.general
      && (u.plan === 'advance' || u.plan === 'flank'
        || u.plan === 'counterattack' || u.plan === 'assault'
        || (u.plan === 'reserve' && u.committed))) {
    let prey: Unit | null = null, preyD = 95, formedD = Infinity;
    for (const e of G.units) {
      if (e.side === u.side || e.state === 'destroyed'
          || e.state === 'escaped' || !knownEnemy(u, e)) continue;
      const d = Math.hypot(e.x - u.x, e.z - u.z);
      if (e.state === 'routing') { if (d < preyD) { prey = e; preyD = d; } }
      else formedD = Math.min(formedD, d);
    }
    if (prey && formedD > 55) {
      const preyExit = routExitFor(G.scenario.units, prey.side);
      if (routEdgeDistance(preyExit, prey.x, prey.z) > 25) {
        orderAttack(u, prey, true, true); u.run = true; return;
      }
    }
  }
  // Late-battle re-engagement (pure core above): separated armies
  // march back into contact instead of regrouping to their edges
  // until dusk. A lone cavalry melee does not count as the army
  // being in contact (seed 14). Strength-guarded; finishing a
  // decided battle is the finish block below (#15), shared, not
  // duplicated here.
  const footEngaged = G.units.some(f => f.side === u.side && f.engaged
    && !f.def.mounted && !f.def.artillery && !f.def.general);
  const foeSide0 = u.side === 'a' ? 'b' : 'a';
  const reengage = reengageWanted(G.battleTime, dEnemy, footEngaged, posture, obj.type,
    sideStrength(u.side).fighting / Math.max(1, G.initialMen[u.side]),
    sideStrength(foeSide0).fighting / Math.max(1, G.initialMen[foeSide0]));
  // Line/reserve only: screen, cavalry, guns and the general keep
  // their commander jobs (seed 16001 flipped on a screen unit and
  // the general being marched at the enemy centroid).
  if (reengage === 1 && !u.def.general && !u.def.artillery && !u.def.mounted
      && ['hold', 'defend', 'advance', 'reserve', 'counterattack'].includes(u.plan)
      && applyPressure(u, null, 1, posture)) return;
  // Finishing a decided battle (pure finish core above): press home
  // instead of holding volley standoff until dusk. Before the
  // commander, whose standoff is right while the battle is in doubt.
  // Squares keep holding against cavalry; guns and the general stay.
  if (!u.def.general && !u.def.artillery && u.formation !== 'square') {
    const foeSide = u.side === 'a' ? 'b' : 'a';
    const lvl = finishLevel(G.battleTime,
      sideStrength(u.side).fighting / Math.max(1, G.initialMen[u.side]),
      sideStrength(foeSide).fighting / Math.max(1, G.initialMen[foeSide]),
      posture, obj.type);
    // Close to point-blank volley range, not another standoff exchange
    // and not a bayonet charge into a steady line (foot carry no shock
    // here; charging seed 3 bled the winner faster than the loser).
    // Missile troops march to 35 m and let fire-at-will work; troops
    // without missiles (or dry) charge.
    // Line and reserve only: screen and cavalry keep their commander
    // jobs (flank charges finish battles too). Aim at the nearest
    // formed enemy, not a screen straggler across the field.
    if (lvl >= 2 && !u.wallPath.length
        && ['hold', 'defend', 'advance', 'reserve', 'counterattack'].includes(u.plan)) {
      const formed = G.units.filter(e => e.side !== u.side && knownEnemy(u, e)
        && (e.state === 'steady' || e.state === 'wavering') && !e.def.general
        && e.plan !== 'screen' && e.plan !== 'skirmish')
        .sort((p, q) => Math.hypot(p.x - u.x, p.z - u.z)
          - Math.hypot(q.x - u.x, q.z - u.z))[0] ?? enemy;
      const dFormed = Math.hypot(formed.x - u.x, formed.z - u.z);
      u.committed = true;
      if (!u.def.missile || u.ammo <= 0 || u.def.mounted) {
        orderAttack(u, formed, true, true);
      } else if (dFormed > 42) {
        const dx = (formed.x - u.x) / (dFormed || 1), dz = (formed.z - u.z) / (dFormed || 1);
        const tx = formed.x - dx * 35, tz = formed.z - dz * 35;
        if (!u.hasDest || Math.hypot(u.destX - tx, u.destZ - tz) > 8)
          orderMove(u, tx, tz, Math.atan2(dx, -dz), 0, true);
      } else {
        orderAttack(u, formed, false, true);
      }
      u.run = true;
      return;
    }
  }
  // Army commander (commander.ts): group job first, authored plan second.
  if (commanderTick(u, knownEnemy)) return;
  // anti-stall pressure overrides the plan while the battlefield is silent
  if (level >= 1 && applyPressure(u, enemy, level, posture)) return;
  // Targoviste pickets (pure core picketAction): awake north of the
  // guard line, they shoot the closing raiders, fall back to the
  // guard line, then hunt with the camp. Without this the screen
  // plan fled south through the camp at first cavalry sighting.
  if (G.scenario.id === 'targoviste' && u.side === 'b'
      && u.plan === 'screen') {
    switch (picketAction(dEnemy, G.alarm)) {
      case 'hunt':
        orderAttack(u, enemy, true, true); u.run = true; return;
      case 'fallback':
        orderMove(u, clamp(u.x, 0, 40),
          Math.min(-60, Math.max(u.z + 28, -66)), Math.PI, 0, true);
        u.run = true; return;
      case 'shoot':
        orderAttack(u, enemy, false, true); u.run = false; return;
      default:
        haltUnit(u); return;
    }
  }
  // Targoviste staged hunting (objectives.ts alarmHuntRadius): as
  // alarm climbs, awake camp units leave their posts to hunt the
  // nearest raider - infantry near its tents at 50, wider at 75,
  // reserve cavalry across the camp once awake, guard only at full
  // alarm. The general never hunts.
  if (G.scenario.id === 'targoviste' && u.side === 'b'
      && u.plan !== 'screen' && u.plan !== 'skirmish') {
    const huntR = alarmHuntRadius(u.plan, !!u.def.general, G.alarm);
    if (huntR > 0 && dEnemy <= huntR) {
      if (u.def.missile && !u.def.mounted) {
        if (dEnemy <= WEAPONS[u.def.missile].range) assignFireTarget(u);
        else { orderAttack(u, enemy, false, true); u.run = false; }
      } else {
        orderAttack(u, enemy, true, true);
        u.run = !!u.def.mounted || G.alarm >= 75;
      }
      return;
    }
  }
  // Designated defender: mobile plans hold/shoot/counterpunch local
  // (after Targoviste alarm hunting, which is that camp's script).
  if (posture === 'defender'
      && defenderRestraint(u, enemy, dEnemy, friendsEngaged)) return;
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
      if (u.def.missile) assignFireTarget(u); // switch/hold rules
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
      // Earthwork garrison: man the nearest unoccupied parapet segment
      // of a work this unit is inside/behind; shift along the step
      // toward a threatened sector; fire/melee from the step.
      if (!u.def.mounted && !u.def.artillery && !u.def.general && G.earthSegments.length) {
        const mySeg = G.earthSegments.find(s2 => s2.id === u.wallSeg);
        if (u.onWall && mySeg) {
          if (u.def.missile && dEnemy < WEAPONS[u.def.missile].range) {
            u.target = enemy; u.order = 'attack';
          } else if (dEnemy < 30) orderAttack(u, enemy, true, true);
          return;
        }
        if (posture === 'defender' && !u.onWall && !u.wallPath.length && dEnemy > 34) {
          let best = null, bd = 1e9;
          for (const seg of G.earthSegments) {
            if (seg.side === 'rear') continue;
            const f = G.scenario.features[seg.featureIdx];
            if (G.features[seg.featureIdx]?.destroyed) continue;
            // only works this defender is inside or directly behind
            const behind = (u.x - seg.crestX) * seg.outwardX
                         + (u.z - seg.crestZ) * seg.outwardZ;
            if (behind > 4) continue;
            if (Math.abs(u.x - f.x) > f.w / 2 + 26 || Math.abs(u.z - f.z) > f.d / 2 + 26) continue;
            if (earthOccupant(seg.id, u)) continue;
            const d = Math.hypot(seg.cx - u.x, seg.cz - u.z);
            if (d < bd) { bd = d; best = seg; }
          }
          if (best && bd < 70 && orderToEarthwork(u, best, true)) return;
        }
      }
      // defender reserve mans the wall segment nearest a climber (graph AI)
      const climber2 = G.units.find(e => e.side !== u.side && e.ladderT > 0 && e.state !== 'destroyed');
      if (posture === 'defender' && climber2 && !u.onWall && !u.def.mounted && !u.def.artillery && G.wallSegments.length) {
        const seg2 = segmentAt(G.wallSegments, climber2.ladderX, climber2.ladderZ, 40);
        if (seg2 && !wallOccupant(seg2.id, u)) { orderToWall(u, seg2, true); return; }
      }
      // Designated defender holds and shoots; attacking/even hold
      // plans advance with the line (lane Q). Gun guard: formed foot
      // beside a friendly battery interposes sooner vs horse.
      const guardingGuns = !u.def.mounted && !u.def.artillery
        && enemy.def.mounted && G.units.some(f =>
          f.side === u.side && f.def.artillery
          && f.state !== 'routing' && f.state !== 'destroyed'
          && Math.hypot(f.x - u.x, f.z - u.z) < 60
          && Math.hypot(f.x - enemy.x, f.z - enemy.z) < 105);
      if (posture === 'defender') {
        if (dEnemy < (guardingGuns ? 64 : 46) && !u.def.missile) orderAttack(u, enemy, true, true);
        else if (u.def.missile && dEnemy < WEAPONS[u.def.missile].range) assignFireTarget(u);
      } else if (!u.def.general) advanceLine(u, enemy, dEnemy, friendsEngaged);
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
      // Fight through pickets / guard line / tent guard (pure core
      // raidBlocker) instead of riding past them to the tent.
      if (raidBlocker(dEnemy, leaving, enemy.z, obj.z ?? -55)) {
        orderAttack(u, enemy, true, true); u.run = true; return;
      }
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
        if (missileChargeWanted(dEnemy,
            enemy.state === 'wavering' || enemy.state === 'routing',
            u.def.melee)) {
          orderAttack(u, enemy, true, true); u.run = true; return;
        }
        const want = WEAPONS[u.def.missile].range * .72;
        if (dEnemy > want + 14) aiAdvance(u, enemy, false);
        else if (dEnemy < want*.55) {
          const dest = scoredPoint(u, enemy, u.x, u.z - dirToEnemy*30, 30);
          orderMove(u, dest.x, dest.z, null, 0, true);
        }
        // Skirmishers seek the wood edge / hedge / crest (s3.7).
        else if (maybeTerrainShift(u, enemy,
          { radius: 36, threshold: 14, cooldown: 45 })) return;
        else if (!bracedFormation(u.formation)) {
          // Explicit AI attack order, not FAW: movement turns the
          // formation at its bounded rate. The old halt+facing snap
          // twisted the whole unit onto its FAW target instantly.
          if (u.order !== 'attack' || u.target !== enemy)
            orderAttack(u, enemy, false, true);
        } else haltUnit(u);
      } else if (dEnemy < 60) orderAttack(u, enemy, true, true);
      return;
    }
    case 'flank': {
      if (!u.def.mounted) { orderAttack(u, enemy, !u.def.missile, true); return; }
      // pick exposed target: artillery, light troops, routers, flank of line
      let target: Unit | null = null;
      const cands: { id: number; score: number; unit: Unit }[] = [];
      for (const e of G.units) {
        if (e.side===u.side || e.state==='destroyed' || e.state==='escaped' || !knownEnemy(u, e)) continue;
        if (e.onWall) continue; // lane 3k: cavalry cannot charge the parapet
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
        // Exposed guns are the prize; guns covered by formed support
        // infantry are a trap - the support fight decides them.
        if (e.def.artillery) score += 130 - 165 * artillerySupport(e);
        if (e.state==='routing') score += 110;
        if (e.state==='wavering') score += 90;
        if (e.engaged) score += 45; // pinned by the line: flank is open
        if (e.formation==='loose') score += 60;
        if (e.formation==='square') score -= 220;
        const ang = Math.abs(angDiff(Math.atan2(u.x-e.x, -(u.z-e.z)), e.facing));
        if (ang > 1.25) score += 80;
        cands.push({ id: e.id, score, unit: e });
      }
      // stickiness: no target flip-flop between near-equal scores
      const pickId = stickyTargetId(cands,
        u.target && u.target.side !== u.side ? u.target.id : null);
      target = cands.find(c => c.id === pickId)?.unit ?? null;
      if (!target) return;
      const td = Math.hypot(target.x-u.x, target.z-u.z);
      const targetWavering = target.state === 'wavering'
        || target.state === 'routing';
      // The clock alone never charges cavalry into a wall or a braced
      // formation: it stays a flank threat until the line pins it or
      // it wavers. Contact/wavering commits are unaffected.
      const clockOnly = !u.committed && !friendsEngaged && !targetWavering
        && td >= 95;
      const bracedTarget = target.onWall || bracedFormation(target.formation);
      if (flankAttackCommits(u.committed, friendsEngaged, targetWavering,
          td, G.battleTime, G.difficulty, G.aiVsAi)
          && !(clockOnly && bracedTarget)) {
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
      const reserveEngaged = engagedMenShare(
        G.units.map(f => ({ side: f.side, engaged: f.engaged,
          state: f.state, men: aliveMen(f) })), u.side)
        >= RESERVE_ENGAGED_SHARE;
      const myStrength = sideStrength(u.side), foeStrength = sideStrength(u.side==='a'?'b':'a');
      const strengthRatio = myStrength.fighting
        / Math.max(1, foeStrength.fighting);
      if (u.def.general) {
        // Rally first: ride to routing troops who can still rally
        // (unshattered, not yet in the no-rally band at their edge -
        // command.ts routRallyGate; shattered/edge routers are gone
        // and chasing them takes the general off the field), then
        // steady the wavering; stay behind the line either way.
        const exit = routExitFor(G.scenario.units, u.side);
        const routing = G.units.filter(f => f.side===u.side
            && f.state==='routing' && routRallyGate({
              shattered: f.shattered, generalNear: true, isGeneral: false,
              edgeDistanceM: routEdgeDistance(exit, f.x, f.z),
            }).allowed)
          .sort((p,q) => p.morale-q.morale)[0];
        const wavering = G.units.filter(f => f.side===u.side && f.state==='wavering')
          .sort((p,q) => p.morale-q.morale)[0];
        const rallyTo = routing || wavering;
        if (rallyTo) {
          // Meet them on their line of flight, toward the own edge.
          const gx = exit.axis === 'x' ? rallyTo.x + exit.dir * 18 : rallyTo.x;
          const gz = exit.axis === 'z' ? rallyTo.z + exit.dir * 18
            : rallyTo.z - dirToEnemy * 22;
          orderMove(u, gx, gz, null, 0, true);
        }
        else if (dEnemy < 55) {
          const dest = scoredPoint(u, enemy, u.x, u.z - dirToEnemy*40, 36);
          orderMove(u, dest.x, dest.z, null, 0, true);
        }
        return;
      }
      if (reserveCommits(u.committed, reserveEngaged, strengthRatio, dEnemy)
          || reserveAttackCommits(u.committed, reserveEngaged, G.battleTime,
            G.difficulty, G.aiVsAi, dEnemy)) {
        u.committed = true; aiAdvance(u, enemy, !u.def.missile);
        u.run = !!u.def.mounted; return;
      }
      // Reserves wait in dead ground (s3.7): shift behind the crest /
      // into concealment while uncommitted, on a long cooldown.
      maybeTerrainShift(u, enemy, { radius: 48, threshold: 12, cooldown: 35 });
      return;
    }
    case 'counterattack': {
      if (counterattackCommits(u.committed, dEnemy,
            engagedMenShare(
              G.units.map(f => ({ side: f.side, engaged: f.engaged,
                state: f.state, men: aliveMen(f) })), u.side)
              >= COUNTERATTACK_ENGAGED_SHARE)
          || G.battleTime >= commitTimeS(G.difficulty, G.aiVsAi)) {
        u.committed = true; aiAdvance(u, enemy, true); u.run = true;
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
      advanceLine(u, enemy, dEnemy, friendsEngaged);
    }
  }
}
