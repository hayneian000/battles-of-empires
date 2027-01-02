// Pure, testable combat math shared by the game and the node test suite.
// No three.js / DOM imports here on purpose.

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function gaussian(rng: () => number): number {
  // Box-Muller
  let u = 0, v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Terrain height (metres). variant: 0 rolling, 1 ridge, 2 valley. */
export function terrainHeight(x: number, z: number, variant = 0): number {
  let h = 1.6 * Math.sin(x * 0.018 + 1.3) * Math.cos(z * 0.021)
        + 1.1 * Math.sin(x * 0.045 - z * 0.03)
        + 0.5 * Math.sin((x + z) * 0.09);
  // main hill, offset north-west of centre so it is worth fighting for
  const dx = x + 55, dz = z + 28;
  h += 9 * Math.exp(-(dx * dx + dz * dz) / (2 * 62 * 62));
  const ex = x - 95, ez = z - 55;
  h += 5.5 * Math.exp(-(ex * ex + ez * ez) / (2 * 55 * 55));
  if (variant === 1) h += 7 / (1 + Math.exp((z + 10) / 16));       // ridge across the north
  if (variant === 2) h -= 5.5 * Math.exp(-(z * z) / (2 * 26 * 26)); // valley / stream bed
  // flatten deployment zones a little so lines form up cleanly
  const flat = Math.min(1, Math.max(0, (Math.abs(z) - 95) / 45));
  return h * (0.35 + 0.65 * (1 - flat)) + (variant === 1 && z < -95 ? 5 : 0);
}

/**
 * Angular spread (radians, 1 sigma) for a smoothbore musket shot.
 * quality 0.7 (militia) .. 1.3 (grenadiers). Moving / fatigued shooters worse.
 */
export function musketSigma(range: number, quality = 1, fatigue = 0): number {
  const base = 0.046 / quality;                 // smoothbore: ~2.3 degrees for regulars (geometric hits on a dense line)
  const rangeTerm = 0.000035 * Math.max(0, range - 60);
  return (base + rangeTerm) * (1 + fatigue * 0.004);
}

export interface ManTarget { x: number; y: number; z: number; alive: boolean }
/**
 * Geometric musket resolution: a shot is a ray from muzzle toward an aim point
 * perturbed by gaussian angular spread. It hits the first living man whose
 * body cylinder (r=0.34m, height 1.75m) the ray passes through.
 * Returns index into targets or -1. Cover is handled by the caller shortening
 * the ray / absorbing shots before this is called.
 */
export function resolveMusketShot(
  ox: number, oy: number, oz: number,
  tx: number, ty: number, tz: number,
  targets: ManTarget[], quality: number, fatigue: number, rng: () => number,
): number {
  const dx = tx - ox, dy = ty - oy, dz = tz - oz;
  const range = Math.hypot(dx, dz);
  const sigma = musketSigma(range, quality, fatigue);
  // perturb aim point laterally + vertically by range*sigma (small-angle)
  const lat = gaussian(rng) * sigma * range;
  const vert = gaussian(rng) * sigma * range * 0.8;
  const px = -dz / (range || 1), pz = dx / (range || 1);
  const ax = tx + px * lat, ay = ty + vert, az = tz + pz * lat;
  const vx = ax - ox, vy = ay - oy, vz = az - oz;
  const vlen = Math.hypot(vx, vy, vz) || 1;
  const ux = vx / vlen, uy = vy / vlen, uz = vz / vlen;
  let best = -1, bestT = Infinity;
  for (let i = 0; i < targets.length; i++) {
    const m = targets[i];
    if (!m.alive) continue;
    const rx = m.x - ox, ry = (m.y + 0.9) - oy, rz = m.z - oz;
    const t = rx * ux + ry * uy + rz * uz;
    if (t < 2 || t > vlen + 6 || t >= bestT) continue;
    const cx = ox + ux * t, cy = oy + uy * t, cz = oz + uz * t;
    const horiz = Math.hypot(m.x - cx, m.z - cz);
    if (horiz < 0.36 && cy > m.y + 0.05 && cy < m.y + 1.78) { best = i; bestT = t; }
  }
  return best;
}

/** Simulate a volley against a 3-rank line; returns hits. Used by tests + tuning. */
export function volleyHits(range: number, shooters: number, quality: number, rng: () => number, cover = 0): number {
  const targets: ManTarget[] = [];
  const files = 20;
  for (let r = 0; r < 3; r++)
    for (let f = 0; f < files; f++)
      targets.push({ x: (f - files / 2) * 0.75, y: 0, z: range + r * 1.1, alive: true });
  let hits = 0;
  for (let s = 0; s < shooters; s++) {
    if (cover > 0 && rng() < cover) continue; // wall/woods absorb the ball
    const aim = targets[Math.floor(rng() * files)]; // aim at front rank
    const ox = (s % files - files / 2) * 0.75;
    const idx = resolveMusketShot(ox, 1.45, 0, aim.x, 1.05, aim.z, targets, quality, 0, rng);
    if (idx >= 0 && targets[idx].alive) { targets[idx].alive = false; hits++; }
  }
  return hits;
}


// ============================================================ pikes
// Long-spear / pike blocks (docs/changelog/pikes.md audit). Only
// Bannockburn's schiltrons carry weapon:'pike' in the shipped data:
// ~12 ft (3.66 m) spears in dense blocks drilled to advance. The
// reusable model below is formation + cohesion driven, so a future
// justified pike unit (Swiss/Landsknecht era) reuses it by weapon
// alone. A pike is not a better spear everywhere: its points only
// tell frontally, in order, on ground where the block can dress.
// Flank/rear, missiles, rough ground, woods, fast movement and
// turning all strip the advantage - that tradeoff is the mechanic.
export const PIKE_LENGTH_M = 3.66; // 12 ft schiltron spear
export const PIKE_REACH_M = 2.35;  // fighting spacing (movement weaponReach)
export const PIKE_POINT_RANKS = 4; // ranks whose points reach past the front

export type PikeGround = 'open' | 'rough' | 'woods' | 'marsh' | 'mud' | 'crossing';

export function isPikeWeapon(weapon: string | undefined): boolean {
  return weapon === 'pike';
}

/** Map a terrain-bake surface code (terrain-field Surface) + canopy
 *  to the ground class pike cohesion cares about. Codes: 2 plough,
 *  3 mud, 4 marsh, 6 scree, 7 rock, 8 snow, 11 ford, 13/14 water. */
export function pikeGroundFromSurface(surface: number, canopy = 0, hedge = 0): PikeGround {
  if (canopy > 0.3) return 'woods';
  if (hedge > 0) return 'rough';
  if (surface === 3) return 'mud';
  if (surface === 4) return 'marsh';
  if (surface === 11 || surface === 13 || surface === 14) return 'crossing';
  if (surface === 2 || surface === 6 || surface === 7 || surface === 8) return 'rough';
  return 'open';
}

const PIKE_GROUND_COHESION: Record<PikeGround, number> = {
  open: 1, rough: 0.72, woods: 0.52, marsh: 0.62, mud: 0.7, crossing: 0.45,
};
const PIKE_GROUND_SPEED: Record<PikeGround, number> = {
  open: 1, rough: 0.8, woods: 0.64, marsh: 0.72, mud: 0.82, crossing: 0.58,
};

/**
 * Pike-block cohesion 0..1: how dressed the points are right now.
 * Schiltron/line present points; column carries pikes upright and
 * loose order cannot dress them at all. A drilled block advancing
 * at a walk keeps most of its cohesion (the Bannockburn point);
 * running, turning, rough/wooded/wet ground and recent casualties
 * disorder it. Combat tracks turn rate and passes it in.
 */
export function pikeCohesion(opts: {
  formation: string; speed?: number; turnRate?: number;
  ground?: PikeGround; recentCasualtyFrac?: number;
}): number {
  let c = opts.formation === 'schiltron' ? 1
    : opts.formation === 'line' ? 0.92
    : opts.formation === 'shieldwall' ? 0.7
    : opts.formation === 'column' ? 0.42
    : opts.formation === 'loose' ? 0.22 : 0.5;
  const speed = opts.speed ?? 0;
  if (speed > 0.55) c *= Math.max(0.42, 1 - 0.24 * (speed - 0.55));
  const turn = Math.abs(opts.turnRate ?? 0);
  if (turn > 0.05) c *= Math.max(0.45, 1 - 0.5 * turn);
  c *= PIKE_GROUND_COHESION[opts.ground ?? 'open'];
  c *= 1 - Math.min(0.4, (opts.recentCasualtyFrac ?? 0) * 1.6);
  return Math.min(1, Math.max(0.06, c));
}

/** Frontalness of an attack angle (0 = dead ahead, PI = rear) for
 *  pike points: full in the front arc, a fraction on the flank
 *  (files can half-face), almost nothing from behind. */
export function pikeAngleFactor(angle: number): number {
  const a = Math.abs(angle);
  if (a < 0.7) return 1;
  if (a < 1.25) return 0.4;
  if (a < 2.35) return 0.12;
  return 0.05;
}

/**
 * Brace strength 0..1 against a charge arriving at `angle` to the
 * block's facing. Stationary or walking-advance blocks brace;
 * a block caught running/turning does not. This is the number
 * chargeImpact / stall / burst-through consume.
 */
export function pikeBraceStrength(opts: {
  angle: number; cohesion: number; speed?: number;
}): number {
  const speed = opts.speed ?? 0;
  const speedF = speed < 0.55 ? 1 : speed < 1.3 ? 0.82 : 0.42;
  return Math.min(1, Math.max(0,
    opts.cohesion * pikeAngleFactor(opts.angle) * speedF));
}

/**
 * Pike melee power multiplier (replaces the spear x1.6/x0.9 rule
 * for pike units; do not stack both). Vs cavalry frontally in
 * order the points out-reach lance and horse: ~2.05. Vs infantry
 * the kill rate is unremarkable (~1.02 frontal - the push, below,
 * is the infantry weapon); flanked/rear or disordered, a pike is
 * a clumsy long pole and fights worse than a spear.
 */
export function pikeMeleeFactor(opts: {
  enemyMounted: boolean; angle: number; cohesion: number;
}): number {
  const presented = opts.cohesion * pikeAngleFactor(opts.angle);
  return opts.enemyMounted
    ? 0.72 + 1.33 * presented
    : 0.55 + 0.47 * presented;
}

/** Cavalry grinding into presented pike points frontally cannot
 *  get at the men: power multiplier for the mounted attacker.
 *  Flank/rear or a disordered block gives the horse its fight back. */
export function pikeCavGrindFactor(opts: { angle: number; cohesion: number }): number {
  const presented = opts.cohesion * pikeAngleFactor(opts.angle);
  return 1 - 0.48 * presented;
}

/**
 * Push of pike in infantry melee: a dressed block shoves. Frontal
 * cohesive x1.35 on the push distance; flanked or disordered the
 * long shafts lever against their owners and push collapses.
 */
export function pikePushFactor(opts: { angle: number; cohesion: number }): number {
  const presented = opts.cohesion * pikeAngleFactor(opts.angle);
  return 0.6 + 0.75 * presented;
}

/**
 * Missile vulnerability: dense pike blocks are big, slow, lightly
 * shielded targets (Falkirk). Kill-chance multiplier for shot
 * landing in the block; loose order sheds it, a moving block
 * keeps most of it. Cover/terrain still apply before this.
 */
export function pikeMissileFactor(opts: { formation: string; speed?: number }): number {
  if (opts.formation === 'loose') return 1;
  const dense = opts.formation === 'schiltron' || opts.formation === 'line' ? 1.22
    : opts.formation === 'column' ? 1.15 : 1.08;
  return (opts.speed ?? 0) > 0.55 ? dense - 0.08 : dense;
}

/** Advance-speed factor by formation (multiplies def.speed before
 *  the run multiplier in movement). Schiltron keeps its existing
 *  x0.45; a pike line advances at a deliberate walk; column marches
 *  with pikes upright near normal speed. */
export function pikeAdvanceFactor(formation: string): number {
  switch (formation) {
    case 'schiltron': return 0.45;
    case 'line': return 0.58;
    case 'shieldwall': return 0.52;
    case 'column': return 0.95;
    case 'loose': return 0.8;
    default: return 0.7;
  }
}

/** Absolute speed cap (m/s) for a pike block: no running with
 *  levelled points. Column (pikes upright) may hurry. */
export function pikeSpeedCap(formation: string): number {
  switch (formation) {
    case 'schiltron': return 1.25;
    case 'line': return 1.35;
    case 'shieldwall': return 1.2;
    case 'column': return 2.3;
    case 'loose': return 1.9;
    default: return 1.6;
  }
}

/** Extra speed factor on ground that breaks dressing, on top of
 *  the generic terrain factor every unit pays. */
export function pikeGroundSpeedFactor(ground: PikeGround): number {
  return PIKE_GROUND_SPEED[ground];
}

/** Turn rate (rad/s) for a pike block vs 1.05 for ordinary foot:
 *  wheeling 12 ft shafts takes time, and cohesion (above) drops
 *  while it happens. Column turns fastest, points upright. */
export function pikeTurnRate(formation: string): number {
  switch (formation) {
    case 'schiltron': return 0.34;
    case 'line': return 0.42;
    case 'shieldwall': return 0.4;
    case 'column': return 0.8;
    case 'loose': return 0.9;
    default: return 0.55;
  }
}

/** Seconds to wheel through `angle` radians at the pike turn rate. */
export function pikeTurnTime(formation: string, angle: number): number {
  return Math.abs(angle) / pikeTurnRate(formation);
}

/**
 * Disorder target for a pike block (movement's visual disorder +
 * the cohesion read): moving fast, turning, bad ground, flank
 * contact and fresh casualties all disorder pikes more than
 * ordinary foot. 0 = dressed hedge, 1 = mob with long poles.
 */
export function pikeDisorderTarget(opts: {
  formation: string; speed?: number; turnRate?: number;
  ground?: PikeGround; flankContact?: boolean; recentCasualtyFrac?: number;
}): number {
  let d = 1 - pikeCohesion(opts);
  if (opts.flankContact) d = Math.max(d, 0.62);
  if ((opts.recentCasualtyFrac ?? 0) > 0.04) d = Math.max(d, 0.5);
  return Math.min(1, Math.max(0, d));
}

/**
 * Effective depth (ranks) of a formation, mirroring the slot layout in
 * units.computeFormationSlots: an explicit width drag sets the file count
 * for line, other formations have fixed depth. This is what combat passes
 * as defenderRanks - before Dec 22 2026 nothing passed it, so depth had
 * zero effect end-to-end (charge-depth test).
 */
export function formationRanks(opts: {
  men: number; formation: string; width?: number;
  mounted?: boolean; missileFoot?: boolean; weapon?: string;
}): number {
  const men = Math.max(1, opts.men);
  switch (opts.formation) {
    case 'square': case 'schiltron': return 6; // perimeter: deep on every face
    case 'shieldwall': case 'testudo': return 4;
    case 'column': return Math.ceil(men / 6);
    case 'loose': return 2;
    case 'wedge': return Math.ceil(Math.sqrt(men * 1.6));
    default: { // line
      if (opts.width && opts.width > 0) {
        const spacing = opts.mounted ? 1.7 : 0.82;
        const files = Math.min(60, Math.max(6, Math.round(opts.width / spacing)));
        return Math.max(1, Math.ceil(men / files));
      }
      // Pike line dresses 4 ranks deep (points of ranks 1-4 reach).
      return opts.missileFoot || opts.mounted ? 2 : isPikeWeapon(opts.weapon) ? 4 : 3;
    }
  }
}

/** Depth resistance on charge casualties/shock: 2r 0.93, 3r 0.77, 4r 0.61, 6r 0.35. */
export function chargeDepthFactor(ranks: number): number {
  return Math.min(1, Math.max(0.35, 1.25 - 0.16 * ranks));
}

/**
 * Charge burst gate: impact bonus scales with the run-up actually covered
 * at charge speed. Contact within 10 m of starting = weak gallop-in
 * (x0.4); 25 m+ of burst = full. Pull out, reform, re-charge for full.
 */
export function chargeBurstFactor(runUpMeters: number): number {
  if (runUpMeters <= 10) return 0.4;
  if (runUpMeters >= 25) return 1;
  return 0.4 + 0.6 * (runUpMeters - 10) / 15;
}

/**
 * How much a melee push moves the defender. Square-like formations hold
 * their ground against cavalry (push ~0); deep lines resist; thin lines
 * get shoved. 2r 1.0, 3r 0.65, 4r 0.45, 6r 0.25.
 */
export function meleePushFactor(opts: {
  defenderRanks: number; squareLike: boolean; pusherMounted: boolean;
}): number {
  if (opts.squareLike) return opts.pusherMounted ? 0.02 : 0.3;
  const r = opts.defenderRanks;
  const table: [number, number][] = [[1, 1], [2, 1], [3, 0.65], [4, 0.45], [6, 0.25], [8, 0.18]];
  for (let i = 1; i < table.length; i++) {
    if (r <= table[i][0]) {
      const [r0, f0] = table[i - 1], [r1, f1] = table[i];
      return f0 + (f1 - f0) * (r - r0) / (r1 - r0);
    }
  }
  return 0.18;
}

/**
 * How far (m) a charging unit's centre may advance past its impact point
 * before it stalls in the formation. Square ~0, deep lines stall early,
 * thin lines let it plough further. Infinity = burst through.
 */
export function chargeStallAllowance(opts: {
  defenderRanks: number; squareLike: boolean; burstThrough: boolean;
  pikeBraceStrength?: number;
}): number {
  if (opts.burstThrough) return Infinity;
  // Presented pike points stall the horse at the points, not in the ranks.
  const pike = opts.pikeBraceStrength ?? 0;
  if (opts.squareLike) return Math.max(0.08, 0.3 * (1 - 0.75 * pike));
  const r = opts.defenderRanks;
  const base = r <= 2 ? 4 : r <= 3 ? 2.5 : r <= 4 ? 1.5 : 0.8;
  return Math.max(0.1, base * (1 - 0.82 * pike));
}

/**
 * Burst-through: only thin formations split. Needs a mauling impact
 * (>=22% of defenders down, >=15% from the flank) at <=3 ranks; deep or
 * square formations never burst, the cavalry stalls and grinds.
 */
export function chargeBurstThrough(opts: {
  defenderRanks: number; squareLike: boolean; flank: boolean;
  impactCasualties: number; defenderMen: number; bracedSpears?: boolean;
}): boolean {
  if (opts.squareLike || opts.bracedSpears || opts.defenderRanks > 3 || opts.defenderMen <= 0)
    return false;
  const frac = opts.impactCasualties / opts.defenderMen;
  // Cataphract eval: shock cavalry drives through 3-rank swords at
  // ~18% impact loss; braced spears never split.
  return frac >= (opts.flank ? 0.12 : 0.15);
}

/**
 * Lane-local casualty pool: indices of men within halfWidth of the
 * charge axis (through axisX/axisZ along dir), front-most first.
 * >=80% of impact casualties must come from the contacted lane;
 * uncontacted files stand. Caller expands beyond the lane only if
 * the lane holds fewer men than the casualty count.
 */
export function laneCasualtyPool(
  men: { x: number; z: number }[],
  axisX: number, axisZ: number, dirX: number, dirZ: number, halfWidth: number,
): number[] {
  const latX = -dirZ, latZ = dirX;
  return men
    .map((m, i) => ({
      i,
      lat: Math.abs((m.x - axisX) * latX + (m.z - axisZ) * latZ),
      proj: (m.x - axisX) * dirX + (m.z - axisZ) * dirZ,
    }))
    .filter(o => o.lat <= halfWidth)
    .sort((a, b) => a.proj - b.proj)
    .map(o => o.i);
}

/**
 * Cavalry charge impact. momentum ~ men * speed, where speed is the
 * actual ground speed (charge stat enters as a bounded scalar at the
 * call site, not a second multiplier - that saturated every depth at
 * the caps). Square / braced bayonets / a point-blank volley blunt it
 * hard. Returns expected defender casualties and morale shock (0..45).
 */
export function chargeImpact(opts: {
  cavMen: number; speed: number; defenderMen: number;
  square: boolean; flank: boolean; volleyAtPointBlank: boolean; defenderQuality: number;
  rear?: boolean; cohesion?: number; // 0..1 formed-ness of the charge
  defenderRanks?: number; // depth matters (charge-depth test Dec 21 2026)
  burstFactor?: number;   // run-up gate, chargeBurstFactor (default full)
  bracedSpears?: boolean; // stationary spears facing the charge
  defenderAntiCav?: boolean; // spear-armed defender (braced or not)
  defenderPike?: boolean; // long-pike defender (see pikeBraceStrength)
  pikeBraceStrength?: number; // 0..1 presented-points brace, frontal cohesive = 1
  defenderArtillery?: boolean; // gun crew: no ranks, no hedge (cav-arty lane)
  artillerySupport?: number; // 0..1 formed friendly foot covering the guns
}): { casualties: number; moraleShock: number; cavCasualties: number } {
  const momentum = opts.cavMen * Math.max(0, opts.speed - 2.5);
  const crew = !!opts.defenderArtillery;
  const support = crew
    ? Math.min(1, Math.max(0, opts.artillerySupport ?? 0)) : 0;
  // A crew serves its pieces dispersed around the guns: there is no
  // dressed depth to absorb momentum, whatever ranksOf reads off the
  // slot grid. Formed support infantry is the depth instead.
  const ranks = crew ? 1 : (opts.defenderRanks ?? 3);
  let factor = chargeDepthFactor(ranks) * (opts.burstFactor ?? 1) * (0.55 + 0.45 * Math.min(1, Math.max(0, opts.cohesion ?? 1)));
  if (opts.square) factor *= 0.12;
  if (opts.rear && !opts.square) factor *= 2.3;
  else if (opts.flank && !opts.square) factor *= 1.7;
  // Horsemen among the guns sabre men who cannot face them as a body;
  // support foot interposed between horse and crew takes most of the
  // shock instead (and keeps fighting after impact, combat grind).
  if (crew) factor *= 1.55 * (1 - 0.75 * support);
  // A pike block hit in flank/rear is worse off than spearmen: the
  // long shafts cannot be brought round and foul each other.
  if (opts.defenderPike && opts.flank)
    factor *= 1 + 0.25 * (1 - Math.min(1, Math.max(0, opts.pikeBraceStrength ?? 0)));
  if (opts.volleyAtPointBlank) factor *= 0.45;
  factor /= Math.max(0.55, opts.defenderQuality);
  // Braced spears blunt casualties/shock hard but not to zero: the
  // cataphract eval has spears losing ~6% at impact, shock <=10.
  const pikeBrace = opts.defenderPike ? Math.min(1, Math.max(0, opts.pikeBraceStrength ?? 0)) : 0;
  const casFactor = factor * Math.min(opts.bracedSpears ? 0.35 : 1, 1 - 0.78 * pikeBrace);
  // Crew casualty cap is far above formed foot: the whole battery is
  // inside the charge lane, and flank/rear hits men who never saw the
  // horses. Support pulls the cap back toward the foot value.
  const casCap = crew
    ? (opts.rear ? 0.75 : opts.flank ? 0.65 : 0.55) * (1 - 0.45 * support)
    : 0.30;
  const casualties = Math.min(opts.defenderMen * casCap, momentum * 0.055 * casFactor);
  // Frontal shock cap: steady elite foot with a general nearby holds
  // after a mauling (cataphract swords, morale drop 20-30, no rout).
  // Flank/rear shock keeps the higher cap and can rout steady troops.
  // Tuning-longer: formed-foot shock caps down (52/45/34 -> 46/38/28).
  // Issue #72: flank cap 38 -> 35, with the stacking change in
  // moraleTarget, so heavy cavalry in the flank shakes a fresh line
  // regiment without routing it inside 10 s. Rear stays decisive.
  // A crew has no formation to rally on: a full frontal charge that
  // reaches the guns breaks it, flank/rear worse; protected crews
  // keep a foot-like cap through support.
  const shockCap = crew
    ? (opts.rear ? 74 : opts.flank ? 66 : 58) * (1 - 0.35 * support)
    : opts.rear ? 54 : opts.flank ? 35 : 28;
  const moraleShock = Math.min(shockCap,
    (momentum / Math.max(20, opts.defenderMen)) * 7.5 * factor *
    (opts.rear ? 1.35 : opts.flank ? 1.15 : 1) *
    Math.min(opts.bracedSpears ? 0.22 : 1, 1 - 0.90 * pikeBrace));
  // Cavalry cost flips by defender weapon (cataphract eval): shock
  // cavalry rides through swords nearly free (<=3% impact), impales
  // itself on spears, and pays 16% vs square. Depth adds a little.
  // A weak (short run-up) charge still dies, so burstFactor does not
  // soften this side. Braced add-on is applied by the caller.
  const qualityFactor = Math.min(1.25, Math.max(0.8, opts.defenderQuality));
  const depthAdd = Math.min(0.04, Math.max(0, ranks - 2) * 0.01);
  // Frontal cohesive pikes cost the horse most of all (points at
  // chest height before the lance arrives); flanked pikes cost no
  // more than spears - the brace strength carries the angle.
  const cavRate = pikeBrace > 0.45 ? 0.11 + 0.07 * pikeBrace
    : opts.square ? 0.16
    // Crew: rammers and handspikes do not stop horse. The cost is the
    // canister discharge itself (volleyAtPointBlank, pellets already
    // resolved as projectiles) or the support infantry's bayonets.
    : crew ? (opts.volleyAtPointBlank ? 0.08 : 0.006) + 0.10 * support
    : opts.volleyAtPointBlank ? 0.14
    : opts.defenderAntiCav ? 0.05 + depthAdd
    : 0.018 + depthAdd * 0.5;
  const cavCasualties = opts.cavMen * cavRate * qualityFactor;
  return { casualties, moraleShock, cavCasualties };
}

/**
 * Formation disorder after a charge impact (BOE-060). Shock alone is
 * transient: cavalry bursts through a flank, contact ends, and morale
 * drifts back up to a target that never priced the rolled-up files.
 * A flank/rear impact instead leaves the regiment disordered while it
 * redresses - men facing the wrong way, officers down, files collapsed
 * into the charge lane - so its morale target stays low for a window
 * and a steady regiment with a general nearby can still break. The
 * general's aura still applies on top; it speeds recovery after the
 * window, it does not make the flank immune. Frontal impact barely
 * disorders formed foot (they saw it coming and dressed for it);
 * square and braced spears present a face on the threatened side and
 * do not disorder at all. Scaled by impact casualties, so a light or
 * tired flank hit shakes a regiment without breaking it.
 *
 * How hard it bites is set by starting morale alone (Ian, Dec 30):
 * no quality/discipline field. Units already start at their def
 * morale (fyrd 60, light infantry 70, line 80, grenadiers 84,
 * housecarls 88) and that same number is the morale-target base, so
 * one uniform disorder penalty breaks low-morale foot, leaves line
 * infantry wavering on the edge, and disciplined high-morale
 * infantry lasts materially longer - holds with a general nearby
 * where militia runs. The first version's penalty (cap 38) broke
 * every regiment alike; this one is tuned so morale level decides.
 * One formation distinction, not a quality field: loose-order
 * troops (skirmishers) take far less, because there are no dressed
 * ranks to roll up - men scatter and rally as individuals. The
 * casualties and shock still land in full.
 */
export function chargeDisorder(opts: {
  flank: boolean; rear: boolean; square: boolean; bracedSpears: boolean;
  impactCasFrac: number; // defender casualties at impact / defender men
  loose?: boolean; // loose order: no formed ranks to roll up
  defenderMen?: number; // smaller foot regiments are rolled up harder
  defenderMounted?: boolean; // cavalry: no size scaling (see below)
}): { moralePenalty: number; seconds: number } {
  if (opts.square || opts.bracedSpears || opts.impactCasFrac <= 0)
    return { moralePenalty: 0, seconds: 0 };
  const frac = Math.min(0.4, opts.impactCasFrac);
  const pen = opts.loose ? 0.15 : 1, sec = opts.loose ? 0.6 : 1;
  // Same horse mass against a smaller foot regiment disorders more of
  // it: at normal sizes (36 cav vs 32-64 foot) the impact-frac cap
  // alone saturated and flank hits were weaker than staging, while
  // raising the cap broke grenadiers at 60v120. Size scaling
  // separates them. Foot only: cavalry regiments are small by design
  // (36 horse is a full regiment, not a weakened one), and scaling
  // pushed a rear hit on them to 40.6 against the 28 cap - the
  // rolled-up-files model is about dressed foot ranks, not squadrons
  // milling after a melee.
  const size = opts.defenderMounted ? 1
    : Math.min(1.27, Math.max(1, 80 / Math.max(1, opts.defenderMen ?? 80)));
  if (opts.rear) return { moralePenalty: Math.min(28, frac * 140) * size * pen, seconds: 18 * sec };
  // Issue #72: flank cap 27 -> 20 (rear keeps 28): a flank hit
  // disorders, it does not by itself finish a fresh regiment.
  // #103 review: foot staying in the rolled-up files is priced
  // in combat.ts (stronger, longer disorder for a bayonet flank/
  // rear hit), so cavalry burst-through pricing here is unchanged.
  if (opts.flank) return { moralePenalty: Math.min(20, frac * 140) * size * pen, seconds: 22 * sec };
  return { moralePenalty: Math.min(6, frac * 35), seconds: 6 };
}

/**
 * Bayonet charge impact (issue #17). Foot had no charge impact at
 * all - only cavalry did - so a formed regiment charging a shaken
 * or flanked enemy just walked into the melee grind and lost.
 * Historically the bayonet decided by morale before steel: a shaken
 * regiment breaks at contact; a fresh regiment facing the charge
 * stands and fire beats the rush, and a fresh regiment caught in
 * flank/rear is badly shaken but still standing (issue #72 - one
 * flank charge used to break it at once, nearly all men alive;
 * a second hit, or one already shaken, still breaks). So
 * shock is priced by angle, relative men, and defender morale
 * state, casualties stay modest, and formation disorder (above) is
 * reused for the redress window. Square/braced faces present a
 * front on the threatened side and take almost nothing frontally.
 * runUpScale (0..1) keeps a point-blank lunge weak: shock needs a
 * formed run, which is what stops a mindless rush paying.
 */
export function bayonetChargeImpact(opts: {
  attackerMen: number; defenderMen: number;
  flank: boolean; rear: boolean;
  defenderMorale: number; square: boolean; braced: boolean;
  loose?: boolean; runUpScale?: number;
}): { casualties: number; attackerCasualties: number; moraleShock: number } {
  const ratio = Math.min(1.6, Math.max(0.55,
    Math.sqrt(Math.max(1, opts.attackerMen) / Math.max(1, opts.defenderMen))));
  const runUp = Math.min(1, Math.max(0.3, opts.runUpScale ?? 1));
  const faced = opts.square || (opts.braced && !opts.flank && !opts.rear);
  // Issue #72: flank 50 / rear 60 broke a fresh regiment at once
  // once threat and disorder stacked on top. 28/36 left it badly
  // shaken and standing - but then it won the grind and the equal
  // flanking regiment routed instead (#103 review; Ian Jan 1:
  // equal flank should usually win). 31/26 plus the longer
  // disorder window keeps it standing at 20 s and losing after.
  // The shaken multiplier below is what makes a second hit, or a
  // regiment already below 38, still break.
  const baseShock = faced ? 2 : opts.rear ? 26 : opts.flank ? 31 : 6;
  const shaken = opts.defenderMorale < 38 ? 1.7
    : opts.defenderMorale < 55 ? 1.25 : 1;
  const moraleShock = baseShock * ratio * shaken * runUp
    * (opts.loose ? 0.5 : 1);
  const casFrac = (faced ? 0.01 : opts.rear ? 0.11 : opts.flank ? 0.09 : 0.03)
    * ratio * runUp;
  const casualties = opts.defenderMen * casFrac;
  // Attacker pays at the face: frontal into steady foot is the
  // expensive case, flank/rear contact is one-sided.
  const atkFrac = (faced ? 0.05 : opts.rear ? 0.01 : opts.flank ? 0.02 : 0.045)
    * runUp / ratio;
  return { casualties, attackerCasualties: opts.attackerMen * atkFrac,
    moraleShock };
}

// Disorder state per unit, keyed by the unit object (WeakMap, dies
// with the unit; same pattern as morale.ts rout reasons). Combat
// notes it at impact, morale/debug read the decaying penalty: files
// redress over the window, so the penalty fades linearly to zero.
//
// Each hit keeps its own build-up/hold/fade curve and the penalty is
// the MAX over live hits (envelope). Replacing the previous hit -
// even with an equal or stronger one - restarted the 6s build-up
// from zero and cancelled disorder already in force (27 -> 0 on a
// second flank hit at 6s, review Dec 30). With the envelope a new
// hit can only add disorder or extend it, never lower the current
// or coming penalty. Expired hits are pruned on note; charge impacts
// are rare, so the list stays short.
interface DisorderHit { penalty: number; notedAt: number; seconds: number; ramp: number }
const disorderByUnit = new WeakMap<object, DisorderHit[]>();
export function noteChargeDisorder(unit: object, penalty: number,
                                   seconds: number, now: number,
                                   rampSeconds = 6): void {
  if (penalty <= 0 || seconds <= 0) return;
  const live = (disorderByUnit.get(unit) ?? [])
    .filter(d => now - d.notedAt < d.seconds);
  live.push({ penalty, notedAt: now, seconds, ramp: rampSeconds });
  disorderByUnit.set(unit, live);
}
function disorderFade(d: DisorderHit, now: number): number {
  const elapsed = now - d.notedAt;
  const hold = d.seconds * 0.4;
  const left = elapsed <= hold ? 1
    : 1 - (elapsed - hold) / (d.seconds - hold);
  return Math.max(0, left);
}
export function disorderPenaltyAt(unit: object, now: number): number {
  const hits = disorderByUnit.get(unit);
  if (!hits) return 0;
  // Disorder builds as the charge rolls through the files (Ian:
  // full-strength line should last longer than ~6s after contact),
  // holds while officers get files turned, then fades as the
  // formation dresses again.
  let worst = 0;
  for (const d of hits) {
    const ramp = Math.min(1, (now - d.notedAt) / d.ramp);
    worst = Math.max(worst, d.penalty * ramp * disorderFade(d, now));
  }
  return worst;
}

// ============================================================ cavalry vs artillery
// Ian (Dec 24 2026): cavalry that reaches the guns must rapidly kill,
// rout or drive off the crew and silence/capture the battery; loaded
// canister frontally punishes the approach; flank/rear is devastating;
// guns protected by support infantry are the counter. Pure reads here,
// glue (support scan, gun state, toasts) in combat.ts / ai.ts.

export interface ArtillerySupportCandidate {
  men: number; dist: number; // metres from the guns
  formed: boolean; // halted / dressed, not running or milling
  squareLike?: boolean; routing?: boolean;
  artillery?: boolean; mounted?: boolean; morale?: number;
}

/**
 * How well formed friendly foot covers a battery, 0..1. One full
 * infantry unit halted beside the guns (~30 m) is strong cover; the
 * same unit 60 m away or running counts for little, and routers,
 * other guns and cavalry count for nothing - the crew knows the
 * difference between a square at its shoulder and friends in flight.
 */
export function artillerySupportStrength(
  cands: ArtillerySupportCandidate[],
): number {
  let s = 0;
  for (const c of cands) {
    if (c.routing || c.artillery || c.mounted || c.men <= 0) continue;
    const distF = c.dist <= 25 ? 1
      : c.dist >= 70 ? 0 : 1 - (c.dist - 25) / 45;
    if (distF <= 0) continue;
    const menF = Math.min(1.15, c.men / 64);
    const formedF = c.squareLike ? 1.25 : c.formed ? 1 : 0.35;
    const moraleF = Math.min(1, Math.max(0.35, (c.morale ?? 70) / 70));
    s += menF * distF * formedF * moraleF;
  }
  return Math.min(1, s);
}

/**
 * Does the crew abandon its guns at charge impact (rather than stand
 * and be sabred in place)? Unprotected crews break when the impact
 * mauls them or drops morale through the rout floor; flank/rear
 * breaks them sooner. A crew with formed support at its shoulder
 * falls back on the infantry and stands - the guns may fall silent
 * while horse is among them, but the crew is not driven off.
 */
export function crewAbandonRead(opts: {
  impactCasFrac: number; moraleAfter: number;
  flank?: boolean; rear?: boolean; support?: number;
}): { abandon: boolean; reason: string } {
  const support = Math.min(1, Math.max(0, opts.support ?? 0));
  if (support >= 0.55)
    return { abandon: false, reason: 'support infantry covers the guns' };
  if (opts.moraleAfter < 22)
    return { abandon: true, reason: 'crew morale broken at the guns' };
  if (opts.impactCasFrac >= 0.38)
    return { abandon: true, reason: 'crew mauled at the guns' };
  if ((opts.flank || opts.rear) && opts.moraleAfter < 36)
    return { abandon: true, reason: 'hit in flank/rear, crew flees the guns' };
  return { abandon: false, reason: 'crew stands to its guns' };
}

/**
 * AI gun discipline against closing cavalry. A battery that fires
 * round shot at horse 180 m out has spent its one load: with a ~38 s
 * reload the cavalry arrives long before canister can be served.
 * Disciplined guns save the load and fire canister inside effective
 * range, where the cone is dense. Player guns never pass through
 * here - ammunition stays manual (behavior.ts boundary); this is
 * the AI crew chief's choice, and combat.ts applies holdFire only
 * to AI-controlled batteries.
 */
export function canisterDiscipline(opts: {
  range: number; canisterRange: number;
  targetMounted: boolean; closingSpeed: number; // m/s toward the guns
  angleAbs: number; // |bearing to threat - gun facing|, 0..PI
  loaded: boolean; reloadSeconds: number; // full reload of this piece
}): { mode: 'canister' | 'round'; holdFire: boolean; reason: string } {
  if (opts.canisterRange <= 0)
    return { mode: 'round', holdFire: false, reason: 'no canister for this piece' };
  const fireRange = opts.canisterRange * 0.85;
  if (!opts.targetMounted || opts.closingSpeed < 2) {
    // Ordinary target: canister only when it is already close.
    return opts.range < opts.canisterRange * 0.92
      ? { mode: 'canister', holdFire: false, reason: 'target inside canister range' }
      : { mode: 'round', holdFire: false, reason: 'round shot at range' };
  }
  const eta = opts.range / opts.closingSpeed; // seconds to the guns
  // Traverse is slow (0.14 rad/s, behavior.ts artilleryTurnRate):
  // horse on the rear cannot be answered by swinging the pieces -
  // do not hold a load for a shot that will never bear. Flank/rear
  // is where cavalry kills guns; combat.ts enforces the traverse.
  if (eta < opts.angleAbs / 0.14)
    return { mode: 'round', holdFire: false, reason: 'cannot traverse onto closing cavalry in time' };
  if (opts.range <= fireRange)
    return { mode: 'canister', holdFire: false, reason: 'canister at effective range' };
  // Save the load when firing round shot now forfeits the canister
  // discharge: cavalry arrives before the next load is ready.
  if (opts.range <= opts.canisterRange * 1.9
      && eta < opts.reloadSeconds + 4)
    return {
      mode: 'canister', holdFire: opts.loaded,
      reason: 'holding canister for closing cavalry',
    };
  return { mode: 'round', holdFire: false, reason: 'cavalry still distant, round shot' };
}

/**
 * Are the guns silent right now, whatever the reload clock says?
 * Crew driven off, too few men left to serve the pieces, horse
 * among the guns, or the battery captured/spiked. A rallied crew
 * that returns with no enemy near serves again unless captured.
 */
export function gunsSilencedRead(opts: {
  captured: boolean; crewState: string; crewAliveFrac: number;
  enemyMountedDist: number; // nearest enemy horse, Infinity if none
  crewEngagedMounted: boolean;
}): { silenced: boolean; reason: string } {
  if (opts.captured)
    return { silenced: true, reason: 'guns captured' };
  if (opts.crewState === 'destroyed' || opts.crewAliveFrac <= 0)
    return { silenced: true, reason: 'crew destroyed' };
  if (opts.crewState === 'routing')
    return { silenced: true, reason: 'crew driven off' };
  if (opts.crewAliveFrac < 0.25)
    return { silenced: true, reason: 'too few crew left to serve the guns' };
  if (opts.crewEngagedMounted || opts.enemyMountedDist < 18)
    return { silenced: true, reason: 'cavalry among the guns' };
  return { silenced: false, reason: 'guns in action' };
}

/**
 * Capture/spiking: horse left unopposed on the battery with the crew
 * gone and no support to drive it off finishes the job in seconds,
 * not minutes. Protected guns are never captured this way - the
 * support fight decides them.
 */
export function gunCaptureRead(opts: {
  secondsCavOnGuns: number; support: number; crewGone: boolean;
}): { captured: boolean; reason: string } {
  if (!opts.crewGone)
    return { captured: false, reason: 'crew still with the guns' };
  if (opts.support >= 0.4)
    return { captured: false, reason: 'support infantry contests the battery' };
  if (opts.secondsCavOnGuns >= 18)
    return { captured: true, reason: 'cavalry holds the battery, guns spiked/captured' };
  return { captured: false, reason: 'cavalry on the guns, not yet secured' };
}

/**
 * Melee grind multipliers around the pieces. Horsemen sabring a
 * dispersed crew kill far faster than the matched-foot rate; the
 * crew's sidearms barely answer. Foot attackers also overwhelm a
 * crew, less completely. Support infantry is not in this pair - it
 * fights its own contact - but its presence steadies the crew.
 */
export function gunCrewMeleeFactor(opts: {
  attackerMounted: boolean; defenderArtillery: boolean;
  attackerArtillery: boolean; defenderMounted: boolean;
  support?: number;
}): number {
  const support = Math.min(1, Math.max(0, opts.support ?? 0));
  if (opts.defenderArtillery && opts.attackerMounted)
    return 2.3 * (1 - 0.45 * support);
  if (opts.defenderArtillery) return 1.5 * (1 - 0.3 * support);
  if (opts.attackerArtillery && opts.defenderMounted) return 0.3;
  if (opts.attackerArtillery) return 0.55;
  return 1;
}

// ============================================================ melee contact
export type ContactRole = 'fight' | 'support' | 'ready';

/**
 * Who is actually fighting, by rank from the threatened edge (0 = the
 * rank in contact). Front rank fights, second rank thrusts/braces over
 * or between, rear ranks wait and step up as front men fall (slot
 * reassignment promotes them). Loose order dissolves: two ranks fight.
 * Square/schiltron men are all on the perimeter: all fight/brace.
 */
export function contactRole(opts: { rank: number; formation: string; weapon?: string }): ContactRole {
  if (opts.formation === 'square' || opts.formation === 'schiltron') return 'fight';
  if (opts.formation === 'loose') return opts.rank <= 1 ? 'fight' : 'ready';
  // Pike ranks 2-4 present points over/through the front rank.
  if (isPikeWeapon(opts.weapon) && opts.rank < PIKE_POINT_RANKS)
    return opts.rank <= 0 ? 'fight' : 'support';
  if (opts.rank <= 0) return 'fight';
  if (opts.rank === 1) return 'support';
  return 'ready';
}

/**
 * Depth of a man behind the contact edge, in metres. dirX/dirZ is the
 * unit-local direction toward the enemy (frontal enemy = (0,-1) since
 * local +z is rear); maxProj is the largest projection of any man's
 * slot on that direction. Frontal: depth = slotZ. Flank/rear attacks
 * make the threatened files/rear rank the contact rank instead.
 */
export function contactDepth(slotX: number, slotZ: number,
                             dirX: number, dirZ: number, maxProj: number): number {
  return maxProj - (slotX * dirX + slotZ * dirZ);
}

/** Rank index from depth behind the contact edge (gap = rank spacing). */
export function contactRank(depthMeters: number, rankGap = 1.15): number {
  return Math.max(0, Math.round(depthMeters / rankGap));
}

/**
 * Pose for a man in melee, by role and weapon. Only poses the rig has
 * (art.ts): melee overhead chop, thrust point-forward cycle, point
 * weapon-forward brace/parry, aim raised guard for bladed weapons,
 * idle ready sway. Block windows interleave a guard/parry pose between
 * attacks; variant picks the second attack of the weapon's set.
 */
export function meleePoseFor(opts: {
  role: ContactRole; weapon: string; shield: boolean; formation: string;
  enemyMounted?: boolean; braced?: boolean; variant?: boolean; block?: boolean;
}): string {
  const { role, weapon } = opts;
  if (role === 'ready') return opts.formation === 'testudo' ? 'stand' : 'idle';
  const bladed = weapon === 'sword' || weapon === 'falx' || weapon === 'axe' || weapon === 'club';
  if (role === 'support') {
    // Second rank: spears and shieldwall/testudo thrust over the front
    // rank; sword+shield punches/thrusts from behind the scutum; the
    // rest stand weapon-forward ready to step in.
    if (weapon === 'spear' || weapon === 'lance' || weapon === 'pike') return 'thrust';
    if (opts.formation === 'shieldwall' || opts.formation === 'testudo') return 'thrust';
    if (weapon === 'sword' && opts.shield) return 'thrust';
    return bladed ? 'aim' : 'point';
  }
  // fight rank
  if (opts.block) return bladed ? 'aim' : 'point'; // guard / parry
  if (weapon === 'spear' || weapon === 'lance' || weapon === 'pike')
    return opts.braced && opts.enemyMounted ? 'point' : 'thrust'; // brace vs horse, thrust vs foot
  if (weapon === 'sword' && opts.shield) return 'thrust';        // gladius from behind scutum
  if (weapon === 'sword') return opts.variant ? 'thrust' : 'melee'; // cut / thrust set
  return 'melee'; // falx hook, axe/club chop, bayonet/butt stroke, bow clubbed
}

/**
 * Knockdown timeline (seconds since the hit): thrown backward over
 * 0.22 s, down until 0.8 s, back on his feet by 1.6 s. Returns the
 * body pitch in radians (positive = falling backward, away from the
 * blow). Render applies it; the man is out of the fight visually for
 * the duration, which is the charge-impact read.
 */
export function knockdownPitch(t: number): number {
  if (t < 0 || t >= 1.6) return 0;
  if (t < 0.22) return 1.35 * (t / 0.22);
  if (t < 0.8) return 1.35;
  const k = (t - 0.8) / 0.8;
  return 1.35 * (1 - k * k * (3 - 2 * k)); // smoothstep get-up
}

/**
 * Men who can actually strike: front rank plus part of the second.
 * A wide thin line brings more weapons to bear than a deep block of
 * the same strength; depth buys push resistance and staying power
 * (rear ranks fill gaps), not raw kill rate. Square fights with the
 * threatened face only.
 */
export function meleeContactMen(opts: {
  men: number; ranks: number; formation: string; weapon?: string;
}): number {
  const men = Math.max(0, opts.men);
  if (!men) return 0;
  if (opts.formation === 'square' || opts.formation === 'schiltron')
    return Math.min(men, Math.ceil(men / 4) * 1.35);
  const files = men / Math.max(1, opts.ranks);
  // Pike points from ranks 1-4 reach: more weapons bear per file.
  const reach = opts.formation === 'loose' ? 1.7 : isPikeWeapon(opts.weapon) ? 1.9 : 1.35;
  return Math.min(men, Math.max(4, files * reach));
}

/**
 * Loss shock (issue #18): the recent-loss term with a longer
 * memory. recentCas drains a flat 1.1 men/s, so losing 35 of 64
 * men evenly over 30s (~1.2/s) barely registers and pace never
 * mattered - regiments fought on to the last few men, "steady".
 * Loss shock instead accumulates casualties with a ~20s half-life:
 * the same 55% lost in 30s builds ~22 men of shock, spread over
 * 5 minutes only ~4, so quick losses break a regiment where
 * gradual ones leave it wavering but standing. It is a separate
 * accumulator because recentCas is also read by the AI, formation
 * disorder and the under-fire check; its drain is unchanged.
 * State per unit in a WeakMap (dies with the unit, same pattern
 * as charge disorder above); morale.ts notes each tick's casualty
 * delta, morale/debug read the current value.
 */
export function lossShockStep(prev: number, casualtiesDelta: number, dt: number): number {
  return Math.max(0, prev) * Math.pow(0.5, Math.max(0, dt) / 20)
    + Math.max(0, casualtiesDelta);
}
/** Morale-target penalty for accumulated loss shock: scaled by
 *  men still standing (losing men fast hurts more as the regiment
 *  shrinks), capped so shock alone cannot rout a fresh unit. */
export function lossShockPenalty(shock: number, men: number): number {
  return Math.min(28, (Math.max(0, shock) / Math.max(10, men)) * 16);
}
const lossShockByUnit = new WeakMap<object, number>();
export function noteLossShock(unit: object, casualtiesDelta: number, dt: number): void {
  lossShockByUnit.set(unit,
    lossShockStep(lossShockByUnit.get(unit) ?? 0, casualtiesDelta, dt));
}
export function lossShockAt(unit: object): number {
  return lossShockByUnit.get(unit) ?? 0;
}

/** Morale target (0..100) from battlefield conditions; unit morale drifts toward it, shocks subtract instantly. */
export function moraleTarget(opts: {
  base: number; lossFraction: number; recentCasualties: number; men: number;
  /** Long-memory recent losses (lossShockStep): pace of losses,
   *  on top of the flat recentCasualties burst term. */
  lossShock?: number;
  flankThreat: boolean; rearThreat: boolean; nearbyRouting: number;
  generalNear: boolean; generalDead: boolean; fatigue: number; winningMelee: boolean; inSquareVsCav: boolean;
  /** Named terrain morale (Lane F): good ground +4, uphill -4,
   *  caught at crossing -6, pre-clamped by terrain-combat. */
  terrainMorale?: number;
  /** Tiered flank/rear penalties (lane 2d, threat-contact.ts):
   *  full 14/24 only on contact or an incoming charge, small
   *  5/8 for a close unengaged enemy, 0 further off. When given
   *  they override the booleans (which keep meaning full actual
   *  for legacy callers); clamped to the full tier. */
  flankPenalty?: number; rearPenalty?: number;
  /** Formation disorder after a flank/rear charge impact (BOE-060,
   *  chargeDisorder): rolled-up files redress over ~20s, morale
   *  target stays low meanwhile. General aura still adds on top. */
  disorderPenalty?: number;
}): number {
  let m = opts.base;
  // Tuning-longer cascade damping + tiered flank/rear penalties
  // (lane 2d): losses/casualties crater morale but rout needs a
  // second push; full flank/rear only on contact/charge.
  // Issue #18: past ~35% losses the loss term steepens, so a
  // mauled regiment cannot read "steady" at a quarter strength
  // (line 80 at 75% losses: target 12, grenadiers 16, wavering
  // even near the general) while light losses keep the damped
  // tuning-longer numbers exactly. Pace enters via lossShock:
  // 55% lost in 30s routs line infantry, 60% over 5 minutes
  // leaves it wavering at 40% strength (tests/regiment-breaking).
  m -= opts.lossFraction * 48 + Math.max(0, opts.lossFraction - 0.35) * 80;
  const flankPen = opts.flankPenalty !== undefined
    ? Math.max(0, Math.min(14, opts.flankPenalty))
    : opts.flankThreat ? 14 : 0;
  const rearPen = opts.rearPenalty !== undefined
    ? Math.max(0, Math.min(24, opts.rearPenalty))
    : opts.rearThreat ? 24 : 0;
  const threatPen = flankPen + rearPen;
  const disorderPen = Math.max(0, Math.min(64, opts.disorderPenalty ?? 0));
  // Issue #72: one flank/rear hit was priced four times - impact
  // shock, flank/rear threat, formation disorder, and the sudden
  // casualties of the impact itself - and broke a fresh regiment
  // at once with nearly all its men alive. Threat and disorder are
  // the same rolled-up files, so they no longer add in full (the
  // worse counts whole, the other half), and while either is in
  // force the sudden-casualty terms (recent + loss shock, the same
  // losses twice) cap at 16 together. Away from a flank/rear hit
  // nothing changes: quick losses still rout on pace alone
  // (tests/regiment-breaking). A second hit, or a regiment already
  // shaken, still breaks through the impact shock itself.
  const suddenPen = Math.min(26,
      (opts.recentCasualties / Math.max(10, opts.men)) * 110)
    + lossShockPenalty(opts.lossShock ?? 0, opts.men);
  // Threat and disorder are mostly the same rolled-up files: the
  // worse counts whole, the other a quarter (#103 review - half
  // stacking made identical flank hits rout at +16 s or +32 s
  // depending on whether the defender managed to wheel; max-only
  // let a fresh line shrug off heavy cavalry in the rear).
  const combinedPen = Math.max(threatPen, disorderPen)
    + Math.min(threatPen, disorderPen) * 0.25;
  // #103 review: the cap must never outweigh the threat itself -
  // at heavy sudden losses the old form RAISED the target when an
  // enemy appeared on the flank. The discount is now bounded by
  // the combined threat/disorder penalty, so adding either can
  // only hold or lower the target (tests/flank-morale-monotonic).
  m -= Math.max(suddenPen, Math.min(16, suddenPen) + combinedPen);
  m -= Math.min(15, opts.nearbyRouting * 5);
  if (opts.generalNear) m += 10;
  if (opts.generalDead) m -= 16;
  m -= opts.fatigue * 0.14;
  // A rolled-up regiment is not winning its fight in any sense
  // its men can feel (#103 review): the winning-melee lift does
  // not apply while charge disorder is in force.
  if (opts.winningMelee && disorderPen < 15) m += 8;
  if (opts.inSquareVsCav) m += 12;
  m += opts.terrainMorale ?? 0;
  return Math.max(0, Math.min(105, m));
}

/**
 * Winning-melee bonus gate (T2): the unit is actually winning its
 * fight - recent kills ahead of recent casualties by the same +3
 * edge meleeMoraleRead calls 'winning'. Replaces the old circular
 * `engaged && morale > 55`, which paid the bonus for already having
 * morale and withheld it from a low-morale unit fighting well.
 */
export function winningMeleeRead(opts: {
  engaged: boolean; recentKills: number; recentCasualties: number;
}): boolean {
  return opts.engaged && opts.recentKills - opts.recentCasualties >= 3;
}

/** Recent-kills counter step: decays 1.1/s, the same clock as
 *  recentCas, so the exchange compares like with like. */
export function recentKillsStep(prev: number, killsDelta: number, dt: number): number {
  return Math.max(0, prev - dt * 1.1) + Math.max(0, killsDelta);
}

/**
 * Morale drain (per second) on a unit being wrapped: contact centroid
 * on its flank/rear face means men are fighting enemies they cannot
 * face. angle = |centroid direction vs unit facing| (0 frontal,
 * PI rear); contactFraction = contactMen / men. Frontal contact
 * drains nothing - that is the normal grind/morale model. A friendly
 * unit covering the flank prevents the geometry, so no special case.
 */
export function flankPressureRate(angle: number, contactFraction: number): number {
  if (angle <= 1.25 || contactFraction <= 0) return 0;
  const base = angle > 2.35 ? 0.6 : 0.35;
  return base * Math.min(1, contactFraction * 2.5);
}

/**
 * Named morale factor + combat read for the unit panel (Attila eval:
 * "Eager: Charging" -> "Wavering: Casualties sustained", combat
 * winning/even/losing). Pure so HUD can consume without owning the
 * model; combat/morale own the numbers behind it.
 */
export function meleeMoraleRead(opts: {
  state: string; morale: number; lossFraction: number; fatigue: number;
  charging: boolean; generalNear: boolean; flanked: boolean;
  recentCasualties: number; recentKills: number;
}): { label: string; factor: string; combat: 'winning' | 'even' | 'losing' } {
  const exchange = opts.recentKills - opts.recentCasualties;
  const combat = exchange >= 3 ? 'winning' : exchange <= -3 ? 'losing' : 'even';
  const label = opts.state === 'routing' ? (opts.morale < 6 ? 'Shattered' : 'Routing')
    : opts.morale < 38 ? 'Wavering' : opts.morale < 58 ? 'Steady' : 'Eager';
  const factor = opts.flanked ? 'Flanked'
    : opts.lossFraction > 0.35 ? 'Casualties sustained'
    : opts.charging ? 'Charging'
    : opts.fatigue > 55 ? 'Winded'
    : opts.generalNear ? 'General nearby'
    : opts.lossFraction > 0.15 ? 'Casualties sustained'
    : 'In melee';
  return { label, factor, combat };
}

/**
 * Bayonet-hedge grind factor (square eval): cavalry grinding a formed
 * square/schiltron/shieldwall is blunted hard; the square's bayonets
 * vs mounted are the winning side of the exchange. At equal contact
 * men cav-vs-square grind must be <=0.5x square-vs-cav.
 */
export function hedgePowerFactor(opts: {
  attackerMounted: boolean; defenderSquareLike: boolean;
  defenderMounted: boolean; attackerSquareLike: boolean;
}): number {
  if (opts.attackerMounted && opts.defenderSquareLike) return 0.3;
  if (opts.attackerSquareLike && opts.defenderMounted) return 1.8;
  return 1;
}

/** Which square face (0 front, 1 right, 2 rear, 3 left) a bearing hits. */
export function squareFaceIndex(bearing: number, facing: number): number {
  let d = bearing - facing;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  if (Math.abs(d) < Math.PI / 4) return 0;
  if (Math.abs(d) > 3 * Math.PI / 4) return 2;
  return d > 0 ? 1 : 3;
}

/**
 * Named rout explanation (lane O): rank the adverse moraleTarget
 * contributions with the SAME weights moraleTarget applies, so the
 * toast/journal/panel name the factors that actually broke the unit
 * instead of a bare "is routing". Top two, deterministic order
 * (weight desc, then declaration order). Positive factors never named.
 */
export function routReasons(opts: {
  lossFraction: number; recentCasualties: number; men: number;
  /** Long-memory recent losses (issue #18): named with the burst
   *  term as 'sudden casualties', same combined weight moraleTarget
   *  applies. */
  lossShock?: number;
  flankThreat: boolean; rearThreat: boolean; nearbyRouting: number;
  generalDead: boolean; fatigue: number; terrainMorale?: number;
  /** Tiered threat (lane 2d): penalties as moraleTarget consumed
   *  them; hit wording ('hit in the rear' / 'flanked') only when
   *  the hit flags say contact actually happened on that face.
   *  Legacy booleans without penalties still mean full actual. */
  flankPenalty?: number; rearPenalty?: number;
  flankHit?: boolean; rearHit?: boolean;
  flankCharge?: boolean; rearCharge?: boolean;
  /** Formation disorder after flank/rear charge (BOE-060): often the
   *  main cause, so the rout message must be able to name it. */
  disorderPenalty?: number;
}): string[] {
  const rearWeight = opts.rearPenalty !== undefined
    ? Math.max(0, Math.min(24, opts.rearPenalty))
    : opts.rearThreat ? 24 : 0;
  const flankWeight = opts.flankPenalty !== undefined
    ? Math.max(0, Math.min(14, opts.flankPenalty))
    : opts.flankThreat ? 14 : 0;
  const rearHit = opts.rearHit ?? (opts.rearPenalty === undefined && opts.rearThreat);
  const flankHit = opts.flankHit ?? (opts.flankPenalty === undefined && opts.flankThreat);
  const cands: { label: string; weight: number }[] = [
    { label: rearHit ? 'hit in the rear'
        : opts.rearCharge ? 'enemy charging the rear' : 'enemy in the rear',
      weight: rearWeight },
    { label: flankHit ? 'flanked'
        : opts.flankCharge ? 'enemy charging the flank' : 'enemy on the flank',
      // rear already names the wrap; don't double-name the flank
      weight: rearWeight > 0 && flankWeight <= rearWeight ? 0 : flankWeight },
    { label: 'formation disordered', weight: Math.max(0, Math.min(64, opts.disorderPenalty ?? 0)) },
    { label: 'heavy losses',
      weight: opts.lossFraction * 48 + Math.max(0, opts.lossFraction - 0.35) * 80 },
    { label: 'sudden casualties',
      // Same combined cap moraleTarget applies while a flank/rear
      // threat or disorder is in force (issue #72).
      weight: (() => { const sudden = Math.min(26,
          (opts.recentCasualties / Math.max(10, opts.men)) * 110)
        + lossShockPenalty(opts.lossShock ?? 0, opts.men);
        const threat = flankWeight + rearWeight;
        const disorder = Math.max(0, Math.min(64, opts.disorderPenalty ?? 0));
        const combined = Math.max(threat, disorder)
          + Math.min(threat, disorder) * 0.25;
        return Math.max(sudden, Math.min(16, sudden) + combined)
          - combined; })() },
    { label: 'friends routing nearby',
      weight: Math.min(15, opts.nearbyRouting * 5) },
    { label: 'general fallen', weight: opts.generalDead ? 16 : 0 },
    { label: 'exhausted', weight: opts.fatigue * 0.14 },
    { label: 'bad ground', weight: Math.max(0, -(opts.terrainMorale ?? 0)) },
  ];
  return cands.filter(c => c.weight >= 6)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 2).map(c => c.label);
}

