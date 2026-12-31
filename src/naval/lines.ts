// lines.ts - lines of ships: joining and splitting them, where each ship
// goes in line astern or line abreast, and orders to whole lines.
import type { Formation, Team } from './data.ts';
import { CRUISE, afloat, bearing, clamp, dist, lineOf, type Battle, type Line, type Ship } from './battle.ts';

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
  const made: Line = { id: b.nextLine++, team: ships[0].team, ids, form: old?.form ?? 'astern', free: old?.free ?? false, posted: old?.posted ?? false, goal: old?.goal ?? null, wake: [], leader: -1, prey: old?.prey ?? null, think: b.rnd() };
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
      b.lines.push({ id, team, ids, form: 'astern', free: false, posted: false, goal: null, wake: [], leader: -1, prey: null, think: b.rnd() });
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

/** Drop whatever a line was doing, ready for a new order. */
function fresh(l: Line): void { l.free = l.posted = false; l.goal = l.prey = null; }
function lead(b: Battle, l: Line, order: Line['goal']): void {
  const first = steady(b, l)[0] ?? liveIn(b, l)[0];
  l.goal = order;
  if (first && order) first.order = order;
}
/** Side by side: every ship to her own place, the nearest taking the nearest. */
function sendAbreast(b: Battle, l: Line, poses: Pose[]): void {
  l.posted = true;
  const p = poses.map(q => ({ ...q })), cost = (o: Ship, q: Spot) => dist(o, q) ** 2;
  for (let again = true; again;) {
    again = false;
    for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++)
      if (cost(p[i].o, p[j]) + cost(p[j].o, p[i]) < cost(p[i].o, p[i]) + cost(p[j].o, p[j]) - 1) { [p[i].o, p[j].o] = [p[j].o, p[i].o]; again = true; }
  }
  // Paced to arrive together.
  const time = Math.max(1, ...p.map(q => dist(q.o, q) / q.o.c.speed));
  for (const q of p) q.o.order = { k: 'go', x: q.x, z: q.z, h: q.h, pace: Math.max(q.o.c.speed * .45, dist(q.o, q) / time * 1.05), wait: true };
}
/**
 * Sail a drawn line in battle. Astern, the leader goes to where the drag
 * began and sails along it with the rest in his wake; abreast, ships take
 * their places side by side.
 */
export function orderDrawn(b: Battle, poses: Pose[]): void {
  for (const l of claimLines(b, poses.map(p => p.o))) {
    fresh(l);
    const mine = poses.filter(p => p.o.line === l.id), ships = mine.map(p => p.o), end = mine[0], tail = mine[mine.length - 1];
    if (l.form === 'abreast' && mine.length > 1) { sendAbreast(b, l, mine); continue; }
    const back = mine.length > 1 ? tail : { x: end.x - Math.sin(end.h) * 90, z: end.z - Math.cos(end.h) * 90 };
    lead(b, l, { k: 'go', x: end.x, z: end.z, h: end.h, from: { x: back.x, z: back.z }, pace: slowest(ships) * (ships.length > 1 ? .9 : 1) });
  }
}
/** Sail lines to a point. Several lines keep their places beside each other. */
export function orderTo(b: Battle, lines: Line[], to: Spot): void {
  let base: { x: number; z: number; h: number } | null = null;
  for (const l of lines) {
    const ships = liveIn(b, l);
    if (!ships.length) continue;
    const from = l.form === 'astern' ? steady(b, l)[0] ?? ships[0] : middle(ships);
    base ??= { x: from.x, z: from.z, h: bearing(from, to) };
    const side = clamp((from.x - base.x) * Math.cos(base.h) - (from.z - base.z) * Math.sin(base.h), -220, 220);
    const x = to.x + Math.cos(base.h) * side, z = to.z - Math.sin(base.h) * side;
    fresh(l);
    if (l.form === 'abreast' && ships.length > 1) {
      const flat = linePoses(ships, 'abreast', 0, 0, base.h), m = middle(flat);
      sendAbreast(b, l, shift(flat, x - m.x, z - m.z));
    } else lead(b, l, { k: 'go', x, z, pace: slowest(ships) * (ships.length > 1 ? .9 : 1) });
  }
}
/** Hold on as they are heading, at easy sail. */
export function orderAhead(b: Battle, lines: Line[]): void {
  for (const l of lines) {
    fresh(l);
    const ships = liveIn(b, l), pace = ships.length ? slowest(ships) * CRUISE : 0;
    l.posted = l.form === 'abreast' && ships.length > 1;
    if (l.posted) for (const o of ships) o.order = { k: 'head', h: ships[0].h, sail: pace / o.c.speed };
    else if (ships.length) { const first = steady(b, l)[0] ?? ships[0]; lead(b, l, { k: 'head', h: first.h, sail: pace / first.c.speed }); }
  }
}
/** Heave to where they are. */
export function orderStop(b: Battle, lines: Line[]): void {
  for (const l of lines) { fresh(l); l.posted = true; for (const o of liveIn(b, l)) o.order = { k: 'stop' }; }
}
/** Attack in line: the leader takes the line past the enemy, guns bearing. */
export function orderAttack(b: Battle, lines: Line[], prey: Ship): void {
  for (const l of lines) {
    fresh(l);
    l.form = 'astern'; l.prey = prey.id; l.think = 0;
    for (const o of liveIn(b, l)) o.focus = prey.id;
  }
}
/** Change formation under way: form up a little ahead of the leader. */
export function reform(b: Battle, l: Line, form: Formation): void {
  l.form = form;
  const ships = liveIn(b, l), first = ships[0];
  if (!first || b.phase !== 'fight' || l.free) return;
  orderTo(b, [l], { x: first.x + Math.sin(first.h) * 130, z: first.z + Math.cos(first.h) * 130 });
}

