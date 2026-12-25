// Battle: targoviste. Scenario + history in one file - edit this file only for targoviste content.
// Code-split phase 2 (CODE_SPLIT_SCOPE.md 3.4): moved verbatim from the
// pre-split data files; values unchanged (tests/data-snapshot.json).

import { defineBattle, N, S } from '../define.ts';

export default defineBattle({
  order: 3,
  chapter: 'romanian',
  factionIds: { a: 'wallachia', b: 'ottoman' },
  scenario: // ---------------------------------------------------------------- 1462
  {
    id:'targoviste', title:'Night Attack at Târgoviște', year:'1462', era:'Late Medieval',
    factionA:'Wallachia', factionB:'Ottoman Empire', commanderA:'Vlad Țepeș', commanderB:'Mehmed II',
    bannerA:'eagle', bannerB:'crescent', colorA:0x3a3a4a, colorB:0x8a1f2e,
    terrain:0, terrainKind:'camp', weather:'night', fogDensity:0.0042, sunAngle:4.0,
    objective:{ type:'raid', x:24, z:-55, r:22, exitX:0, exitZ:-152, exitR:120, // Vlad out north; ai.ts raid exit and objectives.ts check both read this (was: AI ordered south z=+168, objective checked north z<-152)
      textA:'Raid the camp: find and strike the sultan\u2019s tent (one of the grand tents), burn supplies, then get Vlad out north, back toward the hills, before the alarm overwhelms you.',
      textB:'Protect the sultan, raise the alarm, and destroy or drive off the raiders before dawn. Historically the vizirs\u2019 tents were hit and Mehmed lived; killing him is alternate history.' },
    signature:'Night, torches and campfires, stealth and an alarm meter, decoy grand tents, a raid not a set-piece battle.',
    aiNotes:'Pickets awake north of the guard line shoot and fall back; camp sleeps/low-alert until alarm rises in staged waves (guard 25, infantry 50, reserve cavalry 75, full hunt 100); raiders must fight through pickets, guard-line infantry and the tent guard, and tents burn only under an unengaged raider. Gales second force is hesitant/decoy from the south unless the player orders it in.',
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
      {kind:'stakes',x:-32,z:-78,w:86,d:3,label:'Camp guard line'},{kind:'stakes',x:63,z:-78,w:66,d:3}, // Dec 25: gap narrowed 43m -> 19m (x 11..30), a funnel in front of the grand tents, infantry on both flanks
      {kind:'woods',x:-170,z:-60,w:76,d:100},{kind:'woods',x:150,z:-110,w:70,d:80},
      {kind:'woods',x:-168,z:95,w:80,d:90},
      {kind:'building',x:-150,z:-125,w:30,d:20,label:'Târgoviște edge'},{kind:'building',x:-112,z:-132,w:24,d:16},
    ],
    zones:[{x:-170,z:-60,r:46,kind:'woods'},{x:150,z:-110,r:42,kind:'woods'},{x:-168,z:95,r:46,kind:'woods'}],
    // Lane D: Ialomita deep down the east edge (camp on its west bank).
    river:[
    {x1:185,z1:160,x2:176,z2:90,width:11,width2:13,depth:1.4,depth2:1.6,current:0.45,name:'Ialomita'}, {x1:176,z1:90,x2:168,z2:20,width:13,width2:12,depth:1.6,depth2:1.5,current:0.45},
    {x1:168,z1:20,x2:174,z2:-50,width:12,width2:12,depth:1.5,depth2:1.45,current:0.45}, {x1:174,z1:-50,x2:178,z2:-120,width:12,width2:11,depth:1.45,depth2:1.35,current:0.45},  ],
    road:[{x1:150,z1:160,x2:60,z2:60,cls:'road',width:8},{x1:60,z1:60,x2:-60,z2:-60,cls:'road',width:8},
        {x1:-60,z1:-60,x2:-140,z2:-120,cls:'track',width:6}],
    // Balance Dec 22: raid destroyed in 126s at 232v508. Raiders scaled
    // up, camp core trimmed; camp stays far larger (266v458).
    // AI-objective lane: camp mass restored toward historical (ratio
    // ~1.6, was 1.06) now the raid AI exits north per the objective
    // instead of milling south through the camp to a dawn adjudication.
    units:[
      {def:'boyarCavalry',side:'a',x:-95,z:-122,facing:S,plan:'raid',scale:1.55,name:'Vlad\u2019s Horse'},
      {def:'boyarCavalry',side:'a',x:-25,z:-128,facing:S,plan:'raid',scale:1.55},
      {def:'lightCavalryMed',side:'a',x:-130,z:-95,facing:S,plan:'raid',scale:1.5},
      {def:'lightCavalryMed',side:'a',x:15,z:-140,facing:S,plan:'raid',scale:1.5},
      // Gales' second force from the other side, which failed to press.
      // Light cavalry, not foot: the raid force was essentially horsemen and
      // a formed foot element in the attack itself is unattested (spec gap).
      {def:'lightCavalryMed',side:'a',x:0,z:138,facing:N,plan:'raid',scale:1.5,tag:'exitSouth',name:'Galeș\u2019 Horse (hesitant)'},
      {def:'lightCavalryMed',side:'a',x:-52,z:140,facing:N,plan:'raid',scale:1.5,tag:'exitSouth',name:'Galeș support (hesitant)'},
      {def:'voivode',side:'a',x:-60,z:-138,facing:S,plan:'raid',scale:1.3,name:'Vlad Țepeș & Guard',tag:'general'},
      {def:'janissaryBow',side:'b',x:24,z:-42,facing:N,plan:'defend',scale:0.87,name:'Sultan\u2019s Janissaries'},
      {def:'janissaryBow',side:'b',x:-58,z:-24,facing:N,plan:'hold',scale:0.87},
      {def:'ottomanInf',side:'b',x:-16,z:-70,facing:N,plan:'hold',scale:1.14,name:'Camp guard (west)'}, // Dec 25: guard-line blocker west of the stakes gap (was asleep in the south camp)
      {def:'ottomanInf',side:'b',x:52,z:-70,facing:N,plan:'hold',scale:1.14,name:'Camp guard (east)'}, // Dec 25: guard-line blocker east of the gap
      {def:'azap',side:'b',x:-24,z:42,facing:S,plan:'hold',scale:1.14},
      {def:'azap',side:'b',x:44,z:48,facing:S,plan:'hold',scale:1.14},
      {def:'sipahi',side:'b',x:-78,z:-40,facing:N,plan:'reserve',scale:1.05}, // Dec 25: within intercept distance of tent/north exit once awake
      {def:'sipahi',side:'b',x:108,z:-34,facing:N,plan:'reserve',scale:1.05},
      {def:'akinci',side:'b',x:14,z:-94,facing:N,plan:'screen',scale:1.28,name:'Camp pickets'}, // Dec 25: pickets north of the guard line covering the gap (was z=74, south behind the camp, irrelevant to a north raid)
      {def:'sultanGuard',side:'b',x:24,z:-68,facing:N,plan:'defend',name:'Mehmed II & Guard',tag:'general'},
    ],
  },
  history: {
      id: "targoviste",
      title: "The Night Attack at Târgoviște",
      year: "1462",
      era: "Vlad Țepeș against Mehmed II",
      protagonistSide: 'a',
      hook: "Ride into the sultan's camp at night and find his tent.",
      briefing: [
        "Vlad III Țepeș, Vlad the Impaler, had stopped paying tribute to the Ottomans, killed Mehmed II's envoys, and in winter 1461-62 raided deep into Ottoman Bulgaria. His own letter to Matthias Corvinus claimed 23,844 killed. Mehmed, the conqueror of Constantinople, answered in spring 1462 with a major invasion.",
        "Vlad could not fight that army in the open. He burned crops, poisoned wells, emptied villages, diverted streams into marshes, and ambushed stragglers. The Ottomans still reached the country south of Târgoviște, his capital, and camped for the night.",
        "So Vlad tried the one move that could end the campaign in an hour: a night cavalry raid straight through the camp to kill the sultan in his tent. Torches, trumpets, and confusion were the plan. Finding the right tent in the dark was the problem.",
        "Reach Mehmed before the camp wakes and the janissaries form up. Historically Vlad hit the vizirs' tents instead. Killing the sultan here is alternate history, and the game should say so.",
      ],
      forces: "Contemporary claims put Mehmed at 90,000 to 300,000; a modern estimate is nearer 34,000-39,000, still much larger than Vlad's roughly 22,000-30,000 in total. The night raiding force itself is given as 7,000-10,000 horsemen, or up to 24,000 in other accounts.",
      whatHappened: "On the night of 16/17 June 1462, by most accounts, Vlad's horsemen tore through the camp for hours, killing men, horses, and camels, but struck the tents of the vizirs Mahmud and Isaak, not Mehmed's. Janissaries and camp guards rallied and drove the raiders out. Mehmed then occupied an evacuated Târgoviște, found the famous forest of impaled victims outside it, burned Brăila on the way out, and withdrew to Adrianople by 11 July, leaving Vlad's brother Radu to take the throne with boyar support.",
      whyItMatters: "The raid did not save Vlad's throne, but it showed how far a small principality would go against an empire, and it fed the Dracula legend for five centuries. The impalements were real policy and real terror; the vampire is fiction layered on later.",
      aftermathWin: "The raid strikes home and Vlad gets out, doing more than the historical night attack managed. In 1462 the raiders hit the vizirs' tents, never found Mehmed, and were driven off; a raid that finds the sultan's tent is a genuine alternate-history branch, which is exactly why it must be labeled.",
      aftermathLose: "The camp wakes, the janissaries hold, and the raiders are driven into the dark, as happened in 1462. Even so, Mehmed soon withdrew and used Radu, not annexation, to settle Wallachia. A failed raid was not the same as a conquered country.",
      uncertainty: "Numbers are legendary and inflated on both sides, casualty claims range from insignificant to 15,000 Ottoman dead, the date is given as the night of 16/17 or 17/18 June, and the exact camp site and layout are unknown. Galeș failing to press, Vlad scouting the camp disguised as a Turk, and the impaled forest turning Mehmed back by horror alone are chronicle colour, plausible but not certain; hunger, scorched earth, heat, and logistics did the practical work.",
      commanders: { a: "Vlad III Țepeș of Wallachia", b: "Mehmed II, Ottoman sultan" },
      unitNotes: {
        lightCavalry: "Vlad's horsemen, the raiding arm that had to move fast, strike tents, and get out before dawn.",
        janissary: "Mehmed's household infantry. Their discipline in the dark is a large part of why the raid failed.",
        akinci: "Ottoman light raiders, scattered through the camp and its horse lines.",
        handgunner: "Wallachian and Ottoman handgunners appear in this war; Vlad had used them in ambushes earlier in 1462.",
        sipahi: "Ottoman cavalry whose horses and camels were prime targets in the night confusion.",
      },
      dateLine: "Night of 16/17 June 1462 by most accounts (17/18 in others), from about three hours after sunset to near 4 a.m.",
      placeLine: "Ottoman camp south of Târgoviște, Dâmbovița County, about 44.92 N, 25.46 E, 283 m up; exact camp site unknown",
      geography: "Târgoviște sits on the right (west) bank of the Ialomița river in a high foothill plain at the edge of the Southern Carpathians, about 80 km northwest of Bucharest, hills to the north. The Ottoman army approached from the Danube, past Bucharest and Snagov, and camped south of the capital on open ground. There was no pre-built palisade or deep trench that night - Mehmed dug the trench after the attack - only a broken camp-guard line. The camp layout is conjectural.",
      deployment: "Ottomans are asleep or at low alert in a large tented camp south of the capital, sultan and vizirs near the center in grand tents that look alike in the dark, janissaries and horse lines around them, with orders in some accounts to stay in tents at night. Vlad's cavalry strikes southward from the capital and mountain side and must retire north to the hills. A second force under the boyar Galeș was meant to strike from the other side and, by the accounts, failed to press; it is light cavalry here, since a formed foot element in the raid is unattested.",
      compression: "The game compresses a huge, unknown camp into a readable tent city with a findable center, and a whole scorched-earth campaign into one night. Tent positions, guard strength, and numbers are conjectural; the objective and the miss are historical.",
    },
});