/** Why a broken unit rallied (or cannot yet): mirrors morale.ts rally
 *  gate (42s broken, morale > 42, enemy clear or general near,
 *  shattered never). One short named read for toast/panel/journal. */
export function rallyRead(opts: {
  shattered: boolean; routForS: number; morale: number;
  enemyNear: boolean; generalNear: boolean;
}): { canRally: boolean; text: string } {
  if (opts.shattered)
    return { canRally: false, text: 'shattered, will not rally' };
  // Thresholds mirror command.ts rallyReady: under the general's
  // eye a router rallies sooner (24s) and at lower morale (34) than
  // alone (42s / 42). Keep the two in step.
  const neededSeconds = opts.generalNear ? 24 : 42;
  const moraleNeeded = opts.generalNear ? 34 : 42;
  const wait = Math.max(0, Math.ceil(neededSeconds - opts.routForS));
  if (wait > 0)
    return { canRally: false, text: `broken, rally possible in ${wait}s if left alone` };
  if (opts.morale <= moraleNeeded)
    return { canRally: false, text: 'broken, morale still too low to rally' };
  if (opts.enemyNear && !opts.generalNear)
    return { canRally: false, text: 'broken, enemy too close to rally' };
  return { canRally: true,
    text: opts.generalNear ? 'rallying around the general'
      : 'rallying once clear of the enemy' };
}

