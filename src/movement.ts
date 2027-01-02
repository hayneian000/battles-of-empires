// movement.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import { BEHAVIOR, fawAimOffset } from './behavior';
import { spawnDebris, spawnParticles } from './combat';
import { peekCommandState } from './command';
import {
  isPikeWeapon, pikeAdvanceFactor, pikeDisorderTarget,
  pikeGroundFromSurface, pikeGroundSpeedFactor, pikeSpeedCap, pikeTurnRate,
} from './ballistics';
import { chargeCohesion, chargeGait, chargeTurnCap, type ChargeGait } from './ballistics';
import {
  routEdgeDistance, routExitFor, routFleeTarget, routStallLane,
} from './command';
import { G, angDiff, clamp, lerp, traitMods, type FeatureRT, type Soldier, type Unit } from './core';
import { ARTILLERY, WEAPONS, bracedFormation } from './data/weapons/index';
import { emitToast } from './contracts/events';
import { haltUnit } from './orders';
import { MAT, WALK_INNER_LIMIT, WALK_OUTER_LIMIT } from './scene';
import {
  ENEMY_CLOTH_EMISSIVE, OWN_CLOTH_EMISSIVE, bannerIconOpacity,
  bannerIconWorldW,
} from './flags';
import { WALL_H } from './sim';
import { Surface, groundH, slopeAlong, terrainField } from './terrain';
import {
  chooseRoutX, hedgeDisorder, hedgeSpeedFactor, isCrossingSurface,
  isImpassableSample, sampleAt,
  sideSlopeSpeedFactor, slopeRecoveryFactor, slopeSpeedFactor,
  surfaceSpeedFactor, terrainFatigueFactor, type MoveClass,
  type SurfaceSample,
} from './terrain-combat';
import { rectDepth } from './woods';
import { deployableCrossingFactor, isDeployableKind, pointInRect, workRect } from './deployment-core';
import { aliveMen, formationSlots, isPerimeterFormation, slotWorld, soldierFacing, unitVisible, unitWidth, unseenBy } from './units';
import { EXACT_FINISH_RADIUS, exactFinishPoint, foldSlotsToWidth, formationNarrowHalfWidth } from './pathfind';
import { segmentAt } from './walls';
import { EW, bandAt, standHeight, surfaceHAt } from './earthworks';
import * as THREE from 'three';

// Charge spec (Ian Dec 23 2026): cohesion disorder + 15 m target lock.
const chargeDisorder = new WeakMap<Unit, number>();
/** Per-battery gun traverse offset (rad off unit facing), bounded
 *  by BEHAVIOR.artilleryArc - see guns-follow-slots in updateUnitMovement. */
const gunTraverse = new WeakMap<Unit, number>();
export function gunTraverseOf(u: Unit): number {
  return gunTraverse.get(u) ?? 0;
}
const chargeLock = new WeakMap<Unit, { target: Unit; heading: number }>();
export function chargeCohesionOf(u: Unit): number {
  return chargeCohesion(chargeDisorder.get(u) || 0);
}
export function chargeLocked(u: Unit): boolean { return chargeLock.has(u); }
export function chargeGaitOf(u: Unit): ChargeGait {
  const d = u.target ? Math.hypot(u.target.x - u.x, u.target.z - u.z) : 999;
  return chargeGait(u.speedNow, d, chargeLock.has(u));
}
export function onRoad(x: number, z: number): boolean {
  return terrainField().roadClassAt(x, z) !== null;
}

export function moveClassOf(u: Unit): MoveClass {
  if (u.def.artillery) return 'artillery';
  if (u.def.mounted && !u.dismounted) return 'mounted';
  return 'foot';
}

/** Sim crossing/slope speed from the bake (Terrain Lane F, spec
 *  s3.1/s3.3/s3.4): surface factor from WATER_SPEED / ROAD_CLASS /
 *  marsh-mud wetness / canopy, sampled over the footprint (centre +
 *  front rank + flanks, so a 60m line half in marsh no longer moves
 *  at centre speed), times continuous grade via slopeAlong and the
 *  side-slope factor. Deep water at the centre is a wall (factor
 *  floor + positional guard in updateUnitMovement), at a flank it
 *  is disorder/slow, not a stop - a column on a bridge still crosses. */
export function terrainSpeedFactor(u: Unit, x: number, z: number,
    width?: number): number {
  const field = terrainField();
  const cls = moveClassOf(u);
  const heading = u.facing;
  const fwdX = Math.sin(heading), fwdZ = -Math.cos(heading);
  const latX = Math.cos(heading), latZ = Math.sin(heading);
  const halfW = Math.min(14, (width ?? unitWidth(u)) / 2);
  const sampleF = (sx: number, sz: number, centre: boolean): number => {
    const s = sampleAt(field, sx, sz);
    if (isImpassableSample(s, cls)) return centre ? 0.05 : 0.35;
    return surfaceSpeedFactor(s, cls);
  };
  let f = 0.4 * sampleF(x, z, true)
    + 0.3 * sampleF(x + fwdX * 4, z + fwdZ * 4, false)
    + 0.15 * sampleF(x + fwdX * 2 + latX * halfW,
                     z + fwdZ * 2 + latZ * halfW, false)
    + 0.15 * sampleF(x + fwdX * 2 - latX * halfW,
                     z + fwdZ * 2 - latZ * halfW, false);
  // Fence/stakes crossing (destroyed-aware, feature rects).
  for (const ft of featureLists().fenceStakes) {
    if (ft.destroyed) continue;
    if (Math.abs(x-ft.def.x) < ft.def.w/2 && Math.abs(z-ft.def.z) < ft.def.d/2+2.5) { f *= .5; break; }
  }
  // Placed field works crossing: parapet/gabions/cheval slow the
  // crossing by class (earthwork foot x0.55, horse x0.35, guns
  // x0.25); destroyed works are rubble and charge nothing. The
  // pather routes around placed works / through gaps and climbs
  // only when the detour is worse (orders.ts worksForPath snapshot,
  // deployment-core pathCost); direct orders, charges and melee
  // pushes still cross here and pay this factor.
  for (const ft of featureLists().deployable) {
    if (ft.destroyed) continue;
    if (pointInRect(workRect(ft.def), x, z, 1.2)) {
      f *= deployableCrossingFactor(ft.def.kind, cls === 'wheeled' ? 'artillery' : cls);
      break;
    }
  }
  // Hedge crossing (spec s3.4): bake bank cells, centre or front
  // rank in the hedge charges the class factor (foot x0.45, cavalry
  // x0.3, guns x0.2). Indestructible, so no destroyed check.
  if (field.hedgeAt(x, z) > 0
      || field.hedgeAt(x + fwdX * 3, z + fwdZ * 3) > 0)
    f *= hedgeSpeedFactor(cls);
  // Earthwork crossing: parapet climb slow + exposed, ditch slow,
  // banquette/rear slope moderate (earthworks.ts bands).
  if (scenarioHasEarthworks()) {
    const band = bandAt(G.scenario.features, x + fwdX * 2, z + fwdZ * 2,
      destroyedEarthworks());
    if (band.parapet && cls === 'foot') f *= EW.climbSpeed;
    else if (band.ditch) f *= EW.ditchSpeed;
    else if (band.run) f *= 0.72;
  }
  // Continuous grade (spec s3.1): sampled at the front rank, not the
  // old >30%-only centre rule. Bridge decks are engineered flat.
  const centreSurface = field.surfaceAt(x, z);
  if (centreSurface !== Surface.BridgeDeck) {
    const grade = slopeAlong(x + fwdX * 3, z + fwdZ * 3, heading);
    f *= slopeSpeedFactor(grade, cls === 'mounted');
    f *= sideSlopeSpeedFactor(slopeAlong(x, z, heading + Math.PI / 2));
  }
  return Math.max(0.04, f);
}

/** Fatigue rate multiplier from ground + grade (spec s3.1/s3.3). */
export function terrainFatigueRate(u: Unit, running: boolean): number {
  const field = terrainField();
  return terrainFatigueFactor(sampleAt(field, u.x, u.z),
    slopeAlong(u.x, u.z, u.facing), running);
}

// === PURE BARRICADE CORE BEGIN ===
// Posada pass blockers (BOE-095, Ian Dec 25): felled-tree barricades
// and abatis tagged 'barricade' in battle data are SOLID - unlike a
// plain fence (crossing x0.5, 1-2s delay, king out intact in 47s)
// they halt the column until foot troops at the face clear them by
// work (feature HP). Mounted troops cannot clear felled trees: the
// king and knights wait on their infantry, which is the historical
// trap. Pure so tests/posada-barricades.test.mjs exercises it exact.
export const BARRICADE_TAG = 'barricade';
export function isBarricadeFeature(
    f: { kind: string; tag?: string }): boolean {
  return f.kind === 'fence' && f.tag === BARRICADE_TAG;
}
export interface BarricadeWorker {
  men: number; mounted: boolean; missile: boolean; engaged?: boolean;
}
/** HP/s of clearing work. Frontage at the trees caps extra hands
 *  (effective men ^0.72), missile foot works at half rate (bows and
 *  crossbows are not axes), engaged workers at half again, mounted
 *  troops not at all. One 60-man foot unit: ~10.5 HP/s. */
export function barricadeClearRate(workers: BarricadeWorker[]): number {
  let hands = 0;
  for (const w of workers) {
    if (w.mounted || w.men <= 0) continue;
    hands += w.men * (w.missile ? 0.5 : 1) * (w.engaged ? 0.5 : 1);
  }
  return hands > 0 ? 0.55 * Math.pow(hands, 0.72) : 0;
}
export function barricadeWorkStep(
    hp: number, workers: BarricadeWorker[], dt: number):
    { hp: number; destroyed: boolean; rate: number } {
  const rate = barricadeClearRate(workers);
  const next = Math.max(0, hp - rate * Math.max(0, dt));
  return { hp: next, destroyed: next <= 0, rate };
}
/** Unit centre close enough to the barricade face to be clearing it:
 *  within the span (plus a small flank margin) and ~14m of the face,
 *  so a formed unit halted by collision with its front ranks at the
 *  trees counts, a unit still marching up the pass does not. */
export function barricadeWorkerAt(
    bar: { x: number; z: number; w: number; d: number },
    x: number, z: number): boolean {
  return Math.abs(x - bar.x) <= bar.w / 2 + 6
    && Math.abs(z - bar.z) <= bar.d / 2 + 14;
}
/** Defile pace (Posada): a hungry column strung out on a bent track
 *  under the heights does not march at open-ground speed, and the
 *  king does not gallop it. Column/escape plans only; routers flee
 *  at full pace, ambushers on their own paths are unslowed, other
 *  battles untouched. */
export function defileSpeedFactor(o: {
    scenarioId: string; plan: string; routing: boolean }): number {
  if (o.scenarioId !== 'posada' || o.routing) return 1;
  if (o.plan === 'escape') return 0.38;
  if (o.plan === 'column') return 0.5;
  return 1;
}
// === PURE BARRICADE CORE END ===

/** Gate forcing by infantry (#114 review): gate health rose so guns
 *  need 2-4 min to batter one down (fort 520 -> 1800, siege 520 ->
 *  2400), but men hacking at the gate must keep their staging speed -
 *  520 hp at 5 hp/s per regiment - so the hacking rate scales with
 *  the gate's full health and time-to-force is unchanged. Making
 *  forcing harder is a separate Ian decision. Gun damage is a
 *  separate path (combat.ts featureShotDamage) and is untouched. */
export function gateForcingRate(maxHp: number, attackers: number): number {
  if (attackers <= 0) return 0;
  return 5 * attackers * (maxHp > 0 ? maxHp : 520) / 520;
}

/** Deep-water wall for a moving point (unit centre or soldier):
 *  if the step lands on impassable ground for this class and the
 *  previous point was passable, slide along the bank (x-only, then
 *  z-only) or stay. Spawned/placed inside impassable ground can
 *  always leave - the guard only blocks entry. */
let destroyedEWCache: { n: number; set: Set<number> } = { n: -1, set: new Set() };
export function destroyedEarthworks(): Set<number> {
  let n = 0;
  for (const f of G.features) if (f.destroyed) n++;
  if (n !== destroyedEWCache.n) {
    const set = new Set<number>();
    G.features.forEach((f, i) => { if (f.destroyed) set.add(i); });
    destroyedEWCache = { n, set };
  }
  return destroyedEWCache.set;
}
// Perf: bandAt/surfaceHAt scan scenario features per call, and
// manStandH/guardImpassable run per man per tick. Most battles have
// no trench/redoubt at all, where bandAt is always NO_BAND and
// surfaceHAt always 0 - cache that fact per scenario feature list
// and skip the scan entirely. Where earthworks exist, callers in the
// per-man loops pass a destroyed set hoisted once per unit/call
// instead of recounting destroyed features per man.
const ewPresence = new WeakMap<object, boolean>();
function scenarioHasEarthworks(): boolean {
  const feats = G.scenario.features;
  let has = ewPresence.get(feats);
  if (has === undefined) {
    has = feats.some(f => f.kind === 'trench' || f.kind === 'redoubt');
    ewPresence.set(feats, has);
  }
  return has;
}
/** Feet height above ground: earthwork profile (ditch/glacis/crest/
 *  banquette) or manning step, whichever the man actually stands on. */
export function manStandH(u: Unit, x: number, z: number, slotZ = 0,
    destroyed?: Set<number>): number {
  const prof = scenarioHasEarthworks()
    ? surfaceHAt(G.scenario.features, x, z, destroyed ?? destroyedEarthworks())
    : 0;
  return standHeight(prof, u.worksH, u.wallBlend, slotZ);
}
// Pooled sample for guardImpassable: isImpassableSample reads only
// surface + waterDepth, so the full sampleAt (object alloc + six
// field queries incl. three bilinears) per man per tick was waste.
const guardSample: SurfaceSample = {
  surface: 0 as SurfaceSample['surface'], wetness: 0, canopy: 0,
  waterDepth: 0, roadClass: null, hedge: 0,
};
export function guardImpassable(m: { x: number; z: number },
                                prevX: number, prevZ: number,
                                cls: MoveClass,
                                destroyed?: Set<number>) {
  const field = terrainField();
  const hasEW = scenarioHasEarthworks();
  const imp = (x: number, z: number) => {
    guardSample.surface = field.surfaceAt(x, z);
    guardSample.waterDepth = field.waterDepthAt(x, z);
    if (isImpassableSample(guardSample, cls)) return true;
    if (!hasEW) return false;
    // Solid parapet: cavalry/guns/wagons never cross; foot climbs
    // front/flank assault slope only, rear parapet solid to all
    // (entrance gap and embrasure lanes are the foot gaps).
    const band = bandAt(G.scenario.features, x, z,
      destroyed ?? destroyedEarthworks());
    if (!band.parapet) return false;
    if (band.solid) return true;
    return cls !== 'foot';
  };
  if (!imp(m.x, m.z) || imp(prevX, prevZ)) return;
  if (!imp(m.x, prevZ)) { m.z = prevZ; return; }
  if (!imp(prevX, m.z)) { m.x = prevX; return; }
  m.x = prevX; m.z = prevZ;
}

// ---- collision: oriented feature rects, tree trunks, soldier separation ----
export const BLOCKING = new Set(['wall','building','tower','tent','supply','gate']);

// Perf: per-man/per-unit loops used to scan all G.features filtering
// by kind (with Set/string checks) every call. Kind membership is
// static per feature, so cache the filtered lists per feature array
// (relative order preserved, destroyed still read live). Length is
// part of the key: deployment pushes placed works onto G.features.
interface FeatureLists {
  blocking: FeatureRT[]; fenceStakes: FeatureRT[]; deployable: FeatureRT[];
  gates: FeatureRT[]; ladderWalls: FeatureRT[]; woods: FeatureRT[];
  barricades: FeatureRT[];
}
const featureListCache = new WeakMap<FeatureRT[],
  { len: number; lists: FeatureLists }>();
function featureLists(): FeatureLists {
  const feats = G.features;
  const hit = featureListCache.get(feats);
  if (hit && hit.len === feats.length) return hit.lists;
  const lists: FeatureLists = {
    blocking: [], fenceStakes: [], deployable: [],
    gates: [], ladderWalls: [], woods: [], barricades: [],
  };
  for (const f of feats) {
    const kind = f.def.kind;
    // Tagged barricades are solid until cleared (pure core above):
    // they join the blocking collision set and leave the fence
    // crossing-slow set. Plain fences keep the old behaviour.
    if (isBarricadeFeature(f.def)) {
      lists.blocking.push(f); lists.barricades.push(f);
    } else if (BLOCKING.has(kind)) lists.blocking.push(f);
    if ((kind === 'fence' && !isBarricadeFeature(f.def)) || kind === 'stakes')
      lists.fenceStakes.push(f);
    if (isDeployableKind(kind)) lists.deployable.push(f);
    if (kind === 'gate') lists.gates.push(f);
    if (kind === 'wall' && !(f.def.label || '').includes('Stone wall'))
      lists.ladderWalls.push(f);
    if (kind === 'woods') lists.woods.push(f);
  }
  featureListCache.set(feats, { len: feats.length, lists });
  return lists;
}

/** Mounted centre clearance vs features. The old .75 let the horse body
 *  (rendered ~1.3x, muzzle ~2.5m ahead of the soldier centre, rump/tail
 *  ~1.8m behind) clip through wall faces (Ian screenshot, Dec 21). */
export const MOUNTED_FEATURE_RADIUS = 1.15;
// Oriented horse capsule samples along the facing axis: nose, centre,
// rump. A plain circle either clips the muzzle head-on or hovers metres
// off the wall side-on; samples keep the whole length out of the rect.
const HORSE_SAMPLES = [
  { along: 2.0, r: .62 },                    // muzzle reach 2.62
  { along: 0, r: MOUNTED_FEATURE_RADIUS },   // centre / flank
  { along: -1.25, r: .6 },                   // rump+tail reach 1.85
];

// Last resolved position per body, for swept entry-side push-out. A gallop
// step is small (fastest horse 5.7 m/s, slot step <= ~0.4m per 1/30s
// substep, separation push <= .32m), far under a wall's 5m depth, so a
// body cannot tunnel in one step; but slot catch-up / separation can land
// a body past a rect centreline, where min-penetration push-out would
// eject it through the far face. Remembering where it came from lets us
// push back out the entry face instead. Steps over 2.6m are teleports /
// spawns / ladder placements, not movement: no sweep for those.
const lastResolved = new WeakMap<object, {x:number;z:number}>();
let treeMemoGrid: unknown = null, treeMemoCx = 0, treeMemoCz = 0;
const treeMemoBuckets: any[] = new Array(9);
function sweptPrev(m: {x:number;z:number}): {x:number;z:number} | undefined {
  const prev = lastResolved.get(m);
  if (!prev || Math.hypot(m.x - prev.x, m.z - prev.z) > 2.6) return undefined;
  return prev;
}

function resolvePointCollision(m: {x:number;z:number}, radius: number,
  checkFeatures: boolean, checkTrees: boolean,
  prev?: {x:number;z:number}) {
  for (const f of checkFeatures ? featureLists().blocking : []) {
    if (f.destroyed) continue;
    const dx = m.x - f.def.x, dz = m.z - f.def.z;
    if (Math.abs(dx) > f.def.w/2 + radius + 2.6 ||
        Math.abs(dz) > f.def.d/2 + radius + 2.6) continue;
    const rot = f.def.rot || 0;
    const cos = Math.cos(-rot), sin = Math.sin(-rot);
    let lx = dx*cos - dz*sin, lz = dx*sin + dz*cos;
    const hx = f.def.w/2 + radius, hz = f.def.d/2 + radius;
    const inside = Math.abs(lx) < hx && Math.abs(lz) < hz;
    let resolved = false;
    if (prev) {
      const pdx = prev.x - f.def.x, pdz = prev.z - f.def.z;
      const plx = pdx*cos - pdz*sin, plz = pdx*sin + pdz*cos;
      const prevOutside = Math.abs(plx) >= hx || Math.abs(plz) >= hz;
      if (prevOutside && (lx !== plx || lz !== plz)) {
        // slab entry/exit times for the prev->current segment
        const vx = lx - plx, vz = lz - plz;
        const txa = vx ? (-hx - plx) / vx : -Infinity, txb = vx ? (hx - plx) / vx : Infinity;
        const tza = vz ? (-hz - plz) / vz : -Infinity, tzb = vz ? (hz - plz) / vz : Infinity;
        const tEnter = Math.max(Math.min(txa, txb), Math.min(tza, tzb));
        const tExit = Math.min(Math.max(txa, txb), Math.max(tza, tzb));
        // crossed the interior (not just grazed a face while sliding along it)
        const tm = (Math.max(tEnter, 0) + Math.min(tExit, 1)) / 2;
        const crossed = tEnter < tExit && tExit > 0 && tEnter < 1 &&
          Math.abs(plx + vx * tm) < hx && Math.abs(plz + vz * tm) < hz;
        if (inside || crossed) {
          // push back out the entry face, keeping the tangential slide
          const entryAxisX = tEnter > 1e-6
            ? Math.min(txa, txb) > Math.min(tza, tzb)
            : Math.abs(plx) - hx > Math.abs(plz) - hz;
          if (entryAxisX) lx = Math.sign(plx || lx || 1) * hx;
          else lz = Math.sign(plz || lz || 1) * hz;
          resolved = true;
        }
      }
    }
    if (!resolved && inside) {
      const pushX = hx - Math.abs(lx), pushZ = hz - Math.abs(lz);
      if (pushX < pushZ) lx = Math.sign(lx || 1) * hx;
      else lz = Math.sign(lz || 1) * hz;
      resolved = true;
    }
    if (resolved) {
      const c2 = Math.cos(rot), s2 = Math.sin(rot);
      m.x = f.def.x + lx*c2 - lz*s2;
      m.z = f.def.z + lx*s2 + lz*c2;
    }
  }
  // tree trunks via static spatial hash (cell 4m). Neighbourhood
  // memo: nine string-key Map probes per man per tick dominated near
  // woods; consecutive men are clustered, so cache the last cell's
  // nine bucket arrays (same arrays, same visit order; fallT still
  // read live). The grid structure is static within a battle and
  // the memo keys on grid identity, so a new battle rebuilds it.
  if (!checkTrees) return;
  const tcx = Math.floor(m.x/4), tcz = Math.floor(m.z/4);
  if (treeMemoGrid !== G.treeGrid || treeMemoCx !== tcx || treeMemoCz !== tcz) {
    treeMemoGrid = G.treeGrid; treeMemoCx = tcx; treeMemoCz = tcz;
    let k = 0;
    for (let gx = tcx-1; gx <= tcx+1; gx++) for (let gz = tcz-1; gz <= tcz+1; gz++)
      treeMemoBuckets[k++] = G.treeGrid.get(gx+','+gz);
  }
  for (let k = 0; k < 9; k++) {
    const arr = treeMemoBuckets[k]; if (!arr) continue;
    for (const t of arr) {
      if (t.fallT > 0) continue;
      const dx = m.x - t.x, dz = m.z - t.z;
      if (Math.abs(dx) > radius + 1.2 || Math.abs(dz) > radius + 1.2) continue;
      const d2 = dx*dx + dz*dz, rr = radius + .34*t.s;
      if (d2 < rr*rr && d2 > 0.0001) {
        const d = Math.sqrt(d2);
        m.x = t.x + dx/d*rr; m.z = t.z + dz/d*rr;
      }
    }
  }
}

