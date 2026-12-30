// Merged weapon tables (era files merged once, here - no core.ts Object.assign).
// Code-split phase 2 (CODE_SPLIT_SCOPE.md 3.4): moved verbatim from the
// pre-split data files; values unchanged (tests/data-snapshot.json).

import { ANCIENT_WEAPONS } from './ancient.ts';
import { GUNPOWDER_WEAPONS } from './gunpowder.ts';
import { MEDIEVAL_WEAPONS } from './medieval.ts';
import { WESTERN_MEDIEVAL_WEAPONS } from './western-medieval.ts';
import type { WeaponDef } from '../types.ts';

export { ARTILLERY } from './artillery.ts';
export const WEAPONS: Record<string, WeaponDef> = {
  ...ANCIENT_WEAPONS, ...MEDIEVAL_WEAPONS, ...GUNPOWDER_WEAPONS, ...WESTERN_MEDIEVAL_WEAPONS,
};

/** Braced formations hold their facing: a square/schiltron/shieldwall/
 *  testudo does not twist to chase the nearest enemy or an attack target
 *  (Ian: "squares twist a bit" under cavalry). Facing changes only on an
 *  ordered move (turn while marching / ordered destFacing) or a formation
 *  change re-dress. Routing still turns to flee. */
export function bracedFormation(f: string): boolean {
  return f === 'square' || f === 'schiltron' || f === 'shieldwall' || f === 'testudo';
}

/** The weapon whose drill, ranks and model this one shares: itself, unless its
 *  row says otherwise. Rules that care about the kind of weapon use this. */
export function weaponKind(key: string): string { return WEAPONS[key]?.like ?? key; }
