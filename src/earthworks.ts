// earthworks.ts - pure field-fortification model (Ian Dec 23 2026:
// gabion battery + timber-revetted parapet references, Plevna engineered
// redoubt system, LOS/collision mismatch fixes). No imports: the art
// builder (src/art/earthworks-art.ts), terrain bake, combat cover,
// movement collision and tests/earthworks.test.mjs all read this one
// geometry source so visual crest, bake coverHeight, pathing cost,
// projectile colliders and manning segments cannot drift apart.
//
// Conventions: feature-local coords (lx along w, lz along d), THREE
// rotation.y transform to world. A parapet RUN is a straight crest
// line; offset o is metres from the crest centreline, + outward
// (toward the attacker). Profile: ditch (+9..+3.4), glacis, gabion /
// timber revetment face (+1.9), crest (0), rear slope, banquette
// firing step (-2.8), rear-slope foot (-6.2). Men manning a segment
// stand on the step (stepH above local ground) and fire over the
// crest (crestH): eye = stepH + ~2.0 clears the crest, chest stays
// behind gabion + sandbags. Attackers climb the front/flank slope
// (foot only, slow, exposed); cavalry/guns/wagons cannot cross the
// parapet at all - embrasure lanes and the rear entrance are the
// only gaps, and the rear parapet is solid to everyone.

export interface EWFeatureLike {
  kind: string; x: number; z: number; w: number; d: number;
  rot?: number; label?: string;
}
export type EWSide = 'front' | 'flank' | 'rear' | 'trench';
export interface EWRun {
  featureIdx: number; kind: 'trench' | 'redoubt'; side: EWSide;
  // local centre, along-dir, outward normal (all feature-local)
  cx: number; cz: number; dx: number; dz: number; nx: number; nz: number;
  length: number; crestH: number; stepH: number;
  /** Embrasure centres along the run (local along-coords, -len/2..len/2). */
  embrasures: number[];
  /** Entrance gap centre along-coord + half width (rear run only). */
  entrance: number | null;
}
export interface EWSegment {
  id: string; featureIdx: number; kind: 'trench' | 'redoubt'; side: EWSide;
  label: string;
  cx: number; cz: number;           // firing-step centre, world
  ax: number; az: number; bx: number; bz: number; // step centreline ends
  crestX: number; crestZ: number;   // crest centre, world
  length: number; crestH: number; stepH: number;
  outwardX: number; outwardZ: number;
  outwardFacing: number;            // game facing, 0 = north
  capacityMen: number;
  neighbours: string[];
  // rear-slope access: ground foot -> step (defender approach)
  accessX: number; accessZ: number;
  embrasures: { x: number; z: number }[];
}

export const EW = {
  redoubtCrest: 3.1, redoubtStep: 1.3,
  flankCrest: 2.85, flankStep: 1.15,
  rearCrest: 1.95, rearStep: 0.65,
  trenchCrest: 1.9, trenchStep: 0.65,
  gabionW: 4.4, gabionD: 1.9, gabionOff: 0.95, // revetment row centre offset
  embrasureW: 3.8, embrasureSillFrac: 0.45,
  entranceW: 7,
  segLen: 24,
  ditchOuter: 9.2, ditchInner: 3.4,
  parapetOuter: 2.1, parapetInner: -1.7,
  stepOff: -2.8, rearFootOff: -6.2,
  climbSpeed: 0.3,          // foot speed factor on the parapet slope
  ditchSpeed: 0.45,
  // Frontal cover on the firing step: head-and-shoulders over a
  // 3.1m crest + gabions, ducking to reload. At 0.68 focused rifle
  // volleys still melted 40-man Plevna garrisons in ~30s before the
  // assault arrived (Dec 24 2026 probe, works intact).
  manningCover: 0.85,
  absorbedCover: 0.92,      // direct fire absorbed by parapet (target behind, not manning)
  embrasureCover: 0.35,     // shot through an embrasure lane at the crew
  maxHp: { redoubt: 2600, trench: 1500, stakes: 520 } as Record<string, number>,
};

/** Front sign in local z: parapet faces the map centre / enemy approach. */
export function frontSign(f: EWFeatureLike): number { return f.z > 0 ? -1 : 1; }

