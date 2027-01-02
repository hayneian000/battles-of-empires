// main.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import { applyWeather, ensureRapier } from './battle';
import { buildPhysics } from './combat';
import { $, G, clamp } from './core';
import { updateHUD, updateSelPanel } from './hud';
import { wireInput } from './input';
import { wireUI } from './menu';
import { renderMen, updateBoxOverlay } from './render';
import { MENU_SCENARIOS } from './data/index';
import { applyCamera, buildFeature, buildSoldierMeshes, buildTerrain, buildTrees, camera, renderer, resize, scene } from './scene';
import { simClock, stepFixed } from './sim';
import { setInterpAlpha } from './contracts/timestep';
import { attachUnitVisuals, createUnits } from './units';
import { refreshDeployPanel } from './deployment';
import { updateBattleSound } from './battle-sound';
import * as THREE from 'three';
import './debug'; // side effect: installs window.__game QA API
import './debug-overlay'; // lane L: ?debug=1 / pause-toggle diagnostics (default off)
import './spike'; // determinism spike (?spike=1, default off) - lockstep feasibility

// === PURE FRAME TIMING BEGIN ===
// frameDt caps at 0.1s so a hitch cannot teleport the sim; fpsDt is
// the REAL frame interval. The FPS counter used to accumulate the
// capped frameDt, so it could never read below 10 fps (1 frame per
// capped 0.1s) no matter how slow the device actually was - a 4 fps
// slideshow reported "10 fps". lastT === 0 is the battle-start
// sentinel (battle.ts/deployment.ts): the raw interval is bogus
// (now - 0), so that frame credits the sim nothing (T1: no 0.1s
// burst before the player sees the field) and fps counts 0.1s. A negative
// raw interval (lastT seeded from performance.now() after the rAF
// timestamp) counts as 0 for fps; frameDt keeps its historical value.
export function frameTiming(now: number, lastT: number):
    { frameDt: number; fpsDt: number } {
  const raw = (now - lastT) / 1000;
  const frameDt = lastT === 0 ? 0 : Math.min(.1, raw);
  const fpsDt = lastT === 0 ? .1 : Math.max(0, raw);
  return { frameDt, fpsDt };
}
// === PURE FRAME TIMING END ===

export function loop(now: number) {
  requestAnimationFrame(loop);
  if (G.simming) return;
  const rawDt = G.lastT ? Math.max(0, (now-G.lastT)/1000) : 0;
  const { frameDt, fpsDt } = frameTiming(now, G.lastT);
  G.lastT = now;
  G.fpsCount++; G.fpsTime += fpsDt;
  if (G.fpsTime >= .5) { G.fps = Math.round(G.fpsCount/G.fpsTime); G.fpsCount = 0; G.fpsTime = 0;
    $('fps').textContent = `${G.fps} fps`; }
  // camera keys
  if (G.phase === 'battle' || G.phase === 'results' || G.phase === 'deployment') {
    const panSpeed = G.cam.dist * .85 * frameDt;
    const sin = Math.sin(G.cam.yaw), cos = Math.cos(G.cam.yaw);
    let mx = 0, mz = 0;
    if (G.keys.has('w') || G.keys.has('arrowup')) mz -= 1;
    if (G.keys.has('s') || G.keys.has('arrowdown')) mz += 1;
    if (G.keys.has('a') || G.keys.has('arrowleft')) mx -= 1;
    if (G.keys.has('d') || G.keys.has('arrowright')) mx += 1;
    if (mx || mz) {
      G.cam.x = clamp(G.cam.x + (mx*cos - mz*sin)*panSpeed, -235, 235);
      G.cam.z = clamp(G.cam.z + (mx*sin + mz*cos)*panSpeed, -175, 175);
    }
    if (G.keys.has('q')) G.cam.yaw += frameDt*1.5;
    if (G.keys.has('e')) G.cam.yaw -= frameDt*1.5;
  }
  if (G.phase === 'battle') {
    // Fixed 1/20 ticks via accumulator (contracts/timestep.ts): the
    // tick sequence matches simulate() at any fps/speed; rawDt is
    // tab-capped inside advance(), paused wall time is discarded
    // there. Render interpolates the sub-tick remainder (alpha)
    // without writing back into sim state; paused renders curr.
    simClock.advance(rawDt, G.speedMul, G.paused, () => stepFixed(1));
    if (!G.winner) setInterpAlpha(G.paused ? 1 : simClock.alpha);
  } else if (G.phase === 'menu' || G.phase === 'briefing') {
    // slow scenic orbit behind menu
    G.cam.yaw += frameDt*.03; G.cam.dist = 230; G.cam.x = 0; G.cam.z = 10; G.cam.pitch = .82;
    G.battleTime += frameDt;
  }
  if (G.phase !== 'battle' || G.paused) setInterpAlpha(1);
  applyCamera();
  updateBattleSound();
  const menuPhase = G.phase==='menu' || G.phase==='briefing';
  if (G.worldGroup && !menuPhase) { renderMen(); updateBoxOverlay(); G.smokeBank?.update(G.battleTime); }
  if (menuPhase && (G.frameCount++ % 6 !== 0)) return; // scenic backdrop at ~20fps, keep UI responsive
  G.hudTimer -= frameDt;
  if (G.hudTimer <= 0 && (G.phase==='battle' || G.phase==='results' || G.phase==='deployment')) {
    G.hudTimer = .3; updateHUD(); updateSelPanel();
  }
  // Deployment panel is sig-gated and cheap; refresh every frame so
  // selection changes show dig buttons immediately even when the
  // HUD timer (frameDt-capped) crawls on a slow device.
  if (G.phase === 'deployment') refreshDeployPanel();
  renderer.render(scene, camera);
}

// ============================================================ init
export async function init() {
  resize();
  wireUI();
  wireInput();
  void ensureRapier(); // menu is interactive while physics chunk loads
  // scenic backdrop: Calugareni bridge valley behind the menu
  // (a kept menu battle; archived battles do not front the menu)
  G.scenario = MENU_SCENARIOS.find(s => s.id==='calugareni')!;
  G.playerSide = 'a'; G.aiVsAi = false;
  G.worldGroup = new THREE.Group(); scene.add(G.worldGroup);
  applyWeather();
  buildTerrain(G.worldGroup);
  G.features = G.scenario.features.map(f => { const rt = buildFeature(f); G.worldGroup!.add(rt.group); return rt; });
  buildTrees(G.worldGroup);
  createUnits();
  const totalMen = G.units.reduce((s,u) => s+u.men.length, 0);
  buildSoldierMeshes(G.worldGroup, totalMen);
  attachUnitVisuals(G.worldGroup);
  buildPhysics();
  G.phase = 'menu';
  renderMen();
  requestAnimationFrame(loop);
}

void init();
