// Battle: calugareni. Scenario + history in one file - edit this file only for calugareni content.
// Code-split phase 2 (CODE_SPLIT_SCOPE.md 3.4): moved verbatim from the
// pre-split data files; values unchanged (tests/data-snapshot.json).

import { defineBattle, N, S, line } from '../define.ts';

export default defineBattle({
  order: 5,
  chapter: 'romanian',
  factionIds: { a: 'wallachia', b: 'ottoman' },
  flipNS: true, // authored attacker-south; registry mirrors north-up
  scenario: // ---------------------------------------------------------------- 1595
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
      {kind:'bridge',x:0,z:-18,w:14,d:34,capacity:6,deckH:1.7,hp:450,label:'Bridge over the Neajlov'},
      {kind:'bridge',x:-168,z:-20,w:13,d:32,capacity:5,deckH:1.6,hp:380,label:'Singureni bridge'},
      {kind:'bridge',x:-168,z:-67,w:12,d:26,capacity:4,deckH:1.4,hp:320,label:'Bridge over the Călnistea'},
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
    zones:[{x:-70,z:-34,r:55,kind:'marsh',points:[[-19,-13],[-52,11],[-92,19],[-117,-15],[-121,-55],[-89,-80],[-48,-87],[-22,-53]],wetness:.9,falloff:12},
         {x:82,z:-18,r:62,kind:'marsh',points:[[124,23],[75,28],[26,16],[20,-24],[40,-59],[89,-65],[138,-52],[146,-12]],wetness:.92,falloff:13},
         {x:0,z:22,r:36,kind:'marsh',points:[[41,28],[20,43],[-9,52],[-32,37],[-41,16],[-21,0],[9,-7],[32,7]],wetness:.85,falloff:10},
           {x:132,z:-14,r:20,kind:'rough'},
           {x:-148,z:44,r:50,kind:'woods'},{x:150,z:48,r:48,kind:'woods'}],
    // Lane D: Neajlov deep - crossings are the two bridges and the
    // eastern ford (the old segment gap at x118-146, now a ford sill);
    // Calnistea wade-depth, guns need its bridge. Causeway to bridgehead.
    river:[
    {x1:-220,z1:-26,x2:-168,z2:-23,width:15,width2:16,depth:1.6,depth2:1.7,current:0.35,name:'Neajlov'}, {x1:-168,z1:-23,x2:-100,z2:-20,width:16,width2:17,depth:1.7,depth2:1.8,current:0.35},
    {x1:-100,z1:-20,x2:-14,z2:-17,width:17,width2:16,depth:1.8,depth2:1.7,current:0.35}, {x1:-14,z1:-17,x2:14,z2:-17,width:16,width2:16,depth:1.7,depth2:1.7,current:0.35},
    {x1:14,z1:-17,x2:70,z2:-15,width:16,width2:17,depth:1.7,depth2:1.85,current:0.35}, {x1:70,z1:-15,x2:112,z2:-14,width:17,width2:16,depth:1.85,depth2:1.6,current:0.35},
    {x1:112,z1:-14,x2:118,z2:-14,width:16,width2:15,depth:1.6,depth2:0.5,current:0.35}, {x1:118,z1:-14,x2:146,z2:-13,width:15,width2:15,depth:0.5,depth2:0.45,ford:true,current:0.35},
    {x1:146,z1:-13,x2:152,z2:-13,width:15,width2:15,depth:0.45,depth2:1.4,current:0.35}, {x1:152,z1:-13,x2:185,z2:-11,width:15,width2:16,depth:1.4,depth2:1.6,current:0.35},
    {x1:185,z1:-11,x2:220,z2:-10,width:16,width2:15,depth:1.6,depth2:1.5,current:0.35},    {x1:-220,z1:-86,x2:-190,z2:-76,width:8,width2:9,depth:0.9,depth2:1.0,current:0.35,name:'Calnistea'}, {x1:-190,z1:-76,x2:-168,z2:-67,width:9,width2:9,depth:1.0,depth2:1.05,current:0.35},
    {x1:-168,z1:-67,x2:-130,z2:-52,width:9,width2:8,depth:1.05,depth2:0.95,current:0.35}, {x1:-130,z1:-52,x2:-90,z2:-38,width:8,width2:9,depth:0.95,depth2:1.0,current:0.35},
    {x1:-90,z1:-38,x2:-36,z2:-20,width:9,width2:10,depth:1.0,depth2:1.2,current:0.35},  ],
    road:[{x1:0,z1:160,x2:0,z2:30,cls:'road',width:8},{x1:0,z1:30,x2:0,z2:-50,cls:'causeway',width:8},
        {x1:0,z1:-50,x2:0,z2:-160,cls:'road',width:8},{x1:-168,z1:-140,x2:-168,z2:60,cls:'road',width:7},
        {x1:140,z1:-120,x2:132,z2:-14,cls:'track',width:6},{x1:132,z1:-14,x2:110,z2:70,cls:'track',width:6}],
    // Balance Dec 22: A routed at 193s. Front scaled to check the
    // crossing; Kiraly reserve is a third of the army per spec (was
    // 21%) and covers the withdrawal shoulder.
    units:[
      ...line('wallachianInf','a',[-52,-18,18,52],38,N,'defend',{scale:1.12}),
      {def:'wallachianArcher',side:'a',x:-36,z:24,facing:N,plan:'hold',scale:1.1},
      {def:'handgunner',side:'a',x:36,z:24,facing:N,plan:'hold',scale:1.1},
      {def:'cannonCrewMed',side:'a',x:0,z:54,facing:N,plan:'hold',name:'Wallachian guns'},
      {def:'boyarCavalry',side:'a',x:-92,z:56,facing:N,plan:'flank',scale:1.15},
      {def:'boyarCavalry',side:'a',x:92,z:56,facing:N,plan:'flank',scale:1.15},
      {def:'lightCavalryMed',side:'a',x:0,z:74,facing:N,plan:'reserve',scale:1.1},
      {def:'voivode',side:'a',x:0,z:88,facing:N,plan:'reserve',name:'Mihai Viteazul & Guard',tag:'general'},
      // Kiraly's Szekely reserve NW, guarding the Singureni direction
      // (final (-150,-120)/(-112,-132) facing SW; authored facing -pi/4).
      {def:'szekelyInf',side:'a',x:-150,z:124,facing:-Math.PI/4,plan:'hold',scale:1.5,name:'Kiraly — Singureni guard'},
      {def:'szekelyInf',side:'a',x:-128,z:130,facing:-Math.PI/4,plan:'hold',scale:1.5,name:'Kiraly — Székely reserve'},
      {def:'lightCavalryMed',side:'a',x:-112,z:134,facing:-Math.PI/4,plan:'hold',scale:1.3,name:'Kiraly — Székely horse'},
      // Cocea's fresh cavalry (final (150,-90)): phase-3 counterattack
      // reserve aimed at the Ottoman rear/camp at Hulubesti.
      {def:'boyarCavalry',side:'a',x:150,z:90,facing:N,plan:'counterattack',scale:1.0,name:"Cocea's fresh cavalry"},
      {def:'azap',side:'b',x:0,z:-52,facing:S,plan:'advance',formation:'column',scale:0.88},
      {def:'janissary',side:'b',x:-16,z:-74,facing:S,plan:'advance',formation:'column',scale:0.8},
      {def:'janissary',side:'b',x:16,z:-74,facing:S,plan:'advance',formation:'column',scale:0.8},
      {def:'sekban',side:'b',x:-52,z:-88,facing:S,plan:'advance',scale:0.88,name:'Sekban arquebusiers'},
      {def:'ottomanInf',side:'b',x:52,z:-88,facing:S,plan:'advance',scale:0.95},
      {def:'ottomanArcher',side:'b',x:-84,z:-70,facing:S,plan:'screen'},
      {def:'ottomanArcher',side:'b',x:84,z:-70,facing:S,plan:'screen'},
      // Asymmetric wings: Hasan west = infantry+cavalry column down the
      // Singureni road; Mehmet east = cavalry-heavy through the ford.
      {def:'sipahi',side:'b',x:-168,z:-80,facing:S,plan:'flank',scale:0.82,name:'Hasan Pasha\u2019s wing (Singureni)'},
      {def:'sekban',side:'b',x:-168,z:-104,facing:S,plan:'flank',scale:0.8,name:'Hasan\u2019s infantry column'},
      {def:'azapSpear',side:'b',x:-148,z:-96,facing:S,plan:'flank',scale:0.8,name:'Hasan\u2019s azaps'},
      {def:'sipahi',side:'b',x:140,z:-78,facing:S,plan:'flank',scale:0.82,name:'Mehmet Satırcı\u2019s wing (east ford)'},
      {def:'akinci',side:'b',x:160,z:-64,facing:S,plan:'flank',scale:0.82,name:'Mehmet\u2019s light horse'},
      {def:'akinci',side:'b',x:0,z:-104,facing:S,plan:'skirmish',scale:0.9},
      {def:'bombardCrew',side:'b',x:-30,z:-118,facing:S,plan:'hold',tag:'guns'},
      {def:'bombardCrew',side:'b',x:30,z:-118,facing:S,plan:'hold',tag:'guns'},
      {def:'sultanGuard',side:'b',x:0,z:-132,facing:S,plan:'reserve',name:'Sinan Pasha & Guard',tag:'general'},
    ],
  },
  history: {
      id: "calugareni",
      title: "Călugăreni",
      year: "1595",
      era: "Mihai Viteazul",
      protagonistSide: 'a',
      hook: "Mihai the Brave checks an empire at a marshy river bridge.",
      briefing: [
        "Mihai Viteazul, Michael the Brave, took Wallachia's throne in 1593, joined the anti-Ottoman Holy League, and in 1594 rose against the sultan. In August 1595 Grand Vizier Koca Sinan Pasha crossed the Danube at Giurgiu to replace him and turn Wallachia into an Ottoman province.",
        "Mihai chose the ground south of the village of Călugăreni, where the Câlniștea stream meets the Neajlov river: muddy marsh, forest on the flanks, and one narrow bridge as the obvious crossing. He put about 10,000 men and most of his cannon on the north bank, facing south.",
        "Albert Király's Transylvanian and Székely reserve, a third of Mihai's army, waited farther northwest, guarding the Singureni crossing; committing it early exposes the withdrawal shoulder. Sinan had far more men, but to use them he had to funnel janissaries over the main bridge and through marsh on logs and planks, send Hasan Pasha west over the Singureni bridge, and Mehmet Satırcı's cavalry east through a ford. The three crossings are the battle: one bridge is a wall, three crossings are a trap closing. Ford and Singureni bridge positions are reconstructed and labelled so; the bridge-west, ford-east asymmetry is the sourced part.",
        "Hold the bridge, survive the flanking attacks, and counterattack hard enough to throw Sinan back over the river. Winning here means checking the invasion and withdrawing in order, not annihilating the Ottoman army.",
      ],
      forces: "Mihai had about 15,000-16,000 men in total, including Kiraly's roughly 6,000 Székely and Transylvanian troops and a few hundred Cossacks, with about 12 cannon. Sinan's campaign army is claimed at 85,000-100,000, with perhaps 30,000-40,000 actually engaged at Călugăreni; modern estimates cut the totals, but Mihai was clearly outnumbered.",
      whatHappened: "The battle on 23 August 1595, 13 August Old Style, swung three times. Mihai threw back the first crossing, Sinan's noon attack with janissaries at the bridge and cavalry on both flanks forced the Wallachians back and took their guns, then Mihai rallied north of the village, counterattacked, retook the cannon, and crowded the Ottomans back over the Neajlov. That night he withdrew toward the mountains anyway, because Sinan's full army was still coming. Bucharest was occupied, then Mihai returned with allies in October and retook Târgoviște, Bucharest, and Giurgiu.",
      whyItMatters: "Călugăreni kept Mihai in the war and made his reputation. In 1599 he took Transylvania, in May 1600 Moldavia, and for about four months held Wallachia, Transylvania, and Moldavia together, the brief first union of the three Romanian lands. It collapsed that autumn, and Mihai was killed in 1601, but the precedent lived on.",
      aftermathWin: "Mihai checks Sinan at the river and keeps his army, which is the real historical win. Mihai still withdrew that night and lost Bucharest for a time, so a map that ends with the Ottoman army destroyed would be flattering the record.",
      aftermathLose: "Sinan forces the Neajlov in strength and the road to Bucharest is open with no check on it. Historically Mihai's counterattack saved the day and his October comeback; a Wallachian defeat here likely ends his reign in 1595.",
      uncertainty: "Ottoman totals range from chronicle claims of 100,000-200,000 down to modern estimates near 50,000 on campaign, and the engaged figure is an estimate. The famous bridge fight in which Sinan was thrown into the water and lost his last teeth is chronicle tradition, as is Mihai nearly killing Hasan Pasha with his own hand.",
      commanders: { a: "Mihai Viteazul (Michael the Brave)", b: "Koca Sinan Pasha, grand vizier" },
      unitNotes: {
        janissary: "Ottoman household infantry sent frontally over the bridge and through the marsh on logs and planks.",
        sipahi: "Ottoman cavalry used for the wide flanking moves through fords east and west of the bridge.",
        cannon: "Mihai's roughly 12 field guns on the north bank, lost at noon and retaken in the counterattack.",
        szekler: "Transylvanian troops under Albert Kiraly, held as reserve northwest of the village.",
        cossack: "A few hundred Cossack mercenaries in Mihai's service, typical of the mixed armies of the Long Turkish War.",
        boyarCavalry: "Wallachian noble horse, central to Mihai's counterattacks.",
      },
      dateLine: "23 August 1595 (13 August Old Style), morning to nightfall, high summer",
      placeLine: "South of Călugăreni village, Giurgiu County, about 44.18 N, 26.00 E, about 53 m up",
      geography: "Low, flat Wallachian plain where the Câlniștea joins the Neajlov. The river, its marshy banks, and surrounding forest narrow the usable ground to the bridge and a few fords. The village sits north of the river; the road south runs toward Giurgiu and the Danube.",
      deployment: "Mihai faces south from the north bank, guns covering the bridge, village due north behind him, Király's Székelys northwest toward Singureni, and Captain Cocea's fresh cavalry in reserve to the north-east, aimed at the Ottoman camp at Hulubești. Sinan attacks northward from the south bank, janissaries at the bridge, Hasan Pasha's infantry and cavalry column west over the Singureni bridge, Mehmet Satırcı's cavalry east through the ford. The ground is flat marsh plain: the position's strength is marsh and frontage, not elevation.",
      compression: "The game compresses a full day of three phases, a reserve that historically barely engaged, and a night withdrawal into one battle, armies to roughly 600 Wallachians against 680 Ottomans at game scale. Marsh extent, ford positions, and army sizes are simplified; river, bridge, village, and north-facing defense are real. The win is a check plus a good-order withdrawal north-west toward Király and the mountains, not annihilation.",
    },
});
