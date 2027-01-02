// objectives.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import { armyCollapse, collapseReasonText, collapseThreshold } from './command';
import { spawnParticles } from './combat';
import { G, clamp, fmtTime } from './core';
import { emit, emitSound, emitToast } from './contracts/events';
import { generalOf, sideStrength } from './morale';
import { type Side } from './data/types';
import { groundH } from './terrain';
import { aliveMen } from './units';

// === PURE EXIT CORE BEGIN ===
// Exit-zone semantics (balance2 Posada bug): an exit is a corridor of
// half-width r around x, crossed at line z in direction dirZ. Reaching
// the line counts with a stop-margin: movement arrival tolerance halts
// a unit ~2m short of its ordered point, so a strict z < line check
// left the king intact at -148 against a -150 line and army-rout
// adjudication stole the escape. Radius-from-centre alone is NOT the
// trigger: the Posada exit block stands inside the r=26 zone edge, and
// entering the zone is not escaping the pass. Pure so
// tests/ai-objective.test.mjs can exercise it exactly as run.
export const EXIT_STOP_MARGIN_M = 2;
export function exitReached(x: number, z: number,
                            exit: { x?: number; z?: number; r?: number },
                            dirZ: number): boolean {
  if (exit.x === undefined || exit.z === undefined) return false;
  if (Math.abs(x - exit.x) > (exit.r ?? 30)) return false;
  return (z - exit.z) * dirZ >= -EXIT_STOP_MARGIN_M;
}

export interface ObjectiveShape {
  type: string; x?: number; z?: number;
  exitX?: number; exitZ?: number; exitR?: number;
}

/** Whether the gold objective ring may be drawn (3D marker + minimap).
 *  A raid objective's x/z IS the sultan's tent: ringing it gives away
 *  which grand tent is real and makes the decoys pointless, which was
 *  never the design. Raid rings stay hidden for both sides (the
 *  defender knows, but a ring through the camp reads as a target
 *  marker for the raider in observer view too). */
export function objectiveMarkerVisible(o: ObjectiveShape): boolean {
  if (o.x === undefined || o.z === undefined) return false;
  return o.type !== 'raid';
}

export interface WithdrawPlan {
  dirZ: number;      // -1 north, +1 south
  destZ: number;     // ordered destination, through the exit line, inside orderMove's +-165 clamp
  destX: number | null; // blend target x, null = keep own lane
  label: string;     // 'Withdraw north' / 'Withdraw south'
}

/** Player withdraw order, derived from the scenario objective and the
 *  commanding side - never a hardcoded compass point. The old button
 *  sent Targoviste raiders SOUTH (z=+158, deeper through the camp)
 *  while the objective checks Vlad out NORTH (exitZ=-152), and only
 *  side 'a' ever got the button. Rules:
 *  - raid: side a retires through the objective exit (Targoviste:
 *    north); the tagged second force (exitSouth, Gales) retires the
 *    way it entered; side b (camp defenders) retires opposite the
 *    raid exit, toward its own rear.
 *  - checkWithdraw: side a retires across the marked line
 *    (Calugareni: north-west, objective z<0 after flipNS); side b
 *    retires opposite, toward the river it crossed.
 *  - anything else: no scripted withdrawal, null (no button). */
export function withdrawPlan(o: ObjectiveShape, side: string,
                             tag: string): WithdrawPlan | null {
  const plan = (dirZ: number, destZ: number,
                destX: number | null): WithdrawPlan => ({
    dirZ, destZ, destX,
    label: dirZ < 0 ? 'Withdraw north' : 'Withdraw south',
  });
  if (o.type === 'raid') {
    if (tag === 'exitSouth') return plan(1, 164, null);
    const exitZ = o.exitZ ?? -152;
    const dirZ = Math.sign(exitZ - (o.z ?? 0)) || -1;
    if (side === 'a')
      return plan(dirZ, exitZ + dirZ * 12, o.exitX ?? 0);
    return plan(-dirZ, -dirZ * 164, null);
  }
  if (o.type === 'checkWithdraw') {
    const lineZ = o.z ?? -138;
    const dirZ = Math.sign(lineZ) || -1;
    if (side === 'a')
      return plan(dirZ, lineZ + dirZ * 24, o.x ?? 0);
    return plan(-dirZ, -dirZ * 164, null);
  }
  return null;
}

