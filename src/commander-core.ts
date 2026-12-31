// commander-core.ts - pure army-level decisions for the battle AI.
// No imports, no game state: node tests import this file directly.
//
// Three layers: ARMY (this file: one phase per side), GROUPS (line,
// wings, reserve, screen, guns, general) and UNITS (existing ai.ts
// behaviour, bounded by the group's job). Simple rules and scores on
// purpose: plans are sticky and only change for a named reason.

export type Role = 'line' | 'reserve' | 'wing' | 'screen' | 'guns' | 'general';
export type Phase = 'bombard' | 'receive' | 'approach' | 'firefight' | 'regroup' | 'pursue';

export interface CUnit {
  id: number; x: number; z: number; role: Role;
  men: number; initial: number; morale: number;
  /** steady or wavering and still on the field */
  able: boolean;
  engaged: boolean; square: boolean; width: number;
  facing: number;
  /** Share of ammunition left, 0-1 (1 for troops without missiles). */
  ammo: number;
}

export interface ArmyState {
  phase: Phase; phaseSince: number; reviewedAt: number;
  /** Frame: origin plus unit forward vector (towards the enemy line). */
  ox: number; oz: number; fx: number; fz: number;
  /** Lateral station of each line unit, fixed when the army forms. */
  lanes: Map<number, number>;
  laneShift: number;
  /** Depth the whole line dresses to on this bound. */
  lineS: number;
  /** Final dash into musket range: no more dressing stops. */
  closing: boolean;
  placed: boolean;
  closingAt: number;
  startedAt: number;
  attacking: boolean;
  /** He came to us: fight at the range he chose, on our ground. */
  received: boolean;
  /** Enemy line centre at the last look, to tell if he is coming on. */
  foeX: number; foeZ: number; foeAt: number; foeSpeed: number;
  cavalryLoose: boolean;
  defend: boolean;
  regroups: number;
  startMen: number; startLine: number;
  /** Recent strength samples, to judge who is winning the gunfire. */
  log: { t: number; ours: number; theirs: number }[];
}

/** Tuning in one place. Distances in metres, times in sim seconds. */
export const CMD = {
  REVIEW_S: 2,
  STANDOFF_M: 70,        // musket volleys decide at 60-90 m
  WOODS_M: 36,           // the same in thick woods, where nobody sees 50 m
  CONTACT_M: 86,         // close enough: stop and shoot
  LOST_CONTACT_M: 125,   // enemy fell back: advance again
  MUSKET_M: 165,         // stay outside this until the attack goes in
  DRESS_M: 14,           // line must be this straight before the dash
  BOMBARD_MAX_S: 210, HOLD_MAX_S: 270, BOMBARD_MIN_S: 60,
  DEPLOY_S: 15,          // opening salvoes before the infantry moves off
  EXCHANGE_S: 60,        // window for judging the artillery duel
  WING_DELAY_S: 10,      // infantry opens the fight before cavalry goes
  WEAK_MORALE: 46, WEAK_MEN: 0.55,
  // Foot never charge on their own account: they carry no shock in this
  // game, and walking into volleys lost battles that shooting won.
  RECEIVE_SPEED: 0.45, RECEIVE_WAIT_S: 25, // he attacks: stand and shoot
  STEP_LIMIT_M: 45,      // never step out further than this past his line
  UNMASK_S: 12,          // friends in the way this long: step to the open flank
  STAND_FIRE_M: 118,     // on the defence, shoot from here rather than close
  RESERVE_JOIN_S: 15,    // reserve extends the firing line after this
  REGROUP_FRAC: 0.5, REGROUP_S: 45, REGROUPS: 1,
  GENERAL_M: 85,         // the general keeps this far from formed enemies
  LANE_M: 40,            // spacing between line units in the attack
  GUN_FEAR: 0.5,         // weight of being shelled while forming up
  FEAR: 0.6,             // weight of return fire when choosing ground
  SPREAD: 0.72,          // value of a target per friend already on it
  CAV_VALUE: 45,         // cavalry only goes for a real opening
  RUNUP_M: 58,           // room to reach full speed before impact
};

