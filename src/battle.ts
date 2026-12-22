// battle.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import { SmokeBank } from './art/smoke';
import { mulberry32 } from './ballistics';
import { buildPhysics } from './combat';
import { $, G, clamp } from './core';
import { UNITS } from './data';
import { HISTORY } from './history';
import { buildUnitCards, toast, updateHUD, updateRotateHint, updateSelPanel } from './hud';
import { unitValue } from './medieval';
import { renderMen } from './render';
import { type ScenarioDef, type Side, type UnitSpawn } from './scenarios';
import { applyCamera, buildFeature, buildSoldierMeshes, buildTerrain, buildTrees, hemi, renderer, resize, scene, sun } from './scene';
import { buildStairGeometry } from './siege';
import { attachUnitVisuals, createUnits } from './units';
import { buildWallSegments, segmentAt } from './walls';
import * as THREE from 'three';

// ============================================================ battle setup
export function applyWeather() {
  const w = G.scenario.weather;
  if (w === 'night') {
    scene.background = new THREE.Color(0x0d1420);
    scene.fog = new THREE.FogExp2(0x111a28, G.scenario.fogDensity);
    hemi.color.set(0x5d7296); hemi.groundColor.set(0x2a2418); hemi.intensity = .95;
    sun.color.set(0x9db8dd); sun.intensity = .95;
  } else if (w === 'fog') {
    scene.background = new THREE.Color(0xb9c2bd);
    scene.fog = new THREE.FogExp2(0xb9c2bd, G.scenario.fogDensity);
    hemi.color.set(0xd8e2e2); hemi.groundColor.set(0x6b705c); hemi.intensity = 1.0;
    sun.color.set(0xf2e8d2); sun.intensity = 1.15;
  } else if (w === 'dawn') {
    scene.background = new THREE.Color(0xd8b490);
    scene.fog = new THREE.FogExp2(0xd8b490, G.scenario.fogDensity);
    hemi.intensity = .9; sun.color.set(0xffc98a); sun.intensity = 2.0;
  } else if (w === 'overcast') {
    scene.background = new THREE.Color(0xaebac0);
    scene.fog = new THREE.FogExp2(0xaebac0, G.scenario.fogDensity);
    hemi.intensity = 1.05; sun.color.set(0xe8e2d2); sun.intensity = 1.5;
  } else {
    scene.background = new THREE.Color(0x9db8c8);
    scene.fog = new THREE.FogExp2(0xa8bfc9, G.scenario.fogDensity);
    hemi.color.set(0xcfe4f2); hemi.groundColor.set(0x5d6b46); hemi.intensity = .95;
    sun.color.set(0xfff0d0); sun.intensity = 2.4;
  }
  sun.castShadow = G.quality === 'high';
  renderer.shadowMap.enabled = G.quality === 'high';
}

export function ensureRapier(): Promise<void> {
  if (!G.rapierPromise) G.rapierPromise = (async () => {
    const mod = await import('@dimforge/rapier3d-compat');
    G.RAPIER = (mod as any).default ?? mod;
    await G.RAPIER.init();
    G.rapierReady = true;
  })();
  return G.rapierPromise;
}

export function customFromPoints(base: ScenarioDef, army: Record<string, number>, color: 'red'|'blue'): ScenarioDef {
  const suf = color === 'red' ? 'Red' : 'Blue';
  const eSuf = color === 'red' ? 'Blue' : 'Red';
  const deploy = (defs: string[], side: Side, sfx: string): UnitSpawn[] => {
    const f = side === 'a' ? Math.PI : 0, z0 = side === 'a' ? 92 : -92, dz = side === 'a' ? 1 : -1;
    const out: UnitSpawn[] = [];
    let inf = 0, cav = 0, gun = 0, light = 0;
    for (const k of defs) {
      const d = UNITS[k];
      if (d.artillery) out.push({ def:k, side, x:(gun++-1)*38, z:z0+16*dz, facing:f, plan:'hold' });
      else if (d.mounted) out.push({ def:k, side, x:(cav++%2?118:-118), z:z0+6*dz+Math.floor(cav/2)*18*dz, facing:f, plan:'flank' });
      else if (k.startsWith('light') || k.startsWith('rifle'))
        out.push({ def:k, side, x:(light++%2?52:-52), z:z0-22*dz, facing:f, plan:'screen', formation:'loose' });
      else out.push({ def:k, side, x:-78+(inf++%5)*39, z:z0+Math.floor(inf/5)*20*dz, facing:f, plan: side==='a'?'hold':'advance' });
    }
    out.push({ def:'general'+sfx, side, x:0, z:z0+36*dz, facing:f, plan:'reserve', name:'General & Staff', tag:'general' });
    return out;
  };
  const mine: string[] = [];
  for (const [k,n] of Object.entries(army)) for (let i=0;i<n;i++) mine.push(k);
  // enemy: matching points from its own roster, simple greedy
  const budget = mine.reduce((sum,k)=>sum+unitValue(UNITS[k]),0);
  const eTypes = ['lineInf'+eSuf,'grenadier'+eSuf,'lightInf'+eSuf,'heavyCav'+eSuf,'dragoon'+eSuf,'artillery'+eSuf];
  const enemy: string[] = []; let spent = 0, ei = 0;
  while (spent < budget && enemy.length < 15) {
    const k = eTypes[ei++ % eTypes.length];
    if (UNITS[k].artillery && enemy.filter(x=>UNITS[x].artillery).length >= 3) continue;
    enemy.push(k); spent += unitValue(UNITS[k]);
  }
  return { ...base, title:'Custom Battle: Points Army', units:[...deploy(mine,'a',suf), ...deploy(enemy,'b',eSuf)] };
}

