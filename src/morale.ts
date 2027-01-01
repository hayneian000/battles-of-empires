// morale.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import {
  disorderPenaltyAt, lossShockAt, moraleTarget, noteLossShock, rallyRead,
  recentKillsStep, routReasons, winningMeleeRead,
} from './ballistics';
import {
  clearAmmoMode, generalRadius, rallyReady, routEdgeDistance,
  routExitFor, routRallyGate,
} from './command';
import { nearestEnemy } from './combat';
import { G, clamp, traitMods, type Unit } from './core';
import { threatContactRead } from './threat-contact';
import { emitSound, emitToast } from './contracts/events';
import { type Side } from './data/types';
import { slopeAlong, terrainField } from './terrain';
import {
  isCrossingSurface, sampleAt, terrainMorale,
  type TerrainMoraleRead,
} from './terrain-combat';
import { aliveMen } from './units';
import { battleFacing } from './movement';

/** Named terrain morale for a unit right now (spec s3.1/s3.3):
 *  good ground / attacking uphill / caught at the crossing. HUD
 *  reads the same function the morale target consumes. */
export function terrainMoraleFor(u: Unit): TerrainMoraleRead {
  const field = terrainField();
  const ground = sampleAt(field, u.x, u.z);
  const enemy = nearestEnemy(u, 120);
  const gradeToEnemy = enemy
    ? slopeAlong(u.x, u.z, Math.atan2(enemy.x - u.x, -(enemy.z - u.z)))
    : 0;
  const works = G.features.some(f => !f.destroyed
    && (f.def.kind === 'trench' || f.def.kind === 'redoubt' || f.def.kind === 'earthwork' || f.def.kind === 'gabion')
    && Math.abs(u.x - f.def.x) < f.def.w/2 + 7
    && Math.abs(u.z - f.def.z) < f.def.d/2 + 7);
  return terrainMorale({
    canopy: ground.canopy, conceal: field.concealAt(u.x, u.z),
    slopeFront: slopeAlong(u.x, u.z, u.facing),
    gradeToEnemy, engaged: u.engaged,
    crossing: isCrossingSurface(ground.surface),
    underFire: u.recentCas > 0.2, works,
  });
}


// Last named rout/rally explanation per unit (lane O): toast, HUD
// panel/card and observer journal all read the same stored reason,
// computed once at the transition from the factors moraleTarget
// consumed. WeakMap: no core.ts contract change, dies with the unit.
const lastRoutReason = new WeakMap<Unit, string>();
const lastRallyReason = new WeakMap<Unit, string>();
export function routReasonFor(u: Unit): string {
  return lastRoutReason.get(u) ?? '';
}
export function rallyReasonFor(u: Unit): string {
  return lastRallyReason.get(u) ?? '';
}

// ============================================================ simulation
export function sideStrength(side: Side): { fighting: number; total: number; routing: number } {
  let fighting = 0, total = 0, routing = 0;
  for (const u of G.units) {
    if (u.side !== side) continue;
    const n = aliveMen(u); total += n;
    if (u.state === 'routing') routing += n;
    else if (u.state !== 'destroyed' && u.state !== 'escaped') fighting += n;
  }
  return { fighting, total, routing };
}

export function generalOf(side: Side): Unit | null {
  return G.units.find(u => u.side === side && u.def.general) || null;
}

// Recent kills per unit (T2), sampled from the cumulative kills
// counter and decayed on the recentCas clock - no core.ts contract
// change, same WeakMap pattern as the rout reasons above. Feeds the
// exchange-based winningMelee gate in ballistics.
const recentKillsTrack = new WeakMap<Unit, { kills: number; recent: number }>();
// Loss shock (issue #18): sample the cumulative casualties counter
// each tick and feed the delta to the long-memory accumulator in
// ballistics. recentCas keeps its own 1.1/s drain untouched - the
// AI, disorder and under-fire checks read it as before.
const lossShockTrack = new WeakMap<Unit, { casualties: number }>();
/** Enter rout: formation and weapons posture are dropped on the
 *  spot, not carried to the back of the field. Orders/target/ammo
 *  mode/ladder/wall manning are void, the reload drill is abandoned
 *  (no aim/reload pose while broken - render poseFor already puts
 *  'rout' first, this keeps the legacy path honest too), and the
 *  braced-formation bonus clock is cleared (combat.effectiveFormation
 *  reads routing as loose; movement gives routers full disorder and
 *  no formation speed penalty). The formation LABEL is kept so a
 *  rallied unit can be re-dressed by order/AI instead of silently
 *  becoming a different unit. Shattered is sticky: once true, never
 *  cleared here. */