export function resolveFeatureCollision(m: {x:number;z:number}, radius: number, checkFeatures = true, checkTrees = true) {
  resolvePointCollision(m, radius, checkFeatures, checkTrees, sweptPrev(m));
  const prev = lastResolved.get(m);
  if (prev) { prev.x = m.x; prev.z = m.z; }
  else lastResolved.set(m, { x: m.x, z: m.z });
}

/** Mounted collision: resolve every horse-capsule sample, translating the
 *  soldier centre by each sample's correction, so nose and rump stay out
 *  of wall faces at any approach angle. */
const mountedScratchP = { x: 0, z: 0 };
const mountedScratchPrev = { x: 0, z: 0 };
export function resolveMountedCollision(m: {x:number;z:number}, facing: number,
  checkFeatures = true, checkTrees = true) {
  const prev = sweptPrev(m);
  const fx = Math.sin(facing), fz = -Math.cos(facing);
  let appliedX = 0, appliedZ = 0;
  for (let pass = 0; pass < 2; pass++) {
    for (const s of HORSE_SAMPLES) {
      const p = mountedScratchP;
      p.x = m.x + fx * s.along; p.z = m.z + fz * s.along;
      const beforeX = p.x, beforeZ = p.z;
      // prev sample shifted by corrections already applied, so the swept
      // segment is the body's own movement, not movement + correction
      let prevP: { x: number; z: number } | undefined;
      if (prev && pass === 0) {
        mountedScratchPrev.x = prev.x + fx * s.along + appliedX;
        mountedScratchPrev.z = prev.z + fz * s.along + appliedZ;
        prevP = mountedScratchPrev;
      }
      resolvePointCollision(p, s.r, checkFeatures, checkTrees, prevP);
      appliedX += p.x - beforeX; appliedZ += p.z - beforeZ;
      m.x += p.x - beforeX; m.z += p.z - beforeZ;
    }
  }
  const prevRec = lastResolved.get(m);
  if (prevRec) { prevRec.x = m.x; prevRec.z = m.z; }
  else lastResolved.set(m, { x: m.x, z: m.z });
}

// ---- melee collision framework ----
// Individual bodies, not unit rectangles: every alive man (and riderless
// horse) is a disc with a radius and an inverse mass. Contact men seek a
// ring at weapon-reach spacing around their nearest enemy; a multi-
// iteration positional solver then removes interpenetration, propagating
// push through the blob so lines bulge, deep formations shove shallow
// ones, cavalry stalls in depth and wraps around flanks, and a surrounded
// unit is engaged on every side instead of stalling against one centre.
//
// Decisions, tested in tests/collision.test.mjs:
// - Dead bodies are NOT obstacles. Corpses lie flat; men step over them.
//   Solid corpses would wall off every melee with its own dead and stall
//   pathing absurdly. The solver skips kind:'corpse' outright.
// - Riderless horses ARE soft bodies (r=.70, high inverse mass): they
//   step aside when pushed, so they read as animals in the way without
//   blocking a charge or a rout like a wall.
// - No enemy unit-centre repulsion (the old flat 7.5m): it forbade wrap
//   and surround and bounced charges off an invisible circle. Stall is
//   physical now - aggregate solver pressure opposing the unit's facing
//   drags its speed (pressureSpeedFactor), so depth/brace stall a charge
//   and a thin line lets it burst through.
//
// The block between the PURE markers has no imports and no game state so
// tests/collision.test.mjs can extract, transpile and simulate it
// directly (same reason ballistics.ts / walls.ts are pure; co-located
// here because movement/collision owns this one file).

// === PURE COLLISION CORE BEGIN ===
export interface CollisionBody {
  x: number; z: number; y?: number;
  r: number; invMass: number;
  side: string; kind: 'man' | 'horse' | 'corpse';
  weapon?: string; mounted?: boolean;
  idx: number;
  corrX: number; corrZ: number; // solver correction accumulated this call
  corrMag?: number;             // |corr| cache, maintained by the solver
  reach?: number;               // cached weaponReach(weapon, mounted)
  maxCorrection?: number;       // per-call correction budget (m)
  spread?: number;              // -1..1 tangential bias when seeking contact
  contact?: boolean;            // enemy within weapon reach (set by caller scan)
}

// ---- reusable typed-array spatial hash (engine-core lane) ----
// The old solver rebuilt a Map<number, CollisionBody[]> + one bucket
// array per occupied cell on every iteration (6x per separation call,
// 10Hz) plus again in overlapStats and the applySeparation contact
// scan: hundreds of short-lived arrays per call, pure GC churn. This
// scratch is grow-only typed arrays reused across calls: an open-
// addressing cell table (keys/heads/tails) + per-item next links.
// Items append at the cell tail, so within-cell order is insertion
// order and callers visiting cells in the same gx/gz order see pairs
// in EXACTLY the old Map-grid order - solver arithmetic (and hence
// battle outcomes) is bit-identical, only allocation changes.
// xs/zs are caller-filled SoA scratch (positions snapshot per build).
export interface SpatialScratch {
  keys: Int32Array; heads: Int32Array; tails: Int32Array;
  next: Int32Array; xs: Float64Array; zs: Float64Array;
  liveIdx: Int32Array; bad: Uint8Array; badList: Int32Array;
  usedSlots: Int32Array; usedCount: number;
  builds: number; grows: number; // proof counters: grows must flatline
}
export function makeSpatialScratch(): SpatialScratch {
  const table = 1024, items = 1024;
  return {
    keys: new Int32Array(table).fill(-1),
    heads: new Int32Array(table).fill(-1),
    tails: new Int32Array(table).fill(-1),
    next: new Int32Array(items), xs: new Float64Array(items),
    zs: new Float64Array(items), liveIdx: new Int32Array(items),
    bad: new Uint8Array(items), badList: new Int32Array(items),
    usedSlots: new Int32Array(table), usedCount: 0,
    builds: 0, grows: 0,
  };
}
/** Grow item arrays to hold n items. Call BEFORE filling xs/zs. */
export function spatialEnsureItems(s: SpatialScratch, n: number) {
  if (n <= s.next.length) return;
  let cap = s.next.length;
  while (cap < n) cap *= 2;
  s.next = new Int32Array(cap); s.xs = new Float64Array(cap);
  s.zs = new Float64Array(cap); s.liveIdx = new Int32Array(cap);
  s.bad = new Uint8Array(cap); s.badList = new Int32Array(cap);
  s.grows++;
}
function spatialEnsureTable(s: SpatialScratch, cells: number) {
  if (cells * 4 <= s.keys.length) return;
  let cap = s.keys.length;
  while (cells * 4 > cap) cap *= 2;
  s.keys = new Int32Array(cap).fill(-1);
  s.heads = new Int32Array(cap).fill(-1);
  s.tails = new Int32Array(cap).fill(-1);
  s.usedSlots = new Int32Array(cap);
  s.usedCount = 0;
  s.grows++;
}
const spatialKey = (cx: number, cz: number) => (cx + 200) * 1000 + (cz + 200);
function spatialSlot(s: SpatialScratch, key: number): number {
  const mask = s.keys.length - 1;
  let slot = (Math.imul(key, 2654435761) >>> 0) & mask;
  while (s.keys[slot] !== -1 && s.keys[slot] !== key)
    slot = (slot + 1) & mask;
  return slot;
}
/** Build the grid over items [0,count) using s.xs/s.zs positions.
 *  Item indices in the chains are the caller's indices. */
export function buildSpatialGrid(s: SpatialScratch, count: number, cell: number) {
  // Caller must spatialEnsureItems(count) before filling xs/zs, or a
  // grow here would discard the positions just written.
  spatialEnsureTable(s, count);
  for (let i = 0; i < s.usedCount; i++) {
    const slot = s.usedSlots[i];
    s.keys[slot] = -1; s.heads[slot] = -1; s.tails[slot] = -1;
  }
  s.usedCount = 0;
  s.builds++;
  for (let i = 0; i < count; i++) {
    const key = spatialKey(Math.floor(s.xs[i] / cell), Math.floor(s.zs[i] / cell));
    const slot = spatialSlot(s, key);
    if (s.keys[slot] === -1) {
      s.keys[slot] = key;
      s.usedSlots[s.usedCount++] = slot;
      s.heads[slot] = i;
    } else {
      s.next[s.tails[slot]] = i;
    }
    s.tails[slot] = i;
    s.next[i] = -1;
  }
}
/** First item index in cell (cx,cz), or -1. Walk with s.next[i]. */
export function spatialHead(s: SpatialScratch, cx: number, cz: number): number {
  const key = spatialKey(cx, cz);
  const slot = spatialSlot(s, key);
  return s.keys[slot] === key ? s.heads[slot] : -1;
}
// Shared scratch for solveSeparation/overlapStats (sequential use only;
// overlapStats runs after the solve loop, never nested inside it).
const solverScratch = makeSpatialScratch();
// Per-live-body |corr| at the iteration snapshot, for the solver's
// snapshot prune bound (see solveSeparation).
let snapCorrMag = new Float64Array(0);
export function solverScratchStats() {
  return { builds: solverScratch.builds, grows: solverScratch.grows,
    tableCap: solverScratch.keys.length, itemCap: solverScratch.next.length };
}

/** Foot disc radius. Diameter .68 < shieldwall file spacing .72 and line
 *  spacing .82 (units.ts), so a dressed formation is not born overlapping
 *  (the old .38 made every shieldwall man interpenetrate his neighbours). */
export const FOOT_RADIUS = .34;
/** Horse disc radius. Diameter 1.60 < mounted file spacing 1.7. */
export const MOUNTED_RADIUS = .80;
/** Riderless horse: smaller, and yields readily (see invMassFor). */
export const RIDERLESS_HORSE_RADIUS = .70;

/** Centre-to-centre fighting spacing a weapon wants, metres. Spear/pike
 *  holds men off, gladius/short sword works chest-to-chest, lance longest
 *  of all (but only until the charge stalls and swords come out - combat
 *  owner's call; spacing follows the weapon it reports). */
export function weaponReach(weapon: string | undefined, mounted = false): number {
  switch (weapon) {
    case 'lance': return 2.05;
    case 'pike': return 2.35; // PIKE_REACH_M in ballistics (literal: pure core is import-free)
    case 'spear': return 1.55;
    case 'falx': case 'axe': return 1.28;
    case 'musket': case 'rifle': case 'handgun': return 1.32; // bayonet fencing
    case 'sword': return mounted ? 1.5 : .98;
    case 'club': return .92;
    case 'bow': case 'crossbow': return .9; // caught in melee, no reach weapon
    default: return 1.0;
  }
}

/** Desired centre spacing for a fighting pair: weighted toward the longer
 *  weapon (the spearman mostly keeps his distance, the swordsman still
 *  closes part of it), never inside body contact. */
export function contactDistance(a: CollisionBody, b: CollisionBody): number {
  // reach cache: applySeparation fills it once per body per call; the
  // contact scan otherwise re-ran two weapon switches per enemy pair.
  const ra = a.reach ?? weaponReach(a.weapon, a.mounted);
  const rb = b.reach ?? weaponReach(b.weapon, b.mounted);
  const reach = .65 * Math.max(ra, rb) + .35 * Math.min(ra, rb);
  return Math.max(a.r + b.r + .04, reach);
}

/** Inverse mass = how easily a body is shoved. A horse at speed ploughs;
 *  braced shieldwall/square/schiltron foot barely gives; routing men are
 *  bowled over; a riderless horse steps aside. */
export function invMassFor(o: {
  kind?: string; mounted?: boolean; formation?: string;
  routing?: boolean; speedNow?: number;
}): number {
  if (o.kind === 'horse') return 2.6;
  if (o.kind === 'corpse') return 0;
  if (o.mounted) {
    const momentum = Math.max(1, (o.speedNow ?? 0) / 3.1); // charge ploughs
    return .2 / momentum;
  }
  let im = 1;
  const f = o.formation;
  if (f === 'shieldwall' || f === 'square' || f === 'schiltron' || f === 'testudo') im = .42;
  else if (f === 'column') im = .8;
  else if (f === 'loose') im = 1.2;
  if (o.routing) im = 1.5;
  return im;
}

export interface OverlapStats {
  men: number; pairs: number; severe: number;
  maxOverlap: number; interpenetrating: number; pctInterpenetrating: number;
}

/** Measurable interpenetration: pairs closer than body contact, severe =
 *  centres inside half the contact distance, % of men overlapped by >2cm. */
export function overlapStats(bodies: CollisionBody[]): OverlapStats {
  const sc = solverScratch, cell = 2.6;
  spatialEnsureItems(sc, bodies.length);
  let liveCount = 0, men = 0;
  for (let i = 0; i < bodies.length; i++) {
    const b = bodies[i];
    if (b.kind === 'corpse') continue;
    if (b.kind === 'man') men++;
    sc.liveIdx[liveCount] = i;
    sc.xs[liveCount] = b.x; sc.zs[liveCount] = b.z;
    liveCount++;
  }
  buildSpatialGrid(sc, liveCount, cell);
  let pairs = 0, severe = 0, maxOverlap = 0, badCount = 0;
  let maxR = 0;
  for (let li = 0; li < liveCount; li++) {
    const r = bodies[sc.liveIdx[li]].r;
    if (r > maxR) maxR = r;
  }
  const keys = sc.keys, heads = sc.heads, next = sc.next;
  const xs = sc.xs, zs = sc.zs, liveIdx = sc.liveIdx;
  const mask = keys.length - 1;
  for (let li = 0; li < liveCount; li++) {
    const b = bodies[liveIdx[li]];
    const bx = xs[li], bz = zs[li], prune = b.r + maxR;
    const cx = Math.floor(b.x / cell), cz = Math.floor(b.z / cell);
    for (let gx = cx - 1; gx <= cx + 1; gx++) for (let gz = cz - 1; gz <= cz + 1; gz++) {
      const key = (gx + 200) * 1000 + (gz + 200);
      let slot = (Math.imul(key, 2654435761) >>> 0) & mask;
      while (keys[slot] !== -1 && keys[slot] !== key) slot = (slot + 1) & mask;
      for (let ni = keys[slot] === key ? heads[slot] : -1; ni !== -1; ni = next[ni]) {
        // Snapshot prune (positions do not move during stats): a pair
        // farther apart than b.r + maxR on either axis cannot overlap.
        // Skips only pairs the hypot check below would reject, in the
        // same visit order, so pair counts are unchanged.
        const sdx = xs[ni] - bx;
        if (sdx > prune || sdx < -prune) continue;
        const sdz = zs[ni] - bz;
        if (sdz > prune || sdz < -prune) continue;
        const n = bodies[liveIdx[ni]];
        if (n.idx <= b.idx) continue;
        if (Math.abs((b.y ?? 0) - (n.y ?? 0)) > 2.5) continue; // wall walk vs ground
        const d = Math.hypot(n.x - b.x, n.z - b.z), rr = b.r + n.r;
        if (d >= rr) continue;
        pairs++; maxOverlap = Math.max(maxOverlap, rr - d);
        if (d < rr * .5) severe++;
        if (rr - d > .02) {
          if (!sc.bad[li]) { sc.bad[li] = 1; sc.badList[badCount++] = li; }
          if (!sc.bad[ni]) { sc.bad[ni] = 1; sc.badList[badCount++] = ni; }
        }
      }
    }
  }
  for (let i = 0; i < badCount; i++) sc.bad[sc.badList[i]] = 0;
  return { men, pairs, severe, maxOverlap,
    interpenetrating: badCount,
    pctInterpenetrating: men ? badCount / men * 100 : 0 };
}

/** Positional separation solver (Gauss-Seidel projection, spatial hash).
 *  Iterations are the push-propagation mechanism: a shove at the contact
 *  line travels rank to rank within one call, so the blob bulges instead
 *  of the front rank absorbing everything and interpenetrating. Each
 *  body has a per-call correction budget so nothing teleports; a body
 *  that exhausts its budget hands its share to the other body. Coincident
 *  men (the old solver skipped d~0 forever - a permanent stall) split
 *  along a deterministic direction. Corpses never participate. */
export function solveSeparation(bodies: CollisionBody[],
  opts: { iterations?: number; maxCorrection?: number } = {}): OverlapStats {
  const iterations = opts.iterations ?? 4;
  const defMaxCorr = opts.maxCorrection ?? .6;
  const sc = solverScratch, cell = 2.6;
  spatialEnsureItems(sc, bodies.length);
  let liveCount = 0, maxR = 0;
  for (let i = 0; i < bodies.length; i++) {
    const b = bodies[i];
    if (b.kind === 'corpse') continue;
    b.corrX = 0; b.corrZ = 0; b.corrMag = 0;
    if (b.r > maxR) maxR = b.r;
    sc.liveIdx[liveCount++] = i;
  }
  if (snapCorrMag.length < liveCount) snapCorrMag = new Float64Array(liveCount);
  const liveIdx = sc.liveIdx, xs = sc.xs, zs = sc.zs;
  for (let it = 0; it < iterations; it++) {
    // Grid snapshot at iteration start (positions mutate during the
    // sweep; cell lookup below uses live b.x exactly as the old code).
    // maxDisp bounds any body's displacement since the snapshot:
    // position change is exactly corr - corrSnapshot, the budget
    // logic keeps |corr| <= cap, so |disp| <= cap + |corrSnapshot|.
    // (Not just the remaining budget: corr can reverse direction
    // across moves within an iteration.)
    let maxDisp = 0;
    for (let li = 0; li < liveCount; li++) {
      const b = bodies[liveIdx[li]];
      xs[li] = b.x; zs[li] = b.z;
      snapCorrMag[li] = b.corrMag ?? 0;
      const disp = (b.maxCorrection ?? defMaxCorr) + snapCorrMag[li];
      if (disp > maxDisp) maxDisp = disp;
    }
    buildSpatialGrid(sc, liveCount, cell);
    // Refresh after build: the table may have grown (arrays replaced).
    const keys = sc.keys, heads = sc.heads, next = sc.next;
    const mask = keys.length - 1;
    let any = false;
    for (let li = 0; li < liveCount; li++) {
      const b = bodies[liveIdx[li]];
      // Snapshot prune: a candidate farther than this on either
      // snapshot axis cannot be within b.r + maxR live (displacement
      // bound above), so the d2 check would reject it. Pruning skips
      // only rejected pairs, in the same visit order: Gauss-Seidel
      // sequence and arithmetic are bit-identical.
      const prune = b.r + maxR + (b.maxCorrection ?? defMaxCorr)
        + snapCorrMag[li] + maxDisp;
      const bx = xs[li], bz = zs[li];
      const cx = Math.floor(b.x / cell), cz = Math.floor(b.z / cell);
      for (let gx = cx - 1; gx <= cx + 1; gx++) for (let gz = cz - 1; gz <= cz + 1; gz++) {
        const key = (gx + 200) * 1000 + (gz + 200);
        let slot = (Math.imul(key, 2654435761) >>> 0) & mask;
        while (keys[slot] !== -1 && keys[slot] !== key) slot = (slot + 1) & mask;
        for (let ni = keys[slot] === key ? heads[slot] : -1; ni !== -1; ni = next[ni]) {
          const sdx = xs[ni] - bx;
          if (sdx > prune || sdx < -prune) continue;
          const sdz = zs[ni] - bz;
          if (sdz > prune || sdz < -prune) continue;
          const n = bodies[liveIdx[ni]];
          if (n.idx <= b.idx) continue;
          if (Math.abs((b.y ?? 0) - (n.y ?? 0)) > 2.5) continue;
          let dx = n.x - b.x, dz = n.z - b.z;
          const rr = b.r + n.r;
          const d2 = dx * dx + dz * dz;
          if (d2 >= (rr - .002) * (rr - .002)) continue;
          const d = Math.sqrt(d2);
          let ux: number, uz: number, overlap: number;
          if (d < 1e-4) { // coincident: deterministic split, never stall
            // The split direction must be a UNIT vector: the old code set
            // dx=cos(a) with d=1e-4, so ux=dx/d was ~10000x and men were
            // flung kilometres in one call (square/schiltron corner men
            // spawn coincident, so this fired at battle start).
            const a = ((b.idx * 73856093) ^ (n.idx * 19349663)) % 628 / 100;
            ux = Math.cos(a); uz = Math.sin(a); overlap = rr;
          } else {
            ux = dx / d; uz = dz / d; overlap = rr - d;
          }
          const wSum = b.invMass + n.invMass;
          if (wSum <= 0) continue;
          let moveB = overlap * b.invMass / wSum;
          let moveN = overlap * n.invMass / wSum;
          // per-call budgets: exhausted body hands its share across.
          // corrMag is sqrt(corrX^2+corrZ^2) maintained after every
          // move below - the identical value the old code recomputed
          // with two sqrts per overlapping pair.
          const budgetB = (b.maxCorrection ?? defMaxCorr) - (b.corrMag ?? 0);
          const budgetN = (n.maxCorrection ?? defMaxCorr) - (n.corrMag ?? 0);
          if (moveB > budgetB) { moveN += moveB - Math.max(0, budgetB); moveB = Math.max(0, budgetB); }
          if (moveN > budgetN) { moveB += moveN - Math.max(0, budgetN); moveN = Math.max(0, budgetN); }
          moveB = Math.min(moveB, Math.max(0, budgetB));
          moveN = Math.min(moveN, Math.max(0, budgetN));
          if (moveB <= 0 && moveN <= 0) continue;
          any = true;
          b.x -= ux * moveB; b.z -= uz * moveB; b.corrX -= ux * moveB; b.corrZ -= uz * moveB;
          n.x += ux * moveN; n.z += uz * moveN; n.corrX += ux * moveN; n.corrZ += uz * moveN;
          b.corrMag = Math.sqrt(b.corrX * b.corrX + b.corrZ * b.corrZ);
          n.corrMag = Math.sqrt(n.corrX * n.corrX + n.corrZ * n.corrZ);
        }
      }
    }
    if (!any) break;
  }
  return overlapStats(bodies);
}

