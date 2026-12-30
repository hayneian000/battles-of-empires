// Generic scenarios: siege test + 1700s custom battle builder. Not registry battles (no history/intro), so they live outside battles/.
// Code-split phase 2 (CODE_SPLIT_SCOPE.md 3.4): moved verbatim from the
// pre-split data files; values unchanged (tests/data-snapshot.json).

import { line, N, S } from './define.ts';
import type { AIPlan, ScenarioDef, Side, UnitSpawn } from './types.ts';

// ---------------------------------------------------------------- siege test (generic)
export const SIEGE: ScenarioDef = {
  id:'siege', title:'Siege Test', year:'Generic', era:'Siege',
  factionA:'Attackers', factionB:'Defenders', commanderA:'Besieger', commanderB:'Castellan',
  bannerA:'eagle', bannerB:'cross', colorA:0xa52a22, colorB:0x3d5a80,
  terrain:0, terrainKind:'fortress', weather:'clear', fogDensity:0.0016, sunAngle:0.7,
  objective:{ type:'capture', x:0, z:-118, r:36, seconds:900,
    textA:'Take the citadel (marked): force the gate, ladder the walls, or breach them with artillery, then hold the courtyard.',
    textB:'Hold the walls and citadel. Man the parapet, shift the reserve to the threatened sector, sally if their guns are exposed.' },
  signature:'Wall-top garrison with parapet cover, ladders (1 man per ~1.4s, climbers defenseless), gate forcing, artillery breach.',
  aiNotes:'Attackers ladder two sectors and push the gate; defenders man walls and counterattack breaches.',
  features:[
    {kind:'wall',x:-62,z:-70,w:110,d:5,label:'Curtain wall'},{kind:'wall',x:62,z:-70,w:110,d:5,label:'Curtain wall'},
    {kind:'wall',x:-114,z:-98,w:5,d:62},{kind:'wall',x:114,z:-98,w:5,d:62},
    {kind:'wall',x:0,z:-128,w:232,d:5},
    {kind:'gate',x:0,z:-70,w:16,d:6,label:'Gatehouse'},
    {kind:'tower',x:-114,z:-70,w:12,d:12},{kind:'tower',x:114,z:-70,w:12,d:12},
    {kind:'tower',x:-52,z:-70,w:10,d:10},{kind:'tower',x:52,z:-70,w:10,d:10},
    {kind:'building',x:-38,z:-112,w:28,d:17,label:'Citadel keep'},{kind:'building',x:40,z:-114,w:24,d:15,label:'Hall'},
    {kind:'building',x:0,z:-104,w:20,d:12,label:'Chapel'},
    {kind:'stakes',x:-62,z:-52,w:90,d:5,label:'Stakes'},{kind:'stakes',x:62,z:-52,w:90,d:5,label:'Stakes'},
    {kind:'woods',x:-170,z:40,w:70,d:100},{kind:'woods',x:172,z:30,w:66,d:96},
    {kind:'fence',x:-50,z:34,w:64,d:2},{kind:'fence',x:58,z:22,w:52,d:2},
  ],
  zones:[{x:-170,z:40,r:46,kind:'woods'},{x:172,z:30,r:44,kind:'woods'}],
  road:[{x1:0,z1:160,x2:0,z2:-70,cls:'road',width:8}],
  units:[
    ...line('ladderTeam','a',[-58,58],52,N,'ladder'),
    ...line('ladderTeam','a',[-18,18],66,N,'assault'),
    {def:'romanArcher',side:'a',x:-38,z:84,facing:N,plan:'screen'},
    {def:'romanArcher',side:'a',x:38,z:84,facing:N,plan:'screen'},
    {def:'ballistaCrew',side:'a',x:-24,z:102,facing:N,plan:'hold'},
    {def:'ballistaCrew',side:'a',x:24,z:102,facing:N,plan:'hold'},
    {def:'romanCavalry',side:'a',x:-104,z:72,facing:N,plan:'flank'},
    {def:'romanCavalry',side:'a',x:104,z:72,facing:N,plan:'flank'},
    {def:'besiegerGeneral',side:'a',x:0,z:118,facing:N,plan:'reserve',name:'Besieger & Guard',tag:'general'},
    {def:'wallArcher',side:'b',x:-62,z:-70,facing:S,plan:'wall',onWall:true,name:'Wall Archers (west)'},
    {def:'wallArcher',side:'b',x:62,z:-70,facing:S,plan:'wall',onWall:true,name:'Wall Archers (east)'},
    {def:'wallArcher',side:'b',x:0,z:-76,facing:S,plan:'hold',name:'Gate Archers'},
    ...line('gateGuard','b',[-34,34],-88,S,'defend'),
    {def:'gateGuard',side:'b',x:0,z:-96,facing:S,plan:'counterattack',name:'Courtyard Reserve'},
    {def:'sallyCavalry',side:'b',x:72,z:-104,facing:S,plan:'reserve',name:'Sally Cavalry'},
    {def:'castellan',side:'b',x:0,z:-112,facing:S,plan:'reserve',name:'Castellan & Guard',tag:'general'},
  ],
};