/** Share of shots that would land on `foeId` from (x, z), 0-1: cover and
 *  dead ground, supplied by the game (coverDetailFor). */
export type ExposureFn = (foeId: number, x: number, z: number) => number;

const hyp = Math.hypot;
const sum = <T>(l: T[], f: (v: T) => number) => l.reduce((s, v) => s + f(v), 0);

export function toFrame(a: ArmyState, x: number, z: number): { s: number; t: number } {
  const dx = x - a.ox, dz = z - a.oz;
  return { s: dx * a.fx + dz * a.fz, t: dx * -a.fz + dz * a.fx };
}
export function fromFrame(a: ArmyState, s: number, t: number): { x: number; z: number } {
  return { x: a.ox + s * a.fx - t * a.fz, z: a.oz + s * a.fz + t * a.fx };
}

/** Formed enemy foot are the main line. Skirmishers, guns, cavalry and
 *  the general never set the army's pace; used only if nothing else. */
export function mainBody(foes: CUnit[]): CUnit[] {
  const able = foes.filter(f => f.able && f.men > 0);
  const foot = able.filter(f => f.role === 'line' || f.role === 'reserve');
  const formed = foot.length ? foot : able.filter(f => f.role !== 'general');
  return formed.length ? formed : able;
}

export function nearestDist(u: { x: number; z: number }, foes: CUnit[]): number {
  let d = Infinity;
  for (const f of foes) d = Math.min(d, hyp(f.x - u.x, f.z - u.z));
  return d;
}

export function formArmy(own: CUnit[], foes: CUnit[], defend: boolean,
                         now: number): ArmyState | null {
  const line = own.filter(u => u.role === 'line' && u.able);
  const main = mainBody(foes);
  if (line.length < 2 || !main.length) return null;
  const ox = sum(line, u => u.x) / line.length, oz = sum(line, u => u.z) / line.length;
  const ex = sum(main, u => u.x) / main.length, ez = sum(main, u => u.z) / main.length;
  const d = hyp(ex - ox, ez - oz) || 1;
  const a: ArmyState = {
    phase: 'bombard', phaseSince: now, reviewedAt: -1e9,
    ox, oz, fx: (ex - ox) / d, fz: (ez - oz) / d,
    lanes: new Map(), laneShift: 0, lineS: 0, closing: false, placed: false, closingAt: 0, startedAt: -1, attacking: false, received: false, foeX: ex, foeZ: ez, foeAt: now, foeSpeed: 0,
    cavalryLoose: false, defend, regroups: 0,
    startMen: sum(own, u => u.men), startLine: sum(line, u => u.men), log: [],
  };
  for (const u of line) a.lanes.set(u.id, toFrame(a, u.x, u.z).t);
  return a;
}

function setPhase(a: ArmyState, p: Phase, now: number) {
  if (a.phase === p) return;
  a.phase = p; a.phaseSince = now;
  a.cavalryLoose = false;
  a.closing = false; if (p === 'approach') a.placed = false;
}

/** Dress the line where it stands, facing the enemy: used when he comes
 *  at us before our own attack is set up. */
export function anchorLine(a: ArmyState, front: CUnit[], main: CUnit[]) {
  const ux = sum(front, u => u.x) / front.length, uz = sum(front, u => u.z) / front.length;
  const dx = sum(main, f => f.x) / main.length - ux, dz = sum(main, f => f.z) / main.length - uz;
  const d = hyp(dx, dz) || 1;
  a.ox = ux; a.oz = uz; a.fx = dx / d; a.fz = dz / d; a.laneShift = 0; a.lineS = 0;
  const at = front.map(u => ({ id: u.id, t: toFrame(a, u.x, u.z).t })).sort((p, q) => p.t - q.t);
  const mean = sum(at, o => o.t) / at.length;
  for (let i = 1; i < at.length; i++) at[i].t = Math.max(at[i].t, at[i - 1].t + CMD.LANE_M);
  const off = sum(at, o => o.t) / at.length - mean;
  a.lanes.clear();
  for (const o of at) a.lanes.set(o.id, o.t - off);
}

