// powder.ts - what gunfire, hits, fires, explosions and sinkings look like
// at sea. Shapes only: art/powder-fx.ts draws them and effects.ts decides
// when. Sizes are metres. Math.random here never touches the battle.
import * as THREE from 'three';
import { FLASH, FLAT, FOAM, HALO, PowderFx, SMOKE, SPARK, SPLASH } from '../art/powder-fx.ts';
import { Debris } from './debris.ts';

const between = (a: number, b: number) => a + Math.random() * (b - a);
const spread = (a: number) => (Math.random() - .5) * 2 * a;
const TIMBER = ['#6b4526', '#8a5c33', '#3a2819', '#a8763f'], CLOTH = ['#efe4c8', '#d9caa6'];
/** Water thrown into the air, against the smoke's own cream. */
const WATER = { r: .96, g: 1.02, b: 1.04 };

export class SeaPowder {
  readonly fx: PowderFx;
  readonly debris: Debris;
  /** Set each frame to where the wind blows; the smoke drifts with it. */
  readonly wind = new THREE.Vector3();
  /** Seconds of battle drawn so far. */
  t = 0;

  constructor(scene: THREE.Scene, low: boolean) {
    this.fx = new PowderFx(this.wind, 1, 3.2);
    this.fx.quality = low ? 'low' : 'high';
    this.debris = new Debris(low ? 220 : 480);
    scene.add(this.fx.mesh, this.debris.mesh);
  }
  private get lean(): boolean { return this.fx.quality === 'low' || this.fx.crowded(this.t); }
  clear(): void { this.fx.reset(); this.debris.clear(); }

  /** One gun: `sx, sz` points out of the port, `w` is how heavy it is. */
  gun(x: number, y: number, z: number, sx: number, sz: number, w: number): void {
    const { fx, t } = this, s = between(1.5, 2.1) * w, lean = this.lean;
    fx.spawn(FLASH, t, x + sx * s * 3.1, y, z + sz * s * 3.1, { life: between(.22, .34), s0: s, stretch: 3.2, dx: sx, dy: .02, dz: sz });
    fx.spawn(HALO, t, x + sx * 2, y, z + sz * 2, { life: .28, s0: 8.5 * w, a: .5, ground: 0 });
    // the flash on the water below
    fx.spawn(HALO, t, x + sx * 11, .45, z + sz * 11, { life: .36, s0: 20 * w, a: .36, stretch: FLAT });
    fx.glowAt(t, x + sx * 4, y, z + sz * 4, .8);
    for (let i = lean ? 3 : 5; i--;) {
      const v = between(8, 36), side = spread(2.5), far = (v - 8) / 28;
      fx.spawn(SMOKE, t + Math.random() * .04, x + sx, y, z + sz, {
        life: between(7.5, 13) * (1 - .3 * far), vx: sx * v - sz * side, vy: between(-.6, 1.6), vz: sz * v + sx * side,
        drag: 2.2, rise: between(.1, .3), grow: 3.2, fade: .1, heat: 1.3, ground: 0, wind: 1,
        s0: between(.7, 1.2), s1: between(4.6, 8.2) * w * (lean ? 1.25 : 1), a: between(.56, .84) * (1 - .2 * far),
      });
    }
  }

  /** A shot, or a piece of wreck, falling in the sea. */
  splash(x: number, z: number, k = 1): void {
    const { fx, t } = this;
    for (let i = this.lean ? 1 : 2; i--;) {
      const wide = between(1.5, 2.3) * k * (i ? .75 : 1), tall = between(2.6, 3.8);
      fx.spawn(SPLASH, t + i * .08, x + spread(.7 * k * i), wide * tall - .3, z + spread(.7 * k * i), { ...WATER, life: between(1.3, 1.8) * Math.sqrt(k), s0: wide, stretch: tall, dy: 1, a: .92 });
    }
    this.foam(x, z, 1.2 * k, 5.5 * k, 2.6, .85, .8);
  }
  /** A patch (`ring` 0) or an opening ring (`ring` 1) of foam. */
  foam(x: number, z: number, from: number, to: number, life: number, ring: number, alpha: number): void {
    this.fx.spawn(FOAM, this.t, x, .4, z, { life, s0: from, s1: to, grow: 1.6, fade: .15, a: alpha, heat: ring, cool: 0, stretch: FLAT, ...WATER });
  }

