// Merged unit table. Merge order = pre-split order (data.ts rows, then western medieval appended by the old core.ts Object.assign), so builder/menu iteration order is unchanged.
// Code-split phase 2 (CODE_SPLIT_SCOPE.md 3.4): moved verbatim from the
// pre-split data files; values unchanged (tests/data-snapshot.json).

import { DEPTH_UNITS } from './depth.ts';
import { GUNPOWDER_UNITS } from './gunpowder.ts';
import { MEDIEVAL_UNITS } from './medieval.ts';
import { ROMAN_UNITS } from './roman.ts';
import { WESTERN_MEDIEVAL_UNITS } from './western-medieval.ts';
import type { UnitDef } from '../types.ts';

export const UNITS: Record<string, UnitDef> = {
  ...ROMAN_UNITS, ...MEDIEVAL_UNITS, ...GUNPOWDER_UNITS, ...DEPTH_UNITS, ...WESTERN_MEDIEVAL_UNITS,
};
