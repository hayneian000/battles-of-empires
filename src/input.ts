// input.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import { $, G, angDiff, clamp, type Unit } from './core';
import { classifyRelease, panDelta, pinchRatio, rightDragMode, tiltDelta, twistDelta, type PointerTrack, wheelZoomFactor, worldPerPixel } from './gestures';
import { addMarker, clearSelection, handleOrderButton, selectUnits, toast } from './hud';
import { togglePause } from './menu';
import { lastPathFor, orderAttack, orderMove, previewMoveOrder } from './orders';
import type { PathResult } from './pathfind';
import { type Side } from './data/types';
import { applyCamera, camera, renderer, scene } from './scene';
import { leaveWallTo, orderToWall } from './siege';
import { WALL_H } from './sim';
import { groundH, inRiver } from './terrain';
import { aliveMen, computeFormationSlots, isPlayer, unitVisible, unitWidth } from './units';
import { segmentAt } from './walls';
import * as THREE from 'three';

window.addEventListener('keydown', (ev) => {
  const k = ev.key.toLowerCase();
  const tag = (ev.target as HTMLElement)?.tagName;
  if (tag === 'SELECT' || tag === 'INPUT' || tag === 'TEXTAREA') return;
  if (k === ' ' && tag === 'BUTTON') ev.preventDefault(); // no double-trigger
  G.keys.add(k);
  if (G.phase !== 'battle') return;
  if (k === ' ') { ev.preventDefault(); togglePause(); }
  else if (k === 'r') handleOrderButton('run');
  else if (k === 'h') handleOrderButton('fire');
  else if (k === 'v') handleOrderButton('melee');
  else if (k === 'c') handleOrderButton('ammo');
  else if (k === 'm') handleOrderButton('meleemode');
  else if (k === 'g') {
    const u = G.selected[0];
    if (u) handleOrderButton('form:' + (u.formation==='square' ? 'line' :
      u.def.formations.includes('square') ? 'square' :
      u.def.formations.includes('shieldwall') ? 'shieldwall' : 'line'));
  }
  else if (/^[1-9]$/.test(k)) {
    if (ev.ctrlKey || ev.metaKey) { G.groups[k] = [...G.selected]; toast(`Group ${k} set (${G.selected.length} units).`); ev.preventDefault(); }
    else if (G.groups[k]?.length) selectUnits(G.groups[k]);
  }
  else if (k === 'escape') {
    if (G.previewState) { G.previewCancelled = true; clearFormationPreview(); toast('Formation drag cancelled.'); }
    else if (!$('help').classList.contains('hidden')) $('help').classList.add('hidden');
    else if (G.selected.length && !G.paused) selectUnits([]);
    else togglePause(); // Esc menu: pause sheet with Exit to Main Menu
  }
});

window.addEventListener('keyup', (ev) => G.keys.delete(ev.key.toLowerCase()));

window.addEventListener('blur', () => G.keys.clear());

export function groundPoint(clientX: number, clientY: number): { x:number; z:number } | null {
  const rect = renderer.domElement.getBoundingClientRect();
  const nx = ((clientX-rect.left)/rect.width)*2-1;
  const ny = -((clientY-rect.top)/rect.height)*2+1;
  const vec = new THREE.Vector3(nx, ny, .5).unproject(camera);
  const dir = vec.sub(camera.position).normalize();
  // march ray to terrain
  let t = 0, prevY = camera.position.y;
  for (let i = 0; i < 220; i++) {
    t += 3.2;
    const x = camera.position.x + dir.x*t, y = camera.position.y + dir.y*t, z = camera.position.z + dir.z*t;
    if (y <= groundH(x,z)) {
      // refine
      let lo = t-3.2, hi = t;
      for (let j = 0; j < 12; j++) {
        const mid = (lo+hi)/2;
        const mx = camera.position.x+dir.x*mid, my = camera.position.y+dir.y*mid, mz = camera.position.z+dir.z*mid;
        if (my <= groundH(mx,mz)) hi = mid; else lo = mid;
      }
      return { x: camera.position.x+dir.x*hi, z: camera.position.z+dir.z*hi };
    }
    prevY = y; void prevY;
    if (t > 900) break;
  }
  return null;
}

