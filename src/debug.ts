// debug.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import { ensureRapier, getBattleSeed, nextSeed, startBattle, takeControl } from './battle';
import { peekCommandState } from './command';
import {
  combatPoolStats, coverDetailFor, fireGun, fireVolley, maxAmmo,
  nearestEnemy, ownWagon, setFormation,
} from './combat';
import { $, G, type Soldier } from './core';
import { ALL_SCENARIOS, ARCHIVED_IDS, MENU_IDS } from './data/index';
import { ARTILLERY, WEAPONS } from './data/weapons/index';
import { FLAG_INFO, drawFlag, type FlagKey } from './flags';
import { handleOrderButton, observerInfo, sampleObserver, selectUnits, updateHUD } from './hud';
import { handleTap, issueOrderAt } from './input';
import { arenaState, openArenaSetup, openBriefing, startArena } from './menu';
import { sideStrength } from './morale';
import { chargeCohesionOf, chargeGaitOf, chargeLocked, separationPoolStats, soldierRadius, solverScratchStats, unitContactInfo } from './movement';
import { endBattle, objectiveText } from './objectives';
import { lastPathFor, orderAttack, orderMove, pendingPathCount } from './orders';
import { renderMen, updateBoxOverlay } from './render';
import { customBattleScenario, resolveScenarioId } from './data/custom';
import { pointOnFortWalkway } from './fort';
import { UNITS } from './data/units/index';
import { arenaMap, arenaScenario } from './data/arena';
import {
  mapFromScenario, parseMap, serializeMap, validateMap,
} from './data/map-format';
import { applyCamera, camera, renderer, scene } from './scene';
import { earthOccupant, orderToEarthwork, wallOccupant } from './siege';
import { perfMs, stepFixed } from './sim';
import { FIXED_DT, setInterpAlpha } from './contracts/timestep';
import { groundH, terrainField } from './terrain';
import { activeMenScale, aliveMen, duckedBehindParapet, onFiringStep, setMenFootprintOverride, unitGhost, unitVisible, type MenFootprint } from './units';
import {
  addDeployable, canPlaceUnit, deploymentInfo, finishDeployment,
  placeUnit, removeDeployable,
} from './deployment';
import type { DeployableKind } from './deployment-core';
import { formationSlots, unitWidth } from './units';
import type { ScenarioDef } from './data/types';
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
    units: G.units.map(u => ({ id:u.id, name:u.name, side:u.side, men:aliveMen(u), morale:Math.round(u.morale), defKey:u.defKey, ammo:Math.round(u.ammo*10)/10,
      state:u.state, x:Math.round(u.x), z:Math.round(u.z), hidden:u.hidden&&!u.revealed, onWall:u.onWall, climbed:u.climbed,
      // additive for observer QA (scripts/qa-observer-games.mjs): stuck/circling
      // detection needs engagement + current order/destination per unit.
      engaged:u.engaged, order:u.order, hasDest:u.hasDest,
      destX:Math.round(u.destX), destZ:Math.round(u.destZ), shattered:u.shattered,
      // additive for visibility-hysteresis QA: player-view spotting state
      visible:unitVisible(u), ghost:unitGhost(u),
      onFiringStep:onFiringStep(u), ducked:duckedBehindParapet(u) })),
  };
}