// ============================================================ synced reactive combat
// Ian, Dec 23 2026 (matched-combat article): NOT historical two-sided
// locked animations. Warhammer-style synced reactive model: ONE strike
// animation, MULTIPLE defender reactions (block / flinch / stagger /
// knockdown / death), paired by proximity and a shared cycle clock so
// the reaction lands on the strike frame. Matched (sync-kill) animation
// is reserved for major kills only - general/hero deaths and charge
// impacts - never routine grind casualties, and it never locks movement.
export type StrikeReaction = 'block' | 'flinch' | 'stagger' | 'knockdown' | 'death';
export interface StrikeCycle {
  phase: number;        // 0..1 through windup -> strike -> recover
  cycle: number;        // integer cycle index (reaction seed)
  striking: boolean;    // weapon is in its contact window now
  reaction: StrikeReaction;
  reactionPhase: number; // 0..1 through the reaction, 0 before strike lands
}
/** Deterministic 0..1 hash for pair/cycle seeds (no sim RNG: render only). */
export function strikeHash(seed: number): number {
  const v = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
}
/**
 * Reaction to one strike. Shield/braced/spear-hedge defenders block far
 * more; a mounted charge strike knocks men down instead of being blocked;
 * death is only chosen when the sim already killed the man (lethal=true) -
 * animation never decides casualties.
 */