export function localToWorld(f: EWFeatureLike, lx: number, lz: number) {
  const rot = f.rot || 0, c = Math.cos(rot), s = Math.sin(rot);
  return { x: f.x + lx * c + lz * s, z: f.z - lx * s + lz * c };
}
export function worldToLocal(f: EWFeatureLike, x: number, z: number) {
  const rot = f.rot || 0, c = Math.cos(rot), s = Math.sin(rot);
  const dx = x - f.x, dz = z - f.z;
  return { lx: dx * c - dz * s, lz: dx * s + dz * c };
}

/** Parapet runs for one trench/redoubt feature. gunAlong: embrasure
 *  along-coords on the front run derived from artillery spawns behind
 *  the work (scene/siege pass them; default = two battery bays). */
const runsCache = new WeakMap<object, EWRun[]>();
// Embrasure alignment: ONE derivation from artillery spawns, cached per
// feature object, so art, bake, colliders, LOS and segments all cut the
// same embrasure lanes. alignEarthworkGuns runs before bake/art.
const alignCache = new WeakMap<object, number[]>();
export interface EWSpawnLike { def: string; x: number; z: number }
export function gunAlongFor(f: EWFeatureLike, featureIdx: number,
                            spawns: EWSpawnLike[]): number[] {
  const front = earthworkRunsInner(f, featureIdx, [])[0];
  if (!front) return [];
  return spawns
    .filter(u => /artillery|ballista|bombard|scorpion|cannon/i.test(u.def))
    .map(u => worldToLocal(f, u.x, u.z))
    .filter(q => Math.abs(q.lx) < f.w / 2 + 6 && Math.abs(q.lz) < f.d / 2 + 16)
    .map(q => (q.lx - front.cx) * front.dx + (q.lz - front.cz) * front.dz)
    .filter(a => Math.abs(a) < f.w / 2 - 4);
}
export function alignEarthworkGuns(features: EWFeatureLike[],
                                   spawns: EWSpawnLike[]): void {
  features.forEach((f, fi) => {
    if (f.kind !== 'trench' && f.kind !== 'redoubt') return;
    alignCache.set(f, gunAlongFor(f, fi, spawns));
    runsCache.delete(f);
  });
}
export function earthworkRuns(f: EWFeatureLike, featureIdx = 0,
                              gunAlong?: number[]): EWRun[] {
  if (gunAlong) return earthworkRunsInner(f, featureIdx, gunAlong);
  const hit = runsCache.get(f);
  if (hit && hit[0]?.featureIdx === featureIdx) return hit;
  const runs = earthworkRunsInner(f, featureIdx, alignCache.get(f) ?? []);
  runsCache.set(f, runs);
  return runs;
}
function earthworkRunsInner(f: EWFeatureLike, featureIdx = 0,
                              gunAlong: number[] = []): EWRun[] {
  if (f.kind !== 'trench' && f.kind !== 'redoubt') return [];
  const s = frontSign(f);
  if (f.kind === 'trench') {
    return [{ featureIdx, kind: 'trench', side: 'trench',
      cx: 0, cz: s * 1.2, dx: 1, dz: 0, nx: 0, nz: s, length: f.w,
      crestH: EW.trenchCrest, stepH: EW.trenchStep,
      embrasures: gunAlong.filter(a => Math.abs(a) < f.w / 2 - 4),
      entrance: null }];
  }
  const frontZ = s * (f.d / 2 - 2.5), rearZ = -s * (f.d / 2 - 2.5);
  const flankLen = Math.max(8, f.d - 5);
  const embrasures = (gunAlong.length ? gunAlong : [-f.w / 6, f.w / 6])
    .filter(a => Math.abs(a) < f.w / 2 - 5);
  return [
    { featureIdx, kind: 'redoubt', side: 'front', cx: 0, cz: frontZ,
      dx: 1, dz: 0, nx: 0, nz: s, length: f.w,
      crestH: EW.redoubtCrest, stepH: EW.redoubtStep, embrasures, entrance: null },
    { featureIdx, kind: 'redoubt', side: 'flank', cx: -(f.w / 2 - 2.5), cz: 0,
      dx: 0, dz: 1, nx: -1, nz: 0, length: flankLen,
      crestH: EW.flankCrest, stepH: EW.flankStep, embrasures: [], entrance: null },
    { featureIdx, kind: 'redoubt', side: 'flank', cx: f.w / 2 - 2.5, cz: 0,
      dx: 0, dz: 1, nx: 1, nz: 0, length: flankLen,
      crestH: EW.flankCrest, stepH: EW.flankStep, embrasures: [], entrance: null },
    { featureIdx, kind: 'redoubt', side: 'rear', cx: 0, cz: rearZ,
      dx: 1, dz: 0, nx: 0, nz: -s, length: f.w,
      crestH: EW.rearCrest, stepH: EW.rearStep, embrasures: [], entrance: 0 },
  ];
}

