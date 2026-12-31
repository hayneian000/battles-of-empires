// Six Nations. Fast fighters in open order. No cavalry or guns, by design. Unit names, roles
// and dress still need an advisor from the nations: coat is a plain placeholder.

import { armyUnit, OPEN_ORDER } from './define.ts';
import type { ArmyList } from './types.ts';

export const SIX_NATIONS: ArmyList = {
  id: 'sixNations', name: 'Six Nations', from: 1776, color: 0x8a5bb5,
  units: [
    armyUnit({ key: 'snWarrior', name: 'Warriors', role: 'light', cost: 135, men: 48, morale: 73, melee: 1.2, charge: .9, speed: 2,
      missile: 'tradeMusket', formations: OPEN_ORDER, hat: 'none', coat: 0xb9a27c,
      dress: 'To be researched with the nation.',
      note: 'Fast, loose, deadly at close range.' }),
    armyUnit({ key: 'snYoung', name: 'Young Men', role: 'light', cost: 125, men: 52, morale: 63, melee: 1.1, charge: .9, speed: 2.05,
      missile: 'tradeMusket', formations: OPEN_ORDER, hat: 'none', coat: 0xb9a27c,
      dress: 'To be researched with the nation.',
      note: 'Eager and cheap, leave early.' }),
    armyUnit({ key: 'snVeteran', name: 'Veteran Warriors', role: 'light', cost: 135, men: 40, morale: 84, melee: 1.4, charge: 1, speed: 2,
      missile: 'tradeMusket', limit: 3, formations: OPEN_ORDER, hat: 'none', coat: 0xb9a27c,
      dress: 'To be researched with the nation.',
      note: 'Closes the ambush.' }),
    armyUnit({ key: 'snRifle', name: 'Marksmen', role: 'light', cost: 110, men: 36, morale: 74, melee: .9, charge: .7, speed: 1.95,
      missile: 'rifleAmerican', limit: 2, formations: OPEN_ORDER, hat: 'none', weapon: 'rifle', coat: 0xb9a27c,
      dress: 'To be researched with the nation.',
      note: 'Pick off officers from cover.' }),
    armyUnit({ key: 'snScout', name: 'Scouts', role: 'light', cost: 75, men: 28, morale: 75, melee: 1, charge: .7, speed: 2.15,
      missile: 'tradeMusket', limit: 2, formations: OPEN_ORDER, hat: 'none', coat: 0xb9a27c,
      dress: 'To be researched with the nation.',
      note: 'Seen last, see first.' }),
    armyUnit({ key: 'snBrant', name: 'Brant\'s Volunteers', role: 'light', cost: 125, men: 44, morale: 78, melee: 1.1, charge: .8, speed: 1.95,
      missile: 'tradeMusket', limit: 1, from: 1777, notAgainst: ['britain', 'german'], formations: OPEN_ORDER, hat: 'none', coat: 0xb9a27c,
      dress: 'To be researched with the nation.',
      note: 'Mohawk and Loyalist volunteers together. British alliance only.' }),
    armyUnit({ key: 'snChief', name: 'War Leader and Followers', role: 'general', cost: 0, men: 20, morale: 90, melee: 1.3, charge: 1, speed: 2,
      missile: 'tradeMusket', limit: 1, formations: OPEN_ORDER, mounted: false, hat: 'none', weapon: 'musket', coat: 0xb9a27c,
      dress: 'To be researched with the nation.',
      note: 'On foot, stays with his men.' }),
  ],
};
