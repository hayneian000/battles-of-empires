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
 * Cavalry charge impact. momentum ~ men * speed. Square / braced bayonets /
 * a point-blank volley blunt it hard. Returns expected defender casualties
 * and morale shock (0..60).
 */
export function chargeImpact(opts: {
  cavMen: number; speed: number; defenderMen: number;
  square: boolean; flank: boolean; volleyAtPointBlank: boolean; defenderQuality: number;
  defenderRanks?: number; // depth matters (charge-depth test Dec 21 2026)
}): { casualties: number; moraleShock: number; cavCasualties: number } {
  const momentum = opts.cavMen * Math.max(0, opts.speed - 2.5);
  const ranks = opts.defenderRanks ?? 3;
  // 2 ranks 0.93, 3 -> 0.77, 4 -> 0.61, 6 -> 0.35: deep lines absorb charges
  const depthFactor = Math.min(1, Math.max(0.35, 1.25 - 0.16 * ranks));
  let factor = depthFactor;
  if (opts.square) factor *= 0.12;
  if (opts.flank && !opts.square) factor *= 1.7;
  if (opts.volleyAtPointBlank) factor *= 0.45;
  factor /= opts.defenderQuality;
  const casualties = Math.min(opts.defenderMen * 0.30, momentum * 0.055 * factor);
  const moraleShock = Math.min(45, (momentum / Math.max(20, opts.defenderMen)) * 9 * factor);
  const cavCasualties = opts.square
    ? opts.cavMen * 0.16
    : opts.cavMen * (opts.volleyAtPointBlank ? 0.14
      : 0.05 + Math.min(0.07, Math.max(0, ranks - 2) * 0.018)) * opts.defenderQuality;
  return { casualties, moraleShock, cavCasualties };
}

/** Morale target (0..100) from battlefield conditions; unit morale drifts toward it, shocks subtract instantly. */
export function moraleTarget(opts: {
  base: number; lossFraction: number; recentCasualties: number; men: number;
  flankThreat: boolean; rearThreat: boolean; nearbyRouting: number;
  generalNear: boolean; generalDead: boolean; fatigue: number; winningMelee: boolean; inSquareVsCav: boolean;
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
  return Math.max(0, Math.min(105, m));
}
