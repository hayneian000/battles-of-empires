// combat.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import { chargeImpact, gaussian, resolveMusketShot } from './ballistics';
import { G, angDiff, clamp, lerp, traitMods, type FeatureRT, type Gun, type PhysBody, type Soldier, type Unit } from './core';
import { ARTILLERY, WEAPONS } from './data';
import { arcHeightFor, spawnTrail, trailJitter, trailProfileFor } from './art/trails';
import { toast } from './hud';
import { MAT, box } from './scene';
import { WALL_H } from './sim';
import { distToSegment, groundH, inRiver, inWoods, zoneAt } from './terrain';
import { aliveMen, isConcealed, unitWidth, visibilityRange } from './units';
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
    else if (f.kind==='redoubt') h = 3; else if (f.kind==='trench') h = 1.8; else if (f.kind==='supply') h = 2.4;
    if (!h) continue;
    const body = G.rapierWorld.createRigidBody(G.RAPIER.RigidBodyDesc.fixed().setTranslation(f.x, y+h/2, f.z)
      .setRotation({ x: 0, y: Math.sin((f.rot||0)/2), z: 0, w: Math.cos((f.rot||0)/2) }));
    G.rapierWorld.createCollider(
      G.RAPIER.ColliderDesc.cuboid(Math.max(.4,f.w/2), h/2, Math.max(.4,f.d/2)).setRestitution(.35).setFriction(.7), body);
  }
  // tree trunk colliders (subset for perf)
  G.trees.forEach((t, i) => {
    if (i % 3 !== 0) return;
    const body = G.rapierWorld!.createRigidBody(G.RAPIER.RigidBodyDesc.fixed().setTranslation(t.x, groundH(t.x,t.z)+2.5, t.z));
    G.rapierWorld!.createCollider(G.RAPIER.ColliderDesc.cylinder(2.5,.32).setRestitution(.3), body);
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
    toast(`${u.name} has fallen! ${mine ? 'Your' : 'The enemy'} army is shaken.`, mine ? 'bad' : 'good');
    G.audio.bugle(!mine);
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

export function coverFor(target: Unit, fromX: number, fromZ: number): number {
  let cover = 0;
  const mx = (target.x+fromX)/2, mz = (target.z+fromZ)/2;
  for (const f of G.features) {
    if (f.destroyed) continue;
    const d = f.def;
    const nearTarget = Math.abs(target.x-d.x) < d.w/2+7 && Math.abs(target.z-d.z) < d.d/2+7;
    const between = Math.abs(mx-d.x) < d.w/2+3 && Math.abs(mz-d.z) < d.d/2+3;
    if (!nearTarget && !between) continue;
    // directional: a wall only covers you from the side it stands on
    if ((d.kind==='wall'||d.kind==='building'||d.kind==='tower'||d.kind==='fence'||d.kind==='stakes'||d.kind==='trench'||d.kind==='redoubt') && nearTarget && !between) {
      const dot = (d.x-target.x)*(fromX-target.x) + (d.z-target.z)*(fromZ-target.z);
      if (dot <= 0) continue;
    }
    if (d.kind === 'wall' || d.kind === 'building' || d.kind === 'tower') cover = Math.max(cover, .62);
    else if (d.kind === 'trench' || d.kind === 'redoubt') cover = Math.max(cover, nearTarget ? .68 : .25);
    else if (d.kind === 'fence' || d.kind === 'stakes') cover = Math.max(cover, .34);
    else if (d.kind === 'tent' || d.kind === 'supply') cover = Math.max(cover, .3);
    else if (d.kind === 'woods') cover = Math.max(cover, .38);
  }
  if (inWoods(target.x, target.z)) cover = Math.max(cover, .38);
  if (zoneAt(target.x, target.z, 'marsh')) cover = Math.max(cover, .1);
  if (zoneAt(target.x, target.z, 'mud')) cover = Math.max(cover, .05);
  // frontal shield formations
  const toShooter = Math.atan2(fromX-target.x, -(fromZ-target.z));
  const frontal = Math.abs(angDiff(toShooter, target.facing)) < 1.0;
  if (frontal && effectiveFormation(target) === 'testudo') cover = Math.max(cover, .78);
  else if (frontal && effectiveFormation(target) === 'shieldwall') cover = Math.max(cover, .5);
  if (target.formation === 'loose') cover = Math.max(cover, .22);
  if (target.onWall) {
    const shooterUnit = G.units.find(u2 => Math.abs(u2.x-fromX) < 1 && Math.abs(u2.z-fromZ) < 1);
    if (!shooterUnit?.onWall && frontal) cover = Math.max(cover, .55); // parapet only vs fire from below/front
  }
  if (effectiveFormation(target) === 'square') cover = Math.min(cover, .08); // dense target
  return cover;
}

export function hasLOS(x1:number,z1:number,x2:number,z2:number): boolean {
  const h1 = groundH(x1,z1)+1.7, h2 = groundH(x2,z2)+1.7;
  for (let t = .12; t < .92; t += .1) {
    const x = lerp(x1,x2,t), z = lerp(z1,z2,t);
    if (groundH(x,z) > lerp(h1,h2,t) + 2.2) return false;
  }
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
    if (visibleOnly && d > 55 && isConcealed(e)) continue;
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
  let frac = u.formation === 'loose' ? .95 : u.formation==='square' ? .34 : u.formation==='column' ? .4 : u.def.mounted ? .8 : .68;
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
  const cover = coverFor(target, u.x, u.z);
  const range = Math.hypot(u.x-target.x, u.z-target.z);
  let quality = u.def.quality / w.sigma * (traitMods(u.side).missileQuality || 1);
  if (G.smokeBank) quality *= clamp(1 - G.smokeBank.densityAt(new THREE.Vector3((u.x+target.x)/2, groundH(u.x,u.z)+2, (u.z+target.z)/2), G.battleTime) * .16, .55, 1);
  if (u.side !== G.playerSide && !G.aiVsAi) quality *= G.difficulty==='hard' ? 1.15 : G.difficulty==='easy' ? .8 : 1;
  if (G.scenario.weather === 'fog') quality *= .68;
  if (G.scenario.weather === 'night') quality *= .6;
  if (u.speedNow > .6) quality *= .62;
  const heightAdv = groundH(u.x,u.z) + (u.onWall?WALL_H:0) - groundH(target.x,target.z) - (target.onWall?WALL_H:0);
  quality *= clamp(1 + heightAdv*.012, .75, 1.3);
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
    if (cover > 0 && G.rng() < cover * (w.arc > .6 ? .45 : 1)) continue; // cover absorbs (arcing fire partly over it)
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
  if (w.smoke > 0) G.audio.volley(vol, nShoot);
  else if (wkey === 'bow' || wkey === 'compositeBow') G.audio.thud(vol*.25);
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
  G.audio.cannon(clamp(1.2 - camD/320, .1, 1));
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
  G.audio.thud(.9);
  toast('Rocks and logs crash down into the pass!', feature.def.x > 0 ? '' : '');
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
              if (f.def.kind === 'wall') toast('Breach! A wall section collapses into rubble.', 'good');
              spawnDebris(f.def.x, groundH(f.def.x,f.def.z)+2, f.def.z, 10,
                f.def.kind==='tent' ? MAT.tent : MAT.wood);
              if (f.def.kind === 'gate') toast('The gate is smashed open!', 'good');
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

export function updateFire(u: Unit, dt: number) {
  if (u.order === 'melee') { u.reload -= dt; return; } // melee mode: close, don't stop to fire
  u.reload -= dt;
  u.chargeCd -= dt;
  if (u.state === 'routing' || u.state === 'destroyed' || !u.awake) return;
  if (!u.fireAtWill || u.ammo <= 0 || u.reload > 0) return;
  if (u.formation === 'square' && u.def.missile) { /* square can still fire, fewer shooters via frac */ }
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
        if (d > art.range || d < 26) continue;
        const score = aliveMen(e) / (1 + d/160) * (e.formation==='square' ? 1.5 : 1);
        if (score > bestScore) { bestScore = score; target = e; }
      }
    }
    if (target && u.speedNow < .5 && G.battleTime - u.stillSince > 5) { // unlimber/settle time
      const t = target;
      u.guns.forEach((gun, gi) => G.gunQueue.push({ at: G.battleTime + gi*.45, unit: u, gun, target: t }));
      u.ammo--; u.reload = art.reload * (1+u.fatigue*.005) * (.92+G.rng()*.16);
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
  const heightRange = w.range * clamp(1 + (groundH(u.x,u.z)+(u.onWall?WALL_H:0)-groundH(target.x,target.z)-(target.onWall?WALL_H:0))*.008, .85, 1.2);
  if (d > heightRange || d > vis) return;
  // hold volley to effective range (high-confidence automation; state word shows it)
  if (w.smoke > 0 && d > heightRange * .82 && !(u.order === 'attack' && u.target === target)) return;
  const ang = Math.abs(angDiff(Math.atan2(target.x-u.x, -(target.z-u.z)), u.facing));
  if (ang > 1.15 && u.formation !== 'square') return;
  if (w.arc < .4 && !hasLOS(u.x,u.z,target.x,target.z)) return;
  if (u.speedNow > 1.1 && u.formation !== 'loose' && !u.def.mounted) return;
  fireVolley(u, target);
}

export function updateMeleeAndCharges(dt: number) {
  for (const u of G.units) u.engaged = false;
  for (let i = 0; i < G.units.length; i++) for (let j = i+1; j < G.units.length; j++) {
    const a = G.units[i], b = G.units[j];
    if (a.side === b.side) continue;
    if (a.state==='destroyed'||b.state==='destroyed'||a.state==='escaped'||b.state==='escaped') continue;
    const d = Math.hypot(a.x-b.x, a.z-b.z);
    if (d > 30) continue;
    // soldier contact sample
    // contact by footprint edge distance, not just sampled men: wide lines
    // fighting at their ends and surrounded units must engage
    const edge = d - (Math.min(unitWidth(a), 26) + Math.min(unitWidth(b), 26)) * .28;
    let contact = d < 13 || edge < 5;
    if (!contact) {
      const aMen = a.men.filter(m => m.alive), bMen = b.men.filter(m => m.alive);
      outer: for (let mi = 0; mi < aMen.length; mi += 2) { const m = aMen[mi];
        for (let ni = 0; ni < bMen.length; ni += 2) { const n = bMen[ni];
          if (Math.abs(m.x-n.x) < 3.4 && Math.abs(m.z-n.z) < 3.4) { contact = true; break outer; } } }
    }
    if (!contact) continue;
    a.engaged = b.engaged = true;
    if (G.scenario.id === 'targoviste') G.alarm = Math.min(100, G.alarm + dt*7);
    // charges
    for (const [cav, def] of [[a,b],[b,a]] as [Unit,Unit][]) {
      if (cav.def.mounted && cav.speedNow > 3.1 && cav.chargeCd <= 0 && def.state !== 'routing') {
        cav.chargeCd = 16; G.stats.charges++;
        const ang = Math.abs(angDiff(Math.atan2(cav.x-def.x, -(cav.z-def.z)), def.facing));
        const flank = ang > 1.25;
        const inWoodsOrMarsh = inWoods(def.x,def.z) || zoneAt(def.x,def.z,'marsh') || inWoods(cav.x,cav.z) || zoneAt(cav.x,cav.z,'marsh');
        // braced spears: stationary spear infantry facing the charge
        const bracedSpears = !def.def.mounted && def.def.weapon==='spear' && ang < .7 && (def.speedNow < .55 || effectiveFormation(def)==='schiltron');
        // stakes in front of defender
        const onStakes = G.features.some(f => !f.destroyed && f.def.kind==='stakes' &&
          Math.abs(def.x-f.def.x) < f.def.w/2+6 && Math.abs(def.z-f.def.z) < f.def.d/2+9) && ang < 1.0;
        const heightDrop = groundH(cav.x,cav.z) - groundH(def.x,def.z);
        let chargeScale = clamp(cav.def.charge/1.25, .55, 1.6) * (traitMods(cav.side).chargeMult || 1);       // def.charge wired
        if (cav.formation === 'wedge') chargeScale *= 1.3;              // wedge mass
        chargeScale *= clamp(1 + heightDrop*.03, .55, 1.5);             // downhill/uphill
        if (bracedSpears) chargeScale *= .2;
        if (onStakes) chargeScale *= .1;
        const impact = chargeImpact({
          cavMen: aliveMen(cav), speed: cav.speedNow*1.85 * (inWoodsOrMarsh ? .45 : 1) * chargeScale,
          defenderMen: aliveMen(def), square: effectiveFormation(def)==='square' || effectiveFormation(def)==='shieldwall' || effectiveFormation(def)==='schiltron',
          flank, volleyAtPointBlank: G.battleTime - def.lastFiredAt < 5,
          defenderQuality: def.def.quality * (def.def.armor+.55),
        });
        const defCas = Math.round(impact.casualties * (0.75+G.rng()*.5));
        let cavCas = Math.round(impact.cavCasualties * (0.75+G.rng()*.5));
        if (bracedSpears) cavCas += Math.round(aliveMen(cav)*.16);
        if (onStakes) cavCas += Math.round(aliveMen(cav)*.22);
        if (bracedSpears || onStakes) toast(`${cav.name} breaks on ${onStakes?'the stakes':'braced spears'}: ${cavCas} horsemen down!`,
          cav.side===G.playerSide && !G.aiVsAi ? 'bad' : 'good');
        applyCasualties(def, defCas, cav); applyCasualties(cav, cavCas, def);
        def.morale -= impact.moraleShock;
        cav.speedNow *= .3; cav.hasDest = false; cav.order = 'melee'; cav.target = def;
        spawnParticles(def.x, groundH(def.x,def.z)+1, def.z, 16, 1, 5, 1.6, 1.8);
        G.audio.thud(.8);
        if (defCas >= 6) toast(`${cav.name} charges ${def.name}${flank?' in the flank':''}: ${defCas} down!`,
          def.side===G.playerSide && !G.aiVsAi ? 'bad' : 'good');
      }
    }
    // melee grind
    for (const [u, e] of [[a,b],[b,a]] as [Unit,Unit][]) {
      const men = aliveMen(u), emen = aliveMen(e);
      if (!men || !emen) continue;
      let power = u.def.melee * u.def.quality * (traitMods(u.side).meleeMult || 1) * (u.dismounted ? .9 : 1) * (1-u.fatigue*.004) * (u.state==='routing' ? .35 : 1);
      if (u.def.mounted && effectiveFormation(e)==='square') power *= .45;
      if (effectiveFormation(e)==='shieldwall' || effectiveFormation(e)==='testudo') power *= .72;
      // flank / rear melee multiplier
      const eAng = Math.abs(angDiff(Math.atan2(u.x-e.x, -(u.z-e.z)), e.facing));
      if (eAng > 2.35) power *= 1.7; else if (eAng > 1.25) power *= 1.35;
      // height melee: +2%/m above defender, cap +25%
      power *= clamp(1 + (groundH(u.x,u.z)+(u.onWall?WALL_H:0)-groundH(e.x,e.z)-(e.onWall?WALL_H:0))*.02, .78, 1.25);
      if (u.ladderT > 0) power *= .2; // climbers defenseless
      // spears vs mounted / vs infantry
      if (!u.def.mounted && u.def.weapon==='spear') power *= e.def.mounted ? 1.6 : .9;
      if (u.formation==='loose') power *= .75;
      if (zoneAt(u.x,u.z,'marsh')) power *= u.def.mounted ? .65 : .8;
      if (zoneAt(u.x,u.z,'mud')) power *= u.def.mounted ? .55 : .78; // armored men flounder
      if (effectiveFormation(u)==='schiltron' && e.def.mounted) power *= 1.25;
      if (inRiver(u.x,u.z)) power *= .7;
      power *= (1 - e.def.armor*.42*(1-(u.def.ap||0))); // armor-piercing (falx ap .65)
      const rate = Math.min(men, 34) * .0082 * power * clamp(emen/Math.max(12,men), .55, 1.5);
      u.casAcc += rate * dt * (0.8+G.rng()*.4);
      if (u.casAcc >= 1) {
        const n = Math.floor(u.casAcc); u.casAcc -= n;
        applyCasualties(e, n, u);
      }
      u.fatigue = clamp(u.fatigue + dt*1.7, 0, 100);
      // push
      const push = dt * .55 * clamp(men/Math.max(14,emen), .5, 1.7);
      const dx = e.x-u.x, dz = e.z-u.z, dd = Math.hypot(dx,dz)||1;
      if (e.state !== 'routing' && !e.def.artillery) { e.x += dx/dd*push; e.z += dz/dd*push; }
    }
  }
}

export function applyCasualties(u: Unit, n: number, by: Unit | null) {
  const alive = u.men.filter(m => m.alive);
  // front ranks die first: sort by distance to enemy-ish (use facing)
  alive.sort((p,q) => (p.slotZ - q.slotZ));
  for (let i = 0; i < Math.min(n, alive.length); i++) {
    killSoldier(alive[Math.floor(G.rng()*Math.min(alive.length, Math.max(6, alive.length*.6)))], by);
  }
}
