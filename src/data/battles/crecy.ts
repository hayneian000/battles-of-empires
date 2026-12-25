// Battle: crecy. Scenario + history in one file - edit this file only for crecy content.
// Code-split phase 2 (CODE_SPLIT_SCOPE.md 3.4): moved verbatim from the
// pre-split data files; values unchanged (tests/data-snapshot.json).

import { defineBattle, N, S, line } from '../define.ts';

export default defineBattle({
  order: 9,
  chapter: 'western',
  factionIds: { a: 'england', b: 'france' },
  scenario: // --------------------------------------------------------------- 1346 Crecy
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
      // Hedges on the lower-slope flanks (spec s3.4): French flank
      // horse crosses and disorders or funnels through the wide
      // centre gap into the pits' killing ground.
      { kind: 'hedge', x: -100, z: 26, w: 56, d: 5, label: 'Field hedge' },
      { kind: 'hedge', x: 100, z: 26, w: 56, d: 5, label: 'Field hedge' },
      { kind: 'fence', x: -30, z: -128, w: 2, d: 30 }, { kind: 'fence', x: 46, z: -128, w: 2, d: 30 },
    ],
    zones: [
      { x: -46, z: -18, r: 30, kind: 'rough' }, { x: 46, z: -18, r: 30, kind: 'rough' },
      { x: -128, z: -30, r: 34, kind: 'woods' }, { x: 130, z: -26, r: 32, kind: 'woods' },
      { x: 0, z: 8, r: 42, kind: 'rough' }, // wet Vallee des Clercs floor
    ],
    // Lane D: River Maye deep, anchoring the English west flank.
    river: [
    {x1:-185,z1:-160,x2:-178,z2:-80,width:9,width2:11,depth:1.25,depth2:1.45,current:0.35,name:'River Maye'}, {x1:-178,z1:-80,x2:-172,z2:0,width:11,width2:10,depth:1.45,depth2:1.35,current:0.35},
    {x1:-172,z1:0,x2:-168,z2:80,width:10,width2:11,depth:1.35,depth2:1.5,current:0.35}, {x1:-168,z1:80,x2:-165,z2:160,width:11,width2:9,depth:1.5,depth2:1.3,current:0.35},  ],
    road: [{ x1: 70, z1: 160, x2: 15, z2: 35, cls: 'road', width: 8 }], // Abbeville road ends at the slope foot
    // Balance Dec 22: French fighting collapsed at 89s. French waves
    // scaled up, English bow wings trimmed: 664v906, an evening of
    // repeated charges with England still favourite on the slope.
    units: [
      // English north, facing south. Prince of Wales battle west/right
      // and forward with its own longbow herse wings; Arundel battle
      // east/left slightly back; Welsh spearmen behind each battle.
      ...line('longbowman', 'a', [-92, -80], -40, S, 'hold', { scale: 1.02 }),
      { def: 'longbowman', side: 'a', x: -24, z: -40, facing: S, plan: 'hold', scale: 1.02 },
      ...line('englishManAtArms1346', 'a', [-62, -46], -38, S, 'defend'),
      // Welsh spearmen BEHIND the Prince's men-at-arms (z=-38), second
      // rank guarding the longbow wings; z=-26 put them in front of the
      // battle, down-slope of the pits line's own side.
      { def: 'welshSpearman', side: 'a', x: -40, z: -46, facing: S, plan: 'defend', name: 'Welsh Spearmen' },
      { def: 'blackPrince', side: 'a', x: -55, z: -50, facing: S, plan: 'defend', name: 'Edward, Prince of Wales' },
      { def: 'longbowman', side: 'a', x: 12, z: -48, facing: S, plan: 'hold', scale: 1.02 },
      ...line('longbowman', 'a', [80, 92], -48, S, 'hold', { scale: 1.02 }),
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
      ...line('frenchKnight1346', 'b', [-75, -45, -15, 15, 45, 75], 76, N, 'assault', { scale: 1.05 }),
      ...line('frenchKnight1346', 'b', [-45, -15, 15, 45], 98, N, 'reserve', { scale: 1.08 }), // second wave arrives piecemeal (spec)
      ...line('frenchInfantry', 'b', [-54, -18, 18, 54], 118, N, 'column', { formation: 'column', scale: 1.1 }),
      { def: 'philipVI', side: 'b', x: 24, z: 132, facing: N, plan: 'reserve', name: 'Philip VI & Royal Household', tag: 'general' },
    ],
  },
  history: {
      id: 'crecy',
      title: 'Crécy',
      year: '1346',
      era: 'Late Medieval',
      protagonistSide: 'a',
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
      aftermathWin: 'The slope holds to nightfall, as it did on 26 August 1346. In the morning the field is England\u2019s, the road to Calais is open, and France has spent a generation of knights learning about longbows.',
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
});