(window as any).__game = {
  version: '1.0.0',
  // All 12 incl. archived (direct-id QA); menu/archived split below.
  listScenarios: () => [...ALL_SCENARIOS.map(s => s.id), 'siege', 'custom'], // fort omitted: idle-ceiling suite pins this list; startScenario('fort') still works
  menuScenarios: () => [...MENU_IDS],
  archivedScenarios: () => [...ARCHIVED_IDS],
  openBriefing: (id: string) => openBriefing(id),
  // Optional seed (observer/balance QA): forwarded to startBattle's
  // explicit-seed parameter; omitted = stable scenario+side hash as before.
  // Optional difficulty (idle-player eval): set before startBattle,
  // which deliberately preserves difficulty as a user pref. Omitted =
  // whatever difficulty is current, as before.
  startScenario: async (id: string, side: string, seed?: number, difficulty?: string) => {
    await ensureRapier();
    if (difficulty === 'easy' || difficulty === 'normal' || difficulty === 'hard')
      G.difficulty = difficulty;
    const sc = resolveScenarioId(id, ALL_SCENARIOS); // BOE-143: 'test' = field battle, unknown id throws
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
  // Additive QA probe (lane 3i): end the current battle now so the
  // results screen (Against history, both sides / neutral) can be
  // screenshot without simulating a full battle.
  finishBattle: (side: string, reason = 'QA finish.') => {
    endBattle(side === 'b' ? 'b' : 'a', reason);
    return getState();
  },
  // Additive QA probe (lane 3j): one unit's order/path state, for
  // stuck-unit traces (plan, committed, target, waypoint, routed
  // path status/reason/points) that getState does not carry.
  unitTrace: (id: number) => {
    const u = G.units.find(u2 => u2.id === id);
    if (!u) return null;
    const lp = lastPathFor(u);
    return { id: u.id, name: u.name, side: u.side, plan: u.plan,
      x: +u.x.toFixed(1), z: +u.z.toFixed(1), facing: +u.facing.toFixed(2),
      order: u.order, hasDest: u.hasDest,
      destX: +u.destX.toFixed(1), destZ: +u.destZ.toFixed(1),
      waypoint: u.waypoint ? { x: Math.round(u.waypoint.x), z: Math.round(u.waypoint.z) } : null,
      target: u.target ? { id: u.target.id, name: u.target.name,
        x: Math.round(u.target.x), z: Math.round(u.target.z) } : null,
      committed: u.committed, hidden: u.hidden, revealed: u.revealed,
      engaged: u.engaged, state: u.state, morale: Math.round(u.morale),
      speedNow: +u.speedNow.toFixed(2), run: u.run, men: aliveMen(u),
      path: lp ? { status: lp.result.status, reason: lp.result.reason,
        provisional: !!lp.result.provisional, idx: lp.idx,
        points: lp.result.points.map(p => [Math.round(p.x), Math.round(p.z)]),
        destination: [Math.round(lp.result.destination.x), Math.round(lp.result.destination.z)],
        requested: [Math.round(lp.result.requested.x), Math.round(lp.result.requested.z)] } : null };
  },
  simulate: (seconds: number) => {
    G.simming = true;
    const steps = Math.floor(seconds / FIXED_DT);
    // sampleObserver per step: observer graphs/journal keep true sim
    // timestamps under fast-forward (no-op outside observer sessions).
    // Same fixed ticks as live play (stepFixed), so fast-forward and
    // realtime produce the identical battle for seed+orders.
    stepFixed(steps, sampleObserver);
    setInterpAlpha(1); // fast-forward lands on curr, no interpolation lag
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
    const steps = Math.floor(seconds / FIXED_DT);
    const sampleEvery = Math.max(1, Math.round(every / FIXED_DT));
    for (let i = 1; i <= steps && !G.winner; i++) {
      stepFixed(1, sampleObserver, { snapshot: false }); // match simulate(); no render between ticks, skip interp snapshot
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
    setInterpAlpha(1);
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
  // additive (earthworks QA): full camera + manning probes
  setCameraFull: (x: number, z: number, dist = 120, yaw = 0, pitch = .92) => {
    G.cam.x=x; G.cam.z=z; G.cam.dist=dist; G.cam.yaw=yaw; G.cam.pitch=pitch; applyCamera();
  },
  earthworkInfo: () => ({
    segments: G.earthSegments.map(s2 => ({ id:s2.id, kind:s2.kind, side:s2.side,
      label:s2.label, cx:Math.round(s2.cx), cz:Math.round(s2.cz),
      crestH:s2.crestH, stepH:s2.stepH, capacity:s2.capacityMen,
      occupant: earthOccupant(s2.id)?.name ?? null })),
    occupants: G.units.filter(u => u.onWall && u.wallSeg?.startsWith('ew'))
      .map(u => ({ name:u.name, seg:u.wallSeg, x:Math.round(u.x), z:Math.round(u.z),
        worksH:u.worksH, men:aliveMen(u) })),
    features: G.features.filter(f => ['trench','redoubt','stakes'].includes(f.def.kind))
      .map(f => ({ kind:f.def.kind, label:f.def.label, hp:Math.round(f.hp),
        maxHp:f.maxHp, destroyed:f.destroyed,
        children: f.group.children.map(c => c.name) })),
  }),
  manEarthworkProbe: () => {
    // order first player infantry to nearest unoccupied earth segment
    const u = G.units.find(u2 => u2.side === G.playerSide && !u2.def.mounted
      && !u2.def.artillery && !u2.def.general && u2.state !== 'destroyed');
    if (!u) return null;
    const seg = G.earthSegments.filter(s2 => !earthOccupant(s2.id))
      .sort((a,b) => Math.hypot(a.cx-u.x,a.cz-u.z) - Math.hypot(b.cx-u.x,b.cz-u.z))[0];
    if (!seg) return null;
    const ok = orderToEarthwork(u, seg, true);
    return { unit:u.name, seg:seg.id, ok, path:u.wallPath };
  },
  // QA: one explicit frame (headless swiftshader starves evaluate
  // when the rAF loop renders the menu backdrop continuously).
  renderOnce: () => { renderMen(); updateBoxOverlay(); renderer.render(scene, camera);
    return { calls: renderer.info.render.calls, tris: renderer.info.render.triangles }; },
  setCameraTopDown: () => { G.cam.x=0; G.cam.z=0; G.cam.dist=330; G.cam.pitch=1.52; G.cam.yaw=0; applyCamera(); },
  // Additive QA probe (Lane H reload proof): close front-quarter views
  // need pitch/yaw, which setCamera fixes top-down. dist still clamps
  // to >=20 in applyCamera.
  setCameraView: (x: number, z: number, dist = 24, pitch = .4, yaw = 0) => {
    G.cam.x = x; G.cam.z = z; G.cam.dist = dist; G.cam.pitch = pitch; G.cam.yaw = yaw;
    applyCamera(); return { x: G.cam.x, z: G.cam.z, dist: G.cam.dist, pitch: G.cam.pitch, yaw: G.cam.yaw };
  },
  setSpeed: (n: number) => { G.speedMul = n; $('speedBtn').textContent = `${n}x`; },
  perf: () => ({...perfMs}),
  // Perf lane (additive): exact golden hash of sim state - FNV-1a over
  // the raw float64 bits of battleTime, every unit centre/facing/
  // morale/speed/state and every man's alive/x/z/y, in roster order.
  // A determinism-preserving optimization must reproduce this hash
  // bit-for-bit at the same seed/checkpoint; any drift (reordered
  // solver pairs, changed arithmetic) flips it. QA/bench only, never
  // called from the sim loop.
  stateHash: () => {
    const dv = new DataView(new ArrayBuffer(8));
    let h = 0x811c9dc5;
    const mix = (v: number) => {
      dv.setFloat64(0, v);
      h = Math.imul(h ^ dv.getUint32(0), 0x01000193);
      h = Math.imul(h ^ dv.getUint32(4), 0x01000193);
    };
    const mixInt = (v: number) => { h = Math.imul(h ^ (v | 0), 0x01000193); };
    mix(G.battleTime);
    let men = 0, alive = 0;
    for (const u of G.units) {
      mix(u.x); mix(u.z); mix(u.facing); mix(u.morale); mix(u.speedNow);
      for (let i = 0; i < u.state.length; i++) mixInt(u.state.charCodeAt(i));
      for (const m of u.men) {
        men++; if (m.alive) alive++;
        mixInt(m.alive ? 1 : 0); mix(m.x); mix(m.z); mix(m.y);
      }
    }
    return { hash: (h >>> 0).toString(16).padStart(8, '0'),
      battleTime: G.battleTime, men, alive, winner: G.winner };
  },
  // Engine-core lane (additive): pool/scratch occupancy for bench-engine.
  engineStats: () => ({ solver: solverScratchStats(),
    separation: separationPoolStats(), combatPools: combatPoolStats(),
    particles: G.particles.length, physBodies: G.physBodies.length,
    scheduledHits: G.scheduledHits.length, gunQueue: G.gunQueue.length,
    markers: G.markers.length, quality: G.quality }), renderInfo: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, fps: G.fps }),
  // Troop-density bench (additive): instance-matrix update cost
  // (renderMen) split from GL draw submission (renderer.render), each
  // timed over n back-to-back calls in-page. GL time under SwiftShader
  // is software raster, not device GPU; renderMen CPU is the portable
  // number. menScale echoes the setting + the battle snapshot.
  benchRender: (n = 30, gl = true) => {
    const men = G.units.reduce((s, u) => s + u.men.length, 0);
    // Warm-up: first renderMen at contact creates role meshes and pose
    // geometries per unit (a real first-contact hitch, but one-off);
    // steady-state instance update is the number that scales per frame.
    for (let i = 0; i < 3; i++) renderMen();
    if (gl) { applyCamera(); renderer.render(scene, camera); }
    let t0 = performance.now();
    for (let i = 0; i < n; i++) renderMen();
    const renderMenMs = (performance.now() - t0) / n;
    applyCamera();
    // Queued SwiftShader frames backpressure the renderer for minutes
    // at 7-15M tris/frame, so GL timing is opt-in (frame mode) and
    // capped at 2 renders; perf mode passes gl=false and reads
    // calls/tris from the one warm-up render in frame mode only.
    let glMs = 0;
    if (gl) {
      applyCamera();
      const glN = Math.min(n, 2);
      t0 = performance.now();
      for (let i = 0; i < glN; i++) renderer.render(scene, camera);
      glMs = (performance.now() - t0) / glN;
    }
    return { men, units: G.units.length, renderMenMs, glMs,
      calls: gl ? renderer.info.render.calls : null,
      tris: gl ? renderer.info.render.triangles : null,
      menScale: G.menScale, activeMenScale: activeMenScale(), quality: G.quality };
  },
  // Troop-density bench (additive): flip the setting/footprint for the
  // NEXT battle without a page reload (createUnits snapshots both).
  setMenScale: (v: number) => { G.menScale = v; return G.menScale; },
  setMenFootprint: (fp: string | null) => {
    setMenFootprintOverride(fp === 'wide' || fp === 'sqrt' || fp === 'deep'
      ? fp as MenFootprint : null);
    return fp;
  },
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
    gate: G.features.filter(f=>f.def.kind==='gate').map(f=>({x:f.def.x,z:f.def.z,w:f.def.w,d:f.def.d,destroyed:f.destroyed})),
    // additive (#114): destroyed-wall probe so the siege bench can
    // time first breach on the fort, where objective text is silent
    walls: G.features.filter(f=>f.def.kind==='wall').map(f=>({tag:f.def.tag ?? null,x:f.def.x,z:f.def.z,hp:Math.round(f.hp),maxHp:f.maxHp,destroyed:f.destroyed})) }),
  orderToWallAt: (x: number, z: number) => { issueOrderAt(x, z); return getState(); },
  // Fort QA (Issue #30, additive): wall graph + per-unit man positions
  // so QA can measure arrival, stragglers and men through walls.
  fortInfo: () => ({
    segments: G.wallSegments.map(s2 => ({ id: s2.id, kind: s2.kind, row: s2.row ?? null,
      cx: Math.round(s2.cx * 10) / 10, cz: Math.round(s2.cz * 10) / 10,
      capacity: s2.capacityMen, breachable: s2.breachable ?? null,
      occupant: wallOccupant(s2.id)?.name ?? null })),
    ramps: G.wallStairs.map(s2 => ({ id: s2.id, segmentId: s2.segmentId,
      topX: s2.topX, topZ: s2.topZ, groundX: s2.groundX, groundZ: s2.groundZ,
      width: s2.width ?? null })),
    features: G.features.filter(f => f.def.kind === 'wall' || f.def.kind === 'gate')
      .map(f => ({ tag: f.def.tag ?? null, kind: f.def.kind, x: f.def.x, z: f.def.z,
        hp: Math.round(f.hp), maxHp: f.maxHp, destroyed: f.destroyed })),
    units: G.units.map(u => ({ name: u.name, side: u.side, defKey: u.defKey,
      x: Math.round(u.x * 10) / 10, z: Math.round(u.z * 10) / 10,
      onWall: u.onWall, wallSeg: u.wallSeg, state: u.state,
      men: u.men.filter(m => m.alive).map(m => [
        Math.round(m.x * 10) / 10, Math.round(m.z * 10) / 10,
        Math.round(m.y * 10) / 10,
        pointOnFortWalkway(m.x, m.z) ? 1 : 0]) })),
  }),
  debugRout: (i: number, side: string = 'a', shattered = false) => {
    const u = G.units.filter(x => x.side===side && x.state!=='destroyed')[i];
    if (u) { u.state = 'routing'; u.shattered = shattered; u.morale = 5; u.routSince = G.battleTime; }
    return u?.name ?? null;
  },
  // Visibility QA (scripts/qa-visibility.mjs staged ghost): hold-fire
  // toggle for any unit, incl. enemy garrisons the HUD only inspects.
  // Ducked-behind-parapet -> last-known ghost proof. Additive only.
  debugSetFireAtWill: (i: number, on: boolean, side: string = 'a') => {
    const u = G.units.filter(x => x.side===side && x.state!=='destroyed')[i];
    if (u) u.fireAtWill = on;
    return u ? { name: u.name, fireAtWill: u.fireAtWill } : null;
  },
  unitModes: () => G.units.filter(u => u.side===G.playerSide).map(u => ({ name:u.name,
    defKey:u.defKey, missile:u.def.missile ?? null, artillery:u.def.artillery ?? null,
    meleeMode:u.meleeMode, fireAtWill:u.fireAtWill, ammo:Math.round(u.ammo*10)/10,
    engaged:u.engaged, order:u.order, target:u.target?.name ?? null,
    x:Math.round(u.x), z:Math.round(u.z), men:aliveMen(u), morale:Math.round(u.morale) })),
  // Melee-mode QA (lane G, additive): multi-select by player-unit
  // index and fire a panel order action, so mixed-selection toggle
  // semantics are scriptable without box-select drags.
  selectUnits: (indices: number[]) => {
    const mine = G.units.filter(u => u.side===G.playerSide && u.state!=='destroyed');
    selectUnits(indices.map(i => mine[i]).filter(Boolean));
    return G.selected.map(u => u.name);
  },
  orderButton: (act: string) => { handleOrderButton(act);
    return G.selected.map(u => u.name); },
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

  // ---------------------------------------------------------- charge lab
  // Private 1v1 cavalry-charge laboratory (Ian, Dec 23 2026): one mounted
  // unit vs one foot unit on near-flat ground, AI disabled for the
  // scenario (ai.ts), exact men/ranks/angle/fatigue/fire controls, and a
  // per-man sampler for penetration / lane locality / overlap /
  // dissolution. Not in any menu; scripts/charge-lab.mjs drives it.
  chargeLabDefs: () => Object.entries(UNITS).map(([key, d]) => ({
    key, name: d.name, men: d.men, mounted: !!d.mounted, weapon: d.weapon,
    missile: d.missile || null, charge: d.charge, melee: d.melee,
    morale: d.morale, quality: d.quality, formations: d.formations.slice(),
  })),
  startChargeLab: async (opts: any = {}) => {
    await ensureRapier();
    const atkKey = UNITS[opts.attacker] ? opts.attacker : 'heavyCavRed';
    const defKey = UNITS[opts.defender] ? opts.defender : 'normanInfantry';
    const atkDef = UNITS[atkKey], defDef = UNITS[defKey];
    const dist = opts.distance ?? 80;
    const angle = opts.angle || 'front'; // front | flank | rear
    const atkPos = angle === 'flank' ? { x: dist, z: 0, facing: -Math.PI / 2 }
      : angle === 'rear' ? { x: 0, z: -dist, facing: Math.PI }
      : { x: 0, z: dist, facing: 0 };
    const scaleFor = (def: any, men?: number) => men ? men / def.men : 1;
    const sc: ScenarioDef = {
      id: 'charge-lab', title: 'Charge Lab (private)', year: 'lab', era: 'lab',
      factionA: 'Attacker', factionB: 'Defender', commanderA: 'Lab', commanderB: 'Lab',
      bannerA: 'cross', bannerB: 'sun', colorA: 0xa52a22, colorB: 0x2e4a8a,
      terrain: 0, terrainKind: 'camp', weather: 'clear', fogDensity: 0.0012, sunAngle: 0.8,
      objective: { type: 'rout', textA: 'Charge lab.', textB: 'Charge lab.' },
      features: opts.stakes ? [{ kind: 'stakes', x: 0, z: 9, w: 44, d: 5, label: 'Stakes' }] : [],
      zones: [], aiNotes: 'Private 1v1 charge lab; AI disabled.',
      signature: 'One cavalry unit vs one foot unit, measured.',
      units: [
        { def: atkKey, side: 'a', x: atkPos.x, z: atkPos.z, facing: atkPos.facing,
          plan: 'hold', formation: opts.attackerFormation || atkDef.formations[0],
          scale: scaleFor(atkDef, opts.attackerMen), name: `LAB ATK ${atkDef.name}` },
        { def: defKey, side: 'b', x: 0, z: 0, facing: Math.PI,
          plan: 'hold', formation: opts.defenderFormation || defDef.formations[0],
          scale: scaleFor(defDef, opts.defenderMen), name: `LAB DEF ${defDef.name}` },
      ],
    };
    startBattle(sc, 'a', false, opts.seed ?? 11);
    const [atk, def] = G.units;
    // Exact formation depth via width drag equivalent: files = men/ranks.
    const setWidthForRanks = (u: any, ranks?: number) => {
      if (!ranks || u.formation !== 'line') return;
      const files = Math.max(2, Math.ceil(aliveMen(u) / ranks));
      u.width = files * (u.def.mounted ? 1.7 : 0.82);
      u.slotsCache = null; u.slotsKey = '';
      const slots = formationSlots(u);
      const alive = u.men.filter((m: any) => m.alive);
      alive.forEach((m: any, i: number) => {
        const sl = slots[i] || { x: 0, z: 0 }; m.slotX = sl.x; m.slotZ = sl.z;
        const sin = Math.sin(u.facing), cos = Math.cos(u.facing);
        m.x = u.x + sl.x * cos - sl.z * sin;
        m.z = u.z + sl.x * sin + sl.z * cos;
        m.y = groundH(m.x, m.z);
      });
    };
    setWidthForRanks(atk, opts.attackerRanks);
    setWidthForRanks(def, opts.defenderRanks);
    for (const [u, o] of [[atk, opts.attackerOpts || {}], [def, opts.defenderOpts || {}]] as any[]) {
      u.formationReadyAt = -99; // formed before the charge, unless forming test
      if (o.forming) u.formationReadyAt = G.battleTime + (o.formingSeconds ?? 7);
      if (o.morale !== undefined) u.morale = o.morale;
      if (o.fatigue !== undefined) u.fatigue = o.fatigue;
      if (o.fireAtWill !== undefined) u.fireAtWill = !!o.fireAtWill;
      if (o.reload !== undefined) u.reload = o.reload;
      if (o.ammo !== undefined) u.ammo = o.ammo;
      u.run = true; u.revealed = true;
    }
    if (opts.defenderFireAtWill !== undefined) def.fireAtWill = !!opts.defenderFireAtWill;
    if (opts.attackerFatigue !== undefined) atk.fatigue = opts.attackerFatigue;
    if (opts.defenderFatigue !== undefined) def.fatigue = opts.defenderFatigue;
    if (opts.defenderMorale !== undefined) def.morale = opts.defenderMorale;
    if (opts.attackerMorale !== undefined) atk.morale = opts.attackerMorale;
    // Camera: side-on to the charge axis so penetration reads in profile.
    G.cam.x = 0; G.cam.z = 0; G.cam.dist = opts.camDist ?? 78;
    G.cam.pitch = opts.camPitch ?? 0.58;
    G.cam.yaw = angle === 'flank' ? 0 : Math.PI / 2;
    applyCamera();
    if (opts.order !== false) orderAttack(atk, def, true, true);
    return (window as any).__game.chargeLabSample();
  },
  // Pathfinding lab (#74): one regiment on billiard-flat open ground
  // plus only the obstacle(s) the caller authors (features/zones/
  // river/road pass straight into an ordinary ScenarioDef, so the
  // terrain bake, orderMove pathing and movement collision are the
  // shipped code). A dummy enemy sits in the far corner so the rout
  // objective cannot end the battle; AI timers are parked and nobody
  // fires, so the only motion is the ordered regiment (and an
  // optional friendly regiment, for the friendly-in-the-way case).
  // tests/pathfinding-suite.test.mjs drives it; not in any menu.
  startPathLab: async (opts: any = {}) => {
    await ensureRapier();
    const defKey = UNITS[opts.unit] ? opts.unit : 'lineInfRed';
    const spawn = (o: any, side: 'a' | 'b', name: string) => ({
      def: UNITS[o?.unit] ? o.unit : defKey, side,
      x: o?.x ?? 0, z: o?.z ?? 60, facing: o?.facing ?? 0,
      plan: 'hold' as const,
      formation: o?.formation || UNITS[UNITS[o?.unit] ? o.unit : defKey].formations[0],
      scale: o?.scale, name,
    });
    const sc: ScenarioDef = {
      id: 'path-lab', title: 'Path Lab (private)', year: 'lab', era: 'lab',
      factionA: 'Lab', factionB: 'Lab', commanderA: 'Lab', commanderB: 'Lab',
      bannerA: 'cross', bannerB: 'sun', colorA: 0xa52a22, colorB: 0x2e4a8a,
      terrain: 0, terrainKind: 'camp', weather: 'clear', fogDensity: 0.0012, sunAngle: 0.8,
      heightProfile: { slopeZ: 0, hills: [], micro: 0 },
      objective: { type: 'rout', textA: 'Path lab.', textB: 'Path lab.' },
      features: opts.features || [], zones: opts.zones || [],
      river: opts.river, road: opts.road,
      aiNotes: 'Private pathfinding lab; AI parked, scripted orders only.',
      signature: 'One regiment, one obstacle, measured.',
      units: [
        spawn(opts, 'a', 'PATH LAB'),
        ...(opts.friendly ? [spawn(opts.friendly, 'a', 'PATH LAB FRIEND')] : []),
        // Small dummy: it only has to exist (rout objective), and a
        // full regiment would double the per-tick sim cost of a suite
        // that must stay under 60s.
        { def: 'lineInfBlue', side: 'b', x: 210, z: 150, facing: Math.PI,
          plan: 'hold', formation: 'line', scale: 0.15, name: 'PATH LAB DUMMY' },
      ],
    };
    startBattle(sc, 'a', false, opts.seed ?? 74);
    for (const u of G.units) {
      u.fireAtWill = false; u.aiTimer = 1e9; u.revealed = true;
      u.formationReadyAt = -99; // formed before the order
    }
    G.cam.x = 0; G.cam.z = 0; G.cam.dist = 160; G.cam.pitch = 1.2; G.cam.yaw = 0;
    applyCamera();
    return getState();
  },
  chargeLabSample: () => {
    const [atk, def] = G.units;
    if (!atk || !def) return null;
    const menOf = (u: any) => u.men.map((m: any) => ({
      x: +m.x.toFixed(2), z: +m.z.toFixed(2), alive: m.alive,
      slotX: +(m.slotX || 0).toFixed(2), slotZ: +(m.slotZ || 0).toFixed(2),
    }));
    const info = (u: any) => {
      const alive = u.men.filter((m: any) => m.alive);
      const cx = alive.reduce((s: number, m: any) => s + m.x, 0) / Math.max(1, alive.length);
      const cz = alive.reduce((s: number, m: any) => s + m.z, 0) / Math.max(1, alive.length);
      const spread = Math.sqrt(alive.reduce((s: number, m: any) =>
        s + (m.x - cx) ** 2 + (m.z - cz) ** 2, 0) / Math.max(1, alive.length));
      const ci = unitContactInfo(u);
      return {
        name: u.name, defKey: u.defKey, side: u.side, men: alive.length,
        initial: u.initial, morale: +u.morale.toFixed(1), fatigue: +u.fatigue.toFixed(1),
        state: u.state, formation: u.formation, width: +unitWidth(u).toFixed(1),
        x: +u.x.toFixed(2), z: +u.z.toFixed(2), facing: +u.facing.toFixed(3),
        speedNow: +u.speedNow.toFixed(2), engaged: u.engaged, order: u.order,
        centroidX: +cx.toFixed(2), centroidZ: +cz.toFixed(2),
        spread: +spread.toFixed(2), contactMen: ci.contactMen,
        pressure: +ci.pressure.toFixed(2), kills: u.kills, casualties: u.casualties,
        chargeCd: +u.chargeCd.toFixed(1), gait: chargeGaitOf(u), cohesion: +chargeCohesionOf(u).toFixed(2), locked: chargeLocked(u), reload: +u.reload.toFixed(1),
        lastFiredAt: u.lastFiredAt, lastCharge: (u as any)._lastCharge || null, menList: menOf(u),
      };
    };
    return {
      t: +G.battleTime.toFixed(2), winner: G.winner, charges: G.stats.charges,
      attacker: info(atk), defender: info(def),
      groundAtk: +groundH(atk.x, atk.z).toFixed(2),
      groundDef: +groundH(def.x, def.z).toFixed(2),
    };
  },
  chargeLabStep: (seconds: number) => {
    G.simming = true;
    const steps = Math.max(1, Math.round(seconds / FIXED_DT));
    stepFixed(steps);
    setInterpAlpha(1);
    return (window as any).__game.chargeLabSample();
  },
  chargeLabOrder: (what: string, x = 0, z = 0) => {
    const [atk, def] = G.units;
    if (!atk || !def) return null;
    if (what === 'attack') orderAttack(atk, def, true, true);
    else if (what === 'pullout') {
      const dx = atk.x - def.x, dz = atk.z - def.z, d = Math.hypot(dx, dz) || 1;
      orderMove(atk, atk.x + dx / d * 55, atk.z + dz / d * 55, Math.atan2(dx / d, -dz / d), 0, true);
      atk.run = true;
    } else if (what === 'move') orderMove(atk, x, z, null, 0, true);
    return (window as any).__game.chargeLabSample();
  },
  chargeLabCam: (x: number, z: number, dist = 72, pitch = 0.58, yaw = Math.PI / 2) => {
    G.cam.x = x; G.cam.z = z; G.cam.dist = dist; G.cam.pitch = pitch; G.cam.yaw = yaw;
    applyCamera();
  },
  chargeLabSnapshot: () => {
    // Fast proof frame: no shadow pass, half resolution (SwiftShader).
    const r: any = renderer;
    if (!r.__labFast) { r.__labFast = true; r.shadowMap.enabled = false;
      scene.traverse((o: any) => { if (o.material) o.material.needsUpdate = true;
        // SwiftShader vertex-bound: hide terrain/tree mega-meshes for lab
        // proof frames; units + flat backdrop carry the charge read.
        if (o.isMesh && (o.geometry?.attributes?.position?.count || 0) > 20000) o.visible = false; });
      (scene as any).background = new (THREE as any).Color(0x7a9a52);
      r.setPixelRatio(0.5); r.setSize(480, 300, false); }
    renderMen(); applyCamera(); renderer.render(scene, camera);
    return renderer.domElement.toDataURL('image/png');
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
    const sc = resolveScenarioId(id, ALL_SCENARIOS);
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
  // Deployment phase QA (additive): enter deployment for a scenario,
  // place/dig programmatically, read state, start the battle.
  startDeployment: async (id: string, side: string = 'a', seed?: number) => {
    await ensureRapier();
    const sc = resolveScenarioId(id, ALL_SCENARIOS);
    startBattle(sc, side === 'b' ? 'b' : 'a', false, seed, { deploy: true });
    return { deployment: deploymentInfo(), ...getState() };
  },
  deploymentInfo: () => deploymentInfo(),
  // Artillery deployment visuals (additive): per battery, the gun
  // instance count vs the ARTILLERY table, each piece's group
  // position/rotation/visibility, and crew centroid - QA asserts
  // guns dress beside crews in deployment, after move/rotate, and
  // for every artillery type (scripts/qa-arty-deploy.mjs).
  artilleryInfo: () => G.units.filter(u => u.def.artillery).map(u => {
    const alive = u.men.filter(m => m.alive);
    const cx = alive.reduce((s, m) => s + m.x, 0) / Math.max(1, alive.length);
    const cz = alive.reduce((s, m) => s + m.z, 0) / Math.max(1, alive.length);
    return {
      id: u.id, name: u.name, defKey: u.defKey, side: u.side,
      artillery: u.def.artillery, x: u.x, z: u.z, facing: u.facing,
      men: alive.length, crewCx: cx, crewCz: cz,
      expectedGuns: ARTILLERY[u.def.artillery!].guns,
      guns: u.guns.map(g => ({
        x: g.x, z: g.z,
        groupX: g.group.position.x, groupY: g.group.position.y,
        groupZ: g.group.position.z, rotY: g.group.rotation.y,
        visible: g.group.visible, name: g.group.name,
        dressed: g.group.userData.dressed === true,
        meshes: g.group.children.length,
        meshNames: g.group.children.map(c => c.name),
      })),
    };
  }),
  deployPlace: (unitIndex: number, x: number, z: number, facing?: number) => {
    const u = G.units.filter(u2 => u2.side===G.playerSide)[unitIndex];
    if (!u) return null;
    const chk = canPlaceUnit(u, x, z, facing ?? u.facing);
    if (chk.ok) placeUnit(u, x, z, facing ?? u.facing);
    return { ok: chk.ok, reason: chk.reason, name: u.name, x: u.x, z: u.z };
  },
  deployDig: (unitIndex: number, kind: string) => {
    const u = G.units.filter(u2 => u2.side===G.playerSide)[unitIndex];
    if (!u) return null;
    const r = addDeployable(u, kind as DeployableKind);
    return { ...r, deployment: deploymentInfo() };
  },
  deployUndig: (unitIndex: number) => {
    const u = G.units.filter(u2 => u2.side===G.playerSide)[unitIndex];
    return u ? removeDeployable(u) : false;
  },
  finishDeployment: () => ({ ok: finishDeployment(), ...getState() }),
  // Additive QA probe (lane D path-reload): a unit's current routed
  // path + live placed works, so QA can assert gap routing in-browser
  // instead of inferring it from destinations.
  pathInfo: (unitIndex: number, side: string = 'a') => {
    const u = G.units.filter(x => x.side === side && x.state !== 'destroyed')[unitIndex];
    const lp = u ? lastPathFor(u) : null;
    return {
      name: u?.name ?? null, x: u ? Math.round(u.x) : null,
      z: u ? Math.round(u.z) : null, pendingPaths: pendingPathCount(),
      path: lp ? {
        status: lp.result.status, provisional: !!lp.result.provisional,
        points: lp.result.points.map(pt => ({ x: Math.round(pt.x), z: Math.round(pt.z) })),
        length: Math.round(lp.result.length), cost: Math.round(lp.result.cost),
        reason: lp.result.reason, tooltip: lp.result.tooltip,
        narrowed: lp.result.narrowed,
        worksMetres: Math.round(lp.result.worksMetres * 10) / 10,
        worksLabel: lp.result.worksLabel,
      } : null,
      works: G.features
        .filter(f => ['earthwork', 'gabion', 'cheval'].includes(f.def.kind))
        .map(f => ({ kind: f.def.kind, x: Math.round(f.def.x), z: Math.round(f.def.z),
          w: Math.round(f.def.w), d: f.def.d, facing: f.def.facing ?? 0,
          destroyed: f.destroyed })),
    };
  },
  // Lane Q probe (additive): target/ammo/general command state.
  commandInfo: () => G.units.map(u => {
    const cs = peekCommandState(u);
    const wagon = (u.def.missile || u.def.artillery) ? ownWagon(u) : null;
    return { id: u.id, name: u.name, side: u.side, state: u.state,
      ammo: Math.round(u.ammo * 10) / 10, maxAmmo: maxAmmo(u),
      fireTarget: cs?.fireTargetId != null
        ? G.units.find(e => e.id === cs.fireTargetId)?.name ?? null : null,
      orderedTarget: cs?.orderedTargetId != null
        ? G.units.find(e => e.id === cs.orderedTargetId)?.name ?? null : null,
      holdReason: cs?.holdReason || '', ammoMode: cs?.ammoMode || null,
      wagon: wagon ? { label: wagon.label, dist: Math.round(wagon.dist) } : null,
      general: !!u.def.general, generalDead: u.generalDead };
  }),
  // Lane Q staging (additive, like debugRout): set a unit's ammo
  // so QA can screenshot the low/dry choices without a 10-minute
  // shoot-out first.
  debugSetAmmo: (i: number, side: string = 'a', n: number = 0) => {
    const u = G.units.filter(x => x.side===side && x.state!=='destroyed')[i];
    if (u) u.ammo = n;
    return u?.name ?? null;
  },
  selectUnitAny: (i: number, side: string = 'a') => {
    const list = G.units.filter(u => u.side===side && u.state!=='destroyed');
    if (list[i]) selectUnits([list[i]]);
    return getState();
  },
  // ---------------------------------------------------------- scaling bench
  // Lane O (Ian: max troops each side): synthetic two-army battle with
  // exact units/side x men/unit on flat ground, AI vs AI, for
  // scripts/qa-scaling-bench.mjs. Men/unit grows DEEP (fixed files,
  // ranks follow via an explicit width, the menScale footprint rule),
  // so frontage per unit is constant across the matrix and only depth
  // changes. >16 units/side deploy in two rows (map is 464m wide).
  // Forces G.menScale=1 so menPerUnit is exact; restore via setMenScale.
  // Not in any menu; no gameplay path reaches this.
  startScalingBench: async (opts: any = {}) => {
    await ensureRapier();
    const unitsPerSide = Math.max(1, Math.min(64, Math.round(opts.unitsPerSide || 12)));
    const menPerUnit = Math.max(6, Math.min(1024, Math.round(opts.menPerUnit || 64)));
    const defA = UNITS[opts.defA] ? opts.defA : 'lineInfRed';
    const defB = UNITS[opts.defB] ? opts.defB : 'lineInfBlue';
    const separation = opts.separation ?? 110;
    const files = Math.max(6, Math.min(60, Math.round(opts.files || 32)));
    const perRow = unitsPerSide <= 16 ? unitsPerSide : Math.ceil(unitsPerSide / 2);
    const spacing = Math.min(30, 440 / perRow);
    const width = Math.min(files * 0.82, spacing - 2);
    const spawns: ScenarioDef['units'] = [];
    for (const [side, defKey] of [['a', defA], ['b', defB]] as const) {
      const def = UNITS[defKey];
      for (let i = 0; i < unitsPerSide; i++) {
        const row = Math.floor(i / perRow);
        const inRow = Math.min(perRow, unitsPerSide - row * perRow);
        const col = i - row * perRow;
        const x = (col - (inRow - 1) / 2) * spacing;
        const zAbs = separation / 2 + row * 48;
        spawns.push({
          def: defKey, side, x, z: side === 'a' ? zAbs : -zAbs,
          facing: side === 'a' ? 0 : Math.PI, plan: 'advance',
          formation: 'line', scale: menPerUnit / def.men,
          name: `SCALE ${side.toUpperCase()}${i + 1} ${def.name}`,
        });
      }
    }
    const sc: ScenarioDef = {
      id: 'scaling-bench', title: 'Scaling Bench (private)', year: 'bench',
      era: 'bench', factionA: 'Bench A', factionB: 'Bench B',
      commanderA: 'Bench', commanderB: 'Bench',
      bannerA: 'cross', bannerB: 'sun', colorA: 0xa52a22, colorB: 0x2e4a8a,
      terrain: 0, terrainKind: 'fields', weather: 'clear',
      fogDensity: 0.0016, sunAngle: 0.8,
      objective: { type: 'rout', textA: 'Scaling bench.', textB: 'Scaling bench.' },
      features: [], zones: [], aiNotes: 'Synthetic scaling bench; both advance.',
      signature: 'Exact units/side x men/unit, measured.',
      units: spawns,
    };
    G.menScale = 1;
    startBattle(sc, 'a', true, opts.seed ?? 7);
    // Pin frontage (deep growth): explicit width, men re-dressed on slots.
    for (const u of G.units) {
      u.width = width; u.slotsCache = null; u.slotsKey = '';
      const slots = formationSlots(u);
      const sin = Math.sin(u.facing), cos = Math.cos(u.facing);
      u.men.forEach((m, i) => {
        const sl = slots[i] || { x: 0, z: 0 }; m.slotX = sl.x; m.slotZ = sl.z;
        m.x = u.x + sl.x * cos - sl.z * sin;
        m.z = u.z + sl.x * sin + sl.z * cos;
        m.y = groundH(m.x, m.z);
      });
      u.revealed = true;
    }
    G.cam.x = 0; G.cam.z = 0; G.cam.dist = opts.camDist ?? 300;
    G.cam.pitch = 0.92; G.cam.yaw = 0; applyCamera();
    return {
      unitsPerSide, menPerUnit, defA, defB, perRow, spacing, width,
      files: Math.round(width / 0.82),
      ranks: Math.ceil(menPerUnit / Math.round(width / 0.82)),
      ...getState(),
    };
  },
  // Scaling bench: renderer memory + heap snapshot (additive).
  scalingInfo: () => ({
    calls: renderer.info.render.calls, tris: renderer.info.render.triangles,
    geometries: renderer.info.memory.geometries,
    textures: renderer.info.memory.textures,
    programs: renderer.info.programs?.length ?? null,
    heapMB: (performance as any).memory
      ? Math.round((performance as any).memory.usedJSHeapSize / 104857.6) / 10
      : null,
    men: G.units.reduce((s, u) => s + u.men.length, 0),
    alive: G.units.reduce((s, u) => s + aliveMen(u), 0),
    units: G.units.length, quality: G.quality, menScale: G.menScale,
    particles: G.particles.length, physBodies: G.physBodies.length,
  }),

  // Test arena + map format (lane R). Additive only.
  // startArena({a:'legionary', b:'knight', terrain:'hill', seed:7,
  //   side:'a'|'b'|'ai', formA, formB, sep/separation, scale, map})
  startArena: async (opts: any = {}) => {
    const map = opts.map
      ? (typeof opts.map === 'string' ? parseMap(opts.map, UNITS) : opts.map)
      : undefined;
    await startArena({ ...opts, map,
      separation: opts.separation ?? opts.sep });
    return { ...arenaState(), ...getState() };
  },
  arenaState: () => arenaState(),
  openArenaSetup: () => { openArenaSetup(); return true; },
  listUnitDefs: () => Object.keys(UNITS).sort(),
  // Map format: validate/export/import without starting a battle.
  validateMap: (json: any) => {
    let input = json;
    if (typeof json === 'string') {
      try { input = JSON.parse(json); }
      catch (e) { return { ok: false, errors: [(e as Error).message], warnings: [] }; }
    }
    const v = validateMap(input, UNITS);
    return { ok: v.ok, errors: v.errors, warnings: v.warnings };
  },
  exportMap: () => serializeMap(mapFromScenario(G.scenario)),
  arenaMapJson: (terrain: string = 'flat', separation = 100) =>
    serializeMap(arenaMap(
      (['flat', 'hill', 'woods', 'wall'].includes(terrain)
        ? terrain : 'flat') as any, separation)),
  arenaScenarioInfo: (opts: any = {}) => {
    const { opts: o, map, scenario } = arenaScenario(opts);
    return { opts: { ...o, map: o.map?.id ?? null }, mapId: map.id,
      units: scenario.units, features: scenario.features.length,
      height: scenario.heightProfile ?? null };
  },
};
