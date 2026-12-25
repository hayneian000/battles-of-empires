// Battle: agincourt. Scenario + history + cinematic intro in one file - edit this file only for agincourt content.
// Code-split phase 2 (CODE_SPLIT_SCOPE.md 3.4): moved verbatim from the
// pre-split data files; values unchanged (tests/data-snapshot.json).

import { defineBattle, N, S, line } from '../define.ts';

export default defineBattle({
  order: 11,
  chapter: 'western',
  factionIds: { a: 'england', b: 'france' },
  scenario: // ----------------------------------------------------------- 1415 Agincourt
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
  // Layout reworked Dec 23 2026 against Ian's three deployment maps
  // (third, thehistoryofengland, clearest) + specs-western s1: archer
  // wedges between the three battles, larger angled flank wings into
  // the wood edges, French front Orleans/d'Albret/Boucicault with
  // Alencon's main battle behind, mounted horns Rambures (west) and
  // Cligny de Brabant (east), crossbowmen west rear only with guns
  // behind them, baggage/Maisoncelles south-west. Orientation: the
  // maps are rotated (Fawkes north arrow points up-right; the third
  // map's line runs SW-NE on the page) while the game is north-up, so
  // page-left is not west. Read by compass, Fawkes' Erpingham/Camoys
  // labels look swapped; the third map and the spec agree Camoys
  // west/left, Henry centre, York east/right, and that is shipped.
  // Army numbers are ranges, not settled counts (see history.forces).
  // Men preserved exactly from the Dec 22 balance pass: 614 v 791.
  {
    id: 'agincourt', title: 'Agincourt', year: '1415', era: 'Late Medieval',
    factionA: 'England', factionB: 'France', commanderA: 'Henry V', commanderB: 'Charles d\u2019Albret, Constable of France',
    bannerA: 'cross', bannerB: 'sun', colorA: 0xa52a22, colorB: 0x243a7a, // fleur-de-lis not in glyph set; sun on blue
    terrain: 2, terrainKind: 'fields', weather: 'overcast', fogDensity: 0.002, sunAngle: 2.0,
    objective: { type: 'rout',
      textA: 'Break the French vanguard and main battle and open the Calais road north. You cannot wait: advance into longbow range, replant the stakes, and make the mud fight for you.',
      textB: 'Destroy Henry\u2019s army or capture Henry. Or simply hold the road to nightfall: a starving English army that cannot pass has already lost. Patience is the winning plan.' },
    signature: 'Mud and frontage: armour weight against rain-soaked plough, a funnel too narrow for French numbers, stakes before the archers.',
    aiNotes: 'French AI crowds the vanguard with lords, charges the mounted horns (tagged agincourt-horn-west/east: Rambures west, Cligny de Brabant east) at the archer wings early, feeds Alencon\u2019s main battle into the press; English advance, stake, shoot horses, convert archers to melee.',
    features: [
      // Funnel woods, stepped segments (spec s1.2): west edge x=-95 at
      // the French end narrowing to x=-73 at the English end, east
      // mirrored x=99 to x=77. Density/undergrowth authored Dec 24
      // (Ian: funnel woods sparse): these woods are the battle's
      // walls, denser than scenario-default beech; matching spec on
      // the woods zones below so the bake takes the same canopy.
      { kind: 'woods', x: -150, z: -95, w: 110, d: 90, label: 'Woods of Azincourt', woods: { density: 1.35, undergrowth: 0.6 } },
      { kind: 'woods', x: -140, z: -10, w: 110, d: 90, woods: { density: 1.35, undergrowth: 0.6 } },
      { kind: 'woods', x: -128, z: 75, w: 110, d: 90, woods: { density: 1.35, undergrowth: 0.6 } },
      { kind: 'woods', x: 152, z: -95, w: 106, d: 90, label: 'Woods of Tramecourt', woods: { density: 1.35, undergrowth: 0.6 } },
      { kind: 'woods', x: 142, z: -10, w: 106, d: 90, woods: { density: 1.35, undergrowth: 0.6 } },
      { kind: 'woods', x: 130, z: 75, w: 106, d: 90, woods: { density: 1.35, undergrowth: 0.6 } },
      // Wood-edge hedges (spec s3.4): cover for the archer wings at
      // the funnel edges and a check on French horse riding round
      // through the wood edge. The mud, not the hedge, is the centre.
      { kind: 'hedge', x: -90, z: 2, w: 5, d: 56, label: 'Wood-edge hedge' },
      { kind: 'hedge', x: 90, z: 2, w: 5, d: 56, label: 'Wood-edge hedge' },
      { kind: 'building', x: -122, z: -140, w: 24, d: 15, label: 'Azincourt' },
      { kind: 'building', x: 124, z: -136, w: 24, d: 15, label: 'Tramecourt' },
      // Maisoncelles + baggage south-west behind the English left
      // (maps: baggage train west of the village, camp beyond it).
      { kind: 'building', x: -24, z: 144, w: 26, d: 15, label: 'Maisoncelle' },
      { kind: 'supply', x: -52, z: 134, w: 20, d: 12, tag: 'supply', label: 'English baggage' },
      { kind: 'tent', x: -78, z: 140, w: 14, d: 10 }, { kind: 'tent', x: -38, z: 152, w: 14, d: 10 },
      // Stake lines angled with the wings: outer ends forward into
      // the wood edges (rot: west line's west end north, east mirrored).
      { kind: 'stakes', x: -56, z: 48, w: 64, d: 4, rot: -0.42, label: 'Archers\u2019 stakes' },
      { kind: 'stakes', x: 56, z: 48, w: 64, d: 4, rot: 0.42, label: 'Archers\u2019 stakes' },
    ],
    zones: [
      // Mud corridor centre and French approach (mud, not marsh - baked
      // in from the old core.ts scenario patch); English men-at-arms centre on
      // firmer rising ground south of the mud, archer wings at its edge.
      // Polygon boundaries lobed/fingered Dec 24 (Ian: mud read as a
      // smooth oval): same envelope and wetness as the old 8-point
      // ovals, boundary now follows plough-field irregularity with
      // concave notches; scene.ts adds edge wobble + interior breakup.
      { x: 0, z: -2, r: 62, kind: 'mud', points: [[52,8],[38,26],[44,42],[24,54],[8,46],[-6,60],[-24,52],[-38,58],[-46,38],[-38,24],[-50,8],[-42,-12],[-52,-28],[-36,-44],[-40,-60],[-18,-52],[-4,-66],[14,-56],[28,-64],[42,-46],[36,-30],[50,-18]], wetness: .8, falloff: 13 },
      { x: 0, z: -42, r: 50, kind: 'mud', points: [[34,-14],[22,-24],[36,-38],[28,-56],[38,-72],[20,-84],[6,-76],[-8,-88],[-22,-78],[-34,-86],[-40,-68],[-30,-54],[-42,-40],[-32,-26],[-38,-12],[-18,-18],[-4,-8],[14,-16]], wetness: .78, falloff: 12 },
      { x: -52, z: 28, r: 38, kind: 'mud', points: [[-16,40],[-28,52],[-44,48],[-58,62],[-74,54],[-88,60],[-90,42],[-80,30],[-88,14],[-76,2],[-84,-8],[-64,-12],[-50,-4],[-34,-10],[-24,4],[-32,18],[-18,26]], wetness: .75, falloff: 11 },
      { x: 52, z: 28, r: 38, kind: 'mud', points: [[72,58],[56,64],[42,50],[28,58],[16,44],[24,28],[14,16],[30,2],[20,-10],[38,-6],[52,-12],[66,-2],[84,-8],[80,10],[90,22],[82,38],[90,52]], wetness: .75, falloff: 11 },
      { x: -140, z: -40, r: 52, kind: 'woods', woods: { density: 1.35, undergrowth: 0.6 } },
      { x: -132, z: 60, r: 48, kind: 'woods', woods: { density: 1.35, undergrowth: 0.6 } },
      { x: 142, z: -40, r: 50, kind: 'woods', woods: { density: 1.35, undergrowth: 0.6 } },
      { x: 134, z: 60, r: 46, kind: 'woods', woods: { density: 1.35, undergrowth: 0.6 } },
    ],
    // Calais road: causeway through the mud corridor, road either end.
    road: [{ x1: 0, z1: 160, x2: 0, z2: 70, cls: 'road', width: 8 },
         { x1: 0, z1: 70, x2: 0, z2: -70, cls: 'causeway', width: 8 },
         { x1: 0, z1: -70, x2: 0, z2: -160, cls: 'road', width: 8 }],
    // Balance Dec 22: France won the 720s dusk count at 548v852.
    // Moved to Curry's 4:3 shape (614v791): archer-heavy English
    // scaled up, French press trimmed, longbow ammo/melee up.
    units: [
      // English south, facing north, three battles in one line:
      // Camoys west/left, Henry centre, York east/right. Between the
      // battles, smaller archer wedges angled forward (the maps'
      // triangles; longbow def offers line/loose only, so the wedge
      // is placement + facing angle, not the wedge formation). Larger
      // flank wings step forward and outward into the wood edges
      // behind the angled stakes. No rear archer echelon. Men: wedges
      // 2x50 + wings 6x66 = 496 archers, as before.
      { def: 'longbowman', side: 'a', x: -71, z: 50, facing: 0.6, plan: 'screen', scale: 1.18, name: 'Longbow Wing (west, wood edge)', tag: 'agincourt-archer-wing-west' },
      { def: 'longbowman', side: 'a', x: -58, z: 59, facing: 0.45, plan: 'screen', scale: 1.18, tag: 'agincourt-archer-wing-west' },
      { def: 'longbowman', side: 'a', x: -42, z: 66, facing: 0.3, plan: 'screen', scale: 1.18, tag: 'agincourt-archer-wing-west' },
      { def: 'englishManAtArms1415', side: 'a', x: -28, z: 70, facing: N, plan: 'defend', scale: 1.2, name: 'Camoys\u2019 Battle (west)' },
      { def: 'longbowman', side: 'a', x: -14, z: 64, facing: 0.3, plan: 'screen', scale: 0.9, name: 'Archer Wedge (Camoys-Henry)', tag: 'agincourt-archer-wedge-west' },
      { def: 'englishManAtArms1415', side: 'a', x: 0, z: 70, facing: N, plan: 'defend', scale: 1.2, name: 'Henry\u2019s Battle (centre)' },
      { def: 'henryV', side: 'a', x: 0, z: 77, facing: N, plan: 'defend', name: 'Henry V & Household', tag: 'general' },
      { def: 'longbowman', side: 'a', x: 14, z: 64, facing: -0.3, plan: 'screen', scale: 0.9, name: 'Archer Wedge (Henry-York)', tag: 'agincourt-archer-wedge-east' },
      { def: 'englishManAtArms1415', side: 'a', x: 28, z: 70, facing: N, plan: 'defend', scale: 1.2, name: 'York\u2019s Battle (east)' },
      { def: 'longbowman', side: 'a', x: 42, z: 66, facing: -0.3, plan: 'screen', scale: 1.18, tag: 'agincourt-archer-wing-east' },
      { def: 'longbowman', side: 'a', x: 58, z: 59, facing: -0.45, plan: 'screen', scale: 1.18, tag: 'agincourt-archer-wing-east' },
      { def: 'longbowman', side: 'a', x: 71, z: 50, facing: -0.6, plan: 'screen', scale: 1.18, name: 'Longbow Wing (east, wood edge)', tag: 'agincourt-archer-wing-east' },
      // French north, facing south, successive lines wider than the
      // English line: mounted horns forward at both wood edges tasked
      // against the archer wings (Rambures west, Cligny de Brabant
      // east - not Richemont/Vendome, who led dismounted wing
      // battles in other reconstructions); dismounted front line of
      // Orleans (west), d'Albret (centre), Boucicault (east);
      // Alencon's main battle behind it; crossbowmen west rear only
      // with the guns behind them; rearguard/valets last. Men:
      // front 5x52 + main 43+43+43+44 = 433 men-at-arms, as before.
      { def: 'frenchKnight1346', side: 'b', x: -88, z: -40, facing: S + 0.25, plan: 'flank', name: 'Mounted Horn (Rambures, west)', tag: 'agincourt-horn-west' },
      { def: 'frenchKnight1346', side: 'b', x: 88, z: -40, facing: S - 0.25, plan: 'flank', name: 'Mounted Horn (Cligny de Brabant, east)', tag: 'agincourt-horn-east' },
      { def: 'frenchManAtArms1415', side: 'b', x: -78, z: -56, facing: S, plan: 'advance', name: 'Vanguard (west)' },
      { def: 'frenchManAtArms1415', side: 'b', x: -39, z: -56, facing: S, plan: 'advance', name: 'Orl\u00e9ans\u2019 Battle (vanguard)' },
      { def: 'frenchManAtArms1415', side: 'b', x: 0, z: -56, facing: S, plan: 'advance', name: 'Vanguard (centre)' },
      { def: 'frenchManAtArms1415', side: 'b', x: 39, z: -56, facing: S, plan: 'advance', name: 'Boucicault\u2019s Battle (vanguard)' },
      { def: 'frenchManAtArms1415', side: 'b', x: 78, z: -56, facing: S, plan: 'advance', name: 'Vanguard (east)' },
      { def: 'frenchCommander1415', side: 'b', x: 0, z: -68, facing: S, plan: 'advance', name: 'Constable d\u2019Albret & Guard (centre)', tag: 'general' },
      { def: 'frenchManAtArms1415', side: 'b', x: -54, z: -88, facing: S, plan: 'reserve', scale: 0.83, name: 'Alen\u00e7on\u2019s Main Battle (west)' },
      { def: 'frenchManAtArms1415', side: 'b', x: -18, z: -88, facing: S, plan: 'reserve', scale: 0.83, name: 'Alen\u00e7on\u2019s Main Battle' },
      { def: 'frenchManAtArms1415', side: 'b', x: 18, z: -88, facing: S, plan: 'reserve', scale: 0.83, name: 'Alen\u00e7on\u2019s Main Battle' },
      { def: 'frenchManAtArms1415', side: 'b', x: 54, z: -88, facing: S, plan: 'reserve', scale: 0.84, name: 'Alen\u00e7on\u2019s Main Battle (east)' },
      { def: 'crossbowman', side: 'b', x: -60, z: -108, facing: S, plan: 'screen', scale: 0.9, name: 'Crossbowmen (west rear, no room)' },
      { def: 'crossbowman', side: 'b', x: -36, z: -112, facing: S, plan: 'screen', scale: 0.9, name: 'Crossbowmen (west rear, no room)' },
      { def: 'bombardCrewWest', side: 'b', x: -52, z: -128, facing: S, plan: 'hold', name: 'French Guns (behind crossbowmen)' },
      ...line('frenchInfantry', 'b', [-24, 8, 40], -120, S, 'reserve', { scale: 0.9 }),
    ],
  },
  history: {
      id: 'agincourt',
      title: 'Agincourt',
      year: '1415',
      era: 'Late Medieval',
      protagonistSide: 'a',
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
      aftermathLose: 'France holds the road to nightfall or destroys Henry\u2019s army in the defile. Historically French patience was the winning plan and French pride refused it; an English defeat by a patient France is the plausible alternate history.',
      uncertainty: 'Army sizes are ranges, not settled counts, and remain contested between Curry\u2019s administrative-records case and higher traditional estimates; the exact site is disputed, with no battle archaeology on the traditional field, and the woods\u2019 1415 extent is unrecoverable, though the funnel, mud and narrow English end are common ground in every reconstruction. Whether archers also stood between the battles, whether the French guns were present at all, and how many prisoners were killed are all unresolved. Erpingham\u2019s thrown baton and the Burgundian two-fingers story are tradition, labelled as such.',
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
      geography: 'A narrow open field, frontage roughly 750-900 metres, between the Woods of Azincourt west and Tramecourt east, larger in 1415 than today and narrowing toward the English end like a funnel, freshly ploughed and rain-soaked. Gentle rises at both ends with a shallow dip between: the English are not on a hill and not in the lowest ground. Maisoncelles and the baggage south-west behind the English left, Azincourt and its wood west, Tramecourt and its wood east, Calais road through the defile, no river on the field.',
      deployment: 'English south facing north: men-at-arms in three battles in one line, Camoys west, Henry in the centre, York east, smaller archer wedges between the battles and larger longbow wings angled forward into the wood edges behind stakes, baggage and Maisoncelles south-west behind the left. French north facing south in successive lines: mounted horns forward at the wood edges, Rambures west and Cligny de Brabant east, tasked against the archers; a dismounted front line under Orleans, d\u2019Albret and Boucicault wider than the English line; Alencon\u2019s main battle behind it; crossbowmen pushed to the west rear for lack of room with the guns behind them, rearguard and valets last. Deployment maps are usually drawn rotated, with the English line running diagonally; read by compass rather than page-left, Camoys is west and York east.',
      compression: 'The corridor, mud and stake line are the battle and are modelled directly; army sizes follow the contested modern range in shape rather than as settled counts. The prisoner killing is narrated history, never a player action.',
    },
  intro: {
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
  },
});
