// effects.ts - gunsmoke, flashes, spray, round shot in flight and gun
// sound. Drawing only: Math.random here never touches the battle.
import * as THREE from 'three';
import type { Battle, SeaEvent } from './battle.ts';
import type { ShipView } from './ships.ts';

const SMOKE = 0, FLASH = 1, SPRAY = 2, SOOT = 3;
interface Puff { kind: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; size: number; grow: number; life: number; full: number; alpha: number; seed: number }
interface Shot { x: number; y: number; z: number; ex: number; ey: number; ez: number; t: number; d: number; hit: boolean }
const spread = (a: number) => (Math.random() - .5) * a;
const MAX_BALLS = 500;

const VERTEX = `attribute vec4 d;varying vec4 v;uniform float h;
void main(){v=d;vec4 q=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*q;gl_PointSize=min(d.x*h/-q.z,260.);}`;
const FRAGMENT = `varying vec4 v;void main(){
  vec2 p=gl_PointCoord*2.-1.;float r=length(p)+(v.z<.5?.12:.04)*sin(atan(p.y,p.x)*5.+v.w*9.);
  float a=smoothstep(1.,.25,r)*v.y;if(a<.01)discard;
  vec3 c=v.z<.5?mix(vec3(.62,.6,.6),vec3(1.,.95,.86),clamp(.55-p.y*.5-p.x*.2,0.,1.))
    :v.z<1.5?mix(vec3(1.,.42,.08),vec3(1.,.95,.6),1.-r):v.z<2.5?vec3(.93,.96,.93):vec3(.13,.11,.1);
  gl_FragColor=vec4(c,a);}`;

export class Effects {
  sound = true;
  private puffs: Puff[]; private next = 0;
  private pos: Float32Array; private data: Float32Array;
  private points: THREE.Points; private uniforms = { h: { value: 800 } };
  private shots: Shot[] = []; private balls: THREE.InstancedMesh;
  private later: { at: number; run: () => void }[] = [];
  private audio: AudioContext | null = null; private noise: AudioBuffer | null = null; private out: AudioNode | null = null;
  private busyUntil = 0;
  private coarse: boolean;

