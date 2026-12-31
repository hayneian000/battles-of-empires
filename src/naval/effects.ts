// effects.ts - when guns, hits, fires and sinkings are seen and heard, and
// round shot in flight. The looks are in powder.ts and debris.ts. Drawing
// and sound only: Math.random here never touches the battle.
import * as THREE from 'three';
import type { PowderFire } from '../art/powder-fx.ts';
import type { Battle, SeaEvent } from './battle.ts';
import type { SeaScene } from './scene.ts';
import type { ShipView } from './ships.ts';
import { SeaPowder } from './powder.ts';

interface Shot { x: number; y: number; z: number; ex: number; ey: number; ez: number; t: number; d: number; hit: boolean; cloth: boolean }
const spread = (a: number) => (Math.random() - .5) * a;
const MAX_BALLS = 500;
/** Metres a second the smoke drifts downwind. */
const DRIFT = 4.2;
/** Where fire takes hold: share of the length and of the beam. */
const FIRES: [number, number][] = [[-.16, .1], [.2, -.15], [-.36, 0]];

export class Effects {
  sound = true;
  /** How hard the view should shake, 0 to 1. */
  shake = 0;
  readonly powder: SeaPowder;
  private sea: SeaScene;
  private light = new THREE.PointLight('#ff8a3c', 0, 320, 1.4);
  private flash = 0;
  private spot = new THREE.Vector3();
  private down = new Set<ShipView>();
  private shots: Shot[] = []; private balls: THREE.InstancedMesh;
  private later: { at: number; run: () => void }[] = [];
  private audio: AudioContext | null = null; private noise: AudioBuffer | null = null; private out: AudioNode | null = null;
  private busyUntil = 0;

  constructor(sea: SeaScene, coarse: boolean) {
    this.sea = sea;
    this.powder = new SeaPowder(sea.scene, coarse);
    this.balls = new THREE.InstancedMesh(new THREE.SphereGeometry(.75, 6, 5), new THREE.MeshLambertMaterial({ color: '#1d1a18' }), MAX_BALLS);
    this.balls.frustumCulled = false; this.balls.count = 0;
    sea.scene.add(this.balls, this.light);
  }
  clear(): void { this.shots.length = this.later.length = 0; this.powder.clear(); this.down.clear(); this.busyUntil = this.shake = this.flash = 0; }

  broadside(b: Battle, e: Extract<SeaEvent, { k: 'fire' }>, from: ShipView, to: ShipView, listener: { x: number; z: number }, many: boolean): void {
    const o = from.o, side = e.side ? -1 : 1;
    const n = Math.min(e.guns, many ? 10 : 18), heavy = Math.min(1.25, Math.max(.75, .55 + from.L / 90)), cloth = o.shot === 'chain';
    for (let i = 0; i < n; i++) this.later.push({ at: b.t + i * Math.min(.12, .055 * e.guns / n) + Math.random() * .04, run: () => {
      if (o.state === 'sunk') return; // blew up part way through
      const out = o.h + side * Math.PI / 2, sx = Math.sin(out), sz = Math.cos(out);
      const { x, y, z } = from.spot((.5 - i / (n - 1 || 1)) * .72, .4 + .3 * (i % 2), side * .55, this.spot);
      this.powder.gun(x, y, z, sx, sz, heavy);
      const hit = Math.random() < e.p, t = to.o, a = spread(to.L * .8), miss = hit ? 0 : 60;
      const ex = t.x + Math.sin(t.h) * a + spread(miss), ez = t.z + Math.cos(t.h) * a + spread(miss);
      const ey = !hit ? 0 : cloth ? to.H + Math.random() * to.top * .55 : to.H * (.3 + Math.random() * .6);
      if (this.shots.length < MAX_BALLS) this.shots.push({ x, y, z, ex, ey, ez, t: 0, d: Math.hypot(ex - x, ez - z) / 150, hit, cloth });
    } });
    this.boom(e.guns, Math.hypot(o.x - listener.x, o.z - listener.z), many);
  }
  /** Run something when the shot lands. */
  after(at: number, run: () => void): void { this.later.push({ at, run }); }
  explode(v: ShipView, listener: { x: number; z: number }): void {
    const { x, z, h } = v.o, d = Math.hypot(x - listener.x, z - listener.z);
    this.boom(14, d * .4, false);
    this.powder.explosion(x, z, h, v.L, v.H);
    this.light.position.set(x, v.H * 2 + 6, z);
    this.flash = 1;
    this.shake = Math.max(this.shake, 1 / (1 + d / 260));
  }

