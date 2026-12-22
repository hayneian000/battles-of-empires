// Medieval roster batch: Hastings 1066, Bannockburn 1314, Crecy 1346,
// Grunwald 1410, Agincourt 1415. Data only; the coordinator wires these
// into WEAPONS / UNITS / SCENARIOS / HISTORY in data.ts, scenarios.ts,
// history.ts. Design source: empire-reference/BRITISH_FRENCH_BATTLES.md
// and FACTIONS_UNITS.md. Numbers are modern estimate ranges; uncertainty
// is labelled in MEDIEVAL_HISTORY, never presented as chronicler fact.
//
// Wiring notes for the coordinator:
// - ScenarioDef has no chapter field, so MEDIEVAL_CHAPTER is exported as a
//   const for the menu grouping ("Britain, France and the North").
// - No 'schiltron' formation exists in the engine yet; schiltronSpearman
//   uses 'square' (all-round spear hedge, anti-cavalry) as the closest
//   existing formation. A future 'schiltron' formation should alias square
//   slots with a slow-advance cohesion rule.
// - No pits/caltrops FeatureKind exists; prepared pits are 'stakes'
//   features labelled as pits, paired with 'rough' zones. Swap the kind
//   when a pits mechanic lands.
// - Banner glyphs are limited to the existing set (eagle, aurochs,
//   crescent, cross, dragon, sun; anything else renders as cross), so
//   saltire / fleur-de-lis / Vytis are approximated and commented inline.
// - Only the primary commander per side has general:true, because the
//   engine's general lookup takes the first general unit on a side.
//   Secondary commanders (Black Prince, Vytautas) are elite units with
//   general unset on purpose.
// - WeaponVisual has no pollaxe / pike / two-handed axe; closest existing
//   visuals are used and commented per unit.

import type { UnitDef, WeaponDef } from './data';
import type { ScenarioDef, UnitSpawn, Side, AIPlan } from './scenarios';
import type { BattleHistory } from './history';

export const MEDIEVAL_CHAPTER = 'Britain, France and the North';

// ---------------------------------------------------------------- weapons
export const MEDIEVAL_WEAPONS: Record<string, WeaponDef> = {
  longbow: { name: 'Longbow', range: 210, reload: 5.5, sigma: 1.05, penetration: .55, arc: 1, speed: 58, ammo: 34, smoke: 0,
    note: 'Welsh/English longbow. Outranges the war bow, shoots more than three times as fast as a crossbow, and kills horses and unarmoured men in storms; good plate mostly turns it, which is why stakes and mud matter.' },
  arbalest: { name: 'Arbalest', range: 165, reload: 16, sigma: .5, penetration: .85, arc: .35, speed: 76, ammo: 18, smoke: 0,
    note: 'Steel-prod crossbow of professional Genoese companies. Slow to span with windlass and stirrup, murderous through mail at moderate range.' },
  // No pike WeaponDef: a pike is a melee weapon, and WeaponDef is the
  // missile table. Schiltron spearmen carry weapon:'spear' as the visual.
};

// ------------------------------------------------------------------ units
const INF = ['line', 'column', 'loose'];
function u(d: Partial<UnitDef> & Pick<UnitDef, 'name' | 'coat' | 'note'>): UnitDef {
  return { men: 60, speed: 1.55, morale: 70, quality: 1, armor: .1, shield: 0, melee: 1, charge: .6,
    formations: INF, legs: 0xd8d2c0, hat: 'cap', hatColor: 0x333333, shieldType: 'none', shieldColor: 0x8a6d2f,
    weapon: 'spear', ...d } as UnitDef;
}

