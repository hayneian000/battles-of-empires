// Scenario definitions: maps, deployments, objectives, AI plans, weather.
// The engine (main.ts) is generic; battles are data. Coordinates: metres,
// x east, z south (so -z is north, up on the minimap). Battlefield roughly
// x -220..220, z -160..160, compressed from real ground (see briefings).

export type Side = 'a' | 'b';
export type AIPlan = 'advance'|'hold'|'defend'|'ambush'|'column'|'escape'|'skirmish'|'flank'|'reserve'|'assault'|'raid'|'counterattack'|'screen'|'decoy'|'ladder'|'wall';
export interface UnitSpawn {
  def: string; side: Side; x: number; z: number; facing: number; // radians, 0 = north(-z), clockwise
  name?: string; plan?: AIPlan; formation?: string; hidden?: boolean; tag?: string; scale?: number; onWall?: boolean;
}
export type FeatureKind = 'wall'|'fence'|'woods'|'building'|'tent'|'trench'|'redoubt'|'gate'|'bridge'|'campfire'|'rockpile'|'tower'|'stakes'|'supply';
export interface Feature { kind: FeatureKind; x: number; z: number; w: number; d: number; rot?: number; label?: string; tag?: string }
export interface Zone { x: number; z: number; r: number; kind: 'marsh'|'woods'|'rough'|'stream'|'mud' }
export interface ObjectiveDef {
  type: 'rout'|'capture'|'hold'|'escape'|'destroy'|'raid'|'survive'|'checkWithdraw'|'captureHold';
  x?: number; z?: number; r?: number; seconds?: number;
  textA: string; textB: string;
}
export interface ScenarioDef {
  id: string; title: string; year: string; era: string;
  factionA: string; factionB: string; commanderA: string; commanderB: string;
  bannerA: string; bannerB: string; // glyph keys: eagle aurochs crescent cross dragon sun lion
  colorA: number; colorB: number;
  terrain: number; // base variant
  terrainKind: 'fields'|'fortress'|'pass'|'marsh'|'camp'|'valley'|'river'|'redoubt';
  weather: 'clear'|'fog'|'night'|'dawn'|'overcast'|'winter';
  fogDensity: number; sunAngle: number; // radians azimuth
  objective: ObjectiveDef;
  features: Feature[]; zones: Zone[];
  river?: { x1:number; z1:number; x2:number; z2:number; width:number }[];
  road?: { x1:number; z1:number; x2:number; z2:number }[];
  units: UnitSpawn[];
  aiNotes: string;
  signature: string; // signature mechanism, shown in briefing
  intro?: CinematicIntro; // optional in-engine intro (src/cinematic.ts)
}

// ------------------------------------------------- cinematic intro data
// Data-driven Attila-style intro: letterbox, camera spline shots over the
// real deployment, units marching/idling at offsets from their spawn,
// weather, subtitles. The engine (src/cinematic.ts) snapshots the whole
// deployment and restores it exactly under the closing fade, so a shot may
// march a unit away from spawn (e.g. archers advancing to replant stakes)
// without touching the battle that follows. Coordinates are the scenario's
// own metres; cam yaw/pitch/dist are G.cam's (yaw 0 = camera south of the
// target looking north, pitch/dist clamped by scene.applyCamera).
export interface CinematicCamKey { x: number; z: number; yaw: number; dist: number; pitch: number }
export interface CinematicMove {
  side: Side;
  defs?: string[]; // unit def keys; omitted = whole side
  from: [number, number]; // [dx, dz] offset from spawn at shot start
  to: [number, number];   // offset at shot end (equal = idle in place)
}
export type CinematicSound = 'drum'|'drums'|'horn'|'hornLow'|'volley'|'thud';
export interface CinematicShot {
  id: string;
  dur: number; // seconds
  subtitle: string; // original narration text, shown in the letterbox
  subtitleB?: string; // caption variant when the player commands side b
  cam: CinematicCamKey[]; // spline keys, first -> ... -> last
  cut?: boolean; // hard cut (brief black dip) instead of a continuous move
  titleCard?: boolean; // big title + dateline over this shot
  endAtPlayerCam?: boolean; // last key replaced by the player's start camera
  rain?: number; // 0..1 rain intensity for this shot
  fog?: number; // fog density override for this shot
  dawn?: number; // 0 = pre-dawn gloom, 1 = full overcast morning
  bannerSide?: Side; // banners of this side loom large (close-up shots)
  volley?: { from: Side; at: number }; // arrow-volley silhouette at shot time `at`
  sound?: { kind: CinematicSound; at: number }[]; // synthesized cues, shot-local seconds
  moves?: CinematicMove[];
}
export interface CinematicIntro {
  id: string;
  title: string;    // title card, e.g. "AGINCOURT"
  dateline: string; // letterbox date card, e.g. "25 October 1415"
  place: string;    // under the dateline
  mud?: boolean;    // wet-ground sheen/puddles on the field
  swapForSideB?: [string, string]; // shot ids swapped when playing side b
  shots: CinematicShot[];
}

// Agincourt first. Script is original writing; the history follows the
// briefing record (contested numbers are stated as contested, the stakes
// advance is future tense because the scenario starts before it).
export const AGINCOURT_INTRO: CinematicIntro = {
  id: 'agincourt-intro',
  title: 'AGINCOURT',
  dateline: '25 October 1415',
  place: "St Crispin's Day - between Azincourt and Tramecourt",
  mud: true,
  swapForSideB: ['english', 'french'],
  shots: [
    { id: 'title', dur: 5.5, titleCard: true, rain: .95, fog: .0034, dawn: 0,
      sound: [{ kind: 'drum', at: .4 }, { kind: 'hornLow', at: 1.6 }],
      subtitle: "Rain all night. A ploughed field between two woods.",
      cam: [ { x: 6, z: 42, yaw: .1, dist: 66, pitch: .36 },
             { x: -2, z: 22, yaw: -.04, dist: 82, pitch: .44 },
             { x: -12, z: 2, yaw: -.16, dist: 98, pitch: .52 } ],
      moves: [ { side: 'a', from: [0, 16], to: [0, 16] },
               { side: 'b', from: [0, -14], to: [0, -14] } ] },
    { id: 'english', dur: 6, cut: true, rain: .6, fog: .0023, dawn: .45,
      subtitle: "Henry's men are sick, hungry, seventeen days from Harfleur. Perhaps six thousand of them, most carrying a longbow.",
      cam: [ { x: -80, z: 90, yaw: .66, dist: 56, pitch: .34 },
             { x: -54, z: 82, yaw: .46, dist: 48, pitch: .39 },
             { x: -32, z: 75, yaw: .28, dist: 60, pitch: .45 } ],
      moves: [ { side: 'a', from: [0, 14], to: [0, 0] },
               { side: 'b', from: [0, -14], to: [0, -14] } ] },
    { id: 'banner-england', dur: 4.5, cut: true, rain: .5, fog: .0021, dawn: .55, bannerSide: 'a',
      sound: [{ kind: 'horn', at: .3 }],
      subtitle: 'A king on foot, in the line with his men-at-arms. The only road home runs through France.',
      cam: [ { x: -14, z: 86, yaw: .85, dist: 30, pitch: .33 },
             { x: -4, z: 84, yaw: .55, dist: 26, pitch: .36 },
             { x: 8, z: 80, yaw: .3, dist: 38, pitch: .42 } ],
      moves: [ { side: 'a', from: [0, 0], to: [0, 0] },
               { side: 'b', from: [0, -14], to: [0, -14] } ] },
    { id: 'funnel', dur: 6, rain: .55, fog: .0024, dawn: .6,
      sound: [{ kind: 'drums', at: .2 }],
      subtitle: 'Two woods. One road. A funnel of mud between Azincourt and Tramecourt.',
      cam: [ { x: -30, z: 96, yaw: -.2, dist: 165, pitch: .66 },
             { x: 34, z: 58, yaw: .2, dist: 240, pitch: .98 },
             { x: 10, z: -8, yaw: .04, dist: 268, pitch: 1.04 } ],
      moves: [ { side: 'a', from: [0, 0], to: [0, 0] },
               { side: 'b', from: [0, -14], to: [0, -14] } ] },
    { id: 'french', dur: 6, cut: true, rain: .45, fog: .002, dawn: .75, bannerSide: 'b',
      sound: [{ kind: 'hornLow', at: .3 }, { kind: 'drums', at: 3.2 }],
      subtitle: 'France brings the greater host: too many great lords crowd the vanguard, crossbows and guns pushed behind. The chronicles argue the count. Nobody argues who has more.',
      cam: [ { x: 16, z: -82, yaw: 2.55, dist: 34, pitch: .36 },
             { x: 40, z: -90, yaw: 2.95, dist: 95, pitch: .58 },
             { x: -12, z: -76, yaw: 3.28, dist: 138, pitch: .68 } ],
      moves: [ { side: 'a', from: [0, 0], to: [0, 0] },
               { side: 'b', from: [0, -14], to: [0, 0] } ] },
    { id: 'stakes', dur: 5.5, rain: .5, fog: .002, dawn: .65,
      sound: [{ kind: 'drums', at: .2 }, { kind: 'drum', at: 4.6 }],
      subtitle: 'After three hours, Henry cannot wait. Waiting means starving. Archers: pull the stakes. Advance. Plant them again.',
      cam: [ { x: 8, z: 80, yaw: .3, dist: 38, pitch: .42 },
             { x: 34, z: 62, yaw: -.18, dist: 64, pitch: .47 },
             { x: 58, z: 48, yaw: -.52, dist: 74, pitch: .52 } ],
      moves: [ { side: 'a', defs: ['longbowman'], from: [0, 0], to: [0, -14] },
               { side: 'a', defs: ['englishManAtArms1415', 'henryV'], from: [0, 0], to: [0, -6] },
               { side: 'b', from: [0, 0], to: [0, 0] } ] },
    { id: 'volley', dur: 5.5, cut: true, rain: .4, fog: .0019, dawn: .85,
      volley: { from: 'a', at: 1.4 },
      sound: [{ kind: 'volley', at: 1.4 }, { kind: 'thud', at: 3.9 }],
      subtitle: 'Soon the sky will darken with something worse than rain.',
      cam: [ { x: -38, z: 62, yaw: .18, dist: 44, pitch: .34 },
             { x: -12, z: 48, yaw: .06, dist: 58, pitch: .44 },
             { x: 16, z: 30, yaw: -.08, dist: 82, pitch: .55 } ],
      moves: [ { side: 'a', defs: ['longbowman'], from: [0, -14], to: [0, -14] },
               { side: 'a', defs: ['englishManAtArms1415', 'henryV'], from: [0, -6], to: [0, -6] },
               { side: 'b', from: [0, 0], to: [0, 0] } ] },
    { id: 'mud', dur: 6, cut: true, rain: .32, fog: .0018, dawn: 1, endAtPlayerCam: true,
      sound: [{ kind: 'drums', at: .2 }, { kind: 'horn', at: 4.8 }, { kind: 'drum', at: 5.8 }],
      subtitle: 'Mud against armour. Numbers against a narrow field. The road north is closed. Open it.',
      subtitleB: 'Hold the road to nightfall. Hunger is already winning for France.',
      cam: [ { x: -25, z: 18, yaw: .35, dist: 52, pitch: .37 },
             { x: 0, z: 22, yaw: .12, dist: 105, pitch: .6 },
             { x: 0, z: 16, yaw: 0, dist: 145, pitch: .74 } ],
      moves: [ { side: 'a', defs: ['longbowman'], from: [0, -14], to: [0, -17] },
               { side: 'a', defs: ['englishManAtArms1415', 'henryV'], from: [0, -6], to: [0, -6] },
               { side: 'b', defs: ['frenchManAtArms1415', 'frenchCommander1415'], from: [0, 0], to: [0, 8] },
               { side: 'b', defs: ['frenchKnight1346', 'crossbowman', 'frenchInfantry', 'bombardCrewWest'], from: [0, 0], to: [0, 0] } ] },
  ],
};