/** Alarm bite, Ian's pick: the camp wakes in waves and then hunts.
 *  Before this, every Ottoman woke at alarm 22-58 (id%5 stagger) and
 *  then sat on its plan: full alarm changed nothing, so raiders
 *  could farm tents under a maxed meter until the existing dawn
 *  adjudication. No new timer: the waves are the consequence.
 *    wave 0  pickets (screen)        awake from the start
 *    wave 1  sultan's guard (defend) wakes at alarm 25, holds tents
 *    wave 2  camp infantry (hold)    wakes at alarm 50, hunts near
 *    wave 3  reserve cavalry         wakes at alarm 75, hunts far
 *    stage 4 alarm 100: everyone awake, guard leaves the tents and
 *            the whole camp hunts the raiders.
 *  Waking is applied in checkObjectives (both controllers: an
 *  Ottoman player's units must wake too, and orders.ts blocks
 *  orders while asleep); ai.ts reads the same thresholds for its
 *  sleep gate and the hunt radius for plan dispatch. */
export const ALARM_WAKE_AT = [0, 25, 50, 75];
export function alarmWave(plan: string, general: boolean): number {
  if (general || plan === 'defend') return 1;
  if (plan === 'screen' || plan === 'skirmish') return 0;
  if (plan === 'reserve') return 3;
  return 2; // hold and anything else in camp
}
export function alarmAwake(plan: string, general: boolean,
                           alarm: number): boolean {
  return alarm >= ALARM_WAKE_AT[alarmWave(plan, general)];
}
/** How far (m) an awake camp unit will leave its post to hunt the
 *  nearest raider at this alarm. 0 = stay on plan. The general
 *  never hunts: Mehmed stays with his guard. */
export function alarmHuntRadius(plan: string, general: boolean,
                                alarm: number): number {
  if (general) return 0;
  if (!alarmAwake(plan, general, alarm)) return 0;
  const wave = alarmWave(plan, general);
  if (wave === 0) return 999;                    // pickets already out
  if (wave === 1) return alarm >= 100 ? 999 : 0; // guard holds tents, then hunts
  if (wave === 2) return alarm >= 100 ? 999 : alarm >= 75 ? 170 : 100;
  return 999;                                    // reserve cavalry hunts once awake
}
/** Camp stage 0-4 for objective text / advisor wording. */
export function alarmStage(alarm: number): number {
  return alarm >= 100 ? 4 : alarm >= 75 ? 3 : alarm >= 50 ? 2
    : alarm >= 25 ? 1 : 0;
}
export const ALARM_STAGE_TEXT = [
  'The camp sleeps; only the pickets are awake.',
  'The sultan\u2019s guard is awake and forming around the grand tents.',
  'Camp infantry is awake and hunting raiders near its tents.',
  'Reserve cavalry is awake and hunting across the camp.',
  'The whole camp is awake and hunting. Get Vlad out north.',
];

/** Posada escape adjudication (Ian Dec 25): Wallachia also wins if
 *  Hungarian casualties reach 60% of the column, even if the king
 *  escapes - the casualty rule is checked BEFORE the escape, so a
 *  king who rides out of a wrecked column has still lost the battle
 *  Basarab fought. Casualties = men dead (initial - alive, routers
 *  alive do not count). King dead, column destroyed (<16% fighting)
 *  and the 780s timeout stay Wallachian wins. Pure for
 *  tests/posada-barricades.test.mjs. */
export const ESCAPE_CASUALTY_WIN_FRAC = 0.6;
export function escapeOutcome(o: {
    kingEscaped: boolean; kingDead: boolean;
    initialB: number; aliveB: number; fightingB: number;
    battleTime: number }): 'a' | 'b' | null {
  const casualties = o.initialB - o.aliveB;
  if (casualties >= o.initialB * ESCAPE_CASUALTY_WIN_FRAC) return 'a';
  if (o.kingEscaped) return 'b';
  if (o.kingDead) return 'a';
  if (o.fightingB < o.initialB * 0.16) return 'a';
  if (o.battleTime > 780) return 'a';
  return null;
}