/** One step of contact seeking: move to the weapon-reach ring around the
 *  nearest enemy, arriving gently (no overshoot into interpenetration),
 *  backing out if crushed inside it, with a small tangential drift so
 *  several attackers spread around a defender instead of stacking on one
 *  point. Routing enemies are closed on tighter (cut down from behind). */
export function seekContactStep(man: CollisionBody, enemy: CollisionBody,
  dt: number, maxSpeed: number, enemyRouting = false,
  ally?: CollisionBody): { x: number; z: number; dist: number; desired: number } {
  const dx = enemy.x - man.x, dz = enemy.z - man.z;
  const dist = Math.hypot(dx, dz) || 1e-4;
  const desired = contactDistance(man, enemy) * (enemyRouting ? .82 : 1);
  const ux = dx / dist, uz = dz / dist;
  const gap = dist - desired;
  let step: number;
  if (gap > 0) {
    step = Math.min(gap, maxSpeed * dt * Math.max(enemyRouting ? .55 : .16, Math.min(1, gap / 1.1)));
    // Never seek-step inside body contact: between 10Hz separation solves
    // a fast seeker (and his target closing too) could transiently
    // interpenetrate by ~20cm. The ring is the floor, bodies are the wall.
    step = Math.min(step, Math.max(0, dist - (man.r + enemy.r + .03)));
  } else step = Math.max(gap, -maxSpeed * .55 * dt); // crushed: give ground slowly, solver does the rest
  let x = man.x + ux * step, z = man.z + uz * step;
  if (Math.abs(gap) < 1.6 && man.spread) {
    const tang = man.spread * .15 * dt * Math.max(0, 1 - Math.abs(gap) / 1.6);
    x += -uz * tang; z += ux * tang;
  }
  // Two seekers converging on one enemy must not step through each other
  // between solves (the worst transient overlap was own-side, .20m).
  if (ally) {
    // Cap the step so it does not worsen ally overlap (already-compressed
    // men may still creep apart / along), never a hard freeze.
    const rr = man.r + ally.r;
    const d0 = Math.hypot(ally.x - man.x, ally.z - man.z);
    const floor = Math.min(rr, d0) - .005;
    let scale = 1;
    while (scale > .25 && Math.hypot(ally.x - (man.x + (x - man.x) * scale),
        ally.z - (man.z + (z - man.z) * scale)) < floor) scale -= .25;
    x = man.x + (x - man.x) * scale; z = man.z + (z - man.z) * scale;
  }
  return { x, z, dist, desired };
}

/** Charge/advance drag from aggregate contact pressure: oppVel is the
 *  mean solver correction opposing the unit's facing, m/s. A thin line
 *  barely registers; a deep braced block pushes back as fast as the
 *  charge advances and the unit stalls physically, then wraps. */
export function pressureSpeedFactor(oppVel: number, speed: number): number {
  if (oppVel <= 0) return 1;
  return Math.max(.12, Math.min(1, 1 - oppVel / Math.max(1.2, speed * 1.15)));
}

/** Overhang fold (footage clip 4, INFANTRY_DEPTH_EVAL): a wide unit in
 *  melee with a narrow one must not leave its wing files dressed in
 *  empty air 10-19m past the enemy flank. Men beyond the enemy
 *  half-width get a target on the enemy footprint perimeter - edge
 *  files take the front flank, farther files walk deeper along the
 *  flank face, wing tips come around the rear corner and across the
 *  rear face - so the line visibly curls into a U and contactMen
 *  (who combat/morale read) reflects frontage, not just headcount.
 *  Pure: frame/target/step here, game wiring in updateUnitMovement,
 *  acceptance sim in tests/overhang-fold.test.mjs. */
export interface FoldFrame {
  cx: number; cz: number;                 // enemy men centroid
  rightX: number; rightZ: number;         // enemy local +lat axis
  fwdX: number; fwdZ: number;             // enemy local +dep axis, toward the attacker (front)
  halfWidth: number;                      // robust enemy half frontage, m
  front: number; rear: number;            // robust dep extremes rel centroid (front > rear)
  depth: number;                          // front - rear
}
export interface FoldTarget {
  x: number; z: number; lat: number; dep: number;
  side: -1 | 1; rear: boolean;            // rear = target is on/behind the rear face
}

// Perf: foldFrameFor/overhangFoldFrame run per engaged foot unit per
// tick and used to allocate three arrays and sort them (O(n log n))
// just to read three order statistics. Quickselect on pooled scratch
// returns the identical element value sorted[k] would (duplicates
// included - the value at rank k is unique), in O(n) with no alloc.
let foldScratchA = new Float64Array(256);
let foldScratchB = new Float64Array(256);
function foldScratch(which: 'A' | 'B', n: number): Float64Array {
  if (which === 'A') {
    if (foldScratchA.length < n) foldScratchA = new Float64Array(n * 2);
    return foldScratchA;
  }
  if (foldScratchB.length < n) foldScratchB = new Float64Array(n * 2);
  return foldScratchB;
}
/** Value at rank k (0-based) of arr[0..n), as if sorted ascending.
 *  Deterministic median-of-three quickselect; mutates arr[0..n). */
function foldSelectK(arr: Float64Array, n: number, k: number): number {
  let lo = 0, hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    // median-of-three pivot value
    const a = arr[lo], b = arr[mid], c = arr[hi];
    const pivot = a < b ? (b < c ? b : a < c ? c : a)
      : (a < c ? a : b < c ? c : b);
    // Hoare partition around pivot value
    let i = lo, j = hi;
    while (i <= j) {
      while (arr[i] < pivot) i++;
      while (arr[j] > pivot) j--;
      if (i <= j) {
        const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
        i++; j--;
      }
    }
    if (k <= j) hi = j;
    else if (k >= i) lo = i;
    else break; // k inside the pivot-equal band: arr[k] === pivot
  }
  return arr[k];
}
function foldQuantileScratch(arr: Float64Array, n: number, q: number): number {
  if (!n) return 0;
  const i = Math.min(n - 1, Math.max(0, Math.floor(q * n)));
  return foldSelectK(arr, n, i);
}

/** Enemy footprint frame from its alive men. Extremes are robust
 *  quantiles, not max: one enemy man seeking out past his flank must
 *  not inflate the half-width and switch the fold off, and the frame
 *  must not jump as flank men die. Front is whichever dep extreme
 *  faces the attacker, so the fold wraps the footprint actually being
 *  fought, whatever the slot/facing convention that placed the men. */
export function foldFrameFor(enemyMen: { x: number; z: number }[],
  enemyFacing: number, attackerX: number, attackerZ: number): FoldFrame | null {
  if (enemyMen.length < 6) return null;
  let cx = 0, cz = 0;
  for (const m of enemyMen) { cx += m.x; cz += m.z; }
  cx /= enemyMen.length; cz /= enemyMen.length;
  const rightX = Math.cos(enemyFacing), rightZ = Math.sin(enemyFacing);
  let fwdX = Math.sin(enemyFacing), fwdZ = -Math.cos(enemyFacing);
  if ((attackerX - cx) * fwdX + (attackerZ - cz) * fwdZ < 0) { fwdX = -fwdX; fwdZ = -fwdZ; }
  const n = enemyMen.length;
  const absLat = foldScratch('A', n), deps = foldScratch('B', n);
  for (let i = 0; i < n; i++) {
    const dx = enemyMen[i].x - cx, dz = enemyMen[i].z - cz;
    absLat[i] = Math.abs(dx * rightX + dz * rightZ);
    deps[i] = dx * fwdX + dz * fwdZ;
  }
  const halfWidth = foldQuantileScratch(absLat, n, .92) + .25;
  const front = foldQuantileScratch(deps, n, .95);
  const rear = foldQuantileScratch(deps, n, .05);
  return { cx, cz, rightX, rightZ, fwdX, fwdZ,
    halfWidth, front, rear, depth: Math.max(1, front - rear) };
}

export function foldLocal(frame: FoldFrame, x: number, z: number): { lat: number; dep: number } {
  const dx = x - frame.cx, dz = z - frame.cz;
  return { lat: dx * frame.rightX + dz * frame.rightZ,
    dep: dx * frame.fwdX + dz * frame.fwdZ };
}
export function foldWorld(frame: FoldFrame, lat: number, dep: number): { x: number; z: number } {
  return { x: frame.cx + lat * frame.rightX + dep * frame.fwdX,
    z: frame.cz + lat * frame.rightZ + dep * frame.fwdZ };
}

/** Gate + frame in one call: fold only on a clear frontage overhang
 *  (own span projected on the enemy lat axis beats the enemy span by
 *  35% + 2m) with the two frontages actually overlapping. Wide-vs-wide
 *  and narrow-vs-narrow (span ratio ~1) return null and keep the old
 *  seek/slot behaviour exactly; a pure flank/rear attack (no lat
 *  overlap) also returns null - normal contact seeking already owns it.
 *  dressedSpan is the caller's formation width: the gate must read the
 *  dressed frontage, not the live span, or the fold self-extinguishes -
 *  a successful wrap shrinks the live span to the enemy's, the gate
 *  closes, and non-contact wing men walk back to their dressed slots
 *  (measured: 32x3 vs 16x6 span fully rebounded to dressed by +20s). */
export function overhangFoldFrame(ownMen: { x: number; z: number }[],
  enemyMen: { x: number; z: number }[], enemyFacing: number,
  ownX: number, ownZ: number, dressedSpan?: number): FoldFrame | null {
  const frame = foldFrameFor(enemyMen, enemyFacing, ownX, ownZ);
  if (!frame || ownMen.length < 6) return null;
  const n = ownMen.length;
  const lats = foldScratch('A', n);
  for (let i = 0; i < n; i++) {
    const dx = ownMen[i].x - frame.cx, dz = ownMen[i].z - frame.cz;
    lats[i] = dx * frame.rightX + dz * frame.rightZ;
  }
  const ownLo = foldQuantileScratch(lats, n, .04);
  const ownHi = foldQuantileScratch(lats, n, .96);
  const ownSpan = dressedSpan ?? (ownHi - ownLo), enemySpan = frame.halfWidth * 2;
  if (ownSpan < enemySpan * 1.35 + 2) return null;
  if (ownHi < -frame.halfWidth || ownLo > frame.halfWidth) return null; // no frontage overlap
  return frame;
}

/** Perimeter target for one overhang man, or null if he is inside the
 *  enemy frontage (normal contact seek owns him). How far past the
 *  flank his DRESSED file stands maps to how far around the perimeter
 *  he aims: edge files -> front flank, mid wing -> flank face, wing
 *  tips -> rear corner and across the rear face (second row behind it
 *  if the wing is longer than flank + rear). dressedLat is his slot's
 *  lat in the enemy frame; it must not be his live lat, or the target
 *  collapses back to the front corner as soon as he reaches the flank
 *  face (|lat| ~ halfWidth + reach reads as a barely-overhanging edge
 *  file) and nobody ever reaches the rear - measured 0 men at the rear
 *  at +20s with live-lat targets. alongOffset queues rear ranks /
 *  jittered men along the perimeter instead of stacking every rank of
 *  a file on one point. Targets sit one weapon-reach outside the
 *  footprint faces, i.e. exactly where contactMen counts him. */
export function overhangFoldTarget(man: { x: number; z: number }, frame: FoldFrame,
  opts: { reach?: number; spacing?: number; alongOffset?: number;
    dressedLat?: number } = {}): FoldTarget | null {
  const reach = opts.reach ?? .98, spacing = opts.spacing ?? .82;
  const lat = opts.dressedLat ?? foldLocal(frame, man.x, man.z).lat;
  const over = Math.abs(lat) - frame.halfWidth;
  if (over < .55) return null;
  const side: -1 | 1 = lat >= 0 ? 1 : -1;
  // Perimeter targets are packed slightly tighter than dressed file
  // spacing (.95): the queue behind compresses the ring toward body
  // spacing, which is how a real wrap puts more men in contact than
  // the defender's perimeter file count, without collapsing to a blob
  // at the front corner (measured: .8 underfills the rear, 1.05
  // spreads targets past the rear face into a second row).
  const along = Math.max(0, (over - .55) * .95 + (opts.alongOffset ?? 0));
  const flankRun = frame.depth + reach * .6;
  let tLat: number, tDep: number, rear = false;
  if (along <= flankRun) {
    tLat = side * (frame.halfWidth + reach);
    tDep = frame.front + reach * .35 - along;
  } else {
    rear = true;
    const past = along - flankRun;
    if (past <= frame.halfWidth * 2) {
      tDep = frame.rear - reach;
      tLat = side * (frame.halfWidth - past);
    } else { // rear face full: second row behind it, folding back out
      const past2 = past - frame.halfWidth * 2;
      tDep = frame.rear - reach - spacing;
      tLat = side * Math.min(frame.halfWidth, past2 - frame.halfWidth);
    }
  }
  const w = foldWorld(frame, tLat, tDep);
  return { x: w.x, z: w.z, lat: tLat, dep: tDep, side, rear };
}

/** One step toward a fold target. Rear-face targets route via the
 *  rear corner on the man's own side: the straight line from a wing
 *  tip to the rear face cuts through the enemy block, and shoving
 *  through its ranks is interpenetration, not a wrap. Flank targets
 *  are safe straight (both endpoints outside the flank face). Arrival
 *  eases off; the ally cap mirrors seekContactStep so two folders
 *  converging between 10Hz solves do not step through each other. */
export function foldStep(man: CollisionBody, target: FoldTarget, frame: FoldFrame,
  dt: number, maxSpeed: number, ally?: CollisionBody):
  { x: number; z: number; dist: number; viaCorner: boolean } {
  const reach = Math.abs(target.lat) - frame.halfWidth > .2
    ? Math.abs(target.lat) - frame.halfWidth : .98;
  let tx = target.x, tz = target.z, viaCorner = false;
  if (target.rear) {
    const { lat, dep } = foldLocal(frame, man.x, man.z);
    if (dep > frame.rear - reach * .5 && Math.abs(lat) > frame.halfWidth) {
      const corner = foldWorld(frame,
        target.side * (frame.halfWidth + reach), frame.rear - reach);
      if (Math.hypot(corner.x - man.x, corner.z - man.z) > .8) {
        tx = corner.x; tz = corner.z; viaCorner = true;
      }
    }
  }
  const dx = tx - man.x, dz = tz - man.z;
  const dist = Math.hypot(dx, dz) || 1e-4;
  const ease = viaCorner ? 1 : Math.max(.25, Math.min(1, dist / 1.4));
  const step = Math.min(dist, maxSpeed * dt * ease);
  let x = man.x + dx / dist * step, z = man.z + dz / dist * step;
  if (ally) {
    const rr = man.r + ally.r;
    const d0 = Math.hypot(ally.x - man.x, ally.z - man.z);
    const floor = Math.min(rr, d0) - .005;
    let scale = 1;
    while (scale > .25 && Math.hypot(ally.x - (man.x + (x - man.x) * scale),
        ally.z - (man.z + (z - man.z) * scale)) < floor) scale -= .25;
    x = man.x + (x - man.x) * scale; z = man.z + (z - man.z) * scale;
  }
  return { x, z, dist, viaCorner };
}

/** Friendly unit-centre avoidance (formations shoulder aside instead of
 *  passing through each other). Pure so tests/idle-circles.test.mjs can
 *  simulate it exactly as applySeparation runs it.
 *
 *  ROOT CAUSE of the Agincourt idle circles (Ian, Dec 22): the old inline
 *  push gave a `+perp*1.15 - u*.25` and b `-perp*1.15 - u*.25` (b's radial
 *  term had the wrong sign - toward a, not away). In the relative frame
 *  the radial terms cancel exactly and the tangential terms add, so the
 *  separation vector purely ROTATED at constant length: any friendly
 *  pair inside minD orbited each other forever at up to ~4 m/s, never
 *  resolving. Agincourt spawns Henry 7m behind the Centre Battle with
 *  minD floored at 9m, so it fired at t=0 with no command, then the
 *  orbiting pair drifted into neighbours and chained.
 *
 *  Fix, three parts:
 *  - Radial separation is truly radial (a away from b, b away from a),
 *    split by mobility, so overlap shrinks monotonically and settles.
 *  - Two idle units are never pushed at all: a deployment is authored
 *    (general behind the line, echelon behind a wing) and men-level
 *    separation already keeps bodies apart. No command, no motion.
 *  - Passage of lines: a unit that is actually closing on a friendly
 *    sidesteps to its OWN right (facing-based, so head-on units step
 *    opposite ways in world space and relative lateral separation
 *    grows) while the radial term fades, instead of the old
 *    separation-perpendicular shear that orbited. An idle unit is an
 *    anchor (low mobility): the mover does the avoiding. The one
 *    exception is an unstoppable router (active, mobility 0): the idle
 *    unit steps aside out of his path.
 *  active = has an order/destination, is routing, or is already moving.
 *  mobility = 0 routing (never pushed), 1 active, .08 idle anchor. */
export interface FriendlyBody {
  x: number; z: number; vx: number; vz: number; facing: number;
  mobility: number; active: boolean;
}
export function friendlyAvoidanceStep(a: FriendlyBody, b: FriendlyBody,
  minD: number, dt: number): { ax: number; az: number; bx: number; bz: number } {
  const zero = { ax: 0, az: 0, bx: 0, bz: 0 };
  if (dt <= 0) return zero;
  let dx = b.x - a.x, dz = b.z - a.z;
  let d = Math.hypot(dx, dz);
  // A routing unit is a dissolving crowd, not a dressed block: its centre
  // bubble shrinks so friendlies step aside a few metres instead of being
  // snowploughed ahead of it at full minD.
  const unstoppable = (a.active && a.mobility === 0) || (b.active && b.mobility === 0);
  const overlap = minD * (unstoppable ? .55 : 1) - d;
  if (overlap <= 0) return zero;
  if (!a.active && !b.active) return zero; // authored deployment: hold still
  if (d < .01) { // coincident centres: split along a's right, deterministic
    dx = Math.cos(a.facing) * .01; dz = Math.sin(a.facing) * .01; d = .01;
  }
  const ux = dx / d, uz = dz / d;
  // Closing speed along the centre line (a toward b plus b toward a).
  const closing = (a.vx - b.vx) * ux + (a.vz - b.vz) * uz;
  const headOn = Math.max(0, Math.min(1, closing / 2.5));
  // Radial separation: exponential settle, capped; fades when head-on so
  // passage is a sidestep, not a bounce back along the line of march.
  // Against a router the radial term is nearly all snowplough (it pushes
  // the idle unit ahead of him); the sidestep below does the clearing.
  const sepRate = Math.min(overlap * 1.8, 2.6) * (1 - .75 * headOn) *
    (unstoppable ? .25 : 1);
  const sep = Math.min(overlap, sepRate * dt);
  const mobSum = a.mobility + b.mobility;
  const shareA = mobSum > 0 ? a.mobility / mobSum : .5;
  let ax = -ux * sep * shareA, az = -uz * sep * shareA;
  let bx = ux * sep * (1 - shareA), bz = uz * sep * (1 - shareA);
  // Lateral sidestep, own right = (cos facing, sin facing) (slotWorld's
  // local +x). Only a closing unit steps; an idle unit steps only to
  // clear an unstoppable router, away from his line of flight.
  const latRate = Math.min(overlap * 2.2, 3.2) * headOn;
  if (latRate > 0) {
    const lat = latRate * dt;
    const stepAside = (self: FriendlyBody, other: FriendlyBody) => {
      if (self.active && self.mobility > 0)
        return { x: Math.cos(self.facing) * lat, z: Math.sin(self.facing) * lat };
      if (!self.active && other.active && other.mobility === 0) {
        // perpendicular to the router's velocity, signed away from him
        const sp = Math.hypot(other.vx, other.vz) || 1;
        let px = -other.vz / sp, pz = other.vx / sp;
        if (px * (self.x - other.x) + pz * (self.z - other.z) < 0) { px = -px; pz = -pz; }
        return { x: px * lat, z: pz * lat };
      }
      return { x: 0, z: 0 };
    };
    const la = stepAside(a, b), lb = stepAside(b, a);
    ax += la.x; az += la.z; bx += lb.x; bz += lb.z;
  }
  // Per-unit correction budget, same spirit as the men solver: a hitch
  // in dt must not teleport a formation centre.
  const cap = 3.2 * dt + .02;
  const capVec = (x: number, z: number) => {
    const m = Math.hypot(x, z);
    return m > cap ? { x: x / m * cap, z: z / m * cap } : { x, z };
  };
  const ca = capVec(ax, az), cb = capVec(bx, bz);
  return { ax: ca.x, az: ca.z, bx: cb.x, bz: cb.z };
}

