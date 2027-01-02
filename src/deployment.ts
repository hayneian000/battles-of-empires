// deployment.ts - deployment phase runtime (Phase 1, owed since the
// TW parity audit) + player/AI-placed field works. Pure numbers and
// geometry live in deployment-core.ts; this module owns state, the
// panel, zone visual, placement validity against live terrain/units,
// and the AI deployment plan application.
//
// Entry contract: startBattle(..., { deploy: true }) for player
// battles from the menu. Observer (aiVsAi) and the QA/debug default
// startBattle path skip deployment entirely - AI plans and works
// never touch the observer balance table.
import { buildPhysics, playerFormations, setFormation } from './combat';
import { $, G, type FeatureRT, type Unit } from './core';
import {
  DEPLOYABLES, DEPLOY_BLOCKING, aiDeploymentMoves, aiPlanVariant,
  defenderFor, deployableBudget, deployableOptions, deployablePlacement,
  deploymentZone, inZone, rectsOverlap, tooCloseToEnemy,
  type AIPlanVariant, type DeployableKind, type DeployZone, type ORect,
} from './deployment-core';
import type { Feature, Side } from './data/types';
import { surfaceHAt } from './earthworks';
import { toast } from './hud';
import { buildFeature, setCanopyDeploymentFade } from './scene';
import { Surface, groundH, slopeAt, terrainField } from './terrain';
import { isImpassableSample, sampleAt } from './terrain-combat';
import { formationSlots, slotWorld, unitVisible, unitWidth } from './units';
import { resetSimClock } from './sim';
import * as THREE from 'three';

export interface DeploymentOpts {
  onBattleStart?: () => void;
  onExit?: () => void;
}

interface SpawnSnap { x: number; z: number; facing: number; formation: string; width: number }

interface DeployState {
  zones: Record<Side, DeployZone>;
  spawns: Map<number, SpawnSnap>;
  budget: number;
  spent: Record<Side, number>;
  works: Map<number, FeatureRT>; // unitId -> placed work
  aiVariant: AIPlanVariant;
  seed: number;
  opts: DeploymentOpts;
  zoneGroup: THREE.Group | null;
  panelSig: string;
}

let S: DeployState | null = null;
export function deploymentActive(): boolean {
  return !!S && G.phase === 'deployment';
}
export function deploymentInfo() {
  if (!S) return null;
  return {
    active: deploymentActive(),
    defender: defenderFor(G.scenario.id),
    budget: S.budget,
    spent: { ...S.spent },
    aiVariant: S.aiVariant,
    works: [...S.works.entries()].map(([unitId, f]) => ({
      unitId, kind: f.def.kind, side: f.def.side,
      x: Math.round(f.def.x), z: Math.round(f.def.z),
      w: Math.round(f.def.w), facing: f.def.facing,
    })),
    zone: {
      uMin: Math.round(S.zones[G.playerSide].uMin),
      uMax: Math.round(S.zones[G.playerSide].uMax),
      vMin: Math.round(S.zones[G.playerSide].vMin),
      vMax: Math.round(S.zones[G.playerSide].vMax),
    },
  };
}

// ------------------------------------------------------------ placement
function footprint(u: Unit, x = u.x, z = u.z, facing = u.facing,
                   width = u.width, formation = u.formation): ORect {
  const savedW = u.width, savedF = u.formation;
  u.width = width; u.formation = formation; u.slotsKey = '';
  const slots = formationSlots(u);
  u.width = savedW; u.formation = savedF; u.slotsKey = '';
  let maxX = 3, maxZ = 2;
  for (const s of slots) {
    maxX = Math.max(maxX, Math.abs(s.x));
    maxZ = Math.max(maxZ, s.z);
  }
  const hd = maxZ / 2 + 0.8;
  // Front rank sits at the unit centre; depth dresses rearward.
  const rear = Math.max(0, hd - 0.8);
  return {
    x: x - Math.sin(facing) * rear,
    z: z + Math.cos(facing) * rear,
    hw: maxX + 0.6, hd, facing,
  };
}

function featureRect(f: Feature): ORect {
  return { x: f.x, z: f.z, hw: f.w / 2, hd: f.d / 2, facing: -(f.rot || 0) };
}

