// scene.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import { flattenGroup } from './art/art';
import { buildBallista, buildBanner as artBanner, buildCannon, buildTent } from './art/equipment';
import { mulberry32 } from './ballistics';
import { $, G, clamp, type FeatureRT, type Gun, type Unit } from './core';
import { ARTILLERY } from './data/weapons/index';
import { drawFlag, flagKeyFor, type FlagKey } from './flags';
import { updateRotateHint } from './hud';
import { type Feature, type Side } from './data/types';
import { WALL_H } from './sim';
import { distToSegment, groundH, inWoods, terrainField, zoneAt } from './terrain';
import { planTrees, type PlannedTree } from './woods';
import * as THREE from 'three';

// ============================================================ three setup
export const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });

renderer.shadowMap.enabled = true;

renderer.shadowMap.type = THREE.PCFSoftShadowMap;

renderer.outputColorSpace = THREE.SRGBColorSpace;

renderer.toneMapping = THREE.ACESFilmicToneMapping;

renderer.toneMappingExposure = 1.08;

$('app').appendChild(renderer.domElement);

export const scene = new THREE.Scene();

scene.background = new THREE.Color(0x9db8c8);

export const camera = new THREE.PerspectiveCamera(50, 1, 0.5, 1400);

export const hemi = new THREE.HemisphereLight(0xcfe4f2, 0x5d6b46, 0.95);

scene.add(hemi);

export const sun = new THREE.DirectionalLight(0xfff0d0, 2.4);

sun.castShadow = true;

sun.shadow.mapSize.set(2048, 2048);

sun.shadow.camera.left = -190;

sun.shadow.camera.right = 190;

sun.shadow.camera.top = 190;

sun.shadow.camera.bottom = -190;

sun.shadow.camera.far = 700;

sun.shadow.bias = -0.0006;

scene.add(sun);

scene.add(sun.target);

export function applyCamera() {
  // bound the camera so the map-edge void is never in frame (Ian approved)
  G.cam.x = clamp(G.cam.x, -205, 205);
  G.cam.z = clamp(G.cam.z, -148, 148);
  G.cam.dist = clamp(G.cam.dist, 20, 300);
  G.cam.pitch = clamp(G.cam.pitch, 0.32, 1.25);
  const cp = Math.cos(G.cam.pitch), sp = Math.sin(G.cam.pitch);
  const tx = G.cam.x, tz = G.cam.z, ty = groundH(G.cam.x, G.cam.z);
  camera.position.set(tx - Math.sin(G.cam.yaw) * cp * G.cam.dist, ty + sp * G.cam.dist, tz + Math.cos(G.cam.yaw) * cp * G.cam.dist);
  camera.lookAt(tx, ty + 2, tz);
  sun.position.set(tx + Math.sin(G.scenario.sunAngle) * 260, 300, tz + Math.cos(G.scenario.sunAngle) * 260);
  sun.target.position.set(tx, 0, tz);
}

export function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h);
  renderer.setPixelRatio(G.quality === 'high' ? Math.min(2, window.devicePixelRatio || 1) : 1);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}

window.addEventListener('resize', () => { resize(); applyCamera(); updateRotateHint(); });

window.visualViewport?.addEventListener('resize', () => { resize(); applyCamera(); });

window.addEventListener('orientationchange', () => {
  // battle state and camera are untouched; just refit the canvas
  setTimeout(() => { resize(); applyCamera(); updateRotateHint(); }, 60);
});

// procedural canvas textures
export function canvasTexture(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export const grassTex = canvasTexture(512, (g, s) => {
  g.fillStyle = '#6d7f45'; g.fillRect(0,0,s,s);
  const r = mulberry32(77);
  for (let i = 0; i < 9000; i++) {
    const shades = ['#657a40','#71854a','#778c50','#6a7f45','#70854c','#7c8f52'];
    g.fillStyle = shades[Math.floor(r()*shades.length)];
    g.fillRect(r()*s, r()*s, 2+r()*7, 2+r()*5);
  }
  for (let i = 0; i < 260; i++) { g.fillStyle = 'rgba(120,104,64,.35)'; g.beginPath(); g.arc(r()*s, r()*s, 3+r()*14, 0, 7); g.fill(); }
});

grassTex.repeat.set(52, 40);

export const stoneTex = canvasTexture(256, (g, s) => {
  g.fillStyle = '#8d8578'; g.fillRect(0,0,s,s);
  const r = mulberry32(31);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 5; x++) {
    const v = 118 + Math.floor(r()*42);
    g.fillStyle = `rgb(${v},${v-6},${v-18})`;
    g.fillRect(x*52 + (y%2)*24 - 12, y*32+2, 48, 28);
  }
  g.strokeStyle = 'rgba(60,54,44,.7)'; g.lineWidth = 2;
  for (let y = 0; y <= 8; y++) { g.beginPath(); g.moveTo(0,y*32); g.lineTo(s,y*32); g.stroke(); }
});

export const woodTex = canvasTexture(256, (g, s) => {
  g.fillStyle = '#7a5c38'; g.fillRect(0,0,s,s);
  const r = mulberry32(9);
  for (let i = 0; i < 90; i++) {
    g.strokeStyle = `rgba(${70+r()*50},${48+r()*34},22,.55)`; g.lineWidth = 1+r()*3;
    const y = r()*s; g.beginPath(); g.moveTo(0,y); g.bezierCurveTo(s*.3,y+r()*8-4,s*.7,y+r()*8-4,s,y); g.stroke();
  }
});

export const earthTex = canvasTexture(256, (g, s) => {
  g.fillStyle = '#6e5836'; g.fillRect(0,0,s,s);
  const r = mulberry32(55);
  for (let i = 0; i < 5200; i++) {
    const shades = ['#5d4a2c','#7d6740','#8a744a','#4f3f26'];
    g.fillStyle = shades[Math.floor(r()*shades.length)];
    g.fillRect(r()*s, r()*s, 2+r()*6, 2+r()*4);
  }
});

earthTex.repeat.set(4,2);

export function bannerTexture(glyph: string, bg: number): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 128; c.height = 96;
  const g = c.getContext('2d')!;
  g.fillStyle = '#' + bg.toString(16).padStart(6,'0'); g.fillRect(0,0,128,96);
  g.strokeStyle = '#c9a24b'; g.lineWidth = 5; g.strokeRect(4,4,120,88);
  g.fillStyle = '#e8d9a8'; g.strokeStyle = '#e8d9a8';
  g.save(); g.translate(64,48);
  if (glyph === 'eagle') { // stylized eagle / cross-bearer silhouette
    g.beginPath(); g.moveTo(0,-26); g.lineTo(9,-6); g.lineTo(34,-20); g.lineTo(24,4); g.lineTo(10,2);
    g.lineTo(14,26); g.lineTo(0,14); g.lineTo(-14,26); g.lineTo(-10,2); g.lineTo(-24,4); g.lineTo(-34,-20); g.lineTo(-9,-6);
    g.closePath(); g.fill();
  } else if (glyph === 'aurochs') { // aurochs head + star
    g.beginPath(); g.moveTo(-30,-22); g.quadraticCurveTo(-12,-8,-8,4); g.lineTo(-6,28); g.lineTo(6,28); g.lineTo(8,4);
    g.quadraticCurveTo(12,-8,30,-22); g.lineTo(24,-30); g.quadraticCurveTo(8,-18,0,-18); g.quadraticCurveTo(-8,-18,-24,-30);
    g.closePath(); g.fill();
    g.beginPath(); for (let i=0;i<5;i++){ const a=-Math.PI/2+i*Math.PI*2/5; const a2=a+Math.PI/5;
      g.lineTo(Math.cos(a)*9, -34+Math.sin(a)*9); g.lineTo(Math.cos(a2)*4, -34+Math.sin(a2)*4);} g.closePath(); g.fill();
  } else if (glyph === 'crescent') {
    g.beginPath(); g.arc(-4,0,26,0,7); g.fill();
    g.fillStyle = '#' + bg.toString(16).padStart(6,'0');
    g.beginPath(); g.arc(6,0,22,0,7); g.fill();
    g.fillStyle = '#e8d9a8'; g.beginPath(); g.arc(24,-14,5,0,7); g.fill();
  } else if (glyph === 'dragon') { // draco windsock
    g.lineWidth = 7; g.beginPath(); g.moveTo(-34,10); g.quadraticCurveTo(-6,-24,22,-8); g.quadraticCurveTo(36,-2,30,12); g.stroke();
    g.beginPath(); g.moveTo(30,12); g.lineTo(44,2); g.lineTo(42,20); g.closePath(); g.fill();
  } else if (glyph === 'sun') {
    g.beginPath(); g.arc(0,0,15,0,7); g.fill(); g.lineWidth = 5;
    for (let i=0;i<8;i++){ const a=i*Math.PI/4; g.beginPath(); g.moveTo(Math.cos(a)*19,Math.sin(a)*19); g.lineTo(Math.cos(a)*30,Math.sin(a)*30); g.stroke(); }
  } else { // cross
    g.fillRect(-6,-30,12,60); g.fillRect(-24,-14,48,12);
  }
  g.restore();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ============================================================ scene building
