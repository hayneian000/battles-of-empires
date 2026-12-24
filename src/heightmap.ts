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
  /** Analytic micro-noise amplitude; absent = 0.35 (historical
   *  profiles), 0 = flat (arena/map-format ground). */
  micro?: number;
}

export const HEIGHT_PROFILES: Record<string, HeightProfile> = {
  sarmizegetusa: { slopeZ: -0.01, hills: [[-140,-60,6,90],[140,-60,6,90]] },
  posada: { slopeZ: 0.01, hills: [] },
  rovine: { slopeZ: 0, hills: [[-150,0,2,80],[150,0,2,80]] },
  // Camp south of the capital on a flat foothill plain; ground rises
  // gently north toward Targoviste/the hills Vlad raids from (batch 2).
  targoviste: { slopeZ: -0.006, hills: [[-160,-120,3,90]] },
  // Semi-oval valley rim: wooded slopes + Stephen's rim 6-10m over the
  // marsh floor (spec acceptance); valley damp in shapedHeight trims it.
  vaslui: { slopeZ: -0.045, hills: [[-140,-40,7,85],[140,-40,7,85],[0,-140,5,85]] },
  // Billiard-flat floodplain: marsh and frontage, not elevation (batch 2).
  calugareni: { slopeZ: -0.004, hills: [[-140,-60,1.2,90],[140,-60,1.2,90]] },
  // Bare downs rising to BOTH Grivita redoubts (No.1 (-40,88), No.2
  // (62,40)); assault start ~0m, abatis 4-6m, redoubt ground 7-9m.
  plevna: { slopeZ: 0.012, hills: [[-40,88,4.8,58],[62,40,5.6,55],[-120,90,2,60]] },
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
      heightWest: 10.6, heightEast: 11.8,
      breakZWest: -22, breakZEast: -32,
      softWest: 21, softEast: 14,
      flankStart: 125, flankEnd: 195, flankDrop: 0.55,
      riseWest: 6.5, riseEast: 9.5, riseZ: 98, riseSoft: 27,
    },
  },
  // Scots west on the Dryfield/New Park terrace facing east, English
  // low on the wet Carse (specs-western.md s3: schiltrons h~3-4.5,
  // knights h~0.8-2.3, gentle descent, no hill assault either way).
  // Rotated Day-2 axis: terrace is a western gaussian, not a z-slope.
  bannockburn: { slopeZ: 0, hills: [[-85,0,3.4,85],[60,0,-0.3,90],[0,0,0.6,180]] },
  // Gentle slope (~1:12 west/right easing east/left), Vallee des Clercs
  // dip in front, windmill knoll behind the Prince the highest ground
  // (specs-western.md s4: windmill h~8, line h~6-7, valley h~1.5-2).
  crecy: { slopeZ: -0.016, hills: [[0,-58,2.0,95],[-95,-55,1.4,65],[0,28,-1,50],[-30,-100,1.7,50],[0,-20,1.5,140],[-60,-60,1.0,70],[60,-60,0.5,70]] },
  // Rolling near-flat (specs-western.md s5: Order h~3-4, allies
  // h~1.5-2.5, Jagiełło knoll h~4 viewpoint; no dominant hill).
  grunwald: { slopeZ: -0.008, hills: [[0,-40,1.9,110],[0,0,1.0,180],[-20,116,2.6,42]] },
  // Gentle rises both ends, shallow dip between (specs-western.md
  // s1.2 transect, centreline raw profile: Maisoncelle h~3.3-3.4,
  // English line h~3.0, stakes h~2.5, dip h~1.2, French vanguard
  // h~2.8, rear h~3.1-3.2; English centre is not the lowest ground,
  // French final approach slightly uphill into the press). Centreline
  // stays under h~3.5; the field max ~3.7 is a micro-noise crest on
  // the baggage slope behind the English line, not a hill position.
  // South/north centre gaussians sit on the two rises (z=60/-80) and
  // the paired negatives carve the midfield dip; side gaussians keep
  // the archer wings level with the centre.
  agincourt: { slopeZ: 0.0035, hills: [[-130,95,1.32,85],[130,95,1.32,85],[-130,-95,1.6,85],[130,-95,1.6,85],[-55,0,-2.12,58],[55,0,-2.12,58],[0,0,1.82,300],[0,60,1.72,44],[0,-80,1.5,52]] },
  test: { slopeZ: 0.006, hills: [[-120,-40,2.5,90],[120,50,2,90]] },
  custom: { slopeZ: 0.006, hills: [[-120,-40,2.5,90],[120,50,2,90]] },
  // Private 1v1 charge lab: deliberately near-flat so charge geometry,
  // not slope, is the variable under test.
  'charge-lab': { slopeZ: 0, hills: [] },
};

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t);
};