function terrainOk(x: number, z: number, cls: 'foot' | 'mounted' | 'artillery'): boolean {
  if (Math.abs(x) > 232 || Math.abs(z) > 172) return false;
  const s = sampleAt(terrainField(), x, z);
  if (isImpassableSample(s, cls)) return false;
  if (slopeAt(x, z) > 0.62) return false; // cliff faces are not deployment ground
  return true;
}

function workTerrainOk(def: Feature): boolean {
  const rect: ORect = { x: def.x, z: def.z, hw: def.w / 2, hd: def.d / 2, facing: def.facing ?? 0 };
  const rx = Math.cos(rect.facing), rz = Math.sin(rect.facing);
  for (const t of [-0.85, -0.4, 0, 0.4, 0.85]) {
    const x = def.x + rx * rect.hw * t, z = def.z + rz * rect.hw * t;
    const s = sampleAt(terrainField(), x, z);
    if (s.surface === Surface.DeepWater || s.surface === Surface.ShallowWater ||
        s.surface === Surface.Marsh || s.surface === Surface.BridgeDeck)
      return false;
    if (slopeAt(x, z) > 0.5) return false;
  }
  return true;
}

export function workPlacementFor(u: Unit, kind: DeployableKind,
                                 x = u.x, z = u.z, facing = u.facing,
                                 width = u.width, formation = u.formation): Feature {
  const savedW = u.width, savedF = u.formation;
  u.width = width; u.formation = formation; u.slotsKey = '';
  const frontage = unitWidth(u);
  u.width = savedW; u.formation = savedF; u.slotsKey = '';
  const p = deployablePlacement(kind, x, z, facing, frontage,
    u.def.artillery ? 4 : 0);
  return {
    kind, ...p, side: u.side,
    label: DEPLOYABLES[kind].label,
    tag: `deploy:${u.side}:${u.id}:${kind}`,
    hp: DEPLOYABLES[kind].hp,
  };
}

export function canPlaceWork(u: Unit, def: Feature): { ok: boolean; reason: string } {
  if (!S) return { ok: false, reason: 'No deployment in progress.' };
  const zone = S.zones[u.side];
  if (!inZone(zone, def.x, def.z, 8))
    return { ok: false, reason: 'Works must sit in your deployment zone.' };
  if (!workTerrainOk(def))
    return { ok: false, reason: 'Cannot dig there: water, marsh, bridge deck or too steep.' };
  const rect: ORect = { x: def.x, z: def.z, hw: def.w / 2, hd: def.d / 2, facing: def.facing ?? 0 };
  for (const f of G.features) {
    if (f.destroyed) continue;
    if (f.def.tag?.startsWith('deploy:')) {
      if (f.def.tag === def.tag) continue;
      if (rectsOverlap(rect, featureRect(f.def), 0.4))
        return { ok: false, reason: 'Overlaps another field work.' };
    } else if (DEPLOY_BLOCKING.has(f.def.kind) &&
               rectsOverlap(rect, featureRect(f.def), 0.5)) {
      return { ok: false, reason: `Overlaps ${f.def.label || f.def.kind}.` };
    }
  }
  for (const other of G.units) {
    if (other === u || other.state === 'destroyed') continue;
    if (rectsOverlap(rect, footprint(other), 0.8))
      return { ok: false, reason: `Too close to ${other.name}.` };
  }
  return { ok: true, reason: '' };
}

