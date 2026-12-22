// objectives.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import { spawnParticles } from './combat';
import { G, clamp, fmtTime } from './core';
import { emit, emitSound, emitToast } from './contracts/events';
import { generalOf, sideStrength } from './morale';
import { type Side } from './data/types';
import { groundH } from './terrain';
import { aliveMen } from './units';

export function objectiveText(): string {
  const gate = G.features.find(f => f.def.kind==='gate');
  const walls = G.features.filter(f => f.def.kind==='wall' && !(f.def.label||'').includes('Stone wall'));
  if ((G.scenario.id==='siege' || G.scenario.id==='sarmizegetusa') && gate) {
    const weakest = walls.filter(w=>!w.destroyed).sort((a,b)=>a.hp-b.hp)[0];
    const breach = walls.some(w=>w.destroyed);
    const sector = (lo:number, hi:number) => G.units.filter(u => u.side==='a' && u.state!=='destroyed' &&
      u.x >= lo && u.x < hi && u.z < gate.def.z + 46).reduce((sum,u)=>sum+aliveMen(u),0);
    const sw = sector(-240,-38), sc2 = sector(-38,38), se = sector(38,240);
    const threat = (n:number) => n > 90 ? 'HIGH' : n > 35 ? 'med' : n > 0 ? 'low' : '-';
    return G.scenario.objective[G.playerSide==='a'?'textA':'textB'] +
      ` Gate ${G.gatehouseCaptured?'GATEHOUSE TAKEN':gate.destroyed?'FORCED':Math.max(0,Math.round(gate.hp/520*100))+'%'} · ` +
      (breach ? 'BREACH OPEN' : weakest ? `weakest wall ${Math.round(weakest.hp/900*100)}%` : '') +
      ` · Sectors W:${threat(sw)} C:${threat(sc2)} E:${threat(se)}` +
      (G.gatehouseTimer > 1 && !G.gatehouseCaptured ? ` · Gatehouse ${Math.round(G.gatehouseTimer)}/15s` : '');
  }
  const o = G.scenario.objective;
  const base = G.playerSide === 'a' ? o.textA : o.textB;
  if (G.scenario.id === 'targoviste')
    return `${base} Alarm ${Math.round(G.alarm)}%. Supplies burned: ${G.suppliesBurned}. ${G.sultanTentStruck ? 'Sultan\u2019s tent struck!' : ''}`;
  if (G.scenario.id === 'calugareni') {
    const phases = ['Phase 1: check the crossing.', 'Phase 2: countercharge, then prepare to withdraw.', 'Phase 3: withdraw north-west in good order.'];
    return `${base} ${phases[G.objectivePhase] || ''}`;
  }
  if (o.type === 'capture' || o.type === 'captureHold')
    return `${base} ${G.captureTimer > 0 ? `Holding: ${Math.round(G.captureTimer)}s.` : ''} ${G.holdTimer>0&&o.seconds?`Consolidate ${Math.round(G.holdTimer)}/${o.seconds}s.` : ''}`;
  if (o.type === 'survive' && o.seconds)
    return `${base} Time: ${fmtTime(Math.max(0, o.seconds - G.battleTime))} remaining.`;
  return base;
}

export function endBattle(winSide: Side, reason: string) {
  if (G.winner) return;
  G.winner = winSide; G.winReason = reason; G.phase = 'results';
  const playerWon = G.aiVsAi ? winSide === 'a' : winSide === G.playerSide;
  emitSound({ kind: 'bugle', good: playerWon });
  // stars
  const mine = sideStrength(G.playerSide), foe = sideStrength(G.playerSide==='a'?'b':'a');
  const menFrac = mine.total / Math.max(1, G.initialMen[G.playerSide]);
  let stars = playerWon ? 1 + (menFrac > .55 ? 1 : 0) + (menFrac > .78 ? 1 : 0) : 0;
  if (G.scenario.id==='targoviste' && G.playerSide==='a' && playerWon && G.sultanTentStruck) stars = 3;
  if (!G.aiVsAi && G.scenario.id !== 'custom') {
    try {
      const key = 'voivodes-progress';
      const prog = JSON.parse(localStorage.getItem(key) || '{}');
      prog[G.scenario.id] = Math.max(prog[G.scenario.id] || 0, stars);
      localStorage.setItem(key, JSON.stringify(prog));
    } catch { /* storage unavailable */ }
  }
  emit({ type: 'results', playerWon, stars, menFrac, foe });
}