// Intros for scenarios defined outside this file (medieval.ts owns the
// Agincourt def; this lane owns intro data). cinematic.introForScenario
// checks sc.intro first, then this table. Integrator may later inline
// `intro: AGINCOURT_INTRO` into the medieval def and drop the table entry.

// Second battle, data only (spec acceptance): dawn ridge, shieldwall,
// Norman divisions below Telham Hill. No engine change.
export const HASTINGS_INTRO: CinematicIntro = {
  id: 'hastings-intro',
  title: 'HASTINGS',
  dateline: '14 October 1066',
  place: 'Senlac ridge, Sussex',
  swapForSideB: ['shieldwall', 'normans'],
  shots: [
    { id: 'title', dur: 5.5, titleCard: true, rain: 0, fog: .0026, dawn: .1,
      sound: [{ kind: 'hornLow', at: 1.2 }],
      subtitle: 'Dawn over Senlac ridge. Harold holds the high ground.',
      cam: [ { x: -40, z: 30, yaw: -.3, dist: 120, pitch: .42 },
             { x: -10, z: 5, yaw: -.1, dist: 140, pitch: .52 },
             { x: 15, z: -25, yaw: .08, dist: 150, pitch: .6 } ],
      moves: [ { side: 'a', from: [0, 0], to: [0, 0] }, { side: 'b', from: [0, 12], to: [0, 12] } ] },
    { id: 'shieldwall', dur: 6, cut: true, rain: 0, fog: .002, dawn: .4, bannerSide: 'a',
      sound: [{ kind: 'drums', at: .3 }],
      subtitle: 'Housecarls and fyrd, shoulder to shoulder. The wall must not chase.',
      cam: [ { x: -55, z: -58, yaw: 2.6, dist: 42, pitch: .34 },
             { x: -20, z: -62, yaw: 2.9, dist: 36, pitch: .37 },
             { x: 18, z: -66, yaw: 3.2, dist: 48, pitch: .42 } ],
      moves: [ { side: 'a', from: [0, 0], to: [0, 0] }, { side: 'b', from: [0, 12], to: [0, 12] } ] },
    { id: 'ridge', dur: 6, rain: 0, fog: .0018, dawn: .65,
      subtitle: 'One ridge, one wall, marsh at both wings. William must come uphill.',
      cam: [ { x: 18, z: -66, yaw: 3.2, dist: 48, pitch: .42 },
             { x: 40, z: -10, yaw: 2.9, dist: 190, pitch: .9 },
             { x: 0, z: 10, yaw: 3.05, dist: 250, pitch: 1.0 } ],
      moves: [ { side: 'a', from: [0, 0], to: [0, 0] }, { side: 'b', from: [0, 12], to: [0, 6] } ] },
    { id: 'normans', dur: 6, cut: true, rain: 0, fog: .0017, dawn: .8, bannerSide: 'b',
      sound: [{ kind: 'horn', at: .3 }],
      subtitle: 'Below, three divisions: archers, foot, and knights. William watches for a crack.',
      cam: [ { x: 30, z: 95, yaw: .5, dist: 40, pitch: .35 },
             { x: 0, z: 80, yaw: .15, dist: 70, pitch: .45 },
             { x: -35, z: 60, yaw: -.25, dist: 95, pitch: .55 } ],
      moves: [ { side: 'a', from: [0, 0], to: [0, 0] }, { side: 'b', from: [0, 6], to: [0, 0] } ] },
    { id: 'volley', dur: 5.5, cut: true, rain: 0, fog: .0016, dawn: .9,
      volley: { from: 'b', at: 1.4 }, sound: [{ kind: 'volley', at: 1.4 }],
      subtitle: 'First, arrows against the wall.',
      cam: [ { x: -30, z: 45, yaw: .1, dist: 52, pitch: .36 },
             { x: 0, z: 25, yaw: 0, dist: 75, pitch: .48 },
             { x: 25, z: 5, yaw: -.1, dist: 100, pitch: .58 } ],
      moves: [ { side: 'a', from: [0, 0], to: [0, 0] }, { side: 'b', from: [0, 0], to: [0, 0] } ] },
    { id: 'dusk', dur: 6.5, cut: true, rain: 0, fog: .0016, dawn: 1, endAtPlayerCam: true,
      sound: [{ kind: 'drums', at: .2 }, { kind: 'horn', at: 4.6 }],
      subtitle: 'Hold the ridge to dusk. If the wall stands, England stands.',
      subtitleB: 'Break the wall before dusk. Make them chase, then ride them down.',
      cam: [ { x: -25, z: -20, yaw: 2.9, dist: 70, pitch: .45 },
             { x: 0, z: -5, yaw: 3.05, dist: 130, pitch: .62 },
             { x: 0, z: 0, yaw: 3.14, dist: 170, pitch: .74 } ],
      moves: [ { side: 'a', from: [0, 0], to: [0, 0] },
               { side: 'b', defs: ['normanInfantry', 'normanKnight'], from: [0, 0], to: [0, -8] },
               { side: 'b', defs: ['normanArcher', 'william'], from: [0, 0], to: [0, 0] } ] },
  ],
};

export const INTRO_BY_SCENARIO: Record<string, CinematicIntro> = {
  agincourt: AGINCOURT_INTRO,
  hastings: HASTINGS_INTRO,
};
export function introForScenario(sc: ScenarioDef): CinematicIntro | null {
  return sc.intro ?? INTRO_BY_SCENARIO[sc.id] ?? null;
}
const N = 0, S = Math.PI, E = Math.PI/2, W = -Math.PI/2;
function line(def:string, side:Side, xs:number[], z:number, facing:number, plan:AIPlan, extra:Partial<UnitSpawn>={}): UnitSpawn[] {
  return xs.map(x => ({ def, side, x, z, facing, plan, ...extra }));
}