export function beginRout(u: Unit, shattered = false) {
  u.state = 'routing'; G.routedEver = true; u.routSince = G.battleTime;
  if (shattered) u.shattered = true;
  u.hasDest = false; u.order = 'idle'; u.target = null;
  u.destFacing = null; u.engaged = false; u.run = true;
  u.ladderT = 0; u.climbed = 0;
  u.onWall = false; u.wallSeg = null; u.wallPath = []; u.worksH = 0;
  u.formationReadyAt = G.battleTime;
  u.reloadTotal = undefined;
  clearAmmoMode(u);
}

export function updateMorale(u: Unit, dt: number) {
  u.moraleTimer -= dt;
  u.recentCas = Math.max(0, u.recentCas - dt * 1.1);
  let track = recentKillsTrack.get(u);
  if (!track) { track = { kills: u.kills, recent: 0 }; recentKillsTrack.set(u, track); }
  track.recent = recentKillsStep(track.recent, u.kills - track.kills, dt);
  track.kills = u.kills;
  const recentKills = track.recent;
  let lossTrack = lossShockTrack.get(u);
  if (!lossTrack) { lossTrack = { casualties: u.casualties }; lossShockTrack.set(u, lossTrack); }
  noteLossShock(u, u.casualties - lossTrack.casualties, dt);
  lossTrack.casualties = u.casualties;
  if (u.moraleTimer > 0) return;
  u.moraleTimer = .5;
  const alive = aliveMen(u);
  if (!alive) return;
  // Tiered flank/rear threat (lane 2d, threat-contact.ts; supersedes
  // tuning-longer's 48m proximity radius, same cascade-damping intent): full
  // penalty only on actual contact or a charge at that face, small
  // for a close unengaged enemy, none for an idle enemy further
  // off (40m behind a fresh unit costs nothing). Routing enemies
  // threaten nobody; cavNear keeps its full 72m radius. Contact =
  // both engaged and linked by target, or point-blank both-engaged
  // (surrounded); charge = attacking this unit at charge speed
  // (mounted gallop 3.1, foot charge 2.2 - combat/movement gates).
  const threat = threatContactRead({ x: u.x, z: u.z, facing: battleFacing(u) },
    G.units.filter(e => e.side !== u.side)
      .map(e => ({ x: e.x, z: e.z, state: e.state,
        mounted: !!e.def.mounted, hidden: e.hidden, revealed: e.revealed,
        contact: u.engaged && e.engaged
          && (e.target === u || u.target === e
            || Math.hypot(e.x - u.x, e.z - u.z) <= 16),
        chargingAtSelf: e.target === u
          && (e.order === 'attack' || e.order === 'melee')
          && e.speedNow > (e.def.mounted ? 3.1 : 2.2) })));
  const cavNear = threat.cavNear;
  let nearbyRouting = 0;
  for (const f of G.units) if (f.side === u.side && f !== u && f.state === 'routing' &&
      Math.hypot(f.x-u.x, f.z-u.z) < 54) nearbyRouting++;
  const gen = generalOf(u.side);
  // One radius everywhere (command.ts): morale bonus, rally, HUD
  // tooltip and the rendered ring. A routing general steadies
  // nobody beyond his escort and grants no rally bonus.
  const genRadius = generalRadius(traitMods(u.side).auraRadius || 1,
    gen?.state === 'routing');
  const genDist = gen ? Math.hypot(gen.x - u.x, gen.z - u.z) : Infinity;
  const genNear = !!gen && gen !== u && !gen.generalDead
    && gen.state !== 'routing' && genDist < genRadius;
  const target = moraleTarget({
    base: u.def.morale, lossFraction: 1 - alive/u.initial, recentCasualties: u.recentCas, men: alive,
    lossShock: lossShockAt(u),
    flankThreat: threat.flankHit, rearThreat: threat.rearHit,
    flankPenalty: threat.flankPenalty, rearPenalty: threat.rearPenalty,
    disorderPenalty: disorderPenaltyAt(u, G.battleTime),
    nearbyRouting,
    generalNear: genNear,
    generalDead: !!gen?.generalDead, fatigue: u.fatigue,
    winningMelee: winningMeleeRead({ engaged: u.engaged,
      recentKills, recentCasualties: u.recentCas }),
    inSquareVsCav: u.formation === 'square' && cavNear,
    terrainMorale: terrainMoraleFor(u).delta,
  });
  const lossFraction = 1 - alive/u.initial;
  // Tuning-longer: morale falls at 3.4/s toward target, not 5.2/s -
  // a shocked unit wavers long enough for reserves/general to matter
  // before it breaks; recovery stays slower than collapse.
  // Shaken regiment under a formed charge does not regain morale
  // (#17): it could climb 25 -> 57 while bayonets closed, so the
  // charge met a steady regiment. Cap recovery while an enemy is
  // charging this unit inside 70 m; losses/shock still pull down.
  const chargedAt = u.morale < 38 && G.units.some(e =>
    e.side !== u.side && e.state !== 'routing' && e.state !== 'destroyed'
    && e.target === u && (e.order === 'attack' || e.order === 'melee')
    && e.speedNow > (e.def.mounted ? 3.1 : 2.2)
    && Math.hypot(e.x - u.x, e.z - u.z) < 70);
  const cappedTarget = chargedAt ? Math.min(target, u.morale) : target;
  const rate = cappedTarget < u.morale ? 1.7 : 1.0;
  u.morale += clamp(cappedTarget - u.morale, -rate, rate);
  if (u.state !== 'routing' && u.state !== 'destroyed' && u.state !== 'escaped') {
    if (G.battleTime >= u.feignUntil && u.morale < 17 + (traitMods(u.side).routThreshold || 0) && alive > 3) {
      beginRout(u, u.morale < 6 || alive < u.initial*.32);
      const reasons = routReasons({
        lossFraction, recentCasualties: u.recentCas, men: alive,
        lossShock: lossShockAt(u),
        flankThreat: threat.flankHit, rearThreat: threat.rearHit,
        flankPenalty: threat.flankPenalty, rearPenalty: threat.rearPenalty,
        flankHit: threat.flankHit, rearHit: threat.rearHit,
        flankCharge: threat.flankCharge, rearCharge: threat.rearCharge,
        nearbyRouting,
        generalDead: !!gen?.generalDead, fatigue: u.fatigue,
        terrainMorale: terrainMoraleFor(u).delta,
        disorderPenalty: disorderPenaltyAt(u, G.battleTime),
      });
      lastRoutReason.set(u, reasons.join(', '));
      const mine = u.side === G.playerSide && !G.aiVsAi;
      emitToast(`${u.name}: routing${reasons.length ? ' - ' + reasons.join(', ') : ''}!`,
        mine ? 'bad' : 'good');
      emitSound({ kind: 'bugle', good: !mine });
    } else u.state = u.morale < 38 ? 'wavering' : 'steady';
  } else if (u.state === 'routing') {
    // Rally only before shatter/edge and only with the general at
    // hand (command.ts routRallyGate): shattered never rallies, a
    // router in the no-rally band at its own edge is leaving, and a
    // router nobody rallies flees off and despawns instead of
    // stopping at the back of the field and aiming. The general
    // himself may rally his own escort. Timers/morale are the
    // near-general values (24s / 34; command.ts rallyReady).
    const exit = routExitFor(G.scenario.units, u.side);
    const gate = routRallyGate({
      shattered: u.shattered, generalNear: genNear,
      isGeneral: !!u.def.general && !u.generalDead,
      edgeDistanceM: routEdgeDistance(exit, u.x, u.z),
    });
    const rally = gate.allowed && rallyReady({
      routSeconds: G.battleTime - u.routSince, morale: u.morale,
      generalNear: true, enemyNear: !!nearestEnemy(u, 78),
      shattered: u.shattered, alive,
    }).ready;
    if (rally) {
      u.state = 'wavering'; u.hasDest = false; u.order = 'idle';
      u.target = null; u.run = false;
      const why = rallyRead({ shattered: false,
        routForS: G.battleTime - u.routSince, morale: u.morale,
        enemyNear: !!nearestEnemy(u, 78), generalNear: true }).text;
      lastRallyReason.set(u, why);
      emitToast(u.def.general
        ? `${u.name}: rallying his escort!`
        : `${u.name}: rallying under the general's eye!`,
        u.side === G.playerSide && !G.aiVsAi ? 'good' : '');
    }
  }
}
