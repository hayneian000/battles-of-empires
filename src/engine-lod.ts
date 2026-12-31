// engine-lod.ts - pure quality/LOD profile (engine-core lane).
// No imports, unit-tested directly. This centralizes the NEW distance
// LOD decisions; pre-existing quality gates (shadows in battle.ts,
// terrain segments, trail caps in combat.ts) keep their values and are
// mirrored in docs/ENGINE_AUDIT.md, not duplicated here.
//
// LOD is render-only: contact-role pose split, shield litter and
// particle draw density never feed the sim (per-man facing/pose are
// render-written and no sim system reads them back for foot units),
// so quality/distance changes cannot change battle outcomes.

export interface QualityProfile {
  /** Camera-distance (m) inside which engaged foot units get the
   *  contact-rank role split (up to 5 extra instanced meshes/unit). */
  roleSplitDist: number;
  /** Camera-distance inside which dropped-shield litter is drawn. */
  litterDist: number;
  /** Max particle points drawn per frame (evenly strided sample). */
  particleDrawCap: number;
  /** Camera-distance inside which each man is drawn on his own joints
   *  (art/crowd.ts); beyond it units use the shared poses. */
  soldierMotionDist: number;
  /** Renderer pixel-ratio cap. */
  pixelRatioCap: number;
}

export const QUALITY_PROFILES: Record<'high' | 'low', QualityProfile> = {
  high: { roleSplitDist: 215, litterDist: 270, particleDrawCap: 9000, soldierMotionDist: 200, pixelRatioCap: 2 },
  low: { roleSplitDist: 135, litterDist: 155, particleDrawCap: 4200, soldierMotionDist: 95, pixelRatioCap: 1 },
};

export function qualityProfile(quality: 'high' | 'low'): QualityProfile {
  return QUALITY_PROFILES[quality];
}

/** Hysteresis gate: turn on inside `dist`, off only past dist+band,
 *  so a unit sitting on the threshold does not pop every frame. */
export function lodGate(wasOn: boolean, camDist: number, dist: number, band = 14): boolean {
  return wasOn ? camDist < dist + band : camDist < dist;
}

/** Stride for drawing at most `cap` of `n` particles, evenly sampled
 *  (drawing the first `cap` would drop the newest smoke/tracers). */
export function particleStride(n: number, cap: number): number {
  return n <= cap ? 1 : Math.ceil(n / cap);
}

/** Frustum-culling sphere radius for a unit's instanced meshes.
 *  Generous on purpose: routing stragglers, flung men and the corpse
 *  trail lag the unit centre, and a too-tight sphere makes men vanish
 *  at screen edges (worse than the draw call it saves). Dead/litter
 *  meshes get the larger radius. */
export function unitCullRadius(unitWidthM: number, deadTrail: boolean): number {
  return unitWidthM / 2 + (deadTrail ? 72 : 34);
}
