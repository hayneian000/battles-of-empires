// Drawing half of black-powder smoke and fire: gun smoke, muzzle flashes,
// flames, sparks and foam on water, all in ONE instanced draw call. The
// land battle uses it through smoke.ts, sea battles through naval/powder.ts.
//
// Render only. Nothing here is read by the battle: smoke.ts keeps the bank
// that densityAt() (musket accuracy) uses, and calls in here only to draw.
// Never add a query the sim could use, and never draw from G.rng.
//
// Puffs are analytic like the bank: a slot stores birth, origin and speed,
// and update(t) places it in closed form. Colours are display-space (this
// shader does its own light and skips the renderer's tone mapping).
import * as THREE from 'three';
import { mulberry32 } from './geo.ts';

/** What the scene looks like this frame, read by render.ts. */
export interface PowderLook {
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  fog: THREE.FogExp2 | THREE.Fog | null;
  exposure: number;
}

/** A steady fire. `size` 1 is a campfire. */
export interface PowderFire { x: number; y: number; z: number; size?: number }

export const SMOKE = 0, FLASH = 1, FLAME = 2, SPARK = 3, HALO = 4, FOAM = 5, SPLASH = 6;
/** `stretch` value that lays a puff flat on the water. */
export const FLAT = -1;
const NO_GROUND = -999; // not lying on the ground: no soft lower edge

/** Slots per pool. Flashes have their own, so they never push out smoke. */
export const POWDER_CAPS = { smoke: 5000, brief: 1600, loose: 1200 };
const TOTAL = POWDER_CAPS.smoke + POWDER_CAPS.brief + POWDER_CAPS.loose;
const SHOT_GLOWS = 4, FIRE_GLOWS = 2, GLOWS = SHOT_GLOWS + FIRE_GLOWS;
const FLAMES_PER_FIRE = 14, BUCKETS = 2048;

// Slot layout in the flat pool.
const BIRTH = 0, LIFE = 1, X = 2, Y = 3, Z = 4, VX = 5, VY = 6, VZ = 7,
  DRAG = 8, RISE = 9, SIZE0 = 10, SIZE1 = 11, GROW = 12, FADE = 13,
  ALPHA = 14, KIND = 15, SEED = 16, STRETCH = 17, DX = 18, DY = 19, DZ = 20,
  R = 21, G = 22, B = 23, HEAT = 24, GROUND = 25, WIND = 26, FALL = 27, COOL = 28, STRIDE = 29;

const DEFAULTS = {
  life: 1, vx: 0, vy: 0, vz: 0, drag: 1, rise: 0, s0: 1, s1: 1, grow: 2.2,
  fade: .1, a: 1, stretch: 0, dx: 0, dy: 0, dz: 0, r: 1, g: 1, b: 1,
  heat: 0, ground: NO_GROUND, wind: 0, fall: 0,
  /** How fast `heat` fades. */
  cool: 9,
};
export type Spawn = Partial<typeof DEFAULTS>;

