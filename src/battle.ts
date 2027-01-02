// battle.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import { resetAIState } from './ai';
import { SmokeBank } from './art/smoke';
import { mulberry32 } from './ballistics';
import { buildPhysics, resetBatterQueue } from './combat';
import { $, G, clamp } from './core';
import { registerTakeControlHandler } from './contracts/events';
import { UNITS } from './data/units/index';
import { HISTORY } from './data/index';
import { buildUnitCards, noteObserverEvent, noteTakenControl, renderObserverPanels, resetObserver, sampleObserver, toast, updateHUD, updateRotateHint, updateSelPanel } from './hud';
import { unitValue } from './data/points';
import { renderMen } from './render';
import { type ScenarioDef, type Side, type UnitSpawn } from './data/types';
import { applyCamera, buildFeature, buildSoldierMeshes, buildTerrain, buildTrees, hemi, renderer, resize, scene, sun } from './scene';
import { assignEarthworkGarrison, buildStairGeometry } from './siege';
import { alignEarthworkGuns, buildEarthworkSegments } from './earthworks';
import { attachUnitVisuals, createUnits } from './units';
import { prebuildBattlePathGrids, resetPathQueue } from './orders';
import { buildWallSegments, segmentAt } from './walls';
import { clearDeployment, dressUnitAtSpawn, enterDeployment, type DeploymentOpts } from './deployment';
import { resetSimClock } from './sim';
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
    // Painted clear weather (#28): warm haze, low warm sun (height
    // in scene.ts applyCamera), olive bounce. Fog keeps each
    // battle's authored density scaled to 60% - hazy distance
    // without washing both armies out at farthest zoom. Sun pulled
    // back from the sample's 4.1: that look had a full-screen grade
    // darkening it, which #28 bans, so 3.2 here. Haze colour sits
    // close to the sky dome's horizon cream (237,219,184) so the
    // hills meet the sky without a hard grey-green edge.
    scene.background = new THREE.Color(0xd6d0b6);
    scene.fog = new THREE.FogExp2(0xd6d0b6, G.scenario.fogDensity * .6);
    hemi.color.set(0xc6d6ea); hemi.groundColor.set(0x6a664c);
    hemi.intensity = 1.15;
    sun.color.set(0xffe7c0); sun.intensity = 3.2;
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

