// debug.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import { ensureRapier, getBattleSeed, nextSeed, startBattle, takeControl } from './battle';
import { coverDetailFor, fireGun, fireVolley, nearestEnemy, setFormation } from './combat';
import { $, G, type Soldier } from './core';
import { ALL_SCENARIOS } from './data/index';
import { ARTILLERY, WEAPONS } from './data/weapons/index';
import { FLAG_INFO, drawFlag, type FlagKey } from './flags';
import { observerInfo, sampleObserver, selectUnits, updateHUD } from './hud';
import { handleTap, issueOrderAt } from './input';
import { openBriefing } from './menu';
import { sideStrength } from './morale';
import { soldierRadius } from './movement';
import { objectiveText } from './objectives';
import { orderMove } from './orders';
import { renderMen, updateBoxOverlay } from './render';
import { SIEGE, customBattleScenario } from './data/custom';
import { applyCamera, camera, renderer, scene } from './scene';
import { wallOccupant } from './siege';
import { perfMs, stepSim } from './sim';
import { groundH, terrainField } from './terrain';
import { aliveMen } from './units';
import * as THREE from 'three';

// ============================================================ debug / QA API
export function getState() {
  const mine = sideStrength(G.playerSide), foe = sideStrength(G.playerSide==='a'?'b':'a');
  let nan = false;
  for (const u of G.units) if (!isFinite(u.x) || !isFinite(u.z) || !isFinite(u.morale)) nan = true;
  const focusUnit = G.units.find(u => u.engaged) || G.units.find(u => u.side!==G.playerSide && u.state!=='destroyed');
  return {
    phase: G.phase, scenario: G.scenario.id, winner: G.winner, winnerSide: G.winner, objective: objectiveText(),
    aiVsAi: G.aiVsAi, playerSide: G.playerSide, seed: getBattleSeed(),
    objectiveDone: !!G.winner, battleTime: Math.round(G.battleTime),
    playerMen: mine.total, enemyMen: foe.total,
    playerFighting: mine.fighting, enemyFighting: foe.fighting,
    playerUnits: G.units.filter(u=>u.side===G.playerSide && u.state!=='destroyed').length,
    enemyUnits: G.units.filter(u=>u.side!==G.playerSide && u.state!=='destroyed').length,
    routing: G.units.filter(u=>u.state==='routing').length, routedEver: G.routedEver,
    fps: G.fps, nan, alarm: Math.round(G.alarm),
    casualties: (G.initialMen.a-sideStrength('a').total) + (G.initialMen.b-sideStrength('b').total),
    focus: focusUnit ? { x: focusUnit.x, z: focusUnit.z } : { x: 0, z: 0 },
    units: G.units.map(u => ({ id:u.id, name:u.name, side:u.side, men:aliveMen(u), morale:Math.round(u.morale),
      state:u.state, x:Math.round(u.x), z:Math.round(u.z), hidden:u.hidden&&!u.revealed, onWall:u.onWall, climbed:u.climbed,
      // additive for observer QA (scripts/qa-observer-games.mjs): stuck/circling
      // detection needs engagement + current order/destination per unit.
      engaged:u.engaged, order:u.order, hasDest:u.hasDest,
      destX:Math.round(u.destX), destZ:Math.round(u.destZ), shattered:u.shattered })),
  };
}

