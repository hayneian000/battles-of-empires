// sim.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import { updateAI } from './ai';
import { fireGun, killSoldier, nearestEnemy, recycleGunQueueEntry, recycleParticle, recycleScheduledHit, releaseRocks, spawnParticles, updateFire, updateMeleeAndCharges, updatePhysics } from './combat';
import { G, clamp, type FeatureRT } from './core';
import { updateMorale } from './morale';
import { applySeparation, updateUnitMovement } from './movement';
import { checkObjectives } from './objectives';
import { updateSiegeSystems } from './siege';
import { groundH } from './terrain';
import { aliveMen } from './units';
import * as THREE from 'three';
import {
  FIXED_DT, FixedStepAccumulator, setInterpAlpha, snapshotCurrPos,
  snapshotPrevPos, snapshotPrevStored,
} from './contracts/timestep';

export const WALL_H = 5.4;

export const perfMs: Record<string, number> = {};

const flameCache = new WeakMap<FeatureRT, THREE.Object3D | null>();

export function perfMark(name: string, t0: number) { perfMs[name] = (perfMs[name]||0) + performance.now()-t0; return performance.now(); }

// The live loop's accumulator (main.ts) and the shared fixed stepper
// below are the only ways battle time advances: every tick is exactly
// FIXED_DT, so seed+orders determine the battle, not frame rate,
// speedMul or fast-forward (contracts/timestep.ts).
export const simClock = new FixedStepAccumulator();

export function resetSimClock() {
  simClock.reset();
  setInterpAlpha(1); // render curr exactly until ticks resume
}

function snapshotPrev() {
  for (const u of G.units) {
    snapshotPrevPos(u, u.x, 0, u.z, u.facing);
    for (const m of u.men) snapshotPrevPos(m, m.x, m.y, m.z);
    if (u.banner) snapshotPrevStored(u.banner, u.banner.position.x,
      u.banner.position.y, u.banner.position.z, u.banner.rotation.y);
    for (const gun of u.guns) snapshotPrevStored(gun.group,
      gun.group.position.x, gun.group.position.y, gun.group.position.z);
  }
  for (const p of G.particles) snapshotPrevPos(p, p.x, p.y, p.z);
  for (const pb of G.physBodies) snapshotPrevStored(pb, pb.mesh.position.x,
    pb.mesh.position.y, pb.mesh.position.z);
}

/** Run up to `count` fixed ticks, stopping at the winner (simulate()
 *  semantics, now also live). Snapshots prev-tick positions before
 *  the final tick for render interpolation. Returns false when the
 *  battle has ended, so the accumulator stops the batch. */
export function stepFixed(count: number, onStep?: () => void,
                          opts: { snapshot?: boolean } = {}): boolean {
  const snap = opts.snapshot !== false;
  for (let i = 0; i < count; i++) {
    if (G.winner) break;
    if (snap && i === count - 1) snapshotPrev();
    stepSim();
    if (snap && i === count - 1) snapshotCurrVisuals();
    onStep?.();
    if (G.winner) { setInterpAlpha(1); return false; }
  }
  return !G.winner;
}

// Post-tick curr for banner/gun/physics meshes (see timestep.ts).
function snapshotCurrVisuals() {
  for (const u of G.units) {
    if (u.banner) snapshotCurrPos(u.banner, u.banner.position.x,
      u.banner.position.y, u.banner.position.z, u.banner.rotation.y);
    for (const gun of u.guns) snapshotCurrPos(gun.group,
      gun.group.position.x, gun.group.position.y, gun.group.position.z);
  }
  for (const pb of G.physBodies) snapshotCurrPos(pb, pb.mesh.position.x,
    pb.mesh.position.y, pb.mesh.position.z);
}

