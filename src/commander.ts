// commander.ts - turns army-level decisions (commander-core.ts) into the
// same orders a player can give. ai.ts calls commanderTick() per unit;
// true means the unit has its job, false means use the authored plan.
import { G, type Unit } from './core';
import { type Side } from './data/types';
import {
  CMD, formArmy, fromFrame, planCharge, reviewArmy, rideNext, spreadTargets, stepOut, toFrame,
  type ArmyState, type CavPlan, type CUnit, type Role,
} from './commander-core';
import { commandState } from './command';
import { coverDetailFor, friendlyFireCheck, maxAmmo } from './combat';
import { haltUnit, orderAttack, orderMove } from './orders';
import { aliveMen, treesHide, unitWidth } from './units';
import { ARTILLERY, WEAPONS } from './data/weapons/index';

/** Which sides use the commander. Tests compare new vs old AI with it. */
export const commanderConfig = { sides: 'ab' };

interface CavState { plan: CavPlan | null; mode: 'ride' | 'charge' | 'clear'; since: number; last: number; hitAt: number }
interface SideCommand { army: ArmyState; targets: Map<number, number>; cav: Map<number, CavState>; foes: CUnit[]; foeT: number; masked: Map<number, number> }
const commands = new Map<Side, SideCommand>();
export function resetCommander() { commands.clear(); }
/** Read-only view for tests, observer and debugging. */
export function commanderPhase(side: Side): string {
  return commands.get(side)?.army.phase ?? 'none';
}

/** Open-field musket battles first. Authored historical plans, sieges,
 *  ambushes and raids keep their own AI until they are opted in. */
export function commanderActive(side: Side): boolean {
  return commanderConfig.sides.includes(side) && G.scenario.id === 'custom' && G.scenario.objective.type === 'rout';
}

/** Cavalry worth forming square for: riding at us, or right on top of
 *  us. A parked regiment must not freeze the whole line in squares. */
export function cavalryThreatens(u: Unit, e: Unit): boolean {
  if (!commanderActive(u.side)) return true;
  const dx = u.x - e.x, dz = u.z - e.z, d = Math.hypot(dx, dz) || 1;
  if (d < 34 || e.target === u) return true;
  const closing = (Math.sin(e.facing) * dx - Math.cos(e.facing) * dz) / d;
  return e.speedNow > 1.2 && closing > 0.6;
}

function roleOf(u: Unit): Role {
  if (u.def.general) return 'general';
  if (u.def.artillery) return 'guns';
  if (u.def.mounted && !u.dismounted) return 'wing';
  if (u.plan === 'screen' || u.plan === 'skirmish' || u.formation === 'loose') return 'screen';
  return u.plan === 'reserve' ? 'reserve' : 'line';
}
function snap(u: Unit): CUnit {
  return {
    id: u.id, x: u.x, z: u.z, role: roleOf(u), men: aliveMen(u), initial: u.initial,
    morale: u.morale, able: u.state === 'steady' || u.state === 'wavering',
    engaged: u.engaged, square: u.formation === 'square', width: unitWidth(u),
    facing: u.facing,
    ammo: u.def.missile || u.def.artillery ? u.ammo / Math.max(1, maxAmmo(u)) : 1,
  };
}

function marchTo(u: Unit, x: number, z: number, facing: number, run: boolean, slack = 6) {
  if (Math.hypot(x - u.x, z - u.z) < slack) {
    if (u.hasDest || u.target) haltUnit(u);
    return;
  }
  if (!u.hasDest || Math.hypot(u.destX - x, u.destZ - z) > 5)
    orderMove(u, x, z, facing, 0, true);
  u.run = run;
}

/** Ride round, charge the back of a pinned regiment, get clear, repeat.
 *  Standing in the melee wastes horse: the shock is all in the impact. */
