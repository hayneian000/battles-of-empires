// debris.ts - splinters, planks, spars and torn sail: thrown up, then
// floating until they go under. One draw call, never read by the battle.
import * as THREE from 'three';

export interface Piece {
  x: number; y: number; z: number; vx: number; vy: number; vz: number;
  size: [number, number, number]; color: string;
  /** Seconds until it sinks. */
  life: number;
  burning?: boolean;
  /** Cloth: falls slowly and makes no splash. */
  light?: boolean;
}
interface Live extends Piece { age: number; afloat: boolean; rx: number; ry: number; rz: number; spin: number; seed: number }
interface Hooks {
  splash(x: number, z: number, k: number): void;
  flame(x: number, y: number, z: number, seed: number): void;
  trail(x: number, y: number, z: number): void;
}
const GRAVITY = 20;

export class Debris {
  readonly mesh: THREE.InstancedMesh;
  readonly live: Live[] = [];
  private cap: number;
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler();
  private p = new THREE.Vector3(); private s = new THREE.Vector3(); private c = new THREE.Color();

  constructor(cap: number) {
    this.cap = cap;
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: '#ffffff' }), cap);
    this.mesh.setColorAt(0, this.c.set('#ffffff'));
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }
  clear(): void { this.live.length = 0; this.mesh.count = 0; }
  add(p: Piece): void {
    if (this.live.length >= this.cap) this.live.shift();
    this.live.push({ ...p, age: 0, afloat: false, rx: Math.random() * 6, ry: Math.random() * 6, rz: Math.random() * 6, spin: (Math.random() - .5) * 12, seed: Math.random() });
  }

  update(dt: number, wind: THREE.Vector3, hooks: Hooks): void {
    let n = 0;
    for (const o of this.live) {
      o.age += dt;
      if (o.age > o.life + 2) continue;
      if (!o.afloat) {
        const drag = Math.exp(-dt * (o.light ? 1.6 : .25));
        o.vx *= drag; o.vz *= drag; o.vy = o.vy * drag - GRAVITY * (o.light ? .25 : 1) * dt;
        o.x += o.vx * dt; o.y += o.vy * dt; o.z += o.vz * dt;
        o.rx += o.spin * dt; o.rz += o.spin * .6 * dt;
        if (o.burning && dt) { hooks.flame(o.x, o.y, o.z, o.seed); if (Math.random() < dt * 22) hooks.trail(o.x, o.y, o.z); }
        if (o.y < 0 && o.vy < 0) {
          const big = o.size[0] * o.size[1] * o.size[2];
          o.afloat = true; o.vx *= .15; o.vz *= .15;
          if (big > .5) hooks.splash(o.x, o.z, Math.min(1.5, .45 + big * .16));
        }
      } else {
        const calm = Math.exp(-dt * 3);
        o.rx = Math.round(o.rx / Math.PI) * Math.PI * (1 - calm) + o.rx * calm; o.rz *= calm;
        o.x += (o.vx + wind.x * .12) * dt; o.z += (o.vz + wind.z * .12) * dt; o.ry += o.spin * .008 * dt;
        o.y = Math.sin(o.age * 1.6 + o.seed * 9) * .16 + .08 - Math.max(0, o.age - o.life) * 1.2;
        if (o.burning && o.age < o.life * .4) hooks.flame(o.x, o.y, o.z, o.seed);
      }
      this.m.compose(this.p.set(o.x, o.y, o.z), this.q.setFromEuler(this.e.set(o.rx, o.ry, o.rz)), this.s.set(...o.size));
      this.mesh.setMatrixAt(n, this.m);
      this.mesh.setColorAt(n, this.c.set(o.color));
      this.live[n++] = o;
    }
    this.live.length = n;
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
