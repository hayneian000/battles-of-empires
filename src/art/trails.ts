// Arrow / javelin / bolt trail ribbons (Attila footage gap: 0:14-0:18 dark
// arcing trails in dense bundles, readable against sky and ground, origin
// and target legible, persisting long enough to read the trajectory).
//
// Design: ONE pooled BufferGeometry + ONE draw call for every missile trail
// on the field. Each trail is a camera-facing ribbon strip laid along the
// full parabolic arc at spawn time; the vertex shader reveals it behind a
// moving head, so there is no per-frame CPU update at all (the only uniform
// is battle time, refreshed in onBeforeRender). A faint "ghost" of the whole
// arc already flown keeps origin -> target legible map-wide, while a dense
// dark streak behind the head is the readable bundle the footage shows.
// After impact the streak runs into the target and the whole ribbon fades.
//
// Pool is a fixed ring: spawning overwrites the oldest trail, writes into
// preallocated typed arrays (update ranges only), and allocates nothing.
// This module deliberately does not import core.ts: combat passes the
// parent group and a clock getter, which also keeps the pure helpers below
// unit-testable in node.
import * as THREE from 'three';

// ---------------------------------------------------------------- profiles
export interface TrailProfile {
  /** ribbon width, world units (metres) */
  width: number;
  /** dense streak length as a fraction of the whole arc */
  streak: number;
  /** alpha of the faint full-arc ghost behind the streak */
  ghostAlpha: number;
  /** alpha at the head of the dense streak */
  streakAlpha: number;
  /** seconds to fade out after impact */
  fade: number;
  /** apex height as a fraction of range at arc=1 */
  arcScale: number;
  /** rgb 0..1, dark warm shaft colour (reads vs sky and grass alike) */
  color: [number, number, number];
}

const PROFILES: Record<string, TrailProfile> = {
  // Longbow signature (Hastings/Crecy/Agincourt): the densest, darkest,
  // longest-lived bundle - arrow storms are the point of those battles.
  longbow:      { width: .58, streak: .46, ghostAlpha: .14, streakAlpha: .52, fade: 1.15, arcScale: .10,  color: [.07, .05, .03] },
  bow:          { width: .52, streak: .44, ghostAlpha: .13, streakAlpha: .50, fade: 1.0,  arcScale: .095, color: [.09, .06, .035] },
  compositeBow: { width: .50, streak: .42, ghostAlpha: .13, streakAlpha: .50, fade: .95,  arcScale: .095, color: [.09, .06, .035] },
  // Flat, fast, thin: bolts read as a short dark dash, little ghost.
  crossbow:     { width: .42, streak: .30, ghostAlpha: .07, streakAlpha: .55, fade: .55,  arcScale: .09,  color: [.11, .08, .045] },
  arbalest:     { width: .44, streak: .30, ghostAlpha: .07, streakAlpha: .55, fade: .55,  arcScale: .09,  color: [.11, .08, .045] },
  // Heavy thrown shafts: thicker, shorter arc, brief persistence.
  javelin:      { width: .78, streak: .55, ghostAlpha: .12, streakAlpha: .50, fade: .7,   arcScale: .10,  color: [.15, .10, .055] },
  pilum:        { width: .82, streak: .55, ghostAlpha: .12, streakAlpha: .50, fade: .7,   arcScale: .10,  color: [.15, .10, .055] },
  // Ballista/scorpion bolt (artillery): one big shaft, no bundle.
  bolt:         { width: 1.15, streak: .34, ghostAlpha: .08, streakAlpha: .55, fade: .8,  arcScale: .09,  color: [.13, .09, .05] },
};
const DEFAULT_PROFILE = PROFILES.bow;

export function trailProfileFor(weaponKey: string): TrailProfile {
  return PROFILES[weaponKey] ?? DEFAULT_PROFILE;
}

/** Apex height (m) for a shot: arcing weapons loft, flat weapons skim. */
export function arcHeightFor(arc: number, range: number, profile: TrailProfile): number {
  const h = arc * range * profile.arcScale;
  return Math.max(1.1, Math.min(30, h));
}

/**
 * Ribbon width (m) at a given camera distance. D15: the fixed world
 * width that reads as a dense bundle at tactical zoom became thick
 * slabs at close zoom (a 0.52m ribbon fills tens of pixels from 25m).
 * Full width at >= 90m, shrinking with distance below that so the
 * on-screen thickness stays roughly constant, floored so the streak
 * never vanishes entirely. JS mirror of the vertex-shader formula;
 * keep the two in sync.
 */
export function trailWidthAt(width: number, camDist: number): number {
  const k = Math.max(0.16, Math.min(1, camDist / 90));
  return width * k;
}

/**
 * Alpha of a point at fraction `t01` along the arc when the head has
 * reached fraction `progress` (progress > 1 means post-impact, with
 * `sinceImpact` seconds elapsed). JS mirror of the vertex-shader formula;
 * keep the two in sync.
 */