function cavalryTick(u: Unit, c: SideCommand): boolean {
  const now = G.battleTime, me = snap(u);
  let st = c.cav.get(u.id);
  if (!st) { st = { plan: null, mode: 'ride', since: now, last: -1, hitAt: -99 }; c.cav.set(u.id, st); }
  if (u.men.length && (me.men < u.initial * 0.3 || u.morale < 32)) { st.plan = null; return false; }
  // Impact registered: combat restarts the charge clock at 16 s.
  if (st.mode === 'charge' && u.chargeCd > 12) { st.mode = 'clear'; st.since = now; st.hitAt = now; st.last = st.plan?.target ?? -1; st.plan = null; }
  if (st.mode === 'clear' && now - st.since < 3) return true;
  const foe = st.plan && c.foes.find(f => f.id === st!.plan!.target);
  const stale = !st.plan || !foe || !foe.able || foe.square
    || (st.mode === 'ride' && now - st.since > 6 && Math.hypot(u.x - st.plan.from.x, u.z - st.plan.from.z) > 30)
    || (st.mode === 'charge' && now - st.since > 22);
  if (stale) {
    const pinned = new Set<number>([...c.targets.values()]);
    const taken = new Map<number, number>();
    for (const [id, o] of c.cav) if (id !== u.id && o.plan) taken.set(o.plan.target, 1);
    st.plan = planCharge(me, c.foes, pinned, taken, st.last);
    st.mode = 'ride'; st.since = now;
    if (!st.plan) return false;
  }
  const plan = st.plan!, target = G.units.find(e => e.id === plan.target)!;
  if (st.mode !== 'charge') {
    const d = Math.hypot(plan.from.x - u.x, plan.from.z - u.z);
    if (d < 14 && u.chargeCd <= 0) { st.mode = 'charge'; st.since = now; }
    else {
      const p = d < 14 ? plan.from : rideNext(u, plan.from, c.foes, plan.target);
      const face = Math.atan2(target.x - plan.from.x, -(target.z - plan.from.z));
      if (d < 14) { if (u.hasDest) haltUnit(u); u.destFacing = face; }
      else { if (Math.hypot(u.destX - p.x, u.destZ - p.z) > 8 || !u.hasDest) orderMove(u, p.x, p.z, null, 0, true, { direct: true }); u.run = true; }
      return true;
    }
  }
  if (u.target !== target || u.order !== 'melee') orderAttack(u, target, true, true);
  u.run = true;
  return true;
}