/** Alarm gains, staged in time (Dec 25 Targoviste tuning). The waves
 *  above were nominal before: melee contact added +7/s per contact
 *  pair (combat.ts) plus +1.25/s engaged here and +3 per volley, so
 *  alarm saturated ~12s after first contact and guard/infantry/
 *  reserve woke together while raiders rode straight to the tent.
 *  Now one contact takes ~30s to wake the guard and ~90s to wake
 *  the reserve cavalry; several simultaneous contacts and burning
 *  tents (+16 each, below) accelerate it, which is the raid's real
 *  clock: fight the pickets and guard line quietly and fast, or
 *  the whole camp is up. combat.ts carries the melee/volley values
 *  as literals (it cannot import them back: this module imports
 *  combat.ts); tests/targoviste-raid.test.mjs pins the literals. */
export const ALARM_MELEE_PER_S = 0.5;   // per melee contact pair
export const ALARM_ENGAGED_PER_S = 0.35; // any raider engaged
export const ALARM_VOLLEY = 0.8;         // per missile volley (guns: 2)
/** Tent/supply burn rate beside a raider: full rate unengaged,
 *  a third in melee - setting fires is work, and the guard over
 *  the grand tents has to be cleared or slipped past to burn
 *  fast. Before, proximity alone burned the sultan's tent in ~7s
 *  while its guard fought the raider lighting it. */
export function raidBurnRate(near: { engaged: boolean }[]): number {
  if (near.some(u => !u.engaged)) return 1;
  // V1 observer seeds 1-8: tent struck only 2/8, Wallachia 2/8 with
  // unengaged-only burning - too hard under the tent guard. 0.35
  // overshot (merged-tree seeds 1-6: Wallachia 5/6, median 50s -
  // tent struck in melee before the camp could fight). Engaged
  // raiders still set fires. Sharp threshold: 0.12 gave Wallachia
  // 0/6 median 152s, 0.22 gave 3/3 at ~59s (tent struck before the
  // camp fight developed). 0.17 gave Wallachia 10/20 median 106.5s (winners in band, duration short); 0.15 lengthens the camp fight.
  return near.length ? 0.15 : 0;
}
// === PURE EXIT CORE END ===

// === PURE HOLD SQUARE CORE BEGIN ===
// Siege win rule (Issue #31): the old capture objective ended at
// 900s for the side with more men, and attackers start with more,
// so an idle attacker won 3/3. holdSquare replaces that adjudication
// for the fort: the attacker wins only by holding the square for
// HOLD_SQUARE_SECONDS with clearly more formed, steady men in it
// than the defender. An attacking force really there without a
// clear lead pauses the countdown; leaving or being driven out
// (below a real force) drains it. At the time
// limit the defender wins, whatever the numbers left. Army collapse
// still ends it at once for either side (checkObjectives tail).
export const HOLD_SQUARE_SECONDS = 90;
export const HOLD_SQUARE_LIMIT = 900; // 15 minutes, per-battle via objective.seconds
/** A real force in the square, and clearly more than the other side:
 *  the capture thresholds (45 men, 1.6x) kept so the two rules read
 *  the same way. */
export const HOLD_SQUARE_MIN_MEN = 45;
export const HOLD_SQUARE_RATIO = 1.6;

export interface HoldSquareUnit {
  side: string; state: string; morale: number; formed: boolean;
  alive: number; inSquare: number;
}
/** Formed, steady men of one side who count toward holding the
 *  square. Routing/wavering/still-forming regiments do not count,
 *  and neither do a few men who arrive ahead of their regiment:
 *  a regiment counts only once a real part of it is in the square. */
export function holdSquareCount(units: HoldSquareUnit[], side: string): number {
  let n = 0;
  for (const u of units) {
    if (u.side !== side) continue;
    if (u.state !== 'steady' || !u.formed) continue;
    if (u.inSquare < Math.max(12, u.alive * 0.4)) continue;
    n += u.inSquare;
  }
  return n;
}

