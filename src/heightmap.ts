// heightmap.ts - terrain/geography owned, see docs/OWNERSHIP.md.
// Pure height-profile data + math, extracted from terrain.ts so the
// geography audit can be unit-tested in node: terrain.ts imports core.G
// (window/audio), this module imports nothing. groundH in terrain.ts
// layers terrain-kind shaping (pass/fortress/marsh/river) on top of
// profileHeight; behavior is unchanged.

// Per-battle height profiles (geography audit Dec 21 2026): generic
// procedural hills handed real slope advantages to whoever spawned under
// them and inverted Plevna/Agincourt/Hastings. Profile = gentle slope +
// named gaussians in final (post-flip) coordinates; micro-noise only.
export interface HeightProfile {
  slopeZ: number;
  hills: [number, number, number, number][];
}

export const HEIGHT_PROFILES: Record<string, HeightProfile> = {
  sarmizegetusa: { slopeZ: -0.01, hills: [[-140,-60,6,90],[140,-60,6,90]] },
  posada: { slopeZ: 0.01, hills: [] },
  rovine: { slopeZ: 0, hills: [[-150,0,2,80],[150,0,2,80]] },
  targoviste: { slopeZ: 0.004, hills: [[-160,-120,3,90]] },
  vaslui: { slopeZ: -0.028, hills: [[-120,-40,4,80],[120,-40,4,80]] },
  calugareni: { slopeZ: -0.014, hills: [[-140,-60,3,90],[140,-60,3,90]] },
  plevna: { slopeZ: 0.014, hills: [[0,86,5,58],[-90,70,2.5,60],[90,70,2.5,60]] },
  siege: { slopeZ: -0.008, hills: [[-160,40,3,90],[160,40,3,90]] },
  hastings: { slopeZ: -0.042, hills: [[40,-72,2.6,95],[-90,-72,0.8,80],[0,120,2,90]] },
  bannockburn: { slopeZ: -0.024, hills: [[-80,-80,2.5,90],[120,90,-1.5,90]] },
  crecy: { slopeZ: -0.03, hills: [[0,-58,2.4,95],[-150,60,2,80]] },
  grunwald: { slopeZ: 0.004, hills: [[-160,-40,1.2,90],[160,40,1.2,90]] },
  agincourt: { slopeZ: 0.018, hills: [[0,72,1.8,85],[0,-82,1.1,85],[0,0,-1.1,62]] },
  test: { slopeZ: 0.006, hills: [[-120,-40,2.5,90],[120,50,2,90]] },
  custom: { slopeZ: 0.006, hills: [[-120,-40,2.5,90],[120,50,2,90]] },
};

// Exactly the profile branch of groundH: slope + micro-noise + gaussians.
export function profileHeight(x: number, z: number, profile: HeightProfile): number {
  let h = profile.slopeZ * z + 0.35 * Math.sin(x * 0.045 - z * 0.03);
  for (const [hx, hz, hh, hr] of profile.hills) {
    const dx = x - hx, dz = z - hz;
    h += hh * Math.exp(-(dx*dx + dz*dz) / (2 * hr * hr));
  }
  return h;
}
