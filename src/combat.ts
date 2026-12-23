// combat.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import {
  chargeBurstFactor, chargeBurstThrough, chargeImpact, chargeStallAllowance,
  flankPressureRate, formationRanks, gaussian, hedgePowerFactor, laneCasualtyPool, meleeContactMen, meleePushFactor, resolveMusketShot, squareFaceIndex,
} from './ballistics';
import { G, angDiff, clamp, traitMods, type FeatureRT, type Gun, type PhysBody, type Soldier, type Unit } from './core';
import { ARTILLERY, WEAPONS, bracedFormation } from './data/weapons/index';
import { arcHeightFor, spawnTrail, trailJitter, trailProfileFor } from './art/trails';
import { emitSound, emitToast } from './contracts/events';
import { unitContactInfo } from './movement';
import { MAT, box, treePlan } from './scene';
import { WALL_H } from './sim';
import { HEDGE, Surface, distToSegment, groundH, slopeAlong, terrainField } from './terrain';
import {
  chargeBurstAllowed, chargeGroundFactor, chargeSlopeFactor, hedgeChargeBlocked,
  hedgeCoverFor,
  exposureRead, isCrossingSurface, isImpassableSample, meleeHeightFactor,
  missileQualityHeightFactor, missileRangeFactor, sampleAt,
  surfaceMeleeFactor, type ExposureRead,
} from './terrain-combat';
import { aliveMen, formationSlots, isConcealed, spottingRangeFor, unitWidth, visibilityRange } from './units';
import * as THREE from 'three';

// ---- physics world ----
export function buildPhysics() {
  if (!G.RAPIER) { G.rapierWorld = null; return; }
  G.rapierWorld = new G.RAPIER.World({ x: 0, y: -9.81, z: 0 });
  G.rapierWorld.timestep = 1/60;
  // terrain trimesh (coarser than render mesh)
  const SX = 88, SZ = 68, W = 520, D = 400;
  const verts = new Float32Array((SX+1)*(SZ+1)*3);
  let vi = 0;
  for (let j = 0; j <= SZ; j++) for (let i = 0; i <= SX; i++) {
    const x = -W/2 + (i/SX)*W, z = -D/2 + (j/SZ)*D;
    verts[vi++] = x; verts[vi++] = groundH(x,z); verts[vi++] = z;
  }
  const idx: number[] = [];
  for (let j = 0; j < SZ; j++) for (let i = 0; i < SX; i++) {
    const a = j*(SX+1)+i, b = a+1, c = a+SX+1, d = c+1;
    idx.push(a,c,b, b,c,d);
  }
  const groundBody = G.rapierWorld.createRigidBody(G.RAPIER.RigidBodyDesc.fixed());
  G.rapierWorld.createCollider(
    G.RAPIER.ColliderDesc.trimesh(verts, new Uint32Array(idx)).setRestitution(.45).setFriction(.65), groundBody);
  // feature colliders
  for (const f of G.scenario.features) {
    const y = groundH(f.x, f.z);
    let h = 0;
    if (f.kind==='wall') h = 5.2; else if (f.kind==='building') h = 6; else if (f.kind==='tower') h = 11;
    else if (f.kind==='gate') h = 6; else if (f.kind==='tent') h = 4; else if (f.kind==='fence') h = 1.4;
    else if (f.kind==='hedge') h = HEDGE.coverH;
    else if (f.kind==='redoubt') h = 3; else if (f.kind==='trench') h = 1.8; else if (f.kind==='supply') h = 2.4;
    if (!h) continue;
    const body = G.rapierWorld.createRigidBody(G.RAPIER.RigidBodyDesc.fixed().setTranslation(f.x, y+h/2, f.z)
      .setRotation({ x: 0, y: Math.sin((f.rot||0)/2), z: 0, w: Math.cos((f.rot||0)/2) }));
    G.rapierWorld.createCollider(
      G.RAPIER.ColliderDesc.cuboid(Math.max(.4,f.w/2), h/2, Math.max(.4,f.d/2)).setRestitution(.35).setFriction(.7), body);
  }
  // tree trunk colliders (subset for perf; radius by species, Lane C:
  // oak .35 stops round shot, coppice stems .16 mostly do not)
  G.trees.forEach((t, i) => {
    if (i % 3 !== 0) return;
    const body = G.rapierWorld!.createRigidBody(G.RAPIER.RigidBodyDesc.fixed().setTranslation(t.x, groundH(t.x,t.z)+2.5, t.z));
    G.rapierWorld!.createCollider(
      G.RAPIER.ColliderDesc.cylinder(2.5, treePlan[i]?.trunkR ?? .32).setRestitution(.3), body);
  });
}

// ============================================================ combat helpers
export function killSoldier(m: Soldier, shooter: Unit | null, fling = 0) {
  if (!m.alive) return;
  m.alive = false; m.deadT = 0.0001;
  m.deadFacing = m.unit.facing; // frozen: body/horse never rotate with the unit again
  if (fling > 0) {
    const a = G.rng()*Math.PI*2;
    m.flingX = Math.cos(a)*fling; m.flingZ = Math.sin(a)*fling; m.flingY = fling*.55;
  }
  const u = m.unit;
  u.casualties++; u.recentCas++;
  if (shooter) shooter.kills++;
  if (u.def.general && aliveMen(u) <= Math.max(2, u.initial*0.25) && !u.generalDead) {
    u.generalDead = true;
    const mine = u.side === G.playerSide;
    emitToast(`${u.name} has fallen! ${mine ? 'Your' : 'The enemy'} army is shaken.`, mine ? 'bad' : 'good');
    emitSound({ kind: 'bugle', good: !mine });
    for (const f of G.units) if (f.side === u.side && f.state !== 'destroyed') f.morale -= 13;
    if (G.scenario.id === 'targoviste' && u.side === 'b') { G.sultanTentStruck = true; G.raidScore += 3; }
  }
  if (aliveMen(u) === 0) { u.state = 'destroyed'; if (u.banner) u.banner.visible = false; }
}

export function effectiveFormation(u: Unit): string {
  // No instant square/testudo bonus on click: formation must actually form.
  if ((u.formation==='square'||u.formation==='schiltron'||u.formation==='testudo'||u.formation==='shieldwall') &&
      G.battleTime < u.formationReadyAt) return 'line';
  return u.formation;
}

export function setFormation(u: Unit, f: string) {
  if (u.formation === f) return;
  u.formation = f;
  u.formationReadyAt = G.battleTime + (f==='square' ? 7 : f==='schiltron' ? 6 : f==='testudo' || f==='shieldwall' ? 5 : 2.5);
  u.slotsKey = '';
}

export interface CoverDetail extends ExposureRead {
  /** Works/formation cover floor (pre-exposure-model field, kept for
   *  HUD/debug consumers): max of feature and formation cover. */
  otherCover: number;
}

const FEATURE_COVER_NAME: Record<string, string> = {
  wall: 'Wall', building: 'Building', tower: 'Tower', trench: 'Trench',
  redoubt: 'Redoubt', fence: 'Fence', stakes: 'Stakes', tent: 'Camp',
  hedge: 'Hedge',
  supply: 'Supply wagons',
};

/** Exposure-model cover (Terrain Lane F, spec s3.5): ray-march
 *  exposure over the bake (crest dead ground, hull-down gradient,
 *  canopy depth, coverHeight works) with feature works as a cover
 *  floor and formation multiplying exposure. Replaces the old
 *  cover max(): cover now accumulates and names its source. */
