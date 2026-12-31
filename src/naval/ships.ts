// ships.ts - a ship in the scene: model, sails and flags that answer the
// wind, damage you can see, and the marks drawn on the water around it.
import * as THREE from 'three';
import { ARC, SHOT, type Team } from './data.ts';
import { isFree, pickTarget, wrap, type Battle, type Ship } from './battle.ts';
import { flagTexture } from './flags.ts';
import { modelOf, type Model } from './models.ts';
import { dispose } from './scene.ts';

export const TEAM_COLOR: Record<Team, string> = { 0: '#79b8e8', 1: '#ff8069' };
const hullMaterial = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
const sailMaterial = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, emissive: '#8f7a55', emissiveIntensity: .42 });
const ropeMaterial = new THREE.LineBasicMaterial({ color: '#2b231c', transparent: true, opacity: .62 });
const PLAIN_VERTEX = 'varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}';
const WAKE_FRAGMENT = `varying vec2 u;uniform float a;void main(){
  float x=abs(u.x-.5)*2.,w=.22+u.y*.7,edge=smoothstep(.16,0.,abs(x-w*.9));
  gl_FragColor=vec4(.95,.96,.9,(edge*.8+smoothstep(w,0.,x)*.3)*(1.-u.y)*a*smoothstep(0.,.08,u.y));}`;
/** Dark water and a broken line of foam hugging the hull, so ships sit in the sea. */
const SHADE_FRAGMENT = `varying vec2 u;uniform float a;void main(){
  vec2 p=(u-.5)*2.;float r=length(p),foam=smoothstep(.1,0.,abs(r-.74+.04*sin(atan(p.y,p.x)*13.)))*a;
  gl_FragColor=vec4(mix(vec3(.02,.09,.12),vec3(.95,.96,.9),foam),max(smoothstep(1.,.45,r)*.5,foam*.6));}`;
// Broadside arc: filled as far as that side has reloaded.
const FAN_VERTEX = 'attribute float reach;varying float v;void main(){v=reach;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}';
const FAN_FRAGMENT = `varying float v;uniform float load,far;uniform vec3 c;void main(){
  if(v>far)discard;float k=v/far,edge=smoothstep(.975,1.,k);
  gl_FragColor=vec4(c,(k<load?.2*(1.-k*.55):.04)+edge*.5);}`;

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
function flagGeometry(w: number, h: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h, 8, 1), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const d = p.getX(i) / w + .5; p.setZ(i, Math.sin(d * 7) * w * .05 * d); }
  g.computeVertexNormals();
  return g.rotateY(Math.PI / 2).translate(0, -h / 2, -w / 2); // hoist at the origin, flying aft
}

/** The model alone, also used for the pictures on the fleet screen. */
export function shipBody(o: { c: Ship['c'] }): { tilt: THREE.Group; model: Model; sails: { m: THREE.Mesh; cuts: number[]; square: boolean }[]; oars: THREE.Mesh | null; flag: THREE.Mesh } {
  const model = modelOf(o.c), tilt = new THREE.Group();
  tilt.add(new THREE.Mesh(model.hull, hullMaterial), new THREE.LineSegments(model.rigging, ropeMaterial));
  const sails = model.sails.map(({ z, y, kind, geo, cuts }) => {
    // Own geometry object, shared buffers: each ship loses its own sails.
    const own = new THREE.BufferGeometry();
    for (const name of Object.keys(geo.attributes)) own.setAttribute(name, geo.attributes[name]);
    const m = new THREE.Mesh(own, sailMaterial);
    m.position.set(0, y, z);
    tilt.add(m);
    return { m, cuts, square: kind === 'square' };
  });
  const oars = model.oars ? new THREE.Mesh(model.oars, hullMaterial) : null;
  if (oars) tilt.add(oars);
  const size = 5 + model.L * .13, map = flagTexture(o.c.colours);
  const flag = new THREE.Mesh(flagGeometry(size, size * .6), new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: .4 }));
  flag.position.set(model.flag[0], model.flag[1] + size * .9, model.flag[2]);
  const staff = new THREE.Mesh(new THREE.BoxGeometry(.25, size * 1.1, .25), hullMaterial);
  staff.geometry.setAttribute('color', new THREE.Float32BufferAttribute(Array(72).fill(.2), 3));
  staff.position.set(model.flag[0], model.flag[1] + size * .4, model.flag[2]);
  tilt.add(flag, staff);
  return { tilt, model, sails, oars, flag };
}

