// input.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import { $, G, angDiff, clamp, type Unit } from './core';
import { countMen, countNoun, countUnits } from './grammar';
import { classifyRelease, panDelta, pinchRatio, rightDragMode, tiltDelta, twistDelta, type PointerTrack, wheelZoomFactor, worldPerPixel } from './gestures';
import { addMarker, attackOrderIsMelee, clearSelection, handleOrderButton, selectUnits, toast } from './hud';
import { togglePause } from './menu';
import { attackAckText, blockedReasonAt, lastPathFor, moveAckText, orderAttack, orderBatter, orderMove, previewMoveOrder } from './orders';
import { ARTILLERY, WEAPONS } from './data/weapons/index';
import type { PathResult } from './pathfind';
import { type Side } from './data/types';
import { applyCamera, camera, renderer, scene } from './scene';
import { leaveWorksTo, orderToEarthwork, orderToWall } from './siege';
import { earthSegmentAt } from './earthworks';
import { WALL_H } from './sim';
import { groundH, inRiver } from './terrain';
import { aliveMen, computeFormationSlots, isPlayer, unitVisible, unitWidth } from './units';
import { segmentAt } from './walls';
import {
  canPlaceUnit, cycleSelectedFormation, deploymentActive,
  finishDeployment, placeUnit, refreshDeployPanel, rotateSelected,
} from './deployment';
import * as THREE from 'three';

// === PURE SELECT-ARMY CORE BEGIN ===
// Pure so tests/playtest-bugs.test.mjs can extract and exercise it
// exactly as run (input.ts cannot be imported by node).
/** Ctrl/Cmd+A = select the whole army. Text fields keep their
 *  native select-all; everywhere else the browser's text selection
 *  is suppressed by the caller via preventDefault. */
export function isSelectArmyKey(key: string, ctrl: boolean, meta: boolean,
                                tag: string): boolean {
  if (tag === 'SELECT' || tag === 'INPUT' || tag === 'TEXTAREA') return false;
  return (ctrl || meta) && key.toLowerCase() === 'a';
}
export interface ArmyUnitShape {
  side: string; state: string;
}
/** Every unit of the player's side still on the field and taking
 *  orders: routing/destroyed/escaped units are not selectable. */
export function selectArmyUnits<T extends ArmyUnitShape>(
    units: T[], playerSide: string): T[] {
  return units.filter(u => u.side === playerSide
    && u.state !== 'routing' && u.state !== 'destroyed'
    && u.state !== 'escaped');
}
// === PURE SELECT-ARMY CORE END ===

// === PURE DRAG-FACING CORE BEGIN ===
// Pure so tests/formation-drag-camera.test.mjs can extract it.
// Issue #22 (Ian, Dec 30 2026): a formation drag starts facing away
// from the camera, whichever end the drag starts from. The drag line
// has two perpendicular facings; `side` (0 or PI) picks one, as the
// facing nearer the camera's look direction (camera yaw uses the
// facing convention: forward is (sin a, -cos a), so yaw 0 looks
// north). The side is re-picked while the drag is still short on
// screen and locked once it passes the release threshold (see
// dragFormation), so a finger drifting a few px during a long press
// cannot lock in facing the camera. Keeping the locked side for the
// rest of the drag means swinging the line round turns the facing
// smoothly and never flips it, so the regiment can end up facing
// back at the camera.
export function dragFacingSide(dx: number, dz: number,
                               cameraYaw: number): number {
  const base = Math.atan2(dx, -dz) + Math.PI / 2;
  const diff = Math.atan2(Math.sin(base - cameraYaw),
                          Math.cos(base - cameraYaw));
  return Math.abs(diff) > Math.PI / 2 ? Math.PI : 0;
}
export function dragLineFacing(dx: number, dz: number,
                               side: number): number {
  const f = Math.atan2(dx, -dz) + Math.PI / 2 + side;
  return Math.atan2(Math.sin(f), Math.cos(f));
}
// === PURE DRAG-FACING CORE END ===