export function coverDetailFor(target: Unit, fromX: number, fromZ: number,
                               arc = 0): CoverDetail {
  let featureCover = 0, featureName: string | undefined;
  const mx = (target.x+fromX)/2, mz = (target.z+fromZ)/2;
  const destroyed: FeatureRT[] = [];
  for (const f of G.features) {
    const d = f.def;
    if (f.destroyed) { destroyed.push(f); continue; }
    const nearTarget = Math.abs(target.x-d.x) < d.w/2+7 && Math.abs(target.z-d.z) < d.d/2+7;
    const between = Math.abs(mx-d.x) < d.w/2+3 && Math.abs(mz-d.z) < d.d/2+3;
    if (!nearTarget && !between) continue;
    // directional: a wall only covers you from the side it stands on
    if ((d.kind==='wall'||d.kind==='building'||d.kind==='tower'||d.kind==='fence'||d.kind==='stakes'||d.kind==='trench'||d.kind==='redoubt') && nearTarget && !between) {
      const dot = (d.x-target.x)*(fromX-target.x) + (d.z-target.z)*(fromZ-target.z);
      if (dot <= 0) continue;
    }
    let c = 0;
    if (d.kind === 'wall' || d.kind === 'building' || d.kind === 'tower') c = .62;
    else if (d.kind === 'trench' || d.kind === 'redoubt') c = nearTarget ? .68 : .25;
    else if (d.kind === 'fence' || d.kind === 'stakes') c = .34;
    else if (d.kind === 'tent' || d.kind === 'supply') c = .3;
    // woods: no flat feature cover - canopy integral in exposureRead
    if (c > featureCover) {
      featureCover = c;
      featureName = FEATURE_COVER_NAME[d.kind] ?? 'Works';
    }
  }
  // Hedge cover (spec s3.4) from the bake bank cells, directional:
  // only when the hedge stands between shooter and a tucked target.
  const hedgeCover = hedgeCoverFor(terrainField(),
    target.x, target.z, fromX, fromZ);
  if (hedgeCover > featureCover) {
    featureCover = hedgeCover;
    featureName = FEATURE_COVER_NAME.hedge;
  }
  // frontal shield formations multiply exposure (spec s3.5)
  const toShooter = Math.atan2(fromX-target.x, -(fromZ-target.z));
  const frontal = Math.abs(angDiff(toShooter, target.facing)) < 1.0;
  let formationCover = 0, formationName: string | undefined;
  if (frontal && effectiveFormation(target) === 'testudo') {
    formationCover = .78; formationName = 'Testudo';
  } else if (frontal && effectiveFormation(target) === 'shieldwall') {
    formationCover = .5; formationName = 'Shieldwall';
  }
  if (target.formation === 'loose' && formationCover < .22) {
    formationCover = .22; formationName = 'Loose order';
  }
  const shooterUnit = G.units.find(u2 =>
    Math.abs(u2.x-fromX) < 1 && Math.abs(u2.z-fromZ) < 1);
  if (target.onWall && !shooterUnit?.onWall && frontal
      && featureCover < .55) {
    featureCover = .55; featureName = 'Parapet';
  }
  const read = exposureRead(terrainField(), target.x, target.z, fromX, fromZ, {
    frontage: Math.min(64, unitWidth(target)),
    facing: target.facing,
    eyeH: 1.7 + (shooterUnit?.onWall ? WALL_H : 0),
    targetH: 1.7 + (target.onWall ? WALL_H : 0),
    arc, featureCover, featureName, formationCover, formationName,
    square: effectiveFormation(target) === 'square',
    // Destroyed works leave rubble, not cover: their bake coverHeight
    // stamp must not keep stopping shot (ghost fence/wall).
    ignoreCoverAt: destroyed.length ? (x, z) => destroyed.some(f => {
      const d = f.def, rot = d.rot || 0;
      const dx = x - d.x, dz = z - d.z;
      const lx = dx * Math.cos(-rot) - dz * Math.sin(-rot);
      const lz = dx * Math.sin(-rot) + dz * Math.cos(-rot);
      return Math.abs(lx) < d.w/2 + 1 && Math.abs(lz) < d.d/2 + 1;
    }) : undefined,
  });
  return { ...read, otherCover: Math.max(featureCover, formationCover) };
}

export function coverFor(target: Unit, fromX: number, fromZ: number,
                         arc = 0): number {
  return coverDetailFor(target, fromX, fromZ, arc).cover;
}

/** Eye-level LOS ray-march over height + coverHeight + canopy
 *  (spec s3.5). The old tolerant rule (terrain > sightline + 2.2m)
 *  let flat fire shoot through crests; targeting now gates on
 *  exposure (coverDetailFor.canTargetFlat), this is pure sight. */
// Exposure reads cached per shooter/target pair at 2Hz (spec s5):
// fire-control gates run per tick while reload is ready, the ray
// march must not. Invalidated early if the target moved >6m.
const exposureCache = new WeakMap<Unit, Map<Unit,
  { at: number; x: number; z: number; arc: number; read: CoverDetail }>>();
function cachedCoverDetailFor(u: Unit, target: Unit, arc: number):
    CoverDetail {
  let byTarget = exposureCache.get(u);
  if (!byTarget) { byTarget = new Map(); exposureCache.set(u, byTarget); }
  const hit = byTarget.get(target);
  if (hit && hit.arc === arc && G.battleTime - hit.at < 0.5
      && Math.hypot(target.x - hit.x, target.z - hit.z) < 6)
    return hit.read;
  const read = coverDetailFor(target, u.x, u.z, arc);
  byTarget.set(target, { at: G.battleTime, x: target.x, z: target.z, arc, read });
  return read;
}

export function hasLOS(x1:number,z1:number,x2:number,z2:number): boolean {
  if (!terrainField().losClear(x1, z1, x2, z2, 1.7, 1.7)) return false;
  for (const f of G.features) {
    if (f.destroyed) continue;
    if ((f.def.kind==='building'||f.def.kind==='tower') &&
        distToSegment(f.def.x, f.def.z, x1, z1, x2, z2) < Math.max(f.def.w,f.def.d)*.42) return false;
  }
  return true;
}

