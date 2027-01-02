// render.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import { soldierGeometry, type Pose } from './art/art';
import { UnitCrowd, showShared } from './art/crowd';
import { reloadVariantFor, manProgress, kneelsFrontRank } from './art/reload';
import { contactDepth, contactRank, contactRole, knockdownPitch, matchedKillAnimation, meleePoseFor, strikeCycle } from './ballistics';
import { BEHAVIOR, fawAimOffset } from './behavior';
import { generalRadius, peekCommandState } from './command';
import { G, angDiff, clamp, traitMods, type Soldier, type Unit } from './core';
import { ARTILLERY, WEAPONS } from './data/weapons/index';
import { soldierRadius, riderlessHorse, riderlessHorseCullSphere } from './movement';
import { camera, hemi, renderer, scene, sun, treePlan } from './scene';
import { ringFadeAt, surfaceHAt } from './earthworks';
import { concealAt, groundH } from './terrain';
import { kneelsToFire, stanceFor, staysLow, type Stance } from './art/woodland-stance';
import { PHASE_GROUPS, aliveMen, formationSlots, isLightGunFoot, isPerimeterFormation, poseFor, slotWorld, soldierFacing, turnManFacingToward, unitGhost, unitVisible, unitWidth } from './units';
import { lodGate, particleStride, qualityProfile, unitCullRadius } from './engine-lod';
import { remainingRouteFor } from './orders';
import { FIXED_DT, getInterpAlpha, interpFacingOf, interpPos, interpStoredFacingOf, interpStoredPos } from './contracts/timestep';
import { bannerIconOpacity, bannerIconWorldW } from './flags';
import * as THREE from 'three';

// ============================================================ smoke and fire
/** Volleys and guns also spawn a few 0.2s flash dots at the regiment's
 *  centre. The flash is now drawn at each muzzle (art/powder-fx.ts), so
 *  the dots are skipped here. They are still spawned: they draw from
 *  G.rng, so removing them would change battle results. */
export function isMuzzleDot(p: { kind: number; maxLife: number }): boolean {
  return p.kind === 2 && p.maxLife < .25;
}

const looseSeeds = new WeakMap<object, number>();
let nextLooseSeed = 0;
/** Look-only random number that stays with a particle while it lives. */
function looseSeed(p: object): number {
  let s = looseSeeds.get(p);
  if (s === undefined) {
    s = (++nextLooseSeed * .61803398875) % 1;
    looseSeeds.set(p, s);
  }
  return s;
}

/** Hand the smoke and fire renderer this frame's light and campfires. */
function drawPowder() {
  const fx = G.smokeBank?.fx;
  if (!fx) return;
  fx.quality = G.quality;
  const fires: { x: number; y: number; z: number }[] = [];
  for (const f of G.features) {
    if (f.def.kind === 'campfire' && !f.destroyed)
      fires.push({ x: f.def.x, y: groundH(f.def.x, f.def.z), z: f.def.z });
  }
  fx.setScene({ sun, hemi, exposure: renderer.toneMappingExposure,
    fog: scene.fog instanceof THREE.FogExp2 ? scene.fog : null }, fires);
}

// ============================================================ range label
// Issue #21: the selected unit's range label is a small screen-space
// chip, not a 25m world sprite. Text is just the distance plus the one
// word that changes what the ring means (rally / canister / round
// shot); the weapon name lives in the selected panel. The canvas is
// sized from measureText so the text always fits its box whatever
// font the device substitutes, the sprite is scaled from the camera
// distance/FOV/viewport so it is the same small size at every zoom
// (text height constant, width capped), and it fades out close in
// where it would sit over the troops (banner-icon precedent, flags.ts).
export const RANGE_LABEL_MAX_PX = 112;
export const RANGE_LABEL_HEIGHT_PX = 27;

export function formatRangeLabel(range: number, suffix?: string): string {
  return suffix ? `${Math.round(range)} m ${suffix}` : `${Math.round(range)} m`;
}

/** Full strength at tactical zoom, gone close in over the troops. */
export function rangeLabelOpacity(camDist: number): number {
  return clamp((camDist - 30) / 50, 0, 1);
}

/** On-screen width for a label canvas of this aspect: constant text
 *  height, capped so the longest label stays a small chip. */
export function rangeLabelTargetPx(aspect: number): number {
  return Math.min(RANGE_LABEL_MAX_PX, RANGE_LABEL_HEIGHT_PX * aspect);
}

/** World width that projects to targetPx CSS pixels at this camera
 *  distance: px = W * viewportH / (2 * dist * tan(fov/2)). */
export function rangeLabelWorldWidth(targetPx: number, distToCamera: number,
                                     fovDeg: number, viewportH: number): number {
  return targetPx * 2 * distToCamera
    * Math.tan(fovDeg * Math.PI / 360) / Math.max(1, viewportH);
}

function makeRangeLabelSprite(label: string): THREE.Sprite {
  const font = 'bold 44px Georgia, serif';
  const padX = 18, height = 68;
  const cv = document.createElement('canvas');
  const g2 = cv.getContext('2d')!;
  g2.font = font;
  const textW = g2.measureText(label).width;
  cv.width = Math.ceil(textW) + padX * 2;
  cv.height = height;
  // Resizing the canvas reset the context: set everything again.
  g2.fillStyle = 'rgba(16,12,7,.85)'; g2.fillRect(0, 0, cv.width, height);
  g2.strokeStyle = '#c9a24b'; g2.lineWidth = 4;
  g2.strokeRect(2, 2, cv.width - 4, height - 4);
  g2.fillStyle = '#ffe9c9'; g2.font = font;
  g2.textAlign = 'center'; g2.textBaseline = 'middle';
  g2.fillText(label, cv.width / 2, height / 2 + 2);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: tex, depthTest: false, transparent: true }));
  sprite.renderOrder = 20;
  sprite.userData.rangeLabel = { textW, canvasW: cv.width, canvasH: height, padX };
  return sprite;
}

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

// General rally rings, one per side, created lazily in renderMen.
const generalRings: { a?: THREE.Line; b?: THREE.Line } = {};

export const baseMat = new THREE.Matrix4(), partMat = new THREE.Matrix4(), tmpMat = new THREE.Matrix4();

export const ZERO_MAT = new THREE.Matrix4().makeScale(0,0,0);

export function setPart(mesh: THREE.InstancedMesh, idx: number, lx:number,ly:number,lz:number,
                 rx=0,ry=0,rz=0,sx=1,sy=1,sz=1) {
  dummy.position.set(lx,ly,lz); dummy.rotation.set(rx,ry,rz); dummy.scale.set(sx,sy,sz);
  dummy.updateMatrix();
  tmpMat.multiplyMatrices(baseMat, dummy.matrix);
  mesh.setMatrixAt(idx, tmpMat);
}

// Dead men are frozen: facing captured at death (killSoldier), no bob/swing,
// static 'fall' pose geometry. The lazy freeze covers any death path that
// did not go through killSoldier, so a body can never start rotating with
// its unit. Riderless horses also freeze at the death POSITION (the rider
// may be flung away from it); there is no contract field for that, so the
// anchor is captured render-side the first frame the dead man is drawn.
const horseAnchors = new WeakMap<Soldier, { x: number; y: number; z: number }>();
// Flat [x,z,...] of the riderless horses actually drawn for the unit
// being rendered; feeds riderlessHorseCullSphere after the men loop.
const drawnHorsePts: number[] = [];
function deadFacingOf(m: Soldier): number {
  // Per-man: a rear-face man falls facing out of the rear face, not
  // frozen pointing the unit's way through his own square.
  if (m.deadFacing === undefined) m.deadFacing = m.facing ?? soldierFacing(m.unit, m);
  return m.deadFacing;
}

// Per-man visual facing, turned at a bounded rate toward its target
// (soldierFacing, or the opponent in contact): forming square rotates
// each man onto his face over ~1s instead of snapping, leaving square
// rotates him back, and an idle man's target is constant so he never
// twists. Clock is battleTime, so pause freezes the turn too. First
// sight of a man (battle start) starts him on target, no spin-up.
const visualFacing = new WeakMap<Soldier, { facing: number; at: number }>();
function smoothedFacing(m: Soldier, target: number): number {
  let v = visualFacing.get(m);
  // Before the battle (deployment) battleTime stays 0 while placeUnit
  // turns the regiment at once, so there is no turn to smooth: face the
  // new way now, or the drawn men keep the old facing all deployment.
  if (!v || G.battleTime < v.at || G.phase === 'deployment' || G.phase === 'briefing') {
    v = { facing: target, at: G.battleTime };
    visualFacing.set(m, v);
    return target;
  }
  const dt = G.battleTime - v.at;
  v.at = G.battleTime;
  v.facing = turnManFacingToward(v.facing, target, dt * 2.4);
  return v.facing;
}
function horseAnchorOf(m: Soldier): { x: number; y: number; z: number } {
  let a = horseAnchors.get(m);
  if (!a) { a = { x: m.x, y: m.y, z: m.z }; horseAnchors.set(m, a); }
  return a;
}