export const MEDIEVAL_UNITS: Record<string, UnitDef> = {
  // ---- Hastings 1066: Anglo-Saxon ----
  housecarl: u({ name: 'Housecarls', men: 56, morale: 88, quality: 1.25, armor: .55, shield: .65, melee: 1.45, charge: .7,
    formations: ['shieldwall', 'line', 'column'], coat: 0x7a2e2e, legs: 0x5d4630, hat: 'helmet', hatColor: 0xb8b0a0,
    shieldType: 'kite', shieldColor: 0x8a2e2e, weapon: 'axe', // two-handed Danish axe; 'axe' is the closest visual
    note: 'Harold\u2019s professional household troops, the hard core of the shieldwall. Danish axes that could take a horse\u2019s head off, and an oath that kept them dying around the standards.' }),
  fyrd: u({ name: 'Fyrd Spearmen', men: 76, morale: 63, quality: .85, armor: .2, shield: .55, melee: .9, charge: .55,
    formations: ['shieldwall', 'line', 'column'], coat: 0x6b6b4a, legs: 0xd8d2c0, hat: 'cap', hatColor: 0x6b5a3a,
    shieldType: 'round', shieldColor: 0x7a6a3a, weapon: 'spear',
    note: 'Southern fyrd levies and thegns\u2019 men, many already tired from Stamford Bridge and the march south. Brave behind the wall; the danger is chasing a beaten enemy downhill.' }),
  saxonArcher: u({ name: 'Saxon Archers', men: 36, morale: 64, quality: .9, armor: .08, melee: .5, missile: 'bow', speed: 1.7,
    formations: ['line', 'loose'], coat: 0x5d6b4a, legs: 0xd8d2c0, hat: 'cap', hatColor: 0x5d4630, weapon: 'bow',
    note: 'Few and light: archery was never the English arm in 1066. Useful harassment, no answer to Norman combined arms.' }),

  // ---- Hastings 1066: Norman ----
  normanKnight: u({ name: 'Norman Knights', men: 34, morale: 86, quality: 1.25, armor: .6, shield: .65, melee: 1.45, charge: 1.7,
    mounted: true, speed: 5.0, formations: ['line', 'column', 'wedge'], coat: 0xb8bcc2, legs: 0x8a8f96, hat: 'helmet', hatColor: 0xc8ccd2,
    shieldType: 'kite', shieldColor: 0x2e4a8a, weapon: 'lance', horseColor: 0x5d4630,
    note: 'Mail hauberk, kite shield, nasal helm, couched lance. Deadly on the flat, blunted by a steep slope and a formed shieldwall; their real weapon at Hastings was the feigned retreat.' }),
  normanArcher: u({ name: 'Norman Archers', men: 44, morale: 68, quality: 1.05, armor: .15, melee: .55, missile: 'bow', speed: 1.7,
    formations: ['line', 'loose'], coat: 0x4a5d8a, legs: 0x6b543a, hat: 'cap', hatColor: 0x3a3a44, weapon: 'bow',
    note: 'Archers and crossbowmen shooting uphill into overlapping shields: mostly wasted arrows until William ordered high-angle plunging fire late in the day.' }),
  normanInfantry: u({ name: 'Norman Infantry', men: 60, morale: 74, quality: 1.05, armor: .4, shield: .55, melee: 1.05,
    formations: ['line', 'column', 'shieldwall'], coat: 0x5d6b8a, legs: 0x6b543a, hat: 'helmet', hatColor: 0xa89c88,
    shieldType: 'kite', shieldColor: 0x4a5d8a, weapon: 'spear',
    note: 'Breton, Norman and French foot in three divisions. Repulsed frontally at Hastings, they pinned the wall while cavalry worked on its discipline.' }),

  // ---- Bannockburn 1314: Scots ----
  schiltronSpearman: u({ name: 'Schiltron Spearmen', men: 80, morale: 80, quality: 1.05, armor: .25, shield: .3, melee: 1.15, charge: .4, speed: 1.35,
    formations: ['schiltron', 'square', 'line', 'column'], coat: 0x3a5d8a, legs: 0xd8d2c0, hat: 'helmet', hatColor: 0x9aa0a8,
    shieldType: 'round', shieldColor: 0x2e4a7a, weapon: 'spear', // 12-ft spear; no pike visual exists
    note: 'Dense spear blocks, spears about twelve feet in Barbour\u2019s telling, drilled by Bruce to advance in echelon. Cavalry cannot break them frontally; archery and flank attacks can. Static schiltrons died at Falkirk; moving ones won here.' }),
  scotsArcher: u({ name: 'Scots Archers', men: 40, morale: 66, quality: .95, armor: .1, melee: .5, missile: 'bow', speed: 1.75,
    formations: ['line', 'loose'], coat: 0x4a6b5d, legs: 0xd8d2c0, hat: 'cap', hatColor: 0x4a3a2a, weapon: 'bow',
    note: 'Few Scots bowmen against a Welsh archer arm several times their size. Bruce\u2019s answer was not a shooting match; it was Keith\u2019s horse.' }),
  scotsLightHorse: u({ name: 'Scots Light Horse', men: 30, morale: 78, quality: 1.1, armor: .2, shield: .3, melee: 1.05, charge: 1.25,
    mounted: true, speed: 5.6, formations: ['line', 'column', 'loose', 'wedge'], coat: 0x2e5d6b, legs: 0xd8d2c0, hat: 'helmet', hatColor: 0xa89c88,
    shieldType: 'round', shieldColor: 0x2e5d6b, weapon: 'lance', horseColor: 0x7a5a3a,
    note: 'Robert Keith\u2019s roughly 500 light horse, held back for one job: ride down the English archers the moment they deployed without a spear guard.' }),

  // ---- Bannockburn 1314: English ----
  englishKnight1314: u({ name: 'English Knights', men: 34, morale: 84, quality: 1.2, armor: .75, shield: .65, melee: 1.5, charge: 1.8,
    mounted: true, speed: 4.9, formations: ['line', 'column', 'wedge'], coat: 0xa52a22, legs: 0x9aa0a8, hat: 'helmet', hatColor: 0xc8ccd2,
    shieldType: 'kite', shieldColor: 0xa52a22, weapon: 'lance', horseColor: 0x4a3626,
    note: 'Two to three thousand heavy cavalry under quarrelling earls. Superb shock troops sent piecemeal against spear hedges, pits and marsh: the arm that lost Bannockburn by being used first.' }),
  englishArcher1314: u({ name: 'Welsh Archers', men: 44, morale: 68, quality: 1.1, armor: .12, melee: .55, missile: 'bow', speed: 1.7,
    formations: ['line', 'loose'], coat: 0x8a5a2e, legs: 0xd8d2c0, hat: 'cap', hatColor: 0x5d4630, weapon: 'bow',
    note: 'Up to two thousand Welsh bowmen in Edward\u2019s host, the arm that had destroyed schiltrons at Falkirk. Deployed late and unguarded at Bannockburn, they were ridden down.' }),
  englishInfantry1314: u({ name: 'English Foot', men: 60, morale: 70, quality: .95, armor: .35, shield: .5, melee: 1.0,
    formations: ['line', 'column', 'shieldwall'], coat: 0x9e4a3a, legs: 0x6b543a, hat: 'helmet', hatColor: 0xa89c88,
    shieldType: 'kite', shieldColor: 0x8a3a2e, weapon: 'spear',
    note: 'Shire levies and men-at-arms on foot, sleepless after a night in formation on wet ground. On Day 2 their own cavalry was pushed back into them and the front compressed between the burns.' }),

  // ---- Crecy 1346 / Agincourt 1415: English ----
  longbowman: u({ name: 'Longbowmen', men: 56, morale: 76, quality: 1.2, armor: .15, melee: .82, missile: 'longbow', speed: 1.65,
    formations: ['line', 'loose'], coat: 0x8e2a22, legs: 0xd8d2c0, hat: 'cap', hatColor: 0x4a3a2a, weapon: 'bow',
    note: 'The English system in one unit: a six-foot bow, a sheaf of arrows, a stake bundle and a mallet. Shoot horses first, then drop the bow and fight with hatchet and sword when the arrows run out.' }),
  englishManAtArms1346: u({ name: 'Men-at-Arms (1346)', men: 48, morale: 84, quality: 1.25, armor: .8, shield: .55, melee: 1.5, charge: .8,
    formations: ['line', 'column', 'shieldwall'], coat: 0xb8bcc2, legs: 0x9aa0a8, hat: 'helmet', hatColor: 0xc8ccd2,
    shieldType: 'kite', shieldColor: 0xa52a22, weapon: 'sword', // pollaxe would be ideal; no such visual
    note: 'Dismounted by order: bascinet, mail and early plate, fighting on foot between the longbow wings. The anvil the French charges broke on at Crecy.' }),
  englishManAtArms1415: u({ name: 'Men-at-Arms (1415)', men: 28, morale: 86, quality: 1.3, armor: .88, shield: .35, melee: 1.55, charge: .8,
    formations: ['line', 'column', 'shieldwall'], coat: 0xc2c6cc, legs: 0xa8adb4, hat: 'helmet', hatColor: 0xd0d4da,
    shieldType: 'none', shieldColor: 0xa52a22, weapon: 'sword', // pollaxe; closest visual
    note: 'Full plate harness, shield mostly abandoned. Perhaps a thousand of them held Henry\u2019s centre at Agincourt, hungry and sick from Harfleur, and did not break.' }),

  welshSpearman: u({ name: 'Welsh Spearmen', men: 44, morale: 72, quality: 1.0, armor: .25, shield: .5, melee: 1.0,
    formations: ['line', 'column', 'shieldwall'], coat: 0x6b5a3a, legs: 0xd8d2c0, hat: 'cap', hatColor: 0x4a3a2a,
    shieldType: 'round', shieldColor: 0x6b5a3a, weapon: 'spear',
    note: 'Welsh spearmen behind each English battle at Crecy, second rank to the dismounted men-at-arms and a guard for the longbow wings.' }),

  // ---- Crecy / Agincourt: French ----
  genoeseCrossbowman: u({ name: 'Genoese Crossbowmen', men: 44, morale: 68, quality: 1.15, armor: .3, shield: .45, melee: .6, missile: 'arbalest', speed: 1.55,
    formations: ['line', 'loose'], coat: 0x2e6b5d, legs: 0x4a4a52, hat: 'helmet', hatColor: 0xa8a8b0,
    shieldType: 'pavise', shieldColor: 0x2e6b5d, weapon: 'crossbow',
    note: 'Professional Italian companies, the best crossbowmen in Europe, sent in at Crecy after a long march with their pavises still in the baggage. Outranged, outshot, then ridden over by their own knights.' }),
  frenchKnight1346: u({ name: 'French Knights', men: 36, morale: 88, quality: 1.25, armor: .82, shield: .6, melee: 1.55, charge: 1.85,
    mounted: true, speed: 4.9, formations: ['line', 'column', 'wedge'], coat: 0x2e4a8a, legs: 0x9aa0a8, hat: 'helmet', hatColor: 0xc8ccd2,
    shieldType: 'kite', shieldColor: 0x2e4a8a, weapon: 'lance', horseColor: 0x3a2a1c,
    note: 'The flower of French chivalry, charging uphill over wet, pitted ground into arrow storms, in failing light, division after division. Courage was never the shortage; patience was.' }),
  frenchManAtArms1415: u({ name: 'French Men-at-Arms (1415)', men: 52, morale: 82, quality: 1.25, armor: .9, shield: .3, melee: 1.55, charge: .75, speed: 1.4,
    formations: ['line', 'column'], coat: 0x3a5da8, legs: 0xa8adb4, hat: 'helmet', hatColor: 0xd0d4da,
    shieldType: 'none', shieldColor: 0x2e4a8a, weapon: 'sword', // pollaxe; closest visual
    note: 'Dismounted in full plate for the walk across the mud at Agincourt. The armour that turned arrows also exhausted the men inside it; in the press, fallen men suffocated where they fell.' }),
  frenchInfantry: u({ name: 'French Communal Foot', men: 64, morale: 64, quality: .85, armor: .25, shield: .45, melee: .9,
    formations: ['line', 'column', 'loose'], coat: 0x4a5d8a, legs: 0xd8d2c0, hat: 'cap', hatColor: 0x3a3a44,
    shieldType: 'round', shieldColor: 0x4a5d8a, weapon: 'spear',
    note: 'Town militias and communal infantry, numerous and brave enough, but treated by their own lords as an afterthought and fed into battles already lost.' }),
  bombardCrewWest: u({ name: 'Bombards & Ribauldequins', men: 20, morale: 66, quality: .95, armor: .15, melee: .45, artillery: 'bombard', speed: .85,
    coat: 0x5d5d6b, legs: 0x4a4a52, hat: 'cap', hatColor: 0x33333a, weapon: 'club',
    note: 'Early gunpowder pieces: small bombards and multi-barrel ribauldequins. At Crecy their effect was noise and frightened horses, not slaughter; at Agincourt the French guns stuck in the mud.' }),

  // ---- Grunwald 1410: Teutonic Order ----
  teutonicBrother: u({ name: 'Brother-Knights', men: 34, morale: 90, quality: 1.3, armor: .9, shield: .65, melee: 1.6, charge: 1.9,
    mounted: true, speed: 4.9, formations: ['line', 'column', 'wedge'], coat: 0xe8e4da, legs: 0x9aa0a8, hat: 'helmet', hatColor: 0xc8ccd2,
    shieldType: 'kite', shieldColor: 0xe8e4da, weapon: 'lance', horseColor: 0x2e2418,
    note: 'White mantle, black cross. Only a few hundred brother-knights rode at Grunwald, the officer core of a much larger host; over two hundred of them died there, the Grand Master among them.' }),
  teutonicInfantry: u({ name: 'Prussian Foot & Townsmen', men: 60, morale: 72, quality: 1.0, armor: .45, shield: .55, melee: 1.05,
    formations: ['line', 'column', 'shieldwall'], coat: 0xd8d2c4, legs: 0x6b543a, hat: 'helmet', hatColor: 0xa89c88,
    shieldType: 'kite', shieldColor: 0x8a8a82, weapon: 'spear',
    note: 'Service knights, Prussian levies and town contingents who made up most of the Order\u2019s army. Both armies at Grunwald were multi-ethnic coalitions, not nations in uniform.' }),

  // ---- Grunwald 1410: Poland-Lithuania ----
  polishKnight: u({ name: 'Polish Knight Banners', men: 36, morale: 86, quality: 1.25, armor: .8, shield: .6, melee: 1.5, charge: 1.8,
    mounted: true, speed: 5.0, formations: ['line', 'column', 'wedge'], coat: 0xa52a22, legs: 0x9aa0a8, hat: 'helmet', hatColor: 0xc8ccd2,
    shieldType: 'kite', shieldColor: 0xe8e4da, weapon: 'lance', horseColor: 0x5d4630,
    note: 'Banner-based heavy cavalry under the white eagle, the great banner of Krakow at their head. It fell in the melee and was recovered; the centre fight was theirs to win.' }),
  lithuanianHorse: u({ name: 'Lithuanian Light Horse', men: 36, morale: 76, quality: 1.1, armor: .3, shield: .35, melee: 1.1, charge: 1.3, missile: 'compositeBow',
    mounted: true, speed: 5.5, formations: ['line', 'column', 'loose', 'wedge'], coat: 0x7a2e3a, legs: 0xd8d2c0, hat: 'furcap', hatColor: 0x3a2e20,
    shieldType: 'round', shieldColor: 0x7a2e3a, weapon: 'lance', horseColor: 0x7a5a3a,
    note: 'Vytautas\u2019s light cavalry of the right wing. Whether their withdrawal at Grunwald was a steppe-style feint or a real rout is still argued; either way, they came back.' }),
  tatarAuxiliary: u({ name: 'Tatar Auxiliaries', men: 34, morale: 72, quality: 1.1, armor: .15, melee: .95, charge: 1.1, missile: 'compositeBow',
    mounted: true, speed: 5.7, formations: ['loose', 'line', 'column'], coat: 0x9e5a2e, legs: 0x6b4a2e, hat: 'furcap', hatColor: 0x2e2418,
    weapon: 'bow', horseColor: 0x8a6a44,
    note: 'Tatar horse archers under Jalal al-Din, exiled khan\u2019s men in Lithuanian service. The feigned retreat was their native language.' }),
  czechMercenary: u({ name: 'Czech Mercenaries', men: 44, morale: 78, quality: 1.15, armor: .4, shield: .45, melee: .95, missile: 'crossbow', speed: 1.6,
    formations: ['line', 'loose', 'column'], coat: 0x5d4a6b, legs: 0x4a4a52, hat: 'helmet', hatColor: 0xa8a8b0,
    shieldType: 'pavise', shieldColor: 0x5d4a6b, weapon: 'crossbow',
    note: 'Bohemian and Moravian professionals in Polish pay, crossbow and pavise. Jan Zizka may have been among them; it is possible, not proven.' }),
  smolenskBanner: u({ name: 'Smolensk Banners', men: 60, morale: 84, quality: 1.1, armor: .45, shield: .55, melee: 1.2,
    formations: ['line', 'column', 'shieldwall'], coat: 0x6b3a2e, legs: 0xd8d2c0, hat: 'helmet', hatColor: 0xa89c88,
    shieldType: 'round', shieldColor: 0x6b3a2e, weapon: 'spear',
    note: 'Three Ruthenian banners from Smolensk under Lengvenis. When the Lithuanian wing went, they stood and covered the Polish flank. The hinge of Grunwald.' }),

  // ---- generals and named commanders ----
  // Primary commander per side: general:true. Secondary commanders are
  // elite units without the flag (engine takes the first general per side).
  harold: u({ name: 'Harold & Housecarl Guard', men: 16, morale: 95, quality: 1.35, armor: .65, shield: .65, melee: 1.55, general: true,
    formations: ['shieldwall', 'line', 'column'], coat: 0x8a1f1f, legs: 0x5d4630, hat: 'helmet', hatColor: 0xd8c98a,
    shieldType: 'kite', shieldColor: 0xc9a24b, weapon: 'axe',
    note: 'Harold Godwinson on foot under the Dragon standard and the Fighting Man, as English kings fought. He was killed late in the day; how, exactly, nobody knows.' }),
  william: u({ name: 'William & Household Knights', men: 18, morale: 94, quality: 1.35, armor: .7, shield: .65, melee: 1.55, charge: 1.7,
    mounted: true, general: true, speed: 5.1, formations: ['line', 'column', 'wedge'], coat: 0x2e4a8a, legs: 0x9aa0a8,
    hat: 'helmet', hatColor: 0xd8c98a, shieldType: 'kite', shieldColor: 0xc9a24b, weapon: 'lance', horseColor: 0x241a10,
    note: 'William of Normandy, who had horses killed under him and once rode the line bareheaded to kill the rumour that he was dead. Crowned king at Christmas.' }),
  bruce: u({ name: 'Robert the Bruce & Guard', men: 16, morale: 94, quality: 1.35, armor: .7, shield: .6, melee: 1.55, charge: 1.6,
    mounted: true, general: true, speed: 5.1, formations: ['line', 'column', 'wedge'], coat: 0x2e4a7a, legs: 0x9aa0a8,
    hat: 'helmet', hatColor: 0xd8c98a, shieldType: 'kite', shieldColor: 0xc9a24b, weapon: 'axe', horseColor: 0x241a10,
    note: 'Robert I, who on Day 1 killed Henry de Bohun with an axe as the knight charged him, then attacked at dawn on Day 2 instead of waiting. The schiltrons were his design.' }),
  edwardII: u({ name: 'Edward II & Household', men: 18, morale: 88, quality: 1.2, armor: .8, shield: .65, melee: 1.45, charge: 1.6,
    mounted: true, general: true, speed: 5.0, formations: ['line', 'column', 'wedge'], coat: 0xa52a22, legs: 0x9aa0a8,
    hat: 'helmet', hatColor: 0xd8c98a, shieldType: 'kite', shieldColor: 0xc9a24b, weapon: 'lance', horseColor: 0x3a2a1c,
    note: 'Edward II, told the battle was unnecessary and fighting anyway, escorted off the field by Pembroke\u2019s household as the army collapsed into the burn.' }),
  edwardIII: u({ name: 'Edward III & Reserve', men: 16, morale: 93, quality: 1.3, armor: .85, shield: .55, melee: 1.55, charge: .8, general: true,
    formations: ['line', 'column', 'shieldwall'], coat: 0xa52a22, legs: 0x9aa0a8, hat: 'helmet', hatColor: 0xd8c98a,
    shieldType: 'kite', shieldColor: 0xc9a24b, weapon: 'sword',
    note: 'Edward III by the windmill at Crecy, holding the reserve and, in Froissart\u2019s tradition, refusing to rescue his son: let the boy win his spurs.' }),
  blackPrince: u({ name: 'Edward, Prince of Wales', men: 16, morale: 92, quality: 1.3, armor: .82, shield: .55, melee: 1.55, charge: .8,
    formations: ['line', 'column', 'shieldwall'], coat: 0x2e2e36, legs: 0x9aa0a8, hat: 'helmet', hatColor: 0x3a3a44,
    shieldType: 'kite', shieldColor: 0x2e2e36, weapon: 'sword',
    note: 'The sixteen-year-old Prince of Wales commanding the English right at Crecy, hard-pressed at the crisis of the battle. Secondary commander: no general flag, Edward III holds it.' }),
  philipVI: u({ name: 'Philip VI & Royal Household', men: 18, morale: 90, quality: 1.25, armor: .85, shield: .6, melee: 1.5, charge: 1.7,
    mounted: true, general: true, speed: 5.0, formations: ['line', 'column', 'wedge'], coat: 0x243a7a, legs: 0x9aa0a8,
    hat: 'helmet', hatColor: 0xd8c98a, shieldType: 'kite', shieldColor: 0xc9a24b, weapon: 'lance', horseColor: 0x241a10,
    note: 'Philip VI, whose order to halt for the night was overridden by his own army\u2019s momentum. Wounded and led from the field at Crecy; the oriflamme meant no quarter.' }),
  jagiello: u({ name: 'Jagiełło & Royal Guard', men: 16, morale: 92, quality: 1.25, armor: .75, shield: .55, melee: 1.45, charge: 1.5,
    mounted: true, general: true, speed: 5.1, formations: ['line', 'column'], coat: 0x8a1f2e, legs: 0x9aa0a8,
    hat: 'helmet', hatColor: 0xd8c98a, shieldType: 'kite', shieldColor: 0xc9a24b, weapon: 'sword', horseColor: 0x1e1610,
    note: 'Władysław Jagiełło, king of Poland, who delayed through the morning heat, heard Mass, and commanded from behind the centre. A Teutonic knight nearly reached him in the melee.' }),
  vytautas: u({ name: 'Vytautas & Retinue', men: 14, morale: 92, quality: 1.3, armor: .55, shield: .45, melee: 1.4, charge: 1.5,
    mounted: true, speed: 5.4, formations: ['line', 'column', 'wedge'], coat: 0x6b1f2e, legs: 0xd8d2c0,
    hat: 'furcap', hatColor: 0xc9a24b, shieldType: 'round', shieldColor: 0xc9a24b, weapon: 'lance', horseColor: 0x2e2418,
    note: 'Vytautas, Grand Duke of Lithuania, commanding the right wing in person and everywhere at once. Secondary commander: no general flag, Jagiełło holds it.' }),
  ulrich: u({ name: 'Ulrich von Jungingen & Guard', men: 18, morale: 93, quality: 1.35, armor: .92, shield: .65, melee: 1.65, charge: 1.9,
    mounted: true, general: true, speed: 5.0, formations: ['line', 'column', 'wedge'], coat: 0xf0ece2, legs: 0x9aa0a8,
    hat: 'helmet', hatColor: 0xd8c98a, shieldType: 'kite', shieldColor: 0xf0ece2, weapon: 'lance', horseColor: 0x1e1610,
    note: 'Grand Master Ulrich von Jungingen, who sent two unsheathed swords as a provocation, then led sixteen reserve banners in person and was killed when the Lithuanians returned.' }),
  henryV: u({ name: 'Henry V & Household', men: 16, morale: 95, quality: 1.35, armor: .9, shield: .35, melee: 1.6, charge: .8, general: true,
    formations: ['line', 'column', 'shieldwall'], coat: 0xa52a22, legs: 0xa8adb4, hat: 'helmet', hatColor: 0xd8c98a,
    shieldType: 'none', shieldColor: 0xc9a24b, weapon: 'sword',
    note: 'Henry V on foot in the centre at Agincourt, crown on his helmet, nearly beaten down in the press. He ordered the advance when waiting meant starving.' }),
  frenchCommander1415: u({ name: 'Constable d\u2019Albret & Guard', men: 16, morale: 90, quality: 1.25, armor: .9, shield: .3, melee: 1.55, charge: .75, general: true,
    formations: ['line', 'column'], coat: 0x243a7a, legs: 0xa8adb4, hat: 'helmet', hatColor: 0xd8c98a,
    shieldType: 'none', shieldColor: 0xc9a24b, weapon: 'sword',
    note: 'Charles d\u2019Albret, Constable of France, nominal commander at Agincourt in an army crowded with dukes who outranked his orders. Killed in the vanguard.' }),
};