// ---- formation movement: slot assignment + wheel/about-face rate ----
// Slot assignment used to be centre-out greedy alone (nearest men
// first): outer men were left the far slots and crossed through the
// formation on every casualty/formation change (measured 2-9% of
// path pairs crossing on transitions). Seeding with that greedy and
// then bounded pairwise-swap improvement on linear travel is
// deterministic, never worse in mean travel, and untangles paths to
// ~0% crossing - which is also what makes a wheel/about-face re-dress
// instead of dragging every slot rigidly around the centre.
// Pooled distance matrix for assignSlotsOptimal: reassignment fires
// on every casualty (alive count is in the assignment key), and the
// swap scan used to recompute four Math.hypot per pair per accepted
// swap - hundreds of thousands of hypots for one death in a big unit.
// The matrix holds the identical hypot values, computed once; every
// comparison and gain below reads them in the same order, so the
// assignment chosen is bit-identical.
let assignDist = new Float64Array(0);
export function assignSlotsOptimal(
  men: { lx: number; lz: number }[],
  slots: { x: number; z: number }[],
): number[] {
  const n = men.length, m = slots.length;
  const out = new Array<number>(n).fill(-1);
  if (!n || !m) return out;
  if (assignDist.length < n * m) assignDist = new Float64Array(n * m);
  const dm = assignDist;
  for (let i = 0; i < n; i++) {
    const lx = men[i].lx, lz = men[i].lz, base = i * m;
    for (let j = 0; j < m; j++)
      dm[base + j] = Math.hypot(slots[j].x - lx, slots[j].z - lz);
  }
  const dist = (i: number, j: number) => dm[i * m + j];
  // Seed: centre-out greedy (the old assignment).
  const free = new Set(slots.map((_, j) => j));
  const order = men.map((_, i) => i).sort((a, b) =>
    (Math.hypot(men[a].lx, men[a].lz) - Math.hypot(men[b].lx, men[b].lz))
    || (a - b));
  for (const i of order) {
    let best = -1, bestD = Infinity;
    for (const j of free) { const d = dist(i, j); if (d < bestD) { bestD = d; best = j; } }
    if (best >= 0) { out[i] = best; free.delete(best); }
  }
  for (let i = 0; i < n; i++) if (out[i] < 0) { // more men than slots
    let best = 0, bestD = Infinity;
    for (let j = 0; j < m; j++) { const d = dist(i, j); if (d < bestD) { bestD = d; best = j; } }
    out[i] = best;
  }
  // Pairwise swap improvement on LINEAR travel, bounded: each accepted
  // swap strictly lowers total travel (so mean travel can never be
  // worse than the old greedy), and in practice it also untangles the
  // paths - measured crossing 2-9% -> ~0% on line/column/shieldwall/
  // loose transitions, where squared-cost matching traded crossing
  // for a shorter tail. Cap is a safety bound; swaps run out first.
  for (let swaps = 0; swaps < n * 3; swaps++) {
    let bi = -1, bk = -1, bestGain = 1e-6;
    for (let i = 0; i < n; i++) for (let k = i + 1; k < n; k++) {
      if (out[i] === out[k]) continue;
      const gain = dm[i * m + out[i]] + dm[k * m + out[k]]
        - dm[i * m + out[k]] - dm[k * m + out[i]];
      if (gain > bestGain) { bestGain = gain; bi = i; bk = k; }
    }
    if (bi < 0) break;
    const t = out[bi]; out[bi] = out[bk]; out[bk] = t;
  }
  return out;
}

/** Facing turn rate for a formation of this width. A rigid slot frame
 *  rotating at the old flat 1.05 rad/s demanded ~15 m/s from the
 *  outer file of a 30m line; men cut the corner, crossed, and the
 *  block twisted. Cap outer-file slot speed (~11 m/s chase, men lag
 *  inside it) with a floor so narrow units keep the old agility;
 *  braced shapes (square/shieldwall/testudo/schiltron) wheel slower
 *  still - they dress, they do not spin. */
export function formationTurnRate(
  base: number, width: number, braced: boolean,
): number {
  const half = Math.max(2, width / 2);
  const capped = Math.min(base, Math.max(.35, 11 / half));
  return braced ? Math.min(capped, base * .55) : capped;
}

/** Turn facing toward want by at most rate*dt, never overshooting or
 *  snapping (arrival used to assign destFacing outright: a square
 *  ordered to face 90deg off its march teleported its facing, and
 *  every slot with it, in one tick). */
export function turnFacingToward(
  facing: number, want: number, dt: number, rate: number,
): number {
  let d = want - facing;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  const step = Math.max(0, rate * dt);
  return facing + Math.max(-step, Math.min(step, d));
}
// === PURE COLLISION CORE END ===

export function soldierRadius(u: Unit): number {
  return u.def.mounted ? MOUNTED_RADIUS : FOOT_RADIUS;
}

// ---- wall walk: keep on-wall soldiers on the slab (scene.ts WALK_*) ----
// A man on the walk is INSIDE the wall/gate feature rect by design, so
// feature collision must not run on him: it used to eject men (and the
// unit centre) to rect edge + radius, i.e. past the slab edge, leaving
// archers floating beside the wall at WALL_H (Ian's screenshot).
export function onWalk(u: Unit): boolean { return u.onWall || u.wallBlend > .5; }

interface WallWalkFrame { cx: number; cz: number; outX: number; outZ: number;
  outer: number; inner: number }
function wallWalkFrame(u: Unit): WallWalkFrame | null {
  const eseg = G.earthSegments.find(s => s.id === u.wallSeg);
  if (eseg) return { cx: eseg.cx, cz: eseg.cz,
    outX: eseg.outwardX, outZ: eseg.outwardZ, outer: 2.0, inner: 4.6 };
  const seg = G.wallSegments.find(s => s.id === u.wallSeg)
    ?? segmentAt(G.wallSegments, u.x, u.z, 30);
  if (!seg) return null;
  // outwardFacing is a game facing (0=north/-z, PI=south/+z)
  return { cx: seg.cx, cz: seg.cz,
    outX: Math.sin(seg.outwardFacing), outZ: -Math.cos(seg.outwardFacing),
    outer: WALK_OUTER_LIMIT, inner: WALK_INNER_LIMIT };
}
/** Signed offset from the walk centreline, positive toward the parapet. */
function walkOffset(fr: WallWalkFrame, x: number, z: number): number {
  return (x - fr.cx) * fr.outX + (z - fr.cz) * fr.outZ;
}
/** Hard-clamp a point's walk offset onto the slab (separation drift). */
function clampToWalk(fr: WallWalkFrame, m: {x:number;z:number}) {
  const o = walkOffset(fr, m.x, m.z);
  const c = clamp(o, -fr.inner, fr.outer);
  if (c !== o) { m.x += fr.outX * (c - o); m.z += fr.outZ * (c - o); }
}

// ---- contact cache / pressure (combat contract) ----
// Refreshed by applySeparation (10Hz). Combat owner: use unitContactInfo
// instead of centre-distance contact + min(men,34) grind cap - contactMen
// is who is actually within weapon reach, so a surrounded unit takes
// losses from every side within seconds and rear ranks only count as
// they feed in. pressure is aggregate push opposing the unit's facing.
export interface UnitContactInfo {
  contactMen: number; pressure: number;
  centroidX: number; centroidZ: number; // where the fighting is (flank read)
}
const contactInfoState = new WeakMap<Unit, UnitContactInfo>();
export function unitContactInfo(u: Unit): UnitContactInfo {
  return contactInfoState.get(u) || { contactMen: 0, pressure: 0, centroidX: u.x, centroidZ: u.z };
}
const nearestEnemyState = new WeakMap<Soldier, { enemy: Soldier; dist: number }>();
const nearestAllyState = new WeakMap<Soldier, Soldier>();
let lastStats: OverlapStats = { men: 0, pairs: 0, severe: 0, maxOverlap: 0, interpenetrating: 0, pctInterpenetrating: 0 };
/** Latest measurable interpenetration (debug/QA contract). */
export function lastCollisionStats(): OverlapStats { return lastStats; }

/** Overhang-fold context for one unit this tick, or null. Foot only:
 *  cavalry wrap is the charge-stall mechanism (combat), braced shapes
 *  (square/shieldwall/testudo/schiltron) hold their faces by design,
 *  and a routing enemy is pursued, not enveloped. The enemy is the
 *  ordered target when valid, else the nearest enemy centre - engaged
 *  with no target (defender caught in melee) folds too. Wings start
 *  curling once the frontages are close (centroid dep gap < 12m), not
 *  during the dressed approach: footage shows the line straight until
 *  contact, dissolution/wrap after it. */
const foldOwnMen: Soldier[] = [];
const foldEnemyMen: Soldier[] = [];
function foldFrameForUnit(u: Unit, width?: number): FoldFrame | null {
  if (u.def.mounted || u.def.artillery || u.state === 'routing' || u.onWall) return null;
  const f = u.formation;
  if (f === 'square' || f === 'schiltron' || f === 'testudo' || f === 'shieldwall') return null;
  if (!(u.engaged || u.order === 'melee' || (u.order === 'attack' && !u.def.missile))) return null;
  let enemy: Unit | null = null;
  const valid = (e: Unit | null): e is Unit => !!e && e.side !== u.side &&
    !e.def.mounted && !e.def.artillery && !e.onWall &&
    e.state !== 'routing' && e.state !== 'destroyed' && e.state !== 'escaped';
  if (valid(u.target)) enemy = u.target;
  else {
    let bestD = 34;
    for (const e of G.units) {
      if (!valid(e)) continue;
      const d = Math.hypot(e.x - u.x, e.z - u.z);
      if (d < bestD) { bestD = d; enemy = e; }
    }
  }
  if (!enemy) return null;
  // Pooled alive-men lists (references only; overhangFoldFrame reads
  // x/z and length synchronously, so reuse across units is safe).
  foldOwnMen.length = 0;
  for (const m of u.men) if (m.alive) foldOwnMen.push(m);
  foldEnemyMen.length = 0;
  for (const m of enemy.men) if (m.alive) foldEnemyMen.push(m);
  const frame = overhangFoldFrame(foldOwnMen, foldEnemyMen, enemy.facing, u.x, u.z, width ?? unitWidth(u));
  if (!frame) return null;
  const ownDep = foldLocal(frame, u.x, u.z).dep;
  if (ownDep - frame.front > 12) return null; // still closing dressed
  return frame;
}

interface BodyRef { body: CollisionBody; man?: Soldier; horse?: RiderlessHorse; unit: Unit; unitIdx: number }

// Engine-core pooling: bodies/refs/per-unit aggregates are rebuilt at
// 10Hz for every alive man (~1-3k). Grow-only pools + typed-array
// aggregates, overwritten in the same order with the same values, so
// solver/contact arithmetic is unchanged; only allocation drops to
// zero after warmup. Pools hold refs to the last battle's men/units
// between battles (bounded by the largest battle; overwritten next
// call, and every loop is bounded by the live count).
const sepBodies: CollisionBody[] = [];
const sepRefs: BodyRef[] = [];
const sepScratch = makeSpatialScratch();
let sepAgg = new Float64Array(0); // per unit: contact,cx,cz,opp,men
let sepCentrePrev = new Float64Array(0); // per unit: x,z
let sepWidths = new Float64Array(0); // per unit: unitWidth snapshot
const sepFriendlyA: FriendlyBody = { x: 0, z: 0, vx: 0, vz: 0, facing: 0, mobility: 0, active: false };
const sepFriendlyB: FriendlyBody = { x: 0, z: 0, vx: 0, vz: 0, facing: 0, mobility: 0, active: false };
function sepBodyAt(i: number): CollisionBody {
  let b = sepBodies[i];
  if (!b) {
    b = { x: 0, z: 0, y: 0, r: 0, invMass: 0, side: 'a', kind: 'man',
      idx: 0, corrX: 0, corrZ: 0 };
    sepBodies[i] = b;
  }
  return b;
}
function sepRefAt(i: number): BodyRef {
  let r = sepRefs[i];
  if (!r) { r = { body: sepBodyAt(i), unit: null as unknown as Unit, unitIdx: 0 }; sepRefs[i] = r; }
  return r;
}
// Pooled seek/fold bodies for updateUnitMovement (seekContactStep /
// foldStep read them synchronously and retain nothing).
const seekManBody: CollisionBody = { x: 0, z: 0, y: 0, r: 0, invMass: 1,
  side: 'a', kind: 'man', idx: 0, corrX: 0, corrZ: 0 };
const seekFoeBody: CollisionBody = { x: 0, z: 0, y: 0, r: 0, invMass: 1,
  side: 'b', kind: 'man', idx: 0, corrX: 0, corrZ: 0 };
const seekAllyBody: CollisionBody = { x: 0, z: 0, y: 0, r: 0, invMass: 1,
  side: 'a', kind: 'man', idx: 0, corrX: 0, corrZ: 0 };
export function separationPoolStats() {
  return { bodies: sepBodies.length, refs: sepRefs.length,
    gridBuilds: sepScratch.builds, gridGrows: sepScratch.grows };
}

export function applySeparation(dt: number) {
  // Build one body per alive man plus riderless horses. Dead men are not
  // bodies at all (decision above: corpses are stepped over, never move).
  // Pooled (see sepBodies above): same bodies, same order, no alloc.
  let idx = 0;
  for (let unitIdx = 0; unitIdx < G.units.length; unitIdx++) {
    const u = G.units[unitIdx];
    if (u.state === 'destroyed' || u.state === 'escaped') continue;
    // invMass/radius are per-unit, not per-man (old code recomputed the
    // same object-arg call per man).
    const radius = soldierRadius(u);
    const invMass = invMassFor({ mounted: u.def.mounted, formation: u.formation,
      routing: u.state === 'routing', speedNow: u.speedNow });
    const reach = weaponReach(u.def.weapon, !!u.def.mounted);
    const hashes = manHashes(u);
    for (let mi = 0; mi < u.men.length; mi++) {
      const m = u.men[mi];
      if (!m.alive) continue;
      const body = sepBodyAt(idx);
      body.x = m.x; body.z = m.z; body.y = m.y; body.r = radius;
      body.invMass = invMass; body.side = u.side; body.kind = 'man';
      body.weapon = u.def.weapon; body.mounted = !!u.def.mounted;
      body.reach = reach;
      body.idx = idx; body.corrX = 0; body.corrZ = 0;
      body.maxCorrection = u.def.mounted ? .85 : .6;
      body.spread = hashes[mi * 5];
      body.contact = false;
      const ref = sepRefAt(idx);
      ref.body = body; ref.man = m; ref.horse = undefined;
      ref.unit = u; ref.unitIdx = unitIdx;
      idx++;
    }
    if (u.def.mounted && !u.dismounted) {
      const horseInvMass = invMassFor({ kind: 'horse' });
      for (const m of u.men) {
        const h = riderlessHorse(m);
        if (!h || h.gone) continue; // despawned/cap-refused: no body
        const body = sepBodyAt(idx);
        body.x = h.x; body.z = h.z; body.y = groundH(h.x, h.z);
        body.r = RIDERLESS_HORSE_RADIUS; body.invMass = horseInvMass;
        body.side = u.side; body.kind = 'horse'; body.weapon = undefined;
        body.reach = undefined;
        body.mounted = true; body.idx = idx; body.corrX = 0; body.corrZ = 0;
        body.maxCorrection = .5; body.spread = undefined; body.contact = false;
        const ref = sepRefAt(idx);
        ref.body = body; ref.man = undefined; ref.horse = h;
        ref.unit = u; ref.unitIdx = unitIdx;
        idx++;
      }
    }
  }
  const count = idx;
  const bodies = sepBodies, refs = sepRefs;
  bodies.length = Math.max(bodies.length, count);
  // solveSeparation reads bodies[0..length): pass a length-bounded view
  // by temporarily trimming, restored after (pool capacity is retained
  // in the objects themselves).
  const poolCap = bodies.length;
  bodies.length = count;
  // Nearest-enemy + contact scan (hash cell 2.6, 5x5 cells covers the
  // 6.5m mounted seek radius). Feeds contact seeking in updateUnitMovement
  // and the combat contract counts.
  const cell = 2.6, sc = sepScratch;
  spatialEnsureItems(sc, count);
  for (let i = 0; i < count; i++) { sc.xs[i] = refs[i].body.x; sc.zs[i] = refs[i].body.z; }
  buildSpatialGrid(sc, count, cell);
  if (sepAgg.length < G.units.length * 5) sepAgg = new Float64Array(G.units.length * 5);
  sepAgg.fill(0, 0, G.units.length * 5);
  const scKeys = sc.keys, scHeads = sc.heads, scNext = sc.next;
  const scXs = sc.xs, scZs = sc.zs, scMask = scKeys.length - 1;
  for (let ri = 0; ri < count; ri++) {
    const ref = refs[ri];
    if (!ref.man) continue;
    const aggBase = ref.unitIdx * 5; sepAgg[aggBase + 4]++;
    const refBody = ref.body, refSide = refBody.side;
    const bx = scXs[ri], bz = scZs[ri];
    const cx = Math.floor(refBody.x / cell), cz = Math.floor(refBody.z / cell);
    let best: Soldier | null = null, bestD = 7;
    let bestAlly: Soldier | null = null, bestAllyD = 2.2;
    let inContact = false;
    for (let gx = cx - 2; gx <= cx + 2; gx++) for (let gz = cz - 2; gz <= cz + 2; gz++) {
      const key = (gx + 200) * 1000 + (gz + 200);
      let slot = (Math.imul(key, 2654435761) >>> 0) & scMask;
      while (scKeys[slot] !== -1 && scKeys[slot] !== key) slot = (slot + 1) & scMask;
      for (let oi = scKeys[slot] === key ? scHeads[slot] : -1; oi !== -1; oi = scNext[oi]) {
        // Snapshot prune: every threshold in this scan is <= 7
        // (nearest-enemy cap; ally 2.2; contact <= 2.35 + .35), so a
        // candidate beyond 7 on either axis cannot affect any of
        // them. Same visit order, same winners.
        const dx = scXs[oi] - bx;
        if (dx > 7 || dx < -7) continue;
        const dz = scZs[oi] - bz;
        if (dz > 7 || dz < -7) continue;
        const other = refs[oi];
        if (!other.man || other.man === ref.man) continue;
        if (Math.abs((refBody.y ?? 0) - (other.body.y ?? 0)) > 2.5) continue;
        if (other.body.side === refSide) {
          // hypot only when the axis bound says it can improve
          if ((dx < bestAllyD && dx > -bestAllyD) &&
              (dz < bestAllyD && dz > -bestAllyD)) {
            const d = Math.hypot(dx, dz);
            if (d < bestAllyD) { bestAllyD = d; bestAlly = other.man; }
          }
          continue;
        }
        const thresh = inContact ? bestD : Math.max(bestD, 2.7);
        if ((dx >= thresh || dx <= -thresh) || (dz >= thresh || dz <= -thresh))
          continue;
        const d = Math.hypot(dx, dz);
        if (d < bestD) { bestD = d; best = other.man; }
        if (!inContact && d < contactDistance(refBody, other.body) + .35) inContact = true;
      }
    }
    if (best) {
      const prevNear = nearestEnemyState.get(ref.man);
      if (prevNear) { prevNear.enemy = best; prevNear.dist = bestD; }
      else nearestEnemyState.set(ref.man, { enemy: best, dist: bestD });
    } else nearestEnemyState.delete(ref.man);
    if (bestAlly) nearestAllyState.set(ref.man, bestAlly);
    else nearestAllyState.delete(ref.man);
    ref.body.contact = inContact;
    if (inContact) { sepAgg[aggBase]++; sepAgg[aggBase + 1] += ref.body.x; sepAgg[aggBase + 2] += ref.body.z; }
  }
  lastStats = solveSeparation(bodies, { iterations: 6 });
  bodies.length = poolCap;
  // Copy corrections back, respecting walls / walk slab / features.
  // Refs are grouped by unit, so per-unit values (facing trig, walk
  // frame, radius, move class) are cached across consecutive refs;
  // the destroyed-earthworks set is hoisted for the whole call.
  const destroyed = destroyedEarthworks();
  let cbUnit: Unit | null = null, cbFx = 0, cbFz = 0, cbOnWalk = false;
  let cbRadius = 0, cbCls: MoveClass = 'foot';
  let cbWalkFr: WallWalkFrame | null = null;
  for (let ri = 0; ri < count; ri++) {
    const ref = refs[ri];
    const { body } = ref;
    const moved = Math.hypot(body.corrX, body.corrZ);
    const aggBase = ref.unitIdx * 5;
    if (ref.man) {
      if (ref.unit !== cbUnit) {
        cbUnit = ref.unit;
        cbFx = Math.sin(cbUnit.facing); cbFz = -Math.cos(cbUnit.facing);
        cbOnWalk = onWalk(cbUnit);
        cbRadius = soldierRadius(cbUnit);
        cbCls = moveClassOf(cbUnit);
        cbWalkFr = cbOnWalk ? wallWalkFrame(cbUnit) : null;
      }
      sepAgg[aggBase + 3] += Math.max(0, -(body.corrX * cbFx + body.corrZ * cbFz));
      if (moved < .001) continue;
      const m = ref.man;
      const prevMX = m.x, prevMZ = m.z;
      m.x = body.x; m.z = body.z;
      if (!cbOnWalk)
        guardImpassable(m, prevMX, prevMZ, cbCls, destroyed);
      if (cbOnWalk) {
        if (cbWalkFr) clampToWalk(cbWalkFr, m);
        m.y = groundH(m.x, m.z) + manStandH(ref.unit, m.x, m.z, 0, destroyed);
      } else {
        if (ref.unit.def.mounted) resolveMountedCollision(m, ref.unit.facing);
        else resolveFeatureCollision(m, cbRadius);
        m.y = groundH(m.x, m.z);
      }
    } else if (ref.horse && moved >= .001) {
      ref.horse.x = body.x; ref.horse.z = body.z;
      resolveFeatureCollision(ref.horse, RIDERLESS_HORSE_RADIUS);
    }
  }
  for (let unitIdx = 0; unitIdx < G.units.length; unitIdx++) {
    const u = G.units[unitIdx], b = unitIdx * 5;
    let info = contactInfoState.get(u);
    if (!info) {
      info = { contactMen: 0, pressure: 0, centroidX: u.x, centroidZ: u.z };
      contactInfoState.set(u, info);
    }
    info.contactMen = sepAgg[b];
    info.pressure = sepAgg[b + 4] && dt > 0 ? sepAgg[b + 3] / sepAgg[b + 4] / dt : 0;
    info.centroidX = sepAgg[b] ? sepAgg[b + 1] / sepAgg[b] : u.x;
    info.centroidZ = sepAgg[b] ? sepAgg[b + 2] / sepAgg[b] : u.z;
  }
  // Friendly unit footprint avoidance only: formations shoulder each other
  // aside instead of passing through. Enemy centres are NOT repelled -
  // that flat 7.5m circle forbade wrap/surround and bounced charges;
  // individual bodies + pressure drag stall/wrap physically now.
  // The step itself is friendlyAvoidanceStep (pure core above): radial
  // separation that settles, idle pairs never pushed (authored
  // deployments hold still - the old shear push orbited them, see the
  // root-cause note there), closing units sidestep to their own right.
  const fillFriendly = (out: FriendlyBody, u: Unit) => {
    const routing = u.state === 'routing';
    const active = routing || u.hasDest || u.order === 'attack' ||
      u.order === 'melee' || u.speedNow > .5;
    out.x = u.x; out.z = u.z;
    // Lane 3j: an active unit's INTENDED velocity floors at 1.6 m/s
    // along its facing. speedNow is intended speed, but a unit pinned
    // by the radial push itself (Vaslui east Boyars: archer footprint
    // push east into the Barlad, march west) reads near-zero closing,
    // so the passage-of-lines sidestep never fired and the pin held.
    const v = active && !routing ? Math.max(u.speedNow, 1.6) : u.speedNow;
    out.vx = Math.sin(u.facing) * v;
    out.vz = -Math.cos(u.facing) * v;
    out.facing = u.facing;
    out.mobility = routing ? 0 : active ? 1 : .08;
    out.active = active;
    return out;
  };
  if (sepCentrePrev.length < G.units.length * 2)
    sepCentrePrev = new Float64Array(G.units.length * 2);
  if (sepWidths.length < G.units.length)
    sepWidths = new Float64Array(G.units.length);
  for (let i = 0; i < G.units.length; i++) {
    sepCentrePrev[i * 2] = G.units[i].x; sepCentrePrev[i * 2 + 1] = G.units[i].z;
    // unitWidth rescans alive men via formationSlots on every call;
    // once per unit per separation call is enough (width cannot
    // change during this loop). Alive counts come from sepAgg,
    // counted in the contact scan above for every unit that reaches
    // the aliveMen check below (destroyed/escaped already skipped).
    sepWidths[i] = unitWidth(G.units[i]);
  }
  for (let i = 0; i < G.units.length; i++) for (let j = i + 1; j < G.units.length; j++) {
    const a = G.units[i], b = G.units[j];
    if (a.side !== b.side) continue;
    if (a.state==='destroyed'||b.state==='destroyed'||a.state==='escaped'||b.state==='escaped') continue;
    if (!sepAgg[i * 5 + 4] || !sepAgg[j * 5 + 4]) continue;
    const minD = Math.max(9, (sepWidths[i]+sepWidths[j])*.30);
    if (Math.hypot(b.x-a.x, b.z-a.z) < minD) {
      const s = friendlyAvoidanceStep(fillFriendly(sepFriendlyA, a), fillFriendly(sepFriendlyB, b), minD, dt);
      a.x += s.ax; a.z += s.az; b.x += s.bx; b.z += s.bz;
    }
  }
  for (let i = 0; i < G.units.length; i++) {
    const u = G.units[i];
    if (!onWalk(u)) guardImpassable(u, sepCentrePrev[i * 2], sepCentrePrev[i * 2 + 1], moveClassOf(u), destroyed);
  }
  // gates can be forced by attacking infantry at close quarters.
  // Where side b defends a gate (siege, fort, Sarmizegetusa) it
  // cannot force its own gate, so defenders manning it do not knock
  // it down (#109). In the arena there is no defender - either side
  // may be the one advancing - so either side can force that gate.
  const gateDefender = G.scenario.id==='siege' || G.scenario.id==='fort'
    || G.scenario.id==='sarmizegetusa' ? 'b' : null;
  for (const f of featureLists().gates) {
    if (f.destroyed) continue;
    let attackers = 0;
    for (const u of G.units)
      if (!(gateDefender && u.side===gateDefender) && u.state!=='routing' && u.state!=='destroyed' &&
        !u.def.mounted && !u.def.artillery && Math.hypot(u.x-f.def.x, u.z-f.def.z) < 15)
        attackers++;
    if (attackers) {
      f.hp -= dt * gateForcingRate(f.maxHp, attackers);
      if (G.rng() < dt*2) spawnParticles(f.def.x, groundH(f.def.x,f.def.z)+2.5, f.def.z, 3, 1, 3, 1.2, .9);
      if (f.hp <= 0) {
        f.destroyed = true; f.group.visible = false;
        spawnDebris(f.def.x, groundH(f.def.x,f.def.z)+2.5, f.def.z, 12, MAT.wood);
        emitToast('The gate is forced!', 'good');
      }
    }
  }
  updateBarricades(dt);
}

