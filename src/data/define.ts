// Battle/unit authoring helpers.
// Code-split phase 2 (CODE_SPLIT_SCOPE.md 3.4): moved verbatim from the
// pre-split data files; values unchanged (tests/data-snapshot.json).

import type { AIPlan, BattleDef, Side, UnitDef, UnitSpawn } from './types.ts';

/** Identity with typing: a battle file's default export. */
export function defineBattle(def: BattleDef): BattleDef { return def; }

// Compass facings (radians, 0 = north/-z, clockwise) + a row of spawns.
export const N = 0, S = Math.PI, E = Math.PI / 2, W = -Math.PI / 2;
export function line(def: string, side: Side, xs: number[], z: number, facing: number, plan: AIPlan, extra: Partial<UnitSpawn> = {}): UnitSpawn[] {
  return xs.map(x => ({ def, side, x, z, facing, plan, ...extra }));
}

const INF = ['line', 'column', 'loose'];
/** UnitDef with era-common defaults; era files override what differs. */
export function unit(d: Partial<UnitDef> & Pick<UnitDef, 'name' | 'coat' | 'note'>): UnitDef {
  return { men: 60, speed: 1.55, morale: 70, quality: 1, armor: .1, shield: 0, melee: 1, charge: .6,
    formations: INF, legs: 0xd8d2c0, hat: 'cap', hatColor: 0x333333, shieldType: 'none', shieldColor: 0x8a6d2f,
    weapon: 'spear', ...d } as UnitDef;
}