/** The point `back` metres behind the front of a path, newest point first, and the way it runs there. */
export function behind(path: Spot[], back: number): { x: number; z: number; h: number } {
  let left = back;
  for (let i = 1; i < path.length; i++) {
    const p = path[i - 1], q = path[i], d = dist(p, q);
    if (d >= left && d > 0) return { x: p.x + (q.x - p.x) * left / d, z: p.z + (q.z - p.z) * left / d, h: bearing(q, p) };
    left -= d;
  }
  const end = path[path.length - 1], h = path.length > 1 ? bearing(end, path[path.length - 2]) : 0;
  return { x: end.x - Math.sin(h) * left, z: end.z - Math.cos(h) * left, h };
}
/** Followers sail in the leader's wake, each at her distance behind him. */
export function keepLine(b: Battle, l: Line): void {
  const line = steady(b, l), first = line[0];
  if (!first) return;
  if (first.id !== l.leader) {
    // The next ship leads on along the same path; one who fell out rejoins at the tail.
    if (l.wake.length) {
      const near = l.wake.reduce((k, p, i) => (dist(p, first) < dist(l.wake[k], first) ? i : k), 0);
      l.wake = l.wake.slice(near);
      l.ids = [...line.map(o => o.id), ...l.ids.filter(i => !line.some(o => o.id === i))];
    }
    if (first.order.k === 'line') first.order = l.goal ?? { k: 'head', h: first.h, sail: CRUISE };
    l.leader = first.id;
  }
  if (!l.wake.length) l.wake = line.map(o => ({ x: o.x, z: o.z }));
  if (dist(l.wake[0], first) > 5) l.wake.unshift({ x: first.x, z: first.z });
  if (l.wake.length > 160) l.wake.length = 160;
  const path = [{ x: first.x, z: first.z }, ...l.wake], resting = first.order.k === 'stop' && first.v < 1.2;
  let back = 0;
  for (let i = 1; i < line.length; i++) {
    const o = line[i];
    back += spacing(line[i - 1], o);
    const place = behind(path, back), aim = behind(path, Math.max(0, back - 26));
    const ahead = (place.x - o.x) * Math.sin(o.h) + (place.z - o.z) * Math.cos(o.h), d = dist(o, place);
    o.order = resting && d < 18 ? { k: 'line', len: 30, h: place.h, sail: 0 }
      : { k: 'line', len: Math.max(30, d), h: bearing(o, aim), sail: clamp(first.v / o.c.speed + ahead / 45, ahead < -12 ? 0 : .08, 1) };
  }
}
/** Ships side by side wait for the last to arrive, then sail on together. */
export function keepAbreast(b: Battle, l: Line): void {
  const line = steady(b, l);
  if (line.length < 2 || !line.every(o => o.order.k === 'stop' && o.order.h !== undefined)) return;
  const pace = slowest(line) * CRUISE;
  for (const o of line) if (o.order.k === 'stop') o.order = { k: 'head', h: o.order.h!, sail: pace / o.c.speed };
}
