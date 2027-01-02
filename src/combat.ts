// combat.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import {
  artillerySupportStrength, bayonetChargeImpact, canisterDiscipline, chargeBonusFade, chargeBurstFactor, chargeBurstThrough, chargeDisorder, chargeImpact, chargeImpactSpeed,
  chargeKnockdowns, chargeRefusal, chargeStallAllowance, crewAbandonRead, disorderPenaltyAt, noteChargeDisorder,
  flankPressureRate, formationRanks, gaussian, gunCaptureRead, gunCrewMeleeFactor, gunsSilencedRead, hedgePowerFactor, isPikeWeapon, laneCasualtyPool, meleeContactMen, meleePushFactor, momentumSpend, moraleRippleShock, pikeBraceStrength, pikeCavGrindFactor, pikeCohesion, pikeGroundFromSurface, pikeMeleeFactor, pikeMissileFactor, pikePushFactor, resolveMusketShot, squareFaceIndex, sweptChargeEntry,
} from './ballistics';
import {
  commandState, fireTargetScore, friendlyFireHold, generalDeathShock,
  generalRadius, peekCommandState, pickFireTarget, pursuitMeleeMult,
  resupplyRatePerS,
  segmentDistance, supplyOwnerSide,
  type FireCandidate,
} from './command';
import { BEHAVIOR, fawAimOffset } from './behavior';
import { G, angDiff, clamp, traitMods, type FeatureRT, type Gun, type Particle, type PhysBody, type Soldier, type Unit } from './core';
import { ARTILLERY, WEAPONS, bracedFormation, weaponKind } from './data/weapons/index';
import { arcHeightFor, spawnTrail, trailJitter, trailProfileFor } from './art/trails';
import { emitSound, emitToast } from './contracts/events';
import { countNoun } from './grammar';
import { battleFacing, chargeCohesionOf, isTurningAbout, unitContactInfo } from './movement';
import { MAT, box, treePlan } from './scene';
import { EW, bandAt, damageStage, earthworkRay, earthworkRuns, featureShotDamage, localToWorld, manningCover, shotStrikesWork } from './earthworks';
import { setEarthworkDamage } from './art/earthworks-art';
import { isBastionFeature, sectionStage } from './fort';
import { HEDGE, Surface, distToSegment, groundH, slopeAlong, terrainField } from './terrain';
import {
  chargeBurstAllowed, chargeGroundFactor, chargeSlopeFactor, hedgeChargeBlocked,
  hedgeCoverFor,
  exposureRead, isCrossingSurface, isImpassableSample, meleeHeightFactor,
  missileQualityHeightFactor, missileRangeFactor, sampleAt,
  surfaceMeleeFactor, type ExposureRead,
} from './terrain-combat';
import { KNEEL_COVER, keepsLow, aliveMen, duckedBehindParapet, faceMenToward, formationSlots, inParapetWorks, isPlayer, isPerimeterFormation, onFiringStep, sightHeightFor, soldierFacing, slotWorld, treesHide, unitWidth, unseenBy, visibilityRange } from './units';
import {
  DEPLOYABLES, bestDeployableCover, deployableChargeEffect,
  isDeployableKind, pointInRect, workRect,
} from './deployment-core';
import * as THREE from 'three';

// Earthwork parapet colliders by feature index (disabled on breach).
const earthColliders = new Map<number, any[]>();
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
  // Feature colliders from the LIVE feature list (authored works
  // plus deployment-placed earthworks/gabionades/chevaux, which are
  // not in scenario.features). Bodies are kept on the FeatureRT so
  // destruction can remove the collider: rubble must not keep
  // stopping round shot invisibly. Authored features keep their
  // scenario order at the head of G.features, so fi still matches
  // the earthworks run/segment indexing.
  earthColliders.clear();
  for (let fi = 0; fi < G.features.length; fi++) {
    const rt = G.features[fi];
    const f = rt.def;
    if (rt.destroyed) { rt.physBody = undefined; continue; }
    const y = groundH(f.x, f.z);
    if (f.kind === 'trench' || f.kind === 'redoubt' || f.kind === 'stakes') {
      // Parapet-band colliders at visual crest height (earthworks.ts):
      // round shot is absorbed by gabion/earth, passes embrasure lanes
      // and the rear entrance, and no invisible box covers the interior.
      const colliders: any[] = [];
      if (f.kind === 'stakes') {
        const body = G.rapierWorld.createRigidBody(G.RAPIER.RigidBodyDesc.fixed()
          .setTranslation(f.x, y + 0.8, f.z)
          .setRotation({ x: 0, y: Math.sin((f.rot||0)/2), z: 0, w: Math.cos((f.rot||0)/2) }));
        colliders.push(G.rapierWorld.createCollider(
          G.RAPIER.ColliderDesc.cuboid(Math.max(.4, f.w/2), 0.8, Math.max(.4, f.d/2))
            .setRestitution(.2).setFriction(.8), body));
      } else for (const run of earthworkRuns(f, fi)) {
        // split the run at embrasure/entrance gaps
        const gaps = [...run.embrasures.map(e => [e - EW.embrasureW/2, e + EW.embrasureW/2] as const),
          ...(run.entrance !== null ? [[run.entrance - EW.entranceW/2, run.entrance + EW.entranceW/2] as const] : [])]
          .sort((a, b) => a[0] - b[0]);
        const spans: [number, number][] = [];
        let cur = -run.length / 2;
        for (const [g0, g1] of gaps) { if (g0 > cur) spans.push([cur, g0]); cur = Math.max(cur, g1); }
        if (cur < run.length / 2) spans.push([cur, run.length / 2]);
        for (const [a0, a1] of spans) {
          if (a1 - a0 < 1) continue;
          const mid = (a0 + a1) / 2;
          const c = localToWorld(f, run.cx + run.dx * mid + run.nx * 0.2,
                                   run.cz + run.dz * mid + run.nz * 0.2);
          const gy = groundH(c.x, c.z);
          // world dir of the run for the collider yaw
          const d0 = localToWorld(f, run.dx, run.dz), o0 = localToWorld(f, 0, 0);
          const yaw = Math.atan2(-(d0.z - o0.z), d0.x - o0.x);
          const body = G.rapierWorld.createRigidBody(G.RAPIER.RigidBodyDesc.fixed()
            .setTranslation(c.x, gy + run.crestH / 2, c.z)
            .setRotation({ x: 0, y: Math.sin(yaw/2), z: 0, w: Math.cos(yaw/2) }));
          colliders.push(G.rapierWorld.createCollider(
            G.RAPIER.ColliderDesc.cuboid((a1 - a0) / 2, run.crestH / 2, 1.9)
              .setRestitution(.15).setFriction(.85), body));
        }
      }
      earthColliders.set(fi, colliders);
      continue;
    }
    let h = 0;
    if (f.kind==='wall') h = 5.2; else if (f.kind==='building') h = 6; else if (f.kind==='tower') h = 11;
    else if (f.kind==='gate') h = 6; else if (f.kind==='tent') h = 4; else if (f.kind==='fence') h = 1.4;
    else if (f.kind==='hedge') h = HEDGE.coverH;
    else if (f.kind==='supply') h = 2.4;
    else if (isDeployableKind(f.kind)) h = DEPLOYABLES[f.kind].colliderH;
    if (!h) { rt.physBody = undefined; continue; }
    // Deployable depth is the parapet profile, not a solid block:
    // collide as the crest band so shot into the ditch/front slope
    // still meets earth but the firing step behind stays open.
    const depth = isDeployableKind(f.kind) ? Math.min(f.d, 3.4) : f.d;
    const body = G.rapierWorld.createRigidBody(G.RAPIER.RigidBodyDesc.fixed().setTranslation(f.x, y+h/2, f.z)
      .setRotation({ x: 0, y: Math.sin((f.rot||0)/2), z: 0, w: Math.cos((f.rot||0)/2) }));
    G.rapierWorld.createCollider(
      G.RAPIER.ColliderDesc.cuboid(Math.max(.4,f.w/2), h/2, Math.max(.4,depth/2)).setRestitution(.35).setFriction(.7), body);
    rt.physBody = body;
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
  m.deadFacing = m.facing ?? soldierFacing(m.unit, m); // frozen per-man (rear face falls facing out)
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
    emitToast(`${u.name} has fallen! ${mine ? 'Your' : 'The enemy'} army is shaken (-16 morale nearby, -6 far off, no rally bonus).`, mine ? 'bad' : 'good');
    emitSound({ kind: 'bugle', good: !mine });
    // Distance-scaled shock (command.ts): men who saw him fall break
    // harder than the far wing hearing the rumour. The ongoing -16
    // morale-target penalty lives in ballistics.moraleTarget.
    const radius = generalRadius(traitMods(u.side).auraRadius || 1);
    for (const f of G.units) if (f.side === u.side && f !== u && f.state !== 'destroyed')
      f.morale += generalDeathShock(Math.hypot(f.x - u.x, f.z - u.z), radius);
    if (G.scenario.id === 'targoviste' && u.side === 'b') { G.sultanTentStruck = true; G.raidScore += 3; }
  }
  if (aliveMen(u) === 0) { u.state = 'destroyed'; if (u.banner) u.banner.visible = false; }
}

export function effectiveFormation(u: Unit): string {
  // Rout drops the formation: a broken square/schiltron/testudo/
  // shieldwall keeps no braced cover, charge denial or perimeter
  // fire - it is a loose crowd running (label kept for re-dressing
  // after a rally, see morale.beginRout).
  if (u.state === 'routing') return 'loose';
  // No instant square/testudo bonus on click: formation must actually form.
  if ((u.formation==='square'||u.formation==='schiltron'||u.formation==='testudo'||u.formation==='shieldwall') &&
      G.battleTime < u.formationReadyAt) return 'line';
  return u.formation;
}

/** Formations the player may order (Ian Dec 31, #83): column reads as
 *  a dense line in play, so it is not a player choice. The shape and
 *  plan stay for scenarios and AI road columns (Posada), and a player
 *  unit already spawned in column shows it as its current state until
 *  it forms something else - then there is no way back. */
export function playerFormations(u: Unit): string[] {
  const fs = u.def.formations.filter(f => f !== 'column');
  return u.formation === 'column' ? ['column', ...fs] : fs;
}

export function setFormation(u: Unit, f: string) {
  if (u.state === 'routing' || u.state === 'escaped') return; // no dressing a rout
  if (u.formation === f) return;
  u.formation = f;
  // Dressing 12 ft pikes into a new shape is slow work (+2.5 s).
  u.formationReadyAt = G.battleTime + (f==='square' ? 7 : f==='schiltron' ? 6 : f==='testudo' || f==='shieldwall' ? 5 : 2.5)
    + (isPikeWeapon(u.def.weapon) ? 2.5 : 0);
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
  earthwork: 'Earthwork', gabion: 'Gabionade', cheval: 'Cheval de frise',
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
  const frontal = Math.abs(angDiff(toShooter, battleFacing(target))) < 1.0;
  let formationCover = 0, formationName: string | undefined;
  if (frontal && effectiveFormation(target) === 'testudo') {
    formationCover = .78; formationName = 'Testudo';
  } else if (frontal && effectiveFormation(target) === 'shieldwall') {
    formationCover = .5; formationName = 'Shieldwall';
  }
  if (target.formation === 'loose' && formationCover < .22) {
    formationCover = keepsLow(target) ? KNEEL_COVER : .22;
    formationName = keepsLow(target) ? 'Loose order, kneeling' : 'Loose order';
  }
  const shooterUnit = G.units.find(u2 =>
    Math.abs(u2.x-fromX) < 1 && Math.abs(u2.z-fromZ) < 1);
  // Earthwork parapet (earthworks.ts raycast): manning the firing
  // step = frontal parapet cover; behind the parapet without manning
  // = direct shot absorbed by gabion/earth; embrasure lane = partial;
  // climbing the assault slope = exposed. Arced fire goes over.
  const destroyedIdx = new Set(destroyed.map(f => G.features.indexOf(f)));
  const targetBand = bandAt(G.scenario.features, target.x, target.z, destroyedIdx);
  const climbing = targetBand.parapet && !target.onWall;
  const eseg = target.onWall
    ? G.earthSegments.find(s2 => s2.id === target.wallSeg) : undefined;
  if (eseg) {
    const mc = manningCover(eseg, fromX, fromZ);
    if (mc > featureCover) { featureCover = mc; featureName = 'Parapet (firing step)'; }
  } else if (target.onWall && !shooterUnit?.onWall && frontal
      && featureCover < .55) {
    featureCover = .55; featureName = 'Parapet';
  }
  if (arc < 0.6 && !climbing) {
    const eyeY = groundH(fromX, fromZ) + 2.0 + (shooterUnit?.worksH ?? 0);
    const chestY = groundH(target.x, target.z) + 1.45 + target.worksH;
    const ray = earthworkRay(G.scenario.features, fromX, fromZ, eyeY,
      target.x, target.z, chestY, groundH);
    // destroyed works do not absorb
    const rayFeat = ray.blocked || ray.kind === 'embrasure'
      ? G.scenario.features.findIndex((f2, i2) => !destroyedIdx.has(i2)
          && Math.abs(ray.x - f2.x) < f2.w / 2 + 14 && Math.abs(ray.z - f2.z) < f2.d / 2 + 14)
      : -1;
    if (rayFeat >= 0 && ray.blocked && !eseg && featureCover < EW.absorbedCover) {
      featureCover = EW.absorbedCover; featureName = 'Parapet - shot absorbed';
    } else if (rayFeat >= 0 && ray.kind === 'embrasure' && eseg
        && featureCover > EW.embrasureCover) {
      featureCover = EW.embrasureCover; featureName = 'Embrasure lane';
    }
  }
  if (climbing) { featureCover = 0; featureName = 'Climbing parapet - exposed'; }
  // Placed field works (deployment phase): strong vs DIRECT fire,
  // exactly nothing vs arcing fire - applied after exposureRead so
  // its arcing x0.45 works scaling can never leak arrow cover in.
  // Directional geometry lives in deployment-core (unit-tested).
  const workCover = bestDeployableCover(
    G.features.filter(f => isDeployableKind(f.def.kind))
      .map(f => ({ ...f.def, destroyed: f.destroyed })),
    target.x, target.z, fromX, fromZ, arc);
  const read = exposureRead(terrainField(), target.x, target.z, fromX, fromZ, {
    frontage: Math.min(64, unitWidth(target)),
    facing: battleFacing(target),
    // Same sight heights as spotting (units.sightHeightFor): firing
    // step/wall walk raise eye+target over the crest (worksH stand
    // height + 2.0 eye, earthworks model), ducking behind a parapet
    // lowers the target - LOS and shooting cannot disagree.
    eyeH: shooterUnit ? sightHeightFor(shooterUnit, 1.7) : 1.7,
    targetH: sightHeightFor(target, 1.7),
    arc, featureCover, featureName, formationCover, formationName,
    // Dense pike schiltron is a square-like missile target: works/
    // woods cover capped, Falkirk-style (pikeMissileFactor adds the
    // per-hit density term in fireVolley).
    square: effectiveFormation(target) === 'square'
      || (isPikeWeapon(target.def.weapon) && effectiveFormation(target) === 'schiltron'),
    // Destroyed works leave rubble, not cover: their bake coverHeight
    // stamp must not keep stopping shot (ghost fence/wall).
    ignoreCoverAt: destroyed.length ? (x, z) => destroyed.some(f => {
      const d = f.def, rot = d.rot || 0;
      const dx = x - d.x, dz = z - d.z;
      const lx = dx * Math.cos(-rot) - dz * Math.sin(-rot);
      const lz = dx * Math.sin(-rot) + dz * Math.cos(-rot);
      const pad = d.kind === 'trench' || d.kind === 'redoubt' ? 13 : 1;
      return Math.abs(lx) < d.w/2 + pad && Math.abs(lz) < d.d/2 + pad;
    }) : undefined,
  });
  const otherCover = Math.max(featureCover, formationCover, workCover.cover);
  if (arc < 0.4 && duckedBehindParapet(target)) {
    // Behind the parapet reloading: exposure partial credit must not
    // let flat fire shoot invisible men through the work. Arcing
    // fire still drops in; guns need a recently-fired known position
    // (terrainExposure cap feeds their dead-ground gate in updateFire).
    return { ...read, otherCover, canTargetFlat: false, deadGround: true,
      terrainExposure: Math.min(read.terrainExposure, 0.05) };
  }
  if (workCover.cover > read.cover) {
    const name = FEATURE_COVER_NAME[workCover.kind!] ?? 'Field works';
    return {
      ...read,
      exposure: 1 - workCover.cover,
      cover: workCover.cover,
      featureCover: workCover.cover,
      coverName: name,
      coverLabel: `Cover ${Math.round(workCover.cover * 100)}% \u00b7 ${name}`,
      otherCover,
    };
  }
  return { ...read, otherCover };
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
    if (visibleOnly && unseenBy(u, e, d)) continue;
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}