const VERT = `
attribute vec4 iPos;   // centre, size
attribute vec4 iAxis;  // stretched: axis, stretch; otherwise ground height in y
attribute vec4 iState; // alpha, kind, seed, age 0..1
attribute vec4 iTint;  // rgb, heat
uniform vec4 uGlow[${GLOWS}];
uniform float uFog, uScale;
uniform vec2 uFogRange; // near, far; far 0 = use uFog
varying vec2 vQ;
varying vec4 vState;
varying vec4 vTint;
varying vec3 vGlow;
varying float vHeight, vNear, vFog;
void main() {
  vQ = position.xy; vState = iState; vTint = iTint;
  vec4 mv = viewMatrix * vec4(iPos.xyz, 1.0);
  vec3 off;
  if (iAxis.w > 0.0) {
    vec3 a = normalize((viewMatrix * vec4(iAxis.xyz, 0.0)).xyz);
    vec3 s = normalize(cross(a, mv.xyz) + 1e-5);
    off = a * vQ.x * iPos.w * iAxis.w + s * vQ.y * iPos.w;
    vHeight = 99.0;
  } else if (iAxis.w < 0.0) { // flat on the water
    off = (viewMatrix * vec4(vQ.x * iPos.w, 0.0, vQ.y * iPos.w, 0.0)).xyz;
    vHeight = 99.0;
  } else {
    off = vec3(vQ * iPos.w, 0.0);
  }
  mv.xyz += off;
  vec3 w = (vec4(off, 0.0) * viewMatrix).xyz + iPos.xyz;
  if (iAxis.w == 0.0) vHeight = (w.y - iAxis.y) / uScale;
  vNear = smoothstep(1.0, 7.0, -mv.z / uScale);
  float fd = uFog * mv.z;
  vFog = uFogRange.y > 0.0 ? smoothstep(uFogRange.x, uFogRange.y, -mv.z) : 1.0 - exp(-fd * fd);
  vGlow = vec3(0.0);
  for (int i = 0; i < ${GLOWS}; i++) {
    vec3 d = (w - uGlow[i].xyz) / uScale;
    vGlow += vec3(1.0, 0.47, 0.15) * uGlow[i].w / (1.0 + dot(d, d) * 0.09);
  }
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = `
precision highp float;
uniform sampler2D uNoise;
uniform vec3 uSun, uLit, uShade, uFogColor;
varying vec2 vQ;
varying vec4 vState;
varying vec4 vTint;
varying vec3 vGlow;
varying float vHeight, vNear, vFog;
const float RAG = 0.9;    // how broken the smoke's edges are
const float PAINT = 0.75; // 0 = photographic, 1 = flat painted bands
vec3 fire(float h) {
  vec3 red = vec3(0.55, 0.07, 0.02), orange = vec3(0.98, 0.33, 0.05), gold = vec3(1.0, 0.72, 0.2);
  if (h < 0.33) return mix(red, orange, h * 3.0);
  if (h < 0.66) return mix(orange, gold, (h - 0.33) * 3.0);
  return mix(gold, vec3(1.0, 0.96, 0.78), min(1.0, (h - 0.66) * 3.0));
}
float bands(float x, float n) {
  float s = x * n;
  return (floor(s) + smoothstep(0.32, 0.68, fract(s))) / n;
}
void main() {
  float r = length(vQ), f = vState.w, seed = vState.z;
  int kind = int(vState.y + 0.5);
  if (kind == ${SMOKE}) {
    if (r > 1.0) discard;
    float an = seed * 40.0 + f * (seed - 0.5) * 2.2, c = cos(an), s = sin(an);
    mat2 m = mat2(c, s, -s, c);
    vec2 p = m * vQ, o = vec2(seed * 7.3, seed * 3.1);
    vec4 warp = texture2D(uNoise, p * 0.16 + o + f * 0.08);
    vec4 n = texture2D(uNoise, p * mix(0.2, 0.27, f) + o.yx + (warp.gb - 0.5) * 0.09 + vec2(0.0, f * 0.12));
    float d = (1.0 - r) * 1.55 + (n.r - 0.62) * 1.35 * RAG + (n.a - 0.5) * 0.3 * RAG - f * f * 0.75 * RAG;
    float a = smoothstep(0.0, mix(0.75, 0.3, PAINT), d) * smoothstep(1.0, 0.8, r);
    a *= vState.x * vNear * smoothstep(-0.05, 0.8, vHeight);
    if (a < 0.004) discard;
    vec2 slope = (n.gb - 0.5) * 2.0 * m;
    vec3 nrm = normalize(vec3(vQ * 0.95 - slope * 0.85, sqrt(max(0.05, 1.0 - r * r * 0.9))));
    vec3 sun = (viewMatrix * vec4(uSun, 0.0)).xyz;
    float l = clamp(dot(nrm, sun) * 0.725 + 0.5 + (n.r - 0.5) * 0.45, 0.0, 1.0);
    l *= mix(0.68, 1.0, smoothstep(0.0, 2.6, vHeight));
    l = mix(l, bands(l, 4.0), PAINT);
    l = min(1.0, l + max(0.0, -sun.z) * (1.0 - a) * 0.35);
    vec3 col = mix(uShade, uLit, l) * vTint.rgb;
    col = mix(col, uFogColor, vFog);
    col += vGlow * (0.35 + 0.65 * (1.0 - l)) * (0.4 + 0.6 * vTint.r)
      + vec3(1.0, 0.5, 0.16) * vTint.w * (0.4 + n.r);
    // sooty smoke glows through its cracks, and white hot smoke is fire
    float sooty = 1.0 - smoothstep(0.35, 0.6, vTint.r);
    if (sooty > 0.0 && vTint.w > 0.02) {
      float hot = vTint.w * smoothstep(0.25, 0.85, n.r + vTint.w * 0.22) * (1.15 - r * 0.6);
      vec3 burn = mix(uShade, uLit, l) * vTint.rgb;
      col = mix(col, mix(burn, fire(clamp(hot * 0.62, 0.0, 1.0)), clamp(hot * 1.3, 0.0, 1.0)), sooty);
    }
    gl_FragColor = vec4(min(col, 1.15) * a, a);
  } else if (kind == ${FLASH}) {
    float x = vQ.x * 0.5 + 0.5;
    float n = texture2D(uNoise, vec2(x * 0.35 - f * 0.3 + seed, vQ.y * 0.18 + seed * 5.0)).r;
    float w = mix(0.16, 0.8, smoothstep(0.0, 0.45, x)) * (1.0 - smoothstep(0.5, 1.0, x));
    float d = 1.0 - abs(vQ.y) / max(w, 0.01) + (n - 0.6) * 1.5;
    float a = smoothstep(0.0, 0.5, d) * smoothstep(0.0, 0.05, x) * vState.x * (1.0 - f * f);
    if (a < 0.01) discard;
    float h = clamp(d * 0.75 + (1.0 - x) * 0.5 - f * 0.55, 0.0, 1.0);
    gl_FragColor = vec4(fire(h) * a * 1.25, a * 0.45);
  } else if (kind == ${FLAME}) {
    float y = vQ.y * 0.5 + 0.5;
    float n = texture2D(uNoise, vec2(vQ.x * 0.2 + seed * 3.0, y * 0.22 - f * 0.42 + seed)).r;
    float n2 = texture2D(uNoise, vec2(vQ.x * 0.42 + seed * 9.0, y * 0.4 - f * 0.8)).r;
    float x = vQ.x + (n - 0.5) * 0.75 * y;
    float w = 1.4 * sqrt(max(0.0, y + 0.02)) * pow(max(0.0, 1.0 - y), 0.62);
    float d = ((1.0 - abs(x) / max(w, 0.02)) * 0.95 + (n2 - 0.6) * 1.1 - f * 0.95 + 0.12) * smoothstep(0.0, 0.14, y);
    float a = smoothstep(0.0, mix(0.4, 0.14, PAINT), d) * vState.x * smoothstep(0.0, 0.12, f);
    if (a < 0.01) discard;
    float h = clamp(d * 0.95 + (1.0 - y) * 0.28 - f * 0.35, 0.0, 1.0);
    gl_FragColor = vec4(fire(mix(h, bands(h, 5.0), PAINT * 0.8)) * a, a * 0.62);
  } else if (kind == ${SPLASH}) { // a column of water: shoots up, hangs, falls back
    float y = vQ.x * 0.5 + 0.5, top = pow(sin(3.1416 * pow(f, 0.62)), 0.7);
    float streak = texture2D(uNoise, vec2(vQ.y * 0.3 + seed * 7.0, y * 0.16 - f * 0.34 + seed)).r;
    float fine = texture2D(uNoise, vec2(vQ.y * 0.9 + seed * 3.0, y * 0.5 - f * 0.7)).r;
    float w = mix(0.3, 0.62, y) + 0.3 * f + 0.35 * exp(-y * 9.0);
    float d = 1.0 - abs(vQ.y) / w - smoothstep(top * 0.55, top, y) * 0.9 + (streak - 0.6) * 1.5 + (fine - 0.6) * 0.8 - f * 0.35;
    float a = smoothstep(0.0, 0.45, d) * vState.x * smoothstep(top + 0.02, top - 0.06, y) * smoothstep(1.0, 0.8, abs(vQ.y));
    if (a < 0.01) discard;
    float l = clamp(0.45 + d * 0.4 + y * 0.25, 0.0, 1.0);
    gl_FragColor = vec4(mix(mix(uShade, uLit, mix(l, bands(l, 4.0), PAINT)) * vTint.rgb, uFogColor, vFog) * a, a);
  } else if (kind == ${FOAM}) { // heat = how much of a ring it is
    if (r > 1.0) discard;
    vec2 o = vec2(seed * 5.3, seed * 9.1);
    float n = texture2D(uNoise, vQ * 0.42 + o + f * 0.05).r, fine = texture2D(uNoise, vQ * 1.3 + o.yx - f * 0.08).r;
    float ring = 1.0 - smoothstep(0.0, 0.3, abs(r - 0.68));
    float d = mix((1.0 - r) * 1.2, ring, vTint.w) + (n - 0.62) * 1.3 + (fine - 0.6) * 0.9 - f * 0.55;
    float a = smoothstep(0.05, 0.4, d) * smoothstep(1.0, 0.85, r) * vState.x;
    if (a < 0.01) discard;
    gl_FragColor = vec4(mix(mix(uShade, uLit, 0.82) * vTint.rgb, uFogColor, vFog) * a, a);
  } else {
    float soft = kind == ${HALO} ? pow(max(0.0, 1.0 - r), 2.2) * smoothstep(0.0, 1.6, vHeight)
      : 1.0 - smoothstep(0.2, 1.0, r);
    float a = vState.x * soft * (1.0 - f);
    if (a < 0.004) discard;
    gl_FragColor = vec4(vec3(1.0, 0.55, 0.18) * a, 0.0);
  }
}`;

/** Tiling billow noise. R: height, G/B: its slope (for light), A: fine wisps.
 *  Rounded cells, not plain cellular noise, whose creases look like rock. */
let _noise: THREE.DataTexture | null = null;
function billowTexture(): THREE.DataTexture {
  if (_noise) return _noise;
  const n = 256, h = new Float32Array(n * n), rng = mulberry32(41);
  for (const [cells, weight] of [[5, .55], [11, .3], [23, .15]]) {
    const px: number[] = [], py: number[] = [];
    for (let i = 0; i < cells * cells; i++) { px.push(rng()); py.push(rng()); }
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const u = x / n * cells, v = y / n * cells, iu = Math.floor(u), iv = Math.floor(v);
      let sum = 0;
      for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) {
        const k = ((iv + b + cells) % cells) * cells + (iu + a + cells) % cells;
        const dx = iu + a + px[k] - u, dy = iv + b + py[k] - v;
        sum += Math.exp(-7 * (dx * dx + dy * dy));
      }
      h[y * n + x] += weight * Math.log(sum + .02);
    }
  }
  let lo = Infinity, hi = -Infinity;
  for (const v of h) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  for (let i = 0; i < h.length; i++) h[i] = (h[i] - lo) / (hi - lo);
  const at = (x: number, y: number) => h[((y + n) % n) * n + (x + n) % n];
  const byte = (v: number) => Math.max(0, Math.min(255, v));
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = (y * n + x) * 4;
    data[i] = at(x, y) * 255;
    data[i + 1] = byte(128 + (at(x + 2, y) - at(x - 2, y)) * 520);
    data[i + 2] = byte(128 + (at(x, y + 2) - at(x, y - 2)) * 520);
    data[i + 3] = at(x * 3 + 40, y * 3 + 90) * 255;
  }
  const t = new THREE.DataTexture(data, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  _noise = t;
  return t;
}

/** Linear light to screen colour, close to the renderer's ACES curve, so
 *  smoke sits in the same exposure as the field in every weather. */
function toScreen(v: number): number {
  const x = Math.max(0, v), y = (x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14);
  return Math.pow(Math.min(1, y), 1 / 2.2);
}

export class PowderFx {
  readonly mesh: THREE.Mesh;
  /** 'low' draws fewer, larger puffs per shot. */
  quality: 'high' | 'low' = 'high';
  /** Instances drawn by the last update. */
  drawn = 0;

  private pool = new Float32Array((POWDER_CAPS.smoke + POWDER_CAPS.brief) * STRIDE);
  private smokeAt = 0;
  private briefAt = 0;
  private rng: () => number;
  private wind: THREE.Vector3;
  private loose = new Float32Array(POWDER_CAPS.loose * 7);
  private looseCount = 0;
  private fires: PowderFire[] = [];
  private shots = Array.from({ length: SHOT_GLOWS }, () => ({ t: -99, x: 0, y: 0, z: 0, power: 0 }));

  // unsorted instances, then a depth bucket sort into the attributes
  private raw = new Float32Array(TOTAL * 16);
  private depth = new Float32Array(TOTAL);
  private bucketOf = new Uint16Array(TOTAL);
  private bucketStart = new Uint32Array(BUCKETS + 1);
  private attrs: THREE.InstancedBufferAttribute[];
  private geo: THREE.InstancedBufferGeometry;
  private uniforms: Record<string, THREE.IUniform>;
  /** View depth axis from the last drawn frame; one frame old is fine. */
  private viewZ = new THREE.Vector3(0, 0, 1);

  /** Metres per unit of the effect's own detail: soft lower edges, curl and
   *  glow reach. 1 for men, larger for ships. */
  private scale: number;

  constructor(wind: THREE.Vector3, seed = 0, scale = 1) {
    this.wind = wind;
    this.scale = scale;
    this.rng = mulberry32((seed >>> 0) ^ 0xf17e);
    this.pool.fill(-1e9);
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.attrs = ['iPos', 'iAxis', 'iState', 'iTint'].map(name => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(TOTAL * 4), 4);
      a.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(name, a);
      return a;
    });
    geo.instanceCount = 0;
    this.geo = geo;
    this.uniforms = {
      uNoise: { value: null },
      uSun: { value: new THREE.Vector3(0, 1, 0) },
      uLit: { value: new THREE.Color(1, .97, .9) },
      uShade: { value: new THREE.Color(.47, .5, .58) },
      uFog: { value: 0 },
      uFogRange: { value: new THREE.Vector2() },
      uScale: { value: scale },
      uFogColor: { value: new THREE.Color(1, 1, 1) },
      uGlow: { value: Array.from({ length: GLOWS }, () => new THREE.Vector4(0, -999, 0, 0)) },
    };
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, uniforms: this.uniforms,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      // premultiplied: fire adds light, smoke covers, in the same call
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
    this.mesh.onBeforeRender = (_r, _s, camera) => {
      const e = camera.matrixWorldInverse.elements;
      this.viewZ.set(e[2], e[6], e[10]);
    };
  }

  private between(a: number, b: number) { return a + this.rng() * (b - a); }

  /** Forget everything in the air, for a new battle. */
  reset() {
    this.pool.fill(-1e9);
    this.fires = [];
    this.looseCount = 0;
    for (const s of this.shots) s.t = -1e9;
  }

  /** Add one puff, flame, spark or patch of foam at time `birth`. */
  spawn(kind: number, birth: number, x: number, y: number, z: number, o: Spawn) {
    const p = this.pool;
    let i: number;
    if (kind === SMOKE) {
      i = this.smokeAt * STRIDE;
      this.smokeAt = (this.smokeAt + 1) % POWDER_CAPS.smoke;
    } else {
      i = (POWDER_CAPS.smoke + this.briefAt) * STRIDE;
      this.briefAt = (this.briefAt + 1) % POWDER_CAPS.brief;
    }
    const v = { ...DEFAULTS, ...o };
    p[i + BIRTH] = birth; p[i + LIFE] = v.life;
    p[i + X] = x; p[i + Y] = y; p[i + Z] = z;
    p[i + VX] = v.vx; p[i + VY] = v.vy; p[i + VZ] = v.vz;
    p[i + DRAG] = v.drag; p[i + RISE] = v.rise;
    p[i + SIZE0] = v.s0; p[i + SIZE1] = v.s1; p[i + GROW] = v.grow; p[i + FADE] = v.fade;
    p[i + ALPHA] = v.a; p[i + KIND] = kind; p[i + SEED] = this.rng(); p[i + STRETCH] = v.stretch;
    p[i + DX] = v.dx; p[i + DY] = v.dy; p[i + DZ] = v.dz;
    p[i + R] = v.r; p[i + G] = v.g; p[i + B] = v.b;
    p[i + HEAT] = v.heat; p[i + GROUND] = v.ground; p[i + WIND] = v.wind; p[i + FALL] = v.fall; p[i + COOL] = v.cool;
  }

  /** True when three quarters of the smoke slots are still in the air:
   *  new shots then use fewer, larger puffs instead of cutting off old ones. */
  crowded(t: number): boolean {
    const i = ((this.smokeAt + POWDER_CAPS.smoke / 4) % POWDER_CAPS.smoke) * STRIDE;
    return this.pool[i + BIRTH] + this.pool[i + LIFE] > t;
  }

  /** Light the smoke around a shot for a moment. */
  glowAt(t: number, x: number, y: number, z: number, power: number) {
    let oldest = this.shots[0];
    for (const s of this.shots) {
      if (Math.abs(s.t - t) < .05 && Math.hypot(s.x - x, s.z - z) < 14 * this.scale) {
        s.power = Math.max(s.power, power);
        return;
      }
      if (s.t < oldest.t) oldest = s;
    }
    oldest.t = t; oldest.x = x; oldest.y = y; oldest.z = z; oldest.power = power;
  }

  /** One man's shot. `amount` 1 = 1700s musket, lower = 1877 breech-loader. */
  smallArm(birth: number, m: THREE.Vector3, dir: THREE.Vector3, amount: number) {
    const rand = this.rng;
    // a volley is a ragged ripple, not one frame
    const t = birth + Math.abs(rand() + rand() - 1) * .32;
    const { x, y, z } = m, ground = y - 1.5;
    const flash = this.between(.16, .24);
    this.spawn(FLASH, t, x + dir.x * flash * 4, y, z + dir.z * flash * 4, {
      life: this.between(.08, .13), s0: flash, stretch: 3.9, dx: dir.x, dy: dir.y, dz: dir.z,
    });
    this.spawn(HALO, t, x + dir.x * .4, y, z + dir.z * .4, { life: .12, s0: 1.1, a: .32, ground });
    this.glowAt(birth, x, y, z, .6);
    const tight = this.crowded(birth);
    if (amount === 1 && this.quality === 'high' && !tight) {
      // priming pan, by the firer's face
      this.spawn(SMOKE, t - .03, x - dir.x * 1.1, y + .08, z - dir.z * 1.1, {
        life: this.between(1.2, 2), vy: .9, s0: .08, s1: .34, a: .28, rise: .2, ground, wind: 1,
      });
    }
    const puffs = (amount < 1 ? 2 : 3) - (this.quality === 'low' || tight ? 1 : 0);
    const wide = puffs < 2 ? 1.35 : puffs < 3 && amount === 1 ? 1.18 : 1;
    for (let n = 0; n < puffs; n++) {
      const v = this.between(2.4, 10.5), far = (v - 2.4) / 8.1;
      this.spawn(SMOKE, t + rand() * .03, x, y, z, {
        life: (amount < 1 ? this.between(3, 5.5) : this.between(8, 13)) * (1 - .25 * far),
        vx: dir.x * v + this.between(-.45, .45), vy: this.between(-.12, .5), vz: dir.z * v + this.between(-.45, .45),
        drag: 2.5, rise: this.between(.05, .14), grow: 4, heat: .8, ground, wind: 1,
        s0: this.between(.12, .24), s1: this.between(1.15, 2.1) * wide * (amount < 1 ? .72 : 1),
        a: this.between(.42, .68) * (1 - .25 * far) * (amount < 1 ? .75 : 1),
      });
    }
  }

  /** One cannon shot: tongue of fire, sparks, dust off the ground, a cloud. */
  cannon(t: number, m: THREE.Vector3, dir: THREE.Vector3) {
    const { x, y, z } = m, ground = y - 1.25;
    const h = Math.hypot(dir.x, dir.z) || 1, ux = dir.x / h, uz = dir.z / h;
    for (const [s, life, k] of [[.95, .2, 3.4], [.7, .15, 2.3], [1.1, .12, 1.2]]) {
      this.spawn(FLASH, t, x + ux * s * k, y, z + uz * s * k, { life, s0: s, stretch: k, dx: ux, dy: .02, dz: uz });
    }
    this.spawn(HALO, t, x + ux * 1.5, y, z + uz * 1.5, { life: .2, s0: 5, a: .55, ground });
    this.glowAt(t, x + ux * 2, y + .2, z + uz * 2, 1.3);
    // touch-hole jet, back over the breech
    this.spawn(FLAME, t - .04, x - ux * 2.2, y + .5, z - uz * 2.2, { life: .24, s0: .4 });
    this.spawn(SMOKE, t, x - ux * 2.2, y + .4, z - uz * 2.2, {
      life: 2.4, vy: 2.6, s0: .12, s1: .8, a: .6, rise: .3, ground, wind: 1,
    });
    for (let n = 0; n < 14; n++) {
      const v = this.between(9, 24), side = this.between(-3, 3);
      this.spawn(SPARK, t, x, y, z, {
        life: this.between(.25, .8), vx: ux * v - uz * side, vy: this.between(-.5, 3.5), vz: uz * v + ux * side,
        drag: 1.6, fall: 2.4, s0: this.between(.03, .06),
      });
    }
    const lean = this.quality === 'low' || this.crowded(t), puffs = lean ? 20 : 34;
    for (let n = 0; n < puffs; n++) {
      const v = 3 + Math.pow(this.rng(), 1.4) * 25, an = this.rng() * Math.PI * 2, sp = this.between(0, 1.3) + v * .05;
      const side = Math.cos(an) * sp;
      this.spawn(SMOKE, t + this.rng() * .05, x, y, z, {
        life: this.between(8, 14), vx: ux * v - uz * side, vy: Math.sin(an) * sp * .6 + .45, vz: uz * v + ux * side,
        drag: 2.6, rise: this.between(.07, .2), grow: 3.4, fade: .26, heat: 1.6, ground, wind: 1,
        s0: this.between(.3, .55), s1: this.between(1.9, 3.5) * (lean ? 1.2 : 1), a: this.between(.45, .72),
        r: .95, g: .95, b: .96,
      });
    }
    for (let n = 0; n < (lean ? 5 : 9); n++) {
      const v = this.between(0, 4), side = this.between(-2.6, 2.6), ahead = this.between(.3, 3.5);
      this.spawn(SMOKE, t + .03, x + ux * ahead, ground + .15, z + uz * ahead, {
        life: this.between(1.6, 3.2), vx: ux * v - uz * side, vy: this.between(.3, 1.1), vz: uz * v + ux * side,
        drag: 2.4, rise: .05, s0: .25, s1: this.between(.9, 1.6), a: .38, r: .74, g: .63, b: .47, ground, wind: 1,
      });
    }
  }

  /** Light, haze and steady fires for this frame (fires: ground points). */
  setScene(look: PowderLook, fires: PowderFire[]) {
    const { sun, hemi, fog, exposure } = look, u = this.uniforms;
    (u.uSun.value as THREE.Vector3).copy(sun.position).sub(sun.target.position).normalize();
    const lit = u.uLit.value as THREE.Color, shade = u.uShade.value as THREE.Color;
    const k = exposure * 1.05 / Math.PI;
    for (const c of ['r', 'g', 'b'] as const) {
      const s = sun.color[c] * sun.intensity, sky = hemi.color[c] * hemi.intensity;
      lit[c] = toScreen((s + sky) * k);
      shade[c] = toScreen((s * .06 + sky * .42) * k);
    }
    const linear = fog instanceof THREE.Fog;
    u.uFog.value = fog && !linear ? fog.density : 0;
    (u.uFogRange.value as THREE.Vector2).set(linear ? fog.near : 0, linear ? fog.far : 0);
    if (fog) fog.color.getRGB(u.uFogColor.value as THREE.Color, THREE.SRGBColorSpace);
    this.fires = fires;
  }

  clearLoose() { this.looseCount = 0; }

  /** A fire or smoke particle someone else moves, drawn this frame only. */
  addLoose(x: number, y: number, z: number, burning: boolean, age01: number, seed: number, size = 1) {
    if (this.looseCount >= POWDER_CAPS.loose) return;
    this.loose.set([x, y, z, burning ? 1 : 0, age01, seed, size], this.looseCount++ * 7);
  }

  private put(n: number, x: number, y: number, z: number, size: number,
      ax: number, ay: number, az: number, stretch: number,
      alpha: number, kind: number, seed: number, age: number,
      r: number, g: number, b: number, heat: number) {
    const a = this.raw, i = n * 16;
    a[i] = x; a[i + 1] = y; a[i + 2] = z; a[i + 3] = size;
    a[i + 4] = ax; a[i + 5] = ay; a[i + 6] = az; a[i + 7] = stretch;
    a[i + 8] = alpha; a[i + 9] = kind; a[i + 10] = seed; a[i + 11] = age;
    a[i + 12] = r; a[i + 13] = g; a[i + 14] = b; a[i + 15] = heat;
    // flashes sort a little nearer, or their own smoke would bury them
    const front = stretch < 0 ? -20 : kind === FLASH || kind === HALO ? 6 : kind === SPARK ? 1 : 0;
    this.depth[n] = this.viewZ.x * x + this.viewZ.y * y + this.viewZ.z * z + front;
  }

  update(t: number) {
    if (!this.uniforms.uNoise.value) this.uniforms.uNoise.value = billowTexture();
    const p = this.pool, slots = POWDER_CAPS.smoke + POWDER_CAPS.brief;
    let n = 0;
    for (let s = 0; s < slots; s++) {
      const i = s * STRIDE, age = t - p[i + BIRTH], life = p[i + LIFE];
      if (age < 0 || age > life) continue;
      const f = age / life, kind = p[i + KIND], seed = p[i + SEED], drag = p[i + DRAG];
      const jet = (1 - Math.exp(-drag * age)) / drag;
      const blown = (age - 1.6 * (1 - Math.exp(-age / 1.6))) * p[i + WIND];
      const curl = kind === SMOKE ? Math.min(1, age * .25) * .35 * this.scale : 0;
      const x = p[i + X] + p[i + VX] * jet + this.wind.x * blown + Math.sin(age * .7 + seed * 40) * curl;
      const y = p[i + Y] + p[i + VY] * jet + p[i + RISE] * Math.pow(age, 1.15) - p[i + FALL] * age * age;
      const z = p[i + Z] + p[i + VZ] * jet + this.wind.z * blown + Math.cos(age * .6 + seed * 60) * curl;
      let size = p[i + SIZE0], alpha = p[i + ALPHA];
      if (kind === SMOKE || kind === FOAM) {
        const g = p[i + GROW];
        size += (p[i + SIZE1] - size) * (1 - Math.exp(-g * Math.pow(f, .62))) / (1 - Math.exp(-g));
        alpha *= Math.min(1, age / p[i + FADE]) * (f < .22 ? 1 : Math.pow(1 - (f - .22) / .78, 1.35));
      } else if (kind === FLASH) size *= .7 + .5 * f;
      const stretch = p[i + STRETCH];
      this.put(n++, x, y, z, size,
        p[i + DX], stretch ? p[i + DY] : p[i + GROUND], p[i + DZ], stretch,
        alpha, kind, seed, f, p[i + R], p[i + G], p[i + B], p[i + HEAT] * Math.exp(-age * p[i + COOL]));
    }
    for (let k = 0; k < this.looseCount && n < TOTAL; k++) {
      const [x, y, z, burning, f, seed, big] = this.loose.subarray(k * 7, k * 7 + 7);
      if (burning) {
        this.put(n++, x, y, z, (.7 + seed * .9) * big, 0, NO_GROUND, 0, 0, .92, FLAME, seed, f, 1, 1, 1, 0);
      } else {
        const g = .62 - .22 * seed;
        this.put(n++, x, y, z, (.35 + 1.3 * Math.sqrt(f)) * big, 0, NO_GROUND, 0, 0,
          .42 * Math.min(1, f * 8) * (1 - f), SMOKE, seed, f, g, g * .98, g * .96, 0);
      }
    }
    // steady fires: each flame slot restarts on its own clock, so there is
    // no state to keep and a paused frame redraws the same fire
    for (const [k, c] of this.fires.entries()) {
      const big = c.size ?? 1;
      for (let j = 0; j < FLAMES_PER_FIRE && n < TOTAL; j++) {
        const life = .6 + ((j * 37) % 11) / 22, at = t / life + j / FLAMES_PER_FIRE, cycle = Math.floor(at);
        const h = Math.abs(Math.sin((cycle + 1) * 12.9898 + j * 78.233 + k * 37.719) * 43758.5453);
        const a = h % 1, b = (h * 7.13) % 1, s = (h * 3.71) % 1, f = at - cycle, size = (.5 + .5 * s) * big;
        this.put(n++, c.x + (a - .5) * .8 * big, c.y + .55 * big + size * f * .9, c.z + (b - .5) * .8 * big, size * (.75 + .45 * f),
          0, NO_GROUND, 0, 0, .92, FLAME, s, f, 1, 1, 1, 0);
      }
    }
    this.sortInto(n);
    const glow = this.uniforms.uGlow.value as THREE.Vector4[];
    this.shots.forEach((s, i) => glow[i].set(s.x, s.y, s.z,
      t < s.t ? 0 : Math.max(0, 1 - (t - s.t) / .3) * s.power));
    for (let i = 0; i < FIRE_GLOWS; i++) {
      const c = this.fires[i];
      if (c) glow[SHOT_GLOWS + i].set(c.x, c.y + 1, c.z, .36 + .09 * Math.sin(t * 17 + i) * Math.sin(t * 7.3));
      else glow[SHOT_GLOWS + i].w = 0;
    }
  }

  /** Back to front by bucketed depth: linear time, no allocation. */
  private sortInto(n: number) {
    this.drawn = this.geo.instanceCount = n;
    if (!n) return;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < n; i++) { const d = this.depth[i]; if (d < lo) lo = d; if (d > hi) hi = d; }
    const scale = (BUCKETS - 1) / Math.max(1e-6, hi - lo), start = this.bucketStart.fill(0);
    for (let i = 0; i < n; i++) start[(this.bucketOf[i] = Math.floor((this.depth[i] - lo) * scale)) + 1]++;
    for (let b = 1; b <= BUCKETS; b++) start[b] += start[b - 1];
    for (let i = 0; i < n; i++) {
      const to = start[this.bucketOf[i]]++ * 4, from = i * 16;
      for (let a = 0; a < 4; a++) {
        const out = this.attrs[a].array;
        for (let c = 0; c < 4; c++) out[to + c] = this.raw[from + a * 4 + c];
      }
    }
    for (const a of this.attrs) { a.clearUpdateRanges(); a.addUpdateRange(0, n * 4); a.needsUpdate = true; }
  }
}
