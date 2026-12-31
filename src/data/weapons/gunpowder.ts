// Weapons: gunpowder era.
// Code-split phase 2 (CODE_SPLIT_SCOPE.md 3.4): moved verbatim from the
// pre-split data files; values unchanged (tests/data-snapshot.json).

import { ARMY_WEAPONS } from '../armies/weapons.ts';
import type { WeaponDef } from '../types.ts';

export const GUNPOWDER_WEAPONS: Record<string, WeaponDef> = {
  handgun:    { name:'Handgun', range:80, reload:36, sigma:1.7, penetration:.85, arc:0, speed:180, ammo:10, smoke:.8, note:'Early hand cannon on a tiller. Terrifying noise, wild accuracy.' },
  arquebus:   { name:'Arquebus', range:115, reload:32, sigma:1.25, penetration:.9, arc:0, speed:220, ammo:14, smoke:1, note:'Matchlock arquebus. Slow, smoky, lethal through armor.' },
  musket:     { name:'Smoothbore musket', range:145, reload:26, sigma:1, penetration:.92, arc:0, speed:260, ammo:16, smoke:1, note:'Flintlock musket. Volleys at 60-90m decide 1700s battles.' },
  rifle1877:  { name:'Breech-loading rifle', range:340, reload:7.5, sigma:.52, penetration:.95, arc:0, speed:380, ammo:40, smoke:.55, note:'1877 breechloader (Peabody / Martini type). Accurate at ranges muskets could not reach.' },
  ...ARMY_WEAPONS,
};
