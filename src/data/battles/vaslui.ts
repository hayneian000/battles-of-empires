// Battle: vaslui. Scenario + history in one file - edit this file only for vaslui content.
// Code-split phase 2 (CODE_SPLIT_SCOPE.md 3.4): moved verbatim from the
// pre-split data files; values unchanged (tests/data-snapshot.json).

import { defineBattle, N, S, line } from '../define.ts';

export default defineBattle({
  order: 4,
  chapter: 'romanian',
  factionIds: { a: 'moldavia', b: 'ottoman' },
  flipNS: true, // authored attacker-south; registry mirrors north-up
  scenario: // ---------------------------------------------------------------- 1475
  {
    id:'vaslui', title:'Vaslui', year:'1475', era:'Late Medieval',
    factionA:'Moldavia', factionB:'Ottoman Empire', commanderA:'Ștefan cel Mare', commanderB:'Hadım Suleiman Pasha',
    bannerA:'aurochs', bannerB:'crescent', colorA:0x7a2e2e, colorB:0x2e6b5d,
    terrain:2, terrainKind:'valley', weather:'fog', fogDensity:0.0048, sunAngle:1.4,
    objective:{ type:'rout',
      textA:'Break the larger Ottoman army: fog, marsh, guns, and the flank charge are your weapons. Rout them.',
      textB:'Push through the fog and marsh and destroy Stephen\u2019s army. Beware signals in the mist.' },
    signature:'Fog cutting visibility, marshy valley, decoy trumpets drawing the Ottomans, artillery and a cavalry flank charge.',
    aiNotes:'Ottomans advance toward decoy signals then the real line; Moldavians hold, shoot, then charge flanks.',
    features:[
      {kind:'woods',x:-150,z:30,w:90,d:130},{kind:'woods',x:152,z:26,w:88,d:126},
      {kind:'woods',x:-140,z:-110,w:90,d:70},{kind:'woods',x:144,z:-108,w:86,d:72},
      {kind:'stakes',x:0,z:-26,w:40,d:4,label:'Fortified bridgehead'},
      {kind:'bridge',x:0,z:-45,w:13,d:30,capacity:6,deckH:1.6,hp:420,label:'Podul Înalt over the Racova (conventional site)'},
      {kind:'fence',x:154,z:60,w:2,d:44,label:'Bârlad river (flows south)'},
      {kind:'building',x:96,z:112,w:20,d:14,label:'Village'},{kind:'building',x:122,z:122,w:16,d:12},
    ],
    zones:[{x:0,z:-16,r:80,kind:'marsh',points:[[88,2],[38,31],[-29,44],[-75,10],[-88,-34],[-39,-64],[28,-76],[76,-42]],wetness:.92,falloff:14},
         {x:-64,z:6,r:48,kind:'marsh',points:[[-27,37],[-60,48],[-96,45],[-108,10],[-101,-25],[-68,-37],[-32,-32],[-19,2]],wetness:.88,falloff:12},
         {x:68,z:2,r:50,kind:'marsh',points:[[91,47],[54,44],[21,26],[24,-12],[45,-43],[82,-41],[114,-22],[113,17]],wetness:.88,falloff:12},
         {x:0,z:-66,r:45,kind:'marsh',points:[[43,-49],[12,-36],[-25,-33],[-44,-57],[-43,-83],[-13,-97],[25,-99],[45,-76]],wetness:.9,falloff:12},
           {x:-150,z:30,r:52,kind:'woods'},{x:152,z:26,r:50,kind:'woods'}],
    // Lane D: Racova deep except the Podul Inalt bridge; Barlad deep east.
    // Road is causeway through the marsh to the bridgehead.
    river:[
    {x1:-220,z1:-52,x2:-150,z2:-44,width:11,width2:13,depth:1.35,depth2:1.55,current:0.4,name:'Racova'}, {x1:-150,z1:-44,x2:-80,z2:-50,width:13,width2:12,depth:1.55,depth2:1.45,current:0.4},
    {x1:-80,z1:-50,x2:-14,z2:-45,width:12,width2:12,depth:1.45,depth2:1.5,current:0.4}, {x1:-14,z1:-45,x2:14,z2:-45,width:12,width2:12,depth:1.5,depth2:1.5,current:0.4},
    {x1:14,z1:-45,x2:80,z2:-40,width:12,width2:13,depth:1.5,depth2:1.6,current:0.4}, {x1:80,z1:-40,x2:150,z2:-46,width:13,width2:12,depth:1.6,depth2:1.45,current:0.4},
    {x1:150,z1:-46,x2:220,z2:-38,width:12,width2:11,depth:1.45,depth2:1.35,current:0.4},    {x1:165,z1:-160,x2:158,z2:-80,width:11,width2:12,depth:1.4,depth2:1.55,current:0.4,name:'Barlad'}, {x1:158,z1:-80,x2:152,z2:0,width:12,width2:12,depth:1.55,depth2:1.5,current:0.4},
    {x1:152,z1:0,x2:150,z2:80,width:12,width2:11,depth:1.5,depth2:1.4,current:0.4}, {x1:150,z1:80,x2:150,z2:160,width:11,width2:12,depth:1.4,depth2:1.45,current:0.4},  ],
    road:[{x1:14,z1:160,x2:6,z2:40,cls:'road',width:8},{x1:6,z1:40,x2:0,z2:-45,cls:'causeway',width:8},
        {x1:0,z1:-45,x2:-4,z2:-90,cls:'causeway',width:8},{x1:-4,z1:-90,x2:-8,z2:-160,cls:'road',width:8}],
    // Balance Dec 22: Ottomans won at 429s. Spec ratio ~1.3 kept;
    // Moldavian men moved into hidden archers/boyars/centre, Ottoman
    // men into low-quality azap mass out of janissaries/sipahis.
    units:[
      ...line('moldavianInf','a',[-58,-20,20,58],70,N,'counterattack',{scale:0.85}), // general attack from all sides (spec seq 5)
      // Valley-centre screen (final (0,-8)/(0,-14)): gives ground slowly,
      // drawing the Ottoman mass into the marsh and onto the bridge.
      {def:'szekelyInf',side:'a',x:-24,z:8,facing:N,plan:'screen',scale:1.0,name:'Székely centre (slow retreat)'},
      {def:'moldavianInf',side:'a',x:24,z:14,facing:N,plan:'screen',scale:0.9,name:'Székely & professional centre'},
      // Archers hidden INSIDE the northern woods: fire from three
      // directions (centre handgunners + both wooded flanks) into the crossing.
      {def:'moldavianArcher',side:'a',x:-114,z:38,facing:N,plan:'screen',scale:1.15,hidden:true,name:'Hidden archers (west woods)'},
      {def:'moldavianArcher',side:'a',x:114,z:34,facing:N,plan:'screen',scale:1.15,hidden:true,name:'Hidden archers (east woods)'},
      {def:'handgunner',side:'a',x:0,z:50,facing:N,plan:'hold',scale:1.15},
      {def:'cannonCrewMed',side:'a',x:-26,z:76,facing:N,plan:'hold'},
      {def:'cannonCrewMed',side:'a',x:26,z:76,facing:N,plan:'hold'},
      {def:'boyarCavalry',side:'a',x:-138,z:26,facing:N,plan:'flank',hidden:true,scale:1.3}, // lane 3j: staggered clear of the hidden archers (was 10m centre-to-centre, inside footprint minD; east wing pinned between archer separation push and the Barlad)
      {def:'boyarCavalry',side:'a',x:138,z:22,facing:N,plan:'flank',hidden:true,scale:1.3},
      // Decoy musicians in the valley centre (final (0,12)), in the marsh.
      {def:'lightCavalryMed',side:'a',x:0,z:-12,facing:N,plan:'decoy',scale:0.6,name:'Decoy trumpeters',tag:'decoy'},
      // Second deception: buglers behind the Ottoman front (final (±70,118)).
      {def:'lightCavalryMed',side:'a',x:-70,z:-118,facing:S,plan:'flank',hidden:true,scale:0.4,name:'Hidden buglers'},
      {def:'lightCavalryMed',side:'a',x:70,z:-118,facing:S,plan:'flank',hidden:true,scale:0.4,name:'Hidden buglers'},
      {def:'voivode',side:'a',x:0,z:104,facing:N,plan:'counterattack',name:'Ștefan cel Mare & Guard',tag:'general'},
      ...line('azap','b',[-100,-50,0,50,100],-78,S,'advance',{scale:1.7,formation:'column'}), // spec ratio 1.3-1.4 restored (balance2 1.15 gave 1.05); bridge jam noted iter1 is engine steering, see GAPS
      {def:'ottomanArcher',side:'b',x:-56,z:-96,facing:S,plan:'advance'},
      {def:'ottomanArcher',side:'b',x:56,z:-96,facing:S,plan:'advance'},
      ...line('janissaryBow','b',[-28,28],-108,S,'advance',{scale:0.7}),
      {def:'sipahi',side:'b',x:-118,z:-88,facing:S,plan:'flank',scale:0.7},
      {def:'sipahi',side:'b',x:118,z:-88,facing:S,plan:'flank',scale:0.7},
      {def:'akinci',side:'b',x:-96,z:-60,facing:S,plan:'flank',scale:0.7},
      {def:'akinci',side:'b',x:96,z:-60,facing:S,plan:'flank',scale:0.7},
      {def:'bombardCrew',side:'b',x:0,z:-124,facing:S,plan:'hold'},
      {def:'sultanGuard',side:'b',x:0,z:-136,facing:S,plan:'reserve',name:'Suleiman Pasha & Guard',tag:'general'},
    ],
  },
  history: {
      id: "vaslui",
      title: "Vaslui (Podul Înalt)",
      year: "1475",
      era: "Ștefan cel Mare and Moldavia",
      protagonistSide: 'a',
      hook: "Fog, marsh, and one wooden bridge against an empire.",
      briefing: [
        "Ștefan cel Mare, Stephen the Great, ruled Moldavia, the principality east of the Carpathians. He had stopped paying tribute and was interfering in Wallachia. In late 1474 Mehmed II sent Hadim Suleiman Pasha, governor of Rumelia, north to crush him, with Wallachian troops under Basarab Laiota in support.",
        "Stefan emptied and burned the country in front of them, poisoned wells, and waited in winter. He chose his ground at Podul Înalt, the High Bridge, near Vaslui: a marshy valley in the Bârlad river country, ringed by forested hills, crossed by one narrow wooden bridge.",
        "On 10 January 1475, in fog, the Ottomans came on without properly scouting the ground. Moldavian cannon and archers fired into the packed column, hidden buglers sounded behind the Ottoman lines to fake an encirclement, and Stefan's men attacked from the hills and the front.",
        "Hold the bridge and the valley mouth, then counterattack into the fog. The terrain and the deception are your extra army. Do not give the Ottomans room to deploy. Basarab Laiota's Wallachians came with Suleiman and fled without fighting, so they are not on this field; the Ottomans arrive hungry and cold from a scorched-earth march. The map shows the conventional site south of Vaslui, labelled as such: the exact spot is disputed.",
      ],
      forces: "Stefan had perhaps 30,000-40,000 Moldavians plus about 5,000 Székelys, 1,800 Hungarians, and smaller Polish and other contingents, with about 20 cannon. Ottoman numbers are claimed from 60,000 to 120,000 in contemporary and chronicle sources, with some modern estimates far lower, around 30,000. The true ratio is disputed.",
      whatHappened: "The Ottoman army was crowded into marsh and fog, hit by artillery and arrows, panicked by the bugle deception and attacks from several sides, and routed. The bridge broke in the crush. Pursuit ran for days toward the Danube, and Venetian and Polish reports claimed 40,000 or more Ottoman dead and 4,000 captured, figures that are certainly inflated even if the defeat was severe.",
      whyItMatters: "Vaslui made Stefan famous across Europe. Pope Sixtus IV called him Athleta Christi, Champion of Christ, though no real military help followed. Mehmed invaded in person in 1476 and beat Stefan at Valea Albă, but supply failure and plague forced him out, and Moldavia survived.",
      aftermathWin: "The fog and the bridge do what they did on 10 January 1475. Stefan then fasted forty days, by Dlugosz's account, and refused personal credit. Europe praised him and sent no army, which is the bittersweet historical sequel.",
      aftermathLose: "The valley trap fails and Moldavia is open to Suleiman's army. Historically Vaslui was a crushing Moldavian victory, so an Ottoman win here probably means Suceava falls a year before Mehmed had to come himself.",
      uncertainty: "Army sizes and casualties are the big dispute: 120,000 Ottomans is Stefan's own claim in a letter asking Europe for help, and modern estimates go much lower. The exact battlefield spot in the Bârlad valley, south or north of Vaslui, and details like the buglers and feigned retreat, rest on chronicles of varying age.",
      commanders: { a: "Ștefan cel Mare (Stephen the Great)", b: "Hadim Suleiman Pasha" },
      unitNotes: {
        razesi: "Free Moldavian peasant soldiers, the backbone of Stefan's host alongside boyars and professionals.",
        boyarCavalry: "Moldavian noble and retainer horse, used for the counterattack once the column was pinned.",
        janissary: "Ottoman household infantry in the invasion force, caught in ground where formation was hard to keep.",
        cannon: "Stefan's roughly 20 guns, fired into a packed target in fog, by sound as much as by sight in the accounts.",
        szekler: "Transylvanian Székely allies, about 5,000 strong, part of the Hungarian support Stefan actually received.",
        akinci: "Ottoman and Tatar light horse, ill-suited to marsh, fog, and a broken bridge.",
      },
      dateLine: "10 January 1475, winter morning, fog over the valley",
      placeLine: "Podul Înalt near Vaslui, Vaslui County, about 46.61 N, 27.75 E; monument at Băcăoani about 9-12 km south of Vaslui",
      geography: "The Bârlad flows south past Vaslui; the Racova tributary joins it near the town and the marsh forms at the confluences. On the map the east-west water is the Racova crossing at Podul Înalt and the Bârlad runs north-south along the east edge. The field is a semi-oval valley ringed by forested hills, marsh on both banks of the bridge, and no town on the field: Vaslui is the objective beyond, to the north.",
      deployment: "Ottomans advance north up the valley toward Vaslui and Suceava, in column, into the marsh. Decoy trumpeters sound in the valley centre and a Székely and professional centre gives ground slowly in front of them, drawing the mass onto the bridge; archers hidden in both wooded flanks and handgunners in the centre fire into the crossing from three directions, cannon cover the bridge, hidden boyar cavalry waits inside the woods, and buglers lurk behind the Ottoman front. The musicians, buglers, and slow-retreat centre are chronicle tradition, labelled as such.",
      compression: "The game compresses a valley several kilometres wide and a pursuit of days into one foggy battlefield, armies to roughly 600 Moldavians against 770 Ottomans at game scale. Exact site, unit positions, and numbers are conjectural; orientation, with Ottomans coming from the south into a north-facing trap, follows the campaign.",
    },
});