export const MAT = {
  stone: new THREE.MeshStandardMaterial({ map: stoneTex, roughness: .95 }),
  wood: new THREE.MeshStandardMaterial({ map: woodTex, roughness: .9 }),
  woodDark: new THREE.MeshStandardMaterial({ color: 0x5d4630, roughness: .92 }),
  earth: new THREE.MeshStandardMaterial({ map: earthTex, roughness: 1 }),
  roof: new THREE.MeshStandardMaterial({ color: 0x7a4030, roughness: .9 }),
  plaster: new THREE.MeshStandardMaterial({ color: 0xdccdb2, roughness: .95 }),
  tent: new THREE.MeshStandardMaterial({ color: 0xd8cdb0, roughness: .95 }),
  tentGrand: new THREE.MeshStandardMaterial({ color: 0x8a2e3a, roughness: .9 }),
  iron: new THREE.MeshStandardMaterial({ color: 0x33363c, roughness: .45, metalness: .75 }),
  bronze: new THREE.MeshStandardMaterial({ color: 0x8a6d3a, roughness: .4, metalness: .8 }),
  rock: new THREE.MeshStandardMaterial({ color: 0x7d7a72, roughness: 1, flatShading: true }),
  water: new THREE.MeshStandardMaterial({ color: 0x3a6b7a, roughness: .15, metalness: .1, transparent: true, opacity: .86 }),
  trunk: new THREE.MeshStandardMaterial({ color: 0x5d4630, roughness: 1 }),
};

export function box(w:number,h:number,d:number,mat:THREE.Material,x=0,y=0,z=0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w,h,d), mat);
  m.position.set(x,y,z); m.castShadow = true; m.receiveShadow = true;
  return m;
}

export function prismRoof(w:number,h:number,d:number,mat:THREE.Material): THREE.Mesh {
  const shape = new THREE.Shape();
  shape.moveTo(-w/2,0); shape.lineTo(w/2,0); shape.lineTo(0,h); shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false });
  geo.translate(0,0,-d/2);
  const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true;
  return m;
}

