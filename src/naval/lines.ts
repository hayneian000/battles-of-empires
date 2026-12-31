// lines.ts - lines of ships: joining and splitting them, where each ship
// goes in line astern or line abreast, and orders to whole lines.
import type { Formation, Team } from './data.ts';
import { afloat, bearing, clamp, dist, lineOf, type Battle, type Line, type Ship } from './battle.ts';

export interface Pose { o: Ship; x: number; z: number; h: number }
type Spot = { x: number; z: number };

export const linesOf = (b: Battle, team: Team): Line[] => b.lines.filter(l => l.team === team);
export const shipsIn = (b: Battle, l: Line): Ship[] => l.ids.map(i => b.ships[i]);
export const liveIn = (b: Battle, l: Line): Ship[] => shipsIn(b, l).filter(afloat);
/** Ships able to keep station, leader first. */
export const steady = (b: Battle, l: Line): Ship[] => liveIn(b, l).filter(o => o.boarding === null && o.aground <= 0 && o.refloat <= 0);

// ---------------------------------------------------------------- joining and splitting

/** Put these ships in a line of their own, keeping their order. A line already made of exactly them is left alone. */
export function formLine(b: Battle, ships: Ship[]): Line {
  const old = lineOf(b, ships[0]) as Line | undefined;
  if (old && liveIn(b, old).length === ships.length && ships.every(o => o.line === old.id)) return old;
  const rank = (o: Ship) => b.lines.findIndex(l => l.id === o.line) * 100 + (lineOf(b, o)?.ids.indexOf(o.id) ?? 0);
  const ids = [...ships].sort((p, q) => rank(p) - rank(q)).map(o => o.id);
  const made: Line = { id: b.nextLine++, team: ships[0].team, ids, form: old?.form ?? 'astern', free: old?.free ?? false, posted: old?.posted ?? false, goal: old?.goal ?? null, think: b.rnd() };
  const at = old ? b.lines.indexOf(old) + 1 : b.lines.length;
  b.lines.splice(at, 0, made);
  for (const l of b.lines) if (l !== made) l.ids = l.ids.filter(i => !ids.includes(i));
  for (const i of ids) b.ships[i].line = made.id;
  b.lines = b.lines.filter(l => l.ids.length);
  return made;
}
/** Last ship first, so the singles stand in the same order the line had. */
export function splitUp(b: Battle, ships: Ship[]): void {
  for (const l of claimLines(b, ships)) for (const o of shipsIn(b, l).filter(q => ships.includes(q)).reverse()) formLine(b, [o]);
}
/** The lines these ships make up. Ships picked out of a longer line become a line of their own. */
export function claimLines(b: Battle, ships: Ship[]): Line[] {
  const ids = [...new Set(ships.map(o => o.line))];
  return ids.map(id => formLine(b, ships.filter(o => o.line === id)));
}
/** Big ships in lines of up to four, light ones in lines of their own. */
export function autoLines(b: Battle, team: Team): void {
  b.lines = b.lines.filter(l => l.team !== team);
  const mine = b.ships.filter(o => o.team === team), big = mine.filter(o => o.c.hull >= 600), light = mine.filter(o => o.c.hull < 600);
  for (const group of [big, light]) {
    const lines = Math.ceil(group.length / 4), size = Math.ceil(group.length / (lines || 1));
    for (let i = 0; i < group.length; i += size) {
      const ids = group.slice(i, i + size).map(o => o.id), id = b.nextLine++;
      b.lines.push({ id, team, ids, form: 'astern', free: false, posted: false, goal: null, think: b.rnd() });
      for (const k of ids) b.ships[k].line = id;
    }
  }
}

// ---------------------------------------------------------------- places in a line

/** Distance between two ships in line astern. */
export const spacing = (a: Ship, b: Ship): number => (a.c.len + b.c.len) / 2 + 18;
const ABREAST_GAP = 48;

/** Places for one line. The first ship is the leader, at x, z. */
export function linePoses(ships: Ship[], form: Formation, x: number, z: number, h: number, stretch = 1, side: 1 | -1 = 1): Pose[] {
  const out: Pose[] = [];
  ships.forEach((o, i) => {
    if (i) {
      const g = (form === 'astern' ? spacing(ships[i - 1], o) : ABREAST_GAP) * stretch, a = form === 'astern' ? h + Math.PI : h + side * Math.PI / 2;
      x += Math.sin(a) * g; z += Math.cos(a) * g;
    }
    out.push({ o, x, z, h });
  });
  return out;
}
const middle = (p: Spot[]): Spot => ({ x: p.reduce((n, q) => n + q.x, 0) / p.length, z: p.reduce((n, q) => n + q.z, 0) / p.length });
export function shift(poses: Pose[], dx: number, dz: number): Pose[] { return poses.map(p => ({ ...p, x: p.x + dx, z: p.z + dz })); }

