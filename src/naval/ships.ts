// ships.ts - ship models and the marks drawn on the water around them.
// Every class is merged into a few meshes, so twenty ships stay cheap.
import * as THREE from 'three';
import { ARC, CLASS, SHOT, type ShipClass, type Team } from './data.ts';
import { isFree, pickTarget, wrap, type Battle, type Ship } from './battle.ts';
import { dispose, lambert } from './scene.ts';

export const TEAM_COLOR = ['#79b8e8', '#ff8069'];
type HullClass = Exclude<ShipClass, 'battery'>;
/** Beam, height of the rail, mast height, rows of gunports, ports per row. */
const DIM: Record<HullClass, { B: number; H: number; mast: number; rows: number[]; ports: number }> = {
  first: { B: 14.5, H: 13, mast: 54, rows: [.35, .56, .78], ports: 12 },
  heavy: { B: 12, H: 10, mast: 46, rows: [.4, .68], ports: 11 },
  light: { B: 9, H: 7, mast: 37, rows: [.52], ports: 9 },
  sloop: { B: 7, H: 4.8, mast: 28, rows: [.55], ports: 6 },
};
const DARK = '#231f1d', SPAR = '#6a4a2c', GILT = '#e0b04c';

function hullGeometry(L: number, B: number, H: number, stripe: string): THREE.BufferGeometry {
  const levels = [[-3, .55], [0, .94], [H * .3, 1.04], [H * .52, 1.03], [H * .72, .97], [H, .9]];
  const bands = ['#2a2320', stripe, DARK, stripe, '#2a2320'], pos: number[] = [], col: number[] = [], k = new THREE.Color();
  const half = (t: number, l: number) => B / 2 * levels[l][1] * (t > .35
    ? Math.sqrt(Math.max(0, 1 - ((t - .35) / .65) ** 2.3)) * (l < 1 && t > .8 ? .8 : 1)
    : t < -.5 ? 1 + (.5 + t) * (l < 1 ? .83 : .5) : 1);
  const point = (t: number, l: number, side: number, up = 0) => [side * half(t, l),
    levels[l][0] + up + (l > 1 ? t * t * H * (t < 0 ? .34 : .16) * (l / 5) : 0),
    t * L / 2 + (l > 2 && t > .9 ? (l - 2) * .5 : 0)];
  const quad = (a: number[], b: number[], c: number[], d: number[], color: string) => {
    k.set(color);
    for (const p of [a, b, c, a, c, d]) { pos.push(...p); col.push(k.r, k.g, k.b); }
  };
  for (let i = 0; i < 18; i++) {
    const a = -1 + i / 9, b = -1 + (i + 1) / 9;
    for (let l = 0; l < 5; l++) {
      quad(point(a, l, 1), point(b, l, 1), point(b, l + 1, 1), point(a, l + 1, 1), bands[l]);
      quad(point(b, l, -1), point(a, l, -1), point(a, l + 1, -1), point(b, l + 1, -1), bands[l]);
    }
    quad(point(a, 4, -1, .4), point(a, 4, 1, .4), point(b, 4, 1, .4), point(b, 4, -1, .4), '#b98d58');
  }
  for (let l = 0; l < 5; l++) quad(point(-1, l, -1), point(-1, l, 1), point(-1, l + 1, 1), point(-1, l + 1, -1), l === 2 || l === 3 ? GILT : '#3a2a20');
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/** A square sail bellied out by the wind. */
function sailGeometry(w: number, h: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h, 6, 4), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) / w * 2, y = p.getY(i) / h + .5;
    p.setZ(i, (1 - x * x) * Math.sin(Math.PI * Math.min(1, y * .9 + .12)) * h * .34);
    p.setX(i, p.getX(i) * (1 - y * .17));
  }
  g.computeVertexNormals();
  return g;
}

interface Part { geo: THREE.BufferGeometry; color?: string; at?: [number, number, number] }
function merge(parts: Part[]): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], col: number[] = [], k = new THREE.Color();
  for (const { geo, color, at } of parts) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (at) g.translate(...at);
    if (!g.attributes.normal) g.computeVertexNormals();
    for (const v of g.attributes.position.array) pos.push(v);
    for (const v of g.attributes.normal.array) nor.push(v);
    if (color) { k.set(color); for (let i = 0; i < g.attributes.position.count; i++) col.push(k.r, k.g, k.b); }
    else for (const v of g.attributes.color.array) col.push(v);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return out;
}