export function buildTerrain(group: THREE.Group) {
  const W = 520, D = 400, SX = 150, SZ = 116;
  const geo = new THREE.PlaneGeometry(W, D, SX, SZ);
  geo.rotateX(-Math.PI/2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const cGrass = new THREE.Color(0xffffff), cMarsh = new THREE.Color(1.05,0.92,0.58),
        cRock = new THREE.Color(0x9a968e), cSnow = new THREE.Color(0xe8ecec),
        cRoad = new THREE.Color(1.75,1.45,0.95), cField = new THREE.Color(1.45,1.3,0.8),
        cMud = new THREE.Color(0.95,0.78,0.52), tmp = new THREE.Color();
  const winter = G.scenario.id === 'vaslui';
  // tint the apron carries; terrain vertex colors fade to it at the border
  // (winter snow included; night/fog dim both meshes through the same
  // lighting + fog, so no per-weather apron color is needed any more)
  const apronTint = new THREE.Color(0xffffff);
  if (winter) apronTint.lerp(cSnow, .45);
  // Hastings relief tint: the Senlac slope must read as a hill even at the
  // fixed battle-camera pitch, so height/slope drive the grass color -
  // pale dry crest, darker green front slope, wet olive foot/valley,
  // subtle 2m contour banding on the slope face only.
  const hastings = G.scenario.id === 'hastings';
  const cCrestDry = new THREE.Color(1.34,1.25,0.86),
        cSlopeDark = new THREE.Color(0.60,0.78,0.50),
        cFootWet = new THREE.Color(0.64,0.72,0.46);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const h = groundH(x, z);
    pos.setY(i, h);
    const slope = Math.abs(groundH(x+3,z)-h) + Math.abs(groundH(x,z+3)-h);
    tmp.copy(cGrass);
    // plowed field patches (never across the Senlac slope face)
    const field = Math.sin(x*0.011+2) * Math.sin(z*0.013-1);
    if (field > 0.62 && slope < (hastings ? 0.3 : 1.2)) tmp.lerp(cField, 0.55);
    const patch = Math.sin(x*0.045+Math.sin(z*0.03)*2) * Math.sin(z*0.05+1);
    if (patch > .55) tmp.lerp(new THREE.Color(1.18,1.12,.82), .35);
    else if (patch < -.6) tmp.lerp(new THREE.Color(.82,.95,.78), .3);
    if (hastings) {
      tmp.lerp(cCrestDry, clamp((h - 6) / 5, 0, 1) * 0.68);
      tmp.lerp(cSlopeDark, clamp((slope - 0.16) / 0.42, 0, 1) * 0.58);
      if (z > -25) tmp.lerp(cFootWet, clamp((1.7 - h) / 1.9, 0, 1) * 0.62);
      if (slope > 0.14) {
        const band = Math.abs((((h / 2) % 1) + 1) % 1 - 0.5);
        if (band > 0.38) tmp.multiplyScalar(0.92);
      }
    }
    if (zoneAt(x,z,'mud')) tmp.lerp(cMud, .82);
    if (zoneAt(x,z,'marsh')) tmp.lerp(cMarsh, 0.78);
    if (inWoods(x,z)) tmp.lerp(new THREE.Color(0x5d7040), 0.5);
    if (slope > 2.6 || h > 17) tmp.lerp(cRock, clamp((slope-2.2)/4, 0, .9));
    if (winter && h > 1.5) tmp.lerp(cSnow, .45);
    // Lane D: tint width/strength by road class; ford gravel paler
    // than the muddy bank band either side of it.
    if (G.scenario.road) for (const r of G.scenario.road) {
      const halfW = (r.width ?? 8) / 2;
      const d = distToSegment(x,z,r.x1,r.z1,r.x2,r.z2);
      if (d < halfW + .6) {
        const strength = r.cls === 'track' ? .55 : r.cls === 'paved' ? 1 : .88;
        tmp.lerp(r.cls === 'paved' ? cField : cRoad,
          clamp(1-d/(halfW+.6),0,1)*strength);
      }
    }
    if (G.scenario.river) for (const r of G.scenario.river) {
      const d = distToSegment(x,z,r.x1,r.z1,r.x2,r.z2);
      if (d < r.width) tmp.lerp(r.ford ? cRoad : cMud, clamp(1-d/r.width,0,1)*.8);
    }
    // fade tint to the apron tint over the outer 55m so fields/roads/woods
    // dissolve into the apron grass instead of ending at a hard rectangle.
    // Steep ground (pass walls) keeps its rock tint: there the border is a
    // cliff the apron sits behind, not a flat seam.
    const dEdge = Math.min(W/2 - Math.abs(x), D/2 - Math.abs(z));
    if (dEdge < 55) {
      const t = clamp(dEdge/55, 0, 1);
      tmp.lerp(apronTint, (1 - t*t*(3-2*t)) * clamp(1.6 - slope, 0, 1));
    }
    colors[i*3] = tmp.r; colors[i*3+1] = tmp.g; colors[i*3+2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ map: grassTex, vertexColors: true, roughness: 1 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  group.add(mesh);
  // Lane D water ribbon: one strip per connected reach, stations
  // every ~8m, width from the per-vertex river width and surface
  // height from the bake water level (follows the banks along the
  // reach; the old fixed y=-0.55 plane clipped/floated on slopes).
  // UV u runs downstream for a future flow texture (Lane B).
  if (G.scenario.river) {
    const field = terrainField();
    const segs = G.scenario.river;
    const used = new Array(segs.length).fill(false);
    const nearPt = (ax:number, az:number, bx:number, bz:number) =>
      Math.hypot(ax-bx, az-bz) < 1.5;
    for (let start = 0; start < segs.length; start++) {
      if (used[start]) continue;
      const chain: { r: typeof segs[number]; flip: boolean }[] =
        [{ r: segs[start], flip: false }];
      used[start] = true;
      for (let grew = true; grew;) {
        grew = false;
        const head = chain[0], tail = chain[chain.length-1];
        const headPt = head.flip ? [head.r.x2, head.r.z2] : [head.r.x1, head.r.z1];
        const tailPt = tail.flip ? [tail.r.x1, tail.r.z1] : [tail.r.x2, tail.r.z2];
        segs.forEach((r, ri) => {
          if (used[ri]) return;
          if (nearPt(r.x1, r.z1, tailPt[0], tailPt[1])) { chain.push({ r, flip: false }); used[ri] = true; grew = true; }
          else if (nearPt(r.x2, r.z2, tailPt[0], tailPt[1])) { chain.push({ r, flip: true }); used[ri] = true; grew = true; }
          else if (nearPt(r.x2, r.z2, headPt[0], headPt[1])) { chain.unshift({ r, flip: false }); used[ri] = true; grew = true; }
          else if (nearPt(r.x1, r.z1, headPt[0], headPt[1])) { chain.unshift({ r, flip: true }); used[ri] = true; grew = true; }
        });
      }
      const posArr: number[] = [], uvArr: number[] = [], idxArr: number[] = [];
      let cum = 0, station = 0;
      for (const { r, flip } of chain) {
        const ax = flip ? r.x2 : r.x1, az = flip ? r.z2 : r.z1;
        const bx = flip ? r.x1 : r.x2, bz = flip ? r.z1 : r.z2;
        const wa = flip ? (r.width2 ?? r.width) : r.width;
        const wb = flip ? r.width : (r.width2 ?? r.width);
        const len = Math.hypot(bx-ax, bz-az) || 1;
        const ux = (bx-ax)/len, uz = (bz-az)/len;
        const steps = Math.max(1, Math.ceil(len/8));
        for (let k = station === 0 ? 0 : 1; k <= steps; k++) {
          const t = k/steps;
          const cx = ax + (bx-ax)*t, cz = az + (bz-az)*t;
          const hw = (wa + (wb-wa)*t) * (r.ford ? .52 : .60);
          const wl = field.waterLevelAt(cx, cz);
          const y = Number.isNaN(wl) ? groundH(cx, cz) + .3 : wl;
          posArr.push(cx - uz*hw, y, cz + ux*hw, cx + uz*hw, y, cz - ux*hw);
          uvArr.push((cum + len*t)/12, 0, (cum + len*t)/12, 1);
          if (station > 0) {
            const a = (station-1)*2;
            idxArr.push(a, a+2, a+1, a+1, a+2, a+3);
          }
          station++;
        }
        cum += len;
      }
      const wgeo = new THREE.BufferGeometry();
      wgeo.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
      wgeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvArr, 2));
      wgeo.setIndex(idxArr);
      wgeo.computeVertexNormals();
      const water = new THREE.Mesh(wgeo, MAT.water);
      water.receiveShadow = true;
      group.add(water);
    }
  }
  // Terrain apron to the horizon, built as rectangular rings expanding
  // from the terrain plane's own border (sampled at the border's vertex
  // spacing, starting at the exact border heights) so there is no step,
  // shadow line, or color rectangle at the seam. Same grass texture at
  // the same 10m world tile (repeat 52x40 over 520x400) with world-aligned
  // UVs, same vertex tint the terrain fades to, height continuing groundH
  // past the edge before easing to the horizon level; scene fog (set per
  // weather in applyWeather) blends the distance for both meshes alike.
  grassTex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const apronTex = grassTex.clone();
  apronTex.repeat.set(1, 1); apronTex.offset.set(0, 0);
  apronTex.anisotropy = grassTex.anisotropy; apronTex.needsUpdate = true;
  const perim: { x: number; z: number }[] = [];
  for (let i = 0; i < SX; i++) perim.push({ x: -W/2 + W*i/SX, z: -D/2 });
  for (let i = 0; i < SZ; i++) perim.push({ x: W/2, z: -D/2 + D*i/SZ });
  for (let i = 0; i < SX; i++) perim.push({ x: W/2 - W*i/SX, z: D/2 });
  for (let i = 0; i < SZ; i++) perim.push({ x: -W/2, z: D/2 - D*i/SZ });
  const ringD = [0, 8, 20, 45, 90, 160, 260, 420, 700, 1200];
  const NP = perim.length, NR = ringD.length;
  const aPos = new Float32Array(NP*NR*3), aUv = new Float32Array(NP*NR*2), aCol = new Float32Array(NP*NR*3);
  ringD.forEach((d, ri) => {
    const t0 = clamp((d - 140) / 610, 0, 1), ease = t0*t0*(3-2*t0);
    const shade = 1 - .1 * clamp((d - 120) / 780, 0, 1); // slight distance falloff past the seam
    perim.forEach((p, pi) => {
      const x = Math.abs(p.x) > W/2 - .01 ? p.x + Math.sign(p.x)*d : p.x;
      const z = Math.abs(p.z) > D/2 - .01 ? p.z + Math.sign(p.z)*d : p.z;
      const y = d === 0 ? groundH(x, z)
        : clamp(groundH(x, z), -14, 70) * (1 - ease) + (-0.55) * ease;
      const vi = ri*NP + pi;
      aPos.set([x, y, z], vi*3);
      aUv.set([(x + W/2) / 10, (D/2 - z) / 10], vi*2); // matches terrain plane UVs (v flipped by rotateX)
      aCol.set([apronTint.r*shade, apronTint.g*shade, apronTint.b*shade], vi*3);
    });
  });
  const aIdx: number[] = [];
  for (let ri = 0; ri < NR - 1; ri++) for (let pi = 0; pi < NP; pi++) {
    const a = ri*NP + pi, b = ri*NP + (pi+1) % NP, c = a + NP, e = b + NP;
    aIdx.push(a, b, c, b, e, c); // winding keeps normals up on all four sides
  }
  const apronGeo = new THREE.BufferGeometry();
  apronGeo.setAttribute('position', new THREE.BufferAttribute(aPos, 3));
  apronGeo.setAttribute('uv', new THREE.BufferAttribute(aUv, 2));
  apronGeo.setAttribute('color', new THREE.BufferAttribute(aCol, 3));
  apronGeo.setIndex(aIdx);
  apronGeo.computeVertexNormals();
  const apron = new THREE.Mesh(apronGeo,
    new THREE.MeshStandardMaterial({ map: apronTex, vertexColors: true, roughness: 1 }));
  apron.receiveShadow = true;
  group.add(apron);
  // backdrop per battle: mountains only where they belong
  const mountainous = ['posada','sarmizegetusa','vaslui'].includes(G.scenario.id);
  const hillMat = new THREE.MeshStandardMaterial({ color: G.scenario.weather==='night' ? 0x1c2632 : 0x6b7f5e, roughness: 1, flatShading: true });
  const hr = mulberry32(4242);
  for (let i = 0; i < 26; i++) {
    const a = (i/26) * Math.PI*2 + hr()*0.2;
    const d = 520 + hr()*220;
    const hgt = mountainous ? 60 + hr()*110 : 14 + hr()*22; // low treeline hills elsewhere
    const hill = new THREE.Mesh(new THREE.ConeGeometry(150+hr()*160, hgt, 7), hillMat);
    hill.position.set(Math.cos(a)*d, hgt/2 - 6, Math.sin(a)*d);
    group.add(hill);
  }
  if (G.scenario.weather !== 'night') {
    const cloudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, transparent: true, opacity: .82, flatShading: true });
    for (let i = 0; i < 16; i++) {
      const cl = new THREE.Group();
      for (let j = 0; j < 4; j++) {
        const s = new THREE.Mesh(new THREE.SphereGeometry(16+hr()*22, 7, 6), cloudMat);
        s.scale.y = 0.38; s.position.set(j*24-36+hr()*10, hr()*6, hr()*16-8);
        cl.add(s);
      }
      cl.position.set((hr()-.5)*900, 150+hr()*70, (hr()-.5)*800);
      group.add(cl);
    }
  }
}