  /** A shot striking home. `nx, nz` points back at the gun. */
  hit(x: number, y: number, z: number, nx: number, nz: number, cloth: boolean): void {
    const { fx, t } = this, lean = this.lean;
    if (!cloth) {
      fx.spawn(HALO, t, x, y, z, { life: .14, s0: 3.4, a: .7 });
      for (let i = lean ? 3 : 6; i--;) fx.spawn(SPARK, t, x, y, z, {
        life: between(.25, .6), vx: nx * between(2, 12) + spread(7), vy: between(2, 11), vz: nz * between(2, 12) + spread(7), drag: 1, fall: 7, s0: between(.12, .22),
      });
      for (let i = lean ? 1 : 3; i--;) fx.spawn(SMOKE, t, x, y, z, {
        life: between(1.3, 2.6), vx: nx * between(2, 9) + spread(2), vy: between(.5, 4), vz: nz * between(2, 9) + spread(2),
        drag: 2, s0: .5, s1: between(1.8, 3), a: .6, r: .6, g: .5, b: .4, wind: 1, rise: .3,
      });
    }
    for (let i = cloth ? 2 : lean ? 2 : 5; i--;) this.debris.add({
      x, y, z, vx: nx * between(2, 12) + spread(5), vy: between(cloth ? 0 : 4, cloth ? 3 : 14), vz: nz * between(2, 12) + spread(5),
      size: cloth ? [between(.6, 1.5), .06, between(.6, 1.4)] : [.16, .16, between(.6, 2)],
      color: (cloth ? CLOTH : TIMBER)[Math.floor(Math.random() * (cloth ? 2 : 4))], life: between(3, 7), light: cloth,
    });
  }

  /** Smoke off a damaged ship. `k` 0..1 is how badly she burns. */
  soot(p: THREE.Vector3, k: number): void {
    const d = between(.2, .42) + (1 - k) * .22;
    this.fx.spawn(SMOKE, this.t, p.x + spread(1.5), p.y + 1, p.z + spread(1.5), {
      life: between(5, 9), vx: spread(1), vy: between(3, 6), vz: spread(1), drag: .35, rise: .25, wind: 1.5, grow: 2, fade: .5,
      s0: between(.8, 1.4), s1: between(4, 6.5) * (.6 + .5 * k), a: .3 + .3 * k, r: d, g: d * .95, b: d * .92, heat: k * .7, cool: 2,
    });
    if (Math.random() < k * .8) this.ember(p.x, p.y, p.z);
  }
  ember(x: number, y: number, z: number): void {
    this.fx.spawn(SPARK, this.t, x + spread(3), y, z + spread(3), { life: between(1, 2.6), vx: spread(2), vy: between(4, 9), vz: spread(2), drag: .5, s0: between(.12, .22), wind: 1.5 });
  }
  /** Muskets and pistols between ships alongside. */
  musketry(x: number, y: number, z: number): void {
    const { fx, t } = this, a = Math.random() * Math.PI * 2, sx = Math.sin(a), sz = Math.cos(a);
    fx.spawn(FLASH, t, x + sx, y, z + sz, { life: .1, s0: .3, stretch: 3.4, dx: sx, dz: sz });
    fx.spawn(SMOKE, t, x + sx, y, z + sz, { life: between(2, 4), vx: sx * 5, vy: .6, vz: sz * 5, drag: 2, s0: .3, s1: between(1.2, 2.2), a: .55, wind: 1, rise: .2, heat: .8 });
  }