export function canPlaceUnit(u: Unit, x: number, z: number, facing = u.facing,
                             width = u.width, formation = u.formation,
                             ignore: Unit[] = []): { ok: boolean; reason: string } {
  if (!S) return { ok: false, reason: 'No deployment in progress.' };
  if (u.onWall) return { ok: false, reason: `${u.name}: manning the wall, stays there.` };
  const zone = S.zones[u.side];
  if (!inZone(zone, x, z, 0))
    return { ok: false, reason: 'Outside your deployment zone.' };
  const cls = u.def.artillery ? 'artillery' : u.def.mounted ? 'mounted' : 'foot';
  if (!terrainOk(x, z, cls))
    return { ok: false, reason: 'Impassable or too steep there.' };
  const fp = footprint(u, x, z, facing, width, formation);
  for (const f of G.features) {
    if (f.destroyed || f.def.tag?.startsWith('deploy:')) continue;
    if (DEPLOY_BLOCKING.has(f.def.kind) &&
        rectsOverlap(fp, featureRect(f.def), 0.4))
      return { ok: false, reason: `Inside ${f.def.label || f.def.kind}.` };
  }
  if (tooCloseToEnemy(x, z,
      G.units.filter(o => o.side !== u.side && o.state !== 'destroyed')))
    return { ok: false, reason: 'Too close to the enemy to deploy there.' };
  for (const other of G.units) {
    if (other === u || ignore.includes(other) || other.state === 'destroyed') continue;
    if (rectsOverlap(fp, footprint(other), 1.2))
      return { ok: false, reason: `Overlaps ${other.name}.` };
  }
  // An anchored work travels with the unit: the move is only legal
  // if the work still fits in front of the new spot.
  const work = S.works.get(u.id);
  if (work) {
    const def = workPlacementFor(u, work.def.kind as DeployableKind,
      x, z, facing, width, formation);
    const chk = canPlaceWork(u, def);
    if (!chk.ok) return { ok: false, reason: `Field work: ${chk.reason}` };
  }
  return { ok: true, reason: '' };
}

/** Teleport a unit to a deployment spot: men, banner and guns dress
 *  on the new ground at once (no sim runs during deployment), and an
 *  anchored work re-stretches in front of it. */
export function placeUnit(u: Unit, x: number, z: number, facing = u.facing,
                          width = u.width, formation = u.formation) {
  u.x = x; u.z = z; u.facing = facing; u.width = width;
  if (u.formation !== formation) setFormation(u, formation);
  u.destX = x; u.destZ = z; u.hasDest = false; u.destFacing = null;
  u.order = 'idle'; u.target = null; u.speedNow = 0;
  u.slotsKey = '';
  const slots = formationSlots(u);
  // Feet/wheels follow the earthwork profile exactly as movement.ts
  // dresses them in battle (gun platform / banquette height), so a
  // battery sited in a bastion gun pit does not sink into the work
  // during deployment and pop up when the sim starts.
  const standY = (x: number, z: number) =>
    groundH(x, z) + surfaceHAt(G.scenario.features, x, z);
  u.men.forEach((m, i) => {
    const s = slots[i] || { x: 0, z: 0 };
    m.slotX = s.x; m.slotZ = s.z;
    const w = slotWorld(u, s);
    m.x = w.x; m.z = w.z; m.y = standY(w.x, w.z);
  });
  if (u.banner) {
    const back = slotWorld(u, { x: 0, z: u.def.mounted ? 2 : 3.2 });
    u.banner.position.set(back.x, standY(back.x, back.z) + (u.def.mounted ? 1.2 : 0), back.z);
    u.banner.rotation.y = -u.facing;
    u.banner.visible = G.flagMode !== 'off' && unitVisible(u);
  }
  u.guns.forEach((gun, gi) => {
    const local = { x: (gi - (u.guns.length - 1) / 2) * 9, z: 0 };
    const w = slotWorld(u, local);
    gun.x = w.x; gun.z = w.z; gun.recoil = 0;
    gun.group.position.set(w.x,
      groundH(w.x, w.z) + Math.max(0, surfaceHAt(G.scenario.features, w.x, w.z)), w.z);
    gun.group.rotation.y = -u.facing;
    gun.group.visible = unitVisible(u);
    gun.group.userData.dressed = true;
  });
  refreshWork(u);
}

/** Dress a unit's men, banner and guns on its current spawn spot.
 *  attachUnitVisuals creates gun/banner groups at the world origin
 *  and only the battle sim (movement.ts) positions them, so without
 *  this every unmoved battery stood gunless through deployment (and
 *  the first battle frame / cinematic snapshot) while its guns sat
 *  piled at (0,0). Wall garrisons keep their authored stand height. */
export function dressUnitAtSpawn(u: Unit) {
  if (u.onWall) return;
  placeUnit(u, u.x, u.z, u.facing, u.width, u.formation);
}