// Unit footprint ellipse rings (base/selection): geometry baked at the
// footprint size so the band thickness stays uniform; scaling a unit
// circle to an ellipse would stretch the band along the long axis and
// crush it front/back. Rebuilt only when the quantized size changes.
const RING_WHITE = new THREE.Color(0xffffff);
function ellipseRing(mesh: THREE.Mesh, rx: number, rz: number, thick: number) {
  const key = `${rx.toFixed(1)}|${rz.toFixed(1)}|${thick}`;
  if (mesh.userData.ellipseKey === key) return;
  mesh.userData.ellipseKey = key;
  const N = 64, pos = new Float32Array((N+1)*2*3), idx: number[] = [];
  for (let i = 0; i <= N; i++) {
    const a = i/N*Math.PI*2, c = Math.cos(a), s = Math.sin(a);
    pos.set([c*rx, s*rz, 0], i*6);
    pos.set([c*(rx-thick), s*(rz-thick), 0], i*6+3);
    if (i < N) { const a0 = i*2; idx.push(a0, a0+1, a0+2, a0+1, a0+3, a0+2); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(idx);
  mesh.geometry.dispose();
  mesh.geometry = geo;
  mesh.scale.set(1, 1, 1);
}

// ============================================================ melee contact poses
// Contact-rank pose split (MELEE_ANIMATION.md fix #2): when a foot unit
// is engaged, front-rank men fight with their weapon's attack set,
// second rank thrusts/braces, rear ranks wait in ready sway and step
// up as slots promote them. The phase-group meshes hold the main fight
// pose; variant/block/support/ready men draw in extra instanced meshes
// owned here (pose assignment only - positions still come from
// movement, roles from slot depth toward the nearest two enemies, so
// flank/rear/surrounded contact ranks fight on the threatened edge).
interface RoleMeshSet {
  alt: THREE.InstancedMesh; block: THREE.InstancedMesh;
  supportA: THREE.InstancedMesh; supportB: THREE.InstancedMesh;
  ready: THREE.InstancedMesh; litter: THREE.InstancedMesh;
}
const shieldLitterGeo = new THREE.BoxGeometry(.58, .8, .09);
const roleMeshes = new WeakMap<Unit, RoleMeshSet>();
const hash01 = (n: number) => { const v = Math.sin(n) * 43758.5453; return v - Math.floor(v); };
const tmpColor = new THREE.Color();

function ensureRoleMeshes(u: Unit, um: { aliveIms: THREE.InstancedMesh[]; kit: any }): RoleMeshSet | null {
  const parent = um.aliveIms[0]?.parent;
  if (!parent) return null;
  let set = roleMeshes.get(u);
  if (!set) {
    const make = () => {
      const im = new THREE.InstancedMesh(
        soldierGeometry(um.kit, 'stand'), um.aliveIms[0].material, Math.max(1, u.men.length));
      im.count = 0; im.frustumCulled = true;
      im.boundingSphere = new THREE.Sphere(new THREE.Vector3(u.x, 0, u.z), 90);
      im.castShadow = um.aliveIms[0].castShadow;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      for (let i = 0; i < u.men.length; i++) im.setColorAt(i, tmpColor.setRGB(1, 1, 1));
      parent.add(im);
      return im;
    };
    const litter = new THREE.InstancedMesh(shieldLitterGeo,
      new THREE.MeshLambertMaterial({ color: u.def.shieldColor }),
      Math.max(1, u.men.length));
    litter.count = 0; litter.frustumCulled = true;
    litter.boundingSphere = new THREE.Sphere(new THREE.Vector3(u.x, 0, u.z), 110);
    litter.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    parent.add(litter);
    set = { alt: make(), block: make(), supportA: make(), supportB: make(), ready: make(), litter };
    roleMeshes.set(u, set);
  }
  for (const im of Object.values(set)) if (im.parent !== parent) parent.add(im);
  return set;
}
// Front-rank kneel meshes (Lane H): 1700s line infantry front rank kneels
// through reload/present. One mesh per phase group so kneeling men keep
// their group's desync offset; men route here instead of aliveIms[g].
const kneelMeshes = new WeakMap<Unit, THREE.InstancedMesh[]>();
function ensureKneelMeshes(u: Unit, um: { aliveIms: THREE.InstancedMesh[] }): THREE.InstancedMesh[] | null {
  const parent = um.aliveIms[0]?.parent;
  if (!parent) return null;
  let set = kneelMeshes.get(u);
  if (!set) {
    set = [];
    for (let g = 0; g < PHASE_GROUPS; g++) {
      const im = new THREE.InstancedMesh(
        um.aliveIms[g].geometry, um.aliveIms[0].material, Math.max(1, u.men.length));
      im.count = 0; im.frustumCulled = false;
      im.castShadow = um.aliveIms[0].castShadow;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      for (let i = 0; i < u.men.length; i++) im.setColorAt(i, tmpColor.setRGB(1, 1, 1));
      parent.add(im);
      set.push(im);
    }
    kneelMeshes.set(u, set);
  }
  for (const im of set) if (im.parent !== parent) parent.add(im);
  return set;
}
function hideKneelMeshes(u: Unit) {
  const set = kneelMeshes.get(u);
  if (set) for (const im of set) { im.visible = false; im.count = 0; }
}
function hideRoleMeshes(u: Unit) {
  const set = roleMeshes.get(u);
  if (set) for (const [k, im] of Object.entries(set))
    if (k !== 'litter') { im.visible = false; im.count = 0; }
}

// Hit reactions: a casualty jump in the unit (charge impact, volley,
// grind) makes nearby front/support men flinch; a big jump knocks a
// fraction down and they get up over ~1.6 s (knockdownPitch).
interface HitEvent { cas: number; at: number; mag: number }
// Synced reactive combat (Ian Dec 23): per-unit contact clock anchors the
// first strike at contact; pair seeds pair a man with his nearest opponent
// so one strike drives that opponent's block/flinch/stagger/knockdown.
const contactSince = new WeakMap<Unit, number>();
const pairCache = new WeakMap<Soldier, { at: number; seed: number; dist: number }>();
const hitEvents = new WeakMap<Unit, HitEvent>();

// Death direction variety, captured the first frame a man is drawn
// dead: flung men fall along the fling, others back / face-down /
// side by hash, yaw jittered. Then frozen like every corpse.
interface FallVar { facing: number; pitch: number; roll: number }
const fallVars = new WeakMap<Soldier, FallVar>();
function fallVarOf(m: Soldier): FallVar {
  let v = fallVars.get(m);
  if (v) return v;
  const h = hash01(m.phase * 91.7 + m.unit.id * 13.1);
  const fling = Math.hypot(m.flingX, m.flingZ);
  if (fling > 0.5) {
    v = { facing: Math.atan2(m.flingX, -m.flingZ), pitch: -(.94 + h * .05), roll: (h - .5) * .5 };
  } else if (h < 0.5) {
    v = { facing: deadFacingOf(m) + (h - .25) * 1.1, pitch: .94 + h * .1, roll: (h - .25) * .4 };
  } else if (h < 0.8) {
    v = { facing: deadFacingOf(m) + (h - .65) * 1.4, pitch: -(.9 + h * .08), roll: (h - .65) * .5 };
  } else {
    // To one side: he twists as he goes and lands on his front. Flat on
    // his side, his musket stood straight up and he looked half upright.
    v = { facing: deadFacingOf(m) + (h < .9 ? -1 : 1) * 1.4 + (h - .9) * 2, pitch: -.96, roll: (h - .9) * 2 };
  }
  fallVars.set(m, v);
  return v;
}

// ============================================================ order overlays
// Attila footage feedback, replacing giant rings: (1) a thin ground line
// from each selected unit to its move/attack destination with a small
// destination footprint + facing tick, (2) small gold foot triangles on
// EVERY living man of every selected unit (Ian, Dec 24: a two-rank unit
// showed only half its triangles under the old front-rank band, which
// read as half the unit unselected). Pooled, module-local (no G
// contract change); re-parented to the battle group each frame so a new
// battle never inherits stale overlays.
const ORDER_LINE_CAP = 20;      // multi-select: one line per unit, capped
const ORDER_SEGMENTS = 128;     // terrain-hugging samples; room for every bend (#115)
const FOOTPRINT_POINTS = 40;
// Every-man markers: the pool must cover a whole-army multi-select at
// HUGE (2x) troop scale, not just front ranks - 8192 instances is a
// 512KB matrix buffer, allocated once.
const FOOT_MARKER_CAP = 8192;

/** Visit every living man of every selected unit, in selection order,
 *  up to `cap` markers; returns how many were visited. No rank,
 *  formation, or state filter: a selected man's triangle is the
 *  selection read, so rear ranks, square rear faces, wedge tails and
 *  routing men all count - only the dead and the escaped (gone from
 *  the map, #70) drop out. Pure (no THREE/G)
 *  so tests/select-markers.test.mjs drives the real function. */
export function visitSelectedFootMarkers(
  selected: readonly Unit[], cap: number,
  visit: (u: Unit, m: Soldier) => void): number {
  let n = 0;
  for (const u of selected) {
    if (u.state === 'escaped') continue;
    for (const m of u.men) {
      if (!m.alive) continue;
      if (n >= cap) return n;
      visit(u, m);
      n++;
    }
  }
  return n;
}

interface OrderLineEntry {
  line: THREE.Line; footprint: THREE.Line; tick: THREE.Line;
  mat: THREE.LineBasicMaterial;
}
let overlayGroup: THREE.Group | null = null;
const orderPool: OrderLineEntry[] = [];
let footMarkers: THREE.InstancedMesh | null = null;

function makeOverlayLine(points: number, mat: THREE.LineBasicMaterial): THREE.Line {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(points * 3), 3));
  const line = new THREE.Line(geo, mat);
  line.frustumCulled = false; line.renderOrder = 8; line.visible = false;
  return line;
}

function ensureOverlays(): THREE.Group {
  const parent = G.rangeRing?.parent ?? scene;
  if (!overlayGroup) {
    overlayGroup = new THREE.Group();
    overlayGroup.name = 'orderOverlays';
    for (let i = 0; i < ORDER_LINE_CAP; i++) {
      const mat = new THREE.LineBasicMaterial({
        color: 0xffffff, transparent: true, opacity: .6,
        depthTest: false, depthWrite: false });
      const entry: OrderLineEntry = {
        mat,
        line: makeOverlayLine(ORDER_SEGMENTS + 1, mat),
        footprint: makeOverlayLine(FOOTPRINT_POINTS + 1, mat),
        tick: makeOverlayLine(2, mat),
      };
      overlayGroup.add(entry.line, entry.footprint, entry.tick);
      orderPool.push(entry);
    }
    // Flat gold triangle, tip toward local -z (forward when rotated
    // y=-facing, same convention as the men).
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
      0, 0, -.62,  -.44, 0, .38,  .44, 0, .38 ]), 3));
    tri.setIndex([0, 1, 2]);
    tri.computeVertexNormals();
    footMarkers = new THREE.InstancedMesh(tri, new THREE.MeshBasicMaterial({
      color: 0xffc933, transparent: true, opacity: .95,
      side: THREE.DoubleSide, depthTest: false, depthWrite: false }), FOOT_MARKER_CAP);
    footMarkers.frustumCulled = false;
    footMarkers.renderOrder = 7;
    footMarkers.count = 0;
    overlayGroup.add(footMarkers);
  }
  if (overlayGroup.parent !== parent) parent.add(overlayGroup);
  return overlayGroup;
}

/** Points to draw for an order line (#115): start, every remaining
 *  bend, and the final spot, with long legs subdivided so the line
 *  hugs the terrain. Capped at maxPoints; a route with more bends
 *  than the cap keeps an even spread of bends and always the final
 *  spot. Pure so tests/move-line-route.test.mjs drives it directly. */
export function orderLinePoints(start: { x: number; z: number },
    route: readonly { x: number; z: number }[],
    maxPoints: number): { x: number; z: number }[] {
  if (!route.length) return [{ x: start.x, z: start.z }];
  if (route.length + 1 > maxPoints) {
    const out = [{ x: start.x, z: start.z }];
    for (let i = 1; i < maxPoints - 1; i++)
      out.push(route[Math.floor(i * route.length / (maxPoints - 1))]);
    out.push(route[route.length - 1]);
    return out;
  }
  const nodes = [{ x: start.x, z: start.z }, ...route];
  const legs = nodes.slice(1).map((p, i) =>
    Math.hypot(p.x - nodes[i].x, p.z - nodes[i].z));
  const segs = legs.map(() => 1);
  let budget = maxPoints - 1 - legs.length;
  while (budget-- > 0) {
    let best = 0;
    for (let i = 1; i < legs.length; i++)
      if (legs[i] / segs[i] > legs[best] / segs[best]) best = i;
    segs[best]++;
  }
  const out: { x: number; z: number }[] = [];
  for (let i = 0; i < legs.length; i++)
    for (let j = 0; j < segs[i]; j++) {
      const t = j / segs[i];
      out.push({ x: nodes[i].x + (nodes[i + 1].x - nodes[i].x) * t,
                 z: nodes[i].z + (nodes[i + 1].z - nodes[i].z) * t });
    }
  out.push(nodes[nodes.length - 1]);
  return out;
}

