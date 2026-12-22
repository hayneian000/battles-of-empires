// ai.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import { nearestEnemy, setFormation } from './combat';
import { G, angDiff, clamp, type Unit } from './core';
import { ARTILLERY, WEAPONS, bracedFormation } from './data/weapons/index';
import { emitToast } from './contracts/events';
import { generalOf, sideStrength } from './morale';
import { haltUnit, orderAttack, orderMove } from './orders';
import { leaveWallTo, orderToWall, wallOccupant } from './siege';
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

// Stall tracker: module state, reset by resetAIState() from startBattle
// (battle.ts) so no quiet-clock leaks between battles in one page.
let lastCasualtyAt = 0;
let lastCasualtyTotal = 0;
let lastStallCheckAt = -1;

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
    orderAttack(u, enemy, melee, true);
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
  if (!enemy && level === 0) return;
  const dEnemy = enemy ? Math.hypot(enemy.x-u.x, enemy.z-u.z) : Infinity;
  const obj = G.scenario.objective;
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
    if (u.plan==='assault' && obj.x!==undefined && dEnemy > art.range*.8) orderMove(u, u.x, u.z - 40*(u.side==='a'?1:-1), null, 0, true);
    // anti-stall: guns out of range of a silent battlefield limber forward
    else if (level >= 1 && enemy && u.ammo > 0 && dEnemy > art.range*.8 &&
             pressureAction(u.plan, level, false) !== 'none')
      orderAttack(u, enemy, false, true);
    return;
  }
  if (!enemy) { applyPressure(u, null, level); return; }
  // square vs cavalry (1700s infantry)
  if (!u.def.mounted && u.def.formations.includes('square')) {
    const cav = G.units.find(e => e.side!==u.side && e.def.mounted && e.state!=='routing' &&
      e.state!=='destroyed' && Math.hypot(e.x-u.x,e.z-u.z) < 88);
    if (cav && u.formation !== 'square') { setFormation(u,'square'); haltUnit(u); return; }
    if (!cav && u.formation === 'square' && dEnemy > 60) setFormation(u,'line');
  }
  // testudo/shieldwall under missile fire while advancing (Romans / shield infantry)
  if (u.def.formations.includes('testudo')) {
    const archers = G.units.some(e => e.side!==u.side && e.def.missile && e.state!=='destroyed' &&
      Math.hypot(e.x-u.x,e.z-u.z) < 175);
    setFormation(u, archers && dEnemy > 42 ? 'testudo' : 'line');
  }
  // anti-stall pressure overrides the plan while the battlefield is silent
  if (level >= 1 && applyPressure(u, enemy, level)) return;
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
      orderMove(u, obj.x ?? 0, obj.z ?? -162, (obj.z ?? -162) < u.z ? 0 : Math.PI, 0, true); u.run = true;
      return;
    }
    case 'raid': {
      const sultan = generalOf(u.side==='a'?'b':'a');
      if (G.alarm > 72 || G.sultanTentStruck) { orderMove(u, u.x*.6, 168, Math.PI, 0, true); u.run = true; return; }
      if (sultan && Math.hypot(sultan.x-u.x,sultan.z-u.z) < 58) { orderAttack(u, sultan, true, true); u.run = true; return; }
      orderMove(u, 24 + (u.id%3-1)*22, -88, 0, 0, true); u.run = G.alarm > 30;
      return;
    }
    case 'decoy': {
      if (G.battleTime < G.decoyActiveUntil + 40 && dEnemy > 95) { orderMove(u, 0, 6, Math.PI, 0, true); }
      else { orderMove(u, 0, -96, 0, 0, true); u.run = dEnemy < 80; }
      return;
    }
    case 'screen': case 'skirmish': {
      const cavThreat = G.units.find(e => e.side!==u.side && e.def.mounted && e.state!=='routing' &&
        Math.hypot(e.x-u.x,e.z-u.z) < 74);
      if (cavThreat) { orderMove(u, u.x, u.z - dirToEnemy*46, null, 0, true); u.run = true; return; }
      if (u.def.missile) {
        const want = WEAPONS[u.def.missile].range * .72;
        if (dEnemy > want + 14) orderAttack(u, enemy, false, true);
        else if (dEnemy < want*.55) orderMove(u, u.x, u.z - dirToEnemy*30, null, 0, true);
        else { haltUnit(u); if (!bracedFormation(u.formation)) u.facing = Math.atan2(enemy.x-u.x, -(enemy.z-u.z)); }
      } else if (dEnemy < 60) orderAttack(u, enemy, true, true);
      return;
    }
    case 'flank': {
      if (!u.def.mounted) { orderAttack(u, enemy, !u.def.missile, true); return; }
      // pick exposed target: artillery, light troops, routers, flank of line
      let target: Unit | null = null, best = -1;
      for (const e of G.units) {
        if (e.side===u.side || e.state==='destroyed' || e.state==='escaped' || (e.hidden&&!e.revealed)) continue;
        const d = Math.hypot(e.x-u.x,e.z-u.z);
        let score = 220 - d;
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
      if (td < 95 || u.committed) { u.committed = true; orderAttack(u, target, true, true); u.run = true; }
      else {
        const sideX = target.x + (u.x < target.x ? -95 : 95);
        orderMove(u, sideX, target.z - dirToEnemy*10, null, 0, true); u.run = td < 170;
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
        else if (dEnemy < 55) orderMove(u, u.x, u.z - dirToEnemy*40, null, 0, true);
        return;
      }
      if (friendsEngaged || losing || dEnemy < 85) { u.committed = true; orderAttack(u, enemy, !u.def.missile, true); u.run = !!u.def.mounted; }
      return;
    }
    case 'counterattack': {
      if (dEnemy < 78 || G.units.some(f => f.side===u.side && f.engaged)) {
        orderAttack(u, enemy, true, true); u.run = true;
      }
      return;
    }
    case 'assault': {
      if (obj.x !== undefined && obj.z !== undefined &&
          Math.hypot(obj.x-u.x, obj.z-u.z) > (obj.r||30)*.7 && dEnemy > 52) {
        orderMove(u, obj.x + (u.id%5-2)*16, obj.z + 14, null, 0, true); u.run = dEnemy < 130;
      } else orderAttack(u, enemy, (!u.def.missile && !u.def.artillery) || dEnemy < 42, true);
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
        if (dEnemy > want + 10) { orderAttack(u, enemy, false, true); u.run = false; }
        else { haltUnit(u); if (!bracedFormation(u.formation)) u.facing = Math.atan2(enemy.x-u.x, -(enemy.z-u.z)); }
      } else if (u.def.mounted) {
        if (dEnemy < 105) { orderAttack(u, enemy, true, true); u.run = true; }
        else orderMove(u, enemy.x + (u.x<enemy.x?-55:55), enemy.z, null, 0, true);
      } else {
        orderAttack(u, enemy, true, true);
        u.run = dEnemy < 58;
      }
    }
  }
}