interface Model { B: number; H: number; L: number; mast: number; hull: THREE.BufferGeometry; masts: { z: number; geo: THREE.BufferGeometry }[] }
const models = new Map<string, Model>();
function modelOf(cls: HullClass, team: Team): Model {
  const key = cls + team, known = models.get(key);
  if (known) return known;
  const { B, H, mast, rows, ports } = DIM[cls], L = CLASS[cls].len * .84;
  const hull: Part[] = [{ geo: hullGeometry(L, B, H, team ? '#d9873c' : '#e2bd68') }];
  for (const r of rows) for (let j = 0; j < ports; j++) for (const s of [-1, 1]) {
    const z = -L * .38 + j * L * .7 / ports;
    hull.push({ geo: new THREE.BoxGeometry(.7, 1.1, 1.3), color: '#1d1a18', at: [s * B / 2 * 1.03, H * r + z * z / (L * L) * H * .3, z] });
  }
  const steps: [number, number][] = cls === 'sloop' ? [[-L * .2, .85], [L * .2, 1]] : [[-L * .29, .76], [-L * .02, 1], [L * .27, .9]];
  const masts = steps.map(([z, k]) => {
    const h = mast * k, sails: Part[] = [];
    hull.push({ geo: new THREE.CylinderGeometry(.25, .65, h, 6), color: SPAR, at: [0, H * .6 + h / 2, z] });
    let y = 3.2; // above the rail: sails scale from there when furled
    for (const [wide, tall] of [[2.15, .3], [1.75, .29], [1.25, .2]]) {
      const sh = h * tall, sw = B * wide * (k * .4 + .6);
      sails.push({ geo: sailGeometry(sw, sh), color: '#ffffff', at: [0, y + sh / 2, .8] },
        { geo: new THREE.CylinderGeometry(.22, .22, sw * .95, 4).rotateZ(Math.PI / 2), color: '#7a5a3a', at: [0, y + sh, .4] });
      y += sh + .8;
    }
    return { z, geo: merge(sails) };
  });
  const jib = new THREE.BufferGeometry();
  jib.setAttribute('position', new THREE.Float32BufferAttribute([0, H + 5.5, L * .74, 0, H + mast * .62, L * .27, 0, H + 4, L * .36], 3));
  hull.push({ geo: new THREE.CylinderGeometry(.2, .5, L * .34, 6).rotateX(1.2), color: SPAR, at: [0, H + 3.4, L * .62] },
    { geo: jib, color: '#f0e0bd' }, { geo: new THREE.BoxGeometry(.3, 9, .3), color: SPAR, at: [0, H * 1.35 + 3, -L * .5] });
  for (const s of [-1, 1]) hull.push({ geo: new THREE.BoxGeometry(1, 1.6, 1), color: GILT, at: [s * B * .33, H * 1.5, -L * .49] });
  const model = { B, H, L, mast, hull: merge(hull), masts };
  models.set(key, model);
  return model;
}

const hullMaterial = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
const sailMaterial = new THREE.MeshLambertMaterial({ vertexColors: true, color: '#f6ead0', side: THREE.DoubleSide, emissive: '#a08a62', emissiveIntensity: .5 });
const PLAIN_VERTEX = 'varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}';
const WAKE_FRAGMENT = `varying vec2 u;uniform float a;void main(){
  float x=abs(u.x-.5)*2.,w=.22+u.y*.7,edge=smoothstep(.16,0.,abs(x-w*.9));
  gl_FragColor=vec4(.95,.96,.9,(edge*.8+smoothstep(w,0.,x)*.3)*(1.-u.y)*a*smoothstep(0.,.08,u.y));}`;