// === PURE GROUP-DRAG CORE BEGIN ===
// Issue #71 (Ian, Dec 31 2026): dragging several units lines them
// up side by side with a small, fixed gap, instead of keeping their
// old staggered offsets and giving every unit the full drag width
// (measured gap 38 / 15 / 4 m for short / medium / long drags).
// The dragged length is shared between the units: each takes a
// frontage between its narrowest sensible width and its natural
// width (normal ranks at normal spacing, so a long drag never
// stretches the men or thins the unit to one rank). Fixed-frontage
// units (guns, loose, square, column...) have min == max. If the
// drag is too short for the narrowest widths the line grows evenly
// at both ends; if it is longer than the units can fill, the line
// is centred on it. Either way the gap is always GROUP_DRAG_GAP,
// front ranks stand on the drag line, and left-to-right order as
// seen facing the new front is kept so units do not cross.
// Pure so the planner can be exercised exactly as run; the caller
// (groupDragPlan below) measures each unit's widths from its real
// formation slots.
export const GROUP_DRAG_GAP = 4; // metres, edge to edge; Ian's knob
export interface GroupDragUnit {
  x: number; z: number;
  /** Narrowest / natural frontage (man to man at the ends). */
  minWidth: number; maxWidth: number;
  /** Achievable frontages step by this (file spacing); 0 = fixed. */
  step: number;
  /** Local z of the front rank (0, or negative for square/schiltron
   *  whose anchor is the centre); anchor sits -frontZ behind the
   *  drag line so front ranks align whatever the formation. */
  frontZ: number;
  /** Local z of the rear rank, for keeping the line on the map. */
  rearZ: number;
}
export interface GroupDragPlacement {
  x: number; z: number; // destination anchor
  frontage: number;     // planned frontage at normal spacing
}
export interface GroupDragPlan {
  placements: GroupDragPlacement[]; // aligned with the input order
  totalWidth: number;               // whole line, gaps included
  cx: number; cz: number;           // line centre after map clamp
}
export function planGroupDrag(units: GroupDragUnit[], cx: number,
    cz: number, facing: number, dragWidth: number): GroupDragPlan {
  const n = units.length;
  const rx = Math.cos(facing), rz = Math.sin(facing); // right
  const bx = -Math.sin(facing), bz = Math.cos(facing); // rear
  // Left to right as seen facing the new front.
  const order = units.map((_, i) => i).sort((a, b) =>
    (units[a].x * rx + units[a].z * rz)
    - (units[b].x * rx + units[b].z * rz) || a - b);
  const gaps = GROUP_DRAG_GAP * Math.max(0, n - 1);
  const avail = dragWidth - gaps;
  const sumMin = units.reduce((s, u) => s + u.minWidth, 0);
  const sumMax = units.reduce((s, u) => s + u.maxWidth, 0);
  // Share the dragged length: everyone starts at their narrowest
  // and the extra is split in proportion to headroom up to natural
  // width, so equal regiments widen equally and fixed units (guns)
  // simply take their frontage out of the pool first.
  const frontages = units.map(u => u.minWidth);
  if (avail >= sumMax) {
    units.forEach((u, i) => { frontages[i] = u.maxWidth; });
  } else if (avail > sumMin) {
    let extra = avail - sumMin;
    let open = units.map((u, i) => i)
      .filter(i => units[i].maxWidth > units[i].minWidth);
    while (extra > 1e-9 && open.length) {
      const head = open.reduce(
        (s, i) => s + units[i].maxWidth - frontages[i], 0);
      if (head <= 1e-9) break;
      const still: number[] = [];
      let spent = 0;
      for (const i of open) {
        const room = units[i].maxWidth - frontages[i];
        const give = Math.min(room, extra * room / head);
        frontages[i] += give; spent += give;
        if (units[i].maxWidth - frontages[i] > 1e-9) still.push(i);
      }
      extra -= spent;
      if (still.length === open.length) break; // all took a share
      open = still;
    }
  }
  // Snap to achievable frontages (whole files at normal spacing),
  // then lay out with the exact gap between the snapped widths:
  // the gap, not the total, is the fixed number.
  for (let i = 0; i < n; i++) {
    const u = units[i];
    if (u.step > 0)
      frontages[i] = Math.min(u.maxWidth, Math.max(u.minWidth,
        u.minWidth
        + Math.round((frontages[i] - u.minWidth) / u.step) * u.step));
  }
  const totalWidth = frontages.reduce((s, w) => s + w, 0) + gaps;
  const placements: GroupDragPlacement[] =
    new Array(n) as GroupDragPlacement[];
  let cursor = -totalWidth / 2; // centred: grows/shrinks evenly
  for (const i of order) {
    const u = units[i], off = cursor + frontages[i] / 2;
    placements[i] = {
      x: cx + rx * off - bx * u.frontZ,
      z: cz + rz * off - bz * u.frontZ,
      frontage: frontages[i],
    };
    cursor += frontages[i] + GROUP_DRAG_GAP;
  }
  // Keep the whole line on the map (orderMove clamps anchors to
  // +-225/+-165): shift it back inside, front and rear corners
  // included, instead of letting the end units pile onto the edge.
  let loX = Infinity, hiX = -Infinity, loZ = Infinity, hiZ = -Infinity;
  for (let i = 0; i < n; i++) {
    const p = placements[i], u = units[i];
    for (const side of [-1, 1]) for (const lz of [u.frontZ, u.rearZ]) {
      const px = p.x + rx * side * frontages[i] / 2 + bx * lz;
      const pz = p.z + rz * side * frontages[i] / 2 + bz * lz;
      loX = Math.min(loX, px); hiX = Math.max(hiX, px);
      loZ = Math.min(loZ, pz); hiZ = Math.max(hiZ, pz);
    }
  }
  const shift = (lo: number, hi: number, bound: number) =>
    hi - lo > bound * 2 ? -(lo + hi) / 2
      : lo < -bound ? -bound - lo : hi > bound ? bound - hi : 0;
  const sx = shift(loX, hiX, 225), sz = shift(loZ, hiZ, 165);
  if (sx || sz) for (const p of placements) { p.x += sx; p.z += sz; }
  return { placements, totalWidth, cx: cx + sx, cz: cz + sz };
}
// === PURE GROUP-DRAG CORE END ===

/** Measure one unit for the group-drag planner from its real
 *  formation slots at natural width, and convert a planned
 *  frontage back to the width parameter orderMove/placeUnit take
 *  (0 = leave the unit's width alone, for fixed formations). */
interface GroupDragInfo extends GroupDragUnit {
  widthFor: (frontage: number) => number;
}
function groupDragInfo(u: Unit): GroupDragInfo {
  const saved = u.width; u.width = 0;
  const slots = computeFormationSlots(u);
  u.width = saved;
  let maxX = 0, minZ = Infinity, maxZ = -Infinity;
  for (const s of slots) {
    maxX = Math.max(maxX, Math.abs(s.x));
    minZ = Math.min(minZ, s.z); maxZ = Math.max(maxZ, s.z);
  }
  const natural = Math.max(1, maxX * 2);
  // Front rank at the anchor (line/loose/cavalry/guns: guns sit on
  // the anchor, crews behind) vs centred formations (square,
  // schiltron), whose front face is half a side ahead of it.
  const frontZ = minZ < -1 ? minZ : 0;
  const base = { x: u.x, z: u.z, frontZ, rearZ: Math.max(maxZ, frontZ) };
  if (u.formation !== 'line' || u.def.artillery)
    return { ...base, minWidth: natural, maxWidth: natural, step: 0,
      widthFor: () => 0 };
  // Line infantry/cavalry: width sets the file count at fixed file
  // spacing (units.computeFormationSlots), so achievable frontages
  // are (files - 1) * spacing. Measure the spacing from the front
  // rank itself rather than copying the per-formation constants.
  const front = slots.filter(s => s.z < .6).map(s => s.x)
    .sort((a, b) => a - b);
  const fileGaps = front.slice(1).map((v, i) => v - front[i])
    .filter(g => g > .2).sort((a, b) => a - b);
  const spacing = fileGaps.length
    ? fileGaps[Math.floor(fileGaps.length / 2)] : .82;
  const naturalFiles = Math.max(2, Math.round(natural / spacing) + 1);
  const maxWidth = (naturalFiles - 1) * spacing;
  // Narrowest sensible: half the natural frontage (twice the ranks),
  // never under the 10 m a single-unit drag bottoms out at, and
  // never a file count the slot code would clamp away from.
  const minFiles = Math.min(naturalFiles, Math.max(6,
    Math.ceil(Math.max(10, maxWidth / 2) / spacing) + 1));
  const minWidth = (minFiles - 1) * spacing;
  return { ...base, minWidth, maxWidth, step: spacing,
    widthFor: frontage =>
      (Math.round(frontage / spacing) + 1) * spacing };
}

