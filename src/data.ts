// Data-driven unit / weapon definitions. Adding a battle should mostly be
// new rows here + a scenario definition, not new engine code.

export interface WeaponDef {
  name: string; range: number; reload: number; // seconds
  sigma: number;        // angular spread multiplier (1 = smoothbore musket)
  penetration: number;  // 0..1 vs armor/shield
  arc: number;          // 0 flat, 1 high arcing (bows)
  speed: number;        // projectile m/s (visual travel)
  ammo: number;         // volleys
  smoke: number;        // 0..1 powder smoke
  note: string;
}
export const WEAPONS: Record<string, WeaponDef> = {
  pilum:      { name:'Pilum', range:32, reload:999, sigma:1.4, penetration:.75, arc:.55, speed:22, ammo:1, smoke:0, note:'Heavy Roman javelin, thrown once before the charge. Bends in shields.' },
  javelin:    { name:'Javelins', range:45, reload:7, sigma:1.5, penetration:.45, arc:.6, speed:26, ammo:8, smoke:0, note:'Skirmish javelins, harassment at short range.' },
  bow:        { name:'War bow', range:165, reload:6, sigma:1.15, penetration:.35, arc:1, speed:52, ammo:24, smoke:0, note:'Arcing arrow fire. Weak against good armor and big shields, deadly to exposed men.' },
  compositeBow:{ name:'Composite bow', range:180, reload:5, sigma:1.0, penetration:.42, arc:1, speed:58, ammo:26, smoke:0, note:'Short, powerful recurved bow of the steppe and Ottoman horse archers.' },
  crossbow:   { name:'Crossbow', range:150, reload:14, sigma:.55, penetration:.8, arc:.35, speed:70, ammo:20, smoke:0, note:'Slow to span, but punches through mail and plate.' },
  handgun:    { name:'Handgun', range:80, reload:36, sigma:1.7, penetration:.85, arc:0, speed:180, ammo:10, smoke:.8, note:'Early hand cannon on a tiller. Terrifying noise, wild accuracy.' },
  arquebus:   { name:'Arquebus', range:115, reload:32, sigma:1.25, penetration:.9, arc:0, speed:220, ammo:14, smoke:1, note:'Matchlock arquebus. Slow, smoky, lethal through armor.' },
  musket:     { name:'Smoothbore musket', range:145, reload:26, sigma:1, penetration:.92, arc:0, speed:260, ammo:16, smoke:1, note:'Flintlock musket. Volleys at 60-90m decide 1700s battles.' },
  rifle1877:  { name:'Breech-loading rifle', range:340, reload:7.5, sigma:.52, penetration:.95, arc:0, speed:380, ammo:40, smoke:.55, note:'1877 breechloader (Peabody / Martini type). Accurate at ranges muskets could not reach.' },
};

export interface ArtilleryDef {
  name: string; range: number; reload: number; speed: number; guns: number;
  canisterRange: number; // 0 = none
  bolt: boolean;         // ballista bolt vs round shot
  note: string;
}
export const ARTILLERY: Record<string, ArtilleryDef> = {
  ballista: { name:'Ballistae', range:260, reload:16, speed:78, guns:3, canisterRange:0, bolt:true, note:'Roman torsion engines hurling heavy bolts. Pick off men and smash timber.' },
  scorpion: { name:'Scorpiones', range:220, reload:11, speed:85, guns:3, canisterRange:0, bolt:true, note:'Light Roman bolt-shooters, accurate against individuals and crews.' },
  bombard:  { name:'Bombards', range:300, reload:46, speed:52, guns:2, canisterRange:0, bolt:false, note:'Early gunpowder bombards. Slow, inaccurate, morale-shaking.' },
  cannon1700:{ name:'12-pounder guns', range:520, reload:38, speed:95, guns:4, canisterRange:110, bolt:false, note:'Smoothbore field guns. Round shot bounces through ranks; canister shreds at close range.' },
  cannon1877:{ name:'Field guns (1877)', range:700, reload:20, speed:150, guns:4, canisterRange:140, bolt:false, note:'Rifled breech-loading field artillery. Long-ranged and accurate.' },
};

/** Braced formations hold their facing: a square/schiltron/shieldwall/
 *  testudo does not twist to chase the nearest enemy or an attack target
 *  (Ian: "squares twist a bit" under cavalry). Facing changes only on an
 *  ordered move (turn while marching / ordered destFacing) or a formation
 *  change re-dress. Routing still turns to flee. */
export function bracedFormation(f: string): boolean {
  return f === 'square' || f === 'schiltron' || f === 'shieldwall' || f === 'testudo';
}

export type HatType = 'helmet'|'shako'|'turban'|'cap'|'furcap'|'tricorn'|'hood'|'janissary'|'none';
export type ShieldType = 'scutum'|'round'|'kite'|'pavise'|'none';
export type WeaponVisual = 'spear'|'sword'|'falx'|'bow'|'crossbow'|'musket'|'rifle'|'lance'|'axe'|'club'|'handgun';

