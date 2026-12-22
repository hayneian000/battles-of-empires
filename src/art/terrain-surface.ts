// terrain-surface.ts - Terrain parity Lane B (TERRAIN_PARITY_SPEC
// s2.3/s3.4/s4/s5): the visual surface contract over Lane A's bake.
// PURE (no three / DOM / core.G imports) so splat weights, slope
// shading, field parcels and mesh density are node-testable; scene.ts
// turns these into vertex attributes + one splat material shared by
// the terrain mesh and its apron (same material, same world-space
// sampling, so there is no seam to hide).
//
// Layers (one material, five albedo samples):
//   grass  - base pasture (dry/pasture parcel tints ride vertex color)
//   dirt   - churned earth: works aprons, banks, tracks, camp ground
//   scree  - rough zones + steep ground (rock reads via grey tint)
//   plough - furrowed field parcels, furrows rotated per parcel
//   wet    - marsh / mud / riverbank saturated ground (+ gloss)
//   road   - dirt layer with pale crown + twin ruts (shader, by
//            signed distance to the authored centreline)
// Weights composite low-to-high priority (parcel < rough < churn <
// wet < steep scree < road causeway) and always sum to 1.

// Surface codes mirror terrain-field.ts Surface (duplicated so this
// file stays import-free for node --test; tests pin the two in sync).
export const SURF = {
  Grass: 0, DryGrass: 1, Plough: 2, Mud: 3, Marsh: 4, Sand: 5,
  Scree: 6, Rock: 7, Snow: 8, Road: 9, Track: 10, Ford: 11,
  BridgeDeck: 12, ShallowWater: 13, DeepWater: 14,
} as const;

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
export const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Render mesh density (spec s2.3/s5): ~2.65m spacing desktop,
 *  ~3.5m mobile (low quality). Tris stay inside the s5 budget
 *  (<=60k desktop / <=35k mobile) while resolving the bake's
 *  18m/6m micro-relief octaves instead of the old 3.5m-everywhere
 *  mesh that aliased them away. */
export function terrainMeshSegments(quality: 'high' | 'low'):
    { sx: number; sz: number; spacing: number; tris: number } {
  const sx = quality === 'high' ? 196 : 148;
  const sz = quality === 'high' ? 150 : 114;
  return { sx, sz, spacing: 520 / sx, tris: sx * sz * 2 };
}

// ------------------------------------------------------------ parcels
// Field parcels (spec s3.4): deterministic axis-aligned rectangles,
// rows offset per row so boundaries do not form one graph-paper grid.
// Visual only in this lane - Lane A has no parcel input, so a parcel
// never claims gameplay (no cover/speed) the sim does not charge for;
// hedge scrub on the edges is kept low for the same reason. Scene
// decides where parcels may appear at all (terrain kind, slope,
// canopy, wet ground); this module only answers "which parcel, how
// far from its edge, which way do its furrows run".
export type ParcelKind = 'none' | 'plough' | 'dry' | 'pasture';
export interface Parcel {
  kind: ParcelKind;
  /** Metres from the nearest parcel boundary (inside). */
  edgeDist: number;
  /** Furrow direction, radians (plough only). */
  angle: number;
  /** Stable per-parcel hash 0..1 (tint jitter / hedge gaps). */
  hash: number;
  /** Parcel rectangle, for hedge-edge walks in scene.ts. */
  x0: number; x1: number; z0: number; z1: number;
}