// Broadside arc: filled as far as that side has reloaded.
const FAN_VERTEX = 'attribute float reach;varying float v;void main(){v=reach;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}';
const FAN_FRAGMENT = `varying float v;uniform float load,far;uniform vec3 c;void main(){
  if(v>far)discard;float k=v/far,edge=smoothstep(.975,1.,k);
  gl_FragColor=vec4(c,(k<load?.24*(1.-k*.55):.05)+edge*.5);}`;

function fanGeometry(side: number, range: number): THREE.BufferGeometry {
  const pos: number[] = [], reach: number[] = [], mid = (side ? -1 : 1) * Math.PI / 2, n = 20;
  const corner = (a: number, r: number) => { pos.push(Math.sin(a) * r, 0, Math.cos(a) * r); reach.push(r / range); };
  for (let i = 0; i < n; i++) {
    const a = mid - ARC + 2 * ARC * i / n, b = a + 2 * ARC / n;
    corner(a, 12); corner(a, range); corner(b, range); corner(a, 12); corner(b, range); corner(b, 12);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('reach', new THREE.Float32BufferAttribute(reach, 1));
  return g;
}

export interface ViewState { time: number; real: number; dt: number; chosen: boolean; focused: boolean; bad: boolean; fighting: boolean }
export interface ShipView {
  o: Ship; B: number; H: number; L: number; top: number;
  update(b: Battle, s: ViewState): void;
  strikeFlag(): void;
  /** Blown up: goes down fast. */
  blownUp: boolean;
  remove(): void;
}

export function createShipView(scene: THREE.Scene, o: Ship): ShipView {
  if (o.battery) return { o, B: 22, H: 12, L: 10, top: 34, blownUp: false, update() {}, strikeFlag() {}, remove() {} };
  const { B, H, L, mast, hull, masts } = modelOf(o.cls as HullClass, o.team);
  const root = new THREE.Group(), tilt = new THREE.Group(), color = o.team ? '#c93f2c' : '#2f6fae';
  root.add(tilt);
  tilt.add(new THREE.Mesh(hull, hullMaterial));
  const yards = masts.map(({ z, geo }) => {
    // Own geometry object, shared buffers: each ship loses its own sails.
    const own = new THREE.BufferGeometry(), count = geo.attributes.position.count;
    for (const name of Object.keys(geo.attributes)) own.setAttribute(name, geo.attributes[name]);
    const m = new THREE.Mesh(own, sailMaterial);
    m.position.set(0, H, z);
    tilt.add(m);
    return { m, count };
  });
  const cloth = lambert(color, { side: THREE.DoubleSide, emissive: color, emissiveIntensity: .35 }), flagship = o.cls === 'first';
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(9, 5.5).rotateY(Math.PI / 2).translate(0, 0, -4.5), cloth);
  flag.position.set(0, H * 1.35 + 5, -L * .5);
  const pennant = new THREE.Mesh(new THREE.PlaneGeometry(flagship ? 16 : 10, flagship ? 3.4 : 1.8).rotateY(Math.PI / 2).translate(0, 0, -5), cloth);
  pennant.position.set(0, H * .6 + mast, -L * .02);
  tilt.add(flag, pennant);

  const water = new THREE.Group(); // marks on the water, not tilted
  const onWater = (geo: THREE.BufferGeometry, mat: THREE.Material, order: number) => {
    const m = new THREE.Mesh(geo, mat); m.renderOrder = order; m.frustumCulled = false; water.add(m); return m;
  };
  const wakeMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { a: { value: 0 } }, vertexShader: PLAIN_VERTEX, fragmentShader: WAKE_FRAGMENT });
  const wake = onWater(new THREE.PlaneGeometry(B * 3.4, L * 2.3).rotateX(-Math.PI / 2), wakeMat, 1);
  const fans = [0, 1].map(side => {
    const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexShader: FAN_VERTEX, fragmentShader: FAN_FRAGMENT,
      uniforms: { load: { value: 1 }, far: { value: 1 }, c: { value: new THREE.Color() } } });
    return { m: onWater(fanGeometry(side, o.c.range), mat, 2), u: mat.uniforms, side: side as 0 | 1 };
  });
  const ringMat = new THREE.MeshBasicMaterial({ color: TEAM_COLOR[o.team], transparent: true, opacity: .75, depthWrite: false });
  const ring = onWater(new THREE.RingGeometry(L * .66, L * .66 + 1.6, 48).rotateX(-Math.PI / 2), ringMat, 2);
  const courseMat = new THREE.MeshBasicMaterial({ color: '#f3e9d2', transparent: true, opacity: .6, depthWrite: false, side: THREE.DoubleSide });
  const course = onWater(new THREE.PlaneGeometry(1.6, 1).rotateX(-Math.PI / 2), courseMat, 2);
  const mark = onWater(new THREE.RingGeometry(4, 6, 24).rotateX(-Math.PI / 2), courseMat, 2);
  scene.add(root, water);

  let roll = 0, sunk = 0;
  const view: ShipView = {
    o, B, H, L, top: mast + H + 6, blownUp: false,
    strikeFlag() { cloth.color.set('#ffffff'); cloth.emissive.set('#999999'); },
    remove() { scene.remove(root, water); for (const y of yards) y.m.geometry.dispose(); flag.geometry.dispose(); pennant.geometry.dispose(); cloth.dispose(); dispose(water); },
    update(b, { time, real, dt, chosen, focused, bad, fighting }) {
      const ok = o.state === 'ok', gone = o.state === 'sunk';
      if (gone) sunk += dt * (view.blownUp ? 4 : .8);
      roll += (o.heel - roll) * Math.min(1, real * 3);
      root.visible = sunk < 34;
      root.position.set(o.x, Math.sin(time * 1.1 + o.id * 2) * .5 - sunk * 1.7, o.z);
      root.rotation.y = o.h;
      tilt.rotation.z = roll * -.8 + Math.sin(time * .8 + o.id) * .018 + Math.min(.7, sunk * .03);
      tilt.rotation.x = Math.sin(time * .95 + o.id * 3) * .012 - Math.min(.5, sunk * .025);
      const brace = Math.max(-.75, Math.min(.75, wrap(b.windTo - o.h) * .45));
      const set = !ok ? .1 : o.order.k === 'stop' ? .15 : o.order.k === 'go' ? o.set : o.order.sail;
      yards.forEach(({ m, count }, i) => {
        m.rotation.y += (brace - m.rotation.y) * Math.min(1, real * 1.5);
        m.scale.y += (.5 + .5 * set - m.scale.y) * Math.min(1, real);
        const left = o.sail > .62 ? 3 : o.sail > .38 ? 2 + i % 2 : o.sail > .2 ? 1 + i % 2 : i % 2;
        m.geometry.setDrawRange(0, count * left / 3);
      });
      flag.rotation.y = wrap(b.windTo - o.h + Math.PI) + Math.sin(time * 4 + o.id) * .15;
      wake.position.set(o.x - Math.sin(o.h) * L * .85, .25, o.z - Math.cos(o.h) * L * .85);
      wake.rotation.y = o.h;
      wakeMat.uniforms.a.value = gone ? 0 : Math.min(1, o.v / 12) * .75;
      ring.visible = ok && (chosen || focused || bad);
      ring.position.set(o.x, .5, o.z);
      ringMat.color.set(bad ? '#ff3b20' : TEAM_COLOR[o.team]);
      for (const f of fans) {
        f.m.visible = ok && chosen && fighting;
        if (!f.m.visible) continue;
        f.m.position.set(o.x, .4, o.z);
        f.m.rotation.y = o.h;
        f.u.load.value = o.load[f.side];
        f.u.far.value = SHOT[o.shot].range;
        f.u.c.value.set(o.load[f.side] >= 1 && pickTarget(b, o, f.side) ? '#ffc34d' : '#f3e9d2');
      }
      const q = o.order, line = fighting && ok && chosen && q.k === 'go' && (o.solo || !isFree(b, o));
      course.visible = mark.visible = line;
      if (line && q.k === 'go') {
        course.position.set((o.x + q.x) / 2, .6, (o.z + q.z) / 2);
        course.rotation.y = Math.atan2(q.x - o.x, q.z - o.z);
        course.scale.z = Math.hypot(q.x - o.x, q.z - o.z);
        mark.position.set(q.x, .6, q.z);
      }
    },
  };
  return view;
}
