// movement.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import { spawnDebris, spawnParticles } from './combat';
import { G, angDiff, clamp, lerp, traitMods, type Soldier, type Unit } from './core';
import { ARTILLERY, WEAPONS } from './data';
import { toast } from './hud';
import { haltUnit } from './orders';
import { MAT } from './scene';
import { WALL_H } from './sim';
import { distToSegment, groundH, inRiver, inWoods, zoneAt } from './terrain';
import { aliveMen, formationSlots, slotWorld, unitVisible, unitWidth } from './units';
import { segmentAt } from './walls';
import * as THREE from 'three';

export function onRoad(x: number, z: number): boolean {
  return !!G.scenario.road?.some(r => distToSegment(x,z,r.x1,r.z1,r.x2,r.z2) < 5);
}

export function terrainSpeedFactor(u: Unit, x: number, z: number): number {
  let f = 1;
  if (zoneAt(x,z,'mud')) f *= u.def.mounted ? .35 : .55;
  if (zoneAt(x,z,'marsh')) f *= u.def.mounted ? .42 : .62;
  if (onRoad(x,z) && !zoneAt(x,z,'mud') && !zoneAt(x,z,'marsh')) f *= 1.18;
  if (inWoods(x,z)) f *= u.def.mounted ? .58 : .74;
  if (inRiver(x,z)) f *= .4;
  if (zoneAt(x,z,'rough')) f *= .66;
  for (const ft of G.features) {
    if (ft.destroyed || (ft.def.kind!=='fence' && ft.def.kind!=='stakes')) continue;
    if (Math.abs(x-ft.def.x) < ft.def.w/2 && Math.abs(z-ft.def.z) < ft.def.d/2+2.5) { f *= .5; break; }
  }
  const slope = groundH(x + Math.sin(u.facing)*4, z - Math.cos(u.facing)*4) - groundH(x,z);
  if (slope > 1.2) f *= clamp(1 - slope*.09, .45, 1);
  else if (slope < -1.2) f *= 1.08;
  return f;
}

// ---- collision: oriented feature rects, tree trunks, soldier separation ----
export const BLOCKING = new Set(['wall','building','tower','tent','supply','gate']);

export function resolveFeatureCollision(m: {x:number;z:number}, radius: number, checkFeatures = true, checkTrees = true) {
  for (const f of checkFeatures ? G.features : []) {
    if (f.destroyed || !BLOCKING.has(f.def.kind)) continue;
    const dx = m.x - f.def.x, dz = m.z - f.def.z;
    if (Math.abs(dx) > f.def.w/2 + 3 || Math.abs(dz) > f.def.d/2 + 3) continue;
    const rot = f.def.rot || 0;
    const cos = Math.cos(-rot), sin = Math.sin(-rot);
    let lx = dx*cos - dz*sin, lz = dx*sin + dz*cos;
    const hx = f.def.w/2 + radius, hz = f.def.d/2 + radius;
    if (Math.abs(lx) < hx && Math.abs(lz) < hz) {
      const pushX = hx - Math.abs(lx), pushZ = hz - Math.abs(lz);
      if (pushX < pushZ) lx = Math.sign(lx || 1) * hx;
      else lz = Math.sign(lz || 1) * hz;
      const c2 = Math.cos(rot), s2 = Math.sin(rot);
      m.x = f.def.x + lx*c2 - lz*s2;
      m.z = f.def.z + lx*s2 + lz*c2;
    }
  }
  // tree trunks via static spatial hash (cell 4m)
  if (!checkTrees) return;
  const tcx = Math.floor(m.x/4), tcz = Math.floor(m.z/4);
  for (let gx = tcx-1; gx <= tcx+1; gx++) for (let gz = tcz-1; gz <= tcz+1; gz++) {
    const arr = G.treeGrid.get(gx+','+gz); if (!arr) continue;
    for (const t of arr) {
      if (t.fallT > 0) continue;
      const dx = m.x - t.x, dz = m.z - t.z;
      if (Math.abs(dx) > 1.6 || Math.abs(dz) > 1.6) continue;
      const d2 = dx*dx + dz*dz, rr = radius + .34*t.s;
      if (d2 < rr*rr && d2 > 0.0001) {
        const d = Math.sqrt(d2);
        m.x = t.x + dx/d*rr; m.z = t.z + dz/d*rr;
      }
    }
  }
}

export function soldierRadius(u: Unit): number { return u.def.mounted ? .82 : .38; }

