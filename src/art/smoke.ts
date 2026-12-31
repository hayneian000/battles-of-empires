// Black-powder smoke for battles-of-empires, in two halves:
//  - SmokeBank (this file) is the bank the BATTLE sees. densityAt() feeds
//    musket accuracy, so its numbers are gameplay: changing one changes
//    battle results.
//  - PowderFx (powder-fx.ts) is what the PLAYER sees: smoke, muzzle flash,
//    flames and sparks in one draw call. Change looks there.
//
// Bank particles are ANALYTIC, not integrated: each stores birth, life,
// origin, initial velocity and growth, and its position is evaluated in
// closed form, so the same shots always give the same density.
//
// Era tuning (black powder is the point; footage gap #8):
//  - 1700s musket volley: a SMALL puff per man along the front rank (combat
//    emits at each shooter's muzzle, not a few fat emitters), puffs merge
//    into one continuous bank, life 8-12s, dense for ~2s then thinning.
//    No blob spheres: density comes from overlap along the line, not from
//    a few fat emitters (see musketShot for the size/alpha numbers).
//  - 1877 breech-loader: fewer, thinner puffs, life 3-5.5s (smaller
//    charges, still black powder - not smokeless).
//  - Cannon: one expanding cloud, life 6-11s, drifts and lingers.
// One wind per battle (direction picked when the bank is constructed,
// fixed for every particle all battle) advects the bank sideways;
// buoyancy lifts it slowly as it thins. The drawn smoke uses the same
// shots, muzzles and wind.
import * as THREE from 'three';
import { FIXED_DT, getInterpAlpha } from '../contracts/timestep.ts';
import { mulberry32 } from './geo.ts';
import { PowderFx } from './powder-fx.ts';

export interface SmokeBurstOpts {
  count: number;
  /** initial velocity along firing direction, units/s */
  speed: number;
  /** random velocity spread, units/s */
  spread: number;
  /** particle lifetime range, seconds */
  life: [number, number];
  /** sprite size at birth / at death, world units */
  size: [number, number];
  /** peak per-particle opacity */
  alpha: number;
  /** 0 = bright white, 1 = dark grey */
  shade: number;
  seed?: number;
}

interface Particle {
  birth: number; life: number;
  ox: number; oy: number; oz: number;
  vx: number; vy: number; vz: number;
  size0: number; size1: number;
  alpha: number; shade: number;
}

/** Alpha envelope of a bank particle: fast fade-in, a
 *  dense plateau while the bank is fresh, then a long thinning tail.
 *  f = age/life. At f=0.5 the bank is at ~45% of peak, f=0.75 ~16%. */
function alphaFactor(age: number, f: number): number {
  const fadeIn = Math.min(1, age / 0.12);
  const thin = f < 0.15 ? 1 : Math.pow(1 - (f - 0.15) / 0.85, 1.5);
  return fadeIn * thin;
}

/** Wind displacement factor: the jet dominates at birth, wind takes over
 *  over ~2.5s, then drift is linear at wind speed (no quadratic runaway
 *  carrying a 10s-old bank 9m+ downwind). At age 10 the factor is ~7.6,
 *  so a 0.7 u/s wind has moved the bank ~5.3m. */
function windFactor(age: number): number {
  const tau = 2.5;
  return age - tau * (1 - Math.exp(-age / tau));
}

/** Wind for a battle seed (BOE-142): prevailing wind toward +x/+z, swung
 *  +-50deg and 0.55-0.85 u/s. A pure function of the seed, because
 *  densityAt() feeds musket accuracy: the same seed must give the same
 *  battle no matter how many battles ran earlier in the session. */
export function smokeWindForSeed(seed: number): { x: number; z: number } {
  const rng = mulberry32((seed >>> 0) ^ 0x5eed);
  const ang = Math.atan2(0.4, 1) + (rng() - 0.5) * 1.75;
  const spd = 0.55 + rng() * 0.3;
  return { x: Math.cos(ang) * spd, z: Math.sin(ang) * spd };
}

export class SmokeBank {
  /** The drawn effect; add `points` to the scene. */
  readonly fx: PowderFx;
  readonly points: THREE.Object3D;
  readonly capacity: number;
  private particles: Particle[] = [];
  private cursor = 0;
  /** wind, units/s: one direction for the whole battle (every volley,
   *  both sides, drifts the same way), varied battle to battle. */
  wind: THREE.Vector3;
  spawnedTotal = 0;
  private scratchDir = new THREE.Vector3();
  private scratchPos = { x: 0, y: 0, z: 0 };

  constructor(capacity = 1800, seed = 0) {
    this.capacity = capacity;
    // Wind from the battle seed (BOE-142), not a construction serial:
    // startBattle passes its seed, so a same-seed rematch drifts the
    // same way even after several battles in one session.
    const w = smokeWindForSeed(seed);
    this.wind = new THREE.Vector3(w.x, 0, w.z);
    for (let i = 0; i < capacity; i++) {
      this.particles.push({
        birth: -1e9, life: 1, ox: 0, oy: -50, oz: 0,
        vx: 0, vy: 0, vz: 0, size0: 1, size1: 2, alpha: 0, shade: 0,
      });
    }
    this.fx = new PowderFx(this.wind, seed);
    this.points = this.fx.mesh;
  }