  /** Smoke and flames on a hurt ship, muskets while boarding, water as she goes down. */
  private tend(v: ShipView, dt: number, fires: PowderFire[]): void {
    const { o } = v, p = this.spot, chance = (rate: number) => Math.random() < dt * rate, gone = o.state === 'sunk';
    const burning = gone && !v.sinking ? 0 : Math.min(1, Math.max(0, (.5 - o.hull) / .4)); // 0 above half a hull, 1 near the end
    const big = Math.min(1.2, .5 + v.L / 70);
    FIRES.forEach(([along, across], i) => {
      const k = Math.min(1, burning * 3 - i);
      if (k <= 0 || o.state === 'struck' && i) return;
      v.spot(along, .98, across, p);
      if (p.y < .6) return; // that part is under water
      if (k > .35) fires.push({ x: p.x, y: p.y - 1, z: p.z, size: (1.4 + 2.4 * k) * big });
      if (chance(2 + 5 * k)) this.powder.soot(p, k);
    });
    if (o.boarding !== null && chance(16)) { v.spot(spread(.7), 1.05, spread(1), p); this.powder.musketry(p.x, p.y + 1.2, p.z); }
    if (!gone) return;
    if (v.hullUp) {
      this.down.add(v);
      if (chance(5 + Math.min(12, v.sinking * 1.4))) this.powder.boil(p.set(o.x, 0, o.z).addScaledVector(this.ahead(o.h), spread(v.L * .9)), v.B * 1.1);
      if (chance(.7)) this.powder.flotsam(o.x, o.z, v.L * .4, 1);
    } else if (this.down.delete(v)) this.powder.swallow(o.x, o.z, v.L);
  }
  private way = new THREE.Vector3();
  private ahead(h: number): THREE.Vector3 { return this.way.set(Math.sin(h), 0, Math.cos(h)); }

  update(b: Battle, views: ShipView[], dt: number): void {
    for (let i = this.later.length; i--;) if (this.later[i].at <= b.t) this.later.splice(i, 1)[0].run();
    const m = new THREE.Matrix4();
    let n = 0;
    for (let i = this.shots.length; i--;) {
      const s = this.shots[i], k = (s.t += dt) / s.d;
      if (k < 1) {
        this.balls.setMatrixAt(n++, m.makeTranslation(s.x + (s.ex - s.x) * k, s.y + (s.ey - s.y) * k + Math.sin(k * Math.PI) * s.d * 4, s.z + (s.ez - s.z) * k));
        continue;
      }
      const l = Math.hypot(s.x - s.ex, s.z - s.ez) || 1;
      if (s.hit) this.powder.hit(s.ex, s.ey, s.ez, (s.x - s.ex) / l, (s.z - s.ez) / l, s.cloth);
      else this.powder.splash(s.ex, s.ez, 1 + Math.random() * .5);
      this.shots.splice(i, 1);
    }
    this.balls.count = n; this.balls.instanceMatrix.needsUpdate = true;

    const fires: PowderFire[] = [];
    if (b.phase !== 'deploy') for (const v of views) this.tend(v, dt, fires);
    fires.sort((p, q) => q.size! - p.size!);
    this.powder.fx.setScene(this.sea.look, fires);
    this.powder.wind.set(Math.sin(b.windTo) * DRIFT, 0, Math.cos(b.windTo) * DRIFT);
    this.powder.update(dt);
    this.flash = Math.max(0, this.flash - dt / 1.6); this.shake = Math.max(0, this.shake - dt / .9);
    this.light.intensity = this.flash ** 2 * 2300;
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