export function applySeparation(dt: number) {
  // spatial hash, cell 2.4m
  const cell = 2.4;
  const grid = new Map<number, Soldier[]>();
  const all: Soldier[] = [];
  for (const u of G.units) {
    if (u.state==='destroyed' || u.state==='escaped') continue;
    for (const m of u.men) {
      if (!m.alive) continue;
      all.push(m);
      const k = (Math.floor(m.x/cell)+200) * 1000 + (Math.floor(m.z/cell)+200);
      const arr = grid.get(k); if (arr) arr.push(m); else grid.set(k, [m]);
    }
  }
  const push = new Map<Soldier, {x:number;z:number}>();
  for (const m of all) {
    const cx = Math.floor(m.x/cell), cz = Math.floor(m.z/cell);
    const r1 = soldierRadius(m.unit);
    for (let gx = cx-1; gx <= cx+1; gx++) for (let gz = cz-1; gz <= cz+1; gz++) {
      const arr = grid.get((gx+200)*1000+(gz+200)); if (!arr) continue;
      for (const n of arr) {
        if (n === m || n.renderIdx <= m.renderIdx) continue;
        const dx = n.x-m.x, dz = n.z-m.z;
        const rr = r1 + soldierRadius(n.unit);
        const d2 = dx*dx+dz*dz;
        if (d2 >= rr*rr || d2 < 0.000001) continue;
        const d = Math.sqrt(d2), overlap = (rr-d) * .5;
        const ux = dx/d, uz = dz/d;
        const pm = push.get(m) || {x:0,z:0}; pm.x -= ux*overlap; pm.z -= uz*overlap; push.set(m, pm);
        const pn = push.get(n) || {x:0,z:0}; pn.x += ux*overlap; pn.z += uz*overlap; push.set(n, pn);
      }
    }
  }
  const maxPush = 2.6 * dt + .06;
  for (const [m, p] of push) {
    const len = Math.hypot(p.x, p.z);
    const scale = len > maxPush ? maxPush/len : 1;
    m.x += p.x*scale; m.z += p.z*scale;
    resolveFeatureCollision(m, soldierRadius(m.unit));
    m.y = groundH(m.x, m.z);
  }
  // unit footprint avoidance: formations shoulder each other aside instead
  // of passing through; enemy contact stops at melee distance.
  for (let i = 0; i < G.units.length; i++) for (let j = i+1; j < G.units.length; j++) {
    const a = G.units[i], b = G.units[j];
    if (a.state==='destroyed'||b.state==='destroyed'||a.state==='escaped'||b.state==='escaped') continue;
    if (!aliveMen(a) || !aliveMen(b)) continue;
    const dx = b.x-a.x, dz = b.z-a.z;
    const d = Math.hypot(dx,dz);
    const friendly = a.side === b.side;
    const minD = friendly
      ? Math.max(9, (unitWidth(a)+unitWidth(b))*.30)
      : 7.5;
    if (d < minD && d > .01) {
      const pushAmt = Math.min((minD-d)*.5, 3.2*dt + .05);
      const ux = dx/d, uz = dz/d;
      const aFree = a.state!=='routing', bFree = b.state!=='routing';
      if (friendly) {
        // passage of lines: shoulder laterally past each other (opposite
        // offsets) instead of deadlocking head-on; slight slowdown via
        // separation while files interleave
        const px = -uz, pz = ux;
        if (aFree) { a.x += px*pushAmt*1.15 - ux*pushAmt*.25; a.z += pz*pushAmt*1.15 - uz*pushAmt*.25; }
        if (bFree) { b.x -= px*pushAmt*1.15 + ux*pushAmt*.25; b.z -= pz*pushAmt*1.15 + uz*pushAmt*.25; }
      } else {
        if (aFree) { a.x -= ux*pushAmt; a.z -= uz*pushAmt; }
        if (bFree) { b.x += ux*pushAmt; b.z += uz*pushAmt; }
      }
    }
  }
  // gates can be forced by infantry at close quarters
  for (const f of G.features) {
    if (f.destroyed || f.def.kind !== 'gate') continue;
    const attackers = G.units.filter(u => u.state!=='routing' && u.state!=='destroyed' &&
      !u.def.mounted && !u.def.artillery && Math.hypot(u.x-f.def.x, u.z-f.def.z) < 15);
    if (attackers.length) {
      f.hp -= dt * 5 * attackers.length;
      if (G.rng() < dt*2) spawnParticles(f.def.x, groundH(f.def.x,f.def.z)+2.5, f.def.z, 3, 1, 3, 1.2, .9);
      if (f.hp <= 0) {
        f.destroyed = true; f.group.visible = false;
        spawnDebris(f.def.x, groundH(f.def.x,f.def.z)+2.5, f.def.z, 12, MAT.wood);
        toast('The gate is forced!', 'good');
      }
    }
  }
}