export const SCENARIOS: ScenarioDef[] = [
// ---------------------------------------------------------------- 106
{
  id:'sarmizegetusa', title:'Sarmizegetusa', year:'106 AD', era:'Ancient',
  factionA:'Roman Empire', factionB:'Dacian Kingdom', commanderA:'Trajan', commanderB:'Decebalus',
  bannerA:'eagle', bannerB:'dragon', colorA:0xa52a22, colorB:0x5d6b4a,
  terrain:0, terrainKind:'fortress', weather:'clear', fogDensity:0.0016, sunAngle:0.7,
  objective:{ type:'capture', x:-30, z:-112, r:30,
    textA:'Storm the fortress: hold the citadel terrace (marked) with infantry, or break the Dacian army.',
    textB:'Hold the citadel terrace and break the Roman assault. A Dacian win is alternate history: in 106 the citadel fell and Decebalus fled.' },
  signature:'Testudo under arrow fire, ballistae, falxmen, terraced walls, a main gate and a barred east postern to the sacred zone.',
  aiNotes:'Romans advance in column then deploy, artillery bombards wall/gate, eastern column pressures the east postern/sacred-zone road; Dacians hold walls, falxmen counterattack a breach, cavalry sallies only at exposed artillery/archers.',
  // Geography batch 2: compact summit fortress (was a 256x54m rectangle),
  // sacred zone east OUTSIDE the walls on its own terraces, terraced civil
  // settlement west, circumvallation arc and siege platform south.
  features:[
    {kind:'wall',x:-75.5,z:-88,w:79,d:5,label:'Fortress wall'},{kind:'wall',x:15.5,z:-88,w:79,d:5},
    {kind:'wall',x:-115,z:-113,d:50,w:5},{kind:'wall',x:55,z:-97,d:18,w:5},{kind:'wall',x:55,z:-124,d:28,w:5},
    {kind:'wall',x:-30,z:-138,w:150,d:5},
    {kind:'tower',x:-110,z:-138,w:12,d:12},{kind:'tower',x:50,z:-138,w:12,d:12},
    {kind:'gate',x:-30,z:-88,w:16,d:6,label:'Main gate'},
    {kind:'fence',x:55,z:-108,w:2,d:10,label:'East postern (barred)'},
    {kind:'tower',x:-115,z:-88,w:12,d:12},{kind:'tower',x:55,z:-88,w:12,d:12},
    {kind:'tower',x:-70,z:-88,w:10,d:10},{kind:'tower',x:10,z:-88,w:10,d:10},
    {kind:'tower',x:55,z:-98,w:9,d:9},{kind:'tower',x:55,z:-118,w:9,d:9},
    {kind:'building',x:-70,z:-122,w:26,d:16,label:'Citadel buildings'},{kind:'building',x:0,z:-126,w:22,d:15},
    {kind:'building',x:110,z:-108,w:30,d:14,label:'Sanctuary terrace'},
    {kind:'building',x:95,z:-92,w:16,d:12,label:'Temple'},{kind:'building',x:125,z:-124,w:16,d:12},
    {kind:'building',x:-150,z:-70,w:24,d:15,label:'Terraced settlement'},
    {kind:'building',x:-165,z:-35,w:22,d:14},{kind:'building',x:-145,z:-5,w:20,d:13},
    {kind:'building',x:120,z:-40,w:22,d:14,label:'Terraced settlement'},
    {kind:'woods',x:-185,z:40,w:60,d:90},{kind:'woods',x:168,z:-20,w:66,d:96},
    {kind:'woods',x:-150,z:95,w:80,d:60},{kind:'woods',x:155,z:90,w:76,d:66},
    {kind:'fence',x:-105,z:-25,w:80,d:2,label:'Circumvallation'},
    {kind:'fence',x:45,z:-25,w:110,d:2,label:'Circumvallation'},
    {kind:'rockpile',x:-30,z:-70,w:18,d:10,label:'Siege platform'},
  ],
  zones:[{x:-185,z:40,r:44,kind:'woods'},{x:168,z:-20,r:48,kind:'woods'},{x:-150,z:95,r:42,kind:'woods'},{x:155,z:90,r:42,kind:'woods'}],
  road:[{x1:0,z1:160,x2:-40,z2:40},{x1:-40,z1:40,x2:-30,z2:-88},{x1:55,z1:-108,x2:110,z2:-108}],
  units:[
    ...line('legionary','a',[-66,-22,22],78,N,'assault'),
    {def:'legionary',side:'a',x:150,z:-60,facing:W,plan:'assault',name:'Eastern column (Bran route)'},
    {def:'auxilia',side:'a',x:-96,z:92,facing:N,plan:'advance'},
    {def:'auxilia',side:'a',x:150,z:-20,facing:W,plan:'advance'},
    {def:'romanArcher',side:'a',x:-44,z:104,facing:N,plan:'screen'},
    {def:'romanArcher',side:'a',x:44,z:104,facing:N,plan:'screen'},
    {def:'ballistaCrew',side:'a',x:-30,z:118,facing:N,plan:'hold'},
    {def:'scorpionCrew',side:'a',x:30,z:118,facing:N,plan:'hold'},
    {def:'romanCavalry',side:'a',x:-150,z:-20,facing:E,plan:'flank',name:'Western screen'},
    {def:'romanCavalry',side:'a',x:118,z:86,facing:N,plan:'flank'},
    {def:'romanGeneral',side:'a',x:0,z:126,facing:N,plan:'reserve',name:'Trajan & Guard',tag:'general'},
    // Dacian main line inside the walls, not on the slope in front.
    ...line('dacianWarrior','b',[-84,-48,-12,24],-98,S,'defend'),
    {def:'dacianArcher',side:'b',x:-88,z:-88,facing:S,plan:'wall',onWall:true},
    {def:'dacianArcher',side:'b',x:28,z:-88,facing:S,plan:'wall',onWall:true},
    {def:'dacianArcher',side:'b',x:-30,z:-104,facing:S,plan:'hold'},
    {def:'falxman',side:'b',x:-54,z:-116,facing:S,plan:'counterattack'},
    {def:'falxman',side:'b',x:-6,z:-116,facing:S,plan:'counterattack'},
    {def:'dacianNoble',side:'b',x:-30,z:-124,facing:S,plan:'reserve'},
    {def:'dacianCavalry',side:'b',x:-95,z:-118,facing:S,plan:'flank',name:'Sally force (west gate)'},
    {def:'dacianCavalry',side:'b',x:35,z:-118,facing:S,plan:'flank',name:'Sally force (east gate)'},
    {def:'decebalus',side:'b',x:-30,z:-132,facing:S,plan:'reserve',name:'Decebalus & Retinue',tag:'general'},
  ],
},
// ---------------------------------------------------------------- 1330
{
  id:'posada', title:'Posada', year:'1330', era:'Medieval',
  factionA:'Wallachia', factionB:'Kingdom of Hungary', commanderA:'Basarab I', commanderB:'Charles I',
  bannerA:'eagle', bannerB:'cross', colorA:0x2e4a7a, colorB:0xa03028,
  terrain:0, terrainKind:'pass', weather:'overcast', fogDensity:0.0022, sunAngle:2.2,
  objective:{ type:'escape', x:0, z:150, r:26,
    textA:'Destroy or rout the Hungarian column in the pass. Do not let the king escape north to Transylvania.',
    textB:'Fight through the pass and get King Charles out to the north (marked), home toward Transylvania. The column is expendable; the king is not. Army wrecked but king out is the historical result.' },
  signature:'Hidden archers on the heights, rockfalls and logs as physics hazards, a hungry column strung out in a defile with both ends barricaded.',
  aiNotes:'Hungarians march in column, then fight to break out north (never rout south: barricaded and guarded); Wallachians ambush from heights, rockfalls on dense column sections, exit block holds.',
  // Geography batch 2 (final coords): narrow gorge cross-section in
  // heightmap pass shaping, bent track with pinch points, stream east of
  // the track, BOTH ends barricaded, mid-pass abatis segmenting the column.
  features:[
    {kind:'woods',x:-82,z:-90,w:80,d:80},{kind:'woods',x:82,z:-70,w:80,d:90},
    {kind:'woods',x:-82,z:40,w:80,d:100},{kind:'woods',x:82,z:60,w:80,d:90},
    {kind:'rockpile',x:-46,z:-40,w:14,d:10,tag:'rocks',label:'Rockfall'}, {kind:'rockpile',x:46,z:6,w:14,d:10,tag:'rocks'},
    {kind:'rockpile',x:-46,z:52,w:14,d:10,tag:'rocks'}, {kind:'rockpile',x:46,z:-86,w:14,d:10,tag:'rocks'},
    {kind:'fence',x:0,z:96,w:44,d:3,label:'Barricade of felled trees'},
    {kind:'fence',x:0,z:-146,w:40,d:3,label:'Barricade of felled trees'},
    {kind:'fence',x:0,z:-34,w:36,d:3,label:'Abatis'},
  ],
  zones:[{x:-82,z:-90,r:64,kind:'rough'},{x:82,z:-70,r:64,kind:'rough'},{x:-82,z:40,r:60,kind:'woods'},{x:82,z:60,r:58,kind:'woods'}],
  river:[{x1:26,z1:-160,x2:14,z2:-60,width:6},{x1:14,z1:-60,x2:30,z2:40,width:6},{x1:30,z1:40,x2:18,z2:160,width:6}],
  road:[{x1:0,z1:-160,x2:-14,z2:-80},{x1:-14,z1:-80,x2:10,z2:-10},{x1:10,z1:-10,x2:-8,z2:70},{x1:-8,z1:70,x2:0,z2:160}],
  // Balance Dec 22: king rode out in 41s with 70% of column alive.
  // Exit block/militia scaled up, column trimmed: historical shape is
  // king out, army wrecked, over a fight - not a ride-through.
  // Boyars counterattack escapees at the exit (spec AI), infantry
  // holds: sprint vs defend resolved 38s/72% alive; infantry
  // counterattack or king-in-column both flipped to A win 43-47s
  // (king killed). Boyar-only counterattack is the middle setting.
  units:[
    {def:'wallachianArcher',side:'a',x:-58,z:-70,facing:E,plan:'ambush',hidden:true,scale:0.8},
    {def:'wallachianArcher',side:'a',x:58,z:-28,facing:W,plan:'ambush',hidden:true,scale:0.8},
    {def:'wallachianArcher',side:'a',x:-58,z:22,facing:E,plan:'ambush',hidden:true,scale:0.8},
    {def:'wallachianArcher',side:'a',x:58,z:66,facing:W,plan:'ambush',hidden:true,scale:0.8},
    {def:'peasantMilitia',side:'a',x:-56,z:-16,facing:E,plan:'ambush',hidden:true,scale:1.05},
    {def:'peasantMilitia',side:'a',x:56,z:34,facing:W,plan:'ambush',hidden:true,scale:1.05},
    // South-end guard closing the trap behind the column tail (final z=132).
    {def:'wallachianArcher',side:'a',x:-52,z:-132,facing:E,plan:'ambush',hidden:true,scale:0.8},
    {def:'peasantMilitia',side:'a',x:52,z:-132,facing:W,plan:'ambush',hidden:true,scale:1.0},
    {def:'wallachianInf',side:'a',x:-30,z:104,facing:N,plan:'defend',scale:1.12},
    {def:'wallachianInf',side:'a',x:30,z:104,facing:N,plan:'defend',scale:1.12},
    {def:'boyarCavalry',side:'a',x:0,z:128,facing:N,plan:'counterattack',scale:1.1},
    {def:'voivode',side:'a',x:-66,z:86,facing:E,plan:'reserve',name:'Basarab I & Guard',tag:'general'},
    {def:'knight',side:'b',x:0,z:-128,facing:S,plan:'column',formation:'column',scale:0.95},
    {def:'hungarianInf',side:'b',x:0,z:-104,facing:S,plan:'column',formation:'column',scale:0.95},
    {def:'hungarianArcher',side:'b',x:-8,z:-84,facing:S,plan:'column',formation:'column'},
    {def:'kingGuard',side:'b',x:0,z:-66,facing:S,plan:'escape',formation:'column',scale:0.92,name:'Charles I & Royal Guard',tag:'general'},
    {def:'knight',side:'b',x:6,z:-44,facing:S,plan:'column',formation:'column',scale:0.95},
    {def:'hungarianInf',side:'b',x:-6,z:-22,facing:S,plan:'column',formation:'column',scale:0.95},
    {def:'crossbowman',side:'b',x:0,z:0,facing:S,plan:'column',formation:'column'},
    {def:'hungarianInf',side:'b',x:4,z:22,facing:S,plan:'column',formation:'column',scale:0.95},
  ],
},
// ---------------------------------------------------------------- 1395
{
  id:'rovine', title:'Rovine', year:'1394 or 1395', era:'Medieval',
  factionA:'Wallachia', factionB:'Ottoman Empire', commanderA:'Mircea cel Bătrân', commanderB:'Bayezid I',
  bannerA:'eagle', bannerB:'crescent', colorA:0x2e4a7a, colorB:0x2e6b5d,
  terrain:2, terrainKind:'marsh', weather:'overcast', fogDensity:0.003, sunAngle:1.1,
  objective:{ type:'survive', seconds:540,
    textA:'Use the marsh: break the Ottoman attack or survive with your army intact until they give up the field. A mutual-mauling draw, Ottomans back to their camp, is the historically honest middle result.',
    textB:'Force the marsh and destroy Mircea\u2019s army before your men bog down and lose heart.' },
  signature:'Marsh that slows and disorders cavalry and formed units; Ottoman numbers (incl. Serbian vassals and household archers) against chosen ground. Site and date disputed.',
  aiNotes:'Ottomans advance across marsh or up the firmer east river bank, camp stakes as fallback; Wallachians hold firm ground, archers bleed bogged units, boyars countercharge disordered cavalry, never abandon the marsh to chase akinci.',
  features:[
    {kind:'woods',x:-120,z:0,w:80,d:90},{kind:'woods',x:110,z:70,w:76,d:84},
    {kind:'woods',x:-150,z:-96,w:84,d:70},{kind:'woods',x:170,z:-100,w:72,d:74},
    {kind:'building',x:150,z:130,w:22,d:15,label:'Scorched village'},{kind:'building',x:122,z:140,w:18,d:13},
    {kind:'stakes',x:0,z:-134,w:70,d:4,label:'Sultan\u2019s camp stakes'},
    {kind:'tent',x:-30,z:-140,w:16,d:12,label:'Sultan\u2019s camp'},
    {kind:'supply',x:30,z:-140,w:16,d:11,tag:'supply'},
  ],
  zones:[{x:60,z:-20,r:48,kind:'marsh'},{x:40,z:18,r:44,kind:'marsh'},{x:-30,z:0,r:50,kind:'marsh'},
         {x:-70,z:30,r:38,kind:'rough'},{x:10,z:-34,r:34,kind:'rough'},
         {x:-120,z:0,r:46,kind:'woods'},{x:110,z:70,r:44,kind:'woods'}],
  river:[{x1:150,z1:-160,x2:128,z2:-40,width:11},{x1:128,z1:-40,x2:142,z2:80,width:11},{x1:142,z1:80,x2:120,z2:160,width:11}],
  road:[{x1:-10,z1:-160,x2:-24,z2:160}],
  units:[
    ...line('wallachianInf','a',[-66,-22,22,66],66,N,'defend'),
    {def:'wallachianArcher',side:'a',x:-44,z:52,facing:N,plan:'screen'},
    {def:'wallachianArcher',side:'a',x:44,z:52,facing:N,plan:'screen'},
    {def:'peasantMilitia',side:'a',x:0,z:84,facing:N,plan:'reserve'},
    {def:'boyarCavalry',side:'a',x:-104,z:76,facing:N,plan:'flank'},
    {def:'boyarCavalry',side:'a',x:104,z:76,facing:N,plan:'flank'},
    {def:'lightCavalryMed',side:'a',x:0,z:96,facing:N,plan:'reserve'},
    {def:'voivode',side:'a',x:0,z:108,facing:N,plan:'reserve',name:'Mircea cel Bătrân & Guard',tag:'general'},
    ...line('azap','b',[-72,-24,24,72],-64,S,'advance'),
    {def:'ottomanArcher',side:'b',x:-48,z:-82,facing:S,plan:'screen'},
    {def:'ottomanArcher',side:'b',x:48,z:-82,facing:S,plan:'screen'},
    ...line('janissaryBow','b',[-26,26],-96,S,'advance',{name:'Household archers'}),
    {def:'knight',side:'b',x:96,z:-104,facing:S,plan:'flank',scale:0.9,name:'Serbian vassals (Marko & Dragaš)'},
    {def:'sipahi',side:'b',x:-112,z:-78,facing:S,plan:'flank'},
    {def:'sipahi',side:'b',x:112,z:-78,facing:S,plan:'flank'},
    {def:'akinci',side:'b',x:-140,z:-52,facing:S,plan:'skirmish'},
    {def:'akinci',side:'b',x:140,z:-52,facing:S,plan:'skirmish'},
    {def:'sultanGuard',side:'b',x:0,z:-116,facing:S,plan:'reserve',name:'Bayezid I & Guard',tag:'general'},
  ],
},
// ---------------------------------------------------------------- 1462
{
  id:'targoviste', title:'Night Attack at Târgoviște', year:'1462', era:'Late Medieval',
  factionA:'Wallachia', factionB:'Ottoman Empire', commanderA:'Vlad Țepeș', commanderB:'Mehmed II',
  bannerA:'eagle', bannerB:'crescent', colorA:0x3a3a4a, colorB:0x8a1f2e,
  terrain:0, terrainKind:'camp', weather:'night', fogDensity:0.0042, sunAngle:4.0,
  objective:{ type:'raid', x:24, z:-55, r:22,
    textA:'Raid the camp: find and strike the sultan\u2019s tent (one of the grand tents), burn supplies, then get Vlad out north, back toward the hills, before the alarm overwhelms you.',
    textB:'Protect the sultan, raise the alarm, and destroy or drive off the raiders before dawn. Historically the vizirs\u2019 tents were hit and Mehmed lived; killing him is alternate history.' },
  signature:'Night, torches and campfires, stealth and an alarm meter, decoy grand tents, a raid not a set-piece battle.',
  aiNotes:'Ottoman camp sleeps/low-alert until alarm rises (stay-in-tents discipline = delayed muster); then janissaries rally to the sultan and hunt raiders north. Gales second force is hesitant/decoy from the south unless the player orders it in.',
  // Geography batch 2: camp SOUTH of the capital, Vlad strikes southward
  // from the Targoviste/mountain side and retires north; Ialomita down the
  // east edge (town/camp on its west bank); no pre-built palisade (the deep
  // trench was dug after the attack) - only a broken north guard line.
  features:[
    {kind:'tent',x:24,z:-55,w:20,d:16,tag:'sultanTent',label:'Grand tent'},
    {kind:'tent',x:-58,z:-38,w:18,d:14,tag:'decoyTent',label:'Grand tent'},
    {kind:'tent',x:86,z:-25,w:18,d:14,tag:'decoyTent',label:'Grand tent'},
    {kind:'tent',x:-96,z:0,w:14,d:11},{kind:'tent',x:-40,z:-12,w:14,d:11},{kind:'tent',x:8,z:-20,w:14,d:11},
    {kind:'tent',x:56,z:0,w:14,d:11},{kind:'tent',x:112,z:10,w:14,d:11},{kind:'tent',x:-78,z:32,w:14,d:11},
    {kind:'tent',x:-18,z:22,w:14,d:11},{kind:'tent',x:38,z:28,w:14,d:11},{kind:'tent',x:94,z:42,w:14,d:11},
    {kind:'tent',x:-110,z:62,w:14,d:11},{kind:'tent',x:0,z:56,w:14,d:11},{kind:'tent',x:70,z:68,w:14,d:11},
    {kind:'supply',x:-64,z:-55,w:18,d:12,tag:'supply',label:'Supply park'},{kind:'supply',x:104,z:-55,w:18,d:12,tag:'supply'},
    {kind:'supply',x:130,z:-10,w:18,d:12,tag:'supply',label:'Horse and camel lines'},
    {kind:'supply',x:-125,z:-30,w:18,d:12,tag:'supply',label:'Artillery park'},
    {kind:'campfire',x:-30,z:6,w:4,d:4},{kind:'campfire',x:46,z:14,w:4,d:4},{kind:'campfire',x:0,z:-38,w:4,d:4},
    {kind:'campfire',x:-84,z:46,w:4,d:4},{kind:'campfire',x:82,z:54,w:4,d:4},
    {kind:'stakes',x:-40,z:-78,w:70,d:3,label:'Camp guard line'},{kind:'stakes',x:70,z:-78,w:64,d:3},
    {kind:'woods',x:-170,z:-60,w:76,d:100},{kind:'woods',x:150,z:-110,w:70,d:80},
    {kind:'woods',x:-168,z:95,w:80,d:90},
    {kind:'building',x:-150,z:-125,w:30,d:20,label:'Târgoviște edge'},{kind:'building',x:-112,z:-132,w:24,d:16},
  ],
  zones:[{x:-170,z:-60,r:46,kind:'woods'},{x:150,z:-110,r:42,kind:'woods'},{x:-168,z:95,r:46,kind:'woods'}],
  river:[{x1:185,z1:160,x2:168,z2:20,width:12},{x1:168,z1:20,x2:178,z2:-120,width:12}],
  road:[{x1:150,z1:160,x2:60,z2:60},{x1:60,z1:60,x2:-60,z2:-60},{x1:-60,z1:-60,x2:-140,z2:-120}],
  // Balance Dec 22: raid destroyed in 126s at 232v508. Raiders scaled
  // up, camp core trimmed; camp stays far larger (266v458).
  units:[
    {def:'boyarCavalry',side:'a',x:-95,z:-122,facing:S,plan:'raid',scale:1.2,name:'Vlad\u2019s Horse'},
    {def:'boyarCavalry',side:'a',x:-25,z:-128,facing:S,plan:'raid',scale:1.2},
    {def:'lightCavalryMed',side:'a',x:-130,z:-95,facing:S,plan:'raid',scale:1.15},
    {def:'lightCavalryMed',side:'a',x:15,z:-140,facing:S,plan:'raid',scale:1.15},
    // Gales' second force from the other side, which failed to press.
    // Light cavalry, not foot: the raid force was essentially horsemen and
    // a formed foot element in the attack itself is unattested (spec gap).
    {def:'lightCavalryMed',side:'a',x:0,z:138,facing:N,plan:'raid',scale:1.15,name:'Galeș\u2019 Horse (hesitant)'},
    {def:'lightCavalryMed',side:'a',x:-52,z:140,facing:N,plan:'raid',scale:1.15,name:'Galeș support (hesitant)'},
    {def:'voivode',side:'a',x:-60,z:-138,facing:S,plan:'raid',name:'Vlad Țepeș & Guard',tag:'general'},
    {def:'janissaryBow',side:'b',x:24,z:-42,facing:N,plan:'defend',scale:0.85,name:'Sultan\u2019s Janissaries'},
    {def:'janissaryBow',side:'b',x:-58,z:-24,facing:N,plan:'hold',scale:0.85},
    {def:'ottomanInf',side:'b',x:-88,z:16,facing:S,plan:'hold',scale:0.9},
    {def:'ottomanInf',side:'b',x:66,z:14,facing:S,plan:'hold',scale:0.9},
    {def:'azap',side:'b',x:-24,z:42,facing:S,plan:'hold',scale:0.9},
    {def:'azap',side:'b',x:44,z:48,facing:S,plan:'hold',scale:0.9},
    {def:'sipahi',side:'b',x:-118,z:-18,facing:N,plan:'reserve',scale:0.9},
    {def:'sipahi',side:'b',x:124,z:-12,facing:N,plan:'reserve',scale:0.9},
    {def:'akinci',side:'b',x:0,z:74,facing:S,plan:'screen',name:'Camp pickets'},
    {def:'sultanGuard',side:'b',x:24,z:-68,facing:N,plan:'defend',name:'Mehmed II & Guard',tag:'general'},
  ],
},
// ---------------------------------------------------------------- 1475
{
  id:'vaslui', title:'Vaslui', year:'1475', era:'Late Medieval',
  factionA:'Moldavia', factionB:'Ottoman Empire', commanderA:'Ștefan cel Mare', commanderB:'Hadım Suleiman Pasha',
  bannerA:'aurochs', bannerB:'crescent', colorA:0x7a2e2e, colorB:0x2e6b5d,
  terrain:2, terrainKind:'valley', weather:'fog', fogDensity:0.0048, sunAngle:1.4,
  objective:{ type:'rout',
    textA:'Break the larger Ottoman army: fog, marsh, guns, and the flank charge are your weapons. Rout them.',
    textB:'Push through the fog and marsh and destroy Stephen\u2019s army. Beware signals in the mist.' },
  signature:'Fog cutting visibility, marshy valley, decoy trumpets drawing the Ottomans, artillery and a cavalry flank charge.',
  aiNotes:'Ottomans advance toward decoy signals then the real line; Moldavians hold, shoot, then charge flanks.',
  features:[
    {kind:'woods',x:-150,z:30,w:90,d:130},{kind:'woods',x:152,z:26,w:88,d:126},
    {kind:'woods',x:-140,z:-110,w:90,d:70},{kind:'woods',x:144,z:-108,w:86,d:72},
    {kind:'stakes',x:0,z:-26,w:40,d:4,label:'Fortified bridgehead'},
    {kind:'bridge',x:0,z:-45,w:13,d:30,label:'Podul Înalt over the Racova (conventional site)'},
    {kind:'fence',x:154,z:60,w:2,d:44,label:'Bârlad river (flows south)'},
    {kind:'building',x:96,z:112,w:20,d:14,label:'Village'},{kind:'building',x:122,z:122,w:16,d:12},
  ],
  zones:[{x:0,z:-16,r:80,kind:'marsh'},{x:-64,z:6,r:48,kind:'marsh'},{x:68,z:2,r:50,kind:'marsh'},
         {x:0,z:-66,r:45,kind:'marsh'},
         {x:-150,z:30,r:52,kind:'woods'},{x:152,z:26,r:50,kind:'woods'}],
  river:[{x1:-220,z1:-52,x2:220,z2:-38,width:12},{x1:165,z1:-160,x2:150,z2:160,width:12}],
  road:[{x1:14,z1:160,x2:-8,z2:-160}],
  // Balance Dec 22: Ottomans won at 429s. Spec ratio ~1.3 kept;
  // Moldavian men moved into hidden archers/boyars/centre, Ottoman
  // men into low-quality azap mass out of janissaries/sipahis.
  units:[
    ...line('moldavianInf','a',[-58,-20,20,58],70,N,'defend',{scale:0.8}),
    // Valley-centre screen (final (0,-8)/(0,-14)): gives ground slowly,
    // drawing the Ottoman mass into the marsh and onto the bridge.
    {def:'szekelyInf',side:'a',x:-24,z:8,facing:N,plan:'screen',scale:1.0,name:'Székely centre (slow retreat)'},
    {def:'moldavianInf',side:'a',x:24,z:14,facing:N,plan:'screen',scale:0.9,name:'Székely & professional centre'},
    // Archers hidden INSIDE the northern woods: fire from three
    // directions (centre handgunners + both wooded flanks) into the crossing.
    {def:'moldavianArcher',side:'a',x:-128,z:34,facing:N,plan:'screen',scale:1.1,hidden:true,name:'Hidden archers (west woods)'},
    {def:'moldavianArcher',side:'a',x:128,z:30,facing:N,plan:'screen',scale:1.1,hidden:true,name:'Hidden archers (east woods)'},
    {def:'handgunner',side:'a',x:0,z:50,facing:N,plan:'screen',scale:1.1},
    {def:'cannonCrewMed',side:'a',x:-26,z:76,facing:N,plan:'hold'},
    {def:'cannonCrewMed',side:'a',x:26,z:76,facing:N,plan:'hold'},
    {def:'boyarCavalry',side:'a',x:-138,z:34,facing:N,plan:'flank',hidden:true,scale:1.2},
    {def:'boyarCavalry',side:'a',x:140,z:30,facing:N,plan:'flank',hidden:true,scale:1.2},
    // Decoy musicians in the valley centre (final (0,12)), in the marsh.
    {def:'lightCavalryMed',side:'a',x:0,z:-12,facing:N,plan:'decoy',scale:0.6,name:'Decoy trumpeters',tag:'decoy'},
    // Second deception: buglers behind the Ottoman front (final (±70,118)).
    {def:'lightCavalryMed',side:'a',x:-70,z:-118,facing:S,plan:'flank',hidden:true,scale:0.4,name:'Hidden buglers'},
    {def:'lightCavalryMed',side:'a',x:70,z:-118,facing:S,plan:'flank',hidden:true,scale:0.4,name:'Hidden buglers'},
    {def:'voivode',side:'a',x:0,z:104,facing:N,plan:'reserve',name:'Ștefan cel Mare & Guard',tag:'general'},
    ...line('azap','b',[-78,-40,0,40,78],-78,S,'advance',{scale:1.38}),
    {def:'ottomanArcher',side:'b',x:-56,z:-96,facing:S,plan:'screen'},
    {def:'ottomanArcher',side:'b',x:56,z:-96,facing:S,plan:'screen'},
    ...line('janissaryBow','b',[-28,28],-108,S,'advance',{scale:0.85}),
    {def:'sipahi',side:'b',x:-118,z:-88,facing:S,plan:'flank',scale:0.85},
    {def:'sipahi',side:'b',x:118,z:-88,facing:S,plan:'flank',scale:0.85},
    {def:'akinci',side:'b',x:-96,z:-60,facing:S,plan:'skirmish',scale:0.9},
    {def:'akinci',side:'b',x:96,z:-60,facing:S,plan:'skirmish',scale:0.9},
    {def:'bombardCrew',side:'b',x:0,z:-124,facing:S,plan:'hold'},
    {def:'sultanGuard',side:'b',x:0,z:-136,facing:S,plan:'reserve',name:'Suleiman Pasha & Guard',tag:'general'},
  ],
},
// ---------------------------------------------------------------- 1595
{
  id:'calugareni', title:'Călugăreni', year:'1595', era:'Renaissance',
  factionA:'Wallachia', factionB:'Ottoman Empire', commanderA:'Mihai Viteazul', commanderB:'Sinan Pasha',
  bannerA:'eagle', bannerB:'crescent', colorA:0x2e4a7a, colorB:0x2e6b5d,
  terrain:2, terrainKind:'river', weather:'clear', fogDensity:0.0018, sunAngle:2.6,
  objective:{ type:'checkWithdraw', seconds:420, x:-60, z:138, r:40,
    textA:'Check the Ottoman crossing, countercharge, then withdraw north toward the mountains in good order (marked) with your army intact. Capturing guns is a bonus.',
    textB:'Force the Neajlov bridge, crush Michael\u2019s army, and stop his withdrawal.' },
  signature:'River, bridge and marsh chokepoint; phased objective: check, countercharge, withdraw in order.',
  aiNotes:'Ottomans funnel over bridge then deploy; Wallachians hold bridgehead, charge, then retire.',
  features:[
    {kind:'bridge',x:0,z:-18,w:14,d:34,label:'Bridge over the Neajlov'},
    {kind:'bridge',x:-168,z:-20,w:13,d:32,label:'Singureni bridge'},
    {kind:'bridge',x:-168,z:-67,w:12,d:26,label:'Bridge over the Călnistea'},
    {kind:'woods',x:-148,z:44,w:92,d:110},{kind:'woods',x:150,z:48,w:90,d:106},
    {kind:'woods',x:-138,z:-104,w:96,d:76},{kind:'woods',x:142,z:-100,w:92,d:78},
    {kind:'building',x:-18,z:112,w:22,d:15,label:'Călugăreni village'},{kind:'building',x:16,z:120,w:18,d:13},
    {kind:'tent',x:-70,z:-138,w:16,d:12,label:'Hulubești camp'},
    {kind:'supply',x:-42,z:-142,w:16,d:11,tag:'supply'},
    {kind:'fence',x:-42,z:26,w:58,d:2},{kind:'fence',x:46,z:24,w:54,d:2},
    {kind:'fence',x:132,z:-14,w:26,d:2,label:'Eastern ford (reconstructed)'},
    {kind:'fence',x:-120,z:-58,w:2,d:30,label:'Câlniștea river'},
    {kind:'stakes',x:0,z:12,w:70,d:4,label:'Bridgehead stakes'},
  ],
  zones:[{x:-70,z:-34,r:55,kind:'marsh'},{x:82,z:-18,r:62,kind:'marsh'},{x:0,z:22,r:36,kind:'marsh'},
         {x:132,z:-14,r:20,kind:'rough'},
         {x:-148,z:44,r:50,kind:'woods'},{x:150,z:48,r:48,kind:'woods'}],
  river:[{x1:-220,z1:-26,x2:118,z2:-14,width:16},{x1:146,z1:-13,x2:220,z2:-10,width:16},
         {x1:-220,z1:-86,x2:-36,z2:-20,width:9}],
  road:[{x1:0,z1:160,x2:0,z2:-160},{x1:-168,z1:-140,x2:-168,z2:60},
        {x1:140,z1:-120,x2:132,z2:-14},{x1:132,z1:-14,x2:110,z2:70}],
  // Balance Dec 22: A routed at 193s. Front scaled to check the
  // crossing; Kiraly reserve is a third of the army per spec (was
  // 21%) and covers the withdrawal shoulder.
  units:[
    ...line('wallachianInf','a',[-52,-18,18,52],38,N,'defend',{scale:1.0}),
    {def:'wallachianArcher',side:'a',x:-36,z:24,facing:N,plan:'screen',scale:1.1},
    {def:'handgunner',side:'a',x:36,z:24,facing:N,plan:'screen',scale:1.1},
    {def:'cannonCrewMed',side:'a',x:0,z:54,facing:N,plan:'hold',name:'Wallachian guns'},
    {def:'boyarCavalry',side:'a',x:-92,z:56,facing:N,plan:'flank',scale:1.0},
    {def:'boyarCavalry',side:'a',x:92,z:56,facing:N,plan:'flank',scale:1.0},
    {def:'lightCavalryMed',side:'a',x:0,z:74,facing:N,plan:'reserve',scale:1.1},
    {def:'voivode',side:'a',x:0,z:88,facing:N,plan:'counterattack',name:'Mihai Viteazul & Guard',tag:'general'},
    // Kiraly's Szekely reserve NW, guarding the Singureni direction
    // (final (-150,-120)/(-112,-132) facing SW; authored facing -pi/4).
    {def:'szekelyInf',side:'a',x:-150,z:124,facing:-Math.PI/4,plan:'reserve',scale:1.5,name:'Kiraly — Singureni guard'},
    {def:'szekelyInf',side:'a',x:-128,z:130,facing:-Math.PI/4,plan:'reserve',scale:1.5,name:'Kiraly — Székely reserve'},
    {def:'lightCavalryMed',side:'a',x:-112,z:134,facing:-Math.PI/4,plan:'reserve',scale:1.3,name:'Kiraly — Székely horse'},
    // Cocea's fresh cavalry (final (150,-90)): phase-3 counterattack
    // reserve aimed at the Ottoman rear/camp at Hulubesti.
    {def:'boyarCavalry',side:'a',x:150,z:90,facing:N,plan:'counterattack',scale:1.0,name:"Cocea's fresh cavalry"},
    {def:'azap',side:'b',x:0,z:-52,facing:S,plan:'advance',formation:'column',scale:0.95},
    {def:'janissary',side:'b',x:-16,z:-74,facing:S,plan:'advance',formation:'column',scale:0.85},
    {def:'janissary',side:'b',x:16,z:-74,facing:S,plan:'advance',formation:'column',scale:0.85},
    {def:'sekban',side:'b',x:-52,z:-88,facing:S,plan:'advance',scale:0.95,name:'Sekban arquebusiers'},
    {def:'ottomanInf',side:'b',x:52,z:-88,facing:S,plan:'advance',scale:0.95},
    {def:'ottomanArcher',side:'b',x:-84,z:-70,facing:S,plan:'screen'},
    {def:'ottomanArcher',side:'b',x:84,z:-70,facing:S,plan:'screen'},
    // Asymmetric wings: Hasan west = infantry+cavalry column down the
    // Singureni road; Mehmet east = cavalry-heavy through the ford.
    {def:'sipahi',side:'b',x:-168,z:-80,facing:S,plan:'flank',scale:0.9,name:'Hasan Pasha\u2019s wing (Singureni)'},
    {def:'sekban',side:'b',x:-168,z:-104,facing:S,plan:'flank',scale:0.8,name:'Hasan\u2019s infantry column'},
    {def:'azapSpear',side:'b',x:-148,z:-96,facing:S,plan:'flank',scale:0.8,name:'Hasan\u2019s azaps'},
    {def:'sipahi',side:'b',x:140,z:-78,facing:S,plan:'flank',scale:0.9,name:'Mehmet Satırcı\u2019s wing (east ford)'},
    {def:'akinci',side:'b',x:160,z:-64,facing:S,plan:'flank',scale:0.9,name:'Mehmet\u2019s light horse'},
    {def:'akinci',side:'b',x:0,z:-104,facing:S,plan:'skirmish',scale:0.9},
    {def:'bombardCrew',side:'b',x:-30,z:-118,facing:S,plan:'hold',tag:'guns'},
    {def:'bombardCrew',side:'b',x:30,z:-118,facing:S,plan:'hold',tag:'guns'},
    {def:'sultanGuard',side:'b',x:0,z:-132,facing:S,plan:'reserve',name:'Sinan Pasha & Guard',tag:'general'},
  ],
},
// ---------------------------------------------------------------- 1877
{
  id:'plevna', title:'Plevna: Grivița Redoubt', year:'1877', era:'Industrial',
  factionA:'Romania (with Russia)', factionB:'Ottoman Empire', commanderA:'Prince Carol I (overall)', commanderB:'Osman Pasha (at Pleven reserve)',
  bannerA:'eagle', bannerB:'crescent', colorA:0x2e3a5d, colorB:0x2e2e3a,
  terrain:0, terrainKind:'redoubt', weather:'clear', fogDensity:0.0015, sunAngle:0.9,
  objective:{ type:'captureHold', x:-40, z:-88, r:34, seconds:100,
    textA:'Storm Grivița 1 (marked), then hold it: Grivița 2 fires into it, and counterattacks come from Pleven. Taking both is a stretch, not the requirement.',
    textB:'Hold both redoubts. If Grivița 1 falls, counterattack from the Pleven direction and retake it before the Romanians consolidate.' },
  signature:'Trenches and earthworks, breech-loading rifles at long range, artillery preparation, capture and hold.',
  aiNotes:'Romanians bombard then assault in waves; Ottomans hold works, then counterattack with reserves.',
  // Minimal-fix frame (spec): compass rotated for play - Romanians
  // attack south in game, westward from the east in reality; briefing
  // says so. Final coords: Grivita 1 (-40,88), Grivita 2 (62,40)
  // offset to fire into No.1, village south-east, Pleven direction
  // south-west, bare downs (NO flank woods), rough hollows = dead
  // ground only, no concealment.
  features:[
    {kind:'redoubt',x:-40,z:-88,w:84,d:40,label:'Grivița 1'},
    {kind:'redoubt',x:62,z:-40,w:72,d:36,label:'Grivița 2 (missed by reconnaissance)'},
    {kind:'trench',x:-110,z:-64,w:60,d:7,label:'Forward trench'},{kind:'trench',x:20,z:-66,w:70,d:7},
    {kind:'trench',x:-46,z:-120,w:90,d:7,label:'Support trench'},{kind:'trench',x:66,z:-74,w:76,d:7},
    {kind:'trench',x:-60,z:66,w:96,d:7,label:'Romanian start trench'},{kind:'trench',x:64,z:66,w:92,d:7},
    {kind:'stakes',x:-40,z:-48,w:100,d:5,label:'Abatis and stakes'},
    {kind:'stakes',x:62,z:-14,w:80,d:5,label:'Abatis and stakes'},
    {kind:'building',x:96,z:-132,w:26,d:17,label:'Grivița village'},{kind:'building',x:126,z:-142,w:20,d:14},
    {kind:'fence',x:-170,z:-128,w:36,d:2,label:'Road to Pleven (9 km)'},
  ],
  zones:[{x:-120,z:0,r:45,kind:'rough'},{x:130,z:10,r:40,kind:'rough'},
         {x:-40,z:-88,r:40,kind:'rough'},{x:62,z:-40,r:34,kind:'rough'}],
  road:[{x1:170,z1:60,x2:110,z2:-128},{x1:110,z1:-128,x2:-170,z2:-128}],
  // Balance Dec 22: A kept 26% and lost in 154s. Forces moved to
  // spec game scale (~750 attackers vs ~580 defenders, now 781v552)
  // and consolidation hold cut 150s -> 100s.
  units:[
    // Split assault: 4th Division main effort on Grivita 1 (west),
    // 3rd Division group against Grivita 2 (east) - the attack that
    // historically failed. Vanatori forward as the skirmish layer.
    ...line('romanianInf1877','a',[-72,-24,8],84,N,'assault',{scale:1.35,name:'4th Division'}),
    ...line('romanianInf1877','a',[56,96],80,N,'assault',{scale:1.25,name:'3rd Division (vs Grivița 2)'}),
    {def:'romanianHunter1877',side:'a',x:-44,z:66,facing:N,plan:'assault',scale:1.2,name:'Vânători'},
    {def:'romanianHunter1877',side:'a',x:44,z:60,facing:N,plan:'assault',scale:1.2,name:'Vânători'},
    {def:'russianInf1877',side:'a',x:-112,z:92,facing:N,plan:'advance',scale:1.15,name:'Russian support battalions'},
    {def:'russianInf1877',side:'a',x:-88,z:104,facing:N,plan:'advance',scale:1.15,name:'Russian support battalions'},
    {def:'artillery1877Ro',side:'a',x:-34,z:112,facing:N,plan:'hold',scale:1.15},
    {def:'artillery1877Ro',side:'a',x:34,z:112,facing:N,plan:'hold',scale:1.15},
    // No cavalry in the assault line: distant screen only.
    {def:'cavalry1877',side:'a',x:150,z:110,facing:N,plan:'reserve',scale:0.8,name:'Călărași screen (distant)'},
    {def:'commander1877Ro',side:'a',x:0,z:126,facing:N,plan:'reserve',name:'Romanian Command',tag:'general'},
    // Both redoubts garrisoned; No.2 enfilades No.1's interior.
    ...line('ottomanInf1877','b',[-64,-40,-16],-86,S,'defend',{scale:0.8,name:'Grivița 1 garrison'}),
    ...line('ottomanInf1877','b',[48,76],-40,S,'defend',{scale:0.8,name:'Grivița 2 garrison'}),
    {def:'ottomanInf1877',side:'b',x:-110,z:-64,facing:S,plan:'defend',scale:0.75,name:'Forward trench'},
    {def:'ottomanInf1877',side:'b',x:20,z:-66,facing:S,plan:'defend',scale:0.75,name:'Forward trench'},
    {def:'artillery1877Ot',side:'b',x:-40,z:-104,facing:S,plan:'hold',name:'Grivița 1 guns'},
    {def:'artillery1877Ot',side:'b',x:62,z:-56,facing:S,plan:'hold',name:'Grivița 2 guns'},
    // Reserves + local commander from the Pleven direction (final
    // south-west). Osman commanded from the general reserve east of
    // Pleven, not inside the redoubt.
    {def:'ottomanReserve1877',side:'b',x:-110,z:-128,facing:S,plan:'counterattack',scale:0.9,name:'Reserve from Pleven'},
    {def:'ottomanReserve1877',side:'b',x:-84,z:-138,facing:S,plan:'counterattack',scale:0.9,name:'Reserve from Pleven'},
    {def:'ottomanCavalry1877',side:'b',x:-140,z:-110,facing:S,plan:'counterattack',scale:0.9,name:'Mounted reserve from Pleven'},
    {def:'commander1877Ot',side:'b',x:-96,z:-120,facing:S,plan:'reserve',name:'Redoubt sector commander',tag:'general'},
  ],
},
];