export function trailAlphaAt(t01: number, progress: number, sinceImpact: number,
                             profile: TrailProfile): number {
  if (progress <= 0 || t01 > Math.min(progress, 1)) return 0; // head not there yet
  const behind = progress - t01; // distance behind the head, in arc fractions
  let a: number;
  if (behind <= profile.streak) {
    // dense streak: full strength at the head, easing to ghost at the tail
    const k = behind / profile.streak;
    a = profile.streakAlpha + (profile.ghostAlpha - profile.streakAlpha) * k * k;
  } else {
    a = profile.ghostAlpha;
  }
  if (sinceImpact > 0) a *= Math.max(0, 1 - sinceImpact / profile.fade);
  return a;
}

/**
 * Deterministic per-arrow jitter from an integer seed: [lateral metres,
 * apex-height multiplier, loose delay seconds]. Hash-based so spawning
 * trails never consumes sim RNG (gameplay randomness is untouched).
 */
export function trailJitter(seed: number): [number, number, number] {
  let h = (seed | 0) * 2654435761;
  const next = () => { h = (h ^ (h >>> 13)) * 1274126177; return ((h >>> 8) & 0xffff) / 0xffff; };
  return [(next() - .5) * 4.4, .88 + next() * .24, next() * .14];
}

// ------------------------------------------------------------------- pool
const CAP = 1024;          // trails alive at once; ring overwrites oldest
const SEG = 16;            // ribbon segments along the arc
const VERTS = (SEG + 1) * 2;

const VERT = /* glsl */`
attribute vec3 aTangent;
attribute vec4 aData;   // t01, side (-1/+1), width, unused
attribute vec3 aTime;   // birth, travel, fade
attribute vec3 aStyle;  // streak fraction, ghost alpha, streak alpha
attribute vec3 aColor;
uniform float uNow;
varying float vAlpha;
varying float vSide;
varying vec3 vColor;
void main() {
  float t01 = aData.x;
  float progress = (uNow - aTime.x) / max(aTime.y, 0.001);
  float sinceImpact = uNow - aTime.x - aTime.y;
  float alpha = 0.0;
  float taper = 0.45;
  if (progress > 0.0 && t01 <= min(progress, 1.0)) {
    float behind = progress - t01;
    if (behind <= aStyle.x) {
      float k = behind / aStyle.x;
      alpha = mix(aStyle.z, aStyle.y, k * k);
      taper = mix(1.0, 0.45, k);
    } else {
      alpha = aStyle.y;
    }
    if (sinceImpact > 0.0) alpha *= max(0.0, 1.0 - sinceImpact / max(aTime.z, 0.001));
  }
  vAlpha = alpha;
  vSide = aData.y;
  // darken the head tip so the arrow itself reads inside its streak
  float head = 1.0 - smoothstep(0.0, 0.035, abs(progress - t01));
  vColor = aColor * (1.0 - 0.45 * head);
  vec3 toCam = cameraPosition - position;
  vec3 side = cross(aTangent, toCam);
  float len = length(side);
  side = len > 0.0001 ? side / len : vec3(0.0, 1.0, 0.0);
  // D15 close-zoom width cap: mirror of trailWidthAt() above.
  float widthK = clamp(length(toCam) / 90.0, 0.16, 1.0);
  vec3 pos = position + side * (aData.y * aData.z * widthK * 0.5 * taper);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
}`;

const FRAG = /* glsl */`
varying float vAlpha;
varying float vSide;
varying vec3 vColor;
void main() {
  if (vAlpha <= 0.001) discard;
  // soft ribbon edges, no hard rectangle
  float edge = 1.0 - vSide * vSide * 0.55;
  gl_FragColor = vec4(vColor, vAlpha * edge);
}`;

interface Pool {
  mesh: THREE.Mesh;
  pos: THREE.BufferAttribute;
  tan: THREE.BufferAttribute;
  data: THREE.BufferAttribute;
  time: THREE.BufferAttribute;
  style: THREE.BufferAttribute;
  color: THREE.BufferAttribute;
  uniforms: { uNow: { value: number } };
  cursor: number;
}

let pool: Pool | null = null;
let clock: () => number = () => 0;

