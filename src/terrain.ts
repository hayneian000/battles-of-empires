// terrain.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import { terrainHeight } from './ballistics';
import { G, clamp, dist2 } from './core';
import { HEIGHT_PROFILES, distToSegment, prepareMacroHeight, profileHeight } from './heightmap';
import {
  bakeTerrainField, type ExposureOptions, type LosOptions,
  type MoveClass, type TerrainField, type TerrainSample,
} from './terrain-field';
import type { ScenarioDef } from './data/types';
import { rectDepth, resolveWoods } from './woods';

// Pure profile data + math live in heightmap.ts (node-testable, no core.G);
// re-exported here so existing imports from './terrain' keep working.
export { HEIGHT_PROFILES, distToSegment, profileHeight };
export {
  Surface, SURFACE_NAMES, MOVE_CLASSES, IMPASSABLE, MICRO_MAX, HEDGE,
  bakeTerrainField, microRelief, seedFromId,
  type SurfaceId, type MoveClass, type TerrainField, type TerrainSample,
  type TerrainBakeInput, type BakeZone, type BakeRiverSeg, type BakeRoadSeg,
  type BakeFeature, type LosOptions, type LosBlocker,
  type ExposureOptions, type ExposureDetail,
} from './terrain-field';

// ============================================================ terrain
export function smoothstep(a: number, b: number, x: number) { const t = clamp((x-a)/(b-a), 0, 1); return t*t*(3-2*t); }

/** Analytic macro height: exactly the pre-bake groundH. Authoring source
 *  for the TerrainField bake and the transect-test target. Prepared
 *  closure cached per scenario (perf lane: the bake calls this 52k+
 *  times; arithmetic identical to macroHeight). */
const macroCache = new WeakMap<object, (x: number, z: number) => number>();
export function analyticGroundH(x: number, z: number): number {
  const sc = G.scenario;
  let fn = macroCache.get(sc);
  if (!fn) {
    fn = prepareMacroHeight({
      id: sc.id, kind: sc.terrainKind, zones: sc.zones, river: sc.river,
      // Arena/imported maps carry their own ground (map format v1);
      // historical battles leave heightProfile absent, unchanged.
      profile: sc.heightProfile,
      fallback: (fx, fz) => terrainHeight(fx, fz, sc.terrain),
    });
    macroCache.set(sc, fn);
  }
  return fn(x, z);
}

// TerrainField bake (Lane A keystone): one bake per scenario object,
// cached so menu thumbnail swaps do not rebake. Integrator may call
// bakeCurrentTerrain() at battle load; groundH lazily bakes on first
// use either way, so no consumer can read a stale field.
const fieldCache = new WeakMap<ScenarioDef, TerrainField>();

export function bakeCurrentTerrain(): TerrainField {
  const sc = G.scenario;
  // Lane C: woods without an authored spec get the scenario-default
  // species, so bake canopy/conceal, tree placement (scene.ts) and
  // combat cover all read the same species. Copies, never mutate sc.
  const withWoods = <T extends { kind: string; woods?: object }>(list: T[]): T[] =>
    list.map(f => f.kind === 'woods' && !f.woods
      ? { ...f, woods: { species: resolveWoods(undefined, sc.id).species } }
      : f);
  const field = bakeTerrainField({
    id: sc.id,
    heightAt: analyticGroundH,
    zones: withWoods(sc.zones), river: sc.river, road: sc.road,
    features: withWoods(sc.features), weather: sc.weather,
    gunSpawns: sc.units.map(u => ({ def: u.def, x: u.x, z: u.z })),
  });
  fieldCache.set(sc, field);
  return field;
}

/** The current battle's baked terrain contract (lanes B-F read this). */
export function terrainField(): TerrainField {
  return fieldCache.get(G.scenario) ?? bakeCurrentTerrain();
}

/** Ground height: bilinear sample of the bake (macro + bounded seeded
 *  micro-relief, |micro| <= 0.33m, suppressed on road/river/works).
 *  Same signature as before; every consumer is now consistent. */
export function groundH(x: number, z: number): number {
  return terrainField().heightAt(x, z);
}

// ---- Lane B-F convenience wrappers over the current field ----
export function terrainAt(x: number, z: number): TerrainSample {
  return terrainField().terrainAt(x, z);
}
export function slopeAt(x: number, z: number): number {
  return terrainField().slopeAt(x, z);
}
/** Signed grade along heading (0=north): + uphill, - downhill. */
export function slopeAlong(x: number, z: number, heading: number): number {
  return terrainField().slopeAlong(x, z, heading);
}
export function losClear(ax: number, az: number, bx: number, bz: number,
                         eyeH = 1.7, targetH = 1.7, opts?: LosOptions): boolean {
  return terrainField().losClear(ax, az, bx, bz, eyeH, targetH, opts);
}
/** 0..1 exposure of target (tx,tz) to flat fire from (fx,fz). */
export function exposure(tx: number, tz: number, fx: number, fz: number,
                         opts?: ExposureOptions): number {
  return terrainField().exposure(tx, tz, fx, fz, opts);
}
export function moveCostAt(x: number, z: number, cls: MoveClass): number {
  return terrainField().moveCostAt(x, z, cls);
}
/** Canopy density 0..~0.9 at a point (Lane C woods gradient). */
export function canopyAt(x: number, z: number): number {
  return terrainField().canopyAt(x, z);
}
/** Ground concealment 0..1 at a point (woods/reeds, Lane C). */
export function concealAt(x: number, z: number): number {
  return terrainField().concealAt(x, z);
}

export function zoneAt(x: number, z: number, kind: string): boolean {
  return G.scenario.zones.some(zn => zn.kind === kind && dist2(x, z, zn.x, zn.z) < zn.r * zn.r);
}

export function inRiver(x: number, z: number): boolean {
  if (!G.scenario.river) return false;
  if (G.features.some(f => f.def.kind === 'bridge' && Math.abs(x-f.def.x) < f.def.w/2+2 && Math.abs(z-f.def.z) < f.def.d/2+2)) return false;
  return G.scenario.river.some(r => distToSegment(x, z, r.x1, r.z1, r.x2, r.z2) < r.width * 0.62);
}

export function inWoods(x: number, z: number): boolean {
  // Rotated woods rects honoured (Lane C): same rectDepth the bake
  // and tree placement use, not the old axis-aligned box.
  return zoneAt(x, z, 'woods') || G.features.some(f => f.def.kind === 'woods' &&
    rectDepth(f.def, x, z) > 0);
}