/** Plan a multi-unit formation drag for the selected units: where
 *  each unit stands and the width parameter that dresses it there.
 *  One plan drives preview, battle orders and deployment alike, so
 *  the preview shows exactly where each unit will stand. */
function groupDragPlan(list: Unit[], cx: number, cz: number,
                       facing: number, dragWidth: number) {
  const infos = list.map(groupDragInfo);
  const plan = planGroupDrag(infos, cx, cz, facing, dragWidth);
  return {
    ...plan,
    widths: plan.placements.map((p, i) => infos[i].widthFor(p.frontage)),
  };
}

window.addEventListener('keydown', (ev) => {
  const k = ev.key.toLowerCase();
  const tag = (ev.target as HTMLElement)?.tagName;
  if (tag === 'SELECT' || tag === 'INPUT' || tag === 'TEXTAREA') return;
  if (isSelectArmyKey(ev.key, ev.ctrlKey, ev.metaKey, tag ?? '')) {
    // Select army, never the page text; and 'a' must not enter the
    // camera-pan key set.
    ev.preventDefault();
    window.getSelection()?.removeAllRanges();
    if (G.phase === 'battle' && !G.aiVsAi) {
      const army = selectArmyUnits(G.units, G.playerSide);
      selectUnits(army);
      toast(`Army selected (${army.length} units).`);
    }
    return;
  }
  if (k === ' ' && tag === 'BUTTON') ev.preventDefault(); // no double-trigger
  G.keys.add(k);
  if (G.phase === 'deployment') {
    if (k === '[') rotateSelected(-Math.PI / 12);
    else if (k === ']') rotateSelected(Math.PI / 12);
    else if (k === 'g') cycleSelectedFormation();
    else if (k === 'enter') finishDeployment();
    else if (k === 'escape' && G.selected.length) selectUnits([]);
    return;
  }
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
    if (ev.ctrlKey || ev.metaKey) { G.groups[k] = [...G.selected]; toast(`Group ${k} set (${countUnits(G.selected.length)}).`); ev.preventDefault(); }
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

// Formation-drag preview pool (engine-core lane): updateFormationPreview
// runs per pointermove during a drag and used to destroy + recreate the
// whole group - geometries, materials, an InstancedMesh sized to the
// slot count, route line buffers - every move. Now one persistent
// group: footprint planes pooled per selected unit (unit plane scaled),
// dots instanced mesh and route buffers grow-only, shared materials
// recoloured. clearFormationPreview hides instead of disposing;
// battle.ts may detach the group on battle start, update re-attaches.
interface PreviewPool {
  group: THREE.Group;
  footprints: THREE.Mesh[];
  footprintMat: THREE.MeshBasicMaterial;
  dots: THREE.InstancedMesh;
  dotsMat: THREE.MeshBasicMaterial;
  arrowHolder: THREE.Group;
  arrowMat: THREE.MeshBasicMaterial;
  routeLine: THREE.LineSegments;
  routePos: THREE.BufferAttribute;
  routeCol: THREE.BufferAttribute;
  routeCap: number; // segments
}
let previewPool: PreviewPool | null = null;
const previewList: Unit[] = [];
let previewSlots = new Float64Array(2048); // x,z pairs
const previewM4 = new THREE.Matrix4();
const previewQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI/2, 0, 0));
const previewV = new THREE.Vector3();
const previewS = new THREE.Vector3(1, 1, 1);
const previewColor = new THREE.Color();

function ensurePreviewPool(): PreviewPool {
  if (previewPool) return previewPool;
  const group = new THREE.Group();
  group.name = 'formationPreview';
  const footprintMat = new THREE.MeshBasicMaterial({ color: 0x7dd87d,
    transparent: true, opacity: .18, side: THREE.DoubleSide, depthWrite: false });
  const dotsMat = new THREE.MeshBasicMaterial({ color: 0xbff0bf,
    transparent: true, opacity: .85, side: THREE.DoubleSide, depthWrite: false });
  const dots = new THREE.InstancedMesh(new THREE.CircleGeometry(.42, 8), dotsMat, 1024);
  dots.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  dots.frustumCulled = false;
  group.add(dots);
  // Arrow (issue #22): cone tip (+y) rotated to holder-local -z, the
  // facing direction (holder rotation.y = -facing, arrow sits in
  // front at z=-6). depthTest off + high renderOrder so troops,
  // hedges and ground never hide it; it only exists in the preview
  // group, which is visible only while dragging.
  const arrowMat = new THREE.MeshBasicMaterial({ color: 0xffd98a,
    depthWrite: false, depthTest: false });
  const arrow = new THREE.Mesh(new THREE.ConeGeometry(2.2, 7, 4), arrowMat);
  arrow.rotation.x = -Math.PI/2;
  arrow.position.set(0, 1, -7.5);
  arrow.renderOrder = 7;
  const arrowHolder = new THREE.Group();
  arrowHolder.add(arrow);
  group.add(arrowHolder);
  const routeCap = 256;
  const routeGeo = new THREE.BufferGeometry();
  const routePos = new THREE.BufferAttribute(new Float32Array(routeCap * 2 * 3), 3);
  const routeCol = new THREE.BufferAttribute(new Float32Array(routeCap * 2 * 3), 3);
  routePos.setUsage(THREE.DynamicDrawUsage);
  routeCol.setUsage(THREE.DynamicDrawUsage);
  routeGeo.setAttribute('position', routePos);
  routeGeo.setAttribute('color', routeCol);
  routeGeo.setDrawRange(0, 0);
  const routeLine = new THREE.LineSegments(routeGeo, new THREE.LineBasicMaterial({
    vertexColors: true, transparent: true, opacity: .95, depthTest: false }));
  routeLine.renderOrder = 6;
  routeLine.name = 'pathPreview';
  routeLine.frustumCulled = false;
  group.add(routeLine);
  previewPool = { group, footprints: [], footprintMat, dots, dotsMat,
    arrowHolder, arrowMat, routeLine, routePos, routeCol, routeCap };
  return previewPool;
}

