// Authoring helper for the army lists: one short row per unit.

import { unit } from '../define.ts';
import type { UnitDef } from '../types.ts';
import type { ArmyUnit, UnitRole } from './types.ts';

type Row = Pick<UnitDef, 'name' | 'men' | 'morale' | 'melee' | 'charge' | 'speed' | 'coat' | 'note'>
  & Partial<Pick<UnitDef, 'missile' | 'artillery' | 'formations' | 'hat' | 'hatColor' | 'legs' | 'weapon' | 'mounted'>>
  & Pick<ArmyUnit, 'key' | 'role' | 'cost' | 'dress'>
  & Partial<Pick<ArmyUnit, 'limit' | 'from' | 'europeOnly' | 'notAgainst'>>;

const LINE = ['line', 'column', 'square', 'loose'];
const FORMATIONS: Record<UnitRole, string[]> = {
  infantry: LINE,
  light: ['loose', 'line', 'column'],
  cavalry: ['line', 'column', 'wedge'],
  guns: ['line'],
  general: ['line', 'column'],
};

/** Formations for troops not drilled to form square. */
export const NO_SQUARE = ['line', 'column', 'loose'];
/** Formations for fighters who work in open order. */
export const OPEN_ORDER = ['loose', 'line'];

/** quality is 1 for everyone: drill lives in the weapon row (reload, spread)
 *  and nerve in morale. There is no separate discipline number. */
export function armyUnit(r: Row): ArmyUnit {
  const { key, role, cost, dress, limit = 0, from = 1776, europeOnly = false, notAgainst = [], ...d } = r;
  const mounted = d.mounted ?? (role === 'cavalry' || role === 'general');
  const def = unit({
    quality: 1, armor: .05, legs: 0xe8e2d2, hat: 'tricorn', hatColor: 0x1e1a16,
    weapon: role === 'infantry' || role === 'light' ? 'musket' : 'sword',
    formations: FORMATIONS[role],
    ...d,
    ...(mounted ? { mounted: true, horseColor: 0x4a3626 } : { mounted: undefined }),
    ...(role === 'general' ? { general: true } : {}),
  });
  if (!mounted) delete def.mounted;
  return { key, role, cost, limit, from, europeOnly, notAgainst, dress, def };
}