// Barricade clearing work (pure core above): enemy foot halted at the
// face drags felled trees aside by HP. The owning side never clears
// its own barricade (the Posada exit infantry stands just north of
// the north barricade and must not dismantle it). Runs on the
// separation cadence (~0.1 sim-s) like gate forcing.
const barricadeAnnounced = new WeakSet<FeatureRT>();
export function updateBarricades(dt: number) {
  for (const f of featureLists().barricades) {
    if (f.destroyed) continue;
    const workers: BarricadeWorker[] = [];
    for (const u of G.units) {
      if (u.state === 'routing' || u.state === 'destroyed'
          || u.state === 'escaped') continue;
      if (f.def.side && u.side === f.def.side) continue;
      if (u.def.artillery) continue;
      if (!barricadeWorkerAt(f.def, u.x, u.z)) continue;
      const men = aliveMen(u);
      if (men <= 0) continue;
      workers.push({ men, mounted: !!u.def.mounted && !u.dismounted,
        missile: !!u.def.missile, engaged: u.engaged });
    }
    if (!workers.length) continue;
    const step = barricadeWorkStep(f.hp, workers, dt);
    if (step.rate <= 0) continue;
    f.hp = step.hp;
    if (!barricadeAnnounced.has(f)) {
      barricadeAnnounced.add(f);
      emitToast(`The column halts: infantry clearing the ${f.def.label || 'barricade'} under fire.`,
        G.playerSide === 'b' && !G.aiVsAi ? 'good' : 'bad');
    }
    if (G.rng() < dt * 2)
      spawnParticles(f.def.x, groundH(f.def.x, f.def.z) + 1.6, f.def.z,
        3, 1, 2.4, 1.1, .9);
    if (step.destroyed) {
      f.destroyed = true; f.group.visible = false;
      spawnDebris(f.def.x, groundH(f.def.x, f.def.z) + 1.6, f.def.z, 14, MAT.wood);
      emitToast(`The ${f.def.label || 'barricade'} is cleared! The column moves again.`,
        G.playerSide === 'b' && !G.aiVsAi ? 'good' : 'bad');
    }
  }
}

// ---- cohesion / post-impact dissolution (footage gap #4) ----
// Disorder is implicit, derived from state/engaged/recentCas (charge impact
// spikes recentCas on both sides and sets engaged, so no combat trigger or
// core field is needed) and smoothed per unit: rises fast on impact/melee/
// rout, recovers slowly only when steady and disengaged (idle or marching
// formed), so a charge aftermath stays a loose crowd for ~15s, not a
// rectangle that snaps back. Visual only: casualties/morale untouched.
const disorderState = new WeakMap<Unit, number>();
const foldCache = new WeakMap<Unit,
  { raw: {x:number;z:number}[]; half: number; slots: {x:number;z:number}[] }>();
// Perf: formationSlots() rescans alive men and builds a string key on
// every call, and unitWidth() calls it again - movement called both
// several times per unit per tick. Slots are a deterministic function
// of (alive, formation, width) for a given unit (units.ts cache key),
// so cache the array + width here under the same key and only call
// through on change. Same slot values, same width value.
const slotsCache = new WeakMap<Unit,
  { alive: number; formation: string; width: number;
    slots: { x: number; z: number }[]; widthVal: number }>();
function cachedSlots(u: Unit, alive: number):
    { slots: { x: number; z: number }[]; widthVal: number } {
  const hit = slotsCache.get(u);
  if (hit && hit.alive === alive && hit.formation === u.formation &&
      hit.width === u.width)
    return hit;
  const slots = formationSlots(u);
  const entry = { alive, formation: u.formation, width: u.width,
    slots, widthVal: unitWidth(u) };
  slotsCache.set(u, entry);
  return entry;
}
const turnEpochState = new WeakMap<Unit, { facing: number; epoch: number }>();
/** Turn about on the spot (issue #23, rule agreed by Ian Dec 31):
 *  foot ordered more than 135deg from its facing does not wheel
 *  the whole line round like a gate. The men turn where they
 *  stand for ~1.3 s - the regiment heading (u.facing, what the
 *  picture reads) rotates with them at pi/1.3 rad/s, matching
 *  render's per-man turn rate - but until they finish the
 *  regiment counts as facing the OLD way in the battle
 *  (battleFacing): it cannot fire, does not march off, and a hit
 *  from behind is a rear hit. The slot frame stays on the old
 *  facing until the turn completes, then re-dresses nearest-slot
 *  (rear rank becomes front, nobody carried sideways). It turns
 *  exactly 180deg, then wheels any remainder as normal, so 130deg
 *  and 140deg take about the same time. A new turn order waits
 *  until the current one ends. Cavalry, guns, pike blocks,
 *  braced shapes, routers, men on walls and units already in
 *  contact keep the old wheel. */
export const ABOUT_FACE_SECONDS = 1.3;
interface AboutFace { from: number; dir: number; elapsed: number }
const aboutFaces = new WeakMap<Unit, AboutFace>();
/** After a turn about, the remainder wheel re-dresses often so
 *  men are not carried sideways by the rotating slot frame. */
const aboutFaceRedressUntil = new WeakMap<Unit, number>();
/** True while the men are still turning round. */
export function isTurningAbout(u: Unit): boolean {
  return aboutFaces.has(u);
}
/** The facing the battle rules read: the old facing until the
 *  turn about finishes, u.facing otherwise. */
export function battleFacing(u: Unit): number {
  return aboutFaces.get(u)?.from ?? u.facing;
}
function aboutFaceEligible(u: Unit): boolean {
  if (u.def.mounted && !u.dismounted) return false;
  if (u.def.artillery || u.state === 'routing' || u.state === 'destroyed'
      || u.state === 'escaped') return false;
  if (u.onWall || u.wallPath.length || u.ladderT > 0) return false;
  if (bracedFormation(u.formation)) return false;
  if (isPikeWeapon(u.def.weapon)) return false;
  return u.formation === 'line' || u.formation === 'column'
    || u.formation === 'loose';
}
function tryAboutFace(u: Unit, wantFacing: number): boolean {
  if (aboutFaces.has(u)) return true; // current turn finishes first
  if (Math.abs(angDiff(wantFacing, u.facing)) <= 2.36) return false; // >135deg
  if (u.engaged || !aboutFaceEligible(u)) return false;
  const dir = angDiff(wantFacing, u.facing) < 0 ? -1 : 1;
  aboutFaces.set(u, { from: u.facing, dir, elapsed: 0 });
  return true;
}
/** Advance an in-progress turn about. Called once per tick from
 *  updateUnitMovement before orders are read, so the turn runs
 *  to completion whatever order arrives meanwhile. Routing,
 *  forming a braced shape or mounting a wall cancels it where
 *  the men stand. */
function advanceAboutFace(u: Unit, dt: number) {
  const turn = aboutFaces.get(u);
  if (!turn) return;
  if (!aboutFaceEligible(u)) { aboutFaces.delete(u); return; }
  turn.elapsed += dt;
  const t = Math.min(1, turn.elapsed / ABOUT_FACE_SECONDS);
  u.facing = turn.from + turn.dir * Math.PI * t;
  if (t >= 1) { aboutFaces.delete(u); aboutFaceRedressUntil.set(u, G.battleTime + 4); }
}
/** Centre pace while turning about: the regiment does not march
 *  off until the men have finished coming round. */
function aboutFacePace(u: Unit): number {
  return aboutFaces.has(u) ? 0 : 1;
}
let slotStamp = new Int32Array(0);
let slotStampGen = 0;
const bannerRefCache = new WeakMap<Unit, {
  banner: THREE.Group;
  icon: THREE.Sprite | undefined;
  cloth: THREE.Mesh | undefined;
  outline: THREE.Mesh | undefined;
}>();
const lastMoveAt = new WeakMap<Unit, number>();
const routLanes = new WeakMap<Unit, {
  at: number; lane: number;
  checkAt: number; checkX: number; checkZ: number; stalls: number;
}>();
export function unitDisorder(u: Unit): number { return disorderState.get(u) || 0; }

function disorderTarget(u: Unit): number {
  // Routing dissolves the formation outright - including a square /
  // schiltron / shieldwall (the formation discount below used to cut
  // a routing square to 0.35, a dressed block fleeing in step) and
  // artillery crews (they abandon the guns and run as a crowd).
  if (u.state === 'routing') return 1;
  if (u.def.artillery) return 0; // crews stay at their guns
  let t: number;
  if (u.engaged) t = (u.def.mounted ? .8 : .6) + Math.min(.2, u.recentCas * .04);
  else if (u.state === 'wavering') t = .45 + Math.min(.25, u.recentCas * .04);
  else t = Math.min(.45, u.recentCas * .045); // under fire loosens, formed march ~0
  // Terrain cohesion (spec s3.1/s3.2/s3.3): woods/marsh/crossing and
  // steep side/downhill slopes break formations, cavalry especially.
  let groundSample: SurfaceSample | null = null;
  if (!u.onWall) { // routing already returned 1 above
    const ground = groundSample = sampleAt(terrainField(), u.x, u.z);
    if (isCrossingSurface(ground.surface)) t = Math.max(t, .55);
    else if (ground.surface === Surface.Marsh
             || ground.surface === Surface.Mud)
      t = Math.max(t, u.def.mounted ? .5 : .35);
    if (ground.canopy > 0.3)
      t = Math.max(t, u.def.mounted ? .45 : .28);
    // Hedge crossing disorder (spec s3.4): pushing through the bank
    // breaks dressing, cavalry worse; recovery is the slow reform
    // rate, so a unit that crossed arrives disordered.
    if (ground.hedge > 0)
      t = Math.max(t, hedgeDisorder(!!u.def.mounted));
    const side = Math.abs(slopeAlong(u.x, u.z, u.facing + Math.PI / 2));
    if (side > 0.12) t = Math.max(t, .22);
    if (u.def.mounted && u.speedNow > 2.6
        && slopeAlong(u.x, u.z, u.facing) < -0.18)
      t = Math.max(t, .4); // downhill gallop disorder (s3.1)
  }
  const f = u.formation;
  if (f === 'square' || f === 'shieldwall' || f === 'schiltron' || f === 'testudo') t *= .35;
  else if (f === 'column') t *= .7;
  else if (f === 'loose') t = Math.min(1, t * 1.15);
  if (u.onWall) t *= .25; // wall walk stays dressed
  // Pike blocks disorder on ground/speed/casualties beyond ordinary
  // foot (long shafts tangle); applied after the formation discount
  // or the schiltron x0.35 would hide exactly this. Routing already 1.
  if (!u.def.mounted && isPikeWeapon(u.def.weapon) && !u.onWall) {
    const ground = groundSample ?? sampleAt(terrainField(), u.x, u.z);
    t = Math.max(t, pikeDisorderTarget({
      formation: f, speed: u.speedNow,
      ground: pikeGroundFromSurface(ground.surface, ground.canopy, ground.hedge),
      flankContact: u.engaged && t > .3,
      recentCasualtyFrac: u.initial > 0 ? u.recentCas / u.initial : 0,
    }) * .8);
  }
  return clamp(t, 0, 1);
}

function updateDisorder(u: Unit, dt: number): number {
  const cur = disorderState.get(u) || 0;
  const target = disorderTarget(u);
  let next: number;
  if (target > cur) next = cur + (target - cur) * Math.min(1, dt * (u.state === 'routing' ? 1.5 : 2.4));
  else {
    // reforming is slow work, faster standing still than on the march
    const rate = u.speedNow < .3 ? .2 : .11;
    next = Math.max(target, cur - dt * rate);
  }
  disorderState.set(u, next);
  return next;
}

// deterministic per-man seed from phase (stable for the man's whole life,
// survives slot reassignment)
const hash01 = (n: number) => { const s = Math.sin(n) * 43758.5453; return s - Math.floor(s); };

// Perf: the per-man hash01 seeds are constants for a man's whole life
// (phase + unit id), but the movement/separation loops recomputed up
// to five Math.sin per man per tick. Cache them per unit, indexed by
// roster position: [spread, fold, scatterH1, scatterH2, scatterH3],
// computed with the identical formulas on first use.
const manHashCache = new WeakMap<Unit, Float64Array>();
function manHashes(u: Unit): Float64Array {
  let arr = manHashCache.get(u);
  if (!arr || arr.length !== u.men.length * 5) {
    arr = new Float64Array(u.men.length * 5);
    for (let i = 0; i < u.men.length; i++) {
      const ph = u.men[i].phase, b = i * 5;
      arr[b] = (hash01(ph * 53.7 + u.id * 3.1) - .5) * 2;
      arr[b + 1] = (hash01(ph * 91.3 + u.id * 7.7) - .5) * .35;
      arr[b + 2] = hash01(ph * 127.1 + u.id * 17.3);
      arr[b + 3] = hash01(ph * 311.7 + u.id * 29.1);
      arr[b + 4] = hash01(ph * 74.7 + u.id * 7.7);
    }
    manHashCache.set(u, arr);
  }
  return arr;
}

// ---- riderless horses ----
// A dead rider's horse stands a few seconds, mills briefly near where
// the rider fell, then flees for the nearest field edge, steering
// around alive units (engaged units most of all) so it leaves the
// combat lanes instead of wandering through them forever. It despawns
// cleanly at the edge, after fleeing clear of the fight, or at a hard
// age cap - whichever comes first. Active horses are capped battle-
// wide: past the cap a dead rider's horse is simply gone (it fled in
// the confusion) rather than adding another wandering body/shadow.
// State lives here (movement owns positions); the dead body itself
// never moves (m.x/m.z stay frozen for the bodies branch).
// RENDER CONTRACT: in renderMen, for a dead mounted man, draw the
// rider at the frozen body anchor with deadFacing, and the horse at
// riderlessHorse(m) {x,z,heading,speed} (heading uses unit-facing
// convention: 0 = north/-z, rotation.y = -heading; y = groundH(x,z)).
// Null only until the rider has fallen (deadT >= 1): the horse stands
// at the body. A state with gone=true (cap refusal or despawned) must
// draw NOTHING - no anchor fallback, or despawned horses reappear as
// standing bodies at the corpse. The horse mesh cull sphere must
// follow the horses (riderlessHorseCullSphere), never the unit: the
// unit charges on and leaves its dead horses behind, and a unit-
// centred sphere frustum-culls the bodies when zoomed in on them
// while the shadow pass still casts them - shadow horses, no bodies.