  /** Schedule a burst at absolute time `birth` from `origin` toward `dir`. */
  burst(birth: number, origin: THREE.Vector3, dir: THREE.Vector3, o: SmokeBurstOpts) {
    const rng = mulberry32(o.seed ?? (12345 + this.spawnedTotal * 7919));
    const d = this.scratchDir.copy(dir).normalize(); // was clone() per shooter
    for (let n = 0; n < o.count; n++) {
      const p = this.particles[this.cursor];
      this.cursor = (this.cursor + 1) % this.capacity;
      this.spawnedTotal++;
      p.birth = birth + rng() * 0.09;
      p.life = o.life[0] + rng() * (o.life[1] - o.life[0]);
      // tight origin jitter: the puff starts at THIS man's muzzle, so the
      // bank's continuity comes from the rank, not from fat emitters
      p.ox = origin.x + (rng() - 0.5) * 0.22;
      p.oy = origin.y + (rng() - 0.5) * 0.18;
      p.oz = origin.z + (rng() - 0.5) * 0.22;
      const sp = o.speed * (0.55 + rng() * 0.8);
      p.vx = d.x * sp + (rng() - 0.5) * o.spread;
      p.vy = d.y * sp + rng() * o.spread * 0.55;
      p.vz = d.z * sp + (rng() - 0.5) * o.spread;
      p.size0 = o.size[0] * (0.7 + rng() * 0.6);
      p.size1 = o.size[1] * (0.75 + rng() * 0.6);
      p.alpha = o.alpha * (0.65 + rng() * 0.6);
      p.shade = Math.min(1, Math.max(0, o.shade + (rng() - 0.5) * 0.35));
    }
  }

  // ---- era presets (per MAN: combat calls these once per shooter) -------
  /** One 1700s musket shot. Life 8-12s per footage. */
  musketShot(birth: number, muzzle: THREE.Vector3, dir: THREE.Vector3, seed?: number) {
    this.burst(birth, muzzle, dir, {
      count: 4, speed: 2.6, spread: 0.55, life: [8, 12],
      size: [1.1, 4.2], alpha: 0.62, shade: 0.12, seed,
    });
    this.fx.smallArm(birth, muzzle, dir, 1);
  }

  /** One 1877 breech-loader shot: visibly thinner and shorter-lived. */
  rifleShot1877(birth: number, muzzle: THREE.Vector3, dir: THREE.Vector3, seed?: number) {
    this.burst(birth, muzzle, dir, {
      count: 3, speed: 2.3, spread: 0.45, life: [3, 5.5],
      size: [0.8, 2.6], alpha: 0.45, shade: 0.2, seed,
    });
    this.fx.smallArm(birth, muzzle, dir, .7);
  }

  /** One cannon shot: expanding cloud that drifts and hangs. */
  cannonShot(birth: number, muzzle: THREE.Vector3, dir: THREE.Vector3, seed?: number) {
    this.burst(birth, muzzle, dir, {
      count: 100, speed: 6.0, spread: 2.2, life: [6, 11],
      size: [1.8, 7.0], alpha: 0.58, shade: 0.22, seed,
    });
    this.fx.cannon(birth, muzzle, dir);
  }

  /** Closed-form particle position at age . */
  private particlePos(p: Particle, age: number, out: { x: number; y: number; z: number }) {
    const dragK = 0.55; // initial jet decays with this rate
    const jet = (1 - Math.exp(-dragK * age)) / dragK;  // damped initial velocity
    const windT = windFactor(age);                     // wind takes over as jet dies
    out.x = p.ox + p.vx * jet + this.wind.x * windT;
    out.y = p.oy + p.vy * jet + 0.10 * Math.pow(age, 1.25); // buoyancy: ~1.8m by 10s
    out.z = p.oz + p.vz * jet + this.wind.z * windT;
  }

  /** Draw the smoke at battle time t. The battle steps 20 times a second;
   *  drawing between steps keeps a 0.1s muzzle flash smooth. */
  update(t: number) {
    this.fx.update(t - (1 - getInterpAlpha()) * FIXED_DT);
  }

  /** How obscured is a point at time t? Sum of particle coverage there.
   *  ~0 clear, ~1 hazy, >2.5 effectively blind. Gameplay hook: feed this
   *  into spotting/accuracy so lines that keep volleying blind themselves. */
  densityAt(point: THREE.Vector3, t: number): number {
    let sum = 0;
    const tmp = this.scratchPos;
    for (const p of this.particles) {
      const age = t - p.birth;
      if (age < 0 || age > p.life) continue;
      this.particlePos(p, age, tmp);
      const f = age / p.life;
      const r = (p.size0 + (p.size1 - p.size0) * Math.pow(f, 0.35)) * 0.5;
      const d2 = (tmp.x - point.x) ** 2 + (tmp.y - point.y) ** 2 + (tmp.z - point.z) ** 2;
      sum += p.alpha * alphaFactor(age, f) * Math.exp(-d2 / (r * r + 0.01));
    }
    return sum;
  }

  aliveCount(t: number): number {
    let n = 0;
    for (const p of this.particles) if (t >= p.birth && t <= p.birth + p.life) n++;
    return n;
  }
}