export type HoldSquarePhase = 'idle' | 'holding' | 'contested' | 'draining';
export interface HoldSquareState { timer: number; phase: HoldSquarePhase }
export interface HoldSquareResult extends HoldSquareState {
  winner: 'a' | 'b' | null;
  event: 'started' | 'paused' | 'lost' | null;
}
export function holdSquareStep(state: HoldSquareState, input: {
    attacker: number; defender: number; dt: number;
    battleTime: number; timeLimit?: number;
    holdSeconds?: number }): HoldSquareResult {
  const hold = input.holdSeconds ?? HOLD_SQUARE_SECONDS;
  const limit = input.timeLimit ?? HOLD_SQUARE_LIMIT;
  const { attacker, defender, dt } = input;
  const attackerHolds = attacker >= HOLD_SQUARE_MIN_MEN
    && attacker > defender * HOLD_SQUARE_RATIO;
  // A real attacking force in the square without a clear lead pauses
  // the countdown, whatever the defender count: it drains only once
  // the attacker has left or been driven out (below a real force).
  // Pausing on defender count instead made killing defenders hurt
  // the attacker (65v45 paused, 65v44 drained - review #99).
  const attackerPresent = attacker >= HOLD_SQUARE_MIN_MEN;
  let timer = state.timer;
  let phase: HoldSquarePhase;
  let event: HoldSquareResult['event'] = null;
  if (attackerHolds) {
    if (state.phase !== 'holding' && timer <= 0) event = 'started';
    timer = Math.min(hold, timer + dt);
    phase = 'holding';
  } else if (attackerPresent && timer > 0) {
    phase = 'contested';
    if (state.phase === 'holding') event = 'paused';
  } else if (timer > 0) {
    timer = Math.max(0, timer - dt);
    phase = timer > 0 ? 'draining' : 'idle';
    if (timer <= 0 && state.timer > 0) event = 'lost';
  } else {
    phase = 'idle';
  }
  const winner = timer >= hold ? 'a'
    : input.battleTime >= limit ? 'b' : null;
  return { timer, phase, winner, event };
}

/** Objective-text suffix: seconds left, and what the countdown is
 *  doing right now. */
