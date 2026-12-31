// Troop kit definitions: one row per era/faction silhouette.
// Colors are strong faction blocks first, historical detail second - at battle
// zoom a man is 20 pixels tall, so coat + hat + shield + weapon must carry it.
import { weaponKind } from '../data/weapons/index.ts';
import type { WeaponKind } from './equipment.ts';
import type { Dress, DressRole } from './woodland-dress.ts';

// Swappable-part catalogs (asset skeleton, docs/ASSET_SKELETON.md):
// a Kit is one shared skeleton (art.ts buildSoldier) + one choice from
// each catalog below + colors. Const arrays are the single source the
// types derive from, so editors/tests can enumerate parts at runtime.
export const HAT_KINDS = [
  'galea', 'galeaCrest', 'dacianCap', 'kettle', 'greatHelm', 'cap',
  'furCap', 'janissary', 'turban', 'tricorn', 'mitre', 'shako', 'busby',
  'cuirassHelm', 'kepi', 'fez', 'hood',
] as const;
export type HatKind = typeof HAT_KINDS[number];
export const SHIELD_KINDS = ['scutum', 'round', 'kite', 'pavise', 'none'] as const;
export type ShieldKind = typeof SHIELD_KINDS[number];
export const ARMOR_KINDS = [
  'none', 'lorica', 'mail', 'plate', 'cuirass', 'coat',
] as const;
export type ArmorKind = typeof ARMOR_KINDS[number];

export interface Kit {
  id: string;
  name: string;
  era: string;
  coat: number;        // main faction color block
  facings: number;     // cuffs/collar/lapel accent
  legs: number;
  hat: HatKind;
  hatColor: number;
  armor: ArmorKind;
  shield: ShieldKind;
  shieldColor: number;
  weapon: WeaponKind;
  crossbelt?: boolean; // white diagonal belt (1700s readability cheat, historical)
  waistcoat?: number;  // 1750 waistcoat panel colour (defaults to legs)
  cloak?: number;      // cloak color if worn
  plume?: number;
  mounted?: boolean;
  horse?: number;
  commander?: boolean;
  dress?: Dress;       // Native nations: own clothes per man (woodland-dress.ts)
  dressRole?: DressRole;
  scale?: number;      // slight size variation, commanders a touch bigger
  note: string;        // historical basis / deliberate stylization
}