/** Cross-section height (m above local ground) at offset o from crest. */
const PROFILE_PTS: [number, number, number][] = [
  // [offset, crestFrac, fixedH] - height = max-ish blend via crest/step below
  [10.5, 0, -0.25], [9.2, 0, -0.2], [6.4, 0, -1.15], [4.9, 0, -0.9],
  [3.6, 0, 0.05], [2.1, 0.62, 0], [1.2, 0.9, 0], [0.55, 1, 0],
  [-0.7, 0.96, 0], [-1.9, 0, 0], [EW.stepOff, 0, 0], [-3.9, 0, 0],
  [EW.rearFootOff, 0, 0.02], [-7.8, 0, -0.3],
];
export function profileH(run: Pick<EWRun, 'crestH' | 'stepH'>, o: number): number {
  const c = run.crestH, st = run.stepH;
  const hAt = (i: number) => {
    const [, frac, fixed] = PROFILE_PTS[i];
    if (i === 9) return st + 0.6;
    if (i === 10) return st;
    if (i === 11) return st * 0.9;
    return frac ? c * frac : fixed;
  };
  if (o >= PROFILE_PTS[0][0]) return hAt(0);
  for (let i = 1; i < PROFILE_PTS.length; i++) {
    if (o >= PROFILE_PTS[i][0]) {
      const o1 = PROFILE_PTS[i - 1][0], o2 = PROFILE_PTS[i][0];
      return hAt(i) + (hAt(i - 1) - hAt(i)) * ((o - o2) / (o1 - o2));
    }
  }
  return hAt(PROFILE_PTS.length - 1);
}
export const PROFILE_OFFSETS = [10.5, 9.2, 6.4, 4.9, 3.6, 2.1, 1.2, 0.55,
  -0.7, -1.9, EW.stepOff, -3.9, EW.rearFootOff, -7.8];

/** Position of a local point relative to a run: along + outward offset. */
export function runCoords(run: EWRun, lx: number, lz: number) {
  const rx = lx - run.cx, rz = lz - run.cz;
  return { along: rx * run.dx + rz * run.dz, off: rx * run.nx + rz * run.nz };
}
export function inEmbrasure(run: EWRun, along: number): boolean {
  return run.embrasures.some(e => Math.abs(along - e) < EW.embrasureW / 2);
}
export function inEntrance(run: EWRun, along: number): boolean {
  return run.entrance !== null && Math.abs(along - run.entrance) < EW.entranceW / 2;
}

export interface EWBand {
  coverH: number;      // bake coverHeight stamp (0 = none)
  cross: number;       // crossing cost factor (pathing)
  parapet: boolean;    // inside the solid parapet band
  climb: boolean;      // foot may climb here (front/flank/trench slope)
  solid: boolean;      // impassable to every class (rear parapet)
  ditch: boolean;
  profileH: number;    // visual surface height above local ground
  embrasure: boolean;
  entrance: boolean;
  run: EWRun | null;
}
const NO_BAND: EWBand = { coverH: 0, cross: 1, parapet: false, climb: false,
  solid: false, ditch: false, profileH: 0, embrasure: false, entrance: false, run: null };

/** Band read for one feature at a world point (null run = open ground /
 *  redoubt interior: no cover stamp, no crossing charge - the old
 *  whole-rectangle stamp gave invisible cover over the whole interior). */