// === PURE SEED CORE BEGIN ===
// Per-battle seed. Explicit seed wins (balance/QA reruns); otherwise a
// stable hash of scenario id + side, so the same battle always starts
// from the same stream and different scenarios do not collide the way
// the old id.length formula did (vaslui/rovine both length 6).
export function battleSeed(scenarioId: string, side: string,
                           seed?: number): number {
  if (seed !== undefined && Number.isFinite(seed)) return seed >>> 0;
  let h = 2166136261;
  const s = `${scenarioId}:${side}`;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Deterministic next seed for observer rematch (new seed): LCG step,
 *  never equal to the input, so same-seed vs new-seed is exact. */
export function nextSeed(seed: number): number {
  return (Math.imul(seed >>> 0, 1664525) + 1013904223) >>> 0;
}
// === PURE SEED CORE END ===

// Seed of the battle currently on the field (observer rematch /
// restart / results). startBattle is the only writer.
let currentSeed = 0;
export function getBattleSeed(): number { return currentSeed; }

/** Take control of one side mid-battle while watching AI vs AI.
 *  AI stops issuing orders for that side (ai.ts aiControlled reads
 *  G.aiVsAi/playerSide); the other side stays AI. Units keep their
 *  current orders until countermanded. Returns false if not watching. */
export function takeControl(side: Side): boolean {
  if (!G.aiVsAi || G.phase !== 'battle' || G.winner) return false;
  G.playerSide = side;
  G.aiVsAi = false;
  G.difficulty = 'normal'; // even terms, as watched
  G.groups = {};
  for (const u of G.units) if (u.side === side) u.run = true; // player run default
  if (G.selected.some(u => u.side !== side)) { G.selected = []; G.selSig = ''; }
  noteTakenControl(side);
  noteObserverEvent('takecontrol', side,
    `You take control of ${side === 'a' ? G.scenario.factionA : G.scenario.factionB}.`);
  const boxBtn = document.getElementById('boxBtn');
  if (boxBtn) boxBtn.classList.remove('hidden');
  buildUnitCards();
  updateSelPanel(); updateHUD(true); renderObserverPanels();
  toast(`You command ${side === 'a' ? G.scenario.factionA : G.scenario.factionB} now. ` +
    'Current orders stand until you countermand them.', 'good');
  G.audio.unlock(); G.audio.drum();
  return true;
}
// hud's inspect panel reaches takeControl through the contracts port
// (ui -> contracts -> app), not a hud -> battle import.
registerTakeControlHandler(takeControl);

export interface StartBattleOpts extends DeploymentOpts {
  /** Player battles from the menu enter the deployment phase first.
   *  Observer and QA/debug starts omit it and begin at once. */
  deploy?: boolean;
}
export function startBattle(sc: ScenarioDef, side: Side, ai = false, seed?: number,
                            opts: StartBattleOpts = {}) {
  const seedValue = battleSeed(sc.id, side, seed);
  currentSeed = seedValue;
  resetObserver(seedValue, ai);
  G.scenario = sc; G.playerSide = side; G.aiVsAi = ai;
  G.rng = mulberry32(seedValue);
  resetAIState();
  // Full battle-state reset (determinism, docs/BALANCE.md: 3 of 5 exact
  // re-runs in one page differed). Every per-battle G field returns to
  // its core.ts initial value here; only user prefs (difficulty, quality,
  // showBoxes, showRangeRings, advisorOn, flagMode, menuSort, customOpts),
  // loaded resources (RAPIER, audio, flagTexCache) and menu state
  // (briefingScenario/Side) deliberately persist. Notable former leaks:
  // pendingOrders (queued orders firing in the next battle), sepAcc
  // (separation phase), advisor timers, orderLog, input/preview state.
  clearDeployment();
  G.phase = 'menu';
  G.battleTime = 0; G.winner = null; G.winReason = ''; G.paused = false; G.speedMul = 1;
  G.alarm = 0; G.objectivePhase = 0; G.captureTimer = 0; G.holdTimer = 0; G.holdSquarePhase = 'idle'; G.raidScore = 0;
  G.suppliesBurned = 0; G.sultanTentStruck = false; G.ambushSprung = false; G.routedEver = false;
  G.gatehouseCaptured = false; G.gatehouseTimer = 0; G.oilCd = 0; G.oilWarned = false;
  G.decoyActiveUntil = sc.id === 'vaslui' ? 95 : 0;
  G.particles = []; G.scheduledHits = []; G.gunQueue = []; G.physBodies = []; G.markers = [];
  resetBatterQueue(); // queued batter shots from the previous battle die here
  G.pendingOrders = []; G.orderLog = []; G.sepAcc = 0; G.simming = false;
  resetSimClock(); // no accumulator remainder / interp lag across battles
  resetPathQueue(); // queued path searches from the previous battle die here
  G.selected = []; G.groups = {}; G.selSig = ''; G.selExpanded = false;
  G.stats = { shotsFired: 0, cannonFired: 0, charges: 0 };
  G.units = []; G.features = []; G.wallSegments = []; G.wallStairs = []; G.earthSegments = [];
  G.initialMen = { a: 0, b: 0 }; G.nextUnitId = 1;
  G.trees = []; G.treeGrid = new Map();
  G.parts = {}; G.usedPartKeys = []; G.unitMeshes = new Map();
  G.particlePoints = null; G.smokeBank = null; G.rapierWorld = null;
  G.rangeRing = null; G.rangeRingInner = null;
  G.rangeLabel = null; G.rangeLabelText = '';
  G.extraRings = []; G.objectiveMarker = null;
  G.advisorAction = null; G.advisorCooldownUntil = 0; G.advisorDismissedUntil = 0;
  G.hudCache = {}; G.minimapTick = 0; G.panelBuilds = 0; G.panelStructSig = '';
  G.hudTimer = 0; G.frameCount = 0; G.fps = 0; G.fpsCount = 0; G.fpsTime = 0;
  if (G.previewGroup) { scene.remove(G.previewGroup); G.previewGroup = null; }
  G.previewState = null; G.previewCancelled = false;
  G.pointers.clear(); G.keys.clear();
  G.dragStart = null; G.rightDragStart = null;
  G.pinchDist = 0; G.pinchAngle = 0; G.pinchMid = { x: 0, y: 0 };
  G.boxMode = false;
  if (G.worldGroup) { scene.remove(G.worldGroup); }
  G.worldGroup = new THREE.Group(); scene.add(G.worldGroup);
  applyWeather();
  alignEarthworkGuns(sc.features, sc.units); // embrasure lanes before bake/art
  buildTerrain(G.worldGroup);
  prebuildBattlePathGrids(); // cost grids at load, not on first order (perf s5)
  G.smokeBank = new SmokeBank(2400, seedValue); G.worldGroup.add(G.smokeBank.points);
  G.features = sc.features.map(f => { const rt = buildFeature(f); G.worldGroup!.add(rt.group); return rt; });
  const wallModel = buildWallSegments(sc.features, sc.objective.z ?? -100);
  G.wallSegments = wallModel.segments; G.wallStairs = wallModel.stairs;
  // Mannable earthwork segments; embrasure alignment from artillery
  // spawns behind each work (same derivation as the art builder).
  G.earthSegments = buildEarthworkSegments(sc.features);
  buildStairGeometry(G.worldGroup);
  buildTrees(G.worldGroup);
  createUnits();
  for (const u of G.units) if (u.onWall) u.wallSeg = segmentAt(G.wallSegments, u.x, u.z, 30)?.id ?? null;
  assignEarthworkGarrison();
  const totalMen = G.units.reduce((s,u) => s+u.men.length, 0);
  buildSoldierMeshes(G.worldGroup, totalMen);
  attachUnitVisuals(G.worldGroup);
  // Gun/banner groups are created at the world origin; dress every
  // unit on its spawn now so deployment, the first battle frame and
  // the cinematic snapshot all show guns beside their crews (the
  // sim would only fix it on its first tick, and deployment has no
  // ticks). No RNG draws, so the reseed below is unaffected.
  for (const u of G.units) dressUnitAtSpawn(u);
  buildPhysics();
  // Reseed for the simulation itself: setup above draws from G.rng for
  // unit timers/phases AND for purely visual work (attachUnitVisuals
  // instance colours, ~5 draws per man). If visual draw counts ever
  // depend on what the previous battle left cached, the sim stream
  // shifts and same-seed reruns diverge. A fresh stream here makes the
  // battle a function of the seed alone.
  G.rng = mulberry32(seedValue ^ 0x9e3779b9);
  const deploying = !!opts.deploy && !ai;
  G.phase = deploying ? 'deployment' : 'battle';
  G.lastT = 0; // first frame dt caps at 0.1s; performance.now() here can be
  // AFTER the queued rAF frame timestamp when the build above was slow,
  // making frameDt (and battleTime/clock) negative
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
  if (ai) {
    // Watching: free camera starts centered between both armies,
    // pulled back to frame the whole field.
    G.cam.x = clamp((cx + foeCx0) / 2, -120, 120);
    G.cam.z = clamp((cz + foeCz0) / 2, -130, 130);
    G.cam.dist = clamp(Math.hypot(cx - foeCx0, cz - foeCz0) * 1.15, 170, 280);
    if (innerWidth < innerHeight) G.cam.dist = Math.min(300, G.cam.dist * 1.3);
    G.cam.pitch = .82;
  }
  if (sc.id === 'posada' && !ai) { G.cam.x = 0; G.cam.z = G.playerSide==='a' ? 40 : -40; G.cam.dist = 215; }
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
  $('boxBtn').classList.toggle('hidden', ai); // box select is an order tool
  if (ai || deploying) $('hint').classList.add('hidden');
  else if (!localStorage.getItem('boe-hint-dismissed')) {
    $('hint').classList.remove('hidden');
    window.setTimeout(() => $('hint').classList.add('hidden'), 30000);
  } else $('hint').classList.add('hidden');
  $('touchControls').classList.remove('hidden');
  $('pauseSheet').classList.add('hidden');
  $('pauseBtn').innerHTML = '&#10073;&#10073;'; $('pauseBtn').classList.remove('on');
  $('speedBtn').textContent = '1x'; // speedMul reset above
  $('toasts').innerHTML = '';
  buildUnitCards();
  updateSelPanel();
  sampleObserver(true);
  renderObserverPanels();
  const hist = HISTORY[sc.id];
  if (deploying) {
    // Deployment phase owns the toast/objective hook from here;
    // the history hook fires when the battle actually starts.
    enterDeployment(seedValue, {
      onExit: opts.onExit,
      onBattleStart: () => {
        if (hist && sc.id !== 'custom') setTimeout(() => toast(hist.hook), 2600);
        opts.onBattleStart?.();
      },
    });
  } else if (ai) {
    toast(`Watching AI vs AI: ${sc.factionA} vs ${sc.factionB} (seed ${seedValue}). ` +
      'Tap any unit to inspect it. Pause for graphs, journal, take control and rematch.', 'good');
  } else
  toast(`${sc.title}, ${sc.year}. You command ${side==='a'?sc.factionA:sc.factionB}.`, 'good');
  if (!ai && !deploying && sc.id==='vaslui' && side==='a') toast('Fog. Your decoy trumpeters are sounding in the valley. Let them come.', '');
  if (!ai && !deploying && sc.id==='posada' && side==='a') toast('Your men are hidden on the heights. Let the column come deep into the pass.', '');
  if (!ai && !deploying && sc.id==='targoviste' && side==='a') toast('Night. Move fast and quiet: the alarm meter is your clock.', '');
  if (!deploying && hist && sc.id!=='custom') setTimeout(() => toast(hist.hook), 2600);
  G.audio.unlock(); G.audio.drum(deploying ? 'order' : 'march');
  resize(); applyCamera(); renderMen(); updateHUD(true); updateRotateHint();
}