/** Friends keep blocking this unit's shots: give it the open end of the
 *  line nearest to it. */
export function stepOut(a: ArmyState, u: CUnit, foes: CUnit[]): boolean {
  const others = [...a.lanes].filter(([id]) => id !== u.id).map(([, t]) => t);
  const his = foes.filter(f => f.able && f.role !== 'general').map(f => toFrame(a, f.x, f.z).t - a.laneShift);
  if (!others.length || !his.length) return false;
  const lo = Math.min(...others) - CMD.LANE_M, hi = Math.max(...others) + CMD.LANE_M;
  const t = toFrame(a, u.x, u.z).t - a.laneShift;
  // Only where there is still someone to shoot at, or the line would
  // walk itself off the field one step at a time.
  const open = [lo, hi].filter(p => p >= Math.min(...his) - CMD.STEP_LIMIT_M && p <= Math.max(...his) + CMD.STEP_LIMIT_M)
    .sort((p, q) => Math.abs(p - t) - Math.abs(q - t));
  if (!open.length) return false;
  a.lanes.set(u.id, open[0]);
  return true;
}

export function isWeak(f: CUnit): boolean {
  return f.morale < CMD.WEAK_MORALE || f.men < f.initial * CMD.WEAK_MEN;
}

/** Rough volley value: hits fall off as 1/range, times exposure. */
export function shotValue(d: number, exposure: number): number {
  return exposure < 0.16 || d > 130 ? 0 : exposure * 70 / Math.max(35, d);
}

/** One target per unit, best expected effect first, spread along the
 *  enemy line: every friend already on a target makes it worth less. */
export function spreadTargets(shooters: CUnit[], foes: CUnit[],
                              current: Map<number, number>,
                              exposure: ExposureFn): Map<number, number> {
  const load = new Map<number, number>(), out = new Map<number, number>();
  for (const u of shooters) {
    let best: CUnit | null = null, bs = 0;
    for (const f of foes) {
      if (!f.able) continue;
      const v = shotValue(hyp(f.x - u.x, f.z - u.z), exposure(f.id, u.x, u.z))
        * (f.role === 'general' ? 0.5 : 1) * (isWeak(f) ? 1.2 : 1)
        * Math.pow(CMD.SPREAD, load.get(f.id) || 0)
        * (current.get(u.id) === f.id ? 1.25 : 1); // stick with a target
      if (v > bs) { bs = v; best = f; }
    }
    if (!best) continue;
    out.set(u.id, best.id); load.set(best.id, (load.get(best.id) || 0) + 1);
  }
  return out;
}

const angDiff = (p: number, q: number) => {
  let d = p - q; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
  return Math.abs(d);
};
/** 0 = we come at the target's front, PI = squarely from behind. */
export function approachAngle(u: { x: number; z: number }, f: CUnit): number {
  return angDiff(Math.atan2(u.x - f.x, -(u.z - f.z)), f.facing);
}

/** Is another formed enemy standing in f's line of fire to (x, z)? */
function masked(f: CUnit, foes: CUnit[], x: number, z: number): boolean {
  const dx = x - f.x, dz = z - f.z, l2 = dx * dx + dz * dz || 1;
  for (const g of foes) {
    if (g === f || !g.able) continue;
    const k = ((g.x - f.x) * dx + (g.z - f.z) * dz) / l2;
    if (k > 0.08 && k < 0.92 && hyp(f.x + dx * k - g.x, f.z + dz * k - g.z) < 14) return true;
  }
  return false;
}

/** Pick the attack: direction and ground where our line's fire bears and
 *  as few of their muskets as possible answer (arc, masking, cover).
 *  Re-frames the army so the approach comes in from that side. */