function refreshWork(u: Unit) {
  if (!S) return;
  const rt = S.works.get(u.id);
  if (!rt) return;
  const kind = rt.def.kind as DeployableKind;
  const def = workPlacementFor(u, kind);
  if (Math.abs(def.w - rt.def.w) > 0.6) {
    // Frontage changed (formation/width): rebuild stretched.
    removeWorkVisual(rt);
    const fresh = buildFeature(def);
    fresh.hp = rt.hp;
    G.worldGroup?.add(fresh.group);
    const idx = G.features.indexOf(rt);
    if (idx >= 0) G.features[idx] = fresh;
    S.works.set(u.id, fresh);
    return;
  }
  rt.def = def;
  rt.group.position.set(def.x, groundH(def.x, def.z), def.z);
  rt.group.rotation.y = def.rot || 0;
}

function removeWorkVisual(rt: FeatureRT) {
  rt.group.parent?.remove(rt.group);
  rt.group.traverse(o => {
    const mesh = o as THREE.Mesh;
    mesh.geometry?.dispose?.();
  });
}

export function addDeployable(u: Unit, kind: DeployableKind):
    { ok: boolean; reason: string } {
  if (!S) return { ok: false, reason: 'No deployment in progress.' };
  if (!deployableOptions(G.scenario.id, {
    defKey: u.defKey, side: u.side, mounted: !!u.def.mounted,
    artillery: !!u.def.artillery, general: !!u.def.general,
    missile: u.def.missile,
  }).includes(kind))
    return { ok: false, reason: `${u.name} cannot build a ${DEPLOYABLES[kind].label.toLowerCase()}.` };
  if (S.works.has(u.id))
    return { ok: false, reason: `${u.name} already has a field work. Remove it first.` };
  const cost = DEPLOYABLES[kind].cost;
  if (S.spent[u.side] + cost > S.budget)
    return { ok: false, reason: `Not enough deployment points (${S.budget - S.spent[u.side]} left, ${kind} costs ${cost}).` };
  const def = workPlacementFor(u, kind);
  const chk = canPlaceWork(u, def);
  if (!chk.ok) return chk;
  const rt = buildFeature(def);
  G.worldGroup?.add(rt.group);
  G.features.push(rt);
  S.works.set(u.id, rt);
  S.spent[u.side] += cost;
  refreshDeployPanel(true);
  return { ok: true, reason: '' };
}

export function removeDeployable(u: Unit): boolean {
  if (!S) return false;
  const rt = S.works.get(u.id);
  if (!rt) return false;
  S.spent[u.side] = Math.max(0,
    S.spent[u.side] - DEPLOYABLES[rt.def.kind as DeployableKind].cost);
  removeWorkVisual(rt);
  G.features = G.features.filter(f => f !== rt);
  S.works.delete(u.id);
  refreshDeployPanel(true);
  return true;
}

export function workOf(u: Unit): FeatureRT | null {
  return S?.works.get(u.id) ?? null;
}