// Wall-walk geometry: ONE source of truth for where wall soldiers stand.
// Soldier model origin is at the feet (art/art.ts legMesh: hip .84 - knee
// .42 - foot centre .38 - half foot .045 ~= 0, at any render scale), and
// movement sets m.y = groundH + WALL_H * wallBlend, so the walk slab TOP
// must be exactly WALL_H (sim.ts contract value) above the feature base -
// not the old 5.2 wall top, which left feet floating .2 above the stone.
// movement.ts imports these walk limits to compress on-wall ranks onto the
// slab; keep slab/parapet sizes and the limits in sync here.
export const WALK_SLAB_T = .35;      // slab thickness, top at WALL_H
export const WALK_OVERHANG = .4;     // slab overhang past each wall face
export const WALK_PARAPET_D = .55;   // parapet depth on the outer edge
export const WALK_FOOT_MARGIN = .35; // soldier centre to slab/parapet edge
// Curtain walls are d=5 in both fortress scenarios (gate platform is
// deeper, so the same limits are conservative there). Signed offsets are
// from the wall centreline, positive toward the outside/parapet.
export const WALK_OUTER_LIMIT = 5/2 + WALK_OVERHANG - WALK_PARAPET_D - WALK_FOOT_MARGIN; // 2.0
export const WALK_INNER_LIMIT = 5/2 + WALK_OVERHANG - WALK_FOOT_MARGIN;                  // 2.55

/** Parapet + merlons sitting ON the walk slab's outer edge (merlon bottoms
 *  rest on the parapet top, parapet bottom on the slab top at WALL_H). */
function addParapet(g: THREE.Group, horiz: boolean, length: number, slabHalf: number, outward: number) {
  const off = outward * (slabHalf - WALK_PARAPET_D/2);
  const parapetH = .55, merlonH = .75;
  g.add(horiz
    ? box(length, parapetH, WALK_PARAPET_D, MAT.stone, 0, WALL_H + parapetH/2, off)
    : box(WALK_PARAPET_D, parapetH, length, MAT.stone, off, WALL_H + parapetH/2, 0));
  const n = Math.max(1, Math.floor(length / 4));
  for (let i = 0; i < n; i++) {
    const t = -length/2 + (i + .5) * (length / n);
    g.add(horiz
      ? box(2, merlonH, WALK_PARAPET_D, MAT.stone, t, WALL_H + parapetH + merlonH/2, off)
      : box(WALK_PARAPET_D, merlonH, 2, MAT.stone, off, WALL_H + parapetH + merlonH/2, t));
  }
}

// Foundation for large-footprint features (building/tower): the group sits
// at groundH of the centre, but footprints run to 30x20m, so on a slope the
// uphill corners sink (Ian's Hastings house: roof clipped into the hill,
// walls missing) and downhill corners float. Sample the ground over the
// footprint (corners + edge midpoints + centre, rotation-aware) and return
// local Y offsets: floor at the highest sampled ground, skirt bottom below
// the lowest, so a stone plinth between them meets the terrain everywhere.
export function foundation(f: Feature): { floor: number; skirtBottom: number } {
  const cy = groundH(f.x, f.z);
  const rot = f.rot || 0, cos = Math.cos(rot), sin = Math.sin(rot);
  let hi = -Infinity, lo = Infinity;
  for (const lx of [-f.w/2, 0, f.w/2]) for (const lz of [-f.d/2, 0, f.d/2]) {
    // THREE rotation.y: world x = lx*cos + lz*sin, z = -lx*sin + lz*cos
    const h = groundH(f.x + lx*cos + lz*sin, f.z - lx*sin + lz*cos);
    if (h > hi) hi = h;
    if (h < lo) lo = h;
  }
  return { floor: hi - cy, skirtBottom: lo - cy - 1.5 };
}