export function customBattleScenario(sizeScale: number, terrain: number, playerBlue: boolean, enemyScale: number): ScenarioDef {
  const red = !playerBlue;
  const p = red ? 'Red' : 'Blue', e = red ? 'Blue' : 'Red';
  const mk = (side: Side, suf: string, scale: number): UnitSpawn[] => {
    const f = side === 'a' ? N : S, z0 = side === 'a' ? 92 : -92, dz = side === 'a' ? 1 : -1;
    const plan: AIPlan = side === 'a' ? 'hold' : 'advance';
    const list: UnitSpawn[] = [
      ...[-78,-26,26,78].map(x => ({ def:'lineInf'+suf, side, x, z:z0, facing:f, plan, scale })),
      { def:'grenadier'+suf, side, x:0, z:z0+20*dz, facing:f, plan:'reserve', scale },
      { def:'lightInf'+suf, side, x:-52, z:z0-22*dz, facing:f, plan:'screen', formation:'loose', scale },
      { def:'lightInf'+suf, side, x:52, z:z0-22*dz, facing:f, plan:'screen', formation:'loose', scale },
      { def:'heavyCav'+suf, side, x:-118, z:z0+6*dz, facing:f, plan:'flank', scale },
      { def:'dragoon'+suf, side, x:118, z:z0+6*dz, facing:f, plan:'flank', scale },
      ...(suf==='Red'
        ? [{ def:'rifleLightRed', side, x:0, z:z0-30*dz, facing:f, plan:'screen' as AIPlan, formation:'loose' as const, scale },
           { def:'artilleryRed', side, x:-34, z:z0+16*dz, facing:f, plan:'hold' as AIPlan, scale },
           { def:'artilleryRed', side, x:34, z:z0+16*dz, facing:f, plan:'hold' as AIPlan, scale }]
        : [{ def:'horseArtilleryBlue', side, x:-34, z:z0+10*dz, facing:f, plan:'hold' as AIPlan, scale },
           { def:'artilleryBlue', side, x:34, z:z0+16*dz, facing:f, plan:'hold' as AIPlan, scale }]),
      { def:'general'+suf, side, x:0, z:z0+34*dz, facing:f, plan:'reserve', name:'General & Staff', tag:'general', scale },
    ];
    return list;
  };
  return {
    id:'custom', title:'Custom Battle: Line of Battle, 1700s', year:'c. 1750', era:'1700s',
    factionA: red?'Redcoats':'Bluecoats', factionB: red?'Bluecoats':'Redcoats',
    commanderA:'You', commanderB:'Enemy general', bannerA:'cross', bannerB:'sun',
    colorA: red?0xa52a22:0x2e4a8a, colorB: red?0x2e4a8a:0xa52a22,
    terrain, terrainKind:'fields', weather:'clear', fogDensity:0.0016, sunAngle:0.8,
    objective:{ type:'rout', textA:'Break the enemy army: rout or destroy most of it.', textB:'Break the enemy army.' },
    signature:'Line volleys, square vs cavalry, round shot and canister, morale and routing.',
    aiNotes:'Classic 1700s AI: guns open, line advances to volley range, cavalry seeks flanks.',
    features:[
      {kind:'woods',x:-158,z:-10,w:80,d:110},{kind:'woods',x:160,z:6,w:78,d:104,woods:{species:'orchard'}}, // farm orchard by the buildings (Lane C)
      {kind:'building',x:88,z:-34,w:24,d:16,label:'Farm'},{kind:'building',x:112,z:-20,w:17,d:12},
      {kind:'fence',x:-44,z:6,w:70,d:2},{kind:'fence',x:38,z:-8,w:60,d:2},
      // Field hedges on the flanks (spec s3.4): light infantry cover,
      // cavalry must gap or disorder crossing.
      {kind:'hedge',x:-90,z:-26,w:44,d:5,label:'Field hedge'},
      {kind:'hedge',x:90,z:24,w:44,d:5,label:'Field hedge'},
      {kind:'wall',x:-96,z:34,w:52,d:3,label:'Stone wall'},
    ],
    zones:[{x:-158,z:-10,r:48,kind:'woods'},{x:160,z:6,r:46,kind:'woods',woods:{species:'orchard'}}],
    // Lane D: deep river variant, ford where the road crosses.
    river: terrain===2 ? [
      {x1:-220,z1:4,x2:-140,z2:0,width:10,width2:12,depth:1.3,depth2:1.5,current:0.35}, {x1:-140,z1:0,x2:-60,z2:3,width:12,width2:11,depth:1.5,depth2:1.4,current:0.35},
      {x1:-60,z1:3,x2:-34,z2:2,width:11,width2:11,depth:1.4,depth2:1.35,current:0.35}, {x1:-34,z1:2,x2:-24,z2:1,width:11,width2:11,depth:1.35,depth2:0.5,current:0.35},
      {x1:-24,z1:1,x2:-6,z2:0,width:11,width2:11,depth:0.5,depth2:0.45,ford:true,current:0.35}, {x1:-6,z1:0,x2:4,z2:0,width:11,width2:11,depth:0.45,depth2:1.4,current:0.35},
      {x1:4,z1:0,x2:60,z2:-4,width:11,width2:12,depth:1.4,depth2:1.55,current:0.35}, {x1:60,z1:-4,x2:140,z2:-2,width:12,width2:11,depth:1.55,depth2:1.45,current:0.35},
      {x1:140,z1:-2,x2:220,z2:-8,width:11,width2:10,depth:1.45,depth2:1.35,current:0.35},    ] : undefined,
    road:[{x1:-120,z1:150,x2:90,z2:-150,cls:'road',width:8}],
    units:[...mk('a',p,sizeScale), ...mk('b',e,sizeScale*enemyScale)],
  };
}

/** Resolve a scenario id for the debug/QA entry points (BOE-143).
 *  'test' is the menu Field Battle: the standard 1700s custom scenario,
 *  same as 'custom' (startObserver already mapped it so; startScenario
 *  and startDeployment silently fell back to the first menu battle).
 *  Unknown ids throw instead of starting the wrong battle: a typo in a
 *  QA script must fail loudly, not produce plausible wrong results. */
export function resolveScenarioId(id: string, scenarios: ScenarioDef[]): ScenarioDef {
  if (id === 'siege') return SIEGE;
  if (id === 'custom' || id === 'test') return customBattleScenario(1, 0, false, 1);
  const sc = scenarios.find(s => s.id === id);
  if (!sc) throw new Error(
    `unknown scenario id "${id}" (known: ${[...scenarios.map(s => s.id), 'siege', 'custom', 'test'].join(', ')})`);
  return sc;
}