export function clearFormationPreview() {
  G.previewState = null;
  if (previewPool) previewPool.group.visible = false;
  G.previewGroup = previewPool ? previewPool.group : null;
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
  const list = previewList; list.length = 0;
  for (const u of G.selected) if (isPlayer(u)) list.push(u);
  if (!list.length || !G.worldGroup) return;
  const pool = ensurePreviewPool();
  G.previewGroup = pool.group;
  if (pool.group.parent !== scene) scene.add(pool.group);
  pool.group.visible = true;
  const sin = Math.sin(facing), cos = Math.cos(facing);
  // slotWorld convention: local +x right, local +z rear (behind facing)
  let valid = true, ranks = 0, slotCount = 0;
  // Several units: preview the planned line (issue #71), exactly
  // where the order will put them. One unit: drag centre and the
  // full drag width, as before.
  const plan = list.length > 1
    ? groupDragPlan(list, cx, cz, facing, width) : null;
  for (let ui = 0; ui < list.length; ui++) {
    const u = list[ui];
    const ax = plan ? plan.placements[ui].x : cx;
    const az = plan ? plan.placements[ui].z : cz;
    const savedWidth = u.width;
    u.width = plan ? plan.widths[ui] : width;
    const slots = computeFormationSlots(u);
    u.width = savedWidth;
    if (previewSlots.length < (slotCount + slots.length) * 2) {
      const grown = new Float64Array(Math.max(previewSlots.length * 2,
        (slotCount + slots.length) * 2));
      grown.set(previewSlots); previewSlots = grown;
    }
    let maxZ = 0, minZ = 0, maxX = 0;
    for (const sl of slots) {
      previewSlots[slotCount * 2] = ax + sl.x*cos - sl.z*sin;
      previewSlots[slotCount * 2 + 1] = az + sl.x*sin + sl.z*cos;
      slotCount++;
      maxZ = Math.max(maxZ, sl.z); minZ = Math.min(minZ, sl.z);
      maxX = Math.max(maxX, Math.abs(sl.x));
    }
    ranks = Math.max(ranks, Math.round((maxZ-minZ)/1.15)+1);
    const midZ = (maxZ+minZ)/2;
    const cwx = ax - midZ*sin, cwz = az + midZ*cos;
    let fp = pool.footprints[ui];
    if (!fp) {
      fp = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), pool.footprintMat);
      fp.name = 'footprint';
      pool.footprints[ui] = fp;
      pool.group.add(fp);
    }
    fp.visible = true;
    fp.scale.set(maxX*2+2, maxZ-minZ+3, 1);
    fp.rotation.set(-Math.PI/2, 0, facing);
    fp.position.set(cwx, groundH(cwx,cwz)+.3, cwz);
    for (let i = 0; i < slots.length; i += 4) {
      const wx = ax + slots[i].x*cos - slots[i].z*sin;
      const wz = az + slots[i].x*sin + slots[i].z*cos;
      if (previewBlocked(wx, wz)) valid = false;
    }
  }
  for (let ui = list.length; ui < pool.footprints.length; ui++)
    pool.footprints[ui].visible = false;
  if (previewBlocked(cx, cz)) valid = false;
  if (pool.dots.instanceMatrix.count < slotCount) {
    // grow-only: recreate the instanced mesh at double capacity
    const cap = Math.max(slotCount, pool.dots.instanceMatrix.count * 2);
    const old = pool.dots;
    pool.dots = new THREE.InstancedMesh(old.geometry, pool.dotsMat, cap);
    pool.dots.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    pool.dots.frustumCulled = false;
    pool.group.remove(old);
    pool.group.add(pool.dots);
  }
  pool.dotsMat.color.set(valid ? 0xbff0bf : 0xff9d7a);
  for (let i = 0; i < slotCount; i++) {
    const wx = previewSlots[i * 2], wz = previewSlots[i * 2 + 1];
    previewM4.compose(previewV.set(wx, groundH(wx,wz)+.45, wz), previewQ, previewS);
    pool.dots.setMatrixAt(i, previewM4);
  }
  pool.dots.count = slotCount;
  pool.dots.visible = slotCount > 0;
  pool.dots.instanceMatrix.needsUpdate = true;
  pool.footprintMat.color.set(valid ? 0x7dd87d : 0xe4572e);
  pool.arrowMat.color.set(valid ? 0xffd98a : 0xe4572e);
  const lineCx = plan ? plan.cx : cx, lineCz = plan ? plan.cz : cz;
  pool.arrowHolder.position.set(lineCx, groundH(lineCx,lineCz)+.4, lineCz);
  pool.arrowHolder.rotation.y = -facing;
  // Route preview (lead unit to its place in the line).
  const lead = list[0];
  const leadX = plan ? plan.placements[0].x : cx;
  const leadZ = plan ? plan.placements[0].z : cz;
  const leadWidth = plan ? plan.widths[0] : width;
  // Provisional route (search still resolving in bounded slices):
  // re-query each pointermove so the routed line replaces the
  // straight leg as soon as it lands (perf lane queue).
  if (G.phase !== 'deployment' && (!previewRouteCache || previewRouteCache.result.provisional
      || previewRouteCache.unitId !== lead.id
      || previewRouteCache.direct !== direct
      || Math.hypot(previewRouteCache.cx - leadX, previewRouteCache.cz - leadZ) > 5
      || Math.hypot(previewRouteCache.sx - lead.x, previewRouteCache.sz - lead.z) > 5
      || Math.abs(previewRouteCache.width - leadWidth) > 4)) {
    previewRouteCache = {
      cx: leadX, cz: leadZ, sx: lead.x, sz: lead.z,
      width: leadWidth, direct, unitId: lead.id,
      result: previewMoveOrder(lead, leadX, leadZ, leadWidth, { direct }),
    };
  }
  const route = G.phase === 'deployment'
    ? { segments: [], status: 'ok', tooltip: 'deployment' } as unknown as PathResult
    : (previewRouteCache?.result ?? { segments: [], status: 'ok', tooltip: '' } as unknown as PathResult);
  if (route.segments.length > pool.routeCap) {
    pool.routeCap = Math.max(route.segments.length, pool.routeCap * 2);
    pool.routePos = new THREE.BufferAttribute(new Float32Array(pool.routeCap * 2 * 3), 3);
    pool.routeCol = new THREE.BufferAttribute(new Float32Array(pool.routeCap * 2 * 3), 3);
    pool.routePos.setUsage(THREE.DynamicDrawUsage);
    pool.routeCol.setUsage(THREE.DynamicDrawUsage);
    pool.routeLine.geometry.setAttribute('position', pool.routePos);
    pool.routeLine.geometry.setAttribute('color', pool.routeCol);
  }
  const posArr = pool.routePos.array as Float32Array;
  const colArr = pool.routeCol.array as Float32Array;
  for (let i = 0; i < route.segments.length; i++) {
    const seg = route.segments[i];
    previewColor.setHex(seg.color);
    posArr[i*6] = seg.from.x; posArr[i*6+1] = groundH(seg.from.x, seg.from.z) + .55;
    posArr[i*6+2] = seg.from.z; posArr[i*6+3] = seg.to.x;
    posArr[i*6+4] = groundH(seg.to.x, seg.to.z) + .55; posArr[i*6+5] = seg.to.z;
    colArr[i*6] = previewColor.r; colArr[i*6+1] = previewColor.g; colArr[i*6+2] = previewColor.b;
    colArr[i*6+3] = previewColor.r; colArr[i*6+4] = previewColor.g; colArr[i*6+5] = previewColor.b;
  }
  pool.routeLine.geometry.setDrawRange(0, route.segments.length * 2);
  pool.routeLine.visible = route.segments.length > 0;
  pool.routePos.needsUpdate = true;
  pool.routeCol.needsUpdate = true;
  if (route.status === 'unreachable') valid = false;
  G.previewState = { cx, cz, facing, width, ranks, valid };
  const label = $('formationDragLabel');
  // Named blocked reason (lane O): centre cause, else partly blocked
  // footprint, else the route's own unreachable reason in the tooltip.
  const blockedWhy = valid ? null
    : blockedReasonAt(cx, cz,
        G.features.map(f => ({ ...f.def, destroyed: f.destroyed })),
        inRiver(cx, cz))
      ?? (route.status === 'unreachable'
        ? (route.reason || 'no route') : 'partly blocked');
  label.textContent = `${list.length > 1 ? list.length+' units · ' : ''}${Math.round(plan ? plan.totalWidth : width)}m wide · ${countNoun(ranks, 'rank')} · facing ${Math.round(((facing*180/Math.PI)%360+360)%360)}°${blockedWhy ? ' · BLOCKED: ' + blockedWhy : ''} · ${direct ? 'Shift direct: ' : ''}${route.tooltip}`;
  label.classList.toggle('invalid', !valid);
  label.classList.remove('hidden');
}

