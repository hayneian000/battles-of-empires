// Weapons: ancient era.
// Code-split phase 2 (CODE_SPLIT_SCOPE.md 3.4): moved verbatim from the
// pre-split data files; values unchanged (tests/data-snapshot.json).

import type { WeaponDef } from '../types.ts';

export const ANCIENT_WEAPONS: Record<string, WeaponDef> = {
  pilum:      { name:'Pilum', range:32, reload:999, sigma:1.4, penetration:.75, arc:.55, speed:22, ammo:1, smoke:0, note:'Heavy Roman javelin, thrown once before the charge. Bends in shields.' },
  javelin:    { name:'Javelins', range:45, reload:7, sigma:1.5, penetration:.45, arc:.6, speed:26, ammo:8, smoke:0, note:'Skirmish javelins, harassment at short range.' },
};
