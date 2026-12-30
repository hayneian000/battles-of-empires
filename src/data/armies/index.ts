// Army lists for the American war, 1776 to 1781 (#33, part 1 of 2).
//
// Data and pure helpers only. Nothing in the game reads this folder yet, so
// battles are unchanged. Part 2 registers the units in UNITS / WEAPONS /
// ARTILLERY and adds the picker to the custom battle screen.
//
// Numbers come from history and our own test battles, not from another game.
// Prices are first guesses: settle them after #17 and #18, with the scorer.

import type { UnitDef } from '../types.ts';
import { BRITAIN } from './britain.ts';
import { CHEROKEE } from './cherokee.ts';
import { FRANCE } from './france.ts';
import { GERMAN } from './german.ts';
import { SIX_NATIONS } from './sixNations.ts';
import type { ArmyId, ArmyList, ArmyUnit } from './types.ts';
import { UNITED_STATES } from './unitedStates.ts';

export type { ArmyId, ArmyList, ArmyUnit, UnitRole } from './types.ts';
export { ARMY_GUNS, ARMY_WEAPONS } from './weapons.ts';
export { ARMY_RULES, buyArmy, checkArmy, type ArmyPick } from './choose.ts';
export { deployArmy } from './deploy.ts';

export const ARMIES: Record<ArmyId, ArmyList> = {
  us: UNITED_STATES, britain: BRITAIN, german: GERMAN, france: FRANCE,
  sixNations: SIX_NATIONS, cherokee: CHEROKEE,
};

export const ARMY_UNITS: Record<string, ArmyUnit> = Object.fromEntries(
  Object.values(ARMIES).flatMap(a => a.units.map(u => [u.key, u])));

/** The same units as plain UnitDefs, ready to merge into UNITS. */
export const ARMY_UNIT_DEFS: Record<string, UnitDef> = Object.fromEntries(
  Object.values(ARMY_UNITS).map(u => [u.key, u.def]));