// ---------------------------------------------------------- faction traits
// Doctrine traits per FACTIONS_UNITS.md: small numbers, +/-5-10% in the
// trait's domain, each with a counter. mods keys are deliberately simple
// numeric fields so the coordinator can wire a subset:
//   morale        flat morale points added in the trait's situation
//   routThreshold morale points subtracted from the rout threshold
//   reloadMult / chargeMult / meleeMult / terrainMult / revealMult /
//   speedMult / ammoMult / coverMult   multipliers, 1 = neutral
//                 (terrainMult scales the terrain movement penalty,
//                  revealMult scales hidden-unit reveal distance)
//   missileQuality / artilleryQuality / auraRadius   multipliers
//   formationMult formation-change time multiplier
// Scope (which units, which situation) is stated in `detail`; wiring a
// trait army-wide when its detail says otherwise would break the design.
export interface FactionTrait {
  label: string;
  detail: string;
  mods: Record<string, number>;
}
export interface FactionTraits {
  name: string;
  traits: FactionTrait[];
}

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
    { label: 'Boyar strike', detail: 'Boyar charge +10% from flank or rear.', mods: { chargeMult: 1.1 } },
  ] },
  hungary: { name: 'Kingdom of Hungary', traits: [
    { label: 'Knightly shock', detail: 'Knight charge +10% on open, flat ground. Counter: pass, marsh, stakes, spears.', mods: { chargeMult: 1.1 } },
    { label: 'Royal host', detail: 'Morale +5 near the king.', mods: { morale: 5 } },
  ] },
  ottoman: { name: 'Ottoman Empire', traits: [
    { label: 'Layered patience', detail: 'Azap rout does not shock janissaries or sipahis behind them. Counter: flank the layers, kill the anvil, night raid.', mods: { routThreshold: -5 } },
    { label: 'Combined arms', detail: 'Missile quality +8% when the target is engaged by friendly melee.', mods: { missileQuality: 1.08 } },
  ] },
  moldavia: { name: 'Moldavia', traits: [
    { label: 'Stephen\u2019s guns', detail: 'Artillery quality +10%; archers +1 ammo volley (ammoMult is the wired approximation).', mods: { artilleryQuality: 1.1, ammoMult: 1.05 } },
    { label: 'Hidden reserve', detail: 'Cavalry hidden in woods or fog reveals closer. Counter: force an early reveal.', mods: { revealMult: .8 } },
  ] },
  romania1877: { name: 'Romania (with Russia)', traits: [
    { label: 'Assault spirit', detail: 'Morale +6 advancing toward the objective. Counter: earthworks, counterattack timing.', mods: { morale: 6 } },
    { label: 'Vanatori screen', detail: 'Loose-order cover +8%.', mods: { coverMult: 1.08 } },
  ] },
  ottoman1877: { name: 'Ottoman Empire (1877)', traits: [
    { label: 'Earthwork defense', detail: 'Cover in trench/redoubt +8%. Counter: artillery preparation, flank the redoubt.', mods: { coverMult: 1.08 } },
    { label: 'Osman reserve', detail: 'Reserve units morale +6 when counterattacking.', mods: { morale: 6 } },
  ] },
  angloSaxon: { name: 'Anglo-Saxon England', traits: [
    { label: 'Shieldwall heart', detail: 'Shieldwall morale +8, frontal melee +10%. Counter: feigned retreat, archers, flank.', mods: { morale: 8, meleeMult: 1.1 } },
    { label: 'Housecarl oath', detail: 'Housecarls do not rout while Harold lives (routThreshold is the wired approximation).', mods: { routThreshold: -20 } },
  ] },
  normandy: { name: 'Normandy', traits: [
    { label: 'Combined arms drill', detail: 'Archers +8% quality; cavalry rally 20% faster after a charge. Counter: a wall that will not chase.', mods: { missileQuality: 1.08, routThreshold: -4 } },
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
    { label: 'Prepared ground', detail: 'Pits and bombards placed before battle; morale +6 defending the position.', mods: { morale: 6 } },
  ] },
  redcoats: { name: 'Redcoats (1700s)', traits: [
    { label: 'Volley discipline', detail: 'Reload -8%; square forms faster (formationMult approximation).', mods: { reloadMult: .92, formationMult: .8 } },
  ] },
  bluecoats: { name: 'Bluecoats (1700s)', traits: [
    { label: 'Bayonet elan', detail: 'Charge/melee +10% after a volley.', mods: { chargeMult: 1.1, meleeMult: 1.1 } },
    { label: 'Artillery school', detail: 'Gun quality +8%; the Gribeauval inheritance in miniature.', mods: { artilleryQuality: 1.08 } },
  ] },
};

// Which FACTION_TRAITS ids each medieval scenario side uses. ScenarioDef
// factionA/factionB stay display strings, as in the existing scenarios.
export const MEDIEVAL_FACTION_IDS: Record<string, { a: string; b: string }> = {
  hastings: { a: 'angloSaxon', b: 'normandy' },
  bannockburn: { a: 'scotland', b: 'england1314' },
  crecy: { a: 'england', b: 'france' },
  grunwald: { a: 'poland', b: 'teutonicOrder' }, // side a also fields lithuania units
  agincourt: { a: 'england', b: 'france' },
};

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

// --------------------------------------------------------------- scenarios
// Coordinates as in scenarios.ts: metres, x east, z south (-z north, up on
// the minimap), field roughly x -220..220, z -160..160, compressed from
// real ground. North is up and approach axes follow history per battle.
const N = 0, S = Math.PI, E = Math.PI / 2, W = -Math.PI / 2;
function line(def: string, side: Side, xs: number[], z: number, facing: number, plan: AIPlan, extra: Partial<UnitSpawn> = {}): UnitSpawn[] {
  return xs.map(x => ({ def, side, x, z, facing, plan, ...extra }));
}