export function nearestEnemy(u: Unit, maxDist: number, visibleOnly = true): Unit | null {
  let best: Unit | null = null, bd = maxDist;
  for (const e of G.units) {
    if (e.side === u.side || e.state === 'destroyed' || e.state === 'escaped') continue;
    if (visibleOnly && e.hidden && !e.revealed) continue;
    const d = Math.hypot(e.x-u.x, e.z-u.z);
    if (visibleOnly && isConcealed(e) && d > spottingRangeFor(e)) continue;
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}

export function spawnParticles(x:number,y:number,z:number,n:number,kind:number,spread=1,up=1.4,life=2.2) {
  for (let i = 0; i < n; i++) {
    if (G.particles.length > 8800) return;
    G.particles.push({ x: x+(G.rng()-.5)*spread*2, y: y+(G.rng()-.5)*.5, z: z+(G.rng()-.5)*spread*2,
      vx: (G.rng()-.5)*1.6 + .55, vy: G.rng()*up, vz: (G.rng()-.5)*1.6 + .22,
      life: life*(0.6+G.rng()*.8), maxLife: life, size: 1, kind });
  }
}

// ============================================================ missile fire
// Trail ribbons (art/trails.ts) read battle time through this one getter;
// allocated once, never per arrow.
const trailClock = () => G.battleTime;

export function fireVolley(u: Unit, target: Unit) {
  const wkey = u.def.missile!;
  const w = WEAPONS[wkey];
  const shooters = u.men.filter(m => m.alive);
  let frac = u.formation === 'loose' ? .95 : u.formation==='square' ? .27 : u.formation==='column' ? .4 : u.def.mounted ? .8 : .68;
  const platoon = u.fireDrill === 'platoon' && w.smoke > 0;
  if (platoon) frac *= .5; // platoons ripple: half the men, three times as often
  const nShoot = Math.max(3, Math.floor(shooters.length * frac));
  const targetsAll: Soldier[] = [];
  for (const e of G.units) {
    if (e.state === 'destroyed') continue;
    if (e.side === u.side) {
      // friendly troops inside the beaten zone are at real risk
      if (e !== u && Math.hypot(e.x-target.x, e.z-target.z) < 12)
        targetsAll.push(...e.men.filter(m => m.alive && G.rng() < .3));
      continue;
    }
    if (Math.hypot(e.x-target.x, e.z-target.z) < 26) targetsAll.push(...e.men.filter(m => m.alive));
  }
  if (!targetsAll.length) return;
  const manTargets = targetsAll.map(m => ({ x: m.x, y: m.y, z: m.z, alive: true }));
  // Exposure model (Lane F): casualties scale by ray-march exposure;
  // arcing fire arcs over crest/works but falls through crowns, and
  // dead-ground targets take arcing fire at half quality (s3.1).
  const coverDetail = coverDetailFor(target, u.x, u.z, w.arc);
  const cover = coverDetail.cover;
  const range = Math.hypot(u.x-target.x, u.z-target.z);
  let quality = u.def.quality / w.sigma * (traitMods(u.side).missileQuality || 1);
  if (G.smokeBank) quality *= clamp(1 - G.smokeBank.densityAt(new THREE.Vector3((u.x+target.x)/2, groundH(u.x,u.z)+2, (u.z+target.z)/2), G.battleTime) * .16, .55, 1);
  if (u.side !== G.playerSide && !G.aiVsAi) quality *= G.difficulty==='hard' ? 1.15 : G.difficulty==='easy' ? .8 : 1;
  if (G.scenario.weather === 'fog') quality *= .68;
  if (G.scenario.weather === 'night') quality *= .6;
  if (u.speedNow > .6) quality *= .62;
  const heightAdv = groundH(u.x,u.z) + (u.onWall?WALL_H:0) - groundH(target.x,target.z) - (target.onWall?WALL_H:0);
  quality *= missileQualityHeightFactor(heightAdv) * coverDetail.qualityFactor;
  const travel = range / w.speed;
  // Arrow-trail bundle density: every shooter looses a visible trail up to
  // a per-volley cap (halved on low quality, slightly wider to stay legible
  // at lower resolution). Visual only; no sim RNG is consumed.
  const trailProfile = trailProfileFor(wkey);
  const trailStride = Math.max(1, Math.ceil(nShoot / (G.quality === 'low' ? 22 : 44)));
  const trailWidthScale = G.quality === 'low' ? 1.15 : 1;
  let hits = 0;
  for (let s = 0; s < nShoot; s++) {
    const shooter = shooters[Math.floor(s * shooters.length / nShoot)];
    if (w.smoke > 0 && G.rng() < .07) continue; // misfire
    if (cover > 0 && G.rng() < cover) continue; // cover absorbs (arc split above)
    const aim = targetsAll[Math.floor(G.rng()*targetsAll.length)];
    const idx = resolveMusketShot(shooter.x, shooter.y+1.45, shooter.z,
      aim.x, aim.y+1.02, aim.z, manTargets, quality, u.fatigue, G.rng);
    if (idx >= 0 && manTargets[idx].alive) {
      manTargets[idx].alive = false; hits++;
      const victim = targetsAll[idx];
      const toShooter = Math.atan2(u.x-victim.unit.x, -(u.z-victim.unit.z));
      const frontal = Math.abs(angDiff(toShooter, victim.unit.facing)) < 1.1;
      let killChance = w.penetration * (1 - victim.unit.def.armor*.72) *
        (1 - victim.unit.def.shield * (frontal ? .52 : .14));
      if (effectiveFormation(victim.unit) === 'testudo' && frontal) killChance *= .6; // capped stack ~87% total, not 94%
      killChance = clamp(killChance * .78, .03, .92);
      G.scheduledHits.push({ at: G.battleTime + travel*(0.85+G.rng()*.3) + (G.rng()<.06 ? 1.5+G.rng()*2.5 : G.rng()*.7), soldier: victim, shooter: u, killChance });
    }
    // tracer / arrow visual
    if (w.smoke > 0) {
      if (s % 3 === 0) {
        const dx = aim.x-shooter.x, dz = aim.z-shooter.z;
        G.particles.push({ x: shooter.x, y: shooter.y+1.5, z: shooter.z,
          vx: dx/travel, vy: (aim.y+1-shooter.y-1.5)/travel, vz: dz/travel,
          life: travel, maxLife: travel, size: .4, kind: 3 });
      }
    } else if (s % trailStride === 0 && G.worldGroup) {
      // Dark arcing trail ribbon per arrow: dense bundle, origin and
      // target legible, ghost arc persists, fades after impact.
      const [lat, heightMul, delay] = trailJitter(u.id * 100003 + s * 97 +
        Math.floor(G.battleTime * 2) * 131);
      const dx = aim.x-shooter.x, dz = aim.z-shooter.z;
      const dh = Math.hypot(dx, dz) || 1;
      spawnTrail(G.worldGroup, trailClock, trailProfile, trailWidthScale,
        shooter.x, shooter.y+1.5, shooter.z,
        aim.x - dz/dh*lat, aim.y+.9, aim.z + dx/dh*lat,
        arcHeightFor(w.arc, range, trailProfile) * heightMul, travel, delay);
    }
  }
  u.ammo -= platoon ? 1/3 : 1;
  u.reload = w.reload * (traitMods(u.side).reloadMult || 1) * (platoon ? .34 : 1) * (1 + u.fatigue*.006) / clamp(u.def.quality,.7,1.3) * (0.92+G.rng()*.16);
  u.lastFiredAt = G.battleTime; u.volleyAt = G.battleTime;
  u.revealed = true;
  G.stats.shotsFired += nShoot;
  if (w.smoke > 0) {
    const fx = u.x + Math.sin(u.facing)*4, fz = u.z - Math.cos(u.facing)*4;
    if (G.smokeBank) {
      // Footage gap #8: one small puff per SHOOTER at his own muzzle, so
      // the bank's continuity comes from the front rank itself (and gaps
      // show where men have fallen). Same shooter sampling as the firing
      // loop above; ~1 in 14 skipped as misfires (hash, no extra rng
      // draws, so sim randomness is unchanged). Platoon fire halves
      // nShoot, so its bank is half as dense and ripples, as it should.
      const dir = new THREE.Vector3(Math.sin(u.facing), .04, -Math.cos(u.facing));
      const fwdX = Math.sin(u.facing), fwdZ = -Math.cos(u.facing);
      for (let s = 0; s < nShoot; s++) {
        if ((s * 37 + u.id * 11) % 14 === 0) continue; // misfire: no puff
        const shooter = shooters[Math.floor(s * shooters.length / nShoot)];
        const muzzle = new THREE.Vector3(
          shooter.x + fwdX * .95, shooter.y + 1.5, shooter.z + fwdZ * .95);
        if (u.def.missile === 'rifle1877') G.smokeBank.rifleShot1877(G.battleTime, muzzle, dir);
        else G.smokeBank.musketShot(G.battleTime, muzzle, dir);
      }
    }
    spawnParticles(fx, groundH(fx,fz)+1.5, fz, 10, 2, unitWidth(u)*.4, .4, .22); // muzzle flash
  }
  const camD = Math.hypot(u.x-G.cam.x, u.z-G.cam.z);
  const vol = clamp(1.15 - camD/260, .06, .95);
  if (w.smoke > 0) emitSound({ kind: 'volley', volume: vol, muskets: nShoot });
  else if (wkey === 'bow' || wkey === 'compositeBow') emitSound({ kind: 'thud', volume: vol*.25 });
  if (G.scenario.id === 'targoviste') G.alarm = Math.min(100, G.alarm + (w.smoke>0 ? 9 : 3));
  if (u.hidden) u.revealed = true;
  void hits;
}

export function spawnPhysBody(kind: string, mesh: THREE.Object3D, x:number,y:number,z:number,
                       vx:number,vy:number,vz:number, radius:number, mass:number,
                       restitution:number, unit: Unit | null, angularDamping = .45): PhysBody | null {
  if (!G.rapierWorld || !G.worldGroup) return null;
  const body = G.rapierWorld.createRigidBody(
    G.RAPIER.RigidBodyDesc.dynamic().setTranslation(x,y,z).setLinvel(vx,vy,vz)
      .setCcdEnabled(true).setAngularDamping(angularDamping).setLinearDamping(kind==='pellet'?.02:.008));
  const collider = kind === 'log'
    ? G.RAPIER.ColliderDesc.cylinder(3.2,.42)
    : G.RAPIER.ColliderDesc.ball(radius);
  G.rapierWorld.createCollider(collider.setMass(mass).setRestitution(restitution).setFriction(.62)
    .setRestitutionCombineRule(G.RAPIER.CoefficientCombineRule.Max), body);
  mesh.position.set(x,y,z);
  G.worldGroup.add(mesh);
  const pb: PhysBody = { body, mesh, kind, unit, life: kind==='debris' ? 7 : 16, radius, pierced: 0, hitSet: new Set() };
  G.physBodies.push(pb);
  return pb;
}

export const ballGeo = new THREE.SphereGeometry(.21, 10, 8);

export const pelletGeo = new THREE.SphereGeometry(.07, 6, 5);

export const boltGeo = new THREE.CylinderGeometry(.05,.02,1.7,6);

export function fireGun(u: Unit, gun: Gun, target: Unit) {
  const art = ARTILLERY[u.def.artillery!];
  const gx = gun.x, gz = gun.z, gy = groundH(gx,gz) + 1.25;
  const range = Math.hypot(target.x-gx, target.z-gz);
  const canister = u.artilleryMode === 'canister' && art.canisterRange > 0 && range < art.canisterRange*1.25;
  const aimX = target.x + (G.rng()-.5)*7, aimZ = target.z + (G.rng()-.5)*7;
  const dx = aimX-gx, dz = aimZ-gz;
  const dh = Math.hypot(dx,dz) || 1;
  const dy = groundH(aimX,aimZ) + 1 - gy;
  gun.recoil = 1;
  G.stats.cannonFired++;
  const camD = Math.hypot(gx-G.cam.x, gz-G.cam.z);
  emitSound({ kind: 'cannon', volume: clamp(1.2 - camD/320, .1, 1) });
  if (G.smokeBank && !art.bolt) G.smokeBank.cannonShot(G.battleTime,
    new THREE.Vector3(gx + dx/dh*2.4, gy, gz + dz/dh*2.4), new THREE.Vector3(dx/dh, .05, dz/dh));
  else spawnParticles(gx + dx/dh*2, gy, gz + dz/dh*2, 2, 0, 1.7, 1.9, 13);
  spawnParticles(gx + dx/dh*2, gy, gz + dz/dh*2, 6, 2, .8, .5, .2);
  if (G.scenario.id === 'targoviste') G.alarm = Math.min(100, G.alarm + 14);
  if (canister) {
    const speed = 165;
    for (let i = 0; i < 26; i++) {
      const lat = gaussian(G.rng) * .061, vert = gaussian(G.rng) * .05; // ~3.5deg sigma
      const px = -dz/dh, pz = dx/dh;
      const vx = (dx/dh + px*lat) * speed, vz = (dz/dh + pz*lat) * speed;
      const vy = (dy/dh + vert + .012) * speed;
      const mesh = new THREE.Mesh(pelletGeo, MAT.iron);
      spawnPhysBody('pellet', mesh, gx+dx/dh*2, gy, gz+dz/dh*2, vx, vy, vz, .09, .12, .18, u, .2);
    }
    return;
  }
  const speed = art.speed * (0.96 + G.rng()*.08);
  // solve elevation for range with gravity (low arc), add spread
  const g = 9.81;
  const disc = Math.max(0, speed**4 - g*(g*dh*dh + 2*dy*speed*speed));
  let elev = Math.atan((speed*speed - Math.sqrt(disc)) / (g*dh));
  elev += gaussian(G.rng) * (art.bolt ? .006 : .011);
  const latSpread = gaussian(G.rng) * (art.bolt ? .005 : .009);
  const px = -dz/dh, pz = dx/dh;
  const vh = Math.cos(elev)*speed;
  const vx = (dx/dh + px*latSpread) * vh, vz = (dz/dh + pz*latSpread) * vh;
  const vy = Math.sin(elev)*speed;
  if (art.bolt) {
    const mesh = new THREE.Mesh(boltGeo, MAT.woodDark);
    mesh.castShadow = true;
    spawnPhysBody('bolt', mesh, gx+dx/dh*2, gy+.3, gz+dz/dh*2, vx, vy, vz, .16, 2.2, .12, u, .1);
    // one thick dark trail so the bolt reads map-wide, matching its
    // solved elevation (apex from vy) and time to the aim point
    if (G.worldGroup) spawnTrail(G.worldGroup, trailClock, trailProfileFor('bolt'),
      G.quality === 'low' ? 1.15 : 1,
      gx+dx/dh*2, gy+.3, gz+dz/dh*2, aimX, groundH(aimX,aimZ)+1, aimZ,
      Math.min(30, vy*vy/(2*g)), dh/Math.max(vh, 1), 0);
  } else {
    const mesh = new THREE.Mesh(ballGeo, MAT.iron);
    mesh.castShadow = true;
    const r = u.def.artillery === 'bombard' ? .34 : .21;
    mesh.scale.setScalar(r/.21);
    spawnPhysBody('ball', mesh, gx+dx/dh*2.2, gy, gz+dz/dh*2.2, vx, vy, vz, r, 7, .45, u, .45);
  }
}

export function releaseRocks(feature: FeatureRT) {
  if (feature.destroyed) return;
  feature.destroyed = true;
  const dirX = feature.def.x > 0 ? -1 : 1;
  for (let i = 0; i < 7; i++) {
    const x = feature.def.x + (G.rng()-.5)*8, z = feature.def.z + (G.rng()-.5)*8;
    const mesh = new THREE.Mesh(new THREE.DodecahedronGeometry(.75+G.rng()*.8, 0), MAT.rock);
    mesh.castShadow = true;
    spawnPhysBody('rock', mesh, x, groundH(x,z)+2.2, z, dirX*(2.5+G.rng()*2.5), 0, (G.rng()-.5)*3, .95, 260, .32, null, .25);
  }
  for (let i = 0; i < 3; i++) {
    const x = feature.def.x, z = feature.def.z + (i-1)*4;
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(.42,.42,6.4,8), MAT.woodDark);
    mesh.castShadow = true;
    spawnPhysBody('log', mesh, x, groundH(x,z)+2.6, z, dirX*3.4, 0, (G.rng()-.5)*2, .5, 180, .25, null, .3);
  }
  feature.group.visible = false;
  emitSound({ kind: 'thud', volume: .9 });
  emitToast('Rocks and logs crash down into the pass!', feature.def.x > 0 ? '' : '');
}

