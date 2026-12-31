// Puts a picked army on the custom battlefield. Works from each unit's role,
// so a new unit never needs a special name to be placed properly.

import { N, S } from '../define.ts';
import type { AIPlan, Side, UnitSpawn } from '../types.ts';
import type { ArmyPick } from './choose.ts';
import type { ArmyList, ArmyUnit, UnitRole } from './types.ts';

const ROW = 5;            // regiments side by side
const GUN_X = [-58.5, 58.5, 19.5];   // in the gaps between regiments
const LIGHT_X = [-52, 52, 0, -104, 104];

/** Side a holds the south and faces north, side b the other way round.
 *  Skirmishers go in front, guns just ahead of the line, cavalry on the wings
 *  and the general at the back. */
export function deployArmy(army: ArmyList, pick: ArmyPick, side: Side): UnitSpawn[] {
  const dz = side === 'a' ? 1 : -1, facing = side === 'a' ? N : S;
  const linePlan: AIPlan = side === 'a' ? 'hold' : 'advance';
  const chosen: ArmyUnit[] = army.units
    .filter(u => u.role !== 'general')
    .flatMap(u => Array<ArmyUnit>(pick[u.key] || 0).fill(u));
  const rows = Math.ceil(chosen.filter(u => u.role === 'infantry').length / ROW);
  const hasGuns = chosen.some(u => u.role === 'guns');
  const seen: Record<UnitRole, number> = { infantry: 0, light: 0, cavalry: 0, guns: 0, general: 0 };
  let back = rows * 20;   // how deep the army stands, for the general
  /** back is metres behind the front line; negative is in front of it. */
  const at = (u: ArmyUnit, x: number, behind: number, plan: AIPlan, extra: Partial<UnitSpawn> = {}): UnitSpawn =>
    ({ def: u.key, side, x, z: (92 + behind) * dz, facing, plan, ...extra });
  const out = chosen.map(u => {
    const i = seen[u.role]++;
    if (u.role === 'guns') return at(u, GUN_X[i % GUN_X.length], -10, 'hold');
    if (u.role === 'cavalry')
      return at(u, (i % 2 ? 1 : -1) * (Math.floor(i / 2) % 2 ? 155 : 125), 6 + Math.floor(i / 4) * 18, 'flank');
    if (u.role === 'light') {
      const r = Math.floor(i / ROW), x = LIGHT_X[i % ROW];
      if (r === 0) return at(u, x, -24, 'screen', { formation: 'loose' });
      // Behind the line, or, with no line, behind the first skirmishers and
      // clear of the guns that stand between.
      const behind = rows ? rows * 20 + (r - 1) * 18 : (hasGuns ? 10 : -6) + (r - 1) * 18;
      back = Math.max(back, behind + 18);
      return at(u, x, behind, linePlan, { formation: 'loose' });
    }
    return at(u, -78 + (i % ROW) * 39, Math.floor(i / ROW) * 20, linePlan);
  });
  const g = army.units.find(u => u.role === 'general')!;
  return [...out, at(g, 0, Math.max(36, back), 'reserve', { name: g.def.name, tag: 'general' })];
}