// Where a selected unit is headed, if anywhere: wall-walk waypoint first,
// then a move destination, then an attack/melee target. Null when idle,
// routing (orders are void), destroyed, or effectively arrived/in contact
// so the line clears itself on arrival and on halt/new orders. A move
// order draws its whole remaining route (#115): destX/destZ hold only
// the current waypoint, so the oval sat on the next bend and jumped at
// each bend; the route from orders.ts ends at the real final spot (the
// nearest reachable point when the ordered spot cannot be reached).
function orderDestination(u: Unit): { x: number; z: number; facing: number; attack: boolean; route: { x: number; z: number }[] } | null {
  if (u.state === 'routing' || u.state === 'destroyed' || u.state === 'escaped') return null;
  if (!aliveMen(u)) return null;
  const travel = (x: number, z: number) => Math.atan2(x - u.x, -(z - u.z));
  if (u.wallPath.length) {
    const wp = u.wallPath[0];
    if (Math.hypot(wp.x - u.x, wp.z - u.z) < 3) return null;
    return { x: wp.x, z: wp.z, facing: u.destFacing ?? travel(wp.x, wp.z), attack: false, route: [{ x: wp.x, z: wp.z }] };
  }
  if (u.order === 'move') {
    const route = remainingRouteFor(u);
    // Trust the route only while it still owns the destination: its
    // first point is the current waypoint, or the unit is holding for
    // its routed path (no destination yet, dest left at the unit). A
    // destination rewritten without a new route (combat burst-through)
    // falls back to the straight line below, never a stale final spot.
    if (route && route.points.length &&
        (u.hasDest
          ? Math.hypot(route.points[0].x - u.destX, route.points[0].z - u.destZ) < .01
          : Math.hypot(u.destX - u.x, u.destZ - u.z) < 3)) {
      const fin = route.final;
      if (route.points.length === 1 &&
          Math.hypot(fin.x - u.x, fin.z - u.z) < 3) return null;
      const prev = route.points.length > 1
        ? route.points[route.points.length - 2] : u;
      const facing = u.destFacing ?? (Math.hypot(fin.x - prev.x, fin.z - prev.z) > .01
        ? Math.atan2(fin.x - prev.x, -(fin.z - prev.z)) : travel(fin.x, fin.z));
      return { x: fin.x, z: fin.z, facing, attack: false, route: route.points };
    }
    if (u.hasDest) {
      if (Math.hypot(u.destX - u.x, u.destZ - u.z) < 3) return null;
      return { x: u.destX, z: u.destZ, facing: u.destFacing ?? travel(u.destX, u.destZ), attack: false, route: [{ x: u.destX, z: u.destZ }] };
    }
  }
  if ((u.order === 'attack' || u.order === 'melee') && u.target &&
      u.target.state !== 'destroyed' && u.target.state !== 'escaped' && aliveMen(u.target) > 0) {
    const t = u.target;
    // In contact / in range and shooting: no line through the fight.
    if (Math.hypot(t.x - u.x, t.z - u.z) < 7 || u.engaged) return null;
    return { x: t.x, z: t.z, facing: travel(t.x, t.z), attack: true, route: [{ x: t.x, z: t.z }] };
  }
  return null;
}

const overlaySelected: Unit[] = [];
function updateOrderOverlays() {
  ensureOverlays();
  const selected = overlaySelected; selected.length = 0;
  for (const u of G.selected) if (u.state !== 'escaped' && aliveMen(u) > 0 && unitVisible(u)) selected.push(u);
  // --- thin destination lines (capped, subtler as the selection grows)
  let shown = 0;
  const lineOpacity = selected.length > 6 ? .42 : .62;
  for (const u of selected) {
    if (shown >= ORDER_LINE_CAP) break;
    const dest = orderDestination(u);
    if (!dest) continue;
    const entry = orderPool[shown++];
    // Move: faction color lightened toward white. Attack: warm red, the
    // Attila order-line read. Both thin (1px line) and translucent.
    if (dest.attack) entry.mat.color.set(0xe4572e).lerp(RING_WHITE, .15);
    else entry.mat.color.set(u.side === 'a' ? G.scenario.colorA : G.scenario.colorB)
      .lerp(RING_WHITE, .38);
    entry.mat.opacity = lineOpacity;
    const lp = entry.line.geometry.attributes.position as THREE.BufferAttribute;
    const linePts = orderLinePoints({ x: u.x, z: u.z }, dest.route, ORDER_SEGMENTS + 1);
    for (let i = 0; i <= ORDER_SEGMENTS; i++) {
      const p = linePts[Math.min(i, linePts.length - 1)];
      lp.setXYZ(i, p.x, groundH(p.x, p.z) + .45, p.z);
    }
    lp.needsUpdate = true;
    entry.line.visible = true;
    // Destination footprint: ellipse at formation size (capped for attack
    // targets), turned to the ordered facing, plus a short facing tick
    // from its centre toward the front edge.
    const slots = formationSlots(u);
    let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
    for (const s of slots) {
      if (s.x < minX) minX = s.x; if (s.x > maxX) maxX = s.x;
      if (s.z < minZ) minZ = s.z; if (s.z > maxZ) maxZ = s.z;
    }
    let rx = Math.max(2.6, (maxX - minX) / 2 + .8);
    let rz = Math.max(2.4, (maxZ - minZ) / 2 + .9);
    if (dest.attack) { rx = Math.min(rx, 7); rz = Math.min(rz, 5); }
    const sin = Math.sin(dest.facing), cos = Math.cos(dest.facing);
    const cz = (minZ + maxZ) / 2;
    const fp = entry.footprint.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i <= FOOTPRINT_POINTS; i++) {
      const a = i / FOOTPRINT_POINTS * Math.PI * 2;
      const lx = Math.cos(a) * rx, lz = cz + Math.sin(a) * rz;
      const x = dest.x + lx * cos - lz * sin, z = dest.z + lx * sin + lz * cos; // +z rear
      fp.setXYZ(i, x, groundH(x, z) + .45, z);
    }
    fp.needsUpdate = true;
    entry.footprint.visible = true;
    const tickLen = rz + 2.2;
    const tx = dest.x + sin * tickLen, tz = dest.z - cos * tickLen;
    const tp = entry.tick.geometry.attributes.position as THREE.BufferAttribute;
    tp.setXYZ(0, dest.x, groundH(dest.x, dest.z) + .45, dest.z);
    tp.setXYZ(1, tx, groundH(tx, tz) + .45, tz);
    tp.needsUpdate = true;
    entry.tick.visible = true;
  }
  for (let i = shown; i < orderPool.length; i++) {
    orderPool[i].line.visible = false;
    orderPool[i].footprint.visible = false;
    orderPool[i].tick.visible = false;
  }
  // --- gold foot triangles: EVERY living man of every selected unit,
  // every rank and formation (visitSelectedFootMarkers). One instanced
  // draw for the whole selection; each triangle points the way its man
  // faces (square rear face points rearward, out of his face).
  if (footMarkers) {
    const scale = clamp(G.cam.dist / 165, .8, 1.9);
    let n = 0;
    visitSelectedFootMarkers(selected, FOOT_MARKER_CAP, (u, m) => {
      const at = crowdOn.get(u) ? drawnAt.get(m) ?? m : m; // under the man as drawn
      dummy.position.set(at.x, m.y + .16, at.z);
      dummy.rotation.set(0, -(m.facing ?? soldierFacing(u, m)), 0);
      dummy.scale.setScalar(scale * (u.def.mounted ? 1.35 : 1));
      dummy.updateMatrix();
      footMarkers!.setMatrixAt(n++, dummy.matrix);
    });
    footMarkers.count = n;
    footMarkers.visible = n > 0;
    if (n > 0) {
      const attr = footMarkers.instanceMatrix as THREE.BufferAttribute & {
        addUpdateRange?: (start: number, count: number) => void };
      if (attr.addUpdateRange) attr.addUpdateRange(0, n * 16);
      attr.needsUpdate = true;
    }
  }
}

// renderMen per-frame scratch (was: enemies array + sort, threats
// objects, roleCounts object per unit per frame).
const renderEnemies: Unit[] = [];
interface ThreatScratch { e: Unit; wx: number; wz: number; dirX: number; dirZ: number; maxProj: number; bearing: number }
const renderThreats: ThreatScratch[] = [];
const roleCounts = { alt: 0, block: 0, supportA: 0, supportB: 0, ready: 0 };
const kneelCounts = [0, 0, 0, 0]; // per phase group, reset per unit
const ROLE_KEYS = ['alt', 'block', 'supportA', 'supportB', 'ready'] as const;
const poseOpts: { role: 'fight'|'support'|'ready'; weapon: string; shield: boolean;
  formation: string; braced?: boolean; enemyMounted?: boolean; variant?: boolean; block?: boolean } =
  { role: 'fight', weapon: '', shield: false, formation: '' };
const roleSplitOn = new WeakMap<Unit, boolean>();
const litterOn = new WeakMap<Unit, boolean>();

/** Native fighters, and light foot of any army: are they in cover, and do they keep low? Looks
 *  only at enemies the player can see, so a crouch never gives one away. */
const lowState = new WeakMap<Unit, { at: number; low: boolean; cover: boolean }>();
function readLow(u: Unit): { low: boolean; cover: boolean } {
  const s = lowState.get(u) ?? { at: -99, low: false, cover: false };
  if (Math.abs(G.battleTime - s.at) < .5) return s;
  let near = Infinity;
  for (const e of G.units) if (e.side !== u.side && e.state !== 'destroyed' && e.state !== 'escaped' && unitVisible(e))
    near = Math.min(near, e.target === u && G.battleTime - e.lastFiredAt < 8 ? 0 : Math.hypot(e.x - u.x, e.z - u.z));
  s.at = G.battleTime; s.cover = concealAt(u.x, u.z) > .28; s.low = staysLow(s.low, s.cover, near);
  lowState.set(u, s);
  return s;
}

// Close-up soldiers (art/crowd.ts), one per unit, kept for the battle.
const crowds = new WeakMap<Unit, UnitCrowd>();
const crowdOn = new WeakMap<Unit, boolean>();
const crowdFrustum = new THREE.Frustum(), crowdView = new THREE.Matrix4(), crowdSphere = new THREE.Sphere();
const drawnAt = new WeakMap<Soldier, { x: number; z: number }>();
const manScene = { x: 0, y: 0, z: 0, face: 0, group: 0, slotZ: 0, pose: '', strike: -1, jolt: 0, lungeX: 0, lungeZ: 0,
  stance: undefined as Stance | undefined, kneel: false };
const lieScene = { facing: 0, pitch: 0, roll: 0, lift: 0 };

function setCullSphere(im: THREE.InstancedMesh, u: Unit, radius: number) {
  if (!im.boundingSphere)
    im.boundingSphere = new THREE.Sphere(new THREE.Vector3(), radius);
  im.boundingSphere.center.set(u.x, groundH(u.x, u.z) + 1, u.z);
  im.boundingSphere.radius = radius;
  im.frustumCulled = true;
}