export function checkObjectives(dt: number) {
  if (G.winner) return;
  const o = G.scenario.objective;
  const A = sideStrength('a'), B = sideStrength('b');
  const genA = generalOf('a'), genB = generalOf('b');
  // generic collapse
  if (G.battleTime > 20) {
    if (A.fighting < G.initialMen.a * .1 && B.fighting > G.initialMen.b * .18) return endBattle('b', `${G.scenario.factionA} has broken and quit the field.`);
    if (B.fighting < G.initialMen.b * .1 && A.fighting > G.initialMen.a * .18) return endBattle('a', `${G.scenario.factionB} has broken and quit the field.`);
  }
  switch (o.type) {
    case 'rout': {
      if (G.battleTime > 30 && A.fighting < G.initialMen.a*.28) return endBattle('b', 'Your army is routed.');
      if (G.battleTime > 30 && B.fighting < G.initialMen.b*.28) return endBattle('a', 'The enemy army is routed.');
      if (G.battleTime > 720) return endBattle(A.fighting >= B.fighting ? 'a' : 'b',
        'Dusk ends the battle; the stronger army holds the field.');
      break;
    }
    case 'capture': case 'captureHold': {
      if (o.x===undefined || o.z===undefined) break;
      const inZone = (side: Side) => G.units.filter(u => u.side===side && u.state!=='routing' &&
        u.state!=='destroyed' && Math.hypot(u.x-o.x!,u.z-o.z!) < (o.r||30))
        .reduce((s,u) => s+aliveMen(u), 0);
      const aIn = inZone('a'), bIn = inZone('b');
      const holder: Side | null = aIn > 45 && aIn > bIn*1.6 ? 'a' : bIn > 45 && bIn > aIn*1.6 ? 'b' : null;
      if (holder === 'a') {
        G.captureTimer += dt;
        if (o.type === 'capture' && G.captureTimer > 18)
          return endBattle('a', G.scenario.id==='sarmizegetusa' ? 'The citadel terrace is taken. Sarmizegetusa falls.' : 'The objective is taken and held.');
        if (o.type === 'captureHold') {
          if (G.captureTimer > 12) { G.holdTimer += dt; G.objectivePhase = 1; }
          if (o.seconds && G.holdTimer > o.seconds)
            return endBattle('a', 'The redoubt is taken and held against the counterattack.');
        }
      } else if (holder === 'b' && o.type==='captureHold' && G.objectivePhase===1) {
        G.holdTimer = Math.max(0, G.holdTimer - dt*2);
        if (G.holdTimer <= 0 && G.captureTimer > 12) { G.captureTimer = 0; G.objectivePhase = 0; emitToast('The redoubt is retaken by its defenders!', G.playerSide==='a'?'bad':'good'); }
      } else G.captureTimer = Math.max(0, G.captureTimer - dt*.6);
      if (o.type==='capture' && G.battleTime > 900)
        return endBattle(B.fighting > A.fighting ? 'b' : 'a', 'Night falls on the siege.');
      if (o.type==='captureHold' && G.battleTime > 840)
        return endBattle(G.objectivePhase===1 ? 'a' : 'b', 'Darkness ends the assault.');
      break;
    }
    case 'escape': { // Posada: b king escapes south
      if (genB && (genB.state==='escaped' || genB.z < -150))
        return endBattle('b', 'King Charles escapes the pass, as he did in 1330. The column paid for it.');
      if (genB && (genB.state==='destroyed' || genB.generalDead))
        return endBattle('a', 'The king is dead in the pass. Beyond history: Charles escaped in 1330.');
      if (B.fighting < G.initialMen.b*.16)
        return endBattle('a', 'The Hungarian column is destroyed in the defile.');
      if (G.battleTime > 780) return endBattle('a', 'The column never breaks out of the pass.');
      break;
    }
    case 'raid': { // Targoviste
      // burn tents/supplies by proximity of raiders
      for (const f of G.features) {
        if (f.burned || (f.def.kind!=='tent' && f.def.kind!=='supply')) continue;
        const raiderNear = G.units.some(u => u.side==='a' && u.state!=='routing' && u.state!=='destroyed' &&
          Math.hypot(u.x-f.def.x, u.z-f.def.z) < 17);
        if (raiderNear) {
          f.hp -= dt*9;
          if (G.rng() < dt*3) spawnParticles(f.def.x, groundH(f.def.x,f.def.z)+3, f.def.z, 4, 2, 3, 2.4, 1.1);
          if (f.hp <= 0) {
            f.burned = true; f.destroyed = true;
            spawnParticles(f.def.x, groundH(f.def.x,f.def.z)+3, f.def.z, 42, 2, 5, 3.2, 2.6);
            spawnParticles(f.def.x, groundH(f.def.x,f.def.z)+4, f.def.z, 30, 0, 5, 2.2, 5);
            f.group.visible = false;
            G.alarm = Math.min(100, G.alarm + 16);
            if (f.def.tag === 'sultanTent') { G.sultanTentStruck = true; G.raidScore += 3; emitToast('The sultan\u2019s tent is burning!', G.playerSide==='a'?'good':'bad'); }
            else if (f.def.tag === 'decoyTent') { G.raidScore += 1; emitToast('A grand tent burns, but it was a decoy. The sultan is elsewhere.', G.playerSide==='a'?'bad':'good'); }
            else if (f.def.kind === 'supply') { G.suppliesBurned++; G.raidScore += 1; emitToast('Supply park burned.', G.playerSide==='a'?'good':'bad'); }
            else G.raidScore += .3;
          }
        }
      }
      G.alarm = clamp(G.alarm + dt * (G.units.some(u => u.side==='a' && u.engaged) ? 1.25 : .07), 0, 100);
      const vlad = genA;
      const vladOut = vlad && (vlad.state==='escaped' || vlad.z < -152);
      const raidersLeft = A.fighting;
      if (genB?.generalDead) return endBattle('a', 'Mehmed is dead in his camp. Alternate history: Vlad missed him in 1462.');
      if (vlad && (vlad.state==='destroyed' || vlad.generalDead))
        return endBattle('b', 'Vlad falls in the camp. The raid dies with him.');
      if (vladOut) {
        if (G.sultanTentStruck || G.raidScore >= 2.2)
          return endBattle('a', 'The raiders vanish into the dark, camp burning behind them.');
        return endBattle('b', 'The raiders escape, but the camp and sultan survive. A failed raid.');
      }
      if (raidersLeft < G.initialMen.a*.14)
        return endBattle('b', 'The raiding force is destroyed in the camp.');
      if (G.battleTime > 660) {
        return endBattle(G.raidScore >= 2.2 ? 'a' : 'b',
          G.raidScore >= 2.2 ? 'Dawn comes and the camp is a ruin of burned tents.' : 'Dawn comes; the camp rallies and the raid has failed.');
      }
      break;
    }
    case 'survive': {
      if (B.fighting < G.initialMen.b*.24) return endBattle('a', 'The Ottoman attack breaks on the marsh.');
      if (A.fighting < G.initialMen.a*.2) return endBattle('b', 'Mircea\u2019s army is destroyed in the marsh.');
      if (o.seconds && G.battleTime > o.seconds)
        return endBattle(A.total > G.initialMen.a*.34 ? 'a' : 'b',
          A.total > G.initialMen.a*.34 ? 'The Ottomans give up the marsh and withdraw. Wallachia stands.' : 'Too little of the Wallachian army remains.');
      break;
    }
    case 'checkWithdraw': {
      if (G.objectivePhase === 0 && (B.total < G.initialMen.b*.8 || G.battleTime > 210)) {
        G.objectivePhase = 1; emitToast('The crossing is checked. Countercharge, then withdraw north in order.', G.playerSide==='a'?'good':'');
      }
      if (G.objectivePhase === 1 && G.battleTime > 360) G.objectivePhase = 2;
      const withdrawn = G.units.filter(u => u.side==='a' && (u.state==='escaped' || u.z < -128))
        .reduce((s,u) => s + aliveMen(u), 0);
      if (G.objectivePhase >= 1 && withdrawn > G.initialMen.a*.5 && genA && !genA.generalDead)
        return endBattle('a', 'Checked at the river, army withdrawn in order. The historical win.');
      if (B.fighting < G.initialMen.b*.2)
        return endBattle('a', 'The Ottoman army is routed at the Neajlov. Beyond the historical check.');
      if (A.fighting < G.initialMen.a*.2 && withdrawn < G.initialMen.a*.3)
        return endBattle('b', 'Michael\u2019s army is broken before it can withdraw.');
      if (G.battleTime > 780)
        return endBattle(withdrawn > G.initialMen.a*.35 ? 'a' : 'b', 'Nightfall on the Neajlov.');
      break;
    }
  }
  void genA; void genB;
}