export function placeAttack(a: ArmyState, front: CUnit[], main: CUnit[],
                            foes: CUnit[], exposure: ExposureFn): number {
  const targets = foes.filter(f => f.able && f.role !== 'guns');
  const batteries = foes.filter(f => f.able && f.role === 'guns');
  const cx = sum(main, f => f.x) / main.length, cz = sum(main, f => f.z) / main.length;
  const ux = sum(front, u => u.x) / front.length, uz = sum(front, u => u.z) / front.length;
  const base = Math.atan2(cx - ux, -(cz - uz));
  const width = front.length > 1 ? CMD.LANE_M : 0;
  let best = -Infinity, bf: ArmyState | null = null;
  for (const turn of [0, -20, 20, -40, 40, -60, 60]) {
    const h = base + turn * Math.PI / 180;
    const fr: ArmyState = { ...a, ox: cx, oz: cz, fx: Math.sin(h), fz: -Math.cos(h) };
    for (let shift = -120; shift <= 120; shift += 24) {
      // Depth: standoff from the enemy units this line would actually face.
      const half = width * (front.length - 1) / 2;
      const faced = main.map(f => toFrame(fr, f.x, f.z)).filter(q => Math.abs(q.t - shift) < half + 45);
      if (!faced.length) continue;
      const s = Math.min(...faced.map(q => q.s)) - CMD.STANDOFF_M;
      const spots = front.map((_, i) => fromFrame(fr, s, shift - half + i * width));
      if (spots.some(p => Math.abs(p.x) > 205 || Math.abs(p.z) > 150)) continue;
      const form = fromFrame(fr, s - (CMD.MUSKET_M - CMD.STANDOFF_M), shift);
      if (Math.abs(form.x) > 215 || Math.abs(form.z) > 160) continue;
      let ours = 0, theirs = 0;
      for (const p of spots) {
        const v = targets.map(f => shotValue(hyp(f.x - p.x, f.z - p.z), exposure(f.id, p.x, p.z)))
          .sort((m, n) => n - m);
        ours += (v[0] || 0) + 0.3 * (v[1] || 0);
      }
      for (const f of targets) {
        let v = 0;
        for (const p of spots) {
          if (approachAngle(p, f) > 1.1 || masked(f, targets, p.x, p.z)) continue;
          v = Math.max(v, shotValue(hyp(f.x - p.x, f.z - p.z), exposure(f.id, p.x, p.z)));
        }
        theirs += v * f.men / 55 * (f.role === 'screen' ? 1.5 : 1);
      }
      // The line waits at its forming-up place while our guns work: keep
      // it out of sight of theirs (hill, wood, dead ground).
      let shelled = 0;
      for (let i = 0; i < front.length; i += 1) {
        const q = fromFrame(fr, s - (CMD.MUSKET_M - CMD.STANDOFF_M), shift - half + i * width);
        for (const g of batteries) shelled += exposure(g.id, q.x, q.z);
      }
      if (batteries.length) shelled /= batteries.length;
      const score = ours - CMD.FEAR * theirs - CMD.GUN_FEAR * shelled - Math.abs(turn) * 0.004;
      if (score > best) { best = score; bf = { ...fr, laneShift: shift }; }
    }
  }
  if (!bf) return -Infinity;
  a.ox = bf.ox; a.oz = bf.oz; a.fx = bf.fx; a.fz = bf.fz; a.laneShift = bf.laneShift;
  // Same left-to-right order in the new frame, so units never cross.
  const order = [...front].sort((p, q) => toFrame(a, p.x, p.z).t - toFrame(a, q.x, q.z).t);
  a.lanes.clear();
  order.forEach((u, i) => a.lanes.set(u.id, (i - (order.length - 1) / 2) * CMD.LANE_M));
  return best;
}

export interface Spot { x: number; z: number }
export interface CavPlan { target: number; from: Spot; angle: 'rear' | 'flank' | 'front'; value: number }

const inMap = (p: Spot) => Math.abs(p.x) < 212 && Math.abs(p.z) < 158;

/** Danger of riding a straight leg: metres spent close to formed foes. */
function legDanger(p: Spot, q: Spot, foes: CUnit[], skip: number): number {
  const d = hyp(q.x - p.x, q.z - p.z), n = Math.max(1, Math.ceil(d / 14));
  let bad = 0;
  for (let i = 0; i <= n; i++) {
    const x = p.x + (q.x - p.x) * i / n, z = p.z + (q.z - p.z) * i / n;
    for (const f of foes) if (f.able && f.id !== skip && f.role !== 'general') {
      const r = hyp(f.x - x, f.z - z);
      if (r < 30) bad += 3; else if (r < 70 && f.role !== 'guns') bad += 1;
    }
  }
  return bad * d / n;
}

