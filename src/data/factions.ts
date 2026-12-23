// Faction doctrine traits + non-battle faction ids.
// Code-split phase 2 (CODE_SPLIT_SCOPE.md 3.4): moved verbatim from the
// pre-split data files; values unchanged (tests/data-snapshot.json).

import type { FactionTraits } from './types.ts';

export const FACTION_TRAITS: Record<string, FactionTraits> = {
  rome: { name: 'Roman Empire', traits: [
    { label: 'Discipline', detail: 'Rout threshold -8 morale; formation changes 30% faster. Counter: falx/AP, flank, fatigue.', mods: { routThreshold: -8, formationMult: .7 } },
    { label: 'Engineering', detail: 'Artillery reload -10%; testudo/shieldwall cover +5%.', mods: { reloadMult: .9, coverMult: 1.05 } },
  ] },
  dacia: { name: 'Dacian Kingdom', traits: [
    { label: 'Falx terror', detail: 'Falxmen melee vs armoured +25% (armour-piercing), fear shock on charge. Counter: artillery, testudo advance.', mods: { meleeMult: 1.25 } },
    { label: 'Home heights', detail: 'Missile quality +10% on elevation or in a fortress.', mods: { missileQuality: 1.1 } },
  ] },
  wallachia: { name: 'Wallachia', traits: [
    { label: 'Terrain craft', detail: 'Woods/marsh movement penalty halved; hidden units reveal 20% closer. Counter: open ground, Ottoman mass.', mods: { terrainMult: .5, revealMult: .8 } },
    { label: 'Boyar strike', detail: 'Boyar charge +10% from flank or rear; rout threshold -8 (raiders and ambushers stay in the fight).', mods: { chargeMult: 1.1, routThreshold: -8 } },
  ] },
  hungary: { name: 'Kingdom of Hungary', traits: [
    { label: 'Knightly shock', detail: 'Knight charge +10% on open, flat ground. Counter: pass, marsh, stakes, spears.', mods: { chargeMult: 1.1 } },
    { label: 'Royal host', detail: 'Morale +10, rout threshold -15 near the king (the column holds together long enough for Charles to get out; army rout must not adjudicate before the escape).', mods: { morale: 10, routThreshold: -15 } },
  ] },
  ottoman: { name: 'Ottoman Empire', traits: [
    { label: 'Layered patience', detail: 'Azap rout does not shock janissaries or sipahis behind them. Counter: flank the layers, kill the anvil, night raid.', mods: { routThreshold: -5 } },
    { label: 'Combined arms', detail: 'Missile quality +8% when the target is engaged by friendly melee.', mods: { missileQuality: 1.08 } },
  ] },
  moldavia: { name: 'Moldavia', traits: [
    { label: 'Stephen\u2019s guns', detail: 'Artillery quality +10%; deep quivers, ammo x1.3 (wired approximation of Stephen\u2019s missile preparation).', mods: { artilleryQuality: 1.1, ammoMult: 1.3 } },
    { label: 'Hidden reserve', detail: 'Cavalry hidden in woods or fog reveals closer; home-ground morale +3. Counter: force an early reveal.', mods: { revealMult: .8, morale: 3 } },
  ] },
  romania1877: { name: 'Romania (with Russia)', traits: [
    { label: 'Assault spirit', detail: 'Morale +8 advancing toward the objective. Counter: earthworks, counterattack timing.', mods: { morale: 8 } },
    { label: 'Vanatori screen', detail: 'Loose-order cover +8%.', mods: { coverMult: 1.08 } },
  ] },
  ottoman1877: { name: 'Ottoman Empire (1877)', traits: [
    { label: 'Earthwork defense', detail: 'Cover in trench/redoubt +2% (works themselves carry the cover). Counter: artillery preparation, flank the redoubt.', mods: { coverMult: 1.02 } },
    { label: 'Osman reserve', detail: 'Reserve units morale +6 when counterattacking.', mods: { morale: 6 } },
  ] },
  angloSaxon: { name: 'Anglo-Saxon England', traits: [
    { label: 'Shieldwall heart', detail: 'Shieldwall morale +5, frontal melee +10%. Counter: feigned retreat, archers, flank.', mods: { morale: 5, meleeMult: 1.1 } },
    { label: 'Housecarl oath', detail: 'Housecarls do not rout while Harold lives (routThreshold is the wired approximation).', mods: { routThreshold: -8 } },
  ] },
  normandy: { name: 'Normandy', traits: [
    { label: 'Combined arms drill', detail: 'Archers +8% quality and deep quivers (ammo x1.6); morale +4, rally faster after a charge. Counter: a wall that will not chase.', mods: { missileQuality: 1.08, routThreshold: -4, ammoMult: 1.6, morale: 4 } },
    { label: 'Feigned retreat', detail: 'Feigned retreat order unlocked; rally chance +15% (routThreshold approximation until the order exists).', mods: { routThreshold: -6 } },
  ] },
  scotland: { name: 'Scotland', traits: [
    { label: 'Schiltron cohesion', detail: 'Schiltron morale +8 while moving; anti-cavalry effect is already in the formation. Counter: archery on a static schiltron.', mods: { morale: 8 } },
    { label: 'Home ground', detail: 'Marsh/rough movement penalty halved.', mods: { terrainMult: .5 } },
  ] },
  england1314: { name: 'England (1314)', traits: [
    { label: 'Cavalry pride', detail: 'Knight charge +10%; the flaw is command friction between the earls, handled by AI plans. Counter: pits, spears, marsh.', mods: { chargeMult: 1.1 } },
    { label: 'Welsh archery', detail: 'Archer quality +8% when deployed behind a guard; unguarded archers are Keith\u2019s target.', mods: { missileQuality: 1.08 } },
  ] },
  england: { name: 'England (1346/1415)', traits: [
    { label: 'Longbow system', detail: 'Longbow ammo +25%; stakes deploy faster (formationMult approximation). Counter: patience, pavises, refuse the slope.', mods: { ammoMult: 1.25, formationMult: .75 } },
    { label: 'Dismounted resolve', detail: 'Men-at-arms morale +6 on foot.', mods: { morale: 6 } },
  ] },
  france: { name: 'France', traits: [
    { label: 'Chivalric shock', detail: 'Mounted charge +10%, morale +6 while charging. Counter: stakes, mud, longbow, discipline.', mods: { chargeMult: 1.1, morale: 6 } },
    { label: 'Pride (flaw)', detail: 'Morale -6 if ordered to halt or withdraw in sight of the enemy. The French counter-plan is patience; this trait prices it.', mods: { morale: -6 } },
  ] },
  poland: { name: 'Poland', traits: [
    { label: 'Banner weight', detail: 'Heavy cavalry melee +8% in prolonged melee. Counter: Lithuanian wing collapse, pits.', mods: { meleeMult: 1.08 } },
    { label: 'Royal reserve', detail: 'General aura radius +25%.', mods: { auraRadius: 1.25 } },
  ] },
  lithuania: { name: 'Lithuania', traits: [
    { label: 'Steppe mobility', detail: 'Light cavalry speed +8%; feigned retreat rally +15% (routThreshold approximation). Counter: heavy cavalry pinning, terrain.', mods: { speedMult: 1.08, routThreshold: -6 } },
    { label: 'Horse-archer craft', detail: 'Missile cavalry quality +8%.', mods: { missileQuality: 1.08 } },
  ] },
  teutonicOrder: { name: 'Teutonic Order', traits: [
    { label: 'Brother-knight armour', detail: 'Melee defence +10% frontally (meleeMult approximation). Counter: numbers, flank, Grand Master\u2019s death.', mods: { meleeMult: 1.1 } },
    { label: 'Prepared ground', detail: 'Pits and bombards placed before battle; morale +3 defending the position (heat/damp powder).', mods: { morale: 3 } },
  ] },
  redcoats: { name: 'Redcoats (1700s)', traits: [
    { label: 'Volley discipline', detail: 'Reload -8%; square forms faster (formationMult approximation).', mods: { reloadMult: .92, formationMult: .8 } },
  ] },
  bluecoats: { name: 'Bluecoats (1700s)', traits: [
    { label: 'Bayonet elan', detail: 'Charge/melee +10% after a volley.', mods: { chargeMult: 1.1, meleeMult: 1.1 } },
    { label: 'Artillery school', detail: 'Gun quality +8%; the Gribeauval inheritance in miniature.', mods: { artilleryQuality: 1.08 } },
  ] },
};

/** Chapter label for the western battles in the menu. */
export const MEDIEVAL_CHAPTER = 'Britain, France and the North';

/** Faction ids for the non-registry scenarios (custom builder, siege test).
 *  Per-battle ids live in each battle file; registry merges both. */
export const EXTRA_FACTION_IDS: Record<string, { a: string; b: string }> = {
  custom: { a: 'redcoats', b: 'bluecoats' },
  siege: { a: 'besieger', b: 'garrison' },
};