/**
 * Lines drawn with a drag from `a` to `b`, as on land. Line astern: the ships
 * lie along the drag and sail the way it was drawn. Line abreast: they stand
 * along it facing away from the camera. One ship faces the way of the drag.
 * A longer drag spaces ships out; further lines form up in rows behind.
 */
export function drawnPoses(groups: { ships: Ship[]; form: Formation }[], a: Spot, b: Spot, cameraYaw: number): Pose[] {
  const dir = bearing(a, b), length = dist(a, b);
  const away = Math.cos(dir + Math.PI / 2 - cameraYaw) >= 0 ? 1 : -1; // which side of the drag is away from the camera
  return groups.flatMap(({ ships, form }, row) => {
    const back = dir - away * Math.PI / 2, x0 = a.x + Math.sin(back) * 88 * row, z0 = a.z + Math.cos(back) * 88 * row;
    const plain = linePoses(ships, form, 0, 0, 0), last = plain[plain.length - 1], need = Math.hypot(last.x, last.z);
    const stretch = need ? clamp(length / need, 1, 2.2) : 1;
    if (form === 'abreast' && ships.length > 1) return linePoses(ships, form, x0, z0, dir + away * Math.PI / 2, stretch, away === 1 ? -1 : 1);
    return linePoses(ships, 'astern', x0 + Math.sin(dir) * need * stretch, z0 + Math.cos(dir) * need * stretch, dir, stretch);
  });
}
/** The same ships turned about the middle of their line. */
export function turnedPoses(ships: Ship[], form: Formation, radians: number): Pose[] {
  const h = ships[0].h + radians, flat = linePoses(ships, form, 0, 0, h), m = middle(ships), n = middle(flat);
  return shift(flat, m.x - n.x, m.z - n.z);
}

// ---------------------------------------------------------------- orders

const slowest = (ships: Ship[]): number => Math.min(...ships.map(o => o.c.speed));

/** Send every ship to its own place. */
export function orderPoses(b: Battle, poses: Pose[]): void {
  for (const l of claimLines(b, poses.map(p => p.o))) { l.free = false; l.posted = true; l.goal = null; }
  for (const p of poses) p.o.order = { k: 'go', x: p.x, z: p.z, h: p.h };
}
/** Sail lines to a point. Several lines keep their places beside each other. */
export function orderTo(b: Battle, lines: Line[], to: Spot): void {
  let base: { x: number; z: number; h: number } | null = null;
  for (const l of lines) {
    const ships = liveIn(b, l);
    if (!ships.length) continue;
    const from = l.form === 'astern' ? steady(b, l)[0] ?? ships[0] : middle(ships), pace = slowest(ships) * (ships.length > 1 ? .9 : 1);
    base ??= { x: from.x, z: from.z, h: bearing(from, to) };
    const side = clamp((from.x - base.x) * Math.cos(base.h) - (from.z - base.z) * Math.sin(base.h), -220, 220);
    const x = to.x + Math.cos(base.h) * side, z = to.z - Math.sin(base.h) * side;
    l.free = false; l.posted = l.form === 'abreast' && ships.length > 1;
    if (l.posted) {
      const flat = linePoses(ships, 'abreast', 0, 0, base.h), m = middle(flat);
      for (const p of shift(flat, x - m.x, z - m.z)) p.o.order = { k: 'go', x: p.x, z: p.z, h: p.h, pace };
    } else (steady(b, l)[0] ?? ships[0]).order = l.goal = { k: 'go', x, z, pace };
  }
}
/** Change formation under way: form up a little ahead of the leader. */
export function reform(b: Battle, l: Line, form: Formation): void {
  l.form = form;
  const ships = liveIn(b, l), lead = ships[0];
  if (!lead || b.phase !== 'fight' || l.free) return;
  orderTo(b, [l], { x: lead.x + Math.sin(lead.h) * 130, z: lead.z + Math.cos(lead.h) * 130 });
}
/** Followers steer for their station astern of the ship ahead. */
export function keepLine(b: Battle, l: Line): void {
  const line = steady(b, l);
  // A follower who finds himself leading takes over the orders.
  if (line[0]?.order.k === 'line') line[0].order = l.goal ?? { k: 'stop' };
  for (let i = 1; i < line.length; i++) {
    const o = line[i], lead = line[i - 1], gap = spacing(o, lead);
    const dx = lead.x - Math.sin(lead.h) * gap - o.x, dz = lead.z - Math.cos(lead.h) * gap - o.z;
    const d = Math.hypot(dx, dz), ahead = dx * Math.sin(o.h) + dz * Math.cos(o.h);
    const near = { x: lead.x - Math.sin(lead.h) * gap * .45, z: lead.z - Math.cos(lead.h) * gap * .45 };
    o.order = {
      k: 'line', len: d,
      h: d < 16 || ahead < 0 ? lead.h : d > gap * 2.2 ? Math.atan2(dx, dz) : bearing(o, near),
      sail: ahead < -8 ? .06 : lead.v < 1.5 && d < 22 ? 0 : clamp(lead.v / o.c.speed + .12 + ahead / 60, .1, 1),
    };
  }
}
