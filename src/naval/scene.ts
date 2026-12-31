// scene.ts - renderer, sky, sea, islands and the coastal battery.
import * as THREE from 'three';
import type { SeaMap } from './data.ts';

const HORIZON = 'vec3(.91,.776,.604)';
const SUN = new THREE.Vector3(-.62, .42, .55).normalize();
const FOG_NEAR = 700, FOG_FAR = 2100, MAX_PADS = 10;

export const lambert = (color: string, more: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial({ color, ...more });

export interface SeaScene {
  renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera;
  setMap(map: SeaMap): void;
  update(time: number, windTo: number): void;
  resize(): void;
}

const SKY_FRAGMENT = `varying vec3 d;uniform vec3 s;
float n(vec2 p){return sin(p.x)*sin(p.y);}
void main(){
  vec3 v=normalize(d);float h=clamp(v.y,0.,1.);
  vec3 c=mix(${HORIZON},vec3(.45,.65,.72),pow(h,.5));
  float q=max(dot(v,s),0.);c+=vec3(1.,.72,.38)*(pow(q,8.)*.28+pow(q,400.)*1.2);
  vec2 p=v.xz/(h+.12);float k=n(p*1.3)+.6*n(p*2.7+1.7)+.35*n(p*5.9+p.yx*2.);
  c=mix(c,vec3(1.,.91,.78),smoothstep(.25,1.3,k)*.6*smoothstep(.02,.25,h));
  gl_FragColor=vec4(c,1.);
}`;

// pad: xy = middle, z = radius, w = 0 unused, 1 shoal, 2 island.
const SEA_FRAGMENT = `precision highp float;
varying vec3 p;uniform float t;uniform vec2 w;uniform vec3 s;uniform vec4 pad[${MAX_PADS}];
vec2 g(vec2 x,vec2 d,float f,float sp){return d*cos(dot(x,d)*f+t*sp);}
void main(){
  vec3 e=cameraPosition-p;float D=length(e);e/=D;
  vec2 x=p.xz,o=vec2(-w.y,w.x);float fd=1./(1.+D*D*.0000035);
  vec2 n=g(x,-w,.11,1.3)*.12+g(x,normalize(-w+o*.6),.21,1.9)*.10+g(x,normalize(-w-o*.8),.37,2.6)*.08
    +g(x,normalize(-w*.7+o),.83,3.7)*.07*fd+g(x,-w,1.3,5.)*.05*fd;
  vec3 N=normalize(vec3(-n.x*fd,1.,-n.y*fd));float fr=pow(1.-max(dot(N,e),0.),4.);
  float shallow=0.,foam=0.;
  for(int i=0;i<${MAX_PADS};i++){
    if(pad[i].w<.5)continue;
    float z=pad[i].z,r=length(x-pad[i].xy)+3.5*sin(x.x*.13+x.y*.09)+2.*sin(x.y*.27);
    if(pad[i].w<1.5)shallow=max(shallow,smoothstep(z+12.,z-14.,r)*.85);
    else{shallow=max(shallow,smoothstep(z+34.,z+2.,r));foam=max(foam,smoothstep(z+13.,z+7.,r+2.*sin(t*1.1+x.x*.2)));}
  }
  vec3 c=mix(vec3(.045,.225,.27),vec3(.08,.33,.36),n.x*2.+.5);
  c=mix(c,vec3(.33,.66,.56),shallow);c=mix(c,vec3(.86,.77,.62),fr*.62);
  c+=vec3(1.,.8,.5)*pow(max(dot(reflect(-e,N),s),0.),90.)*.9;
  // Pale streaks running down the wind.
  vec2 a=vec2(dot(x,o),dot(x,w)-t*13.);
  float st=smoothstep(.988,1.,sin(a.x*.33+sin(a.y*.013)*2.))*smoothstep(.45,1.,sin(a.y*.045+floor(a.x*.0525)*2.4));
  c=mix(c,vec3(.95,.96,.9),st*.38*fd);c=mix(c,vec3(.97,.95,.88),foam*.75);
  gl_FragColor=vec4(mix(c,${HORIZON},smoothstep(${FOG_NEAR}.,${FOG_FAR}.,D)),1.);
}`;

const ripple = (x: number, z: number) => Math.sin(x * .11) * Math.sin(z * .13 + 1) + .5 * Math.sin(x * .27 + z * .19);

/** Ground height, with a level shelf for the battery. */
function heightOn(map: SeaMap, x: number, z: number): number {
  let h = -9;
  for (const c of map.islands) {
    const d = Math.hypot(x - c.x, z - c.z) / (c.r + 4);
    h = Math.max(h, d < 1 ? 1 + (1 - d * d) * c.r * .58 : 1 - (d - 1) * 30);
  }
  if (h > 1) h += ripple(x, z) * Math.min(4, (h - 1) * .3);
  if (map.battery) {
    const d = Math.hypot(x - map.battery.x, z - map.battery.z);
    if (d < 26) h = h * Math.max(0, (d - 16) / 10) + 8 * Math.min(1, (26 - d) / 10);
  }
  return h;
}

function islandMeshes(map: SeaMap, circles: SeaMap['islands']): THREE.Object3D[] {
  const x0 = Math.min(...circles.map(c => c.x - c.r)) - 14, x1 = Math.max(...circles.map(c => c.x + c.r)) + 14;
  const z0 = Math.min(...circles.map(c => c.z - c.r)) - 14, z1 = Math.max(...circles.map(c => c.z + c.r)) + 14;
  const grid = new THREE.PlaneGeometry(x1 - x0, z1 - z0, Math.floor((x1 - x0) / 4), Math.floor((z1 - z0) / 4)).rotateX(-Math.PI / 2);
  const at = grid.attributes.position, colors: number[] = [], k = new THREE.Color();
  for (let i = 0; i < at.count; i++) {
    const x = at.getX(i) + (x0 + x1) / 2, z = at.getZ(i) + (z0 + z1) / 2, h = heightOn(map, x, z);
    at.setXYZ(i, x, Math.max(h, -9), z);
    k.set(h < 3.2 ? '#e3c891' : h < 9 ? '#8c9a4b' : '#64803c').offsetHSL(0, 0, ripple(z * 2, x * 2) * .025);
    colors.push(k.r, k.g, k.b);
  }
  grid.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const ground = grid.toNonIndexed();
  ground.computeVertexNormals();
  grid.dispose();
  const trees = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(4.2, 1), lambert('#ffffff', { flatShading: true }), 170);
  const m = new THREE.Matrix4();
  let n = 0;
  for (let a = 1; n < 170 && a < 4000; a++) {
    const x = x0 + (a * 61.803 % (x1 - x0)), z = z0 + (a * 37.77 % (z1 - z0)), h = heightOn(map, x, z);
    if (h < 7 || (map.battery && Math.hypot(x - map.battery.x, z - map.battery.z) < 30)) continue;
    const s = .7 + (a * .37 % 1) * .7;
    trees.setMatrixAt(n, m.makeScale(s, s * 1.15, s).setPosition(x, h + 2.4 * s, z));
    trees.setColorAt(n++, k.set(['#3f6233', '#4f7337', '#6b8440', '#35552f'][a % 4]));
  }
  trees.count = n;
  return [new THREE.Mesh(ground, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })), trees];
}