// Engine-core object pools: particles / scheduled hits / gun queue /
// phys bodies are spawned and retired constantly in a firefight.
// Grow-only free lists; sim.ts returns retired objects via the
// recycle* functions. Values and RNG draw order at spawn are
// unchanged, so battle outcomes are identical - only GC churn drops.
const particlePool: Particle[] = [];
export function recycleParticle(p: Particle) {
  if (particlePool.length < 9000) particlePool.push(p);
}
export function pushParticle(x:number,y:number,z:number,vx:number,vy:number,vz:number,
                             life:number,maxLife:number,size:number,kind:number) {
  const p = particlePool.pop() || { x:0,y:0,z:0,vx:0,vy:0,vz:0,life:0,maxLife:0,size:0,kind:0 };
  p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz;
  p.life = life; p.maxLife = maxLife; p.size = size; p.kind = kind;
  G.particles.push(p);
}
type ScheduledHit = typeof G.scheduledHits[number];
const scheduledHitPool: ScheduledHit[] = [];
export function recycleScheduledHit(h: ScheduledHit) {
  if (scheduledHitPool.length < 4096) scheduledHitPool.push(h);
}
function pushScheduledHit(at:number, soldier:Soldier, shooter:Unit, killChance:number) {
  const h = scheduledHitPool.pop() || { at:0, soldier, shooter, killChance:0 };
  h.at = at; h.soldier = soldier; h.shooter = shooter; h.killChance = killChance;
  G.scheduledHits.push(h);
}
type GunQueueEntry = typeof G.gunQueue[number];
const gunQueuePool: GunQueueEntry[] = [];
export function recycleGunQueueEntry(q: GunQueueEntry) {
  if (gunQueuePool.length < 512) gunQueuePool.push(q);
}
function pushGunQueue(at:number, unit:Unit, gun:Gun, target:Unit) {
  const q = gunQueuePool.pop() || { at:0, unit, gun, target };
  q.at = at; q.unit = unit; q.gun = gun; q.target = target;
  G.gunQueue.push(q);
}
export function combatPoolStats() {
  return { particles: particlePool.length, scheduledHits: scheduledHitPool.length,
    gunQueue: gunQueuePool.length };
}

// ============================================================ fire control
// Lane Q target discipline (command.ts pure rules): ordered targets
// are held, incumbents are held through a dwell/margin so volleys do
// not flip-flop between wings, routers are deprioritised while formed
// enemies stand, and a volley into friends is held with the reason
// named in the state word. Applies to player and AI shooters alike.
export function maxAmmo(u: Unit): number {
  if (u.def.missile)
    return Math.round(WEAPONS[u.def.missile].ammo * (traitMods(u.side).ammoMult || 1));
  return u.def.artillery ? 40 : 0;
}

function spawnCentroid(side: string): { x: number; z: number } {
  const spawns = G.scenario.units.filter(sp => sp.side === side);
  if (!spawns.length) return { x: 0, z: side === 'a' ? 120 : -120 };
  return {
    x: spawns.reduce((a, sp) => a + sp.x, 0) / spawns.length,
    z: spawns.reduce((a, sp) => a + sp.z, 0) / spawns.length,
  };
}

export interface WagonRead {
  x: number; z: number; label: string; dist: number;
}

/** Nearest intact wagon park / baggage owned by u's side (ownership
 *  by spawn centroid: the baggage sits behind its own army, so
 *  raiders cannot resupply in the camp they are burning). Null when
 *  the scenario fields no own wagons or they are burned/destroyed. */
export function ownWagon(u: Unit): WagonRead | null {
  const ca = spawnCentroid('a'), cb = spawnCentroid('b');
  let best: WagonRead | null = null;
  for (const f of G.features) {
    if (f.def.kind !== 'supply' || f.destroyed || f.burned) continue;
    if (supplyOwnerSide(f.def.x, f.def.z, ca, cb) !== u.side) continue;
    const dist = Math.hypot(f.def.x - u.x, f.def.z - u.z);
    if (!best || dist < best.dist)
      best = {
        x: f.def.x, z: f.def.z, dist,
        label: f.def.label || 'Supply wagons',
      };
  }
  return best;
}

/** Standing point beside the wagons: offset toward the unit's
 *  approach so it halts next to the park, not inside the blocking
 *  feature footprint. */
export function wagonStandPoint(u: Unit, w: WagonRead): { x: number; z: number } {
  const dx = u.x - w.x, dz = u.z - w.z, d = Math.hypot(dx, dz) || 1;
  return { x: w.x + dx / d * 17, z: w.z + dz / d * 17 };
}

export function fireCandidates(u: Unit, rangeM: number, arc: number,
    opts: { minDist?: number; skipDeadGround?: boolean } = {}): FireCandidate[] {
  const vis = visibilityRange();
  const out: FireCandidate[] = [];
  for (const e of G.units) {
    if (e.side === u.side || e.state === 'destroyed' || e.state === 'escaped') continue;
    if (e.hidden && !e.revealed) continue;
    const d = Math.hypot(e.x - u.x, e.z - u.z);
    if (d > rangeM * 1.02 || d > vis || d < (opts.minDist ?? 0)) continue;
    // Guns shoot at what they can see: dead-ground targets are
    // skipped unless they fired recently (known position, s3.5).
    if (opts.skipDeadGround
        && cachedCoverDetailFor(u, e, 0).terrainExposure <= 0.08
        && G.battleTime - e.lastFiredAt > 12) continue;
    if (unseenBy(u, e, d)) continue;
    const engagedWithFriendly = G.units.some(f =>
      f.side === u.side && f !== u && f.state !== 'destroyed'
      && f.state !== 'escaped' && (f.engaged || e.engaged)
      && Math.hypot(f.x - e.x, f.z - e.z) < 18);
    out.push({
      id: e.id, dist: d, men: aliveMen(e), state: e.state,
      artillery: !!e.def.artillery, general: !!e.def.general,
      mounted: !!e.def.mounted && !e.dismounted,
      dense: effectiveFormation(e) === 'square'
        || effectiveFormation(e) === 'schiltron',
      engagedWithFriendly,
      exposure: arc < 0.4 ? cachedCoverDetailFor(u, e, arc).exposure : 1,
    });
  }
  return out;
}

/** Pick (or hold) u's fire target under the command.ts rules and
 *  record it for dwell/hold readouts. Returns the unit or null. */
export function chooseFireTarget(u: Unit, rangeM: number, arc: number,
    candOpts: { minDist?: number; skipDeadGround?: boolean } = {}): Unit | null {
  const cs = commandState(u);
  // An ordered target inside the guns' minimum range is still the
  // ordered target (point-blank canister); the minimum only keeps
  // fire control from picking a too-close target on its own.
  const effOpts = cs.orderedTargetId != null
    ? { ...candOpts, minDist: 0 } : candOpts;
  const pick = pickFireTarget(fireCandidates(u, rangeM, arc, effOpts), {
    rangeM, now: G.battleTime,
    incumbentId: cs.fireTargetId, incumbentSince: cs.fireTargetSince,
    orderedId: cs.orderedTargetId, artilleryShooter: !!u.def.artillery,
  });
  if (pick.id !== cs.fireTargetId) {
    cs.fireTargetId = pick.id;
    cs.fireTargetSince = G.battleTime;
  }
  return pick.id == null ? null
    : G.units.find(e => e.id === pick.id) || null;
}

/** AI assignment entry: same switch/hold rules, then the attack
 *  order movement already understands. Not an explicit order, so
 *  fire control may still switch it for a closing threat. */
export function assignFireTarget(u: Unit): Unit | null {
  const rangeM = u.def.artillery ? ARTILLERY[u.def.artillery].range
    : u.def.missile ? WEAPONS[u.def.missile].range : 0;
  if (!rangeM) return null;
  const arc = u.def.missile ? WEAPONS[u.def.missile].arc : 0;
  const t = chooseFireTarget(u, rangeM, arc);
  if (t) { u.target = t; u.order = 'attack'; }
  return t;
}

/** Friendly-fire hold read for a shot at target (command.ts rule). */
export function friendlyFireCheck(u: Unit, target: Unit,
    opts: { arc: number; smoke: number; artillery: boolean; canister: boolean }) {
  let near = Infinity, corridor = Infinity;
  for (const f of G.units) {
    if (f.side !== u.side || f === u || f.state === 'destroyed'
        || f.state === 'escaped') continue;
    near = Math.min(near, Math.hypot(f.x - target.x, f.z - target.z));
    const seg = segmentDistance(f.x, f.z, u.x, u.z, target.x, target.z);
    if (seg.t > 0.08 && seg.t < 0.92) corridor = Math.min(corridor, seg.dist);
  }
  return friendlyFireHold({
    ...opts, friendlyNearTargetM: near, friendlyInCorridorM: corridor,
  });
}

/** When the held target is masked by friends, switch to the best
 *  clear target instead of holding forever (ordered targets never
 *  auto-switch: the player/AI said that one, fire holds and says
 *  why). Returns the new target or null to keep holding. */
export function clearAlternateTarget(u: Unit, rangeM: number, arc: number,
    heldId: number,
    checkOpts: { arc: number; smoke: number; artillery: boolean; canister: boolean },
    candOpts: { minDist?: number; skipDeadGround?: boolean } = {}): Unit | null {
  const cs = commandState(u);
  if (cs.orderedTargetId === heldId) return null;
  const cands = fireCandidates(u, rangeM, arc, candOpts)
    .filter(c => c.id !== heldId && c.state !== 'routing')
    .sort((a, b) => fireTargetScore(b, rangeM, !!u.def.artillery)
      - fireTargetScore(a, rangeM, !!u.def.artillery));
  for (const c of cands.slice(0, 6)) {
    const t = G.units.find(e => e.id === c.id);
    if (t && !friendlyFireCheck(u, t, checkOpts).hold) {
      cs.fireTargetId = t.id; cs.fireTargetSince = G.battleTime;
      return t;
    }
  }
  return null;
}

/** FAW arc discipline (Ian: fire-at-will never twists the whole
 *  formation to face its target). True when `target` is the object
 *  of an explicit attack order - movement may turn/move/face the
 *  unit onto it. Anything else is fire-at-will: anchor, facing and
 *  slots stay as ordered, men/guns aim individually inside the arc
 *  (BEHAVIOR.fireArc / artilleryArc), outside it fire holds. */
export function isExplicitFireTarget(u: Unit, target: Unit): boolean {
  return (u.order === 'attack' && u.target === target)
    || peekCommandState(u)?.orderedTargetId === target.id;
}

export function bearingTo(u: Unit, target: Unit): number {
  return Math.atan2(target.x - u.x, -(target.z - u.z));
}

/** Best FAW target inside the firing arc when the picked target sits
 *  outside it: shoot what the formation already faces instead of
 *  turning to the flank pick (or holding while a frontal enemy
 *  stands in range). Null = nothing in arc, hold with state word. */
export function inArcAlternateTarget(u: Unit, rangeM: number, arc: number,
    heldId: number, fireArc: number,
    checkOpts: { arc: number; smoke: number; artillery: boolean; canister: boolean },
    candOpts: { minDist?: number; skipDeadGround?: boolean } = {}): Unit | null {
  const cs = commandState(u);
  if (cs.orderedTargetId === heldId) return null;
  const cands = fireCandidates(u, rangeM, arc, candOpts)
    .filter(c => c.id !== heldId && c.state !== 'routing')
    .sort((a, b) => fireTargetScore(b, rangeM, !!u.def.artillery)
      - fireTargetScore(a, rangeM, !!u.def.artillery));
  for (const c of cands.slice(0, 8)) {
    const t = G.units.find(e => e.id === c.id);
    if (!t) continue;
    if (fawAimOffset(u.facing, bearingTo(u, t), fireArc) === null) continue;
    if (!friendlyFireCheck(u, t, checkOpts).hold) {
      cs.fireTargetId = t.id; cs.fireTargetSince = G.battleTime;
      return t;
    }
  }
  return null;
}

/** Resupply tick, ridden by updateFire so it runs for every unit
 *  every tick without a sim.ts tick-order change: a unit in resupply
 *  mode beside its wagons, halted and not engaged, refills over
 *  time. Returns true while the unit is busy resupplying (fire
 *  control stands down; the men are handing up bundles). */