// === PURE RIDERLESS HORSE CORE BEGIN ===
// No imports / game state: tests/riderless-horses.test.mjs extracts,
// transpiles and simulates this exact lifecycle code.
export const RIDERLESS_HORSE_CAP = 20;
export const RIDERLESS_HORSE_MAX_AGE = 38; // s, spawn -> hard despawn
export const RIDERLESS_FIELD_X = 232;
export const RIDERLESS_FIELD_Z = 172;
const HORSE_EDGE_BAND = 2;      // despawn this far inside the field edge
const HORSE_WANDER_RADIUS = 14; // mill within this of the fall anchor
const HORSE_FLEE_CLEAR = 80;    // fled this far from anchor = gone

export interface RiderlessHorse {
  x: number; z: number; heading: number; speed: number;
  anchorX: number; anchorZ: number;
  /** Cap-refused or despawned: draw nothing, no collision body. */
  gone: boolean;
  /** Past the brief mill, heading for the edge. */
  fleeing: boolean;
}
export interface RiderlessHorseState extends RiderlessHorse {
  bornAt: number; waitUntil: number; wanderUntil: number;
  walkSpeed: number; fleeSpeed: number; fleeHeading: number;
  seed: number;
}
export interface HorseObstacle { x: number; z: number; r: number; engaged?: boolean }

const hClamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const hHash01 = (n: number) => { const s = Math.sin(n) * 43758.5453; return s - Math.floor(s); };
function hAngDiff(a: number, b: number): number {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Spawn decision + initial state. `activeCount` is the battle-wide
 *  number of live riderless horses; at the cap the new horse is born
 *  gone (never drawn, never a body) instead of evicting an older one
 *  mid-field. `hurry` (unit destroyed/escaped) shortens stand+mill. */
export function createRiderlessHorse(
  seed: number, x: number, z: number, headingBase: number,
  now: number, activeCount: number, hurry = false,
): RiderlessHorseState {
  const wait = hurry ? .4 + hHash01(seed * 13.9) * 1.2
    : 1 + hHash01(seed * 13.9) * 3.5;
  const mill = hurry ? 1.5 + hHash01(seed * 29.7) * 2.5
    : 4 + hHash01(seed * 29.7) * 4;
  return {
    x, z, anchorX: x, anchorZ: z,
    heading: headingBase + (hHash01(seed * 91.7) - .5) * 2.4,
    speed: 0, gone: activeCount >= RIDERLESS_HORSE_CAP, fleeing: false,
    bornAt: now, waitUntil: now + wait, wanderUntil: now + wait + mill,
    walkSpeed: .55 + hHash01(seed * 47.3) * .6,
    fleeSpeed: 3.6 + hHash01(seed * 61.3) * .9,
    fleeHeading: 0, seed,
  };
}

/** Heading toward the nearest field edge (0 = north/-z). */
export function riderlessEdgeHeading(x: number, z: number): number {
  const west = x + RIDERLESS_FIELD_X, east = RIDERLESS_FIELD_X - x;
  const north = z + RIDERLESS_FIELD_Z, south = RIDERLESS_FIELD_Z - z;
  const m = Math.min(west, east, north, south);
  return m === north ? 0 : m === south ? Math.PI
    : m === west ? -Math.PI / 2 : Math.PI / 2;
}

/** Pick the flee heading once, when the mill ends: mostly toward the
 *  nearest edge, bent away from headings whose first ~24m run through
 *  an alive unit - an engaged unit (a combat lane) costs double. */
export function riderlessFleeHeading(
  h: RiderlessHorse, obstacles: readonly HorseObstacle[],
): number {
  const edge = riderlessEdgeHeading(h.x, h.z);
  let best = edge, bestScore = -Infinity;
  for (let k = 0; k < 24; k++) {
    const cand = k / 24 * Math.PI * 2;
    let score = 2.2 * Math.cos(hAngDiff(cand, edge))
      + .5 * Math.cos(hAngDiff(cand, h.heading));
    const dx = Math.sin(cand), dz = -Math.cos(cand);
    for (const s of [6, 12, 20, 30]) {
      const px = h.x + dx * s, pz = h.z + dz * s;
      for (const o of obstacles) {
        const rr = o.r + 6;
        const d = Math.hypot(px - o.x, pz - o.z);
        if (d < rr) score -= (o.engaged ? 6 : 3) * (1 - d / rr) * (34 - s) / 34;
      }
    }
    if (score > bestScore) { bestScore = score; best = cand; }
  }
  return best;
}

/** Advance one horse. Returns true only on the step it despawns, so
 *  the caller can release its cap slot exactly once. */
export function stepRiderlessHorse(
  h: RiderlessHorseState, now: number, dt: number,
  obstacles: readonly HorseObstacle[],
): boolean {
  if (h.gone) return false;
  const despawn = () => { h.gone = true; h.speed = 0; return true; };
  if (now - h.bornAt >= RIDERLESS_HORSE_MAX_AGE) return despawn();
  if (Math.abs(h.x) >= RIDERLESS_FIELD_X - HORSE_EDGE_BAND
    || Math.abs(h.z) >= RIDERLESS_FIELD_Z - HORSE_EDGE_BAND) return despawn();
  if (h.fleeing && Math.hypot(h.x - h.anchorX, h.z - h.anchorZ) >= HORSE_FLEE_CLEAR)
    return despawn();
  if (now < h.waitUntil) { h.speed = 0; return false; }
  if (!h.fleeing && now >= h.wanderUntil) {
    h.fleeing = true;
    h.fleeHeading = riderlessFleeHeading(h, obstacles);
  }
  // Desired direction vector, then obstacle repulsion + slide-around
  // tangent so a horse bends round a unit instead of milling into it.
  let dx: number, dz: number;
  if (h.fleeing) {
    // Re-aim the flee heading at the nearest edge slowly: repulsion
    // may bend the horse round a lane, but it always ends up leaving.
    const edge = riderlessEdgeHeading(h.x, h.z);
    h.fleeHeading += hClamp(hAngDiff(edge, h.fleeHeading), -.3 * dt, .3 * dt);
    dx = Math.sin(h.fleeHeading); dz = -Math.cos(h.fleeHeading);
  } else {
    const turn = Math.sin(now * (.16 + hHash01(h.seed * 7.1) * .22) + h.seed * 3.1);
    const wanderHeading = h.heading + turn * .55;
    dx = Math.sin(wanderHeading); dz = -Math.cos(wanderHeading);
    const ax = h.anchorX - h.x, az = h.anchorZ - h.z;
    const dAnchor = Math.hypot(ax, az);
    if (dAnchor > HORSE_WANDER_RADIUS) { dx += ax / dAnchor * 1.4; dz += az / dAnchor * 1.4; }
  }
  for (const o of obstacles) {
    const ox = h.x - o.x, oz = h.z - o.z;
    const d = Math.hypot(ox, oz), influence = o.r + 9;
    if (d >= influence) continue;
    const w = (1 - d / influence) * (o.engaged ? 2.6 : 1.4);
    let ux = d > .01 ? ox / d : -dz, uz = d > .01 ? oz / d : dx;
    dx += ux * w; dz += uz * w;
    // tangent slide: pick the side that keeps some forward motion
    let tx = -uz, tz = ux;
    if (tx * dx + tz * dz < 0) { tx = -tx; tz = -tz; }
    dx += tx * w * .7; dz += tz * w * .7;
  }
  const desired = Math.atan2(dx, -dz);
  const turnRate = h.fleeing ? 1.7 : 1.0;
  h.heading += hClamp(hAngDiff(desired, h.heading), -turnRate * dt, turnRate * dt);
  const grazing = !h.fleeing && Math.sin(now * .45 + h.seed * 5.3) < -.45;
  const wantSpeed = h.fleeing ? h.fleeSpeed : grazing ? .06 : h.walkSpeed;
  h.speed += (wantSpeed - h.speed) * Math.min(1, dt * (h.fleeing ? 1.4 : .8));
  h.x = hClamp(h.x + Math.sin(h.heading) * h.speed * dt,
    -RIDERLESS_FIELD_X, RIDERLESS_FIELD_X);
  h.z = hClamp(h.z - Math.cos(h.heading) * h.speed * dt,
    -RIDERLESS_FIELD_Z, RIDERLESS_FIELD_Z);
  if (Math.abs(h.x) >= RIDERLESS_FIELD_X - HORSE_EDGE_BAND
    || Math.abs(h.z) >= RIDERLESS_FIELD_Z - HORSE_EDGE_BAND) return despawn();
  if (h.fleeing && Math.hypot(h.x - h.anchorX, h.z - h.anchorZ) >= HORSE_FLEE_CLEAR)
    return despawn();
  return false;
}

/** Cull sphere over the drawn horses themselves (flat [x,z,x,z...]),
 *  never the unit centre. Null when no horse is drawn. */
export function riderlessHorseCullSphere(
  flat: ArrayLike<number>, count: number,
): { x: number; z: number; r: number } | null {
  if (count <= 0) return null;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < count; i++) {
    const x = flat[i * 2], z = flat[i * 2 + 1];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  return { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2,
    r: Math.max(3, Math.hypot(maxX - minX, maxZ - minZ) / 2 + 3) };
}
// === PURE RIDERLESS HORSE CORE END ===

const horseState = new WeakMap<Soldier, RiderlessHorseState>();
let activeHorseCount = 0;
let horseBattleUnits: Unit[] | null = null;
export function activeRiderlessHorseCount(): number { return activeHorseCount; }
export function riderlessHorse(m: Soldier): RiderlessHorse | null {
  if (m.alive || !m.unit.def.mounted) return null;
  return horseState.get(m) || null;
}

const horseObstacles: HorseObstacle[] = [];
function refreshHorseObstacles() {
  horseObstacles.length = 0;
  for (const u of G.units) {
    if (u.state === 'destroyed' || u.state === 'escaped' || !aliveMen(u)) continue;
    horseObstacles.push({ x: u.x, z: u.z,
      r: clamp(unitWidth(u) / 2, 4, 14), engaged: u.engaged });
  }
}

function updateRiderlessHorses(u: Unit, dt: number) {
  if (!u.def.mounted) return;
  if (horseBattleUnits !== G.units) { // new battle: cap slots reset
    horseBattleUnits = G.units; activeHorseCount = 0;
  }
  const hurry = u.state === 'destroyed' || u.state === 'escaped';
  let obstaclesReady = false;
  for (const m of u.men) {
    if (m.alive || m.deadT < 1) continue; // rider still falling: horse stands
    let h = horseState.get(m);
    if (!h) {
      if (u.dismounted) continue; // led away with the dismounted unit
      h = createRiderlessHorse(m.phase, m.x, m.z, u.facing,
        G.battleTime, activeHorseCount, hurry);
      horseState.set(m, h);
      if (!h.gone) activeHorseCount++;
      continue;
    }
    if (h.gone) continue;
    if (hurry && !h.fleeing)
      h.wanderUntil = Math.min(h.wanderUntil, G.battleTime + 2);
    if (G.battleTime >= h.waitUntil && !obstaclesReady) {
      refreshHorseObstacles(); obstaclesReady = true;
    }
    if (stepRiderlessHorse(h, G.battleTime, dt, horseObstacles))
      activeHorseCount = Math.max(0, activeHorseCount - 1);
    else if (!h.gone) resolveFeatureCollision(h, .82);
  }
}

export function updateUnitMovement(u: Unit, dt: number) {
  updateRiderlessHorses(u, dt); // even if the unit is destroyed/escaped
  const alive = aliveMen(u);
  if (!alive || u.state === 'destroyed' || u.state === 'escaped') { u.speedNow = 0; return; }
  advanceAboutFace(u, dt); // a turn about finishes before new orders act
  // Formation width, resolved lazily through the slots cache (alive/
  // formation/width cannot change during this unit's own update).
  let widthVal = -1;
  const getWidth = () => widthVal >= 0 ? widthVal
    : (widthVal = cachedSlots(u, alive).widthVal);
  // --- ladders: infantry ordered beyond a wall climbs it
  if (!u.onWall && !u.def.mounted && !u.def.artillery && u.state !== 'routing') {
    const destZ = u.hasDest ? u.destZ : (u.target ? u.target.z : u.z);
    for (const f of featureLists().ladderWalls) {
      if (f.destroyed) continue;
      const horiz = f.def.w > f.def.d;
      if (!horiz) continue;
      const nearFace = Math.abs(u.x - f.def.x) < f.def.w/2 && Math.abs(u.z - (f.def.z + f.def.d/2)) < 9 && u.z > f.def.z;
      const wantsBeyond = destZ < f.def.z - 4;
      if (nearFace && wantsBeyond && u.ladderT === 0) {
        u.ladderT = 0.0001; u.ladderX = u.x; u.ladderZ = f.def.z; u.climbed = 0;
        emitToast(`Ladders against the wall! ${u.name}: climbing, one man every few seconds, defenseless.`,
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
  if (u.ladderT > 0 && !u.onWall && u.state !== 'routing') {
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
      u.onWall = true; u.wallBlend = 1; u.ladderT = 0; u.x = u.ladderX; u.z = u.ladderZ; u.worksH = WALL_H;
      if (!u.wallSeg) u.wallSeg = segmentAt(G.wallSegments, u.x, u.z, 30)?.id ?? null;
      u.hasDest = false; u.order = 'idle';
      emitToast(`${u.name}: on the wall walk!`, u.side===G.playerSide && !G.aiVsAi ? 'good' : 'bad');
    }
    return;
  }
  // wall-walk path: stairs up, along segments, stairs down
  u.wallBlend = clamp(u.wallBlend + ((u.onWall ? 1 : 0) - u.wallBlend) * Math.min(1, dt*1.6), 0, 1);
  // D05: wallPath moves the centre; it must NOT return before the men
  // update below, or the centre walks away from frozen men (Plevna
  // army order onto the works: 76-93m lag in 60s).
  let wallMoving = false;
  if (u.wallPath.length && u.state !== 'routing') {
    wallMoving = true;
    const wp = u.wallPath[0];
    const d = Math.hypot(wp.x-u.x, wp.z-u.z);
    if (d < 2.4) {
      u.wallPath.shift();
      u.onWall = wp.onWall;
      if (wp.h !== undefined) u.worksH = wp.h;
      else if (wp.onWall) u.worksH = WALL_H;
      if (!u.wallPath.length) {
        if (!(u.target && (u.order === 'attack' || u.order === 'melee'))) u.order = 'idle';
        // destFacing (outward on the step): idle turn below dresses
        // it at bounded rate, never snapped (batch A formation-move).
        if (!u.onWall) { u.worksH = 0; }
      }
    } else {
      const wantFacing = Math.atan2(wp.x-u.x, -(wp.z-u.z));
      u.facing += clamp(angDiff(wantFacing, u.facing), -dt*1.6, dt*1.6);
      // rear-slope climb/descent is slow (men picking up the slope,
      // image 2); along the step/walk near-normal
      const slopeLeg = wp.h !== undefined && u.worksH !== wp.h;
      const speed = u.def.speed * (u.run ? 1.5 : 1) * (wp.onWall ? .92 : slopeLeg ? .55 : 1);
      u.x += (wp.x-u.x)/d * Math.min(d, speed*dt);
      u.z += (wp.z-u.z)/d * Math.min(d, speed*dt);
      u.speedNow = lerp(u.speedNow, speed, .2);
      u.onWall = wp.onWall || u.wallBlend > .5;
    }
  }
  // on-wall units ordered along the walk stay at wall z
  if (u.onWall && u.hasDest) { u.destZ = u.z; }
  let tx = u.x, tz = u.z, wantMove = wallMoving, wantRun = u.run;
  if (wallMoving) { /* centre already stepped along wallPath; men chase slots below */ }
  else if (u.state === 'routing') {
    // Flee continuously to the OWN edge (command.ts routExitFor,
    // derived from spawn centroids - the old hardcoded list sent
    // Hastings/Crecy routers through the enemy to rally at his rear
    // and sit aiming) and despawn there. No arrival, no idle: the
    // target is beyond the edge every tick until escaped.
    if (u.onWall || u.wallPath.length || u.ladderT > 0) {
      u.onWall = false; u.wallSeg = null; u.wallPath = []; u.worksH = 0;
      u.ladderT = 0; u.climbed = 0;
    }
    const exit = routExitFor(G.scenario.units, u.side);
    if (routEdgeDistance(exit, u.x, u.z) <= 0) {
      u.state = 'escaped'; u.speedNow = 0; u.engaged = false;
      if (u.banner) u.banner.visible = false;
      routLanes.delete(u);
      return;
    }
    // Lane cached 4s: prefer road/ford/downhill exits (s3.7) on a
    // z-exit; an x-exit (Bannockburn) keeps its z lane. Anti-stall:
    // a router moving <2.5m in 2s (deep-water bank,
    // parapet, wall face, friendly block) sidesteps its lane by
    // alternating offsets instead of sitting there - no routed unit
    // idles more than a few seconds.
    let lane = routLanes.get(u);
    if (!lane) {
      lane = { at: G.battleTime,
        lane: exit.axis === 'z'
          ? chooseRoutX(terrainField(), u.x, u.z, exit.dir, moveClassOf(u))
          : u.z,
        checkAt: G.battleTime, checkX: u.x, checkZ: u.z, stalls: 0 };
      routLanes.set(u, lane);
    } else if (G.battleTime - lane.checkAt >= 2) {
      // Displacement, not edge progress: sidestepping along a wall
      // is fleeing, and counting it as a stall would flip the lane
      // back and forth every check.
      const moved = Math.hypot(u.x - lane.checkX, u.z - lane.checkZ);
      if (moved < 2.5 && routEdgeDistance(exit, u.x, u.z) > 10) {
        lane.stalls++;
        const perp = exit.axis === 'z' ? u.x : u.z;
        lane.lane = routStallLane(perp, lane.stalls);
        lane.at = G.battleTime;
      } else if (exit.axis === 'z' && G.battleTime - lane.at > 4) {
        lane.lane = chooseRoutX(terrainField(), u.x, u.z, exit.dir, moveClassOf(u));
        lane.at = G.battleTime;
      }
      lane.checkAt = G.battleTime; lane.checkX = u.x; lane.checkZ = u.z;
    }
    const flee = routFleeTarget(exit, lane.lane);
    tx = flee.x; tz = flee.z; wantMove = true; wantRun = true;
    // Blocked: aim at a steep sidestep waypoint (lane, 36m ahead)
    // instead of the shallow diagonal to the far edge, which only
    // presses the centre along the obstacle face and oscillates.
    if (lane.stalls > 0) {
      const perp = exit.axis === 'z' ? u.x : u.z;
      if (Math.abs(perp - lane.lane) > 6) {
        if (exit.axis === 'z') { tx = lane.lane; tz = u.z + exit.dir * 36; }
        else { tx = u.x + exit.dir * 36; tz = lane.lane; }
      }
    }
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
      // Ordered to shoot at men it cannot see (deep in a wood): keep closing
      // until they come into view. Guns stay out of the trees and say why.
      const blind = u.order === 'attack' && !!u.def.missile && !u.def.artillery && d > 12 && unseenBy(u, t, d);
      // Lane 3k: target mounted the wall/parapet after the order -
      // ground cavalry stops short and faces the works instead of
      // pressing into the wall base trying to melee through it.
      if (u.def.mounted && !u.dismounted && !u.onWall && t.onWall
          && (u.order === 'melee' || !u.def.missile)) stopAt = Math.max(stopAt, 20);
      const eseg = u.onWall ? G.earthSegments.find(s2 => s2.id === u.wallSeg) : undefined;
      if (eseg && (u.def.missile && u.order === 'attack' && d < WEAPONS[u.def.missile].range * 1.05 || d < 22)) {
        // manning the parapet: fire over the crest / melee at the
        // crest from the firing step, do not abandon it to chase
        const wantFacing = Math.atan2(t.x-u.x, -(t.z-u.z));
        u.facing += clamp(angDiff(wantFacing, u.facing), -dt*1.4, dt*1.4);
      } else if (eseg && d > stopAt) {
        // ordered to attack beyond the work: down the rear slope first
        u.wallPath = [
          { x: eseg.accessX, z: eseg.accessZ, onWall: false, h: 0 },
          { x: t.x, z: t.z, onWall: false, h: 0 },
        ];
        u.wallSeg = null;
      } else if (d > stopAt || blind) { tx = t.x; tz = t.z; wantMove = true;
        if (u.order === 'melee' && (u.def.mounted ? d < 85 : d < 34)) wantRun = true; }
      else if (!bracedFormation(u.formation)) {
        // Braced formations keep their facing in contact: turning to track
        // a cavalry target centre as it wraps is the square twist.
        const wantFacing = Math.atan2(t.x-u.x, -(t.z-u.z));
        if (!tryAboutFace(u, wantFacing))
          u.facing = turnFacingToward(u.facing, wantFacing, dt,
            formationTurnRate(1.4, getWidth(), false));
      }
    }
  } else if (u.hasDest) {
    // Exact-finish (formation drag only, orders.ts): when this
    // destination is the planned final place, march onto it instead
    // of counting as arrived 2.2m short - that shortfall is what made
    // dragged lines stand with 5-8m gaps instead of 4m (issue #71).
    // Intermediate waypoints and every non-drag order keep 2.2m.
    const exact = exactFinishPoint(u);
    const arriveR = exact
      && Math.hypot(u.destX - exact.x, u.destZ - exact.z) < .01
      ? EXACT_FINISH_RADIUS : 2.2;
    const d = Math.hypot(u.destX-u.x, u.destZ-u.z);
    if (d < 2.2) {
      if (d < arriveR) {
        // Arrived: destFacing is dressed by the idle turn below at
        // formationTurnRate - never snapped (square twist on arrival).
        u.hasDest = false; u.order = 'idle';
      } else { tx = u.destX; tz = u.destZ; wantMove = true; }
    } else { tx = u.destX; tz = u.destZ; wantMove = true; }
  }
  if (wantMove && !wallMoving) {
    // 15 m lock: a committed charge stops homing and rides its heading;
    // swept collision in combat registers contact along that line.
    if (u.def.mounted && !u.dismounted && u.target &&
        (u.order === 'attack' || u.order === 'melee') && u.speedNow > 3.1) {
      const td = Math.hypot(u.target.x - u.x, u.target.z - u.z);
      const lock = chargeLock.get(u);
      if (td < 15 && (!lock || lock.target !== u.target))
        chargeLock.set(u, { target: u.target, heading: u.facing });
      const lk = chargeLock.get(u);
      if (lk && lk.target === u.target) {
        tx = u.x + Math.sin(lk.heading) * 30;
        tz = u.z - Math.cos(lk.heading) * 30;
      }
    } else if (u.speedNow < 1.2 || !u.target) chargeLock.delete(u);
    const wantFacing = Math.atan2(tx-u.x, -(tz-u.z));
    // Wheeling a pike block is slow (points must stay dressed); the
    // formation wheel cap (outer-file slot speed) further limits wide
    // units. Routing is a dissolving crowd, not a wheel: full turn
    // rate, or facing lags velocity by >25deg. Mounted at speed is
    // capped by gait instead (charge spec: a galloping squadron
    // cannot pivot, and fast turning disorders the charge).
    const mounted = !!u.def.mounted && !u.dismounted;
    const routingNow = u.state === 'routing';
    const turnRate = routingNow ? (mounted ? 2.2 : 2.6)
      : mounted ? chargeTurnCap(u.speedNow, true)
      : u.def.mounted ? 1.5
      : isPikeWeapon(u.def.weapon) ? pikeTurnRate(u.formation) : 1.05;
    const effTurnRate = u.state === 'routing' ? turnRate
      : formationTurnRate(turnRate, getWidth(), bracedFormation(u.formation));
    const facingBefore = u.facing;
    if (!tryAboutFace(u, wantFacing))
      u.facing = turnFacingToward(u.facing, wantFacing, dt, effTurnRate);
    if (mounted) {
      const turn = Math.abs(angDiff(u.facing, facingBefore));
      const dis = (chargeDisorder.get(u) || 0)
        + turn * Math.max(0, u.speedNow - 2) * 0.016 // cohesion cost of turning at the gallop (lane N)
        - dt * (turn < dt * 0.05 ? 0.10 : 0.02);
      chargeDisorder.set(u, clamp(dis, 0, 0.75));
    }
    const aligned = Math.abs(angDiff(wantFacing, u.facing)) < .85;
    // Lane N cav-speed: mounted run is the gallop. def.speed is the
    // canter (4.6 heavy .. 5.8 light); x2.12 gallops at 9.8..12.3 m/s
    // (typical 10.8 = 3.4x foot run 3.2, TW ratio). Old x1.62 topped
    // at 8.3 typical - a fast canter, and Ian read it as far too slow.
    let speed = u.def.speed * (wantRun ? (u.def.mounted ? 2.12 : 1.95) : 1);
    if (isPikeWeapon(u.def.weapon) && !u.def.mounted && u.state !== 'routing') {
      // Pike advance: formation factor replaces the generic ones
      // (schiltron x0.45 unchanged), ground that breaks dressing
      // costs extra, and levelled points cap absolute speed.
      speed *= pikeAdvanceFactor(u.formation);
      const ground = sampleAt(terrainField(), u.x, u.z);
      speed *= pikeGroundSpeedFactor(
        pikeGroundFromSurface(ground.surface, ground.canopy, ground.hedge));
      speed = Math.min(speed, pikeSpeedCap(u.formation));
    } else if (!routingNow) {
      // Formation speed penalties are dressing costs; a router has
      // dropped the formation (square routers fled at x0.52 in step).
      if (u.formation === 'square' || u.formation === 'shieldwall' || u.formation === 'testudo') speed *= .52;
      if (u.formation === 'schiltron') speed *= .45;
      if (u.formation === 'column') speed *= 1.12;
      // Column gallop cap: light cav in column would hit 13.8 m/s;
      // formed bodies do not sustain that. 12.6 still reads flat-out.
      if (mounted && !u.dismounted) speed = Math.min(speed, 12.6);
    }
    if (u.def.artillery && !routingNow) speed = Math.min(speed, 1.5);
    // Panic floor on bad ground: mud/marsh still slows a rout, but
    // never to a standstill in the back field.
    speed *= routingNow
      ? Math.max(.45, terrainSpeedFactor(u, u.x, u.z, getWidth()))
      : terrainSpeedFactor(u, u.x, u.z, getWidth());
    // Posada defile pace: column/king slowed on the pass track
    // (pure barricade core); routers exempt inside the factor.
    speed *= defileSpeedFactor({ scenarioId: G.scenario.id,
      plan: u.plan, routing: routingNow });
    { const tm = traitMods(u.side).terrainMult || 1;
      if (tm !== 1) speed *= 1; // terrain trait applied inside factor via speedMult below
      speed *= (traitMods(u.side).speedMult || 1); }
    if (u.dismounted && !routingNow) speed = Math.min(speed, 1.9);
    if (!routingNow) speed *= clamp(1 - u.fatigue*.0035, .62, 1);
    if (!aligned && !routingNow) speed *= mounted ? .45 : .3; // horses swing through the turn; foot checks harder; routers exempt (lane K)
    if (!routingNow) speed *= aboutFacePace(u); // men still turning round (#23)
    // Crew abandoning guns / slow foot still run for their lives.
    if (routingNow && !mounted) speed = Math.max(speed, 3.2);
    // Physical stall: aggregate solver pressure opposing the facing drags
    // the centre. Deep/braced blocks stall a charge; thin lines barely
    // register and are burst through. No invisible centre repulsion.
    if (u.state !== 'routing') {
      let pf = pressureSpeedFactor(unitContactInfo(u).pressure, speed);
      // Pre-impact charge keeps momentum: solver pressure from the front
      // ranks otherwise floors gallop to ~1 m/s before combat impact
      // registers (lab Dec 23). Stall applies after impact (chargeCd).
      if (u.def.mounted && u.target && u.chargeCd <= 0 && u.speedNow > 3.1)
        pf = Math.max(pf, 0.55);
      speed *= pf;
    }
    // Engaged cavalry grinds/wraps at a trot: without this the centre
    // re-accelerates to a gallop after combat's impact speed cut and
    // snowploughs. Burst-through still reads via front horses already
    // past the rear rank when contact registers.
    // But not before impact: the edge heuristic marks a charging unit
    // engaged ~15 m out, and capping there gutted every charge to a
    // trot before combat registered impact (lab Dec 23: defLoss2=0).
    if (u.engaged && u.def.mounted && !routingNow &&
        (u.chargeCd > 0 || unitContactInfo(u).contactMen > 0))
      speed = Math.min(speed, 3.0);
    const d = Math.hypot(tx-u.x, tz-u.z);
    const step = Math.min(d, speed*dt);
    if (d > .01) {
      const prevX = u.x, prevZ = u.z;
      u.x += (tx-u.x)/d * step; u.z += (tz-u.z)/d * step;
      // Deep water impassable in movement (s3.3), wall-walk exempt.
      if (!onWalk(u)) guardImpassable(u, prevX, prevZ, moveClassOf(u));
    }
    u.speedNow = lerp(u.speedNow, speed, mounted ? .28 : .18); // mounted surge: speedNow (gait/impact read) catches the gallop in ~0.25 s
    lastMoveAt.set(u, G.battleTime);
    // Fatigue is the price of the faster gallop: 1.35/s at ~10.8 m/s
    // is the same cost per metre as the old 1.05/s at 8.3, so repeated
    // cross-map gallops wind horses exactly as before, just sooner in
    // clock time. Canter (mounted, not run) 0.38/s: a 5.1 m/s canter
    // is work, not the old near-free 0.16 foot-walk rate.
    u.fatigue = clamp(u.fatigue + dt * (wantRun ? (u.def.mounted ? 1.35 : .8) : (u.def.mounted ? .38 : .16)) * terrainFatigueRate(u, wantRun), 0, 100);
    if (u.def.mounted && u.speedNow > 4.4 && G.rng() < dt*7)
      spawnParticles(u.x, groundH(u.x,u.z)+.6, u.z, 2, 1, getWidth()*.3, .8, 1.6);
  } else {
    u.speedNow = lerp(u.speedNow, 0, .2);
    if (u.speedNow < .25) { if (!u.stillSince) u.stillSince = G.battleTime; } else u.stillSince = 0;
    // Resting on a steep slope recovers at half rate (s3.1).
    u.fatigue = clamp(u.fatigue - dt * (u.engaged ? .12 : 1.05)
      * slopeRecoveryFactor(terrainField().slopeAt(u.x, u.z)), 0, 100);
    if (u.destFacing !== null && !u.hasDest) {
      // Artillery traverses slowly (behavior.ts artilleryTurnRate):
      // guns are manhandled around, not wheeled like infantry.
      const rate = u.def.artillery ? 0.14
        : isPikeWeapon(u.def.weapon) && !u.def.mounted
        ? pikeTurnRate(u.formation) : 1.2;
      if (!tryAboutFace(u, u.destFacing))
        u.facing = turnFacingToward(u.facing, u.destFacing, dt,
          formationTurnRate(rate, getWidth(), bracedFormation(u.formation)));
    }
  }
  u.x = clamp(u.x, -232, 232); u.z = clamp(u.z, -172, 172);
  const nearBlocking = featureLists().blocking.some(f => !f.destroyed &&
    Math.abs(u.x-f.def.x) < f.def.w/2 + 26 && Math.abs(u.z-f.def.z) < f.def.d/2 + 26);
  // Rotated woods rects honoured (Lane C report item 2): signed
  // rectDepth, not the axis-aligned box - a rotated wood's corners
  // reach past w/2+24, and its trees there still need trunk
  // collision. rectDepth outside a corner overstates closeness
  // (min-axis, not Euclidean), which only costs a few hash probes.
  const nearTrees = G.scenario.zones.some(zn => zn.kind==='woods' &&
      Math.hypot(u.x-zn.x, u.z-zn.z) < zn.r + 24) ||
    featureLists().woods.some(f => rectDepth(f.def, u.x, u.z) > -24);
  // on-wall centre sits inside the wall rect on purpose; collision would
  // eject it to rect edge + 2.2, dragging the whole formation off the walk
  if (nearBlocking && !onWalk(u)) resolveFeatureCollision(u, 2.2, true, false);
  // soldiers to slots
  const cached = cachedSlots(u, alive);
  const rawSlots = cached.slots;
  widthVal = cached.widthVal;
  // Narrowed march (orders/pathfind): fold slots into the lane width
  // the route actually has (gate, bridge, defile) instead of pressing
  // full-width flanks into the faces. Braced shapes and gun crews
  // keep their footprint - a square does not column by accident.
  const narrowHalf = formationNarrowHalfWidth(u);
  const foldable = narrowHalf !== null && !u.def.artillery &&
    u.formation !== 'square' && u.formation !== 'schiltron';
  let slots = rawSlots;
  if (foldable) {
    const hit = foldCache.get(u);
    if (hit && hit.raw === rawSlots && hit.half === narrowHalf) slots = hit.slots;
    else {
      slots = foldSlotsToWidth(rawSlots, narrowHalf!,
        u.def.mounted ? 1.7 : .82, u.def.mounted ? 2.6 : 1.15);
      foldCache.set(u, { raw: rawSlots, half: narrowHalf!, slots });
    }
  }
  // Wheel/about-face re-dress: once the facing has swung >~66deg since
  // the last assignment (and the unit is manoeuvring, not fighting or
  // braced), men re-take nearest slots in the new orientation instead
  // of every slot dragging rigidly around the centre through each
  // other. Bounded by angle: one re-dress per swing, not per tick.
  let turnState = turnEpochState.get(u);
  if (!turnState) { turnState = { facing: u.facing, epoch: 0 }; turnEpochState.set(u, turnState); }
  if ((wantMove || u.destFacing !== null) && !u.engaged &&
      !isTurningAbout(u) &&
      Math.abs(angDiff(u.facing, turnState.facing)) >
        (G.battleTime < (aboutFaceRedressUntil.get(u) ?? -99) ? 0.15 : 1.15)) {
    turnState.epoch++; turnState.facing = u.facing;
  }
  // stable slot assignment: when formation shape/count/narrowing/turn
  // epoch changes, each man takes a near-optimal slot (assignSlotsOptimal).
  // Key components are the old u.slotsKey (alive|formation|width) plus
  // alive/narrow/epoch, spelled out so a cached-slots hit does not
  // depend on whoever last called formationSlots() elsewhere.
  const assignKey = alive + '|' + u.formation + '|' + u.width +
    '|' + (foldable ? narrowHalf!.toFixed(1) : '-') + '|' + turnState.epoch;
  if (!isTurningAbout(u) && (u as any)._assignKey !== assignKey) { // re-dress after the turn, not mid-turn
    const aliveMenList = u.men.filter(m => m.alive);
    (u as any)._assignKey = assignKey;
    const prevEpoch = (u as any)._assignEpoch;
    (u as any)._assignEpoch = turnState.epoch;
    const prevFormation = (u as any)._assignFormation;
    (u as any)._assignFormation = u.formation;
    const cosF = Math.cos(-u.facing), sinF = Math.sin(-u.facing);
    const localOf = (m: Soldier) => {
      const dx = m.x-u.x, dz = m.z-u.z;
      return { lx: dx*cosF - dz*sinF, lz: dx*sinF + dz*cosF };
    };
    if (u.formation === 'square' || u.formation === 'schiltron') {
      // Perimeter assignment by angular order: men and slots sorted by
      // angle around the centre, best rotation wins. Greedy nearest-slot
      // rotated men around the square after casualties (footprint twist,
      // p95 displacement ~16m under cavalry attack in harness measure);
      // angular matching preserves each man's place on the hedge.
      // Square <-> schiltron share the perimeter slots: keep each man
      // on his own face across the change instead of re-matching him
      // round the ring (transition twist). Same-formation reassign
      // still requires the turn epoch to be unchanged (batch A: a
      // big turn re-matches angularly instead of twisting).
      let keepSlots = isPerimeterFormation(prevFormation ?? '') &&
        (prevFormation !== u.formation || prevEpoch === turnState.epoch);
      if (keepSlots) {
        // All slotIdx in range and distinct (stamp array, no Set alloc;
        // same boolean as every()+Set-size).
        if (slotStamp.length < slots.length)
          slotStamp = new Int32Array(slots.length);
        slotStampGen++;
        for (const m of aliveMenList) {
          if (m.slotIdx < 0 || m.slotIdx >= slots.length ||
              slotStamp[m.slotIdx] === slotStampGen) { keepSlots = false; break; }
          slotStamp[m.slotIdx] = slotStampGen;
        }
      }
      if (!keepSlots) {
        // Formation change into square/schiltron: angular-order matching
        // onto an evenly spread subset of the fixed ring slots.
        const men = aliveMenList.map(m => ({ m, ...localOf(m) }))
          .sort((a, b) => Math.atan2(a.lz, a.lx) - Math.atan2(b.lz, b.lx));
        const ring = slots.map((s, i) => ({ s, i }))
          .sort((a, b) => Math.atan2(a.s.z, a.s.x) - Math.atan2(b.s.z, b.s.x));
        // pick(k, r) index precomputed per k; cost arithmetic and
        // summation order unchanged, so the winning rotation is the same.
        const ringLen = ring.length, menLen = men.length;
        const baseA = new Float64Array(menLen);
        for (let k = 0; k < menLen; k++)
          baseA[k] = (k * ringLen) / Math.max(1, menLen);
        let bestRot = 0, bestCost = Infinity;
        for (let r = 0; r < ringLen; r++) {
          let cost = 0;
          for (let k = 0; k < menLen; k++) {
            const s = ring[Math.floor(baseA[k] + r) % ringLen].s;
            cost += (s.x - men[k].lx) ** 2 + (s.z - men[k].lz) ** 2;
            if (cost >= bestCost) break;
          }
          if (cost < bestCost) { bestCost = cost; bestRot = r; }
        }
        men.forEach((e, k) => {
          e.m.slotIdx = ring[Math.floor(baseA[k] + bestRot) % ringLen].i;
        });
      }
    } else {
      const assigned = assignSlotsOptimal(
        aliveMenList.map(m => localOf(m)), slots);
      aliveMenList.forEach((m, i) => { if (assigned[i] >= 0) m.slotIdx = assigned[i]; });
    }
  }
  // On the wall walk, formation depth (rank gap x ranks, loose/shieldwall/
  // column especially) can exceed the slab depth and hang the rear rank
  // off the edge. Compress the slots' walk offsets onto the slab band
  // [-WALK_INNER_LIMIT, +WALK_OUTER_LIMIT]: scale only when the formation
  // is deeper than the band, shift only when it is displaced off it, so
  // rank spacing survives whenever it fits.
  const walkFr = onWalk(u) ? wallWalkFrame(u) : null;
  let walkScale = 1, walkShift = 0;
  if (walkFr && slots.length) {
    let lo = Infinity, hi = -Infinity;
    for (const s of slots) {
      const w = slotWorld(u, s), o = walkOffset(walkFr, w.x, w.z);
      if (o < lo) lo = o; if (o > hi) hi = o;
    }
    const band = walkFr.inner + walkFr.outer;
    if (hi - lo > band) walkScale = band / (hi - lo);
    lo *= walkScale; hi *= walkScale;
    if (hi > walkFr.outer) walkShift = walkFr.outer - hi;
    if (lo + walkShift < -walkFr.inner) walkShift = -walkFr.inner - lo;
  }
  const disorder = updateDisorder(u, dt);
  const routing = u.state === 'routing';
  const halfWidth = getWidth() / 2 + 1;
  // Overhang fold frame (null unless this unit clearly out-frontages
  // the enemy it is fighting; see foldFrameForUnit). Computed once per
  // unit per tick from live men positions, so it tracks the enemy
  // footprint as flank men die and the wrap deepens.
  const foldFrame = routing || walkFr ? null : foldFrameForUnit(u, getWidth());
  const foldSpeed = Math.min(3.1, Math.max(2.1, u.def.speed * 1.75));
  // Per-unit hoists for the men loop (all constant while it runs:
  // centre/facing/formation/order do not change inside it).
  const hashes = manHashes(u);
  const destroyed = destroyedEarthworks();
  const moveCls = moveClassOf(u);
  const radius = soldierRadius(u);
  const reachMounted = weaponReach(u.def.weapon, u.def.mounted);
  const reachFoot = weaponReach(u.def.weapon);
  const perimeter = isPerimeterFormation(u.formation) && !routing;
  const idleFormed = !wantMove && !routing &&
    (disorder <= .01 || bracedFormation(u.formation));
  const deadband = idleFormed ? .28 : .03;
  const seekGate = !routing && !walkFr && !u.def.artillery &&
    (u.engaged || u.order === 'melee' ||
      (u.order === 'attack' && !u.def.missile)) &&
    !(u.def.mounted && u.speedNow > 3.1);
  // slotWorld transform hoists (units.ts slotWorld, replicated
  // arithmetic): sin/cos of facing and centre ground height are
  // per-unit constants; the terrain bend still samples per slot.
  const slotSin = Math.sin(battleFacing(u)), slotCos = Math.cos(battleFacing(u));
  const bendSlots = u.formation === 'line' || u.formation === 'loose';
  const centreH = bendSlots ? groundH(u.x, u.z) : 0;
  const slotW = { x: 0, z: 0 };
  const slotWorldInto = (lx: number, lzIn: number) => {
    let lz = lzIn;
    if (bendSlots) {
      const wx = u.x + lx * slotCos - lz * slotSin;
      const wz = u.z + lx * slotSin + lz * slotCos;
      const hDiff = groundH(wx, wz) - centreH;
      lz += clamp(hDiff * .16, -.8, .8);
    }
    slotW.x = u.x + lx * slotCos - lz * slotSin;
    slotW.z = u.z + lx * slotSin + lz * slotCos;
    return slotW;
  };
  for (let mi = 0; mi < u.men.length; mi++) {
    const m = u.men[mi];
    if (!m.alive) continue;
    const s = slots[m.slotIdx] || slots[0] || {x:0,z:0};
    m.slotX = s.x; m.slotZ = s.z;
    // Contact seeking: a man with an enemy inside seek radius fights that
    // man, not his slot - he steps to weapon-reach spacing and spreads
    // around him. This is what wraps flanks, engages a surrounded unit
    // on every side, and stops the blob interpenetrating: only front
    // ranks seek at range (every man seeking piles the rear ranks into
    // the front and compresses the blob), any man fights an enemy right
    // on him (surrounded rear ranks), rear men keep their slots and feed
    // in as the front falls. Charging cavalry (speedNow > 3.1) does not
    // seek: it ploughs
    // through on momentum until pressure stalls it, then seeks/wraps.
    const near = nearestEnemyState.get(m);
    const canSeek = seekGate && near && near.enemy.alive;
    // Overhang fold: a wing man past the enemy flank runs to his
    // perimeter target (flank/rear face) instead of holding his
    // dressed slot in empty air. Deliberately NOT gated on `near`:
    // nearestEnemyState only scans 7m, so the wing tips who most need
    // to fold have no near enemy at all. Fold owns him until he
    // ARRIVES at his target, even through contact: stopping at first
    // contact lets seek capture every folder at the front corner man
    // he passes, the flank/rear never fill, and the wrap is a pile at
    // the corner (measured 0 men at the rear). On arrival seek below
    // owns him and he fights the man in front of his spot.
    let foldMan = false;
    if (foldFrame) {
      const alongOffset = Math.min(s.z, 2.3) * .36 + hashes[mi * 5 + 1];
      const sw = slotWorldInto(s.x, s.z);
      const ft = overhangFoldTarget(m, foldFrame,
        { reach: reachFoot, alongOffset,
          dressedLat: (sw.x - foldFrame.cx) * foldFrame.rightX +
            (sw.z - foldFrame.cz) * foldFrame.rightZ });
      if (ft) {
        foldMan = true;
        if (Math.hypot(ft.x - m.x, ft.z - m.z) > .45) { // arrival: seek/spread owns him from here; .3 unreachable when his spot is taken, folders queue-push instead of interleaving
          const manBody = seekManBody;
          manBody.x = m.x; manBody.z = m.z; manBody.y = m.y; manBody.r = radius;
          manBody.side = u.side; manBody.weapon = u.def.weapon;
          manBody.mounted = false; manBody.idx = m.renderIdx;
          manBody.reach = reachFoot; manBody.spread = undefined;
          const allyMan = nearestAllyState.get(m);
          let allyBody: CollisionBody | undefined;
          if (allyMan && allyMan.alive) {
            allyBody = seekAllyBody;
            allyBody.x = allyMan.x; allyBody.z = allyMan.z; allyBody.y = allyMan.y;
            allyBody.r = soldierRadius(allyMan.unit); allyBody.side = u.side;
            allyBody.weapon = undefined; allyBody.mounted = undefined;
            allyBody.idx = allyMan.renderIdx; allyBody.reach = undefined;
            allyBody.spread = undefined;
          }
          const stepped = foldStep(manBody, ft, foldFrame, dt, foldSpeed, allyBody);
          const prevFX = m.x, prevFZ = m.z;
          m.x = stepped.x; m.z = stepped.z;
          guardImpassable(m, prevFX, prevFZ, moveCls, destroyed);
          if (nearBlocking || nearTrees)
            resolveFeatureCollision(m, .5, nearBlocking, nearTrees);
          m.y = groundH(m.x, m.z) + manStandH(u, m.x, m.z, s.z, destroyed);
          continue;
        }
      }
    }
    // Formation discipline in melee (footage clip 4): seek-at-range is
    // the FRONT rank only (s.z < .6), rear ranks seek only an enemy
    // right on them (reach + .65, just outside contact - a spearman's
    // second rank still qualifies, reach 1.55), and a man seeks only
    // an enemy in his front arc (arcDot > .2), holding his dressing
    // against flank/rear contact instead of stepping out sideways to
    // meet a wrapper. Without this a deep block dissolves outward:
    // its second layer seeks through its own perimeter (old 2.3m
    // clause), its flank/rear men vacate their slots to chase the
    // ring, and contactMen shows no wrap advantage (measured 59 vs 52
    // for a full U-wrap; with discipline narrow caps near its
    // perimeter and the wrap registers). Depth stays depth: rear
    // ranks are the reserve, promoted to front slots as men fall.
    // Exempt: fold men (the wrap itself), mounted (charge-stall wrap
    // is theirs), and pursuit of a routing enemy.
    // Front arc reads the man's own facing: on a square/schiltron
    // perimeter that is out of his face, so rear/side men step to an
    // enemy on their face (and never chase one through the hollow
    // centre), and every perimeter man is his face's front rank.
    // soldierFacing is u.facing except on a perimeter formation
    // (and routing, excluded by `perimeter`): skip the call otherwise.
    const manFacing = perimeter ? soldierFacing(u, m) : u.facing;
    const arcDot = near && near.dist > .01
      ? ((near.enemy.x - m.x) * Math.sin(manFacing) -
         (near.enemy.z - m.z) * Math.cos(manFacing)) / near.dist : 0;
    if (canSeek && near.dist < (u.def.mounted ? 6.5 : 4.6) &&
        (foldMan || u.def.mounted || near.enemy.unit.state === 'routing' || arcDot > .2) &&
        (perimeter || s.z < .6 || near.dist < reachMounted + .65 || foldMan)) {
      const e = near.enemy;
      const manBody = seekManBody;
      manBody.x = m.x; manBody.z = m.z; manBody.y = m.y; manBody.r = radius;
      manBody.side = u.side; manBody.weapon = u.def.weapon;
      manBody.mounted = !!u.def.mounted; manBody.idx = m.renderIdx;
      manBody.reach = reachMounted; manBody.spread = hashes[mi * 5];
      const foeBody = seekFoeBody;
      foeBody.x = e.x; foeBody.z = e.z; foeBody.y = e.y;
      foeBody.r = soldierRadius(e.unit); foeBody.side = e.unit.side;
      foeBody.weapon = e.unit.def.weapon; foeBody.mounted = !!e.unit.def.mounted;
      foeBody.idx = e.renderIdx; foeBody.reach = undefined;
      foeBody.spread = undefined;
      const foeRouting = e.unit.state === 'routing';
      const seekSpeed = (u.def.mounted ? 3.1 : Math.max(1.7, u.def.speed * 1.6)) *
        (foeRouting ? 1.55 : 1);
      const allyMan = nearestAllyState.get(m);
      let allyBody: CollisionBody | undefined;
      if (allyMan && allyMan.alive) {
        allyBody = seekAllyBody;
        allyBody.x = allyMan.x; allyBody.z = allyMan.z; allyBody.y = allyMan.y;
        allyBody.r = soldierRadius(allyMan.unit); allyBody.side = u.side;
        allyBody.weapon = undefined; allyBody.mounted = undefined;
        allyBody.idx = allyMan.renderIdx; allyBody.reach = undefined;
        allyBody.spread = undefined;
      }
      const stepped = seekContactStep(manBody, foeBody, dt, seekSpeed, foeRouting, allyBody);
      const prevSX = m.x, prevSZ = m.z;
      m.x = stepped.x; m.z = stepped.z;
      guardImpassable(m, prevSX, prevSZ, moveCls, destroyed);
      if (nearBlocking || nearTrees) {
        if (u.def.mounted) resolveMountedCollision(m, u.facing, nearBlocking, nearTrees);
        else resolveFeatureCollision(m, .5, nearBlocking, nearTrees);
      }
      m.y = groundH(m.x, m.z) + manStandH(u, m.x, m.z, s.z, destroyed);
      continue;
    }
    let lx = s.x, lz = s.z;
    if (routing) {
      // Formation dropped, not just scattered: dressed slots (square
      // ring, shieldwall ranks, gun-crew posts) collapse toward the
      // centre before the rout scatter/stringing below, so the unit
      // reads as a fleeing crowd, not a block in step.
      lx *= .45; lz *= .6;
    }
    let speedFactor = 1;
    if (disorder > .01) {
      // per-man scatter seeded by phase: direction/radius fixed per man,
      // angle drifts slowly so the crowd mills instead of jittering in place
      const h1 = hashes[mi * 5 + 2];
      const h2 = hashes[mi * 5 + 3];
      const h3 = hashes[mi * 5 + 4];
      const ang = h1 * Math.PI * 2 + G.battleTime * (h3 - .5) * .12 * disorder;
      // Engaged scatter is halved: contact men seek the ring above, and
      // rear men milling at full scatter was a main interpenetration
      // driver in the blob. Rout/aftermath keep the full dissolution.
      const mag = disorder * (u.def.mounted ? 3.8 : 2.0) * (routing ? 1.8 : 1) *
        (u.engaged && !routing ? .45 : 1) * (.25 + .75 * h2);
      lx += Math.cos(ang) * mag;
      lz += Math.sin(ang) * mag;
      if (routing) {
        // formation dissolves: men string out along the line of flight at
        // individual speeds/headings (lateral scatter above is the heading)
        lz += (h2 - .5) * 2 * disorder * (u.def.mounted ? 7 : 5.5);
        speedFactor = 1 + (h3 - .5) * .85;
      } else {
        speedFactor = 1 + disorder * (h3 - .5) * .45;
        if (u.engaged) {
          // melee front ranks push/bulge forward unevenly, centre most;
          // rear ranks stay back and scatter (still running in)
          const frontness = Math.exp(-Math.max(0, s.z) / 2.5);
          const centerness = 1 - Math.min(1, Math.abs(s.x) / halfWidth) * .45;
          lz -= disorder * (u.def.mounted ? 2.6 : 1.6) * frontness * centerness * (.4 + .9 * h1);
        }
      }
    }
    const w = slotWorldInto(lx, lz);
    if (walkFr) {
      const o = walkOffset(walkFr, w.x, w.z);
      const c = clamp(o * walkScale + walkShift, -walkFr.inner, walkFr.outer);
      w.x += walkFr.outX * (c - o); w.z += walkFr.outZ * (c - o);
    }
    const dx = w.x-m.x, dz = w.z-m.z, d = Math.hypot(dx,dz);
    // Slot chase must outrun the centre or the formation strings out
    // behind it: mounted run chase x2.5 vs centre gallop x2.12.
    let maxStep = (u.def.speed * (wantRun?(u.def.mounted&&!u.dismounted?2.5:1.95):1.35) + d*.55) * dt * speedFactor;
    // Halted dressing at double time, only in the seconds after a
    // march (lastMoveAt): after a wheel/about-face march the men
    // arrive lagging their (now stationary) slots; without this a
    // wide line took >4s to dress after arrival (measured slot err
    // p95 0.79m at settle+4s). Idle-from-spawn units get no boost -
    // there it only fed separation-vs-slot jitter path (Vaslui idle
    // path95 ceiling). Deadband/ally-creep dampers below still
    // govern the last centimetres.
    if (!wantMove && !routing && G.battleTime - (lastMoveAt.get(u) ?? -99) < 8)
      maxStep *= 1.6;
    // Near the enemy, slot catch-up is damped: rear men rushing their
    // slots between 10Hz separation solves was the main transient
    // interpenetration at the clash.
    if (near && near.dist < 3.5 && !routing) maxStep = Math.min(maxStep * .5, 1.05 * dt);
    // Idle jitter limit cycles (stacked spawns, rear ranks dressed into a
    // building/tent/wall behind the line): separation/feature collision
    // pushes a man out, slot seek rams him back in, repeat at full speed
    // forever with no command. Three dampers, all idle-only in effect:
    //  - dressed tolerance: an idle formed unit's men within .28m of slot
    //    hold still instead of fighting the solver for centimetres;
    //  - a slot inside a blocking feature is unreachable: hold at the
    //    face instead of seeking into the rect every tick;
    //  - a slot occupied by an ally's body: creep, don't ram.
    let slotBlocked = false;
    if (nearBlocking && !walkFr) {
      const rr = u.def.mounted ? MOUNTED_FEATURE_RADIUS : .5;
      for (const f of featureLists().blocking) {
        if (f.destroyed) continue;
        const fdx = w.x - f.def.x, fdz = w.z - f.def.z;
        if (Math.abs(fdx) > f.def.w/2 + rr || Math.abs(fdz) > f.def.d/2 + rr) continue;
        const rot = f.def.rot || 0, cos = Math.cos(-rot), sin = Math.sin(-rot);
        const lx2 = fdx*cos - fdz*sin, lz2 = fdx*sin + fdz*cos;
        if (Math.abs(lx2) < f.def.w/2 + rr && Math.abs(lz2) < f.def.d/2 + rr) {
          slotBlocked = true; break;
        }
      }
    }
    if (!slotBlocked && d < 1.1) {
      const ally = nearestAllyState.get(m);
      if (ally && ally.alive &&
          Math.hypot(w.x - ally.x, w.z - ally.z) <
            radius + soldierRadius(ally.unit) - .05)
        maxStep *= .25;
      else if (near && near.enemy.alive &&
          Math.hypot(w.x - near.enemy.x, w.z - near.enemy.z) <
            radius + soldierRadius(near.enemy.unit) - .05)
        maxStep *= .25; // slot under an enemy body: creep, don't ram/jitter
    }
    if (!slotBlocked && d > deadband) {
      const st = Math.min(d, maxStep);
      const prevPX = m.x, prevPZ = m.z;
      m.x += dx/d*st; m.z += dz/d*st;
      if (!walkFr) guardImpassable(m, prevPX, prevPZ, moveCls, destroyed);
    }
    if (walkFr) clampToWalk(walkFr, m); // never end a tick hanging off the slab
    else if (nearBlocking || nearTrees) {
      if (u.def.mounted) resolveMountedCollision(m, u.facing, nearBlocking, nearTrees);
      else resolveFeatureCollision(m, .5, nearBlocking, nearTrees);
    }
    m.y = groundH(m.x, m.z) + manStandH(u, m.x, m.z, s.z, destroyed);
  }
  // Guns follow battery slots - unless the crew is routing: the
  // pieces are abandoned where they stand (still drawn, unmanned)
  // while the crew runs. A rallied crew re-mans them via the slot
  // follow below.
  if (u.def.artillery && u.state === 'routing') {
    for (const gun of u.guns) {
      gun.recoil = Math.max(0, gun.recoil - dt * 1.5);
      gun.group.visible = unitVisible(u);
    }
  } else if (u.def.artillery) {
    const art = ARTILLERY[u.def.artillery];
    // Bounded traverse (FAW arc discipline): each gun slews on its
    // trail toward the fire target only inside BEHAVIOR.artilleryArc
    // of the battery facing; the battery anchor/facing/slots (and
    // crew slots) never twist to face a fire-at-will target. Outside
    // the arc the guns rest on the battery facing and fire holds
    // (combat holdReason) until an explicit attack re-lays them.
    const ftId = peekCommandState(u)?.fireTargetId;
    const ft = (u.order === 'attack' ? u.target : null)
      ?? (ftId != null ? G.units.find(e => e.id === ftId) : null);
    const wantTraverse = ft && u.fireAtWill
      ? (fawAimOffset(u.facing,
          Math.atan2(ft.x - u.x, -(ft.z - u.z)),
          BEHAVIOR.artilleryArc) ?? 0)
      : 0;
    const prevTraverse = gunTraverse.get(u) ?? 0;
    const traverse = prevTraverse + clamp(wantTraverse - prevTraverse,
      -dt * BEHAVIOR.artilleryTurnRate, dt * BEHAVIOR.artilleryTurnRate);
    gunTraverse.set(u, traverse);
    const gunFacing = u.facing + traverse;
    u.guns.forEach((gun, gi) => {
      const local = { x: (gi-(art.guns-1)/2)*9, z: 0 };
      const w = slotWorld(u, local);
      if (gun.x === 0 && gun.z === 0) { gun.x = w.x; gun.z = w.z; }
      const gdx = w.x-gun.x, gdz = w.z-gun.z, gd = Math.hypot(gdx,gdz);
      const maxStep = 2.1 * dt + gd * dt * .8;
      const gunPrevX = gun.x, gunPrevZ = gun.z;
      if (gd > .02) { const st = Math.min(gd, maxStep); gun.x += gdx/gd*st; gun.z += gdz/gd*st; }
      guardImpassable(gun, gunPrevX, gunPrevZ, 'artillery'); // guns never cross parapet
      resolveFeatureCollision(gun, 1.25);
      gun.recoil = Math.max(0, gun.recoil - dt*1.5);
      const back = gun.recoil * 1.15;
      gun.group.position.set(gun.x - Math.sin(gunFacing)*back, groundH(gun.x,gun.z) + Math.max(0, surfaceHAt(G.scenario.features, gun.x, gun.z, destroyed)), gun.z + Math.cos(gunFacing)*back);
      gun.group.rotation.y = -gunFacing;
      gun.group.visible = alive > 2 && unitVisible(u);
    });
  }
  if (u.banner) {
    const back = slotWorld(u, { x: 0, z: u.def.mounted ? 2 : 3.2 });
    if (walkFr) clampToWalk(walkFr, back); // banner pole stands on the slab too
    u.banner.position.set(back.x, groundH(back.x,back.z) + manStandH(u, back.x, back.z, 0, destroyed) + (u.def.mounted?1.2:0), back.z);
    u.banner.rotation.y = -u.facing + Math.sin(G.battleTime*2.2+u.id)*.05;
    const own = u.side === G.playerSide && !G.aiVsAi;
    u.banner.visible = G.flagMode !== 'off' && alive > 0 && unitVisible(u);
    // Cloth stays small (Attila): mild zoom growth only, the floating
    // icon below carries readability at tactical zoom instead of giant
    // cloth. Shrink zoomed in so the pole does not swamp the men.
    const zoomScale = clamp(G.cam.dist / 170, .7, 1.3);
    const baseScale = (own ? 1.28 : 1.05) * (G.flagMode === 'subtle' ? .68 : 1);
    const bannerScale = baseScale * zoomScale;
    u.banner.scale.setScalar(bannerScale);
    // Banner child refs cached per unit (getObjectByName walked the
    // subtree 3-4x per unit per tick); keyed on banner identity so a
    // rebuilt banner re-resolves.
    let bannerRefs = bannerRefCache.get(u);
    if (!bannerRefs || bannerRefs.banner !== u.banner) {
      bannerRefs = {
        banner: u.banner,
        icon: u.banner.getObjectByName('bannerIcon') as THREE.Sprite | undefined,
        cloth: u.banner.getObjectByName('cloth') as THREE.Mesh | undefined,
        outline: u.banner.getObjectByName('flagOutline') as THREE.Mesh | undefined,
      };
      bannerRefCache.set(u, bannerRefs);
    }
    // Floating faction icon: counter-scaled to a near-constant screen
    // size (world width grows with camera distance, capped both ends so
    // it neither balloons close up nor vanishes zoomed out), faded at
    // close zoom where the cloth itself is the read. Routing swaps in
    // the white flash chip on the same ~2Hz beat as the cloth flash;
    // wavering tints amber; missile melee-mode keeps its orange tell.
    const icon = bannerRefs.icon;
    if (icon) {
      const iconMat = icon.material as THREE.SpriteMaterial;
      const worldW = bannerIconWorldW(G.cam.dist,
        icon.userData.iconScale as number || 1, G.flagMode === 'subtle');
      icon.scale.set(worldW / bannerScale, worldW * .7 / bannerScale, 1);
      const routingIcon = u.state === 'routing';
      const flashOn = routingIcon && (u.shattered ||
        Math.floor(G.battleTime * 2 + u.id * .37) % 2 === 0);
      const wantMap = flashOn ? icon.userData.flashMap : icon.userData.normalMap;
      if (iconMat.map !== wantMap) { iconMat.map = wantMap; iconMat.needsUpdate = true; }
      iconMat.color.set(routingIcon ? 0xffffff
        : u.state === 'wavering' ? 0xffcf8a
        : u.meleeMode && u.def.missile && !u.def.artillery ? 0xffa07a : 0xffffff);
      // D29: no opacity floor at close zoom, wall/gate units fade
      // earlier (flags.ts bannerIconOpacity).
      iconMat.opacity = bannerIconOpacity(own, G.cam.dist,
        u.onWall || u.climbed > 0);
      icon.visible = u.banner.visible;
    }
    const cloth = bannerRefs.cloth;
    if (cloth) {
      // Rig: cloth origin is its top edge on the horizontal crossbar.
      // NO roll (rotation.z) and no centre yaw ever - that skewed the
      // plane diagonally off the bar. Motion is (a) hang angle about
      // the crossbar axis (rotation.x on the top-edge pivot) and
      // (b) CPU vertex wave in z from userData.base, amplitude growing
      // toward fly (u) and lower edge (v), top edge fixed (v = 0).
      // Routing droop = limp reduced wave + bigger hang angle swinging
      // the lower edge back, plus the white flash below - not a roll.
      const routing = u.state === 'routing';
      cloth.rotation.set(routing ? .34 + Math.sin(G.battleTime*1.6+u.id)*.04
        : Math.sin(G.battleTime*1.7+u.id*2)*.05, 0, 0);
      // morale on the flag: wavering pulses (scale from the top edge,
      // outline child follows), routing droops and flashes white
      const flash = u.state==='wavering' ? 1 + Math.sin(G.battleTime*5)*.12 : 1;
      cloth.scale.set(flash, flash, 1);
      if (u.banner.visible) {
        const amp = routing ? .022 : u.state==='wavering' ? .11 : .085;
        const phase = G.battleTime * (routing ? 2.6 : 5.4) + u.id * 2.1;
        for (const mesh of [cloth,
          bannerRefs.outline]) {
          if (!mesh) continue;
          const base = mesh.userData.base as Float32Array;
          const w = mesh.userData.clothW as number, h = mesh.userData.clothH as number;
          const pos = mesh.geometry.getAttribute('position');
          for (let i = 0; i < pos.count; i++) {
            const bx = base[i*3], by = base[i*3+1];
            const uu = clamp((bx + w/2) / w, 0, 1); // hoist -> fly
            const vv = clamp(-by / h, 0, 1); // top edge -> lower edge
            const weight = (.2 + .8*uu) * vv;
            pos.setZ(i, base[i*3+2] * (routing ? .35 : 1)
              + Math.sin(phase - uu*5.2 - vv*1.3) * amp * weight
              + Math.sin(phase*1.7 - uu*9.0) * amp * .3 * weight);
          }
          pos.needsUpdate = true;
          if (mesh === cloth) mesh.geometry.computeVertexNormals();
        }
      }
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
        mat.emissiveIntensity = OWN_CLOTH_EMISSIVE; }
      // D17: enemy steady cloth keeps its emissive floor (was 0, so
      // dark flags read near-black); routing white still outshines it.
      else { mat.emissiveMap = mat.map; mat.emissive.set(0xffffff);
        mat.emissiveIntensity = ENEMY_CLOTH_EMISSIVE; }
    }
    const outline = bannerRefs.outline;
    if (outline) outline.visible = G.flagMode === 'obvious';
    // (Pennant beacon retired: the floating banner icon above replaces
    // it, including routing flash and melee-mode tint.)
  }
}