export function bandAtFeature(f: EWFeatureLike, featureIdx: number,
                              x: number, z: number, gunAlong?: number[]): EWBand {
  const { lx, lz } = worldToLocal(f, x, z);
  if (Math.abs(lx) > f.w / 2 + 18 || Math.abs(lz) > f.d / 2 + 18) return NO_BAND;
  const runs = earthworkRuns(f, featureIdx, gunAlong);
  if (!runs.length) return NO_BAND;
  let best: EWBand = NO_BAND, bestScore = -1;
  for (const run of runs) {
    const { along, off } = runCoords(run, lx, lz);
    // corner allowance so flank/front bands meet at the corners
    if (Math.abs(along) > run.length / 2 + 2.2) continue;
    if (off > 16.5 || off < -7.8) continue;
    if (off > 10.5) { // rifle-pit line forward of the ditch
      if ((run.side === 'front' || run.side === 'trench') && bestScore < 1) {
        bestScore = 1;
        best = { ...NO_BAND, cross: 1.2, run };
      }
      continue;
    }
    const emb = inEmbrasure(run, along), ent = inEntrance(run, along);
    const parapet = off <= EW.parapetOuter && off >= EW.parapetInner && !ent;
    const ditch = off > EW.ditchInner && off <= EW.ditchOuter;
    const score = parapet ? 4 : ditch ? 3 : off > -7.8 ? 2 : 1;
    if (score <= bestScore) continue;
    bestScore = score;
    best = {
      coverH: parapet ? (emb ? run.crestH * EW.embrasureSillFrac : run.crestH) : 0,
      cross: parapet ? (emb ? 2.0 : 5.5) : ditch ? 2.0
        : off >= EW.rearFootOff && off < EW.parapetInner ? 1.3
        : ent ? 1.15 : 1,
      parapet,
      climb: parapet && !emb && run.side !== 'rear',
      solid: parapet && run.side === 'rear',
      ditch,
      profileH: ent ? Math.min(profileH(run, off), 0.25)
        : emb && parapet ? Math.min(profileH(run, off), run.crestH * EW.embrasureSillFrac)
        : profileH(run, off),
      embrasure: emb && parapet, entrance: ent, run,
    };
  }
  return best;
}

/** Band read across every earthwork feature (bake / movement / combat). */
export function bandAt(features: EWFeatureLike[], x: number, z: number,
                       skip?: ReadonlySet<number>): EWBand {
  let best: EWBand = NO_BAND;
  for (let i = 0; i < features.length; i++) {
    if (skip?.has(i)) continue;
    const f = features[i];
    if (f.kind !== 'trench' && f.kind !== 'redoubt') continue;
    if (Math.abs(x - f.x) > f.w / 2 + 14 || Math.abs(z - f.z) > f.d / 2 + 14) continue;
    const b = bandAtFeature(f, i, x, z);
    if (b.parapet && !best.parapet) best = b;
    else if (!best.parapet && (b.ditch || b.cross > best.cross)) best = b;
  }
  return best;
}

/** Visual surface height above ground at a point (men/guns feet follow
 *  ditch bottom, glacis, crest and banquette instead of phasing). */
export function surfaceHAt(features: EWFeatureLike[], x: number, z: number,
                           skip?: ReadonlySet<number>): number {
  const b = bandAt(features, x, z, skip);
  return b.run ? b.profileH : 0;
}

/** Feet height above terrain for one man: the earthwork profile under
 *  him, or his manning step, whichever he actually stands on. The step
 *  tapers by rank depth BEHIND the parapet (slotZ > 0, rear ranks on a
 *  lower step) - and only while manning a work at all. The old inline
 *  formula `worksH*wallBlend - slotZ*0.3` ran unconditionally, so any
 *  slot with negative slotZ floated: a square's front face sits at
 *  slotZ = -side/2 (~-12m), lifting the whole square ~3.7m into the
 *  air over ground/canopy with worksH = 0 (Ian screenshot). Perimeter
 *  slotZ is a face coordinate, not rank depth, so it must never add
 *  height; canopy likewise is never a platform (profile is earthwork
 *  bands only, surfaceHAt above). */
export function standHeight(profileH: number, worksH: number,
                            wallBlend: number, slotZ: number): number {
  const works = worksH * wallBlend;
  const step = works > 0 ? Math.max(0, works - Math.max(0, slotZ) * 0.3) : 0;
  // No step: the profile alone (0 on plain ground, negative in a ditch
  // bottom - men sink into it, never hover at grade over it).
  return step > 0 ? Math.max(profileH, step) : profileH;
}

// ---------------------------------------------------------- segments
/** Mannable firing-step segments for every trench/redoubt, neighbours
 *  chained along each run and around redoubt corners. */