export function startBattle(sc: ScenarioDef, side: Side, ai = false) {
  G.scenario = sc; G.playerSide = side; G.aiVsAi = ai;
  G.rng = mulberry32(1000 + sc.id.length*777 + (side==='b'?31:0));
  G.battleTime = 0; G.winner = null; G.winReason = ''; G.paused = false; G.speedMul = 1;
  G.alarm = 0; G.objectivePhase = 0; G.captureTimer = 0; G.holdTimer = 0; G.raidScore = 0;
  G.suppliesBurned = 0; G.sultanTentStruck = false; G.ambushSprung = false; G.routedEver = false;
  G.gatehouseCaptured = false; G.gatehouseTimer = 0; G.oilCd = 0; G.oilWarned = false;
  G.decoyActiveUntil = sc.id === 'vaslui' ? 95 : 0;
  G.particles = []; G.scheduledHits = []; G.gunQueue = []; G.physBodies = []; G.markers = [];
  G.selected = []; G.groups = {};
  G.stats = { shotsFired: 0, cannonFired: 0, charges: 0 };
  if (G.worldGroup) { scene.remove(G.worldGroup); }
  G.worldGroup = new THREE.Group(); scene.add(G.worldGroup);
  applyWeather();
  buildTerrain(G.worldGroup);
  G.smokeBank = new SmokeBank(2400); G.worldGroup.add(G.smokeBank.points);
  G.features = sc.features.map(f => { const rt = buildFeature(f); G.worldGroup!.add(rt.group); return rt; });
  const wallModel = buildWallSegments(sc.features, sc.objective.z ?? -100);
  G.wallSegments = wallModel.segments; G.wallStairs = wallModel.stairs;
  buildStairGeometry(G.worldGroup);
  buildTrees(G.worldGroup);
  createUnits();
  for (const u of G.units) if (u.onWall) u.wallSeg = segmentAt(G.wallSegments, u.x, u.z, 30)?.id ?? null;
  const totalMen = G.units.reduce((s,u) => s+u.men.length, 0);
  buildSoldierMeshes(G.worldGroup, totalMen);
  attachUnitVisuals(G.worldGroup);
  buildPhysics();
  G.phase = 'battle';
  // camera start behind player army looking at enemy
  const mine = G.units.filter(u => u.side === G.playerSide);
  const cx = mine.reduce((s,u)=>s+u.x,0)/Math.max(1,mine.length);
  const cz = mine.reduce((s,u)=>s+u.z,0)/Math.max(1,mine.length);
  const foeCx0 = G.units.filter(u=>u.side!==G.playerSide).reduce((s,u)=>s+u.x,0)/Math.max(1,G.units.filter(u=>u.side!==G.playerSide).length);
  const foeCz0 = G.units.filter(u=>u.side!==G.playerSide).reduce((s,u)=>s+u.z,0)/Math.max(1,G.units.filter(u=>u.side!==G.playerSide).length);
  G.cam.x = clamp(cx*.62+foeCx0*.38, -120, 120); G.cam.z = clamp(cz*.62+foeCz0*.38, -130, 130);
  const foeUnits = G.units.filter(u => u.side !== G.playerSide);
  const foeCz = foeUnits.reduce((s,u)=>s+u.z,0)/Math.max(1,foeUnits.length);
  G.cam.yaw = foeCz > cz ? Math.PI : 0; // camera behind player army, looking at enemy
  G.cam.dist = clamp(Math.hypot(cx-foeCx0, cz-foeCz0)*0.95, 145, 225); G.cam.pitch = .74;
  if (innerWidth < innerHeight) G.cam.dist = Math.min(300, G.cam.dist*1.55); // portrait: pull back so own army is in frame
  if (sc.id === 'posada') { G.cam.x = 0; G.cam.z = G.playerSide==='a' ? 40 : -40; G.cam.dist = 215; }
  if (sc.id === 'targoviste') { G.cam.dist = 165; }
  // UI
  $('menu').classList.add('hidden');
  $('setup').classList.add('hidden');
  $('briefing').classList.add('hidden');
  $('results').classList.add('hidden');
  $('topbar').classList.remove('hidden');
  $('minimapWrap').classList.remove('hidden');
  $('unitCards').classList.remove('hidden');
  $('objectiveBar').classList.remove('hidden');
  if (!localStorage.getItem('boe-hint-dismissed')) {
    $('hint').classList.remove('hidden');
    window.setTimeout(() => $('hint').classList.add('hidden'), 30000);
  } else $('hint').classList.add('hidden');
  $('touchControls').classList.remove('hidden');
  $('toasts').innerHTML = '';
  buildUnitCards();
  updateSelPanel();
  const hist = HISTORY[sc.id];
  toast(`${sc.title}, ${sc.year}. You command ${side==='a'?sc.factionA:sc.factionB}.`, 'good');
  if (sc.id==='vaslui' && side==='a') toast('Fog. Your decoy trumpeters are sounding in the valley. Let them come.', '');
  if (sc.id==='posada' && side==='a') toast('Your men are hidden on the heights. Let the column come deep into the pass.', '');
  if (sc.id==='targoviste' && side==='a') toast('Night. Move fast and quiet: the alarm meter is your clock.', '');
  if (hist && sc.id!=='custom') setTimeout(() => toast(hist.hook), 2600);
  G.audio.unlock(); G.audio.drum();
  resize(); applyCamera(); renderMen(); updateHUD(true); updateRotateHint();
}
