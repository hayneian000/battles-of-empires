// Battle: rovine. Scenario + history in one file - edit this file only for rovine content.
// Code-split phase 2 (CODE_SPLIT_SCOPE.md 3.4): moved verbatim from the
// pre-split data files; values unchanged (tests/data-snapshot.json).

import { defineBattle, N, S, line } from '../define.ts';

export default defineBattle({
  order: 2,
  chapter: 'romanian',
  factionIds: { a: 'wallachia', b: 'ottoman' },
  flipNS: true, // authored attacker-south; registry mirrors north-up
  scenario: // ---------------------------------------------------------------- 1395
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
      {kind:'building',x:150,z:130,w:22,d:15,label:'Scorched village'},{kind:'building',x:98,z:140,w:18,d:13}, // Lane G: was x:122, on the Lane D river ribbon
      {kind:'stakes',x:0,z:-134,w:70,d:4,label:'Sultan\u2019s camp stakes'},
      {kind:'tent',x:-30,z:-140,w:16,d:12,label:'Sultan\u2019s camp'},
      {kind:'supply',x:30,z:-140,w:16,d:11,tag:'supply'},
    ],
    zones:[{x:60,z:-20,r:48,kind:'marsh',points:[[108,-20],[90,10],[60,30],[29,11],[12,-20],[29,-51],[60,-70],[92,-52]],wetness:.92,falloff:12},
         {x:40,z:18,r:44,kind:'marsh',points:[[84,18],[67,45],[40,64],[11,47],[-4,18],[12,-10],[40,-28],[69,-11]],wetness:.88,falloff:11},
         {x:-30,z:0,r:50,kind:'marsh',points:[[20,0],[1,31],[-30,52],[-63,33],[-80,0],[-62,-32],[-30,-52],[3,-33]],wetness:.9,falloff:12},
           {x:-70,z:30,r:38,kind:'rough'},{x:10,z:-34,r:34,kind:'rough'},
           {x:-120,z:0,r:46,kind:'woods'},{x:110,z:70,r:44,kind:'woods'}],
    // Lane D: deep river anchoring the east flank; marsh is the obstacle centre.
    river:[
    {x1:150,z1:-160,x2:138,z2:-100,width:10,width2:12,depth:1.3,depth2:1.5,current:0.4}, {x1:138,z1:-100,x2:128,z2:-40,width:12,width2:11,depth:1.5,depth2:1.4,current:0.4},
    {x1:128,z1:-40,x2:136,z2:20,width:11,width2:12,depth:1.4,depth2:1.6,current:0.4}, {x1:136,z1:20,x2:142,z2:80,width:12,width2:11,depth:1.6,depth2:1.45,current:0.4},
    {x1:142,z1:80,x2:130,z2:120,width:11,width2:10,depth:1.45,depth2:1.35,current:0.4}, {x1:130,z1:120,x2:120,z2:160,width:10,width2:11,depth:1.35,depth2:1.3,current:0.4},  ],
    road:[{x1:-10,z1:-160,x2:-24,z2:160,cls:'road',width:7}],
    units:[
      ...line('wallachianInf','a',[-66,-22,22,66],66,N,'defend',{scale:1.18}),
      {def:'wallachianArcher',side:'a',x:-44,z:52,facing:N,plan:'hold'},
      {def:'wallachianArcher',side:'a',x:44,z:52,facing:N,plan:'hold'},
      {def:'peasantMilitia',side:'a',x:0,z:84,facing:N,plan:'reserve'},
      {def:'boyarCavalry',side:'a',x:-104,z:76,facing:N,plan:'counterattack'},
      {def:'boyarCavalry',side:'a',x:104,z:76,facing:N,plan:'counterattack'},
      {def:'lightCavalryMed',side:'a',x:0,z:96,facing:N,plan:'reserve'},
      {def:'voivode',side:'a',x:0,z:108,facing:N,plan:'reserve',name:'Mircea cel Bătrân & Guard',tag:'general'},
      ...line('azap','b',[-72,-24,24,72],-64,S,'advance',{scale:0.75}),
      {def:'ottomanArcher',side:'b',x:-48,z:-82,facing:S,plan:'advance'},
      {def:'ottomanArcher',side:'b',x:48,z:-82,facing:S,plan:'advance'},
      ...line('janissaryBow','b',[-26,26],-96,S,'advance',{scale:0.85,name:'Household archers'}),
      {def:'knight',side:'b',x:96,z:-104,facing:S,plan:'flank',scale:0.9,name:'Serbian vassals (Marko & Dragaš)'},
      {def:'sipahi',side:'b',x:-112,z:-78,facing:S,plan:'flank',scale:0.85},
      {def:'sipahi',side:'b',x:112,z:-78,facing:S,plan:'flank',scale:0.85},
      {def:'akinci',side:'b',x:-140,z:-52,facing:S,plan:'skirmish',scale:0.85},
      {def:'akinci',side:'b',x:140,z:-52,facing:S,plan:'skirmish',scale:0.85},
      {def:'sultanGuard',side:'b',x:0,z:-116,facing:S,plan:'reserve',name:'Bayezid I & Guard',tag:'general'},
    ],
  },
  history: {
      id: "rovine",
      title: "Rovine",
      year: "1394/1395",
      era: "Wallachia meets the Ottomans",
      protagonistSide: 'a',
      hook: "Mircea the Elder faces Bayezid the Thunderbolt in the mud.",
      briefing: [
        "By the 1390s the Ottomans held Bulgaria and stood on the Danube. Mircea cel Bătrân, Mircea the Elder, ruled Wallachia from Curtea de Argeș, fortified the river line, and raided Ottoman bases. Sultan Bayezid I, called Yildirim, the Thunderbolt, came north in person to punish him.",
        "Mircea could not meet the sultan's army, stiffened by Serbian vassal contingents under Prince Marko and Constantine Dragaš, in open battle. He scorched the country, emptied villages, poisoned wells, and harassed the invaders through forest and marsh.",
        "The clash remembered as Rovine was fought in broken, wet ground, ravines or marsh, where Ottoman cavalry could not deploy cleanly. Both sides took heavy losses. Marko and Dragaš were killed fighting as the sultan's vassals.",
        "Use the mud and woods to bleed a larger army and keep Wallachia unconquered. A clean annihilation is not on offer, and historians still argue about who, if anyone, won. Site unknown - Argeș route or Jiu/Craiova; this marsh is an abstraction.",
      ],
      forces: "No reliable figure survives for either army. Later tradition gives roughly 10,000 Wallachians against 40,000 Ottomans, but treat that ratio as legend-grade, not a muster roll.",
      whatHappened: "Something hard and bloody happened in 1394 or 1395, and then the politics muddy the verdict. Romanian tradition calls Rovine Mircea's victory. But Mircea soon lost his capital to the pro-Ottoman pretender Vlad I, took refuge in Transylvania, and allied with Sigismund of Hungary at Brașov on 7 March 1395. Bayezid remained strong enough to kill the Bulgarian tsar Shishman and, in 1396, crush the crusaders at Nicopolis.",
      whyItMatters: "Rovine was the first great Wallachian-Ottoman clash and the start of a century of frontier war. Mircea kept Wallachia from becoming an Ottoman province, even if he could not keep his throne uninterrupted. Eminescu's poem later made Rovine a national symbol.",
      aftermathWin: "Mircea holds the marsh and hurts the sultan, which is as much as Romanian tradition claims for him. A mutual-mauling draw, both armies intact-ish and the Ottomans withdrawing to their camp, is also a historically honest result here, not a failure. The honest footnote is that the historical outcome is debated and Vlad I still took the capital, so do not expect a tidy triumph parade.",
      aftermathLose: "Bayezid breaks through, which may be closer to one reading of 1395 than the schoolbook version. Historically the result is disputed, both armies were mauled, and Mircea survived to fight on with Hungarian help.",
      uncertainty: "Date, place, and outcome are all debated. Serbian annals point to 10 October 1394; the conventional 17 May 1395 date rests on Constantine Dragaš's death, and some historians split the fighting into two campaigns. Rovine was probably not a place name at all, but a Serbian word for a ditch, cliff, or marshy ground.",
      commanders: { a: "Mircea cel Bătrân (the Elder)", b: "Bayezid I, Ottoman sultan" },
      unitNotes: {
        archer: "Wallachian archers in woods and marsh edges, the arm that made broken ground lethal.",
        lightCavalry: "Wallachian horse for harassment, ambush, and cutting off foragers.",
        janissary: "Household archers: the sultan's household infantry, still a young institution in 1394/95, not yet the later janissary corps in full form - hence the label.",
        sipahi: "Ottoman timariot cavalry, dangerous on firm ground and blunted by mud and forest.",
        akinci: "Ottoman light raiders who screened the army and plundered the countryside Mircea had emptied.",
        vassalKnight: "Serbian vassal troops under Marko and Constantine Dragaš, both killed in the campaign.",
      },
      dateLine: "10 October 1394 or 17 May 1395, date disputed, fighting possibly over days",
      placeLine: "Site unknown; candidates on the Argeș route from Turnu Măgurele to Curtea de Argeș, or near Craiova in the Jiu valley, about 44.3 N, 23.8 E if Craiova",
      geography: "Rovine likely describes the ground, not a town: ravines, trenches, or marsh. Candidates are wet, wooded lowland along the Argeș river route to the capital or the Jiu floodplain near Craiova. Both are flat, muddy, forested country south of the Carpathian foothills.",
      deployment: "Ottomans advance north from the Danube along the river valley (the river is the valley axis, not a line to cross), Serbian vassals on the firmer east bank, household archers behind the azaps, the sultan's camp stakes behind Bayezid as a fallback. Mircea refuses open battle and fights from firm ground at the marsh and forest edge, archers forward, where Ottoman numbers cannot spread out. No Wallachian stakes line or defended village is attested, so none is mapped; the burned village is scorched-earth dressing.",
      compression: "Almost everything on this map is an informed abstraction: site, date, numbers, and outcome are disputed. The game shows one marsh-and-forest battlefield and labels the uncertainty instead of pretending to a surveyed location.",
    },
});