/** Best charge for a cavalry unit: which regiment, and from where. Only
 *  cavalry carries shock, and it carries most into a flank or rear, so
 *  the plan is a start point with a clear run at the target's back. */
export function planCharge(u: CUnit, foes: CUnit[], pinned: Set<number>,
                           taken: Map<number, number>, last: number): CavPlan | null {
  let best: CavPlan | null = null;
  for (const f of foes) {
    if (!f.able || f.square || f.role === 'general') continue;
    const dirs: [CavPlan['angle'], number, number][] =
      f.role === 'guns' || f.role === 'screen' || f.role === 'wing'
        ? [['rear', Math.PI, 0.8], ['flank', Math.PI / 2, 0.75], ['flank', -Math.PI / 2, 0.75], ['front', 0, 0.65]]
        : [['rear', Math.PI, 1.25], ['rear', Math.PI * 0.82, 1.2], ['rear', -Math.PI * 0.82, 1.2],
           ['flank', Math.PI / 2, 1.1], ['flank', -Math.PI / 2, 1.1],
           ['flank', Math.PI * 0.45, 1.05], ['flank', -Math.PI * 0.45, 1.05],
           ['front', 0.6, 0.85], ['front', -0.6, 0.85], ['front', 0, 0.8]];
    for (const [angle, off, worth] of dirs) {
      const h = f.facing + off;
      const from = { x: f.x + Math.sin(h) * CMD.RUNUP_M, z: f.z - Math.cos(h) * CMD.RUNUP_M };
      if (!inMap(from)) continue;
      // Clear run: nobody else in the lane of the charge.
      if (foes.some(g => g !== f && g.able && segDist(g, from, f) < 13)) continue;
      const ride = hyp(from.x - u.x, from.z - u.z);
      let v = worth * 100;
      v += f.role === 'wing' ? (u.men > f.men ? 5 : -30) : 0;
      v += Math.max(0, 80 - f.morale) * 0.6 + (pinned.has(f.id) || f.engaged ? 15 : 0);
      v -= ride * 0.16 + legDanger(u, from, foes, f.id) * 0.05;
      if (f.role === 'line' || f.role === 'reserve') v += 15; // breaking the line wins the battle
      v -= (taken.get(f.id) || 0) * 45;
      if (last === f.id) v += 12;
      if (v > (best?.value ?? CMD.CAV_VALUE)) best = { target: f.id, from, angle, value: v };
    }
  }
  return best;
}
function segDist(g: Spot, p: Spot, q: Spot): number {
  const dx = q.x - p.x, dz = q.z - p.z, l2 = dx * dx + dz * dz || 1;
  const k = Math.max(0, Math.min(1, ((g.x - p.x) * dx + (g.z - p.z) * dz) / l2));
  return hyp(p.x + dx * k - g.x, p.z + dz * k - g.z);
}

/** Way round the enemy army: the next point to ride for so the leg stays
 *  out of musket range as far as possible. Small search over the corners
 *  of a box drawn round the enemy. */