export function buildFeature(f: Feature): FeatureRT {
  const g = new THREE.Group();
  const y = groundH(f.x, f.z);
  g.position.set(f.x, y, f.z);
  if (f.rot) g.rotation.y = f.rot;
  const r = mulberry32(Math.floor(f.x*13 + f.z*7 + 999));
  switch (f.kind) {
    case 'wall': {
      const low = (f.label || '').includes('Stone wall');
      if (low) { g.add(box(f.w, 1.45, f.d, MAT.stone, 0, .725, 0)); break; }
      // Fortress curtain: stone body stops one slab short of WALL_H and a
      // visible timber walk slab caps it, top exactly at WALL_H where
      // on-wall soldiers' feet are (see WALK_* above). Parapet/merlons sit
      // on the slab's outer edge; outward is away from the objective
      // (fortress interior), matching walls.ts segment derivation.
      const horiz = f.w >= f.d;
      const bodyH = WALL_H - WALK_SLAB_T;
      g.add(box(f.w, bodyH, f.d, MAT.stone, 0, bodyH/2, 0));
      const slabW = horiz ? f.w + .6 : f.w + WALK_OVERHANG*2;
      const slabD = horiz ? f.d + WALK_OVERHANG*2 : f.d + .6;
      g.add(box(slabW, WALK_SLAB_T, slabD, MAT.wood, 0, WALL_H - WALK_SLAB_T/2, 0));
      // support beams under both slab edges
      for (const s of [-1, 1]) g.add(horiz
        ? box(f.w, .4, .4, MAT.woodDark, 0, WALL_H - WALK_SLAB_T - .2, s*(f.d/2 + .1))
        : box(.4, .4, f.d, MAT.woodDark, s*(f.w/2 + .1), WALL_H - WALK_SLAB_T - .2, 0));
      const obj = G.scenario.objective;
      const outward = horiz
        ? Math.sign(f.z - (obj.z ?? f.z - 1)) || 1
        : Math.sign(f.x - (obj.x ?? f.x - 1)) || 1;
      addParapet(g, horiz, horiz ? slabW : slabD, (horiz ? slabD : slabW)/2, outward);
      break;
    }
    case 'gate': {
      // Gatehouse walk: a timber platform at WALL_H spans the passage
      // between the pillars and meets the curtain slabs at the same level
      // (platform ends overlap the curtain ends), so gatehouse archers
      // stand on it instead of in mid-air under the old 9.5-high beam.
      // Pillars/beam are raised to clear a scaled soldier (~2.6) standing
      // on the platform.
      const pillarH = WALL_H + 4.8;
      g.add(box(3.4, pillarH, 5, MAT.stone, -f.w/2, pillarH/2, 0));
      g.add(box(3.4, pillarH, 5, MAT.stone, f.w/2, pillarH/2, 0));
      g.add(box(f.w+3, 2.2, 5, MAT.wood, 0, WALL_H + 5.2, 0));
      const slabW = f.w + 3.4, slabD = f.d + WALK_OVERHANG*2;
      g.add(box(slabW, WALK_SLAB_T, slabD, MAT.wood, 0, WALL_H - WALK_SLAB_T/2, 0));
      // beams carrying the platform across the passage + under its edges
      for (const s of [-1, 1]) {
        g.add(box(.5, .5, slabD, MAT.woodDark, s*(f.w/2 - 1.5), WALL_H - WALK_SLAB_T - .25, 0));
        g.add(box(slabW, .45, .45, MAT.woodDark, 0, WALL_H - WALK_SLAB_T - .22, s*(slabD/2 - .3)));
      }
      const obj = G.scenario.objective;
      const outward = Math.sign(f.z - (obj.z ?? f.z - 1)) || 1;
      addParapet(g, true, slabW, slabD/2, outward);
      const door = box(f.w*0.86, 5.6, .5, MAT.woodDark, 0, 2.8, 0); g.add(door);
      break;
    }
    case 'tower': {
      // Same centre-height defect as building (siege/sarmizegetusa towers sit
      // on the citadel terrace ramp): plinth floor at max footprint ground,
      // stone skirt below min, shaft and roof sit on the floor.
      const fd = foundation(f);
      const skirtH = fd.floor + .3 - fd.skirtBottom;
      const skirt = new THREE.Mesh(new THREE.CylinderGeometry(f.w/2+.7, f.w/2+1.2, skirtH, 10), MAT.stone);
      skirt.position.y = fd.skirtBottom + skirtH/2; skirt.castShadow = true; skirt.receiveShadow = true; g.add(skirt);
      const t = new THREE.Mesh(new THREE.CylinderGeometry(f.w/2, f.w/2+1, 11, 10), MAT.stone);
      t.position.y = fd.floor + .3 + 5.5; t.castShadow = true; g.add(t);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(f.w/2+1.4, 4.5, 10), MAT.roof);
      roof.position.y = fd.floor + .3 + 13.2; roof.castShadow = true; g.add(roof);
      break;
    }
    case 'building': {
      // Foundation plinth: floor at max footprint ground height, stone skirt
      // extending below min corner, walls/roof/door/windows sit on the floor
      // (see foundation()). Plinth top is a .3m step above the floor line.
      const fd = foundation(f);
      const skirtH = fd.floor + .3 - fd.skirtBottom;
      g.add(box(f.w+1.2, skirtH, f.d+1.2, MAT.stone, 0, fd.skirtBottom + skirtH/2, 0));
      const base = fd.floor + .3;
      g.add(box(f.w, 5.5, f.d, MAT.plaster, 0, base + 2.75, 0));
      const roof = prismRoof(f.w+2.4, 3.6, f.d+2.4, MAT.roof); roof.position.y = base + 5.5; g.add(roof);
      for (let i = 0; i < 3; i++) g.add(box(1.6, 2, .2, MAT.woodDark, -f.w/3 + i*f.w/3, base + 3, f.d/2+.05));
      g.add(box(2.2, 3.6, .25, MAT.woodDark, 0, base + 1.8, f.d/2+.06));
      break;
    }
    case 'tent': {
      const grand = f.tag === 'sultanTent' || f.tag === 'decoyTent';
      const tent = buildTent(grand ? 'ottoman' : G.scenario.era === 'Ancient' ? 'roman' : 'campaign');
      const sc2 = Math.max(f.w, f.d) / 9 * (grand ? 1.5 : 1);
      tent.scale.setScalar(sc2);
      g.add(tent);
      break;
    }
    case 'supply': {
      for (let i = 0; i < 9; i++) g.add(box(2.6+r()*2, 1.6+r()*1.4, 2.4, i%3?MAT.wood:MAT.tent, (r()-.5)*(f.w-4), 1, (r()-.5)*(f.d-4)));
      for (let i = 0; i < 4; i++) {
        const barrel = new THREE.Mesh(new THREE.CylinderGeometry(.9,.9,1.9,9), MAT.woodDark);
        barrel.position.set((r()-.5)*f.w, .95, (r()-.5)*f.d); barrel.castShadow = true; g.add(barrel);
      }
      break;
    }
    case 'campfire': {
      for (let i = 0; i < 5; i++) { const log = box(2.2,.4,.4,MAT.woodDark,0,.25,0); log.rotation.y = i*1.26; g.add(log); }
      const flame = new THREE.Mesh(new THREE.ConeGeometry(.85, 2.1, 7),
        new THREE.MeshBasicMaterial({ color: 0xff9a3a, transparent: true, opacity: .9 }));
      flame.position.y = 1.25; flame.name = 'flame'; g.add(flame);
      const light = new THREE.PointLight(0xff8a3a, 900, 62, 1.9);
      light.position.y = 2.4; g.add(light);
      break;
    }
    case 'fence': {
      const n = Math.floor(f.w / 3.2);
      for (let i = 0; i < n; i++) {
        const px = -f.w/2 + i*3.2;
        g.add(box(.28, 1.5, .28, MAT.woodDark, px, .75, 0));
        const rail = box(3.3, .22, .16, MAT.wood, px+1.6, 1.15, 0); rail.rotation.z = (r()-.5)*.07; g.add(rail);
        const rail2 = box(3.3, .22, .16, MAT.wood, px+1.6, .6, 0); g.add(rail2);
      }
      break;
    }
    case 'stakes': {
      const n = Math.floor(f.w / 2.1);
      for (let i = 0; i < n; i++) {
        const s = new THREE.Mesh(new THREE.ConeGeometry(.24, 2.6, 6), MAT.woodDark);
        s.position.set(-f.w/2 + i*2.1 + (r()-.5), .8, (r()-.5)*f.d);
        s.rotation.x = .85; s.castShadow = true; g.add(s);
      }
      break;
    }
    case 'trench': case 'redoubt': {
      const isR = f.kind === 'redoubt';
      // parapet mound (front, south side) + ditch
      const mound = box(f.w, isR?3.4:2.1, 6.5, MAT.earth, 0, (isR?3.4:2.1)/2 - .3, f.d/2 - 2);
      mound.rotation.x = .12; g.add(mound);
      const ditch = box(f.w, .5, 4.5, new THREE.MeshStandardMaterial({ color:0x3f3220, roughness:1 }), 0, .05, f.d/2 + 3.4);
      g.add(ditch);
      if (isR) {
        g.add(box(6.5, 3.4, f.d, MAT.earth, -f.w/2+2, 1.4, 0));
        g.add(box(6.5, 3.4, f.d, MAT.earth, f.w/2-2, 1.4, 0));
        g.add(box(f.w, 2.6, 6, MAT.earth, 0, 1, -f.d/2+2));
        for (let i = 0; i < 7; i++) { // gabions
          const gab = new THREE.Mesh(new THREE.CylinderGeometry(1.15,1.15,2.3,8), MAT.wood);
          gab.position.set(-f.w/2+8+i*(f.w-16)/6, 3.4, f.d/2-2); gab.castShadow = true; g.add(gab);
        }
      }
      break;
    }
    case 'bridge': {
      // Lane D: group origin is the bake deck height at the centre
      // (groundH), so the deck top sits at local y=0 where feet are;
      // usable width follows authored capacity, posts reach the water.
      // A ford feature renders as a low gravel sill, no deck/rails.
      if (f.ford) {
        g.add(box(f.w, .35, f.d, MAT.earth, 0, .1, 0));
        for (const sx of [-1,1]) for (let i = 0; i < 6; i++) {
          const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(.45+r()*.3, 0), MAT.rock);
          stone.position.set(sx*(f.w/2-.5), .3, -f.d/2+2.5+i*(f.d-5)/5);
          stone.rotation.set(r()*3, r()*3, r()*3); stone.castShadow = true; g.add(stone);
        }
        break;
      }
      const deckH = f.deckH ?? 1.6;
      const deckW = f.capacity ? Math.min(f.w, f.capacity*1.15+1.2) : f.w;
      g.add(box(deckW, 1.1, f.d, MAT.wood, 0, -.55, 0));
      const planks = Math.floor(f.d/2.4);
      for (let i = 0; i < planks; i++)
        g.add(box(deckW-.5, .12, 1.7, MAT.woodDark, 0, .06, -f.d/2+1.4+i*(f.d-2.8)/Math.max(1,planks-1)));
      for (const sx of [-1,1]) {
        g.add(box(.45, .9, f.d, MAT.woodDark, sx*(deckW/2-.25), .65, 0));
        for (let i = 0; i < 4; i++)
          g.add(box(.6, deckH+2.6, .6, MAT.woodDark, sx*(deckW/2-.6),
            -(deckH+2.6)/2+.3, -f.d/2+3+i*(f.d-6)/3));
      }
      break;
    }
    case 'rockpile': {
      for (let i = 0; i < 8; i++) {
        const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(1+r()*1.3, 0), MAT.rock);
        rock.position.set((r()-.5)*f.w, .8+r(), (r()-.5)*f.d);
        rock.rotation.set(r()*3, r()*3, r()*3); rock.castShadow = true; g.add(rock);
      }
      for (let i = 0; i < 4; i++) {
        const log = new THREE.Mesh(new THREE.CylinderGeometry(.42,.42,7,8), MAT.woodDark);
        log.rotation.z = Math.PI/2; log.rotation.y = (r()-.5)*.6;
        log.position.set((r()-.5)*f.w*.6, .5+i*.35, (r()-.5)*f.d*.6); log.castShadow = true; g.add(log);
      }
      break;
    }
    case 'woods': break; // trees instanced separately
  }
  return { def: f, group: g, hp: f.hp ?? (f.kind==='gate' ? 520 : f.kind==='wall' ? 900 : f.kind==='building' ? 500 : f.kind==='tent' ? 60 : 140),
           destroyed: false, burned: false };
}

