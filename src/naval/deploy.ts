// deploy.ts - deployment rules for the sea battle: where ships may start,
// and moving or turning whole squadrons or single ships. No drawing.
import { DEG, type Team } from './data.ts';
import { dist, wrap, type Battle, type Ship, type Squadron } from './battle.ts';
import { spacing } from './captains.ts';

export type Problem = '' | 'zone' | 'land' | 'shoal' | 'crowded';
export const PROBLEM_TEXT: Record<Exclude<Problem, ''>, string> = {
  zone: 'Keep your ships inside the gold zone',
  land: 'No ship can start on land',
  shoal: 'Too shallow there for your big ships',
  crowded: 'Too close to another ship',
};
interface Pose { x: number; z: number; h: number }
export const MIN_GAP = 30;

export function inZone(b: Battle, team: Team, x: number, z: number): boolean {
  const { halfWidth, near, far } = b.def.zone, d = team ? z : -z;
  return Math.abs(x) <= halfWidth && d >= near && d <= far && Math.hypot(x, z) <= b.map.bound;
}

/** Why a ship cannot start here, ignoring the ships in `moving`. */
export function problemAt(b: Battle, o: Ship, p: { x: number; z: number }, moving: Ship[] = [o]): Problem {
  if (b.map.islands.some(c => dist(c, p) < c.r + 12)) return 'land';
  if (o.c.deep && b.map.shoals.some(c => dist(c, p) < c.r + 4)) return 'shoal';
  if (!inZone(b, o.team, p.x, p.z)) return 'zone';
  if (b.ships.some(f => !f.battery && !moving.includes(f) && dist(f, p) < MIN_GAP)) return 'crowded';
  return '';
}

const shipsOf = (b: Battle, sq: Squadron): Ship[] => sq.ids.map(i => b.ships[i]);
/** The part of a squadron that moves together: ships placed alone stay put. */
export const inLine = (b: Battle, sq: Squadron): Ship[] => shipsOf(b, sq).filter(o => !o.solo);

/** Line astern behind the leader. */
function linePoses(line: Ship[], x: number, z: number, h: number): Pose[] {
  const out: Pose[] = [];
  line.forEach((o, i) => {
    if (i) { const g = spacing(line[i - 1], o); x -= Math.sin(h) * g; z -= Math.cos(h) * g; }
    out.push({ x, z, h });
  });
  return out;
}
function settle(o: Ship, p: Pose): void { o.x = p.x; o.z = p.z; o.h = wrap(p.h); }

/** Move all of them or none, and say why not. */
function place(b: Battle, moving: Ship[], poses: Pose[]): Problem {
  if (b.phase !== 'deploy') return 'zone';
  for (let i = 0; i < moving.length; i++) {
    const why = problemAt(b, moving[i], poses[i], moving);
    if (why) return why;
  }
  moving.forEach((o, i) => settle(o, poses[i]));
  return '';
}
export function placeSquadron(b: Battle, team: Team, index: number, x: number, z: number, h?: number): Problem {
  const line = inLine(b, b.squadrons[team][index]);
  return line.length ? place(b, line, linePoses(line, x, z, h ?? line[0].h)) : '';
}
/** Placing one ship of several takes it out of the line, as in battle. */
export function placeShip(b: Battle, o: Ship, x: number, z: number, h = o.h): Problem {
  const why = place(b, [o], [{ x, z, h }]);
  if (!why && b.squadrons[o.team][o.squadron].ids.length > 1) o.solo = true;
  return why;
}
/** Turn about the middle of the line, so it swings inside the zone. */
export function turnShips(b: Battle, line: Ship[], degrees: number): Problem {
  if (!line.length) return '';
  const h = line[0].h + degrees * DEG, a = line[0], z = line[line.length - 1];
  const flat = linePoses(line, 0, 0, h), end = flat[flat.length - 1];
  const x0 = (a.x + z.x) / 2 - end.x / 2, z0 = (a.z + z.z) / 2 - end.z / 2;
  return place(b, line, flat.map(p => ({ x: p.x + x0, z: p.z + z0, h })));
}

/** Put one fleet on its starting line. */
export function resetFleet(b: Battle, team: Team): void {
  if (b.phase !== 'deploy') return;
  const s = team ? -1 : 1;
  b.squadrons[team].forEach((sq, i) => {
    sq.free = false;
    const line = shipsOf(b, sq);
    for (const o of line) { o.solo = false; o.free = false; }
    linePoses(line, b.def.fleet[i].x * s, -b.def.front * s, team ? Math.PI : 0).forEach((p, k) => settle(line[k], p));
  });
}
/** The enemy admiral deploys first, in one of three ways picked by the seed. */
export function deployEnemy(b: Battle): number {
  resetFleet(b, 1);
  const plan = Math.floor(b.rnd() * 3); // 0 as drawn, 1 mirrored, 2 weighted to one side
  if (plan) for (const sq of b.squadrons[1]) for (const o of shipsOf(b, sq)) o.x = plan === 1 ? -o.x : o.x * .7 + 70;
  return plan;
}
export function beginBattle(b: Battle): boolean {
  if (b.phase !== 'deploy') return false;
  b.phase = 'fight';
  return true;
}