export const KITS: Kit[] = [
  { id: 'legionary', name: 'Roman Legionary', era: '106 AD', coat: 0xa32c22, facings: 0x7c1f18, legs: 0x6b4a35,
    hat: 'galea', hatColor: 0xb9b2a2, armor: 'lorica', shield: 'scutum', shieldColor: 0xa32c22, weapon: 'gladius',
    note: 'Lorica segmentata bands, curved scutum with gold wings, galea with neck guard. Shield enlarged ~15% for readability.' },
  { id: 'trajan', name: 'Trajan', era: '106 AD', coat: 0xb03028, facings: 0xd8b95a, legs: 0x7a3a2a,
    hat: 'galeaCrest', hatColor: 0xd8c98a, armor: 'cuirass', shield: 'round', shieldColor: 0xc9a24b, weapon: 'gladius',
    cloak: 0x8e1f2f, mounted: true, horse: 0x3a2a1c, commander: true, scale: 1.06,
    note: 'Gilded cuirass and transverse crest - an emperor should be findable in a melee. Crest is a readability stylization.' },
  { id: 'falxman', name: 'Dacian Falxman', era: '106 AD', coat: 0x6b5a3a, facings: 0x8a7a52, legs: 0xe6dcc4,
    hat: 'dacianCap', hatColor: 0x7a6a4a, armor: 'none', shield: 'none', shieldColor: 0x6b7a4a, weapon: 'falx',
    note: 'White trousers and soft cap from Trajan\'s Column; the two-handed falx raised overhead is the silhouette.' },
  { id: 'dacianArcher', name: 'Dacian Archer', era: '106 AD', coat: 0x5d6b4a, facings: 0x7a8a5a, legs: 0xe6dcc4,
    hat: 'dacianCap', hatColor: 0x8a7a5a, armor: 'none', shield: 'round', shieldColor: 0x5d6b4a, weapon: 'bow',
    note: 'Green-brown tunic against Roman red; bow arc reads at distance.' },
  { id: 'wallachian', name: 'Wallachian Infantry', era: '1330-1462', coat: 0x7a3b2e, facings: 0xc9a24b, legs: 0x4a3a2c,
    hat: 'kettle', hatColor: 0x9aa0a8, armor: 'mail', shield: 'pavise', shieldColor: 0x8a5a34, weapon: 'spear',
    note: 'Mail shirt, kettle helm, big pavise. Earthy red-brown vs Ottoman blue-green and Hungarian steel.' },
  { id: 'wallachianArcher', name: 'Wallachian Archer', era: '1330-1475', coat: 0x8a6a3a, facings: 0x6b4a2a, legs: 0x54432e,
    hat: 'cap', hatColor: 0x5d4630, armor: 'none', shield: 'none', shieldColor: 0x8a6a3a, weapon: 'bow',
    note: 'Peasant levy bowmen - the men who shot from the heights at Posada.' },
  { id: 'knight', name: 'Hungarian Knight', era: '1330', coat: 0xb8bcc2, facings: 0xa03028, legs: 0x9aa0a8,
    hat: 'greatHelm', hatColor: 0xc8ccd2, armor: 'plate', shield: 'kite', shieldColor: 0xa03028, weapon: 'lance',
    mounted: true, horse: 0x5d4630,
    note: 'Full steel, red-cross kite shield, couched lance with pennon. Brightest metal on the field - until the pass closes.' },
  { id: 'janissary', name: 'Janissary', era: '1395-1595', coat: 0x2e4a6b, facings: 0xc9a24b, legs: 0x3a3f4a,
    hat: 'janissary', hatColor: 0xe8e2d2, armor: 'coat', shield: 'none', shieldColor: 0x2e4a6b, weapon: 'handgun',
    note: 'Tall white bork cap is unmistakable at any zoom; deep blue coat vs Romanian reds and browns.' },
  { id: 'sipahi', name: 'Sipahi Horseman', era: '1395-1595', coat: 0x2e6b5e, facings: 0xd8b95a, legs: 0x6b3a2e,
    hat: 'turban', hatColor: 0xe8e2d2, armor: 'mail', shield: 'round', shieldColor: 0x2e6b5e, weapon: 'lance',
    mounted: true, horse: 0x7a5a3a,
    note: 'Turban, mail, round shield, teal-green coat - Ottoman cavalry reads instantly against boyar red.' },
  { id: 'vlad', name: 'Vlad the Impaler', era: '1462', coat: 0x2b2b30, facings: 0xa32c22, legs: 0x3a3230,
    hat: 'furCap', hatColor: 0x1f1c1a, armor: 'plate', shield: 'kite', shieldColor: 0x2b2b30, weapon: 'sword',
    cloak: 0x17151c, mounted: true, horse: 0x241c16, commander: true, scale: 1.06,
    note: 'Black fur cap, black cloak, dark plate with red accents. Deliberately the darkest figure on any field he is on.' },
  { id: 'boyar', name: 'Boyar Cavalry', era: '1462-1475', coat: 0x8e3324, facings: 0xd8b95a, legs: 0x4a3a2c,
    hat: 'furCap', hatColor: 0x3a2c22, armor: 'mail', shield: 'kite', shieldColor: 0x8e3324, weapon: 'lance',
    mounted: true, horse: 0x4a3423,
    note: 'Wallachian/Moldavian noble horsemen: fur cap, mail, red shield with gold boss.' },
  { id: 'stephen', name: 'Stephen the Great', era: '1475', coat: 0x7c1f2e, facings: 0xd8b95a, legs: 0x3f3230,
    hat: 'furCap', hatColor: 0x2e2118, armor: 'plate', shield: 'kite', shieldColor: 0x7c1f2e, weapon: 'sword',
    cloak: 0x5e1622, mounted: true, horse: 0x33241a, commander: true, scale: 1.05,
    note: 'Deep Moldavian red with gold; aurochs banner beside him does the heraldic work.' },
  { id: 'hajduk', name: 'Hajduk', era: '1595', coat: 0x5e4a6b, facings: 0xc9a24b, legs: 0x3e3644,
    hat: 'furCap', hatColor: 0x2c2620, armor: 'none', shield: 'none', shieldColor: 0x5e4a6b, weapon: 'handgun',
    note: 'Irregular Balkan infantry in Michael\'s army: fur cap, sash colors, arquebus. Purple-grey sets them apart from regulars.' },
  { id: 'michael', name: 'Michael the Brave', era: '1595', coat: 0xe8e0cc, facings: 0xa32c22, legs: 0x8a7a5a,
    hat: 'furCap', hatColor: 0xe8e0cc, armor: 'cuirass', shield: 'none', shieldColor: 0xe8e0cc, weapon: 'sword',
    cloak: 0xf2ead6, mounted: true, horse: 0xe2d8c2, commander: true, scale: 1.07,
    note: 'His famous white cloak and white horse - the one commander you can spot across a whole battlefield, as at Calugareni.' },
  // ---- c.1750 custom battle (Issue #27): one data row per uniform.
  // Red = British, Blue = French. Ian may still change the French white
  // line coat, so keep these as plain rows, no logic. Era '1750' also
  // selects the slimmer proportions + coat-tail torso in art.ts.
  { id: 'lineRed', name: 'Line Infantry (British)', era: '1750', coat: 0xb0241c, facings: 0xd9c48c, legs: 0xe9e2cf,
    hat: 'tricorn', hatColor: 0x1f1b19, armor: 'coat', shield: 'none', shieldColor: 0xb0241c, weapon: 'musket',
    crossbelt: true, waistcoat: 0x7d211b,
    note: 'Red coat, buff facings, cocked hat, white crossbelt and pack. Coat stays solid red at phone zoom.' },
  { id: 'lineBlue', name: 'Line Infantry (French)', era: '1750', coat: 0xcfcabb, facings: 0x2450a4, legs: 0xd8d3c4,
    hat: 'tricorn', hatColor: 0x1f1b19, armor: 'coat', shield: 'none', shieldColor: 0xcfcabb, weapon: 'musket',
    crossbelt: true, waistcoat: 0x2450a4,
    note: 'Pale grey-white coat, blue facings and waistcoat (planner pick, Ian may change): clearest against red at every zoom.' },
  { id: 'grenadierRed', name: 'Grenadiers (British)', era: '1750', coat: 0xb0241c, facings: 0xd9c48c, legs: 0xe9e2cf,
    hat: 'mitre', hatColor: 0xa32b22, armor: 'coat', shield: 'none', shieldColor: 0xb0241c, weapon: 'musket',
    crossbelt: true, waistcoat: 0x7d211b, scale: 1.05,
    note: 'Red coat, tall cloth mitre cap, bigger build. Was sharing the blue grenadier kit before Issue #27.' },
  { id: 'grenadierBlue', name: 'Grenadiers (French)', era: '1750', coat: 0x2450a4, facings: 0xa8322a, legs: 0xe9e2cf,
    hat: 'furCap', hatColor: 0x241b15, armor: 'coat', shield: 'none', shieldColor: 0x2450a4, weapon: 'musket',
    crossbelt: true, waistcoat: 0xe9e2cf, scale: 1.05,
    note: 'Blue coat, red facings, fur cap - the French grenadier silhouette against the British mitre.' },
  { id: 'lightRed', name: 'Light Infantry (British)', era: '1750', coat: 0xb0241c, facings: 0x4c6b3a, legs: 0x8a7a5c,
    hat: 'tricorn', hatColor: 0x1f1b19, armor: 'coat', shield: 'none', shieldColor: 0xb0241c, weapon: 'musket',
    crossbelt: true, waistcoat: 0x7d211b, scale: 0.97,
    note: 'Red coat, green facings, cocked hat (shako was wrong for c.1750).' },
  { id: 'lightBlue', name: 'Light Infantry (French)', era: '1750', coat: 0x2450a4, facings: 0xd0a93c, legs: 0xe9e2cf,
    hat: 'tricorn', hatColor: 0x1f1b19, armor: 'coat', shield: 'none', shieldColor: 0x2450a4, weapon: 'musket',
    crossbelt: true, waistcoat: 0xe9e2cf, scale: 0.97,
    note: 'Blue coat, yellow facings, cocked hat.' },
  { id: 'rifleRed', name: 'Rifle Skirmishers', era: '1750', coat: 0x46603a, facings: 0xa32b22, legs: 0x8a7a5c,
    hat: 'tricorn', hatColor: 0x1f1b19, armor: 'coat', shield: 'none', shieldColor: 0x46603a, weapon: 'musket',
    crossbelt: true, waistcoat: 0x35482c,
    note: 'Green coat lightened from the old near-black green so the regiment reads from far away on a phone.' },
  { id: 'heavyCavRed', name: 'Heavy Cavalry (British)', era: '1750', coat: 0xa32b22, facings: 0xd9c48c, legs: 0xd8c69a,
    hat: 'tricorn', hatColor: 0x1f1b19, armor: 'cuirass', shield: 'none', shieldColor: 0xa32b22, weapon: 'sword',
    waistcoat: 0x7d211b, mounted: true, horse: 0x2e211a,
    note: 'Red coat under a dark cuirass, cocked hat (crested helmet was wrong for c.1750).' },
  { id: 'heavyCavBlue', name: 'Heavy Cavalry (French)', era: '1750', coat: 0x2450a4, facings: 0xa8322a, legs: 0xd8c69a,
    hat: 'tricorn', hatColor: 0x1f1b19, armor: 'cuirass', shield: 'none', shieldColor: 0x2450a4, weapon: 'sword',
    waistcoat: 0xe9e2cf, mounted: true, horse: 0x2e211a,
    note: 'Blue coat, red facings, dark cuirass, cocked hat.' },
  { id: 'dragoonRed', name: 'Dragoons (British)', era: '1750', coat: 0xb0241c, facings: 0xd9c48c, legs: 0xd8c69a,
    hat: 'tricorn', hatColor: 0x1f1b19, armor: 'coat', shield: 'none', shieldColor: 0xb0241c, weapon: 'musket',
    waistcoat: 0x7d211b, mounted: true, horse: 0x6e452b,
    note: 'Red coat, cocked hat, musket on horseback.' },
  { id: 'dragoonBlue', name: 'Dragoons (French)', era: '1750', coat: 0x2450a4, facings: 0xe9e2cf, legs: 0xd8c69a,
    hat: 'tricorn', hatColor: 0x1f1b19, armor: 'coat', shield: 'none', shieldColor: 0x2450a4, weapon: 'musket',
    waistcoat: 0xe9e2cf, mounted: true, horse: 0x6e452b,
    note: 'Blue coat, cocked hat, musket on horseback.' },
  { id: 'hussarRed', name: 'Hussars (British)', era: '1750', coat: 0xa32b22, facings: 0xd8b95a, legs: 0x2e3a5d,
    hat: 'busby', hatColor: 0x2b2620, armor: 'coat', shield: 'none', shieldColor: 0xa32b22, weapon: 'saber',
    waistcoat: 0x7d211b, mounted: true, horse: 0x6e452b,
    note: 'Red dolman with gold braid facings, fur busby, curved saber. Not in the custom-battle table; kept side-coloured.' },
  { id: 'hussarBlue', name: 'Hussars (French)', era: '1750', coat: 0x2450a4, facings: 0xd8b95a, legs: 0x8a2e2e,
    hat: 'busby', hatColor: 0x2b2620, armor: 'coat', shield: 'none', shieldColor: 0x2450a4, weapon: 'saber',
    waistcoat: 0xe9e2cf, mounted: true, horse: 0x6e452b,
    note: 'Blue dolman, gold braid, red breeches, fur busby.' },
  { id: 'artilleryRed', name: 'Foot Artillery (British)', era: '1750', coat: 0xb0241c, facings: 0x2f4a86, legs: 0xe9e2cf,
    hat: 'tricorn', hatColor: 0x1f1b19, armor: 'coat', shield: 'none', shieldColor: 0xb0241c, weapon: 'sword',
    waistcoat: 0x7d211b,
    note: 'Ian decided: red coats with blue cuffs. Was blue before Issue #27, read as the other side.' },
  { id: 'artilleryBlue', name: 'Foot Artillery (French)', era: '1750', coat: 0x2450a4, facings: 0xa8322a, legs: 0xe9e2cf,
    hat: 'tricorn', hatColor: 0x1f1b19, armor: 'coat', shield: 'none', shieldColor: 0x2450a4, weapon: 'sword',
    waistcoat: 0xe9e2cf,
    note: 'Blue coat, red facings.' },
  { id: 'horseArtilleryBlue', name: 'Horse Artillery (French)', era: '1750', coat: 0x2450a4, facings: 0xa8322a, legs: 0xd8c69a,
    hat: 'tricorn', hatColor: 0x1f1b19, armor: 'coat', shield: 'none', shieldColor: 0x2450a4, weapon: 'sword',
    waistcoat: 0xe9e2cf,
    note: 'Blue coat, red facings. Crew serves on foot like the foot artillery (def is not mounted).' },
  { id: 'generalRed', name: 'General (British)', era: '1750', coat: 0xb0241c, facings: 0xd9c48c, legs: 0xd8c69a,
    hat: 'tricorn', hatColor: 0x1f1b19, armor: 'coat', shield: 'none', shieldColor: 0xb0241c, weapon: 'sword',
    waistcoat: 0x7d211b, mounted: true, horse: 0x3a2a20, commander: true, scale: 1.04,
    note: 'Red coat, gold sash (commander marker in art.ts), cocked hat.' },
  { id: 'generalBlue', name: 'General (French)', era: '1750', coat: 0x2450a4, facings: 0xe9e2cf, legs: 0xd8c69a,
    hat: 'tricorn', hatColor: 0x1f1b19, armor: 'coat', shield: 'none', shieldColor: 0x2450a4, weapon: 'sword',
    waistcoat: 0xe9e2cf, mounted: true, horse: 0x3a2a20, commander: true, scale: 1.04,
    note: 'Blue coat, gold sash, cocked hat.' },
  { id: 'romanian1877', name: 'Romanian Infantry', era: '1877', coat: 0x2e3d5c, facings: 0xa82c26, legs: 0x7a8aa8,
    hat: 'kepi', hatColor: 0x2e3d5c, armor: 'coat', shield: 'none', shieldColor: 0x2e3d5c, weapon: 'rifle',
    crossbelt: true,
    note: 'Dark blue tunic, kepi with red band, breech-loading rifle. Assaulting the Grivitsa redoubt.' },
  { id: 'ottoman1877', name: 'Ottoman Defender', era: '1877', coat: 0x3a4250, facings: 0xa82c26, legs: 0x5a6068,
    hat: 'fez', hatColor: 0xa82c26, armor: 'coat', shield: 'none', shieldColor: 0x3a4250, weapon: 'rifle',
    note: 'Red fez over blue-grey uniform - the defender silhouette in the earthworks.' },
];

