// Army lists for the American war, 1776 to 1781 (#33).
//
// The units, weapons and guns are merged into the gunpowder-era tables
// (units/gunpowder.ts, weapons/). The picker on the custom battle screen is
// src/army-picker.ts.
//
// Numbers come from history and our own test battles, not from another game.
// Prices are first guesses: settle them after #17 and #18, with the scorer.

import { BRITAIN } from './britain.ts';
import { CHEROKEE } from './cherokee.ts';
import { FRANCE } from './france.ts';
import { GERMAN } from './german.ts';
import { SIX_NATIONS } from './sixNations.ts';
import { deployArmy } from './deploy.ts';
import { buyArmy, pickCost, type ArmyPick } from './choose.ts';
import type { ScenarioDef, UnitDef } from '../types.ts';
import type { ArmyId, ArmyList, ArmyUnit } from './types.ts';
import { UNITED_STATES } from './unitedStates.ts';

export type { ArmyId, ArmyList, ArmyUnit, UnitRole } from './types.ts';
export { ARMY_GUNS, ARMY_WEAPONS } from './weapons.ts';
export { ARMY_RULES, availableUnits, buyArmy, checkArmy, pickCost, type ArmyPick, type PickOptions } from './choose.ts';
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

/** Smallest army the computer brings, so it always has someone to fight with. */
const MIN_BUDGET = 300;

export interface ArmyBattle {
  mine: ArmyId; enemy: ArmyId; year: number;
  pick: ArmyPick;
  /** Men per unit: army size for both, and difficulty for the enemy. */
  scale?: number; enemyScale?: number;
}

/** The custom battlefield with two chosen armies on it. The computer spends
 *  about as many points as the player did. Both side colours differ, even when
 *  an army fights itself. */
export function armyBattle(base: ScenarioDef, b: ArmyBattle): ScenarioDef {
  const mine = ARMIES[b.mine], enemy = ARMIES[b.enemy], scale = b.scale ?? 1;
  const budget = Math.max(MIN_BUDGET, pickCost(mine, b.pick));
  const enemyPick = buyArmy(enemy, { year: b.year, budget, against: b.mine });
  return {
    ...base,
    title: `Custom Battle: ${mine.name} against ${enemy.name}`, year: String(b.year),
    factionA: mine.name, factionB: enemy.name,
    // No doctrine bonuses: these ids have no entry in FACTION_TRAITS.
    factionIds: { a: `war:${b.mine}`, b: `war:${b.enemy}` },
    colorA: mine.color, colorB: b.mine === b.enemy ? 0xf2ead2 : enemy.color,
    units: [
      ...deployArmy(mine, b.pick, 'a').map(u => ({ ...u, scale })),
      ...deployArmy(enemy, enemyPick, 'b').map(u => ({ ...u, scale: scale * (b.enemyScale ?? 1) })),
    ],
  };
}