export function updateResupply(u: Unit, dt: number): boolean {
  const cs = commandState(u);
  if (cs.ammoMode !== 'resupply') return false;
  if (u.state === 'routing' || u.state === 'destroyed' || u.engaged) {
    cs.ammoMode = null; return false;
  }
  const w = ownWagon(u);
  if (!w) { cs.ammoMode = null; return false; } // wagons burned under it
  cs.wagonX = w.x; cs.wagonZ = w.z; cs.wagonLabel = w.label;
  if (w.dist > 24 || u.speedNow > 0.6) return true; // still travelling
  const cap = maxAmmo(u);
  if (u.ammo >= cap) {
    cs.ammoMode = null;
    if (!cs.resupplyAnnounced) {
      cs.resupplyAnnounced = true;
      const mine = u.side === G.playerSide && !G.aiVsAi;
      emitToast(`${u.name} resupplied at ${w.label.toLowerCase()} (${countNoun(Math.round(u.ammo), 'volley')}).`,
        mine ? 'good' : '');
    }
    return false;
  }
  const smoke = u.def.missile ? WEAPONS[u.def.missile].smoke : 0;
  u.ammo = Math.min(cap,
    u.ammo + resupplyRatePerS({ artillery: !!u.def.artillery, smoke }) * dt);
  u.reload = Math.max(u.reload, 1.2); // no volley mid-handover
  return true;
}

export function spawnParticles(x:number,y:number,z:number,n:number,kind:number,spread=1,up=1.4,life=2.2) {
  for (let i = 0; i < n; i++) {
    if (G.particles.length > 8800) return;
    pushParticle(x+(G.rng()-.5)*spread*2, y+(G.rng()-.5)*.5, z+(G.rng()-.5)*spread*2,
      (G.rng()-.5)*1.6 + .55, G.rng()*up, (G.rng()-.5)*1.6 + .22,
      life*(0.6+G.rng()*.8), life, 1, kind);
  }
}

// ============================================================ missile fire
// Trail ribbons (art/trails.ts) read battle time through this one getter;
// allocated once, never per arrow.
const trailClock = () => G.battleTime;

// fireVolley scratch (not reentrant: volleys never nest). Arrays and
// man-target objects are reused; contents/order/RNG identical.
const volleyShooters: Soldier[] = [];
const volleyTargets: Soldier[] = [];
const volleyManTargets: { x:number; y:number; z:number; alive:boolean }[] = [];
const smokeDir = new THREE.Vector3();
const smokeMuzzle = new THREE.Vector3();
const smokeMid = new THREE.Vector3();