// ------------------------------------------------------------ AI plan
function applyPlan(side: Side, variant: AIPlanVariant) {
  if (!S) return;
  const units = G.units.filter(u => u.side === side && !u.onWall);
  const foe = G.units.filter(u => u.side !== side);
  const foeCx = foe.reduce((s, u) => s + u.x, 0) / Math.max(1, foe.length);
  const foeCz = foe.reduce((s, u) => s + u.z, 0) / Math.max(1, foe.length);
  const { moves } = aiDeploymentMoves(variant, G.scenario.id, side,
    units.map(u => ({
      id: u.id, defKey: u.defKey, side: u.side, x: u.x, z: u.z,
      facing: u.facing, plan: u.plan, mounted: !!u.def.mounted,
      artillery: !!u.def.artillery, general: !!u.def.general,
      missile: u.def.missile,
    })), S.zones[side], S.budget - S.spent[side]);
  const byId = new Map(G.units.map(u => [u.id, u]));
  for (const mv of moves) {
    const u = byId.get(mv.unitId);
    if (!u) continue;
    const facing = mv.dig || defenderFor(G.scenario.id) === side
      ? Math.atan2(foeCx - u.x, -(foeCz - u.z)) : u.facing;
    if (mv.dx || mv.dz || facing !== u.facing) {
      // Try the planned spot, then half-way, then stay: a plan must
      // never break a scripted setup.
      for (const t of [1, 0.5, 0]) {
        const tx = u.x + mv.dx * t, tz = u.z + mv.dz * t;
        if (canPlaceUnit(u, tx, tz, facing).ok) {
          placeUnit(u, tx, tz, facing);
          break;
        }
      }
    }
    if (mv.dig) addDeployable(u, mv.dig); // validity/budget checked inside
  }
  // Fallback digs: a planned work can be validity-rejected (Plevna
  // seed 11: the centre battery's gabionade corner overlaps the
  // earthwork dug in front of the infantry ahead of it). Spend the
  // leftover points on the next eligible units - second battery
  // first - instead of leaving the defender half-dug. Historical
  // variant and attackers never dig.
  if (variant !== 'historical' && defenderFor(G.scenario.id) === side) {
    const zone = S.zones[side];
    const vOf = (u: Unit) => (u.x - zone.cx) * -zone.az + (u.z - zone.cz) * zone.ax;
    const eligible = units
      .filter(u => !S!.works.has(u.id))
      .map(u => ({
        u,
        kinds: deployableOptions(G.scenario.id, {
          defKey: u.defKey, side: u.side, mounted: !!u.def.mounted,
          artillery: !!u.def.artillery, general: !!u.def.general,
          missile: u.def.missile,
        }).filter(k => k !== 'cheval'),
      }))
      .filter(e => e.kinds.length)
      .sort((a, b) =>
        Number(!!b.u.def.artillery) - Number(!!a.u.def.artillery) ||
        Math.abs(vOf(a.u)) - Math.abs(vOf(b.u)));
    let progressed = true;
    while (progressed && S.spent[side] < S.budget) {
      progressed = false;
      for (const e of eligible) {
        if (S.works.has(e.u.id)) continue;
        if (addDeployable(e.u, e.kinds[0]).ok) { progressed = true; break; }
      }
    }
  }
}

// ------------------------------------------------------------ lifecycle
function buildZoneVisual(zone: DeployZone): THREE.Group {
  const group = new THREE.Group();
  const NU = 20, NV = 14;
  const pos: number[] = [], idx: number[] = [];
  for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) {
    const u = zone.uMin + (zone.uMax - zone.uMin) * i / NU;
    const v = zone.vMin + (zone.vMax - zone.vMin) * j / NV;
    const x = zone.cx + zone.ax * u + -zone.az * v;
    const z = zone.cz + zone.az * u + zone.ax * v;
    pos.push(x, groundH(x, z) + 0.4, z);
  }
  for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
    const a = j * (NU + 1) + i, b = a + 1, c = a + NU + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
    color: 0xc9a24b, transparent: true, opacity: 0.14,
    depthWrite: false, side: THREE.DoubleSide,
  }));
  mesh.renderOrder = 3;
  mesh.name = 'deployZone';
  group.add(mesh);
  // Border loop following the ground.
  const border: THREE.Vector3[] = [];
  const edge = (u0: number, v0: number, u1: number, v1: number) => {
    for (let i = 0; i <= 24; i++) {
      const u = u0 + (u1 - u0) * i / 24, v = v0 + (v1 - v0) * i / 24;
      const x = zone.cx + zone.ax * u + -zone.az * v;
      const z = zone.cz + zone.az * u + zone.ax * v;
      border.push(new THREE.Vector3(x, groundH(x, z) + 0.55, z));
    }
  };
  edge(zone.uMin, zone.vMin, zone.uMax, zone.vMin);
  edge(zone.uMax, zone.vMin, zone.uMax, zone.vMax);
  edge(zone.uMax, zone.vMax, zone.uMin, zone.vMax);
  edge(zone.uMin, zone.vMax, zone.uMin, zone.vMin);
  const line = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(border),
    new THREE.LineBasicMaterial({ color: 0xffd98a, transparent: true, opacity: 0.95 }));
  line.renderOrder = 4;
  group.add(line);
  // Labelled marker on the forward edge (toward the enemy): the gold
  // wash alone read as unexplained ground tint in Ian's deployment
  // screenshot. Billboard sprite, depth-test off so trees/units in
  // front never hide what the zone is.
  const lc = document.createElement('canvas'); lc.width = 640; lc.height = 96;
  const lg = lc.getContext('2d')!;
  lg.fillStyle = 'rgba(24,18,10,.82)';
  lg.beginPath(); lg.roundRect(6, 10, 628, 76, 18); lg.fill();
  lg.strokeStyle = '#ffd98a'; lg.lineWidth = 4; lg.stroke();
  lg.fillStyle = '#ffd98a';
  lg.font = 'bold 40px Georgia, serif';
  lg.textAlign = 'center'; lg.textBaseline = 'middle';
  lg.fillText('YOUR DEPLOYMENT ZONE', 320, 50);
  const ltex = new THREE.CanvasTexture(lc);
  ltex.colorSpace = THREE.SRGBColorSpace;
  const label = new THREE.Sprite(new THREE.SpriteMaterial({
    map: ltex, transparent: true, depthTest: false, depthWrite: false }));
  label.name = 'deployZoneLabel';
  const lx = zone.cx + zone.ax * zone.uMax;
  const lz = zone.cz + zone.az * zone.uMax;
  label.position.set(lx, groundH(lx, lz) + 4.2, lz);
  label.scale.set(30, 4.5, 1);
  label.renderOrder = 12;
  group.add(label);
  return group;
}