/** Species/shape per G.trees index (Lane C): render.ts falling-tree
 *  update and combat.ts trunk colliders read this instead of the old
 *  i%3 pine/leaf guess. Parallel to G.trees, rebuilt in buildTrees. */
export let treePlan: PlannedTree[] = [];

export function buildTrees(group: THREE.Group) {
  // Lane C (spec s3.2): placement is planned in woods.ts from species
  // data - density by species (coppice stools pack, orchard rows
  // space), edge rows denser, rotated rects honoured, undergrowth
  // scrub instanced under the canopy. Visual density = the canopy
  // density the bake charges for.
  const plan = planTrees(G.scenario.features, G.scenario.zones, G.scenario.id);
  treePlan = plan.trees;
  G.trees = plan.trees.map(t => ({
    x: t.x, z: t.z, s: t.s, rot: t.rot, fallT: 0, fallDir: 0,
  }));
  G.treeGrid = new Map();
  for (const t of G.trees) {
    const k = Math.floor(t.x/4) + ',' + Math.floor(t.z/4);
    const arr = G.treeGrid.get(k); if (arr) arr.push(t); else G.treeGrid.set(k, [t]);
  }
  const count = Math.max(1, G.trees.length);
  const trunkGeo = new THREE.CylinderGeometry(.2,.36,3.4,6); trunkGeo.translate(0,1.7,0);
  // layered pine: three stacked cones; oak: three offset blobs (chunky art direction)
  const pineGroup = new THREE.Group();
  [[2.3,3.6,4.4],[1.75,3.1,6.3],[1.15,2.6,8.1]].forEach(([r,h,y]) => {
    const c = new THREE.Mesh(new THREE.ConeGeometry(r,h,8),
      new THREE.MeshStandardMaterial({color:0xffffff})); c.position.y = y; pineGroup.add(c); });
  const canopyGeo = flattenGroup(pineGroup);
  const oakGroup = new THREE.Group();
  [[2.5,5.6,0,0],[1.7,6.9,1.1,.5],[1.5,6.6,-1.2,-.4],[1.3,7.6,0,-.9]].forEach(([r,y,x,z]) => {
    const b = new THREE.Mesh(new THREE.SphereGeometry(r,8,7),
      new THREE.MeshStandardMaterial({color:0xffffff})); b.position.set(x,y,z); b.scale.y=.85; oakGroup.add(b); });
  const blobGeo = flattenGroup(oakGroup);
  const trunkIM = new THREE.InstancedMesh(trunkGeo, MAT.trunk, count);
  const pineMat = new THREE.MeshStandardMaterial({ color: 0x3d5a34, roughness: 1, flatShading: true });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x55703c, roughness: 1, flatShading: true });
  const pineIM = new THREE.InstancedMesh(canopyGeo, pineMat, count);
  const leafIM = new THREE.InstancedMesh(blobGeo, leafMat, count);
  trunkIM.castShadow = pineIM.castShadow = leafIM.castShadow = true;
  trunkIM.name = 'treeTrunks'; pineIM.name = 'treePines'; leafIM.name = 'treeLeafs';
  const dummy = new THREE.Object3D(); const col = new THREE.Color();
  const field = terrainField();
  const zero = new THREE.Matrix4().makeScale(0,0,0);
  plan.trees.forEach((t, i) => {
    const y = groundH(t.x, t.z);
    // Lean downhill on slopes (spec s3.2), capped so trunks stay trees.
    const g = field.gradientAt(t.x, t.z);
    const lean = Math.min(0.12, Math.hypot(g.gx, g.gz) * 0.3);
    const la = Math.atan2(-g.gx, g.gz); // descent heading
    dummy.position.set(t.x, y, t.z);
    dummy.rotation.set(Math.cos(la) * lean, t.rot, Math.sin(la) * lean);
    // Species proportions on the shared meshes: pine tall/narrow,
    // coppice/orchard low and wide, poplar tall/thin.
    const wide = t.species === 'pine' ? 0.82 : t.species === 'poplar' ? 0.62
      : t.species === 'coppice' ? 1.55 : t.species === 'orchard' ? 1.3 : 1.12;
    const tall = t.species === 'pine' ? 1.18 : t.species === 'poplar' ? 1.3
      : t.species === 'coppice' ? 0.85 : t.species === 'orchard' ? 0.85 : 1;
    dummy.scale.set(t.s * wide, t.s * tall, t.s * wide);
    dummy.updateMatrix();
    trunkIM.setMatrixAt(i, dummy.matrix);
    pineIM.setMatrixAt(i, t.shape === 'pine' ? dummy.matrix : zero);
    leafIM.setMatrixAt(i, t.shape === 'pine' ? zero : dummy.matrix);
    col.setHSL(t.hue, t.sat, t.light);
    pineIM.setColorAt(i, col); leafIM.setColorAt(i, col);
  });
  group.add(trunkIM, pineIM, leafIM);
  // Undergrowth: instanced scrub blobs, no shadow casting (perf),
  // count/habit from species (coppice thick, orchard bare).
  const scrubCount = Math.max(1, plan.scrub.length);
  const scrubGeo = new THREE.IcosahedronGeometry(0.85, 0);
  scrubGeo.scale(1, 0.55, 1); scrubGeo.translate(0, 0.42, 0);
  const scrubIM = new THREE.InstancedMesh(scrubGeo,
    new THREE.MeshStandardMaterial({ color: 0x4a6238, roughness: 1, flatShading: true }),
    scrubCount);
  scrubIM.name = 'treeUndergrowth';
  scrubIM.receiveShadow = true;
  plan.scrub.forEach((b, i) => {
    dummy.position.set(b.x, groundH(b.x, b.z), b.z);
    dummy.rotation.set(0, b.rot, 0);
    dummy.scale.setScalar(b.s);
    dummy.updateMatrix();
    scrubIM.setMatrixAt(i, dummy.matrix);
    col.setHSL(b.hue, 0.42, 0.24 + (i % 7) * 0.012);
    scrubIM.setColorAt(i, col);
  });
  if (!plan.scrub.length) scrubIM.setMatrixAt(0, zero);
  group.add(scrubIM);
}