export const KIT_BY_ID: Record<string, Kit> = Object.fromEntries(KITS.map(k => [k.id, k]));

export const SKIN_TONES = [0xe8b98f, 0xd9a06f, 0xc98a58, 0xb87a4e, 0xf0c8a0];

// ---------------------------------------------------------- kit plumbing
// Moved from units.ts kitFor (lane R asset audit): the def->kit mapping
// and the synthetic-kit fallback are art data, not sim logic. units.ts
// kitFor is now a one-line delegate; behavior identical.

/** Hand-authored kits for signature defs; everything else synthesizes
 *  from its UnitDef colors/hat/shield/weapon below. Every c.1750 def
 *  has its own row (Issue #27): red and blue never share a coat. */
export const KIT_ID_BY_DEF: Record<string, string> = {
  legionary: 'legionary', romanGeneral: 'trajan', falxman: 'falxman',
  dacianArcher: 'dacianArcher', wallachianInf: 'wallachian',
  wallachianArcher: 'wallachianArcher', knight: 'knight',
  janissary: 'janissary', janissaryBow: 'janissary', sipahi: 'sipahi',
  boyarCavalry: 'boyar', lineInfRed: 'lineRed', lineInfBlue: 'lineBlue',
  grenadierRed: 'grenadierRed', grenadierBlue: 'grenadierBlue',
  lightInfRed: 'lightRed', lightInfBlue: 'lightBlue',
  rifleLightRed: 'rifleRed',
  hussarRed: 'hussarRed', hussarBlue: 'hussarBlue',
  heavyCavRed: 'heavyCavRed', heavyCavBlue: 'heavyCavBlue',
  dragoonRed: 'dragoonRed', dragoonBlue: 'dragoonBlue',
  artilleryRed: 'artilleryRed', artilleryBlue: 'artilleryBlue',
  horseArtilleryBlue: 'horseArtilleryBlue',
  generalRed: 'generalRed', generalBlue: 'generalBlue',
  romanianInf1877: 'romanian1877', ottomanInf1877: 'ottoman1877',
};