export function updateUnitMovement(u: Unit, dt: number) {
  const alive = aliveMen(u);
  if (!alive || u.state === 'destroyed' || u.state === 'escaped') { u.speedNow = 0; return; }
  // --- ladders: infantry ordered beyond a wall climbs it
  if (!u.onWall && !u.def.mounted && !u.def.artillery && u.state !== 'routing') {
    const destZ = u.hasDest ? u.destZ : (u.target ? u.target.z : u.z);
    for (const f of G.features) {
      if (f.destroyed || f.def.kind !== 'wall' || (f.def.label||'').includes('Stone wall')) continue;
      const horiz = f.def.w > f.def.d;
      if (!horiz) continue;
      const nearFace = Math.abs(u.x - f.def.x) < f.def.w/2 && Math.abs(u.z - (f.def.z + f.def.d/2)) < 9 && u.z > f.def.z;
      const wantsBeyond = destZ < f.def.z - 4;
      if (nearFace && wantsBeyond && u.ladderT === 0) {
        u.ladderT = 0.0001; u.ladderX = u.x; u.ladderZ = f.def.z; u.climbed = 0;
        toast(`Ladders against the wall! ${u.name} climbs - one man every few seconds, defenseless.`,
          u.side===G.playerSide && !G.aiVsAi ? 'good' : 'bad');
        if (G.worldGroup) {
          const lad = new THREE.Group();
          for (const off of [-.55,.55]) {
            const rail = new THREE.Mesh(new THREE.BoxGeometry(.16,7.4,.16), MAT.woodDark);
            rail.position.set(off, 3.4, 0); lad.add(rail);
          }
          for (let i = 0; i < 9; i++) {
            const rung = new THREE.Mesh(new THREE.BoxGeometry(1.25,.13,.13), MAT.wood);
            rung.position.set(0, .6+i*.78, 0); lad.add(rung);
          }
          lad.position.set(u.x, groundH(u.x, f.def.z+f.def.d/2+1.6), f.def.z + f.def.d/2 + 1.6);
          lad.rotation.x = -.28;
          G.worldGroup.add(lad);
        }
      }
    }
  }
  if (u.ladderT > 0 && !u.onWall) {
    u.ladderT += dt;
    u.speedNow = 0;
    const menAlive = u.men.filter(m => m.alive);
    const shouldBeUp = Math.min(menAlive.length, Math.floor(u.ladderT / 1.4));
    menAlive.forEach((m, i) => {
      if (i < shouldBeUp) {
        const slot = formationSlots(u)[m.slotIdx] || {x:0,z:0};
        m.x = u.ladderX + slot.x*.55; m.z = u.ladderZ + slot.z*.4;
        m.y = groundH(m.x,m.z) + WALL_H;
      } else if (i === shouldBeUp) {
        const frac = (u.ladderT % 1.4) / 1.4;
        m.x = u.ladderX; m.z = u.ladderZ + 4.2 - frac*4.2;
        m.y = groundH(m.x,m.z) + WALL_H * frac;
      }
    });
    u.climbed = shouldBeUp;
    if (shouldBeUp >= Math.max(8, menAlive.length * .62)) {
      u.onWall = true; u.wallBlend = 1; u.ladderT = 0; u.x = u.ladderX; u.z = u.ladderZ;
      if (!u.wallSeg) u.wallSeg = segmentAt(G.wallSegments, u.x, u.z, 30)?.id ?? null;
      u.hasDest = false; u.order = 'idle';
      toast(`${u.name} is on the wall walk!`, u.side===G.playerSide && !G.aiVsAi ? 'good' : 'bad');
    }
    return;
  }
  // wall-walk path: stairs up, along segments, stairs down
  u.wallBlend = clamp(u.wallBlend + ((u.onWall ? 1 : 0) - u.wallBlend) * Math.min(1, dt*1.6), 0, 1);
  if (u.wallPath.length && u.state !== 'routing') {
    const wp = u.wallPath[0];
    const d = Math.hypot(wp.x-u.x, wp.z-u.z);
    if (d < 2.4) {
      u.wallPath.shift();
      u.onWall = wp.onWall;
      if (!u.wallPath.length) {
        u.order = 'idle';
        if (u.onWall && u.destFacing !== null) u.facing = u.destFacing;
      }
    } else {
      const wantFacing = Math.atan2(wp.x-u.x, -(wp.z-u.z));
      u.facing += clamp(angDiff(wantFacing, u.facing), -dt*1.6, dt*1.6);
      const speed = u.def.speed * (u.run ? 1.5 : 1) * (wp.onWall ? .92 : 1);
      u.x += (wp.x-u.x)/d * Math.min(d, speed*dt);
      u.z += (wp.z-u.z)/d * Math.min(d, speed*dt);
      u.speedNow = lerp(u.speedNow, speed, .2);
      u.onWall = wp.onWall || u.wallBlend > .5;
    }
    return;
  }
  // on-wall units ordered along the walk stay at wall z
  if (u.onWall && u.hasDest) { u.destZ = u.z; }
  let tx = u.x, tz = u.z, wantMove = false, wantRun = u.run;
  if (u.state === 'routing') {
    const homeNorthA = ['rovine','vaslui','calugareni','plevna'].includes(G.scenario.id);
    const exitZ = u.side === 'a' ? (homeNorthA ? -175 : 175)
      : (G.scenario.id==='posada' || G.scenario.id==='sarmizegetusa' || G.scenario.id==='targoviste' || homeNorthA ? (homeNorthA ? 175 : -175) : -175);
    tx = u.x * .55; tz = exitZ; wantMove = true; wantRun = true;
    if (Math.abs(u.z) > 168) { u.state = 'escaped'; if (u.banner) u.banner.visible = false; return; }
  } else if (u.order === 'attack' || u.order === 'melee') {
    const t = u.target;
    if (!t || t.state === 'destroyed' || t.state === 'escaped') { haltUnit(u); }
    else {
      const d = Math.hypot(t.x-u.x, t.z-u.z);
      // melee stop distance is centre-to-centre; front ranks sit near the
      // centre, so 11m left an 11m no-contact gap (Ian Hastings stall)
      let stopAt = 4.5;
      if (u.order === 'attack' && u.def.missile) stopAt = WEAPONS[u.def.missile].range * .8;
      else if (u.order === 'attack' && u.def.artillery) stopAt = ARTILLERY[u.def.artillery].range * .75;
      else if (u.def.mounted) stopAt = 5;
      if (d > stopAt) { tx = t.x; tz = t.z; wantMove = true;
        if (u.order === 'melee' && (u.def.mounted ? d < 85 : d < 34)) wantRun = true; }
      else {
        const wantFacing = Math.atan2(t.x-u.x, -(t.z-u.z));
        u.facing += clamp(angDiff(wantFacing, u.facing), -dt*1.4, dt*1.4);
      }
    }
  } else if (u.hasDest) {
    const d = Math.hypot(u.destX-u.x, u.destZ-u.z);
    if (d < 2.2) {
      u.hasDest = false; u.order = 'idle';
      if (u.destFacing !== null) u.facing = u.destFacing;
    } else { tx = u.destX; tz = u.destZ; wantMove = true; }
  }
  if (wantMove) {
    const wantFacing = Math.atan2(tx-u.x, -(tz-u.z));
    const turnRate = u.def.mounted ? 1.5 : 1.05;
    u.facing += clamp(angDiff(wantFacing, u.facing), -dt*turnRate, dt*turnRate);
    const aligned = Math.abs(angDiff(wantFacing, u.facing)) < .85;
    let speed = u.def.speed * (wantRun ? (u.def.mounted ? 1.62 : 1.95) : 1);
    if (u.formation === 'square' || u.formation === 'shieldwall' || u.formation === 'testudo') speed *= .52;
    if (u.formation === 'schiltron') speed *= .45;
    if (u.formation === 'column') speed *= 1.12;
    if (u.def.artillery) speed = Math.min(speed, 1.5);
    speed *= terrainSpeedFactor(u, u.x, u.z);
    { const tm = traitMods(u.side).terrainMult || 1;
      if (tm !== 1) speed *= 1; // terrain trait applied inside factor via speedMult below
      speed *= (traitMods(u.side).speedMult || 1); }
    if (u.dismounted) speed = Math.min(speed, 1.9);
    speed *= clamp(1 - u.fatigue*.0035, .62, 1);
    if (!aligned) speed *= .3;
    const d = Math.hypot(tx-u.x, tz-u.z);
    const step = Math.min(d, speed*dt);
    if (d > .01) {
      u.x += (tx-u.x)/d * step; u.z += (tz-u.z)/d * step;
    }
    u.speedNow = lerp(u.speedNow, speed, .18);
    u.fatigue = clamp(u.fatigue + dt * (wantRun ? (u.def.mounted ? 1.05 : .8) : .16) * (zoneAt(u.x,u.z,'mud') ? 2.4 : zoneAt(u.x,u.z,'marsh') ? 1.7 : onRoad(u.x,u.z) ? .7 : 1), 0, 100);
    if (u.def.mounted && u.speedNow > 4.4 && G.rng() < dt*7)
      spawnParticles(u.x, groundH(u.x,u.z)+.6, u.z, 2, 1, unitWidth(u)*.3, .8, 1.6);
  } else {
    u.speedNow = lerp(u.speedNow, 0, .2);
    if (u.speedNow < .25) { if (!u.stillSince) u.stillSince = G.battleTime; } else u.stillSince = 0;
    u.fatigue = clamp(u.fatigue - dt * (u.engaged ? .12 : 1.05), 0, 100);
    if (u.destFacing !== null && !u.hasDest) {
      u.facing += clamp(angDiff(u.destFacing, u.facing), -dt*1.2, dt*1.2);
    }
  }
  u.x = clamp(u.x, -232, 232); u.z = clamp(u.z, -172, 172);
  const nearBlocking = G.features.some(f => !f.destroyed && BLOCKING.has(f.def.kind) &&
    Math.abs(u.x-f.def.x) < f.def.w/2 + 26 && Math.abs(u.z-f.def.z) < f.def.d/2 + 26);
  const nearTrees = G.scenario.zones.some(zn => zn.kind==='woods' &&
      Math.hypot(u.x-zn.x, u.z-zn.z) < zn.r + 24) ||
    G.features.some(f => f.def.kind==='woods' && Math.abs(u.x-f.def.x) < f.def.w/2+24 && Math.abs(u.z-f.def.z) < f.def.d/2+24);
  if (nearBlocking) resolveFeatureCollision(u, 2.2, true, false);
  // soldiers to slots
  const slots = formationSlots(u);
  const aliveMenList = u.men.filter(m => m.alive);
  // stable slot assignment: when formation shape/count changes, each man
  // takes the nearest free slot instead of reshuffling by list index
  const assignKey = u.slotsKey + '|' + aliveMenList.length;
  if ((u as any)._assignKey !== assignKey) {
    (u as any)._assignKey = assignKey;
    const free = new Set(slots.map((_, i) => i));
    const cosF = Math.cos(-u.facing), sinF = Math.sin(-u.facing);
    const order = [...aliveMenList].sort((a,b) =>
      Math.hypot(a.x-u.x, a.z-u.z) - Math.hypot(b.x-u.x, b.z-u.z));
    for (const m of order) {
      const dx = m.x-u.x, dz = m.z-u.z;
      const lx = dx*cosF - dz*sinF, lz = dx*sinF + dz*cosF;
      let best = -1, bestD = 1e9;
      for (const i of free) {
        const d = (slots[i].x-lx)**2 + (slots[i].z-lz)**2;
        if (d < bestD) { bestD = d; best = i; }
      }
      if (best >= 0) { m.slotIdx = best; free.delete(best); }
    }
  }
  aliveMenList.forEach((m) => {
    const s = slots[m.slotIdx] || slots[0] || {x:0,z:0};
    m.slotX = s.x; m.slotZ = s.z;
    const w = slotWorld(u, s);
    const dx = w.x-m.x, dz = w.z-m.z, d = Math.hypot(dx,dz);
    const maxStep = (u.def.speed * (wantRun?1.95:1.35) + d*.55) * dt;
    if (d > .03) { const st = Math.min(d, maxStep); m.x += dx/d*st; m.z += dz/d*st; }
    if (nearBlocking || nearTrees) resolveFeatureCollision(m, u.def.mounted ? .75 : .5, nearBlocking, nearTrees);
    m.y = groundH(m.x, m.z) + WALL_H * u.wallBlend;
  });
  // guns follow battery slots
  if (u.def.artillery) {
    const art = ARTILLERY[u.def.artillery];
    u.guns.forEach((gun, gi) => {
      const local = { x: (gi-(art.guns-1)/2)*9, z: 0 };
      const w = slotWorld(u, local);
      if (gun.x === 0 && gun.z === 0) { gun.x = w.x; gun.z = w.z; }
      const gdx = w.x-gun.x, gdz = w.z-gun.z, gd = Math.hypot(gdx,gdz);
      const maxStep = 2.1 * dt + gd * dt * .8;
      if (gd > .02) { const st = Math.min(gd, maxStep); gun.x += gdx/gd*st; gun.z += gdz/gd*st; }
      resolveFeatureCollision(gun, 1.25);
      gun.recoil = Math.max(0, gun.recoil - dt*1.5);
      const back = gun.recoil * 1.15;
      gun.group.position.set(gun.x - Math.sin(u.facing)*back, groundH(gun.x,gun.z), gun.z + Math.cos(u.facing)*back);
      gun.group.rotation.y = -u.facing;
      gun.group.visible = aliveMen(u) > 2 && unitVisible(u);
    });
  }
  if (u.banner) {
    const back = slotWorld(u, { x: 0, z: u.def.mounted ? 2 : 3.2 });
    u.banner.position.set(back.x, groundH(back.x,back.z) + (u.def.mounted?1.2:0), back.z);
    u.banner.rotation.y = -u.facing + Math.sin(G.battleTime*2.2+u.id)*.12;
    const own = u.side === G.playerSide && !G.aiVsAi;
    u.banner.visible = G.flagMode !== 'off' && aliveMen(u) > 0 && unitVisible(u);
    // flags grow as the camera pulls back so they stay readable at battle
    // zoom, and shrink zoomed in so they do not swamp the men
    const zoomScale = clamp(G.cam.dist / 150, .72, 1.85);
    const baseScale = (own ? 1.55 : 1.2) * (G.flagMode === 'subtle' ? .68 : 1);
    u.banner.scale.setScalar(baseScale * zoomScale);
    const cloth = u.banner.getObjectByName('cloth') as THREE.Mesh | undefined;
    if (cloth) {
      cloth.rotation.y = Math.sin(G.battleTime*3.1+u.id*2)*.28;
      // morale on the flag: wavering pulses, routing droops and flashes red
      const flash = u.state==='wavering' ? 1 + Math.sin(G.battleTime*5)*.12 : 1;
      cloth.scale.set(flash, flash, 1);
      cloth.rotation.z = u.state==='routing' ? -.5 : 0;
      const mat = cloth.material as THREE.MeshStandardMaterial;
      if (u.state==='routing' && u.shattered) {
        // shattered: stays white and dim, no flash - they are done
        mat.emissive.set(0xffffff); mat.emissiveIntensity = .45;
      } else if (u.state==='routing') {
        // Total War routing tell: flag flashes white at ~2Hz, both sides
        const on = Math.floor(G.battleTime*2 + u.id*.37) % 2 === 0;
        mat.emissiveMap = null; // white flash overlays the faction flag
        mat.emissive.set(0xffffff); mat.emissiveIntensity = on ? 1.15 : 0;
      } else if (u.state==='wavering') {
        // wavering: slower amber pulse, distinct from routing white
        mat.emissive.set(0xffb03a);
        mat.emissiveIntensity = .3 + (Math.sin(G.battleTime*5)*.5+.5)*.45;
      }
      else if (own) { mat.emissiveMap = mat.map; mat.emissive.set(0xffffff);
        mat.emissiveIntensity = .32; }
      else { mat.emissiveMap = null; mat.emissiveIntensity = 0; }
    }
    const outline = u.banner.getObjectByName('flagOutline');
    if (outline) outline.visible = G.flagMode === 'obvious';
    const pennant = u.banner.getObjectByName('pennant') as THREE.Mesh | undefined;
    if (pennant) (pennant.material as THREE.MeshBasicMaterial).color.set(
      u.state==='routing' ? (u.shattered || Math.floor(G.battleTime*2 + u.id*.37) % 2 === 0
        ? 0xffffff : (u.side==='a' ? G.scenario.colorA : G.scenario.colorB))
      : u.meleeMode && u.def.missile ? 0xe4572e : (u.side==='a' ? G.scenario.colorA : G.scenario.colorB));
  }
}