export const MEDIEVAL_SCENARIOS: ScenarioDef[] = [
// ------------------------------------------------------------ 1066 Hastings
// Spec: empire-reference/specs-western.md s2. English east-west along the
// Senlac crest (z=-72) astride the Hastings-London road, facing south;
// Normans advance south-to-north uphill from Telham Hill. West slope
// gentlest (Bretons), marshy stream at the slope foot, Weald/Caldbec
// behind Harold, no crest fence (audit: invented obstacle), Saxon
// archers behind the wall, never a forward screen.
{
  id: 'hastings', title: 'Hastings', year: '1066', era: 'Medieval',
  factionA: 'Anglo-Saxon England', factionB: 'Normandy', commanderA: 'Harold Godwinson', commanderB: 'William of Normandy',
  bannerA: 'dragon', bannerB: 'cross', colorA: 0x8a1f1f, colorB: 0x2e4a8a,
  terrain: 1, terrainKind: 'fields', weather: 'clear', fogDensity: 0.0016, sunAngle: 2.4,
  objective: { type: 'survive', seconds: 600,
    textA: 'Hold the Senlac ridge to dusk. The wall wins by refusing to chase: every pursuit thins it. If William cannot break you today, he cannot winter in a hostile Sussex.',
    textB: 'Break the shieldwall before dusk: shoot, pin, charge, and above all manufacture pursuits. Kill or capture Harold, or rout his army off the crest.' },
  signature: 'Shieldwall integrity against feigned retreat: near-immune frontally on the crest, beaten by thinning, fatigue and indiscipline.',
  aiNotes: 'Normans cycle archery, infantry pin and cavalry charges, switching to high-angle fire late; English hold the crest and counter-push only disordered attackers. The Breton west division, on the gentlest slope, makes contact and wavers first.',
  features: [
    { kind: 'woods', x: -120, z: -128, w: 150, d: 56, label: 'Caldbec Hill / Andredsweald' },
    { kind: 'woods', x: 128, z: -128, w: 140, d: 56, label: 'Andredsweald (the Weald)' },
    { kind: 'woods', x: -186, z: -40, w: 60, d: 110 }, { kind: 'woods', x: 188, z: -36, w: 58, d: 104 },
    { kind: 'rockpile', x: -90, z: -118, w: 22, d: 14, label: 'Malfosse (site disputed)' },
    { kind: 'tent', x: -40, z: 128, w: 16, d: 12, label: 'Telham baggage' }, { kind: 'tent', x: 40, z: 128, w: 16, d: 12 },
    { kind: 'supply', x: 0, z: 142, w: 20, d: 12, tag: 'supply' },
    { kind: 'building', x: 118, z: 118, w: 20, d: 14, label: 'Telham Hill' },
  ],
  zones: [
    // Marsh/stream at the foot of the front slope (spec s2.1), sized so
    // Norman spawns start south of the wet ground, not in it.
    { x: 0, z: 24, r: 38, kind: 'marsh' },
    { x: -110, z: 14, r: 34, kind: 'marsh' }, { x: 115, z: 10, r: 34, kind: 'marsh' },
    { x: -160, z: -20, r: 40, kind: 'marsh' }, { x: 160, z: -20, r: 40, kind: 'marsh' },
    { x: -90, z: -118, r: 30, kind: 'rough' },
    { x: -120, z: -128, r: 52, kind: 'woods' }, { x: 128, z: -128, r: 50, kind: 'woods' },
    { x: -186, z: -40, r: 42, kind: 'woods' }, { x: 188, z: -36, r: 40, kind: 'woods' },
  ],
  river: [{ x1: -220, z1: 34, x2: 220, z2: 22, width: 8 }], // marshy stream at the slope foot
  road: [{ x1: 0, z1: 160, x2: 0, z2: -160 }],
  // Balance Dec 22: Saxons won survive timer, 433 left vs 291, then
  // a no-contact stall. Wall thinned (Stamford fatigue), Norman
  // combined arms scaled up: 519v651, inside modern number ranges.
  units: [
    // English on the crest z=-72, facing south: fyrd wings (Gyrth west,
    // Leofwine east), housecarls centre closed around the standards,
    // Harold in the line, few archers behind the wall.
    { def: 'fyrd', side: 'a', x: -94, z: -72, facing: S, plan: 'defend', formation: 'shieldwall', scale: 0.9, name: 'Fyrd (Gyrth, west)' },
    { def: 'fyrd', side: 'a', x: -62, z: -72, facing: S, plan: 'defend', formation: 'shieldwall', scale: 0.9, name: 'Fyrd (west)' },
    { def: 'fyrd', side: 'a', x: 62, z: -72, facing: S, plan: 'defend', formation: 'shieldwall', scale: 0.9, name: 'Fyrd (east)' },
    { def: 'fyrd', side: 'a', x: 94, z: -72, facing: S, plan: 'defend', formation: 'shieldwall', scale: 0.9, name: 'Fyrd (Leofwine, east)' },
    ...line('housecarl', 'a', [-32, 0, 32], -72, S, 'defend', { formation: 'shieldwall', scale: 0.95 }),
    { def: 'saxonArcher', side: 'a', x: -16, z: -80, facing: S, plan: 'screen' },
    { def: 'saxonArcher', side: 'a', x: 16, z: -80, facing: S, plan: 'screen' },
    { def: 'harold', side: 'a', x: 0, z: -75, facing: S, plan: 'defend', name: 'Harold & Housecarl Guard', tag: 'general' },
    // Normans south, facing north: three named divisions (Bretons west
    // under Alan Rufus, Normans centre, French/Flemish east under
    // Eustace), each layered archers, spear infantry, knights.
    { def: 'normanArcher', side: 'b', x: -80, z: 38, facing: N, plan: 'screen', scale: 1.15, name: 'Breton Archers' },
    { def: 'normanArcher', side: 'b', x: -16, z: 38, facing: N, plan: 'screen', scale: 1.15, name: 'Norman Archers' },
    { def: 'normanArcher', side: 'b', x: 16, z: 38, facing: N, plan: 'screen', scale: 1.15, name: 'Norman Crossbowmen' },
    { def: 'normanArcher', side: 'b', x: 80, z: 38, facing: N, plan: 'screen', scale: 1.15, name: 'French Archers' },
    { def: 'normanInfantry', side: 'b', x: -80, z: 58, facing: N, plan: 'advance', scale: 1.15, name: 'Breton Infantry (Alan Rufus)' },
    { def: 'normanInfantry', side: 'b', x: 0, z: 58, facing: N, plan: 'advance', scale: 1.15, name: 'Norman Infantry' },
    { def: 'normanInfantry', side: 'b', x: 80, z: 58, facing: N, plan: 'advance', scale: 1.15, name: 'French & Flemish Infantry (Eustace)' },
    { def: 'normanKnight', side: 'b', x: -98, z: 84, facing: N, plan: 'flank', scale: 1.1, name: 'Breton Knights' },
    { def: 'normanKnight', side: 'b', x: -62, z: 84, facing: N, plan: 'flank', scale: 1.1, name: 'Breton Knights' },
    ...line('normanKnight', 'b', [-18, 18], 84, N, 'flank', { scale: 1.1 }),
    { def: 'normanKnight', side: 'b', x: 62, z: 84, facing: N, plan: 'flank', scale: 1.1, name: 'French Knights' },
    { def: 'normanKnight', side: 'b', x: 98, z: 84, facing: N, plan: 'flank', scale: 1.1, name: 'French Knights' },
    { def: 'william', side: 'b', x: 0, z: 108, facing: N, plan: 'reserve', name: 'William & Household Knights', tag: 'general' },
  ],
},
// --------------------------------------------------------- 1314 Bannockburn
// Spec: empire-reference/specs-western.md s3, Day 2 dawn on the real
// axis: Scots WEST on the New Park/Dryfield terrace facing EAST, English
// EAST on the Carse facing WEST, Bannock Burn south flank, Pelstream
// Burn north flank, burns converging east to the Forth, marsh tongue
// behind the English, Stirling NW. No unit, camp or supply across a
// burn from its army (the old N-S layout bisected the English army).
{
  id: 'bannockburn', title: 'Bannockburn', year: '1314', era: 'Medieval',
  factionA: 'Scotland', factionB: 'England', commanderA: 'Robert the Bruce', commanderB: 'Edward II',
  bannerA: 'cross', bannerB: 'cross', colorA: 0x2e4a7a, colorB: 0xa52a22, // saltire not in glyph set; cross on blue
  terrain: 2, terrainKind: 'fields', weather: 'dawn', fogDensity: 0.002, sunAngle: 1.2,
  objective: { type: 'rout',
    textA: 'Advance the schiltrons east in echelon and break the English army against the burns and the marsh. Stirling Castle surrenders if not relieved today; make sure it is not relieved.',
    textB: 'Relieve Stirling: break the schiltrons or get a formed body west past the New Park to the castle road. Deploy the Welsh archers behind a guard, and do not charge spear hedges piecemeal.' },
  signature: 'The moving schiltron: spear blocks that keep cohesion while advancing downhill, pits beside the road, water on three sides of the English camp.',
  aiNotes: 'Scots advance schiltrons east in echelon, Keith held south-west for the archers; English AI charges cavalry first and deploys archers late and unguarded, as history did.',
  features: [
    { kind: 'woods', x: -165, z: 0, w: 90, d: 190, label: 'New Park / Dryfield' },
    { kind: 'woods', x: -150, z: -118, w: 100, d: 64 },
    { kind: 'building', x: -130, z: -145, w: 26, d: 16, label: 'Stirling Castle' },
    { kind: 'building', x: -72, z: -122, w: 20, d: 13, label: 'St Ninians' },
    // Day-1 covered pits flanking the Falkirk-Stirling road on its
    // south-east approach at the park edge: centres 14m either side of
    // the road line through (-20,125), long axes parallel to the road,
    // so the road runs through the 24m gap between them. (The old
    // centres sat 9m and 30m from the road, one of them across the
    // burn from the approach.)
    { kind: 'stakes', x: -18, z: 111, w: 38, d: 4, rot: -0.13, label: 'Covered pits (Day 1)' },
    { kind: 'stakes', x: -22, z: 139, w: 38, d: 4, rot: -0.13, label: 'Covered pits (Day 1)' },
    // Ford where the road crosses the Bannock Burn at (-86,90): the
    // crossing the English used to reach the Carse. Bridge kind is the
    // engine's inRiver exemption, i.e. the one wadeable point on the
    // burn; everywhere else the burn carves and slows as a river.
    { kind: 'bridge', x: -86, z: 90, w: 14, d: 30, rot: 0.95, label: 'Ford over the Bannock Burn' },
    { kind: 'tent', x: 122, z: 8, w: 18, d: 13, label: 'English camp on the Carse' },
    { kind: 'tent', x: 132, z: 36, w: 15, d: 11 }, { kind: 'supply', x: 118, z: -22, w: 18, d: 12, tag: 'supply' },
  ],
  zones: [
    // Wet Carse tongue between the burns, behind the English army:
    // rout hazard, not a spawn trap for the fighting line.
    { x: 155, z: 0, r: 50, kind: 'marsh' }, { x: 168, z: 48, r: 40, kind: 'marsh' },
    { x: 168, z: -48, r: 40, kind: 'marsh' },
    { x: -70, z: 114, r: 28, kind: 'rough' },
    { x: -165, z: 0, r: 58, kind: 'woods' }, { x: -150, z: -118, r: 44, kind: 'woods' },
  ],
  river: [
    { x1: -170, z1: 100, x2: 190, z2: 55, width: 12 },   // Bannock Burn, south flank
    { x1: -170, z1: -100, x2: 190, z2: -55, width: 10 }, // Pelstream Burn, north flank
    { x1: 198, z1: -160, x2: 198, z2: 160, width: 16 },  // River Forth, east edge
  ],
  road: [
    { x1: 170, z1: 150, x2: -40, z2: 122 },   // Falkirk-Stirling road, SE approach
    { x1: -40, z1: 122, x2: -128, z2: 60 },   // past the park edge, through the pits
    { x1: -128, z1: 60, x2: -130, z2: -138 }, // north to Stirling
  ],
  units: [
    // Scots west, facing east: four schiltrons in echelon, Bruce reserve
    // second line, Keith south-west held for the archers, few archers
    // beside the schiltrons, never a screen.
    { def: 'schiltronSpearman', side: 'a', x: -45, z: -50, facing: E, plan: 'advance', formation: 'schiltron', name: 'Moray\u2019s Schiltron (St Ninians side)' },
    { def: 'schiltronSpearman', side: 'a', x: -55, z: -15, facing: E, plan: 'advance', formation: 'schiltron', name: 'Edward Bruce\u2019s Schiltron' },
    { def: 'schiltronSpearman', side: 'a', x: -55, z: 25, facing: E, plan: 'advance', formation: 'schiltron', name: 'Douglas & Stewart\u2019s Schiltron' },
    { def: 'schiltronSpearman', side: 'a', x: -95, z: 0, facing: E, plan: 'reserve', formation: 'schiltron', name: 'Bruce\u2019s Schiltron (reserve)' },
    { def: 'scotsArcher', side: 'a', x: -75, z: -35, facing: E, plan: 'screen' },
    { def: 'scotsArcher', side: 'a', x: -75, z: 35, facing: E, plan: 'screen' },
    // Keith south-west, north of the burn and clear of its carve
    // (spec coord z=80 sat inside the burn's width at this x), with an
    // uncrossed ride east along the south flank to the Welsh archers.
    { def: 'scotsLightHorse', side: 'a', x: -85, z: 70, facing: E, plan: 'flank', name: 'Keith\u2019s Light Horse' },
    { def: 'bruce', side: 'a', x: -98, z: -16, facing: E, plan: 'reserve', name: 'Robert the Bruce & Guard', tag: 'general' },
    // English east, facing west, all on the same side of both burns:
    // heavy cavalry forward, Welsh archers offset on the south flank
    // where Keith can reach them, foot compressed behind, Edward II
    // and the camp on the carse tongue behind that.
    // Knight flank units at z=+/-46 (spec frontage -45..45): at +/-52
    // their formations reached into both burns' carves.
    ...[-46, -23, 0, 23, 46].map(z => ({ def: 'englishKnight1314', side: 'b' as Side, x: 35, z, facing: W, plan: 'assault' as AIPlan })),
    { def: 'englishArcher1314', side: 'b', x: 56, z: 26, facing: W, plan: 'screen', name: 'Welsh Archers' },
    { def: 'englishArcher1314', side: 'b', x: 64, z: 44, facing: W, plan: 'screen', name: 'Welsh Archers' },
    // Southernmost Welsh unit clear of the Bannock Burn carve (was
    // (56,64), inside the burn's width, spawning in depressed ground).
    { def: 'englishArcher1314', side: 'b', x: 58, z: 52, facing: W, plan: 'screen', name: 'Welsh Archers' },
    ...[-40, -13, 13, 40].map(z => ({ def: 'englishInfantry1314', side: 'b' as Side, x: 80, z, facing: W, plan: 'advance' as AIPlan })),
    { def: 'englishInfantry1314', side: 'b', x: 92, z: -27, facing: W, plan: 'reserve' },
    { def: 'englishInfantry1314', side: 'b', x: 92, z: 27, facing: W, plan: 'reserve' },
    { def: 'edwardII', side: 'b', x: 100, z: 0, facing: W, plan: 'reserve', name: 'Edward II & Household', tag: 'general' },
  ],
},
// --------------------------------------------------------------- 1346 Crecy
// Spec: empire-reference/specs-western.md s4, traditional slope (site
// disputed, briefing says so). English north-west on the slope facing
// south-east, compressed to facing south; three dismounted battles in
// depth, Prince west/right forward, Arundel east/left back, Edward
// reserve behind the Prince, windmill highest point. Maye west, Crecy
// behind the right, Wadicourt behind the left, wagon park ringed
// behind, pits before the position, French road ends at the slope foot.
// Bombards are ENGLISH (audit: they were on the French side).
{
  id: 'crecy', title: 'Crécy', year: '1346', era: 'Late Medieval',
  factionA: 'England', factionB: 'France', commanderA: 'Edward III', commanderB: 'Philip VI',
  bannerA: 'cross', bannerB: 'sun', colorA: 0xa52a22, colorB: 0x243a7a, // fleur-de-lis not in glyph set; sun on blue
  terrain: 1, terrainKind: 'fields', weather: 'overcast', fogDensity: 0.0018, sunAngle: 2.8,
  objective: { type: 'survive', seconds: 600,
    textA: 'Hold the slope to nightfall. Manage the arrow storm: longbow wings in herse, men-at-arms dismounted between them, reserve committed only on a breakthrough.',
    textB: 'Break a battle division before dark, above all the Prince\u2019s sector. Or refuse the piecemeal charges history made: deploy the Genoese with their pavises, dismount, and force a dawn battle.' },
  signature: 'Arrow storm management: longbow range and rate against finite arrows, pits on the slope, French divisions arriving in road column.',
  aiNotes: 'French AI is proud and piecemeal at normal difficulty: Genoese first, then mounted charges as divisions arrive. English hold the herse and shoot horses.',
  features: [
    { kind: 'building', x: -150, z: -55, w: 26, d: 16, label: 'Crécy-en-Ponthieu' },
    { kind: 'building', x: 152, z: -60, w: 22, d: 14, label: 'Wadicourt' },
    { kind: 'woods', x: -128, z: -30, w: 44, d: 60, label: 'Copse (right anchor)' },
    { kind: 'woods', x: 130, z: -26, w: 40, d: 56, label: 'Copse (left anchor)' },
    { kind: 'stakes', x: -46, z: -18, w: 88, d: 4, label: 'Pits before the position' },
    { kind: 'stakes', x: 46, z: -18, w: 88, d: 4, label: 'Pits before the position' },
    { kind: 'building', x: -30, z: -100, w: 16, d: 14, label: 'Windmill (Edward\u2019s post)' },
    { kind: 'supply', x: -78, z: -92, w: 20, d: 12, tag: 'supply', label: 'Arrow wagons' },
    // Fortified wagon park ringed behind the position, horses inside.
    { kind: 'supply', x: 8, z: -128, w: 24, d: 13, tag: 'supply', label: 'Wagon park' },
    { kind: 'fence', x: 8, z: -143, w: 76, d: 2 }, { kind: 'fence', x: 8, z: -113, w: 76, d: 2 },
    { kind: 'fence', x: -30, z: -128, w: 2, d: 30 }, { kind: 'fence', x: 46, z: -128, w: 2, d: 30 },
  ],
  zones: [
    { x: -46, z: -18, r: 30, kind: 'rough' }, { x: 46, z: -18, r: 30, kind: 'rough' },
    { x: -128, z: -30, r: 34, kind: 'woods' }, { x: 130, z: -26, r: 32, kind: 'woods' },
    { x: 0, z: 8, r: 42, kind: 'rough' }, // wet Vallee des Clercs floor
  ],
  river: [{ x1: -185, z1: -160, x2: -165, z2: 160, width: 10 }], // River Maye, west edge
  road: [{ x1: 70, z1: 160, x2: 15, z2: 35 }], // Abbeville road ends at the slope foot
  // Balance Dec 22: French fighting collapsed at 89s. French waves
  // scaled up, English bow wings trimmed: 664v906, an evening of
  // repeated charges with England still favourite on the slope.
  units: [
    // English north, facing south. Prince of Wales battle west/right
    // and forward with its own longbow herse wings; Arundel battle
    // east/left slightly back; Welsh spearmen behind each battle.
    ...line('longbowman', 'a', [-92, -80], -40, S, 'screen', { scale: 0.92 }),
    { def: 'longbowman', side: 'a', x: -24, z: -40, facing: S, plan: 'screen', scale: 0.92 },
    ...line('englishManAtArms1346', 'a', [-62, -46], -38, S, 'defend'),
    // Welsh spearmen BEHIND the Prince's men-at-arms (z=-38), second
    // rank guarding the longbow wings; z=-26 put them in front of the
    // battle, down-slope of the pits line's own side.
    { def: 'welshSpearman', side: 'a', x: -40, z: -46, facing: S, plan: 'defend', name: 'Welsh Spearmen' },
    { def: 'blackPrince', side: 'a', x: -55, z: -50, facing: S, plan: 'defend', name: 'Edward, Prince of Wales' },
    { def: 'longbowman', side: 'a', x: 12, z: -48, facing: S, plan: 'screen', scale: 0.92 },
    ...line('longbowman', 'a', [80, 92], -48, S, 'screen', { scale: 0.92 }),
    ...line('englishManAtArms1346', 'a', [34, 50], -52, S, 'defend'),
    { def: 'welshSpearman', side: 'a', x: 42, z: -62, facing: S, plan: 'defend', name: 'Welsh Spearmen' }, // behind Arundel's men (z=-52)
    // Early English guns in front, noise effect, presence disputed.
    { def: 'bombardCrewWest', side: 'a', x: -14, z: -26, facing: S, plan: 'hold', name: 'Ribauldequins (disputed)' },
    { def: 'bombardCrewWest', side: 'a', x: 14, z: -26, facing: S, plan: 'hold', name: 'Ribauldequins (disputed)' },
    { def: 'edwardIII', side: 'a', x: -55, z: -82, facing: S, plan: 'reserve', name: 'Edward III & Reserve', tag: 'general' },
    // French south, facing north, arrival-column shape: Genoese van
    // without pavises, Alencon mounted battle, second wave behind,
    // communal foot trailing, Philip in the rearguard.
    ...line('genoeseCrossbowman', 'b', [-48, -16, 16, 48], 44, N, 'screen', { scale: 1.15 }),
    ...line('frenchKnight1346', 'b', [-75, -45, -15, 15, 45, 75], 76, N, 'assault', { scale: 1.1 }),
    ...line('frenchKnight1346', 'b', [-45, -15, 15, 45], 98, N, 'assault', { scale: 1.15 }),
    ...line('frenchInfantry', 'b', [-54, -18, 18, 54], 118, N, 'column', { formation: 'column', scale: 1.1 }),
    { def: 'philipVI', side: 'b', x: 24, z: 132, facing: N, plan: 'reserve', name: 'Philip VI & Royal Household', tag: 'general' },
  ],
},
// ------------------------------------------------------------ 1410 Grunwald
// Spec: empire-reference/specs-western.md s5. NE-SW axis compressed to
// north: allies south-west (Polish heavy left, Czech mercenary centre,
// Smolensk hinge, Lithuanian/Tatar right on open ground), Order
// north-east on near-flat chosen ground (no 12m ridge), villages
// Grunwald west / Stebark NE / Lodwigowo south, Lake Lubien marsh SE
// behind the Lithuanians, wagon camp behind the Order toward Grunwald,
// pits labelled one-chronicle, no diagonal through-road.
{
  id: 'grunwald', title: 'Grunwald', year: '1410', era: 'Late Medieval',
  factionA: 'Poland-Lithuania', factionB: 'Teutonic Order', commanderA: 'Władysław Jagiełło & Vytautas', commanderB: 'Ulrich von Jungingen',
  bannerA: 'eagle', bannerB: 'cross', colorA: 0xa52a22, colorB: 0xe8e4da,
  terrain: 1, terrainKind: 'fields', weather: 'clear', fogDensity: 0.0016, sunAngle: 1.6,
  objective: { type: 'rout',
    textA: 'Destroy the Order\u2019s army and storm its wagon camp. Coordinate two wings with different tempers: Polish banners pin the centre, Lithuanian horse decides the flank, feint or no feint.',
    textB: 'Break one allied wing before the other can support it, or hold the prepared line to dusk: an allied army deep in Prussia cannot linger. Above all, judge the Lithuanian withdrawal correctly.' },
  signature: 'Two-wing coordination and the army-scale feigned retreat: a withdrawal that looks like rout, a rally off the flank, a return on your timing.',
  aiNotes: 'Order AI holds the prepared line and pursues a withdrawing wing aggressively; allied AI feints with Vytautas, pins with the Poles, times the reserves.',
  features: [
    { kind: 'woods', x: -165, z: 10, w: 70, d: 110, label: 'Woods toward Grunwald' },
    { kind: 'woods', x: 165, z: -115, w: 80, d: 70, label: 'Woods toward Stębark' },
    { kind: 'building', x: -175, z: -55, w: 24, d: 15, label: 'Grunwald' },
    { kind: 'building', x: 150, z: -140, w: 24, d: 15, label: 'Stębark' },
    { kind: 'building', x: -30, z: 150, w: 24, d: 15, label: 'Łodwigowo' },
    { kind: 'stakes', x: 0, z: -34, w: 60, d: 4, label: 'Pits (one chronicle)' },
    { kind: 'tent', x: -70, z: -125, w: 20, d: 14, label: 'Wagon camp' },
    { kind: 'tent', x: -35, z: -132, w: 18, d: 13 },
    { kind: 'supply', x: -52, z: -112, w: 22, d: 12, tag: 'supply' },
    { kind: 'fence', x: -52, z: -104, w: 84, d: 2, label: 'Wagon fort line' },
  ],
  zones: [
    { x: 0, z: -34, r: 26, kind: 'rough' },
    { x: 165, z: 95, r: 55, kind: 'marsh' }, // Lake Lubien marsh, SE behind Lithuanians
    { x: -140, z: 70, r: 34, kind: 'marsh' }, // marshy hollow, allied left rear
    { x: -165, z: 10, r: 46, kind: 'woods' }, { x: 165, z: -115, r: 44, kind: 'woods' },
  ],
  road: [{ x1: 138, z1: 160, x2: 150, z2: -140 }], // edge road Lodwigowo-Stebark, east
  units: [
    // Allies south, facing north: Polish banners left, Czech/Moravian
    // mercenaries centre screen, three Smolensk banners the hinge,
    // Lithuanian light horse and Tatar horse archers right on open
    // ground (not in the woods), second/third lines behind.
    ...line('polishKnight', 'a', [-102, -78, -54, -30], 62, N, 'advance'),
    { def: 'polishKnight', side: 'a', x: -66, z: 62, facing: N, plan: 'advance', name: 'Great Banner of Kraków' },
    ...line('czechMercenary', 'a', [-6, 14], 44, N, 'screen'),
    ...line('smolenskBanner', 'a', [34, 50, 66], 58, N, 'defend'),
    ...line('lithuanianHorse', 'a', [92, 122], 52, N, 'flank'),
    ...line('tatarAuxiliary', 'a', [110, 128], 30, N, 'skirmish'),
    ...line('polishKnight', 'a', [-52, -8, 36], 90, N, 'reserve'),
    { def: 'lithuanianHorse', side: 'a', x: 112, z: 84, facing: N, plan: 'reserve' },
    { def: 'vytautas', side: 'a', x: 105, z: 72, facing: N, plan: 'flank', name: 'Vytautas & Retinue' },
    { def: 'jagiello', side: 'a', x: -20, z: 116, facing: N, plan: 'reserve', name: 'Jagiełło & Royal Guard', tag: 'general' },
    // Order north, facing south: crossbow/foot screen, brother-knight
    // and service banners with Wallenrode massed east against the
    // Lithuanians, foot behind, damp-powder bombards, Ulrich with the
    // sixteen-banner reserve behind the line, off the wagon fence.
    ...line('crossbowman', 'b', [-60, -20, 20, 60], -44, S, 'screen'),
    ...line('teutonicBrother', 'b', [-90, -58, -26, 6, 38, 70], -56, S, 'defend'),
    { def: 'teutonicBrother', side: 'b', x: 92, z: -66, facing: S, plan: 'defend', name: 'Wallenrode\u2019s Banners' },
    ...line('teutonicInfantry', 'b', [-48, 0, 48], -76, S, 'defend'),
    ...line('bombardCrewWest', 'b', [-20, 20], -88, S, 'hold'),
    ...line('teutonicBrother', 'b', [-36, 36], -92, S, 'reserve'),
    { def: 'ulrich', side: 'b', x: 0, z: -92, facing: S, plan: 'reserve', name: 'Ulrich von Jungingen & Guard', tag: 'general' },
  ],
},
// ----------------------------------------------------------- 1415 Agincourt
// Spec: empire-reference/specs-western.md s1 (cinematic gate). English
// south at Maisoncelle facing north, French north blocking the Calais
// road facing south. Funnel woods stepped/tapered narrowing toward the
// English end (gap ~194m at the French line, ~150m at the English),
// Azincourt wood west, Tramecourt east, gentle rises both ends with a
// shallow dip between (heightmap profile), mud corridor centre, road
// N-S, no river. French vanguard wider than the English line, mounted
// horns forward at the wood edges, crossbows/guns behind the
// men-at-arms; Henry in the centre line, York east, Camoys west,
// longbow wings angled forward behind stakes, baggage at Maisoncelle.
{
  id: 'agincourt', title: 'Agincourt', year: '1415', era: 'Late Medieval',
  factionA: 'England', factionB: 'France', commanderA: 'Henry V', commanderB: 'Charles d\u2019Albret, Constable of France',
  bannerA: 'cross', bannerB: 'sun', colorA: 0xa52a22, colorB: 0x243a7a, // fleur-de-lis not in glyph set; sun on blue
  terrain: 2, terrainKind: 'fields', weather: 'overcast', fogDensity: 0.002, sunAngle: 2.0,
  objective: { type: 'rout',
    textA: 'Break the French vanguard and main battle and open the Calais road north. You cannot wait: advance into longbow range, replant the stakes, and make the mud fight for you.',
    textB: 'Destroy Henry\u2019s army or capture Henry. Or simply hold the road to nightfall: a starving English army that cannot pass has already lost. Patience is the winning plan.' },
  signature: 'Mud and frontage: armour weight against rain-soaked plough, a funnel too narrow for French numbers, stakes before the archers.',
  aiNotes: 'French AI crowds the vanguard with lords, charges the mounted horns at the archers early, feeds the second line into the press; English advance, stake, shoot horses, convert archers to melee.',
  features: [
    // Funnel woods, stepped segments (spec s1.2): west edge x=-95 at
    // the French end narrowing to x=-73 at the English end, east
    // mirrored x=99 to x=77.
    { kind: 'woods', x: -150, z: -95, w: 110, d: 90, label: 'Woods of Azincourt' },
    { kind: 'woods', x: -140, z: -10, w: 110, d: 90 },
    { kind: 'woods', x: -128, z: 75, w: 110, d: 90 },
    { kind: 'woods', x: 152, z: -95, w: 106, d: 90, label: 'Woods of Tramecourt' },
    { kind: 'woods', x: 142, z: -10, w: 106, d: 90 },
    { kind: 'woods', x: 130, z: 75, w: 106, d: 90 },
    { kind: 'building', x: -122, z: -140, w: 24, d: 15, label: 'Azincourt' },
    { kind: 'building', x: 124, z: -136, w: 24, d: 15, label: 'Tramecourt' },
    { kind: 'building', x: 0, z: 145, w: 26, d: 15, label: 'Maisoncelle' },
    { kind: 'supply', x: -30, z: 132, w: 20, d: 12, tag: 'supply', label: 'English baggage' },
    { kind: 'tent', x: -54, z: 140, w: 14, d: 10 }, { kind: 'tent', x: 40, z: 140, w: 14, d: 10 },
    { kind: 'stakes', x: -50, z: 52, w: 56, d: 4, label: 'Archers\u2019 stakes' },
    { kind: 'stakes', x: 50, z: 52, w: 56, d: 4, label: 'Archers\u2019 stakes' },
  ],
  zones: [
    // Mud corridor centre and French approach (core.ts converts these
    // marsh zones to mud for Agincourt); English men-at-arms centre on
    // firmer rising ground south of the mud, archer wings at its edge.
    { x: 0, z: -2, r: 62, kind: 'marsh' }, { x: 0, z: -42, r: 50, kind: 'marsh' },
    { x: -52, z: 28, r: 38, kind: 'marsh' }, { x: 52, z: 28, r: 38, kind: 'marsh' },
    { x: -140, z: -40, r: 52, kind: 'woods' }, { x: -132, z: 60, r: 48, kind: 'woods' },
    { x: 142, z: -40, r: 50, kind: 'woods' }, { x: 134, z: 60, r: 46, kind: 'woods' },
  ],
  road: [{ x1: 0, z1: 160, x2: 0, z2: -160 }], // Calais road through the defile
  // Balance Dec 22: France won the 720s dusk count at 548v852.
  // Moved to Curry's 4:3 shape (614v791): archer-heavy English
  // scaled up, French press trimmed, longbow ammo/melee up.
  units: [
    // English south, facing north: men-at-arms in three battles
    // (Camoys west/left, Henry centre in the line, York east/right),
    // longbow wings angled forward behind the stakes, second archer
    // echelon behind each wing. Archers outnumber men-at-arms about
    // four to one in game, five to one in the historical estimate.
    { def: 'longbowman', side: 'a', x: -62, z: 62, facing: N, plan: 'screen', scale: 1.1, name: 'Longbow Wing (west)' },
    { def: 'longbowman', side: 'a', x: -44, z: 66, facing: N, plan: 'screen', scale: 1.1 },
    { def: 'longbowman', side: 'a', x: 44, z: 66, facing: N, plan: 'screen', scale: 1.1 },
    { def: 'longbowman', side: 'a', x: 62, z: 62, facing: N, plan: 'screen', scale: 1.1, name: 'Longbow Wing (east)' },
    ...line('longbowman', 'a', [-54, -36, 36, 54], 80, N, 'screen', { scale: 1.1 }),
    { def: 'englishManAtArms1415', side: 'a', x: -24, z: 70, facing: N, plan: 'defend', scale: 1.2, name: 'Camoys\u2019 Battle (left)' },
    { def: 'englishManAtArms1415', side: 'a', x: 0, z: 70, facing: N, plan: 'defend', scale: 1.2, name: 'Centre Battle' },
    { def: 'englishManAtArms1415', side: 'a', x: 24, z: 70, facing: N, plan: 'defend', scale: 1.2, name: 'York\u2019s Battle (right)' },
    { def: 'henryV', side: 'a', x: 0, z: 77, facing: N, plan: 'defend', name: 'Henry V & Household', tag: 'general' },
    // French north, facing south: mounted horns slightly forward at
    // both wood edges, dismounted vanguard five blocks wider than the
    // English line, main battle a bowshot behind, crossbowmen and
    // guns pushed behind the men-at-arms for lack of room, mounted
    // rearguard and valets behind that.
    { def: 'frenchKnight1346', side: 'b', x: -86, z: -42, facing: S, plan: 'flank', name: 'Mounted Horn (Richemont, west)' },
    { def: 'frenchKnight1346', side: 'b', x: 86, z: -42, facing: S, plan: 'flank', name: 'Mounted Horn (Vendôme, east)' },
    ...line('frenchManAtArms1415', 'b', [-72, -36, 0, 36, 72], -58, S, 'advance', { scale: 0.95 }),
    { def: 'frenchCommander1415', side: 'b', x: 0, z: -68, facing: S, plan: 'advance', name: 'Constable d\u2019Albret & Guard', tag: 'general' },
    ...line('frenchManAtArms1415', 'b', [-54, -18, 18, 54], -88, S, 'reserve', { scale: 0.9 }),
    { def: 'crossbowman', side: 'b', x: -62, z: -104, facing: S, plan: 'screen', scale: 0.9, name: 'Crossbowmen (no room)' },
    { def: 'crossbowman', side: 'b', x: 62, z: -104, facing: S, plan: 'screen', scale: 0.9, name: 'Crossbowmen (no room)' },
    { def: 'bombardCrewWest', side: 'b', x: 0, z: -104, facing: S, plan: 'hold', name: 'French Guns (stuck behind)' },
    ...line('frenchInfantry', 'b', [-40, 0, 40], -120, S, 'reserve', { scale: 0.9 }),
  ],
},
];

