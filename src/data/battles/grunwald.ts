// Battle: grunwald. Scenario + history in one file - edit this file only for grunwald content.
// Code-split phase 2 (CODE_SPLIT_SCOPE.md 3.4): moved verbatim from the
// pre-split data files; values unchanged (tests/data-snapshot.json).

import { defineBattle, N, S, line } from '../define.ts';

export default defineBattle({
  order: 10,
  chapter: 'western',
  factionIds: { a: 'poland', b: 'teutonicOrder' },
  scenario: // ------------------------------------------------------------ 1410 Grunwald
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
      // Village field hedges midfield on both flanks (spec s3.4):
      // flank horse (Polish west, Lithuanian/Tatar east) crosses,
      // disorders, or uses the wide centre gap.
      { kind: 'hedge', x: -106, z: 2, w: 44, d: 5, label: 'Field hedge' },
      { kind: 'hedge', x: 106, z: 2, w: 44, d: 5, label: 'Field hedge' },
      { kind: 'fence', x: -52, z: -104, w: 84, d: 2, label: 'Wagon fort line' },
    ],
    zones: [
      { x: 0, z: -34, r: 26, kind: 'rough' },
      { x: 165, z: 95, r: 55, kind: 'marsh', points: [[204,126],[173,143],[137,143],[123,104],[126,64],[157,46],[192,48],[208,85]], wetness: .92, falloff: 13 }, // Lake Lubien marsh, SE behind Lithuanians
      { x: -140, z: 70, r: 34, kind: 'marsh', points: [[-122,99],[-146,99],[-170,89],[-171,63],[-158,41],[-133,40],[-110,51],[-109,77]], wetness: .85, falloff: 10 }, // marshy hollow, allied left rear
      { x: -165, z: 10, r: 46, kind: 'woods' }, { x: 165, z: -115, r: 44, kind: 'woods' },
    ],
    road: [{ x1: 138, z1: 160, x2: 150, z2: -140, cls: 'track', width: 6 }], // edge road Lodwigowo-Stebark, east
    units: [
      // Allies south, facing north: Polish banners left, Czech/Moravian
      // mercenaries centre screen, three Smolensk banners the hinge,
      // Lithuanian light horse and Tatar horse archers right on open
      // ground (not in the woods), second/third lines behind.
      ...line('polishKnight', 'a', [-102, -78, -54, -30], 62, N, 'advance', { scale: 1.12 }),
      { def: 'polishKnight', side: 'a', x: -66, z: 62, facing: N, plan: 'advance', scale: 1.12, name: 'Great Banner of Kraków' },
      ...line('czechMercenary', 'a', [-6, 14], 44, N, 'screen'),
      ...line('smolenskBanner', 'a', [34, 50, 66], 58, N, 'advance'), // hinge stands, then joins (spec seq 3)
      ...line('lithuanianHorse', 'a', [92, 122], 52, N, 'flank', { scale: 1.15 }),
      ...line('tatarAuxiliary', 'a', [110, 128], 30, N, 'skirmish'),
      ...line('polishKnight', 'a', [-52, -8, 36], 90, N, 'reserve', { scale: 1.1 }),
      { def: 'lithuanianHorse', side: 'a', x: 112, z: 84, facing: N, plan: 'reserve' },
      { def: 'vytautas', side: 'a', x: 105, z: 72, facing: N, plan: 'flank', name: 'Vytautas & Retinue' },
      { def: 'jagiello', side: 'a', x: -20, z: 116, facing: N, plan: 'reserve', name: 'Jagiełło & Royal Guard', tag: 'general' },
      // Order north, facing south: crossbow/foot screen, brother-knight
      // and service banners with Wallenrode massed east against the
      // Lithuanians, foot behind, damp-powder bombards, Ulrich with the
      // sixteen-banner reserve behind the line, off the wagon fence.
      ...line('crossbowman', 'b', [-60, -20, 20, 60], -44, S, 'screen'),
      ...line('teutonicBrother', 'b', [-90, -58, -26, 6, 38, 70], -56, S, 'defend', { scale: 0.86 }),
      { def: 'teutonicBrother', side: 'b', x: 92, z: -66, facing: S, plan: 'defend', scale: 0.86, name: 'Wallenrode\u2019s Banners' },
      ...line('teutonicInfantry', 'b', [-48, 0, 48], -76, S, 'defend'),
      ...line('bombardCrewWest', 'b', [-20, 20], -88, S, 'hold'),
      ...line('teutonicBrother', 'b', [-36, 36], -92, S, 'reserve'),
      { def: 'ulrich', side: 'b', x: 0, z: -92, facing: S, plan: 'reserve', name: 'Ulrich von Jungingen & Guard', tag: 'general' },
    ],
  },
  history: {
      id: 'grunwald',
      title: 'Grunwald',
      year: '1410',
      era: 'Late Medieval',
      protagonistSide: 'a',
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
      aftermathWin: 'The Order\u2019s army and leadership are destroyed, as on 15 July 1410. The honest sequel: Marienburg still holds, Thorn gives the victors little land, and the victory works by crippling the Order, not annexing it.',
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
});