export function buildEarthworkSegments(features: EWFeatureLike[],
    gunAlongFor?: (f: EWFeatureLike, i: number) => number[]): EWSegment[] {
  const segs: EWSegment[] = [];
  features.forEach((f, fi) => {
    if (f.kind !== 'trench' && f.kind !== 'redoubt') return;
    const runs = earthworkRuns(f, fi, gunAlongFor?.(f, fi));
    const mine: EWSegment[] = [];
    for (const run of runs) {
      const count = Math.max(1, Math.ceil(run.length / (EW.segLen + 2)));
      for (let i = 0; i < count; i++) {
        const a0 = -run.length / 2 + (run.length * i) / count;
        const a1 = -run.length / 2 + (run.length * (i + 1)) / count;
        const mid = (a0 + a1) / 2;
        const at = (along: number, off: number) => localToWorld(f,
          run.cx + run.dx * along + run.nx * off,
          run.cz + run.dz * along + run.nz * off);
        const stepC = at(mid, EW.stepOff), crestC = at(mid, 0);
        const access = at(mid, EW.rearFootOff - 2.5);
        const out = localToWorld(f, run.nx, run.nz);
        const origin = localToWorld(f, 0, 0);
        const ox = out.x - origin.x, oz = out.z - origin.z;
        const seg: EWSegment = {
          id: `ew${fi}-${run.side}${run.side === 'flank' ? (run.cx < 0 ? 'L' : 'R') : ''}-${i}`, featureIdx: fi, kind: run.kind,
          side: run.side, label: f.label || (run.kind === 'redoubt' ? 'Redoubt' : 'Trench'),
          cx: stepC.x, cz: stepC.z,
          ax: at(a0, EW.stepOff).x, az: at(a0, EW.stepOff).z,
          bx: at(a1, EW.stepOff).x, bz: at(a1, EW.stepOff).z,
          crestX: crestC.x, crestZ: crestC.z,
          length: a1 - a0, crestH: run.crestH, stepH: run.stepH,
          outwardX: ox, outwardZ: oz, outwardFacing: Math.atan2(ox, -oz),
          capacityMen: Math.round((a1 - a0) * 4.2), // two ranks on the step
          neighbours: [], accessX: access.x, accessZ: access.z,
          embrasures: run.embrasures
            .filter(e => e >= a0 && e <= a1)
            .map(e => at(e, EW.gabionOff)),
        };
        mine.push(seg); segs.push(seg);
      }
    }
    // neighbours: step-line endpoints within 9m (chain + corners)
    for (const a of mine) for (const b of mine) {
      if (a === b) continue;
      const ends: [number, number][] = [[a.ax, a.az], [a.bx, a.bz]];
      const bends: [number, number][] = [[b.ax, b.az], [b.bx, b.bz]];
      if (ends.some(([x, z]) => bends.some(([x2, z2]) =>
        Math.hypot(x - x2, z - z2) < 9))) a.neighbours.push(b.id);
    }
  });
  return segs;
}

export function earthSegmentAt(segs: EWSegment[], x: number, z: number,
                               maxDist = 9): EWSegment | null {
  let best: EWSegment | null = null, bd = maxDist;
  for (const s of segs) {
    // distance to crest centreline (what the player clicks on)
    const vx = s.bx - s.ax, vz = s.bz - s.az;
    const t = Math.max(0, Math.min(1,
      ((x - s.ax) * vx + (z - s.az) * vz) / Math.max(1, vx * vx + vz * vz)));
    const px = s.ax + vx * t + s.outwardX * -EW.stepOff;
    const pz = s.az + vz * t + s.outwardZ * -EW.stepOff;
    const d = Math.hypot(x - px, z - pz);
    if (d < bd) { bd = d; best = s; }
  }
  return best;
}

/** BFS route along firing steps (segment ids inclusive). */
export function earthRoute(segs: EWSegment[], fromId: string, toId: string): string[] {
  if (fromId === toId) return [fromId];
  const byId = new Map(segs.map(s => [s.id, s]));
  const prev = new Map<string, string | null>([[fromId, null]]);
  const queue = [fromId];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const nb of byId.get(cur)?.neighbours ?? []) {
      if (prev.has(nb)) continue;
      prev.set(nb, cur);
      if (nb === toId) {
        const path = [nb]; let p: string | null = cur;
        while (p) { path.unshift(p); p = prev.get(p)!; }
        return path;
      }
      queue.push(nb);
    }
  }
  return [];
}

