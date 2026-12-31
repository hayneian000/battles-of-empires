// woods.ts - Terrain parity Lane C (TERRAIN_PARITY_SPEC s3.2): species /
// density data and the pure woods math combat, scene and units share.
// A coppice, a pine forest and an orchard must not play identically:
// species sets canopy peak (bake), concealment, visual density, trunk
// size, scale and undergrowth; depth into the wood then grades cover
// (canopy integral, Lane A exposure) and concealment (spotting range)
// separately, so the wood edge is the ambush seat - hidden, able to
// shoot out, only lightly covered - and deep wood is blind and safe.
//
// PURE: type-only import from data/types (erased at runtime), so
// node-testable (tests/woods.test.mjs), seeded and deterministic.
// terrain-field.ts duplicates the peak/conceal/
// undergrowth numbers (it is import-free for node --test, same reason
// distToSegment is duplicated there) - keep WOODS_BAKE_TABLE in sync
// with SPECIES below; a test pins the two tables equal by behaviour.
//
// No fire spread: stretch ruled out by Ian (Dec 22).

import type { WoodsSpec, WoodsSpecies } from './data/types';

export type SpeciesId = WoodsSpecies;
export type { WoodsSpec };

export interface SpeciesDef {
  /** Peak canopy density deep inside (bake grid, 0..1). */
  canopyPeak: number;
  /** Concealment multiplier on canopy: undergrowth-rich coppice hides
   *  better than its low crowns suggest; orchard rows hide little. */
  concealMul: number;
  /** Default undergrowth 0..1 (visual scrub + a little concealment). */
  undergrowth: number;
  /** Visual density: m2 per tree (spec s3.2: open 220, wood 130,
   *  dense 75; coppice stems are small so they pack tighter). */
  m2PerTree: number;
  /** Trunk radius (m) for artillery colliders / movement hash scale. */
  trunkR: number;
  /** Instance scale range (current art ~0.52..1.02 for oak/pine). */
  scaleMin: number; scaleMax: number;
  /** Canopy mesh family in scene.ts (2 instanced meshes + trunks). */
  shape: 'pine' | 'leaf';
  /** Colour jitter centre (HSL) so species read apart at zoom. */
  hue: number; sat: number; light: number;
  /** Placement habit: orchard rows, coppice stools, else scattered. */
  habit: 'scatter' | 'rows' | 'stools';
}

export const SPECIES: Record<SpeciesId, SpeciesDef> = {
  // Tall, dense, dark: strongest canopy block, poor undergrowth.
  pine:    { canopyPeak: 0.90, concealMul: 1.00, undergrowth: 0.30,
             m2PerTree: 95,  trunkR: 0.30, scaleMin: 0.62, scaleMax: 1.05,
             shape: 'pine', hue: 0.33, sat: 0.38, light: 0.26, habit: 'scatter' },
  // The default broadleaf wood of the Romanian/western battles.
  oak:     { canopyPeak: 0.85, concealMul: 1.00, undergrowth: 0.55,
             m2PerTree: 130, trunkR: 0.35, scaleMin: 0.55, scaleMax: 0.95,
             shape: 'leaf', hue: 0.29, sat: 0.36, light: 0.32, habit: 'scatter' },
  beech:   { canopyPeak: 0.80, concealMul: 0.95, undergrowth: 0.35,
             m2PerTree: 110, trunkR: 0.28, scaleMin: 0.58, scaleMax: 1.00,
             shape: 'leaf', hue: 0.27, sat: 0.40, light: 0.36, habit: 'scatter' },
  // Managed coppice: low multi-stem stools, thick scrub. Weak canopy
  // cover from above, strong concealment at eye level, slow going.
  coppice: { canopyPeak: 0.62, concealMul: 1.40, undergrowth: 0.90,
             m2PerTree: 65,  trunkR: 0.16, scaleMin: 0.50, scaleMax: 0.72,
             shape: 'leaf', hue: 0.26, sat: 0.44, light: 0.38, habit: 'stools' },
  // Pollard/orchard: spaced rows, pruned crowns. Some cover, little
  // concealment, flat fire and cavalry mostly unimpeded.
  orchard: { canopyPeak: 0.38, concealMul: 0.55, undergrowth: 0.15,
             m2PerTree: 180, trunkR: 0.24, scaleMin: 0.42, scaleMax: 0.60,
             shape: 'leaf', hue: 0.24, sat: 0.42, light: 0.40, habit: 'rows' },
  // Riverine poplar: tall thin crowns, gaps between.
  poplar:  { canopyPeak: 0.55, concealMul: 0.70, undergrowth: 0.40,
             m2PerTree: 150, trunkR: 0.20, scaleMin: 0.60, scaleMax: 0.95,
             shape: 'leaf', hue: 0.30, sat: 0.34, light: 0.38, habit: 'scatter' },
};