function hash2i(ix: number, iz: number, seed: number): number {
  let h = (seed ^ Math.imul(ix, 0x27d4eb2d) ^ Math.imul(iz, 0x165667b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

export const PARCEL_W = 68, PARCEL_D = 52;

export function parcelAt(x: number, z: number, seed: number): Parcel {
  const row = Math.floor(z / PARCEL_D);
  const z0 = row * PARCEL_D, z1 = z0 + PARCEL_D;
  const offset = hash2i(row, 7919, seed) * PARCEL_W;
  const col = Math.floor((x + offset) / PARCEL_W);
  const x0 = col * PARCEL_W - offset, x1 = x0 + PARCEL_W;
  const hash = hash2i(col, row, seed ^ 0x51ab);
  const kind: ParcelKind = hash < 0.38 ? 'plough'
    : hash < 0.65 ? 'dry' : 'pasture';
  // Furrows run along the long axis, or across it on some parcels.
  const angle = hash2i(col, row, seed ^ 0x9e37) < 0.7 ? 0 : Math.PI / 2;
  return {
    kind, hash, angle, x0, x1, z0, z1,
    edgeDist: Math.min(x - x0, x1 - x, z - z0, z1 - z),
  };
}

/** Parcel tint (multiplier on grass albedo) + boundary darkening.
 *  `strength` 0..1 is scene eligibility (slope/canopy/wet fade). */
export function parcelTint(p: Parcel, strength: number): [number, number, number] {
  if (strength <= 0 || p.kind === 'none') return [1, 1, 1];
  const inner = smoothstep(0, 5, p.edgeDist) * strength;
  const base: [number, number, number] = p.kind === 'dry'
    ? [1.16, 1.08, 0.80]
    : p.kind === 'pasture' ? [0.92, 1.02, 0.86]
    : [1, 1, 1]; // plough colour comes from its own layer
  const j = 0.94 + p.hash * 0.12; // per-parcel value jitter
  const line = 1 - 0.16 * Math.exp(-((p.edgeDist / 1.15) ** 2)) * strength;
  return [
    (1 + (base[0] * j - 1) * inner) * line,
    (1 + (base[1] * j - 1) * inner) * line,
    (1 + (base[2] * j - 1) * inner) * line,
  ];
}

// ------------------------------------------------------------- splat
export interface SplatInput {
  /** Lane A surface code at the point (SURF). */
  surface: number;
  /** Gradient magnitude rise/run from the bake. */
  slope: number;
  /** Signed distance to nearest road centreline (m); Infinity none. */
  roadDist: number;
  /** Authored corridor half-width (Lane D width/2); default 3.5. */
  roadHalfWidth?: number;
  /** Class strength 0..1 (track faint, causeway full); default .94. */
  roadStrength?: number;
  /** Nearest river reach is a ford: gravel bank, not mud (Lane D). */
  fordBank?: boolean;
  /** Metres inside the nearest marsh zone (+ inside); -Infinity none. */
  marshEdge: number;
  /** Metres inside the nearest mud zone (+ inside). */
  mudEdge: number;
  /** Metres inside the nearest rough zone (+ inside). */
  roughEdge: number;
  /** Metres outside the river water edge (+ on the bank, - in water);
   *  Infinity when no river. */
  riverEdge: number;
  /** Churned-earth strength 0..1 (works/camp aprons, scene-smoothed). */
  churn: number;
  /** Parcel kind + eligibility strength 0..1 (scene-gated). */
  parcelKind: ParcelKind;
  parcelStrength: number;
  parcelEdgeDist: number;
  /** 0..1 fade for apron distance (1 = battlefield, 0 = horizon
   *  grass). Road fades slower via roadFade so roads run to the
   *  horizon (spec s4); steep scree never fades (hills continue). */
  fade: number;
  roadFade: number;
}

export interface SplatWeights {
  grass: number; dirt: number; scree: number;
  plough: number; wet: number; road: number;
  /** Wet sheen 0..1 for roughness (marsh/mud/bank gloss). */
  gloss: number;
}

export function splatWeights(inp: SplatInput): SplatWeights {
  const w = { grass: 1, dirt: 0, scree: 0, plough: 0, wet: 0, road: 0 };
  // Alpha-composite a layer over everything beneath it.
  const over = (key: keyof typeof w, a: number) => {
    a = clamp01(a);
    for (const k of Object.keys(w) as (keyof typeof w)[]) w[k] *= 1 - a;
    w[key] += a;
  };
  const fade = clamp01(inp.fade);

  // Field parcel plough (furrows fade in from the boundary so the
  // hedge line, not a texture cliff, marks the parcel edge).
  if (inp.parcelKind === 'plough')
    over('plough', 0.85 * inp.parcelStrength
      * smoothstep(0, 4.5, inp.parcelEdgeDist) * fade);
  if (inp.surface === SURF.Plough) over('plough', 0.9 * fade);
  if (inp.surface === SURF.Sand) over('dirt', 0.75 * fade);

  // Rough ground / authored scree.
  over('scree', 0.48 * smoothstep(-14, 6, inp.roughEdge) * fade);
  if (inp.surface === SURF.Scree) over('scree', 0.35 * fade);

  // Churned earth around works and camps.
  over('dirt', clamp01(inp.churn) * fade);

  // Marsh / mud: soft 12m edge, never the hard circle of the zone.
  // Mud keeps some dirt/plough showing through (saturated furrows).
  const marshA = 0.9 * smoothstep(-6, 6, inp.marshEdge);
  const mudA = 0.78 * smoothstep(-6, 6, inp.mudEdge);
  over('wet', Math.max(marshA, mudA) * fade);
  if (inp.surface === SURF.Marsh) over('wet', 0.75 * fade);
  if (inp.surface === SURF.Mud) over('wet', 0.65 * fade);

  // Riverbank wet margin + muddy bed under the water strip; a ford
  // is pale churned gravel showing through shallow water (Lane D
  // ford tint), so its bank stays far less wet than a deep reach.
  if (inp.riverEdge < 7) {
    const bank = (inp.riverEdge < 0 ? 0.92
      : 0.62 * smoothstep(7, 0.5, inp.riverEdge))
      * (inp.fordBank ? 0.42 : 1);
    over('wet', bank * fade);
  }
  if (inp.surface === SURF.ShallowWater || inp.surface === SURF.DeepWater)
    over('wet', 0.9 * fade);
  if (inp.surface === SURF.Ford) over('dirt', 0.72 * fade);

  // Steep ground sheds its soil: scree, then bare rock (grey tint
  // in slopeShade). Never fades - apron hills keep their faces.
  const steep = smoothstep(0.20, 0.44, inp.slope) * 0.88;
  over('scree', inp.surface === SURF.Rock ? Math.max(steep, 0.92) : steep);

  // Road on top of everything (causeway over marsh, spec s3.4):
  // full crown inside the authored corridor (Lane D width), strength
  // by class (track faint). QA-B defect 5: feather widened (was
  // +1.2/-0.9m, a hard ruled edge) so grass creeps into the margins
  // and the road stops reading as a painted stripe.
  const halfW = inp.roadHalfWidth ?? 3.5;
  const strength = inp.roadStrength ?? 0.94;
  const roadA = strength
    * smoothstep(halfW + 2.4, Math.max(0.6, halfW - 1.7), Math.abs(inp.roadDist))
    * clamp01(inp.roadFade);
  over('road', inp.surface === SURF.Road || inp.surface === SURF.Track
    ? Math.max(roadA, 0.9 * strength * clamp01(inp.roadFade)) : roadA);
  if (inp.surface === SURF.BridgeDeck) over('dirt', 0.4 * fade);

  const gloss = clamp01(Math.max(
    // (ford gravel sheens less than a muddy bed)
    w.wet * 0.95,
    smoothstep(-2, 8, inp.mudEdge) * 0.8,
    smoothstep(-2, 8, inp.marshEdge) * 0.7,
    inp.riverEdge < 3 ? 0.75 : 0,
  ) * fade) * (inp.surface === SURF.Ford ? 0.55 : 1);
  return { ...w, gloss };
}

// ------------------------------------------------------- slope shade
export interface ShadeInput {
  slope: number;
  /** Heading of steepest descent, rad, 0 = north (bake convention). */
  aspect: number;
  height: number;
  /** Scenario sun azimuth, rad (same convention as aspect). */
  sunAngle: number;
  /** Bake wetness 0..1. */
  wetness: number;
  /** Bake canopy 0..1 (wood floor darkening). */
  canopy: number;
  /** Hollow concavity 0..1 (scene: blurred height minus height). */
  hollow: number;
  /** Winter battle: snow tint instead of dry-crest tint. */
  winter: boolean;
}

/** Baked slope/aspect shading for ALL battles (generalizes the old
 *  Hastings-only tint, spec s1.2/s2.3): pale dry crest, darker
 *  saturated slope face, sun-facing slopes lighter than away-facing,
 *  subtle 2m contour banding on faces, wet darkening in hollows,
 *  dark wood floor under canopy. Returns an RGB multiplier around 1
 *  for flat open grass; real lighting/normals still apply on top. */
export function slopeShade(inp: ShadeInput): [number, number, number] {
  let r = 1, g = 1, b = 1;
  const lerp3 = (t: [number, number, number], a: number) => {
    a = clamp01(a);
    r += (t[0] - r) * a; g += (t[1] - g) * a; b += (t[2] - b) * a;
  };
  // Dry crest / high open ground goes pale and straw-coloured.
  if (!inp.winter) lerp3([1.34, 1.25, 0.86], clamp01((inp.height - 4.5) / 6) * 0.55);
  // Slope face: darker, greener - the hill reads at tactical zoom
  // even when the sun is flat to the camera.
  lerp3([0.62, 0.80, 0.52], smoothstep(0.05, 0.30, inp.slope) * 0.55);
  // Aspect: faces toward the sun catch light, away faces cool off.
  const facing = Math.cos(inp.aspect - inp.sunAngle); // 1 = descent toward sun
  const aspectA = smoothstep(0.04, 0.28, inp.slope);
  const am = 1 + facing * 0.13 * aspectA;
  r *= am; g *= am; b *= 1 + facing * 0.07 * aspectA;
  // Bare rock grey on the steepest ground (scree layer beneath).
  lerp3([1.02, 0.98, 0.90], smoothstep(0.42, 0.75, inp.slope) * 0.45);
  // Contour banding on faces only: a surveyor's whisper, not stripes.
  if (inp.slope > 0.10) {
    const band = Math.abs((((inp.height / 2) % 1) + 1) % 1 - 0.5);
    if (band > 0.40) { const m = 0.94; r *= m; g *= m; b *= m; }
  }
  // Wet hollows and saturated ground darken toward olive-brown.
  const wet = clamp01(Math.max(inp.hollow * 0.85, (inp.wetness - 0.2) * 0.9));
  lerp3([0.66, 0.72, 0.50], wet * 0.68);
  // Wood floor under canopy.
  lerp3([0.58, 0.68, 0.48], clamp01(inp.canopy) * 0.68);
  // Snow settles on gentler high ground, steep faces stay dark.
  if (inp.winter)
    lerp3([1.55, 1.58, 1.58],
      clamp01((inp.height - 0.5) / 3) * (1 - smoothstep(0.25, 0.6, inp.slope)) * 0.6);
  return [r, g, b];
}

/** Apron fade by distance past the battlefield border: surface
 *  detail dissolves to horizon grass, roads run much further, and
 *  steep scree (in splatWeights) never fades at all. */
export function apronFades(distOut: number): { fade: number; roadFade: number } {
  return {
    fade: 1 - smoothstep(50, 230, distOut),
    roadFade: 1 - smoothstep(320, 760, distOut),
  };
}

/** Lane D road class -> visual strength/paleness/default width.
 *  Mirrors the old vertex-tint rule (track .55, paved pale/full,
 *  road/causeway strong) so merging Lane B did not flatten Lane D. */
export function roadClassVisual(cls: string | undefined):
    { strength: number; pale: boolean; defaultWidth: number } {
  // QA-B defect 5: strengths toned down with the shader albedo so
  // the corridor blends with churned earth instead of striping.
  switch (cls) {
    case 'track': return { strength: 0.50, pale: false, defaultWidth: 6 };
    case 'paved': return { strength: 0.90, pale: true, defaultWidth: 9 };
    case 'causeway': return { strength: 0.90, pale: false, defaultWidth: 8 };
    default: return { strength: 0.84, pale: false, defaultWidth: 8 };
  }
}

/** Signed distance to a polygon edge: + inside, - outside (metres).
 *  Lane D marsh/mud zones are authored polygons; the splat edge must
 *  follow the polygon the bake charges for, not the legacy circle. */
export function polygonEdgeDist(
    points: readonly (readonly [number, number])[], x: number, z: number): number {
  let best = Infinity, inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, zi] = points[i], [xj, zj] = points[j];
    const dx = xj - xi, dz = zj - zi;
    const t = Math.min(1, Math.max(0,
      ((x - xi) * dx + (z - zi) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - (xi + dx * t), z - (zi + dz * t)));
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi)
      inside = !inside;
  }
  return inside ? best : -best;
}