export function rideNext(u: Spot, goal: Spot, foes: CUnit[], skip: number): Spot {
  const able = foes.filter(f => f.able && f.role !== 'general');
  if (!able.length) return goal;
  const cl = (p: Spot) => ({ x: Math.max(-210, Math.min(210, p.x)), z: Math.max(-156, Math.min(156, p.z)) });
  const m = 78, xs = able.map(f => f.x), zs = able.map(f => f.z);
  const x0 = Math.min(...xs) - m, x1 = Math.max(...xs) + m, z0 = Math.min(...zs) - m, z1 = Math.max(...zs) + m;
  const zm = (z0 + z1) / 2, xm = (x0 + x1) / 2;
  const nodes = [u, goal, ...[{ x: x0, z: z0 }, { x: x1, z: z0 }, { x: x0, z: z1 }, { x: x1, z: z1 },
    { x: x0, z: zm }, { x: x1, z: zm }, { x: xm, z: z0 }, { x: xm, z: z1 }].map(cl)];
  const cost = nodes.map(() => Infinity), prev = nodes.map(() => -1), done = nodes.map(() => false);
  cost[0] = 0;
  for (;;) {
    let i = -1;
    for (let k = 0; k < nodes.length; k++) if (!done[k] && (i < 0 || cost[k] < cost[i])) i = k;
    if (i < 0 || i === 1 || cost[i] === Infinity) break;
    done[i] = true;
    for (let k = 1; k < nodes.length; k++) if (!done[k]) {
      const c = cost[i] + hyp(nodes[k].x - nodes[i].x, nodes[k].z - nodes[i].z) + 8
        + 2.5 * legDanger(nodes[i], nodes[k], able, skip);
      if (c < cost[k]) { cost[k] = c; prev[k] = i; }
    }
  }
  let k = 1; while (prev[k] > 0) k = prev[k];
  return nodes[k];
}

/** Are we losing more men than they are, over the recent window? */
export function losingExchange(a: ArmyState, now: number): boolean {
  const old = a.log.find(l => l.t >= now - CMD.EXCHANGE_S);
  const cur = a.log[a.log.length - 1];
  if (!old || !cur || cur.t - old.t < CMD.EXCHANGE_S * 0.7) return false;
  const us = old.ours - cur.ours, them = old.theirs - cur.theirs;
  return us > them * 1.4 + 6;
}