function batteryMesh(at: { x: number; z: number }): THREE.Group {
  const g = new THREE.Group(), stone = lambert('#a99b83', { flatShading: true }), dark = lambert('#8a7d69', { flatShading: true });
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, turn = 0) => {
    const mesh = new THREE.Mesh(geo, mat); mesh.position.set(x, y, z); mesh.rotation.y = turn; g.add(mesh);
  };
  g.position.set(at.x, 7, at.z);
  add(new THREE.CylinderGeometry(13, 15, 9, 6, 1), stone, 0, 3, 0);
  add(new THREE.CylinderGeometry(11, 11, .6, 6), lambert('#c9b88f'), 0, 7.6, 0);
  for (let i = 0; i < 12; i++) { const a = i / 6 * Math.PI + .13; add(new THREE.BoxGeometry(3.6, 3, 2.4), dark, Math.sin(a) * 12, 9, Math.cos(a) * 12, a); }
  const iron = lambert('#1d1a18');
  for (let i = 0; i < 6; i++) { const a = i / 3 * Math.PI + .4; add(new THREE.CylinderGeometry(.6, .8, 6, 6).rotateX(Math.PI / 2), iron, Math.sin(a) * 12, 9.3, Math.cos(a) * 12, a); }
  add(new THREE.BoxGeometry(7, 6, 8), lambert('#7a5b41'), 0, 10, 0);
  add(new THREE.BoxGeometry(.5, 20, .5), lambert('#6a4a2c'), 0, 17, 0);
  return g;
}