// Side of the drag line the regiment faces (issue #22): re-picked
// against the camera yaw while the pointer is within
// DRAG_SIDE_LOCK_PX of the press point, then locked and held until
// the next press. The threshold is the same 26px a release needs to
// count as a formation drag at all, so by lock time the drag
// direction is the player's, not long-press finger drift (PR #42
// review: 1px of drift locked facing at the camera). Reset on
// pointerdown (beginFormationDrag), not in clearFormationPreview:
// the touch release path clears the preview before recomputing the
// order, and must get the same facing the player saw. A release is
// always past the threshold, so it locks on the final line if no
// move event did.
const DRAG_SIDE_LOCK_PX = 26;
let dragSide: number | null = null;
let dragSideLocked = false;
export function beginFormationDrag() { dragSide = null; dragSideLocked = false; }

export function dragFormation(start: {x:number;z:number}, gp: {x:number;z:number},
                              screenDistPx: number = Infinity) {
  const cx = (start.x+gp.x)/2, cz = (start.z+gp.z)/2;
  const dx = gp.x-start.x, dz = gp.z-start.z;
  // One unit caps at 64 m as before; a group drag is the whole
  // line's length, shared between the units (issue #71), so it may
  // span the field - three regiments at natural width already
  // need more than 64 m with their gaps.
  const maxWidth = G.selected.length > 1 ? 320 : 64;
  const width = clamp(Math.hypot(dx, dz), 10, maxWidth);
  if (!dragSideLocked) {
    dragSide = dragFacingSide(dx, dz, G.cam.yaw);
    if (screenDistPx > DRAG_SIDE_LOCK_PX) dragSideLocked = true;
  }
  const facing = dragLineFacing(dx, dz, dragSide!);
  return { cx, cz, facing, width };
}

/** Wall/gate feature under a click, for a batter order (#114):
 *  smallest footprint containing the point (3m slack for taps);
 *  bastions are rotated squares, read as diamonds. -1 = none. */
