// deploy.ts - deployment rules for the sea battle: where ships may start and
// the lines both fleets start in. No drawing.
import type { Team } from './data.ts';
import { clamp, dist, wrap, type Battle, type Ship } from './battle.ts';
import { autoLines, linePoses, linesOf, shift, shipsIn, type Pose } from './lines.ts';

export type Problem = '' | 'zone' | 'land' | 'shoal' | 'crowded';
export const PROBLEM_TEXT: Record<Exclude<Problem, ''>, string> = {
  zone: 'That line does not fit in the gold zone',
  land: 'No ship can start on land',
  shoal: 'Too shallow there for your big ships',
  crowded: 'Too close to another ship',
};
export const MIN_GAP = 28;

export function inZone(b: Battle, team: Team, x: number, z: number): boolean {
  const { halfWidth, near, far } = b.map.zone, d = team ? z : -z, slack = 1e-6;
  return Math.abs(x) <= halfWidth + slack && d >= near - slack && d <= far + slack && Math.hypot(x, z) <= b.map.bound;
}
/** Why a ship cannot start here, ignoring the ships in `moving`. */
export function problemAt(b: Battle, o: Ship, p: { x: number; z: number }, moving: Ship[] = [o]): Problem {
  if (b.map.islands.some(c => dist(c, p) < c.r + 12)) return 'land';
  if (o.c.deep && b.map.shoals.some(c => dist(c, p) < c.r + 4)) return 'shoal';
  if (!inZone(b, o.team, p.x, p.z)) return 'zone';
  if (b.ships.some(f => !moving.includes(f) && dist(f, p) < MIN_GAP)) return 'crowded';
  return '';
}
export function problemWith(b: Battle, poses: Pose[]): Problem {
  const moving = poses.map(p => p.o);
  for (const p of poses) { const why = problemAt(b, p.o, p, moving); if (why) return why; }
  return '';
}
/** Slide a whole group back inside the zone, so it runs along the edge instead of sticking. */
export function intoZone(b: Battle, poses: Pose[]): Pose[] {
  if (!poses.length) return poses;
  const { halfWidth, near, far } = b.map.zone, s = poses[0].o.team ? 1 : -1;
  const xs = poses.map(p => p.x), ds = poses.map(p => p.z * s), x0 = Math.min(...xs), x1 = Math.max(...xs), d0 = Math.min(...ds), d1 = Math.max(...ds);
  // Too long to fit stays as drawn, and is refused with a reason.
  const dx = x1 - x0 > 2 * halfWidth ? 0 : clamp(0, -halfWidth - x0, halfWidth - x1);
  const dd = d1 - d0 > far - near ? 0 : clamp(0, near - d0, far - d1);
  return shift(poses, dx, dd * s);
}
/**
 * The nearest free water for a whole group: into the zone, then out in
 * rings until nothing is in the way. Unchanged if there is no room close by.
 */
export function makeRoom(b: Battle, poses: Pose[]): Pose[] {
  const start = intoZone(b, poses);
  if (!problemWith(b, start)) return start;
  for (let r = 12; r <= 216; r += 12) for (let i = 0; i < 16; i++) {
    const a = i * Math.PI / 8, tried = intoZone(b, shift(start, Math.sin(a) * r, Math.cos(a) * r));
    if (!problemWith(b, tried)) return tried;
  }
  return start;
}
/** Move all of them, or none and say why. */
export function place(b: Battle, poses: Pose[]): Problem {
  if (b.phase !== 'deploy') return 'zone';
  const why = problemWith(b, poses);
  if (!why) for (const { o, x, z, h } of poses) { o.x = x; o.z = z; o.h = wrap(h); }
  return why;
}

/** The standard start: lines astern side by side, big ships in the middle. */
export function resetFleet(b: Battle, team: Team): void {
  if (b.phase !== 'deploy') return;
  autoLines(b, team);
  const lines = linesOf(b, team), s = team ? 1 : -1, { halfWidth, near, far } = b.map.zone;
  const gap = Math.min(125, 2 * (halfWidth - 20) / Math.max(1, lines.length - 1));
  lines.forEach((l, i) => {
    // 0, +1, -1, +2, -2 ... out from the middle
    const place = (i % 2 ? 1 : -1) * Math.ceil(i / 2) + (lines.length % 2 ? 0 : -.5), ships = shipsIn(b, l), h = team ? Math.PI : 0;
    const flat = linePoses(ships, 'astern', 0, 0, h), deep = Math.abs(flat[flat.length - 1].z);
    const front = Math.min(near + 60, far - deep);
    for (const p of shift(flat, place * gap, front * s)) { p.o.x = p.x; p.o.z = p.z; p.o.h = p.h; }
  });
}
/** The enemy admiral deploys first, in one of three ways picked by the seed. */
export function deployEnemy(b: Battle): number {
  resetFleet(b, 1);
  const plan = Math.floor(b.rnd() * 3), hw = b.map.zone.halfWidth; // 0 as it is, 1 mirrored, 2 weighted to one side
  for (const o of b.ships) if (o.team && plan) o.x = plan === 1 ? -o.x : o.x * .8 + hw * .2;
  return plan;
}
export function beginBattle(b: Battle): boolean {
  if (b.phase !== 'deploy') return false;
  b.phase = 'fight';
  return true;
}
