// main.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import { applyWeather, ensureRapier } from './battle';
import { buildPhysics } from './combat';
import { $, G, clamp } from './core';
import { updateHUD, updateSelPanel } from './hud';
import { wireInput } from './input';
import { wireUI } from './menu';
import { renderMen, updateBoxOverlay } from './render';
import { ALL_SCENARIOS } from './data/index';
import { applyCamera, buildFeature, buildSoldierMeshes, buildTerrain, buildTrees, camera, renderer, resize, scene } from './scene';
import { stepSim } from './sim';
import { attachUnitVisuals, createUnits } from './units';
import { refreshDeployPanel } from './deployment';
import * as THREE from 'three';
import './debug'; // side effect: installs window.__game QA API

export function loop(now: number) {
  requestAnimationFrame(loop);
  if (G.simming) return;
  const frameDt = Math.min(.1, (now-G.lastT)/1000);
  G.lastT = now;
  G.fpsCount++; G.fpsTime += frameDt;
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
  if (G.phase === 'battle' && !G.paused) {
    let simDt = frameDt * G.speedMul;
    const steps = Math.max(1, Math.ceil(simDt / (1/30)));
    const sub = simDt/steps;
    for (let i = 0; i < steps; i++) stepSim(sub);
  } else if (G.phase === 'menu' || G.phase === 'briefing') {
    // slow scenic orbit behind menu
    G.cam.yaw += frameDt*.03; G.cam.dist = 230; G.cam.x = 0; G.cam.z = 10; G.cam.pitch = .82;
    G.battleTime += frameDt;
  }
  applyCamera();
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
  // scenic backdrop: Vaslui valley behind the menu
  G.scenario = ALL_SCENARIOS.find(s => s.id==='vaslui')!;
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
