// Troop kit definitions: one row per era/faction silhouette.
// Colors are strong faction blocks first, historical detail second - at battle
// zoom a man is 20 pixels tall, so coat + hat + shield + weapon must carry it.
import type { WeaponKind } from './equipment';

export type HatKind =
  | 'galea' | 'galeaCrest' | 'dacianCap' | 'kettle' | 'greatHelm' | 'cap' | 'furCap'
  | 'janissary' | 'turban' | 'tricorn' | 'mitre' | 'shako' | 'busby' | 'cuirassHelm'
  | 'kepi' | 'fez' | 'hood';
export type ShieldKind = 'scutum' | 'round' | 'kite' | 'pavise' | 'none';
export type ArmorKind = 'none' | 'lorica' | 'mail' | 'plate' | 'cuirass' | 'coat';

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
  cloak?: number;      // cloak color if worn
  plume?: number;
  mounted?: boolean;
  horse?: number;
  commander?: boolean;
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
  { id: 'lineRed', name: 'Line Infantry (Red)', era: '1700s', coat: 0xa82c26, facings: 0xe8e2d2, legs: 0xe0dac8,
    hat: 'tricorn', hatColor: 0x26221e, armor: 'coat', shield: 'none', shieldColor: 0xa82c26, weapon: 'musket',
    crossbelt: true,
    note: 'Red coat, white crossbelt, tricorn, bayonet fixed. The crossbelt is the single best readability device of the era.' },
  { id: 'lineBlue', name: 'Line Infantry (Blue)', era: '1700s', coat: 0x2c4a8a, facings: 0xe8e2d2, legs: 0xe0dac8,
    hat: 'tricorn', hatColor: 0x26221e, armor: 'coat', shield: 'none', shieldColor: 0x2c4a8a, weapon: 'musket',
    crossbelt: true,
    note: 'French blue counterpart for the custom battle; identical silhouette, opposite color block.' },
  { id: 'grenadier', name: 'Grenadier', era: '1700s', coat: 0x2c4a8a, facings: 0xc93a30, legs: 0xe0dac8,
    hat: 'mitre', hatColor: 0x8a2c26, armor: 'coat', shield: 'none', shieldColor: 0x2c4a8a, weapon: 'musket',
    crossbelt: true, scale: 1.05,
    note: 'Tall mitre cap and bigger build - elite infantry should look elite before you read the card.' },
  { id: 'hussar', name: 'Hussar', era: '1700s', coat: 0x2e6b8a, facings: 0xd8b95a, legs: 0xa82c26,
    hat: 'busby', hatColor: 0x2b2620, armor: 'coat', shield: 'none', shieldColor: 0x2e6b8a, weapon: 'saber',
    mounted: true, horse: 0x6b4a2e,
    note: 'Pelisse over one shoulder, gold braid suggestion, red breeches, fur busby, curved saber.' },
  { id: 'cuirassier', name: 'Cuirassier', era: '1700s', coat: 0x2c3a5e, facings: 0xd8b95a, legs: 0xd8d2c0,
    hat: 'cuirassHelm', hatColor: 0xb9b2a2, armor: 'cuirass', shield: 'none', shieldColor: 0x2c3a5e, weapon: 'sword',
    mounted: true, horse: 0x3f2f22,
    note: 'Polished breastplate catching the sun is the whole point of heavy cavalry.' },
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