// ---- instanced soldier parts ----
export interface PartMeshes { [k: string]: THREE.InstancedMesh }

export function im(geo: THREE.BufferGeometry, mat: THREE.Material, count: number, shadow = false): THREE.InstancedMesh {
  const m = new THREE.InstancedMesh(geo, mat, count);
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  m.castShadow = shadow; m.frustumCulled = false;
  return m;
}

export function buildSoldierMeshes(group: THREE.Group, total: number) {
  G.parts = {};
  const cloth = new THREE.MeshStandardMaterial({ roughness: .92 });
  const skin = new THREE.MeshStandardMaterial({ roughness: .8 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x4a3a28, roughness: .9 });
  const steel = new THREE.MeshStandardMaterial({ roughness: .4, metalness: .65 });
  const torsoGeo = new THREE.BoxGeometry(.5,.66,.3); torsoGeo.translate(0,.34,0);
  G.parts.torso = im(torsoGeo, cloth, total, true);
  const headGeo = new THREE.SphereGeometry(.165, 9, 8); headGeo.translate(0,.14,0);
  G.parts.head = im(headGeo, skin, total);
  const legGeo = new THREE.BoxGeometry(.17,.74,.2); legGeo.translate(0,-.37,0);
  G.parts.legL = im(legGeo, cloth.clone(), total);
  G.parts.legR = im(legGeo.clone(), cloth.clone(), total);
  const armGeo = new THREE.BoxGeometry(.14,.58,.16); armGeo.translate(0,-.26,0);
  G.parts.armL = im(armGeo, cloth.clone(), total);
  G.parts.armR = im(armGeo.clone(), cloth.clone(), total);
  // hats by type
  const helmetGeo = new THREE.SphereGeometry(.21, 10, 7, 0, Math.PI*2, 0, Math.PI*.58); helmetGeo.translate(0,.1,0);
  G.parts.hat_helmet = im(helmetGeo, steel, total);
  const shakoGeo = new THREE.CylinderGeometry(.17,.19,.34,10); shakoGeo.translate(0,.24,0);
  G.parts.hat_shako = im(shakoGeo, cloth.clone(), total);
  const turbanGeo = new THREE.SphereGeometry(.23, 10, 8); turbanGeo.scale(1,.78,1); turbanGeo.translate(0,.2,0);
  G.parts.hat_turban = im(turbanGeo, cloth.clone(), total);
  const capGeo = new THREE.ConeGeometry(.2,.34,9); capGeo.translate(0,.22,0);
  G.parts.hat_cap = im(capGeo, cloth.clone(), total);
  const furGeo = new THREE.CylinderGeometry(.2,.22,.3,10); furGeo.translate(0,.22,0);
  G.parts.hat_furcap = im(furGeo, cloth.clone(), total);
  const triGeo = new THREE.CylinderGeometry(.3,.32,.09,12); triGeo.translate(0,.2,0);
  G.parts.hat_tricorn = im(triGeo, cloth.clone(), total);
  const janGeo = new THREE.CylinderGeometry(.15,.18,.52,9); janGeo.translate(0,.34,0);
  G.parts.hat_janissary = im(janGeo, cloth.clone(), total);
  G.parts.hat_hood = im(capGeo.clone(), cloth.clone(), total);
  G.parts.hat_none = im(new THREE.BoxGeometry(.01,.01,.01), dark, total);
  // shields
  const scutumGeo = new THREE.BoxGeometry(.62,1.18,.09); scutumGeo.translate(0,.62,0);
  G.parts.shield_scutum = im(scutumGeo, cloth.clone(), total, true);
  const roundGeo = new THREE.CylinderGeometry(.42,.42,.07,14); roundGeo.rotateX(Math.PI/2); roundGeo.translate(0,.85,0);
  G.parts.shield_round = im(roundGeo, cloth.clone(), total);
  const kiteGeo = new THREE.BoxGeometry(.55,1.05,.08); kiteGeo.translate(0,.6,0);
  G.parts.shield_kite = im(kiteGeo, cloth.clone(), total);
  const paviseGeo = new THREE.BoxGeometry(.7,1.3,.09); paviseGeo.translate(0,.68,0);
  G.parts.shield_pavise = im(paviseGeo, cloth.clone(), total);
  G.parts.shield_none = im(new THREE.BoxGeometry(.01,.01,.01), dark, total);
  // weapons (held in right hand, pointing forward/up in local space)
  const spearGeo = new THREE.CylinderGeometry(.025,.025,2.7,5); spearGeo.translate(0,1.0,0);
  G.parts.wep_spear = im(spearGeo, dark, total);
  G.parts.wep_lance = im(spearGeo.clone(), dark, total);
  const swordGeo = new THREE.BoxGeometry(.05,.95,.11); swordGeo.translate(0,.42,0);
  G.parts.wep_sword = im(swordGeo, steel, total);
  const falxGeo = new THREE.TorusGeometry(.62,.045,5,10,Math.PI*.85); falxGeo.translate(0,.55,0);
  G.parts.wep_falx = im(falxGeo, steel, total);
  const bowGeo = new THREE.TorusGeometry(.72,.035,5,12,Math.PI*1.05); bowGeo.translate(0,.75,0);
  G.parts.wep_bow = im(bowGeo, dark, total);
  const musketGeo = new THREE.CylinderGeometry(.035,.045,1.55,6); musketGeo.translate(0,.62,0);
  G.parts.wep_musket = im(musketGeo, dark, total);
  G.parts.wep_rifle = im(musketGeo.clone(), dark, total);
  G.parts.wep_handgun = im(musketGeo.clone(), dark, total);
  const xbowGeo = new THREE.BoxGeometry(.95,.09,.7); xbowGeo.translate(0,.4,0);
  G.parts.wep_crossbow = im(xbowGeo, dark, total);
  const axeGeo = new THREE.BoxGeometry(.08,.85,.3); axeGeo.translate(0,.4,0);
  G.parts.wep_axe = im(axeGeo, dark, total);
  G.parts.wep_club = im(axeGeo.clone(), dark, total);
  // horses
  const horseMat = new THREE.MeshStandardMaterial({ roughness: .85 });
  const hbodyGeo = new THREE.BoxGeometry(.56,.64,1.78); hbodyGeo.translate(0,1.28,0);
  G.parts.horseBody = im(hbodyGeo, horseMat, total, true);
  const hneckGeo = new THREE.BoxGeometry(.34,.85,.42); hneckGeo.translate(0,.4,0);
  G.parts.horseNeck = im(hneckGeo, horseMat.clone(), total);
  const hlegGeo = new THREE.BoxGeometry(.15,.95,.17); hlegGeo.translate(0,-.47,0);
  G.parts.horseLegF = im(hlegGeo, horseMat.clone(), total);
  G.parts.horseLegB = im(hlegGeo.clone(), horseMat.clone(), total);
  const saddleGeo = new THREE.BoxGeometry(.62,.16,.7); saddleGeo.translate(0,1.64,0);
  G.parts.saddle = im(saddleGeo, cloth.clone(), total);
  for (const k in G.parts) group.add(G.parts[k]);
  // particles (smoke / dust / flashes / tracers)
  const pgeo = new THREE.BufferGeometry();
  pgeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9000*3), 3));
  pgeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(9000*3), 3));
  const ptex = canvasTexture(64, (g,s) => {
    const grad = g.createRadialGradient(s/2,s/2,2,s/2,s/2,s/2);
    grad.addColorStop(0,'rgba(255,255,255,.95)'); grad.addColorStop(.55,'rgba(255,255,255,.45)'); grad.addColorStop(1,'rgba(255,255,255,0)');
    g.fillStyle = grad; g.fillRect(0,0,s,s);
  });
  const pmat = new THREE.PointsMaterial({ size: 3.6, map: ptex, transparent: true, opacity: .62,
    depthWrite: false, vertexColors: true, sizeAttenuation: true });
  G.particlePoints = new THREE.Points(pgeo, pmat);
  G.particlePoints.frustumCulled = false;
  group.add(G.particlePoints);
  // range ring
  const rgeo = new THREE.BufferGeometry();
  rgeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(97*3), 3));
  G.rangeRing = new THREE.Line(rgeo, new THREE.LineBasicMaterial({ color: 0xffd98a, transparent: true, opacity: .85 }));
  G.rangeRing.frustumCulled = false; G.rangeRing.visible = false;
  group.add(G.rangeRing);
  const igeo = new THREE.BufferGeometry();
  igeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(97*3), 3));
  G.rangeRingInner = new THREE.Line(igeo, new THREE.LineBasicMaterial({ color: 0x9fe08a, transparent: true, opacity: .55 }));
  G.rangeRingInner.frustumCulled = false; G.rangeRingInner.visible = false;
  group.add(G.rangeRingInner);
  G.extraRings.length = 0;
  for (let i = 0; i < 7; i++) {
    const eg = new THREE.BufferGeometry();
    eg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(65*3), 3));
    const el = new THREE.Line(eg, new THREE.LineBasicMaterial({ color: 0xffd98a, transparent: true, opacity: .3 }));
    el.frustumCulled = false; el.visible = false; group.add(el); G.extraRings.push(el);
  }
  G.rangeLabel = null; G.rangeLabelText = '';
  // objective marker
  const o = G.scenario.objective;
  if (o.x !== undefined && o.z !== undefined) {
    G.objectiveMarker = new THREE.Mesh(new THREE.RingGeometry((o.r||24)-1.6, o.r||24, 48),
      new THREE.MeshBasicMaterial({ color: 0xffd98a, transparent: true, opacity: .55, side: THREE.DoubleSide, depthWrite: false }));
    G.objectiveMarker.rotation.x = -Math.PI/2;
    G.objectiveMarker.position.set(o.x, groundH(o.x,o.z)+.4, o.z);
    group.add(G.objectiveMarker);
  } else G.objectiveMarker = null;
}