export function unitAtGround(x: number, z: number, side: Side | null): Unit | null {
  let best: Unit | null = null, bd = 15;
  for (const u of G.units) {
    if (u.state==='destroyed' || u.state==='escaped') continue;
    if (side && u.side !== side) continue;
    if (!unitVisible(u)) continue;
    const d = Math.hypot(u.x-x, u.z-z) - unitWidth(u)*.28;
    if (d < bd) { bd = d; best = u; }
  }
  return best;
}

export function clearFormationPreview() {
  G.previewState = null;
  if (G.previewGroup) {
    G.previewGroup.traverse(o => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose?.();
      const mat = mesh.material as THREE.Material | undefined;
      mat?.dispose?.();
    });
    scene.remove(G.previewGroup); G.previewGroup = null;
  }
  $('formationDragLabel').classList.add('hidden');
}

export function previewBlocked(x: number, z: number): boolean {
  if (Math.abs(x) > 228 || Math.abs(z) > 168) return true;
  for (const f of G.features) {
    if (f.destroyed) continue;
    if (['wall','gate','tower','building','tent','supply'].includes(f.def.kind) &&
        Math.abs(x-f.def.x) < f.def.w/2 && Math.abs(z-f.def.z) < f.def.d/2) return true;
  }
  return inRiver(x, z);
}

// Terrain Lane E order preview: least-cost route for the lead unit,
// cost-tinted line + tooltip (spec s3.6). Recomputed only when the drag
// centre/width/mode moves materially - A* per pointermove would hitch.
let previewRouteCache: {
  cx: number; cz: number; sx: number; sz: number;
  width: number; direct: boolean;
  unitId: number; result: PathResult;
} | null = null;

