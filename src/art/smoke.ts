// Black-powder smoke for battles-of-empires (round 2: Ian asked for more
// smoke during shooting). One pooled THREE.Points system = ONE draw call for
// every volley and cannon on the field.
//
// Particles are ANALYTIC, not integrated: each particle stores birth, life,
// origin, initial velocity and growth, and update(t) evaluates its position
// in closed form. That makes the showcase deterministic under frame-stepped
// capture (frame(t) always renders the same bank) and makes the game
// integration trivial: schedule bursts at shot times, call update(battleTime).
//
// Era tuning (black powder is the point):
//  - 1700s musket volley: dense white-grey bank, life 5-8s, builds up over
//    2-3 volleys until the line is firing through its own cloud.
//  - 1877 breech-loader: ~40% of the particles, thinner, life 2.5-4s
//    (smaller charges, still black powder - not smokeless).
//  - Cannon: one big fast-expanding ball, life 7-11s, drifts and lingers.
// Wind advects the whole bank; buoyancy lifts it slowly as it thins.
import * as THREE from 'three';
import { mulberry32, smokeTexture } from './geo';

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

const VERT = `
attribute float aSize;
attribute float aAlpha;
attribute float aShade;
varying float vAlpha;
varying float vShade;
void main() {
  vAlpha = aAlpha;
  vShade = aShade;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * 320.0 / max(1.0, -mv.z);
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = `
uniform sampler2D uTex;
varying float vAlpha;
varying float vShade;
void main() {
  vec4 tex = texture2D(uTex, gl_PointCoord);
  vec3 col = mix(vec3(0.97, 0.95, 0.90), vec3(0.42, 0.43, 0.46), vShade);
  gl_FragColor = vec4(col, tex.a * vAlpha);
  if (gl_FragColor.a < 0.003) discard;
}`;

export class SmokeBank {
  readonly points: THREE.Points;
  readonly capacity: number;
  private particles: Particle[] = [];
  private cursor = 0;
  private pos: Float32Array;
  private size: Float32Array;
  private alpha: Float32Array;
  private shade: Float32Array;
  /** wind, units/s, applied increasingly as particles age */
  wind = new THREE.Vector3(0.55, 0, 0.22);
  spawnedTotal = 0;

  constructor(capacity = 1800) {
    this.capacity = capacity;
    this.pos = new Float32Array(capacity * 3);
    this.size = new Float32Array(capacity);
    this.alpha = new Float32Array(capacity);
    this.shade = new Float32Array(capacity);
    for (let i = 0; i < capacity; i++) {
      this.particles.push({
        birth: -1e9, life: 1, ox: 0, oy: -50, oz: 0,
        vx: 0, vy: 0, vz: 0, size0: 1, size1: 2, alpha: 0, shade: 0,
      });
      this.pos[i * 3 + 1] = -50;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    geo.setAttribute('aShade', new THREE.BufferAttribute(this.shade, 1));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 500);
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG,
      uniforms: { uTex: { value: smokeTexture() } },
      transparent: true, depthWrite: false, depthTest: true,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
  }

  /** Schedule a burst at absolute time `birth` from `origin` toward `dir`. */
  burst(birth: number, origin: THREE.Vector3, dir: THREE.Vector3, o: SmokeBurstOpts) {
    const rng = mulberry32(o.seed ?? (12345 + this.spawnedTotal * 7919));
    const d = dir.clone().normalize();
    for (let n = 0; n < o.count; n++) {
      const p = this.particles[this.cursor];
      this.cursor = (this.cursor + 1) % this.capacity;
      this.spawnedTotal++;
      p.birth = birth + rng() * 0.06;
      p.life = o.life[0] + rng() * (o.life[1] - o.life[0]);
      p.ox = origin.x + (rng() - 0.5) * 0.35;
      p.oy = origin.y + (rng() - 0.5) * 0.3;
      p.oz = origin.z + (rng() - 0.5) * 0.35;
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

  // ---- era presets -------------------------------------------------------
  /** One 1700s musket shot. A 12-man volley = 12 of these. */
  musketShot(birth: number, muzzle: THREE.Vector3, dir: THREE.Vector3, seed?: number) {
    this.burst(birth, muzzle, dir, {
      count: 18, speed: 3.4, spread: 1.15, life: [4.5, 8],
      size: [1.0, 4.2], alpha: 0.62, shade: 0.12, seed,
    });
  }

  /** One 1877 breech-loader shot: visibly thinner and shorter-lived. */
  rifleShot1877(birth: number, muzzle: THREE.Vector3, dir: THREE.Vector3, seed?: number) {
    this.burst(birth, muzzle, dir, {
      count: 7, speed: 2.9, spread: 0.9, life: [2.2, 4],
      size: [0.65, 2.3], alpha: 0.4, shade: 0.2, seed,
    });
  }

  /** One cannon shot: big ball that expands, drifts and hangs. */
  cannonShot(birth: number, muzzle: THREE.Vector3, dir: THREE.Vector3, seed?: number) {
    this.burst(birth, muzzle, dir, {
      count: 130, speed: 6.5, spread: 2.6, life: [6, 11],
      size: [1.8, 7.5], alpha: 0.6, shade: 0.22, seed,
    });
  }

  /** Evaluate every particle at absolute time t. Cheap: capacity iterations. */
  update(t: number) {
    const dragK = 0.55; // initial jet decays with this rate
    for (let i = 0; i < this.capacity; i++) {
      const p = this.particles[i];
      const age = t - p.birth;
      if (age < 0 || age > p.life) {
        if (this.alpha[i] !== 0) { this.alpha[i] = 0; this.pos[i * 3 + 1] = -50; }
        continue;
      }
      const jet = (1 - Math.exp(-dragK * age)) / dragK;      // damped initial velocity
      const windT = age * age * 0.14 + age * 0.25;            // wind takes over as jet dies
      this.pos[i * 3] = p.ox + p.vx * jet + this.wind.x * windT;
      this.pos[i * 3 + 1] = p.oy + p.vy * jet + 0.16 * Math.pow(age, 1.35); // buoyancy
      this.pos[i * 3 + 2] = p.oz + p.vz * jet + this.wind.z * windT;
      const f = age / p.life;
      this.size[i] = p.size0 + (p.size1 - p.size0) * Math.sqrt(f);
      const fadeIn = Math.min(1, age / 0.14);
      this.alpha[i] = p.alpha * fadeIn * Math.pow(1 - f, 1.25);
      this.shade[i] = p.shade;
    }
    const geo = this.points.geometry;
    geo.getAttribute('position').needsUpdate = true;
    geo.getAttribute('aSize').needsUpdate = true;
    geo.getAttribute('aAlpha').needsUpdate = true;
    geo.getAttribute('aShade').needsUpdate = true;
  }

  /** How obscured is a point at time t? Sum of particle coverage there.
   *  ~0 clear, ~1 hazy, >2.5 effectively blind. Gameplay hook: feed this
   *  into spotting/accuracy so lines that keep volleying blind themselves. */
  densityAt(point: THREE.Vector3, t: number): number {
    let sum = 0;
    const dragK = 0.55;
    for (const p of this.particles) {
      const age = t - p.birth;
      if (age < 0 || age > p.life) continue;
      const jet = (1 - Math.exp(-dragK * age)) / dragK;
      const windT = age * age * 0.14 + age * 0.25;
      const x = p.ox + p.vx * jet + this.wind.x * windT;
      const y = p.oy + p.vy * jet + 0.16 * Math.pow(age, 1.35);
      const z = p.oz + p.vz * jet + this.wind.z * windT;
      const f = age / p.life;
      const r = (p.size0 + (p.size1 - p.size0) * Math.sqrt(f)) * 0.5;
      const d2 = (x - point.x) ** 2 + (y - point.y) ** 2 + (z - point.z) ** 2;
      sum += p.alpha * Math.pow(1 - f, 1.25) * Math.exp(-d2 / (r * r + 0.01));
    }
    return sum;
  }

  aliveCount(t: number): number {
    let n = 0;
    for (const p of this.particles) if (t >= p.birth && t <= p.birth + p.life) n++;
    return n;
  }
}