  constructor(scene: THREE.Scene, coarse: boolean) {
    this.coarse = coarse;
    const n = coarse ? 1300 : 2400;
    this.puffs = Array.from({ length: n }, () => ({ kind: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 0, grow: 0, life: 0, full: 1, alpha: 0, seed: 0 }));
    this.pos = new Float32Array(n * 3); this.data = new Float32Array(n * 4);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('d', new THREE.BufferAttribute(this.data, 4));
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: this.uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT }));
    this.points.frustumCulled = false; this.points.renderOrder = 5;
    this.balls = new THREE.InstancedMesh(new THREE.SphereGeometry(.75, 6, 5), new THREE.MeshLambertMaterial({ color: '#1d1a18' }), MAX_BALLS);
    this.balls.frustumCulled = false; this.balls.count = 0;
    scene.add(this.points, this.balls);
  }
  resize(pixelRatio: number): void { this.uniforms.h.value = innerHeight * pixelRatio * 1.15; }
  clear(): void { this.shots.length = this.later.length = 0; for (const p of this.puffs) p.life = 0; this.busyUntil = 0; }

  private puff(kind: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, grow: number, life: number, alpha: number): void {
    this.next = (this.next + 1) % this.puffs.length;
    Object.assign(this.puffs[this.next], { kind, x, y, z, vx, vy, vz, size, grow, life, full: life, alpha, seed: Math.random() });
  }

  broadside(b: Battle, e: Extract<SeaEvent, { k: 'fire' }>, from: ShipView, to: ShipView, listener: { x: number; z: number }, many: boolean): void {
    const o = from.o, aim = Math.atan2(to.o.x - o.x, to.o.z - o.z), out = o.battery ? aim : o.h + (e.side ? -1 : 1) * Math.PI / 2;
    const sx = Math.sin(out), sz = Math.cos(out), n = Math.min(e.guns, many ? 10 : 18);
    for (let i = 0; i < n; i++) this.later.push({ at: b.t + i * Math.min(.12, .055 * e.guns / n), run: () => {
      const along = (.5 - i / (n - 1 || 1)) * from.L * .72, y = from.H * (.4 + .3 * (i % 2));
      const x = o.x + Math.sin(o.h) * along + sx * from.B * .55, z = o.z + Math.cos(o.h) * along + sz * from.B * .55;
      this.puff(FLASH, x + sx * 2, y, z + sz * 2, sx * 6, 0, sz * 6, 8, 10, .13, 1);
      for (let q = 0; q < (this.coarse ? 2 : 3); q++) {
        const push = 17 - q * 3;
        this.puff(SMOKE, x + sx * q * 3, y, z + sz * q * 3, sx * push + spread(4), 1.6 + Math.random() * 2, sz * push + spread(4), 5, 3.4, 3.6 + Math.random() * 3, .62);
      }
      const hit = Math.random() < e.p, t = to.o, a = spread(to.L * .8), miss = hit ? 0 : 60;
      const ex = t.x + Math.sin(t.h) * a + spread(miss), ez = t.z + Math.cos(t.h) * a + spread(miss);
      if (this.shots.length < MAX_BALLS) this.shots.push({ x, y, z, ex, ey: hit ? to.H * .6 : 0, ez, t: 0, d: Math.hypot(ex - x, ez - z) / 150, hit });
    } });
    this.boom(e.guns, Math.hypot(o.x - listener.x, o.z - listener.z), many);
  }
  /** Run something when the shot lands. */
  after(at: number, run: () => void): void { this.later.push({ at, run }); }
  explode(o: { x: number; z: number }): void {
    this.boom(14, 0, false);
    for (let i = 0; i < 70; i++) {
      const smoke = i % 3 > 0;
      this.puff(smoke ? SMOKE : FLASH, o.x + spread(20), 6 + Math.random() * 10, o.z + spread(20), spread(60), 10 + Math.random() * 45, spread(60),
        smoke ? 16 : 22, smoke ? 5 : 12, smoke ? 5 + Math.random() * 4 : .7 + Math.random() * .6, .85);
    }
  }
  /** Fires on badly hurt ships and musketry while boarding. */
  smoulder(v: ShipView, windTo: number, dt: number): void {
    const o = v.o;
    if (!dt || o.state !== 'ok' || o.battery) return;
    if (o.hull < .45 && Math.random() < dt * (5 - 8 * o.hull)) this.puff(SOOT, o.x + spread(12), v.H + 2, o.z + spread(12), Math.sin(windTo) * 4, 7, Math.cos(windTo) * 4, 5, 3, 3, .42);
    if (o.boarding !== null && Math.random() < dt * 14) this.puff(Math.random() < .4 ? FLASH : SMOKE, o.x + spread(16), v.H + 2, o.z + spread(16), spread(6), 2, spread(6), 3, 2, .8, .7);
  }

  update(b: Battle, dt: number): void {
    for (let i = this.later.length; i--;) if (this.later[i].at <= b.t) this.later.splice(i, 1)[0].run();
    const m = new THREE.Matrix4(), wx = Math.sin(b.windTo) * 6, wz = Math.cos(b.windTo) * 6;
    let n = 0;
    for (let i = this.shots.length; i--;) {
      const s = this.shots[i], k = (s.t += dt) / s.d;
      if (k < 1) {
        this.balls.setMatrixAt(n++, m.makeTranslation(s.x + (s.ex - s.x) * k, s.y + (s.ey - s.y) * k + Math.sin(k * Math.PI) * s.d * 4, s.z + (s.ez - s.z) * k));
        continue;
      }
      if (s.hit) {
        this.puff(FLASH, s.ex, s.ey + 2, s.ez, 0, 3, 0, 4, 8, .2, .9);
        this.puff(SMOKE, s.ex, s.ey + 2, s.ez, spread(9), 5, spread(9), 4, 3, 1.4, .5);
      } else for (let q = 0; q < 3; q++) this.puff(SPRAY, s.ex + spread(2), 1 + q * 2.4, s.ez + spread(2), spread(2), 13 - q * 2, spread(2), 3.4, 1.4, .8, .85);
      this.shots.splice(i, 1);
    }
    this.balls.count = n; this.balls.instanceMatrix.needsUpdate = true;
    this.puffs.forEach((p, i) => {
      if (p.life <= 0) { this.data[i * 4 + 1] = 0; return; }
      p.life -= dt;
      const drag = Math.exp(-dt * (p.kind === SMOKE ? 1.5 : .3)), drift = p.kind === SMOKE || p.kind === SOOT ? 1 - p.life / p.full : 0;
      p.vx *= drag; p.vz *= drag; p.vy = p.kind === SPRAY ? p.vy - 26 * dt : p.vy * drag;
      p.x += (p.vx + wx * drift) * dt; p.y += p.vy * dt; p.z += (p.vz + wz * drift) * dt; p.size += p.grow * dt;
      this.pos.set([p.x, p.y, p.z], i * 3);
      this.data.set([p.size, p.life > 0 ? p.alpha * Math.min(1, p.life / p.full * 1.6) : 0, p.kind, p.seed], i * 4);
    });
    this.points.geometry.attributes.position.needsUpdate = this.points.geometry.attributes.d.needsUpdate = true;
  }

  /** Browsers only allow sound after a click. */
  unlock(): void {
    try {
      if (!this.audio) {
        const a = this.audio = new AudioContext(), buffer = this.noise = a.createBuffer(1, a.sampleRate * 3, a.sampleRate), d = buffer.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        const gain = a.createGain(), squash = this.out = a.createDynamicsCompressor();
        gain.gain.value = .7;
        squash.connect(gain).connect(a.destination);
      }
      void this.audio.resume();
    } catch { this.audio = null; }
  }
  private boom(guns: number, d: number, many: boolean): void {
    const a = this.audio;
    if (!a || !this.sound || !this.noise || !this.out) return;
    const now = a.currentTime, volume = .42 / (1 + d / 260);
    if (this.busyUntil > now + 1.2) return; // a wall of noise already
    this.busyUntil = Math.max(this.busyUntil, now) + (many ? .25 : 0);
    for (let i = 0; i < Math.min(guns, many ? 6 : 14); i++) {
      const src = a.createBufferSource(), low = a.createBiquadFilter(), gain = a.createGain(), t = now + i * .06 + Math.random() * .03;
      src.buffer = this.noise; src.playbackRate.value = .5 + Math.random() * .3;
      low.type = 'lowpass'; low.frequency.setValueAtTime(900, t); low.frequency.exponentialRampToValueAtTime(70, t + .7);
      gain.gain.setValueAtTime(volume, t); gain.gain.exponentialRampToValueAtTime(.001, t + 1);
      src.connect(low).connect(gain).connect(this.out);
      src.start(t, Math.random()); src.stop(t + 1.05);
    }
  }
}