// ---------------------------------------------------------- LOS / fire
export interface EWRayHit {
  blocked: boolean; kind: 'clear' | 'parapet' | 'embrasure' | 'ditch';
  /** Sightline height minus crest top at the crossing (m); <0 absorbed. */
  clearance: number; x: number; z: number;
}
/** Raycast a direct-fire shot against parapet bands. Heights are
 *  absolute Y; heightAt gives ground Y. A shot from the firing step
 *  (eye stepH+2.0, 2.8m behind crest) clears; a shot from the ditch /
 *  glacis at a man behind the parapet is absorbed; a shot aligned
 *  with an embrasure passes the sill lane. Arcing fire is the
 *  caller's business (cover x0.45, never absorbed). */
export function earthworkRay(features: EWFeatureLike[],
    ax: number, az: number, ay: number,
    bx: number, bz: number, by: number,
    heightAt: (x: number, z: number) => number): EWRayHit {
  const dist = Math.hypot(bx - ax, bz - az);
  if (dist < 1e-6) return { blocked: false, kind: 'clear', clearance: 99, x: ax, z: az };
  let worst: EWRayHit = { blocked: false, kind: 'clear', clearance: 99, x: bx, z: bz };
  for (let d = 1; d < dist - 0.5; d += 1) {
    const t = d / dist, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
    const band = bandAt(features, x, z);
    if (!band.parapet || !band.run) continue;
    // shooter/target standing in the band itself (climbing / manning
    // at the crest) is not absorbed by his own parapet
    if (d < 3.2 || dist - d < 3.2) continue;
    const sightY = ay + (by - ay) * t;
    const topY = heightAt(x, z) + band.coverH;
    const clearance = sightY - topY;
    if (clearance < worst.clearance)
      worst = { blocked: clearance < 0, kind: band.embrasure ? 'embrasure' : 'parapet',
                clearance, x, z };
  }
  return worst;
}

/** Frontal cover for a unit manning a segment vs a shooter position.
 *  0 from flank/rear (the parapet only faces outward). */
export function manningCover(seg: EWSegment, fromX: number, fromZ: number): number {
  const dx = fromX - seg.cx, dz = fromZ - seg.cz;
  const d = Math.hypot(dx, dz) || 1;
  const dot = (dx * seg.outwardX + dz * seg.outwardZ) / d;
  return dot > 0.35 ? EW.manningCover : dot > -0.2 ? EW.manningCover * 0.4 : 0;
}

// ---------------------------------------------------------- stakes
/** Outward (attacker) direction for a stakes/abatis line: away from
 *  the nearest defender spawn behind it, else toward map centre.
 *  Audited for every battle in tests/earthworks.test.mjs. */
export function stakesOutward(f: EWFeatureLike,
    spawns: { x: number; z: number; side: string }[],
    objective?: { x?: number; z?: number },
    roads?: { x1: number; z1: number; x2: number; z2: number }[]): { x: number; z: number } {
  // Covered pits flanking a road (Bannockburn): stakes point at the
  // road the cavalry must leave, i.e. toward the nearest road point.
  if ((f.label || '').toLowerCase().includes('pit') && roads?.length) {
    let bx = 0, bz = 0, bd = 1e9;
    for (const r of roads) {
      const vx = r.x2 - r.x1, vz = r.z2 - r.z1;
      const t = Math.max(0, Math.min(1,
        ((f.x - r.x1) * vx + (f.z - r.z1) * vz) / Math.max(1, vx * vx + vz * vz)));
      const px = r.x1 + vx * t, pz = r.z1 + vz * t;
      const d = Math.hypot(px - f.x, pz - f.z);
      if (d < bd) { bd = d; bx = px; bz = pz; }
    }
    if (bd < 30 && bd > 1) {
      const rot1 = f.rot || 0;
      const nx1 = Math.sin(rot1), nz1 = Math.cos(rot1);
      const sign1 = ((bx - f.x) * nx1 + (bz - f.z) * nz1) >= 0 ? 1 : -1;
      return { x: nx1 * sign1, z: nz1 * sign1 };
    }
  }
  // Camp/fortress stakes guard the objective: outward is away from it
  // (Targoviste camp guard, Plevna abatis, siege stakes, bridgehead).
  if (objective?.x !== undefined && objective?.z !== undefined
      && Math.hypot(objective.x - f.x, objective.z - f.z) < 85) {
    const rot0 = f.rot || 0;
    const nx0 = Math.sin(rot0), nz0 = Math.cos(rot0);
    const sign0 = ((f.x - objective.x) * nx0 + (f.z - objective.z) * nz0) >= 0 ? 1 : -1;
    return { x: nx0 * sign0, z: nz0 * sign0 };
  }
  // Defender = side with the spawn closest to the line
  // (camp stakes sit behind their own line at Rovine/Targoviste, so
  // nearest-spawn alone points the wrong way); outward = toward the
  // other army's centroid, projected perpendicular to the line.
  const sides = [...new Set(spawns.map(s => s.side))];
  let ox = -f.x, oz = -f.z;
  if (sides.length >= 2) {
    const stats = sides.map(side => {
      const list = spawns.filter(s => s.side === side);
      const meanD = Math.min(...list.map(s => Math.hypot(s.x - f.x, s.z - f.z)));
      return { side, meanD,
        cx: list.reduce((a, s) => a + s.x, 0) / list.length,
        cz: list.reduce((a, s) => a + s.z, 0) / list.length };
    }).sort((a, b) => a.meanD - b.meanD);
    ox = stats[1].cx - f.x; oz = stats[1].cz - f.z;
  }
  const rot = f.rot || 0;
  const nx = Math.sin(rot), nz = Math.cos(rot); // local +z in world
  const sign = (ox * nx + oz * nz) >= 0 ? 1 : -1;
  return { x: nx * sign, z: nz * sign };
}