/** Name the target and hold it, exactly like a player's attack order. */
function shootAt(u: Unit, t: Unit) {
  if (u.target !== t || u.order !== 'attack') orderAttack(u, t, false, true);
  const clear = !friendlyFireCheck(u, t, { arc: WEAPONS[u.def.missile!]?.arc ?? 0, smoke: 1, artillery: false, canister: false }).hold;
  commandState(u).orderedTargetId = clear ? t.id : null; // masked: fire at will
}
export function commanderTick(u: Unit, known: (u: Unit, e: Unit) => boolean): boolean {
  if (!commanderActive(u.side)) return false;
  let c = commands.get(u.side);
  if (!c || G.battleTime - c.army.reviewedAt >= CMD.REVIEW_S) {
    const mine = G.units.filter(f => f.side === u.side && f.state !== 'destroyed' && f.state !== 'escaped');
    const foes = G.units.filter(e => e.side !== u.side && e.state !== 'destroyed'
      && e.state !== 'escaped' && mine.some(f => known(f, e))).map(snap);
    const own = mine.map(snap);
    if (!c) {
      const defend = mine.some(f => roleOf(f) === 'line' && (f.plan === 'hold' || f.plan === 'defend'));
      const army = formArmy(own, foes, defend, G.battleTime);
      if (!army) return false;
      c = { army, targets: new Map(), cav: new Map(), foes, foeT: 0, masked: new Map() }; commands.set(u.side, c);
    }
    const exposure = (id: number, x: number, z: number) => {
      const e = G.units.find(f => f.id === id);
      return e ? coverDetailFor(e, x, z).exposure : 0;
    };
    c.foes = foes;
    reviewArmy(c.army, own, foes, G.battleTime, exposure);
    const seen = foes.filter(f => f.able && f.role !== 'general');
    c.foeT = seen.reduce((s, f) => s + toFrame(c!.army, f.x, f.z).t, 0) / Math.max(1, seen.length);
    c.targets = spreadTargets(own.filter(o => o.able && (o.role === 'line' || o.role === 'reserve' || o.role === 'screen')),
      foes, c.targets, exposure);
  }
  const a = c.army, role = roleOf(u);
  const facing = Math.atan2(a.fx, -a.fz);
  const target = (id: number | undefined) => id === undefined ? undefined
    : G.units.find(e => e.id === id && e.state !== 'destroyed' && e.state !== 'escaped');

  if (a.phase === 'pursue') return false;
  if (role === 'wing' && a.cavalryLoose) { if (cavalryTick(u, c)) return true; }
  // On the defence the authored holding plan keeps the line on its ground;
  // the commander adds the reserve and light troops to the firing line.
  const standing = a.phase === 'receive';
  if (standing && role === 'wing') return false;
  if (u.engaged) return role !== 'general'; // fight it out; no order churn
  if (role === 'guns') return false;

  const here = toFrame(a, u.x, u.z);
  const depths = [...a.lanes.keys()].map(id => G.units.find(f => f.id === id))
    .filter((f): f is Unit => !!f && (f.state === 'steady' || f.state === 'wavering'))
    .map(f => toFrame(a, f.x, f.z));
  const lineS = depths.length ? depths.reduce((s, d) => s + d.s, 0) / depths.length : here.s;
  const lo = depths.length ? Math.min(...depths.map(d => d.t)) : here.t;
  const hi = depths.length ? Math.max(...depths.map(d => d.t)) : here.t;
  const mid = (lo + hi) / 2, half = (hi - lo) / 2 + 26;

  if (standing && (role === 'reserve' || role === 'screen')) {
    const k = role === 'reserve' ? (c.foeT > mid ? 1 : -1) : here.t >= mid ? 1 : -1;
    const p = fromFrame(a, lineS + (role === 'screen' ? 6 : 0), mid + k * (half + (role === 'screen' ? 34 : 12)));
    if (Math.hypot(p.x - u.x, p.z - u.z) > 20) { marchTo(u, p.x, p.z, facing, true, 10); return true; }
    const t = target(c.targets.get(u.id));
    if (t && Math.hypot(t.x - u.x, t.z - u.z) < 118) shootAt(u, t);
    else marchTo(u, p.x, p.z, facing, false, 10);
    return true;
  }

  if (role === 'line' || a.lanes.has(u.id)) {
    if (u.formation === 'square') { // hold the square, shoot from it
      if (u.hasDest) haltUnit(u);
      return true;
    }
    const lane = (a.lanes.get(u.id) ?? here.t) + a.laneShift;
    if (a.phase === 'approach') {
      const p = fromFrame(a, a.lineS, lane);
      marchTo(u, p.x, p.z, facing, a.closing);
      return true;
    }
    if (a.phase === 'regroup') {
      const p = fromFrame(a, a.lineS - CMD.MUSKET_M + CMD.STANDOFF_M - 6, lane);
      marchTo(u, p.x, p.z, facing, true); return true;
    }
    const t = target(c.targets.get(u.id));
    if (standing) { // dressed on our own ground, shooting
      if (t && Math.hypot(t.x - u.x, t.z - u.z) < CMD.STAND_FIRE_M) { shootAt(u, t); return true; }
      const p = fromFrame(a, a.lineS, lane);
      marchTo(u, p.x, p.z, facing, false, 9); return true;
    }
    if (a.phase === 'bombard') {
      if (u.hasDest) haltUnit(u);
      return true; // fire at will answers anything that comes close
    }
    // Loaded but blocked by friends: move to where the muskets bear.
    if (commandState(u).holdReason && u.reload <= 0) {
      const since = c.masked.get(u.id) ?? G.battleTime;
      c.masked.set(u.id, since);
      if (G.battleTime - since > CMD.UNMASK_S) {
        if (stepOut(a, snap(u), c.foes)) c.masked.set(u.id, G.battleTime + 20); // time to get there
        else c.masked.delete(u.id);
      }
    } else if ((c.masked.get(u.id) ?? 0) <= G.battleTime) c.masked.delete(u.id);
    if ((c.masked.get(u.id) ?? 0) > G.battleTime) {
      const p = fromFrame(a, lineS, (a.lanes.get(u.id) ?? 0) + a.laneShift);
      marchTo(u, p.x, p.z, facing, true); return true;
    }
    const near = t ?? G.units.filter(e => e.side !== u.side && known(u, e)
      && (e.state === 'steady' || e.state === 'wavering') && !e.def.general)
      .sort((p, q) => Math.hypot(p.x - u.x, p.z - u.z) - Math.hypot(q.x - u.x, q.z - u.z))[0];
    if (!near) return true;
    const d = Math.hypot(near.x - u.x, near.z - u.z);
    if (!t && d < 45) { orderAttack(u, near, true, true); return true; }
    const blind = treesHide(u, near); // reported by friends, but not in our view
    if (!t || blind || d > (a.received ? CMD.STAND_FIRE_M : CMD.CONTACT_M + 12)) { // no useful shot from here: close
      // Close straight ahead in our own lane, so regiments never stack.
      const n = toFrame(a, near.x, near.z), off = Math.abs(n.t - lane);
      const stand = blind ? CMD.WOODS_M : t ? CMD.STANDOFF_M : 45;
      const back = Math.sqrt(Math.max(0, stand * stand - Math.min(off, stand) ** 2));
      const p = off > stand + 20
        ? fromFrame(a, n.s - 20, lane + Math.sign(n.t - lane) * (off - stand))
        : fromFrame(a, n.s - back, lane);
      marchTo(u, p.x, p.z, Math.atan2(near.x - p.x, -(near.z - p.z)), true);
    } else shootAt(u, t);
    return true;
  }
  if (role === 'reserve') {
    const p = fromFrame(a, lineS - 40, mid);
    marchTo(u, p.x, p.z, facing, a.closing, 10); return true;
  }
  if (role === 'general') {
    // Rally the nearest runaway, but only where he can do it safely:
    // losing the general shakes the whole army.
    const safe = (x: number, z: number) => !G.units.some(e => e.side !== u.side && known(u, e)
      && (e.state === 'steady' || e.state === 'wavering') && !e.def.artillery
      && Math.hypot(e.x - x, e.z - z) < CMD.GENERAL_M);
    const runaway = G.units.filter(f => f.side === u.side && f !== u && !f.shattered
      && f.state === 'routing' && safe(f.x, f.z))
      .sort((p, q) => Math.hypot(p.x - u.x, p.z - u.z) - Math.hypot(q.x - u.x, q.z - u.z))[0];
    if (runaway && safe(u.x, u.z) && Math.hypot(runaway.x - u.x, runaway.z - u.z) < 130) {
      marchTo(u, runaway.x, runaway.z, facing, true, 14); return true;
    }
    // Never nearer than GENERAL_M to a formed enemy: losing him costs
    // the whole army its nerve.
    let depth = lineS - 44;
    for (const e of G.units) {
      if (e.side === u.side || !known(u, e) || (e.state !== 'steady' && e.state !== 'wavering')) continue;
      const q = toFrame(a, e.x, e.z), dt = Math.abs(q.t - mid);
      if (dt < CMD.GENERAL_M) depth = Math.min(depth, q.s - Math.sqrt(CMD.GENERAL_M ** 2 - dt * dt));
    }
    const p = fromFrame(a, depth, mid);
    marchTo(u, p.x, p.z, facing, Math.abs(here.s - depth) > 40, 12); return true;
  }
  if (role === 'wing') {
    const side = here.t >= mid ? 1 : -1;
    const p = fromFrame(a, lineS - 18, mid + side * (half + 34));
    marchTo(u, p.x, p.z, facing, here.s < lineS - 60, 10); return true;
  }
  if (role === 'screen' && a.phase !== 'bombard') {
    // Flanks of the line, a little forward: clears the line's field of
    // fire and still puts every musket to work.
    const k = here.t >= mid ? 1 : -1;
    const p = fromFrame(a, lineS + 12, mid + k * (half + 10));
    if (Math.hypot(p.x - u.x, p.z - u.z) > 22) {
      marchTo(u, p.x, p.z, facing, a.closing, 10); return true;
    }
    const t = target(c.targets.get(u.id));
    if (t) shootAt(u, t);
    else if (u.hasDest) haltUnit(u);
    return true;
  }
  return false;
}
