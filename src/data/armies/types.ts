// Shapes for the American war army lists (#33). See index.ts for how they fit
// together.

import type { UnitDef } from '../types.ts';

export type ArmyId = 'us' | 'britain' | 'german' | 'france' | 'sixNations' | 'cherokee';

/** What a unit is for. Placement and the computer's shopping both use this,
 *  never the unit's key. */
export type UnitRole = 'infantry' | 'light' | 'cavalry' | 'guns' | 'general';

export interface ArmyUnit {
  key: string;
  role: UnitRole;
  /** Points price. Set by hand: unitValue() ignores morale, melee and weapon. */
  cost: number;
  /** Most of this unit one army can take. 0 = no limit. */
  limit: number;
  /** First year it can be fielded. */
  from: number;
  /** True for troops that never came to America. Hidden unless asked for. */
  europeOnly: boolean;
  /** Enemies this unit would never fight. */
  notAgainst: ArmyId[];
  /** Dress in words, for the art job that follows. */
  dress: string;
  def: UnitDef;
}

export interface ArmyList {
  id: ArmyId;
  name: string;
  /** First year this army is in the war. */
  from: number;
  /** Side colour for rings, markers and the minimap. */
  color: number;
  /** Listed line first; the computer favours the earlier unlimited units. */
  units: ArmyUnit[];
}