export function fireVolley(u: Unit, target: Unit) {
  const wkey = u.def.missile!;
  const w = WEAPONS[wkey];
  // Perimeter fire comes from the face that bears on the target (plus
  // its diagonal corners), never sampled round the whole square: a
  // rear-face volley is fired by rear-face men facing out the rear.
  // Pooled shooter/target arrays (engine-core): no per-volley alloc.
  const targetBearing = Math.atan2(target.x - u.x, -(target.z - u.z));
  const shooters = volleyShooters; shooters.length = 0;
  for (const m of faceMenToward(u, targetBearing)) shooters.push(m);
  if (!shooters.length) return; // bearing face wiped out: no fire through the square
  let aliveCount = 0;
  for (const m of u.men) if (m.alive) aliveCount++;
  let frac = u.formation === 'loose' ? .95 : isPerimeterFormation(u.formation) ? .27 : u.formation==='column' ? .4 : u.def.mounted ? .8 : .68;
  const platoon = u.fireDrill === 'platoon' && w.smoke > 0;
  if (platoon) frac *= .5; // platoons ripple: half the men, three times as often
  const nShoot = Math.min(shooters.length, Math.max(3, Math.floor(aliveCount * frac)));
  const targetsAll = volleyTargets; targetsAll.length = 0;
  for (const e of G.units) {
    if (e.state === 'destroyed') continue;
    if (e.side === u.side) {
      // friendly troops inside the beaten zone are at real risk
      if (e !== u && Math.hypot(e.x-target.x, e.z-target.z) < 12)
        for (const m of e.men) if (m.alive && G.rng() < .3) targetsAll.push(m);
      continue;
    }
    if (Math.hypot(e.x-target.x, e.z-target.z) < 26)
      for (const m of e.men) if (m.alive) targetsAll.push(m);
  }
  if (!targetsAll.length) return;
  const manTargets = volleyManTargets;
  for (let i = 0; i < targetsAll.length; i++) {
    const m = targetsAll[i];
    let t = manTargets[i];
    if (!t) { t = { x: 0, y: 0, z: 0, alive: true }; manTargets[i] = t; }
    t.x = m.x; t.y = m.y; t.z = m.z; t.alive = true;
  }
  // Keep capacity: surplus targets marked dead (resolveMusketShot
  // skips them) instead of truncating away the pooled objects.
  for (let i = targetsAll.length; i < manTargets.length; i++)
    manTargets[i].alive = false;
  // Exposure model (Lane F): casualties scale by ray-march exposure;
  // arcing fire arcs over crest/works but falls through crowns, and
  // dead-ground targets take arcing fire at half quality (s3.1).
  const coverDetail = coverDetailFor(target, u.x, u.z, w.arc);
  const cover = coverDetail.cover;
  const range = Math.hypot(u.x-target.x, u.z-target.z);
  let quality = u.def.quality / w.sigma * (traitMods(u.side).missileQuality || 1);
  if (G.smokeBank) quality *= clamp(1 - G.smokeBank.densityAt(smokeMid.set((u.x+target.x)/2, groundH(u.x,u.z)+2, (u.z+target.z)/2), G.battleTime) * .16, .55, 1);
  if (u.side !== G.playerSide && !G.aiVsAi) quality *= G.difficulty==='hard' ? 1.15 : G.difficulty==='easy' ? .8 : 1;
  if (G.scenario.weather === 'fog') quality *= .68;
  if (G.scenario.weather === 'night') quality *= .6;
  if (u.speedNow > .6) quality *= .62;
  const heightAdv = groundH(u.x,u.z) + u.worksH - groundH(target.x,target.z) - target.worksH;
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
      // Shield cover reads the victim's own facing: a square's rear
      // face shields face the rear, so rear fire meets shields too.
      const frontal = Math.abs(angDiff(toShooter, soldierFacing(victim.unit, victim))) < 1.1;
      let killChance = w.penetration * (1 - victim.unit.def.armor*.72) *
        (1 - victim.unit.def.shield * (frontal ? .52 : .14));
      if (effectiveFormation(victim.unit) === 'testudo' && frontal) killChance *= .6; // capped stack ~87% total, not 94%
      if (isPikeWeapon(victim.unit.def.weapon))
        killChance *= pikeMissileFactor({ formation: effectiveFormation(victim.unit), speed: victim.unit.speedNow });
      // Tuning-longer: missile lethality x0.68 (was x0.78) - volleys
      // still decide Agincourt/Plevna, but a garrison or vanguard is
      // not annihilated by fire alone before melee can happen.
      killChance = clamp(killChance * .68, .03, .92);
      pushScheduledHit(G.battleTime + travel*(0.85+G.rng()*.3) + (G.rng()<.06 ? 1.5+G.rng()*2.5 : G.rng()*.7), victim, u, killChance);
    }
    // tracer / arrow visual
    if (w.smoke > 0) {
      if (s % 3 === 0) {
        const dx = aim.x-shooter.x, dz = aim.z-shooter.z;
        pushParticle(shooter.x, shooter.y+1.5, shooter.z,
          dx/travel, (aim.y+1-shooter.y-1.5)/travel, dz/travel,
          travel, travel, .4, 3);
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
  u.reloadTotal = u.reload; // reload-animation progress denominator (Lane H)
  u.lastFiredAt = G.battleTime; u.volleyAt = G.battleTime;
  u.revealed = true;
  G.stats.shotsFired += nShoot;
  if (w.smoke > 0) {
    // Muzzle flash at the firing face's centroid, not the unit front.
    let fx = u.x, fz = u.z;
    if (shooters.length) {
      fx = shooters.reduce((a, m) => a + m.x, 0) / shooters.length;
      fz = shooters.reduce((a, m) => a + m.z, 0) / shooters.length;
    }
    if (G.smokeBank) {
      // Footage gap #8: one small puff per SHOOTER at his own muzzle, so
      // the bank's continuity comes from the front rank itself (and gaps
      // show where men have fallen). Same shooter sampling as the firing
      // loop above; ~1 in 14 skipped as misfires (hash, no extra rng
      // draws, so sim randomness is unchanged). Platoon fire halves
      // nShoot, so its bank is half as dense and ripples, as it should.
      for (let s = 0; s < nShoot; s++) {
        if ((s * 37 + u.id * 11) % 14 === 0) continue; // misfire: no puff
        const shooter = shooters[Math.floor(s * shooters.length / nShoot)];
        // Smoke leaves along the shooter's own outward facing
        // (pooled vectors, engine-core).
        const sf = soldierFacing(u, shooter);
        const fwdX = Math.sin(sf), fwdZ = -Math.cos(sf);
        const dir = smokeDir.set(fwdX, .04, fwdZ);
        const muzzle = smokeMuzzle.set(
          shooter.x + fwdX * .95, shooter.y + 1.5, shooter.z + fwdZ * .95);
        if (u.def.missile === 'rifle1877') G.smokeBank.rifleShot1877(G.battleTime, muzzle, dir);
        else G.smokeBank.musketShot(G.battleTime, muzzle, dir);
      }
    }
    spawnParticles(fx, groundH(fx,fz)+1.5, fz, 10, 2, unitWidth(u)*.4, .4, .22); // muzzle flash
  }
  const camD = Math.hypot(u.x-G.cam.x, u.z-G.cam.z);
  const vol = clamp(1.15 - camD/260, .06, .95);
  if (w.smoke > 0) emitSound({ kind: 'volley', volume: vol, muskets: nShoot, x: u.x, z: u.z });
  else if (wkey === 'bow' || wkey === 'compositeBow') emitSound({ kind: 'thud', volume: vol*.25 });
  // Staged alarm (objectives.ts ALARM_VOLLEY; literal, see there).
  if (G.scenario.id === 'targoviste') G.alarm = Math.min(100, G.alarm + (w.smoke>0 ? 2 : 0.8));
  if (u.hidden) u.revealed = true;
  void hits;
}

// Projectile mesh pool (ball/pellet/bolt share geometry+material;
// canister alone spawns 26 pellet meshes per shot) + PhysBody pool.
const projectileMeshPool: Record<string, THREE.Mesh[]> = { ball: [], pellet: [], bolt: [] };
function obtainProjectileMesh(kind: string, geo: THREE.BufferGeometry,
                              mat: THREE.Material): THREE.Mesh {
  const mesh = projectileMeshPool[kind]?.pop() || new THREE.Mesh(geo, mat);
  mesh.scale.setScalar(1); mesh.rotation.set(0, 0, 0);
  mesh.quaternion.identity(); mesh.visible = true;
  return mesh;
}
function recycleProjectileMesh(kind: string, mesh: THREE.Object3D) {
  const pool = projectileMeshPool[kind];
  if (pool && pool.length < 256) pool.push(mesh as THREE.Mesh);
  else if (kind === 'debris' || kind === 'rock' || kind === 'log')
    (mesh as THREE.Mesh).geometry?.dispose(); // unique geometry per spawn
}
const physBodyPool: PhysBody[] = [];

export function spawnPhysBody(kind: string, mesh: THREE.Object3D, x:number,y:number,z:number,
                       vx:number,vy:number,vz:number, radius:number, mass:number,
                       restitution:number, unit: Unit | null, angularDamping = .45): PhysBody | null {
  if (!G.rapierWorld || !G.worldGroup) { recycleProjectileMesh(kind, mesh); return null; }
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
  const pb: PhysBody = physBodyPool.pop() ||
    { body, mesh, kind, unit, life: 0, radius, pierced: 0, hitSet: new Set() };
  pb.body = body; pb.mesh = mesh; pb.kind = kind; pb.unit = unit;
  pb.life = kind==='debris' ? 7 : 16; pb.radius = radius; pb.pierced = 0;
  pb.hitSet.clear();
  if (pb.featHits) pb.featHits.clear(); else pb.featHits = new Set();
  G.physBodies.push(pb);
  return pb;
}

export const ballGeo = new THREE.SphereGeometry(.21, 10, 8);

export const pelletGeo = new THREE.SphereGeometry(.07, 6, 5);

export const boltGeo = new THREE.CylinderGeometry(.05,.02,1.7,6);

export function fireGun(u: Unit, gun: Gun, target: Unit) {
  const aimX = target.x + (G.rng()-.5)*7, aimZ = target.z + (G.rng()-.5)*7;
  fireGunAt(u, gun, aimX, aimZ, groundH(aimX, aimZ) + 1, target);
}

/** One gun at an aim point. Unit fire passes the target (canister
 *  read); batter fire (#114) passes a wall section centre at wall
 *  height and always shoots round shot. */
export function fireGunAt(u: Unit, gun: Gun, aimX: number, aimZ: number,
                          aimY: number, target: Unit | null = null) {
  const art = ARTILLERY[u.def.artillery!];
  const gx = gun.x, gz = gun.z, gy = groundH(gx,gz) + 1.25;
  // Canister read is to the real target, not the scattered aim point
  // (#114 review): a gun near the canister limit must not switch
  // shot type on aim scatter. Batter fire passes no target and
  // always shoots round shot.
  const range = target ? Math.hypot(target.x-gx, target.z-gz)
    : Math.hypot(aimX-gx, aimZ-gz);
  const canister = !!target && u.artilleryMode === 'canister' && art.canisterRange > 0 && range < art.canisterRange*1.25;
  const dx = aimX-gx, dz = aimZ-gz;
  const dh = Math.hypot(dx,dz) || 1;
  const dy = aimY - gy;
  gun.recoil = 1;
  G.stats.cannonFired++;
  const camD = Math.hypot(gx-G.cam.x, gz-G.cam.z);
  emitSound({ kind: 'cannon', volume: clamp(1.2 - camD/320, .1, 1), x: gx, z: gz });
  if (G.smokeBank && !art.bolt) G.smokeBank.cannonShot(G.battleTime,
    smokeMuzzle.set(gx + dx/dh*2.4, gy, gz + dz/dh*2.4), smokeDir.set(dx/dh, .05, dz/dh));
  else spawnParticles(gx + dx/dh*2, gy, gz + dz/dh*2, 2, 0, 1.7, 1.9, 13);
  spawnParticles(gx + dx/dh*2, gy, gz + dz/dh*2, 6, 2, .8, .5, .2);
  if (G.scenario.id === 'targoviste') G.alarm = Math.min(100, G.alarm + 3); // staged alarm, objectives.ts
  if (canister) {
    const speed = 165;
    for (let i = 0; i < 26; i++) {
      const lat = gaussian(G.rng) * .061, vert = gaussian(G.rng) * .05; // ~3.5deg sigma
      const px = -dz/dh, pz = dx/dh;
      const vx = (dx/dh + px*lat) * speed, vz = (dz/dh + pz*lat) * speed;
      const vy = (dy/dh + vert + .012) * speed;
      const mesh = obtainProjectileMesh('pellet', pelletGeo, MAT.iron);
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
    const mesh = obtainProjectileMesh('bolt', boltGeo, MAT.woodDark);
    mesh.castShadow = true;
    spawnPhysBody('bolt', mesh, gx+dx/dh*2, gy+.3, gz+dz/dh*2, vx, vy, vz, .16, 2.2, .12, u, .1);
    // one thick dark trail so the bolt reads map-wide, matching its
    // solved elevation (apex from vy) and time to the aim point
    if (G.worldGroup) spawnTrail(G.worldGroup, trailClock, trailProfileFor('bolt'),
      G.quality === 'low' ? 1.15 : 1,
      gx+dx/dh*2, gy+.3, gz+dz/dh*2, aimX, groundH(aimX,aimZ)+1, aimZ,
      Math.min(30, vy*vy/(2*g)), dh/Math.max(vh, 1), 0);
  } else {
    const mesh = obtainProjectileMesh('ball', ballGeo, MAT.iron);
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

/** A wall section/gate falls (#114): cut it out of the walk graph
 *  (neighbours unlink, ramps on it go), and drop any regiment with
 *  men or formation slots over it back inside with some losses -
 *  nobody floats on a missing wall, including a flank overhanging a
 *  section beside the regiment's centre. A regiment whose wall
 *  path crosses the gap but whose men are still clear halts where
 *  it stands instead of walking the gap in mid-air. The drop shifts
 *  the regiment inward by the wall's thickness (never its length),
 *  so each man lands near where he stood. Rubble stays passable:
 *  destroyed features already leave movement collision. */
export function collapseWallFeature(f: FeatureRT) {
  const tag = f.def.tag || '';
  const sectionId = tag.startsWith('fort:section:')
    ? `fort-${tag.split(':')[2]}-${tag.split(':')[3]}`
    : tag === 'fort:gate' ? 'fort-gate' : null;
  const gone = new Set(G.wallSegments
    .filter(s2 => sectionId
      ? s2.sectionId === sectionId || s2.id.startsWith(sectionId + '-')
      : Math.abs(s2.cx - f.def.x) <= f.def.w / 2 + 2
        && Math.abs(s2.cz - f.def.z) <= f.def.d / 2 + 2)
    .map(s2 => s2.id));
  // Ramps/stairs that fall with the section: bodies resting on one
  // (e.g. at its top, just inside the section rect) lose their
  // support too, so the body drop below needs their footprints.
  const removedStairs = G.wallStairs.filter(st => gone.has(st.segmentId));
  if (gone.size) {
    G.wallSegments = G.wallSegments.filter(s2 => !gone.has(s2.id));
    for (const s2 of G.wallSegments)
      s2.neighbours = s2.neighbours.filter(id => !gone.has(id));
    // The ramp/stair model goes with its section: a ramp standing
    // alone behind the breach reads as a bug, not as rubble.
    for (const st of G.wallStairs.filter(st2 => gone.has(st2.segmentId))) {
      const model = G.worldGroup?.children
        .find(c => c.name === `wall-stair:${st.id}`);
      if (model) model.visible = false;
    }
    G.wallStairs = G.wallStairs.filter(st => !gone.has(st.segmentId));
  }
  const inGap = (x: number, z: number, margin = .5) =>
    Math.abs(x - f.def.x) <= f.def.w / 2 + margin
    && Math.abs(z - f.def.z) <= f.def.d / 2 + margin;
  // Segment vs gap rect (Liang-Barsky), for wall-path legs.
  const legCrossesGap = (x1: number, z1: number, x2: number, z2: number) => {
    let t0 = 0, t1 = 1;
    const dx = x2 - x1, dz = z2 - z1;
    for (const [p, q] of [[-dx, x1 - (f.def.x - f.def.w / 2 - .5)],
        [dx, f.def.x + f.def.w / 2 + .5 - x1],
        [-dz, z1 - (f.def.z - f.def.d / 2 - .5)],
        [dz, f.def.z + f.def.d / 2 + .5 - z1]] as const) {
      if (p === 0) { if (q < 0) return false; continue; }
      const r = q / p;
      if (p < 0) { if (r > t1) return false; t0 = Math.max(t0, r); }
      else { if (r < t0) return false; t1 = Math.min(t1, r); }
    }
    return true;
  };
  // Inward across the wall's thickness, toward the objective.
  const obj = G.scenario.objective;
  const horiz = f.def.w >= f.def.d;
  const thickness = horiz ? f.def.d : f.def.w;
  const inX = horiz ? 0 : Math.sign((obj.x ?? 0) - f.def.x) || -1;
  const inZ = horiz ? Math.sign((obj.z ?? 0) - f.def.z) || -1 : 0;
  const innerProj = (horiz ? f.def.z * inZ : f.def.x * inX) + thickness / 2;
  for (const u2 of G.units) {
    if (u2.state === 'destroyed' || u2.state === 'escaped') continue;
    const slots = formationSlots(u2);
    const slotPts = slots.map(sl => slotWorld(u2, sl));
    const overGap = u2.onWall && (inGap(u2.x, u2.z)
      || slotPts.some(w => inGap(w.x, w.z))
      || u2.men.some(m => m.alive && inGap(m.x, m.z)));
    if (overGap) {
      const cas = Math.max(1, Math.round(aliveMen(u2) * .08));
      applyCasualties(u2, cas, null);
      u2.morale -= 8;
      u2.onWall = false; u2.wallSeg = null; u2.wallPath = [];
      u2.worksH = 0; u2.wallBlend = 0; u2.hasDest = false;
      u2.order = 'idle'; u2.target = null;
      // Shift inward past the inner face, at least a thickness, so
      // the whole formation lands inside near where it stood.
      const minProj = Math.min(u2.x * inX + u2.z * inZ,
        ...slotPts.map(w => w.x * inX + w.z * inZ));
      const shift = Math.max(thickness + 2, innerProj + 1 - minProj);
      u2.x += inX * shift; u2.z += inZ * shift;
      u2.destX = u2.x; u2.destZ = u2.z;
      u2.men.forEach((m, i) => {
        if (!m.alive) return;
        const sl = slots[i] || { x: 0, z: 0 };
        m.slotX = sl.x; m.slotZ = sl.z;
        const w = slotWorld(u2, sl);
        m.x = w.x; m.z = w.z; m.y = groundH(w.x, w.z);
      });
      continue;
    }
    // Climbers on ladders against the fallen section come back down:
    // there is no walkway left to climb onto.
    if (u2.ladderT > 0 && inGap(u2.ladderX, u2.ladderZ, 3)) {
      u2.ladderT = 0; u2.climbed = 0; u2.hasDest = false;
      u2.order = 'idle'; u2.target = null; u2.wallSeg = null;
      continue;
    }
    // In transit along the walk (or heading up to it): if a wall leg
    // crosses the gap, halt clear of it rather than cross in mid-air.
    if (!u2.wallPath.length || u2.state === 'routing') continue;
    let px = u2.x, pz = u2.z, crosses = false;
    for (const wp of u2.wallPath) {
      if (wp.onWall && wp.h === undefined
          && legCrossesGap(px, pz, wp.x, wp.z)) { crosses = true; break; }
      px = wp.x; pz = wp.z;
    }
    if (!crosses && !gone.has(u2.wallSeg ?? '')) continue;
    u2.wallPath = []; u2.hasDest = false;
    u2.order = 'idle'; u2.target = null;
    u2.destX = u2.x; u2.destZ = u2.z;
    if (u2.onWall) {
      // Stay on the intact walk; re-anchor to the nearest segment
      // still standing (wallSeg held the destination, now gone).
      let best: string | null = null, bd = Infinity;
      for (const s2 of G.wallSegments) {
        const d = Math.hypot(s2.cx - u2.x, s2.cz - u2.z);
        if (d < bd) { bd = d; best = s2.id; }
      }
      u2.wallSeg = best;
    } else { u2.wallSeg = null; u2.worksH = 0; }
    if (isPlayer(u2))
      emitToast(`${u2.name}: the walkway ahead has fallen - halting clear of the gap.`, 'bad');
  }
  // Bodies over the gap drop too, whichever regiment they belonged
  // to (the drop above only repositions living men of regiments it
  // shifts, so the dead were left hanging over the breach).
  const onRemovedStair = (x: number, z: number) => removedStairs.some(st =>
    distToSegment(x, z, st.groundX, st.groundZ, st.topX, st.topZ)
      <= (st.width ?? 4.6) / 2); // 4.6 = STAIR_WIDTH (walls.ts)
  for (const u2 of G.units) for (const m of u2.men)
    if (!m.alive && (inGap(m.x, m.z, 0) || onRemovedStair(m.x, m.z)))
      m.y = groundH(m.x, m.z);
  // Guns battering it stand down to fire at will.
  for (const u2 of G.units) {
    const cs = peekCommandState(u2);
    if (cs && cs.batterFeature !== null
        && G.features[cs.batterFeature] === f) cs.batterFeature = null;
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
      // feature damage / debris: ONE strike per projectile per
      // feature, and only on an actual strike. The old read charged
      // damage every physics step inside the whole expanded rect,
      // so a single round shot crossing a redoubt breached it (and
      // every trench behind it) in the first salvo at Plevna,
      // stripping parapet cover before the assault arrived.
      if (speed > 14 && (pb.kind==='ball' || pb.kind==='rock' || pb.kind==='bolt')) {
        for (let fi = 0; fi < G.features.length; fi++) {
          const f = G.features[fi];
          if (f.destroyed || f.def.kind==='woods') continue;
          if (pb.featHits?.has(fi)) continue;
          // Parapet works/stakes: strike = parapet band below crest
          // (earthworks.shotStrikesWork); flying over the interior
          // damages nothing. Placed works can face any compass
          // point: oriented rect below collider height. Other
          // features keep the rect read.
          const strikes = (f.def.kind==='trench' || f.def.kind==='redoubt'
              || f.def.kind==='stakes')
            ? shotStrikesWork(f.def, fi, t.x, t.y, t.z, groundH)
            : isDeployableKind(f.def.kind)
              ? pointInRect(workRect(f.def), t.x, t.z, 1)
                && t.y < groundH(t.x, t.z) + DEPLOYABLES[f.def.kind].colliderH + 0.5
              : Math.abs(t.x-f.def.x) < f.def.w/2+1
                && Math.abs(t.z-f.def.z) < f.def.d/2+1
                && t.y < groundH(f.def.x,f.def.z) + 7;
          if (strikes) {
            pb.featHits?.add(fi);
            const prevStage = damageStage(f.hp, f.maxHp);
            // Bastions cannot be breached (#25): shot chips debris off,
            // hp never falls, so a bastion can never collapse.
            if (!isBastionFeature(f.def))
              f.hp -= featureShotDamage(f.def.kind, speed, pb.kind, f.def.tag);
            const isEW = f.def.kind==='trench' || f.def.kind==='redoubt' || f.def.kind==='stakes';
            if (isEW && f.hp > 0 && damageStage(f.hp, f.maxHp) !== prevStage) {
              setEarthworkDamage(f.group, 'damaged');
              emitToast(`${f.def.label || 'Earthwork'} is battered - gabions slumping, crest shot away.`, '');
              spawnDebris(t.x, t.y, t.z, 8, MAT.wood);
            }
            if (f.hp <= 0 && (isEW || f.def.kind==='fence' || f.def.kind==='gate' || f.def.kind==='tent' || f.def.kind==='supply' || f.def.kind==='wall' || isDeployableKind(f.def.kind))) {
              f.destroyed = true;
              if (f.physBody && G.rapierWorld) {
                G.rapierWorld.removeRigidBody(f.physBody);
                f.physBody = undefined;
              }
              if (isDeployableKind(f.def.kind)) {
                // Earth/gabions slump to a low rubble bank; a smashed
                // cheval is gone. Cover reads destroyed and stops.
                if (f.def.kind === 'cheval') f.group.visible = false;
                else f.group.scale.y = .28;
                const mineWork = f.def.side === G.playerSide && !G.aiVsAi;
                emitToast(`${FEATURE_COVER_NAME[f.def.kind]} destroyed by artillery fire!`,
                  mineWork ? 'bad' : 'good');
              }
              if (f.def.kind === 'wall') { // passable rubble slope stays visible
                f.group.scale.y = .22;
                for (let ri = 0; ri < 9; ri++) {
                  const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(.8+G.rng()*1.4, 0), MAT.rock);
                  rock.position.set((G.rng()-.5)*f.def.w*.8, .5+G.rng()*1.1, (G.rng()-.5)*7);
                  rock.rotation.set(G.rng()*3, G.rng()*3, G.rng()*3); rock.castShadow = true;
                  f.group.add(rock);
                }
              } else if (isEW) {
                // Breached work: slumped parapet stays as rubble, cover
                // and colliders go, garrison forced off the firing step.
                setEarthworkDamage(f.group, 'breached');
                const fi = G.features.indexOf(f);
                for (const c of earthColliders.get(fi) ?? []) c.setEnabled?.(false);
                for (const u2 of G.units) {
                  const seg = G.earthSegments.find(s2 => s2.id === u2.wallSeg);
                  if (seg && seg.featureIdx === fi && u2.onWall) {
                    u2.onWall = false; u2.wallSeg = null; u2.worksH = 0; u2.wallPath = [];
                  }
                }
                emitToast(`Breach! ${f.def.label || 'The earthwork'} parapet collapses - the work is open.`, 'good');
              } else if (f.def.kind !== 'earthwork' && f.def.kind !== 'gabion')
                f.group.visible = false; // earth/gabion rubble bank stays visible (slumped above)
              if (f.def.kind === 'wall' || f.def.kind === 'gate')
                collapseWallFeature(f);
              if (f.def.kind === 'wall') emitToast('Breach! A wall section collapses into rubble.', 'good');
              spawnDebris(f.def.x, groundH(f.def.x,f.def.z)+2, f.def.z, 10,
                f.def.kind==='tent' ? MAT.tent : isDeployableKind(f.def.kind) && f.def.kind!=='cheval' ? MAT.earth : MAT.wood);
              if (f.def.kind === 'gate') emitToast('The gate is smashed open!', 'good');
            } else if ((f.def.kind==='wall' || f.def.kind==='gate')
                && sectionStage(f.hp, f.maxHp) === 'damaged') {
              // Half-wrecked must look half-wrecked (#25 s6), read as a
              // fraction: the old absolute hp<450 staged a fresh 420hp
              // fort section as damaged on the first hit.
              if (f.group.scale.y > .8)
                emitToast(`The ${f.def.kind === 'gate' ? 'gate' : 'wall section'} is battered - half wrecked.`, '');
              f.group.scale.y = .72;
              if (G.rng() < .5) spawnDebris(t.x, t.y, t.z, 3, MAT.stone);
            }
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
      recycleProjectileMesh(pb.kind, pb.mesh);
      pb.life = -1e9; // retire sentinel for the compaction below
    }
  }
  // One order-preserving compaction (debris spawned during the loop
  // sits past the original length and is kept, as with splice).
  let w = 0;
  for (let r = 0; r < G.physBodies.length; r++) {
    const pb = G.physBodies[r];
    if (pb.life === -1e9) { if (physBodyPool.length < 512) physBodyPool.push(pb); continue; }
    G.physBodies[w++] = pb;
  }
  G.physBodies.length = w;
}

// Per-face square reloads: each face loaded independently, circling
// cavalry meets a fresh face, opposite faces engage simultaneously.
const squareFaceReload = new WeakMap<Unit, number[]>();

/** Artillery auto-target: ordered target held, incumbent held
 *  through dwell/margin, counter-battery and dense square/schiltron
 *  scoring, dead ground skipped (command.ts pickFireTarget via
 *  chooseFireTarget). Default behavior (traverse, ai.ts) and the HUD
 *  state word read this SAME picker updateFire shoots with - no
 *  display-only target. Player ammunition is never chosen here
 *  (manual); AI crews use canisterDiscipline below. */
export function pickArtilleryTarget(u: Unit): Unit | null {
  if (!u.def.artillery) return null;
  const art = ARTILLERY[u.def.artillery];
  return chooseFireTarget(u, art.range, 0,
    { minDist: 26, skipDeadGround: true });
}

// ============================================================ guns vs cavalry
// Module-local gun state (no core contract change): capture/spiking
// and the silenced read, keyed by unit object so a new battle starts
// clean. Pure rules in ballistics.ts (cav-arty lane).
interface GunState {
  captured: boolean; cavOnGunsS: number;
  silenced: boolean; silencedReason: string; announcedSilenced: boolean;
}
const gunStates = new WeakMap<Unit, GunState>();
function gunState(u: Unit): GunState {
  let s = gunStates.get(u);
  if (!s) {
    s = { captured: false, cavOnGunsS: 0, silenced: false,
      silencedReason: '', announcedSilenced: false };
    gunStates.set(u, s);
  }
  return s;
}
/** Captured/spiked read for HUD/debug consumers. */
export function gunsCaptured(u: Unit): boolean {
  return gunStates.get(u)?.captured ?? false;
}

/** Formed friendly foot covering this battery, 0..1 (pure strength
 *  in ballistics.artillerySupportStrength). Guns manning a work are
 *  covered by the parapet itself. */
export function artillerySupport(u: Unit): number {
  if (!u.def.artillery) return 0;
  if (u.onWall) return 0.65;
  const cands = [];
  for (const f of G.units) {
    if (f === u || f.side !== u.side) continue;
    if (f.state === 'destroyed' || f.state === 'escaped') continue;
    const dist = Math.hypot(f.x - u.x, f.z - u.z);
    if (dist > 75) continue;
    cands.push({
      men: aliveMen(f), dist,
      formed: f.speedNow < 1.6 || isSquareLike(f),
      squareLike: isSquareLike(f),
      routing: f.state === 'routing',
      artillery: !!f.def.artillery,
      mounted: !!f.def.mounted && !f.dismounted,
      morale: f.morale,
    });
  }
  return artillerySupportStrength(cands);
}

function nearestEnemyMounted(u: Unit): { unit: Unit; dist: number; closing: number } | null {
  let best: Unit | null = null, bd = Infinity, closing = 0;
  for (const e of G.units) {
    if (e.side === u.side || !e.def.mounted || e.dismounted) continue;
    if (e.state === 'destroyed' || e.state === 'escaped' || e.state === 'routing') continue;
    if (e.hidden && !e.revealed) continue;
    const dx = u.x - e.x, dz = u.z - e.z;
    const d = Math.hypot(dx, dz);
    if (d >= bd) continue;
    // Closing speed: component of the horse's heading toward the guns.
    const hx = Math.sin(e.facing), hz = -Math.cos(e.facing);
    best = e; bd = d;
    closing = d > 0.01 ? e.speedNow * (hx * dx + hz * dz) / d : e.speedNow;
  }
  return best ? { unit: best, dist: bd, closing } : null;
}

/** AI crew discipline read for this battery right now (mode + hold).
 *  ai.ts sets the same mode on its tick; combat applies holdFire at
 *  the moment of firing. Player batteries: callers must not apply
 *  the mode - ammunition is manual. */
export function artilleryDiscipline(u: Unit) {
  const art = ARTILLERY[u.def.artillery!];
  const threat = nearestEnemyMounted(u);
  // Only closing (or already close) horse owns the ammo choice;
  // parked cavalry 200 m away must not stop canister against the
  // infantry actually in front of the muzzles.
  const target = threat && threat.dist < art.canisterRange * 2.6
    && (threat.closing >= 2 || threat.dist < art.canisterRange * 0.92)
    ? threat : null;
  const read = canisterDiscipline({
    range: target ? target.dist : Infinity,
    canisterRange: art.canisterRange,
    targetMounted: !!target,
    closingSpeed: target ? target.closing : 0,
    angleAbs: target
      ? Math.abs(angDiff(Math.atan2(target.unit.x - u.x,
          -(target.unit.z - u.z)), u.facing)) : 0,
    loaded: u.reload <= 0,
    reloadSeconds: art.reload,
  });
  return { ...read, threat: target?.unit ?? null };
}

/** Per-tick gun state: silenced read + capture timer. Runs from
 *  updateFire for every artillery unit, loaded or not, routing or
 *  not - horse left on an abandoned battery spikes the guns while
 *  the reload clock is irrelevant. */
function updateGunState(u: Unit, dt: number) {
  const s = gunState(u);
  const threat = nearestEnemyMounted(u);
  const aliveFrac = u.initial > 0 ? aliveMen(u) / u.initial : 0;
  const read = gunsSilencedRead({
    captured: s.captured, crewState: u.state, crewAliveFrac: aliveFrac,
    enemyMountedDist: threat ? threat.dist : Infinity,
    crewEngagedMounted: u.engaged && !!threat && threat.dist < 26,
  });
  s.silenced = read.silenced; s.silencedReason = read.reason;
  if (read.silenced) commandState(u).holdReason = read.reason;
  const crewGone = u.state === 'routing' || u.state === 'destroyed'
    || aliveFrac < 0.25;
  if (!s.captured && threat && threat.dist < 20 && crewGone) {
    s.cavOnGunsS += dt;
    const cap = gunCaptureRead({
      secondsCavOnGuns: s.cavOnGunsS,
      support: artillerySupport(u), crewGone,
    });
    if (cap.captured) {
      s.captured = true;
      const mine = u.side === G.playerSide && !G.aiVsAi;
      emitToast(`${u.name}'s guns are captured - battery silenced for good!`,
        mine ? 'bad' : 'good');
      emitSound({ kind: 'bugle', good: !mine });
    }
  } else if (!threat || threat.dist >= 26) s.cavOnGunsS = 0;
}

/** Ordered target hidden by trees, inside weapon range: the card
 *  reason for arms that must not close through a wood to find a
 *  shot (guns, parapet foot). Missile foot on an attack order
 *  closes instead (movement.ts), so it needs no reason. */
function orderedTargetHiddenByTrees(u: Unit): boolean {
  const cs = peekCommandState(u);
  const t = u.order === 'attack' && u.target ? u.target
    : cs?.orderedTargetId != null
      ? G.units.find(e => e.id === cs.orderedTargetId) : null;
  if (!t || t.state === 'destroyed' || t.state === 'escaped') return false;
  const range = u.def.artillery ? ARTILLERY[u.def.artillery].range
    : u.def.missile ? WEAPONS[u.def.missile].range : 0;
  if (!range || Math.hypot(t.x - u.x, t.z - u.z) > range * 1.02) return false;
  return treesHide(u, t);
}

// Batter shots (#114) stagger like the gun queue but aim at a wall
// feature, so they ride a module-local queue processed from the
// firing unit's own updateFire tick (deterministic sim time).
const batterQueue: { at: number; unit: Unit; gun: Gun;
  featureIdx: number }[] = [];
/** New battle: queued batter shots from the last one die here. */
export function resetBatterQueue() { batterQueue.length = 0; }
function processBatterQueue(u: Unit) {
  for (let i = batterQueue.length - 1; i >= 0; i--) {
    const q = batterQueue[i];
    if (q.unit !== u || q.at > G.battleTime) continue;
    batterQueue.splice(i, 1);
    const f = G.features[q.featureIdx];
    if (!f || f.destroyed || aliveMen(u) <= 2) continue;
    fireGunAt(u, q.gun,
      f.def.x + (G.rng() - .5) * Math.min(6, f.def.w * .6),
      f.def.z + (G.rng() - .5) * Math.min(6, f.def.d * .6),
      groundH(f.def.x, f.def.z) + 2.2);
  }
}

/** One artillery discharge bookkeeping, shared by unit fire and
 *  batter fire (#114): ammo, reload timer + its animation
 *  denominator, volley stamp. */
function artilleryDischarge(u: Unit, reloadBase: number) {
  u.ammo--;
  u.reload = reloadBase * (1 + u.fatigue * .005) * (.92 + G.rng() * .16);
  u.reloadTotal = u.reload; u.volleyAt = G.battleTime; // crew cycle + recoil window (Lane H)
  u.lastFiredAt = G.battleTime;
}

export function updateFire(u: Unit, dt: number) {
  u.chargeCd -= dt; // must tick in melee too, or a charge can never recharge
  // Gun state ticks even while reloading/routing: capture happens
  // on the battery, not on the reload clock.
  if (u.def.artillery) { updateGunState(u, dt); processBatterQueue(u); }
  // Melee mode suppresses fire-at-will in EVERY order (idle and
  // moving included), not just a melee attack order: bayonet stance
  // means no shooting until it is toggled OFF, when fire resumes.
  // Reload keeps ticking so OFF resumes at once if loaded. Mirrors
  // hud.meleeModeSuppressesFire (combat cannot import hud).
  if (u.order === 'melee' || (u.meleeMode && u.def.missile && !u.def.artillery)) {
    commandState(u).holdReason = '';
    // A dry melee-mode unit ordered to resupply still refills at the
    // wagons (handing up bundles is not firing).
    if (peekCommandState(u)?.ammoMode === 'resupply') updateResupply(u, dt);
    u.reload -= dt; return;
  }
  u.reload -= dt;
  if (u.state === 'routing' || u.state === 'destroyed' || !u.awake) {
    // Broken men do not aim, reload-drill or hold volleys.
    if (u.state === 'routing') commandState(u).holdReason = '';
    return;
  }
  // Resupply rides this tick (dry units included): beside the wagons
  // the men hand up bundles instead of shooting.
  if (updateResupply(u, dt)) return;
  // Turning about (#23): men mid-turn cannot fire, whatever the
  // heading reads; reload keeps ticking above.
  if (isTurningAbout(u)) { commandState(u).holdReason = 'turning about'; return; }
  if (!u.fireAtWill || u.ammo <= 0) { commandState(u).holdReason = ''; return; }
  // Parapet discipline: missile foot in a trench/redoubt fire only
  // from the firing step (stepped up, visible over the crest).
  // Ducked/reloading/moving troops behind the parapet hold fire -
  // no shoot-through-invisible. Reload keeps ticking above, so the
  // step-up lead (visibility.PARAPET) spots them before the volley.
  if (u.def.missile && inParapetWorks(u))
    commandState(u).holdReason = orderedTargetHiddenByTrees(u)
      ? 'target hidden by trees' : '';
  if (u.def.missile && inParapetWorks(u) && !onFiringStep(u)) return;
  if (isPerimeterFormation(effectiveFormation(u)) && u.def.missile && !u.def.artillery) {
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
      if (unseenBy(u, e, d)) continue;
      if (d > w.range * .92 || d >= bestD) continue;
      const face = squareFaceIndex(Math.atan2(e.x - u.x, -(e.z - u.z)), u.facing);
      if (faces[face] > 0) continue;
      if (w.arc < .4 && !cachedCoverDetailFor(u, e, w.arc).canTargetFlat) continue;
      best = e; bestD = d; bestFace = face;
    }
    if (!best) { commandState(u).holdReason = ''; return; }
    const sqHold = friendlyFireCheck(u, best,
      { arc: w.arc, smoke: w.smoke, artillery: false, canister: false });
    commandState(u).holdReason = sqHold.hold ? sqHold.reason : '';
    if (sqHold.hold) return; // face stays loaded, friends clear first
    fireVolley(u, best); // frac .27 = one face of muskets
    faces[bestFace] = w.reload * (.92 + G.rng() * .16);
    u.reload = 0; // global reload does not gate other faces
    return;
  }
  if (u.reload > 0) return;
  let target: Unit | null = null;
  if (u.def.artillery) {
    const art = ARTILLERY[u.def.artillery];
    // Silenced battery: crew driven off / horse among the guns /
    // captured. No shot whatever the reload clock says; a rallied
    // crew re-mans unless the guns were captured (updateGunState).
    const gs = gunState(u);
    if (gs.silenced) {
      commandState(u).holdReason = gs.silencedReason;
      return;
    }
    // AI crew discipline (player ammo stays manual): save the load
    // for canister when cavalry is closing inside the reload window,
    // instead of spending it on round shot and being overrun while
    // reloading. aiControlled replicated from ai.ts (import cycle).
    const aiGuns = G.aiVsAi || u.side !== G.playerSide;
    if (aiGuns && art.canisterRange > 0) {
      const disc = artilleryDiscipline(u);
      if (disc.threat) {
        u.artilleryMode = disc.mode;
        if (disc.holdFire) {
          commandState(u).holdReason = 'holding canister for closing cavalry';
          u.destFacing = Math.atan2(disc.threat.x - u.x,
            -(disc.threat.z - u.z)); // traverse onto the horse
          return;
        }
      }
    }
    // Batter order (#114): explicit, held until the section falls.
    // Guns traverse onto it, then keep firing round shot at the
    // section centre; canister discipline above still saves the load
    // for closing cavalry. Out of range the battery is still
    // advancing on its move order, so fire holds with the word.
    const batterIdx = commandState(u).batterFeature;
    const batterF = batterIdx !== null ? G.features[batterIdx] : null;
    if (batterF && !batterF.destroyed) {
      const bd = Math.hypot(batterF.def.x - u.x, batterF.def.z - u.z);
      const bearing = Math.atan2(batterF.def.x - u.x,
        -(batterF.def.z - u.z));
      u.destFacing = bearing;
      if (bd > art.range * 1.02) {
        commandState(u).holdReason = 'advancing into battering range';
        return;
      }
      if (Math.abs(angDiff(bearing, u.facing)) > 0.65) {
        commandState(u).holdReason = 'traversing guns';
        return;
      }
      commandState(u).holdReason = '';
      if (u.speedNow < .5 && G.battleTime - u.stillSince > 5) {
        u.guns.forEach((gun, gi) => batterQueue.push({
          at: G.battleTime + gi * .45, unit: u, gun,
          featureIdx: batterIdx! }));
        artilleryDischarge(u, art.reload);
      }
      return;
    }
    if (batterIdx !== null) commandState(u).batterFeature = null;
    // Counter-battery / dense-target scoring with incumbent dwell:
    // guns do not re-lay on a new target every reload for a marginal
    // score edge. pickArtilleryTarget delegates to chooseFireTarget
    // (command.ts rules), so behavior traverse and the HUD word name
    // the same target the guns shoot.
    target = pickArtilleryTarget(u);
    if (target) {
      // Pieces bear where they point: flank/rear targets are answered
      // only after the slow traverse (0.14 rad/s in movement), which
      // is what makes a flank/rear charge devastating and a frontal
      // canister discharge possible at all.
      const bearing = Math.atan2(target.x - u.x, -(target.z - u.z));
      if (Math.abs(angDiff(bearing, u.facing)) > 0.65) {
        u.destFacing = bearing;
        commandState(u).holdReason = 'traversing guns';
        return;
      }
    }
    if (target) {
      const range = Math.hypot(target.x - u.x, target.z - u.z);
      const canister = u.artilleryMode === 'canister' && art.canisterRange > 0
        && range < art.canisterRange * 1.25;
      const check = { arc: 0, smoke: 1, artillery: true, canister };
      const hold = friendlyFireCheck(u, target, check);
      if (hold.hold) {
        const alt = clearAlternateTarget(u, art.range, 0, target.id, check,
          { minDist: 26, skipDeadGround: true });
        if (alt) target = alt;
        else {
          commandState(u).holdReason = hold.reason;
          return; // loaded guns hold rather than shell our own men
        }
      }
      // Bounded traverse: FAW guns slew only inside artilleryArc of
      // the battery facing and never twist the battery onto a flank
      // target. Outside the arc: shoot an in-arc alternate if one
      // stands, else hold with the state word. An explicit attack
      // order re-lays the battery (movement turns it); fire waits
      // until the guns bear, same as missile troops.
      if (fawAimOffset(u.facing, bearingTo(u, target),
          BEHAVIOR.artilleryArc) === null) {
        if (!isExplicitFireTarget(u, target)) {
          const alt = inArcAlternateTarget(u, art.range, 0, target.id,
            BEHAVIOR.artilleryArc, check,
            { minDist: 26, skipDeadGround: true });
          if (alt) target = alt;
          else {
            commandState(u).holdReason = 'target out of arc';
            return;
          }
        } else {
          commandState(u).holdReason = '';
          return; // turning onto the ordered target; not yet bearing
        }
      }
      commandState(u).holdReason = '';
    } else commandState(u).holdReason = orderedTargetHiddenByTrees(u)
      ? 'target hidden by trees' : '';
    if (target && u.speedNow < .5 && G.battleTime - u.stillSince > 5) { // unlimber/settle time
      const t = target;
      u.guns.forEach((gun, gi) => pushGunQueue(G.battleTime + gi*.45, u, gun, t));
      // Guns in dense wood / marsh serve slowly (s3.2/s3.3: cannot
      // unlimber properly); AI scoring keeps them out, player pays.
      const gunGround = sampleAt(terrainField(), u.x, u.z);
      const groundReload = gunGround.canopy > 0.4 ? 1.8
        : gunGround.surface === Surface.Marsh ? 1.5 : 1;
      artilleryDischarge(u, art.reload * groundReload);
    }
    return;
  }
  if (!u.def.missile) return;
  const w = WEAPONS[u.def.missile];
  const vis = visibilityRange();
  // Switch/hold rules: ordered target held, incumbent held through
  // dwell/margin, routers deprioritised, closing cavalry switches.
  target = chooseFireTarget(u, w.range, w.arc);
  if (!target) { commandState(u).holdReason = ''; return; }
  let d = Math.hypot(target.x-u.x, target.z-u.z);
  const heightRange = w.range * missileRangeFactor(groundH(u.x,u.z)+u.worksH-groundH(target.x,target.z)-target.worksH);
  if (d > heightRange || d > vis) return;
  const ffCheck = { arc: w.arc, smoke: w.smoke, artillery: false, canister: false };
  // FAW arc discipline: inside BEHAVIOR.fireArc men aim individually
  // and the formation keeps its ordered anchor/facing/slots; outside
  // it fire holds (state word) or switches to an in-arc target -
  // the unit does NOT turn to face its fire-at-will target. Only an
  // explicit attack order turns/moves/faces (movement), and fire
  // waits until the target bears. Perimeter faces bear everywhere
  // (handled above; this branch is non-perimeter by construction).
  if (!isPerimeterFormation(u.formation)
      && fawAimOffset(u.facing, bearingTo(u, target),
        BEHAVIOR.fireArc) === null) {
    if (isExplicitFireTarget(u, target)) return; // turning onto it
    const alt = inArcAlternateTarget(u, w.range, w.arc, target.id,
      BEHAVIOR.fireArc, ffCheck);
    if (!alt) {
      commandState(u).holdReason = 'target out of arc';
      return;
    }
    target = alt;
    d = Math.hypot(target.x-u.x, target.z-u.z);
    if (d > heightRange || d > vis) return;
  }
  // Friendly-fire hold (flat fire strict, bows shoot over): switch to
  // a clear target when free to, otherwise hold and name the reason.
  const ffHold = friendlyFireCheck(u, target, ffCheck);
  if (ffHold.hold) {
    const alt = clearAlternateTarget(u, w.range, w.arc, target.id, ffCheck);
    if (!alt) { commandState(u).holdReason = ffHold.reason; return; }
    target = alt;
    d = Math.hypot(target.x-u.x, target.z-u.z);
    if (d > heightRange || d > vis) return;
  }
  commandState(u).holdReason = '';
  // hold volley to effective range (high-confidence automation; state word shows it)
  if (w.smoke > 0 && d > heightRange * .82
      && commandState(u).orderedTargetId !== target.id) return;
  // Final arc gate (a friendly-fire alternate can land out of arc):
  // FAW holds with the word, explicit attack is still turning.
  if (!isPerimeterFormation(u.formation)
      && fawAimOffset(u.facing, bearingTo(u, target),
        BEHAVIOR.fireArc) === null) {
    if (!isExplicitFireTarget(u, target))
      commandState(u).holdReason = 'target out of arc';
    return;
  }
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
interface ChargeTrack { target: Unit | null; runUp: number; lastX: number; lastZ: number; lastContactAt: number; contactX: number; contactZ: number; approachAng: number }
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
    missileFoot: !u.def.mounted && !!u.def.missile && MISSILE_FOOT.includes(weaponKind(u.def.missile)),
    weapon: u.def.weapon,
  });
}
function isSquareLike(u: Unit): boolean {
  const f = effectiveFormation(u);
  return f === 'square' || f === 'shieldwall' || f === 'schiltron' || f === 'testudo';
}
// Pike cohesion state: turn rate is measured here (facing delta per
// tick) because movement owns facing but combat owns what disorder
// costs. Ground comes from the same bake sample charges read.
interface PikeTrack { facing: number; at: number; cohesion: number }
const pikeTracks = new WeakMap<Unit, PikeTrack>();
function pikeCohesionOf(u: Unit): number {
  if (!isPikeWeapon(u.def.weapon)) return 0;
  const prev = pikeTracks.get(u);
  if (prev && prev.at === G.battleTime) return prev.cohesion; // one read per tick
  const ground = sampleAt(terrainField(), u.x, u.z);
  const dt = prev ? Math.max(0.001, G.battleTime - prev.at) : 0;
  const turnRate = prev && dt > 0 ? Math.abs(angDiff(u.facing, prev.facing)) / dt : 0;
  const cohesion = pikeCohesion({
    formation: effectiveFormation(u), speed: u.speedNow,
    // Cap the measured rate: a spawn/formation snap is not a wheel.
    turnRate: Math.min(1.2, turnRate),
    ground: pikeGroundFromSurface(ground.surface, ground.canopy, ground.hedge),
    recentCasualtyFrac: u.initial > 0 ? u.recentCas / u.initial : 0,
  });
  pikeTracks.set(u, { facing: u.facing, at: G.battleTime, cohesion });
  return cohesion;
}
/** How far the formation's edge reaches from its centre toward (dx,dz). */
function extentToward(u: Unit, dx: number, dz: number): number {
  const sin = Math.sin(battleFacing(u)), cos = Math.cos(battleFacing(u));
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
    if (u.def.artillery) continue; // foot tracked too: bayonet run-up (#17)
    let t = chargeTracks.get(u);
    if (!t) { t = { target: null, runUp: 0, lastX: u.x, lastZ: u.z, lastContactAt: -999, contactX: u.x, contactZ: u.z, approachAng: 0 }; chargeTracks.set(u, t); }
    const moved = Math.hypot(u.x - t.lastX, u.z - t.lastZ);
    t.lastX = u.x; t.lastZ = u.z;
    const charging = (u.order === 'attack' || u.order === 'melee') && !!u.target &&
      u.target.state !== 'destroyed' && u.target.state !== 'escaped' && u.state !== 'routing';
    if (!charging || t.target !== u.target) { t.target = charging ? u.target : null; t.runUp = 0; t.approachAng = 0; }
    // Approach angle for disorder: a regiment that wheels to face a
    // flank charge has still been caught dressing the wrong way -
    // pricing only facing at impact let small units turn out of the
    // flank entirely (36v32 lab: flank=false at impact).
    if (charging && u.target && Math.hypot(u.x - u.target.x, u.z - u.target.z) < 70)
      t.approachAng = Math.max(t.approachAng,
        Math.abs(angDiff(Math.atan2(u.x - u.target.x, -(u.z - u.target.z)), battleFacing(u.target))));
    if (charging && u.speedNow > (u.def.mounted ? 3.1 : 2.2)) t.runUp += moved;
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

// Melee per-tick scratch (was 2 Maps + entry objects per tick).
let meleeContacts = new Int32Array(0);
let meleeNearestIdx = new Int32Array(0);
let meleeNearestDist = new Float64Array(0);

export function updateMeleeAndCharges(dt: number) {
  updateChargeTracking();
  enforceStalls(dt);
  for (const u of G.units) u.engaged = false;
  if (meleeContacts.length < G.units.length) {
    meleeContacts = new Int32Array(G.units.length);
    meleeNearestIdx = new Int32Array(G.units.length);
    meleeNearestDist = new Float64Array(G.units.length);
  }
  meleeContacts.fill(0, 0, G.units.length);
  meleeNearestIdx.fill(-1, 0, G.units.length);
  let clashFighters = 0, clashDist = Infinity;
  for (let i = 0; i < G.units.length; i++) for (let j = i+1; j < G.units.length; j++) {
    const a = G.units[i], b = G.units[j];
    if (a.side === b.side) continue;
    if (a.state==='destroyed'||b.state==='destroyed'||a.state==='escaped'||b.state==='escaped') continue;
    const d = Math.hypot(a.x-b.x, a.z-b.z);
    if (d > 42) continue;
    // Lane 3k: ground cavalry cannot melee men on a wall walk or
    // parapet step - no charge impact, no grind, not even engaged.
    // (Shooting at them is the ranged system, untouched; dismounted
    // cavalry is foot and assaults normally.)
    const cavVsWorks = (x: Unit, y: Unit) =>
      !!x.def.mounted && !x.dismounted && !x.onWall && y.onWall;
    if (cavVsWorks(a, b) || cavVsWorks(b, a)) continue;
    // soldier contact sample
    // contact by footprint edge distance, not just sampled men: wide lines
    // fighting at their ends and surrounded units must engage
    const edge = d - (Math.min(unitWidth(a), 26) + Math.min(unitWidth(b), 26)) * .28;
    let contact = d < 13 || edge < 5;
    if (!contact && d < 30) {
      // Every 2nd alive man, same sample as filter-then-step-2, no alloc.
      outer: for (let mi = 0, ai = 0; mi < a.men.length; mi++) {
        const m = a.men[mi]; if (!m.alive) continue;
        if (ai++ % 2) continue;
        for (let ni = 0, bi = 0; ni < b.men.length; ni++) {
          const n = b.men[ni]; if (!n.alive) continue;
          if (bi++ % 2) continue;
          if (Math.abs(m.x-n.x) < 3.4 && Math.abs(m.z-n.z) < 3.4) { contact = true; break outer; }
        }
      }
    }
    // charges: impact only at true front contact (formation edges meet),
    // not at the wide-line edge heuristic, which fired ~19 m out and then
    // snowploughed. +5.5 m matches movement's melee stop distance, so
    // the front-rank gap at impact is the same frontal, flank or square.
    for (let dir = 0; dir < 2; dir++) { const cav = dir ? b : a, def = dir ? a : b;
      // Pursuit impact counts: galloping into routers cuts them down
      // (the old skip made cavalry pursuit harmless). A routing
      // cavalry unit itself delivers no impact.
      if (cav.state === 'routing') continue;
      const dirX = (def.x-cav.x)/(d||1), dirZ = (def.z-cav.z)/(d||1);
      // Bayonet charge impact (#17): formed foot at charge speed with
      // an attack order on this defender. Shock/disorder priced in
      // ballistics; steady front stands, shaken/flank breaks.
      if (!cav.def.mounted || cav.dismounted) {
        if (cav.def.artillery || def.state === 'routing'
            || cav.chargeCd > 0 || cav.speedNow <= 2.2
            || cav.target !== def
            || (cav.order !== 'attack' && cav.order !== 'melee')) continue;
        const frontGapF = d - extentToward(cav, dirX, dirZ)
          - extentToward(def, -dirX, -dirZ);
        // Decision point, not steel contact: bayonet shock lands as
        // the formed body arrives (~12 m of front-rank gap); waiting
        // for centre-distance contact let the defender wheel, volley
        // point-blank and grind the charge down first (#17 lab).
        if (frontGapF > 12) continue;
        const trackF = chargeTracks.get(cav);
        const angF = Math.max(
          Math.abs(angDiff(Math.atan2(cav.x-def.x, -(cav.z-def.z)), battleFacing(def))),
          trackF?.approachAng ?? 0);
        const flankF = angF > 1.25, rearF = angF > 2.35;
        const squareF = effectiveFormation(def)==='square'
          || effectiveFormation(def)==='shieldwall'
          || effectiveFormation(def)==='schiltron';
        const bracedF = !def.def.mounted && def.def.weapon==='spear'
          && angF < .7 && def.speedNow < .55;
        const defMenF = aliveMen(def);
        const impactF = bayonetChargeImpact({
          attackerMen: aliveMen(cav), defenderMen: defMenF,
          flank: flankF, rear: rearF, defenderMorale: def.morale,
          square: squareF, braced: bracedF,
          loose: effectiveFormation(def) === 'loose',
          runUpScale: Math.min(1, (trackF?.runUp ?? 0) / 25),
        });
        cav.chargeCd = 20; G.stats.charges++;
        const defCasF = Math.round(impactF.casualties * (0.8+G.rng()*.4));
        const atkCasF = Math.round(impactF.attackerCasualties * (0.8+G.rng()*.4));
        applyCasualties(def, defCasF, cav, 1.2, dirX, dirZ,
          Math.min(14, unitWidth(cav)/2 + 2));
        applyCasualties(cav, atkCasF, def, .5, -dirX, -dirZ);
        def.morale -= impactF.moraleShock;
        const disorderF = chargeDisorder({
          flank: flankF, rear: rearF, bracedSpears: bracedF, square: squareF,
          impactCasFrac: defMenF ? defCasF / defMenF : 0,
          loose: effectiveFormation(def) === 'loose',
          defenderMen: defMenF,
          defenderMounted: !!def.def.mounted && !def.dismounted,
        });
        // Foot stays in the rolled-up files (cavalry bursts through),
        // so flank/rear disorder bites harder than the cavalry price.
        noteChargeDisorder(def,
          disorderF.moralePenalty * (flankF || rearF ? 2.4 : 1),
          disorderF.seconds * (flankF || rearF ? 2.2 : 1), G.battleTime);
        if (trackF) { trackF.runUp = 0; trackF.lastContactAt = G.battleTime;
          trackF.contactX = cav.x; trackF.contactZ = cav.z; }
        cav.order = 'melee'; cav.target = def;
        // Only bayonet-armed foot (musket/rifle, as modelled in
        // equipment.ts) announces a bayonet charge; Falxmen,
        // Longbowmen and the rest announce a plain charge.
        const chargeWord = cav.def.weapon === 'musket'
          || cav.def.weapon === 'rifle' ? 'bayonet charge' : 'charge';
        emitToast(`${cav.name}: ${chargeWord}${rearF?' in the rear':flankF?' in the flank':''} into ${def.name}!`,
          cav.side === G.playerSide && !G.aiVsAi ? 'good' : 'bad');
        contact = true;
        continue;
      }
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
      if (frontGap > 5.5) {
        // Swept collision: segment since last tick vs defender footprint,
        // so a locked gallop cannot tunnel a thin line between ticks.
        const tr = chargeTracks.get(cav);
        const swept = tr ? sweptChargeEntry(tr.lastX, tr.lastZ, cav.x, cav.z,
          def.x, def.z, battleFacing(def), Math.min(30, unitWidth(def) / 2 + 3),
          ranksOf(def) * 0.65 + 4) : -1;
        if (swept < 0) continue;
      }
      // Refusal: horses check at a steady square/hedge/stakes face
      // (wavering defenders get charged). Bonus fades, reform needed.
      {
        const ang0 = Math.abs(angDiff(Math.atan2(cav.x-def.x, -(cav.z-def.z)), battleFacing(def)));
        const braced0 = !def.def.mounted && ang0 < .7 &&
          (def.def.weapon === 'spear' || isPikeWeapon(def.def.weapon) ||
           isPerimeterFormation(effectiveFormation(def))) &&
          (def.speedNow < .55 || effectiveFormation(def) === 'schiltron');
        const stakes0 = G.features.some(f => !f.destroyed && f.def.kind === 'stakes' &&
          Math.abs(def.x-f.def.x) < f.def.w/2+6 && Math.abs(def.z-f.def.z) < f.def.d/2+9) && ang0 < 1.0;
        if (frontGap < 9 && chargeRefusal({
          squareLike: isSquareLike(def), bracedSpears: braced0, stakes: stakes0,
          defenderMorale: def.morale, cavQuality: cav.def.quality,
          seed: cav.id * 31 + Math.floor(G.battleTime / 8),
        })) {
          cav.speedNow = Math.min(cav.speedNow, 2.4);
          cav.chargeCd = Math.max(cav.chargeCd, 6);
          const tr = chargeTracks.get(cav);
          if (tr) { tr.runUp = 0; tr.lastContactAt = G.battleTime; tr.contactX = cav.x; tr.contactZ = cav.z; }
          emitToast(`${cav.name}: checking before ${def.name} - horses refuse the steady face`,
            cav.side === G.playerSide && !G.aiVsAi ? 'bad' : 'good');
          continue;
        }
      }
      cav.chargeCd = 16; G.stats.charges++;
      if (isSquareLike(def)) {
        const sc = squareContacts.get(cav) || { count: 0, lastAt: 0 };
        sc.count++; sc.lastAt = G.battleTime; squareContacts.set(cav, sc);
      }
      const ang = Math.abs(angDiff(Math.atan2(cav.x-def.x, -(cav.z-def.z)), battleFacing(def)));
      const flank = ang > 1.25;
      const rear = ang > 2.35;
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
      const bracedSpears = !def.def.mounted && def.def.weapon==='spear' && (ang < .7 || isPerimeterFormation(effectiveFormation(def))) && (def.speedNow < .55 || effectiveFormation(def)==='schiltron'); // perimeter spears brace on every face
      // Presented pike points: brace strength carries angle/cohesion/
      // speed, so a flanked or disordered block gets no free denial.
      const defPike = !def.def.mounted && isPikeWeapon(def.def.weapon);
      const pikeBrace = defPike ? pikeBraceStrength({
        angle: ang, cohesion: pikeCohesionOf(def), speed: def.speedNow }) : 0;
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
      chargeScale *= clamp(1 - cav.fatigue * .0035, .68, 1); // tired horses: less shock than speed alone says
      chargeScale *= chargeSlopeFactor(heightDrop30, gradeAtContact); // downhill/uphill
      // Braced spears blunt via chargeImpact factors, not by zeroing
      // speed (that made defender casualties exactly 0).
      if (onStakes) chargeScale *= .1;
      if (hedgeBlock) chargeScale *= .1; // checked at the hedge: no impact
      // Cavalry checks at a manned parapet like at stakes (cannot climb)
      const defSeg = def.onWall ? G.earthSegments.find(s2 => s2.id === def.wallSeg) : undefined;
      if (defSeg && ang < 1.0) chargeScale *= .08;
      // Placed works: earthwork barely checks horse (x0.82), cheval
      // de frise breaks the charge (x0.25), gabionade between.
      // No melee protection once across - grind below is untouched.
      const workCharge = deployableChargeEffect(
        G.features.filter(f => isDeployableKind(f.def.kind))
          .map(f => ({ ...f.def, destroyed: f.destroyed })),
        def.x, def.z, cav.x, cav.z);
      if (workCharge.kind) chargeScale *= workCharge.factor;
      const defRanks = ranksOf(def);
      const squareLike = isSquareLike(def);
      const track = chargeTracks.get(cav);
      // Guns: formed support foot is the crew's depth and hedge.
      const gunSupport = def.def.artillery ? artillerySupport(def) : 0;
      const impact = chargeImpact({
        cavMen: aliveMen(cav), speed: chargeImpactSpeed(cav.speedNow) * chargeGround * chargeScale, // ground gallop compressed to old impact scale (ballistics)
        defenderMen: aliveMen(def),
        defenderArtillery: !!def.def.artillery,
        artillerySupport: gunSupport,
        square: effectiveFormation(def)==='square' || effectiveFormation(def)==='shieldwall' || effectiveFormation(def)==='schiltron',
        flank, volleyAtPointBlank: G.battleTime - def.lastFiredAt < 5,
        defenderQuality: def.def.quality * (.85 + def.def.armor*.3),
        defenderRanks: defRanks,
        // No burst up >22% grade or through a crossing (s3.1/s3.3).
        burstFactor: (chargeBurstAllowed(gradeAtContact, crossing)
          ? chargeBurstFactor(track && track.target === def ? track.runUp : 0) : 0.4)
          * chargeBonusFade({
              secondsSinceContact: track ? G.battleTime - track.lastContactAt : 999,
              distanceClear: track ? Math.hypot(cav.x - track.contactX, cav.z - track.contactZ) : 999,
              reformed: cav.speedNow < 2.2 || (track ? G.battleTime - track.lastContactAt > 10 : true),
            }),
        bracedSpears, defenderAntiCav: def.def.weapon === 'spear' || defPike,
        defenderPike: defPike, pikeBraceStrength: pikeBrace,
        rear, cohesion: chargeCohesionOf(cav),
      });
      (cav as any)._lastCharge = { t: +G.battleTime.toFixed(2),
        speedNow: +cav.speedNow.toFixed(2), chargeGround: +chargeGround.toFixed(2),
        chargeScale: +chargeScale.toFixed(2), cohesion: +chargeCohesionOf(cav).toFixed(2),
        runUp: track ? Math.round(track.runUp) : -1, bracedSpears, rear, flank,
        cas: +impact.casualties.toFixed(1), shock: +impact.moraleShock.toFixed(1),
        cavCas: +impact.cavCasualties.toFixed(1) };
      const defMenBefore = aliveMen(def);
      const defCas = Math.round(impact.casualties * (0.75+G.rng()*.5));
      let cavCas = Math.round(impact.cavCasualties * (0.75+G.rng()*.5));
      if (bracedSpears) cavCas += Math.round(aliveMen(cav)*.06); // + base anti-cav rate = ~11% impact
      if (pikeBrace > .45) cavCas += Math.round(aliveMen(cav)*.04*pikeBrace); // horses on the points
      if (onStakes) cavCas += Math.round(aliveMen(cav)*.22);
      if (workCharge.kind) cavCas += Math.round(aliveMen(cav) * workCharge.cavCasFrac);
      if (bracedSpears || onStakes || pikeBrace > .45) emitToast(`${cav.name}: breaking on ${onStakes?'the stakes':pikeBrace > .45?'the pike points':'braced spears'}: ${countNoun(cavCas, 'horseman', 'horsemen')} down!`,
        cav.side===G.playerSide && !G.aiVsAi ? 'bad' : 'good');
      else if (hedgeBlock) emitToast(`${cav.name}: checking at the hedge before ${def.name}`,
        cav.side===G.playerSide && !G.aiVsAi ? 'bad' : 'good');
      else if (workCharge.kind === 'cheval') emitToast(`${cav.name}: breaking on the cheval de frise: ${countNoun(cavCas, 'horseman', 'horsemen')} down!`,
        cav.side===G.playerSide && !G.aiVsAi ? 'bad' : 'good');
      else if (workCharge.kind === 'earthwork') emitToast(`${cav.name}: scrambling over the earthwork before ${def.name}, checked, not stopped.`,
        cav.side===G.playerSide && !G.aiVsAi ? 'bad' : 'good');
      // No ride-through a battery: horse stops among the guns to
      // sabre the crew and spike/capture the pieces (gun state).
      const burst = !def.def.artillery && chargeBurstThrough({
        defenderRanks: defRanks, squareLike, flank,
        bracedSpears: bracedSpears || pikeBrace > .45,
        impactCasualties: defCas, defenderMen: defMenBefore,
      });
      // Front ranks go down and are thrown along the charge direction,
      // scaled by how hard the formation was hit (thin = bodies flying,
      // square = a shove). Survivors flinch in render via casualty jump.
      const fling = clamp(defMenBefore ? defCas/defMenBefore : 0, 0, .3) * 9;
      applyCasualties(def, defCas, cav, fling, dirX, dirZ,
        Math.min(14, unitWidth(cav)/2 + 2)); // lane-local: contacted files die
      applyCasualties(cav, cavCas, def, bracedSpears || onStakes || pikeBrace > .45 ? 1.4 : .5, -dirX, -dirZ);
      def.morale -= impact.moraleShock;
      // Rolled-up formation (BOE-060): flank/rear impact disorders the
      // regiment for a redress window, so morale keeps falling after
      // cavalry bursts through instead of recovering on contact end.
      // Square/braced faces do not disorder (chargeDisorder).
      const disorderAng = Math.max(ang, track?.approachAng ?? 0);
      const disorder = chargeDisorder({
        flank: disorderAng > 1.25, rear: disorderAng > 2.35, bracedSpears,
        square: effectiveFormation(def)==='square' || effectiveFormation(def)==='shieldwall' || effectiveFormation(def)==='schiltron',
        impactCasFrac: defMenBefore ? defCas / defMenBefore : 0,
        loose: effectiveFormation(def) === 'loose', defenderMen: defMenBefore,
        defenderMounted: !!def.def.mounted && !def.dismounted,
      });
      noteChargeDisorder(def, disorder.moralePenalty, disorder.seconds, G.battleTime);
      // Crew abandonment: unprotected crew breaks off the guns at
      // impact (morale floor guarantees the rout transition next
      // morale tick); protected crew stands on its support.
      if (def.def.artillery) {
        const abandon = crewAbandonRead({
          impactCasFrac: defMenBefore ? defCas / defMenBefore : 0,
          moraleAfter: def.morale, flank, rear, support: gunSupport,
        });
        if (abandon.abandon && def.state !== 'destroyed') {
          def.morale = Math.min(def.morale, 12);
          const gs = gunState(def);
          gs.silenced = true; gs.silencedReason = 'crew driven off';
          emitToast(`${def.name} abandons its guns - ${abandon.reason}!`,
            def.side === G.playerSide && !G.aiVsAi ? 'bad' : 'good');
        }
      }
      // Knockdowns: thrown-down men beyond the dead (render flinch wave
      // via casualty jump; they rise - no extra casualties).
      const knockdowns = Math.round(chargeKnockdowns({
        casualties: defCas, defenderMen: defMenBefore, squareLike,
        bracedSpears, flank, rear }));
      // Ripple morale / pre-break: neighbours of the victim waver, and a
      // wavering neighbour can break before cavalry ever reaches it.
      for (const other of G.units) {
        if (other === def || other.side !== def.side) continue;
        if (other.state === 'routing' || other.state === 'destroyed' || other.state === 'escaped') continue;
        const od = Math.hypot(other.x - def.x, other.z - def.z);
        const ripple = moraleRippleShock({ shock: impact.moraleShock,
          distance: od, defenderRouted: def.morale < 18 });
        if (ripple > 0.5) other.morale -= ripple;
      }
      if (track) { track.runUp = 0; track.lastContactAt = G.battleTime;
        track.contactX = cav.x; track.contactZ = cav.z; }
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
          // Battery: penetration runs to the pieces themselves.
          allowance: def.def.artillery ? 7
            : Math.max(chargeStallAllowance({ defenderRanks: defRanks, squareLike, burstThrough: false, pikeBraceStrength: pikeBrace }),
            Math.min(6, momentumSpend({
              momentum: aliveMen(cav) * Math.max(0, cav.speedNow - 2.5) * 3,
              defenderRanks: defRanks, squareLike, bracedSpears,
              casualties: defCas, knockdowns }).penetrationRanks * 1.15)),
          defX: def.x, defZ: def.z, since: G.battleTime, wrapSign: 0,
        });
      }
      spawnParticles(def.x, groundH(def.x,def.z)+1, def.z, 16 + knockdowns, 1, 5 + knockdowns * .2, 1.6, 1.8); // dust burst (shake optional, not forced)
      emitSound({ kind: 'thud', volume: Math.min(1, .55 + defCas / 40) });
      if (defCas >= 6) emitToast(`${cav.name}: charging ${def.name}${rear?' in the rear':flank?' in the flank':''}: ${defCas} down!`,
        def.side===G.playerSide && !G.aiVsAi ? 'bad' : 'good');
      contact = true;
    }
    if (!contact) continue;
    a.engaged = b.engaged = true;
    meleeContacts[i]++; meleeContacts[j]++;
    if (meleeNearestIdx[i] < 0 || d < meleeNearestDist[i]) {
      meleeNearestIdx[i] = j; meleeNearestDist[i] = d;
    }
    if (meleeNearestIdx[j] < 0 || d < meleeNearestDist[j]) {
      meleeNearestIdx[j] = i; meleeNearestDist[j] = d;
    }
    clashFighters += Math.min(aliveMen(a), aliveMen(b));
    clashDist = Math.min(clashDist,
      Math.hypot((a.x+b.x)/2 - G.cam.x, (a.z+b.z)/2 - G.cam.z));
    // Staged alarm (objectives.ts ALARM_MELEE_PER_S; literal, see there).
    if (G.scenario.id === 'targoviste') G.alarm = Math.min(100, G.alarm + dt*0.5);
    // Square/schiltron holds its ground even without a charge impact:
    // cavalry centre stops at the face, never snowploughs through.
    for (let dir = 0; dir < 2; dir++) { const cav = dir ? b : a, def = dir ? a : b;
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
    for (let dir = 0; dir < 2; dir++) { const u = dir ? b : a, e = dir ? a : b;
      const men = aliveMen(u), emen = aliveMen(e);
      if (!men || !emen) continue;
      const pursuit = pursuitMeleeMult({
        attackerMounted: !!u.def.mounted && !u.dismounted,
        defenderRouting: e.state === 'routing',
        attackerRouting: u.state === 'routing',
      });
      let power = u.def.melee * u.def.quality * (traitMods(u.side).meleeMult || 1) * (u.dismounted ? .9 : 1) * (1-u.fatigue*.003) * pursuit.defender;
      power *= hedgePowerFactor({
        attackerMounted: !!u.def.mounted, defenderSquareLike: isSquareLike(e),
        defenderMounted: !!e.def.mounted, attackerSquareLike: isSquareLike(u),
      });
      // Around the pieces: horse sabres a dispersed crew at well
      // over the matched rate, crew sidearms barely answer, and
      // formed support steadies the crew (ballistics gunCrewMelee).
      const crewSupport = (e.def.artillery || u.def.artillery)
        ? artillerySupport(e.def.artillery ? e : u) : 0;
      power *= gunCrewMeleeFactor({
        attackerMounted: !!u.def.mounted && !u.dismounted,
        defenderArtillery: !!e.def.artillery,
        attackerArtillery: !!u.def.artillery,
        defenderMounted: !!e.def.mounted && !e.dismounted,
        support: crewSupport,
      });
      if (effectiveFormation(e)==='shieldwall' || effectiveFormation(e)==='testudo') power *= .72;
      // flank / rear melee multiplier, read from where the fighting
      // actually is (contact centroid vs defender facing) when the
      // centroid is meaningfully off-centre; centre direction otherwise
      // (surrounded centroid sits mid-formation and reads no flank).
      const eInfo = unitContactInfo(e);
      const centOff = Math.hypot(eInfo.centroidX-e.x, eInfo.centroidZ-e.z);
      // A square/schiltron has no flank or rear to multiply against:
      // every face is a front, whichever side the contact centroid is.
      const eAng = isPerimeterFormation(effectiveFormation(e)) ? 0 : Math.abs(angDiff(
        centOff > 2 ? Math.atan2(eInfo.centroidX-e.x, -(eInfo.centroidZ-e.z))
                    : Math.atan2(u.x-e.x, -(u.z-e.z)), battleFacing(e)));
      if (eAng > 2.35) power *= 1.7; else if (eAng > 1.25) power *= 1.35;
      // Rolled-up files fight badly (#17): formation disorder cuts
      // the disordered regiment's OWN melee power (u, whose power
      // this is) while it lasts, whoever caused it.
      power *= 1 - Math.min(0.3, disorderPenaltyAt(u, G.battleTime) / 90);
      // Height melee from contact-rank heights (spec s3.1), not unit
      // centres: contact centroids sit where the fighting is, so a
      // unit whose front rank holds the crest gets the bonus even
      // with its centre down the reverse slope. +2%/m cap +25%.
      const uInfo = unitContactInfo(u);
      const contactH = (info: typeof uInfo, unit: Unit) =>
        groundH(info.centroidX, info.centroidZ)
        + unit.worksH;
      power *= meleeHeightFactor(contactH(uInfo, u) - contactH(eInfo, e));
      if (u.ladderT > 0) power *= .2; // climbers defenseless
      // Crest melee: defender on the firing step fights downhill over
      // the parapet; attacker climbing the assault slope is exposed.
      const uSeg = u.onWall ? G.earthSegments.find(s2 => s2.id === u.wallSeg) : undefined;
      const eSeg = e.onWall ? G.earthSegments.find(s2 => s2.id === e.wallSeg) : undefined;
      if (uSeg && eAng < 1.0) power *= 1.18;
      if (eSeg && !uSeg && eAng < 1.0) power *= 0.78;
      if (!u.onWall && bandAt(G.scenario.features, u.x, u.z).parapet) power *= 0.7;
      // spears vs mounted / vs infantry; pikes use the cohesion/
      // angle model instead (no stacking with the schiltron bonus:
      // frontal cohesive ~2.05 vs horse, flanked/disordered < spear)
      if (!u.def.mounted && u.def.weapon==='spear') power *= e.def.mounted ? 1.6 : .9;
      if (!u.def.mounted && isPikeWeapon(u.def.weapon))
        power *= pikeMeleeFactor({ enemyMounted: !!e.def.mounted, angle: eAng, cohesion: pikeCohesionOf(u) });
      // Mounted attacker grinding presented points cannot reach the men.
      if (u.def.mounted && !e.def.mounted && isPikeWeapon(e.def.weapon)) {
        const uAng = Math.abs(angDiff(Math.atan2(u.x-e.x, -(u.z-e.z)), battleFacing(e)));
        power *= pikeCavGrindFactor({ angle: uAng, cohesion: pikeCohesionOf(e) });
      }
      if (u.formation==='loose') power *= .75;
      if (effectiveFormation(u)==='schiltron' && e.def.mounted && !isPikeWeapon(u.def.weapon)) power *= 1.25;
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
        men, ranks: ranksOf(u), formation: effectiveFormation(u), weapon: u.def.weapon,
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
      // Tuning-longer grind -15% (.0085) x pursuit multiplier: formed
      // lines trade over minutes, routers are ridden down fast.
      const rate = fighters * .0085 * power * density * pursuit.attacker;
      // Stopped cavalry in deep/square foot grinds at a walk, it does
      // not keep galloping in place (pose + re-charge gate read this).
      // Not before impact: contact heuristic fires ~18 m out, and this
      // cap gutted every charge into 4+ ranks to a walk (lab Dec 23).
      if (u.def.mounted && !e.def.mounted && e.state !== 'routing' &&
          (u.chargeCd > 0 || unitContactInfo(u).contactMen > 0) &&
          (isSquareLike(e) || ranksOf(e) >= 4) && u.speedNow > 1.2) u.speedNow = 1.2;
      u.casAcc += rate * dt * (0.8+G.rng()*.4);
      if (u.casAcc >= 1) {
        const n = Math.floor(u.casAcc); u.casAcc -= n;
        applyCasualties(e, n, u);
      }
      u.fatigue = clamp(u.fatigue + dt*.65, 0, 100); // Tuning-longer: slower wind in melee (.9 -> .65/s)
      // Wrapped defender morale: contact centroid on flank/rear face
      // drains morale (infantry-depth eval target 4) - the wide unit
      // wins the morale race before annihilating the narrow one.
      if (e.state !== 'routing') {
        const drain = flankPressureRate(eAng,
          unitContactInfo(e).contactMen / Math.max(1, emen));
        if (drain > 0) e.morale -= drain * dt;
        // Horse among the guns drains a crew fast even when the
        // charge impact itself was weak: men who cannot form do
        // not stand under sabres. Support slows it to a stand.
        if (e.def.artillery && u.def.mounted && !u.dismounted)
          e.morale -= dt * (crewSupport >= 0.55 ? 0.25 : 1.15);
      }
      // push: depth and square-like formations hold ground (square ~0
      // vs cavalry, 6 ranks x0.25, thin line shoved at full rate)
      const push = dt * .55 * clamp(men/Math.max(14,emen), .5, 1.7) * meleePushFactor({
        defenderRanks: ranksOf(e), squareLike: isSquareLike(e), pusherMounted: !!u.def.mounted,
      }) * (!u.def.mounted && !e.def.mounted && isPikeWeapon(u.def.weapon)
        ? pikePushFactor({ angle: eAng, cohesion: pikeCohesionOf(u) }) : 1)
        * clamp(1 - unitContactInfo(e).pressure * .35, .25, 1); // solver pressure holds ground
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
  for (let i = 0; i < G.units.length; i++) contactCounts.set(G.units[i], meleeContacts[i]);
  // Surrounded / contacted while idle: turn to face the nearest enemy
  // and fight back instead of standing in march order. Explicit move
  // orders are never overridden (pulling out of melee stays possible).
  for (let i = 0; i < G.units.length; i++) {
    const u = G.units[i];
    if (!u.engaged || u.order !== 'idle' || u.def.artillery || isTurningAbout(u) ||
        bracedFormation(u.formation) || // braced facing locked (square twist)
        u.state === 'routing' || u.state === 'destroyed') continue;
    const nearIdx = meleeNearestIdx[i];
    if (nearIdx < 0) continue;
    const near = G.units[nearIdx];
    u.target = near;
    const want = Math.atan2(near.x-u.x, -(near.z-u.z));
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

// applyCasualties scratch (not reentrant: kills never nest casualties).
const casAlive: Soldier[] = [];
const casPool: Soldier[] = [];
const casRest: Soldier[] = [];
let casInLane = new Uint8Array(0);

export function applyCasualties(u: Unit, n: number, by: Unit | null,
                                fling = 0, dirX = 0, dirZ = 0, laneHalfWidth = 0) {
  const alive = casAlive; alive.length = 0;
  for (const m of u.men) if (m.alive) alive.push(m);
  if (laneHalfWidth > 0 && by && (dirX || dirZ)) {
    // Charge lane: casualties from contacted files only (>=80% in
    // lane), front-most first; expand only if lane runs out of men.
    const laneIdx = laneCasualtyPool(alive, by.x, by.z, dirX, dirZ, laneHalfWidth);
    if (casInLane.length < alive.length) casInLane = new Uint8Array(alive.length);
    casInLane.fill(0, 0, alive.length);
    for (const i of laneIdx) casInLane[i] = 1;
    // ordered = lane men first, then the rest nearest-first (stable
    // sort, same comparator as before); pool = first K of ordered.
    const pool = casPool; pool.length = 0;
    for (const i of laneIdx) pool.push(alive[i]);
    const rest = casRest; rest.length = 0;
    for (let i = 0; i < alive.length; i++) if (!casInLane[i]) rest.push(alive[i]);
    rest.sort((p, q) => Math.hypot(p.x-by.x, p.z-by.z) - Math.hypot(q.x-by.x, q.z-by.z));
    for (const m of rest) pool.push(m);
    pool.length = Math.min(pool.length, Math.max(n, Math.ceil(laneIdx.length * .8)));
    let laneLeft = Math.min(laneIdx.length, pool.length);
    for (let i = 0; i < Math.min(n, pool.length); i++) {
      // 90% of picks from the lane segment while it has men left
      const idx = laneLeft > 0 && G.rng() < .9
        ? Math.floor(G.rng() * laneLeft)
        : Math.floor(G.rng() * pool.length);
      if (idx < laneLeft) laneLeft--;
      const m = pool[idx];
      pool.copyWithin(idx, idx + 1); pool.length--;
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
  const pool = casPool; pool.length = 0;
  const poolN = Math.min(alive.length, Math.max(6, Math.ceil(alive.length * .55)));
  for (let i = 0; i < poolN; i++) pool.push(alive[i]);
  for (let i = 0; i < Math.min(n, pool.length); i++) {
    const idx = Math.floor(G.rng() * pool.length);
    const m = pool[idx];
    pool.copyWithin(idx, idx + 1); pool.length--;
    killSoldier(m, by);
    if (fling > 0 && (dirX || dirZ)) {
      const f = fling * (.6 + G.rng()*.7);
      m.flingX = dirX * f; m.flingZ = dirZ * f; m.flingY = f * .35;
    }
  }
}
