// Small set-ups shared by the sea battle tests.
import { createBattle, stepBattle } from '../src/naval/battle.ts';
import { beginBattle, resetFleet } from '../src/naval/deploy.ts';

/** Nobody decides anything: ships hold their orders and guns still fire on their own. */
export const STILL = { think() {}, steer: (_, o, want) => want };
/** A battle in open water: no islands or shoals. Ships start far apart, guns held. */
export function open(mine, theirs, { seed = 5, map = 'strait' } = {}) {
  const b = createBattle({ map, seed, factions: ['britain', 'france'], fleets: [mine, theirs] });
  resetFleet(b, 0); resetFleet(b, 1); beginBattle(b);
  b.map = { ...b.map, islands: [], shoals: [] };
  b.ships.forEach((o, i) => Object.assign(o, { x: (o.team ? 500 : -500), z: -300 + i * 60, hold: true, aim: 0 }));
  return b;
}
/** Two ships side by side, `d` apart, the enemy to port of ours. Heading 0 lies alongside. */
export function duel({ d = 80, heading = 0, mine = 'britain-third', theirs = 'france-third', seed = 5 } = {}) {
  const b = open([mine], [theirs], { seed }), [o, e] = b.ships;
  Object.assign(o, { x: 0, z: 0, h: 0 }); Object.assign(e, { x: d, z: 0, h: heading });
  return { b, o, e };
}
export function run(b, seconds, minds = STILL) {
  const seen = [];
  for (let t = 0; t < seconds * 20 && b.phase === 'fight'; t++) { stepBattle(b, minds, 1 / 20); seen.push(...b.events.splice(0)); }
  return seen;
}
