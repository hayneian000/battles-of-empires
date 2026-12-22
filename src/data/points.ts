// Custom-battle points values.
// Code-split phase 2 (CODE_SPLIT_SCOPE.md 3.4): moved verbatim from the
// pre-split data files; values unchanged (tests/data-snapshot.json).

import type { UnitDef } from './types.ts';

// ------------------------------------------------------------------ points
// Custom-battle value per FACTIONS_UNITS.md:
//   value = men x (0.7 + quality) x (1 + armor), with missile / artillery /
//   mounted multipliers, rounded to 10s. Note the scale this produces:
//   a line unit lands near 120-220, so the doc's 1000-point budget buys
//   roughly 5-7 units, not a full 16. Coordinator may rescale the budget;
//   the formula and caps below are the doc's, unchanged.
export function unitValue(def: UnitDef): number {
  let v = def.men * (0.7 + def.quality) * (1 + def.armor);
  if (def.missile) v *= 1.25;
  if (def.artillery) v *= 1.6;
  if (def.mounted) v *= 1.35;
  if (def.general) v *= 1.5;
  return Math.max(10, Math.round(v / 10) * 10);
}

export const POINTS_BUDGET = 1000;

export const POINTS_MAX_UNITS = 16;

export const POINTS_MIN_GENERALS = 1;

export const POINTS_ARTILLERY_CAP = 3;

export const POINTS = {
  budget: POINTS_BUDGET,
  maxUnits: POINTS_MAX_UNITS,
  minGenerals: POINTS_MIN_GENERALS,
  artilleryCap: POINTS_ARTILLERY_CAP,
} as const;