export function batterFeatureAt(x: number, z: number): number {
  let best = -1, bestArea = Infinity;
  G.features.forEach((f, i) => {
    if (f.destroyed || (f.def.kind !== 'wall' && f.def.kind !== 'gate')) return;
    const dx = x - f.def.x, dz = z - f.def.z;
    const inside = (f.def.tag || '').startsWith('fort:bastion')
      ? Math.abs(dx) + Math.abs(dz) <= f.def.w * Math.SQRT1_2 + 3
      : Math.abs(dx) <= f.def.w / 2 + 3 && Math.abs(dz) <= f.def.d / 2 + 3;
    if (inside && f.def.w * f.def.d < bestArea) {
      best = i; bestArea = f.def.w * f.def.d;
    }
  });
  return best;
}

export function issueOrderAt(x: number, z: number, facing: number | null = null, width = 0, opts: { direct?: boolean } = {}) {
  if (deploymentActive()) {
    deployPlaceGroup(x, z, facing, width);
    return;
  }
  $('hint').classList.add('hidden'); // first order: hint has done its job
  const list = G.selected.filter(u => isPlayer(u));
  if (!list.length) { toast('Select one of your units first (left-click or tap a unit card).', 'bad'); return; }
  const seg = facing === null ? segmentAt(G.wallSegments, x, z, 8) : null;
  if (seg) { // cavalry rejected with a reason inside (lane 3k), not fall-through
    // Siege step 4 (#114): guns clicked on a wall batter that section
    // instead of being refused the walk; foot in the same selection
    // still man it. The feature under the click is the section.
    const fi = batterFeatureAt(x, z);
    let any = false, battered = false;
    for (const u of list) {
      if (u.def.artillery && fi >= 0) {
        if (orderBatter(u, fi)) { any = true; battered = true; }
      } else if (orderToWall(u, seg)) any = true;
    }
    if (any) { G.orderLog.push({kind: battered ? 'batter' : 'wall', unit:list[0].name, t:G.battleTime}); G.audio.drum();
      if (battered) {
        const f = G.features[fi];
        const pct = Math.max(0, Math.round(f.hp / f.maxHp * 100));
        showInfo(`${list.filter(u => u.def.artillery).length > 1 ? 'Batteries' : list[0].name}: battering the ${f.def.kind === 'gate' ? 'gate' : 'wall section'} (${pct}% standing) - guns keep firing until it falls.`);
        addMarker(f.def.x, f.def.z, 0xe4572e);
      } else showInfo(list.length > 1 ? `${list.length} units: manning the wall.`
        : `${list[0].name}: manning the wall.`); }
    return;
  }
  // Earthwork parapet: click the crest to man the firing step.
  const eseg = facing === null ? earthSegmentAt(G.earthSegments, x, z, 9) : null;
  if (eseg) { // as wall segments: rejection names the parapet (lane 3k)
    let any = false;
    for (const u of list) if (orderToEarthwork(u, eseg)) any = true;
    if (any) { G.orderLog.push({kind:'earthwork', unit:list[0].name, t:G.battleTime}); G.audio.drum();
      // Order ack mirrors the wall-manning ack (lane O x earthworks).
      showInfo(list.length > 1 ? `${list.length} units: manning the parapet.`
        : `${list[0].name}: manning the parapet.`); }
    return;
  }
  const enemy = unitAtGround(x, z, G.playerSide==='a' ? 'b' : 'a');
  if (enemy && facing === null) {
    let any = false;
    // Ranged troops follow their melee-mode stance (ON closes to
    // bayonet, OFF stops in range and shoots); melee troops close;
    // artillery advances into gun range - it never charges. The ack
    // reads the lead unit's stance, same helper as the orders.
    const melee = attackOrderIsMelee(list[0]);
    for (const u of list) if (orderAttack(u, enemy, attackOrderIsMelee(u))) any = true;
    if (any) { G.orderLog.push({kind:'attack', unit:list[0].name, t:G.battleTime}); addMarker(enemy.x, enemy.z, 0xe4572e); G.audio.drum();
      const range = list[0].def.artillery ? ARTILLERY[list[0].def.artillery].range
        : list[0].def.missile ? WEAPONS[list[0].def.missile].range : null;
      toast(attackAckText(list[0].name, list.length, enemy.name,
        Math.hypot(enemy.x-list[0].x, enemy.z-list[0].z), melee, range)); }
    return;
  }
  // Formation drag with several units (issue #71): one line, fixed
  // 4 m gaps, drag length shared. A plain click (no facing) keeps
  // the group's relative offsets, and one unit takes the drag
  // centre and full width, both as before.
  const plan = facing !== null && width > 0 && list.length > 1
    ? groupDragPlan(list, x, z, facing, width) : null;
  const cx = list.reduce((s,u)=>s+u.x,0)/list.length;
  const cz = list.reduce((s,u)=>s+u.z,0)/list.length;
  let any = false;
  list.forEach((u, i) => {
    if (plan) {
      // exact: finish on the planned place, not 2.2m short of it -
      // the shortfall is what unevened the gaps/fronts (issue #71).
      if (orderMove(u, plan.placements[i].x, plan.placements[i].z,
          facing, plan.widths[i], false, { ...opts, exact: true })) any = true;
      return;
    }
    const ox = list.length > 1 ? u.x-cx : 0, oz = list.length > 1 ? u.z-cz : 0;
    if (u.onWall && facing === null) { leaveWorksTo(u, x+ox, z+oz); any = true; }
    // A single-unit drag (facing set) also finishes where the preview
    // showed it; a plain click (facing null) keeps the normal arrival.
    else if (orderMove(u, x+ox, z+oz, facing, width, false,
        facing !== null ? { ...opts, exact: true } : opts)) any = true;
  });
  if (any) {
    G.orderLog.push({kind: facing!==null?'facing':'move', unit:list[0].name, t:G.battleTime});
    // Unreachable: marker goes on the nearest reachable ground the unit
    // is actually marching to, not the impossible requested point.
    const lp = lastPathFor(list[0]);
    if (lp?.result.status === 'unreachable')
      addMarker(lp.result.destination.x, lp.result.destination.z, 0xe8b34b);
    else addMarker(plan ? plan.cx : x, plan ? plan.cz : z);
    G.audio.drum();
    // Order ack (lane O): destination distance, path cost/reason or
    // blocked reason, facing - one wrapping info-bar line.
    showInfo(moveAckText(list[0].name, list.length, lp?.result ?? null, facing));
  }
}