// Factual orientation pass (see docs/BATTLE_RESEARCH.md): these battles are
// authored attacker-south for convenience, then mirrored so north is up and
// approach axes match history: Hungarians escape north at Posada; Ottomans
// advance north at Rovine, Vaslui, and Calugareni (Michael withdraws north);
// Romanians attack south at Grivita.
function flipNS(sc: ScenarioDef): void {
  for (const u of sc.units) { u.z = -u.z; u.facing = Math.PI - u.facing; }
  for (const f of sc.features) f.z = -f.z;
  for (const z of sc.zones) z.z = -z.z;
  if (sc.river) for (const r of sc.river) { r.z1 = -r.z1; r.z2 = -r.z2; }
  if (sc.road) for (const r of sc.road) { r.z1 = -r.z1; r.z2 = -r.z2; }
  if (sc.objective.z !== undefined) sc.objective.z = -sc.objective.z;
}
for (const id of ['posada','rovine','vaslui','calugareni','plevna']) {
  const sc = SCENARIOS.find(s => s.id === id);
  if (sc) flipNS(sc);
}


// ---------------------------------------------------------------- siege test (generic)
export const SIEGE: ScenarioDef = {
  id:'siege', title:'Siege Test', year:'Generic', era:'Siege',
  factionA:'Attackers', factionB:'Defenders', commanderA:'Besieger', commanderB:'Castellan',
  bannerA:'eagle', bannerB:'cross', colorA:0xa52a22, colorB:0x3d5a80,
  terrain:0, terrainKind:'fortress', weather:'clear', fogDensity:0.0016, sunAngle:0.7,
  objective:{ type:'capture', x:0, z:-118, r:36, seconds:900,
    textA:'Take the citadel (marked): force the gate, ladder the walls, or breach them with artillery, then hold the courtyard.',
    textB:'Hold the walls and citadel. Man the parapet, shift the reserve to the threatened sector, sally if their guns are exposed.' },
  signature:'Wall-top garrison with parapet cover, ladders (1 man per ~1.4s, climbers defenseless), gate forcing, artillery breach.',
  aiNotes:'Attackers ladder two sectors and push the gate; defenders man walls and counterattack breaches.',
  features:[
    {kind:'wall',x:-62,z:-70,w:110,d:5,label:'Curtain wall'},{kind:'wall',x:62,z:-70,w:110,d:5,label:'Curtain wall'},
    {kind:'wall',x:-114,z:-98,w:5,d:62},{kind:'wall',x:114,z:-98,w:5,d:62},
    {kind:'wall',x:0,z:-128,w:232,d:5},
    {kind:'gate',x:0,z:-70,w:16,d:6,label:'Gatehouse'},
    {kind:'tower',x:-114,z:-70,w:12,d:12},{kind:'tower',x:114,z:-70,w:12,d:12},
    {kind:'tower',x:-52,z:-70,w:10,d:10},{kind:'tower',x:52,z:-70,w:10,d:10},
    {kind:'building',x:-38,z:-112,w:28,d:17,label:'Citadel keep'},{kind:'building',x:40,z:-114,w:24,d:15,label:'Hall'},
    {kind:'building',x:0,z:-104,w:20,d:12,label:'Chapel'},
    {kind:'stakes',x:-62,z:-52,w:90,d:5,label:'Stakes'},{kind:'stakes',x:62,z:-52,w:90,d:5,label:'Stakes'},
    {kind:'woods',x:-170,z:40,w:70,d:100},{kind:'woods',x:172,z:30,w:66,d:96},
    {kind:'fence',x:-50,z:34,w:64,d:2},{kind:'fence',x:58,z:22,w:52,d:2},
  ],
  zones:[{x:-170,z:40,r:46,kind:'woods'},{x:172,z:30,r:44,kind:'woods'}],
  road:[{x1:0,z1:160,x2:0,z2:-70}],
  units:[
    ...line('ladderTeam','a',[-58,58],52,N,'ladder'),
    ...line('ladderTeam','a',[-18,18],66,N,'assault'),
    {def:'romanArcher',side:'a',x:-38,z:84,facing:N,plan:'screen'},
    {def:'romanArcher',side:'a',x:38,z:84,facing:N,plan:'screen'},
    {def:'ballistaCrew',side:'a',x:-24,z:102,facing:N,plan:'hold'},
    {def:'ballistaCrew',side:'a',x:24,z:102,facing:N,plan:'hold'},
    {def:'romanCavalry',side:'a',x:-104,z:72,facing:N,plan:'flank'},
    {def:'romanCavalry',side:'a',x:104,z:72,facing:N,plan:'flank'},
    {def:'besiegerGeneral',side:'a',x:0,z:118,facing:N,plan:'reserve',name:'Besieger & Guard',tag:'general'},
    {def:'wallArcher',side:'b',x:-62,z:-70,facing:S,plan:'wall',onWall:true,name:'Wall Archers (west)'},
    {def:'wallArcher',side:'b',x:62,z:-70,facing:S,plan:'wall',onWall:true,name:'Wall Archers (east)'},
    {def:'wallArcher',side:'b',x:0,z:-76,facing:S,plan:'hold',name:'Gate Archers'},
    ...line('gateGuard','b',[-34,34],-88,S,'defend'),
    {def:'gateGuard',side:'b',x:0,z:-96,facing:S,plan:'counterattack',name:'Courtyard Reserve'},
    {def:'sallyCavalry',side:'b',x:72,z:-104,facing:S,plan:'reserve',name:'Sally Cavalry'},
    {def:'castellan',side:'b',x:0,z:-112,facing:S,plan:'reserve',name:'Castellan & Guard',tag:'general'},
  ],
};