export function enterDeployment(seed: number, opts: DeploymentOpts = {}) {
  const own = G.units.filter(u => u.side === G.playerSide);
  const foe = G.units.filter(u => u.side !== G.playerSide);
  const pts = (list: Unit[]) => list.map(u => ({ x: u.x, z: u.z }));
  const zones: Record<Side, DeployZone> = {
    a: deploymentZone('a',
      pts(G.units.filter(u => u.side === 'a')),
      pts(G.units.filter(u => u.side === 'b'))),
    b: deploymentZone('b',
      pts(G.units.filter(u => u.side === 'b')),
      pts(G.units.filter(u => u.side === 'a'))),
  };
  S = {
    zones,
    spawns: new Map(G.units.map(u => [u.id, {
      x: u.x, z: u.z, facing: u.facing, formation: u.formation, width: u.width,
    }])),
    budget: deployableBudget(G.scenario.id),
    spent: { a: 0, b: 0 },
    works: new Map(),
    aiVariant: aiPlanVariant(seed, G.difficulty),
    seed, opts, zoneGroup: null, panelSig: '',
  };
  G.phase = 'deployment';
  G.paused = false;
  // Dress every unit on its spawn before anyone moves: no sim tick
  // runs in deployment, so this is the only thing that puts guns
  // (and banners) beside their crews for units nobody drags.
  for (const u of G.units) dressUnitAtSpawn(u);
  // The AI deploys first (its works are visible - earthworks are not
  // a secret), then the player arranges inside the gold zone.
  const aiSide: Side = G.playerSide === 'a' ? 'b' : 'a';
  applyPlan(aiSide, S.aiVariant);
  S.zoneGroup = buildZoneVisual(zones[G.playerSide]);
  G.worldGroup?.add(S.zoneGroup);
  setCanopyDeploymentFade(true); // own men at a wood edge stay visible
  $('deployPanel').classList.remove('hidden');
  $('hint').classList.add('hidden');
  $('selPanel').classList.add('hidden');
  const defender = defenderFor(G.scenario.id);
  const worksNote = defender === G.playerSide
    ? `You are the defender: ${S.budget} deployment points for earthworks, gabionades${G.scenario.id === 'custom' ? ' and chevaux de frise' : ''}.`
    : defender
      ? 'The enemy is dug in behind field works. They stop direct shot, not arrows, melee or a flank march.'
      : 'No field works in this battle: stakes and ground are as authored.';
  toast(`Deployment: drag your units inside the gold zone, tap ground to place, right-drag to set facing and width. ${worksNote}`, 'good');
  refreshDeployPanel(true);
}