// ------------------------------------------------- covered approaches
/** Communication trench from a redoubt rear entrance to the nearest
 *  friendly trench behind it (zigzag, so enfilade cannot sweep it).
 *  Returns world polyline or [] when no support trench exists. */
export function coveredApproach(features: EWFeatureLike[], redoubtIdx: number):
    { x: number; z: number }[] {
  const f = features[redoubtIdx];
  if (!f || f.kind !== 'redoubt') return [];
  const s = frontSign(f);
  const start = localToWorld(f, 0, -s * (f.d / 2 + 4));
  let best: EWFeatureLike | null = null, bd = 95;
  features.forEach((g, i) => {
    if (i === redoubtIdx || g.kind !== 'trench') return;
    // behind = same side of the redoubt as its rear
    if (Math.sign(g.z - f.z) !== -s && Math.abs(g.z - f.z) > 8) return;
    const d = Math.hypot(g.x - start.x, g.z - start.z);
    if (d < bd) { bd = d; best = g; }
  });
  if (!best) return [];
  const end = { x: (best as EWFeatureLike).x, z: (best as EWFeatureLike).z };
  const dx = end.x - start.x, dz = end.z - start.z;
  const len = Math.hypot(dx, dz) || 1;
  const px = -dz / len, pz = dx / len;
  const pts = [start];
  const legs = Math.max(2, Math.round(len / 16));
  for (let i = 1; i < legs; i++) {
    const t = i / legs, sway = (i % 2 ? 1 : -1) * 4.5;
    pts.push({ x: start.x + dx * t + px * sway, z: start.z + dz * t + pz * sway });
  }
  pts.push(end);
  return pts;
}

// ---------------------------------------------------------- damage
export type EWDamageStage = 'intact' | 'damaged' | 'breached';
export function damageStage(hp: number, maxHp: number): EWDamageStage {
  if (hp <= 0) return 'breached';
  return hp < maxHp * 0.45 ? 'damaged' : 'intact';
}

/** Does a projectile at (x,y,z) actually strike this work, as opposed
 *  to flying over its interior / ditch / rear slope? Parapet works
 *  only take damage in the parapet band below the crest (embrasure
 *  lanes use the sill height, so shot through the lane passes);
 *  stakes only inside their belt below stake height. The old combat
 *  read damaged a work every physics step a ball spent inside its
 *  whole expanded rectangle, so one 1877 round shot crossing a
 *  redoubt dealt ~10 hits and breached both Grivita redoubts and
 *  ~20 trenches inside the first 10 seconds at Plevna, stripping
 *  the garrison's cover before the assault arrived (observer
 *  overnight, Dec 24 2026). Combat also charges each projectile
 *  once per feature (PhysBody.featHits). */