/** Army review: mutates and returns the state. Called every REVIEW_S. */
export function reviewArmy(a: ArmyState, own: CUnit[], foes: CUnit[],
                           now: number, exposure: ExposureFn = () => 1): ArmyState {
  a.reviewedAt = now;
  const able = own.filter(u => u.able), main = mainBody(foes);
  if (!main.length) return a;
  const total = (l: CUnit[]) => sum(l, u => u.men);
  a.log.push({ t: now, ours: total(own), theirs: total(foes) });
  if (a.log.length > 60) a.log.shift();
  if (a.startedAt < 0) a.startedAt = now;

  // A broken line unit's place is taken by a reserve (gap filling).
  for (const id of [...a.lanes.keys()]) {
    if (own.find(o => o.id === id)?.able) continue;
    const r = able.find(o => o.role === 'reserve' && !a.lanes.has(o.id));
    if (r) { a.lanes.set(r.id, a.lanes.get(id)!); a.lanes.delete(id); }
  }
  // Rallied line units return to the line at their old side.
  for (const u of able) if (u.role === 'line' && !a.lanes.has(u.id))
    a.lanes.set(u.id, toFrame(a, u.x, u.z).t);

  // Nothing left to plug: the reserve adds its muskets to the line's end.
  if (a.phase === 'firefight' && now - a.phaseSince > CMD.RESERVE_JOIN_S && a.lanes.size) {
    const r = able.find(o => o.role === 'reserve' && !a.lanes.has(o.id));
    if (r) {
      const t = [...a.lanes.values()], c = sum(main, f => toFrame(a, f.x, f.z).t) / main.length - a.laneShift;
      const lo = Math.min(...t), hi = Math.max(...t);
      a.lanes.set(r.id, c > (lo + hi) / 2 ? hi + CMD.LANE_M : lo - CMD.LANE_M);
    }
  }

  const front = able.filter(u => a.lanes.has(u.id));
  if (!front.length) return a;
  const near = front.map(u => nearestDist(u, main));
  const gap = Math.min(...near);
  // The guns do the talking until they are spent, losing, or time is up.
  const guns = able.some(u => u.role === 'guns' && u.ammo > 0.12);
  const waited = now - a.startedAt;
  const attackNow = a.attacking || !guns
    || waited > (a.defend ? CMD.HOLD_MAX_S : CMD.BOMBARD_MAX_S)
    || (waited > CMD.BOMBARD_MIN_S && losingExchange(a, now));
  let age = now - a.phaseSince;
  const go = (p: Phase) => { setPhase(a, p, now); age = 0; };

  const formed = main.some(f => f.role === 'line' || f.role === 'reserve');
  if (!formed) { go('pursue'); return a; }
  if (a.phase === 'pursue') go('approach');

  // Is he coming at us? Then the ground we planned to attack from no
  // longer matters: stand, dress, and let him walk into the volleys.
  if (now - a.foeAt >= 6) {
    const ex = sum(main, f => f.x) / main.length, ez = sum(main, f => f.z) / main.length;
    a.foeSpeed = ((a.foeX - ex) * a.fx + (a.foeZ - ez) * a.fz) / (now - a.foeAt);
    a.foeX = ex; a.foeZ = ez; a.foeAt = now;
  }
  const coming = a.foeSpeed > CMD.RECEIVE_SPEED;
  if (coming && !a.closing && (a.phase === 'bombard' || a.phase === 'approach')) {
    anchorLine(a, front, main); a.received = true; go('receive');
  }
  if (a.phase === 'receive') {
    if (coming) a.phaseSince = now; // still on his way
    a.cavalryLoose = gap < 115;
    if (gap < CMD.CONTACT_M || (!coming && age > 6 && gap < CMD.LOST_CONTACT_M)) go('firefight');
    else if (!coming && age > CMD.RECEIVE_WAIT_S) { a.received = false; go('approach'); }
  }
  if (a.phase === 'bombard' || a.phase === 'regroup') {
    if (gap < CMD.CONTACT_M) go('firefight');
    else if (a.phase === 'regroup' ? age > CMD.REGROUP_S
      : attackNow || (!a.defend && age > CMD.DEPLOY_S)) go('approach');
  }
  if (a.phase === 'approach') {
    // Choose direction and ground once per attack, then stick to it.
    if (!a.placed) { placeAttack(a, front, main, foes, exposure); a.placed = true; }
    const reach = CMD.LANE_M * (front.length - 1) / 2 + 45;
    const faced = main.map(f => toFrame(a, f.x, f.z)).filter(q => Math.abs(q.t - a.laneShift) < reach);
    const enemyS = Math.min(...(faced.length ? faced : main.map(f => toFrame(a, f.x, f.z))).map(q => q.s));
    const depth = front.map(u => toFrame(a, u.x, u.z).s);
    const back = Math.min(...depth), lead = Math.max(...depth);
    const wasClosing = a.closing;
    if (!a.closing) {
      // Form up just outside musket range, straight, then go in one dash.
      const start = enemyS - CMD.MUSKET_M;
      a.lineS = Math.min(start, back + 40);
      const lateral = Math.max(...front.map(u =>
        Math.abs(toFrame(a, u.x, u.z).t - (a.lanes.get(u.id)! + a.laneShift))));
      const formed = back >= start - 8 && lead - back < CMD.DRESS_M && lateral < 16;
      if ((attackNow && (formed || age > 90)) || gap < CMD.MUSKET_M - 45) {
        a.closing = true; a.attacking = true;
      }
    }
    if (a.closing) a.lineS = enemyS - CMD.STANDOFF_M;
    if (a.closing && !wasClosing) a.closingAt = now;
    const arrived = near.filter(d => d < CMD.CONTACT_M).length;
    const off = sum(front, u => {
      const p = fromFrame(a, a.lineS, a.lanes.get(u.id)! + a.laneShift);
      return hyp(p.x - u.x, p.z - u.z);
    }) / front.length;
    if (arrived >= Math.ceil(front.length / 2) || gap < 58
        || (a.closing && (off < 14 || now - a.closingAt > 50))) go('firefight');
  } else if (a.phase === 'firefight') {
    const strength = total(front) / Math.max(1, a.startLine);
    const weakFoe = main.some(f => f.able && isWeak(f));
    if (strength < CMD.REGROUP_FRAC && !weakFoe && a.regroups < CMD.REGROUPS
        && total(able) < total(foes.filter(f => f.able)) && gap > 45) {
      a.regroups++; go('regroup');
    } else if (gap > CMD.LOST_CONTACT_M && age > 8) go('approach');
    else if (age > CMD.WING_DELAY_S) a.cavalryLoose = true;
  }

  return a;
}