export function strikeReaction(opts: {
  seed: number; shield?: boolean; braced?: boolean; attackerMounted?: boolean;
  attackerCharging?: boolean; lethal?: boolean; majorKill?: boolean;
}): StrikeReaction {
  if (opts.lethal) return 'death';
  const h = strikeHash(opts.seed);
  const blockP = opts.attackerCharging ? 0.08
    : 0.22 + (opts.shield ? 0.3 : 0) + (opts.braced ? 0.22 : 0);
  if (h < blockP) return 'block';
  const knockP = opts.attackerCharging ? 0.42 : opts.attackerMounted ? 0.18 : 0.05;
  if (h < blockP + knockP) return 'knockdown';
  if (h < blockP + knockP + 0.22) return 'stagger';
  return 'flinch';
}
/**
 * Shared strike clock for an attacker/defender pair. contactAt anchors the
 * first cycle so contact itself is a strike (phase starts in the strike
 * window - charges animate THROUGH contact with an immediate block/attack,
 * no idle beat), then cycles at a per-pair period with jitter.
 */
export function strikeCycle(opts: {
  pairSeed: number; time: number; contactAt: number;
  shield?: boolean; braced?: boolean; attackerMounted?: boolean;
  attackerCharging?: boolean; lethal?: boolean;
}): StrikeCycle {
  const period = 1.55 + strikeHash(opts.pairSeed * 3.7) * 0.9; // 1.55-2.45 s
  const age = Math.max(0, opts.time - opts.contactAt);
  // Start at phase 0.42 (strike window opens 0.38) so first contact strikes.
  const total = age / period + 0.42;
  const cycle = Math.floor(total);
  const phase = total - cycle;
  const striking = phase >= 0.38 && phase <= 0.58;
  const reactionPhase = phase < 0.42 ? 0
    : Math.min(1, (phase - 0.42) / 0.38);
  return {
    phase, cycle, striking, reactionPhase,
    reaction: strikeReaction({
      seed: opts.pairSeed * 91.7 + cycle * 17.3,
      shield: opts.shield, braced: opts.braced,
      attackerMounted: opts.attackerMounted,
      attackerCharging: opts.attackerCharging && cycle === 0,
      lethal: opts.lethal,
    }),
  };
}
/** Matched sync-kill animation gate: major kills only. */
export function matchedKillAnimation(opts: {
  victimGeneral?: boolean; chargeImpact?: boolean; casualtyJump?: number;
}): boolean {
  return !!opts.victimGeneral || (!!opts.chargeImpact && (opts.casualtyJump ?? 0) >= 6);
}