function buildPool(): Pool {
  const geo = new THREE.BufferGeometry();
  const mk = (itemSize: number) => {
    const attr = new THREE.BufferAttribute(new Float32Array(CAP * VERTS * itemSize), itemSize);
    attr.setUsage(THREE.DynamicDrawUsage);
    return attr;
  };
  const pos = mk(3), tan = mk(3), data = mk(4), time = mk(3), style = mk(3), color = mk(3);
  // park every trail far in the past so nothing renders before first spawn
  for (let i = 0; i < CAP * VERTS; i++) time.array[i * 3] = -1e9;
  geo.setAttribute('position', pos);
  geo.setAttribute('aTangent', tan);
  geo.setAttribute('aData', data);
  geo.setAttribute('aTime', time);
  geo.setAttribute('aStyle', style);
  geo.setAttribute('aColor', color);
  const idx = new Uint32Array(CAP * SEG * 6);
  let ii = 0;
  for (let t = 0; t < CAP; t++) {
    const base = t * VERTS;
    for (let s = 0; s < SEG; s++) {
      const a = base + s * 2;
      idx[ii++] = a; idx[ii++] = a + 1; idx[ii++] = a + 2;
      idx[ii++] = a + 1; idx[ii++] = a + 3; idx[ii++] = a + 2;
    }
  }
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  const uniforms = { uNow: { value: 0 } };
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, uniforms,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 6; // over terrain/men, under HUD sprites
  mesh.name = 'missileTrails';
  // No per-frame CPU system owns us (combat only spawns), so the render
  // itself refreshes the clock uniform. Paused battle = frozen trails.
  mesh.onBeforeRender = () => { uniforms.uNow.value = clock(); };
  return { mesh, pos, tan, data, time, style, color, uniforms, cursor: 0 };
}

function markRange(attr: THREE.BufferAttribute, vertStart: number) {
  const itemSize = attr.itemSize;
  const a = attr as unknown as { addUpdateRange?: (start: number, count: number) => void };
  if (a.addUpdateRange) a.addUpdateRange(vertStart * itemSize, VERTS * itemSize);
  attr.needsUpdate = true;
}

/**
 * Spawn one trail ribbon from (x0,y0,z0) to (x1,y1,z1) lofting `height`
 * metres at mid-arc, arriving after `travel` seconds. `parent` is the
 * battle world group; on a new battle (new parent) the pool reattaches
 * and stale trails are cleared. Primitive args: no allocation per arrow.
 */
export function spawnTrail(parent: THREE.Object3D, clockFn: () => number,
                           profile: TrailProfile, widthScale: number,
                           x0: number, y0: number, z0: number,
                           x1: number, y1: number, z1: number,
                           height: number, travel: number, delay: number) {
  if (!pool) pool = buildPool();
  clock = clockFn;
  if (pool.mesh.parent !== parent) {
    // new battle: drop last battle's trails, reattach the same pool
    for (let i = 0; i < CAP * VERTS; i++) pool.time.array[i * 3] = -1e9;
    pool.time.needsUpdate = true;
    pool.cursor = 0;
    parent.add(pool.mesh);
  }
  const slot = pool.cursor;
  pool.cursor = (pool.cursor + 1) % CAP;
  const vBase = slot * VERTS;
  const birth = clockFn() + delay;
  const width = profile.width * widthScale;
  const [cr, cg, cb] = profile.color;
  const posA = pool.pos.array as Float32Array;
  const tanA = pool.tan.array as Float32Array;
  const dataA = pool.data.array as Float32Array;
  const timeA = pool.time.array as Float32Array;
  const styleA = pool.style.array as Float32Array;
  const colorA = pool.color.array as Float32Array;
  for (let s = 0; s <= SEG; s++) {
    const t = s / SEG;
    const lift = height * 4 * t * (1 - t);
    const px = x0 + (x1 - x0) * t;
    const py = y0 + (y1 - y0) * t + lift;
    const pz = z0 + (z1 - z0) * t;
    // analytic tangent of the parabola
    let tx = x1 - x0, ty = (y1 - y0) + height * 4 * (1 - 2 * t), tz = z1 - z0;
    const tl = Math.hypot(tx, ty, tz) || 1;
    tx /= tl; ty /= tl; tz /= tl;
    for (let sideI = 0; sideI < 2; sideI++) {
      const v = vBase + s * 2 + sideI;
      posA[v * 3] = px; posA[v * 3 + 1] = py; posA[v * 3 + 2] = pz;
      tanA[v * 3] = tx; tanA[v * 3 + 1] = ty; tanA[v * 3 + 2] = tz;
      dataA[v * 4] = t; dataA[v * 4 + 1] = sideI === 0 ? -1 : 1;
      dataA[v * 4 + 2] = width; dataA[v * 4 + 3] = 0;
      timeA[v * 3] = birth; timeA[v * 3 + 1] = travel; timeA[v * 3 + 2] = profile.fade;
      styleA[v * 3] = profile.streak; styleA[v * 3 + 1] = profile.ghostAlpha;
      styleA[v * 3 + 2] = profile.streakAlpha;
      colorA[v * 3] = cr; colorA[v * 3 + 1] = cg; colorA[v * 3 + 2] = cb;
    }
  }
  markRange(pool.pos, vBase); markRange(pool.tan, vBase);
  markRange(pool.data, vBase); markRange(pool.time, vBase);
  markRange(pool.style, vBase); markRange(pool.color, vBase);
}
