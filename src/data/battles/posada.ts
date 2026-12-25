// Battle: posada. Scenario + history in one file - edit this file only for posada content.
// Code-split phase 2 (CODE_SPLIT_SCOPE.md 3.4): moved verbatim from the
// pre-split data files; values unchanged (tests/data-snapshot.json).

import { defineBattle, N, S, E, W } from '../define.ts';

export default defineBattle({
  order: 1,
  chapter: 'romanian',
  factionIds: { a: 'wallachia', b: 'hungary' },
  flipNS: true, // authored attacker-south; registry mirrors north-up
  scenario: // ---------------------------------------------------------------- 1330
  {
    id:'posada', title:'Posada', year:'1330', era:'Medieval',
    factionA:'Wallachia', factionB:'Kingdom of Hungary', commanderA:'Basarab I', commanderB:'Charles I',
    bannerA:'eagle', bannerB:'cross', colorA:0x2e4a7a, colorB:0xa03028,
    terrain:0, terrainKind:'pass', weather:'overcast', fogDensity:0.0022, sunAngle:2.2,
    objective:{ type:'escape', x:0, z:150, r:26, // authored; effective (0,-150) r=26, the spec exit zone. Balance2 moved this to 158 as a workaround for the strict-line objective check vs arrival stop-short; engine fixed (exit-zone semantics + drive-through orders, ai-objective lane), spec value restored.
      textA:'Destroy the Hungarian column in the pass: kill 60% of it and Wallachia wins even if the king escapes north. The barricades halt the column - make them pay for every tree they clear.',
      textB:'Fight through the pass and get King Charles out to the north (marked), home toward Transylvania. Infantry must halt and clear each barricade of felled trees; the king cannot. If 60% of the column dies, Wallachia wins even with the king out - keep the army alive enough to matter.' },
    signature:'Hidden archers on the heights, rockfalls and logs as physics hazards, a hungry column strung out in a defile with both ends barricaded and abatis across the track: infantry halts and clears felled trees under fire while the king waits.',
    aiNotes:'Hungarians march in column at defile pace, halt at each barricade while foot clears it, then fight to break out north (never rout south: barricaded and guarded); Wallachians ambush from heights, rockfalls on dense column sections, exit block holds.',
    // Geography batch 2 (final coords): narrow gorge cross-section in
    // heightmap pass shaping, bent track with pinch points, stream east of
    // the track, BOTH ends barricaded, mid-pass abatis segmenting the column.
    features:[
      {kind:'woods',x:-82,z:-90,w:80,d:80},{kind:'woods',x:82,z:-70,w:80,d:90},
      {kind:'woods',x:-82,z:40,w:80,d:100},{kind:'woods',x:82,z:60,w:80,d:90},
      {kind:'rockpile',x:-46,z:-40,w:14,d:10,tag:'rocks',label:'Rockfall'}, {kind:'rockpile',x:46,z:6,w:14,d:10,tag:'rocks'},
      {kind:'rockpile',x:-46,z:52,w:14,d:10,tag:'rocks'}, {kind:'rockpile',x:46,z:-86,w:14,d:10,tag:'rocks'},
      // Dec 25 (BOE-095): tagged barricades are solid until enemy foot
      // clears them by work (movement.ts pure barricade core); hp is
      // the clearing work. Authored z flips: north exit barricade
      // effective z=-96, second abatis effective z=-40 (ahead of the
      // whole column), mid abatis effective z=34 (king behind it),
      // south entry effective z=146. side:'a' = Wallachian-built;
      // the owner never clears its own barricade.
      {kind:'fence',x:0,z:96,w:64,d:3,label:'Barricade of felled trees',tag:'barricade',side:'a',hp:1380},
      {kind:'fence',x:0,z:-146,w:60,d:3,label:'Barricade of felled trees',tag:'barricade',side:'a',hp:800},
      {kind:'fence',x:0,z:-34,w:56,d:3,label:'Abatis',tag:'barricade',side:'a',hp:1090},
      {kind:'fence',x:0,z:40,w:60,d:3,label:'Abatis',tag:'barricade',side:'a',hp:1230},
    ],
    zones:[{x:-82,z:-90,r:64,kind:'rough'},{x:82,z:-70,r:64,kind:'rough'},{x:-82,z:40,r:60,kind:'woods'},{x:82,z:60,r:58,kind:'woods'}],
    // Lane D: mountain stream east of the track, ford-depth throughout
    // (representative, not attested - see history below); defile track.
    river:[
    {x1:26,z1:-160,x2:20,z2:-110,width:5,width2:6,depth:0.45,depth2:0.55,current:0.45}, {x1:20,z1:-110,x2:14,z2:-60,width:6,width2:5.5,depth:0.55,depth2:0.5,current:0.45},
    {x1:14,z1:-60,x2:22,z2:-10,width:5.5,width2:6.5,depth:0.5,depth2:0.6,current:0.45}, {x1:22,z1:-10,x2:30,z2:40,width:6.5,width2:6,depth:0.6,depth2:0.55,current:0.45},
    {x1:30,z1:40,x2:24,z2:100,width:6,width2:5.5,depth:0.55,depth2:0.5,current:0.45}, {x1:24,z1:100,x2:18,z2:160,width:5.5,width2:6,depth:0.5,depth2:0.45,current:0.45},  ],
    road:[{x1:0,z1:-160,x2:-14,z2:-80,cls:'track',width:6},{x1:-14,z1:-80,x2:10,z2:-10,cls:'track',width:6},
        {x1:10,z1:-10,x2:-8,z2:70,cls:'track',width:6},{x1:-8,z1:70,x2:0,z2:160,cls:'track',width:6}],
    // Balance Dec 22: king rode out in 41s with 70% of column alive.
    // Exit block/militia scaled up, column trimmed: historical shape is
    // king out, army wrecked, over a fight - not a ride-through.
    // Boyars counterattack escapees at the exit (spec AI), infantry
    // holds: sprint vs defend resolved 38s/72% alive; infantry
    // counterattack or king-in-column both flipped to A win 43-47s
    // (king killed). Boyar-only counterattack is the middle setting.
    units:[
      {def:'wallachianArcher',side:'a',x:-58,z:-70,facing:E,plan:'ambush',hidden:true,scale:0.71},
      {def:'wallachianArcher',side:'a',x:58,z:-28,facing:W,plan:'ambush',hidden:true,scale:0.71},
      {def:'wallachianArcher',side:'a',x:-58,z:22,facing:E,plan:'ambush',hidden:true,scale:0.71},
      {def:'wallachianArcher',side:'a',x:58,z:66,facing:W,plan:'ambush',hidden:true,scale:0.71},
      {def:'peasantMilitia',side:'a',x:-56,z:-16,facing:E,plan:'ambush',hidden:true,scale:0.74},
      {def:'peasantMilitia',side:'a',x:56,z:34,facing:W,plan:'ambush',hidden:true,scale:0.74},
      // South-end guard closing the trap behind the column tail (final z=132).
      {def:'wallachianArcher',side:'a',x:-52,z:-132,facing:E,plan:'ambush',hidden:true,scale:0.71},
      {def:'peasantMilitia',side:'a',x:52,z:-132,facing:W,plan:'ambush',hidden:true,scale:0.74},
      {def:'wallachianInf',side:'a',x:-30,z:104,facing:N,plan:'defend',scale:0.92},
      {def:'wallachianInf',side:'a',x:30,z:104,facing:N,plan:'defend',scale:0.92},
      {def:'boyarCavalry',side:'a',x:0,z:128,facing:N,plan:'counterattack',scale:0.9},
      {def:'voivode',side:'a',x:-66,z:86,facing:E,plan:'reserve',name:'Basarab I & Guard',tag:'general'},
      {def:'knight',side:'b',x:0,z:-128,facing:S,plan:'column',formation:'column',scale:1.12},
      {def:'hungarianInf',side:'b',x:0,z:-104,facing:S,plan:'column',formation:'column',scale:1.12},
      {def:'hungarianArcher',side:'b',x:-8,z:-84,facing:S,plan:'column',formation:'column',scale:1.05},
      {def:'kingGuard',side:'b',x:0,z:-66,facing:S,plan:'escape',formation:'column',scale:1.1,name:'Charles I & Royal Guard',tag:'general'},
      {def:'knight',side:'b',x:6,z:-44,facing:S,plan:'column',formation:'column',scale:1.12},
      {def:'hungarianInf',side:'b',x:-6,z:-22,facing:S,plan:'column',formation:'column',scale:1.12},
      {def:'crossbowman',side:'b',x:0,z:0,facing:S,plan:'column',formation:'column',scale:1.05},
      {def:'hungarianInf',side:'b',x:4,z:22,facing:S,plan:'column',formation:'column',scale:1.12},
    ],
  },
  history: {
      id: "posada",
      title: "Posada",
      year: "1330",
      era: "Founding of Wallachia",
      protagonistSide: 'a',
      hook: "A king rides into a Carpathian pass and barely rides out.",
      briefing: [
        "Basarab I had united the lands south of the Carpathians into Wallachia and stopped behaving like a loyal vassal of Hungary. In autumn 1330 King Charles I, also called Charles Robert of Anjou, invaded to put him back in his place, took Severin, and rejected Basarab's offer of silver, the fortress, and a hostage son.",
        "Charles marched to Curtea de Argeș, Basarab's capital, and found it empty. Basarab had pulled back into the mountains. Hungry and short of supplies, the royal army agreed an armistice and accepted Wallachian guides for the shortest way home.",
        "The guides led the column into a narrow ravine. From the cliffs above, Wallachian cavalry, foot archers, and local peasants and shepherds shot arrows and rolled down rocks and tree trunks onto knights who could neither climb up nor get out of the way.",
        "Spring the ambush and destroy the column in the pass, or fight your way through it. The ground is the weapon here. Heavy cavalry in a gorge is a target, not a hammer. Note the historical limit: Charles himself escaped. An army wrecked with the king out north is the historical result; killing him in the gorge goes beyond the record.",
      ],
      forces: "Hungarian strength is often given as about 30,000, probably inflated; Basarab's force was smaller, often put under 10,000. Neither figure is secure, but the imbalance and the terrain are the point of every account.",
      whatHappened: "From 9 to 12 November 1330 the trapped royal army was shot and crushed in the pass, then cut up in hand-to-hand fighting as it tried to break out. Charles escaped only after, by the chronicle account, swapping his royal robes with a captain who died in his place. He reached home in plain clothes with a handful of men.",
      whyItMatters: "Posada secured Wallachia as an independent principality, the first durable medieval Romanian state. Hungary kept claiming suzerainty, but after 1330 it could not simply absorb Wallachia.",
      aftermathWin: "The pass does its work and the king does not get out. That goes beyond November 1330: historically Charles escaped, even though his army was wrecked, so a dead or captured king in the gorge is alternate history with a Hungarian succession crisis attached.",
      aftermathLose: "Charles gets out, as he did in November 1330, fleeing in disguise while his army is wrecked in the pass. The king escaping is the historical result; Wallachia's founding victory is that the invasion was destroyed around him, not that he died in the gorge.",
      uncertainty: "The exact pass is still debated: Loviștea-Perișani in the Olt valley (the version mapped here), the Rucăr-Bran route, and, in Neagu Djuvara's argument, the Oltenia-Severin border. Army sizes (about 30,000 vs under 10,000), the robe-swap escape, and claimed Cuman aid are chronicle tradition, not settled fact.",
      commanders: { a: "Basarab I of Wallachia", b: "Charles I of Hungary" },
      unitNotes: {
        knight: "Hungarian mounted nobles and retinues, superb in open country and nearly helpless packed in a ravine.",
        archer: "Wallachian foot archers shooting down from cliffs and wooded slopes.",
        peasant: "Local peasants and shepherds who knew the paths and helped roll rocks and trunks onto the column.",
        lightCavalry: "Wallachian horse blocked the exits and cut down men trying to escape the pass.",
        crossbowman: "Missile troops in royal service, useful in a siege and a liability when the column could not deploy.",
      },
      dateLine: "9-12 November 1330, ambush over several days, late autumn",
      placeLine: "Site disputed. This map follows the Loviștea-Perișani candidate in the Olt defile, about 45.35 N, 24.35 E, retreat north toward Transylvania. Other candidates: the Rucăr-Bran route (about 45.29 N, 25.62 E) and, per Neagu Djuvara, the Oltenia-Severin border in the west. No pin is the proven site.",
      geography: "The battle was in a narrow, wooded mountain ravine with steep cliffs above a single track, barricaded at both ends with felled trees. The Loviștea-Olt defile candidate puts it on the Curtea de Argeș to Sibiu road through the Southern Carpathians; Djuvara placed it far west near Severin, which would rotate the retreat axis west. The stream beside the track is representative of such defiles, not attested for the battle; the prepared abatis system is a modern reconstruction, while felled trees, rocks, and arrows from the heights are attested.",
      deployment: "Hungarians are strung out in column along the ravine floor, retreating north toward Transylvania, Charles in the rear third, the column already segmented by a mid-pass abatis and hungry after days of mountain marching. Wallachians are hidden on both heights, guard the south end behind the tail, and block the north exit with infantry and boyar cavalry.",
      compression: "The game picks one representative gorge and compresses four days of ambush, starvation, and breakout fighting into one battle. The pass location is conjectural and the map should say so.",
    },
});