/** Structural slice of UnitDef the synthetic kit reads (avoids a
 *  kits -> data import; UnitDef satisfies this shape). */
export interface KitSourceDef {
  name: string; coat: number; legs: number; hat: string; hatColor: number;
  shieldType: ShieldKind; shieldColor: number; weapon: string;
  armor: number; missile?: string; mounted?: boolean; general?: boolean;
  horseColor?: number;
}

const HAT_FROM_DEF: Record<string, HatKind> = {
  helmet: 'greatHelm', shako: 'shako', turban: 'turban', cap: 'cap',
  furcap: 'furCap', tricorn: 'tricorn', hood: 'hood',
  janissary: 'janissary', none: 'cap',
};
const WEAPON_FROM_DEF: Record<string, WeaponKind> = {
  spear: 'spear', pike: 'pike', sword: 'sword', falx: 'falx', bow: 'bow',
  crossbow: 'crossbow', musket: 'musket', rifle: 'rifle', lance: 'lance',
  axe: 'axe', club: 'axe', handgun: 'handgun',
};

/** Native nations' units: which clothes, and what sets the unit apart. */
const DRESS_BY_DEF: Record<string, [Dress, DressRole]> = {
  snWarrior: ['sixNations', 'warrior'], snYoung: ['sixNations', 'warrior'],
  snVeteran: ['sixNations', 'veteran'], snRifle: ['sixNations', 'scout'],
  snScout: ['sixNations', 'scout'], snBrant: ['sixNations', 'volunteers'],
  snChief: ['sixNations', 'leader'],
  ckWarrior: ['cherokee', 'warrior'], ckTown: ['cherokee', 'warrior'],
  ckCanoe: ['cherokee', 'veteran'], ckHunter: ['cherokee', 'scout'],
  ckScout: ['cherokee', 'scout'], ckLeader: ['cherokee', 'leader'],
};