export function spawnDebris(x:number,y:number,z:number,n:number,mat:THREE.Material = MAT.wood) {
  for (let i = 0; i < n; i++) {
    const mesh = box(.5+G.rng()*1.1,.22,.3+G.rng()*.5,mat);
    spawnPhysBody('debris', mesh, x+(G.rng()-.5)*2, y+G.rng()*1.5, z+(G.rng()-.5)*2,
      (G.rng()-.5)*9, 2.5+G.rng()*5, (G.rng()-.5)*9, .4, 3, .3, null, .6);
  }
}

export function updatePhysics(dt: number) {
  if (!G.rapierWorld) return;
  G.rapierWorld.timestep = Math.min(dt, 1/30);
  G.rapierWorld.step();
  for (let i = G.physBodies.length-1; i >= 0; i--) {
    const pb = G.physBodies[i];
    pb.life -= dt;
    const t = pb.body.translation(), v = pb.body.linvel(), rot = pb.body.rotation();
    pb.mesh.position.set(t.x, t.y, t.z);
    pb.mesh.quaternion.set(rot.x, rot.y, rot.z, rot.w);
    const speed = Math.hypot(v.x, v.y, v.z);
    // soldier impacts
    if ((pb.kind==='ball' || pb.kind==='rock' || pb.kind==='log' || pb.kind==='bolt' || pb.kind==='pellet') && speed > 5) {
      for (const u of G.units) {
        if (u.state === 'destroyed' || u.state === 'escaped') continue;
        if (Math.abs(u.x-t.x) > 30 || Math.abs(u.z-t.z) > 30) continue;
        for (const m of u.men) {
          if (!m.alive || pb.hitSet.has(m)) continue;
          const dx = m.x-t.x, dz = m.z-t.z;
          const rr = pb.radius + (pb.kind==='log' ? 1.6 : .48);
          if (dx*dx+dz*dz < rr*rr && t.y < m.y + 2.0 && t.y > m.y - .6) {
            pb.hitSet.add(m);
            const killP = pb.kind==='pellet' ? .82 : pb.kind==='bolt' ? .9 : .96;
            if (G.rng() < killP) {
              killSoldier(m, pb.unit, pb.kind==='pellet' ? 0 : clamp(speed*.14, 1, 5));
              spawnParticles(m.x, m.y+1, m.z, 3, 1, .6, 1.2, .8);
              u.morale -= pb.kind==='ball' ? .55 : .3;
            }
            if (pb.kind === 'pellet') { pb.life = Math.min(pb.life, .01); }
            else if (pb.kind === 'bolt') {
              pb.pierced++;
              const nv = pb.body.linvel();
              pb.body.setLinvel({ x: nv.x*.55, y: nv.y*.55, z: nv.z*.55 }, true);
              if (pb.pierced >= 3) pb.life = Math.min(pb.life, .05);
            } else {
              const nv = pb.body.linvel();
              pb.body.setLinvel({ x: nv.x*.66, y: nv.y, z: nv.z*.66 }, true);
            }
          }
        }
      }
      // feature damage / debris
      if (speed > 14 && (pb.kind==='ball' || pb.kind==='rock')) {
        for (const f of G.features) {
          if (f.destroyed || f.def.kind==='woods') continue;
          if (Math.abs(t.x-f.def.x) < f.def.w/2+1 && Math.abs(t.z-f.def.z) < f.def.d/2+1 &&
              t.y < groundH(f.def.x,f.def.z) + 7) {
            f.hp -= speed * (pb.kind==='rock' ? 2.2 : 3.2);
            if (f.hp <= 0 && (f.def.kind==='fence' || f.def.kind==='gate' || f.def.kind==='tent' || f.def.kind==='supply' || f.def.kind==='wall')) {
              f.destroyed = true;
              if (f.def.kind === 'wall') { // passable rubble slope stays visible
                f.group.scale.y = .22;
                for (let ri = 0; ri < 9; ri++) {
                  const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(.8+G.rng()*1.4, 0), MAT.rock);
                  rock.position.set((G.rng()-.5)*f.def.w*.8, .5+G.rng()*1.1, (G.rng()-.5)*7);
                  rock.rotation.set(G.rng()*3, G.rng()*3, G.rng()*3); rock.castShadow = true;
                  f.group.add(rock);
                }
              } else f.group.visible = false;
              if (f.def.kind === 'wall') emitToast('Breach! A wall section collapses into rubble.', 'good');
              spawnDebris(f.def.x, groundH(f.def.x,f.def.z)+2, f.def.z, 10,
                f.def.kind==='tent' ? MAT.tent : MAT.wood);
              if (f.def.kind === 'gate') emitToast('The gate is smashed open!', 'good');
            } else if (f.def.kind==='wall' && f.hp < 450) { f.group.scale.y = .72; if (G.rng() < .5) spawnDebris(t.x, t.y, t.z, 3, MAT.stone); }
            else if (G.rng() < .5) {
              spawnDebris(t.x, t.y, t.z, 3, f.def.kind==='wall'||f.def.kind==='building' ? MAT.stone : MAT.wood);
            }
            break;
          }
        }
        // trees fall
        for (const tr of G.trees) {
          if (tr.fallT === 0 && Math.abs(tr.x-t.x) < 1.4 && Math.abs(tr.z-t.z) < 1.4 && t.y < groundH(tr.x,tr.z)+7) {
            tr.fallT = 0.0001; tr.fallDir = Math.atan2(v.x, v.z);
            spawnDebris(tr.x, groundH(tr.x,tr.z)+3, tr.z, 4, MAT.woodDark);
            break;
          }
        }
      }
    }
    if (pb.life <= 0 || t.y < -30 || Math.abs(t.x) > 340 || Math.abs(t.z) > 300 ||
        (speed < .35 && pb.life < 13 && pb.kind !== 'debris')) {
      G.worldGroup?.remove(pb.mesh);
      G.rapierWorld.removeRigidBody(pb.body);
      G.physBodies.splice(i, 1);
    }
  }
}

