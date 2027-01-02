// scene.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import { flattenGroup } from './art/art';
import { buildBallista, buildBanner as artBanner, buildCannon, buildTent } from './art/equipment';
import { buildEarthwork, buildStakes } from './art/earthworks-art';
import { EW, parapetOccludes, ringFadeAt, wireEntanglement, worldToLocal } from './earthworks';
import { UNITS } from './data/units/index';
import {
  apronFades, clamp01, parcelAt, parcelTint, polygonEdgeDist,
  roadClassVisual, slopeShade, smoothstep, splatWeights,
  terrainMeshSegments, PARCEL_D, PARCEL_W,
} from './art/terrain-surface';
import { mulberry32 } from './ballistics';
import { $, G, clamp, isCoarse, type FeatureRT, type Gun, type Unit } from './core';
import { fovForAspect, startCameraFrame } from './gestures';
import { ARTILLERY } from './data/weapons/index';
import {
  ENEMY_CLOTH_EMISSIVE, OWN_CLOTH_EMISSIVE, drawFlag, flagKeyFor,
  type FlagKey,
} from './flags';
import { trayCameraOffset, updateRotateHint } from './hud';
import { type Feature, type Side } from './data/types';
import { WALL_H } from './sim';
import { groundH, seedFromId, terrainField } from './terrain';
import { qualityProfile } from './engine-lod';
import { planTrees, type PlannedTree } from './woods';
import { FIELD_ID, autumnHsl, deployFrame, fbm, fieldGround, planFunnelFill, woodDepth, type FillTree } from './art/agincourt-field';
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

// QA-B defect 2: mobile start framing. battle.ts sets a generic start
// camera (centroid blend, dist <=225, portrait x1.55 capped 300) that
// clipped the player army on portrait fortress/custom/posada/agincourt
// and left no friendly tappable in landscape. On coarse pointers the
// first applyCamera of each battle (new G.units array from createUnits)
// reframes from the actual deployment + viewport aspect via the pure
// search in gestures.ts. Desktop (fine pointer) keeps the battle.ts
// camera untouched; observer (aiVsAi) keeps its whole-field framing and
// is marked framed so take-control never yanks the camera. Rotating
// within the opening seconds reframes only if the player has not moved
// the camera since the start frame.
let framedUnits: Unit[] | null = null;
let framedAspect = 0;
let framedCam: { x: number; z: number; yaw: number; dist: number; pitch: number } | null = null;
function frameStartCamera() {
  const mine = G.units.filter(u => u.side === G.playerSide && u.state !== 'destroyed')
    .map(u => ({ x: u.x, z: u.z, w: u.initial }));
  const foe = G.units.filter(u => u.side !== G.playerSide && u.state !== 'destroyed')
    .map(u => ({ x: u.x, z: u.z, w: u.initial }));
  const obj = G.scenario.objective;
  const toward = obj.x !== undefined && obj.z !== undefined ? { x: obj.x, z: obj.z } : undefined;
  const frame = startCameraFrame(mine, foe, camera.aspect, camera.fov, toward);
  if (!frame) return;
  G.cam.x = clamp(frame.x, -205, 205); G.cam.z = clamp(frame.z, -148, 148);
  G.cam.yaw = frame.yaw;
  G.cam.dist = clamp(frame.dist, 20, 340); G.cam.pitch = clamp(frame.pitch, 0.32, 1.25);
  framedAspect = camera.aspect;
  framedCam = { ...G.cam };
}
// Agincourt deployment framing: the battle.ts start camera put the
// French lines under the objective box and the English centre under the
// card tray. Fit both armies into the screen the HUD actually leaves
// open (measured from the live panels, so phone and desktop both work).
// Solves when a battle enters deployment, again if the viewport
// changes size, and stops for good once the player moves the
// camera. Camera limits are applyCamera's own.
let deployUnits: Unit[] | null = null, deployLayout = '', trayNudged = false;
let deployCam: typeof G.cam | null = null;
const sameCam = (a: typeof G.cam, b: typeof G.cam) => Math.abs(a.x - b.x) < .01
  && Math.abs(a.z - b.z) < .01 && Math.abs(a.dist - b.dist) < .01
  && Math.abs(a.yaw - b.yaw) < .001 && Math.abs(a.pitch - b.pitch) < .001;
function frameDeploymentCamera() {
  if (!G.units.length) return; // all battles: portrait panel must not cover own army
  if (G.units !== deployUnits) {
    deployUnits = G.units; deployLayout = ''; trayNudged = false;
    // The battle opens on the view the player deployed from, on phones
    // as on desktop: no second start frame on Start Battle.
    framedUnits = G.units; framedCam = null;
  } else if (!deployCam) return;
  else if (!sameCam(G.cam, deployCam)) {
    // hud.ts nudges the start camera once to clear the card tray. This
    // frame already did; undo that nudge, but never a player's move.
    const off = trayCameraOffset(G.cam.dist, $('unitCards').getBoundingClientRect().height, window.innerHeight);
    const nudged = { ...deployCam, x: deployCam.x - Math.sin(G.cam.yaw) * off, z: deployCam.z + Math.cos(G.cam.yaw) * off };
    if (trayNudged || !sameCam(G.cam, nudged)) { deployCam = null; return; }
    trayNudged = true;
    Object.assign(G.cam, deployCam);
  }
  const vw = window.innerWidth, vh = window.innerHeight;
  // Panel grows when a unit is selected (rotate/formation rows):
  // reframe so it never covers the army it just revealed controls for.
  const panelH = Math.round($('deployPanel').getBoundingClientRect().height / 20);
  if (deployLayout === `${vw}x${vh}x${panelH}`) return;
  deployLayout = `${vw}x${vh}x${panelH}`;
  const covered = ['topbar', 'objectiveBar', 'unitCards', 'touchControls', 'deployPanel', 'minimapWrap']
    .map(id => $(id).getBoundingClientRect())
    .filter(r => r.width > 0 && r.height > 0)
    .map(r => ({ x0: r.left / vw, x1: r.right / vw, y0: r.top / vh, y1: r.bottom / vh }));
  // Each unit counts by its two flanks, not just its centre.
  const points = (own: boolean) => G.units
    .filter(u => (u.side === G.playerSide) === own)
    .flatMap(u => {
      const alive = u.men.filter(m => m.alive);
      const xs = alive.map(m => m.x), y = groundH(u.x, u.z);
      return [Math.min(...xs), Math.max(...xs)].map(x => ({ x, y, z: u.z, w: Math.sqrt(u.initial) }));
    });
  const f = deployFrame(points(true), points(false), G.cam.yaw, camera.aspect, camera.fov, covered);
  if (f) Object.assign(G.cam, f);
  deployCam = { ...G.cam };
}
function maybeFrameStartCamera() {
  if (G.phase === 'deployment') { frameDeploymentCamera(); return; }
  if (G.phase !== 'battle' || !G.units.length) return;
  if (G.units !== framedUnits) {
    framedUnits = G.units; framedCam = null;
    if (!G.aiVsAi && isCoarse()) frameStartCamera();
    return;
  }
  // Untouched = start frame, or start frame + hud's one tray nudge.
  const trayOff = framedCam ? trayCameraOffset(framedCam.dist,
    $('unitCards').getBoundingClientRect().height, window.innerHeight) : 0;
  const nudgeAlong = framedCam
    ? (G.cam.x - framedCam.x) * -Math.sin(framedCam.yaw) +
      (G.cam.z - framedCam.z) * Math.cos(framedCam.yaw) : 0;
  const nudgeSide = framedCam
    ? (G.cam.x - framedCam.x) * Math.cos(framedCam.yaw) +
      (G.cam.z - framedCam.z) * Math.sin(framedCam.yaw) : 0;
  const untouched = framedCam && Math.abs(nudgeSide) < 0.01 &&
    nudgeAlong >= -0.01 && nudgeAlong <= trayOff + 6;
  if (framedCam && G.battleTime < 25 && Math.abs(camera.aspect - framedAspect) > 0.08 && untouched &&
      Math.abs(G.cam.dist - framedCam.dist) < 0.01 && Math.abs(G.cam.yaw - framedCam.yaw) < 0.001 &&
      Math.abs(G.cam.pitch - framedCam.pitch) < 0.001) {
    frameStartCamera();
  }
}


// Camera cutaway: zoomed in behind a work, the parapet hides the men
// on the firing step - fade that work's revetment/crest to 32% so the
// garrison stays visible (earthworks.ts parapetOccludes raycast).
let fadedFeature = -2;
function fadeOccludingEarthwork() {
  if (!G.features.length) return;
  const idx = G.cam.dist < 115
    ? parapetOccludes(G.scenario.features, camera.position.x, camera.position.z,
        camera.position.y, G.cam.x, G.cam.z, groundH)
    : -1;
  if (idx === fadedFeature) return;
  fadedFeature = idx;
  G.features.forEach((f, i) => {
    if (f.def.kind !== 'trench' && f.def.kind !== 'redoubt') return;
    f.group.traverse(o => {
      if ((o.name === 'ew-gabions' || o.name === 'ew-timber' || o.name === 'ew-crest')
          && o instanceof THREE.InstancedMesh) {
        const m = o.material as THREE.MeshStandardMaterial;
        m.opacity = i === idx ? 0.32 : 1;
        m.depthWrite = i !== idx;
      }
    });
  });
}

// Painted sky dome (#28), set by buildTerrain in clear weather.
// It follows the camera (applyCamera): fixed at the map centre, its
// far side (radius 1150) passes the camera far plane (1400) from
// the map edge at full zoom and leaves a grey hole in the sky.
let skyDome: THREE.Mesh | null = null;

export function applyCamera() {
  maybeFrameStartCamera();
  // bound the camera so the map-edge void is never in frame (Ian approved)
  G.cam.x = clamp(G.cam.x, -205, 205);
  G.cam.z = clamp(G.cam.z, -148, 148);
  G.cam.dist = clamp(G.cam.dist, 20, 340);
  // 1.50 rad (86deg): near-vertical map view. Short of PI/2 so lookAt
  // keeps a stable up vector and yaw still turns the view.
  G.cam.pitch = clamp(G.cam.pitch, 0.32, 1.50);
  const cp = Math.cos(G.cam.pitch), sp = Math.sin(G.cam.pitch);
  const tx = G.cam.x, tz = G.cam.z, ty = groundH(G.cam.x, G.cam.z);
  camera.position.set(tx - Math.sin(G.cam.yaw) * cp * G.cam.dist, ty + sp * G.cam.dist, tz + Math.cos(G.cam.yaw) * cp * G.cam.dist);
  camera.lookAt(tx, ty + 2, tz);
  // Sky dome centred on the camera: whole shell inside the far
  // plane at any map position/zoom. worldGroup sits at the origin,
  // so camera world position is the dome's local position.
  if (skyDome) skyDome.position.copy(camera.position);
  fadeOccludingEarthwork();
  // Low warm sun in clear weather (#28 painted light); other
  // weathers keep the high sun their authored looks were tuned with.
  sun.position.set(tx + Math.sin(G.scenario.sunAngle) * 260,
    G.scenario.weather === 'clear' ? 175 : 300,
    tz + Math.cos(G.scenario.sunAngle) * 260);
  sun.target.position.set(tx, 0, tz);
}

export function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h);
  renderer.setPixelRatio(Math.min(qualityProfile(G.quality).pixelRatioCap, window.devicePixelRatio || 1));
  camera.aspect = w / h;
  // Portrait phones get a wider vertical FOV so the deployed line fits
  // horizontally (gestures.fovForAspect); landscape/desktop stay 50deg.
  camera.fov = fovForAspect(camera.aspect);
  camera.updateProjectionMatrix();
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