export function holdSquareText(state: HoldSquareState,
                               holdSeconds = HOLD_SQUARE_SECONDS): string {
  const left = Math.max(0, Math.ceil(holdSeconds - state.timer));
  if (state.phase === 'holding')
    return `Holding the square: ${left}s left.`;
  if (state.phase === 'contested')
    return `Square contested: countdown paused, ${left}s left.`;
  if (state.phase === 'draining')
    return `Square lost: countdown draining, ${left}s left.`;
  return `Hold the square for ${holdSeconds}s to take the fort.`;
}
// === PURE HOLD SQUARE CORE END ===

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
  if (G.scenario.id === 'targoviste') {
    const stage = ALARM_STAGE_TEXT[alarmStage(G.alarm)];
    return `${base} Alarm ${Math.round(G.alarm)}%. ${stage} Supplies burned: ${G.suppliesBurned}. ${G.sultanTentStruck ? 'Sultan\u2019s tent struck!' : ''}`;
  }
  if (G.scenario.id === 'posada') {
    const casPct = Math.round((G.initialMen.b - sideStrength('b').total)
      / Math.max(1, G.initialMen.b) * 100);
    const bars = G.features.filter(f => f.def.tag === 'barricade');
    const standing = bars.filter(f => !f.destroyed).length;
    return `${base} Hungarian casualties: ${casPct}% (Wallachia wins at 60%). Barricades standing: ${standing}/${bars.length}.`;
  }
  if (G.scenario.id === 'calugareni') {
    // D27: the phase suffix is the Wallachian plan; appended to the
    // Ottoman objective it told Sinan to withdraw north-west. Each
    // side gets its own phase goal.
    const phases = G.playerSide === 'a'
      ? ['Phase 1: check the crossing.', 'Phase 2: countercharge, then prepare to withdraw.', 'Phase 3: withdraw north-west in good order.']
      : ['Phase 1: force the crossing.', 'Phase 2: break the countercharge and pin Michael south of the river.', 'Phase 3: cut off the withdrawal north-west.'];
    return `${base} ${phases[G.objectivePhase] || ''}`;
  }
  // Breach state (#114): sections down / weakest standing section,
  // so battering progress reads without hovering the wall. Shown on
  // the fort whatever the objective type (the #31 holdSquare switch
  // is pinned to 'capture' by tests/fort.test.mjs - needs Ian's
  // tests-approved label, flagged in the #114 PR).
  const fortBreach = G.scenario.id === 'fort' ? (() => {
    const secs = walls.filter(w => (w.def.tag || '').startsWith('fort:section'));
    const down = secs.filter(w => w.destroyed).length;
    const weakest = secs.filter(w => !w.destroyed)
      .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
    return down ? ` Breaches open: ${down}.`
      : weakest && weakest.hp < weakest.maxHp
        ? ` Weakest section ${Math.round(weakest.hp / weakest.maxHp * 100)}%.` : '';
  })() : '';
  if (o.type === 'holdSquare')
    return `${base} ${holdSquareText({ timer: G.captureTimer,
      phase: G.holdSquarePhase as HoldSquarePhase })}${fortBreach}`;
  if (o.type === 'capture' || o.type === 'captureHold')
    return `${base} ${G.captureTimer > 0 ? `Holding: ${Math.round(G.captureTimer)}s.` : ''} ${G.holdTimer>0&&o.seconds?`Consolidate ${Math.round(G.holdTimer)}/${o.seconds}s.` : ''}${fortBreach}`;
  if (o.type === 'survive' && o.seconds)
    return `${base} Time: ${fmtTime(Math.max(0, o.seconds - G.battleTime))} remaining.`;
  if (o.type === 'rout')
    return `${base} An army breaks below ${Math.round(collapseThreshold('rout', 'a') * 100)}% still fighting - no hunting stragglers.`;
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
  // Objective first, generic collapse after: an escape/raid/withdraw
  // reached this tick is the win, and army-rout adjudication must not
  // pre-empt a king at the exit (balance2 Posada: column wrecked and
  // king out is the historical result, not a Wallachian rout win).
  switch (o.type) {
    case 'rout': {
      // The break itself is adjudged by armyCollapse below (26% fighting for rout objectives, routing cascade 52%/40%,
      // or general dead + 34% - tuning-longer thresholds, command.ts); dusk is
      // only the backstop if neither army breaks.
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
    case 'holdSquare': { // fort (Issue #31): attacker a must hold the square
      if (o.x===undefined || o.z===undefined) break;
      const r = o.r || 30;
      const counted: HoldSquareUnit[] = G.units.map(u => ({
        side: u.side, state: u.state, morale: u.morale,
        formed: G.battleTime >= u.formationReadyAt,
        alive: aliveMen(u),
        inSquare: u.men.filter(m => m.alive
          && Math.abs(m.x - o.x!) <= r && Math.abs(m.z - o.z!) <= r).length,
      }));
      const out = holdSquareStep(
        { timer: G.captureTimer, phase: G.holdSquarePhase as HoldSquarePhase },
        { attacker: holdSquareCount(counted, 'a'),
          defender: holdSquareCount(counted, 'b'),
          dt, battleTime: G.battleTime, timeLimit: o.seconds });
      G.captureTimer = out.timer;
      G.holdSquarePhase = out.phase;
      if (out.event === 'started')
        emitToast('The square is held: countdown starts!', G.playerSide==='a'?'good':'bad');
      else if (out.event === 'paused')
        emitToast('Square contested: countdown paused.', '');
      else if (out.event === 'lost')
        emitToast('The square is lost: countdown lost.', G.playerSide==='a'?'bad':'good');
      if (out.winner === 'a')
        return endBattle('a', 'The square is held and the fort falls.');
      if (out.winner === 'b')
        return endBattle('b', 'Time runs out: the fort was never taken.');
      break;
    }
    case 'escape': { // Posada: b king escapes north through the exit zone
      const dirZ = Math.sign(o.z ?? -150) || -1;
      const kingEscaped = !!genB && (genB.state==='escaped'
        || exitReached(genB.x, genB.z, o, dirZ));
      const kingDead = !!genB && (genB.state==='destroyed' || genB.generalDead);
      // 60% casualty rule first (escapeOutcome): a king out of a
      // wrecked column is a Wallachian win, not an escape win.
      const outcome = escapeOutcome({ kingEscaped, kingDead,
        initialB: G.initialMen.b, aliveB: B.total, fightingB: B.fighting,
        battleTime: G.battleTime });
      if (outcome === 'b')
        return endBattle('b', 'King Charles escapes the pass with his army battered but not broken. Hungary gets its king home.');
      if (outcome === 'a') {
        const casFrac = (G.initialMen.b - B.total) / Math.max(1, G.initialMen.b);
        if (casFrac >= ESCAPE_CASUALTY_WIN_FRAC)
          return endBattle('a', kingEscaped
            ? 'The king escapes, as in 1330 - but 60% of his column is dead in the pass. Wallachia has won the battle that mattered.'
            : 'Sixty percent of the Hungarian column is dead in the defile. The invasion is destroyed.');
        if (kingDead)
          return endBattle('a', 'The king is dead in the pass. Beyond history: Charles escaped in 1330.');
        if (B.fighting < G.initialMen.b*.16)
          return endBattle('a', 'The Hungarian column is destroyed in the defile.');
        return endBattle('a', 'The column never breaks out of the pass.');
      }
      break;
    }
    case 'raid': { // Targoviste
      // burn tents/supplies by proximity of raiders
      for (const f of G.features) {
        if (f.burned || (f.def.kind!=='tent' && f.def.kind!=='supply')) continue;
        const burnRate = raidBurnRate(G.units.filter(u => u.side==='a' && u.state!=='routing' && u.state!=='destroyed' &&
          Math.hypot(u.x-f.def.x, u.z-f.def.z) < 17));
        if (burnRate > 0) {
          f.hp -= dt*9*burnRate;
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
      G.alarm = clamp(G.alarm + dt * (G.units.some(u => u.side==='a' && u.engaged) ? ALARM_ENGAGED_PER_S : .07), 0, 100);
      // Staged waking (pure core): guard at 25, camp infantry at 50,
      // reserve cavalry at 75. Applied here, not only in ai.ts, so an
      // Ottoman player's units wake on the same waves (orders are
      // blocked while asleep). One toast per wave, not per unit.
      {
        const wokeWaves = new Set<number>();
        for (const u of G.units) {
          if (u.side !== 'b' || u.awake || u.state === 'destroyed') continue;
          if (alarmAwake(u.plan, !!u.def.general, G.alarm)) {
            u.awake = true;
            wokeWaves.add(alarmWave(u.plan, !!u.def.general));
          }
        }
        const waveText: Record<number, string> = {
          1: 'The sultan\u2019s guard wakes and forms around the grand tents!',
          2: 'Camp infantry wakes and starts hunting raiders!',
          3: 'Reserve cavalry wakes and rides to hunt the raiders!',
        };
        for (const w of [...wokeWaves].sort())
          if (waveText[w]) emitToast(waveText[w], G.playerSide === 'a' ? 'bad' : 'good');
      }
      const vlad = genA;
      const raidExit = { x: o.exitX ?? 0, z: o.exitZ ?? -152, r: o.exitR ?? 120 };
      const vladOut = vlad && (vlad.state==='escaped' ||
        exitReached(vlad.x, vlad.z, raidExit, Math.sign(raidExit.z) || -1));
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
      // Existing dawn adjudication only: no new alarm timer (Ian's
      // pick was staged waking/hunting, above).
      if (G.battleTime > 660) {
        return endBattle(G.raidScore >= 2.2 ? 'a' : 'b',
          G.raidScore >= 2.2 ? 'Dawn comes and the camp is a ruin of burned tents.' : 'Dawn comes; the camp rallies and the raid has failed.');
      }
      break;
    }
    case 'survive': {
      // Collapse thresholds (command.ts) end it when either army
      // breaks; the timer below is the defender's historical win.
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
      // Withdrawn = across the exit line anywhere (original z<-128
      // semantics + stop margin): the objective r=40 is the marker
      // radius, not a corridor - Kiraly's NW reserve withdraws at
      // x=-150/-112 and a corridor count left 204 men uncounted.
      const withdrawn = G.units.filter(u => u.side==='a' &&
          (u.state==='escaped' || exitReached(u.x, u.z,
            { x: o.x ?? 0, z: o.z, r: 10000 }, Math.sign(o.z ?? -138) || -1)))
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
  // Army-rout collapse adjudication (after the objective switch, so
  // an escape/raid/withdrawal reached this tick wins first): the
  // battle ends when an army breaks - fighting fraction at the
  // objective threshold, a routing cascade, or a dead general with
  // the army mauled - not when the last straggler is hunted down.
  const collapse = armyCollapse({
    objectiveType: o.type, battleTime: G.battleTime,
    fightingFracA: A.fighting / Math.max(1, G.initialMen.a),
    fightingFracB: B.fighting / Math.max(1, G.initialMen.b),
    routingFracA: A.routing / Math.max(1, G.initialMen.a),
    routingFracB: B.routing / Math.max(1, G.initialMen.b),
    generalDeadA: !!genA?.generalDead, generalDeadB: !!genB?.generalDead,
  });
  if (collapse) {
    const collapsedName = collapse.collapsedSide === 'a'
      ? G.scenario.factionA : G.scenario.factionB;
    const winnerName = collapse.winner === 'a'
      ? G.scenario.factionA : G.scenario.factionB;
    return endBattle(collapse.winner,
      collapseReasonText(collapse, collapsedName, winnerName));
  }
}
