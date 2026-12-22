// Weapons: medieval era.
// Code-split phase 2 (CODE_SPLIT_SCOPE.md 3.4): moved verbatim from the
// pre-split data files; values unchanged (tests/data-snapshot.json).

import type { WeaponDef } from '../types.ts';

export const MEDIEVAL_WEAPONS: Record<string, WeaponDef> = {
  bow:        { name:'War bow', range:165, reload:6, sigma:1.15, penetration:.35, arc:1, speed:52, ammo:24, smoke:0, note:'Arcing arrow fire. Weak against good armor and big shields, deadly to exposed men.' },
  compositeBow:{ name:'Composite bow', range:180, reload:5, sigma:1.0, penetration:.42, arc:1, speed:58, ammo:26, smoke:0, note:'Short, powerful recurved bow of the steppe and Ottoman horse archers.' },
  crossbow:   { name:'Crossbow', range:150, reload:14, sigma:.55, penetration:.8, arc:.35, speed:70, ammo:20, smoke:0, note:'Slow to span, but punches through mail and plate.' },
};