// ============================================================ charge spec
// Ian, Dec 23 2026 (chat spec): 60 cav vs 120 foot - rear routs in ~10 s,
// flank heavy often routs, front steady costly+uncertain, square cavalry
// loses. Gaits/cohesion/turn cap/15 m lock/swept collision/momentum
// spend/knockdowns/ripple morale/pre-break/refusal/bonus fade/withdrawal
// reform/run-up feel. Pure model; movement/combat integrate it.
export type ChargeGait = 'walk' | 'trot' | 'canter' | 'gallop' | 'charge';
// Gait bands on actual ground speed (lane N cav-speed, Dec 24 2026):
// def.speed is the canter (4.6 heavy .. 5.8 light), run x2.12 is the
// gallop (9.8..12.3). Bands sit between those clusters so canter
// approach and gallop charge read as different gaits, not one blur.
export function chargeGait(speed: number, distToTarget: number,
                           locked: boolean): ChargeGait {
  if (locked || (speed > 7.0 && distToTarget < 45)) return 'charge';
  if (speed > 7.0) return 'gallop';
  if (speed > 3.6) return 'canter';
  if (speed > 1.9) return 'trot';
  return 'walk';
}
/** Heading rate cap (rad/s): a galloping squadron cannot pivot.
 *  Gallop cap 0.42 at ~10.8 m/s keeps the old turn radius (~26 m vs
 *  24 m at 8.3/0.34) while the heading itself comes round faster. */