// Painted landscape (#28): tiling value-noise (fbm) ground layers
// instead of painted rectangles, which read as visible blocks at
// close zoom. Smooth multi-octave noise through a 3-stop palette:
// no hard texel edges close in, and the terrain shader fades the
// detail out with distance so regiments stay readable on a phone.
function fbmTex(seed: number, stops: number[][], base: number,
    stretch = 1, furrow = 0) {
  return canvasTexture(512, (g, s) => {
    const r = mulberry32(seed);
    const oct: Float32Array[] = [], ns: number[][] = [];
    for (let o = 0; o < 6; o++) {
      const nx = base << o, ny = Math.max(2, Math.round((base << o) / stretch));
      const a = new Float32Array(nx * ny);
      for (let i = 0; i < a.length; i++) a[i] = r();
      oct.push(a); ns.push([nx, ny]);
    }
    const img = g.createImageData(s, s);
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      let v = 0, w = 0, am = 1;
      for (let o = 0; o < 6; o++) {
        const [nx, ny] = ns[o];
        const fx = x / s * nx, fy = y / s * ny;
        const ix = Math.floor(fx), iy = Math.floor(fy);
        let tx = fx - ix, ty = fy - iy;
        tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
        const a = oct[o], x1 = (ix + 1) % nx, y1 = ((iy + 1) % ny) * nx,
          y0 = (iy % ny) * nx, x0 = ix % nx;
        v += am * ((a[y0 + x0] * (1 - tx) + a[y0 + x1] * tx) * (1 - ty)
          + (a[y1 + x0] * (1 - tx) + a[y1 + x1] * tx) * ty);
        w += am; am *= .72;
      }
      v = Math.min(1, Math.max(0, (v / w - .5) * 2.1 + .5));
      if (furrow) v = v * .55 + .45 * (.5 + .5
        * Math.sin(x / s * Math.PI * 2 * 8 + (v - .5) * 1.2));
      const k = v * (stops.length - 1),
        i = Math.min(stops.length - 2, Math.floor(k)), t = k - i;
      const p = (y * s + x) * 4;
      for (let c = 0; c < 3; c++)
        img.data[p + c] = stops[i][c] + (stops[i + 1][c] - stops[i][c]) * t;
      img.data[p + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  });
}
// Olive fields, warm earth (painted sample, look 'a' palette).
// Grass stops are light enough that dark regiments keep their
// staging contrast on a phone (PR #46 review: the first palette
// halved grass brightness, green riflemen 2.9 -> 1.7 contrast).
// Mean sits a little above the old staging grass (#6d7f45 base)
// because the low sun lights flat ground less than the high one.
const GROUND_PAL = {
  grass: [[92,112,60],[120,138,78],[154,164,100]],
  dirt: [[112,94,68],[136,116,84],[160,140,106]],
  plough: [[80,66,48],[104,86,62],[130,110,82]],
};

export const grassTex = fbmTex(77, GROUND_PAL.grass, 5);

// Splat layers (Lane B): sampled in world space by the terrain
// material shader (tile sizes in metres there), so terrain + apron
// share one material and there is no UV seam at the border.
export const dirtTex = fbmTex(101, GROUND_PAL.dirt, 6);

export const screeTex = canvasTexture(512, (g, s) => {
  g.fillStyle = '#7d7466'; g.fillRect(0,0,s,s);
  const r = mulberry32(202);
  for (let i = 0; i < 2600; i++) { // angular shards
    const v = 96 + Math.floor(r()*74);
    g.fillStyle = `rgb(${v},${v-8},${v-24})`;
    const x = r()*s, y = r()*s, a = r()*Math.PI*2, rad = 3+r()*9;
    g.beginPath();
    for (let k = 0; k < 3; k++) {
      const aa = a + k*2.1 + r()*.7;
      const px = x + Math.cos(aa)*rad, py = y + Math.sin(aa)*rad*.7;
      if (k === 0) g.moveTo(px, py); else g.lineTo(px, py);
    }
    g.closePath(); g.fill();
  }
  for (let i = 0; i < 500; i++) { g.fillStyle = 'rgba(92,102,64,.4)';
    g.beginPath(); g.arc(r()*s, r()*s, 2+r()*7, 0, 7); g.fill(); }
});

// Furrows: 8 ridges per tile (tile is 7.2m in the shader, so one
// furrow ~= 0.9m), wobbled by the noise so they read ploughed, not ruled.
export const ploughTex = fbmTex(303, GROUND_PAL.plough, 8, 5, 1);

export const wetTex = canvasTexture(512, (g, s) => {
  // Marsh / mud: saturated olive-brown, reed flecks, puddle sheen.
  g.fillStyle = '#56543a'; g.fillRect(0,0,s,s);
  const r = mulberry32(404);
  for (let i = 0; i < 8000; i++) {
    const shades = ['#4c4c34','#62603e','#6b6a44','#44422e','#595636'];
    g.fillStyle = shades[Math.floor(r()*shades.length)];
    g.fillRect(r()*s, r()*s, 2+r()*9, 2+r()*5);
  }
  for (let i = 0; i < 260; i++) { // standing-water patches
    g.fillStyle = 'rgba(96,110,104,.55)';
    g.beginPath(); g.ellipse(r()*s, r()*s, 8+r()*26, 4+r()*10, r()*3, 0, 7); g.fill();
  }
  for (let i = 0; i < 2400; i++) { // reed / sedge strokes
    g.strokeStyle = r() < .5 ? 'rgba(122,128,72,.75)' : 'rgba(88,96,54,.75)';
    g.lineWidth = 1.4;
    const x = r()*s, y = r()*s;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + r()*4-2, y - 5 - r()*9); g.stroke();
  }
});

// Tiling fractal noise for the Agincourt ground, built on first use.
let churnTex: THREE.CanvasTexture | null = null;
function churnTexture(): THREE.CanvasTexture {
  if (churnTex) return churnTex;
  churnTex = canvasTexture(256, (g, s) => {
    const img = g.createImageData(s, s);
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      // fbm sits in ~0.2..0.8: stretch it so thresholds have range.
      const v = clamp((fbm(x / s * 6, y / s * 6, 200, 5, 6) - .5) * 1.7 + .5, 0, 1) * 255;
      img.data.set([v, v, v, 255], (y * s + x) * 4);
    }
    g.putImageData(img, 0, 0);
  });
  churnTex.colorSpace = THREE.NoColorSpace;
  return churnTex;
}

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
  // QA-B defect 5: was saturated teal (0x3a6b7a) reading as a painted
  // stripe. Desaturated green-grey, vertex colours darken the edges
  // into the bank (see water ribbon), slightly rougher so the sun
  // glint does not flatten it into a band.
  water: new THREE.MeshStandardMaterial({ color: 0x4a6d64, roughness: .18, metalness: .05, transparent: true, opacity: .90, vertexColors: true }),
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

