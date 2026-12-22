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

/**
 * Effective depth (ranks) of a formation, mirroring the slot layout in
 * units.computeFormationSlots: an explicit width drag sets the file count
 * for line, other formations have fixed depth. This is what combat passes
 * as defenderRanks - before Dec 22 2026 nothing passed it, so depth had
 * zero effect end-to-end (charge-depth test).
 */
export function formationRanks(opts: {
  men: number; formation: string; width?: number;
  mounted?: boolean; missileFoot?: boolean;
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
      return opts.missileFoot || opts.mounted ? 2 : 3;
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
}): number {
  if (opts.burstThrough) return Infinity;
  if (opts.squareLike) return 0.3;
  const r = opts.defenderRanks;
  if (r <= 2) return 4;
  if (r <= 3) return 2.5;
  if (r <= 4) return 1.5;
  return 0.8;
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
  defenderRanks?: number; // depth matters (charge-depth test Dec 21 2026)
  burstFactor?: number;   // run-up gate, chargeBurstFactor (default full)
  bracedSpears?: boolean; // stationary spears facing the charge
  defenderAntiCav?: boolean; // spear-armed defender (braced or not)
}): { casualties: number; moraleShock: number; cavCasualties: number } {
  const momentum = opts.cavMen * Math.max(0, opts.speed - 2.5);
  const ranks = opts.defenderRanks ?? 3;
  let factor = chargeDepthFactor(ranks) * (opts.burstFactor ?? 1);
  if (opts.square) factor *= 0.12;
  if (opts.flank && !opts.square) factor *= 1.7;
  if (opts.volleyAtPointBlank) factor *= 0.45;
  factor /= Math.max(0.55, opts.defenderQuality);
  // Braced spears blunt casualties/shock hard but not to zero: the
  // cataphract eval has spears losing ~6% at impact, shock <=10.
  const casFactor = factor * (opts.bracedSpears ? 0.35 : 1);
  const casualties = Math.min(opts.defenderMen * 0.30, momentum * 0.055 * casFactor);
  // Frontal shock cap: steady elite foot with a general nearby holds
  // after a mauling (cataphract swords, morale drop 20-30, no rout).
  // Flank/rear shock keeps the higher cap and can rout steady troops.
  const shockCap = opts.flank ? 45 : 34;
  const moraleShock = Math.min(shockCap,
    (momentum / Math.max(20, opts.defenderMen)) * 9 * factor *
    (opts.bracedSpears ? 0.3 : 1));
  // Cavalry cost flips by defender weapon (cataphract eval): shock
  // cavalry rides through swords nearly free (<=3% impact), impales
  // itself on spears, and pays 16% vs square. Depth adds a little.
  // A weak (short run-up) charge still dies, so burstFactor does not
  // soften this side. Braced add-on is applied by the caller.
  const qualityFactor = Math.min(1.25, Math.max(0.8, opts.defenderQuality));
  const depthAdd = Math.min(0.04, Math.max(0, ranks - 2) * 0.01);
  const cavRate = opts.square ? 0.16
    : opts.volleyAtPointBlank ? 0.14
    : opts.defenderAntiCav ? 0.05 + depthAdd
    : 0.018 + depthAdd * 0.5;
  const cavCasualties = opts.cavMen * cavRate * qualityFactor;
  return { casualties, moraleShock, cavCasualties };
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
export function contactRole(opts: { rank: number; formation: string }): ContactRole {
  if (opts.formation === 'square' || opts.formation === 'schiltron') return 'fight';
  if (opts.formation === 'loose') return opts.rank <= 1 ? 'fight' : 'ready';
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
    if (weapon === 'spear' || weapon === 'lance') return 'thrust';
    if (opts.formation === 'shieldwall' || opts.formation === 'testudo') return 'thrust';
    if (weapon === 'sword' && opts.shield) return 'thrust';
    return bladed ? 'aim' : 'point';
  }
  // fight rank
  if (opts.block) return bladed ? 'aim' : 'point'; // guard / parry
  if (weapon === 'spear' || weapon === 'lance')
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
  men: number; ranks: number; formation: string;
}): number {
  const men = Math.max(0, opts.men);
  if (!men) return 0;
  if (opts.formation === 'square' || opts.formation === 'schiltron')
    return Math.min(men, Math.ceil(men / 4) * 1.35);
  const files = men / Math.max(1, opts.ranks);
  const reach = opts.formation === 'loose' ? 1.7 : 1.35;
  return Math.min(men, Math.max(4, files * reach));
}

/** Morale target (0..100) from battlefield conditions; unit morale drifts toward it, shocks subtract instantly. */
export function moraleTarget(opts: {
  base: number; lossFraction: number; recentCasualties: number; men: number;
  flankThreat: boolean; rearThreat: boolean; nearbyRouting: number;
  generalNear: boolean; generalDead: boolean; fatigue: number; winningMelee: boolean; inSquareVsCav: boolean;
  /** Named terrain morale (Lane F): good ground +4, uphill -4,
   *  caught at crossing -6, pre-clamped by terrain-combat. */
  terrainMorale?: number;
}): number {
  let m = opts.base;
  m -= opts.lossFraction * 55;
  m -= Math.min(35, (opts.recentCasualties / Math.max(10, opts.men)) * 160);
  if (opts.flankThreat) m -= 14;
  if (opts.rearThreat) m -= 24;
  m -= Math.min(24, opts.nearbyRouting * 9);
  if (opts.generalNear) m += 10;
  if (opts.generalDead) m -= 16;
  m -= opts.fatigue * 0.18;
  if (opts.winningMelee) m += 8;
  if (opts.inSquareVsCav) m += 12;
  m += opts.terrainMorale ?? 0;
  return Math.max(0, Math.min(105, m));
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