// Per-face square reloads: each face loaded independently, circling
// cavalry meets a fresh face, opposite faces engage simultaneously.
const squareFaceReload = new WeakMap<Unit, number[]>();

export function updateFire(u: Unit, dt: number) {
  u.chargeCd -= dt; // must tick in melee too, or a charge can never recharge
  if (u.order === 'melee') { u.reload -= dt; return; } // melee mode: close, don't stop to fire
  u.reload -= dt;
  if (u.state === 'routing' || u.state === 'destroyed' || !u.awake) return;
  if (!u.fireAtWill || u.ammo <= 0) return;
  if (effectiveFormation(u) === 'square' && u.def.missile && !u.def.artillery) {
    const w = WEAPONS[u.def.missile];
    let faces = squareFaceReload.get(u);
    if (!faces) { faces = [0, 0, 0, 0]; squareFaceReload.set(u, faces); }
    for (let i = 0; i < 4; i++) faces[i] -= dt;
    if (u.speedNow > 1.1) return;
    // nearest enemy on a loaded face, within effective range
    let best: Unit | null = null, bestD = Infinity, bestFace = 0;
    for (const e of G.units) {
      if (e.side === u.side || e.state === 'destroyed' || e.state === 'escaped') continue;
      if (e.hidden && !e.revealed) continue;
      const d = Math.hypot(e.x - u.x, e.z - u.z);
      if (isConcealed(e) && d > spottingRangeFor(e)) continue;
      if (d > w.range * .92 || d >= bestD) continue;
      const face = squareFaceIndex(Math.atan2(e.x - u.x, -(e.z - u.z)), u.facing);
      if (faces[face] > 0) continue;
      if (w.arc < .4 && !cachedCoverDetailFor(u, e, w.arc).canTargetFlat) continue;
      best = e; bestD = d; bestFace = face;
    }
    if (!best) return;
    fireVolley(u, best); // frac .27 = one face of muskets
    faces[bestFace] = w.reload * (.92 + G.rng() * .16);
    u.reload = 0; // global reload does not gate other faces
    return;
  }
  if (u.reload > 0) return;
  let target: Unit | null = null;
  if (u.def.artillery) {
    const art = ARTILLERY[u.def.artillery];
    if (u.target && u.target.state !== 'destroyed' &&
        Math.hypot(u.target.x-u.x, u.target.z-u.z) < art.range) target = u.target;
    else {
      let bestScore = 0;
      for (const e of G.units) {
        if (e.side===u.side || e.state==='destroyed' || e.state==='escaped' || (e.hidden&&!e.revealed)) continue;
        const d = Math.hypot(e.x-u.x, e.z-u.z);
        if (isConcealed(e) && d > spottingRangeFor(e)) continue;
        if (d > art.range || d < 26) continue;
        // Guns shoot at what they can see: dead-ground targets are
        // skipped unless they fired recently (known position, s3.5),
        // exposed targets score up.
        const exp = cachedCoverDetailFor(u, e, 0);
        if (exp.terrainExposure <= 0.08
            && G.battleTime - e.lastFiredAt > 12) continue;
        const score = aliveMen(e) / (1 + d/160)
          * (e.formation==='square' ? 1.5 : 1)
          * (0.25 + 0.75 * exp.exposure);
        if (score > bestScore) { bestScore = score; target = e; }
      }
    }
    if (target && cachedCoverDetailFor(u, target, 0).terrainExposure <= 0.08
        && G.battleTime - target.lastFiredAt > 12) target = null; // dead ground, unknown
    if (target && u.speedNow < .5 && G.battleTime - u.stillSince > 5) { // unlimber/settle time
      const t = target;
      u.guns.forEach((gun, gi) => G.gunQueue.push({ at: G.battleTime + gi*.45, unit: u, gun, target: t }));
      // Guns in dense wood / marsh serve slowly (s3.2/s3.3: cannot
      // unlimber properly); AI scoring keeps them out, player pays.
      const gunGround = sampleAt(terrainField(), u.x, u.z);
      const groundReload = gunGround.canopy > 0.4 ? 1.8
        : gunGround.surface === Surface.Marsh ? 1.5 : 1;
      u.ammo--; u.reload = art.reload * groundReload * (1+u.fatigue*.005) * (.92+G.rng()*.16);
      u.lastFiredAt = G.battleTime;
    }
    return;
  }
  if (!u.def.missile) return;
  const w = WEAPONS[u.def.missile];
  const vis = visibilityRange();
  if (u.target && (u.order==='attack') && u.target.state!=='destroyed') target = u.target;
  else target = nearestEnemy(u, Math.min(w.range*1.2, vis));
  if (!target) return;
  const d = Math.hypot(target.x-u.x, target.z-u.z);
  const heightRange = w.range * missileRangeFactor(groundH(u.x,u.z)+(u.onWall?WALL_H:0)-groundH(target.x,target.z)-(target.onWall?WALL_H:0));
  if (d > heightRange || d > vis) return;
  // hold volley to effective range (high-confidence automation; state word shows it)
  if (w.smoke > 0 && d > heightRange * .82 && !(u.order === 'attack' && u.target === target)) return;
  const ang = Math.abs(angDiff(Math.atan2(target.x-u.x, -(target.z-u.z)), u.facing));
  if (ang > 1.15 && u.formation !== 'square') return;
  // Flat fire needs exposure > 0.15 (s3.5): a crest/deep-wood target
  // cannot be shot at until it shows; arcing fire still lands at
  // reduced quality via coverDetail.qualityFactor in fireVolley.
  if (w.arc < .4 && !cachedCoverDetailFor(u, target, w.arc).canTargetFlat) return;
  if (u.speedNow > 1.1 && u.formation !== 'loose' && !u.def.mounted) return;
  fireVolley(u, target);
}

// ============================================================ charge state
// Module-local (no core contract change): run-up distance for the burst
// gate and the stall anchor set at impact. Keyed by unit object, so a
// new battle's units start clean.
interface ChargeTrack { target: Unit | null; runUp: number; lastX: number; lastZ: number }
const chargeTracks = new WeakMap<Unit, ChargeTrack>();
interface StallAnchor {
  def: Unit; x: number; z: number; dirX: number; dirZ: number;
  allowance: number; defX: number; defZ: number; since: number; wrapSign: number;
}
const stallAnchors = new WeakMap<Unit, StallAnchor>();
// Contact counts from last tick (surrounded power split) and the clash
// audio accumulator. One tick of lag is invisible and avoids a pre-pass.
const contactCounts = new WeakMap<Unit, number>();
const squareContacts = new WeakMap<Unit, { count: number; lastAt: number }>();
let clashTimer = 0;

const MISSILE_FOOT = ['musket', 'rifle1877', 'arquebus', 'handgun', 'bow', 'compositeBow', 'crossbow'];
/** Effective ranks of a unit as formed right now (width drag included). */
export function ranksOf(u: Unit): number {
  return formationRanks({
    men: aliveMen(u), formation: effectiveFormation(u), width: u.width,
    mounted: !!u.def.mounted,
    missileFoot: !u.def.mounted && !!u.def.missile && MISSILE_FOOT.includes(u.def.missile),
  });
}
function isSquareLike(u: Unit): boolean {
  const f = effectiveFormation(u);
  return f === 'square' || f === 'shieldwall' || f === 'schiltron' || f === 'testudo';
}
/** How far the formation's edge reaches from its centre toward (dx,dz). */
function extentToward(u: Unit, dx: number, dz: number): number {
  const sin = Math.sin(u.facing), cos = Math.cos(u.facing);
  let best = 0;
  for (const s of formationSlots(u)) {
    // slotWorld rotation (local +z = rear), terrain bend ignored
    const wx = s.x * cos - s.z * sin, wz = s.x * sin + s.z * cos;
    const p = wx * dx + wz * dz;
    if (p > best) best = p;
  }
  return best;
}

