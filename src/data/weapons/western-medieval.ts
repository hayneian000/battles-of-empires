// Weapons: western medieval (longbow/arbalest).
// Code-split phase 2 (CODE_SPLIT_SCOPE.md 3.4): moved verbatim from the
// pre-split data files; values unchanged (tests/data-snapshot.json).

import type { WeaponDef } from '../types.ts';

// ---------------------------------------------------------------- weapons
export const WESTERN_MEDIEVAL_WEAPONS: Record<string, WeaponDef> = {
  longbow: { name: 'Longbow', range: 210, reload: 5.5, sigma: 1.05, penetration: .55, arc: 1, speed: 58, ammo: 34, smoke: 0,
    note: 'Welsh/English longbow. Outranges the war bow, shoots more than three times as fast as a crossbow, and kills horses and unarmoured men in storms; good plate mostly turns it, which is why stakes and mud matter.' },
  arbalest: { name: 'Arbalest', range: 165, reload: 16, sigma: .5, penetration: .85, arc: .35, speed: 76, ammo: 18, smoke: 0,
    note: 'Steel-prod crossbow of professional Genoese companies. Slow to span with windlass and stirrup, murderous through mail at moderate range.' },
  // No pike WeaponDef: a pike is a melee weapon, and WeaponDef is the
  // missile table. Schiltron spearmen carry weapon:'pike' (melee
  // model in ballistics.ts, visual in art/equipment.ts).
};