/** Kit for a unit def: hand-authored when mapped (and mounted-ness
 *  agrees), else synthesized from the def's own visual fields. Every
 *  def therefore has a kit; adding a def needs no art work, adding a
 *  signature silhouette is one KITS row + one KIT_ID_BY_DEF entry. */
export function kitFromUnitDef(defKey: string, d: KitSourceDef): Kit {
  const known = KIT_BY_ID[KIT_ID_BY_DEF[defKey] || ''];
  if (known && !!known.mounted === !!d.mounted) return known;
  const [dress, dressRole] = DRESS_BY_DEF[defKey] ?? [];
  return {
    id: defKey, name: d.name, era: dress ? '1750' : '', dress, dressRole, coat: d.coat,
    facings: d.shieldColor, legs: d.legs,
    hat: HAT_FROM_DEF[d.hat] || 'cap', hatColor: d.hatColor,
    armor: d.armor > .65 ? 'plate' : d.armor > .4 ? 'mail'
      : d.armor > .15 ? 'coat' : 'none',
    shield: d.shieldType, shieldColor: d.shieldColor,
    weapon: dress ? 'musket' : WEAPON_FROM_DEF[d.weapon] || 'sword',
    crossbelt: !dress && !!d.missile && ['musket', 'rifle1877'].includes(weaponKind(d.missile)),
    mounted: !!d.mounted, horse: d.horseColor ?? 0x6b4a2e,
    commander: !!d.general, note: '',
  };
}