// Track distance covered at charge speed toward the ordered target.
// Slowing below a trot (reform) or changing target resets the run-up,
// so a charge started point-blank stays weak until it is re-run.
function updateChargeTracking() {
  for (const u of G.units) {
    if (!u.def.mounted) continue;
    let t = chargeTracks.get(u);
    if (!t) { t = { target: null, runUp: 0, lastX: u.x, lastZ: u.z }; chargeTracks.set(u, t); }
    const moved = Math.hypot(u.x - t.lastX, u.z - t.lastZ);
    t.lastX = u.x; t.lastZ = u.z;
    const charging = (u.order === 'attack' || u.order === 'melee') && !!u.target &&
      u.target.state !== 'destroyed' && u.target.state !== 'escaped' && u.state !== 'routing';
    if (!charging || t.target !== u.target) { t.target = charging ? u.target : null; t.runUp = 0; }
    if (charging && u.speedNow > 3.1) t.runUp += moved;
    else if (u.speedNow < 1.2) t.runUp = 0; // pulled out and reformed
  }
}

// Physical stall: after impact into a formation that does not split,
// the cavalry centre may not advance past anchor+allowance toward the
// defender, however hard movement drives it at the defender's centre.
// Released by a new order, the defender routing, or the defender being
// shoved/retreating well away from the impact point (thin lines).
function enforceStalls(dt: number) {
  for (const u of G.units) {
    const s = stallAnchors.get(u);
    if (!s) continue;
    const defGone = s.def.state === 'routing' || s.def.state === 'destroyed' ||
      s.def.state === 'escaped' || aliveMen(s.def) === 0;
    const released = defGone || u.state === 'routing' || u.state === 'destroyed' ||
      u.order !== 'melee' || u.target !== s.def ||
      Math.hypot(s.def.x - s.defX, s.def.z - s.defZ) > 7;
    if (released) { stallAnchors.delete(u); continue; }
    const proj = (u.x - s.x) * s.dirX + (u.z - s.z) * s.dirZ;
    if (proj > s.allowance) {
      u.x -= s.dirX * (proj - s.allowance);
      u.z -= s.dirZ * (proj - s.allowance);
    }
    if (u.speedNow > 1.2) u.speedNow = 1.2; // stopped in the blob: grind, don't gallop
    // Wrap: stalled cavalry that cannot break in flows around the
    // nearer flank edge (never around a square - every face is front).
    // Lateral drift only; the anchor still caps forward penetration.
    const age = G.battleTime - s.since;
    if (age > 4 && !isSquareLike(s.def) && ranksOf(s.def) >= 3) {
      const latX = -s.dirZ, latZ = s.dirX;
      const lat = (u.x - s.x) * latX + (u.z - s.z) * latZ;
      const halfW = Math.min(26, unitWidth(s.def)) / 2;
      if (!s.wrapSign) {
        const relLat = (u.x - s.def.x) * latX + (u.z - s.def.z) * latZ;
        s.wrapSign = relLat >= 0 ? 1 : -1;
      }
      const targetLat = s.wrapSign * Math.min(halfW + 1, 14);
      const drift = clamp(targetLat - lat, -0.55 * dt, 0.55 * dt);
      u.x += latX * drift; u.z += latZ * drift;
    }
  }
}