export function chargeTurnCap(speed: number, mounted: boolean): number {
  if (!mounted) return 1.05;
  if (speed > 7.0) return 0.42;
  if (speed > 3.6) return 0.65;
  if (speed > 1.9) return 1.0;
  return 1.5;
}
/** Effective speed fed to chargeImpact. Ground gallop rose x1.31
 *  (run 1.62 -> 2.12, lane N) for TW feel; impact momentum
 *  (men x (speed-2.5)) must NOT rise with it or every charge-lab
 *  acceptance number moves. Compressing the excess over 2.5 by
 *  0.69 maps new gallop back onto the old impact speed per type
 *  (heavy 9.8->7.5, typical 10.8->8.2, light 12.3->9.3), so charge
 *  balance is preserved while the approach is faster. A canter
 *  charge (5.1 -> 4.3) is deliberately weaker: gallop or don't. */
export function chargeImpactSpeed(groundSpeed: number): number {
  return 2.5 + Math.max(0, groundSpeed - 2.5) * 0.69;
}
/** Cohesion 0..1 from disorder accumulated by fast turning / ground. */
export function chargeCohesion(disorder: number): number {
  return Math.min(1, Math.max(0.25, 1 - disorder));
}
/** Swept segment vs oriented box (defender footprint): a fast unit
 *  cannot tunnel through a thin line between ticks. Local frame:
 *  box centre cx/cz, facing, half width/depth. Returns entry t 0..1. */
