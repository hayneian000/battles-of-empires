// Battle: hastings. Scenario + history + cinematic intro in one file - edit this file only for hastings content.
// Code-split phase 2 (CODE_SPLIT_SCOPE.md 3.4): moved verbatim from the
// pre-split data files; values unchanged (tests/data-snapshot.json).

import { defineBattle, N, S, line } from '../define.ts';

export default defineBattle({
  order: 7,
  chapter: 'western',
  factionIds: { a: 'angloSaxon', b: 'normandy' },
  scenario: // ------------------------------------------------------------ 1066 Hastings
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
      // Field hedges on the front-slope flanks below the shieldwall
      // ends (spec s3.4): flank anchors Norman horse must cross,
      // disorder in, or funnel inside of. Centre gap is the road.
      { kind: 'hedge', x: -128, z: -38, w: 45, d: 5, label: 'Field hedge' },
      { kind: 'hedge', x: 128, z: -38, w: 45, d: 5, label: 'Field hedge' },
      { kind: 'building', x: 118, z: 118, w: 20, d: 14, label: 'Telham Hill' },
    ],
    zones: [
      // Marsh/stream at the foot of the front slope (spec s2.1), sized so
      // Norman spawns start south of the wet ground, not in it.
      { x: 0, z: 24, r: 38, kind: 'marsh', points: [[44,32],[19,46],[-14,53],[-37,36],[-44,16],[-19,1],[14,-4],[38,12]], wetness: .88, falloff: 11 },
      { x: -110, z: 14, r: 34, kind: 'marsh', points: [[-86,38],[-110,44],[-136,39],[-141,14],[-134,-10],[-110,-17],[-85,-11],[-78,14]], wetness: .85, falloff: 10 },
      { x: 115, z: 10, r: 34, kind: 'marsh', points: [[127,42],[103,37],[82,23],[86,-3],[103,-22],[127,-18],[148,-3],[144,23]], wetness: .85, falloff: 10 },
      { x: -160, z: -20, r: 40, kind: 'marsh', points: [[-125,-1],[-150,14],[-180,17],[-195,-10],[-195,-39],[-170,-55],[-140,-57],[-124,-31]], wetness: .82, falloff: 11 },
      { x: 160, z: -20, r: 40, kind: 'marsh', points: [[182,14],[153,14],[125,3],[124,-28],[138,-54],[168,-55],[195,-42],[197,-12]], wetness: .82, falloff: 11 },
      { x: -90, z: -118, r: 30, kind: 'rough' },
      { x: -120, z: -128, r: 52, kind: 'woods' }, { x: 128, z: -128, r: 50, kind: 'woods' },
      { x: -186, z: -40, r: 42, kind: 'woods' }, { x: 188, z: -36, r: 40, kind: 'woods' },
    ],
    // Lane D: marshy stream wade-depth at the slope foot, ford where
    // the London road crosses; causeway over the wet foot.
    river: [
    {x1:-220,z1:34,x2:-150,z2:28,width:7,width2:8,depth:0.75,depth2:0.85,current:0.25}, {x1:-150,z1:28,x2:-80,z2:32,width:8,width2:7.5,depth:0.85,depth2:0.8,current:0.25},
    {x1:-80,z1:32,x2:-10,z2:28,width:7.5,width2:8,depth:0.8,depth2:0.45,current:0.25}, {x1:-10,z1:28,x2:10,z2:27,width:8,width2:8,depth:0.45,depth2:0.45,ford:true,current:0.25},
    {x1:10,z1:27,x2:80,z2:25,width:8,width2:8,depth:0.45,depth2:0.85,current:0.25}, {x1:80,z1:25,x2:150,z2:29,width:8,width2:7.5,depth:0.85,depth2:0.8,current:0.25},
    {x1:150,z1:29,x2:220,z2:22,width:7.5,width2:7,depth:0.8,depth2:0.75,current:0.25},  ],
    road: [{ x1: 0, z1: 160, x2: 0, z2: 42, cls: 'road', width: 8 },
         { x1: 0, z1: 42, x2: 0, z2: -5, cls: 'causeway', width: 8 },
         { x1: 0, z1: -5, x2: 0, z2: -160, cls: 'road', width: 8 }], // London road
    // Balance Dec 22: Saxons won survive timer, 433 left vs 291, then
    // a no-contact stall. Wall thinned (Stamford fatigue), Norman
    // combined arms scaled up: 519v651, inside modern number ranges.
    // Balance2: post-terrain Saxon 3/3. Norman layers +0.1 scale, Saxon
    // archers hold behind the wall (spec: never a forward screen), fyrd
    // wings counterattack (pursuit thins wall, spec seq). Finisher iter:
    // Norman archers hold and shoot (bow range 165 > 110m to crest;
    // advance walked them into melee, seed1 Saxon 331s, William dead on
    // counterattack) and William reserve (spec: rides the line).
    units: [
      // English on the crest z=-72, facing south: fyrd wings (Gyrth west,
      // Leofwine east), housecarls centre closed around the standards,
      // Harold in the line, few archers behind the wall.
      { def: 'fyrd', side: 'a', x: -94, z: -72, facing: S, plan: 'counterattack', formation: 'shieldwall', scale: 0.9, name: 'Fyrd (Gyrth, west)' }, // wing pursues downhill: wall thins (spec seq)
      { def: 'fyrd', side: 'a', x: -62, z: -72, facing: S, plan: 'defend', formation: 'shieldwall', scale: 0.9, name: 'Fyrd (west)' },
      { def: 'fyrd', side: 'a', x: 62, z: -72, facing: S, plan: 'defend', formation: 'shieldwall', scale: 0.9, name: 'Fyrd (east)' },
      { def: 'fyrd', side: 'a', x: 94, z: -72, facing: S, plan: 'counterattack', formation: 'shieldwall', scale: 0.9, name: 'Fyrd (Leofwine, east)' },
      ...line('housecarl', 'a', [-32, 0, 32], -72, S, 'defend', { formation: 'shieldwall', scale: 0.95 }),
      { def: 'saxonArcher', side: 'a', x: -16, z: -80, facing: S, plan: 'hold', scale: 0.7 },
      { def: 'saxonArcher', side: 'a', x: 16, z: -80, facing: S, plan: 'hold', scale: 0.7 },
      { def: 'harold', side: 'a', x: 0, z: -75, facing: S, plan: 'defend', name: 'Harold & Housecarl Guard', tag: 'general' },
      // Normans south, facing north: three named divisions (Bretons west
      // under Alan Rufus, Normans centre, French/Flemish east under
      // Eustace), each layered archers, spear infantry, knights.
      { def: 'normanArcher', side: 'b', x: -80, z: 38, facing: N, plan: 'hold', scale: 1.25, name: 'Breton Archers' },
      { def: 'normanArcher', side: 'b', x: -16, z: 38, facing: N, plan: 'hold', scale: 1.25, name: 'Norman Archers' },
      { def: 'normanArcher', side: 'b', x: 16, z: 38, facing: N, plan: 'hold', scale: 1.25, name: 'Norman Crossbowmen' },
      { def: 'normanArcher', side: 'b', x: 80, z: 38, facing: N, plan: 'hold', scale: 1.25, name: 'French Archers' },
      { def: 'normanInfantry', side: 'b', x: -80, z: 58, facing: N, plan: 'advance', scale: 1.25, name: 'Breton Infantry (Alan Rufus)' },
      { def: 'normanInfantry', side: 'b', x: 0, z: 58, facing: N, plan: 'advance', scale: 1.25, name: 'Norman Infantry' },
      { def: 'normanInfantry', side: 'b', x: 80, z: 58, facing: N, plan: 'advance', scale: 1.25, name: 'French & Flemish Infantry (Eustace)' },
      { def: 'normanKnight', side: 'b', x: -98, z: 84, facing: N, plan: 'flank', scale: 1.2, name: 'Breton Knights' },
      { def: 'normanKnight', side: 'b', x: -62, z: 84, facing: N, plan: 'flank', scale: 1.2, name: 'Breton Knights' },
      ...line('normanKnight', 'b', [-18, 18], 84, N, 'flank', { scale: 1.2 }),
      { def: 'normanKnight', side: 'b', x: 62, z: 84, facing: N, plan: 'flank', scale: 1.2, name: 'French Knights' },
      { def: 'normanKnight', side: 'b', x: 98, z: 84, facing: N, plan: 'flank', scale: 1.2, name: 'French Knights' },
      { def: 'william', side: 'b', x: 0, z: 108, facing: N, plan: 'reserve', name: 'William & Household Knights', tag: 'general' },
    ],
  },
  history: {
      id: 'hastings',
      title: 'Hastings',
      year: '1066',
      era: 'Medieval',
      protagonistSide: 'a',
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
  intro: {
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
  },
});