(window as any).__game = {
  version: '1.0.0',
  listScenarios: () => [...ALL_SCENARIOS.map(s => s.id), 'siege', 'custom'],
  openBriefing: (id: string) => openBriefing(id),
  // Optional seed (observer/balance QA): forwarded to startBattle's
  // explicit-seed parameter; omitted = stable scenario+side hash as before.
  startScenario: async (id: string, side: string, seed?: number) => {
    await ensureRapier();
    const sc = id==='siege' ? SIEGE : id==='custom' ? customBattleScenario(1,0,false,1) : ALL_SCENARIOS.find(s => s.id===id) || ALL_SCENARIOS[0];
    if (side === 'ai') startBattle(sc, 'a', true, seed);
    else startBattle(sc, side === 'b' ? 'b' : 'a', false, seed);
    return getState();
  },
  startBattle: async (opts: any = {}) => {
    await ensureRapier();
    G.difficulty = opts.difficulty || 'normal';
    const scale = opts.size==='small' ? .68 : opts.size==='large' ? 1.5 : 1;
    const enemyScale = G.difficulty==='easy' ? .85 : G.difficulty==='hard' ? 1.15 : 1;
    startBattle(customBattleScenario(scale, opts.terrain||0, false, enemyScale), 'a', !!opts.aiVsAi, opts.seed);
    return getState();
  },
  getState,
  simulate: (seconds: number) => {
    G.simming = true;
    const steps = Math.floor(seconds / (1/20));
    // sampleObserver per step: observer graphs/journal keep true sim
    // timestamps under fast-forward (no-op outside observer sessions)
    for (let i = 0; i < steps && !G.winner; i++) { stepSim(1/20); sampleObserver(); }
    G.simming = false;
    renderMen(); updateHUD(true);
    return getState();
  },
  // Observer QA (scripts/qa-observer-games.mjs): same fixed-step sim as
  // simulate(), but returns a getState() sample every `every` sim-seconds
  // and renders/HUD-updates only once at the end - per-chunk rendering is
  // the wall-clock bottleneck under VM contention. Optional early stop at
  // the first sample with an engaged / routing unit so QA can screenshot
  // first contact / first rout at the sample they happen. Additive only.
  simulateSampled: (seconds: number, every = 10, opts: any = {}) => {
    G.simming = true;
    const samples: ReturnType<typeof getState>[] = [];
    const steps = Math.floor(seconds / (1/20));
    const sampleEvery = Math.max(1, Math.round(every / (1/20)));
    for (let i = 1; i <= steps && !G.winner; i++) {
      stepSim(1/20); sampleObserver(); // match simulate(): observer graphs/journal
      if (i % sampleEvery === 0 || G.winner) {
        const s = getState();
        samples.push(s);
        if (opts.stopOnEngaged && s.units.some(u => u.engaged)) break;
        if (opts.stopOnRout && s.units.some(u => u.state === 'routing')) break;
      }
    }
    if (!samples.length) samples.push(getState());
    // opts.quiet: skip the end-of-block render/HUD and leave G.simming
    // set, so the rAF loop stays suspended between QA blocks (SwiftShader
    // frame rendering otherwise competes with the sim for CPU).
    // snapshotPng() renders manually, so screenshots still work quiet.
    if (!opts.quiet) { G.simming = false; renderMen(); updateHUD(true); }
    return samples;
  },
  // Observer QA: suspend/resume the rAF render loop (main loop returns
  // early while G.simming). Additive only.
  setSimming: (on: boolean) => { G.simming = on; return G.simming; },
  setPaused: (p: boolean) => { G.paused = p; return G.paused; },
  selectUnit: (i: number) => {
    const mine = G.units.filter(u => u.side===G.playerSide && u.state!=='destroyed');
    if (mine[i]) selectUnits([mine[i]]);
    return getState();
  },
  orderMove: (x: number, z: number) => { issueOrderAt(x, z); return getState(); },
  setCamera: (x: number, z: number, dist = 120) => { G.cam.x=x; G.cam.z=z; G.cam.dist=dist; G.cam.pitch=.92; applyCamera(); },
  setCameraTopDown: () => { G.cam.x=0; G.cam.z=0; G.cam.dist=330; G.cam.pitch=1.52; G.cam.yaw=0; applyCamera(); },
  setSpeed: (n: number) => { G.speedMul = n; $('speedBtn').textContent = `${n}x`; },
  perf: () => ({...perfMs}), renderInfo: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, fps: G.fps }),
  setBoxes: (on: boolean) => { G.showBoxes = on; updateBoxOverlay(); return G.showBoxes; },
  getCamera: () => ({ x: G.cam.x, z: G.cam.z, dist: G.cam.dist, yaw: G.cam.yaw, pitch: G.cam.pitch }),
  tapAt: (x: number, y: number) => { handleTap(x, y); return getState(); },
  unitScreenPos: (i: number, side: string = 'a') => {
    const list = G.units.filter(u => u.side===side && u.state!=='destroyed');
    const u = list[i]; if (!u) return null;
    const v = new THREE.Vector3(u.x, groundH(u.x,u.z)+2.2, u.z).project(camera);
    return { name: u.name, x: (v.x*.5+.5)*window.innerWidth, y: (-v.y*.5+.5)*window.innerHeight };
  },
  selectedNames: () => G.selected.map(u => u.name),
  // Terrain Lane F probe (additive): bake sample + exposure read
  // between two units by index, for observer/QA verification.
  terrainAt: (x: number, z: number) => {
    const t = terrainField().terrainAt(x, z);
    return { ...t, moveCost: { ...t.moveCost } };
  },
  coverBetween: (targetIdx: number, fromIdx: number, arc = 0) => {
    const t = G.units[targetIdx], f = G.units[fromIdx];
    if (!t || !f) return null;
    const r = coverDetailFor(t, f.x, f.z, arc);
    return { exposure: r.exposure, cover: r.cover, label: r.coverLabel,
      canTargetFlat: r.canTargetFlat, deadGround: r.deadGround };
  },
  // Dead-body freeze regression: kill men, move/turn their unit, assert
  // these rows are bit-identical afterwards (x/y/z/deadFacing never move
  // once deadT=1 and any fling has settled).
  deadBodies: () => G.units.flatMap(u => u.men
    .filter(m => !m.alive)
    .map(m => ({ x: m.x, y: m.y, z: m.z, deadFacing: m.deadFacing ?? null,
      unit: u.name, unitId: u.id, deadT: m.deadT }))),
  debugInput: () => ({ pointers: G.pointers.size, orders: G.orderLog.slice(-12),
    flagMode: G.flagMode, boxMode: G.boxMode, panelBuilds: G.panelBuilds }),
  setFlagMode: (m: string) => { G.flagMode = m as typeof G.flagMode; return G.flagMode; },
  formationPreview: () => G.previewState,
  flagContactSheet: () => {
    const keys = Object.keys(FLAG_INFO) as FlagKey[];
    const c = document.createElement('canvas'); c.width = 4*300; c.height = Math.ceil(keys.length/4)*190;
    const g = c.getContext('2d')!;
    g.fillStyle = '#20242e'; g.fillRect(0,0,c.width,c.height);
    keys.forEach((k, i) => {
      const x = (i%4)*300+20, y = Math.floor(i/4)*190+16;
      g.save(); g.translate(x, y); drawFlag(g, k, 260, 150); g.restore();
      g.fillStyle = '#f3e9d2'; g.font = '15px Georgia'; g.fillText(FLAG_INFO[k].label, x, y+170);
    });
    return c.toDataURL('image/png');
  },
  wallInfo: () => ({ segments: G.wallSegments.map(s2 => ({ id:s2.id, kind:s2.kind,
      cx:Math.round(s2.cx), cz:Math.round(s2.cz), capacity:s2.capacityMen,
      occupant: wallOccupant(s2.id)?.name ?? null })),
    stairs: G.wallStairs.length,
    gate: G.features.filter(f=>f.def.kind==='gate').map(f=>({x:f.def.x,z:f.def.z,w:f.def.w,d:f.def.d,destroyed:f.destroyed})) }),
  orderToWallAt: (x: number, z: number) => { issueOrderAt(x, z); return getState(); },
  debugRout: (i: number, side: string = 'a', shattered = false) => {
    const u = G.units.filter(x => x.side===side && x.state!=='destroyed')[i];
    if (u) { u.state = 'routing'; u.shattered = shattered; u.morale = 5; u.routSince = G.battleTime; }
    return u?.name ?? null;
  },
  unitModes: () => G.units.filter(u => u.side===G.playerSide).map(u => ({ name:u.name,
    meleeMode:u.meleeMode, order:u.order, target:u.target?.name ?? null,
    x:Math.round(u.x), z:Math.round(u.z), men:aliveMen(u), morale:Math.round(u.morale) })),
  collisionStats: () => {
    let overlapPairs = 0, severe = 0, men = 0;
    const alive: Soldier[] = [];
    for (const u of G.units) for (const m of u.men) if (m.alive) { alive.push(m); men++; }
    const cell = 2.4, grid = new Map<number, Soldier[]>();
    for (const m of alive) {
      const k = (Math.floor(m.x/cell)+200)*1000+(Math.floor(m.z/cell)+200);
      const arr = grid.get(k); if (arr) arr.push(m); else grid.set(k,[m]);
    }
    for (const m of alive) {
      const cx = Math.floor(m.x/cell), cz = Math.floor(m.z/cell);
      for (let gx=cx-1;gx<=cx+1;gx++) for (let gz=cz-1;gz<=cz+1;gz++) {
        const arr = grid.get((gx+200)*1000+(gz+200)); if (!arr) continue;
        for (const n of arr) {
          if (n.renderIdx <= m.renderIdx) continue;
          const d = Math.hypot(n.x-m.x, n.z-m.z);
          const rr = soldierRadius(m.unit) + soldierRadius(n.unit);
          if (d < rr*.85) overlapPairs++;
          if (d < rr*.5) severe++;
        }
      }
    }
    return { men, overlapPairs, severe, overlapPer100Men: men ? +(overlapPairs/men*100).toFixed(2) : 0 };
  },
  debugMorale: (unitIndex: number, side: string = 'a') => {
    const u = G.units.filter(u2 => u2.side===side && u2.state!=='destroyed')[unitIndex];
    if (u) { u.morale = 100; if (u.state==='routing') u.state='steady'; }
    return u ? u.morale : null;
  },
  debugTeleport: (unitIndex: number, x: number, z: number, side: string = 'a') => {
    const u = G.units.filter(u2 => u2.side===side && u2.state!=='destroyed')[unitIndex];
    if (u) { u.x = x; u.z = z; u.morale = 100;
      for (const m of u.men) { m.x = x + (m.slotX||0); m.z = z + (m.slotZ||0); m.y = groundH(m.x,m.z); } }
    return u ? { name: u.name, x: u.x, z: u.z } : null;
  },
  debugOrder: (unitIndex: number, x: number, z: number, side: string = 'a') => {
    const list = G.units.filter(u => u.side===side && u.state!=='destroyed');
    const u = list[unitIndex];
    if (u) { u.revealed = true; orderMove(u, x, z, null, 0, true); }
    return u ? { name: u.name, x: u.x, z: u.z } : null;
  },
  // Synchronous one-frame PNG snapshot for QA under VM contention: renders
  // in the caller's task and reads the drawing buffer before compositing,
  // so capture does not depend on rAF scheduling or CDP surface capture
  // (both starved for minutes at load 18-34, Dec 22 2026). Canvas only,
  // no HUD DOM. Additive only.
  snapshotPng: () => {
    renderMen(); applyCamera(); renderer.render(scene, camera);
    return renderer.domElement.toDataURL('image/png');
  },
  // Melee/collision proof probes (qa-proof2): formation state + setter so
  // shieldwall/square proof does not need HUD clicks. Additive only.
  formationInfo: () => G.units.filter(u => u.state!=='destroyed').map(u => ({
    name: u.name, side: u.side, formation: u.formation, mounted: !!u.def.mounted,
    engaged: u.engaged, men: aliveMen(u), state: u.state,
    x: Math.round(u.x), z: Math.round(u.z) })),
  debugSetFormation: (unitIndex: number, formation: string, side: string = 'a') => {
    const u = G.units.filter(x => x.side===side && x.state!=='destroyed')[unitIndex];
    if (u && u.def.formations.includes(formation)) setFormation(u, formation);
    return u ? { name: u.name, formation: u.formation,
      allowed: u.def.formations.slice() } : null;
  },
  forceVolley: () => {
    let fired = 0;
    for (const u of G.units) {
      if (!u.def.missile || u.state==='routing' || u.state==='destroyed') continue;
      const e = nearestEnemy(u, WEAPONS[u.def.missile].range, false);
      if (e) { u.revealed = true; e.revealed = true; fireVolley(u, e); fired++; }
    }
    for (const u of G.units) if (u.def.artillery && u.state!=='destroyed') {
      const e = nearestEnemy(u, ARTILLERY[u.def.artillery].range, false);
      if (e && u.guns[0]) { fireGun(u, u.guns[0], e); fired++; }
    }
    return { fired, ...getState() };
  },
  // Observer (AI vs AI) QA API. Additive only.
  freezeRender: (on: boolean) => { G.simming = !!on; return G.simming; },
  observerState: () => ({ ...observerInfo(), seed: getBattleSeed(),
    orderLog: G.orderLog.length, selected: G.selected.map(u => u.name),
    cards: document.querySelectorAll('.unit-card').length,
    panelActs: [...document.querySelectorAll('#selPanel button[data-act]')]
      .map(b => (b as HTMLElement).dataset.act) }),
  startObserver: async (id: string, seed?: number) => {
    await ensureRapier();
    const sc = id==='siege' ? SIEGE : id==='custom' ? customBattleScenario(1,0,false,1)
      : id==='test' ? customBattleScenario(1,0,false,1)
      : ALL_SCENARIOS.find(s => s.id===id) || ALL_SCENARIOS[0];
    startBattle(sc, 'a', true, seed);
    return getState();
  },
  takeControl: (side: string) => { const ok = takeControl(side === 'b' ? 'b' : 'a');
    return { ok, ...getState() }; },
  rematchObserver: async (newSeed = false) => {
    await ensureRapier();
    startBattle(G.scenario, 'a', true,
      newSeed ? nextSeed(getBattleSeed()) : getBattleSeed());
    return getState();
  },
  selectUnitAny: (i: number, side: string = 'a') => {
    const list = G.units.filter(u => u.side===side && u.state!=='destroyed');
    if (list[i]) selectUnits([list[i]]);
    return getState();
  },
};
