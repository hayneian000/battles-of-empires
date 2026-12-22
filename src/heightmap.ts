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
//
// A plain slope+gaussians profile cannot read as a ridge: Hastings was a
// uniform ~5% ramp (crest 6.3m, foot 1.3m, Telham farms -4.0m, the lowest
// ground on the field) and Ian's verdict was "hill does not look
// hill-like". The optional ridge term is a logistic escarpment: plateau
// north of the break, steepest at breakZ, concave foot south of it, with
// west/east ends blended across [westX, eastX] so one wing can be lower
// and gentler than the other, crest height tapering past the flanks, and
// an opposing rise (Telham) south of the valley bottom.
export interface RidgeProfile {
  westX: number; eastX: number;          // wing blend span (shieldwall frontage)
  heightWest: number; heightEast: number; // crest plateau height above valley
  breakZWest: number; breakZEast: number; // z of steepest gradient (mid-slope)
  softWest: number; softEast: number;     // logistic scale; larger = gentler
  flankStart: number; flankEnd: number;   // |x| where crest starts/ends falling
  flankDrop: number;                      // fraction of crest height lost at flanks
  riseWest: number; riseEast: number;     // opposing hill height south of valley
  riseZ: number; riseSoft: number;        // its mid-slope z and logistic scale
}

export interface HeightProfile {
  slopeZ: number;
  hills: [number, number, number, number][];
  ridge?: RidgeProfile;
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
  // Senlac ridge (audit Hastings fixes): crest plateau at the shieldwall
  // (z=-72) ~11m, slope break just south of the wall, steep front slope
  // (max gradient ~15% centre, ~20% east, ~12% west: the Breton-facing
  // west wing is the lowest/gentlest, per audit), valley bottom ~0m at
  // the marsh/stream foot (z~16-38), Telham rise opposite to the
  // south-east (farms ~6.8m). Hills: Caldbec/Weald behind the crest,
  // Telham SE shoulder, shallow dip at the wet foot. Relief is the
  // audit's compressed scale (~11m crest-to-valley vs ~30m real).
  hastings: {
    slopeZ: 0.002,
    hills: [[0,-150,1.6,95],[150,125,2.8,75],[-20,26,-0.8,68]],
    ridge: {
      westX: -110, eastX: 110,
      heightWest: 10, heightEast: 11.4,
      breakZWest: -22, breakZEast: -32,
      softWest: 21, softEast: 14,
      flankStart: 125, flankEnd: 195, flankDrop: 0.55,
      riseWest: 4.6, riseEast: 7.4, riseZ: 104, riseSoft: 27,
    },
  },
  bannockburn: { slopeZ: -0.024, hills: [[-80,-80,2.5,90],[120,90,-1.5,90]] },
  crecy: { slopeZ: -0.03, hills: [[0,-58,2.4,95],[-150,60,2,80]] },
  grunwald: { slopeZ: 0.004, hills: [[-160,-40,1.2,90],[160,40,1.2,90]] },
  agincourt: { slopeZ: 0.018, hills: [[0,72,1.8,85],[0,-82,1.1,85],[0,0,-1.1,62]] },
  test: { slopeZ: 0.006, hills: [[-120,-40,2.5,90],[120,50,2,90]] },
  custom: { slopeZ: 0.006, hills: [[-120,-40,2.5,90],[120,50,2,90]] },
};

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// Exactly the profile branch of groundH: slope + micro-noise + gaussians
// (+ optional ridge escarpment / opposing rise).
export function profileHeight(x: number, z: number, profile: HeightProfile): number {
  let h = profile.slopeZ * z + 0.35 * Math.sin(x * 0.045 - z * 0.03);
  for (const [hx, hz, hh, hr] of profile.hills) {
    const dx = x - hx, dz = z - hz;
    h += hh * Math.exp(-(dx*dx + dz*dz) / (2 * hr * hr));
  }
  const r = profile.ridge;
  if (r) {
    const t = clamp01((x - r.westX) / (r.eastX - r.westX)); // 0 west wing, 1 east
    const ft = clamp01((Math.abs(x) - r.flankStart) / (r.flankEnd - r.flankStart));
    const flank = 1 - r.flankDrop * ft * ft * (3 - 2 * ft); // crest falls past wings
    const crestH = lerp(r.heightWest, r.heightEast, t) * flank;
    const breakZ = lerp(r.breakZWest, r.breakZEast, t);
    const soft = lerp(r.softWest, r.softEast, t);
    h += crestH / (1 + Math.exp((z - breakZ) / soft));
    h += lerp(r.riseWest, r.riseEast, t) / (1 + Math.exp(-(z - r.riseZ) / r.riseSoft));
  }
  return h;
}