export interface UnitDef {
  name: string; men: number; speed: number; // m/s walk
  morale: number; quality: number;          // quality ~ accuracy/melee skill
  armor: number; shield: number;            // 0..1 protection
  melee: number; charge: number;            // relative power
  ap?: number; // armor-piercing 0..1 (falx, axe, mace)
  missile?: string; artillery?: string;
  mounted?: boolean; general?: boolean;
  formations: string[];
  coat: number; legs: number; hat: HatType; hatColor: number;
  shieldType: ShieldType; shieldColor: number; weapon: WeaponVisual;
  horseColor?: number;
  note: string;
}
const INF = ['line','column','loose'];
function u(d: Partial<UnitDef> & Pick<UnitDef,'name'|'coat'|'note'>): UnitDef {
  return { men:60, speed:1.55, morale:70, quality:1, armor:.1, shield:0, melee:1, charge:.6,
    formations:INF, legs:0xd8d2c0, hat:'cap', hatColor:0x333333, shieldType:'none', shieldColor:0x8a6d2f,
    weapon:'spear', ...d } as UnitDef;
}

export const UNITS: Record<string, UnitDef> = {
  // ---- 106 AD ----
  legionary: u({ name:'Legionaries', men:72, morale:86, quality:1.2, armor:.62, shield:.75, melee:1.35, missile:'pilum',
    formations:['line','column','shieldwall','testudo'], coat:0x9e2b25, legs:0x6b4a35, hat:'helmet', hatColor:0xb8b0a0,
    shieldType:'scutum', shieldColor:0xa03028, weapon:'sword',
    note:'Professional Roman heavy infantry. Big curved shield, mail or plate, short sword, and discipline that held an empire together.' }),
  auxilia: u({ name:'Auxilia', men:60, morale:74, quality:1.0, armor:.45, shield:.6, melee:1.05, missile:'javelin',
    formations:['line','column','loose','shieldwall'], coat:0x7a4a2e, legs:0x5d4630, hat:'helmet', hatColor:0xa89c88,
    shieldType:'round', shieldColor:0x7a5a34, weapon:'spear',
    note:'Non-citizen auxiliary infantry recruited across the empire, often from peoples Rome had just conquered.' }),
  romanArcher: u({ name:'Auxiliary Archers', men:44, morale:66, quality:1.05, armor:.18, melee:.55, missile:'bow', speed:1.7,
    formations:['line','loose'], coat:0x8a6a3a, legs:0x6b543a, hat:'cap', hatColor:0x5d4630, weapon:'bow',
    note:'Eastern auxiliary archers, prized specialists in Roman service.' }),
  romanCavalry: u({ name:'Auxiliary Cavalry', men:36, morale:76, quality:1.05, armor:.5, shield:.45, melee:1.15, charge:1.25,
    mounted:true, speed:4.6, formations:['line','column','wedge'], coat:0x8e3324, legs:0x6b4a35, hat:'helmet', hatColor:0xb8b0a0,
    shieldType:'round', shieldColor:0x8a4a2a, weapon:'lance', horseColor:0x6b4a2e,
    note:'Auxiliary horsemen for scouting, screening, and running down broken enemies.' }),
  ballistaCrew: u({ name:'Ballista Battery', men:24, morale:72, quality:1.1, armor:.3, melee:.5, artillery:'ballista', speed:1.0,
    coat:0x9e2b25, legs:0x6b4a35, hat:'helmet', hatColor:0xb8b0a0, weapon:'sword',
    note:'Legion artillery: torsion engines maintained by specialist crews.' }),
  scorpionCrew: u({ name:'Scorpion Battery', men:18, morale:72, quality:1.1, armor:.3, melee:.5, artillery:'scorpion', speed:1.05,
    coat:0x9e2b25, legs:0x6b4a35, hat:'helmet', hatColor:0xb8b0a0, weapon:'sword',
    note:'Light bolt-shooters, one per century on paper.' }),
  romanGeneral: u({ name:'Trajan & Guard', men:18, morale:95, quality:1.35, armor:.7, shield:.7, melee:1.5, mounted:true, general:true,
    speed:4.8, formations:['line','column'], coat:0xb03028, legs:0x7a3a2a, hat:'helmet', hatColor:0xd8c98a,
    shieldType:'round', shieldColor:0xc9a24b, weapon:'sword', horseColor:0x3a2a1c,
    note:'The emperor in person. His presence steadies Romans; his fall would shake the army.' }),

  dacianWarrior: u({ name:'Dacian Warriors', men:64, morale:76, quality:1.0, armor:.22, shield:.4, melee:1.15,
    formations:['line','column','loose'], coat:0x5d6b4a, legs:0xe0d8c8, hat:'cap', hatColor:0x8a7a5a,
    shieldType:'round', shieldColor:0x6b7a4a, weapon:'spear',
    note:'Dacian infantry in white trousers and the Phrygian-style cap shown on Trajan\u2019s Column.' }),
  falxman: u({ name:'Falxmen', men:52, morale:82, quality:1.15, armor:.15, melee:1.5, charge:.9, ap:.65,
    formations:['line','loose','column'], coat:0x6b5a3a, legs:0xe0d8c8, hat:'cap', hatColor:0x7a6a4a, weapon:'falx',
    note:'The two-handed curved falx could split helmets and shields; Rome reinforced its helmets because of it.' }),
  dacianArcher: u({ name:'Dacian Archers', men:48, morale:68, quality:1.05, armor:.1, melee:.5, missile:'bow', speed:1.75,
    formations:['line','loose'], coat:0x7a7a52, legs:0xe0d8c8, hat:'cap', hatColor:0x8a7a5a, weapon:'bow',
    note:'Dacian bowmen shooting from walls and heights.' }),
  dacianNoble: u({ name:'Dacian Nobles', men:40, morale:85, quality:1.2, armor:.5, shield:.5, melee:1.35, charge:1.1,
    formations:['line','column','shieldwall'], coat:0x4a5d3a, legs:0xd8cdb4, hat:'cap', hatColor:0x5d4a2e,
    shieldType:'round', shieldColor:0x4a5d3a, weapon:'sword',
    note:'The pileati, cap-wearing Dacian aristocracy, the kingdom\u2019s military core.' }),
  dacianCavalry: u({ name:'Dacian Cavalry', men:34, morale:76, quality:1.05, armor:.3, shield:.4, melee:1.1, charge:1.15, missile:'javelin',
    mounted:true, speed:4.8, formations:['line','column','wedge','loose'], coat:0x5d6b4a, legs:0xe0d8c8, hat:'cap', hatColor:0x8a7a5a,
    shieldType:'round', shieldColor:0x6b7a4a, weapon:'lance', horseColor:0x7a5a3a,
    note:'Dacian horsemen with the dragon standard, the draco, streaming above them.' }),
  decebalus: u({ name:'Decebalus & Retinue', men:16, morale:92, quality:1.3, armor:.55, shield:.55, melee:1.45, mounted:true, general:true,
    speed:4.8, formations:['line','column'], coat:0x3f5233, legs:0xd8cdb4, hat:'cap', hatColor:0xc9a24b,
    shieldType:'round', shieldColor:0xc9a24b, weapon:'falx', horseColor:0x2e2418,
    note:'King Decebalus, who twice fought Rome to a standstill. Historically he fled the falling capital and died soon after.' }),

  // ---- medieval ----
  knight: u({ name:'Knights', men:34, morale:88, quality:1.3, armor:.85, shield:.7, melee:1.6, charge:1.9,
    mounted:true, speed:4.9, formations:['line','column','wedge'], coat:0xb8bcc2, legs:0x9aa0a8, hat:'helmet', hatColor:0xc8ccd2,
    shieldType:'kite', shieldColor:0xa03028, weapon:'lance', horseColor:0x5d4630,
    note:'Armored lance cavalry. A charge on open ground breaks infantry; in a narrow pass, armor becomes a trap.' }),
  hungarianInf: u({ name:'Hungarian Infantry', men:60, morale:70, quality:.95, armor:.4, shield:.55, melee:1.0,
    formations:['line','column','shieldwall'], coat:0x8a3a3a, legs:0x6b543a, hat:'helmet', hatColor:0xa89c88,
    shieldType:'kite', shieldColor:0x8a3a3a, weapon:'spear',
    note:'Royal Hungarian foot soldiers marching with King Charles\u2019s army.' }),
  hungarianArcher: u({ name:'Hungarian Archers', men:44, morale:66, quality:1.0, armor:.2, melee:.55, missile:'bow', speed:1.7,
    formations:['line','loose'], coat:0x7a4a3a, legs:0x6b543a, hat:'cap', hatColor:0x5d4630, weapon:'bow',
    note:'Archers in Hungarian service, including Cuman and Székely horse-archer traditions on foot here.' }),
  crossbowman: u({ name:'Crossbowmen', men:42, morale:68, quality:1.05, armor:.3, shield:.35, melee:.6, missile:'crossbow', speed:1.6,
    formations:['line','loose'], coat:0x5d5d6b, legs:0x4a4a52, hat:'helmet', hatColor:0xa8a8b0,
    shieldType:'pavise', shieldColor:0x6b6b7a, weapon:'crossbow',
    note:'Crossbowmen behind pavises. Slow, but bolts pierce mail.' }),
  wallachianInf: u({ name:'Wallachian Infantry', men:60, morale:74, quality:1.0, armor:.28, shield:.45, melee:1.05,
    formations:['line','column','shieldwall','loose'], coat:0x3a5d8a, legs:0xd8d2c0, hat:'furcap', hatColor:0x3a2e20,
    shieldType:'round', shieldColor:0x3a5d8a, weapon:'spear',
    note:'Wallachian footmen of the voivode\u2019s host, fighting on ground they chose.' }),
  peasantMilitia: u({ name:'Peasant Militia', men:72, morale:62, quality:.8, armor:.05, shield:.15, melee:.8, missile:'javelin',
    formations:['loose','line','column'], coat:0xe3dcc8, legs:0xd8d2c0, hat:'cap', hatColor:0x8a7a5a, weapon:'axe',
    note:'Local peasants called out for the ambush, with axes, spears, and knowledge of every path.' }),
  wallachianArcher: u({ name:'Wallachian Archers', men:48, morale:70, quality:1.1, armor:.12, melee:.55, missile:'bow', speed:1.8,
    formations:['line','loose'], coat:0x4a6b8a, legs:0xd8d2c0, hat:'furcap', hatColor:0x3a2e20, weapon:'bow',
    note:'Archers on the heights: at Posada, height and surprise were worth more than numbers.' }),
  boyarCavalry: u({ name:'Boyar Cavalry', men:36, morale:82, quality:1.2, armor:.55, shield:.5, melee:1.4, charge:1.55,
    mounted:true, speed:5.0, formations:['line','column','wedge'], coat:0x2e4a7a, legs:0x8a2e2e, hat:'furcap', hatColor:0x2e2418,
    shieldType:'round', shieldColor:0x2e4a7a, weapon:'lance', horseColor:0x4a3626,
    note:'Boyars: the mounted landholding elite of Wallachia and Moldavia, the voivode\u2019s striking arm.' }),
  lightCavalryMed: u({ name:'Light Horsemen', men:36, morale:72, quality:1.05, armor:.25, shield:.35, melee:1.05, charge:1.2, missile:'javelin',
    mounted:true, speed:5.4, formations:['line','column','loose','wedge'], coat:0x6b7a4a, legs:0xd8d2c0, hat:'furcap', hatColor:0x3a2e20,
    shieldType:'round', shieldColor:0x6b7a4a, weapon:'lance', horseColor:0x8a6a44,
    note:'Fast local horsemen for screening, raiding, and pursuit.' }),
  voivode: u({ name:'Voivode & Guard', men:16, morale:94, quality:1.35, armor:.6, shield:.55, melee:1.5, mounted:true, general:true,
    speed:5.1, formations:['line','column'], coat:0x2e4a7a, legs:0x8a2e2e, hat:'furcap', hatColor:0xc9a24b,
    shieldType:'round', shieldColor:0xc9a24b, weapon:'sword', horseColor:0x241a10,
    note:'The voivode in person. His banner is the army\u2019s heart.' }),
  kingGuard: u({ name:'King & Royal Guard', men:18, morale:90, quality:1.3, armor:.85, shield:.7, melee:1.55, charge:1.6, mounted:true, general:true,
    speed:5.0, formations:['line','column','wedge'], coat:0xa03028, legs:0x9aa0a8, hat:'helmet', hatColor:0xd8c98a,
    shieldType:'kite', shieldColor:0xc9a24b, weapon:'lance', horseColor:0x3a2a1c,
    note:'The king and his household knights. Getting him out alive can matter more than winning.' }),

  // ---- Ottoman / 1400s-1500s ----
  janissary: u({ name:'Janissaries', men:56, morale:88, quality:1.25, armor:.3, melee:1.25, missile:'arquebus',
    formations:['line','column'], coat:0x2e6b5d, legs:0x3a5d8a, hat:'janissary', hatColor:0xe8e2d2, weapon:'musket',
    note:'The sultan\u2019s household infantry, among the first to make firearms their main weapon. Tall felt börk caps.' }),
  janissaryBow: u({ name:'Janissaries (bow)', men:56, morale:88, quality:1.25, armor:.3, melee:1.3, missile:'compositeBow',
    formations:['line','column'], coat:0x2e6b5d, legs:0x3a5d8a, hat:'janissary', hatColor:0xe8e2d2, weapon:'bow',
    note:'Janissaries of the 1400s still fought largely with bow and sword; firearms came to dominate later.' }),
  azap: u({ name:'Azaps', men:68, morale:64, quality:.85, armor:.15, shield:.35, melee:.9, missile:'bow',
    formations:['line','column','loose'], coat:0x8a7a4a, legs:0x6b5a3a, hat:'turban', hatColor:0xe8e2d2,
    shieldType:'round', shieldColor:0x8a7a4a, weapon:'bow',
    note:'Azap infantry: numerous, expendable in Ottoman battle order, often placed in front.' }),
  akinci: u({ name:'Akıncı Raiders', men:38, morale:70, quality:1.05, armor:.15, melee:1.0, charge:1.15, missile:'compositeBow',
    mounted:true, speed:5.6, formations:['loose','line','column'], coat:0x9e5a2e, legs:0x6b4a2e, hat:'turban', hatColor:0xd8cdb4, weapon:'bow', horseColor:0x7a5a3a,
    note:'Akıncı light raiders: fast horse archers who ravaged borderlands and screened the army.' }),
  sipahi: u({ name:'Sipahis', men:38, morale:80, quality:1.2, armor:.55, shield:.5, melee:1.4, charge:1.6,
    mounted:true, speed:5.1, formations:['line','column','wedge'], coat:0x7a2e3a, legs:0x4a3a5d, hat:'turban', hatColor:0xe8e2d2,
    shieldType:'round', shieldColor:0x7a2e3a, weapon:'lance', horseColor:0x5d4630,
    note:'Timariot sipahi cavalry, landholding horsemen who formed the Ottoman army\u2019s main striking force.' }),
  ottomanInf: u({ name:'Ottoman Infantry', men:64, morale:70, quality:.95, armor:.3, shield:.45, melee:1.05,
    formations:['line','column','shieldwall'], coat:0x6b4a6b, legs:0x5d4a3a, hat:'turban', hatColor:0xe8e2d2,
    shieldType:'round', shieldColor:0x6b4a6b, weapon:'spear',
    note:'Provincial Ottoman foot with spear, shield, and turban.' }),
  ottomanArcher: u({ name:'Ottoman Archers', men:48, morale:68, quality:1.1, armor:.12, melee:.55, missile:'compositeBow', speed:1.75,
    formations:['line','loose'], coat:0x7a6b3a, legs:0x6b5a3a, hat:'turban', hatColor:0xe8e2d2, weapon:'bow',
    note:'Composite-bow archers, a core Ottoman arm for centuries.' }),
  sultanGuard: u({ name:'Sultan & Kapıkulu Guard', men:18, morale:94, quality:1.35, armor:.6, shield:.5, melee:1.5, mounted:true, general:true,
    speed:5.1, formations:['line','column'], coat:0x8a1f2e, legs:0x3a5d8a, hat:'turban', hatColor:0xf2ead2,
    shieldType:'round', shieldColor:0xc9a24b, weapon:'sword', horseColor:0x1e1610,
    note:'The sultan and his household guard. Kill or capture him and the campaign collapses.' }),
  bombardCrew: u({ name:'Bombard Battery', men:20, morale:68, quality:.95, armor:.15, melee:.45, artillery:'bombard', speed:.85,
    coat:0x6b4a3a, legs:0x5d4a3a, hat:'turban', hatColor:0xe8e2d2, weapon:'club',
    note:'Early Ottoman siege guns, cast in bronze, hauled by oxen.' }),
  handgunner: u({ name:'Handgunners', men:42, morale:70, quality:1.0, armor:.2, melee:.65, missile:'handgun',
    formations:['line','loose'], coat:0x5d6b7a, legs:0xd8d2c0, hat:'furcap', hatColor:0x3a2e20, weapon:'handgun',
    note:'Moldavian/Wallachian handgunners: new technology, old courage.' }),
  szekelyInf: u({ name:'Székely Infantry', men:54, morale:80, quality:1.12, armor:.3, shield:.45, melee:1.15,
    formations:['line','column','shieldwall','loose'], coat:0x5d4a2e, legs:0xd8d2c0, hat:'furcap', hatColor:0x2e2418,
    shieldType:'round', shieldColor:0x8a6a2e, weapon:'spear',
    note:'Transylvanian Székely foot: held the valley centre at Vaslui, and guarded the Singureni road under Király at Călugăreni.' }),
  moldavianInf: u({ name:'Moldavian Infantry', men:60, morale:76, quality:1.02, armor:.3, shield:.5, melee:1.08,
    formations:['line','column','shieldwall','loose'], coat:0x7a2e2e, legs:0xd8d2c0, hat:'furcap', hatColor:0x2e2418,
    shieldType:'round', shieldColor:0x7a2e2e, weapon:'spear',
    note:'Moldavian foot under the aurochs-head banner.' }),
  moldavianArcher: u({ name:'Moldavian Archers', men:48, morale:72, quality:1.12, armor:.12, melee:.55, missile:'bow', speed:1.8,
    formations:['line','loose'], coat:0x8a4a3a, legs:0xd8d2c0, hat:'furcap', hatColor:0x2e2418, weapon:'bow',
    note:'Archers were Stephen the Great\u2019s massed missile arm at Vaslui.' }),
  cannonCrewMed: u({ name:'Field Guns', men:20, morale:70, quality:1.0, armor:.15, melee:.45, artillery:'bombard', speed:.9,
    coat:0x6b5a3a, legs:0xd8d2c0, hat:'furcap', hatColor:0x2e2418, weapon:'club',
    note:'Stephen\u2019s artillery, sited to fire into the Ottoman mass at close range.' }),

  // ---- 1700s custom battle ----
  lineInfRed: u({ name:'Line Infantry', men:64, morale:74, quality:1.02, armor:.05, melee:.95, missile:'musket',
    formations:['line','column','square','loose'], coat:0xa52a22, legs:0xe8e2d2, hat:'tricorn', hatColor:0x1e1a16, weapon:'musket',
    note:'Red-coated line infantry. Three ranks, volley fire, bayonet to finish.' }),
  lineInfBlue: u({ name:'Line Infantry', men:64, morale:74, quality:1.02, armor:.05, melee:.95, missile:'musket',
    formations:['line','column','square','loose'], coat:0x2e4a8a, legs:0xe8e2d2, hat:'tricorn', hatColor:0x1e1a16, weapon:'musket',
    note:'Blue-coated line infantry. Three ranks, volley fire, bayonet to finish.' }),
  grenadierRed: u({ name:'Grenadiers', men:52, morale:84, quality:1.22, armor:.06, melee:1.2, missile:'musket',
    formations:['line','column','square'], coat:0xa52a22, legs:0xe8e2d2, hat:'furcap', hatColor:0x2e2418, weapon:'musket',
    note:'Tall picked men in fur caps, held for the decisive push.' }),
  grenadierBlue: u({ name:'Grenadiers', men:52, morale:84, quality:1.22, armor:.06, melee:1.2, missile:'musket',
    formations:['line','column','square'], coat:0x2e4a8a, legs:0xe8e2d2, hat:'furcap', hatColor:0x2e2418, weapon:'musket',
    note:'Tall picked men in fur caps, held for the decisive push.' }),
  lightInfRed: u({ name:'Light Infantry', men:40, morale:72, quality:1.15, armor:.04, melee:.8, missile:'musket', speed:1.85,
    formations:['loose','line','column'], coat:0x8e2a22, legs:0x3a4a3a, hat:'shako', hatColor:0x1e1a16, weapon:'musket',
    note:'Skirmishers in loose order: hard to hit, good shots, weak in melee.' }),
  lightInfBlue: u({ name:'Light Infantry', men:40, morale:72, quality:1.15, armor:.04, melee:.8, missile:'musket', speed:1.85,
    formations:['loose','line','column'], coat:0x2a3f7a, legs:0x3a4a3a, hat:'shako', hatColor:0x1e1a16, weapon:'musket',
    note:'Skirmishers in loose order: hard to hit, good shots, weak in melee.' }),
  heavyCavRed: u({ name:'Heavy Cavalry', men:36, morale:82, quality:1.18, armor:.35, melee:1.45, charge:1.85,
    mounted:true, speed:5.0, formations:['line','column','wedge'], coat:0xa52a22, legs:0xe8e2d2, hat:'helmet', hatColor:0xb8b0a0, weapon:'sword', horseColor:0x4a3626,
    note:'Cuirassiers and heavy dragoons: shock cavalry for breaking shaken infantry.' }),
  heavyCavBlue: u({ name:'Heavy Cavalry', men:36, morale:82, quality:1.18, armor:.35, melee:1.45, charge:1.85,
    mounted:true, speed:5.0, formations:['line','column','wedge'], coat:0x2e4a8a, legs:0xe8e2d2, hat:'helmet', hatColor:0xb8b0a0, weapon:'sword', horseColor:0x4a3626,
    note:'Cuirassiers and heavy dragoons: shock cavalry for breaking shaken infantry.' }),
  hussarRed: u({ name:'Hussars', men:36, morale:76, quality:1.12, armor:.08, melee:1.15, charge:1.4,
    mounted:true, speed:5.7, formations:['line','column','loose','wedge'], coat:0x7a1f1f, legs:0x2e3a5d, hat:'shako', hatColor:0x1e1a16, weapon:'sword', horseColor:0x7a5a3a,
    note:'Light cavalry for flanks, guns, and pursuit of routers.' }),
  hussarBlue: u({ name:'Hussars', men:36, morale:76, quality:1.12, armor:.08, melee:1.15, charge:1.4,
    mounted:true, speed:5.7, formations:['line','column','loose','wedge'], coat:0x3a5da8, legs:0x8a2e2e, hat:'shako', hatColor:0x1e1a16, weapon:'sword', horseColor:0x7a5a3a,
    note:'Light cavalry for flanks, guns, and pursuit of routers.' }),
  artilleryRed: u({ name:'Foot Artillery', men:26, morale:72, quality:1.05, armor:.05, melee:.5, artillery:'cannon1700', speed:1.15,
    coat:0x3a4a6b, legs:0xe8e2d2, hat:'tricorn', hatColor:0x1e1a16, weapon:'sword',
    note:'Four 12-pounders. Round shot at range, canister up close. Crews die easily to cavalry.' }),
  artilleryBlue: u({ name:'Foot Artillery', men:26, morale:72, quality:1.05, armor:.05, melee:.5, artillery:'cannon1700', speed:1.15,
    coat:0x2e3a5d, legs:0xe8e2d2, hat:'tricorn', hatColor:0x1e1a16, weapon:'sword',
    note:'Four 12-pounders. Round shot at range, canister up close. Crews die easily to cavalry.' }),
  generalRed: u({ name:'General & Staff', men:14, morale:92, quality:1.3, armor:.15, melee:1.25, mounted:true, general:true,
    speed:5.2, formations:['line','column'], coat:0xb03028, legs:0xe8e2d2, hat:'tricorn', hatColor:0x1e1a16, weapon:'sword', horseColor:0x241a10,
    note:'The general. Nearby troops fight harder; his death shakes the whole army.' }),
  generalBlue: u({ name:'General & Staff', men:14, morale:92, quality:1.3, armor:.15, melee:1.25, mounted:true, general:true,
    speed:5.2, formations:['line','column'], coat:0x2e4a8a, legs:0xe8e2d2, hat:'tricorn', hatColor:0x1e1a16, weapon:'sword', horseColor:0x241a10,
    note:'The general. Nearby troops fight harder; his death shakes the whole army.' }),

  // ---- 1877 ----
  romanianInf1877: u({ name:'Romanian Infantry', men:64, morale:78, quality:1.08, armor:.02, melee:.95, missile:'rifle1877',
    formations:['line','column','loose'], coat:0x2e3a5d, legs:0x8a8a92, hat:'cap', hatColor:0x2e3a5d, weapon:'rifle',
    note:'Romanian dorobanți and line infantry with breech-loading rifles, storming the Grivița redoubt.' }),
  romanianHunter1877: u({ name:'Vânători (Hunters)', men:48, morale:82, quality:1.2, armor:.02, melee:1.0, missile:'rifle1877', speed:1.8,
    formations:['loose','line','column'], coat:0x3a4a3a, legs:0x6b6b62, hat:'cap', hatColor:0x3a4a3a, weapon:'rifle',
    note:'Vânători light infantry battalions, among the first into the redoubt.' }),
  russianInf1877: u({ name:'Russian Infantry', men:64, morale:80, quality:1.02, armor:.02, melee:1.05, missile:'rifle1877',
    formations:['line','column','loose'], coat:0x3a5d3a, legs:0x5d6b5d, hat:'cap', hatColor:0x3a5d3a, weapon:'rifle',
    note:'Russian infantry attacking alongside the Romanians at Grivița.' }),
  ottomanInf1877: u({ name:'Ottoman Infantry', men:64, morale:80, quality:1.05, armor:.02, melee:1.0, missile:'rifle1877',
    formations:['line','column','loose'], coat:0x2e2e3a, legs:0x3a3a44, hat:'turban', hatColor:0x8a2e2e, weapon:'rifle',
    note:'Osman Pasha\u2019s infantry in earthworks, with modern breechloaders of their own. The fez reads red at distance.' }),
  ottomanReserve1877: u({ name:'Ottoman Reserves', men:60, morale:78, quality:1.0, armor:.02, melee:1.0, missile:'rifle1877',
    formations:['line','column','loose'], coat:0x35353f, legs:0x3a3a44, hat:'turban', hatColor:0x8a2e2e, weapon:'rifle',
    note:'Counterattack reserves behind the redoubt.' }),
  artillery1877Ro: u({ name:'Romanian Artillery', men:26, morale:74, quality:1.1, armor:.02, melee:.5, artillery:'cannon1877', speed:1.15,
    coat:0x2e3a5d, legs:0x8a8a92, hat:'cap', hatColor:0x2e3a5d, weapon:'sword',
    note:'Rifled field guns preparing the assault.' }),
  artillery1877Ot: u({ name:'Ottoman Artillery', men:26, morale:74, quality:1.05, armor:.02, melee:.5, artillery:'cannon1877', speed:1.15,
    coat:0x2e2e3a, legs:0x3a3a44, hat:'turban', hatColor:0x8a2e2e, weapon:'sword',
    note:'Guns inside and behind the redoubt earthworks.' }),
  cavalry1877: u({ name:'Călărași Cavalry', men:34, morale:76, quality:1.1, armor:.05, melee:1.2, charge:1.45,
    mounted:true, speed:5.5, formations:['line','column','loose'], coat:0x5d3a2e, legs:0x8a8a92, hat:'cap', hatColor:0x5d3a2e, weapon:'sword', horseColor:0x6b4a2e,
    note:'Romanian călărași light cavalry. Brave, but rifles make frontal charges costly by 1877.' }),
  commander1877Ro: u({ name:'Romanian Command', men:12, morale:90, quality:1.25, armor:.05, melee:1.1, mounted:true, general:true,
    speed:5.2, formations:['line','column'], coat:0x24304e, legs:0x8a8a92, hat:'cap', hatColor:0xc9a24b, weapon:'sword', horseColor:0x241a10,
    note:'Romanian assault command under Prince Carol I\u2019s overall direction of the Grivița attack.' }),
  commander1877Ot: u({ name:'Osman Pasha & Staff', men:12, morale:90, quality:1.25, armor:.05, melee:1.1, mounted:true, general:true,
    speed:5.2, formations:['line','column'], coat:0x22222c, legs:0x3a3a44, hat:'turban', hatColor:0xf2ead2, weapon:'sword', horseColor:0x1e1610,
    note:'Osman Pasha, whose defense of Plevna held up the Russian advance for months.' }),

  // ---- faction depth additions ----
  sekban: u({ name:'Sekban Musketeers', men:52, morale:72, quality:1.05, armor:.12, melee:.95, missile:'arquebus',
    formations:['line','column','loose'], coat:0x4a6b5d, legs:0x5d4a3a, hat:'turban', hatColor:0xe8e2d2, weapon:'musket',
    note:'Sekban/tufekci arquebus infantry: by 1595 Ottoman firepower was no longer janissaries alone.' }),
  azapSpear: u({ name:'Azap Spearmen', men:68, morale:64, quality:.85, armor:.18, shield:.4, melee:.95,
    formations:['line','column','shieldwall'], coat:0x8a7a4a, legs:0x6b5a3a, hat:'turban', hatColor:0xe8e2d2,
    shieldType:'round', shieldColor:0x8a7a4a, weapon:'spear',
    note:'Azap spearmen screening the guns and janissaries.' }),
  ottomanCavalry1877: u({ name:'Ottoman Cavalry', men:32, morale:74, quality:1.05, armor:.04, melee:1.15, charge:1.35,
    mounted:true, speed:5.5, formations:['line','column','loose'], coat:0x35353f, legs:0x3a3a44, hat:'turban', hatColor:0x8a2e2e, weapon:'sword', horseColor:0x5d4630,
    note:'Osman Pasha had cavalry for sorties and screening; rifles limit its use.' }),
  moldavianHorseArcher: u({ name:'Moldavian Horse Archers', men:34, morale:72, quality:1.1, armor:.18, melee:1.0, charge:1.15, missile:'compositeBow',
    mounted:true, speed:5.6, formations:['loose','line','column'], coat:0x8a4a3a, legs:0xd8d2c0, hat:'furcap', hatColor:0x2e2418, weapon:'bow', horseColor:0x7a5a3a,
    note:'Steppe-influenced Moldavian light horse: shoot, retire, shoot again.' }),
  voivodeGuard: u({ name:"Stephen's Guard", men:40, morale:86, quality:1.25, armor:.5, shield:.55, melee:1.4, charge:1.3,
    mounted:true, speed:5.0, formations:['line','column','wedge'], coat:0x7a2e2e, legs:0x3a2e20, hat:'furcap', hatColor:0xc9a24b,
    shieldType:'round', shieldColor:0xc9a24b, weapon:'lance', horseColor:0x2e2418,
    note:'The Moldavian court guard around Stephen the Great.' }),
  dragoonRed: u({ name:'Dragoons', men:38, morale:76, quality:1.12, armor:.08, melee:1.1, charge:1.35, missile:'musket',
    mounted:true, speed:5.3, formations:['line','column','loose'], coat:0xa52a22, legs:0xe8e2d2, hat:'tricorn', hatColor:0x1e1a16, weapon:'musket', horseColor:0x6b4a2e,
    note:'Mounted infantry: ride to the flank, fight with musket and sabre.' }),
  dragoonBlue: u({ name:'Dragoons', men:38, morale:76, quality:1.12, armor:.08, melee:1.16, charge:1.4, missile:'musket',
    mounted:true, speed:5.3, formations:['line','column','loose'], coat:0x2e4a8a, legs:0xe8e2d2, hat:'tricorn', hatColor:0x1e1a16, weapon:'musket', horseColor:0x6b4a2e,
    note:'Mounted infantry with bluecoat elan in the charge.' }),
  rifleLightRed: u({ name:'Rifle Skirmishers', men:36, morale:74, quality:1.28, armor:.04, melee:.75, missile:'musket', speed:1.85,
    formations:['loose','line'], coat:0x3a4a3a, legs:0x3a4a3a, hat:'shako', hatColor:0x1e1a16, weapon:'rifle',
    note:'Picked marksmen in green: fewer, better shots (quality +28%).' }),
  horseArtilleryBlue: u({ name:'Horse Artillery', men:24, morale:76, quality:1.15, armor:.05, melee:.55, artillery:'cannon1700', speed:1.7,
    coat:0x2e3a5d, legs:0xe8e2d2, hat:'tricorn', hatColor:0x1e1a16, weapon:'sword',
    note:'Bluecoat artillery school: faster-moving guns, better served (quality +15%).' }),
  ladderTeam: u({ name:'Ladder Teams', men:60, morale:78, quality:1.05, armor:.4, shield:.55, melee:1.15,
    formations:['line','column','shieldwall'], coat:0x8a3a2e, legs:0x6b543a, hat:'helmet', hatColor:0xa89c88,
    shieldType:'round', shieldColor:0x8a3a2e, weapon:'sword',
    note:'Assault infantry carrying scaling ladders. Order them beyond the wall to climb.' }),
  wallArcher: u({ name:'Wall Archers', men:44, morale:72, quality:1.08, armor:.18, melee:.6, missile:'bow', speed:1.65,
    formations:['line','loose'], coat:0x3d5a80, legs:0xd8d2c0, hat:'helmet', hatColor:0xa8a8b0, weapon:'bow',
    note:'Garrison archers on the parapet: 55% cover and height bonus while they hold the wall walk.' }),
  gateGuard: u({ name:'Gate Guard', men:52, morale:80, quality:1.1, armor:.45, shield:.6, melee:1.2,
    formations:['line','column','shieldwall'], coat:0x2e4a6b, legs:0xd8d2c0, hat:'helmet', hatColor:0xb8b0a0,
    shieldType:'kite', shieldColor:0x2e4a6b, weapon:'spear',
    note:'Household troops holding the gatehouse and courtyard.' }),
  sallyCavalry: u({ name:'Sally Cavalry', men:32, morale:78, quality:1.12, armor:.35, shield:.45, melee:1.3, charge:1.5,
    mounted:true, speed:5.4, formations:['line','column','wedge','loose'], coat:0x3d5a80, legs:0xd8d2c0, hat:'helmet', hatColor:0xa8a8b0,
    shieldType:'round', shieldColor:0x3d5a80, weapon:'lance', horseColor:0x6b4a2e,
    note:'Garrison horse for sallies against exposed guns and ladder teams.' }),
  besiegerGeneral: u({ name:'Besieger & Guard', men:16, morale:92, quality:1.3, armor:.55, shield:.5, melee:1.45, mounted:true, general:true,
    speed:5.0, formations:['line','column'], coat:0x8a3a2e, legs:0xe8e2d2, hat:'helmet', hatColor:0xd8c98a,
    shieldType:'round', shieldColor:0xc9a24b, weapon:'sword', horseColor:0x241a10, note:'The besieging lord and his guard.' }),
  castellan: u({ name:'Castellan & Guard', men:16, morale:92, quality:1.3, armor:.6, shield:.55, melee:1.45, mounted:true, general:true,
    speed:5.0, formations:['line','column'], coat:0x2e4a6b, legs:0xd8d2c0, hat:'helmet', hatColor:0xd8c98a,
    shieldType:'kite', shieldColor:0xc9a24b, weapon:'sword', horseColor:0x1e1610, note:'The castellan, sworn to hold the fortress.' }),
};