export function customBattleScenario(sizeScale: number, terrain: number, playerBlue: boolean, enemyScale: number): ScenarioDef {
  const red = !playerBlue;
  const p = red ? 'Red' : 'Blue', e = red ? 'Blue' : 'Red';
  const mk = (side: Side, suf: string, scale: number): UnitSpawn[] => {
    const f = side === 'a' ? N : S, z0 = side === 'a' ? 92 : -92, dz = side === 'a' ? 1 : -1;
    const plan: AIPlan = side === 'a' ? 'hold' : 'advance';
    const list: UnitSpawn[] = [
      ...[-78,-26,26,78].map(x => ({ def:'lineInf'+suf, side, x, z:z0, facing:f, plan, scale })),
      { def:'grenadier'+suf, side, x:0, z:z0+20*dz, facing:f, plan:'reserve', scale },
      { def:'lightInf'+suf, side, x:-52, z:z0-22*dz, facing:f, plan:'screen', formation:'loose', scale },
      { def:'lightInf'+suf, side, x:52, z:z0-22*dz, facing:f, plan:'screen', formation:'loose', scale },
      { def:'heavyCav'+suf, side, x:-118, z:z0+6*dz, facing:f, plan:'flank', scale },
      { def:'dragoon'+suf, side, x:118, z:z0+6*dz, facing:f, plan:'flank', scale },
      ...(suf==='Red'
        ? [{ def:'rifleLightRed', side, x:0, z:z0-30*dz, facing:f, plan:'screen' as AIPlan, formation:'loose' as const, scale },
           { def:'artilleryRed', side, x:-34, z:z0+16*dz, facing:f, plan:'hold' as AIPlan, scale },
           { def:'artilleryRed', side, x:34, z:z0+16*dz, facing:f, plan:'hold' as AIPlan, scale }]
        : [{ def:'horseArtilleryBlue', side, x:-34, z:z0+10*dz, facing:f, plan:'hold' as AIPlan, scale },
           { def:'artilleryBlue', side, x:34, z:z0+16*dz, facing:f, plan:'hold' as AIPlan, scale }]),
      { def:'general'+suf, side, x:0, z:z0+34*dz, facing:f, plan:'reserve', name:'General & Staff', tag:'general', scale },
    ];
    return list;
  };
  return {
    id:'custom', title:'Custom Battle: Line of Battle, 1700s', year:'c. 1750', era:'1700s',
    factionA: red?'Redcoats':'Bluecoats', factionB: red?'Bluecoats':'Redcoats',
    commanderA:'You', commanderB:'Enemy general', bannerA:'cross', bannerB:'sun',
    colorA: red?0xa52a22:0x2e4a8a, colorB: red?0x2e4a8a:0xa52a22,
    terrain, terrainKind:'fields', weather:'clear', fogDensity:0.0016, sunAngle:0.8,
    objective:{ type:'rout', textA:'Break the enemy army: rout or destroy most of it.', textB:'Break the enemy army.' },
    signature:'Line volleys, square vs cavalry, round shot and canister, morale and routing.',
    aiNotes:'Classic 1700s AI: guns open, line advances to volley range, cavalry seeks flanks.',
    features:[
      {kind:'woods',x:-158,z:-10,w:80,d:110},{kind:'woods',x:160,z:6,w:78,d:104},
      {kind:'building',x:88,z:-34,w:24,d:16,label:'Farm'},{kind:'building',x:112,z:-20,w:17,d:12},
      {kind:'fence',x:-44,z:6,w:70,d:2},{kind:'fence',x:38,z:-8,w:60,d:2},
      {kind:'wall',x:-96,z:34,w:52,d:3,label:'Stone wall'},
    ],
    zones:[{x:-158,z:-10,r:48,kind:'woods'},{x:160,z:6,r:46,kind:'woods'}],
    river: terrain===2 ? [{x1:-220,z1:4,x2:220,z2:-8,width:11}] : undefined,
    road:[{x1:-120,z1:150,x2:90,z2:-150}],
    units:[...mk('a',p,sizeScale), ...mk('b',e,sizeScale*enemyScale)],
  };
}
