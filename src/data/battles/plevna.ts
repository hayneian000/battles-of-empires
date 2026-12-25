// Battle: plevna. Scenario + history in one file - edit this file only for plevna content.
// Code-split phase 2 (CODE_SPLIT_SCOPE.md 3.4): moved verbatim from the
// pre-split data files; values unchanged (tests/data-snapshot.json).

import { defineBattle, N, S, line } from '../define.ts';

export default defineBattle({
  order: 6,
  chapter: 'romanian',
  factionIds: { a: 'romania1877', b: 'ottoman1877' },
  flipNS: true, // authored attacker-south; registry mirrors north-up
  scenario: // ---------------------------------------------------------------- 1877
  {
    id:'plevna', title:'Plevna: Grivița Redoubt', year:'1877', era:'Industrial',
    factionA:'Romania (with Russia)', factionB:'Ottoman Empire', commanderA:'Prince Carol I (overall)', commanderB:'Osman Pasha (at Pleven reserve)',
    bannerA:'eagle', bannerB:'crescent', colorA:0x2e3a5d, colorB:0x2e2e3a,
    terrain:0, terrainKind:'redoubt', weather:'clear', fogDensity:0.0015, sunAngle:0.9,
    objective:{ type:'captureHold', x:-40, z:-88, r:34, seconds:60,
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
    // Engineered works (lane K, Dec 23 2026; research + citations in
    // docs/changelog/plevna-works.md). Authored attacker-south, so the
    // Ottoman tiers run from z=-2 (rifle pits, nearest the assault) to
    // z=-118 (support trench); flipNS mirrors them north-up. Tiers per
    // redoubt: rifle-pit outposts, abatis/stakes belt, forward trench,
    // redoubt parapet, support trench - three-plus tiers of fire
    // (Britannica 1911: two trench lines in front "in some cases").
    // NO barbed wire: military wire entanglements postdate 1877
    // (Spanish-American/Boer wars); the obstacle belt is abatis and
    // angled stakes only. Segment gaps are the assault/sortie lanes:
    // stakes gaps and trench gaps are offset so a lane through one
    // belt is enfiladed from the next, but pathing has a real gap to
    // find instead of grinding every unit through crossing cost
    // (path-timing lever: assault waves stay coherent).
    // Covered communications: rot=PI/2 trench runs (w = length along
    // local x, rotated to run north-south) link forward trench,
    // redoubt flanks and support trench, so reserves move under cover
    // (contemporary accounts: redoubts "connected by deep trenches or
    // covered ways"). Traverses are short rot=PI/2 spurs across the
    // forward/support lines against enfilade. Gun pits are trench
    // segments at the redoubt bastion corners, manned by the guns.
    features:[
      {kind:'redoubt',x:-40,z:-88,w:84,d:40,label:'Grivița 1'},
      {kind:'redoubt',x:62,z:-40,w:72,d:36,label:'Grivița 2 (missed by reconnaissance)'},
      // Grivita 1 tiers, attacker side first.
      {kind:'trench',x:-104,z:-28,w:36,d:6,label:'Rifle pits (outpost line)'},
      {kind:'trench',x:-52,z:-28,w:36,d:6},{kind:'trench',x:0,z:-28,w:36,d:6},
      {kind:'stakes',x:-100,z:-40,w:48,d:6,label:'Abatis and stakes'},
      {kind:'stakes',x:-36,z:-40,w:56,d:6},{kind:'stakes',x:12,z:-40,w:16,d:6},
      {kind:'trench',x:-116,z:-54,w:25,d:7,label:'Forward trench'},
      {kind:'trench',x:-68,z:-54,w:42,d:7},{kind:'trench',x:-8,z:-54,w:49,d:7},
      {kind:'trench',x:-68,z:-54,w:16,d:5,rot:Math.PI/2,label:'Traverse'},
      {kind:'trench',x:-8,z:-54,w:16,d:5,rot:Math.PI/2,label:'Traverse'},
      {kind:'trench',x:-84,z:-86,w:64,d:6,rot:Math.PI/2,label:'Covered communication trench'},
      {kind:'trench',x:4,z:-86,w:64,d:6,rot:Math.PI/2,label:'Covered communication trench'},
      {kind:'trench',x:-70,z:-76,w:22,d:8,label:'Gun emplacement (west bastion)'},
      {kind:'trench',x:-10,z:-76,w:22,d:8,label:'Gun emplacement (east bastion)'},
      {kind:'trench',x:-97,z:-118,w:54,d:7,label:'Support trench'},
      {kind:'trench',x:-21,z:-118,w:70,d:7},
      {kind:'trench',x:-97,z:-118,w:16,d:5,rot:Math.PI/2,label:'Traverse'},
      {kind:'trench',x:-21,z:-118,w:16,d:5,rot:Math.PI/2,label:'Traverse'},
      // Grivita 2 tiers (forward-offset work: pits, stakes, parapet,
      // support; flank trenches tie it to Grivita 1 and the east).
      {kind:'trench',x:30,z:-2,w:32,d:6,label:'Rifle pits (outpost line)'},
      {kind:'trench',x:78,z:-2,w:32,d:6},
      {kind:'stakes',x:38,z:-12,w:40,d:6,label:'Abatis and stakes'},
      {kind:'stakes',x:88,z:-12,w:36,d:6},
      {kind:'trench',x:14,z:-34,w:36,d:6,label:'Flank trench to Grivița 1'},
      {kind:'trench',x:110,z:-34,w:28,d:6,label:'Flank trench'},
      {kind:'trench',x:36,z:-30,w:20,d:8,label:'Gun emplacement (west bastion)'},
      {kind:'trench',x:88,z:-30,w:20,d:8,label:'Gun emplacement (east bastion)'},
      {kind:'trench',x:30,z:-50,w:32,d:6,rot:Math.PI/2,label:'Covered communication trench'},
      {kind:'trench',x:98,z:-53,w:26,d:6,rot:Math.PI/2,label:'Covered communication trench'},
      {kind:'trench',x:48,z:-66,w:36,d:7,label:'Support trench'},
      {kind:'trench',x:94,z:-66,w:32,d:7},
      {kind:'trench',x:48,z:-66,w:16,d:5,rot:Math.PI/2,label:'Traverse'},
      // Romanian start line (assault trenches) + village + hedges.
      {kind:'trench',x:-60,z:66,w:96,d:7,label:'Romanian start trench'},{kind:'trench',x:64,z:66,w:92,d:7},
      {kind:'building',x:96,z:-132,w:26,d:17,label:'Grivița village'},{kind:'building',x:126,z:-142,w:20,d:14},
      {kind:'hedge',x:-146,z:-6,w:44,d:5,label:'Field hedge'},
      {kind:'hedge',x:84,z:-116,w:40,d:5,label:'Village garden hedge'},
      {kind:'fence',x:-170,z:-128,w:36,d:2,label:'Road to Pleven (9 km)'},
    ],
    zones:[{x:-120,z:0,r:45,kind:'rough'},{x:130,z:10,r:40,kind:'rough'},
           {x:-40,z:-88,r:40,kind:'rough'},{x:62,z:-40,r:34,kind:'rough'}],
    road:[{x1:170,z1:60,x2:110,z2:-128,cls:'road',width:8},{x1:110,z1:-128,x2:-170,z2:-128,cls:'road',width:8}], // Pleven road
    // Balance Dec 22: A kept 26% and lost in 154s. Forces moved to
    // spec game scale (~750 attackers vs ~580 defenders, now 781v552)
    // and consolidation hold cut 150s -> 100s.
    units:[
      // Split assault: 4th Division main effort on Grivita 1 (west),
      // 3rd Division group against Grivita 2 (east) - the attack that
      // historically failed. Vanatori forward as the skirmish layer.
      ...line('romanianInf1877','a',[-72,-24,8],84,N,'assault',{scale:1.42,name:'4th Division'}),
      ...line('romanianInf1877','a',[56,96],80,N,'assault',{scale:1.32,name:'3rd Division (vs Grivița 2)'}),
      {def:'romanianHunter1877',side:'a',x:-44,z:66,facing:N,plan:'assault',scale:1.2,name:'Vânători'},
      {def:'romanianHunter1877',side:'a',x:44,z:60,facing:N,plan:'assault',scale:1.2,name:'Vânători'},
      {def:'russianInf1877',side:'a',x:-112,z:92,facing:N,plan:'advance',scale:1.15,name:'Russian support battalions'},
      {def:'russianInf1877',side:'a',x:-88,z:104,facing:N,plan:'advance',scale:1.15,name:'Russian support battalions'},
      {def:'artillery1877Ro',side:'a',x:-34,z:112,facing:N,plan:'hold',scale:1.45},
      {def:'artillery1877Ro',side:'a',x:34,z:112,facing:N,plan:'hold',scale:1.45},
      // No cavalry in the assault line: distant screen only.
      {def:'cavalry1877',side:'a',x:150,z:110,facing:N,plan:'reserve',scale:0.8,name:'Călărași screen (distant)'},
      {def:'commander1877Ro',side:'a',x:0,z:126,facing:N,plan:'reserve',name:'Romanian Command',tag:'general'},
      // Garrisons ON the firing step, not the redoubt centre (Ian,
      // Dec 23: defenders at the parapet). Authored z is 3-4m behind
      // the front parapet line (Grivita 1 front face z=-68, garrison
      // z=-75; Grivita 2 front z=-22, garrison z=-29), so the front
      // rank stands at the crest and the work's cover applies.
      // Every tier is manned: rifle-pit pickets, forward-trench
      // segments, redoubt parapets, support trench. No.2 enfilades
      // No.1's interior.
      {def:'ottomanInf1877',side:'b',x:-52,z:-31,facing:S,plan:'defend',scale:0.3,name:'Rifle-pit pickets'},
      {def:'ottomanInf1877',side:'b',x:-68,z:-57,facing:S,plan:'defend',scale:0.36,name:'Forward trench garrison'},
      {def:'ottomanInf1877',side:'b',x:-8,z:-57,facing:S,plan:'defend',scale:0.36,name:'Forward trench garrison'},
      {def:'ottomanInf1877',side:'b',x:14,z:-37,facing:S,plan:'defend',scale:0.36,name:'Flank trench garrison'},
      ...line('ottomanInf1877','b',[-64,-40,-16],-75,S,'defend',{scale:0.62,name:'Grivița 1 garrison'}),
      ...line('ottomanInf1877','b',[48,76],-29,S,'defend',{scale:0.62,name:'Grivița 2 garrison'}),
      {def:'ottomanInf1877',side:'b',x:-40,z:-121,facing:S,plan:'defend',scale:0.5,name:'Support trench garrison'},
      // Guns in the bastion gun pits, at the parapet corners.
      {def:'artillery1877Ot',side:'b',x:-70,z:-78,facing:S,plan:'hold',name:'Grivița 1 guns (west bastion)'},
      {def:'artillery1877Ot',side:'b',x:88,z:-32,facing:S,plan:'hold',name:'Grivița 2 guns (east bastion)'},
      // Reserves + local commander from the Pleven direction (final
      // south-west), behind the support trench: the counterattack
      // echelon that historically came three times and failed to
      // retake Grivita 1. Osman commanded from the general reserve
      // east of Pleven, not inside the redoubt.
      {def:'ottomanReserve1877',side:'b',x:-110,z:-128,facing:S,plan:'counterattack',scale:0.85,name:'Reserve from Pleven'},
      {def:'ottomanReserve1877',side:'b',x:-84,z:-138,facing:S,plan:'counterattack',scale:0.85,name:'Reserve from Pleven'},
      {def:'ottomanCavalry1877',side:'b',x:-140,z:-110,facing:S,plan:'counterattack',scale:0.85,name:'Mounted reserve from Pleven'},
      {def:'commander1877Ot',side:'b',x:-96,z:-120,facing:S,plan:'reserve',name:'Redoubt sector commander',tag:'general'},
    ],
  },
  history: {
      id: "plevna",
      title: "Plevna: The Grivița Redoubt",
      year: "1877",
      era: "War of Independence",
      protagonistSide: 'a',
      hook: "Romanian infantry storm an earthwork that will not fall.",
      briefing: [
        "Romania proclaimed independence from the Ottoman Empire in May 1877 and joined Russia's war against the Ottomans. After two Russian assaults failed at Plevna, modern Pleven in Bulgaria, Prince Carol I crossed the Danube and took command of the joint Russian-Romanian Western Army before the town. General Alexandru Cernat commanded the Romanian army under him.",
        "Osman Nuri Pasha had turned Plevna into a fortress of earthwork redoubts, trenches, and gun pits on the hills around the town. On the northern side, near the village of Grivița, stood not one redoubt but two, Grivița 1 and Grivița 2, able to fire into each other. Allied reconnaissance missed the second one.",
        "On 11 September 1877, 30 August Old Style, after days of bombardment, the Great Assault went in around the whole perimeter. Skobelev's Russians took two southern redoubts and lost them again. In the north, Colonel Alexandru Anghelescu's Romanian 4th Division attacked Grivița 1, while Colonel Gheorghe Anghelescu's 3rd Division attacked what turned out to be Grivița 2.",
        "Take Grivița 1 and hold it against counterattack, with Grivița 2 firing into the captured work. That one earthwork, kept when every other gain that day was lost, is the objective; taking both is a stretch, not the requirement. This is the 11 September assault, not the five-month siege: Plevna itself will not fall until 10 December, by starvation and a failed breakout, not by storm. The map compass is rotated for play: in reality the Romanians attacked westward from the east, Grivița village lay south-east of the redoubts, and Osman commanded from the general reserve east of Pleven, not inside the redoubt.",
      ],
      forces: "The Western Army assaulted with roughly 95,000 men around Plevna against about 30,000 Ottomans in the fortress, but at Grivița the fight was division against redoubt. Romanian troops in theatre numbered about 43,000. Ottoman defenders had Krupp breech-loading artillery, Peabody-Martini rifles, and some Winchester repeaters; Romanian line infantry mainly carried the American Peabody rifle, many dorobanți still the older Dreyse needle gun, and Russian allies largely Krnka and Berdan rifles.",
      whatHappened: "The 3rd Division's attack on Grivița 2 failed with heavy loss. Major George Șonțu fell leading his dorobanți of the 10th Regiment, and Captain Nicolae Valter Mărăcineanu reached the parapet with men of the 8th Line and planted the battalion flag before he was killed. Against Grivița 1, the 4th Division attacked four times from mid-afternoon; the fourth assault, around 6 p.m., with Russian battalions in support and Carol urging the troops on, took the redoubt. Ottoman counterattacks could not retake it. It was the only allied gain of the day still held at the end, and the Romanians kept it for the rest of the siege. Osman, starved out, was wounded in a breakout attempt and surrendered on 10 December 1877.",
      whyItMatters: "Grivița was the Romanian army's baptism of fire and its proof that independence was won by Romanian soldiers, not merely granted. The Congress of Berlin recognized Romanian independence in 1878. Streets, ships, and neighborhoods still carry the name Grivița.",
      aftermathWin: "Romania holds Grivița 1, as Anghelescu's division did after the fourth assault. The honest frame is that the Great Assault as a whole failed, Skobelev's redoubts were retaken, and Plevna held until December. One earthwork kept was the day's real prize.",
      aftermathLose: "The redoubt stays Ottoman and 11 September becomes an unrelieved allied disaster. Historically the Romanians took and held Grivița 1 at heavy cost, including Șonțu and Mărăcineanu at Grivița 2, and that foothold anchored the siege that starved Osman out.",
      uncertainty: "English-language summaries often credit the 4th Division to General George Manu, who had commanded it earlier in the campaign; Romanian sources and the division's own record put Colonel, later General, Alexandru Anghelescu in command at Grivița 1, with Gheorghe Anghelescu's 3rd Division at Grivița 2, so unit naming here avoids settling it silently. Grivița 1 versus 2 relative position, the Kanlı Tabiya and Bash Tabiya name mapping, and where Șonțu and Mărăcineanu fell differ between Romanian, Ottoman-memoir, and older English narratives: any two-redoubt layout, including this one, is a reconstruction. Casualty figures for the day vary by source, and heroic details around the flag on the parapet come from Romanian commemorative tradition.",
      commanders: { a: "Prince Carol I, with Col. Alexandru Anghelescu at Grivița 1", b: "Osman Nuri Pasha" },
      unitNotes: {
        dorobanti: "Romanian territorial infantry, countrymen called up for the war, in the thick of both Grivița attacks.",
        lineInfantry: "Romanian regulars, mainly Peabody-armed, including the 8th Line Regiment at Grivița 2.",
        vanatori: "Romanian chasseurs, light infantry; the 2nd Vânători battalion distinguished itself at Grivița 1.",
        ottomanInfantry: "Osman's regulars in earthworks with Peabody-Martini rifles and Winchester repeaters for close defense.",
        artillery: "Krupp steel breech-loaders on both sides; days of bombardment still could not flatten earthworks.",
        russianInfantry: "Allied battalions supported the later assaults on Grivița 1 while Skobelev attacked in the south.",
      },
      dateLine: "11 September 1877 (30 August Old Style), bombardment then assault from early afternoon, redoubt taken about 6 p.m.",
      placeLine: "Grivița redoubts north of Pleven, Bulgaria, village of Grivitsa about 9 km east of Pleven, 43.42 N, 24.62 E for Pleven, about 208 m up at Grivitsa",
      geography: "Plevna sits in a valley among hills and ridges, with Grivița village, 9 km east of Pleven, and its two redoubts on the bare downs north and east of the town. Britannica 1911 called those hills perfectly bare: no flank woods, no covered approaches, only hollows that break up an assault. The redoubts were thick-walled earthworks, trenches about 4 ft deep, parapets some 14 ft thick, in places two trench lines in front giving three tiers of fire, sited for mutual crossfire on rising ground. The works here are tiered that way: rifle-pit outposts, an abatis and angled-stakes belt (no barbed wire in 1877; military wire entanglements belong to the wars of 1898-1905), a forward trench with traverses against enfilade, the redoubt parapets with bastion gun pits, a support trench behind, and covered communication trenches linking the tiers so reserves could move up under cover. Open, muddy slopes in front gave attackers no cover, and the assault climbs.",
      deployment: "Romanians attack from the east and north-east in reality, southward on this rotated map: 4th Division main effort on Grivița 1, 3rd Division group against Grivița 2 and the north-eastern outworks, vânători forward as the skirmish layer, Russian support battalions behind the 4th Division, artillery in the start trenches, cavalry only as a distant screen. Both redoubts are garrisoned on their firing steps, with pickets in the rifle pits, men in the forward and support trenches, and guns in the bastion pits; Grivița 2 is positioned to fire into No. 1. Reserves and the local sector commander come from the Pleven direction, behind the support trench, as the counterattack echelon. Skobelev's simultaneous attack on the southern Green Hills is off-map context.",
      compression: "The game compresses a perimeter-wide assault by about 95,000 men and a five-month siege into the Grivița sector on one afternoon, roughly 820 attackers against 510 defenders at game scale, the defenders' earthworks making up the difference. The second redoubt, the repeated assaults, breech-loading rifles on both sides, and the rifle-versus-earthwork problem are real; exact trench lines, redoubt separation, and battalion positions are simplified, and the compass is rotated for play as the briefing states.",
    },
});