export function finishDeployment(): boolean {
  if (!S || G.phase !== 'deployment') return false;
  if (S.zoneGroup) {
    S.zoneGroup.parent?.remove(S.zoneGroup);
    S.zoneGroup.traverse(o => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose?.();
      (mesh.material as THREE.Material | undefined)?.dispose?.();
    });
    S.zoneGroup = null;
  }
  $('deployPanel').classList.add('hidden');
  // Formations dressed during deployment are ready at the first shot;
  // physics rebuilds so placed works meet round shot as bodies.
  for (const u of G.units) {
    u.formationReadyAt = 0;
    u.order = 'idle'; u.hasDest = false; u.target = null;
  }
  buildPhysics();
  setCanopyDeploymentFade(false);
  G.phase = 'battle';
  G.battleTime = 0;
  G.lastT = 0;
  resetSimClock();
  const cb = S.opts.onBattleStart;
  const works = S.works.size;
  toast(works
    ? `Battle begins. ${works} field work${works === 1 ? '' : 's'} on the ground - direct fire will break on them, arrows and bayonets will not.`
    : 'Battle begins.', 'good');
  G.audio.unlock(); G.audio.drum('march');
  cb?.();
  return true;
}

export function clearDeployment() {
  setCanopyDeploymentFade(false);
  if (S?.zoneGroup) S.zoneGroup.parent?.remove(S.zoneGroup);
  S = null;
  const panel = document.getElementById('deployPanel');
  if (panel) panel.classList.add('hidden');
}

export function resetPlayerDeployment() {
  if (!S) return;
  for (const u of G.units.filter(x => x.side === G.playerSide)) {
    removeDeployable(u);
    const sp = S.spawns.get(u.id);
    if (sp && !u.onWall) placeUnit(u, sp.x, sp.z, sp.facing, sp.width, sp.formation);
  }
  toast('Historical deployment restored.');
  refreshDeployPanel(true);
}

export function autoDeployPlayer() {
  if (!S) return;
  resetPlayerDeployment();
  applyPlan(G.playerSide, aiPlanVariant(S.seed ^ 0x51ab, G.difficulty));
  toast('Auto-deployed. Drag anything you dislike, then start the battle.', 'good');
  refreshDeployPanel(true);
}

export function rotateSelected(delta: number) {
  if (!deploymentActive()) return;
  for (const u of G.selected.filter(x => x.side === G.playerSide)) {
    const facing = u.facing + delta;
    const chk = canPlaceUnit(u, u.x, u.z, facing);
    if (chk.ok) placeUnit(u, u.x, u.z, facing);
    else toast(chk.reason, 'bad');
  }
  refreshDeployPanel(true);
}

export function cycleSelectedFormation() {
  if (!deploymentActive()) return;
  for (const u of G.selected.filter(x => x.side === G.playerSide)) {
    const fs = playerFormations(u).filter(f => f !== 'column');
    const next = fs[(fs.indexOf(u.formation) + 1) % fs.length];
    if (canPlaceUnit(u, u.x, u.z, u.facing, u.width, next).ok)
      placeUnit(u, u.x, u.z, u.facing, u.width, next);
  }
  refreshDeployPanel(true);
}

// ------------------------------------------------------------ panel
let panelWired = false;
function wirePanel() {
  if (panelWired) return;
  panelWired = true;
  $('deployPanel').addEventListener('click', (ev) => {
    const btn = (ev.target as HTMLElement).closest('button');
    if (!btn || !S) return;
    const act = btn.dataset.act || '';
    const u = G.selected[0];
    if (act === 'start') finishDeployment();
    else if (act === 'exit') S.opts.onExit?.();
    else if (act === 'reset') resetPlayerDeployment();
    else if (act === 'auto') autoDeployPlayer();
    else if (act === 'rotL') rotateSelected(-Math.PI / 12);
    else if (act === 'rotR') rotateSelected(Math.PI / 12);
    else if (act.startsWith('dig:') && u) {
      const r = addDeployable(u, act.slice(4) as DeployableKind);
      toast(r.ok
        ? `${DEPLOYABLES[act.slice(4) as DeployableKind].label} dug before ${u.name}. It stretches with the regiment if you move or re-form.`
        : r.reason, r.ok ? 'good' : 'bad');
      refreshDeployPanel(true);
    } else if (act === 'undig' && u) {
      if (removeDeployable(u)) toast(`Field work removed, points refunded.`);
      refreshDeployPanel(true);
    }
  });
  $('deployPanel').addEventListener('change', (ev) => {
    const sel = ev.target as HTMLSelectElement;
    if (sel.id !== 'deployFormSelect' || !S) return;
    for (const u of G.selected.filter(x => x.side === G.playerSide)) {
      if (sel.value === 'column' || !u.def.formations.includes(sel.value)) continue;
      const chk = canPlaceUnit(u, u.x, u.z, u.facing, u.width, sel.value);
      if (chk.ok) placeUnit(u, u.x, u.z, u.facing, u.width, sel.value);
      else toast(chk.reason, 'bad');
    }
    refreshDeployPanel(true);
  });
}