export function shotStrikesWork(f: EWFeatureLike, featureIdx: number,
    x: number, y: number, z: number,
    groundAt: (x: number, z: number) => number): boolean {
  if (f.kind === 'trench' || f.kind === 'redoubt') {
    const band = bandAtFeature(f, featureIdx, x, z);
    return band.parapet && y < groundAt(x, z) + band.coverH + 0.4;
  }
  if (f.kind === 'stakes') {
    const { lx, lz } = worldToLocal(f, x, z);
    return Math.abs(lx) < f.w / 2 + 0.5 && Math.abs(lz) < f.d / 2 + 0.5
      && y < groundAt(x, z) + 1.7;
  }
  return false;
}

/** Feature hp lost to ONE projectile strike. Earth absorbs round
 *  shot: a redoubt (2600 hp) needs ~32 direct 1877 parapet hits
 *  (150 m/s) to breach - a bombardment, not a salvo; days of it
 *  historically could not flatten the Grivita works. Timber stakes
 *  and gabions splinter in a few hits; masonry/tents keep the old
 *  per-hit rate (a cheval still dies to one round shot). */
export function featureShotDamage(kind: string, speed: number,
                                  proj: string, tag?: string): number {
  // Ballista bolts smash timber and chip masonry, far slower than
  // round shot: battering a wall down with bolt throwers works
  // (siege map), it just takes sustained shooting.
  if (proj === 'bolt') return speed * 0.55;
  // Fort curtain (#114): timber and earth absorbs round shot like a
  // redoubt parapet, not like masonry - at the masonry rate one
  // 12-pounder hit (speed ~95 x 3.2) nearly drops a 420hp section.
  if ((tag || '').startsWith('fort:section') || tag === 'fort:gate')
    return speed * (proj === 'rock' ? 1.1 : 0.55);
  if (kind === 'trench' || kind === 'redoubt')
    return speed * (proj === 'rock' ? 1.1 : 0.55);
  if (kind === 'earthwork') return speed * 0.9;
  if (kind === 'stakes') return speed * 1.2;
  return speed * (proj === 'rock' ? 2.2 : 3.2);
}

// ------------------------------------------------- camera / ring fade
/** True when a parapet stands between camera and its ground target
 *  close enough to hide the men behind it (cutaway fade trigger). */
export function parapetOccludes(features: EWFeatureLike[],
    camX: number, camZ: number, camY: number,
    tgtX: number, tgtZ: number,
    heightAt: (x: number, z: number) => number): number {
  // returns featureIdx to fade, or -1
  const dist = Math.hypot(tgtX - camX, tgtZ - camZ);
  if (dist > 110 || dist < 8) return -1;
  for (let d = 4; d < dist - 3; d += 2) {
    const t = d / dist;
    const x = camX + (tgtX - camX) * t, z = camZ + (tgtZ - camZ) * t;
    const band = bandAt(features, x, z);
    if (!band.parapet || !band.run) continue;
    const crestTop = heightAt(x, z) + band.coverH;
    const sightY = camY + (heightAt(tgtX, tgtZ) + 1.5 - camY) * t;
    if (sightY < crestTop + 2.5) return band.run.featureIdx;
  }
  return -1;
}

/** Barbed-wire entanglement shown? Military wire postdates 1877:
 *  first battlefield use Santiago 1898, extensive in the Boer War
 *  (plevna-works research). Era alone is not enough - Plevna is
 *  era 'Industrial' but 1877, so its obstacle belt is abatis/stakes
 *  only and NO wire may render there. */
export function wireEntanglement(year: string, era: string): boolean {
  const y = parseInt(year, 10);
  return era === 'Industrial' && Number.isFinite(y) && y >= 1898;
}

/** Range-ring fade at a ground point: 1 open, ~0.12 inside a work
 *  (ring clipped/faded at fortifications instead of drawn through). */
export function ringFadeAt(features: EWFeatureLike[], x: number, z: number): number {
  const b = bandAt(features, x, z);
  if (b.parapet) return 0.1;
  if (b.ditch) return 0.35;
  if (b.run) return 0.3;
  for (const f of features) {
    if (f.kind !== 'redoubt' && f.kind !== 'trench') continue;
    const { lx, lz } = worldToLocal(f, x, z);
    if (Math.abs(lx) < f.w / 2 && Math.abs(lz) < f.d / 2) return 0.3;
  }
  return 1;
}
