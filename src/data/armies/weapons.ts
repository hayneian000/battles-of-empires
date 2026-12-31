// Weapons and guns only the American war armies use. Other fields match the
// 1700s musket and 12-pounder. Every gun still fires the same weight of shot in
// battle; the lighter ones have fewer guns, less reach and quicker crews.

import type { ArtilleryDef, WeaponDef } from '../types.ts';

export const ARMY_WEAPONS: Record<string, WeaponDef> = {
  musketBritish: { name: 'Musket, quick drill', range: 145, reload: 23, sigma: 1, penetration: .92, arc: 0, speed: 260, ammo: 16, smoke: 1, like: 'musket',
    note: 'Same musket as everyone, loaded faster by constant drill.' },
  musketMilitia: { name: 'Musket, little drill', range: 140, reload: 32, sigma: 1.2, penetration: .92, arc: 0, speed: 260, ammo: 16, smoke: 1, like: 'musket',
    note: 'Little practice: slow to load and wide of the mark.' },
  rifleAmerican: { name: 'Long rifle', range: 230, reload: 50, sigma: .6, penetration: .92, arc: 0, speed: 260, ammo: 16, smoke: 1, like: 'musket',
    note: 'Reaches far beyond a musket, but takes twice as long to load.' },
  rifleJager: { name: 'Jäger rifle', range: 200, reload: 42, sigma: .65, penetration: .92, arc: 0, speed: 260, ammo: 16, smoke: 1, like: 'musket',
    note: 'Shorter hunting rifle: quicker to load than the American one, less reach.' },
  tradeMusket: { name: 'Trade musket', range: 130, reload: 29, sigma: 1.05, penetration: .92, arc: 0, speed: 260, ammo: 16, smoke: 1, like: 'musket',
    note: 'Light trade gun. Best close in.' },
  carbine: { name: 'Carbine', range: 90, reload: 34, sigma: 1.25, penetration: .92, arc: 0, speed: 260, ammo: 10, smoke: 1, like: 'musket',
    note: 'Short cavalry musket for a few shots before closing.' },
};

export const ARMY_GUNS: Record<string, ArtilleryDef> = {
  gun3: { name: '3-pounders', range: 380, reload: 28, speed: 95, guns: 3, canisterRange: 90, bolt: false,
    note: 'Light enough to keep up with infantry.' },
  gun4: { name: '4-pounders', range: 410, reload: 28, speed: 95, guns: 3, canisterRange: 95, bolt: false,
    note: 'French light gun: a little more reach than a 3-pounder.' },
  gun6: { name: '6-pounders', range: 460, reload: 33, speed: 95, guns: 4, canisterRange: 105, bolt: false,
    note: 'The common field gun.' },
  gun8: { name: '8-pounders', range: 490, reload: 35, speed: 95, guns: 4, canisterRange: 108, bolt: false,
    note: 'French field gun with more reach than a 6-pounder.' },
};
