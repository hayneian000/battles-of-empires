// terrain.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import { terrainHeight } from './ballistics';
import { G, clamp, dist2 } from './core';
import { HEIGHT_PROFILES, distToSegment, profileHeight, shapedHeight } from './heightmap';

// Pure profile data + math live in heightmap.ts (node-testable, no core.G);
// re-exported here so existing imports from './terrain' keep working.
export { HEIGHT_PROFILES, distToSegment, profileHeight };

// ============================================================ terrain
export function smoothstep(a: number, b: number, x: number) { const t = clamp((x-a)/(b-a), 0, 1); return t*t*(3-2*t); }

export function groundH(x: number, z: number): number {
  const k = G.scenario.terrainKind;
  const prof = HEIGHT_PROFILES[G.scenario.id];
  let h: number;
  if (prof) h = profileHeight(x, z, prof);
  else h = terrainHeight(x, z, G.scenario.terrain);
  // Terrain-kind shaping (pass gorge, fortress terraces, marsh damp,
  // camp plain, river carve) is pure in heightmap.shapedHeight.
  h = shapedHeight(x, z, h, k, G.scenario.zones, G.scenario.river);
  if (k === 'redoubt' && !prof) {
    const d = Math.hypot(x - 0, z - 86);
    h += 4.2 * Math.exp(-(d*d) / (2 * 46 * 46));
  }
  return h;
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
  return zoneAt(x, z, 'woods') || G.features.some(f => f.def.kind === 'woods' &&
    Math.abs(x-f.def.x) < f.def.w/2 && Math.abs(z-f.def.z) < f.def.d/2);
}
