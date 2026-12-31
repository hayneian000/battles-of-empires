// Cherokee. Fast fighters in open order, more rifles. No cavalry or guns, by design. Unit
// names, roles and dress still need an advisor from the nation: coat is a plain
// placeholder.

import { armyUnit, OPEN_ORDER } from './define.ts';
import type { ArmyList } from './types.ts';

export const CHEROKEE: ArmyList = {
  id: 'cherokee', name: 'Cherokee', from: 1776, color: 0xb0782e,
  units: [
    armyUnit({ key: 'ckWarrior', name: 'Warriors', role: 'light', cost: 130, men: 48, morale: 72, melee: 1.2, charge: .95, speed: 2,
      missile: 'tradeMusket', formations: OPEN_ORDER, hat: 'none', coat: 0xb09a78,
      dress: 'To be researched with the nation.',
      note: 'Main fighting force.' }),
    armyUnit({ key: 'ckTown', name: 'Town Defenders', role: 'light', cost: 125, men: 56, morale: 60, melee: 1, charge: .7, speed: 1.8,
      missile: 'tradeMusket', formations: OPEN_ORDER, hat: 'none', coat: 0xb09a78,
      dress: 'To be researched with the nation.',
      note: 'Stronger near their own towns.' }),
    armyUnit({ key: 'ckCanoe', name: 'Dragging Canoe\'s Followers', role: 'light', cost: 145, men: 44, morale: 83, melee: 1.35, charge: 1.05, speed: 2,
      missile: 'tradeMusket', limit: 2, formations: OPEN_ORDER, hat: 'none', coat: 0xb09a78,
      dress: 'To be researched with the nation.',
      note: 'Those who refused to make peace.' }),
    armyUnit({ key: 'ckHunter', name: 'Hunters with Rifles', role: 'light', cost: 110, men: 36, morale: 72, melee: .9, charge: .7, speed: 1.95,
      missile: 'rifleAmerican', limit: 3, formations: OPEN_ORDER, hat: 'none', weapon: 'rifle', coat: 0xb09a78,
      dress: 'To be researched with the nation.',
      note: 'Long shots from high ground.' }),
    armyUnit({ key: 'ckScout', name: 'Scouts', role: 'light', cost: 70, men: 28, morale: 74, melee: 1, charge: .7, speed: 2.15,
      missile: 'tradeMusket', limit: 2, formations: OPEN_ORDER, hat: 'none', coat: 0xb09a78,
      dress: 'To be researched with the nation.',
      note: 'Find paths and enemies first.' }),
    armyUnit({ key: 'ckLeader', name: 'War Leader and Followers', role: 'general', cost: 0, men: 20, morale: 89, melee: 1.3, charge: 1, speed: 2,
      missile: 'tradeMusket', limit: 1, formations: OPEN_ORDER, mounted: false, hat: 'none', weapon: 'musket', coat: 0xb09a78,
      dress: 'To be researched with the nation.',
      note: 'On foot, stays with his men.' }),
  ],
};
