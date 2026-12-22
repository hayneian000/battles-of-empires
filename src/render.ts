// render.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import { soldierGeometry } from './art/art';
import { G, clamp, type Unit } from './core';
import { ARTILLERY, WEAPONS } from './data';
import { soldierRadius } from './movement';
import { scene } from './scene';
import { WALL_H } from './sim';
import { groundH } from './terrain';
import { aliveMen, formationSlots, poseFor, slotWorld, unitVisible, unitWidth } from './units';
import * as THREE from 'three';

// ============================================================ objectives
export function updateBoxOverlay() {
  if (!G.showBoxes) { if (G.boxGroup) G.boxGroup.visible = false; return; }
  if (!G.boxGroup) { G.boxGroup = new THREE.Group(); scene.add(G.boxGroup); }
  G.boxGroup.visible = true;
  while (G.boxGroup.children.length) {
    const c = G.boxGroup.children[0] as THREE.Line;
    G.boxGroup.remove(c); c.geometry?.dispose();
  }
  const matA = new THREE.LineBasicMaterial({ color: 0xffd34d });
  const matB = new THREE.LineBasicMaterial({ color: 0xff5a4d });
  const matRing = new THREE.LineBasicMaterial({ color: 0x7df9ff, transparent: true, opacity: .55 });
  for (const u of G.units) {
    if (u.state==='destroyed' || u.state==='escaped' || !aliveMen(u)) continue;
    const slots = formationSlots(u);
    let maxX = 3, maxZ = 2.2;
    for (const sl of slots) { maxX = Math.max(maxX, Math.abs(sl.x)); maxZ = Math.max(maxZ, Math.abs(sl.z)); }
    const w = maxX + .6, d = maxZ + .6;
    const corners = [[-w,-d],[w,-d],[w,d],[-w,d],[-w,-d]].map(([lx,lz]) => {
      const pt = slotWorld(u, {x:lx,z:lz});
      return new THREE.Vector3(pt.x, groundH(pt.x,pt.z)+.35, pt.z);
    });
    G.boxGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(corners), u.side===G.playerSide?matA:matB));
    let shown = 0;
    for (const m of u.men) {
      if (!m.alive || shown >= 14) continue;
      shown++;
      const r = soldierRadius(u), pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 12; i++) {
        const a = i/12*Math.PI*2;
        pts.push(new THREE.Vector3(m.x+Math.cos(a)*r, groundH(m.x,m.z)+.3, m.z+Math.sin(a)*r));
      }
      G.boxGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), matRing));
    }
  }
}

// ============================================================ rendering men
export const dummy = new THREE.Object3D();

export const baseMat = new THREE.Matrix4(), partMat = new THREE.Matrix4(), tmpMat = new THREE.Matrix4();

export const ZERO_MAT = new THREE.Matrix4().makeScale(0,0,0);

export function setPart(mesh: THREE.InstancedMesh, idx: number, lx:number,ly:number,lz:number,
                 rx=0,ry=0,rz=0,sx=1,sy=1,sz=1) {
  dummy.position.set(lx,ly,lz); dummy.rotation.set(rx,ry,rz); dummy.scale.set(sx,sy,sz);
  dummy.updateMatrix();
  tmpMat.multiplyMatrices(baseMat, dummy.matrix);
  mesh.setMatrixAt(idx, tmpMat);
}

