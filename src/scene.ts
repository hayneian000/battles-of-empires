// scene.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import { flattenGroup } from './art/art';
import { buildBallista, buildBanner as artBanner, buildCannon, buildTent } from './art/equipment';
import { mulberry32 } from './ballistics';
import { $, G, clamp, type FeatureRT, type Gun, type Unit } from './core';
import { ARTILLERY } from './data';
import { drawFlag, flagKeyFor, type FlagKey } from './flags';
import { updateRotateHint } from './hud';
import { type Feature, type Side } from './scenarios';
import { distToSegment, groundH, inWoods, zoneAt } from './terrain';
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
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const h = groundH(x, z);
    pos.setY(i, h);
    const slope = Math.abs(groundH(x+3,z)-h) + Math.abs(groundH(x,z+3)-h);
    tmp.copy(cGrass);
    // plowed field patches
    const field = Math.sin(x*0.011+2) * Math.sin(z*0.013-1);
    if (field > 0.62 && slope < 1.2) tmp.lerp(cField, 0.55);
    const patch = Math.sin(x*0.045+Math.sin(z*0.03)*2) * Math.sin(z*0.05+1);
    if (patch > .55) tmp.lerp(new THREE.Color(1.18,1.12,.82), .35);
    else if (patch < -.6) tmp.lerp(new THREE.Color(.82,.95,.78), .3);
    if (zoneAt(x,z,'mud')) tmp.lerp(cMud, .82);
    if (zoneAt(x,z,'marsh')) tmp.lerp(cMarsh, 0.78);
    if (inWoods(x,z)) tmp.lerp(new THREE.Color(0x5d7040), 0.5);
    if (slope > 2.6 || h > 17) tmp.lerp(cRock, clamp((slope-2.2)/4, 0, .9));
    if (winter && h > 1.5) tmp.lerp(cSnow, .45);
    if (G.scenario.road) for (const r of G.scenario.road) {
      const d = distToSegment(x,z,r.x1,r.z1,r.x2,r.z2);
      if (d < 4.4) tmp.lerp(cRoad, clamp(1-d/4.4,0,1)*.9);
    }
    if (G.scenario.river) for (const r of G.scenario.river) {
      const d = distToSegment(x,z,r.x1,r.z1,r.x2,r.z2);
      if (d < r.width) tmp.lerp(cMud, clamp(1-d/r.width,0,1)*.8);
    }
    colors[i*3] = tmp.r; colors[i*3+1] = tmp.g; colors[i*3+2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ map: grassTex, vertexColors: true, roughness: 1 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  group.add(mesh);
  // water strips
  if (G.scenario.river) for (const r of G.scenario.river) {
    const len = Math.hypot(r.x2-r.x1, r.z2-r.z1);
    const w = new THREE.Mesh(new THREE.PlaneGeometry(len, r.width*1.15, 40, 1), MAT.water);
    w.rotation.x = -Math.PI/2;
    w.rotation.z = -Math.atan2(r.z2-r.z1, r.x2-r.x1);
    w.position.set((r.x1+r.x2)/2, -0.55, (r.z1+r.z2)/2);
    group.add(w);
  }
  // terrain apron to the horizon: no sky void past the map edge
  const apron = new THREE.Mesh(new THREE.CircleGeometry(1500, 40),
    new THREE.MeshStandardMaterial({ color: G.scenario.weather==='night' ? 0x232d26 : 0x77875f, roughness: 1 }));
  apron.rotation.x = -Math.PI/2; apron.position.y = -0.55;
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

export function buildFeature(f: Feature): FeatureRT {
  const g = new THREE.Group();
  const y = groundH(f.x, f.z);
  g.position.set(f.x, y, f.z);
  if (f.rot) g.rotation.y = f.rot;
  const r = mulberry32(Math.floor(f.x*13 + f.z*7 + 999));
  switch (f.kind) {
    case 'wall': {
      const low = (f.label || '').includes('Stone wall');
      const h = low ? 1.45 : 5.2;
      g.add(box(f.w, h, f.d, MAT.stone, 0, h/2, 0));
      if (!low) { const n = Math.floor(f.w / 4);
        for (let i = 0; i < n; i++) g.add(box(2, 1.3, f.d*0.8, MAT.stone, -f.w/2 + 2 + i*4, 5.8, 0)); }
      break;
    }
    case 'gate': {
      g.add(box(3.4, 8, 5, MAT.stone, -f.w/2, 4, 0));
      g.add(box(3.4, 8, 5, MAT.stone, f.w/2, 4, 0));
      g.add(box(f.w+3, 2.2, 5, MAT.wood, 0, 8.4, 0));
      const door = box(f.w*0.86, 5.6, .5, MAT.woodDark, 0, 2.8, 0); g.add(door);
      break;
    }
    case 'tower': {
      const t = new THREE.Mesh(new THREE.CylinderGeometry(f.w/2, f.w/2+1, 11, 10), MAT.stone);
      t.position.y = 5.5; t.castShadow = true; g.add(t);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(f.w/2+1.4, 4.5, 10), MAT.roof);
      roof.position.y = 13.2; roof.castShadow = true; g.add(roof);
      break;
    }
    case 'building': {
      g.add(box(f.w, 5.5, f.d, MAT.plaster, 0, 2.75, 0));
      const roof = prismRoof(f.w+2.4, 3.6, f.d+2.4, MAT.roof); roof.position.y = 5.5; g.add(roof);
      for (let i = 0; i < 3; i++) g.add(box(1.6, 2, .2, MAT.woodDark, -f.w/3 + i*f.w/3, 3, f.d/2+.05));
      g.add(box(2.2, 3.6, .25, MAT.woodDark, 0, 1.8, f.d/2+.06));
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
      const deck = box(f.w, 1.1, f.d, MAT.wood, 0, 1.7, 0); g.add(deck);
      for (const sx of [-1,1]) {
        g.add(box(.5, 1.2, f.d, MAT.woodDark, sx*(f.w/2-.3), 2.7, 0));
        for (let i = 0; i < 4; i++) g.add(box(.6, 3.4, .6, MAT.woodDark, sx*(f.w/2-.6), .2, -f.d/2+3+i*(f.d-6)/3));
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
  return { def: f, group: g, hp: f.kind==='gate' ? 520 : f.kind==='wall' ? 900 : f.kind==='building' ? 500 : f.kind==='tent' ? 60 : 140,
           destroyed: false, burned: false };
}

export function buildTrees(group: THREE.Group) {
  G.trees = [];
  const r = mulberry32(2024);
  for (const f of G.scenario.features) if (f.kind === 'woods') {
    const n = Math.floor(f.w * f.d / 150);
    for (let i = 0; i < n; i++) {
      const x = f.x + (r()-.5) * f.w, z = f.z + (r()-.5) * f.d;
      G.trees.push({ x, z, s: .52 + r()*.5, rot: r()*Math.PI*2, fallT: 0, fallDir: 0 });
    }
  }
  for (const zn of G.scenario.zones) if (zn.kind === 'woods' && !G.scenario.features.some(f => f.kind==='woods' && Math.abs(f.x-zn.x)<8 && Math.abs(f.z-zn.z)<8)) {
    for (let i = 0; i < 26; i++) {
      const a = r()*Math.PI*2, d = Math.sqrt(r())*zn.r;
      G.trees.push({ x: zn.x+Math.cos(a)*d, z: zn.z+Math.sin(a)*d, s: .52+r()*.48, rot: r()*6, fallT: 0, fallDir: 0 });
    }
  }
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
  G.trees.forEach((t, i) => {
    const y = groundH(t.x, t.z);
    dummy.position.set(t.x, y, t.z); dummy.rotation.set(0, t.rot, 0); dummy.scale.setScalar(t.s);
    dummy.updateMatrix();
    trunkIM.setMatrixAt(i, dummy.matrix);
    const pine = (i % 3 !== 0);
    pineIM.setMatrixAt(i, pine ? dummy.matrix : new THREE.Matrix4().makeScale(0,0,0));
    leafIM.setMatrixAt(i, pine ? new THREE.Matrix4().makeScale(0,0,0) : dummy.matrix);
    col.setHSL(.29 + r()*.05, .36, .3 + r()*.13);
    pineIM.setColorAt(i, col); leafIM.setColorAt(i, col);
  });
  group.add(trunkIM, pineIM, leafIM);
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
      const outline = new THREE.Mesh(new THREE.PlaneGeometry(1.46, 1.04),
        new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }));
      outline.name = 'flagOutline';
      outline.position.copy(cloth.position); outline.position.z -= .03;
      g.add(outline);
      // bright pennant above the cloth: own-unit beacon
      const shape = new THREE.Shape([new THREE.Vector2(0,0), new THREE.Vector2(.85,.17),
        new THREE.Vector2(0,.34)]);
      const pennant = new THREE.Mesh(new THREE.ShapeGeometry(shape),
        new THREE.MeshBasicMaterial({ color: bg0, side: THREE.DoubleSide }));
      pennant.name = 'pennant';
      pennant.position.set(.05, 3.42, 0);
      const pEdge = new THREE.Mesh(new THREE.ShapeGeometry(shape),
        new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }));
      pEdge.scale.set(1.18, 1.35, 1); pEdge.position.set(.03, 3.38, -.02);
      g.add(pEdge); g.add(pennant);
    } else {
      mat.color.setScalar(.78); // enemy flags dimmer, no outline/pennant
    }
  }
  g.scale.setScalar(own ? 1.55 : 1.2);
  return g;
}