export function stepSim() {
  const dt = FIXED_DT;
  let _pt = performance.now();
  if (G.phase !== 'battle' && G.phase !== 'results') return;
  G.battleTime += dt;
  // ambush / hidden reveal by proximity
  for (const u of G.units) {
    if (u.hidden && !u.revealed) {
      const e = nearestEnemy(u, G.scenario.weather==='fog' ? 72 : 58, false);
      if (e && e.side !== u.side) { u.revealed = true; if (u.plan==='ambush') G.ambushSprung = true; }
    }
  }
  // Posada rockfalls auto-release when column under them and ambush sprung
  if (G.scenario.id === 'posada' && G.ambushSprung) {
    for (const f of G.features) {
      if (f.def.tag !== 'rocks' || f.destroyed) continue;
      const under = G.units.some(u => u.side==='b' && u.state!=='destroyed' &&
        Math.abs(u.x-f.def.x) < 46 && Math.abs(u.z-f.def.z) < 26);
      if (under) releaseRocks(f);
    }
  }
  _pt = perfMark('pre', _pt);
  for (const u of G.units) { updateAI(u, dt); updateMorale(u, dt); }
  _pt = perfMark('aiMorale', _pt);
  for (const u of G.units) updateUnitMovement(u, dt);
  _pt = perfMark('movement', _pt);
  G.sepAcc += dt; if (G.sepAcc >= .1) { applySeparation(G.sepAcc); G.sepAcc = 0; }
  _pt = perfMark('separation', _pt);
  for (const u of G.units) updateFire(u, dt);
  _pt = perfMark('fire', _pt);
  updateMeleeAndCharges(dt);
  _pt = perfMark('melee', _pt);
  // scheduled missile hits (reverse order = RNG draw order, preserved;
  // retired entries recycle to combat's pools, survivors compact)
  for (let i = G.scheduledHits.length-1; i >= 0; i--) {
    const h = G.scheduledHits[i];
    if (G.battleTime >= h.at) {
      if (h.soldier.alive && G.rng() < h.killChance) killSoldier(h.soldier, h.shooter);
      h.at = Infinity; // retire sentinel
    }
  }
  {
    let w = 0;
    for (let r = 0; r < G.scheduledHits.length; r++) {
      const h = G.scheduledHits[r];
      if (h.at === Infinity) { recycleScheduledHit(h); continue; }
      G.scheduledHits[w++] = h;
    }
    G.scheduledHits.length = w;
  }
  for (let i = G.gunQueue.length-1; i >= 0; i--) {
    const q = G.gunQueue[i];
    if (G.battleTime >= q.at) {
      if (aliveMen(q.unit) > 2 && q.target.state !== 'destroyed') fireGun(q.unit, q.gun, q.target);
      q.at = Infinity;
    }
  }
  {
    let w = 0;
    for (let r = 0; r < G.gunQueue.length; r++) {
      const q = G.gunQueue[r];
      if (q.at === Infinity) { recycleGunQueueEntry(q); continue; }
      G.gunQueue[w++] = q;
    }
    G.gunQueue.length = w;
  }
  updatePhysics(dt);
  _pt = perfMark('physics', _pt);
  // dead men fall / fling. deadT (the tip-over animation) caps at 1, but
  // fling integration runs until the body actually reaches the ground:
  // stopping at deadT=1 froze artillery-flung men mid-air.
  for (const u of G.units) for (const m of u.men) {
    if (m.alive || m.deadT <= 0) continue;
    if (m.deadT >= 1 && m.flingX === 0 && m.flingY === 0 && m.flingZ === 0) continue; // settled corpse
    if (m.deadT < 1) m.deadT = Math.min(1, m.deadT + dt*2.4);
    if (m.flingY !== 0 || m.flingX !== 0 || m.flingZ !== 0) {
      m.x += m.flingX*dt; m.z += m.flingZ*dt; m.y += m.flingY*dt;
      m.flingY -= 9.8*dt;
      const gy = groundH(m.x,m.z);
      if (m.y <= gy) { m.y = gy; m.flingX = m.flingZ = m.flingY = 0; }
    }
  }
  // particles (forward compaction preserves order; dead recycle)
  {
    let w = 0;
    for (let r = 0; r < G.particles.length; r++) {
      const p = G.particles[r];
      p.life -= dt;
      if (p.life <= 0) { recycleParticle(p); continue; }
      if (p.kind === 4 || p.kind === 3) p.vy -= 9.8*dt*(p.kind===4?1:.12); // arrows arc, tracers flatter
      else { p.vx += dt*.55; p.vy += dt*(p.kind===0?.34:.22); p.vx *= (1-dt*.22); p.vz *= (1-dt*.22); }
      p.x += p.vx*dt; p.y += p.vy*dt; p.z += p.vz*dt;
      G.particles[w++] = p;
    }
    G.particles.length = w;
  }
  // campfire flames flicker + smoke (flame node cached; getObjectByName
  // walked the feature subtree every tick)
  for (const f of G.features) if (f.def.kind==='campfire' && !f.destroyed) {
    let flame = flameCache.get(f);
    if (flame === undefined) {
      flame = f.group.getObjectByName('flame') || null;
      flameCache.set(f, flame);
    }
    if (flame) flame.scale.set(1+Math.sin(G.battleTime*11+f.def.x)*.18, 1+Math.sin(G.battleTime*13+f.def.z)*.25, 1);
    if (G.rng() < dt*2.2) spawnParticles(f.def.x, groundH(f.def.x,f.def.z)+2.2, f.def.z, 1, 0, .4, 1.3, 2.6);
  }
  {
    let w = 0;
    for (let r = 0; r < G.markers.length; r++) {
      const mk = G.markers[r];
      mk.life -= dt;
      mk.mesh.scale.multiplyScalar(1+dt*1.4);
      (mk.mesh.material as THREE.MeshBasicMaterial).opacity = clamp(mk.life,0,1);
      if (mk.life <= 0) { G.worldGroup?.remove(mk.mesh); continue; }
      G.markers[w++] = mk;
    }
    G.markers.length = w;
  }
  for (let i = G.pendingOrders.length-1; i >= 0; i--)
    if (G.battleTime >= G.pendingOrders[i].at) { const po = G.pendingOrders.splice(i,1)[0]; po.run(); }
  updateSiegeSystems(dt);
  checkObjectives(dt);
  perfMark('rest', _pt);
}