export function updateMeleeAndCharges(dt: number) {
  updateChargeTracking();
  enforceStalls(dt);
  for (const u of G.units) u.engaged = false;
  const contactsNow = new Map<Unit, number>();
  const nearestContact = new Map<Unit, { e: Unit; d: number }>();
  let clashFighters = 0, clashDist = Infinity;
  for (let i = 0; i < G.units.length; i++) for (let j = i+1; j < G.units.length; j++) {
    const a = G.units[i], b = G.units[j];
    if (a.side === b.side) continue;
    if (a.state==='destroyed'||b.state==='destroyed'||a.state==='escaped'||b.state==='escaped') continue;
    const d = Math.hypot(a.x-b.x, a.z-b.z);
    if (d > 42) continue;
    // soldier contact sample
    // contact by footprint edge distance, not just sampled men: wide lines
    // fighting at their ends and surrounded units must engage
    const edge = d - (Math.min(unitWidth(a), 26) + Math.min(unitWidth(b), 26)) * .28;
    let contact = d < 13 || edge < 5;
    if (!contact && d < 30) {
      const aMen = a.men.filter(m => m.alive), bMen = b.men.filter(m => m.alive);
      outer: for (let mi = 0; mi < aMen.length; mi += 2) { const m = aMen[mi];
        for (let ni = 0; ni < bMen.length; ni += 2) { const n = bMen[ni];
          if (Math.abs(m.x-n.x) < 3.4 && Math.abs(m.z-n.z) < 3.4) { contact = true; break outer; } } }
    }
    // charges: impact only at true front contact (formation edges meet),
    // not at the wide-line edge heuristic, which fired ~19 m out and then
    // snowploughed. +5.5 m matches movement's melee stop distance, so
    // the front-rank gap at impact is the same frontal, flank or square.
    for (const [cav, def] of [[a,b],[b,a]] as [Unit,Unit][]) {
      if (!cav.def.mounted || def.state === 'routing') continue;
      const dirX = (def.x-cav.x)/(d||1), dirZ = (def.z-cav.z)/(d||1);
      const frontGap = d - extentToward(cav, dirX, dirZ) - extentToward(def, -dirX, -dirZ);
      // Refusal/check: AI cavalry will not impale itself on a steady
      // formed square face - it checks, circles, takes fire, breaks
      // off (below). Player-ordered cavalry charges and pays.
      const aiCav = G.aiVsAi || cav.side !== G.playerSide;
      if (aiCav && isSquareLike(def) && def.morale >= 38 && frontGap < 12 &&
          cav.speedNow > 2.6) cav.speedNow = 2.6;
      // Hedge (spec s3.4): cavalry cannot charge through an intact
      // hedge - defender tucked behind the bank, or the charge
      // itself still in it. AI cavalry checks like it does at a
      // square; player-ordered cavalry charges and gets no impact
      // (chargeScale below).
      const hedgeBlock = hedgeChargeBlocked(terrainField(),
        cav.x, cav.z, def.x, def.z);
      if (aiCav && hedgeBlock && frontGap < 12 && cav.speedNow > 2.6)
        cav.speedNow = 2.6;
      if (cav.speedNow <= 3.1 || cav.chargeCd > 0) continue;
      if (frontGap > 5.5) continue;
      cav.chargeCd = 16; G.stats.charges++;
      if (isSquareLike(def)) {
        const sc = squareContacts.get(cav) || { count: 0, lastAt: 0 };
        sc.count++; sc.lastAt = G.battleTime; squareContacts.set(cav, sc);
      }
      const ang = Math.abs(angDiff(Math.atan2(cav.x-def.x, -(cav.z-def.z)), def.facing));
      const flank = ang > 1.25;
      // Charge ground from the bake surface (Lane F): crossing kills
      // the bonus, marsh x0.35, mud blunts, canopy grades (Lane C).
      const cavGround = sampleAt(terrainField(), cav.x, cav.z);
      const defGround = sampleAt(terrainField(), def.x, def.z);
      const crossing = isCrossingSurface(cavGround.surface)
        || isCrossingSurface(defGround.surface);
      const chargeGround = Math.min(
        chargeGroundFactor(cavGround, cavGround.canopy),
        chargeGroundFactor(defGround, defGround.canopy));
      // braced spears: stationary spear infantry facing the charge
      const bracedSpears = !def.def.mounted && def.def.weapon==='spear' && ang < .7 && (def.speedNow < .55 || effectiveFormation(def)==='schiltron');
      // stakes in front of defender
      const onStakes = G.features.some(f => !f.destroyed && f.def.kind==='stakes' &&
        Math.abs(def.x-f.def.x) < f.def.w/2+6 && Math.abs(def.z-f.def.z) < f.def.d/2+9) && ang < 1.0;
      // Slope charge numbers via slopeAlong (spec s3.1): height drop
      // over the final 30m of the run plus grade at contact.
      const chargeHeading = Math.atan2(dirX, -dirZ);
      const gradeAtContact = slopeAlong(cav.x, cav.z, chargeHeading);
      const heightDrop30 = groundH(cav.x - dirX*30, cav.z - dirZ*30)
        - groundH(def.x, def.z);
      // Charge stat is a bounded scalar on actual ground speed. The old
      // speedNow*1.85*chargeScale (~22 m/s effective) saturated impact
      // at the caps at every depth: depth, flank and wedge were invisible.
      let chargeScale = clamp(.72 + .28*(cav.def.charge/1.25), .8, 1.25) * (traitMods(cav.side).chargeMult || 1);
      if (cav.formation === 'wedge') chargeScale *= 1.2;              // wedge mass
      chargeScale *= chargeSlopeFactor(heightDrop30, gradeAtContact); // downhill/uphill
      // Braced spears blunt via chargeImpact factors, not by zeroing
      // speed (that made defender casualties exactly 0).
      if (onStakes) chargeScale *= .1;
      if (hedgeBlock) chargeScale *= .1; // checked at the hedge: no impact
      const defRanks = ranksOf(def);
      const squareLike = isSquareLike(def);
      const track = chargeTracks.get(cav);
      const impact = chargeImpact({
        cavMen: aliveMen(cav), speed: cav.speedNow * chargeGround * chargeScale,
        defenderMen: aliveMen(def),
        square: effectiveFormation(def)==='square' || effectiveFormation(def)==='shieldwall' || effectiveFormation(def)==='schiltron',
        flank, volleyAtPointBlank: G.battleTime - def.lastFiredAt < 5,
        defenderQuality: def.def.quality * (.85 + def.def.armor*.3),
        defenderRanks: defRanks,
        // No burst up >22% grade or through a crossing (s3.1/s3.3).
        burstFactor: chargeBurstAllowed(gradeAtContact, crossing)
          ? chargeBurstFactor(track && track.target === def ? track.runUp : 0) : 1,
        bracedSpears, defenderAntiCav: def.def.weapon === 'spear',
      });
      const defMenBefore = aliveMen(def);
      const defCas = Math.round(impact.casualties * (0.75+G.rng()*.5));
      let cavCas = Math.round(impact.cavCasualties * (0.75+G.rng()*.5));
      if (bracedSpears) cavCas += Math.round(aliveMen(cav)*.06); // + base anti-cav rate = ~11% impact
      if (onStakes) cavCas += Math.round(aliveMen(cav)*.22);
      if (bracedSpears || onStakes) emitToast(`${cav.name} breaks on ${onStakes?'the stakes':'braced spears'}: ${cavCas} horsemen down!`,
        cav.side===G.playerSide && !G.aiVsAi ? 'bad' : 'good');
      else if (hedgeBlock) emitToast(`${cav.name} checks at the hedge before ${def.name}`,
        cav.side===G.playerSide && !G.aiVsAi ? 'bad' : 'good');
      const burst = chargeBurstThrough({
        defenderRanks: defRanks, squareLike, flank, bracedSpears,
        impactCasualties: defCas, defenderMen: defMenBefore,
      });
      // Front ranks go down and are thrown along the charge direction,
      // scaled by how hard the formation was hit (thin = bodies flying,
      // square = a shove). Survivors flinch in render via casualty jump.
      const fling = clamp(defMenBefore ? defCas/defMenBefore : 0, 0, .3) * 9;
      applyCasualties(def, defCas, cav, fling, dirX, dirZ,
        Math.min(14, unitWidth(cav)/2 + 2)); // lane-local: contacted files die
      applyCasualties(cav, cavCas, def, bracedSpears || onStakes ? 1.4 : .5, -dirX, -dirZ);
      def.morale -= impact.moraleShock;
      if (track) track.runUp = 0; // next full charge needs a fresh run-up
      if (burst) {
        // Thin line splits: ride through and reform behind it instead
        // of stopping to grind on the wreckage.
        cav.hasDest = true; cav.order = 'move'; cav.target = null;
        cav.destX = def.x + dirX*16; cav.destZ = def.z + dirZ*16;
        cav.destFacing = Math.atan2(dirX, -dirZ);
        stallAnchors.delete(cav);
      } else {
        cav.speedNow *= .3; cav.hasDest = false; cav.order = 'melee'; cav.target = def;
        stallAnchors.set(cav, {
          def, x: cav.x, z: cav.z, dirX, dirZ,
          allowance: chargeStallAllowance({ defenderRanks: defRanks, squareLike, burstThrough: false }),
          defX: def.x, defZ: def.z, since: G.battleTime, wrapSign: 0,
        });
      }
      spawnParticles(def.x, groundH(def.x,def.z)+1, def.z, 16, 1, 5, 1.6, 1.8);
      emitSound({ kind: 'thud', volume: .8 });
      if (defCas >= 6) emitToast(`${cav.name} charges ${def.name}${flank?' in the flank':''}: ${defCas} down!`,
        def.side===G.playerSide && !G.aiVsAi ? 'bad' : 'good');
      contact = true;
    }
    if (!contact) continue;
    a.engaged = b.engaged = true;
    contactsNow.set(a, (contactsNow.get(a) || 0) + 1);
    contactsNow.set(b, (contactsNow.get(b) || 0) + 1);
    for (const [u, e] of [[a,b],[b,a]] as [Unit,Unit][]) {
      const prev = nearestContact.get(u);
      if (!prev || d < prev.d) nearestContact.set(u, { e, d });
    }
    clashFighters += Math.min(aliveMen(a), aliveMen(b));
    clashDist = Math.min(clashDist,
      Math.hypot((a.x+b.x)/2 - G.cam.x, (a.z+b.z)/2 - G.cam.z));
    if (G.scenario.id === 'targoviste') G.alarm = Math.min(100, G.alarm + dt*7);
    // Square/schiltron holds its ground even without a charge impact:
    // cavalry centre stops at the face, never snowploughs through.
    for (const [cav, def] of [[a,b],[b,a]] as [Unit,Unit][]) {
      const f = effectiveFormation(def);
      if (!cav.def.mounted || def.def.mounted || def.state === 'routing' || cav.state === 'routing') continue;
      if (f !== 'square' && f !== 'schiltron') continue;
      const halfSide = Math.max(9, Math.ceil(aliveMen(def)/4)*.85)/2;
      const minD = halfSide + 3.5;
      if (d > 0.01 && d < minD) {
        const corr = Math.min(minD - d, Math.max(.35, 8*dt));
        cav.x += (cav.x-def.x)/d * corr;
        cav.z += (cav.z-def.z)/d * corr;
        if (cav.speedNow > 1.2) cav.speedNow = 1.2;
      }
    }
    // melee grind
    for (const [u, e] of [[a,b],[b,a]] as [Unit,Unit][]) {
      const men = aliveMen(u), emen = aliveMen(e);
      if (!men || !emen) continue;
      let power = u.def.melee * u.def.quality * (traitMods(u.side).meleeMult || 1) * (u.dismounted ? .9 : 1) * (1-u.fatigue*.004) * (u.state==='routing' ? .35 : 1);
      power *= hedgePowerFactor({
        attackerMounted: !!u.def.mounted, defenderSquareLike: isSquareLike(e),
        defenderMounted: !!e.def.mounted, attackerSquareLike: isSquareLike(u),
      });
      if (effectiveFormation(e)==='shieldwall' || effectiveFormation(e)==='testudo') power *= .72;
      // flank / rear melee multiplier, read from where the fighting
      // actually is (contact centroid vs defender facing) when the
      // centroid is meaningfully off-centre; centre direction otherwise
      // (surrounded centroid sits mid-formation and reads no flank).
      const eInfo = unitContactInfo(e);
      const centOff = Math.hypot(eInfo.centroidX-e.x, eInfo.centroidZ-e.z);
      const eAng = Math.abs(angDiff(
        centOff > 2 ? Math.atan2(eInfo.centroidX-e.x, -(eInfo.centroidZ-e.z))
                    : Math.atan2(u.x-e.x, -(u.z-e.z)), e.facing));
      if (eAng > 2.35) power *= 1.7; else if (eAng > 1.25) power *= 1.35;
      // Height melee from contact-rank heights (spec s3.1), not unit
      // centres: contact centroids sit where the fighting is, so a
      // unit whose front rank holds the crest gets the bonus even
      // with its centre down the reverse slope. +2%/m cap +25%.
      const uInfo = unitContactInfo(u);
      const contactH = (info: typeof uInfo, unit: Unit) =>
        groundH(info.centroidX, info.centroidZ)
        + (unit.onWall ? WALL_H : 0);
      power *= meleeHeightFactor(contactH(uInfo, u) - contactH(eInfo, e));
      if (u.ladderT > 0) power *= .2; // climbers defenseless
      // spears vs mounted / vs infantry
      if (!u.def.mounted && u.def.weapon==='spear') power *= e.def.mounted ? 1.6 : .9;
      if (u.formation==='loose') power *= .75;
      if (effectiveFormation(u)==='schiltron' && e.def.mounted) power *= 1.25;
      // Crossing/marsh/mud melee from the bake surface (s3.3):
      // ford/wade x0.65, marsh/mud mounted worse than foot.
      power *= surfaceMeleeFactor(
        sampleAt(terrainField(), u.x, u.z), !!u.def.mounted);
      power *= (1 - e.def.armor*.42*(1-(u.def.ap||0))); // armor-piercing (falx ap .65)
      // Fighters = men actually within weapon reach (movement contact
      // cache, 10 Hz), shared across contacting enemies so a surrounded
      // unit's effort splits and it takes losses from every side. The
      // formation estimate is only a floor while men are still closing
      // into reach (contact cache empty), at 30% rate.
      const estimate = meleeContactMen({
        men, ranks: ranksOf(u), formation: effectiveFormation(u),
      });
      const contactShare = unitContactInfo(u).contactMen /
        Math.max(1, contactCounts.get(u) || 1);
      const fighters = Math.min(40, contactShare > 0 ? contactShare : estimate * .3);
      // Lance-to-sword: stalled/grinding lancers fight with swords.
      // Per-man pose flag is the contract movement reads for reach
      // (lance 2.05 m -> mounted sword 1.5 m); grind power dips too.
      if (u.def.mounted && u.def.weapon === 'lance') {
        power *= u.speedNow > 2.2 ? 1 : .92;
        const swordOut = u.speedNow <= 2.2;
        for (const m of u.men) if (m.alive) m.pose = swordOut ? 'sword' : undefined;
      }
      // ~0.2-0.35% strength/s matched (Attila eval); men-ratio clamp
      // neutral in the square hedge (hollow square is not target density)
      const density = (u.def.mounted && isSquareLike(e)) || (isSquareLike(u) && e.def.mounted)
        ? 1 : clamp(emen/Math.max(12,men), .55, 1.5);
      const rate = fighters * .010 * power * density;
      // Stopped cavalry in deep/square foot grinds at a walk, it does
      // not keep galloping in place (pose + re-charge gate read this).
      if (u.def.mounted && !e.def.mounted && e.state !== 'routing' &&
          (isSquareLike(e) || ranksOf(e) >= 4) && u.speedNow > 1.2) u.speedNow = 1.2;
      u.casAcc += rate * dt * (0.8+G.rng()*.4);
      if (u.casAcc >= 1) {
        const n = Math.floor(u.casAcc); u.casAcc -= n;
        applyCasualties(e, n, u);
      }
      u.fatigue = clamp(u.fatigue + dt*.9, 0, 100); // Fresh->Winded over a long grind, not 1 min
      // Wrapped defender morale: contact centroid on flank/rear face
      // drains morale (infantry-depth eval target 4) - the wide unit
      // wins the morale race before annihilating the narrow one.
      if (e.state !== 'routing') {
        const drain = flankPressureRate(eAng,
          unitContactInfo(e).contactMen / Math.max(1, emen));
        if (drain > 0) e.morale -= drain * dt;
      }
      // push: depth and square-like formations hold ground (square ~0
      // vs cavalry, 6 ranks x0.25, thin line shoved at full rate)
      const push = dt * .55 * clamp(men/Math.max(14,emen), .5, 1.7) * meleePushFactor({
        defenderRanks: ranksOf(e), squareLike: isSquareLike(e), pusherMounted: !!u.def.mounted,
      }) * clamp(1 - unitContactInfo(e).pressure * .35, .25, 1); // solver pressure holds ground
      const dx = e.x-u.x, dz = e.z-u.z, dd = Math.hypot(dx,dz)||1;
      if (e.state !== 'routing' && !e.def.artillery) {
        // Deep water is a wall even to a melee shove (s3.3): a defender
        // backed onto a deep bank holds there instead of drowning.
        const nx = e.x + dx/dd*push, nz = e.z + dz/dd*push;
        const eCls = e.def.artillery ? 'artillery'
          : e.def.mounted && !e.dismounted ? 'mounted' : 'foot';
        if (!isImpassableSample(sampleAt(terrainField(), nx, nz), eCls)
            || isImpassableSample(sampleAt(terrainField(), e.x, e.z), eCls)) {
          e.x = nx; e.z = nz;
        }
      }
    }
  }
  for (const u of G.units) contactCounts.set(u, contactsNow.get(u) || 0);
  // Surrounded / contacted while idle: turn to face the nearest enemy
  // and fight back instead of standing in march order. Explicit move
  // orders are never overridden (pulling out of melee stays possible).
  for (const u of G.units) {
    if (!u.engaged || u.order !== 'idle' || u.def.artillery ||
        bracedFormation(u.formation) || // braced facing locked (square twist)
        u.state === 'routing' || u.state === 'destroyed') continue;
    const near = nearestContact.get(u);
    if (!near) continue;
    u.target = near.e;
    const want = Math.atan2(near.e.x-u.x, -(near.e.z-u.z));
    u.facing += clamp(angDiff(want, u.facing), -dt*1.3, dt*1.3);
  }
  // AI cavalry breaks off a steady square after heavy loss or two
  // failed contacts instead of grinding to destruction on the hedge.
  for (const u of G.units) {
    if (!u.def.mounted || u.state === 'routing' || u.state === 'destroyed') continue;
    if (!G.aiVsAi && u.side === G.playerSide) continue;
    const t = u.target;
    if (!t || !isSquareLike(t) || t.morale < 38) continue;
    const sc = squareContacts.get(u);
    const lossFrac = u.initial > 0 ? 1 - aliveMen(u) / u.initial : 0;
    if ((sc && sc.count >= 2 && G.battleTime - sc.lastAt > 5) || lossFrac >= .2) {
      const dx = u.x - t.x, dz = u.z - t.z, dd = Math.hypot(dx, dz) || 1;
      u.order = 'move'; u.hasDest = true; u.target = null;
      u.destX = clamp(u.x + dx/dd * 52, -225, 225);
      u.destZ = clamp(u.z + dz/dd * 52, -165, 165);
      u.destFacing = Math.atan2(dx/dd, -dz/dd);
      stallAnchors.delete(u);
      if (sc) sc.count = 0;
    }
  }
  // Clash texture, density by men in contact, volume by camera distance.
  clashTimer -= dt;
  if (clashFighters > 0 && clashTimer <= 0) {
    clashTimer = 0.18;
    emitSound({ kind: 'clash', volume: clamp(1.1 - clashDist/240, .05, .9), fighters: clashFighters });
  }
}

