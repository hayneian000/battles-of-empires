// terrain.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import { terrainHeight } from './ballistics';
import { G, clamp, dist2, lerp } from './core';
import { HEIGHT_PROFILES, profileHeight } from './heightmap';

// Pure profile data + math live in heightmap.ts (node-testable, no core.G);
// re-exported here so existing imports from './terrain' keep working.
export { HEIGHT_PROFILES, profileHeight };

// ============================================================ terrain
export function smoothstep(a: number, b: number, x: number) { const t = clamp((x-a)/(b-a), 0, 1); return t*t*(3-2*t); }

export function groundH(x: number, z: number): number {
  const k = G.scenario.terrainKind;
  const prof = HEIGHT_PROFILES[G.scenario.id];
  let h: number;
  if (prof) h = profileHeight(x, z, prof);
  else h = terrainHeight(x, z, G.scenario.terrain);
  if (k === 'pass') {
    const side = Math.max(0, Math.abs(x) - 38);
    h = h * 0.25 + Math.pow(side / 52, 2) * 42 + Math.sin(z * 0.05 + Math.abs(x) * 0.04) * Math.min(6, side * 0.08);
  } else if (k === 'fortress') {
    const t = smoothstep(-52, -96, z); // 0 south, 1 on citadel terrace (z decreasing)
    h = h * (1 - t * 0.55) + t * 13;
    h += smoothstep(120, 210, Math.abs(x)) * 9;
  } else if (k === 'marsh' || k === 'valley' || k === 'river') {
    h *= 0.62;
    for (const zn of G.scenario.zones) if (zn.kind === 'marsh') {
      const d = Math.hypot(x - zn.x, z - zn.z);
      if (d < zn.r) h = lerp(h, -0.7, (1 - d / zn.r) * 0.75);
    }
  } else if (k === 'redoubt' && !prof) {
    const d = Math.hypot(x - 0, z - 86);
    h += 4.2 * Math.exp(-(d*d) / (2 * 46 * 46));
  } else if (k === 'camp') {
    h *= 0.55;
  }
  if (G.scenario.river) for (const r of G.scenario.river) {
    const d = distToSegment(x, z, r.x1, r.z1, r.x2, r.z2);
    if (d < r.width) h = lerp(h, -1.5, (1 - d / r.width) * 0.85);
  }
  return h;
}

export function distToSegment(px:number,pz:number,x1:number,z1:number,x2:number,z2:number): number {
  const dx = x2-x1, dz = z2-z1, L2 = dx*dx+dz*dz || 1;
  const t = clamp(((px-x1)*dx + (pz-z1)*dz) / L2, 0, 1);
  return Math.hypot(px - (x1+dx*t), pz - (z1+dz*t));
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
