// Picking an army: the rules, a checker for any choice, and the computer's
// shopping. Pure and random-free, so the same input always buys the same army.

import type { ArmyId, ArmyList, ArmyUnit, UnitRole } from './types.ts';

export const ARMY_RULES = { budget: 1800, maxUnits: 16, maxGuns: 3, firstYear: 1776, lastYear: 1781 } as const;

/** Unit key -> how many. The general is free and always added, so never listed. */
export type ArmyPick = Record<string, number>;

export interface PickOptions {
  year: number;
  budget?: number;
  /** Allow troops that never came to America. */
  europe?: boolean;
  /** The enemy, for units that would not fight them. */
  against?: ArmyId;
}

/** Units this army can field that year, without the general. */
export function availableUnits(army: ArmyList, { year, europe = false, against }: PickOptions): ArmyUnit[] {
  if (year < army.from) return [];
  return army.units.filter(u => u.role !== 'general' && u.from <= year && (europe || !u.europeOnly)
    && !(against && u.notAgainst.includes(against)));
}

export function pickCost(army: ArmyList, pick: ArmyPick): number {
  return army.units.reduce((sum, u) => sum + u.cost * (pick[u.key] || 0), 0);
}

/** Every rule the pick breaks, in plain words. Empty = a legal army.
 *  Units include the general, as in the custom battle today. */
export function checkArmy(army: ArmyList, pick: ArmyPick, opt: PickOptions): string[] {
  const out: string[] = [];
  if (!Number.isInteger(opt.year) || year(opt) !== opt.year) out.push(`Pick a year from ${ARMY_RULES.firstYear} to ${ARMY_RULES.lastYear}.`);
  if (opt.year < army.from) out.push(`${army.name} joins the war in ${army.from}.`);
  const open = new Set(availableUnits(army, opt).map(u => u.key));
  let count = 0, guns = 0;
  for (const [key, n] of Object.entries(pick)) {
    if (!Number.isInteger(n) || n < 0) { out.push(`${key}: the number must be a whole number, 0 or more.`); continue; }
    if (n === 0) continue;
    const u = army.units.find(x => x.key === key);
    if (!u) { out.push(`${key} is not in the ${army.name} list.`); continue; }
    if (u.role === 'general') { out.push('The general is free and added for you.'); continue; }
    if (opt.year >= army.from && !open.has(key))
      out.push(u.from > opt.year ? `${u.def.name}: from ${u.from}.`
        : u.europeOnly && !opt.europe ? `${u.def.name} never came to America.`
          : `${u.def.name} will not fight this enemy.`);
    if (u.limit && n > u.limit) out.push(`${u.def.name}: at most ${u.limit}.`);
    count += n;
    if (u.role === 'guns') guns += n;
  }
  if (count === 0) out.push('Pick at least one unit.');
  if (count + 1 > ARMY_RULES.maxUnits) out.push(`At most ${ARMY_RULES.maxUnits} units, with the general.`);
  if (guns > ARMY_RULES.maxGuns) out.push(`At most ${ARMY_RULES.maxGuns} batteries of guns.`);
  const budget = opt.budget ?? ARMY_RULES.budget, cost = pickCost(army, pick);
  if (cost > budget) out.push(`${cost} points is over the ${budget} budget.`);
  return out;
}
const year = (o: PickOptions) => Math.min(ARMY_RULES.lastYear, Math.max(ARMY_RULES.firstYear, o.year));

// Mostly line, then light troops, guns and cavalry in small numbers. An army
// without a kind of troops buys its main fighters instead.
const SHOPPING: UnitRole[] = [
  'infantry', 'infantry', 'light', 'guns', 'infantry', 'cavalry', 'infantry', 'infantry',
  'light', 'guns', 'infantry', 'infantry', 'cavalry', 'infantry', 'light',
];

/** The computer's army: a sensible mix, inside every rule, close to budget. */
export function buyArmy(army: ArmyList, opt: PickOptions): ArmyPick {
  const budget = opt.budget ?? ARMY_RULES.budget;
  const units = availableUnits(army, opt);
  const main: UnitRole = units.some(u => u.role === 'infantry') ? 'infantry' : 'light';
  const has = new Set(units.map(u => u.role));
  const firstOpen = (r: UnitRole) => units.find(u => u.role === r && !u.limit);
  // The army's staple is bought most, its other common troops half as often,
  // and limited units one at a time.
  const weight = (u: ArmyUnit) => (u.limit ? 1 : u === firstOpen(u.role) ? 4 : 2);
  const pick: ArmyPick = {};
  let spent = 0, count = 0, guns = 0;
  const buy = (role: UnitRole): boolean => {
    if (role === 'guns' && guns >= ARMY_RULES.maxGuns) return false;
    const u = units
      .filter(x => x.role === role && spent + x.cost <= budget && (!x.limit || (pick[x.key] || 0) < x.limit))
      .map(x => ({ x, s: ((pick[x.key] || 0) + 1) / weight(x) }))
      .sort((p, q) => p.s - q.s)[0]?.x;
    if (!u) return false;
    pick[u.key] = (pick[u.key] || 0) + 1;
    spent += u.cost; count++;
    if (role === 'guns') guns++;
    return true;
  };
  const room = () => count + 1 < ARMY_RULES.maxUnits;
  for (const r of SHOPPING) if (room()) buy(has.has(r) ? r : main);
  // Spend what is left on the main fighters, then on whatever still fits.
  while (room() && (buy(main) || buy('light') || buy('cavalry')));
  return pick;
}