/** Free a finished group's geometry and materials. */
export function dispose(root: THREE.Object3D): void {
  root.traverse(o => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    for (const k of Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) k.dispose();
  });
}

export function createScene(canvas: HTMLCanvasElement, coarse: boolean): SeaScene {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, coarse ? 1.6 : 2));
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(46, 1, 2, 4000);
  scene.fog = new THREE.Fog('#e8c69a', FOG_NEAR, FOG_FAR);
  scene.add(new THREE.HemisphereLight('#ffeed2', '#2b5a62', 1.35));
  const sun = new THREE.DirectionalLight('#ffdca6', 2.6);
  sun.position.copy(SUN).multiplyScalar(500);
  scene.add(sun);
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(3000, 24, 14), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: { s: { value: SUN } }, fragmentShader: SKY_FRAGMENT,
    vertexShader: 'varying vec3 d;void main(){d=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  })));
  const pads = Array.from({ length: MAX_PADS }, () => new THREE.Vector4(0, 0, 1, 0));
  const uniforms = { t: { value: 0 }, w: { value: new THREE.Vector2(1, 0) }, s: { value: SUN }, pad: { value: pads } };
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    uniforms, fragmentShader: SEA_FRAGMENT,
    vertexShader: 'varying vec3 p;void main(){vec4 q=modelMatrix*vec4(position,1.);p=q.xyz;gl_Position=projectionMatrix*viewMatrix*q;}',
  })));

  let land: THREE.Group | null = null, shown: SeaMap | null = null;
  return {
    renderer, scene, camera,
    setMap(map) {
      if (map === shown) return;
      shown = map;
      if (land) { scene.remove(land); dispose(land); }
      land = new THREE.Group();
      scene.add(land);
      pads.forEach(p => p.set(0, 0, 1, 0));
      [...map.shoals.map(c => ({ c, w: 1 })), ...map.islands.map(c => ({ c, w: 2 }))].slice(0, MAX_PADS)
        .forEach(({ c, w }, i) => pads[i].set(c.x, c.z, c.r, w));
      const groups: SeaMap['islands'][] = [];
      for (const c of map.islands) {
        const near = groups.find(g => g.some(q => Math.hypot(q.x - c.x, q.z - c.z) < q.r + c.r));
        if (near) near.push(c); else groups.push([c]);
      }
      for (const g of groups) land.add(...islandMeshes(map, g));
      const rock = lambert('#7b7263', { flatShading: true });
      map.shoals.forEach((c, i) => {
        for (let j = 0; j < 4; j++) {
          const a = j * 1.7 + i * 2, m = new THREE.Mesh(new THREE.DodecahedronGeometry(2 + j % 2 * 1.3), rock);
          m.position.set(c.x + Math.cos(a) * c.r * .45, -.4, c.z + Math.sin(a) * c.r * .45);
          m.rotation.set(j, a, i);
          land!.add(m);
        }
      });
      if (map.battery) land.add(batteryMesh(map.battery));
    },
    update(time, windTo) { uniforms.t.value = time; uniforms.w.value.set(Math.sin(windTo), Math.cos(windTo)); },
    resize() {
      renderer.setSize(innerWidth, innerHeight, false);
      camera.aspect = innerWidth / innerHeight;
      camera.updateProjectionMatrix();
    },
  };
}