/** Scenario-default species when a woods feature/zone authors none.
 *  Art/gameplay defaults, not historical claims; an authored
 *  Feature.woods.species always wins. */
export const SCENARIO_SPECIES: Record<string, SpeciesId> = {
  sarmizegetusa: 'pine',     // Carpathian conifer
  posada: 'coppice',         // managed pass-side scrub the ambush sat in
  rovine: 'oak', targoviste: 'oak', vaslui: 'oak', calugareni: 'oak',
  plevna: 'oak',             // bare downs: no woods authored today
  hastings: 'oak',           // Andredsweald
  bannockburn: 'oak',        // New Park
  crecy: 'oak',
  grunwald: 'pine',
  agincourt: 'beech',        // Azincourt / Tramecourt woods
  siege: 'oak', custom: 'oak',
};

export interface ResolvedWoods {
  species: SpeciesId;
  def: SpeciesDef;
  /** Density multiplier, clamped 0.3..1.6. */
  density: number;
  /** Effective undergrowth 0..1. */
  undergrowth: number;
  /** Effective canopy peak after density (bake input). */
  canopyPeak: number;
  /** Effective deep-wood concealment 0..1 (bake input). */
  concealPeak: number;
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
export const clamp01 = (v: number) => clamp(v, 0, 1);

export function resolveWoods(spec?: WoodsSpec, scenarioId?: string): ResolvedWoods {
  const species = spec?.species
    ?? (scenarioId ? SCENARIO_SPECIES[scenarioId] : undefined) ?? 'oak';
  const def = SPECIES[species];
  const density = clamp(spec?.density ?? 1, 0.3, 1.6);
  const undergrowth = clamp01(spec?.undergrowth ?? def.undergrowth);
  const canopyPeak = clamp(def.canopyPeak * density, 0.05, 0.97);
  // Concealment: canopy x species habit + scrub, density sub-linear
  // (half the trees still hide a still unit behind trunks/scrub).
  const concealPeak = clamp01(
    canopyPeak * 0.95 * def.concealMul * Math.sqrt(density)
    + undergrowth * 0.12);
  return { species, def, density, undergrowth, canopyPeak, concealPeak };
}

// ------------------------------------------------------- rotated rects
// Rotation convention matches movement.ts collision and the Lane A
// bake (inFeature): local = rotate(world-centre, -rot) with
// lx = dx*cos + dz*sin, lz = -dx*sin + dz*cos; forward is its inverse.
// (scene.ts feature groups use THREE rotation.y, which mirrors this;
// woods groups are empty, and trees are placed with the forward
// transform below so visual trees sit inside the gameplay canopy.)

export interface WoodsRectLike {
  kind: string; x: number; z: number; w: number; d: number;
  rot?: number; woods?: WoodsSpec;
}
export interface WoodsZoneLike {
  kind: string; x: number; z: number; r: number; woods?: WoodsSpec;
}

/** Signed depth (m) inside a rotated rect: >0 inside, metres from the
 *  nearest edge; <0 outside by that margin. */
export function rectDepth(f: WoodsRectLike, x: number, z: number): number {
  let dx = x - f.x, dz = z - f.z;
  if (f.rot) {
    const c = Math.cos(f.rot), s = Math.sin(f.rot);
    const lx = dx * c + dz * s, lz = -dx * s + dz * c;
    dx = lx; dz = lz;
  }
  return Math.min(f.w / 2 - Math.abs(dx), f.d / 2 - Math.abs(dz));
}

/** Local (lx,lz) in a woods rect -> world, honouring rot. */
export function rectLocalToWorld(f: WoodsRectLike, lx: number, lz: number):
    { x: number; z: number } {
  if (!f.rot) return { x: f.x + lx, z: f.z + lz };
  const c = Math.cos(f.rot), s = Math.sin(f.rot);
  return { x: f.x + lx * c - lz * s, z: f.z + lx * s + lz * c };
}

/** Deepest woods depth at a point over rects + circle zones, and the
 *  spec of the wood that provides it. depth <= 0 = not in woods. */
export function woodsDepthAt(
  features: readonly WoodsRectLike[], zones: readonly WoodsZoneLike[],
  x: number, z: number,
): { depth: number; spec?: WoodsSpec } {
  let depth = -Infinity, spec: WoodsSpec | undefined;
  for (const f of features) {
    if (f.kind !== 'woods') continue;
    const d = rectDepth(f, x, z);
    if (d > depth) { depth = d; spec = f.woods; }
  }
  for (const zn of zones) {
    if (zn.kind !== 'woods') continue;
    const d = zn.r - Math.hypot(x - zn.x, z - zn.z);
    if (d > depth) { depth = d; spec = zn.woods; }
  }
  return { depth, spec };
}

// ------------------------------------------------- cover / concealment

/** Woods cover from the Lane A canopy-depth integral (0..1, capped at
 *  30m of canopy): spec s3.2 cover = 0.15 + 0.45*depth. Edge target
 *  (first ~6m) lands ~0.15-0.25, deep wood ~0.6. */
export function woodsCover(canopyDepth: number): number {
  return canopyDepth > 0 ? 0.15 + 0.45 * clamp01(canopyDepth) : 0;
}

/** Fraction of a volley the canopy stops, by arc. Flat fire uses the
 *  exposure cover above; arcing fire (bows, arc >= 0.6) falls through
 *  crowns, so canopy blocks it MORE than other cover, not less:
 *  block = 0.10 + 0.50*depth (spec: arrows block ~ canopy*0.5),
 *  capped 0.6. Round shot is physical (trunk colliders), not here. */
export function woodsMissileBlock(canopyDepth: number, arc: number): number {
  if (canopyDepth <= 0) return 0;
  if (arc >= 0.6) return Math.min(0.6, 0.10 + 0.50 * clamp01(canopyDepth));
  return woodsCover(canopyDepth);
}

/** Spotting range (m) for a unit with this ground concealment
 *  (spec s3.2): 140m * (1 - 0.75*conceal) still; moving fast doubles
 *  it; cavalry/artillery conceal at half effect (horses/guns show).
 *  Deep oak (conceal ~0.87) = ~49m, near the old flat 55m; wood edge
 *  (conceal ~0.4) = ~98m; orchard deep (~0.22) = ~117m. */
export function spottingRange(conceal: number, opts: {
  speed?: number; mounted?: boolean; artillery?: boolean; loose?: boolean;
} = {}): number {
  let c = clamp01(conceal);
  if (opts.mounted || opts.artillery) c *= 0.5;
  if (opts.loose) c = clamp01(c * 1.15);
  let range = 140 * (1 - 0.75 * c);
  const speed = opts.speed ?? 0;
  if (speed > 2.6) range *= 2;        // running / galloping: seen
  else if (speed > 1.2) range *= 1.6; // marching through: half-hidden
  return range;
}

/** Trees a man can see through before a regiment beyond them is lost to
 *  view, in terrain-field treeScreen units. Two armies deep in one wood meet
 *  at about 48m in oak, 47m in pine and 45m in coppice. An orchard hides
 *  next to nothing, and a wood's edge sees out and is seen. */
export const TREE_SIGHT = 42;

/** Cavalry charge speed factor through canopy (spec s3.2: charge
 *  bonus x0.4 in canopy > 0.3, graded here): open 1, edge canopy
 *  0.2 -> 0.87, deep oak 0.85 -> 0.45 (the old flat woods factor),
 *  orchard deep 0.38 -> 0.75. */
export function woodsChargeFactor(canopy: number): number {
  return canopy <= 0.05 ? 1 : clamp(1 - 0.65 * canopy, 0.4, 1);
}

/** Movement speed factor through canopy (Lane C report item 1: the
 *  gradient movement.ts was missing - it charged a flat .74 foot /
 *  .58 mounted anywhere inside a woods rect, edge included). Same
 *  coefficients as the bake moveCost denominators in terrain-field.ts
 *  (foot /(1-.35c), mounted /(1-.55c), artillery /(1-.5c) capped at
 *  x.45 speed once canopy > .4), so pathfinding cost and actual speed
 *  agree: open/edge ~1, deep oak (.85) foot .70 / mounted .53 (near
 *  the old flats), orchard deep (.38) foot .87 / mounted .79. */
export function woodsSpeedFactor(canopy: number, opts: {
  mounted?: boolean; artillery?: boolean;
} = {}): number {
  const c = clamp01(canopy);
  if (opts.artillery) return c > 0.4 ? 0.45 : 1 - 0.5 * c;
  return 1 - (opts.mounted ? 0.55 : 0.35) * c;
}

// ------------------------------------------------------- tree placement

export interface PlannedTree {
  x: number; z: number; s: number; rot: number;
  species: SpeciesId; shape: 'pine' | 'leaf'; trunkR: number;
  hue: number; sat: number; light: number;
  /** Depth inside its wood (m), for edge/deep A/B checks. */
  depth: number;
}
export interface PlannedScrub { x: number; z: number; s: number; rot: number; hue: number }

export const MAX_TREES = 1100;
export const MAX_SCRUB = 2600;

/** Deterministic mulberry32 (same generator as ballistics.ts; copied
 *  so this module stays import-free for node --test). */
export function woodsRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Plan every tree + undergrowth scrub for a battle from its woods
 *  features/zones. Visual density = gameplay density: count from
 *  species m2PerTree x density, edge rows denser (outer 6m band
 *  carries ~1.5x interior density), orchard in rows, coppice in
 *  stools of 3-5 stems. Rotated rects honoured. A woods zone whose
 *  centre sits inside a woods rect is the same wood (scenarios author
 *  both) and is not double-planted. */
export function planTrees(
  features: readonly WoodsRectLike[], zones: readonly WoodsZoneLike[],
  scenarioId?: string, seed = 2024,
): { trees: PlannedTree[]; scrub: PlannedScrub[] } {
  const r = woodsRng(seed);
  const trees: PlannedTree[] = [];
  const scrub: PlannedScrub[] = [];

  const plant = (x: number, z: number, depth: number, w: ResolvedWoods) => {
    if (trees.length >= MAX_TREES) return;
    const s = w.def.scaleMin + r() * (w.def.scaleMax - w.def.scaleMin);
    trees.push({
      x, z, s, rot: r() * Math.PI * 2, species: w.species,
      shape: w.def.shape, trunkR: w.def.trunkR, depth,
      hue: w.def.hue + (r() - 0.5) * 0.04,
      sat: w.def.sat + (r() - 0.5) * 0.1,
      light: w.def.light + (r() - 0.5) * 0.12,
    });
    // Undergrowth scrub around the trunk, scaled by species habit;
    // denser in the interior than on the trampled edge.
    const nScrub = Math.round(w.undergrowth * 3.4 * (depth > 6 ? 1 : 0.55)
      * (0.5 + r()));
    for (let i = 0; i < nScrub && scrub.length < MAX_SCRUB; i++) {
      const a = r() * Math.PI * 2, d = 0.8 + r() * 2.6;
      scrub.push({
        x: x + Math.cos(a) * d, z: z + Math.sin(a) * d,
        s: 0.5 + r() * 0.9, rot: r() * Math.PI * 2,
        hue: w.def.hue + (r() - 0.5) * 0.05,
      });
    }
  };

  // Scatter point in a rect, edge-biased into the outer 6m band.
  const scatterRect = (f: WoodsRectLike): { lx: number; lz: number; depth: number } => {
    const hw = f.w / 2, hd = f.d / 2;
    if (r() < 0.18 && hw > 8 && hd > 8) {
      const side = Math.floor(r() * 4);
      const along = (r() * 2 - 1);
      const inset = r() * 6;
      if (side === 0) return { lx: along * hw, lz: -hd + inset, depth: inset };
      if (side === 1) return { lx: along * hw, lz: hd - inset, depth: inset };
      if (side === 2) return { lx: -hw + inset, lz: along * hd, depth: inset };
      return { lx: hw - inset, lz: along * hd, depth: inset };
    }
    const lx = (r() * 2 - 1) * hw, lz = (r() * 2 - 1) * hd;
    return { lx, lz, depth: Math.min(hw - Math.abs(lx), hd - Math.abs(lz)) };
  };

  for (const f of features) {
    if (f.kind !== 'woods') continue;
    const w = resolveWoods(f.woods, scenarioId);
    const area = f.w * f.d;
    const n = Math.floor(area / w.def.m2PerTree * w.density);
    if (w.def.habit === 'rows') {
      // Orchard rows aligned to the rect (rot honoured via transform).
      const spacing = Math.sqrt(w.def.m2PerTree / w.density);
      for (let lx = -f.w / 2 + spacing / 2; lx < f.w / 2; lx += spacing)
        for (let lz = -f.d / 2 + spacing / 2; lz < f.d / 2; lz += spacing) {
          const jx = lx + (r() - 0.5) * 2.4, jz = lz + (r() - 0.5) * 2.4;
          const p = rectLocalToWorld(f, jx, jz);
          plant(p.x, p.z, Math.min(f.w / 2 - Math.abs(jx), f.d / 2 - Math.abs(jz)), w);
        }
    } else if (w.def.habit === 'stools') {
      let planted = 0;
      while (planted < n) {
        const c = scatterRect(f);
        const stems = 3 + Math.floor(r() * 3);
        for (let i = 0; i < stems && planted < n; i++, planted++) {
          const lx = clamp(c.lx + (r() - 0.5) * 2.2, -f.w / 2, f.w / 2);
          const lz = clamp(c.lz + (r() - 0.5) * 2.2, -f.d / 2, f.d / 2);
          const p = rectLocalToWorld(f, lx, lz);
          plant(p.x, p.z, Math.min(f.w / 2 - Math.abs(lx), f.d / 2 - Math.abs(lz)), w);
        }
      }
    } else {
      for (let i = 0; i < n; i++) {
        const c = scatterRect(f);
        const p = rectLocalToWorld(f, c.lx, c.lz);
        plant(p.x, p.z, c.depth, w);
      }
    }
  }

  const rects = features.filter(f => f.kind === 'woods');
  for (const zn of zones) {
    if (zn.kind !== 'woods') continue;
    // Same wood as a rect (centre inside it, rotated): already planted.
    if (rects.some(f => rectDepth(f, zn.x, zn.z) > 0)) continue;
    const w = resolveWoods(zn.woods, scenarioId);
    const n = Math.floor(Math.PI * zn.r * zn.r / w.def.m2PerTree * w.density);
    if (w.def.habit === 'rows') {
      const spacing = Math.sqrt(w.def.m2PerTree / w.density);
      for (let lx = -zn.r + spacing / 2; lx < zn.r; lx += spacing)
        for (let lz = -zn.r + spacing / 2; lz < zn.r; lz += spacing) {
          if (lx * lx + lz * lz > zn.r * zn.r) continue;
          plant(zn.x + lx + (r() - 0.5) * 2.4, zn.z + lz + (r() - 0.5) * 2.4,
            zn.r - Math.hypot(lx, lz), w);
        }
    } else {
      let planted = 0;
      while (planted < n) {
        // Edge-biased radius: extra share in outer 6m ring.
        const edge = r() < 0.18 && zn.r > 10;
        const d = edge ? zn.r - r() * 6 : Math.sqrt(r()) * zn.r;
        const a = r() * Math.PI * 2;
        const cx = zn.x + Math.cos(a) * d, cz = zn.z + Math.sin(a) * d;
        const stems = w.def.habit === 'stools' ? 3 + Math.floor(r() * 3) : 1;
        for (let i = 0; i < stems && planted < n; i++, planted++)
          plant(cx + (r() - 0.5) * 2.2, cz + (r() - 0.5) * 2.2, zn.r - d, w);
      }
    }
  }
  return { trees, scrub };
}