  /** The magazine goes up. L, H: length and hull height. */
  explosion(x: number, z: number, h: number, L: number, H: number): void {
    const { fx, t } = this, lean = this.lean, k = L / 40, ax = Math.sin(h), az = Math.cos(h);
    fx.spawn(HALO, t, x, H * 1.6, z, { life: .55, s0: 46 * k, a: 1 });
    fx.spawn(HALO, t, x, .5, z, { life: .9, s0: 110 * k, a: .75, stretch: FLAT });
    fx.glowAt(t, x, H * 1.5, z, 7);
    // tongues of fire thrown up through the deck
    for (let i = 0; i < 9; i++) {
      const s = between(3, 5.5) * k, u = [spread(.8), between(.7, 1.6), spread(.8)], l = Math.hypot(...u), reach = s * 2.6;
      fx.spawn(FLASH, t + Math.random() * .08, x + u[0] / l * reach, H * .6 + u[1] / l * reach, z + u[2] / l * reach,
        { life: between(.22, .45), s0: s, stretch: 2.7, dx: u[0] / l, dy: u[1] / l, dz: u[2] / l });
    }
    // the fireball: smoke that starts white hot and cools to soot
    for (let i = lean ? 34 : 60; i--;) {
      const up = Math.pow(Math.random(), .8), along = spread(L * .32), d = between(.12, .26);
      fx.spawn(SMOKE, t + Math.random() * .12, x + ax * along, H * .7, z + az * along, {
        life: between(9, 16), vx: ax * along * between(.4, 1.3) + spread(13), vy: (8 + up * 62) * k, vz: az * along * between(.4, 1.3) + spread(13),
        drag: 1.35, rise: between(.3, .8), wind: 1, grow: 3.4, fade: .05, heat: between(2, 4), cool: between(1.1, 2.2),
        s0: between(1.6, 3) * k, s1: between(6, 14) * k * (lean ? 1.15 : 1), a: between(.62, .88), r: d * 1.1, g: d, b: d * .94,
      });
    }
    // powder smoke rolling out low over the water
    for (let i = lean ? 10 : 22; i--;) {
      const a = Math.random() * Math.PI * 2, v = between(22, 46) * k;
      fx.spawn(SMOKE, t + .06, x, 2.5, z, {
        life: between(5, 9), vx: Math.sin(a) * v, vy: between(0, 2), vz: Math.cos(a) * v, drag: 1.5, ground: 0, wind: 1, grow: 3, heat: .9, cool: 3,
        s0: 2 * k, s1: between(5, 8.5) * k, a: .5, r: .74, g: .7, b: .66,
      });
    }
    for (let i = lean ? 40 : 90; i--;) fx.spawn(SPARK, t, x, H, z, {
      life: between(.8, 2.8), vx: spread(38), vy: between(12, 66), vz: spread(38), drag: .7, fall: 6.5, s0: between(.18, .42),
    });
    for (let i = lean ? 30 : 64; i--;) {
      const spar = i % 9 === 0, along = spread(L * .4);
      this.debris.add({
        x: x + ax * along, y: H * between(.6, 1.4), z: z + az * along, vx: spread(26), vy: between(14, 50), vz: spread(26),
        size: spar ? [.5, .5, between(6, 13) * k] : [between(.3, 1.3), between(.15, .4), between(1, 4)],
        color: TIMBER[i % 4], life: between(18, 34), burning: i % 3 === 0,
      });
    }
    this.foam(x, z, 8 * k, 64 * k, 3.6, 1, .95);
    this.foam(x, z, 10 * k, 30 * k, 9, .15, .8);
    for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2 + spread(.3), r = between(14, 26) * k; this.splash(x + Math.sin(a) * r, z + Math.cos(a) * r, between(1.3, 2.4)); }
  }

  /** Water breaking over a hull as it goes under; called many times a second. */
  boil(p: THREE.Vector3, size: number): void {
    this.foam(p.x + spread(size * .4), p.z + spread(size * .4), size * .25, size * between(.7, 1.2), between(2.5, 5), .1, .6);
    if (Math.random() < .4) this.splash(p.x + spread(size * .3), p.z + spread(size * .3), between(.45, .85));
  }
  /** The last of the ship goes: trapped air bursts up and wreckage floats free. */
  swallow(x: number, z: number, L: number): void {
    this.foam(x, z, L * .15, L * .75, 11, .1, .9);
    this.foam(x, z, L * .2, L * 1.1, 6, .9, .65);
    for (let i = 0; i < 5; i++) this.splash(x + spread(L * .2), z + spread(L * .2), between(1, 1.9));
    this.flotsam(x, z, L * .4, this.lean ? 6 : 14);
  }
  flotsam(x: number, z: number, r: number, n: number): void {
    for (let i = 0; i < n; i++) this.debris.add({
      x: x + spread(r), y: -.6, z: z + spread(r), vx: spread(1.5), vy: 2, vz: spread(1.5), color: TIMBER[i % 4], life: between(16, 34),
      size: i % 6 ? [between(.4, 1.4), .3, between(1, 3.4)] : [.45, .45, between(5, 10)],
    });
  }

  update(dt: number): void {
    this.t += dt;
    this.fx.clearLoose();
    this.debris.update(dt, this.wind, {
      splash: (x, z, k) => this.splash(x, z, k),
      flame: (x, y, z, seed) => this.fx.addLoose(x, y + .5, z, true, (this.t * 1.7 + seed) % 1, seed, 1.5),
      trail: (x, y, z) => this.fx.spawn(SMOKE, this.t, x, y, z, { life: between(1.2, 2.4), s0: .4, s1: between(1, 1.9), a: .42, r: .3, g: .28, b: .27, wind: 1, heat: 1, cool: 5, grow: 2 }),
    });
    this.fx.update(this.t);
  }
}