export function updateFormationPreview(cx: number, cz: number, facing: number, width: number, direct = false) {
  const list = G.selected.filter(u => isPlayer(u));
  if (!list.length || !G.worldGroup) return;
  clearFormationPreview();
  G.previewGroup = new THREE.Group();
  const sin = Math.sin(facing), cos = Math.cos(facing);
  // slotWorld convention: local +x right, local +z rear (behind facing)
  const toWorld = (lx: number, lz: number, ox: number, oz: number) =>
    ({ x: cx+ox + lx*cos - lz*sin, z: cz+oz + lx*sin + lz*cos });
  let valid = true, ranks = 0;
  const allSlots: {x:number;z:number}[] = [];
  const baseCx = list.reduce((a,u)=>a+u.x,0)/list.length;
  const baseCz = list.reduce((a,u)=>a+u.z,0)/list.length;
  for (const u of list) {
    const ox = list.length > 1 ? u.x-baseCx : 0, oz = list.length > 1 ? u.z-baseCz : 0;
    const savedWidth = u.width; u.width = width;
    const slots = computeFormationSlots(u);
    u.width = savedWidth;
    let maxZ = 0, maxX = 0;
    for (const sl of slots) {
      const w = toWorld(sl.x, sl.z, ox, oz);
      allSlots.push(w); maxZ = Math.max(maxZ, sl.z); maxX = Math.max(maxX, Math.abs(sl.x));
    }
    ranks = Math.max(ranks, Math.round(maxZ/1.15)+1);
    const c = toWorld(0, maxZ/2, ox, oz);
    const fp = new THREE.Mesh(new THREE.PlaneGeometry(maxX*2+2, maxZ+3),
      new THREE.MeshBasicMaterial({ color: 0x7dd87d, transparent: true, opacity: .18,
        side: THREE.DoubleSide, depthWrite: false }));
    fp.rotation.x = -Math.PI/2; fp.rotation.z = facing;
    fp.position.set(c.x, groundH(c.x,c.z)+.3, c.z);
    fp.name = 'footprint';
    G.previewGroup.add(fp);
    for (let i = 0; i < slots.length; i += 4) {
      const w = toWorld(slots[i].x, slots[i].z, ox, oz);
      if (previewBlocked(w.x, w.z)) valid = false;
    }
  }
  if (previewBlocked(cx, cz)) valid = false;
  const dots = new THREE.InstancedMesh(new THREE.CircleGeometry(.42, 8),
    new THREE.MeshBasicMaterial({ color: valid ? 0xbff0bf : 0xff9d7a,
      transparent: true, opacity: .85, side: THREE.DoubleSide, depthWrite: false }),
    allSlots.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion()
    .setFromEuler(new THREE.Euler(-Math.PI/2, 0, 0));
  allSlots.forEach((w, i) => {
    m4.compose(new THREE.Vector3(w.x, groundH(w.x,w.z)+.45, w.z), q, new THREE.Vector3(1,1,1));
    dots.setMatrixAt(i, m4);
  });
  G.previewGroup.add(dots);
  G.previewGroup.traverse(o => { if (o.name === 'footprint')
    (o as THREE.Mesh).material = new THREE.MeshBasicMaterial({
      color: valid ? 0x7dd87d : 0xe4572e, transparent: true, opacity: .18,
      side: THREE.DoubleSide, depthWrite: false }); });
  const arrow = new THREE.Mesh(new THREE.ConeGeometry(1.6, 5, 4),
    new THREE.MeshBasicMaterial({ color: valid ? 0xffd98a : 0xe4572e, depthWrite: false }));
  arrow.rotation.x = Math.PI/2;
  const holder = new THREE.Group();
  arrow.position.set(0, .6, -6);
  holder.add(arrow);
  holder.position.set(cx, groundH(cx,cz)+.4, cz);
  holder.rotation.y = -facing;
  G.previewGroup.add(holder);
  // Route preview (lead unit to drag centre; offsets for the rest).
  const lead = list[0];
  // Provisional route (search still resolving in bounded slices):
  // re-query each pointermove so the routed line replaces the
  // straight leg as soon as it lands (perf lane queue).
  if (!previewRouteCache || previewRouteCache.result.provisional
      || previewRouteCache.unitId !== lead.id
      || previewRouteCache.direct !== direct
      || Math.hypot(previewRouteCache.cx - cx, previewRouteCache.cz - cz) > 5
      || Math.hypot(previewRouteCache.sx - lead.x, previewRouteCache.sz - lead.z) > 5
      || Math.abs(previewRouteCache.width - width) > 4) {
    previewRouteCache = {
      cx, cz, sx: lead.x, sz: lead.z, width, direct, unitId: lead.id,
      result: previewMoveOrder(lead, cx, cz, width, { direct }),
    };
  }
  const route = previewRouteCache.result;
  if (route.segments.length) {
    const pos: number[] = [], col: number[] = [];
    const c = new THREE.Color();
    for (const seg of route.segments) {
      c.setHex(seg.color);
      pos.push(seg.from.x, groundH(seg.from.x, seg.from.z) + .55, seg.from.z,
               seg.to.x, groundH(seg.to.x, seg.to.z) + .55, seg.to.z);
      col.push(c.r, c.g, c.b, c.r, c.g, c.b);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const line = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({
      vertexColors: true, transparent: true, opacity: .95, depthTest: false,
    }));
    line.renderOrder = 6;
    line.name = 'pathPreview';
    G.previewGroup.add(line);
  }
  if (route.status === 'unreachable') valid = false;
  scene.add(G.previewGroup);
  G.previewState = { cx, cz, facing, width, ranks, valid };
  const label = $('formationDragLabel');
  label.textContent = `${list.length > 1 ? list.length+' units · ' : ''}${Math.round(width)}m wide · ${ranks} ranks · facing ${Math.round(((facing*180/Math.PI)%360+360)%360)}°${valid ? '' : ' · BLOCKED'} · ${direct ? 'Shift direct: ' : ''}${route.tooltip}`;
  label.classList.toggle('invalid', !valid);
  label.classList.remove('hidden');
}

export function dragFormation(start: {x:number;z:number}, gp: {x:number;z:number}) {
  const cx = (start.x+gp.x)/2, cz = (start.z+gp.z)/2;
  const width = clamp(Math.hypot(gp.x-start.x, gp.z-start.z), 10, 64);
  let facing = Math.atan2(gp.x-start.x, -(gp.z-start.z)) + Math.PI/2;
  const u = G.selected[0];
  if (u && Math.abs(angDiff(facing, u.facing)) > Math.PI/2) facing += Math.PI;
  return { cx, cz, facing, width };
}

export function issueOrderAt(x: number, z: number, facing: number | null = null, width = 0, opts: { direct?: boolean } = {}) {
  $('hint').classList.add('hidden'); // first order: hint has done its job
  const list = G.selected.filter(u => isPlayer(u));
  if (!list.length) { toast('Select one of your units first (left-click or tap a unit card).', 'bad'); return; }
  const seg = facing === null ? segmentAt(G.wallSegments, x, z, 8) : null;
  if (seg && list.some(u => !u.def.mounted && !u.def.artillery)) {
    let any = false;
    for (const u of list) if (orderToWall(u, seg)) any = true;
    if (any) { G.orderLog.push({kind:'wall', unit:list[0].name, t:G.battleTime}); G.audio.drum(); }
    return;
  }
  const enemy = unitAtGround(x, z, G.playerSide==='a' ? 'b' : 'a');
  if (enemy && facing === null) {
    let any = false;
    for (const u of list) if (orderAttack(u, enemy, u.meleeMode || !u.def.missile && !u.def.artillery)) any = true;
    if (any) { G.orderLog.push({kind:'attack', unit:list[0].name, t:G.battleTime}); addMarker(enemy.x, enemy.z, 0xe4572e); G.audio.drum();
      toast(`Attacking ${enemy.name}.`); }
    return;
  }
  // formation move: keep relative offsets for multiple units
  const cx = list.reduce((s,u)=>s+u.x,0)/list.length;
  const cz = list.reduce((s,u)=>s+u.z,0)/list.length;
  let any = false;
  for (const u of list) {
    const ox = list.length > 1 ? u.x-cx : 0, oz = list.length > 1 ? u.z-cz : 0;
    if (u.onWall && facing === null) { leaveWallTo(u, x+ox, z+oz); any = true; }
    else if (orderMove(u, x+ox, z+oz, facing, width, false, opts)) any = true;
  }
  if (any) {
    G.orderLog.push({kind: facing!==null?'facing':'move', unit:list[0].name, t:G.battleTime});
    // Unreachable: marker goes on the nearest reachable ground the unit
    // is actually marching to, not the impossible requested point.
    const lp = lastPathFor(list[0]);
    if (lp?.result.status === 'unreachable')
      addMarker(lp.result.destination.x, lp.result.destination.z, 0xe8b34b);
    else addMarker(x, z);
    G.audio.drum();
  }
}

export interface PointerState extends PointerTrack {
  id: number; button: number; type: string; alt: boolean; shift: boolean;
  forming?: boolean; startGround?: {x:number;z:number} | null;
  tilting?: boolean; // press decided this drag tilts/rotates the camera
  tilted?: boolean;  // crossed the tilt threshold: release must not order
}

export function showInfo(text: string) {
  const el = $('infoBar'); el.textContent = text; el.classList.remove('hidden');
  window.clearTimeout(G.infoTimer);
  G.infoTimer = window.setTimeout(() => el.classList.add('hidden'), 3200);
}

// Screen-space unit picking: generous thumb radius around unit centre/banner.
export function unitAtScreen(clientX: number, clientY: number, side: Side, radiusPx: number): { u: Unit, d: number } | null {
  let best: Unit | null = null, bd = radiusPx;
  for (const u of G.units) {
    if (u.side !== side || u.state === 'destroyed' || u.state === 'escaped' || !unitVisible(u)) continue;
    const v = new THREE.Vector3(u.x, groundH(u.x,u.z) + (u.onWall ? WALL_H : 0) + 2.2, u.z).project(camera);
    if (v.z > 1) continue;
    const sx = (v.x*.5+.5)*window.innerWidth, sy = (-v.y*.5+.5)*window.innerHeight;
    const d = Math.hypot(sx-clientX, sy-clientY) - Math.min(20, unitWidth(u)*.3);
    if (d < bd) { bd = d; best = u; }
  }
  return best ? { u: best, d: bd } : null;
}

export function handleTap(clientX: number, clientY: number) {
  // No double-tap: it fought tap-again-to-deselect and tap-tap orders.
  // Focus is the ◎ button; zoom is pinch or + / -.
  const foeSide: Side = G.playerSide === 'a' ? 'b' : 'a';
  const mine = unitAtScreen(clientX, clientY, G.playerSide, G.selected.length ? 54 : 70);
  const foe = G.selected.length ? unitAtScreen(clientX, clientY, foeSide, 58) : null;
  if (foe && (!mine || foe.d < mine.d - 10)) {
    issueOrderAt(foe.u.x, foe.u.z);
    showInfo(`Attacking ${foe.u.name}: ${aliveMen(foe.u)} men, morale ${Math.round(foe.u.morale)}.`);
    return;
  }
  if (mine) {
    if (G.selected.length === 1 && G.selected[0] === mine.u) {
      clearSelection(`${mine.u.name} deselected.`);
      return;
    }
    selectUnits([mine.u]);
    showInfo(`${mine.u.name} selected: ${aliveMen(mine.u)}/${mine.u.initial} men, morale ${Math.round(mine.u.morale)}. Tap ground to move, tap an enemy to attack.`);
    return;
  }
  const gp = groundPoint(clientX, clientY);
  if (gp) {
    if (G.selected.length) issueOrderAt(gp.x, gp.z);
    else showInfo('Tap one of your units (big outlined flag) or a card below to select it first.');
  }
}

export function boxSelect(x1:number,y1:number,x2:number,y2:number) {
  const picked = G.units.filter(u => {
    if (u.side !== G.playerSide || u.state==='destroyed' || u.state==='escaped') return false;
    const v = new THREE.Vector3(u.x, groundH(u.x,u.z)+2, u.z).project(camera);
    const sx = (v.x*.5+.5)*window.innerWidth, sy = (-v.y*.5+.5)*window.innerHeight;
    return sx>=x1 && sx<=x2 && sy>=y1 && sy<=y2;
  });
  if (picked.length) { selectUnits(picked); showInfo(`${picked.length} units selected. Tap ground to move them together.`); }
  else showInfo('No units in that box. Drag around your troops.');
  return picked.length;
}

export function panCamera(dx: number, dy: number) {
  // 1:1 finger tracking: ground follows the finger at the camera target
  const scale = worldPerPixel(G.cam.dist, window.innerHeight, camera.fov);
  const sin = Math.sin(G.cam.yaw), cos = Math.cos(G.cam.yaw);
  G.cam.x = clamp(G.cam.x - (dx*cos - dy*sin)*scale, -235, 235);
  G.cam.z = clamp(G.cam.z - (dx*sin + dy*cos)*scale, -175, 175);
}

export function wireInput() {
  const el = renderer.domElement;
  el.addEventListener('contextmenu', e => e.preventDefault());
  document.addEventListener('gesturestart', e => e.preventDefault());
  el.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    // zoom toward the cursor: keep the ground under it fixed
    const before = groundPoint(ev.clientX, ev.clientY);
    G.cam.dist = clamp(G.cam.dist * wheelZoomFactor(ev.deltaY, ev.deltaMode, ev.ctrlKey), 20, 340);
    applyCamera();
    const after = groundPoint(ev.clientX, ev.clientY);
    if (before && after) {
      G.cam.x = clamp(G.cam.x + (before.x-after.x), -235, 235);
      G.cam.z = clamp(G.cam.z + (before.z-after.z), -175, 175);
    }
  }, { passive: false });
  el.addEventListener('pointerdown', (ev) => {
    G.audio.unlock();
    try { el.setPointerCapture(ev.pointerId); } catch { /* synthetic events */ }
    const p: PointerState = { id: ev.pointerId, x: ev.clientX, y: ev.clientY,
      button: ev.button, type: ev.pointerType, alt: ev.altKey, shift: ev.shiftKey,
      startX: ev.clientX, startY: ev.clientY, startT: performance.now(),
      maxDist: 0, tainted: G.pointers.size > 0, panning: false,
      // Camera tilt/rotate drag: middle button always, right button when
      // nothing is selected or Alt is held (rightDragMode). Decided here,
      // at press, so selection/Alt changes mid-drag cannot flip the mode.
      tilting: ev.pointerType === 'mouse' && (ev.button === 1 ||
        (ev.button === 2 && rightDragMode(G.selected.length > 0, ev.altKey) === 'tilt')) };
    G.pointers.set(ev.pointerId, p);
    if (G.pointers.size === 2) {
      // both fingers are tainted: neither can ever become a tap, including
      // the one that lifts last (the old pinchActive reset let it tap)
      for (const q of G.pointers.values()) q.tainted = true;
      const [p1,p2] = [...G.pointers.values()];
      G.pinchDist = Math.hypot(p1.x-p2.x, p1.y-p2.y);
      G.pinchAngle = Math.atan2(p2.y-p1.y, p2.x-p1.x);
      G.pinchMid = { x: (p1.x+p2.x)/2, y: (p1.y+p2.y)/2 };
      G.twistAcc = 0; G.dragStart = null; clearFormationPreview();
      $('dragBox').classList.add('hidden');
    }
    if (G.phase !== 'battle') return;
    if ((ev.pointerType === 'mouse' && ev.button === 0 && !ev.altKey) ||
        (ev.pointerType === 'touch' && G.boxMode && G.pointers.size === 1)) {
      G.dragStart = { x: ev.clientX, y: ev.clientY };
    }
    if (ev.pointerType === 'mouse' && ev.button === 2) {
      // Formation drag needs a ground anchor; a tilt drag does not (it must
      // work even when the press ray hits sky at a low pitch).
      if (!p.tilting) {
        const gp = groundPoint(ev.clientX, ev.clientY);
        if (gp) G.rightDragStart = { x: gp.x, z: gp.z, cx: ev.clientX, cy: ev.clientY };
      }
      G.previewCancelled = false;
    }
    if (ev.pointerType === 'touch' && G.pointers.size === 1 && G.selected.length && !G.boxMode)
      p.startGround = groundPoint(ev.clientX, ev.clientY);
  });
  el.addEventListener('pointermove', (ev) => {
    const p = G.pointers.get(ev.pointerId);
    if (!p) return;
    p.maxDist = Math.max(p.maxDist, Math.hypot(ev.clientX-p.startX, ev.clientY-p.startY));
    if (G.pointers.size === 2 && p.type === 'touch') {
      p.x = ev.clientX; p.y = ev.clientY;
      const [p1,p2] = [...G.pointers.values()];
      const d = Math.hypot(p1.x-p2.x, p1.y-p2.y);
      const mid = { x: (p1.x+p2.x)/2, y: (p1.y+p2.y)/2 };
      const ang = Math.atan2(p2.y-p1.y, p2.x-p1.x);
      // Anchor the ground under the fingers' midpoint. This one correction
      // covers zoom, twist and midpoint pan together; the old code also
      // added a separate midpoint pan, double-moving the camera.
      const before = groundPoint(mid.x, mid.y);
      G.cam.dist = clamp(G.cam.dist * pinchRatio(G.pinchDist, d), 20, 340);
      const tw = twistDelta(G.twistAcc, angDiff(ang, G.pinchAngle));
      G.twistAcc = tw.accumulated;
      G.cam.yaw -= tw.apply;
      applyCamera();
      const after = groundPoint(mid.x, mid.y);
      if (before && after) {
        G.cam.x = clamp(G.cam.x + (before.x-after.x), -235, 235);
        G.cam.z = clamp(G.cam.z + (before.z-after.z), -175, 175);
      }
      G.pinchDist = d; G.pinchAngle = ang; G.pinchMid = mid;
      return;
    }
    if (G.phase !== 'battle') { p.x = ev.clientX; p.y = ev.clientY; return; }
    const isBoxDrag = G.dragStart && ((p.type === 'mouse' && p.button === 0) ||
      (p.type === 'touch' && G.boxMode));
    if (isBoxDrag) {
      if (p.maxDist > 9) {
        const box = $('dragBox');
        box.classList.remove('hidden');
        box.style.left = Math.min(G.dragStart!.x, ev.clientX)+'px';
        box.style.top = Math.min(G.dragStart!.y, ev.clientY)+'px';
        box.style.width = Math.abs(ev.clientX-G.dragStart!.x)+'px';
        box.style.height = Math.abs(ev.clientY-G.dragStart!.y)+'px';
      }
      p.x = ev.clientX; p.y = ev.clientY;
      return;
    }
    if (p.type === 'mouse' && p.tilting) {
      // Right-drag with no selection / Alt held, or middle-drag: vertical
      // drag tilts (pitch), horizontal rotates (yaw). applyCamera clamps
      // pitch to its bounds immediately, so reversing at a limit responds
      // at once instead of unwinding overshoot. Below the threshold this
      // is still a plain right-click and orders on release as before.
      const d = tiltDelta(p, ev.clientX, ev.clientY);
      if (d) {
        p.tilted = true;
        G.cam.pitch += d.dPitch;
        G.cam.yaw += d.dYaw;
        applyCamera();
        el.style.cursor = 'grabbing';
      }
      p.x = ev.clientX; p.y = ev.clientY;
      return;
    }
    if (p.type === 'mouse' && p.button === 2 && G.rightDragStart && G.selected.length) {
      const gp = groundPoint(ev.clientX, ev.clientY);
      if (gp && Math.hypot(ev.clientX-G.rightDragStart.cx, ev.clientY-G.rightDragStart.cy) > 14
          && !G.previewCancelled) {
        const d = dragFormation(G.rightDragStart, gp);
        updateFormationPreview(d.cx, d.cz, d.facing, d.width, ev.shiftKey);
      }
      p.x = ev.clientX; p.y = ev.clientY;
      return;
    }
    // mobile: long-press (450ms, finger still) then drag = formation drag.
    // A quick drag still pans, so pan and formation never fight.
    if (p.type === 'touch' && G.selected.length && !G.boxMode && G.pointers.size === 1) {
      if (!p.forming && p.startGround && performance.now()-p.startT > 450 && p.maxDist < 16
          && !unitAtScreen(p.startX, p.startY, G.playerSide, 54)) {
        p.forming = true; p.tainted = true;
        showInfo('Formation drag: pull to set width and facing, release to move there.');
      }
      if (p.forming && p.startGround) {
        const gp = groundPoint(ev.clientX, ev.clientY);
        if (gp) { const d = dragFormation(p.startGround, gp);
          updateFormationPreview(d.cx, d.cz, d.facing, d.width); }
        p.x = ev.clientX; p.y = ev.clientY;
        return;
      }
    }
    // one-finger drag pan (touch), alt-left drag (mouse). Middle-drag used
    // to pan; it now tilts/rotates like right-drag (handled above).
    if ((p.type==='mouse' && p.button===0 && p.alt) || p.type==='touch') {
      const delta = panDelta(p, ev.clientX, ev.clientY);
      if (delta) panCamera(delta.dx, delta.dy);
    }
    p.x = ev.clientX; p.y = ev.clientY;
  });
  const endPointer = (ev: PointerEvent, cancelled: boolean) => {
    const p = G.pointers.get(ev.pointerId);
    G.pointers.delete(ev.pointerId);
    if (p?.tilted) el.style.cursor = '';
    $('dragBox').classList.add('hidden');
    // A finger left behind by a pinch re-baselines where it is: it can keep
    // panning smoothly, but lifting it can never fire a tap/order.
    if (G.pointers.size === 1) {
      const q = [...G.pointers.values()][0];
      q.startX = q.x; q.startY = q.y; q.startT = performance.now();
      q.maxDist = 0; q.panning = true; q.tainted = true;
    }
    if (!p || cancelled || G.phase !== 'battle') { G.dragStart = null; G.rightDragStart = null; clearFormationPreview(); return; }
    if (p.type === 'touch') {
      if (p.forming && p.startGround) {
        const gp = groundPoint(ev.clientX, ev.clientY);
        const wasValid = G.previewState?.valid;
        clearFormationPreview();
        if (!cancelled && gp && Math.hypot(ev.clientX-p.startX, ev.clientY-p.startY) > 26) {
          const d = dragFormation(p.startGround, gp);
          issueOrderAt(d.cx, d.cz, d.facing, d.width);
          toast(`Forming ${Math.round(d.width)}m wide${wasValid === false ? ' (partly blocked ground)' : ''}.`);
        }
        G.dragStart = null; return;
      }
      if (G.dragStart && G.boxMode) {
        if (p.maxDist > 9) boxSelect(Math.min(G.dragStart.x,ev.clientX), Math.min(G.dragStart.y,ev.clientY),
          Math.max(G.dragStart.x,ev.clientX), Math.max(G.dragStart.y,ev.clientY));
        G.dragStart = null; return;
      }
      if (classifyRelease(p, performance.now()) === 'tap') handleTap(ev.clientX, ev.clientY);
      G.dragStart = null; return;
    }
    const gp = groundPoint(ev.clientX, ev.clientY);
    if (p.button === 0 && !p.alt) {
      if (p.maxDist > 9 && G.dragStart) {
        boxSelect(Math.min(G.dragStart.x,ev.clientX), Math.min(G.dragStart.y,ev.clientY),
          Math.max(G.dragStart.x,ev.clientX), Math.max(G.dragStart.y,ev.clientY));
      } else if (gp) {
        const mine = unitAtScreen(ev.clientX, ev.clientY, G.playerSide, 44);
        if (mine) {
          if (ev.shiftKey) selectUnits([...G.selected.filter(u => u !== mine.u), mine.u]);
          else if (G.selected.length === 1 && G.selected[0] === mine.u) clearSelection(`${mine.u.name} deselected.`);
          else selectUnits([mine.u]);
        } else if (!ev.shiftKey) selectUnits([]);
      }
      G.dragStart = null;
    }
    if (p.button === 2 && p.tilted) {
      // A tilt/rotate drag never issues an order on release, wherever it
      // ends. (A right press that stayed under the tilt threshold has
      // tilted=false and orders below exactly as before.)
      G.rightDragStart = null;
    } else if (p.button === 2 && gp) {
      if (G.rightDragStart && !G.previewCancelled &&
          Math.hypot(ev.clientX-G.rightDragStart.cx, ev.clientY-G.rightDragStart.cy) > 26) {
        const d = dragFormation(G.rightDragStart, gp);
        clearFormationPreview();
        issueOrderAt(d.cx, d.cz, d.facing, d.width,
          { direct: ev.shiftKey || p.shift });
        toast(`Forming line ${Math.round(d.width)}m wide, facing ${Math.round(((d.facing*180/Math.PI)%360+360)%360)}°.`);
      } else if (G.previewCancelled) {
        clearFormationPreview();
        toast('Formation drag cancelled.');
      } else {
        // Shift+right-click: direct order, straight line regardless of
        // terrain cost (spec s3.6 direct modifier; default least-cost).
        issueOrderAt(gp.x, gp.z, null, 0, { direct: ev.shiftKey || p.shift });
      }
      G.rightDragStart = null;
    }
  };
  el.addEventListener('pointerup', ev => endPointer(ev, false));
  el.addEventListener('pointercancel', ev => endPointer(ev, true));
  window.addEventListener('blur', () => {
    G.pointers.clear(); G.dragStart = null; G.rightDragStart = null;
    el.style.cursor = '';
    $('dragBox').classList.add('hidden');
  });
}