/** Deployment placement for the current selection. A formation
 *  drag with several units lines them up with fixed 4 m gaps
 *  (issue #71); a plain tap preserves group offsets around the
 *  target centre, and one unit takes facing/width as dragged.
 *  All-or-nothing validity; reason shown on fail. */
export function deployPlaceGroup(x: number, z: number,
                                 facing: number | null = null, width = 0): boolean {
  const list = G.selected.filter(u => isPlayer(u) && !u.onWall);
  if (!list.length) {
    showInfo('Select one of your units first, then tap ground inside the gold zone to place it.');
    return false;
  }
  const cx = list.reduce((s2, u) => s2 + u.x, 0) / list.length;
  const cz = list.reduce((s2, u) => s2 + u.z, 0) / list.length;
  const plan = facing !== null && width > 0 && list.length > 1
    ? groupDragPlan(list, x, z, facing, width) : null;
  const cand = list.map((u, i) => plan ? {
    u, x: plan.placements[i].x, z: plan.placements[i].z,
    facing: facing!, width: plan.widths[i] > 0 ? plan.widths[i] : u.width,
  } : {
    u, x: x + (u.x - cx), z: z + (u.z - cz),
    facing: facing ?? u.facing, width: width > 0 ? width : u.width,
  });
  for (const c of cand) {
    const chk = canPlaceUnit(c.u, c.x, c.z, c.facing, c.width, c.u.formation, list);
    if (!chk.ok) { showInfo(chk.reason); return false; }
  }
  for (const c of cand) placeUnit(c.u, c.x, c.z, c.facing, c.width);
  refreshDeployPanel(true);
  return true;
}

export interface PointerState extends PointerTrack {
  id: number; button: number; type: string; alt: boolean; shift: boolean;
  forming?: boolean; startGround?: {x:number;z:number} | null;
  tilting?: boolean; // press decided this drag tilts/rotates the camera
  tilted?: boolean;  // crossed the tilt threshold: release must not order
  deployDrag?: { // deployment: dragging own units inside the zone
    units: { u: Unit; dx: number; dz: number }[];
    moved: boolean;
    /** Press began on the sole selected unit: a no-move release is
     *  tap-again-to-deselect. Without this the press selects and the
     *  release tap handler immediately deselects. */
    wasSoleSelected: boolean;
  } | null;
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
    const v = new THREE.Vector3(u.x, groundH(u.x,u.z) + u.worksH + 2.2, u.z).project(camera);
    if (v.z > 1) continue;
    const sx = (v.x*.5+.5)*window.innerWidth, sy = (-v.y*.5+.5)*window.innerHeight;
    const d = Math.hypot(sx-clientX, sy-clientY) - Math.min(20, unitWidth(u)*.3);
    if (d < bd) { bd = d; best = u; }
  }
  return best ? { u: best, d: bd } : null;
}