export function distToSegment(px: number, pz: number, x1: number, z1: number, x2: number, z2: number): number {
  const dx = x2 - x1, dz = z2 - z1, L2 = dx * dx + dz * dz || 1;
  const t = clamp01(((px - x1) * dx + (pz - z1) * dz) / L2);
  return Math.hypot(px - (x1 + dx * t), pz - (z1 + dz * t));
}

// Exactly the profile branch of groundH: slope + micro-noise + gaussians
// (+ optional ridge escarpment / opposing rise).
export function profileHeight(x: number, z: number, profile: HeightProfile): number {
  let h = profile.slopeZ * z + (profile.micro ?? 0.35) * Math.sin(x * 0.045 - z * 0.03);
  // Index loop, no iterator/destructure: this runs per bake cell
  // (52k/battle, perf lane). Arithmetic unchanged.
  const hills = profile.hills;
  for (let i = 0; i < hills.length; i++) {
    const hill = hills[i];
    const dx = x - hill[0], dz = z - hill[1];
    h += hill[2] * Math.exp(-(dx*dx + dz*dz) / (2 * hill[3] * hill[3]));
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

// Terrain-kind shaping layered on profileHeight: exactly the shaping
// branch of groundH (terrain.ts), kept pure here so height/slope claims
// are unit-testable in node. Geography batch 2 (audit fixes):
// - pass (Posada): 32m flat floor, ambush benches ~19m over the road,
//   height capped ~38m (was 76m floor, archers 7m up, 518m map edge).
// - fortress (Sarmizegetusa): two stepped terraces, summit does not dip
//   northward behind the south wall.
// - camp (Targoviste): flat plain, gentle foothill rise only far north.
// - marsh/valley/river: damp relief, marsh zones pulled to -0.7m.
export interface ShapeZone { x: number; z: number; r: number; kind: string }
export interface ShapeRiver { x1: number; z1: number; x2: number; z2: number; width: number }

export function shapedHeight(
  x: number, z: number, base: number, kind: string,
  zones: ShapeZone[] = [], river?: ShapeRiver[],
): number {
  let h = base;
  if (kind === 'pass') {
    const side = Math.max(0, Math.abs(x) - 16);
    const wall = Math.pow(side / 34, 2) * 14;
    h = h * 0.25 + 38 * Math.tanh(wall / 38)
      + Math.sin(z * 0.05 + Math.abs(x) * 0.04) * Math.min(3, side * 0.05);
  } else if (kind === 'fortress') {
    const t1 = smoothstep(-40, -70, z);  // lower terrace, +6m
    const t2 = smoothstep(-70, -95, z);  // citadel terrace, +7m more
    const t = Math.max(t1, t2);
    h = h * (1 - t * 0.55) + t1 * 6 + t2 * 7;
    h += smoothstep(120, 210, Math.abs(x)) * 9;
  } else if (kind === 'marsh' || kind === 'valley' || kind === 'river') {
    h *= 0.62;
    for (const zn of zones) if (zn.kind === 'marsh') {
      // Axis reject: |dx| >= r implies d >= r (identical result,
      // skips the hypot for most cells - perf lane bake).
      const dx = x - zn.x, dz = z - zn.z;
      if (dx >= zn.r || dx <= -zn.r || dz >= zn.r || dz <= -zn.r) continue;
      const d = Math.hypot(dx, dz);
      if (d < zn.r) h = lerp(h, -0.7, (1 - d / zn.r) * 0.75);
    }
  } else if (kind === 'camp') {
    h = h * 0.3 + smoothstep(-110, -160, z) * 2.5;
  }
  if (river) for (const r of river) {
    // Bbox reject: outside the segment bbox expanded by width, the
    // distance to every segment point exceeds width, so the carve
    // cannot apply (identical result; this loop was ~10% of bake).
    if (x < Math.min(r.x1, r.x2) - r.width
        || x > Math.max(r.x1, r.x2) + r.width
        || z < Math.min(r.z1, r.z2) - r.width
        || z > Math.max(r.z1, r.z2) + r.width) continue;
    const d = distToSegment(x, z, r.x1, r.z1, r.x2, r.z2);
    if (d < r.width) h = lerp(h, -1.5, (1 - d / r.width) * 0.85);
  }
  return h;
}

// The full analytic (macro) ground height, exactly as groundH computed
// it before the TerrainField bake (Lane A): profile branch when the
// battle has a HEIGHT_PROFILES entry, else the caller's fallback
// (ballistics.terrainHeight for custom/test), then terrain-kind shaping
// and the unprofiled redoubt bump. This remains the authoring source
// and transect-test target; the bake adds bounded micro-relief on top.
export function macroHeight(
  x: number, z: number,
  opts: {
    id: string; kind: string;
    zones?: ShapeZone[]; river?: ShapeRiver[];
    fallback?: (x: number, z: number) => number;
    /** Explicit authored profile (scenario.heightProfile): wins over
     *  HEIGHT_PROFILES[id] and the fallback. */
    profile?: HeightProfile;
  },
): number {
  const prof = opts.profile ?? HEIGHT_PROFILES[opts.id];
  let h = prof ? profileHeight(x, z, prof) : (opts.fallback?.(x, z) ?? 0);
  h = shapedHeight(x, z, h, opts.kind, opts.zones ?? [], opts.river);
  if (opts.kind === 'redoubt' && !prof) {
    const d = Math.hypot(x, z - 86);
    h += 4.2 * Math.exp(-(d * d) / (2 * 46 * 46));
  }
  return h;
}

/** Prepared macro-height closure for the bake: captures profile/kind/
 *  zones/river/fallback and precomputed river bboxes once, instead of
 *  an opts object + HEIGHT_PROFILES lookup + bbox Math.min/max per
 *  cell (52k calls/battle). Arithmetic is macroHeight's exactly -
 *  same operations in the same order - so baked grids are identical. */
export function prepareMacroHeight(opts: {
  id: string; kind: string;
  zones?: ShapeZone[]; river?: ShapeRiver[];
  fallback?: (x: number, z: number) => number;
  profile?: HeightProfile;
}): (x: number, z: number) => number {
  const prof = opts.profile ?? HEIGHT_PROFILES[opts.id];
  const kind = opts.kind;
  const zones = opts.zones ?? [];
  const fallback = opts.fallback;
  const river = opts.river;
  // Flat river data with expanded bboxes for the carve reject.
  const segs = river?.map(r => ({
    x1: r.x1, z1: r.z1, x2: r.x2, z2: r.z2, width: r.width,
    minX: Math.min(r.x1, r.x2) - r.width,
    maxX: Math.max(r.x1, r.x2) + r.width,
    minZ: Math.min(r.z1, r.z2) - r.width,
    maxZ: Math.max(r.z1, r.z2) + r.width,
  }));
  const redoubtBump = kind === 'redoubt' && !prof;
  return (x: number, z: number): number => {
    let h = prof ? profileHeight(x, z, prof) : (fallback?.(x, z) ?? 0);
    // shapedHeight inlined with precomputed river bboxes.
    if (kind === 'pass') {
      const side = Math.max(0, Math.abs(x) - 16);
      const wall = Math.pow(side / 34, 2) * 14;
      h = h * 0.25 + 38 * Math.tanh(wall / 38)
        + Math.sin(z * 0.05 + Math.abs(x) * 0.04) * Math.min(3, side * 0.05);
    } else if (kind === 'fortress') {
      const t1 = smoothstep(-40, -70, z);
      const t2 = smoothstep(-70, -95, z);
      const t = Math.max(t1, t2);
      h = h * (1 - t * 0.55) + t1 * 6 + t2 * 7;
      h += smoothstep(120, 210, Math.abs(x)) * 9;
    } else if (kind === 'marsh' || kind === 'valley' || kind === 'river') {
      h *= 0.62;
      for (const zn of zones) if (zn.kind === 'marsh') {
        const dx = x - zn.x, dz = z - zn.z;
        if (dx >= zn.r || dx <= -zn.r || dz >= zn.r || dz <= -zn.r) continue;
        const d = Math.hypot(dx, dz);
        if (d < zn.r) h = lerp(h, -0.7, (1 - d / zn.r) * 0.75);
      }
    } else if (kind === 'camp') {
      h = h * 0.3 + smoothstep(-110, -160, z) * 2.5;
    }
    if (segs) for (const r of segs) {
      if (x < r.minX || x > r.maxX || z < r.minZ || z > r.maxZ) continue;
      const d = distToSegment(x, z, r.x1, r.z1, r.x2, r.z2);
      if (d < r.width) h = lerp(h, -1.5, (1 - d / r.width) * 0.85);
    }
    if (redoubtBump) {
      const d = Math.hypot(x, z - 86);
      h += 4.2 * Math.exp(-(d * d) / (2 * 46 * 46));
    }
    return h;
  };
}