export function sweptChargeEntry(x0: number, z0: number, x1: number, z1: number,
    cx: number, cz: number, facing: number, halfW: number, halfD: number): number {
  const sin = Math.sin(facing), cos = Math.cos(facing);
  const loc = (x: number, z: number) => {
    const dx = x - cx, dz = z - cz;
    return { lx: dx * cos - dz * sin, lz: dx * sin + dz * cos };
  };
  const a = loc(x0, z0), b = loc(x1, z1);
  let t0 = 0, t1 = 1;
  for (const [p, q, h] of [[a.lx, b.lx, halfW], [a.lz, b.lz, halfD]] as const) {
    const d = q - p;
    if (Math.abs(d) < 1e-9) { if (Math.abs(p) > h) return -1; continue; }
    let ta = (-h - p) / d, tb = (h - p) / d;
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
    if (t0 > t1) return -1;
  }
  return t0;
}
/** Momentum spend: each rank/knockdown/casualty consumes momentum;
 *  what remains decides penetration ranks and residual speed. */
export function momentumSpend(opts: {
  momentum: number; defenderRanks: number; squareLike: boolean;
  bracedSpears?: boolean; casualties: number; knockdowns: number;
}): { penetrationRanks: number; residual: number; spent: number } {
  const perRank = opts.squareLike ? 900 : opts.bracedSpears ? 520
    : 150 + opts.defenderRanks * 55;
  let remaining = opts.momentum - opts.casualties * 6 - opts.knockdowns * 3;
  let ranks = 0;
  while (remaining > perRank && ranks < opts.defenderRanks + 1) {
    remaining -= perRank; ranks++;
  }
  return { penetrationRanks: ranks, residual: Math.max(0, remaining),
           spent: opts.momentum - Math.max(0, remaining) };
}
/** Knockdowns at impact: men thrown down beyond the dead (they get up;
 *  render reaction + temporary contact loss). Square/spears: few. */
