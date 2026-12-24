// morale.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import { moraleTarget, rallyRead, routReasons } from './ballistics';
import { generalRadius, rallyReady } from './command';
import { nearestEnemy } from './combat';
import { G, angDiff, clamp, traitMods, type Unit } from './core';
import { emitSound, emitToast } from './contracts/events';
import { type Side } from './data/types';
import { slopeAlong, terrainField } from './terrain';
import {
  isCrossingSurface, sampleAt, terrainMorale,
  type TerrainMoraleRead,
} from './terrain-combat';
import { aliveMen } from './units';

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

export function updateMorale(u: Unit, dt: number) {
  u.moraleTimer -= dt;
  u.recentCas = Math.max(0, u.recentCas - dt * 1.1);
  if (u.moraleTimer > 0) return;
  u.moraleTimer = .5;
  const alive = aliveMen(u);
  if (!alive) return;
  let flank = false, rear = false, cavNear = false;
  for (const e of G.units) {
    if (e.side === u.side || e.state === 'destroyed' || e.state === 'escaped' || (e.hidden && !e.revealed)) continue;
    const d = Math.hypot(e.x-u.x, e.z-u.z);
    if (d < 62) {
      const ang = Math.abs(angDiff(Math.atan2(e.x-u.x, -(e.z-u.z)), u.facing));
      if (ang > 2.35) rear = true; else if (ang > 1.25) flank = true;
      if (e.def.mounted && d < 72) cavNear = true;
    }
  }
  let nearbyRouting = 0;
  for (const f of G.units) if (f.side === u.side && f !== u && f.state === 'routing' &&
      Math.hypot(f.x-u.x, f.z-u.z) < 66) nearbyRouting++;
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
    flankThreat: flank, rearThreat: rear, nearbyRouting,
    generalNear: genNear,
    generalDead: !!gen?.generalDead, fatigue: u.fatigue,
    winningMelee: u.engaged && u.morale > 55, inSquareVsCav: u.formation==='square' && cavNear,
    terrainMorale: terrainMoraleFor(u).delta,
  });
  const lossFraction = 1 - alive/u.initial;
  const rate = target < u.morale ? 2.6 : 1.15;
  u.morale += clamp(target - u.morale, -rate, rate);
  if (u.state !== 'routing' && u.state !== 'destroyed' && u.state !== 'escaped') {
    if (G.battleTime >= u.feignUntil && u.morale < 17 + (traitMods(u.side).routThreshold || 0) && alive > 3) {
      u.state = 'routing'; G.routedEver = true; u.routSince = G.battleTime;
      if (u.morale < 6 || alive < u.initial*.32) u.shattered = true;
      u.hasDest = false; u.order = 'idle'; u.target = null;
      const reasons = routReasons({
        lossFraction, recentCasualties: u.recentCas, men: alive,
        flankThreat: flank, rearThreat: rear, nearbyRouting,
        generalDead: !!gen?.generalDead, fatigue: u.fatigue,
        terrainMorale: terrainMoraleFor(u).delta,
      });
      lastRoutReason.set(u, reasons.join(', '));
      const mine = u.side === G.playerSide && !G.aiVsAi;
      emitToast(`${u.name} is routing${reasons.length ? ' - ' + reasons.join(', ') : ''}!`,
        mine ? 'bad' : 'good');
      emitSound({ kind: 'bugle', good: !mine });
    } else u.state = u.morale < 38 ? 'wavering' : 'steady';
  } else if (u.state === 'routing') {
    // Rally under the general's eye is sooner and surer (24s / morale
    // 34 inside his radius vs 42s / 42 alone; command.ts rallyReady).
    const rally = rallyReady({
      routSeconds: G.battleTime - u.routSince, morale: u.morale,
      generalNear: genNear, enemyNear: !!nearestEnemy(u, 78),
      shattered: u.shattered, alive,
    });
    if (rally.ready) {
      u.state = 'wavering'; u.hasDest = false;
      const why = rallyRead({ shattered: false,
        routForS: G.battleTime - u.routSince, morale: u.morale,
        enemyNear: !!nearestEnemy(u, 78), generalNear: genNear }).text;
      lastRallyReason.set(u, why);
      emitToast(genNear ? `${u.name} rallies under the general's eye!`
                        : `${u.name} ${why}!`,
        u.side === G.playerSide && !G.aiVsAi ? 'good' : '');
    }
  }
}