export function applyCasualties(u: Unit, n: number, by: Unit | null,
                                fling = 0, dirX = 0, dirZ = 0, laneHalfWidth = 0) {
  const alive = u.men.filter(m => m.alive);
  if (laneHalfWidth > 0 && by && (dirX || dirZ)) {
    // Charge lane: casualties from contacted files only (>=80% in
    // lane), front-most first; expand only if lane runs out of men.
    const laneIdx = laneCasualtyPool(alive, by.x, by.z, dirX, dirZ, laneHalfWidth);
    const inLane = new Set(laneIdx);
    const ordered = [...laneIdx.map(i => alive[i]),
      ...alive.filter((_, i) => !inLane.has(i))
        .sort((p, q) => Math.hypot(p.x-by.x, p.z-by.z) - Math.hypot(q.x-by.x, q.z-by.z))];
    const pool = ordered.slice(0, Math.max(n, Math.ceil(laneIdx.length * .8)));
    let laneLeft = Math.min(laneIdx.length, pool.length);
    for (let i = 0; i < Math.min(n, pool.length); i++) {
      // 90% of picks from the lane segment while it has men left
      const idx = laneLeft > 0 && G.rng() < .9
        ? Math.floor(G.rng() * laneLeft)
        : Math.floor(G.rng() * pool.length);
      if (idx < laneLeft) laneLeft--;
      const m = pool.splice(idx, 1)[0];
      killSoldier(m, by);
      if (fling > 0) {
        const f = fling * (.6 + G.rng()*.7);
        m.flingX = dirX * f; m.flingZ = dirZ * f; m.flingY = f * .35;
      }
    }
    return;
  }
  // Men nearest the attacker die first: front rank frontally, the
  // threatened files from the flank, rear rank from behind. Rear ranks
  // step up into the gaps via slot reassignment.
  if (by) alive.sort((p,q) => Math.hypot(p.x-by.x, p.z-by.z) - Math.hypot(q.x-by.x, q.z-by.z));
  else alive.sort((p,q) => (p.slotZ - q.slotZ));
  const pool = alive.slice(0, Math.max(6, Math.ceil(alive.length * .55)));
  for (let i = 0; i < Math.min(n, pool.length); i++) {
    const idx = Math.floor(G.rng() * pool.length);
    const m = pool.splice(idx, 1)[0];
    killSoldier(m, by);
    if (fling > 0 && (dirX || dirZ)) {
      const f = fling * (.6 + G.rng()*.7);
      m.flingX = dirX * f; m.flingZ = dirZ * f; m.flingY = f * .35;
    }
  }
}