export interface ViewState { time: number; real: number; dt: number; chosen: boolean; focused: boolean; bad: boolean; fighting: boolean }
export interface ShipView {
  o: Ship; B: number; H: number; L: number; top: number;
  update(b: Battle, s: ViewState): void;
  strikeFlag(): void;
  /** The magazine went: breaks in two and goes down fast. */
  blowUp(): void;
  /** Seconds since she started to go down, 0 while afloat. */
  sinking: number;
  /** Going down, and part of the hull still shows. */
  hullUp: boolean;
  /** World position of a spot on board: share of the length (bow .5, stern
   *  -.5), of the hull's height, and of the beam. Follows roll and trim. */
  spot(along: number, up: number, across: number, out: THREE.Vector3): THREE.Vector3;
  remove(): void;
}
export function createShipView(scene: THREE.Scene, o: Ship): ShipView {
  const { tilt, model: { B, H, L, top, pennant: head }, sails, oars, flag } = shipBody(o), root = new THREE.Group();
  root.add(tilt);
  const cloth = new THREE.MeshLambertMaterial({ color: TEAM_COLOR[o.team], side: THREE.DoubleSide, emissive: TEAM_COLOR[o.team], emissiveIntensity: .5 });
  const pennant = new THREE.Mesh(flagGeometry(L * .3, 1), cloth);
  pennant.position.set(...head);
  tilt.add(pennant);

  const water = new THREE.Group(); // marks on the water, not tilted
  const onWater = (geo: THREE.BufferGeometry, mat: THREE.Material, order: number) => {
    const m = new THREE.Mesh(geo, mat); m.renderOrder = order; m.frustumCulled = false; water.add(m); return m;
  };
  const washed = (fragmentShader: string) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { a: { value: 0 } }, vertexShader: PLAIN_VERTEX, fragmentShader });
  const shadeMat = washed(SHADE_FRAGMENT), shade = onWater(new THREE.PlaneGeometry(B * 1.65, L * 1.42).rotateX(-Math.PI / 2), shadeMat, 1);
  const wakeMat = washed(WAKE_FRAGMENT), wake = onWater(new THREE.PlaneGeometry(B * 3.4, L * 2.3).rotateX(-Math.PI / 2), wakeMat, 1);
  const fans = [0, 1].map(side => {
    const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexShader: FAN_VERTEX, fragmentShader: FAN_FRAGMENT,
      uniforms: { load: { value: 1 }, far: { value: 1 }, c: { value: new THREE.Color() } } });
    return { m: onWater(fanGeometry(side, o.c.range), mat, 2), u: mat.uniforms, side: side as 0 | 1 };
  });
  const ringMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: .8, depthWrite: false });
  const ring = onWater(new THREE.RingGeometry(L * .64, L * .64 + 1.5, 48).rotateX(-Math.PI / 2), ringMat, 2);
  const courseMat = new THREE.MeshBasicMaterial({ color: '#f3e9d2', transparent: true, opacity: .6, depthWrite: false, side: THREE.DoubleSide });
  const course = onWater(new THREE.PlaneGeometry(1.4, 1).rotateX(-Math.PI / 2), courseMat, 2);
  const mark = onWater(new THREE.RingGeometry(3.5, 5.2, 24).rotateX(-Math.PI / 2), courseMat, 2);
  scene.add(root, water);

  // A blown-up hull is drawn twice, each copy cut off at the break.
  let halves: { g: THREE.Group; end: 1 | -1; cut: THREE.Plane; mats: THREE.Material[] }[] = [];
  const ease = (v: number) => { const k = Math.min(1, Math.max(0, v)); return k * k * (3 - 2 * k); };
  /** How far down after `s` seconds: settles, then plunges. */
  const depthAt = (s: number, quick: number) => H * .6 * ease(s * quick / 7) + Math.max(0, s * quick - 5) ** 1.7 * .5;

  let roll = 0;
  const view: ShipView = {
    o, B, H, L, top, sinking: 0, hullUp: false,
    spot(along, up, across, out) { return tilt.localToWorld(out.set(across * B, up * H, along * L)); },
    blowUp() {
      if (halves.length) return;
      sails.forEach((s, i) => { if (i % 2) s.m.visible = false; else s.m.geometry.setDrawRange(0, s.cuts[Math.min(1, s.cuts.length - 1)]); });
      view.strikeFlag();
      halves = ([1, -1] as const).map(end => {
        const g = tilt.clone(), cut = new THREE.Plane(), mats: THREE.Material[] = [];
        g.traverse(q => {
          const m = q as THREE.Mesh;
          if (!m.material) return;
          m.material = (m.material as THREE.Material).clone();
          m.material.clippingPlanes = [cut];
          mats.push(m.material);
        });
        root.add(g);
        return { g, end, cut, mats };
      });
      tilt.visible = false;
    },
    strikeFlag() { flag.visible = pennant.visible = false; },
    remove() {
      scene.remove(root, water);
      for (const s of sails) s.m.geometry.dispose();
      for (const h of halves) for (const m of h.mats) m.dispose();
      flag.geometry.dispose(); (flag.material as THREE.Material).dispose(); pennant.geometry.dispose(); cloth.dispose(); dispose(water);
    },
    update(b, { time, real, dt, chosen, focused, bad, fighting }) {
      const ok = o.state === 'ok', gone = o.state === 'sunk';
      if (gone) view.sinking += dt;
      const s = view.sinking, quick = halves.length ? 1.7 : 1, depth = depthAt(s, quick);
      view.hullUp = gone && depth < H + L * .3;
      roll += (o.heel - roll) * Math.min(1, real * 3);
      root.visible = depth < top + 8;
      root.position.set(o.x, Math.sin(time * 1.1 + o.id * 2) * .4 * (1 - ease(s / 6)) - depth, o.z);
      root.rotation.y = o.h;
      const off = wrap(b.windTo - o.h), lean = Math.sin(off) * -.045 * Math.min(1, o.v / 8);
      // Some go down by the bow, some by the stern, listing to either side.
      const end = o.id % 2 ? 1 : -1, list = o.id % 4 < 2 ? 1 : -1;
      tilt.rotation.z = roll * -.7 + lean + Math.sin(time * .8 + o.id) * .016 + list * (.16 * ease(s / 5) + .4 * ease((s - 5) / 9));
      tilt.rotation.x = Math.sin(time * .95 + o.id * 3) * .012 + end * (.07 * ease(s / 6) + .7 * ease((s - 5) / 9));
      for (const h of halves) { // broken ends go under first
        h.g.rotation.set(-h.end * (.1 * ease(s / 1.5) + .75 * ease((s - 1) / 7)), 0, h.end * list * .35 * ease(s / 6));
        h.g.position.z = h.end * (1 + 5 * ease(s / 3));
        h.g.updateWorldMatrix(true, false);
        h.cut.setComponents(0, .3 * h.end, h.end, 0).normalize().applyMatrix4(h.g.matrixWorld);
      }
      const brace = Math.max(-.75, Math.min(.75, off * .45)), sheet = -Math.sin(off) * .5;
      const set = !ok ? .1 : o.order.k === 'stop' ? .2 : o.order.k === 'go' ? o.set : o.order.sail;
      sails.forEach(({ m, cuts, square }, i) => {
        m.rotation.y += ((square ? brace : sheet) - m.rotation.y) * Math.min(1, real * 1.5);
        m.scale.y += ((square ? .5 + .5 * set : .75 + .25 * set) - m.scale.y) * Math.min(1, real);
        // Topmost sails go first, and not from every mast at once.
        if (gone) return; // sails stay as they were
        const n = cuts.length - 1, left = o.sail > .8 ? n : Math.max(0, Math.min(n, Math.ceil(n * o.sail * 1.15 - (i % 2) * .5)));
        m.geometry.setDrawRange(0, cuts[left]);
      });
      if (oars) { oars.rotation.y = Math.sin(time * 2.4 + o.id) * .16 * Math.min(1, o.v / 3); oars.position.y = Math.cos(time * 2.4 + o.id) * .35 * Math.min(1, o.v / 3); }
      flag.rotation.y = wrap(off + Math.PI) + Math.sin(time * 3.6 + o.id) * .16;
      pennant.rotation.y = wrap(off + Math.PI) + Math.sin(time * 4.4 + o.id * 2) * .2;
      for (const m of [shade, wake]) m.rotation.y = o.h;
      shade.position.set(o.x, .22, o.z);
      wake.position.set(o.x - Math.sin(o.h) * L * .85, .25, o.z - Math.cos(o.h) * L * .85);
      wakeMat.uniforms.a.value = gone ? 0 : Math.min(1, o.v / 12) * .75;
      shadeMat.uniforms.a.value = .35 + Math.min(.6, o.v / 16);
      shade.visible = !gone;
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
      const q = o.order, line = fighting && ok && chosen && q.k === 'go' && !isFree(b, o);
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

/** Outlines on the water showing where a drawn line will put each ship. */
export class LinePreview {
  private group = new THREE.Group(); private ghosts: THREE.Mesh[] = []; private arrow: THREE.Mesh;
  private ok = new THREE.MeshBasicMaterial({ color: '#ffd36b', transparent: true, opacity: .62, depthWrite: false, side: THREE.DoubleSide });
  private bad = new THREE.MeshBasicMaterial({ color: '#ff3b20', transparent: true, opacity: .62, depthWrite: false, side: THREE.DoubleSide });
  constructor(scene: THREE.Scene) {
    this.arrow = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape([[-3, 0], [3, 0], [3, 22], [9, 22], [0, 38], [-9, 22], [-3, 22]].map(([x, y]) => new THREE.Vector2(x, y)))).rotateX(Math.PI / 2), this.ok);
    this.group.add(this.arrow); this.group.visible = false; this.group.renderOrder = 3;
    scene.add(this.group);
  }
  /** `lead` places the heading arrow: ahead of that ship. */
  show(poses: { o: Ship; x: number; z: number; h: number }[], legal: boolean): void {
    this.group.visible = poses.length > 0;
    if (!poses.length) return;
    while (this.ghosts.length < poses.length) {
      const s = new THREE.Shape();
      s.moveTo(0, .5); s.quadraticCurveTo(.16, .3, .15, 0); s.lineTo(.11, -.5); s.lineTo(-.11, -.5); s.lineTo(-.15, 0); s.quadraticCurveTo(-.16, .3, 0, .5);
      const m = new THREE.Mesh(new THREE.ShapeGeometry(s).rotateX(Math.PI / 2), this.ok);
      m.renderOrder = 3; this.ghosts.push(m); this.group.add(m);
    }
    this.ghosts.forEach((m, i) => {
      const p = poses[i];
      m.visible = !!p;
      if (!p) return;
      m.material = legal ? this.ok : this.bad;
      m.position.set(p.x, .8, p.z); m.rotation.y = p.h; m.scale.setScalar(p.o.c.len * .95);
    });
    const p = poses[0];
    this.arrow.material = legal ? this.ok : this.bad; this.arrow.renderOrder = 3;
    this.arrow.position.set(p.x + Math.sin(p.h) * p.o.c.len * .6, .85, p.z + Math.cos(p.h) * p.o.c.len * .6);
    this.arrow.rotation.y = p.h;
  }
  hide(): void { this.group.visible = false; }
}
