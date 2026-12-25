// Battle: bannockburn. Scenario + history in one file - edit this file only for bannockburn content.
// Code-split phase 2 (CODE_SPLIT_SCOPE.md 3.4): moved verbatim from the
// pre-split data files; values unchanged (tests/data-snapshot.json).

import { defineBattle, N, S, E, W } from '../define.ts';
import type { AIPlan, Side } from '../types.ts';

export default defineBattle({
  order: 8,
  chapter: 'western',
  factionIds: { a: 'scotland', b: 'england1314' },
  scenario: // --------------------------------------------------------- 1314 Bannockburn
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
    signature: 'The moving schiltron: twelve-foot pike blocks that keep cohesion while advancing downhill, pits beside the road, water on three sides of the English camp.',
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
      { kind: 'bridge', x: -86, z: 90, w: 14, d: 30, rot: 0.95, ford: true, capacity: 10, hp: 600, label: 'Ford over the Bannock Burn' },
      // Enclosure hedges (spec s3.4): New Park edge west (anchor for
      // the schiltron flank, English horse checks or gaps round it)
      // and a carse enclosure behind the English right.
      { kind: 'hedge', x: -112, z: -16, w: 5, d: 48, label: 'Park hedge' },
      { kind: 'hedge', x: 126, z: -52, w: 5, d: 36, label: 'Carse enclosure hedge' },
      { kind: 'tent', x: 122, z: 8, w: 18, d: 13, label: 'English camp on the Carse' },
      { kind: 'tent', x: 132, z: 36, w: 15, d: 11 }, { kind: 'supply', x: 118, z: -22, w: 18, d: 12, tag: 'supply' },
    ],
    zones: [
      // Wet Carse tongue between the burns, behind the English army:
      // rout hazard, not a spawn trap for the fighting line.
      { x: 155, z: 0, r: 50, kind: 'marsh', points: [[194,21],[169,45],[138,53],[119,19],[116,-21],[141,-46],[172,-53],[192,-19]], wetness: .9, falloff: 12 },
      { x: 168, z: 48, r: 40, kind: 'marsh', points: [[188,79],[165,83],[142,74],[139,44],[148,17],[171,12],[194,22],[198,52]], wetness: .88, falloff: 11 },
      { x: 168, z: -48, r: 40, kind: 'marsh', points: [[199,-40],[184,-19],[161,-7],[143,-28],[137,-56],[152,-78],[175,-89],[193,-69]], wetness: .88, falloff: 11 },
      { x: -70, z: 114, r: 28, kind: 'rough' },
      { x: -165, z: 0, r: 58, kind: 'woods' }, { x: -150, z: -118, r: 44, kind: 'woods' },
    ],
    // Lane D: burns wade-depth west (fords where the road crosses),
    // deepening east into the gorge; Forth deep. The English trap is
    // water on three sides, the Scots' road west stays open.
    river: [
    {x1:-170,z1:100,x2:-110,z2:94,width:10,width2:11,depth:0.8,depth2:0.95,current:0.5,name:'Bannock Burn'}, {x1:-110,z1:94,x2:-96,z2:91,width:11,width2:11,depth:0.95,depth2:0.45,current:0.5},
    {x1:-96,z1:91,x2:-76,z2:88,width:11,width2:11,depth:0.45,depth2:0.5,ford:true,current:0.5}, {x1:-76,z1:88,x2:-40,z2:84,width:11,width2:12,depth:0.5,depth2:1.15,current:0.5},
    {x1:-40,z1:84,x2:40,z2:72,width:12,width2:12,depth:1.15,depth2:1.3,current:0.5}, {x1:40,z1:72,x2:120,z2:62,width:12,width2:11,depth:1.3,depth2:1.25,current:0.5},
    {x1:120,z1:62,x2:190,z2:55,width:11,width2:12,depth:1.25,depth2:1.35,current:0.5},    {x1:-170,z1:-100,x2:-140,z2:-94,width:9,width2:10,depth:0.75,depth2:0.5,current:0.45,name:'Pelstream Burn'}, {x1:-140,z1:-94,x2:-120,z2:-90,width:10,width2:10,depth:0.5,depth2:0.5,ford:true,current:0.45},
    {x1:-120,z1:-90,x2:-60,z2:-82,width:10,width2:10,depth:0.5,depth2:1.05,current:0.45}, {x1:-60,z1:-82,x2:20,z2:-70,width:10,width2:11,depth:1.05,depth2:1.2,current:0.45},
    {x1:20,z1:-70,x2:100,z2:-62,width:11,width2:10,depth:1.2,depth2:1.15,current:0.45}, {x1:100,z1:-62,x2:190,z2:-55,width:10,width2:11,depth:1.15,depth2:1.3,current:0.45},    {x1:198,z1:-160,x2:202,z2:-80,width:15,width2:17,depth:1.9,depth2:2.1,current:0.6,name:'River Forth'}, {x1:202,z1:-80,x2:196,z2:0,width:17,width2:16,depth:2.1,depth2:2.0,current:0.6},
    {x1:196,z1:0,x2:202,z2:80,width:16,width2:17,depth:2.0,depth2:2.1,current:0.6}, {x1:202,z1:80,x2:198,z2:160,width:17,width2:15,depth:2.1,depth2:1.9,current:0.6},  ],
    road: [
      { x1: 170, z1: 150, x2: -40, z2: 122, cls: 'road', width: 7 },   // Falkirk-Stirling road, SE approach
      { x1: -40, z1: 122, x2: -128, z2: 60, cls: 'road', width: 7 },   // past the park edge, through the pits
      { x1: -128, z1: 60, x2: -130, z2: -138, cls: 'track', width: 6 }, // north to Stirling
    ],
    units: [
      // Scots west, facing east: four schiltrons in echelon, Bruce reserve
      // second line, Keith south-west held for the archers, few archers
      // beside the schiltrons, never a screen.
      { def: 'schiltronSpearman', side: 'a', x: -45, z: -50, facing: E, plan: 'advance', formation: 'schiltron', scale: 1.12, name: 'Moray\u2019s Schiltron (St Ninians side)' },
      { def: 'schiltronSpearman', side: 'a', x: -55, z: -15, facing: E, plan: 'advance', formation: 'schiltron', scale: 1.12, name: 'Edward Bruce\u2019s Schiltron' },
      { def: 'schiltronSpearman', side: 'a', x: -55, z: 25, facing: E, plan: 'advance', formation: 'schiltron', scale: 1.12, name: 'Douglas & Stewart\u2019s Schiltron' },
      { def: 'schiltronSpearman', side: 'a', x: -95, z: 0, facing: E, plan: 'reserve', formation: 'schiltron', scale: 1.05, name: 'Bruce\u2019s Schiltron (reserve)' },
      { def: 'scotsArcher', side: 'a', x: -75, z: -35, facing: E, plan: 'hold' },
      { def: 'scotsArcher', side: 'a', x: -75, z: 35, facing: E, plan: 'hold' },
      // Keith south-west, north of the burn and clear of its carve
      // (spec coord z=80 sat inside the burn's width at this x), with an
      // uncrossed ride east along the south flank to the Welsh archers.
      { def: 'scotsLightHorse', side: 'a', x: -85, z: 70, facing: E, plan: 'flank', scale: 1.3, name: 'Keith\u2019s Light Horse' },
      { def: 'bruce', side: 'a', x: -98, z: -16, facing: E, plan: 'reserve', name: 'Robert the Bruce & Guard', tag: 'general' },
      // English east, facing west, all on the same side of both burns:
      // heavy cavalry forward, Welsh archers offset on the south flank
      // where Keith can reach them, foot compressed behind, Edward II
      // and the camp on the carse tongue behind that.
      // Knight flank units at z=+/-46 (spec frontage -45..45): at +/-52
      // their formations reached into both burns' carves.
      ...[[28, -46], [38, -23], [30, 0], [40, 23], [28, 46]].map(([x, z]) => ({ def: 'englishKnight1314', side: 'b' as Side, x, z, facing: W, plan: 'assault' as AIPlan })), // staggered: piecemeal charges (spec)
      { def: 'englishArcher1314', side: 'b', x: 56, z: 26, facing: W, plan: 'screen', formation: 'loose', name: 'Welsh Archers' },
      { def: 'englishArcher1314', side: 'b', x: 64, z: 44, facing: W, plan: 'screen', formation: 'loose', name: 'Welsh Archers' },
      // Southernmost Welsh unit clear of the Bannock Burn carve (was
      // (56,64), inside the burn's width, spawning in depressed ground).
      { def: 'englishArcher1314', side: 'b', x: 58, z: 52, facing: W, plan: 'screen', formation: 'loose', name: 'Welsh Archers' },
      ...[-40, -13, 13, 40].map(z => ({ def: 'englishInfantry1314', side: 'b' as Side, x: 80, z, facing: W, plan: 'advance' as AIPlan })), // foot compressed behind cavalry (spec); defend made a 550-720s grind in balance2 iter1
      { def: 'englishInfantry1314', side: 'b', x: 92, z: -27, facing: W, plan: 'reserve' },
      { def: 'englishInfantry1314', side: 'b', x: 92, z: 27, facing: W, plan: 'reserve' },
      { def: 'edwardII', side: 'b', x: 100, z: 0, facing: W, plan: 'reserve', name: 'Edward II & Household', tag: 'general' },
    ],
  },
  history: {
      id: 'bannockburn',
      title: 'Bannockburn',
      year: '1314',
      era: 'Medieval',
      protagonistSide: 'a',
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
        schiltronSpearman: 'Dense twelve-foot pike blocks drilled to advance in echelon; cavalry cannot break the points frontally, archery and flank attacks can.',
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
});