/** Every visual field of a kit, as a stable cache key. soldierGeometry
 *  keyed only on kit.id before lane R, so a swapped hat/coat/weapon on
 *  a kit with the same id silently returned the old geometry - the
 *  exact failure a swappable-parts pipeline must not have. */
export function kitSignature(kit: Kit): string {
  return [
    kit.id, kit.coat, kit.facings, kit.legs, kit.hat, kit.hatColor,
    kit.armor, kit.shield, kit.shieldColor, kit.weapon,
    kit.crossbelt ? 1 : 0, kit.cloak ?? '', kit.plume ?? '', kit.waistcoat ?? '',
    kit.commander ? 1 : 0, kit.dress ?? '', kit.dressRole ?? '',
    kit.mounted ? 1 : 0, kit.horse ?? '', kit.scale ?? '',
  ].join(':');
}

/** Runtime kit check for editors/imported kits: catalog membership +
 *  color ranges. Returns problems, empty = valid. */
export function validateKit(kit: Partial<Kit>): string[] {
  const problems: string[] = [];
  const color = (name: string, v: unknown, required = true) => {
    if (v === undefined && !required) return;
    if (!Number.isInteger(v) || (v as number) < 0 || (v as number) > 0xffffff)
      problems.push(`${name}: must be an integer 0x000000..0xffffff`);
  };
  if (!kit.id) problems.push('id: required');
  color('coat', kit.coat); color('facings', kit.facings);
  color('legs', kit.legs); color('hatColor', kit.hatColor);
  color('shieldColor', kit.shieldColor);
  color('cloak', kit.cloak, false); color('plume', kit.plume, false);
  color('horse', kit.horse, false);
  if (!HAT_KINDS.includes(kit.hat as HatKind))
    problems.push(`hat: must be one of ${HAT_KINDS.join('|')}`);
  if (!SHIELD_KINDS.includes(kit.shield as ShieldKind))
    problems.push(`shield: must be one of ${SHIELD_KINDS.join('|')}`);
  if (!ARMOR_KINDS.includes(kit.armor as ArmorKind))
    problems.push(`armor: must be one of ${ARMOR_KINDS.join('|')}`);
  // WeaponKind catalog lives in equipment.ts (three-importing); kits
  // stays three-free, so weapon membership is checked by the caller
  // against WEAPON_KINDS when needed.
  if (!kit.weapon) problems.push('weapon: required');
  if (kit.scale !== undefined
      && !(typeof kit.scale === 'number' && kit.scale > 0.5 && kit.scale < 2))
    problems.push('scale: must be in (0.5, 2)');
  return problems;
}