export function buildGun(defKey: string): Gun {
  const art = ARTILLERY[defKey];
  const g = art.bolt ? buildBallista()
    : buildCannon(defKey === 'cannon1877' ? '1877' : defKey === 'bombard' ? 'bombard' : '1700');
  g.scale.setScalar(1.15);
  return { x: 0, z: 0, group: g, recoil: 0, barrel: null };
}

export function flagTexture(key: FlagKey): THREE.CanvasTexture {
  let tex = G.flagTexCache.get(key);
  if (!tex) {
    const c = document.createElement('canvas'); c.width = 256; c.height = 176;
    drawFlag(c.getContext('2d')!, key, 256, 176);
    tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    G.flagTexCache.set(key, tex);
  }
  return tex;
}

export function sideFlagKey(side: Side): FlagKey {
  return flagKeyFor(G.scenario.id, side, side === 'a' ? G.scenario.factionA : G.scenario.factionB);
}

// Compact floating banner icon (Attila): the faction flag in a bordered
// chip, drawn once per scenario/side/own and shared by every unit sprite.
// Own units get a white border, enemy a dark one, so side reads at
// tactical zoom without giant cloth. The flash variant is the same chip
// filled white, swapped in by movement.ts for the routing flash.
const bannerIconCache = new Map<string, { normal: THREE.CanvasTexture; flash: THREE.CanvasTexture }>();
function bannerIconTextures(unit: Unit, own: boolean) {
  const key = `${G.scenario.id}|${unit.side}|${own ? 'own' : 'foe'}`;
  let hit = bannerIconCache.get(key);
  if (hit) return hit;
  const draw = (flash: boolean) => {
    const c = document.createElement('canvas'); c.width = 160; c.height = 112;
    const g = c.getContext('2d')!;
    const r = 18;
    g.beginPath();
    g.roundRect(3, 3, 154, 106, r);
    g.clip();
    if (flash) { g.fillStyle = '#ffffff'; g.fillRect(0, 0, 160, 112); }
    else drawFlag(g, sideFlagKey(unit.side), 160, 112);
    g.beginPath();
    g.roundRect(4, 4, 152, 104, r);
    g.strokeStyle = own ? '#ffffff' : 'rgba(12,10,8,.85)';
    g.lineWidth = own ? 7 : 5;
    g.stroke();
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    return tex;
  };
  hit = { normal: draw(false), flash: draw(true) };
  bannerIconCache.set(key, hit);
  return hit;
}

export function buildBanner(unit: Unit): THREE.Group {
  const glyph0 = unit.side === 'a' ? G.scenario.bannerA : G.scenario.bannerB;
  const bg0 = unit.side === 'a' ? G.scenario.colorA : G.scenario.colorB;
  const glyphMap: Record<string, any> = { eagle:'eagle', aurochs:'aurochs', crescent:'crescent',
    cross:'cross', dragon:'draco', sun:'cross', lion:'cross' };
  const g = artBanner(glyphMap[glyph0] || 'cross', bg0);
  const own = unit.side === G.playerSide && !G.aiVsAi;
  const cloth = g.getObjectByName('cloth') as THREE.Mesh | undefined;
  if (cloth) {
    const mat = cloth.material as THREE.MeshStandardMaterial;
    mat.map = flagTexture(sideFlagKey(unit.side));
    mat.color.set(0xffffff);
    mat.needsUpdate = true;
    if (own) {
      // white outline backing + slight emissive so own flags read at battle
      // zoom, in fog and at night; enemy cloth is dimmed instead
      mat.emissive = new THREE.Color(0xffffff); mat.emissiveMap = mat.map; mat.emissiveIntensity = .32;
      // Outline is a CHILD of the cloth (whose origin is the top edge on
      // the crossbar) with the same segmentation, so it shares the hang
      // angle, wavering scale and CPU wave and can never detach/skew
      // away from the cloth. Sized from the cloth so draco/tugh fit too;
      // geometry centred on the cloth body (y -clothH/2), z behind it.
      const cw = cloth.userData.clothW as number, ch = cloth.userData.clothH as number;
      const oGeo = new THREE.PlaneGeometry(cw + .18, ch + .16, 18, 12);
      oGeo.translate(0, -ch / 2, -.03);
      const outline = new THREE.Mesh(oGeo,
        new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }));
      outline.name = 'flagOutline';
      outline.userData.base = new Float32Array(oGeo.getAttribute('position').array);
      outline.userData.clothW = cw + .18;
      outline.userData.clothH = ch; // v measured against cloth height
      cloth.add(outline);
    } else {
      mat.color.setScalar(.78); // enemy cloth dimmer, no outline
    }
  }
  // Floating faction icon above the pole: a billboard sprite (never
  // rolls/skews with the cloth rig) carrying side identity at tactical
  // zoom, so the cloth itself can stay small. movement.ts counter-scales
  // it against banner scale + camera distance, fades it at close zoom,
  // and swaps in the white flash texture while routing. The old pennant
  // beacon is retired - the icon replaces it, including its melee-mode
  // orange tell (now an icon tint in movement.ts).
  const icons = bannerIconTextures(unit, own);
  const icon = new THREE.Sprite(new THREE.SpriteMaterial({
    map: icons.normal, transparent: true, depthWrite: false }));
  icon.name = 'bannerIcon';
  icon.position.set(0, 4.35, 0);
  icon.renderOrder = 9;
  icon.userData.normalMap = icons.normal;
  icon.userData.flashMap = icons.flash;
  icon.userData.iconScale = unit.def.general ? 1.3 : 1;
  icon.userData.own = own;
  g.add(icon);
  g.scale.setScalar(own ? 1.28 : 1.05);
  return g;
}