// Terrain surface (Lane B, TERRAIN_PARITY_SPEC s2.3/s3.4/s4/s5):
// one splat material (grass/dirt/scree/plough/wet + road crown/ruts)
// shared by the battlefield mesh and its horizon apron, sampled in
// world space from Lane A's bake (terrainField) so what the player
// sees is the ground the sim charges for. Slope/aspect shading and
// contour banding apply to every battle, not Hastings only. Mesh
// density resolves micro-relief: ~2.65m desktop / ~3.5m mobile.
// Backdrop hills and clouds are merged to one draw call each
// (was 26 + 64); terrain + apron + hedge scrub = 3 more.
export function buildTerrain(group: THREE.Group) {
  const W = 520, D = 400;
  const { sx: SX, sz: SZ } = terrainMeshSegments(G.quality);
  const field = terrainField();
  const seed = seedFromId(G.scenario.id);
  // Vaslui is the winter battle (snow tint on main) though its
  // weather string is 'fog'; keep both triggers.
  const winter = G.scenario.weather === 'winter' || G.scenario.id === 'vaslui';
  // Field parcels only where the ground is farmed country; a pass,
  // fortress, marsh or camp gets no invented field system.
  const agincourt = G.scenario.id === FIELD_ID;
  const parcelsAllowed = G.scenario.terrainKind === 'fields'
    || G.scenario.terrainKind === 'redoubt';

  // ---- authored-geometry distances the splat blends on ----
  // Nearest road (Lane D class/width preserved): signed centreline
  // distance + corridor half-width + class strength/paleness. A
  // chain-terminal endpoint near a border extrapolates as a ray so
  // the road runs through the border to the horizon (spec s4)
  // instead of dying at its authored endpoint (usually z=+-160);
  // interior terminals (Crecy slope foot, paved sacred way) and
  // mid-chain segments never extrapolate - no ghost parallel roads
  // on the apron (Posada proof shot).
  interface RoadInfo { dist: number; halfW: number; strength: number; pale: boolean }
  const roadSegs = G.scenario.road ?? [];
  const extrapolates = (ex: number, ez: number, ox: number, oz: number): boolean => {
    const shared = roadSegs.some(r =>
      (Math.hypot(r.x1-ex, r.z1-ez) < 1.5 && (r.x1 !== ex || r.z1 !== ez || r.x2 !== ox || r.z2 !== oz))
      || (Math.hypot(r.x2-ex, r.z2-ez) < 1.5 && (r.x2 !== ex || r.z2 !== ez || r.x1 !== ox || r.z1 !== oz)));
    if (shared) return false;
    const dE = W/2 - Math.abs(ex), dN = D/2 - Math.abs(ez);
    if (Math.min(dE, dN) > 100) return false;
    const len = Math.hypot(ex-ox, ez-oz) || 1;
    const [nx, nz] = dE < dN ? [Math.sign(ex), 0] : [0, Math.sign(ez)];
    return ((ex-ox)*nx + (ez-oz)*nz) / len > 0.25;
  };
  const roadInfo = (x: number, z: number): RoadInfo => {
    let best: RoadInfo = { dist: Infinity, halfW: 3.5, strength: .94, pale: false };
    for (const r of roadSegs) {
      const dx = r.x2-r.x1, dz = r.z2-r.z1, len2 = dx*dx + dz*dz || 1;
      const t = ((x-r.x1)*dx + (z-r.z1)*dz) / len2;
      const tc = t > 1 && extrapolates(r.x2, r.z2, r.x1, r.z1) ? t
        : t < 0 && extrapolates(r.x1, r.z1, r.x2, r.z2) ? t
        : Math.min(1, Math.max(0, t));
      const d = Math.hypot(x-(r.x1+dx*tc), z-(r.z1+dz*tc));
      if (d < Math.abs(best.dist)) {
        const vis = roadClassVisual(r.cls);
        best = {
          dist: d * (Math.sign(dx*(z-r.z1) - dz*(x-r.x1)) || 1),
          halfW: (r.width ?? vis.defaultWidth) / 2,
          strength: vis.strength, pale: vis.pale,
        };
      }
    }
    return best;
  };
  const signedRoadDist = (x: number, z: number): number => roadInfo(x, z).dist;
  const zoneEdge = (kind: string, x: number, z: number): number => {
    let e = -Infinity;
    for (const zn of G.scenario.zones) if (zn.kind === kind)
      // Lane D polygon zones: edge follows the authored polygon.
      e = Math.max(e, zn.points ? polygonEdgeDist(zn.points, x, z)
        : zn.r - Math.hypot(x-zn.x, z-zn.z));
    return e;
  };
  // River bank edge with per-vertex width interpolated (Lane D) and
  // ford flag of the nearest reach (gravel bank, not mud).
  const riverInfo = (x: number, z: number): { edge: number; ford: boolean } => {
    let edge = Infinity, ford = false;
    for (const r of G.scenario.river ?? []) {
      const dx = r.x2-r.x1, dz = r.z2-r.z1, len2 = dx*dx + dz*dz || 1;
      const t = Math.min(1, Math.max(0, ((x-r.x1)*dx + (z-r.z1)*dz) / len2));
      const w = r.width + ((r.width2 ?? r.width) - r.width) * t;
      const depth = (r.depth ?? 0.8) + ((r.depth2 ?? r.depth ?? 0.8) - (r.depth ?? 0.8)) * t;
      const e = Math.hypot(x-(r.x1+dx*t), z-(r.z1+dz*t)) - w*0.62;
      if (e < edge) { edge = e; ford = !!r.ford || depth <= 0.6; }
    }
    return { edge, ford };
  };
  const riverEdge = (x: number, z: number): number => riverInfo(x, z).edge;
  // Churned earth aprons around works/camps: dirt where armies dug,
  // camped and parked guns, feathered past the feature footprint.
  const CHURN: Record<string, [number, number]> = { // [margin m, strength]
    redoubt: [11, .85], trench: [5.5, .8], stakes: [3.5, .55],
    building: [6, .6], tent: [7, .65], supply: [7, .7],
    campfire: [4, .7], rockpile: [4, .5], bridge: [3, .5],
  };
  const churnAt = (x: number, z: number): number => {
    let c = 0;
    for (const f of G.scenario.features) {
      const spec = CHURN[f.kind];
      if (!spec) continue;
      let dx = x - f.x, dz = z - f.z;
      if (Math.abs(dx) > f.w/2 + spec[0] + 6 || Math.abs(dz) > f.d/2 + spec[0] + 6) continue;
      if (f.rot) {
        const cos = Math.cos(-f.rot), sin = Math.sin(-f.rot);
        const lx = dx*cos - dz*sin, lz = dx*sin + dz*cos;
        dx = lx; dz = lz;
      }
      const edge = Math.min(f.w/2 - Math.abs(dx), f.d/2 - Math.abs(dz)) + spec[0];
      c = Math.max(c, spec[1] * smoothstep(-5, 2, edge));
    }
    return c;
  };

  interface SurfVertex {
    h: number; color: [number, number, number];
    splat: [number, number, number, number]; // dirt, scree, plough, wet
    misc: [number, number, number, number];  // roadW, roadDist, gloss, furrowAngle
  }
  const surfVertex = (x: number, z: number, distOut: number): SurfVertex => {
    const h = groundH(x, z);
    const slope = field.slopeAt(x, z);
    // Bake grids clamp outside the rect: apron vertices must not
    // inherit the border cell's surface/canopy/wetness forever
    // (a rock/road border cell would paint the whole horizon).
    const inB = field.inBounds(x, z);
    const canopy = inB ? field.canopyAt(x, z) : 0;
    // Wet-zone edges wobble (Ian, Dec 24: Agincourt mud read as a
    // smooth oval island). The authored polygons are 8-point ovals and
    // the splat smoothsteps the edge over 12m, so the boundary came
    // out as a clean ellipse. Deterministic multi-sine wobble on the
    // edge distance breaks it into lobes/fingers at ~50m wavelength
    // without moving the gameplay bake (visual only, +-8m at the rim,
    // interior untouched). Marsh gets the same treatment, phase-shifted.
    const wobble = (px: number, pz: number) =>
      Math.sin(px * 0.11 + Math.sin(pz * 0.07) * 2.1) * 3.2
      + Math.sin(pz * 0.13 + Math.sin(px * 0.05) * 1.7) * 2.6
      + Math.sin((px + pz) * 0.045) * 2.2;
    const marshRaw = zoneEdge('marsh', x, z);
    const mudRaw = zoneEdge('mud', x, z);
    const marshEdge = marshRaw > -30 ? marshRaw + wobble(x + 37, z - 21) : marshRaw;
    const mudEdge = mudRaw > -30 ? mudRaw + wobble(x, z) : mudRaw;
    const roughEdge = zoneEdge('rough', x, z);
    const { edge: rEdge, ford: fordBank } = riverInfo(x, z);
    const churn = churnAt(x, z);
    const { fade, roadFade } = apronFades(distOut);
    // Parcel eligibility: flat, open, unchurned farmland. Saturated
    // plough (Agincourt) keeps furrows at reduced strength under mud.
    const parcel = parcelAt(x, z, seed);
    let pStrength = 0;
    if (parcelsAllowed) {
      pStrength = (1 - smoothstep(.07, .16, slope))
        * (1 - smoothstep(.15, .45, canopy))
        * (1 - .45 * smoothstep(-4, 6, Math.max(marshEdge, mudEdge)))
        * (1 - smoothstep(-4, 4, roughEdge))
        * smoothstep(2, 9, rEdge)
        * (1 - smoothstep(.25, .6, churn))
        * fade;
    }
    const road = roadInfo(x, z);
    const w = splatWeights({
      surface: inB ? field.surfaceAt(x, z) : 0, slope,
      roadDist: road.dist, roadHalfWidth: road.halfW,
      roadStrength: road.strength, fordBank,
      marshEdge, mudEdge, roughEdge, riverEdge: rEdge, churn,
      parcelKind: parcel.kind, parcelStrength: pStrength,
      parcelEdgeDist: parcel.edgeDist, fade, roadFade,
    });
    // Hollow wetness: concavity against a 28m cross blur.
    const blur = (groundH(x+14, z) + groundH(x-14, z)
      + groundH(x, z+14) + groundH(x, z-14)) / 4;
    const hollow = clamp01((blur - h) / 1.1) * (1 - smoothstep(.15, .4, slope));
    const shade = slopeShade({
      slope, aspect: field.aspectAt(x, z), height: h,
      sunAngle: G.scenario.sunAngle, wetness: inB ? field.wetnessAt(x, z) : 0.12,
      canopy, hollow, winter,
    });
    const pt = parcelTint(parcel, pStrength);
    if (agincourt && inB) {
      // One open, rain-soaked ploughland between two woods, not a
      // patchwork of parcels with a mud decal on it.
      const f = fieldGround(x, z, h, mudRaw);
      const cover = Math.max(f.plough, f.floor);
      const free = (1 - w.road) * cover;
      const wet = free * f.wet;
      const dirt = free * Math.max(f.floor * .85, churn * .5 * (1 - f.wet));
      const plough = Math.max(0, free - wet - dirt) * f.plough;
      const keep = 1 - cover;
      const dry = slopeShade({
        slope, aspect: field.aspectAt(x, z), height: h,
        sunAngle: G.scenario.sunAngle, wetness: 0, canopy: 0, hollow: 0, winter,
      });
      const tint = [0, 1, 2].map(i => (shade[i] * pt[i] * keep + dry[i] * cover)
        * f.tint[i]) as [number, number, number];
      return {
        h, color: tint,
        splat: [w.dirt * keep + dirt, w.scree * keep, w.plough * keep + plough, w.wet * keep + wet],
        misc: [w.road, Math.max(-8, Math.min(8, road.dist)), f.wet, 0],
      };
    }
    // Large-scale mottling breaks texture tiling on every layer.
    const patch = Math.sin(x*0.045 + Math.sin(z*0.03)*2) * Math.sin(z*0.05 + 1);
    const mottle = 1 + patch * 0.055;
    return {
      h,
      color: [shade[0]*pt[0]*mottle, shade[1]*pt[1]*mottle, shade[2]*pt[2]*mottle],
      splat: [w.dirt, w.scree, w.plough, w.wet],
      // Paved roads encode +32 on the signed distance; shader decodes.
      misc: [w.road, Math.max(-8, Math.min(8, road.dist)) + (road.pale ? 32 : 0),
        clamp01(w.gloss + hollow * .3), parcel.angle],
    };
  };

  // ---- one splat material for terrain + apron (no seam by construction) ----
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  for (const t of [grassTex, dirtTex, screeTex, ploughTex, wetTex])
    t.anisotropy = maxAniso;
  const mat = new THREE.MeshStandardMaterial({
    map: grassTex, vertexColors: true, roughness: 1,
  });
  // Material defines are part of three's program key, so every other
  // battle keeps compiling exactly the shader it had.
  if (agincourt) mat.defines = { ...mat.defines, CHURNED_FIELD: '' };
  mat.onBeforeCompile = (shader) => {
    if (agincourt) shader.uniforms.uChurn = { value: churnTexture() };
    shader.uniforms.uDirt = { value: dirtTex };
    shader.uniforms.uScree = { value: screeTex };
    shader.uniforms.uPlough = { value: ploughTex };
    shader.uniforms.uWet = { value: wetTex };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 aSplat; attribute vec4 aMisc;
        varying vec4 vSplat; varying vec4 vMisc; varying vec2 vWorldXZ;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vSplat = aSplat; vMisc = aMisc;
        vWorldXZ = (modelMatrix * vec4(position, 1.0)).xz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uDirt; uniform sampler2D uScree;
        uniform sampler2D uPlough; uniform sampler2D uWet;
        #ifdef CHURNED_FIELD
          uniform sampler2D uChurn;
        #endif
        varying vec4 vSplat; varying vec4 vMisc; varying vec2 vWorldXZ;`)
      .replace('#include <map_fragment>', `
        vec2 wxz = vWorldXZ;
        vec3 grassC = texture2D(map, wxz / 10.0).rgb;
        grassC = mix(grassC,
          texture2D(map, vec2(wxz.y, -wxz.x) / 23.0).rgb, 0.35);
        vec3 dirtC = texture2D(uDirt, wxz / 8.0).rgb;
        vec3 screeC = texture2D(uScree, wxz / 9.0).rgb;
        float fca = cos(vMisc.w), fsa = sin(vMisc.w);
        vec3 ploughC = texture2D(uPlough,
          mat2(fca, -fsa, fsa, fca) * wxz / 7.2).rgb;
        // Wet interior breakup: saturated dark patches vs drying
        // paler plough showing through, ~40m patches, so mud/marsh
        // is not one uniform glossy oval. wetPatch also gates the
        // roughness sheen below (puddles only in the dark patches).
        float wetPatch = sin(wxz.x * 0.16 + sin(wxz.y * 0.11) * 2.4)
          * sin(wxz.y * 0.13 + sin(wxz.x * 0.07) * 2.0);
        vec3 wetC = texture2D(uWet, wxz / 11.0).rgb
          * (0.78 + 0.30 * wetPatch);
        wetC = mix(wetC, ploughC * vec3(0.72, 0.66, 0.58),
          smoothstep(0.35, 0.9, wetPatch) * 0.45);
        float puddle = 0.0;
        #ifdef CHURNED_FIELD
          // Agincourt: soaked plough. Noise at two scales sets how far
          // each patch has been trodden to slurry; water stands along
          // the furrows (they run N-S) where it is wettest.
          float soak = vMisc.z;
          float big = texture2D(uChurn, wxz / 74.0).r;
          float mid = texture2D(uChurn, wxz.yx / 21.0 + 0.37).r;
          float sod = clamp(soak + (mid - 0.5) * 0.9 + (big - 0.5) * 0.5, 0.0, 1.0);
          float trod = smoothstep(0.35, 0.75, mid * 0.6 + sod * 0.5);
          vec3 slurry = mix(ploughC, dirtC * vec3(0.92, 0.88, 0.84), trod * 0.7);
          ploughC = mix(ploughC, dirtC, trod * 0.35)
            * mix(1.12, 0.80, smoothstep(0.25, 0.75, big * 0.5 + mid * 0.5));
          wetC = slurry * mix(vec3(0.66, 0.62, 0.58), vec3(0.25, 0.225, 0.21),
            smoothstep(0.20, 0.78, sod));
          float pool = texture2D(uChurn, wxz * vec2(1.0, 0.24) / 8.5).r;
          puddle = smoothstep(0.60, 0.70, pool + (big - 0.5) * 0.30 + (soak - 0.8) * 0.20)
            * smoothstep(0.45, 0.80, soak);
          wetC = mix(wetC, vec3(0.088, 0.102, 0.108), puddle * 0.80);
        #endif
        float pale = step(16.0, vMisc.y);
        float rd = abs(vMisc.y - pale * 32.0);
        float rut = exp(-pow((rd - 0.95) / 0.30, 2.0)) * (1.0 - pale);
        float crown = exp(-pow(rd / 0.55, 2.0));
        // QA-B defect 5: road albedo was dirt x1.30 with a bright
        // crown - a pale stripe down every battlefield. Toned to a
        // worn dirt track barely lighter than churned earth; ruts
        // still read, crown highlight nearly gone.
        vec3 roadC = mix(dirtC * vec3(1.04, 1.00, 0.90),
            screeC * vec3(1.08, 1.04, 0.97), pale)
          * (1.0 - 0.30 * rut + 0.03 * crown);
        #ifdef CHURNED_FIELD
          roadC *= mix(vec3(0.86, 0.84, 0.82), vec3(0.50, 0.47, 0.45),
            smoothstep(0.1, 0.9, sod)) * mix(1.12, 0.86, mid);
        #endif
        // Painted ground (#28): large-scale warm/cool macro variation
        // breaks the tile repeat at normal zoom; fine detail is
        // strongest close in and fades to the layer average with
        // distance, so at phone zoom the field goes quiet and the
        // regiments carry the contrast, not the grass.
        float mac = sin(wxz.x*.031+sin(wxz.y*.027)*2.)
          * sin(wxz.y*.037+sin(wxz.x*.021)*2.);
        grassC *= mix(vec3(.88,.94,.88), vec3(1.12,1.06,.94), .5+.5*mac);
        float det = texture2D(map, wxz/1.9).g*.5
          + texture2D(map, wxz.yx/.7).g*.5;
        // Denominator is the grass texture's mean green (linear),
        // so detail varies around 1 instead of darkening the field
        // overall (the old .19 sat above the mean and cost ~13%).
        float dk = 1. + (det/.26 - 1.) * .55;
        float far = smoothstep(35., 130., length(vViewPosition));
        vec3 gAvg = texture2D(map, wxz/10., 7.).rgb
          * mix(vec3(.90,.95,.90), vec3(1.10,1.05,.95), .5+.5*mac);
        grassC *= dk;
        grassC = mix(grassC, gAvg, far*.82);
        ploughC = mix(ploughC, texture2D(uPlough, wxz/7.2, 7.).rgb*.9,
          far*.6);
        dirtC *= mix(1., dk, .6);
        ploughC *= mix(1., dk, .4);
        float grassW = max(0.0, 1.0 - vSplat.x - vSplat.y
          - vSplat.z - vSplat.w - vMisc.x);
        diffuseColor.rgb *= grassC * grassW + dirtC * vSplat.x
          + screeC * vSplat.y + ploughC * vSplat.z
          + wetC * vSplat.w + roadC * vMisc.x;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.32,
          vMisc.z * (0.45 + 0.55 * smoothstep(0.5, -0.6, wetPatch)));
        #ifdef CHURNED_FIELD
          roughnessFactor = mix(mix(1.0, 0.62, soak), 0.16, puddle * vSplat.w);
        #endif`);
  };
  mat.customProgramCacheKey = () => 'terrain-splat';

  const fillAttrs = (count: number) => ({
    color: new Float32Array(count * 3),
    splat: new Float32Array(count * 4),
    misc: new Float32Array(count * 4),
  });
  const putVertex = (a: ReturnType<typeof fillAttrs>, i: number, v: SurfVertex) => {
    a.color.set(v.color, i * 3);
    a.splat.set(v.splat, i * 4);
    a.misc.set(v.misc, i * 4);
  };
  const attachAttrs = (geo: THREE.BufferGeometry, a: ReturnType<typeof fillAttrs>) => {
    geo.setAttribute('color', new THREE.BufferAttribute(a.color, 3));
    geo.setAttribute('aSplat', new THREE.BufferAttribute(a.splat, 4));
    geo.setAttribute('aMisc', new THREE.BufferAttribute(a.misc, 4));
  };
  // Analytic gradient normal, shared by terrain border + apron ring 0
  // so the seam has neither a height step nor a shading step.
  const borderNormal = (x: number, z: number): [number, number, number] => {
    const g = field.gradientAt(x, z);
    const inv = 1 / Math.hypot(g.gx, 1, g.gz);
    return [-g.gx * inv, inv, -g.gz * inv];
  };

  // ---- battlefield mesh ----
  const geo = new THREE.PlaneGeometry(W, D, SX, SZ);
  geo.rotateX(-Math.PI/2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const attrs = fillAttrs(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const v = surfVertex(x, z, 0);
    pos.setY(i, v.h);
    putVertex(attrs, i, v);
  }
  attachAttrs(geo, attrs);
  geo.computeVertexNormals();
  const nrm = geo.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    if (Math.abs(Math.abs(x) - W/2) < .01 || Math.abs(Math.abs(z) - D/2) < .01) {
      const n = borderNormal(x, z);
      nrm.setXYZ(i, n[0], n[1], n[2]);
    }
  }
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'terrainMesh';
  mesh.receiveShadow = true;
  group.add(mesh);
  // Lane D water ribbon: one strip per connected reach, stations
  // every ~8m, width from the per-vertex river width and surface
  // height from the bake water level (follows the banks along the
  // reach; the old fixed y=-0.55 plane clipped/floated on slopes).
  // UV u runs downstream for a future flow texture (Lane B).
  if (G.scenario.river) {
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
      // QA-B defect 5: 4 verts across (edge/centre/centre/edge) with
      // vertex colours darkening + a slight dip at the edges so the
      // water tucks into the wet bank instead of ending in a hard
      // straight line; a sub-metre centreline wiggle and width
      // breathing break the ruled-band look without leaving the
      // bake's banks (wiggle << half-width, ford reaches stay put).
      const ACROSS = [-1, -.38, .38, 1];
      const EDGE_TINT = [0.55, 1.18, 1.18, 0.55];
      const posArr: number[] = [], uvArr: number[] = [], colArr: number[] = [], idxArr: number[] = [];
      let cum = 0, station = 0;
      for (const { r, flip } of chain) {
        const ax = flip ? r.x2 : r.x1, az = flip ? r.z2 : r.z1;
        const bx = flip ? r.x1 : r.x2, bz = flip ? r.z1 : r.z2;
        const wa = flip ? (r.width2 ?? r.width) : r.width;
        const wb = flip ? r.width : (r.width2 ?? r.width);
        const len = Math.hypot(bx-ax, bz-az) || 1;
        const ux = (bx-ax)/len, uz = (bz-az)/len;
        const steps = Math.max(1, Math.ceil(len/6));
        for (let k = station === 0 ? 0 : 1; k <= steps; k++) {
          const t = k/steps;
          const along = cum + len*t;
          const wig = r.ford ? 0 : Math.sin(along * .045 + seed * .01) * .85
            + Math.sin(along * .013 + 2.1) * .6;
          const cx = ax + (bx-ax)*t - uz*wig, cz = az + (bz-az)*t + ux*wig;
          const hw = (wa + (wb-wa)*t) * (r.ford ? .52 : .58)
            * (1 + (r.ford ? 0 : Math.sin(along * .06 + 1.3) * .07));
          const wl = field.waterLevelAt(cx, cz);
          const y = Number.isNaN(wl) ? groundH(cx, cz) + .3 : wl;
          for (let ai = 0; ai < 4; ai++) {
            const o = ACROSS[ai] * hw;
            const edgeDip = Math.abs(ACROSS[ai]) === 1 ? .14 : 0;
            posArr.push(cx - uz*o, y - edgeDip, cz + ux*o);
            uvArr.push(along/12, (ACROSS[ai]+1)/2);
            const tint = EDGE_TINT[ai];
            colArr.push(tint, tint, tint);
          }
          if (station > 0) {
            const a = (station-1)*4;
            for (let ai = 0; ai < 3; ai++)
              idxArr.push(a+ai, a+ai+1, a+4+ai, a+ai+1, a+5+ai, a+4+ai);
          }
          station++;
        }
        cum += len;
      }
      const wgeo = new THREE.BufferGeometry();
      wgeo.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
      wgeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvArr, 2));
      wgeo.setAttribute('color', new THREE.Float32BufferAttribute(colArr, 3));
      wgeo.setIndex(idxArr);
      wgeo.computeVertexNormals();
      const water = new THREE.Mesh(wgeo, MAT.water);
      water.receiveShadow = true;
      group.add(water);
    }
  }

  // ---- apron to the horizon: rectangular rings from the terrain
  // border's own vertices/heights, same material + world sampling,
  // surface detail fading to horizon grass while roads run on and
  // steep scree faces continue (apronFades). Height continues the
  // bake past the edge before easing to the horizon level; fog
  // blends the distance for both meshes alike. ----
  const perim: { x: number; z: number }[] = [];
  for (let i = 0; i < SX; i++) perim.push({ x: -W/2 + W*i/SX, z: -D/2 });
  for (let i = 0; i < SZ; i++) perim.push({ x: W/2, z: -D/2 + D*i/SZ });
  for (let i = 0; i < SX; i++) perim.push({ x: W/2 - W*i/SX, z: D/2 });
  for (let i = 0; i < SZ; i++) perim.push({ x: -W/2, z: D/2 - D*i/SZ });
  // D30: denser rings near the border - the old 8/20/45m steps made
  // each ring boundary a visible shading/splat band past the map
  // edge at close zoom (Targoviste night apron).
  const ringD = [0, 4, 9, 16, 26, 40, 60, 90, 135, 200, 300, 450, 700, 1200];
  const NP = perim.length, NR = ringD.length;
  const aPos = new Float32Array(NP*NR*3), aUv = new Float32Array(NP*NR*2);
  const aAttrs = fillAttrs(NP * NR);
  ringD.forEach((d, ri) => {
    const t0 = clamp((d - 140) / 610, 0, 1), ease = t0*t0*(3-2*t0);
    perim.forEach((p, pi) => {
      const x = Math.abs(p.x) > W/2 - .01 ? p.x + Math.sign(p.x)*d : p.x;
      const z = Math.abs(p.z) > D/2 - .01 ? p.z + Math.sign(p.z)*d : p.z;
      const v = surfVertex(x, z, d);
      const y = d === 0 ? v.h
        : clamp(v.h, -14, 70) * (1 - ease) + (-0.55) * ease;
      const vi = ri*NP + pi;
      aPos.set([x, y, z], vi*3);
      aUv.set([x / 10, -z / 10], vi*2);
      putVertex(aAttrs, vi, v);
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
  attachAttrs(apronGeo, aAttrs);
  apronGeo.setIndex(aIdx);
  // D30: analytic gradient normals on every ring, not
  // computeVertexNormals - area-weighted averaging over the huge
  // far-ring triangles tilted each ring's normals as a band. The
  // border ring keeps the terrain mesh's own border normal (seam).
  const aNrmArr = new Float32Array(NP * NR * 3);
  ringD.forEach((d, ri) => {
    perim.forEach((p, pi) => {
      const x = Math.abs(p.x) > W/2 - .01 ? p.x + Math.sign(p.x)*d : p.x;
      const z = Math.abs(p.z) > D/2 - .01 ? p.z + Math.sign(p.z)*d : p.z;
      const n = borderNormal(x, z);
      aNrmArr.set(n, (ri * NP + pi) * 3);
    });
  });
  apronGeo.setAttribute('normal', new THREE.BufferAttribute(aNrmArr, 3));
  const apron = new THREE.Mesh(apronGeo, mat);
  apron.name = 'terrainApron';
  apron.receiveShadow = true;
  group.add(apron);

  // ---- hedge scrub on parcel boundaries (visual field edges;
  // kept low - no cover claim the sim does not charge for).
  // One InstancedMesh; gaps at roads, water, woods, works and
  // every deployment so it never sits under a formed unit. ----
  if (parcelsAllowed) {
    const hr2 = mulberry32(seed ^ 0x9ed6e);
    const spots: { x: number; z: number; horiz: boolean }[] = [];
    const eligible = (x: number, z: number): boolean => {
      if (Math.abs(x) > W/2 - 14 || Math.abs(z) > D/2 - 14) return false;
      // Agincourt was one open ploughed field: no hedgerows across it,
      // none buried in the drawn woods.
      if (agincourt && Math.abs(z) < 150
          && (woodDepth(x, z) > -4 || Math.abs(x) < 110)) return false;
      if (field.slopeAt(x, z) > .09 || field.canopyAt(x, z) > .12) return false;
      if (Math.max(zoneEdge('marsh', x, z), zoneEdge('mud', x, z)) > -7) return false;
      if (zoneEdge('rough', x, z) > -4 || riverEdge(x, z) < 10) return false;
      if (Math.abs(signedRoadDist(x, z)) < 8 || churnAt(x, z) > .22) return false;
      for (const u of G.scenario.units)
        if ((u.x-x)**2 + (u.z-z)**2 < 17*17) return false;
      // Authored hedges render as tall 3D rows (buildFeature) and
      // carry gameplay; low parcel scrub must not double up on them
      // or imply the same cover where the sim charges none.
      for (const f of G.scenario.features)
        if (f.kind === 'hedge'
            && Math.abs(x-f.x) < f.w/2 + 6 && Math.abs(z-f.z) < f.d/2 + 6)
          return false;
      const o = G.scenario.objective;
      if (o.x !== undefined && o.z !== undefined
        && (o.x-x)**2 + (o.z-z)**2 < ((o.r ?? 24) + 12) ** 2) return false;
      return true;
    };
    // Horizontal boundaries (row lines), then vertical (offset per row).
    for (let row = Math.ceil(-D/2 / PARCEL_D); row <= D/2 / PARCEL_D; row++)
      for (let x = -W/2 + 8; x < W/2 - 8; x += 3.4)
        if (hr2() < .93 && eligible(x, row * PARCEL_D))
          spots.push({ x, z: row * PARCEL_D, horiz: true });
    for (let row = Math.floor(-D/2 / PARCEL_D); row < D/2 / PARCEL_D; row++) {
      // Same row offset parcelAt uses (hash replicated via parcelAt
      // on the row centre: its x0 is a boundary, then step by width).
      const zc = row * PARCEL_D + PARCEL_D / 2;
      let bx = parcelAt(0, zc, seed).x0;
      while (bx > -W/2) bx -= PARCEL_W;
      for (; bx < W/2; bx += PARCEL_W)
        for (let z = row * PARCEL_D + 4; z < (row + 1) * PARCEL_D - 3; z += 3.4)
          if (hr2() < .93 && eligible(bx, z))
            spots.push({ x: bx, z, horiz: false });
    }
    if (spots.length) {
      // Cap is a safety bound only: a 520x400 map generates at most
      // ~2,350 parcel-boundary spots before eligibility, so 2,400
      // keeps every eligible row (60 tris each, one draw). The old
      // slice(0, 1000) dropped the last-generated rows - the
      // north-south hedges at the south end, around the player's
      // own army. If a bigger map ever exceeds the cap, thin evenly
      // by stride instead of slicing one end of the field off.
      const CAP = 2400;
      const capped = spots.length <= CAP ? spots
        : spots.filter((_, i) => i % Math.ceil(spots.length / CAP) === 0);
      // Joined-up waist-high rows (#28): three overlapping leaf blobs
      // per instance, instances ~4.7-5.8m long on 3.4m spacing, top
      // 0.9-1.1m. Clearly lower and lighter than the authored cover
      // hedges (buildFeature hedgeRow: ~1.8m, dark), so the eye does
      // not read cover where the sim charges none. Gaps remain only
      // where eligible() already excludes roads/water/woods/works/
      // deployments.
      const scrubGeo = hedgeGeo();
      const scrubMat = new THREE.MeshStandardMaterial({
        color: 0xffffff, roughness: 1, vertexColors: true,
      });
      const scrub = new THREE.InstancedMesh(scrubGeo, scrubMat, capped.length);
      scrub.name = 'hedgeScrub';
      scrub.receiveShadow = true;
      scrub.castShadow = G.quality === 'high';
      const dummy = new THREE.Object3D();
      const col = new THREE.Color();
      capped.forEach((s, i) => {
        dummy.position.set(s.x + (hr2()-.5)*.5, groundH(s.x, s.z),
          s.z + (hr2()-.5)*.5);
        dummy.rotation.set(0, (s.horiz ? 0 : Math.PI/2) + (hr2()-.5)*.18, 0);
        // y scale puts the geometry top (~0.97m) at 0.93-1.08m:
        // #28 asks field hedges 0.9-1.1m tall.
        dummy.scale.set(2.15 + hr2()*.5, .96 + hr2()*.15, .95 + hr2()*.35);
        dummy.updateMatrix();
        scrub.setMatrixAt(i, dummy.matrix);
        col.setHSL(.215 + hr2()*.05, .34, .30 + hr2()*.08,
          THREE.SRGBColorSpace);
        scrub.setColorAt(i, col);
      });
      group.add(scrub);
    }
  }

  // ---- backdrop: merged treeline hills + merged clouds.
  // Mountains only where they belong; low treeline hills elsewhere.
  // Vertex colours grade dark wooded base -> pale top (snow caps on
  // the mountainous battles), treeline speckle texture on top. ----
  const mountainous = ['posada','sarmizegetusa','vaslui'].includes(G.scenario.id);
  const night = G.scenario.weather === 'night';
  const hr = mulberry32(4242);
  const mergeParts = (parts: {
    geo: THREE.BufferGeometry; matrix: THREE.Matrix4;
    colorAt?: (y: number) => [number, number, number]; uvScale?: [number, number];
  }[]): THREE.BufferGeometry => {
    let total = 0;
    const prepared = parts.map(p => {
      const g = p.geo.index ? p.geo.toNonIndexed() : p.geo;
      const colors = new Float32Array(g.attributes.position.count * 3);
      if (p.colorAt) {
        const pa = g.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < pa.count; i++)
          colors.set(p.colorAt(pa.getY(i)), i * 3);
      } else colors.fill(1);
      if (p.uvScale && g.attributes.uv) {
        const uv = g.attributes.uv as THREE.BufferAttribute;
        for (let i = 0; i < uv.count; i++)
          uv.setXY(i, uv.getX(i) * p.uvScale[0], uv.getY(i) * p.uvScale[1]);
      }
      g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      g.applyMatrix4(p.matrix);
      total += g.attributes.position.count;
      return g;
    });
    const out = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'uv', 'color'] as const) {
      const itemSize = name === 'uv' ? 2 : 3;
      const arr = new Float32Array(total * itemSize);
      let off = 0;
      for (const g of prepared) {
        const src = (g.attributes[name] as THREE.BufferAttribute).array as Float32Array;
        arr.set(src, off);
        off += src.length;
      }
      out.setAttribute(name, new THREE.BufferAttribute(arr, itemSize));
    }
    return out;
  };
  const hillParts: Parameters<typeof mergeParts>[0] = [];
  for (let i = 0; i < 26; i++) {
    const a = (i/26) * Math.PI*2 + hr()*0.2;
    // D30: hills used to sit at 520-740m with radius up to 310m, so
    // a cone flank could reach ~210m from centre - inside the apron,
    // crossing the view past the map edge as black/grey flat-shaded
    // bands at close zoom. Keep every cone base beyond 430m.
    const d = 700 + hr()*250;
    const hgt = mountainous ? 70 + hr()*120 : 18 + hr()*26;
    const rad = 140 + hr()*130;
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(Math.cos(a)*d, hgt/2 - 6, Math.sin(a)*d),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, hr()*Math.PI, 0)),
      new THREE.Vector3(1, 1, .72 + hr()*.3));
    const base: [number, number, number] = night ? [.10, .13, .16] : [.30, .38, .26];
    const mid: [number, number, number] = night ? [.13, .17, .21] : [.44, .52, .38];
    const top: [number, number, number] = mountainous
      ? (night ? [.35, .40, .46] : [.70, .74, .75])
      : (night ? [.16, .20, .24] : [.52, .60, .44]);
    hillParts.push({
      geo: new THREE.ConeGeometry(rad, hgt, 9), matrix: m,
      uvScale: [26, 3],
      colorAt: (y) => {
        const t = clamp01(y / hgt + .5);
        const [lo, hi, k] = t < .55 ? [base, mid, t / .55] : [mid, top, (t - .55) / .45];
        return [lo[0]+(hi[0]-lo[0])*k, lo[1]+(hi[1]-lo[1])*k, lo[2]+(hi[2]-lo[2])*k];
      },
    });
  }
  const treelineTex = canvasTexture(256, (g, s) => {
    g.fillStyle = '#c9cec0'; g.fillRect(0,0,s,s);
    const r = mulberry32(505);
    for (let i = 0; i < 5200; i++) {
      g.fillStyle = r() < .7 ? 'rgba(58,74,48,.55)' : 'rgba(96,92,70,.5)';
      g.beginPath(); g.arc(r()*s, r()*s, 1+r()*3.2, 0, 7); g.fill();
    }
  });
  const hills = new THREE.Mesh(mergeParts(hillParts),
    new THREE.MeshStandardMaterial({
      map: treelineTex, vertexColors: true, roughness: 1, flatShading: true,
    }));
  hills.name = 'backdropHills';
  group.add(hills);
  // Painted sky (#28), clear weather only: gradient dome with soft
  // procedural clouds, warm horizon haze into a blue zenith. One
  // draw, no full-screen pass. Other weathers keep the flat
  // background + cloud blobs below (Agincourt overcast, Targoviste
  // night and Vaslui fog are authored looks, not this job's to redo).
  skyDome = null;
  if (G.scenario.weather === 'clear') {
    const v3 = (a: number[]) => new THREE.Color()
      .setRGB(a[0], a[1], a[2], THREE.SRGBColorSpace);
    const sky = new THREE.Mesh(new THREE.SphereGeometry(1150, 32, 20),
      new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false,
        toneMapped: false, fog: false,
        uniforms: { a: { value: v3([.93,.86,.72]) },
          b: { value: v3([.66,.75,.80]) }, c: { value: v3([.33,.48,.62]) } },
        vertexShader: `varying vec3 p;
          void main(){ p = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix
              * vec4(position, 1.); }`,
        fragmentShader: `varying vec3 p; uniform vec3 a, b, c;
          float h(vec2 q){ return fract(sin(dot(q, vec2(127.1,311.7)))
            * 43758.5); }
          float n(vec2 q){ vec2 i = floor(q), f = fract(q);
            f = f*f*(3.-2.*f);
            return mix(mix(h(i), h(i+vec2(1,0)), f.x),
              mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
          float fbm(vec2 q){ float v = 0., m = .5;
            for (int i = 0; i < 5; i++){ v += m*n(q); q = q*2.03+7.; m *= .5; }
            return v; }
          void main(){ vec3 d = normalize(p); float y = max(0., d.y);
            vec3 k = mix(a, b, smoothstep(0., .16, y));
            k = mix(k, c, smoothstep(.12, .6, y));
            vec2 q = d.xz / (y + .13);
            float m = fbm(q*.85 + 3.);
            float cl = smoothstep(.46, .72, m) * smoothstep(.0, .07, y);
            float sh = fbm(q*.85 + 3.25);
            vec3 cc = mix(a*1.12+.05, mix(b, a, .45)*.80,
              smoothstep(.40, .75, sh));
            k = mix(k, cc, cl*.85);
            gl_FragColor = vec4(k, 1.);
            #include <colorspace_fragment>
          }` }));
    sky.name = 'skyDome'; sky.renderOrder = -10;
    sky.frustumCulled = false; // centred on the camera, always in frame
    skyDome = sky;
    group.add(sky);
  } else if (!night) {
    const cloudParts: Parameters<typeof mergeParts>[0] = [];
    for (let i = 0; i < 16; i++) {
      const cx = (hr()-.5)*1100, cy = 285+hr()*70, cz = (hr()-.5)*950; // above max camera height: never occludes ground
      for (let j = 0; j < 4; j++) {
        const rad = 16+hr()*22;
        cloudParts.push({
          geo: new THREE.SphereGeometry(rad, 7, 6),
          matrix: new THREE.Matrix4().compose(
            new THREE.Vector3(cx + j*24-36+hr()*10, cy + hr()*6, cz + hr()*16-8),
            new THREE.Quaternion(),
            new THREE.Vector3(1, .38, 1)),
        });
      }
    }
    const clouds = new THREE.Mesh(mergeParts(cloudParts),
      new THREE.MeshStandardMaterial({
        color: 0xffffff, roughness: 1, transparent: true, opacity: .82,
        flatShading: true,
      }));
    clouds.name = 'clouds';
    group.add(clouds);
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


// Earthwork art context: ground sampler (rotation-aware), artillery
// spawns behind/inside the work (embrasure/platform alignment), unit
// spawns (stakes outward audit), scenario features (covered approach).
function ewCtx(f: Feature) {
  const cy = groundH(f.x, f.z);
  const rot = f.rot || 0, cos = Math.cos(rot), sin = Math.sin(rot);
  const featureIdx = G.scenario.features.indexOf(f);
  const guns = G.scenario.units
    .filter(u => UNITS[u.def]?.artillery)
    .map(u => worldToLocal(f, u.x, u.z))
    .filter(p => Math.abs(p.lx) < f.w / 2 + 6 && Math.abs(p.lz) < f.d / 2 + 16)
    .map(p => ({ lx: p.lx, lz: p.lz }));
  return {
    groundAtLocal: (lx: number, lz: number) =>
      groundH(f.x + lx * cos + lz * sin, f.z - lx * sin + lz * cos) - cy,
    rng: mulberry32(Math.floor(f.x * 13 + f.z * 7 + 999)),
    wire: wireEntanglement(G.scenario.year, G.scenario.era), guns,
    features: G.scenario.features, featureIdx,
    spawns: G.scenario.units.map(u => ({ x: u.x, z: u.z, side: u.side })),
    objective: G.scenario.objective, roads: G.scenario.road,
    mats: { earth: MAT.earth, wood: MAT.wood, woodDark: MAT.woodDark, rock: MAT.rock },
  };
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
      // (see foundation()). Plinth top is a .25m step above the floor line.
      // QA-B defect 4: the old house was a 5.5m wall under a shallow
      // 3.6m prism spanning the LONG axis - roof-dominated, walls a
      // quarter of the visual height once sunk on a slope. Now the
      // ridge runs along the long axis, walls are two storeys scaled
      // to the footprint, roof pitch/height and materials follow the
      // era, and door/windows/eaves are sized against the ~2.6m
      // soldier (door 3.9m, eaves beam + overhang, gable infill).
      const fd = foundation(f);
      const skirtH = fd.floor + .25 - fd.skirtBottom;
      g.add(box(f.w+.9, skirtH, f.d+.9, MAT.stone, 0, fd.skirtBottom + skirtH/2, 0));
      const base = fd.floor + .25;
      const era = G.scenario.era;
      const style = era === 'Ancient'
        ? { wall: MAT.stone, roof: 0x8a4a34, pitch: .40, wallH: 6.6, timber: false, chimney: false }
        : era === 'Medieval' || era === 'Late Medieval'
        ? { wall: MAT.plaster, roof: 0x6e5a38, pitch: .72, wallH: 7.4, timber: true, chimney: true } // thatch
        : era === 'Renaissance'
        ? { wall: MAT.plaster, roof: 0x7a4030, pitch: .55, wallH: 8.0, timber: true, chimney: true }
        : era === 'Industrial'
        ? { wall: MAT.plaster, roof: 0x74504a, pitch: .50, wallH: 7.8, timber: false, chimney: true }
        : { wall: MAT.plaster, roof: 0x5d5a63, pitch: .58, wallH: 8.2, timber: false, chimney: true }; // 1700s/Siege slate
      const roofMat = new THREE.MeshStandardMaterial({ color: style.roof, roughness: .95 });
      if ((f.label || '').includes('Windmill')) {
        const towerH = style.wallH * 1.55;
        const tower = new THREE.Mesh(
          new THREE.CylinderGeometry(f.d * .30, f.d * .40, towerH, 10), style.wall);
        tower.position.y = base + towerH/2; tower.castShadow = true; tower.receiveShadow = true; g.add(tower);
        const cap = new THREE.Mesh(new THREE.ConeGeometry(f.d * .38, 3.6, 10), roofMat);
        cap.position.y = base + towerH + 1.8; cap.castShadow = true; g.add(cap);
        g.add(box(2.4, 3.9, .3, MAT.woodDark, 0, base + 1.95, f.d * .40));
        for (let i = 0; i < 4; i++) {
          const sail = box(.28, towerH * .92, 1.7, MAT.tent, 0, towerH * .46, 0);
          const pivot = new THREE.Group();
          pivot.position.set(0, base + towerH + .6, f.d * .34);
          pivot.rotation.z = i * Math.PI/2 + .4;
          sail.position.x = .95; pivot.add(sail); g.add(pivot);
        }
        break;
      }
      const longX = f.w >= f.d;
      const span = longX ? f.d : f.w;          // roof cross-section span
      const len = longX ? f.w : f.d;           // ridge length
      const wallH = style.wallH * clamp(span / 14, .85, 1.12);
      const roofH = Math.min(span/2 * style.pitch, wallH * .74);
      const eaves = 1.15;
      g.add(box(f.w, wallH, f.d, style.wall, 0, base + wallH/2, 0));
      // Roof prism: shape across the span, extruded along the ridge.
      const roof = prismRoof(span + eaves*2, roofH, len + eaves*1.4, roofMat);
      roof.position.y = base + wallH - .12;
      if (longX) roof.rotation.y = Math.PI/2;
      g.add(roof);
      // Gable infill triangles in wall material at both ridge ends,
      // set just inside the roof overhang.
      for (const sgn of [-1, 1]) {
        const gable = prismRoof(span - .1, roofH * .94, .45, style.wall);
        gable.position.y = base + wallH - .12;
        if (longX) { gable.rotation.y = Math.PI/2; gable.position.x = sgn * (len/2 - .25); }
        else gable.position.z = sgn * (len/2 - .25);
        g.add(gable);
      }
      // Eaves beams along both long sides + corner posts: the wall
      // top reads as a storey line, not where the roof ate the house.
      for (const sgn of [-1, 1]) {
        g.add(longX
          ? box(len + .5, .42, .5, MAT.woodDark, 0, base + wallH - .2, sgn * (span/2 + .18))
          : box(.5, .42, len + .5, MAT.woodDark, sgn * (span/2 + .18), base + wallH - .2, 0));
        if (style.timber) g.add(longX
          ? box(len + .3, .36, .34, MAT.woodDark, 0, base + wallH * .52, sgn * (span/2 + .1))
          : box(.34, .36, len + .3, MAT.woodDark, sgn * (span/2 + .1), base + wallH * .52, 0));
      }
      for (const sx of [-1, 1]) for (const sz of [-1, 1])
        g.add(box(.55, wallH, .55, MAT.woodDark, sx * (f.w/2 - .1), base + wallH/2, sz * (f.d/2 - .1)));
      if (style.chimney) {
        const chX = longX ? len * .28 : 0, chZ = longX ? 0 : len * .28;
        g.add(box(1.7, roofH + 2.6, 1.7, MAT.stone, chX, base + wallH + roofH/2 + .4, chZ));
      }
      // Doors on both long faces (front + back, whichever side the
      // camera/army approaches from) with lintel and step; two
      // window rows, count follows the ridge length.
      for (const sgn of [-1, 1]) {
        const fz = sgn * (longX ? f.d/2 : f.w/2);
        if (longX) {
          g.add(box(2.7, 4.0, .3, MAT.woodDark, 0, base + 2.0, fz + sgn * .08));
          g.add(box(3.5, .5, .55, MAT.woodDark, 0, base + 4.2, fz + sgn * .14));
          g.add(box(3.6, .35, 1.3, MAT.stone, 0, base + .05, fz + sgn * .6));
        } else {
          g.add(box(.3, 4.0, 2.7, MAT.woodDark, fz + sgn * .08, base + 2.0, 0));
          g.add(box(.55, .5, 3.5, MAT.woodDark, fz + sgn * .14, base + 4.2, 0));
          g.add(box(1.3, .35, 3.6, MAT.stone, fz + sgn * .6, base + .05, 0));
        }
      }
      const winMat = new THREE.MeshStandardMaterial({ color: 0x2c3138, roughness: .4 });
      const nWin = Math.max(2, Math.floor(len / 6));
      for (const sgn of [-1, 1]) for (let i = 0; i < nWin; i++) {
        const t = -len/2 + (i + .5) * (len / nWin);
        if (Math.abs(t) < 2.6) continue; // door bay, both faces
        for (const wy of [base + wallH * .30, base + wallH * .76]) {
          if (longX) {
            g.add(box(1.7, 2.3, .22, MAT.woodDark, t, wy, sgn * (span/2 + .06)));
            g.add(box(1.35, 1.95, .26, winMat, t, wy, sgn * (span/2 + .08)));
          } else {
            g.add(box(.22, 2.3, 1.7, MAT.woodDark, sgn * (span/2 + .06), wy, t));
            g.add(box(.26, 1.95, 1.35, winMat, sgn * (span/2 + .08), wy, t));
          }
        }
      }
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
      // the flames are drawn by art/powder-fx.ts (see drawPowder, render.ts)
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
    case 'hedge': {
      // Hedgerow bank (spec s3.4): chunky instanced blobs along the
      // long axis, each seated on its own ground so the row follows
      // the slope, top ~1.8m = the bake coverHeight the sim charges
      // for. Distinct from low parcel scrub: this one is cover.
      const horiz = f.w >= f.d;
      const len = horiz ? f.w : f.d;
      const thick = horiz ? f.d : f.w;
      const n = Math.max(2, Math.round(len / 2.1));
      const blobGeo = new THREE.IcosahedronGeometry(1, 1);
      const blobMat = new THREE.MeshStandardMaterial({
        color: 0xffffff, roughness: 1, flatShading: true,
      });
      const blobs = new THREE.InstancedMesh(blobGeo, blobMat, n * 2);
      blobs.name = 'hedgeRow';
      blobs.castShadow = true; blobs.receiveShadow = true;
      const bankGeo = new THREE.BoxGeometry(1, 1, 1);
      const banks = new THREE.InstancedMesh(bankGeo, MAT.earth, n);
      banks.name = 'hedgeBank';
      banks.receiveShadow = true;
      const dummy = new THREE.Object3D();
      const col = new THREE.Color();
      const rot = f.rot || 0, cos = Math.cos(rot), sin = Math.sin(rot);
      const cy = groundH(f.x, f.z);
      let bi = 0;
      for (let i = 0; i < n; i++) {
        const t = -len/2 + (i + .5) * (len / n);
        const lx = horiz ? t : 0, lz = horiz ? 0 : t;
        const gy = groundH(f.x + lx*cos + lz*sin,
                           f.z - lx*sin + lz*cos) - cy;
        // Earth bank segment under the row.
        dummy.position.set(lx, gy + .18, lz);
        dummy.rotation.set(0, horiz ? 0 : Math.PI/2, 0);
        dummy.scale.set(len/n + .3, .55, Math.min(thick, 3.4));
        dummy.updateMatrix();
        banks.setMatrixAt(i, dummy.matrix);
        // Two overlapping blobs per segment: main crown + offset
        // shoulder, jittered so the row reads grown, not machined.
        for (let k = 0; k < 2; k++) {
          const off = (k ? .55 : -.35) + (r()-.5)*.5;
          const side = (r()-.5) * 1.1;
          const px = horiz ? lx + off : lx + side;
          const pz = horiz ? lz + side : lz + off;
          const high = k ? .55 + r()*.18 : .78 + r()*.18;
          dummy.position.set(px, gy + .35 + high*.72, pz);
          dummy.rotation.set(0, r()*Math.PI, 0);
          dummy.scale.set(1.35 + r()*.55, high, 1.05 + r()*.4);
          dummy.updateMatrix();
          blobs.setMatrixAt(bi, dummy.matrix);
          col.setHSL(.26 + r()*.06, .42, .15 + r()*.09,
            THREE.SRGBColorSpace);
          blobs.setColorAt(bi, col);
          bi++;
        }
      }
      g.add(banks, blobs);
      break;
    }
    case 'stakes': {
      g.add(buildStakes(f, ewCtx(f)));
      break;
    }
    case 'trench': case 'redoubt': {
      // Engineered works (earthworks.ts model): gabion/timber
      // revetment, sandbag crest, ditch/glacis, banquette firing
      // step, traverses, embrasure gun platforms, rifle pits, wire
      // (post-1898 only, never Plevna 1877),
      // covered approach - visuals = bake cover/pathing bands.
      g.add(buildEarthwork(f, ewCtx(f)));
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
    case 'earthwork': case 'gabion': case 'cheval': {
      // Deployable field works (deployment phase; contract in
      // data/types.ts): rot = -facing, local -z is the FRONT toward
      // the enemy, w stretches across the owning regiment. Visual
      // placeholder pending the earthworks visual lane: segmented
      // earth bank hugging ground. NOT buildEarthwork (art/
      // earthworks-art.ts) - that model assumes authored trench/
      // redoubt runs facing map centre with an ~18m profile, while
      // placed works face any compass point in a 4-7m rect; reusing
      // it would draw ditch/step well outside the cover rect.
      const s = f.facing !== undefined ? -1 : (f.z > 0 ? -1 : 1);
      const cy = groundH(f.x, f.z);
      const rot = f.rot || 0, cos = Math.cos(rot), sin = Math.sin(rot);
      const groundAt = (lx: number, lz: number) =>
        groundH(f.x + lx*cos + lz*sin, f.z - lx*sin + lz*cos) - cy;
      if (f.kind === 'earthwork') {
        // Crest 2.0m: chest-high parapet bank in ground-hugging
        // segments, low firing step behind it.
        const nSeg = Math.max(2, Math.ceil(f.w / 4));
        for (let i = 0; i < nSeg; i++) {
          const lx = -f.w/2 + (i + .5) * f.w / nSeg;
          const segW = f.w / nSeg + .35;
          g.add(box(segW, 2.0, 3.4, MAT.earth, lx,
            groundAt(lx, s * .8) + .82, s * .8));
          g.add(box(segW, .72, 1.9, MAT.earth, lx,
            groundAt(lx, -s * 1.9) + .3, -s * 1.9));
        }
        // Fascine bundles along the crest.
        const nF = Math.max(2, Math.floor(f.w / 7));
        for (let i = 0; i < nF; i++) {
          const lx = -f.w/2 + (i + .5) * f.w / nF;
          const lz = s * 0.6;
          const fas = new THREE.Mesh(
            new THREE.CylinderGeometry(.32, .32, 3.4, 7), MAT.woodDark);
          fas.rotation.z = Math.PI/2;
          fas.position.set(lx, groundAt(lx, lz) + 1.95, lz);
          fas.castShadow = true; fas.receiveShadow = true; g.add(fas);
        }
      } else if (f.kind === 'gabion') {
        // Row of earth-filled wicker baskets on a low bank, gaps at
        // the gun positions so barrels poke through.
        const nSeg = Math.max(2, Math.ceil(f.w / 4));
        for (let i = 0; i < nSeg; i++) {
          const lx = -f.w/2 + (i + .5) * f.w / nSeg;
          g.add(box(f.w / nSeg + .35, .85, 2.8, MAT.earth, lx,
            groundAt(lx, s * .4) + .3, s * .4));
        }
        const nG = Math.max(3, Math.round(f.w / 2.35));
        for (let i = 0; i < nG; i++) {
          const lx = -f.w/2 + (i + .5) * f.w / nG;
          // Embrasure gaps every ~9m (gun spacing).
          const rel = ((lx + 4.5) % 9 + 9) % 9;
          if (rel < 1.5) continue;
          const lz = s * 0.4;
          const gab = new THREE.Mesh(
            new THREE.CylinderGeometry(1.02, 1.14, 2.15, 9), MAT.wood);
          gab.position.set(lx, groundAt(lx, lz) + 1.02, lz);
          gab.castShadow = true; gab.receiveShadow = true; g.add(gab);
          const cap = new THREE.Mesh(
            new THREE.CylinderGeometry(.92, .92, .22, 9), MAT.earth);
          cap.position.set(lx, groundAt(lx, lz) + 2.12, lz);
          cap.receiveShadow = true; g.add(cap);
        }
      } else {
        // Cheval de frise: horizontal beam on trestles, crossed
        // spikes angled toward the enemy front (local s z).
        const beamY = 1.05;
        const beam = box(f.w, .34, .34, MAT.woodDark, 0, beamY, 0);
        g.add(beam);
        const nS = Math.max(4, Math.floor(f.w / 1.55));
        for (let i = 0; i < nS; i++) {
          const lx = -f.w/2 + (i + .5) * f.w / nS;
          for (const dir of [1, -1]) {
            const spike = new THREE.Mesh(
              new THREE.ConeGeometry(.13, 3.1, 6), MAT.woodDark);
            // Tip toward front-up for dir=1, rear-up for the cross.
            spike.rotation.x = dir * s * 1.08;
            spike.position.set(lx, groundAt(lx, 0) + beamY,
              dir * s * 0.55);
            spike.castShadow = true; g.add(spike);
          }
          if (i % 4 === 0) {
            for (const dir of [1, -1]) {
              const leg = box(.22, 1.5, .22, MAT.wood, lx, .62, dir * .55);
              leg.rotation.x = dir * .62;
              g.add(leg);
            }
          }
        }
      }
      break;
    }
    case 'woods': break; // trees instanced separately
  }
  // Battering is local (#114 review): hp is breach resistance at the
  // impact point - thickness and material - not the feature's whole
  // length. A 5m-thick masonry curtain (siege/arena, one feature for
  // 100m+ of wall) at the old flat 900 fell to two ballista batteries
  // in 60s, the 520hp gatehouse in 45s; plan #25 asks 2-4 min for two
  // batteries on one section. 2800/2400 puts both near 3 min at bolt
  // damage rates. Thin field walls (3m stone wall) keep 900; the
  // fort's timber-and-earth sections carry explicit hp (1400) tuned
  // against cannon and are untouched.
  const hp = f.hp ?? EW.maxHp[f.kind] ?? (f.kind==='gate' ? 2400
    : f.kind==='wall' ? (Math.min(f.w, f.d) >= 5 ? 2800 : 900)
    : f.kind==='building' ? 500 : f.kind==='tent' ? 60
    : f.kind==='earthwork' ? 1400 : f.kind==='gabion' ? 520
    : f.kind==='cheval' ? 260 : 140);
  return { def: f, group: g, hp, maxHp: hp, destroyed: false, burned: false };
}

/** Species/shape per G.trees index (Lane C): render.ts falling-tree
 *  update and combat.ts trunk colliders read this instead of the old
 *  i%3 pine/leaf guess. Parallel to G.trees, rebuilt in buildTrees. */
export let treePlan: PlannedTree[] = [];

/** Canopy materials of the live battle (pine + leaf), for the
 *  deployment fade: while deploying, canopies go translucent so a
 *  unit at a wood edge is never hidden under a solid crown - the
 *  player is arranging those men, concealment is a battle rule, not
 *  a deployment one. Battle restores full opacity. */
let canopyMats: THREE.MeshStandardMaterial[] = [];
export function setCanopyDeploymentFade(on: boolean) {
  for (const m of canopyMats) {
    m.opacity = on ? .45 : 1;
    m.depthWrite = !on;
    m.needsUpdate = true;
  }
}

/** Agincourt: crowns over men the player can already see dissolve in a
 *  screen-door pattern, everything else is opaque. Depth-writing, so it
 *  sorts correctly and costs no blending on phones. Hidden enemies get
 *  no gap: a hole in the canopy would give them away. */
function dissolveCanopy(m: THREE.MeshStandardMaterial) {
  m.transparent = false;
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aReveal; varying float vReveal;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vReveal = aReveal;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying float vReveal;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        if (vReveal > 0.01 && vReveal > fract(52.9829189
          * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))))) discard;`);
  };
  m.customProgramCacheKey = () => 'canopy-dissolve';
}

/** Close the Agincourt canopy with two instanced draws (field-facing
 *  rows with trunks, crown mass behind). Not in G.trees: no collider,
 *  no cover, no effect on movement or shot. */
function addFunnelFill(group: THREE.Group, leafIM: THREE.InstancedMesh,
    leafMat: THREE.MeshStandardMaterial, planned: PlannedTree[]) {
  const fill = planFunnelFill(G.quality, G.scenario.features
    .filter(f => f.kind === 'building' || f.kind === 'tent' || f.kind === 'supply'));
  // Lumpy crown: vertices pushed by a position hash, undersides dark.
  const blob = (r: number, detail: number, x: number, y: number, z: number, flat: number) => {
    const g = new THREE.IcosahedronGeometry(r, detail);
    const p = g.attributes.position as THREE.BufferAttribute;
    const c = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const k = .90 + .2 * fbm(p.getX(i) * 1.7 + 40, p.getY(i) * 1.7 + p.getZ(i) * 2.3 + 40, 7, 1);
      const top = clamp(p.getY(i) / r * .5 + .5, 0, 1);
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * flat, p.getZ(i) * k);
      c.fill(.42 + .72 * top, i * 3, i * 3 + 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    g.computeVertexNormals(); g.translate(x, y, z);
    return g;
  };
  const merge = (parts: THREE.BufferGeometry[]) => {
    const out = new THREE.BufferGeometry();
    for (const n of ['position', 'normal', 'color'] as const) {
      const arrs = parts.map(p => p.attributes[n].array as Float32Array);
      const all = new Float32Array(arrs.reduce((s, a) => s + a.length, 0));
      let o = 0; for (const a of arrs) { all.set(a, o); o += a.length; }
      out.setAttribute(n, new THREE.BufferAttribute(all, 3));
    }
    return out;
  };
  const trunk = new THREE.CylinderGeometry(.2, .36, 4.6, 5, 1, true).toNonIndexed();
  trunk.translate(0, 2.3, 0);
  const tc = new Float32Array(trunk.attributes.position.count * 3).fill(.55);
  trunk.setAttribute('color', new THREE.BufferAttribute(tc, 3));
  const edgeGeo = merge([trunk, blob(2.7, 1, 0, 6.0, 0, .95), blob(1.9, 0, 1.5, 4.7, .7, .9), blob(1.8, 0, -1.3, 4.9, -.9, .9)]);
  // Phones get one round blob plus a coarse one; desktop three round.
  const lod = G.quality === 'high' ? 1 : 0;
  const massGeo = merge([blob(3.5, 1, 0, 5.9, 0, .82),
    blob(2.7, lod, 2.3, 5.3, 1.1, .85), ...(lod ? [blob(2.5, 1, -1.7, 5.2, -2.0, .85)] : [])]);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 1, flatShading: true });
  dissolveCanopy(mat); dissolveCanopy(leafMat);
  const dummy = new THREE.Object3D(), col = new THREE.Color();
  const make = (name: string, geo: THREE.BufferGeometry, trees: FillTree[], shadow: boolean) => {
    const m = new THREE.InstancedMesh(geo, mat, Math.max(1, trees.length));
    m.name = name; m.castShadow = shadow; m.receiveShadow = true;
    trees.forEach((t, i) => {
      dummy.position.set(t.x, groundH(t.x, t.z), t.z);
      dummy.rotation.set(0, t.rot, 0);
      dummy.scale.set(t.s, t.s * (.9 + (i * 7 % 10) * .03), t.s);
      dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix);
      m.setColorAt(i, col.setHSL(t.hue, t.sat, t.light));
    });
    // Same D14 placeholder guard as buildTrees: no fill trees, no
    // identity-matrix white canopy at the origin.
    if (!trees.length) m.setMatrixAt(0, new THREE.Matrix4().makeScale(0, 0, 0));
    group.add(m);
    return m;
  };
  const edgeIM = make('funnelEdge', edgeGeo, fill.edge, true);
  const massIM = make('funnelMass', massGeo, fill.mass, false);
  const sets = [
    { mesh: leafIM, trees: planned as { x: number; z: number }[] },
    { mesh: edgeIM, trees: fill.edge }, { mesh: massIM, trees: fill.mass },
  ].map(s => {
    const reveal = new THREE.InstancedBufferAttribute(new Float32Array(s.mesh.count), 1);
    reveal.setUsage(THREE.DynamicDrawUsage);
    s.mesh.geometry.setAttribute('aReveal', reveal);
    return { trees: s.trees, reveal };
  });
  let next = 0;
  leafIM.onBeforeRender = () => {
    const now = performance.now();
    if (now < next) return;
    next = now + 250;
    // Sample men near the woods, shifted toward the camera: the crown
    // that hides a man stands between him and the lens.
    const sx = -Math.sin(G.cam.yaw) * 4.5, sz = Math.cos(G.cam.yaw) * 4.5;
    const men: number[] = [];
    for (const u of G.units) {
      if (Math.abs(u.x) < 45) continue;
      if (u.side !== G.playerSide && !G.aiVsAi && !u.banner?.visible) continue;
      for (let i = 0; i < u.men.length; i += 8) {
        const m = u.men[i];
        if (m.alive && woodDepth(m.x, m.z) > -12) men.push(m.x + sx, m.z + sz);
      }
    }
    for (const s of sets) {
      const a = s.reveal.array as Float32Array;
      let dirty = false;
      s.trees.forEach((t, i) => {
        let near = Infinity;
        for (let k = 0; k < men.length; k += 2)
          near = Math.min(near, (men[k] - t.x) ** 2 + (men[k + 1] - t.z) ** 2);
        const v = near < 50 ? .84 : near < 85 ? .5 : 0;
        if (a[i] !== v) { a[i] = v; dirty = true; }
      });
      if (dirty) s.reveal.needsUpdate = true;
    }
  };
}

// Painted foliage (#28): an icosphere pushed uneven by a position
// sine hash, with vertex colours darkening toward the underside so
// crowns/hedges have a lit top and a shaded belly instead of one
// flat mint ball. Normals stay radial (smooth), not flat-shaded.
function leafBlob(r: number, detail: number, x: number, y: number,
    z: number, flat: number, sd = 0) {
  const g = new THREE.IcosahedronGeometry(r, detail);
  const p = g.attributes.position as THREE.BufferAttribute;
  const nn = new Float32Array(p.count * 3), c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const a = p.getX(i) / r, b = p.getY(i) / r, d = p.getZ(i) / r;
    const k = 1 + .16 * Math.sin(a * 5.1 + sd) * Math.sin(b * 4.3 + 1 + sd)
      + .13 * Math.sin(d * 6.2 + a * 3 + sd * 2)
      + .06 * Math.sin(a * 13 + b * 11 + d * 9);
    p.setXYZ(i, a * r * k + x, b * r * k * flat + y, d * r * k + z);
    const l = Math.hypot(a, b, d) || 1;
    nn.set([a / l, b / l, d / l], i * 3);
    const t = .5 + .5 * b;
    const v = (.42 + .75 * t) * (1 + .5 * (k - 1));
    c.set([v * (1 + .1 * t), v, v * (1 - .12 * t)], i * 3);
  }
  g.setAttribute('normal', new THREE.BufferAttribute(nn, 3));
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}
function mergeLeaf(parts: THREE.BufferGeometry[]) {
  const out = new THREE.BufferGeometry();
  for (const n of ['position', 'normal', 'color'] as const) {
    const arrs = parts.map(q => q.attributes[n].array as Float32Array);
    const all = new Float32Array(arrs.reduce((sum, a) => sum + a.length, 0));
    let o = 0;
    for (const a of arrs) { all.set(a, o); o += a.length; }
    out.setAttribute(n, new THREE.BufferAttribute(all, 3));
  }
  return out;
}
// One field-hedge instance: three blobs along +x, top ~0.97m before
// instance scale (scaled to 0.9-1.1m at placement). Detail 0
// (20 tris/blob) is 60 tris per instance; the uneven push + vertex
// shading carries the look.
function hedgeGeo() {
  return mergeLeaf([leafBlob(.55, 0, -.5, .38, 0, .95, 1),
    leafBlob(.6, 0, .1, .45, .08, 1, 2.3),
    leafBlob(.5, 0, .62, .36, -.06, .95, 4)]);
}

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
  // Uneven leaf-blob crown (#28), same stacked-up footprint as the
  // old sphere blobs (wide crowns hide units from the deployment
  // camera) but lumpy, with darker undersides. One detail-1 blob +
  // detail-0 satellites: 180 tris/tree, less than the spheres' ~450.
  const blobGeo = mergeLeaf([leafBlob(2.0, 1, 0, 5.0, 0, .9, 0),
    leafBlob(1.5, 0, 1.25, 6.2, .5, .95, 1),
    leafBlob(1.45, 0, -1.25, 5.9, -.4, .95, 2),
    leafBlob(1.3, 0, .1, 7.3, -.4, 1, 3),
    leafBlob(1.15, 0, -.3, 4.7, 1.4, .9, 4),
    leafBlob(1.1, 0, .6, 4.8, -1.5, .9, 5)]);
  const trunkIM = new THREE.InstancedMesh(trunkGeo, MAT.trunk, count);
  // Material colour is WHITE: the per-instance HSL (species hue/light
  // in woods.ts) is the canopy colour. A green material colour here
  // multiplied that HSL a second time and crushed every canopy to
  // near-black. transparent so deployment can fade the canopy (below)
  // without a material rebuild.
  const pineMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true, transparent: true });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, vertexColors: true, transparent: true });
  const agincourt = G.scenario.id === FIELD_ID;
  // Agincourt fades only the crowns over men (canopyReveal), so the
  // rest of the wood stays solid while deploying.
  canopyMats = agincourt ? [] : [pineMat, leafMat];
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
    // coppice/orchard low and wide, poplar tall/thin. Leaf default
    // (oak/beech) widened 1.12 -> 1.38 Dec 24: at species density the
    // blob canopy covered only ~14% of the wood floor, so funnel
    // woods read as scattered park trees, not a wood wall. Mature
    // beech/oak crowns are 6m+ across; this is that, chunky-style.
    // Merge note: flag-trees wanted narrower crowns (0.98) to stop
    // discs hiding units; kept wide for wood-wall coverage and took
    // its taller/rounder profile + white canopy base + deploy fade.
    const wide = t.species === 'pine' ? 0.82 : t.species === 'poplar' ? 0.62
      : t.species === 'coppice' ? 1.55 : t.species === 'orchard' ? 1.3 : 1.38;
    const tall = t.species === 'pine' ? 1.18 : t.species === 'poplar' ? 1.3
      : t.species === 'coppice' ? 0.92 : t.species === 'orchard' ? 0.95 : 1.12;
    dummy.scale.set(t.s * wide, t.s * tall, t.s * wide);
    dummy.updateMatrix();
    trunkIM.setMatrixAt(i, dummy.matrix);
    pineIM.setMatrixAt(i, t.shape === 'pine' ? dummy.matrix : zero);
    leafIM.setMatrixAt(i, t.shape === 'pine' ? zero : dummy.matrix);
    // SRGBColorSpace (#28): without it the species HSL was treated
    // as linear and washed out to mint. Agincourt autumn values are
    // authored dark for the old path; leave that battle untouched.
    if (agincourt) col.setHSL(...autumnHsl(t.x, t.z));
    else col.setHSL(t.hue - .04, t.sat * .95, Math.min(.46, t.light * 1.1),
      THREE.SRGBColorSpace);
    pineIM.setColorAt(i, col); leafIM.setColorAt(i, col);
  });
  // D14: a battle with no authored woods (Plevna's bare downs) plans
  // zero trees, but count is max(1, ...) so the meshes exist for the
  // falling-tree/render probes. Park that placeholder instance at
  // zero scale like the undergrowth below - left at identity it drew
  // one bright white uncoloured canopy at the map origin.
  if (!plan.trees.length) {
    trunkIM.setMatrixAt(0, zero);
    pineIM.setMatrixAt(0, zero);
    leafIM.setMatrixAt(0, zero);
  }
  group.add(trunkIM, pineIM, leafIM);
  if (agincourt) {
    pineIM.visible = false; // no pines here: skip the empty draw
    addFunnelFill(group, leafIM, leafMat, plan.trees);
  }
  // Undergrowth: instanced scrub blobs, no shadow casting (perf),
  // count/habit from species (coppice thick, orchard bare).
  const scrubCount = Math.max(1, plan.scrub.length);
  const scrubGeo = new THREE.IcosahedronGeometry(0.85, 0);
  scrubGeo.scale(1, 0.55, 1); scrubGeo.translate(0, 0.42, 0);
  const scrubIM = new THREE.InstancedMesh(scrubGeo,
    // White base, same reason as canopy: instance HSL is the colour.
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true }),
    scrubCount);
  scrubIM.name = 'treeUndergrowth';
  scrubIM.receiveShadow = true;
  plan.scrub.forEach((b, i) => {
    dummy.position.set(b.x, groundH(b.x, b.z), b.z);
    dummy.rotation.set(0, b.rot, 0);
    dummy.scale.setScalar(b.s * 1.4); // undergrowth mass, see canopy note
    dummy.updateMatrix();
    scrubIM.setMatrixAt(i, dummy.matrix);
    if (agincourt) col.setHSL(.17 + (i % 5) * .012, .40, .045 + (i % 7) * .006);
    else col.setHSL(.2, .34, 0.24 + (i % 7) * 0.012, THREE.SRGBColorSpace);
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
  // objective marker. Raid objectives never ring: their x/z is the
  // sultan's tent, and the ring would reveal it among the decoys
  // (contract: objectives.ts objectiveMarkerVisible; inlined here to
  // avoid a scene->objectives import cycle).
  const o = G.scenario.objective;
  if (o.x !== undefined && o.z !== undefined && o.type !== 'raid') {
    // Segmented ring, clipped/faded where it crosses a fortification
    // (Ian: giant ring drawn through the fort). Points inside a work
    // sink below the parapet and darken, same rule as range rings.
    const seg = 128, rOut = o.r || 24, rIn = rOut - 1.6;
    const pos: number[] = [], col: number[] = [], idx: number[] = [];
    for (let i = 0; i <= seg; i++) {
      const a = i / seg * Math.PI * 2;
      for (const r of [rIn, rOut]) {
        const x = o.x + Math.cos(a) * r, z = o.z + Math.sin(a) * r;
        const fade = ringFadeAt(G.scenario.features, x, z);
        pos.push(x, groundH(x, z) + (fade < 0.5 ? -1.4 : 0.4), z);
        col.push(fade, fade, fade);
      }
      if (i < seg) { const b = i * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
    }
    const og = new THREE.BufferGeometry();
    og.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    og.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    og.setIndex(idx);
    G.objectiveMarker = new THREE.Mesh(og,
      new THREE.MeshBasicMaterial({ color: 0xffd98a, transparent: true, opacity: .55,
        side: THREE.DoubleSide, depthWrite: false, vertexColors: true }));
    group.add(G.objectiveMarker);
  } else G.objectiveMarker = null;
}

export function buildGun(defKey: string): Gun {
  const art = ARTILLERY[defKey];
  const g = art.bolt ? buildBallista()
    : buildCannon(defKey === 'cannon1877' ? '1877' : defKey === 'bombard' ? 'bombard' : '1700');
  g.scale.setScalar(1.15);
  // A fresh gun group sits at the world origin until something dresses
  // it on its battery slot (deployment.placeUnit, battle start, the
  // renderMen non-battle safety net, or movement once the sim runs).
  // Keep it hidden until then: undressed guns used to pile up visible
  // at (0,0) while their crews stood gunless at spawn through the
  // whole deployment phase, because no sim tick runs there to move
  // them. The name/userData let QA count gun instances per type.
  g.name = `gun:${defKey}`;
  g.userData.artillery = defKey;
  g.children.forEach((c, i) => { c.name = i === 0 ? 'gun-vc' : 'gun-steel'; });
  g.visible = false;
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
    // D17: white-field flags (Hungary stripes, Teutonic) read as blank
    // white chips, indistinguishable from the routing flash. A dark
    // inner keyline keeps the flag field bounded, and the flash chip
    // gets a thick red border no steady icon carries.
    g.beginPath();
    g.roundRect(9, 9, 142, 94, r - 5);
    g.strokeStyle = flash ? '#c0271f' : 'rgba(12,10,8,.45)';
    g.lineWidth = flash ? 10 : 3;
    g.stroke();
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

// Own-flag outline frame: white RIM only, transparent centre. The old
// outline was a solid white plane offset behind the cloth (z -.03):
// correct from behind your own line, but from the FRONT (deployment,
// camera on the enemy side of the banner) that plane sat in front of
// the cloth and hid it completely - a blank white rectangle under a
// correct faction icon, for every own unit, steady or not (Ian, test
// deployment, British line). A frame texture + alphaTest keeps the rim
// on both faces and can never cover the cloth; blank white is then
// only ever the routing flash (movement.ts).
let flagOutlineTex: THREE.CanvasTexture | null = null;
function flagOutlineTexture(): THREE.CanvasTexture {
  if (flagOutlineTex) return flagOutlineTex;
  const c = document.createElement('canvas'); c.width = 256; c.height = 192;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 256, 192);
  g.fillStyle = '#ffffff';
  // Border ~ the .09/.08m the outline plane extends past the cloth on
  // each side, so the rim hugs the cloth edge from either face.
  g.fillRect(0, 0, 256, 17); g.fillRect(0, 192 - 17, 256, 17);
  g.fillRect(0, 0, 17, 192); g.fillRect(256 - 17, 0, 17, 192);
  flagOutlineTex = new THREE.CanvasTexture(c);
  flagOutlineTex.colorSpace = THREE.SRGBColorSpace;
  return flagOutlineTex;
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
    // Faction cloth reads from BOTH faces, every faction, deployment
    // and battle. D28: a plain DoubleSide plane mirrors the texture
    // on the reverse, so the Romanian tricolour showed red at the
    // hoist from behind, contradicting its icon. Flip U on back
    // faces in the shader (map + emissive map) so the design reads
    // the same from either side, like the icon.
    mat.side = THREE.DoubleSide;
    mat.color.set(0xffffff);
    mat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <map_fragment>', `
          #ifdef USE_MAP
            vec2 flagUv = gl_FrontFacing ? vMapUv
              : vec2(1.0 - vMapUv.x, vMapUv.y);
            diffuseColor *= texture2D(map, flagUv);
          #endif`)
        .replace('#include <emissivemap_fragment>', `
          #ifdef USE_EMISSIVEMAP
            vec2 flagEmUv = gl_FrontFacing ? vEmissiveMapUv
              : vec2(1.0 - vEmissiveMapUv.x, vEmissiveMapUv.y);
            totalEmissiveRadiance *= texture2D(emissiveMap, flagEmUv).rgb;
          #endif`);
    };
    mat.customProgramCacheKey = () => 'flag-cloth-unmirrored';
    mat.needsUpdate = true;
    if (own) {
      // white outline backing + slight emissive so own flags read at battle
      // zoom, in fog and at night; enemy cloth gets a smaller floor of
      // its own colours instead of a dim (D17, flags.ts).
      mat.emissive = new THREE.Color(0xffffff); mat.emissiveMap = mat.map; mat.emissiveIntensity = OWN_CLOTH_EMISSIVE;
      // Outline is a CHILD of the cloth (whose origin is the top edge on
      // the crossbar) with the same segmentation, so it shares the hang
      // angle, wavering scale and CPU wave and can never detach/skew
      // away from the cloth. Sized from the cloth so draco/tugh fit too;
      // geometry centred on the cloth body (y -clothH/2). The material
      // is the rim-only frame texture above (alphaTest discards the
      // transparent centre), so whichever face the camera is on, the
      // faction cloth shows through and only the rim reads white.
      const cw = cloth.userData.clothW as number, ch = cloth.userData.clothH as number;
      const oGeo = new THREE.PlaneGeometry(cw + .18, ch + .16, 18, 12);
      oGeo.translate(0, -ch / 2, -.03);
      const outline = new THREE.Mesh(oGeo,
        new THREE.MeshBasicMaterial({ map: flagOutlineTexture(),
          alphaTest: .5, side: THREE.DoubleSide }));
      outline.name = 'flagOutline';
      outline.userData.base = new Float32Array(oGeo.getAttribute('position').array);
      outline.userData.clothW = cw + .18;
      outline.userData.clothH = ch; // v measured against cloth height
      cloth.add(outline);
    } else {
      // D17: was colour x0.78 with no emissive - dark enemy flags
      // read near-black. Full colour + emissive floor, still no
      // outline and dimmer than own cloth.
      mat.emissive = new THREE.Color(0xffffff); mat.emissiveMap = mat.map;
      mat.emissiveIntensity = ENEMY_CLOTH_EMISSIVE;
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
