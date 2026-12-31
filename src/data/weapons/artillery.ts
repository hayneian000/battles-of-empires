// Artillery definitions.
// Code-split phase 2 (CODE_SPLIT_SCOPE.md 3.4): moved verbatim from the
// pre-split data files; values unchanged (tests/data-snapshot.json).

import { ARMY_GUNS } from '../armies/weapons.ts';
import type { ArtilleryDef } from '../types.ts';

export const ARTILLERY: Record<string, ArtilleryDef> = {
  ballista: { name:'Ballistae', range:260, reload:16, speed:78, guns:3, canisterRange:0, bolt:true, note:'Roman torsion engines hurling heavy bolts. Pick off men and smash timber.' },
  scorpion: { name:'Scorpiones', range:220, reload:11, speed:85, guns:3, canisterRange:0, bolt:true, note:'Light Roman bolt-shooters, accurate against individuals and crews.' },
  bombard:  { name:'Bombards', range:300, reload:46, speed:52, guns:2, canisterRange:0, bolt:false, note:'Early gunpowder bombards. Slow, inaccurate, morale-shaking.' },
  cannon1700:{ name:'12-pounder guns', range:520, reload:38, speed:95, guns:4, canisterRange:110, bolt:false, note:'Smoothbore field guns. Round shot bounces through ranks; canister shreds at close range.' },
  cannon1877:{ name:'Field guns (1877)', range:700, reload:20, speed:150, guns:4, canisterRange:140, bolt:false, note:'Rifled breech-loading field artillery. Long-ranged and accurate.' },
  ...ARMY_GUNS,
};