export function chargeKnockdowns(opts: {
  casualties: number; defenderMen: number; squareLike: boolean;
  bracedSpears?: boolean; flank?: boolean; rear?: boolean;
}): number {
  const rate = opts.squareLike ? 0.15 : opts.bracedSpears ? 0.3
    : opts.rear ? 1.5 : opts.flank ? 1.2 : 0.9;
  return Math.min(opts.defenderMen * 0.22, opts.casualties * rate);
}
/** Ripple morale: neighbours of a charged unit take scaled shock;
 *  wavering neighbours can pre-break before the cavalry reaches them. */
export function moraleRippleShock(opts: {
  shock: number; distance: number; defenderRouted: boolean;
}): number {
  if (opts.distance > 90) return 0;
  const fall = Math.max(0, 1 - opts.distance / 90);
  // Tuning-longer: ripple damped (0.38 -> 0.26, routed x1.6 -> x1.35)
  // so one broken unit wavers its neighbours instead of pre-breaking
  // the whole line before contact.
  return opts.shock * 0.26 * fall * fall * (opts.defenderRouted ? 1.35 : 1);
}
/** Horse refusal: steady square / braced hedge / stakes check the
 *  charge unless the defender is wavering or the cavalry is elite-led.
 *  Deterministic in seed so lab cells are reproducible. */
export function chargeRefusal(opts: {
  squareLike: boolean; bracedSpears?: boolean; stakes?: boolean;
  defenderMorale: number; cavQuality: number; seed: number;
}): boolean {
  if (opts.defenderMorale < 42) return false; // wavering: horses go in
  let p = opts.squareLike ? 0.55 : opts.bracedSpears ? 0.35 : opts.stakes ? 0.45 : 0;
  p *= Math.min(1.15, Math.max(0.55, 1.25 - opts.cavQuality * 0.35));
  p *= Math.min(1.2, Math.max(0.6, opts.defenderMorale / 75));
  return strikeHash(opts.seed * 13.7) < p;
}
/** Bonus fade / withdrawal reform: after contact the charge bonus is
 *  spent; it only returns after pulling clear and re-forming, then a
 *  fresh run-up (chargeBurstFactor) rebuilds it. */
export function chargeBonusFade(opts: {
  secondsSinceContact: number; distanceClear: number; reformed: boolean;
}): number {
  if (opts.secondsSinceContact < 4) return 0.25;
  if (!opts.reformed || opts.distanceClear < 25) return 0.45;
  return Math.min(1, 0.45 + (opts.secondsSinceContact - 4) / 14);
}