export function renderMen() {
  if (!G.parts.torso) return;
  for (const u of G.units) {
    const visible = unitVisible(u);
    const um = G.unitMeshes.get(u.id);
    if (um) {
      const pose = poseFor(u);
      const loco = pose === 'march' || pose === 'rout' || pose === 'charge' || pose === 'melee' || pose === 'thrust';
      const phaseBucket = loco ? Math.floor(G.battleTime * 7.5 / (Math.PI*2) * 4) % 4 : 0;
      const poseKey = pose + ':' + phaseBucket;
      if (poseKey !== um.pose) { um.pose = poseKey;
        um.im.geometry = soldierGeometry(um.kit, pose, phaseBucket / 4); }
      um.im.visible = visible;
      if (visible) {
        const moving2 = u.speedNow > .25;
        u.men.forEach((m, i) => {
          const fall = m.alive ? 0 : m.deadT;
          const bob = m.alive && moving2 ? Math.abs(Math.sin(G.battleTime*(u.state==='routing'?11:7.5)+m.phase))*.09 : 0;
          dummy.position.set(m.x, m.y + bob + (m.alive ? 0 : .12), m.z);
          dummy.rotation.set(-fall*Math.PI/2*.94 + (m.alive&&moving2?Math.sin(G.battleTime*7.5+m.phase)*.045:0),
            -u.facing, 0, 'YXZ');
          dummy.scale.setScalar(u.def.general ? 1.38 : 1.3);
          dummy.updateMatrix();
          um.im.setMatrixAt(i, dummy.matrix);
        });
        um.im.instanceMatrix.needsUpdate = true;
      }
    }
    const moving = u.speedNow > .25;
    const routing = u.state === 'routing';
    for (const m of (um ? [] : u.men)) {
      const i = m.renderIdx;
      if (!visible) {
        for (const k of G.usedPartKeys) G.parts[k].setMatrixAt(i, ZERO_MAT);
        continue;
      }
      const fall = m.alive ? 0 : m.deadT;
      const bob = m.alive && moving ? Math.abs(Math.sin(G.battleTime*(routing?11:7.5)+m.phase))*.09 : 0;
      const swing = m.alive && moving ? Math.sin(G.battleTime*(routing?11:7.5)+m.phase)*.62 : 0;
      dummy.position.set(m.x, m.y + bob, m.z);
      dummy.rotation.set(-fall*Math.PI/2*.94, -u.facing, 0, 'YXZ');
      dummy.scale.setScalar(1.16);
      dummy.updateMatrix();
      baseMat.copy(dummy.matrix);
      const riderY = u.def.mounted && m.alive ? 1.62 : 0;
      const dead = !m.alive;
      // torso / head / hat
      setPart(G.parts.torso, i, 0, .72+riderY, 0, u.engaged&&m.alive?Math.sin(G.battleTime*6+m.phase)*.14:0);
      setPart(G.parts.head, i, 0, 1.42+riderY, 0);
      setPart(G.parts['hat_'+u.def.hat] || G.parts.hat_none, i, 0, 1.52+riderY, 0);
      // legs
      if (u.def.mounted) {
        setPart(G.parts.legL, i, -.34, .78+riderY, -.05, -.7, 0, .35);
        setPart(G.parts.legR, i, .34, .78+riderY, -.05, -.7, 0, -.35);
      } else if (dead && fall > .6) {
        setPart(G.parts.legL, i, -.13, .72, 0, .15); setPart(G.parts.legR, i, .13, .72, 0, -.1);
      } else {
        setPart(G.parts.legL, i, -.13, .74, 0, swing);
        setPart(G.parts.legR, i, .13, .74, 0, -swing);
      }
      // arms + weapon
      const aiming = m.alive && u.def.missile && u.reload < 1.2 && !moving && u.state!=='routing';
      const meleeSwing = m.alive && u.engaged ? Math.sin(G.battleTime*7.5+m.phase)*.95 - .4 : 0;
      const reloadPose = m.alive && u.def.missile && u.reload > 1.2 && G.battleTime-u.volleyAt < 6 && !moving;
      setPart(G.parts.armL, i, -.33, 1.32+riderY, 0, aiming ? -1.35 : -swing*.7, 0, .14);
      setPart(G.parts.armR, i, .33, 1.32+riderY, 0,
        aiming ? -1.25 : u.engaged ? meleeSwing : reloadPose ? -.7 : swing*.7, 0, -.14);
      const wepKey = 'wep_' + u.def.weapon;
      let wrx = .12, wry = 0, wrz = 0, wx = .36, wy = 1.05+riderY, wz = -.1;
      if (aiming) { wrx = -Math.PI/2 + .06; wy = 1.38+riderY; wz = -.35; }
      else if (u.engaged && m.alive) { wrx = meleeSwing*1.2; }
      else if (u.def.weapon==='spear' || u.def.weapon==='lance') { wrx = u.def.mounted && moving ? -.95 : .1; }
      else if (u.def.weapon==='bow') { wrx = aiming ? 0 : .2; wry = Math.PI/2; }
      else if (u.def.weapon==='musket' || u.def.weapon==='rifle') { wrz = .5; wrx = -.25; }
      if (dead && fall > .5) { wx = .55; wy = .25; wrx = 1.4; }
      setPart(G.parts[wepKey] || G.parts.wep_sword, i, wx, wy, wz, wrx, wry, wrz);
      // shield
      const shKey = 'shield_' + u.def.shieldType;
      if (u.formation==='testudo' && m.alive) setPart(G.parts[shKey]||G.parts.shield_none, i, 0, 1.78, -.12, -Math.PI/2.25);
      else setPart(G.parts[shKey]||G.parts.shield_none, i, -.42, .12, -.22);
      // horse (riderless horses remain standing where the rider fell)
      if (u.def.mounted && (m.alive || dead)) {
        const gallop = m.alive && moving ? Math.sin(G.battleTime*9+m.phase)*.55 : 0;
        setPart(G.parts.horseBody, i, 0, 0, 0);
        setPart(G.parts.horseNeck, i, 0, 1.32, -.95, (dead ? -.25 : -.72) + (m.alive&&moving?Math.sin(G.battleTime*9+m.phase)*.07:0));
        setPart(G.parts.horseLegF, i, -.2, 1.02, -.68, gallop);
        setPart(G.parts.horseLegB, i, .2, 1.02, .68, -gallop);
        setPart(G.parts.saddle, i, 0, 0, 0);
      } else {
        G.parts.horseBody.setMatrixAt(i, ZERO_MAT); G.parts.horseNeck.setMatrixAt(i, ZERO_MAT);
        G.parts.horseLegF.setMatrixAt(i, ZERO_MAT); G.parts.horseLegB.setMatrixAt(i, ZERO_MAT);
        G.parts.saddle.setMatrixAt(i, ZERO_MAT);
        if (u.def.mounted && dead) { /* rider falls, horse gone (fled) - acceptable abstraction */ }
      }
    }
    // own-unit base ring (subtle) + selection ring (bright)
    if (u.baseRing) {
      const own = u.side === G.playerSide && !G.aiVsAi;
      u.baseRing.visible = own && G.flagMode === 'obvious' && aliveMen(u) > 0 && unitVisible(u);
      if (u.baseRing.visible) {
        const r = Math.max(4.5, unitWidth(u)*.44);
        u.baseRing.scale.set(r, r, 1);
        u.baseRing.position.set(u.x, groundH(u.x,u.z)+.28, u.z);
        (u.baseRing.material as THREE.MeshBasicMaterial).opacity =
          u.state==='routing' ? .25 + Math.abs(Math.sin(G.battleTime*6))*.4 : .38;
      }
    }
    if (u.ring) {
      const sel = G.selected.includes(u);
      u.ring.visible = sel && aliveMen(u) > 0;
      if (sel) {
        const r = Math.max(7, unitWidth(u)*.62) * (1 + Math.sin(G.battleTime*5)*.05);
        u.ring.scale.set(r, r, 1);
        u.ring.position.set(u.x, groundH(u.x,u.z)+.32, u.z);
        (u.ring.material as THREE.MeshBasicMaterial).color.set(u.state==='routing' ? 0xe4572e : 0xffd98a);
      }
    }
  }
  for (const k of G.usedPartKeys) G.parts[k].instanceMatrix.needsUpdate = true;
  // trees falling
  if (G.worldGroup) {
    const trunkIM = G.worldGroup.getObjectByName('treeTrunks') as THREE.InstancedMesh | null;
    const pineIM = G.worldGroup.getObjectByName('treePines') as THREE.InstancedMesh | null;
    const leafIM = G.worldGroup.getObjectByName('treeLeafs') as THREE.InstancedMesh | null;
    if (trunkIM && pineIM && leafIM) {
      let dirty = false;
      G.trees.forEach((t, i) => {
        if (t.fallT > 0 && t.fallT < 1) {
          t.fallT = Math.min(1, t.fallT + .016*1.4); dirty = true;
          dummy.position.set(t.x, groundH(t.x,t.z), t.z);
          dummy.rotation.set(Math.cos(t.fallDir)*t.fallT*1.45, t.rot, Math.sin(t.fallDir)*t.fallT*1.45);
          dummy.scale.setScalar(t.s); dummy.updateMatrix();
          trunkIM.setMatrixAt(i, dummy.matrix);
          if (i%3!==0) pineIM.setMatrixAt(i, dummy.matrix); else leafIM.setMatrixAt(i, dummy.matrix);
        }
      });
      if (dirty) { trunkIM.instanceMatrix.needsUpdate = true; pineIM.instanceMatrix.needsUpdate = true; leafIM.instanceMatrix.needsUpdate = true; }
    }
  }
  // particles
  if (G.particlePoints) {
    const pos = G.particlePoints.geometry.attributes.position as THREE.BufferAttribute;
    const col = G.particlePoints.geometry.attributes.color as THREE.BufferAttribute;
    const n = Math.min(G.particles.length, 9000);
    for (let i = 0; i < n; i++) {
      const p = G.particles[i];
      pos.setXYZ(i, p.x, p.y, p.z);
      const fade = clamp(p.life / p.maxLife, 0, 1);
      if (p.kind === 0) col.setXYZ(i, .82*fade+.2, .8*fade+.2, .76*fade+.2);       // smoke
      else if (p.kind === 1) col.setXYZ(i, .62, .52, .38);                          // dust
      else if (p.kind === 2) col.setXYZ(i, 1, .62, .2);                             // flash/fire
      else if (p.kind === 3) col.setXYZ(i, 1, .9, .6);                              // tracer
      else col.setXYZ(i, .25, .2, .15);                                             // arrow
    }
    G.particlePoints.geometry.setDrawRange(0, n);
    pos.needsUpdate = true; col.needsUpdate = true;
  }
  // range rings: selected unit, ammo-aware, effective inner ring, label
  if (G.rangeRing) {
    const ringRange = (u: Unit) => {
      if (u.def.artillery) {
        const art = ARTILLERY[u.def.artillery];
        return u.artilleryMode === 'canister' && art.canisterRange ? art.canisterRange : art.range;
      }
      if (u.def.missile) {
        const w = WEAPONS[u.def.missile];
        return w.range * clamp(1 + (groundH(u.x,u.z)+(u.onWall?WALL_H:0))*.008, .9, 1.2);
      }
      return 0;
    };
    const drawRing = (line: THREE.Line, u: Unit, r: number, n: number) => {
      const pos = line.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i <= n; i++) {
        const a = i/n*Math.PI*2;
        const x = u.x + Math.cos(a)*r, z = u.z + Math.sin(a)*r;
        pos.setXYZ(i, x, groundH(x,z)+.7, z);
      }
      pos.needsUpdate = true;
    };
    const u = G.selected[0];
    const range = u ? ringRange(u) : 0;
    const show = G.showRangeRings && !!u && range > 0 && aliveMen(u) > 0;
    G.rangeRing.visible = show;
    if (G.rangeRingInner) G.rangeRingInner.visible = show;
    if (show && u) {
      drawRing(G.rangeRing, u, range, 96);
      if (G.rangeRingInner) drawRing(G.rangeRingInner, u, range * .82, 96);
      const label = u.def.artillery
        ? `${u.artilleryMode === 'canister' ? 'Canister' : 'Round shot'} ${Math.round(range)}m`
        : `${WEAPONS[u.def.missile!].name} ${Math.round(range)}m`;
      if (label !== G.rangeLabelText) {
        G.rangeLabelText = label;
        if (G.rangeLabel) { G.rangeLabel.parent?.remove(G.rangeLabel); }
        const cv = document.createElement('canvas'); cv.width = 512; cv.height = 96;
        const g2 = cv.getContext('2d')!;
        g2.fillStyle = 'rgba(16,12,7,.85)'; g2.fillRect(0,0,512,96);
        g2.strokeStyle = '#c9a24b'; g2.lineWidth = 4; g2.strokeRect(2,2,508,92);
        g2.fillStyle = '#ffe9c9'; g2.font = 'bold 44px Georgia, serif';
        g2.textAlign = 'center'; g2.textBaseline = 'middle';
        g2.fillText(label, 256, 50);
        const tex = new THREE.CanvasTexture(cv);
        G.rangeLabel = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
        G.rangeLabel.scale.set(34, 6.4, 1); G.rangeLabel.renderOrder = 20;
        G.rangeRing.parent?.add(G.rangeLabel);
      }
      if (G.rangeLabel) {
        const lx = u.x + Math.sin(u.facing)*range, lz = u.z - Math.cos(u.facing)*range;
        G.rangeLabel.position.set(lx, groundH(lx,lz)+4, lz);
        G.rangeLabel.visible = true;
      }
    } else if (G.rangeLabel) G.rangeLabel.visible = false;
    G.extraRings.forEach((el, i) => {
      const uu = G.selected[i+1];
      const rr = uu ? ringRange(uu) : 0;
      el.visible = G.showRangeRings && !!uu && rr > 0 && aliveMen(uu) > 0;
      if (el.visible && uu) drawRing(el, uu, rr, 64);
    });
  }
  if (G.objectiveMarker) {
    const s = 1 + Math.sin(G.battleTime*2.4)*.035;
    G.objectiveMarker.scale.set(s, s, 1);
  }
}