// Last-known ghost markers (visibility.ts): a fading ground ring at
// the frozen last-seen position of a recently lost enemy. The men and
// banner hide; the ring is a memory, it never tracks the unseen unit.
const ghostRings = new Map<Unit, THREE.Mesh>();
let ghostWorld: THREE.Group | null = null;
const GHOST_PALE = new THREE.Color(0xe8e2d2);
function updateGhostMarker(u: Unit) {
  // Rings live in the battle worldGroup (removed wholesale on the
  // next startBattle), never the persistent scene: a ghost at battle
  // end must not leak into the next battle/menu. Drop stale entries
  // when the world is swapped.
  if (ghostWorld !== G.worldGroup) { ghostRings.clear(); ghostWorld = G.worldGroup; }
  const ghost = unitGhost(u);
  let ring = ghostRings.get(u);
  if (!ghost) { if (ring) ring.visible = false; return; }
  if (!ring) {
    ring = new THREE.Mesh(
      new THREE.RingGeometry(0.84, 1, 40),
      new THREE.MeshBasicMaterial({ color: 0xe8e2d2, transparent: true,
        opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2;
    ring.renderOrder = 6;
    ghostRings.set(u, ring);
    (G.worldGroup ?? scene).add(ring);
  }
  const r = Math.max(4, unitWidth(u) / 2 + 2);
  ring.scale.set(r, r, 1);
  ring.position.set(ghost.x, groundH(ghost.x, ghost.z) + 0.4, ghost.z);
  (ring.material as THREE.MeshBasicMaterial).color
    .set(u.side === 'a' ? G.scenario.colorA : G.scenario.colorB)
    .lerp(GHOST_PALE, 0.72);
  (ring.material as THREE.MeshBasicMaterial).opacity = ghost.alpha;
  ring.visible = true;
}

/** Non-battle gun dressing (deployment, menu backdrop, briefing):
 *  no sim tick runs there, so movement.ts never positions the gun
 *  groups and crews stood gunless while the pieces sat at the world
 *  origin. Dress each piece on its battery slot (9m spacing, same
 *  layout as crew slots and placeUnit) every frame in those phases;
 *  battle/results leave guns to movement (recoil, limbering). */
function dressGunsOutsideBattle(u: Unit, visible: boolean) {
  if (!u.def.artillery || !u.guns.length) return;
  u.guns.forEach((gun, gi) => {
    const w = slotWorld(u, { x: (gi - (u.guns.length - 1) / 2) * 9, z: 0 });
    gun.x = w.x; gun.z = w.z; gun.recoil = 0;
    gun.group.position.set(w.x,
      groundH(w.x, w.z) + Math.max(0, surfaceHAt(G.scenario.features, w.x, w.z)), w.z);
    gun.group.rotation.y = -u.facing;
    gun.group.visible = visible && aliveMen(u) > 2;
    gun.group.userData.dressed = true;
  });
}

// Render interpolation scratch (contracts/timestep.ts): prev-tick ->
// curr at the accumulator alpha, read-only w.r.t. sim state.
const interpScratch = { x: 0, y: 0, z: 0 };
// D29: banner-icon sprite refs cached per unit (keyed on banner
// identity, same pattern as movement.ts) for the render-side fade.
const iconRefCache = new WeakMap<Unit, {
  banner: THREE.Group; icon: THREE.Sprite | undefined;
}>();

export function renderMen() {
  if (!G.parts.torso) return;
  camera.updateMatrixWorld(); // the camera has just moved
  crowdFrustum.setFromProjectionMatrix(crowdView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const simOwnsGuns = G.phase === 'battle' || G.phase === 'results';
  // Banner/gun/physics meshes: positions are written by the tick;
  // interpolate the stored prev->curr pair (repeatable, no drift).
  for (const u of G.units) {
    if (u.banner && interpStoredPos(u.banner, interpScratch)) {
      u.banner.position.set(interpScratch.x, interpScratch.y, interpScratch.z);
      u.banner.rotation.y = interpStoredFacingOf(u.banner, u.banner.rotation.y);
    }
    // D29: icon fade/size follow the camera in the render path, not
    // only on sim ticks - zooming in while paused (inspecting the
    // siege gate) used to keep tactical-zoom icons large and opaque
    // over the men because movement.ts never ran to fade them.
    if (u.banner?.visible) {
      let refs = iconRefCache.get(u);
      if (!refs || refs.banner !== u.banner) {
        refs = { banner: u.banner,
          icon: u.banner.getObjectByName('bannerIcon') as THREE.Sprite | undefined };
        iconRefCache.set(u, refs);
      }
      const icon = refs.icon;
      if (icon) {
        const own = !!icon.userData.own;
        (icon.material as THREE.SpriteMaterial).opacity =
          bannerIconOpacity(own, G.cam.dist, u.onWall || u.climbed > 0);
        const worldW = bannerIconWorldW(G.cam.dist,
          icon.userData.iconScale as number || 1, G.flagMode === 'subtle');
        const bannerScale = u.banner.scale.x || 1;
        icon.scale.set(worldW / bannerScale, worldW * .7 / bannerScale, 1);
        icon.visible = true;
      }
    }
    if (simOwnsGuns) for (const gun of u.guns)
      if (interpStoredPos(gun.group, interpScratch))
        gun.group.position.set(interpScratch.x, interpScratch.y, interpScratch.z);
    // Escaped (#70): the sim tick stops updating this unit, so its
    // flag and guns would stay drawn at the edge forever. Hide them
    // here; living men are hidden below, earlier bodies stay.
    if (u.state === 'escaped') {
      if (u.banner) u.banner.visible = false;
      for (const gun of u.guns) gun.group.visible = false;
    }
  }
  for (const pb of G.physBodies)
    if (interpStoredPos(pb, interpScratch))
      pb.mesh.position.set(interpScratch.x, interpScratch.y, interpScratch.z);
  for (const u of G.units) {
    // Escaped (#70): living men leave the map with the unit, but
    // bodies of men who died earlier stay where they fell, so the
    // dead meshes follow plain visibility and only the living hide.
    const bodiesVisible = unitVisible(u);
    const visible = bodiesVisible && u.state !== 'escaped';
    if (!simOwnsGuns) dressGunsOutsideBattle(u, visible);
    updateGhostMarker(u);
    const um = G.unitMeshes.get(u.id);
    if (um) {
      // Per-soldier desync: men sit in PHASE_GROUPS instanced meshes by phase
      // group (units.assignPhaseGroups); group g gets the pose geometry a
      // g/PHASE_GROUPS cycle fraction ahead, so adjacent men are always at
      // least a quarter cycle apart in stride/chop/thrust/ramrod/gallop.
      // Animated poses cycle at their own frequency (matching art.ts
      // POSE_FREQ / gallop); aim/fire/stand/seated stay put - a volley line
      // fires together, standing men only sway (per-man, below).
      let pose: Pose = poseFor(u);
      // Charge state read: trot approach, burst posture inside 45 m,
      // grind (horse standing, rider fighting) once stopped in melee -
      // never gallop-in-place with a couched lance in a stationary blob.
      if (u.def.mounted && u.state !== 'routing') {
        if (u.engaged) pose = u.speedNow > 2.2 ? 'charge' : 'melee';
        else if (u.target && (u.order === 'attack' || u.order === 'melee') && u.speedNow > 3.4) {
          const td = Math.hypot(u.target.x - u.x, u.target.z - u.z);
          pose = td > 45 ? 'march' : 'charge';
        }
      }
      // Contact-rank split for engaged foot (see roleMeshes above).
      const shield = u.def.shieldType !== 'none';
      const braced = u.speedNow < .55;
      const enemies = renderEnemies; enemies.length = 0;
      // Distance LOD (engine-lod.ts): the contact-rank role split is
      // melee readability detail; past the profile distance the unit
      // draws in its phase-group meshes only (up to 5 fewer draw
      // calls per engaged unit). Render-only, hysteresis-gated.
      const profile = qualityProfile(G.quality);
      const camDistU = Math.hypot(u.x - camera.position.x, u.z - camera.position.z);
      const splitOn = lodGate(roleSplitOn.get(u) || false, camDistU, profile.roleSplitDist);
      roleSplitOn.set(u, splitOn);
      // Mounted units always collect enemies (synced rider strike +
      // contact clock); foot only inside the LOD split distance.
      if (((splitOn && !u.def.mounted) || u.def.mounted) && u.engaged && u.state !== 'routing' && visible) {
        for (const e of G.units) {
          if (e.side === u.side || e.state === 'destroyed' || e.state === 'escaped') continue;
          if (!aliveMen(e)) continue;
          const d = Math.hypot(e.x - u.x, e.z - u.z);
          if (d > 34) continue;
          enemies.push(e);
        }
        enemies.sort((x, y) => Math.hypot(x.x-u.x, x.z-u.z) - Math.hypot(y.x-u.x, y.z-u.z));
        enemies.length = Math.min(2, enemies.length); // surrounded: two threatened edges
      }
      const contactSplit = enemies.length > 0 && !u.def.mounted;
      if (u.engaged && enemies.length) { if (!contactSince.has(u)) contactSince.set(u, G.battleTime); }
      else contactSince.delete(u);
      const enemyMounted = enemies.some(e => e.def.mounted);
      poseOpts.role = 'fight'; poseOpts.weapon = u.def.weapon; poseOpts.shield = shield;
      poseOpts.formation = u.formation; poseOpts.braced = braced;
      poseOpts.enemyMounted = enemyMounted; poseOpts.variant = false; poseOpts.block = false;
      const fightPose = meleePoseFor(poseOpts) as Pose;
      if (contactSplit) pose = fightPose;
      // Stride match (lane N): gallop leg cycle must cover ground at
      // gallop speed. Old w=9 (1.43 Hz) at 8.3 m/s implied a 5.8 m
      // stride - legs in slow motion, a big part of 'far too slow'.
      // Charge w=14 (2.23 Hz) at 10.8 m/s = 4.8 m extended stride;
      // mounted march (canter 5.1 / gallop approach) w=11 vs foot 7.5.
      const cycleW = pose === 'rout' ? 11 : pose === 'melee' ? 7 : pose === 'thrust' ? 6
        : pose === 'charge' ? 14 : pose === 'march' ? (u.def.mounted ? 11 : 7.5) : 0;
      const phaseBucket = cycleW ? Math.floor(G.battleTime * cycleW / (Math.PI*2) * PHASE_GROUPS) % PHASE_GROUPS : 0;
      // Reload-cycle poses (Lane H): geometry phase is progress on the
      // unit's actual reload timer (u.reload/u.reloadTotal, so pause and
      // speedMul scale it for free), offset per phase group so neighbours
      // never drill in lockstep. Mounted missile troops keep the legacy
      // seated aim - no grounded-butt drill from the saddle.
      const reloadVariant = !u.def.mounted && (pose === 'reload' || pose === 'aim' || pose === 'fire')
        ? reloadVariantFor(u.def.missile, u.def.artillery) : 'none';
      const reloadPoseActive = reloadVariant !== 'none';
      const groupPhase = (g: number) => pose === 'reload'
        ? manProgress(u.reload, u.reloadTotal, g, reloadVariant)
        : pose === 'fire' ? Math.max(0, Math.min(1, (G.battleTime - u.volleyAt) / .45)) : 0;
      const reloadBucket = reloadPoseActive
        ? Math.floor(groupPhase(0) * (pose === 'fire' ? 10 : 40)) : 0;
      const low = um.kit.dress || (isLightGunFoot(u) && u.formation === 'loose') ? readLow(u) : null;
      const poseKey = pose + ':' + phaseBucket + ':' + reloadVariant + ':' + reloadBucket
        + (low ? `:${+low.low}${+low.cover}` : '');
      if (poseKey !== um.pose) { um.pose = poseKey;
        for (let g = 0; g < PHASE_GROUPS; g++)
          um.aliveIms[g].geometry = reloadPoseActive
            ? soldierGeometry(um.kit, pose, groupPhase(g),
                { reloadVariant, crewRole: g, kneel: !!low && (!!um.kit.dress || low.low) && kneelsToFire(g, low.cover) })
            : soldierGeometry(um.kit, pose, ((phaseBucket + g) % PHASE_GROUPS) / PHASE_GROUPS);
        if (low && !reloadPoseActive) for (let g = 0; g < PHASE_GROUPS; g++) {
          const stance = um.kit.dress || (low.low && pose === 'stand') ? stanceFor(pose, g, low.low) : undefined;
          if (stance) um.aliveIms[g].geometry = soldierGeometry(um.kit, pose,
            ((phaseBucket + g) % PHASE_GROUPS) / PHASE_GROUPS, { stance });
        }
        const kneelSet = kneelMeshes.get(u);
        if (kneelSet && reloadPoseActive) for (let g = 0; g < PHASE_GROUPS; g++)
          kneelSet[g].geometry = soldierGeometry(um.kit, pose, groupPhase(g),
            { reloadVariant, kneel: true, crewRole: g });
      }
      const kneeling = visible && reloadPoseActive && kneelsFrontRank(reloadVariant, u.formation, 0) && !contactSplit;
      for (const im of um.aliveIms) im.visible = visible;
      um.deadIm.visible = bodiesVisible;
      if (um.deadHorseIm) um.deadHorseIm.visible = bodiesVisible;
      if (bodiesVisible) {
        const w = unitWidth(u);
        const aliveR = unitCullRadius(w, false), deadR = unitCullRadius(w, true);
        for (const im of um.aliveIms) setCullSphere(im, u, aliveR);
        setCullSphere(um.deadIm, u, deadR);
        // deadHorseIm cull sphere is set from the drawn horses after
        // the men loop (below), NOT from the unit centre: the unit
        // charges on and leaves dead horses behind, and a unit-centred
        // sphere culled their bodies when zoomed in on them while the
        // shadow pass still cast them (shadow horses, no bodies).
      }
      if (!visible || !contactSplit) hideRoleMeshes(u);
      if (!visible || !kneeling) hideKneelMeshes(u);
      if (!visible) { const rs = roleMeshes.get(u); if (rs) rs.litter.visible = false;
        const c = crowds.get(u); if (c) c.mesh.visible = false; }
      if (bodiesVisible) {
        const moving2 = u.speedNow > .25;
        // 'point' included: a stationary schiltron's levelled pikes
        // sway/breathe per man instead of freezing as one statue.
        const idle = !moving2 && (pose === 'stand' || pose === 'seated' || pose === 'point');
        const scale = u.def.general ? 1.38 : 1.3;
        // hit-event tracking for flinch / knockdown
        let hit = hitEvents.get(u);
        if (!hit) { hit = { cas: u.casualties, at: -99, mag: 0 }; hitEvents.set(u, hit); }
        if (u.casualties > hit.cas) {
          hit.mag = u.casualties - hit.cas; hit.cas = u.casualties; hit.at = G.battleTime;
        }
        const hitAge = G.battleTime - hit.at;
        // role-mesh setup
        const roles = contactSplit ? ensureRoleMeshes(u, um) : null;
        roleCounts.alt = roleCounts.block = roleCounts.supportA =
          roleCounts.supportB = roleCounts.ready = 0;
        drawnHorsePts.length = 0;
        // Dead/riderless compaction (#26): corpses and loose horses are
        // packed into the front slots of deadIm/deadHorseIm and the
        // meshes' count is set to the packed total below, so the GPU
        // never processes a living man's zero-scaled corpse instance
        // (~2.45M invisible triangles at battle start). Each packed
        // slot keeps the man's own matrix and per-man tint. The tint
        // is read from his alive-mesh slot (same tint, never rewritten)
        // rather than his dead-mesh roster slot, which packing itself
        // overwrites - reading that would corrupt later corpses.
        let deadCount = 0, horseCount = 0;
        kneelCounts[0] = kneelCounts[1] = kneelCounts[2] = kneelCounts[3] = 0;
        const kneelSet = kneeling ? ensureKneelMeshes(u, um) : null;
        if (kneelSet) for (let g = 0; g < PHASE_GROUPS; g++)
          kneelSet[g].geometry = soldierGeometry(um.kit, pose, groupPhase(g),
            { reloadVariant, kneel: true, crewRole: g });
        poseOpts.role = 'fight'; poseOpts.variant = true; poseOpts.block = false;
        const variantPose = meleePoseFor(poseOpts) as Pose;
        // Close up, every man moves on his own (art/crowd.ts). The shared
        // poses below are still worked out: they are what a far unit shows.
        crowdSphere.center.set(u.x, groundH(u.x, u.z), u.z); crowdSphere.radius = unitWidth(u) / 2 + 14;
        const crowdNow = visible && lodGate(crowdOn.get(u) || false, camDistU, profile.soldierMotionDist)
          && crowdFrustum.intersectsSphere(crowdSphere); // off screen: no work
        let crowd = crowdNow ? crowds.get(u) : undefined;
        const drillWith = u.def.mounted ? 'none' : reloadVariantFor(u.def.missile, u.def.artillery);
        if (crowdNow && !crowd) {
          crowd = new UnitCrowd(um.kit, drillWith, um.aliveIms[0].material as THREE.Material,
            u.men.length, u.id, groundH, um.aliveIms[0].castShadow);
          crowds.set(u, crowd); um.aliveIms[0].parent!.add(crowd.mesh);
        }
        if (crowdNow !== crowdOn.get(u)) {
          crowdOn.set(u, crowdNow);
          for (const im of um.aliveIms) showShared(im, !crowdNow);
          const far = crowds.get(u); if (far) far.mesh.visible = crowdNow;
        }
        if (roles) for (const k of ROLE_KEYS) showShared(roles[k], !crowdNow);
        if (kneelSet) for (const im of kneelSet) showShared(im, !crowdNow);
        const rolePose = { alt: '', block: '', supportA: '', supportB: '', ready: 'idle' };
        if (crowd && roles) {
          rolePose.alt = variantPose;
          poseOpts.role = 'fight'; poseOpts.variant = false; poseOpts.block = true;
          rolePose.block = meleePoseFor(poseOpts);
          poseOpts.role = 'support'; poseOpts.block = false;
          rolePose.supportA = rolePose.supportB = meleePoseFor(poseOpts);
        }
        crowd?.begin({ time: G.battleTime - (G.phase === 'battle' ? (1 - getInterpAlpha()) * FIXED_DT : 0),
          pose, mounted: !!u.def.mounted, variant: drillWith,
          formation: u.formation, routing: u.state === 'routing', engaged: u.engaged,
          square: isPerimeterFormation(u.formation) && u.state !== 'routing', onWall: u.onWall || u.climbed > 0,
          charging: u.engaged || (pose === 'charge' && !!u.target && (u.order === 'attack' || u.order === 'melee')),
          reload: u.reload, reloadTotal: u.reloadTotal, volleyAt: u.volleyAt, scale });
        if (roles) {
          const bucketFor = (w: number) =>
            Math.floor(G.battleTime * w / (Math.PI*2) * PHASE_GROUPS) % PHASE_GROUPS;
          roles.alt.geometry = soldierGeometry(um.kit, variantPose,
            bucketFor(variantPose === 'thrust' ? 6 : 7) / PHASE_GROUPS);
          poseOpts.role = 'fight'; poseOpts.variant = false; poseOpts.block = true;
          roles.block.geometry = soldierGeometry(um.kit, meleePoseFor(poseOpts) as Pose);
          poseOpts.role = 'support'; poseOpts.block = false;
          const supportPose = meleePoseFor(poseOpts) as Pose;
          const sb = bucketFor(supportPose === 'thrust' ? 6 : 7);
          roles.supportA.geometry = soldierGeometry(um.kit, supportPose, sb / PHASE_GROUPS);
          roles.supportB.geometry = soldierGeometry(um.kit, supportPose,
            ((sb + 2) % PHASE_GROUPS) / PHASE_GROUPS); // half-cycle offset: no chorus
          poseOpts.role = 'ready';
          roles.ready.geometry = soldierGeometry(um.kit, meleePoseFor(poseOpts) as Pose,
            bucketFor(1.7) / PHASE_GROUPS);
        }
        // enemy direction in unit-local slot space + contact edge per enemy
        const rankGap = u.formation === 'loose' ? 2.4
          : u.formation === 'shieldwall' || u.formation === 'testudo' ? .95 : 1.15;
        const threats = renderThreats;
        for (let ti = 0; ti < enemies.length; ti++) {
          const e = enemies[ti];
          const dx = e.x - u.x, dz = e.z - u.z, d = Math.hypot(dx, dz) || 1;
          const wx = dx / d, wz = dz / d;
          const cos = Math.cos(u.facing), sin = Math.sin(u.facing);
          // local axes: +x right, +z rear, so frontal enemy dir = (0,-1)
          const dirX = wx * cos + wz * sin, dirZ = -wx * sin + wz * cos;
          let maxProj = -Infinity;
          for (const m of u.men) if (m.alive)
            maxProj = Math.max(maxProj, m.slotX * dirX + m.slotZ * dirZ);
          let t = threats[ti];
          if (!t) { t = { e, wx, wz, dirX, dirZ, maxProj, bearing: 0 }; threats[ti] = t; }
          t.e = e; t.wx = wx; t.wz = wz; t.dirX = dirX; t.dirZ = dirZ;
          t.maxProj = maxProj; t.bearing = Math.atan2(dx, -dz);
        }
        threats.length = enemies.length;
        // Individual FAW aim: men bend toward the fire target inside
        // the firing arc; the formation anchor/facing/slots do not
        // move (Ian). Outside the arc there is no aim bend and no
        // fire (combat hold) - men keep facing the ordered way.
        let aimOffset = 0;
        if (u.def.missile && !u.def.artillery && u.fireAtWill
            && !u.meleeMode && !u.engaged
            && (pose === 'aim' || pose === 'fire')
            && !isPerimeterFormation(u.formation)) {
          const ftId = peekCommandState(u)?.fireTargetId;
          const ft = (u.order === 'attack' ? u.target : null)
            ?? (ftId != null ? G.units.find(e => e.id === ftId) : null);
          if (ft) aimOffset = fawAimOffset(u.facing,
            Math.atan2(ft.x - u.x, -(ft.z - u.z)),
            BEHAVIOR.fireArc) ?? 0;
        }
        u.men.forEach((m, i) => {
          const g = um.aliveGroupOf[i], slot = um.aliveIndexOf[i];
          if (m.alive) {
            const ph = G.battleTime * (cycleW || 7.5) + g * (Math.PI*2 / PHASE_GROUPS);
            let bob = moving2 ? Math.abs(Math.sin(ph))*.09
              : idle ? Math.sin(G.battleTime*1.3 + m.phase)*.012 : 0;
            let swayRoll = idle ? Math.sin(G.battleTime*1.3 + m.phase)*.022 : 0;
            let swayPitch = idle ? Math.sin(G.battleTime*.9 + m.phase*1.7)*.016
              : moving2 ? Math.sin(ph)*.045 : 0;
            const yawJitter = (moving2 || idle) ? Math.sin(m.phase*3.1)*.04
              : pose === 'reload' ? Math.sin(m.phase*3.1)*.03 : 0;
            // His own facing: outward from his face on a square/
            // schiltron perimeter (models, weapons and shields are one
            // baked geometry, so this yaw turns all three), unit facing
            // elsewhere. Contact may bend it toward the opponent below.
            const baseFacing = soldierFacing(u, m);
            const perimeter = isPerimeterFormation(u.formation) && u.state !== 'routing';
            // aimOffset is per-man only: slots/footprint unchanged.
            let targetFacing = baseFacing + aimOffset;
            let yaw = -baseFacing + yawJitter;
            let offX = 0, offZ = 0, jolt = 0, strike = -1;
            let dest: THREE.InstancedMesh | null = null;
            let destKey: keyof typeof roleCounts | null = null;
            if (roles && threats.length) {
              // rank from the nearest threatened edge (surrounded: best of two)
              let bestRank = Infinity, threat = threats[0];
              for (const t of threats) {
                const rank = contactRank(
                  contactDepth(m.slotX, m.slotZ, t.dirX, t.dirZ, t.maxProj), rankGap);
                if (rank < bestRank) { bestRank = rank; threat = t; }
              }
              let role = contactRole({ rank: bestRank, formation: u.formation, weapon: u.def.weapon }); // pike ranks 2-4 present points
              if (perimeter) {
                // Only the face that can bear on an enemy fights him:
                // dot(outward, to-enemy) > .35 picks that face plus its
                // diagonal corners. The other faces hold ready, facing
                // out - they do not all turn/lunge at one threat.
                let bestDot = .35, faceThreat: typeof threat | null = null;
                for (const t of threats) {
                  const dot = Math.sin(baseFacing) * t.wx - Math.cos(baseFacing) * t.wz;
                  if (dot > bestDot) { bestDot = dot; faceThreat = t; }
                }
                if (faceThreat) threat = faceThreat; else role = 'ready';
              }
              const h1 = hash01(m.phase * 12.9898 + u.id * 7.7);
              const h2 = hash01(m.phase * 78.233 + u.id * 3.1);
              // Synced reactive: pair with nearest opponent man (cached
              // 4 Hz), shared strike clock anchored at unit contact.
              // This man both strikes (lunge on his phase) and reacts to
              // his opponent's strike (block/flinch/stagger/knockdown
              // landing on the opponent's strike frame, offset half a
              // cycle so exchanges alternate instead of mirroring).
              let pair = pairCache.get(m);
              if (!pair || G.battleTime - pair.at > .25) {
                let bestD = 1e9, bestSeed = m.renderIdx * 31 + u.id;
                for (const em of threat.e.men) {
                  if (!em.alive) continue;
                  const d = (em.x - m.x) ** 2 + (em.z - m.z) ** 2;
                  if (d < bestD) { bestD = d; bestSeed = m.renderIdx * 131 + em.renderIdx * 17; }
                }
                pair = { at: G.battleTime, seed: bestSeed, dist: Math.sqrt(bestD) };
                pairCache.set(m, pair);
              }
              const contactAt = contactSince.get(u) ?? G.battleTime;
              const inReach = pair.dist < 4.2;
              const mine = strikeCycle({ pairSeed: pair.seed, time: G.battleTime,
                contactAt, shield, braced });
              const theirs = strikeCycle({ pairSeed: pair.seed + 5000,
                time: G.battleTime, contactAt: contactAt + .8,
                shield, braced, attackerMounted: enemyMounted,
                attackerCharging: enemyMounted && threat.e.speedNow > 3.4 });
              const reacting = role !== 'ready' && inReach && theirs.reactionPhase > 0 && theirs.reactionPhase < 1;
              const blocking = role === 'fight' && reacting && theirs.reaction === 'block';
              let knock = 0;
              if (reacting && theirs.reaction === 'knockdown')
                knock = knockdownPitch(theirs.reactionPhase * 1.6);
              // charge-impact casualty jump: matched knockdown wave, major
              // impacts only (matchedKillAnimation gate)
              if (hitAge < 1.6 && role !== 'ready' &&
                  matchedKillAnimation({ chargeImpact: enemyMounted, casualtyJump: hit.mag }) &&
                  hash01(m.phase * 39.7 + hit.cas) <
                    Math.min(.5, hit.mag / Math.max(8, aliveMen(u)) * 2.2))
                knock = Math.max(knock, knockdownPitch(hitAge));
              const reactiveFlinch = reacting && (theirs.reaction === 'flinch' || theirs.reaction === 'stagger')
                ? (theirs.reaction === 'stagger' ? .34 : .2) *
                  Math.sin(Math.min(1, theirs.reactionPhase) * Math.PI) : 0;
              const hitFlinch = hitAge < .35 && hit.mag >= 1 && role !== 'ready' &&
                hash01(m.phase * 17.3 + hit.cas * 2.7) < .4
                ? .22 * (1 - hitAge / .35) : 0;
              const flinch = Math.max(reactiveFlinch, hitFlinch);
              (m as any)._strike = mine;
              // Face the opponent from his own face: bend outward
              // facing toward the threat bearing (clamped, so a corner
              // man still covers his diagonal), never reset to the unit
              // facing. A perimeter face with no bearing enemy holds
              // ready facing straight out. Lunge along that facing.
              const yawBlend = role === 'fight' ? .8 : role === 'support' ? .45 : .15;
              targetFacing = perimeter && role === 'ready' ? baseFacing
                : baseFacing + clamp(angDiff(threat.bearing, baseFacing), -.55, .55) * yawBlend;
              m.pose = knock > 0 ? 'knockdown' : blocking ? 'block' : role;
              m.poseT = G.battleTime;
              const strikePulse = mine.striking ? Math.sin((mine.phase - .38) / .2 * Math.PI) : 0;
              const lunge = knock > 0 ? 0
                : role === 'fight' ? .12 + .3 * strikePulse - flinch * .5
                : role === 'support' ? .08 + .12 * strikePulse : 0;
              offX = Math.sin(targetFacing) * lunge;
              offZ = -Math.cos(targetFacing) * lunge;
              // Edge-first wavering: edge men shed backward before the
              // unit state flips (pose flag for movement to take over).
              if (!perimeter && u.state === 'wavering' && role !== 'fight' &&
                  Math.abs(m.slotX) > unitWidth(u) * .38 &&
                  hash01(m.phase * 61.7 + u.id) < .35) {
                offX -= threat.wx * .9; offZ -= threat.wz * .9;
                m.pose = 'runner';
                yaw += Math.PI * .55; // turning away
              }
              jolt = knock + flinch;
              if (inReach && knock === 0 && role !== 'ready') strike = mine.phase;
              swayPitch += knock + flinch +
                (role === 'fight' ? Math.sin(ph) * .05
                  : role === 'ready' ? Math.sin(G.battleTime * .9 + m.phase * 1.7) * .02 : 0);
              if (role === 'ready') {
                bob = Math.sin(G.battleTime * 1.3 + m.phase) * .012;
                swayRoll = Math.sin(G.battleTime * 1.3 + m.phase) * .022;
              }
              if (knock > 0 || blocking) { dest = roles.block; destKey = 'block'; }
              else if (role === 'fight' && variantPose !== fightPose && h2 < .45) {
                dest = roles.alt; destKey = 'alt';
              } else if (role === 'support') {
                destKey = h2 < .5 ? 'supportA' : 'supportB';
                dest = roles[destKey];
              } else if (role === 'ready') { dest = roles.ready; destKey = 'ready'; }
            }
            // Per-man facing contract (core Soldier.facing): publish
            // the smoothed visual facing every frame (combat freezes
            // it as deadFacing, foot markers read it), in and out of
            // contact alike.
            m.facing = smoothedFacing(m, targetFacing);
            yaw = -m.facing + (roles ? Math.sin(m.phase * 3.1) * .05 : yawJitter);
            if (!roles && !u.def.mounted) m.pose = undefined;
            let kneelDest: THREE.InstancedMesh | null = null;
            if (kneelSet && !dest && kneelsFrontRank(reloadVariant, u.formation, m.slotZ))
              kneelDest = kneelSet[g];
            // Mounted synced strike: charge animates THROUGH contact -
            // gallop/charge pose held while moving, rider strike pulse
            // (pitch + lunge along facing) on the shared cycle, immediate
            // first strike at contact. Stopped cavalry keeps striking.
            if (u.def.mounted && u.engaged && enemies.length) {
              const cyc = strikeCycle({ pairSeed: m.renderIdx * 131 + enemies[0].id * 17,
                time: G.battleTime, contactAt: contactSince.get(u) ?? G.battleTime,
                attackerMounted: true, attackerCharging: u.speedNow > 3.4 });
              const pulse = cyc.striking ? Math.sin((cyc.phase - .38) / .2 * Math.PI) : 0;
              const fx = Math.sin(u.facing), fz = -Math.cos(u.facing);
              offX += fx * .34 * pulse; offZ += fz * .34 * pulse;
              jolt = -.12 * pulse; strike = m.slotZ < 3 ? cyc.phase : -1; // the rear waits for room
              swayPitch += -.16 * pulse + (u.speedNow > 2.2 ? Math.sin(ph) * .03 : 0);
              m.pose = u.speedNow > 2.2 ? 'charge-strike' : 'melee-strike';
              m.poseT = G.battleTime;
            }
            interpPos(m, m.x, m.y, m.z, interpScratch);
            if (crowd) {
              const c = manScene;
              c.x = interpScratch.x; c.y = interpScratch.y; c.z = interpScratch.z; c.face = m.facing;
              c.group = g; c.slotZ = m.slotZ; c.pose = destKey ? rolePose[destKey] : pose;
              c.strike = strike; c.jolt = jolt; c.lungeX = offX; c.lungeZ = offZ;
              ({ stance: c.stance, kneel: c.kneel } = um.aliveIms[g].geometry.userData as { stance?: Stance; kneel: boolean });
              crowd.man(i, c, um.aliveIms[g].instanceColor, slot);
              if (!drawnAt.has(m)) drawnAt.set(m, crowd.shown(i)!);
            }
            dummy.position.set(interpScratch.x + offX, interpScratch.y + bob, interpScratch.z + offZ);
            dummy.rotation.set(swayPitch, yaw, swayRoll, 'YXZ');
            dummy.scale.setScalar(scale);
            dummy.updateMatrix();
            if ((dest && destKey) || kneelDest) {
              const target = kneelDest ?? dest!;
              const idx = kneelDest ? kneelCounts[g]++ : roleCounts[destKey!]++;
              target.setMatrixAt(idx, dummy.matrix);
              const src = um.aliveIms[g].instanceColor;
              if (src) target.setColorAt(idx, tmpColor.setRGB(
                src.array[slot*3], src.array[slot*3+1], src.array[slot*3+2]));
              um.aliveIms[g].setMatrixAt(slot, ZERO_MAT);
            } else {
              um.aliveIms[g].setMatrixAt(slot, dummy.matrix);
            }
            // Living: no dead/horse instance at all (compaction above).
          } else {
            // Frozen body with death-direction variety (fallVarOf):
            // flung men fall along the fling, others back/face/side.
            // Mounted riders topple sideways off the horse.
            const fv = fallVarOf(m);
            const facing = u.def.mounted ? deadFacingOf(m) : fv.facing;
            const side = u.def.mounted ? .85 * m.deadT : 0;
            interpPos(m, m.x, m.y, m.z, interpScratch);
            const pitch = u.def.mounted ? -Math.PI/2 * .94 : fv.pitch * Math.PI/2;
            dummy.rotation.set(pitch * m.deadT, -facing, fv.roll * m.deadT, 'YXZ');
            const lift = .2;
            dummy.position.set(
              interpScratch.x + Math.cos(facing) * side,
              interpScratch.y + lift * m.deadT,
              interpScratch.z + Math.sin(facing) * side);
            dummy.scale.setScalar(scale);
            dummy.updateMatrix();
            lieScene.facing = facing; lieScene.pitch = pitch; lieScene.roll = fv.roll; lieScene.lift = lift;
            // Close up he is still going down: the still body waits its turn.
            if (crowd?.falling(i, interpScratch.x, interpScratch.y, interpScratch.z,
                lieScene, m.deadT, um.aliveIms[g].instanceColor, slot)) dummy.matrix.copy(ZERO_MAT);
            const deadSlot = deadCount++;
            um.deadIm.setMatrixAt(deadSlot, dummy.matrix);
            const deadCol = um.deadIm.instanceColor;
            const aliveCol = um.aliveIms[g].instanceColor;
            if (deadCol && aliveCol) deadCol.setXYZ(deadSlot,
              aliveCol.getX(slot), aliveCol.getY(slot), aliveCol.getZ(slot));
            um.aliveIms[g].setMatrixAt(slot, ZERO_MAT);
            if (um.deadHorseIm) {
              const rh = riderlessHorse(m);
              if (rh?.gone || (!rh && u.dismounted)) {
                // Despawned / cap-refused / led away: draw nothing.
                // No anchor fallback, or the horse reappears standing
                // at the corpse (and casts its shadow) forever.
              } else {
                if (rh) {
                  dummy.position.set(rh.x, groundH(rh.x, rh.z), rh.z);
                  dummy.rotation.set(0, -rh.heading, 0, 'YXZ');
                } else { // rider still falling: horse stands at body
                  const a = horseAnchorOf(m);
                  dummy.position.set(a.x, a.y, a.z);
                  dummy.rotation.set(0, -deadFacingOf(m), 0, 'YXZ');
                }
                dummy.scale.setScalar(scale);
                dummy.updateMatrix();
                const horseSlot = horseCount++;
                um.deadHorseIm.setMatrixAt(horseSlot, dummy.matrix);
                const horseCol = um.deadHorseIm.instanceColor;
                const aliveCol2 = um.aliveIms[g].instanceColor;
                if (horseCol && aliveCol2) horseCol.setXYZ(horseSlot,
                  aliveCol2.getX(slot), aliveCol2.getY(slot),
                  aliveCol2.getZ(slot));
                drawnHorsePts.push(dummy.position.x, dummy.position.z);
              }
            }
          }
        });
        if (crowd) { crowd.end(); setCullSphere(crowd.mesh, u, unitCullRadius(unitWidth(u), false)); }
        // Dropped-shield litter where shield men fell (Attila eval):
        // cheap instanced shields marking where the fight travelled.
        const litterVisible = lodGate(litterOn.get(u) || false, camDistU, profile.litterDist);
        litterOn.set(u, litterVisible);
        const litterSet = litterVisible && u.def.shieldType !== 'none'
          ? ensureRoleMeshes(u, um) : null;
        if (!litterVisible) {
          const rs = roleMeshes.get(u);
          if (rs) { rs.litter.visible = false; rs.litter.count = 0; }
        }
        if (litterSet) {
          let ln = 0;
          for (const m of u.men) {
            if (m.alive || hash01(m.phase * 53.3 + u.id) > .7) continue;
            dummy.position.set(m.x + Math.sin(m.phase * 9) * .5,
              groundH(m.x, m.z) + .07, m.z + Math.cos(m.phase * 7) * .5);
            dummy.rotation.set(-Math.PI/2 + (hash01(m.phase * 31) - .5) * .5,
              m.phase * 3, 0, 'YXZ');
            dummy.scale.setScalar(scale);
            dummy.updateMatrix();
            litterSet.litter.setMatrixAt(ln++, dummy.matrix);
          }
          litterSet.litter.count = ln;
          litterSet.litter.visible = ln > 0;
          if (ln > 0) setCullSphere(litterSet.litter, u, unitCullRadius(unitWidth(u), true));
          litterSet.litter.instanceMatrix.needsUpdate = true;
        }
        if (roles) {
          for (const key of ROLE_KEYS) {
            const im = roles[key];
            im.count = roleCounts[key];
            im.visible = roleCounts[key] > 0;
            if (im.visible) setCullSphere(im, u, unitCullRadius(unitWidth(u), false));
            const attr = im.instanceMatrix as THREE.BufferAttribute & {
              addUpdateRange?: (start: number, count: number) => void };
            if (attr.addUpdateRange) attr.addUpdateRange(0, Math.max(1, roleCounts[key]) * 16);
            attr.needsUpdate = true;
            if (im.instanceColor) im.instanceColor.needsUpdate = true;
          }
        }
        if (kneelSet) for (let g = 0; g < PHASE_GROUPS; g++) {
          const im = kneelSet[g];
          im.count = kneelCounts[g];
          im.visible = kneelCounts[g] > 0;
          im.instanceMatrix.needsUpdate = true;
          if (im.instanceColor) im.instanceColor.needsUpdate = true;
        }
        for (const im of um.aliveIms) im.instanceMatrix.needsUpdate = true;
        // Only the packed corpses draw (#26); zero dead = no draw call.
        um.deadIm.count = deadCount;
        um.deadIm.visible = deadCount > 0;
        um.deadIm.instanceMatrix.needsUpdate = true;
        if (um.deadIm.instanceColor) um.deadIm.instanceColor.needsUpdate = true;
        if (um.deadHorseIm) {
          um.deadHorseIm.count = horseCount;
          um.deadHorseIm.instanceMatrix.needsUpdate = true;
          if (um.deadHorseIm.instanceColor)
            um.deadHorseIm.instanceColor.needsUpdate = true;
          // Body and shadow share this sphere, centred on the horses
          // themselves: visible at every zoom wherever they wandered,
          // culled only when the horses (not the unit) are off-screen.
          const sphere = riderlessHorseCullSphere(
            drawnHorsePts, drawnHorsePts.length / 2);
          um.deadHorseIm.visible = !!sphere;
          if (sphere) {
            if (!um.deadHorseIm.boundingSphere)
              um.deadHorseIm.boundingSphere =
                new THREE.Sphere(new THREE.Vector3(), sphere.r);
            um.deadHorseIm.boundingSphere.center.set(
              sphere.x, groundH(sphere.x, sphere.z) + 1, sphere.z);
            um.deadHorseIm.boundingSphere.radius = sphere.r;
            um.deadHorseIm.frustumCulled = true;
          }
        }
      }
    }
    const moving = u.speedNow > .25;
    const routing = u.state === 'routing';
    for (const m of (um ? [] : u.men)) {
      const i = m.renderIdx;
      if (!bodiesVisible || (u.state === 'escaped' && m.alive)) {
        for (const k of G.usedPartKeys) G.parts[k].setMatrixAt(i, ZERO_MAT);
        continue;
      }
      const fall = m.alive ? 0 : m.deadT;
      const bob = m.alive && moving ? Math.abs(Math.sin(G.battleTime*(routing?11:7.5)+m.phase))*.09 : 0;
      const swing = m.alive && moving ? Math.sin(G.battleTime*(routing?11:7.5)+m.phase)*.62 : 0;
      // Dead: frozen death facing (never the unit's live facing), no bob or
      // swing; mounted riders topple sideways off the frozen horse.
      const facing = m.alive ? (m.facing ?? soldierFacing(u, m)) : deadFacingOf(m);
      const side = !m.alive && u.def.mounted ? .85 * fall : 0;
      interpPos(m, m.x, m.y, m.z, interpScratch);
      dummy.position.set(interpScratch.x + Math.cos(facing)*side, interpScratch.y + bob, interpScratch.z + Math.sin(facing)*side);
      dummy.rotation.set(-fall*Math.PI/2*.94, -facing, 0, 'YXZ');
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
      if (u.def.mounted && m.alive) {
        setPart(G.parts.legL, i, -.34, .78+riderY, -.05, -.7, 0, .35);
        setPart(G.parts.legR, i, .34, .78+riderY, -.05, -.7, 0, -.35);
      } else if (dead && fall > .6) {
        setPart(G.parts.legL, i, -.13, .72, 0, .15); setPart(G.parts.legR, i, .13, .72, 0, -.1);
      } else {
        setPart(G.parts.legL, i, -.13, .74, 0, swing);
        setPart(G.parts.legR, i, .13, .74, 0, -swing);
      }
      // arms + weapon
      const aiming = m.alive && u.def.missile && !u.meleeMode && u.fireAtWill && u.reload < 1.2 && !moving && u.state!=='routing';
      const meleeSwing = m.alive && u.engaged ? Math.sin(G.battleTime*7.5+m.phase)*.95 - .4 : 0;
      const reloadPose = m.alive && u.def.missile && u.reload > 1.2 && !!u.reloadTotal && !moving;
      setPart(G.parts.armL, i, -.33, 1.32+riderY, 0, aiming ? -1.35 : -swing*.7, 0, .14);
      setPart(G.parts.armR, i, .33, 1.32+riderY, 0,
        aiming ? -1.25 : m.alive && u.engaged ? meleeSwing : reloadPose ? -.7 : swing*.7, 0, -.14);
      const wepKey = 'wep_' + u.def.weapon;
      let wrx = .12, wry = 0, wrz = 0, wx = .36, wy = 1.05+riderY, wz = -.1;
      if (aiming) { wrx = -Math.PI/2 + .06; wy = 1.38+riderY; wz = -.35; }
      else if (u.engaged && m.alive) { wrx = meleeSwing*1.2; }
      else if (u.def.weapon==='spear' || u.def.weapon==='lance') { wrx = m.alive && u.def.mounted && moving ? -.95 : .1; }
      else if (u.def.weapon==='bow') { wrx = aiming ? 0 : .2; wry = Math.PI/2; }
      else if (u.def.weapon==='musket' || u.def.weapon==='rifle') { wrz = .5; wrx = -.25; }
      if (dead && fall > .5) { wx = .55; wy = .25; wrx = 1.4; }
      setPart(G.parts[wepKey] || G.parts.wep_sword, i, wx, wy, wz, wrx, wry, wrz);
      // shield
      const shKey = 'shield_' + u.def.shieldType;
      if (u.formation==='testudo' && m.alive) setPart(G.parts[shKey]||G.parts.shield_none, i, 0, 1.78, -.12, -Math.PI/2.25);
      else setPart(G.parts[shKey]||G.parts.shield_none, i, -.42, .12, -.22);
      // horse: dead rider's horse stands at the body while he falls,
      // then mills briefly and flees (movement.ts); gone = draw nothing.
      // Horse parts use their own base matrix - sharing the body's
      // baseMat tipped and rotated the horse with the falling rider.
      const rhDead = dead && u.def.mounted ? riderlessHorse(m) : null;
      if (u.def.mounted && (m.alive
          || (dead && !rhDead?.gone && !(!rhDead && u.dismounted)))) {
        const gallop = m.alive && moving ? Math.sin(G.battleTime*14+m.phase) /* stride-matched gallop w=14 (lane N) */*.55 : 0;
        if (dead) {
          const rh = rhDead;
          if (rh) {
            dummy.position.set(rh.x, groundH(rh.x, rh.z), rh.z);
            dummy.rotation.set(0, -rh.heading, 0, 'YXZ');
          } else {
            const a = horseAnchorOf(m);
            dummy.position.set(a.x, a.y, a.z);
            dummy.rotation.set(0, -facing, 0, 'YXZ');
          }
          dummy.scale.setScalar(1.16);
          dummy.updateMatrix();
          baseMat.copy(dummy.matrix);
        }
        setPart(G.parts.horseBody, i, 0, 0, 0);
        setPart(G.parts.horseNeck, i, 0, 1.32, -.95, (dead ? -.25 : -.72) + (m.alive&&moving?Math.sin(G.battleTime*14+m.phase)*.07:0));
        setPart(G.parts.horseLegF, i, -.2, 1.02, -.68, gallop);
        setPart(G.parts.horseLegB, i, .2, 1.02, .68, -gallop);
        setPart(G.parts.saddle, i, 0, 0, 0);
      } else {
        G.parts.horseBody.setMatrixAt(i, ZERO_MAT); G.parts.horseNeck.setMatrixAt(i, ZERO_MAT);
        G.parts.horseLegF.setMatrixAt(i, ZERO_MAT); G.parts.horseLegB.setMatrixAt(i, ZERO_MAT);
        G.parts.saddle.setMatrixAt(i, ZERO_MAT);
        // dead mounted + gone/dismounted: horse fled, parts stay zero
      }
    }
    // Own-unit base marker (subtle footprint ellipse, faction-tinted) is
    // kept for unselected own units; the giant bright selection ellipse
    // is retired - selection now reads from the gold foot triangles on
    // every living man + order line (updateOrderOverlays), Attila-style. The
    // base ring also hides on the selected unit so the two never stack.
    const isSelected = G.selected.includes(u);
    const showBase = !!u.baseRing && !isSelected && u.side === G.playerSide && !G.aiVsAi &&
      G.flagMode === 'obvious' && aliveMen(u) > 0 && visible;
    if (u.baseRing) u.baseRing.visible = showBase;
    if (u.ring) u.ring.visible = false;
    if (showBase) {
      const slots = formationSlots(u);
      let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
      for (const s of slots) {
        if (s.x < minX) minX = s.x; if (s.x > maxX) maxX = s.x;
        if (s.z < minZ) minZ = s.z; if (s.z > maxZ) maxZ = s.z;
      }
      const rx = Math.max(2.8, (maxX-minX)/2 + 1.1);
      const rz = Math.max(2.7, (maxZ-minZ)/2 + 1.3);
      const center = slotWorld(u, { x: (minX+maxX)/2, z: (minZ+maxZ)/2 });
      interpPos(u, u.x, 0, u.z, interpScratch);
      center.x += interpScratch.x - u.x; center.z += interpScratch.z - u.z;
      const gy = groundH(center.x, center.z);
      if (u.baseRing) {
        // routing pulse preserved, but footprint-sized: small scale breathe
        // plus opacity, faction-tinted (never white/pale), thinner and
        // fainter now that banner icons carry unit identity
        const pulse = routing ? 1 + Math.sin(G.battleTime*6)*.035 : 1;
        ellipseRing(u.baseRing, rx*pulse, rz*pulse, .3);
        u.baseRing.rotation.set(-Math.PI/2, 0, -interpFacingOf(u, u.facing));
        u.baseRing.position.set(center.x, gy+.22, center.z);
        const mat = u.baseRing.material as THREE.MeshBasicMaterial;
        mat.color.set(u.side === 'a' ? G.scenario.colorA : G.scenario.colorB).lerp(RING_WHITE, .08);
        mat.opacity = routing ? .34 + Math.abs(Math.sin(G.battleTime*6))*.25 : .3;
      }
    }
  }
  updateOrderOverlays();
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
          // Lane C: species shape from the tree plan, not i%3.
          if (treePlan[i]?.shape === 'pine') pineIM.setMatrixAt(i, dummy.matrix); else leafIM.setMatrixAt(i, dummy.matrix);
        }
      });
      if (dirty) { trunkIM.instanceMatrix.needsUpdate = true; pineIM.instanceMatrix.needsUpdate = true; leafIM.instanceMatrix.needsUpdate = true; }
    }
  }
  drawPowder();
  // particles
  if (G.particlePoints) {
    const pos = G.particlePoints.geometry.attributes.position as THREE.BufferAttribute;
    const col = G.particlePoints.geometry.attributes.color as THREE.BufferAttribute;
    const stride = particleStride(G.particles.length,
      qualityProfile(G.quality).particleDrawCap);
    const count = Math.ceil(Math.min(G.particles.length, 9000) / stride);
    const fx = G.smokeBank?.fx;
    fx?.clearLoose();
    let n = 0;
    for (let k = 0; k < count; k++) {
      const p = G.particles[k * stride];
      if (isMuzzleDot(p)) continue;
      interpPos(p, p.x, p.y, p.z, interpScratch);
      if (fx && (p.kind === 0 || p.kind === 2)) { // smoke, burning things
        fx.addLoose(interpScratch.x, interpScratch.y, interpScratch.z, p.kind === 2,
          clamp(1 - p.life / (p.maxLife * 1.4), 0, 1), looseSeed(p));
        continue;
      }
      const i = n++;
      pos.setXYZ(i, interpScratch.x, interpScratch.y, interpScratch.z);
      const fade = clamp(p.life / p.maxLife, 0, 1);
      if (p.kind === 0) col.setXYZ(i, .82*fade+.2, .8*fade+.2, .76*fade+.2);       // smoke
      else if (p.kind === 1) col.setXYZ(i, .62, .52, .38);                          // dust
      else if (p.kind === 2) col.setXYZ(i, 1, .62, .2);                             // flash/fire
      else if (p.kind === 3) col.setXYZ(i, 1, .9, .6);                              // tracer
      else col.setXYZ(i, .25, .2, .15);                                             // arrow
    }
    G.particlePoints.geometry.setDrawRange(0, n);
    const posAttr = pos as THREE.BufferAttribute & {
      addUpdateRange?: (start: number, count: number) => void };
    const colAttr = col as THREE.BufferAttribute & {
      addUpdateRange?: (start: number, count: number) => void };
    if (posAttr.addUpdateRange) posAttr.addUpdateRange(0, n * 3);
    if (colAttr.addUpdateRange) colAttr.addUpdateRange(0, n * 3);
    pos.needsUpdate = true; col.needsUpdate = true;
  }
  // range rings: selected unit, ammo-aware, effective inner ring, label
  if (G.rangeRing) {
    const ringRange = (u: Unit) => {
      if (u.def.general && !u.generalDead)
        return generalRadius(traitMods(u.side).auraRadius || 1,
          u.state === 'routing');
      if (u.def.artillery) {
        const art = ARTILLERY[u.def.artillery];
        return u.artilleryMode === 'canister' && art.canisterRange ? art.canisterRange : art.range;
      }
      if (u.def.missile) {
        const w = WEAPONS[u.def.missile];
        return w.range * clamp(1 + (groundH(u.x,u.z)+u.worksH)*.008, .9, 1.2);
      }
      return 0;
    };
    const drawRing = (line: THREE.Line, u: Unit, r: number, n: number) => {
      const pos = line.geometry.attributes.position as THREE.BufferAttribute;
      // Clip/fade at fortifications: ring points inside a work sink
      // below the parapet and darken instead of drawing through it.
      let col = line.geometry.attributes.color as THREE.BufferAttribute | undefined;
      if (!col) {
        col = new THREE.BufferAttribute(new Float32Array((n + 1) * 3), 3);
        line.geometry.setAttribute('color', col);
        const m = line.material as THREE.LineBasicMaterial;
        m.vertexColors = true; m.needsUpdate = true;
      }
      for (let i = 0; i <= n; i++) {
        const a = i/n*Math.PI*2;
        const x = u.x + Math.cos(a)*r, z = u.z + Math.sin(a)*r;
        const fade = ringFadeAt(G.scenario.features, x, z);
        pos.setXYZ(i, x, groundH(x,z) + (fade < 0.5 ? -1.2 : .7), z);
        col.setXYZ(i, fade, fade, fade);
      }
      pos.needsUpdate = true; col.needsUpdate = true;
    };
    // Faint ground arc only (Attila): 1px lines at low opacity, never a
    // bright ring competing with the order line.
    (G.rangeRing.material as THREE.LineBasicMaterial).opacity = .42;
    if (G.rangeRingInner) (G.rangeRingInner.material as THREE.LineBasicMaterial).opacity = .26;
    for (const el of G.extraRings) (el.material as THREE.LineBasicMaterial).opacity = .2;
    const u = G.selected[0];
    const range = u ? ringRange(u) : 0;
    const show = G.showRangeRings && !!u && u.state !== 'escaped' && range > 0 && aliveMen(u) > 0;
    G.rangeRing.visible = show;
    if (G.rangeRingInner) G.rangeRingInner.visible = show;
    if (show && u) {
      drawRing(G.rangeRing, u, range, 96);
      if (G.rangeRingInner) drawRing(G.rangeRingInner, u, range * .82, 96);
      const label = u.def.general
        ? formatRangeLabel(range, 'rally')
        : u.def.artillery
        ? formatRangeLabel(range,
            u.artilleryMode === 'canister' ? 'canister' : 'round shot')
        : formatRangeLabel(range);
      if (label !== G.rangeLabelText) {
        G.rangeLabelText = label;
        if (G.rangeLabel) {
          G.rangeLabel.parent?.remove(G.rangeLabel);
          const old = G.rangeLabel.material as THREE.SpriteMaterial;
          old.map?.dispose(); old.dispose();
        }
        G.rangeLabel = makeRangeLabelSprite(label);
        G.rangeRing.parent?.add(G.rangeLabel);
      }
      if (G.rangeLabel) {
        const lx = u.x + Math.sin(u.facing)*range, lz = u.z - Math.cos(u.facing)*range;
        G.rangeLabel.position.set(lx, groundH(lx,lz)+4, lz);
        // depthTest stays off (the chip must read over the arc's far
        // side); the close-zoom fade is what keeps it off the troops.
        const opacity = rangeLabelOpacity(G.cam.dist);
        (G.rangeLabel.material as THREE.SpriteMaterial).opacity = opacity;
        G.rangeLabel.visible = opacity > .01;
        if (G.rangeLabel.visible) {
          const m = G.rangeLabel.userData.rangeLabel as
            { canvasW: number; canvasH: number };
          const aspect = m.canvasW / m.canvasH;
          const worldW = rangeLabelWorldWidth(rangeLabelTargetPx(aspect),
            camera.position.distanceTo(G.rangeLabel.position),
            camera.fov, window.innerHeight);
          G.rangeLabel.scale.set(worldW, worldW / aspect, 1);
        }
      }
    } else if (G.rangeLabel) G.rangeLabel.visible = false;
    G.extraRings.forEach((el, i) => {
      const uu = G.selected[i+1];
      const rr = uu ? ringRange(uu) : 0;
      el.visible = G.showRangeRings && !!uu && uu.state !== 'escaped' && rr > 0 && aliveMen(uu) > 0;
      if (el.visible && uu) drawRing(el, uu, rr, 64);
    });
    // General rally rings (command.ts radius): the player's general
    // always shows a faint ring so the aura is legible without
    // selecting him; the enemy's shows when selected or watching
    // AI vs AI. Selecting a general promotes it to the bright
    // labelled range ring above, so the faint one hides then.
    for (const side of ['a', 'b'] as const) {
      const gen = G.units.find(x => x.side === side && x.def.general);
      let line = generalRings[side];
      if (!line) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position',
          new THREE.BufferAttribute(new Float32Array(97 * 3), 3));
        line = new THREE.Line(geo, new THREE.LineBasicMaterial({
          color: side === 'a' ? 0xffd98a : 0xff8a6a,
          transparent: true, opacity: .22 }));
        line.frustumCulled = false;
        generalRings[side] = line;
      }
      if (line.parent !== G.rangeRing.parent) G.rangeRing.parent?.add(line);
      const selected = !!gen && G.selected.includes(gen);
      const showGen = G.showRangeRings && !!gen && !gen.generalDead
        && gen.state !== 'escaped'
        && aliveMen(gen) > 0 && !selected
        && (G.aiVsAi || side === G.playerSide);
      line.visible = showGen;
      if (showGen && gen) {
        (line.material as THREE.LineBasicMaterial).opacity =
          gen.state === 'routing' ? .12 : .22;
        drawRing(line, gen,
          generalRadius(traitMods(side).auraRadius || 1,
            gen.state === 'routing'), 96);
      }
    }
  }
  if (G.objectiveMarker) {
    const s = 1 + Math.sin(G.battleTime*2.4)*.035;
    G.objectiveMarker.scale.set(s, s, 1);
  }
}