// ----------------------------------------------------------------- history
export const MEDIEVAL_HISTORY: Record<string, BattleHistory> = {
  hastings: {
    id: 'hastings',
    title: 'Hastings',
    year: '1066',
    era: 'Medieval',
    hook: 'A shieldwall on a ridge, and the man who talked it downhill.',
    briefing: [
      'Harold Godwinson had destroyed a Norwegian invasion at Stamford Bridge on 25 September 1066, then force-marched south. William of Normandy landed at Pevensey on 28 September and ravaged Sussex to draw him down. Harold took position on the Senlac ridge astride the London road, with the Weald forest behind him, and waited.',
      'His army was all infantry: housecarls with Danish axes around the standards in the centre, thegns and southern fyrd on the wings. William\u2019s was combined arms in three divisions, Bretons, Normans and French, each layered archers, spearmen and mounted knights.',
      'For most of 14 October the wall held. Archery shot uphill into overlapping shields, infantry were repulsed, cavalry charges blunted on the slope. Then the Breton left broke, English pursued downhill and were destroyed in the open, and William, by his chroniclers\u2019 account, turned accident into method with deliberate feigned retreats.',
      'Hold the crest to dusk and William is stranded in hostile country. Break the wall\u2019s discipline and England changes hands. Harold was killed late in the day; the arrow in the eye is tradition, not established fact.',
    ],
    forces: 'Both sides about 7,000-8,000 is the conventional modern range. Harold\u2019s northern fyrd largely never arrived after Stamford Bridge; William\u2019s host included Breton, Flemish and French contingents as well as Normans.',
    whatHappened: 'Norman archery and infantry assaults failed frontally, as did cavalry charges. The Breton division fled, English right-wing troops pursued and were cut down, and a rumour that William was dead nearly routed the Normans until he showed his face. William of Poitiers reports two deliberate feigned retreats drawing more English off the crest. A final combined assault with high-angle archery broke the thinned wall; Harold and his brothers were killed, the housecarls died around the standards, and the fyrd fled into the Weald.',
    whyItMatters: 'William was crowned on Christmas Day 1066. England\u2019s ruling class, landholding, language and castle-building were transformed within a generation; the Norman Conquest is the hinge of English medieval history.',
    aftermathWin: 'The wall holds to dusk, which history\u2019s wall very nearly did. William cannot winter in a ravaged, hostile Sussex with Harold alive and the fyrd still gathering, so an English win here plausibly undoes the Conquest at birth.',
    aftermathLose: 'The crest is taken and Harold falls, as on 14 October 1066. The housecarls die around the Dragon standard, the fyrd scatter into the Weald, and William marches on London.',
    uncertainty: 'The arrow in Harold\u2019s eye is legend-grade: the earliest written version is from the 1080s, the near-contemporary Norman sources say nothing of it, the Carmen has four knights cutting him down, and the Bayeux Tapestry figure is genuinely ambiguous. Whether the feigned retreats were planned or a chroniclers\u2019 gloss on real routs is debated, as is whether Harold ordered the downhill pursuit or forbade it.',
    commanders: { a: 'Harold Godwinson, king of England', b: 'William, duke of Normandy' },
    unitNotes: {
      housecarl: 'Professional household troops with two-handed Danish axes, the hard core of the shieldwall.',
      fyrd: 'Shire levies, brave behind the wall and vulnerable the moment they chased downhill.',
      normanKnight: 'Mail, kite shield and couched lance; blunted by slope and wall, decisive against men in the open.',
      normanArcher: 'Shooting uphill into shields wasted arrows until high-angle plunging fire late in the day.',
    },
    dateLine: 'Saturday 14 October 1066, about 09:00 to dusk, an all-day battle',
    placeLine: 'Senlac ridge by modern Battle, East Sussex, about 50.915 N, 0.488 W',
    geography: 'A ridge running east-west astride the Hastings-London road, steep short front slope with marshy ground and a stream at its foot, sharply falling flanks, Caldbec Hill and the Andredsweald forest behind the English, and Telham Hill opposite to the south, where William formed up. The west slope, facing the Bretons, is the gentlest. Battle Abbey, founded on William\u2019s order, stands on the ridge; there was no abbey or village on the field in 1066.',
    deployment: 'English along the crest facing south, housecarls centre, fyrd wings under Gyrth and Leofwine, Harold in the line at the standards, few archers behind the wall. Normans advance north uphill from Telham Hill in three named divisions, Bretons west, Normans centre, French and Flemish east, each archers first, then infantry, then knights.',
    compression: 'The game compresses a ridge frontage of several hundred metres and a full day\u2019s fighting into one field and one clock. Division structure, slope, marshy foot and forest at the English back are real; exact unit positions are reconstruction.',
  },
  bannockburn: {
    id: 'bannockburn',
    title: 'Bannockburn',
    year: '1314',
    era: 'Medieval',
    hook: 'Spearmen who learned to walk, against knights who would not wait.',
    briefing: [
      'Stirling Castle would surrender unless relieved by 24 June 1314, under an agreement between its constable and Edward Bruce. Edward II marched north with the largest English army of the war to relieve it, and was told on arrival that battle was unnecessary. He fought anyway.',
      'Robert the Bruce held the New Park, a wooded royal hunting preserve astride the road, with covered pits dug beside it to force English cavalry off firm ground. On Day 2 the Scots stood west on the terrace facing east, the English east on the wet Carse between the Bannock Burn to the south and the Pelstream Burn to the north, water on three sides. His army was mostly spearmen in schiltrons, dense blocks he had drilled to advance, the Falkirk lesson learned: static schiltrons die to archery.',
      'On 23 June the English vanguard was checked on the road, Henry de Bohun was killed charging Bruce personally, and Moray\u2019s schiltron broke a flanking cavalry force. The English camped on the wet Carse. At dawn on 24 June Bruce attacked.',
      'Advance the schiltrons before the Welsh archers deploy properly, and use Keith\u2019s light horse on them when they do. As England, refuse the trap: guard your archers and stop charging spear hedges.',
    ],
    forces: 'Scots about 5,000-8,000, overwhelmingly schiltron spearmen with some 500 light horse under Robert Keith and few archers. English about 13,000-20,000, including 2,000-3,000 heavy cavalry and up to about 2,000 Welsh archers. Barbour\u2019s 100,000 English is fantasy and labelled as such.',
    whatHappened: 'Day 1 checked the English on the road and on the flank. After a sleepless night in formation on wet ground, the English were attacked at dawn on Day 2 by schiltrons advancing in echelon. Cavalry charged piecemeal and was pushed back into its own infantry, the archers were ridden down by Keith when finally deployed, and the English front compressed between burns and marsh. The rout ran into the Bannock Burn gorge and the Forth mires; Edward II was escorted off, Gloucester was killed, and the prisoner haul was enormous.',
    whyItMatters: 'Stirling Castle fell and Bruce\u2019s kingship was secured in practice. It was not instant independence: the war ran until the Treaty of Edinburgh-Northampton in 1328 recognised it.',
    aftermathWin: 'The schiltrons walk through the English army, as they did on St John\u2019s Day 1314. Stirling falls, Bruce is king in fact, and England takes fourteen more years to admit it in law.',
    aftermathLose: 'The schiltrons are shot apart or outflanked and Stirling is relieved. Historically Bruce\u2019s ground, pits and timing beat a much larger army; an English win here probably ends the Bruce kingship.',
    uncertainty: 'The Day 2 site is genuinely disputed: Historic Environment Scotland lists eight proposed sites and currently judges the Carse of Balquhiderock the stronger case, with the Dryfield terrace the main alternative; almost no battle archaeology has been recovered. This map follows the Carse reconstruction. The camp followers taken for a fresh army, the \u2018sma\u2019 folk\u2019, come from Barbour decades later and are semi-legendary.',
    commanders: { a: 'Robert the Bruce, king of Scots', b: 'Edward II of England' },
    unitNotes: {
      schiltronSpearman: 'Dense spear blocks drilled to advance in echelon; cavalry cannot break them frontally, archery can.',
      scotsLightHorse: 'Keith\u2019s roughly 500 horse, held for the archers and used exactly once, decisively.',
      englishKnight1314: 'Superb shock cavalry under quarrelling earls, spent piecemeal against spears, pits and marsh.',
      englishArcher1314: 'Welsh bowmen, the Falkirk-winning arm, deployed late and unguarded and ridden down.',
    },
    dateLine: 'Afternoon 23 June and dawn to midday 24 June 1314, St John\u2019s Day',
    placeLine: 'South of Stirling, about 56.093 N, 3.935 W; exact Day 2 site disputed',
    geography: 'New Park woods and the Dryfield terrace in the west, the Falkirk-Stirling road passing the park edge toward Stirling Castle in the north-west, and the Carse of Balquhiderock in the east: low, poorly drained Forth floodplain between the Bannock Burn south and the Pelstream Burn north, the burns converging east to the Forth. Prepared pits flanked the road. St Ninians guards the Scots north flank.',
    deployment: 'Day 2 dawn, real axis: Scots west facing east, Moray north by St Ninians, Edward Bruce and Douglas centre, Bruce reserve behind, Keith\u2019s horse south-west held for the archers. English east facing west on the Carse, knights forward, Welsh archers offset on the south flank, foot and Edward II and the camp behind, all on the same side of both burns.',
    compression: 'Two days are compressed into the Day 2 dawn battle on the Carse reconstruction, which is contested, at the real west-east axis. Pits, both burns, marsh, park, road and Stirling are real features; exact schiltron positions are not recoverable.',
  },
  crecy: {
    id: 'crecy',
    title: 'Crécy',
    year: '1346',
    era: 'Late Medieval',
    hook: 'Rain, Genoese crossbows, and fifteen charges into an arrow storm.',
    briefing: [
      'Edward III had forced the Blanchetaque tidal ford on the Somme on 24 August 1346 and rested a day on a slope between Crecy and Wadicourt, men-at-arms dismounted in three battles, longbowmen in herse salients on the wings, pits dug before the position, the sixteen-year-old Prince of Wales commanding the right.',
      'Philip VI\u2019s much larger army arrived late on 26 August, strung out on the Abbeville road after a thunderstorm. Philip ordered a halt for the night; his own army\u2019s momentum overrode him, and divisions fed into battle as they arrived, in failing light, with the sun in French faces.',
      'The Genoese crossbowmen went first, after a long march, their pavises still with the baggage. Outranged and outshot more than three to one, they recoiled and French knights charged through them, then uphill over wet, pitted ground into the longbows, again and again.',
      'Hold the slope and manage your arrows to nightfall. As France, the winning move is the one Philip ordered and could not enforce: stop, deploy properly, and fight at dawn.',
    ],
    forces: 'English 7,000-15,000 in modern estimates, three dismounted battles with longbow wings. French 20,000-30,000, including about 8,000 mounted men-at-arms and 2,000-6,000 Genoese crossbowmen; chronicler totals of 72,000-120,000 are inflated. Small numbers of early guns, ribauldequins and bombards, were present.',
    whatHappened: 'The Genoese duel was brief and one-sided. French mounted charges followed piecemeal into arrow storms on wet, pitted ground; the Prince\u2019s sector was hard-pressed at one point and Edward refused aid. John of Bohemia was killed, Philip was wounded and led off, the oriflamme was unfurled meaning no quarter, and by dark the French army had broken itself against the slope. The English did not pursue at night and marched on to besiege Calais.',
    whyItMatters: 'The longbow and dismounted men-at-arms system was validated against the greatest chivalry in Europe. Calais fell in 1347 and stayed English for two centuries; French noble losses were generational.',
    aftermathWin: 'The slope holds to nightfall, as it did on 26 August 1346. In the morning the field is yours, the road to Calais is open, and France has spent a generation of knights learning about longbows.',
    aftermathLose: 'A French division breaks the Prince\u2019s battle or reaches Edward, and the chevauchee ends in Picardy. Historically that needed French patience, which is exactly the counter-plan this scenario rewards.',
    uncertainty: 'The site is disputed: the traditional slope between Crecy-en-Ponthieu and Wadicourt is used here for recognisability, but a serious modern case places the battle over 5 km south near Domvast, and no decisive archaeology settles it. Rain-soaked crossbow strings are one chronicle explanation and disputed; \u2018let the boy win his spurs\u2019 is Froissart tradition, not a transcript.',
    commanders: { a: 'Edward III of England, Prince of Wales on the right', b: 'Philip VI of France' },
    unitNotes: {
      longbowman: 'Range, rate and arrow supply in one unit; wings in herse salients shot the charges from the flanks.',
      englishManAtArms1346: 'Dismounted by order, the anvil between the longbow wings.',
      genoeseCrossbowman: 'Elite professionals sent in tired, without pavises, against a weapon that outranged them.',
      frenchKnight1346: 'Courage in surplus, patience in deficit: charge after charge into the same arrow storm.',
      bombardCrewWest: 'Ribauldequins and small bombards: noise and frightened horses, not slaughter.',
    },
    dateLine: 'Late afternoon and evening, 26 August 1346, after a thunderstorm',
    placeLine: 'Traditional field between Crécy-en-Ponthieu and Wadicourt, Picardy, about 50.256 N, 1.888 E; site disputed',
    geography: 'A gentle slope facing south-east over the Vallee des Clercs, steeper before the English right than the left, River Maye and Crecy village behind the right flank, Wadicourt behind the left, copses inside the anchors, pits dug before the position, wagon park ringed behind, windmill on the highest ground behind the line. The French road from Abbeville ends at the foot of the slope. The Domvast alternative site lies by the Forest of Crecy.',
    deployment: 'English in three dismounted battles in depth: the Prince west and forward with his own longbow herse wings, Arundel east and slightly back, Welsh spearmen behind each battle, Edward in reserve behind the Prince below the windmill, small English bombards in front if they were there at all. French arrive from the south-east in road column, Genoese van first, and deploy, or fail to, as they come up.',
    compression: 'Arrival waves, thunderstorm and dusk are compressed into one evening battle on the traditional site. The slope, pits, woods and herse deployment follow the standard reconstruction; the site itself is contested and the briefing says so.',
  },
  grunwald: {
    id: 'grunwald',
    title: 'Grunwald',
    year: '1410',
    era: 'Late Medieval',
    hook: 'Two swords sent as an insult, and a wing that vanished and returned.',
    briefing: [
      'On 15 July 1410 the Teutonic Order\u2019s army stood in the summer heat between Grunwald, Stebark and Lodwigowo while Jagiełło delayed, heard Mass, and let armoured men cook in the sun. Heraldic provocation arrived as two unsheathed swords. Light rain dampened the Order\u2019s bombard powder; two shots were reported, to no effect.',
      'The allied army was two armies: Polish heavy cavalry banners on the left under the great banner of Krakow, Czech mercenaries and the Smolensk banners toward the centre, and Vytautas\u2019s Lithuanian light horse and Tatar auxiliaries on the right. The Order had position, armour, bombards and a wagon camp, but only a few hundred brother-knights as its officer core.',
      'Vytautas attacked the Order\u2019s left and his wing withdrew, pursued by much of its cavalry. Whether that was a planned steppe-style feint or a real rout is the central source problem of the battle. The Smolensk banners stood and covered the Polish flank either way.',
      'Coordinate the wings, time the Lithuanian return, and storm the camp. As the Order, refuse the bait, crush the Polish centre first, and keep the Grand Master alive.',
    ],
    forces: 'Dlugosz counts banners: 51 Teutonic, 50 Polish, 40 Lithuanian. Modern estimates vary wildly, allies about 16,000-39,000 and the Order about 11,000-27,000; the commonly cited 39,000 against 27,000 is contested. Both armies were multi-ethnic coalitions, not nations in uniform.',
    whatHappened: 'After about an hour the Lithuanian wing withdrew under pursuit. The centre fight ground on, the great banner of Krakow fell and was recovered, and Ulrich von Jungingen led sixteen reserve banners, about a third of his army, against the Polish right and the king, who was nearly reached. Then the Lithuanians returned onto Ulrich\u2019s rear; the Grand Master was killed, command collapsed, the wagon camp was stormed, and the Order\u2019s field army was destroyed.',
    whyItMatters: 'Marienburg held through a 57-day siege and the Peace of Thorn in 1411 took little land, but the Order never recovered its power or its leadership. By most reckonings it was the largest battle of the era in northern and eastern Europe.',
    aftermathWin: 'The Order\u2019s army and leadership are destroyed, as on 15 July 1410. The honest sequel: Marienburg still holds, Thorn gives you little land, and the victory works by crippling the Order, not annexing it.',
    aftermathLose: 'The Order breaks a wing, kills a king or duke, or holds its line to dusk. Historically Ulrich\u2019s reserve charge nearly reached Jagiełło; an Order win here keeps Prussia a crusader state with its teeth.',
    uncertainty: 'Feigned or real: Dlugosz, writing some seventy years later from the Polish court, calls the Lithuanian withdrawal flight; the near-contemporary Cronica conflictus reads differently, and many modern historians see a planned feint while others object it does not fit the pattern. This game lets the player choose. Exact lines are reconstruction, the concealed pits rest on one chronicle and are labelled as such on the map, and who killed Ulrich is named differently in the sources.',
    commanders: { a: 'Władysław Jagiełło of Poland and Vytautas of Lithuania', b: 'Ulrich von Jungingen, Grand Master' },
    unitNotes: {
      polishKnight: 'Banner heavy cavalry; the great banner of Krakow fell and was recovered in the centre fight.',
      lithuanianHorse: 'Vytautas\u2019s right wing: feint or rout, they came back onto Ulrich\u2019s rear.',
      smolenskBanner: 'Three Ruthenian banners that stood when the wing went. The hinge of the battle.',
      tatarAuxiliary: 'Horse archers under Jalal al-Din, for whom the feigned retreat was native practice.',
      teutonicBrother: 'White mantle, black cross, a few hundred men as officer core; over two hundred died.',
      czechMercenary: 'Bohemian professionals in Polish pay. Jan Zizka\u2019s presence is possible, unproven.',
    },
    dateLine: '15 July 1410, standoff to about noon in summer heat, fighting into the evening',
    placeLine: 'Fields between Grunwald, Stębark and Łodwigowo, now northern Poland, about 53.485 N, 20.087 E',
    geography: 'Rolling, near-flat ground of about 4 square kilometres with patchy woods, marshy hollows and Lake Lubien south-east behind the Lithuanian wing. Grunwald village west, Stebark north-east, Lodwigowo south behind the allies. No hill will save anyone: the Order\u2019s chosen ground is a gentle rise, Jagiełło\u2019s post a viewpoint knoll.',
    deployment: 'Allies south-west, Polish banners west, Czech mercenaries centre, three Smolensk banners the hinge, Lithuanians and Tatars east on open ground, second and third lines behind, Jagiełło on his knoll. Order north-east: crossbow screen, banners with Wallenrode massed against the Lithuanians, foot behind, bombards, Ulrich and the reserve banners behind the line, wagon camp toward Grunwald.',
    compression: 'A 4-square-kilometre, ten-hour battle of banner units is compressed to one field; banner names mark the units that mattered. Exact lines are reconstruction and the feigned-retreat question is left to the player, as the sources leave it to historians.',
  },
  agincourt: {
    id: 'agincourt',
    title: 'Agincourt',
    year: '1415',
    era: 'Late Medieval',
    hook: 'A starving army, a narrow field, and mud that fought for England.',
    briefing: [
      'Henry V\u2019s army was sick with dysentery from the Harfleur siege, hungry, and seventeen days into a march with the Somme crossings blocked. On 25 October 1415, St Crispin\u2019s Day, the French blocked the Calais road between Azincourt and Tramecourt, on a narrow ploughed field between two woods, rain-soaked overnight.',
      'The English were mostly archers, perhaps five to one over men-at-arms. The French had far more men-at-arms than the frontage could deploy, too many great lords crowding the vanguard, and their crossbowmen and guns pushed behind. After three hours of standoff, Henry could not wait: waiting meant starving.',
      'So the archers pulled their stakes, advanced into longbow range, replanted them, and opened fire. French mounted wings broke on stakes and arrows and panicked back through their own advancing vanguard, which then crossed the mud in full armour into a press where men could barely swing a weapon.',
      'Make the mud and the corridor fight for you. As France, the winning plan is patience: hold the road, refuse the defile, and let hunger do the work.',
    ],
    forces: 'The numbers are the briefing centrepiece. Chroniclers give the French several times the English. Anne Curry, from administrative records, argues about 9,000 English against 12,000 French; Barker, Rogers and Sumption put the English at 6,000-9,000, mostly archers with 1,000-1,500 men-at-arms, against 12,000-15,000 or more French with far more men-at-arms. A popular video account puts the English at about 5,900, the low end of the modern range. This scenario fields the shape, roughly four archers to one man-at-arms in game, not a settled count.',
    whatHappened: 'English archery provoked the mounted wings, whose panic disordered the dismounted vanguard crossing the mud. The vanguard reached the English men-at-arms and pushed the thin line back; Henry was nearly beaten down and the Duke of York killed. Archers shot the flanks at close range, then dropped their bows and attacked with hatchets, swords and mallets as arrows ran out and the French press became a crush. The second line fed into the same press; French leaders were killed or captured wholesale. A raid on the English baggage and a seeming French regrouping then led Henry to order most prisoners killed, sparing the highest rank; the killing stopped when the threat passed.',
    whyItMatters: 'French nobility was decimated, the road to the conquest of Normandy and the Treaty of Troyes in 1420 opened, and Shakespeare\u2019s Henry V fixed the myth. The St Crispin speech is Shakespeare, not a transcript, and the numbers in the play are not the record.',
    aftermathWin: 'The vanguard and main battle break in the mud and the Calais road opens, as on 25 October 1415. The honest frame includes the prisoner killing after the baggage raid: exceptional even by contemporary standards, recorded with unease by chroniclers, and never a rewarded action here.',
    aftermathLose: 'France holds the road to nightfall or destroys Henry\u2019s army in the defile. Historically French patience was the winning plan and French pride refused it; losing as England to a patient France is the plausible alternate history.',
    uncertainty: 'Army sizes remain contested between Curry\u2019s administrative-records case and higher traditional estimates; the exact site is disputed, with no battle archaeology on the traditional field, and the woods\u2019 1415 extent is unrecoverable, though the funnel, mud and narrow English end are common ground in every reconstruction. Whether archers also stood between the battles, whether the French guns were present at all, and how many prisoners were killed are all unresolved. Erpingham\u2019s thrown baton and the Burgundian two-fingers story are tradition, labelled as such.',
    commanders: { a: 'Henry V of England', b: 'Charles d\u2019Albret, Constable of France, with Marshal Boucicaut' },
    unitNotes: {
      longbowman: 'Stakes, arrow storm, then hatchet and mallet when the sheaves ran out.',
      englishManAtArms1415: 'A thin line of full plate in the centre, hungry and sick, that did not break.',
      frenchManAtArms1415: 'Plate that turned arrows and exhausted its wearer in the mud press.',
      frenchKnight1346: 'The mounted wings, broken on stakes and arrows, panicking through their own infantry.',
      bombardCrewWest: 'French guns relegated behind the men-at-arms and stuck in the mud.',
    },
    dateLine: '25 October 1415, St Crispin\u2019s Day, wet night, advance late morning',
    placeLine: 'Between Azincourt and Tramecourt, Pas-de-Calais, about 50.463 N, 2.141 E',
    geography: 'A narrow open field, frontage roughly 750-900 metres, between the Woods of Azincourt west and Tramecourt east, larger in 1415 than today and narrowing toward the English end like a funnel, freshly ploughed and rain-soaked. Gentle rises at both ends with a shallow dip between: the English are not on a hill and not in the lowest ground. Maisoncelle and the baggage behind the English in the south, Azincourt north-west, Tramecourt north-east, Calais road through the defile, no river on the field.',
    deployment: 'English south facing north: men-at-arms in three battles, Camoys west, Henry in the centre line, York east, longbow wings angled forward behind stakes. French north facing south: mounted horns forward at the wood edges, a dismounted vanguard wider than the English line, main battle a bowshot behind, crossbowmen and guns pushed behind the men-at-arms for lack of room, rearguard and valets behind that.',
    compression: 'The corridor, mud and stake line are the battle and are modelled directly; army sizes follow the contested modern range in shape rather than as settled counts. The prisoner killing is narrated history, never a player action.',
  },
};