export function handleTap(clientX: number, clientY: number) {
  if (deploymentActive()) {
    const mine = unitAtScreen(clientX, clientY, G.playerSide, 70);
    if (mine) {
      if (G.selected.length === 1 && G.selected[0] === mine.u)
        clearSelection(`${mine.u.name} deselected.`);
      else {
        selectUnits([mine.u]);
        showInfo(`${mine.u.name}: drag to move, tap ground in the gold zone to place, [ ] or panel buttons to rotate.`);
      }
      refreshDeployPanel(true);
      return;
    }
    const gp = groundPoint(clientX, clientY);
    if (gp && G.selected.length) deployPlaceGroup(gp.x, gp.z);
    else if (gp) showInfo('Tap one of your units or a card below to select it first.');
    return;
  }
  // No double-tap: it fought tap-again-to-deselect and tap-tap orders.
  // Focus is the ◎ button; zoom is pinch or + / -.
  const foeSide: Side = G.playerSide === 'a' ? 'b' : 'a';
  const mine = unitAtScreen(clientX, clientY, G.playerSide, G.selected.length ? 54 : 70);
  const foe = G.selected.length ? unitAtScreen(clientX, clientY, foeSide, 58) : null;
  if (foe && (!mine || foe.d < mine.d - 10)) {
    issueOrderAt(foe.u.x, foe.u.z);
    showInfo(`Attacking ${foe.u.name}: ${countMen(aliveMen(foe.u))}, morale ${Math.round(foe.u.morale)}.`);
    return;
  }
  if (mine) {
    if (G.selected.length === 1 && G.selected[0] === mine.u) {
      clearSelection(`${mine.u.name} deselected.`);
      return;
    }
    selectUnits([mine.u]);
    showInfo(`${mine.u.name} selected: ${aliveMen(mine.u)}/${mine.u.initial} ${mine.u.initial === 1 ? 'man' : 'men'}, morale ${Math.round(mine.u.morale)}. Tap ground to move, tap an enemy to attack.`);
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
  if (picked.length) { selectUnits(picked); showInfo(`${countUnits(picked.length)} selected. Tap ground to move them together.`); }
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
    // A new press starts a new formation drag: its facing side is
    // re-picked against the camera until the drag is long enough
    // to lock it (#22).
    if ((ev.pointerType === 'mouse' && ev.button === 2) ||
        ev.pointerType === 'touch') beginFormationDrag();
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
    if (G.phase !== 'battle' && G.phase !== 'deployment') return;
    if (G.phase === 'deployment' && G.pointers.size === 1 && !G.boxMode &&
        ((ev.pointerType === 'mouse' && ev.button === 0 && !ev.altKey && !ev.shiftKey) ||
         ev.pointerType === 'touch')) {
      const hit = unitAtScreen(ev.clientX, ev.clientY, G.playerSide, 64);
      const gp0 = hit ? groundPoint(ev.clientX, ev.clientY) : null;
      if (hit && gp0 && !hit.u.onWall) {
        const group = G.selected.includes(hit.u) && G.selected.length > 1
          ? G.selected.filter(u => isPlayer(u) && !u.onWall) : [hit.u];
        p.deployDrag = {
          units: group.map(u => ({ u, dx: u.x - gp0.x, dz: u.z - gp0.z })),
          moved: false,
          wasSoleSelected: G.selected.length === 1 && G.selected[0] === hit.u,
        };
        if (!G.selected.includes(hit.u)) selectUnits([hit.u]);
        refreshDeployPanel(true);
      }
    }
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
    if (G.phase !== 'battle' && G.phase !== 'deployment') { p.x = ev.clientX; p.y = ev.clientY; return; }
    if (p.deployDrag && G.phase === 'deployment') {
      if (p.maxDist > 9) {
        const gp = groundPoint(ev.clientX, ev.clientY);
        if (gp) {
          const cand = p.deployDrag.units.map(({ u, dx, dz }: { u: Unit; dx: number; dz: number }) =>
            ({ u, x: gp.x + dx, z: gp.z + dz }));
          const list = cand.map((c: { u: Unit }) => c.u);
          // All-or-nothing: the group sticks at the last legal spot
          // instead of scattering across an invalid one.
          if (cand.every((c: { u: Unit; x: number; z: number }) => canPlaceUnit(c.u, c.x, c.z, c.u.facing,
              c.u.width, c.u.formation, list).ok)) {
            for (const c of cand as { u: Unit; x: number; z: number }[]) placeUnit(c.u, c.x, c.z);
            p.deployDrag.moved = true;
          }
        }
      }
      p.x = ev.clientX; p.y = ev.clientY;
      return;
    }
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
        const d = dragFormation(G.rightDragStart, gp,
          Math.hypot(ev.clientX-G.rightDragStart.cx, ev.clientY-G.rightDragStart.cy));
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
        if (gp) { const d = dragFormation(p.startGround, gp,
            Math.hypot(ev.clientX-p.startX, ev.clientY-p.startY));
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
    if (!p || cancelled || (G.phase !== 'battle' && G.phase !== 'deployment')) { G.dragStart = null; G.rightDragStart = null; clearFormationPreview(); return; }
    if (p.type === 'touch') {
      if (p.forming && p.startGround) {
        const gp = groundPoint(ev.clientX, ev.clientY);
        const wasValid = G.previewState?.valid;
        clearFormationPreview();
        if (!cancelled && gp && Math.hypot(ev.clientX-p.startX, ev.clientY-p.startY) > 26) {
          const d = dragFormation(p.startGround, gp,
            Math.hypot(ev.clientX-p.startX, ev.clientY-p.startY));
          if (deploymentActive()) deployPlaceGroup(d.cx, d.cz, d.facing, d.width);
          else {
            issueOrderAt(d.cx, d.cz, d.facing, d.width);
            toast(`Forming ${Math.round(d.width)}m wide${wasValid === false ? ' (partly blocked ground)' : ''}.`);
          }
        }
        G.dragStart = null; return;
      }
      if (G.dragStart && G.boxMode) {
        if (p.maxDist > 9) boxSelect(Math.min(G.dragStart.x,ev.clientX), Math.min(G.dragStart.y,ev.clientY),
          Math.max(G.dragStart.x,ev.clientX), Math.max(G.dragStart.y,ev.clientY));
        G.dragStart = null; return;
      }
      if (p.deployDrag) {
        // Press already selected the unit; release must not run the
        // tap handler (it would toggle the fresh selection off).
        if (!p.deployDrag.moved && p.deployDrag.wasSoleSelected &&
            classifyRelease(p, performance.now()) === 'tap')
          clearSelection(`${p.deployDrag.units[0].u.name} deselected.`);
        else if (!p.deployDrag.moved)
          showInfo(`${p.deployDrag.units[0].u.name}: drag to move, tap ground in the gold zone to place, panel buttons to rotate.`);
        refreshDeployPanel(true); G.dragStart = null; return;
      }
      if (classifyRelease(p, performance.now()) === 'tap') handleTap(ev.clientX, ev.clientY);
      G.dragStart = null; return;
    }
    const gp = groundPoint(ev.clientX, ev.clientY);
    if (p.button === 0 && p.deployDrag) {
      // As touch: press selected, a plain click keeps the selection
      // (or deselects if it was already the sole selection).
      if (!p.deployDrag.moved && p.deployDrag.wasSoleSelected && p.maxDist <= 9)
        clearSelection(`${p.deployDrag.units[0].u.name} deselected.`);
      refreshDeployPanel(true);
      G.dragStart = null;
    } else if (p.button === 0 && !p.alt) {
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
        const d = dragFormation(G.rightDragStart, gp,
          Math.hypot(ev.clientX-G.rightDragStart.cx, ev.clientY-G.rightDragStart.cy));
        clearFormationPreview();
        if (deploymentActive()) {
          if (deployPlaceGroup(d.cx, d.cz, d.facing, d.width))
            toast(`Deployed ${Math.round(d.width)}m wide, facing ${Math.round(((d.facing*180/Math.PI)%360+360)%360)}°.`);
        } else {
          issueOrderAt(d.cx, d.cz, d.facing, d.width,
            { direct: ev.shiftKey || p.shift });
          toast(`Forming line ${Math.round(d.width)}m wide, facing ${Math.round(((d.facing*180/Math.PI)%360+360)%360)}°.`);
        }
      } else if (G.previewCancelled) {
        clearFormationPreview();
        toast('Formation drag cancelled.');
      } else {
        if (deploymentActive()) deployPlaceGroup(gp.x, gp.z);
        // Shift+right-click: direct order, straight line regardless of
        // terrain cost (spec s3.6 direct modifier; default least-cost).
        else issueOrderAt(gp.x, gp.z, null, 0, { direct: ev.shiftKey || p.shift });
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
    clearFormationPreview(); // arrow shows only while dragging (#22)
  });
}
