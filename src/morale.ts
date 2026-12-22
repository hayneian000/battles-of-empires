// morale.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import { moraleTarget } from './ballistics';
import { nearestEnemy } from './combat';
import { G, angDiff, clamp, traitMods, type Unit } from './core';
import { emitSound, emitToast } from './contracts/events';
import { type Side } from './data/types';
import { aliveMen } from './units';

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
  const target = moraleTarget({
    base: u.def.morale, lossFraction: 1 - alive/u.initial, recentCasualties: u.recentCas, men: alive,
    flankThreat: flank, rearThreat: rear, nearbyRouting,
    generalNear: !!gen && !gen.generalDead && Math.hypot(gen.x-u.x, gen.z-u.z) < 78 * (traitMods(u.side).auraRadius || 1),
    generalDead: !!gen?.generalDead, fatigue: u.fatigue,
    winningMelee: u.engaged && u.morale > 55, inSquareVsCav: u.formation==='square' && cavNear,
  });
  const rate = target < u.morale ? 2.6 : 1.15;
  u.morale += clamp(target - u.morale, -rate, rate);
  if (u.state !== 'routing' && u.state !== 'destroyed' && u.state !== 'escaped') {
    if (G.battleTime >= u.feignUntil && u.morale < 17 + (traitMods(u.side).routThreshold || 0) && alive > 3) {
      u.state = 'routing'; G.routedEver = true; u.routSince = G.battleTime;
      if (u.morale < 6 || alive < u.initial*.32) u.shattered = true;
      u.hasDest = false; u.order = 'idle'; u.target = null;
      const mine = u.side === G.playerSide && !G.aiVsAi;
      emitToast(`${u.name} is routing!`, mine ? 'bad' : 'good');
      emitSound({ kind: 'bugle', good: !mine });
    } else u.state = u.morale < 38 ? 'wavering' : 'steady';
  } else if (u.state === 'routing') {
    const enemyNear = nearestEnemy(u, 78);
    const genNear = gen && !gen.generalDead && Math.hypot(gen.x-u.x, gen.z-u.z) < 70;
    if (!u.shattered && G.battleTime-u.routSince > 42 && u.morale > 42 && (!enemyNear || genNear) && alive > 5) {
      u.state = 'wavering'; u.hasDest = false;
      emitToast(`${u.name} rallies!`, u.side === G.playerSide ? 'good' : '');
    }
  }
}