export function refreshDeployPanel(force = false) {
  if (!S || G.phase !== 'deployment') return;
  wirePanel();
  const panel = $('deployPanel');
  const u = G.selected[0];
  const defender = defenderFor(G.scenario.id);
  const mine = defender === G.playerSide;
  const left = S.budget - S.spent[G.playerSide];
  const opts = u ? deployableOptions(G.scenario.id, {
    defKey: u.defKey, side: u.side, mounted: !!u.def.mounted,
    artillery: !!u.def.artillery, general: !!u.def.general,
    missile: u.def.missile,
  }) : [];
  const work = u ? workOf(u) : null;
  const sig = [G.selected.map(x => x.id).join(','), left, work?.def.kind || '',
    u?.formation || '', u ? Math.round(u.facing * 20) : 0,
    S.works.size].join('|');
  if (!force && sig === S.panelSig) return;
  S.panelSig = sig;
  const digBtns = mine && u && !work ? opts.map(k => {
    const spec = DEPLOYABLES[k];
    const afford = left >= spec.cost;
    return `<button class="obtn deploy-dig" data-act="dig:${k}" ${afford ? '' : 'disabled'}
      data-tip="${spec.blurb}">${spec.label} (${spec.cost} pts)</button>`;
  }).join('') : '';
  panel.innerHTML = `<div class="deploy-scroll">
    <div class="deploy-head"><b>Deployment</b>
      ${mine ? `<span class="deploy-pts">${left} / ${S.budget} pts</span>` : ''}</div>
    <div class="deploy-sub">${u
      ? `${u.name}${G.selected.length > 1 ? ` +${G.selected.length - 1} more` : ''} - drag to move, tap ground to place`
      : 'Tap a unit or card, then drag it inside the gold zone.'}</div>
    ${u && u.side === G.playerSide ? `
    <div class="deploy-row">
      <button class="obtn" data-act="rotL" aria-label="Rotate left">&#8634; 15&deg;</button>
      <button class="obtn" data-act="rotR" aria-label="Rotate right">15&deg; &#8635;</button>
      ${playerFormations(u).length > 1 ? `<select id="deployFormSelect" aria-label="Formation">
        ${playerFormations(u).map(f =>
          `<option value="${f}" ${f === u.formation ? 'selected' : ''}>${f}</option>`).join('')}
      </select>` : ''}
    </div>` : ''}
    ${work ? `<div class="deploy-row"><span class="deploy-work">${DEPLOYABLES[work.def.kind as DeployableKind].label} dug (${Math.round(work.def.w)}m)</span>
      <button class="obtn" data-act="undig">Remove (+${DEPLOYABLES[work.def.kind as DeployableKind].cost} pts)</button></div>`
    : digBtns ? `<div class="deploy-row">${digBtns}</div>`
    : mine && u ? `<div class="deploy-sub">${u.name} cannot dig: earthworks are for line infantry, gabionades for artillery.</div>` : ''}
    ${defender && !mine ? `<div class="deploy-sub">Enemy field works stop direct shot. Arrows over the crest, melee and flanking still work.</div>` : ''}
    <div class="deploy-row">
      <button class="obtn" data-act="auto">Auto-deploy</button>
      <button class="obtn" data-act="reset">Historical</button>
      <button class="obtn" data-act="exit">Exit</button>
    </div></div>
    <button id="deployStartBtn" data-act="start">Start Battle</button>`;
}
