import * as THREE from 'three';
// Rapier (2.4MB WASM) loads as a separate chunk on first battle start,
// so the menu is interactive without it.
let RAPIER: any = null;
import { terrainHeight, resolveMusketShot, chargeImpact, moraleTarget, mulberry32, gaussian } from './ballistics';
import { UNITS, WEAPONS, ARTILLERY, type UnitDef } from './data';
import { SCENARIOS, SIEGE, customBattleScenario, type ScenarioDef, type Side, type Feature, type UnitSpawn } from './scenarios';
import { HISTORY } from './history';
import { MEDIEVAL_WEAPONS, MEDIEVAL_UNITS, MEDIEVAL_SCENARIOS, MEDIEVAL_HISTORY,
  FACTION_TRAITS, MEDIEVAL_FACTION_IDS, unitValue, POINTS } from './medieval';
import { soldierGeometry, flattenGroup, type Pose } from './art/art';
import { KIT_BY_ID, type Kit } from './art/kits';
import { MAT as ARTMAT } from './art/geo';
import { buildCannon, buildBallista, buildBanner as artBanner, buildTent } from './art/equipment';
import { SmokeBank } from './art/smoke';
Object.assign(WEAPONS, MEDIEVAL_WEAPONS);
Object.assign(UNITS, MEDIEVAL_UNITS);
Object.assign(HISTORY, MEDIEVAL_HISTORY);
// schiltron formation now exists in engine
if (UNITS.schiltronSpearman) UNITS.schiltronSpearman.formations = ['schiltron','line','column'];
for (const sc of MEDIEVAL_SCENARIOS) for (const u of sc.units)
  if (u.def === 'schiltronSpearman') u.formation = 'schiltron';
// Agincourt mud is mud, not marsh
for (const sc of MEDIEVAL_SCENARIOS) if (sc.id === 'agincourt')
  for (const z of sc.zones) if (z.kind === 'marsh') z.kind = 'mud';
const ALL_SCENARIOS: ScenarioDef[] = [...SCENARIOS, ...MEDIEVAL_SCENARIOS];
const ROMANIAN_IDS = SCENARIOS.map(s2 => s2.id);
const FACTION_IDS: Record<string, {a:string;b:string}> = {
  sarmizegetusa:{a:'rome',b:'dacia'}, posada:{a:'wallachia',b:'hungary'},
  rovine:{a:'wallachia',b:'ottoman'}, targoviste:{a:'wallachia',b:'ottoman'},
  vaslui:{a:'moldavia',b:'ottoman'}, calugareni:{a:'wallachia',b:'ottoman'},
  plevna:{a:'romania1877',b:'ottoman1877'}, custom:{a:'redcoats',b:'bluecoats'},
  siege:{a:'besieger',b:'garrison'}, ...MEDIEVAL_FACTION_IDS,
};
function traitMods(side: Side): Record<string, number> {
  const ids = FACTION_IDS[scenario.id];
  const fac = ids ? (FACTION_TRAITS as any)[side === 'a' ? ids.a : ids.b] : null;
  const out: Record<string, number> = {};
  if (fac) for (const t of fac.traits) for (const k in t.mods) out[k] = (out[k] ?? (k.endsWith('Mult') ? 1 : 0)) * (k.endsWith('Mult') ? t.mods[k] : 1) + (k.endsWith('Mult') ? 0 : t.mods[k]);
  return out;
}
function doctrineText(side: Side): string {
  const ids = FACTION_IDS[scenario.id];
  const fac = ids ? (FACTION_TRAITS as any)[side === 'a' ? ids.a : ids.b] : null;
  return fac ? fac.traits.map((t:any) => `${t.label}: ${t.detail}`).join(' ') : '';
}
import { BattleAudio } from './audio';
import { drawFlag, flagKeyFor, FLAG_INFO, type FlagKey } from './flags';
import { buildWallSegments, segmentAt, wallRoute, type WallSegment, type StairNode } from './walls';
import { classifyRelease, panDelta, worldPerPixel, twistDelta, pinchRatio, wheelZoomFactor, type PointerTrack } from './gestures';

// ============================================================ types / state
type Phase = 'menu' | 'briefing' | 'battle' | 'results';
type UnitState = 'steady' | 'wavering' | 'routing' | 'destroyed' | 'escaped';
interface Soldier {
  unit: Unit; x: number; y: number; z: number; alive: boolean; deadT: number;
  phase: number; slotX: number; slotZ: number; flingX: number; flingY: number; flingZ: number;
  renderIdx: number; slotIdx: number;
}
interface Gun { x: number; z: number; group: THREE.Group; recoil: number; barrel: THREE.Object3D | null }
interface Unit {
  id: number; defKey: string; def: UnitDef; side: Side; name: string;
  x: number; z: number; facing: number; destX: number; destZ: number; hasDest: boolean;
  destFacing: number | null; width: number; formation: string;
  men: Soldier[]; initial: number; morale: number; fatigue: number; state: UnitState;
  reload: number; ammo: number; fireAtWill: boolean; run: boolean; meleeMode: boolean;
  order: 'idle' | 'move' | 'attack' | 'melee'; target: Unit | null;
  plan: string; hidden: boolean; revealed: boolean; tag: string;
  recentCas: number; casAcc: number; aiTimer: number; chargeCd: number; lastFiredAt: number;
  speedNow: number; kills: number; casualties: number; artilleryMode: 'round' | 'canister';
  guns: Gun[]; banner: THREE.Group | null; ring: THREE.Mesh | null; baseRing: THREE.Mesh | null; moraleTimer: number;
  awake: boolean; waypoint: { x: number; z: number } | null; committed: boolean;
  slotsCache: {x:number;z:number}[] | null; slotsKey: string;
  formationReadyAt: number; shattered: boolean; stillSince: number; routSince: number;
  fireQueue: number; volleyAt: number; generalDead: boolean; engaged: boolean;
  onWall: boolean; ladderT: number; ladderX: number; ladderZ: number; climbed: number;
  wallSeg: string | null; wallPath: {x:number;z:number;onWall:boolean}[]; wallBlend: number;
  fireDrill: 'volley'|'platoon'; autoRetreat: boolean; feignUntil: number; feignFromX: number; feignFromZ: number;
  dismounted: boolean; bannerFallen: boolean; orderDelayUntil: number;
}
interface PhysBody {
  body: any; mesh: THREE.Object3D; kind: string; unit: Unit | null;
  life: number; radius: number; pierced: number; hitSet: Set<Soldier>;
}
interface FeatureRT { def: Feature; group: THREE.Group; hp: number; destroyed: boolean; burned: boolean }
interface Particle { x:number;y:number;z:number;vx:number;vy:number;vz:number;life:number;maxLife:number;size:number;kind:number }

const $ = (id: string) => document.getElementById(id)!;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const dist2 = (x1:number,z1:number,x2:number,z2:number) => (x1-x2)*(x1-x2)+(z1-z2)*(z1-z2);
function angDiff(a: number, b: number) { let d = a - b; while (d > Math.PI) d -= Math.PI*2; while (d < -Math.PI) d += Math.PI*2; return d; }
const isCoarse = () => window.matchMedia?.('(pointer:coarse)').matches || 'ontouchstart' in window;
function fmtTime(s: number) { const m = Math.floor(s/60), ss = Math.floor(s%60); return `${m}:${ss.toString().padStart(2,'0')}`; }

let rng = mulberry32(12345);
const audio = new BattleAudio();
let phase: Phase = 'menu';
let scenario: ScenarioDef = SCENARIOS[0];
let playerSide: Side = 'a';
let aiVsAi = false;
let difficulty: 'easy'|'normal'|'hard' = 'normal';
let showBoxes = false;
let boxGroup: THREE.Group | null = null;
let quality: 'high'|'low' = new URLSearchParams(location.search).get('quality')==='low' ||
  (window.matchMedia?.('(pointer:coarse)').matches && !new URLSearchParams(location.search).has('quality'))
  ? 'low' : 'high'; // phones default to smooth; High toggle still available
let units: Unit[] = [];
let features: FeatureRT[] = [];
let physBodies: PhysBody[] = [];
let particles: Particle[] = [];
let battleTime = 0, speedMul = 1, paused = false;
let winner: Side | null = null, winReason = '', routedEver = false;
let selected: Unit[] = [];
let groups: Record<string, Unit[]> = {};
let alarm = 0, objectivePhase = 0, captureTimer = 0, holdTimer = 0, raidScore = 0;
let suppliesBurned = 0, sultanTentStruck = false, decoyActiveUntil = 0, ambushSprung = false;
let gatehouseCaptured = false, gatehouseTimer = 0, oilCd = 0, oilWarned = false;
let wallSegments: WallSegment[] = []; let wallStairs: StairNode[] = [];
let initialMen: Record<Side, number> = { a: 0, b: 0 };
let stats = { shotsFired: 0, cannonFired: 0, charges: 0 };
let trees: { x:number; z:number; s:number; rot:number; fallT:number; fallDir:number }[] = [];
let treeGrid = new Map<string, typeof trees>();
let scheduledHits: { at:number; soldier:Soldier; shooter:Unit; killChance:number }[] = [];
let gunQueue: { at:number; unit:Unit; gun:Gun; target:Unit }[] = [];
let markers: { mesh: THREE.Mesh; life: number }[] = [];
let smokeBank: SmokeBank | null = null;
const pendingOrders: { at: number; run: () => void }[] = [];

// ============================================================ three setup
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
$('app').appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9db8c8);
const camera = new THREE.PerspectiveCamera(50, 1, 0.5, 1400);
const hemi = new THREE.HemisphereLight(0xcfe4f2, 0x5d6b46, 0.95); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff0d0, 2.4);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -190; sun.shadow.camera.right = 190;
sun.shadow.camera.top = 190; sun.shadow.camera.bottom = -190;
sun.shadow.camera.far = 700; sun.shadow.bias = -0.0006;
scene.add(sun); scene.add(sun.target);
let worldGroup: THREE.Group | null = null;
let rapierWorld: any = null;
let rapierReady = false;
let rapierPromise: Promise<void> | null = null;

const cam = { x: 0, z: 60, yaw: 0, dist: 190, pitch: 0.8 };
function applyCamera() {
  // bound the camera so the map-edge void is never in frame (Ian approved)
  cam.x = clamp(cam.x, -205, 205);
  cam.z = clamp(cam.z, -148, 148);
  cam.dist = clamp(cam.dist, 20, 300);
  cam.pitch = clamp(cam.pitch, 0.32, 1.25);
  const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
  const tx = cam.x, tz = cam.z, ty = groundH(cam.x, cam.z);
  camera.position.set(tx - Math.sin(cam.yaw) * cp * cam.dist, ty + sp * cam.dist, tz + Math.cos(cam.yaw) * cp * cam.dist);
  camera.lookAt(tx, ty + 2, tz);
  sun.position.set(tx + Math.sin(scenario.sunAngle) * 260, 300, tz + Math.cos(scenario.sunAngle) * 260);
  sun.target.position.set(tx, 0, tz);
}
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h);
  renderer.setPixelRatio(quality === 'high' ? Math.min(2, window.devicePixelRatio || 1) : 1);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
window.addEventListener('resize', () => { resize(); applyCamera(); updateRotateHint(); });
window.visualViewport?.addEventListener('resize', () => { resize(); applyCamera(); });
window.addEventListener('orientationchange', () => {
  // battle state and camera are untouched; just refit the canvas
  setTimeout(() => { resize(); applyCamera(); updateRotateHint(); }, 60);
});
let rotateDismissed = false;
function updateRotateHint() {
  const el = document.getElementById('rotateHint'); if (!el) return;
  const show = phase === 'battle' && !rotateDismissed && isCoarse() &&
    window.innerHeight > window.innerWidth;
  el.classList.toggle('hidden', !show);
  if (show) window.setTimeout(() => { rotateDismissed = true; el.classList.add('hidden'); }, 7000);
}
async function tryLandscapeLock() {
  // Android Chrome: fullscreen + orientation lock after a user tap.
  // iOS Safari does not allow web pages to lock orientation: graceful no-op.
  try {
    if (!isCoarse()) return;
    const el = document.documentElement as any;
    if (el.requestFullscreen && !document.fullscreenElement) await el.requestFullscreen();
    const so: any = (screen as any).orientation;
    if (so?.lock) await so.lock('landscape');
  } catch { /* unsupported: portrait layout still works */ }
}

// ============================================================ terrain
function smoothstep(a: number, b: number, x: number) { const t = clamp((x-a)/(b-a), 0, 1); return t*t*(3-2*t); }
// Per-battle height profiles (geography audit Dec 21 2026): generic
// procedural hills handed real slope advantages to whoever spawned under
// them and inverted Plevna/Agincourt/Hastings. Profile = gentle slope +
// named gaussians in final (post-flip) coordinates; micro-noise only.
const HEIGHT_PROFILES: Record<string, { slopeZ: number; hills: [number,number,number,number][] }> = {
  sarmizegetusa: { slopeZ: -0.01, hills: [[-140,-60,6,90],[140,-60,6,90]] },
  posada: { slopeZ: 0.01, hills: [] },
  rovine: { slopeZ: 0, hills: [[-150,0,2,80],[150,0,2,80]] },
  targoviste: { slopeZ: 0.004, hills: [[-160,-120,3,90]] },
  vaslui: { slopeZ: -0.028, hills: [[-120,-40,4,80],[120,-40,4,80]] },
  calugareni: { slopeZ: -0.014, hills: [[-140,-60,3,90],[140,-60,3,90]] },
  plevna: { slopeZ: 0.014, hills: [[0,86,5,58],[-90,70,2.5,60],[90,70,2.5,60]] },
  siege: { slopeZ: -0.008, hills: [[-160,40,3,90],[160,40,3,90]] },
  hastings: { slopeZ: -0.042, hills: [[40,-72,2.6,95],[-90,-72,0.8,80],[0,120,2,90]] },
  bannockburn: { slopeZ: -0.024, hills: [[-80,-80,2.5,90],[120,90,-1.5,90]] },
  crecy: { slopeZ: -0.03, hills: [[0,-58,2.4,95],[-150,60,2,80]] },
  grunwald: { slopeZ: 0.004, hills: [[-160,-40,1.2,90],[160,40,1.2,90]] },
  agincourt: { slopeZ: 0.018, hills: [[0,72,1.8,85],[0,-82,1.1,85],[0,0,-1.1,62]] },
  test: { slopeZ: 0.006, hills: [[-120,-40,2.5,90],[120,50,2,90]] },
  custom: { slopeZ: 0.006, hills: [[-120,-40,2.5,90],[120,50,2,90]] },
};
function groundH(x: number, z: number): number {
  const k = scenario.terrainKind;
  const prof = HEIGHT_PROFILES[scenario.id];
  let h: number;
  if (prof) {
    h = prof.slopeZ * z + 0.35 * Math.sin(x * 0.045 - z * 0.03);
    for (const [hx, hz, hh, hr] of prof.hills) {
      const dx = x - hx, dz = z - hz;
      h += hh * Math.exp(-(dx*dx + dz*dz) / (2 * hr * hr));
    }
  } else h = terrainHeight(x, z, scenario.terrain);
  if (k === 'pass') {
    const side = Math.max(0, Math.abs(x) - 38);
    h = h * 0.25 + Math.pow(side / 52, 2) * 42 + Math.sin(z * 0.05 + Math.abs(x) * 0.04) * Math.min(6, side * 0.08);
  } else if (k === 'fortress') {
    const t = smoothstep(-52, -96, z); // 0 south, 1 on citadel terrace (z decreasing)
    h = h * (1 - t * 0.55) + t * 13;
    h += smoothstep(120, 210, Math.abs(x)) * 9;
  } else if (k === 'marsh' || k === 'valley' || k === 'river') {
    h *= 0.62;
    for (const zn of scenario.zones) if (zn.kind === 'marsh') {
      const d = Math.hypot(x - zn.x, z - zn.z);
      if (d < zn.r) h = lerp(h, -0.7, (1 - d / zn.r) * 0.75);
    }
  } else if (k === 'redoubt' && !prof) {
    const d = Math.hypot(x - 0, z - 86);
    h += 4.2 * Math.exp(-(d*d) / (2 * 46 * 46));
  } else if (k === 'camp') {
    h *= 0.55;
  }
  if (scenario.river) for (const r of scenario.river) {
    const d = distToSegment(x, z, r.x1, r.z1, r.x2, r.z2);
    if (d < r.width) h = lerp(h, -1.5, (1 - d / r.width) * 0.85);
  }
  return h;
}
function distToSegment(px:number,pz:number,x1:number,z1:number,x2:number,z2:number): number {
  const dx = x2-x1, dz = z2-z1, L2 = dx*dx+dz*dz || 1;
  const t = clamp(((px-x1)*dx + (pz-z1)*dz) / L2, 0, 1);
  return Math.hypot(px - (x1+dx*t), pz - (z1+dz*t));
}
function zoneAt(x: number, z: number, kind: string): boolean {
  return scenario.zones.some(zn => zn.kind === kind && dist2(x, z, zn.x, zn.z) < zn.r * zn.r);
}
function inRiver(x: number, z: number): boolean {
  if (!scenario.river) return false;
  if (features.some(f => f.def.kind === 'bridge' && Math.abs(x-f.def.x) < f.def.w/2+2 && Math.abs(z-f.def.z) < f.def.d/2+2)) return false;
  return scenario.river.some(r => distToSegment(x, z, r.x1, r.z1, r.x2, r.z2) < r.width * 0.62);
}
function inWoods(x: number, z: number): boolean {
  return zoneAt(x, z, 'woods') || features.some(f => f.def.kind === 'woods' &&
    Math.abs(x-f.def.x) < f.def.w/2 && Math.abs(z-f.def.z) < f.def.d/2);
}

// procedural canvas textures
function canvasTexture(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const grassTex = canvasTexture(512, (g, s) => {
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
const stoneTex = canvasTexture(256, (g, s) => {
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
const woodTex = canvasTexture(256, (g, s) => {
  g.fillStyle = '#7a5c38'; g.fillRect(0,0,s,s);
  const r = mulberry32(9);
  for (let i = 0; i < 90; i++) {
    g.strokeStyle = `rgba(${70+r()*50},${48+r()*34},22,.55)`; g.lineWidth = 1+r()*3;
    const y = r()*s; g.beginPath(); g.moveTo(0,y); g.bezierCurveTo(s*.3,y+r()*8-4,s*.7,y+r()*8-4,s,y); g.stroke();
  }
});
const earthTex = canvasTexture(256, (g, s) => {
  g.fillStyle = '#6e5836'; g.fillRect(0,0,s,s);
  const r = mulberry32(55);
  for (let i = 0; i < 5200; i++) {
    const shades = ['#5d4a2c','#7d6740','#8a744a','#4f3f26'];
    g.fillStyle = shades[Math.floor(r()*shades.length)];
    g.fillRect(r()*s, r()*s, 2+r()*6, 2+r()*4);
  }
});
earthTex.repeat.set(4,2);
function bannerTexture(glyph: string, bg: number): THREE.CanvasTexture {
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
const MAT = {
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
function box(w:number,h:number,d:number,mat:THREE.Material,x=0,y=0,z=0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w,h,d), mat);
  m.position.set(x,y,z); m.castShadow = true; m.receiveShadow = true;
  return m;
}
function prismRoof(w:number,h:number,d:number,mat:THREE.Material): THREE.Mesh {
  const shape = new THREE.Shape();
  shape.moveTo(-w/2,0); shape.lineTo(w/2,0); shape.lineTo(0,h); shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false });
  geo.translate(0,0,-d/2);
  const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true;
  return m;
}

function buildTerrain(group: THREE.Group) {
  const W = 520, D = 400, SX = 150, SZ = 116;
  const geo = new THREE.PlaneGeometry(W, D, SX, SZ);
  geo.rotateX(-Math.PI/2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const cGrass = new THREE.Color(0xffffff), cMarsh = new THREE.Color(1.05,0.92,0.58),
        cRock = new THREE.Color(0x9a968e), cSnow = new THREE.Color(0xe8ecec),
        cRoad = new THREE.Color(1.75,1.45,0.95), cField = new THREE.Color(1.45,1.3,0.8),
        cMud = new THREE.Color(0.95,0.78,0.52), tmp = new THREE.Color();
  const winter = scenario.id === 'vaslui';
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
    if (scenario.road) for (const r of scenario.road) {
      const d = distToSegment(x,z,r.x1,r.z1,r.x2,r.z2);
      if (d < 4.4) tmp.lerp(cRoad, clamp(1-d/4.4,0,1)*.9);
    }
    if (scenario.river) for (const r of scenario.river) {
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
  if (scenario.river) for (const r of scenario.river) {
    const len = Math.hypot(r.x2-r.x1, r.z2-r.z1);
    const w = new THREE.Mesh(new THREE.PlaneGeometry(len, r.width*1.15, 40, 1), MAT.water);
    w.rotation.x = -Math.PI/2;
    w.rotation.z = -Math.atan2(r.z2-r.z1, r.x2-r.x1);
    w.position.set((r.x1+r.x2)/2, -0.55, (r.z1+r.z2)/2);
    group.add(w);
  }
  // terrain apron to the horizon: no sky void past the map edge
  const apron = new THREE.Mesh(new THREE.CircleGeometry(1500, 40),
    new THREE.MeshStandardMaterial({ color: scenario.weather==='night' ? 0x232d26 : 0x77875f, roughness: 1 }));
  apron.rotation.x = -Math.PI/2; apron.position.y = -0.55;
  group.add(apron);
  // backdrop per battle: mountains only where they belong
  const mountainous = ['posada','sarmizegetusa','vaslui'].includes(scenario.id);
  const hillMat = new THREE.MeshStandardMaterial({ color: scenario.weather==='night' ? 0x1c2632 : 0x6b7f5e, roughness: 1, flatShading: true });
  const hr = mulberry32(4242);
  for (let i = 0; i < 26; i++) {
    const a = (i/26) * Math.PI*2 + hr()*0.2;
    const d = 520 + hr()*220;
    const hgt = mountainous ? 60 + hr()*110 : 14 + hr()*22; // low treeline hills elsewhere
    const hill = new THREE.Mesh(new THREE.ConeGeometry(150+hr()*160, hgt, 7), hillMat);
    hill.position.set(Math.cos(a)*d, hgt/2 - 6, Math.sin(a)*d);
    group.add(hill);
  }
  if (scenario.weather !== 'night') {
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

function buildFeature(f: Feature): FeatureRT {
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
      const tent = buildTent(grand ? 'ottoman' : scenario.era === 'Ancient' ? 'roman' : 'campaign');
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

function buildTrees(group: THREE.Group) {
  trees = [];
  const r = mulberry32(2024);
  for (const f of scenario.features) if (f.kind === 'woods') {
    const n = Math.floor(f.w * f.d / 150);
    for (let i = 0; i < n; i++) {
      const x = f.x + (r()-.5) * f.w, z = f.z + (r()-.5) * f.d;
      trees.push({ x, z, s: .52 + r()*.5, rot: r()*Math.PI*2, fallT: 0, fallDir: 0 });
    }
  }
  for (const zn of scenario.zones) if (zn.kind === 'woods' && !scenario.features.some(f => f.kind==='woods' && Math.abs(f.x-zn.x)<8 && Math.abs(f.z-zn.z)<8)) {
    for (let i = 0; i < 26; i++) {
      const a = r()*Math.PI*2, d = Math.sqrt(r())*zn.r;
      trees.push({ x: zn.x+Math.cos(a)*d, z: zn.z+Math.sin(a)*d, s: .52+r()*.48, rot: r()*6, fallT: 0, fallDir: 0 });
    }
  }
  treeGrid = new Map();
  for (const t of trees) {
    const k = Math.floor(t.x/4) + ',' + Math.floor(t.z/4);
    const arr = treeGrid.get(k); if (arr) arr.push(t); else treeGrid.set(k, [t]);
  }
  const count = Math.max(1, trees.length);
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
  trees.forEach((t, i) => {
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
interface PartMeshes { [k: string]: THREE.InstancedMesh }
let parts: PartMeshes = {};
let particlePoints: THREE.Points | null = null;
let rangeRing: THREE.Line | null = null;
let rangeRingInner: THREE.Line | null = null;
let rangeLabel: THREE.Sprite | null = null;
let rangeLabelText = '';
let showRangeRings = true;
let advisorOn = true;
let flagMode: 'obvious'|'subtle'|'off' = 'obvious';
const orderLog: {kind:string; unit:string; t:number}[] = [];
const extraRings: THREE.Line[] = [];
let objectiveMarker: THREE.Mesh | null = null;

function im(geo: THREE.BufferGeometry, mat: THREE.Material, count: number, shadow = false): THREE.InstancedMesh {
  const m = new THREE.InstancedMesh(geo, mat, count);
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  m.castShadow = shadow; m.frustumCulled = false;
  return m;
}
function buildSoldierMeshes(group: THREE.Group, total: number) {
  parts = {};
  const cloth = new THREE.MeshStandardMaterial({ roughness: .92 });
  const skin = new THREE.MeshStandardMaterial({ roughness: .8 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x4a3a28, roughness: .9 });
  const steel = new THREE.MeshStandardMaterial({ roughness: .4, metalness: .65 });
  const torsoGeo = new THREE.BoxGeometry(.5,.66,.3); torsoGeo.translate(0,.34,0);
  parts.torso = im(torsoGeo, cloth, total, true);
  const headGeo = new THREE.SphereGeometry(.165, 9, 8); headGeo.translate(0,.14,0);
  parts.head = im(headGeo, skin, total);
  const legGeo = new THREE.BoxGeometry(.17,.74,.2); legGeo.translate(0,-.37,0);
  parts.legL = im(legGeo, cloth.clone(), total);
  parts.legR = im(legGeo.clone(), cloth.clone(), total);
  const armGeo = new THREE.BoxGeometry(.14,.58,.16); armGeo.translate(0,-.26,0);
  parts.armL = im(armGeo, cloth.clone(), total);
  parts.armR = im(armGeo.clone(), cloth.clone(), total);
  // hats by type
  const helmetGeo = new THREE.SphereGeometry(.21, 10, 7, 0, Math.PI*2, 0, Math.PI*.58); helmetGeo.translate(0,.1,0);
  parts.hat_helmet = im(helmetGeo, steel, total);
  const shakoGeo = new THREE.CylinderGeometry(.17,.19,.34,10); shakoGeo.translate(0,.24,0);
  parts.hat_shako = im(shakoGeo, cloth.clone(), total);
  const turbanGeo = new THREE.SphereGeometry(.23, 10, 8); turbanGeo.scale(1,.78,1); turbanGeo.translate(0,.2,0);
  parts.hat_turban = im(turbanGeo, cloth.clone(), total);
  const capGeo = new THREE.ConeGeometry(.2,.34,9); capGeo.translate(0,.22,0);
  parts.hat_cap = im(capGeo, cloth.clone(), total);
  const furGeo = new THREE.CylinderGeometry(.2,.22,.3,10); furGeo.translate(0,.22,0);
  parts.hat_furcap = im(furGeo, cloth.clone(), total);
  const triGeo = new THREE.CylinderGeometry(.3,.32,.09,12); triGeo.translate(0,.2,0);
  parts.hat_tricorn = im(triGeo, cloth.clone(), total);
  const janGeo = new THREE.CylinderGeometry(.15,.18,.52,9); janGeo.translate(0,.34,0);
  parts.hat_janissary = im(janGeo, cloth.clone(), total);
  parts.hat_hood = im(capGeo.clone(), cloth.clone(), total);
  parts.hat_none = im(new THREE.BoxGeometry(.01,.01,.01), dark, total);
  // shields
  const scutumGeo = new THREE.BoxGeometry(.62,1.18,.09); scutumGeo.translate(0,.62,0);
  parts.shield_scutum = im(scutumGeo, cloth.clone(), total, true);
  const roundGeo = new THREE.CylinderGeometry(.42,.42,.07,14); roundGeo.rotateX(Math.PI/2); roundGeo.translate(0,.85,0);
  parts.shield_round = im(roundGeo, cloth.clone(), total);
  const kiteGeo = new THREE.BoxGeometry(.55,1.05,.08); kiteGeo.translate(0,.6,0);
  parts.shield_kite = im(kiteGeo, cloth.clone(), total);
  const paviseGeo = new THREE.BoxGeometry(.7,1.3,.09); paviseGeo.translate(0,.68,0);
  parts.shield_pavise = im(paviseGeo, cloth.clone(), total);
  parts.shield_none = im(new THREE.BoxGeometry(.01,.01,.01), dark, total);
  // weapons (held in right hand, pointing forward/up in local space)
  const spearGeo = new THREE.CylinderGeometry(.025,.025,2.7,5); spearGeo.translate(0,1.0,0);
  parts.wep_spear = im(spearGeo, dark, total);
  parts.wep_lance = im(spearGeo.clone(), dark, total);
  const swordGeo = new THREE.BoxGeometry(.05,.95,.11); swordGeo.translate(0,.42,0);
  parts.wep_sword = im(swordGeo, steel, total);
  const falxGeo = new THREE.TorusGeometry(.62,.045,5,10,Math.PI*.85); falxGeo.translate(0,.55,0);
  parts.wep_falx = im(falxGeo, steel, total);
  const bowGeo = new THREE.TorusGeometry(.72,.035,5,12,Math.PI*1.05); bowGeo.translate(0,.75,0);
  parts.wep_bow = im(bowGeo, dark, total);
  const musketGeo = new THREE.CylinderGeometry(.035,.045,1.55,6); musketGeo.translate(0,.62,0);
  parts.wep_musket = im(musketGeo, dark, total);
  parts.wep_rifle = im(musketGeo.clone(), dark, total);
  parts.wep_handgun = im(musketGeo.clone(), dark, total);
  const xbowGeo = new THREE.BoxGeometry(.95,.09,.7); xbowGeo.translate(0,.4,0);
  parts.wep_crossbow = im(xbowGeo, dark, total);
  const axeGeo = new THREE.BoxGeometry(.08,.85,.3); axeGeo.translate(0,.4,0);
  parts.wep_axe = im(axeGeo, dark, total);
  parts.wep_club = im(axeGeo.clone(), dark, total);
  // horses
  const horseMat = new THREE.MeshStandardMaterial({ roughness: .85 });
  const hbodyGeo = new THREE.BoxGeometry(.56,.64,1.78); hbodyGeo.translate(0,1.28,0);
  parts.horseBody = im(hbodyGeo, horseMat, total, true);
  const hneckGeo = new THREE.BoxGeometry(.34,.85,.42); hneckGeo.translate(0,.4,0);
  parts.horseNeck = im(hneckGeo, horseMat.clone(), total);
  const hlegGeo = new THREE.BoxGeometry(.15,.95,.17); hlegGeo.translate(0,-.47,0);
  parts.horseLegF = im(hlegGeo, horseMat.clone(), total);
  parts.horseLegB = im(hlegGeo.clone(), horseMat.clone(), total);
  const saddleGeo = new THREE.BoxGeometry(.62,.16,.7); saddleGeo.translate(0,1.64,0);
  parts.saddle = im(saddleGeo, cloth.clone(), total);
  for (const k in parts) group.add(parts[k]);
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
  particlePoints = new THREE.Points(pgeo, pmat);
  particlePoints.frustumCulled = false;
  group.add(particlePoints);
  // range ring
  const rgeo = new THREE.BufferGeometry();
  rgeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(97*3), 3));
  rangeRing = new THREE.Line(rgeo, new THREE.LineBasicMaterial({ color: 0xffd98a, transparent: true, opacity: .85 }));
  rangeRing.frustumCulled = false; rangeRing.visible = false;
  group.add(rangeRing);
  const igeo = new THREE.BufferGeometry();
  igeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(97*3), 3));
  rangeRingInner = new THREE.Line(igeo, new THREE.LineBasicMaterial({ color: 0x9fe08a, transparent: true, opacity: .55 }));
  rangeRingInner.frustumCulled = false; rangeRingInner.visible = false;
  group.add(rangeRingInner);
  extraRings.length = 0;
  for (let i = 0; i < 7; i++) {
    const eg = new THREE.BufferGeometry();
    eg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(65*3), 3));
    const el = new THREE.Line(eg, new THREE.LineBasicMaterial({ color: 0xffd98a, transparent: true, opacity: .3 }));
    el.frustumCulled = false; el.visible = false; group.add(el); extraRings.push(el);
  }
  rangeLabel = null; rangeLabelText = '';
  // objective marker
  const o = scenario.objective;
  if (o.x !== undefined && o.z !== undefined) {
    objectiveMarker = new THREE.Mesh(new THREE.RingGeometry((o.r||24)-1.6, o.r||24, 48),
      new THREE.MeshBasicMaterial({ color: 0xffd98a, transparent: true, opacity: .55, side: THREE.DoubleSide, depthWrite: false }));
    objectiveMarker.rotation.x = -Math.PI/2;
    objectiveMarker.position.set(o.x, groundH(o.x,o.z)+.4, o.z);
    group.add(objectiveMarker);
  } else objectiveMarker = null;
}

function buildGun(defKey: string): Gun {
  const art = ARTILLERY[defKey];
  const g = art.bolt ? buildBallista()
    : buildCannon(defKey === 'cannon1877' ? '1877' : defKey === 'bombard' ? 'bombard' : '1700');
  g.scale.setScalar(1.15);
  return { x: 0, z: 0, group: g, recoil: 0, barrel: null };
}

const flagTexCache = new Map<FlagKey, THREE.CanvasTexture>();
function flagTexture(key: FlagKey): THREE.CanvasTexture {
  let tex = flagTexCache.get(key);
  if (!tex) {
    const c = document.createElement('canvas'); c.width = 256; c.height = 176;
    drawFlag(c.getContext('2d')!, key, 256, 176);
    tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    flagTexCache.set(key, tex);
  }
  return tex;
}
function sideFlagKey(side: Side): FlagKey {
  return flagKeyFor(scenario.id, side, side === 'a' ? scenario.factionA : scenario.factionB);
}
function buildBanner(unit: Unit): THREE.Group {
  const glyph0 = unit.side === 'a' ? scenario.bannerA : scenario.bannerB;
  const bg0 = unit.side === 'a' ? scenario.colorA : scenario.colorB;
  const glyphMap: Record<string, any> = { eagle:'eagle', aurochs:'aurochs', crescent:'crescent',
    cross:'cross', dragon:'draco', sun:'cross', lion:'cross' };
  const g = artBanner(glyphMap[glyph0] || 'cross', bg0);
  const own = unit.side === playerSide && !aiVsAi;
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

// ---- physics world ----
function buildPhysics() {
  if (!RAPIER) { rapierWorld = null; return; }
  rapierWorld = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  rapierWorld.timestep = 1/60;
  // terrain trimesh (coarser than render mesh)
  const SX = 88, SZ = 68, W = 520, D = 400;
  const verts = new Float32Array((SX+1)*(SZ+1)*3);
  let vi = 0;
  for (let j = 0; j <= SZ; j++) for (let i = 0; i <= SX; i++) {
    const x = -W/2 + (i/SX)*W, z = -D/2 + (j/SZ)*D;
    verts[vi++] = x; verts[vi++] = groundH(x,z); verts[vi++] = z;
  }
  const idx: number[] = [];
  for (let j = 0; j < SZ; j++) for (let i = 0; i < SX; i++) {
    const a = j*(SX+1)+i, b = a+1, c = a+SX+1, d = c+1;
    idx.push(a,c,b, b,c,d);
  }
  const groundBody = rapierWorld.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  rapierWorld.createCollider(
    RAPIER.ColliderDesc.trimesh(verts, new Uint32Array(idx)).setRestitution(.45).setFriction(.65), groundBody);
  // feature colliders
  for (const f of scenario.features) {
    const y = groundH(f.x, f.z);
    let h = 0;
    if (f.kind==='wall') h = 5.2; else if (f.kind==='building') h = 6; else if (f.kind==='tower') h = 11;
    else if (f.kind==='gate') h = 6; else if (f.kind==='tent') h = 4; else if (f.kind==='fence') h = 1.4;
    else if (f.kind==='redoubt') h = 3; else if (f.kind==='trench') h = 1.8; else if (f.kind==='supply') h = 2.4;
    if (!h) continue;
    const body = rapierWorld.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(f.x, y+h/2, f.z)
      .setRotation({ x: 0, y: Math.sin((f.rot||0)/2), z: 0, w: Math.cos((f.rot||0)/2) }));
    rapierWorld.createCollider(
      RAPIER.ColliderDesc.cuboid(Math.max(.4,f.w/2), h/2, Math.max(.4,f.d/2)).setRestitution(.35).setFriction(.7), body);
  }
  // tree trunk colliders (subset for perf)
  trees.forEach((t, i) => {
    if (i % 3 !== 0) return;
    const body = rapierWorld!.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(t.x, groundH(t.x,t.z)+2.5, t.z));
    rapierWorld!.createCollider(RAPIER.ColliderDesc.cylinder(2.5,.32).setRestitution(.3), body);
  });
}

// ============================================================ units
let nextUnitId = 1;
function aliveMen(u: Unit): number { let n = 0; for (const m of u.men) if (m.alive) n++; return n; }
function isPlayer(u: Unit): boolean { return !aiVsAi && u.side === playerSide; }
function isConcealed(u: Unit): boolean {
  // dynamic woods concealment: still, silent troops in woods are hidden
  // beyond 55m until they move fast, shoot, or fight
  return inWoods(u.x, u.z) && u.speedNow < 1.2 && !u.engaged &&
    battleTime - u.lastFiredAt > 6 && u.state !== 'routing';
}
function unitVisible(u: Unit): boolean {
  if (u.side === playerSide || aiVsAi) return true;
  if (u.hidden && !u.revealed) return false;
  if (isConcealed(u)) {
    const near = units.some(f => f.side === playerSide && f.state !== 'destroyed' &&
      Math.hypot(f.x-u.x, f.z-u.z) < 55);
    if (!near) return false;
  }
  return true;
}
function visibilityRange(): number {
  if (scenario.weather === 'night') return 78;
  if (scenario.weather === 'fog') return 105;
  return 900;
}
function formationSlots(u: Unit): { x:number; z:number }[] {
  const aliveCount = aliveMen(u);
  const key = `${aliveCount}|${u.formation}|${u.width}`;
  if (u.slotsCache && u.slotsKey === key) return u.slotsCache;
  const result = computeFormationSlots(u);
  u.slotsCache = result; u.slotsKey = key;
  return result;
}
function computeFormationSlots(u: Unit): { x:number; z:number }[] {
  const alive = u.men.filter(m => m.alive);
  const n = Math.max(1, alive.length);
  const slots: {x:number;z:number}[] = [];
  const f = u.formation;
  if (u.def.artillery) {
    const guns = ARTILLERY[u.def.artillery].guns;
    const per = Math.ceil(n / guns);
    for (let i = 0; i < n; i++) {
      const gi = Math.min(guns-1, Math.floor(i/per)), k = i - gi*per;
      const gx = (gi - (guns-1)/2) * 9;
      slots.push({ x: gx + (k%3-1)*1.45, z: 2.4 + Math.floor(k/3)*1.35 });
    }
    return slots;
  }
  if (f === 'square' || f === 'schiltron') {
    const per = Math.ceil(n/4), side = Math.max(9, per*0.85);
    for (let i = 0; i < n; i++) {
      const s = Math.floor(i/per), k = i - s*per, t = per>1 ? k/(per-1) : .5;
      const a = -side/2 + t*side;
      if (s===0) slots.push({x:a,z:-side/2}); else if (s===1) slots.push({x:side/2,z:a});
      else if (s===2) slots.push({x:-a,z:side/2}); else slots.push({x:-side/2,z:-a});
    }
    return slots;
  }
  let ranks = 3, spacing = .82, rankGap = 1.15;
  if (f === 'column') { ranks = Math.ceil(n/6); spacing = .85; }
  else if (f === 'loose') { ranks = 2; spacing = 2.1; rankGap = 2.4; }
  else if (f === 'shieldwall' || f === 'testudo') { ranks = 4; spacing = .72; rankGap = .95; }
  else if (f === 'wedge') { ranks = Math.ceil(Math.sqrt(n*1.6)); spacing = .95; }
  else if (u.def.mounted) { ranks = 2; spacing = 1.7; rankGap = 2.6; }
  const files = f === 'wedge' ? ranks : Math.ceil(n / ranks);
  const widthFiles = u.width > 0 && f === 'line' ? clamp(Math.round(u.width / spacing), 6, 60) : files;
  const useFiles = f === 'line' ? widthFiles : files;
  for (let i = 0; i < n; i++) {
    if (f === 'wedge') {
      let row = 0, rem = i;
      while (rem > row) { rem -= (row+1); row++; }
      slots.push({ x: (rem - row/2) * spacing, z: row * rankGap });
    } else {
      const file = i % useFiles, rank = Math.floor(i / useFiles);
      slots.push({ x: (file - (useFiles-1)/2) * spacing, z: rank * rankGap });
    }
  }
  return slots;
}
function slotWorld(u: Unit, s: {x:number;z:number}): {x:number;z:number} {
  const sin = Math.sin(u.facing), cos = Math.cos(u.facing);
  // facing 0 = north (-z); local +x = right, local +z = rear
  return { x: u.x + s.x*cos + s.z*sin, z: u.z + s.x*sin - s.z*cos };
}
function unitWidth(u: Unit): number {
  const slots = formationSlots(u);
  let mx = 4; for (const s of slots) mx = Math.max(mx, Math.abs(s.x)*2);
  return mx;
}

function createUnits() {
  units = []; nextUnitId = 1;
  initialMen = { a: 0, b: 0 };
  let renderIdx = 0;
  const diffScale = (side: Side) => {
    if (aiVsAi || side === playerSide) return 1;
    return difficulty === 'easy' ? .85 : difficulty === 'hard' ? 1.15 : 1;
  };
  for (const spawn of scenario.units) {
    const def = UNITS[spawn.def];
    if (!def) continue;
    const scale = (spawn.scale ?? 1) * diffScale(spawn.side);
    const count = Math.max(6, Math.round(def.men * scale));
    const u: Unit = {
      id: nextUnitId++, defKey: spawn.def, def, side: spawn.side,
      name: spawn.name || def.name,
      x: spawn.x, z: spawn.z, facing: spawn.facing,
      destX: spawn.x, destZ: spawn.z, hasDest: false, destFacing: null,
      width: 0, formation: spawn.formation || (def.artillery ? 'line' : def.formations[0]),
      men: [], initial: count,
      morale: (def.morale + (traitMods(spawn.side).morale || 0)) * (spawn.side !== playerSide && !aiVsAi && difficulty==='hard' ? 1.12 :
                               spawn.side !== playerSide && !aiVsAi && difficulty==='easy' ? .9 : 1),
      fatigue: 0, state: 'steady', reload: 2 + rng()*4,
      ammo: def.missile ? Math.round(WEAPONS[def.missile].ammo * (traitMods(spawn.side).ammoMult || 1)) : def.artillery ? 40 : 0,
      fireAtWill: true, run: false, meleeMode: spawn.def.startsWith('dragoon'), order: 'idle', target: null,
      plan: spawn.plan || 'advance', hidden: !!spawn.hidden, revealed: !spawn.hidden,
      tag: spawn.tag || '', recentCas: 0, casAcc: 0, aiTimer: rng()*1.2, chargeCd: 0,
      lastFiredAt: -99, speedNow: 0, kills: 0, casualties: 0, artilleryMode: 'round',
      guns: [], banner: null, ring: null, baseRing: null, moraleTimer: rng()*.5,
      slotsCache: null, slotsKey: '', formationReadyAt: 0, shattered: false, stillSince: 0, routSince: 0,
      awake: !(scenario.id === 'targoviste' && spawn.side === 'b' && spawn.plan !== 'screen'),
      waypoint: null, committed: false, fireQueue: 0, volleyAt: -99, generalDead: false, engaged: false,
      onWall: !!spawn.onWall, ladderT: 0, ladderX: 0, ladderZ: 0, climbed: 0,
      wallSeg: null, wallPath: [], wallBlend: spawn.onWall ? 1 : 0,
      fireDrill: 'volley', autoRetreat: true, feignUntil: 0, feignFromX: 0, feignFromZ: 0,
      dismounted: false, bannerFallen: false, orderDelayUntil: 0,
    };
    for (let i = 0; i < count; i++) {
      u.men.push({ unit: u, x: u.x, y: groundH(u.x,u.z), z: u.z, alive: true, deadT: 0,
        phase: rng()*Math.PI*2, slotX: 0, slotZ: 0, flingX:0, flingY:0, flingZ:0, renderIdx: renderIdx++, slotIdx: i });
    }
    const slots = formationSlots(u);
    u.men.forEach((m, i) => {
      const s = slots[i] || {x:0,z:0}; m.slotX = s.x; m.slotZ = s.z;
      const w = slotWorld(u, s); m.x = w.x; m.z = w.z; m.y = groundH(w.x, w.z) + (u.onWall ? WALL_H : 0);
    });
    initialMen[spawn.side] += count;
    units.push(u);
  }
}
let usedPartKeys: string[] = [];
interface UnitMesh { im: THREE.InstancedMesh; pose: string; kit: Kit }
const unitMeshes = new Map<number, UnitMesh>();
function kitFor(u: Unit): Kit {
  const byId: Record<string,string> = {
    legionary:'legionary', romanGeneral:'trajan', falxman:'falxman', dacianArcher:'dacianArcher',
    wallachianInf:'wallachian', wallachianArcher:'wallachianArcher', knight:'knight',
    janissary:'janissary', janissaryBow:'janissary', sipahi:'sipahi', boyarCavalry:'boyar',
    lineInfRed:'lineRed', lineInfBlue:'lineBlue', grenadierRed:'grenadier', grenadierBlue:'grenadier',
    hussarRed:'hussar', hussarBlue:'hussar', heavyCavRed:'cuirassier', heavyCavBlue:'cuirassier',
    romanianInf1877:'romanian1877', ottomanInf1877:'ottoman1877',
  };
  const known = KIT_BY_ID[byId[u.defKey] || ''];
  if (known && !!known.mounted === !!u.def.mounted) return known;
  const d = u.def;
  const hatMap: Record<string, Kit['hat']> = { helmet:'greatHelm', shako:'shako', turban:'turban',
    cap:'cap', furcap:'furCap', tricorn:'tricorn', hood:'hood', janissary:'janissary', none:'cap' };
  const wepMap: Record<string, Kit['weapon']> = { spear:'spear', sword:'sword', falx:'falx', bow:'bow',
    crossbow:'crossbow', musket:'musket', rifle:'rifle', lance:'lance', axe:'axe', club:'axe', handgun:'handgun' };
  return {
    id: u.defKey, name: d.name, era: '', coat: d.coat, facings: d.shieldColor, legs: d.legs,
    hat: hatMap[d.hat] || 'cap', hatColor: d.hatColor,
    armor: d.armor > .65 ? 'plate' : d.armor > .4 ? 'mail' : d.armor > .15 ? 'coat' : 'none',
    shield: d.shieldType, shieldColor: d.shieldColor, weapon: wepMap[d.weapon] || 'sword',
    crossbelt: !!d.missile && (d.missile === 'musket' || d.missile === 'rifle1877'),
    mounted: !!d.mounted, horse: d.horseColor ?? 0x6b4a2e, commander: !!d.general,
    note: '',
  };
}
function poseFor(u: Unit): Pose {
  if (u.state === 'routing') return u.def.mounted ? 'charge' : 'rout';
  if (u.engaged) return u.def.mounted ? 'charge'
    : (u.def.weapon === 'sword' && u.def.shieldType !== 'none') ? 'thrust' : 'melee';
  if (u.speedNow > .4) return u.def.mounted ? (u.speedNow > 3.4 ? 'charge' : 'march') : 'march';
  if (u.def.missile && battleTime - u.volleyAt < .45) return 'fire';
  if (u.def.missile && u.reload < 1.2 && u.fireAtWill && u.ammo > 0) return 'aim';
  if (u.def.missile && battleTime - u.volleyAt < 6) return 'reload';
  return u.def.mounted ? 'seated' : 'stand';
}
function attachUnitVisuals(group: THREE.Group) {
  const col = new THREE.Color(), col2 = new THREE.Color();
  unitMeshes.clear();
  for (const u of units) {
    const kit = kitFor(u);
    const pose = poseFor(u);
    const im2 = new THREE.InstancedMesh(soldierGeometry(kit, pose), ARTMAT.vc, u.men.length);
    im2.castShadow = quality === 'high'; im2.frustumCulled = false;
    im2.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const tint = new THREE.Color();
    u.men.forEach((m, i) => { const v = .88 + rng()*.24; tint.setRGB(v,v,v); im2.setColorAt(i, tint); });
    if (im2.instanceColor) im2.instanceColor.needsUpdate = true;
    group.add(im2);
    unitMeshes.set(u.id, { im: im2, pose, kit });
  }
  for (const k in parts) parts[k].visible = false; // Path A replaces part instancing
  const total = units.reduce((s,u)=>s+u.men.length,0);
  for (const k in parts) for (let i=0;i<total;i++) parts[k].setMatrixAt(i, ZERO_MAT);
  const used = new Set<string>(['torso','head','legL','legR','armL','armR']);
  for (const u of units) {
    used.add('hat_'+u.def.hat); used.add('shield_'+u.def.shieldType); used.add('wep_'+u.def.weapon);
    if (u.def.mounted) { used.add('horseBody'); used.add('horseNeck'); used.add('horseLegF'); used.add('horseLegB'); used.add('saddle'); }
  }
  usedPartKeys = [...used].filter(k => parts[k]);
  for (const u of units) {
    if (u.def.artillery) {
      const art = ARTILLERY[u.def.artillery];
      for (let i = 0; i < art.guns; i++) {
        const gun = buildGun(u.def.artillery);
        u.guns.push(gun); group.add(gun.group);
      }
    }
    u.banner = buildBanner(u); group.add(u.banner);
    const ring = new THREE.Mesh(new THREE.RingGeometry(.84, 1, 48),
      new THREE.MeshBasicMaterial({ color: 0xffd98a, transparent: true, opacity: .8, side: THREE.DoubleSide, depthWrite: false }));
    ring.rotation.x = -Math.PI/2; ring.visible = false;
    u.ring = ring; group.add(ring);
    // own-unit base marker: subtle faction ring under every player unit
    const base = new THREE.Mesh(new THREE.RingGeometry(.94, 1, 48),
      new THREE.MeshBasicMaterial({ color: u.side === playerSide ? 0xff6a4a : 0x4a79c4,
        transparent: true, opacity: .4, side: THREE.DoubleSide, depthWrite: false }));
    base.rotation.x = -Math.PI/2; base.visible = false;
    u.baseRing = base; group.add(base);
    // instance colors
    for (const m of u.men) {
      const i = m.renderIdx, v = .9 + rng()*.2;
      col.set(u.def.coat).multiplyScalar(v); parts.torso.setColorAt(i, col);
      parts.armL.setColorAt(i, col); parts.armR.setColorAt(i, col); parts.saddle.setColorAt(i, col);
      col.set(u.def.legs).multiplyScalar(v); parts.legL.setColorAt(i, col); parts.legR.setColorAt(i, col);
      col.setHSL(.07, .42, .5 + rng()*.22); parts.head.setColorAt(i, col);
      col.set(u.def.hatColor).multiplyScalar(v);
      for (const k in parts) if (k.startsWith('hat_')) parts[k].setColorAt(i, col);
      col.set(u.def.shieldColor).multiplyScalar(.92+rng()*.16);
      for (const k in parts) if (k.startsWith('shield_')) parts[k].setColorAt(i, col);
      col.set(u.def.horseColor ?? 0x6b4a2e).multiplyScalar(.82+rng()*.4);
      parts.horseBody.setColorAt(i, col); parts.horseNeck.setColorAt(i, col);
      col2.copy(col).multiplyScalar(.8);
      parts.horseLegF.setColorAt(i, col2); parts.horseLegB.setColorAt(i, col2);
    }
  }
  for (const k in parts) if (parts[k].instanceColor) parts[k].instanceColor!.needsUpdate = true;
}

// ============================================================ orders
let advisorAction: (() => void) | null = null;
let advisorCooldownUntil = 0, advisorDismissedUntil = 0;
function advise(text: string, action: () => void) {
  if (battleTime < advisorCooldownUntil || battleTime < advisorDismissedUntil) return;
  if (phase !== 'battle' || aiVsAi || !advisorOn) return;
  advisorCooldownUntil = battleTime + 45;
  advisorAction = action;
  $('advisorText').textContent = text;
  $('advisor').classList.remove('hidden');
}
function toast(msg: string, kind: ''|'bad'|'good' = '') {
  const el = document.createElement('div');
  el.className = 'toast' + (kind ? ' '+kind : '');
  el.textContent = msg;
  $('toasts').appendChild(el);
  while ($('toasts').children.length > 3) $('toasts').firstChild?.remove();
  setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .6s'; setTimeout(() => el.remove(), 650); }, 5200);
}
function addMarker(x: number, z: number, color = 0xffd98a) {
  if (!worldGroup) return;
  const m = new THREE.Mesh(new THREE.RingGeometry(2.2, 3.1, 28),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .95, side: THREE.DoubleSide, depthWrite: false }));
  m.rotation.x = -Math.PI/2; m.position.set(x, groundH(x,z)+.35, z);
  worldGroup.add(m); markers.push({ mesh: m, life: 1.6 });
}
function orderMove(u: Unit, x: number, z: number, facing: number | null = null, width = 0, quiet = false): boolean {
  if (u.state === 'routing') { if (!quiet && isPlayer(u)) toast(`${u.name} is routing and will not obey orders.`, 'bad'); return false; }
  if (u.state === 'destroyed' || u.state === 'escaped') return false;
  if (!u.awake) { if (!quiet && isPlayer(u)) toast(`${u.name} is asleep. The alarm must rise before they can act.`, 'bad'); return false; }
  u.destX = clamp(x, -225, 225); u.destZ = clamp(z, -165, 165);
  u.hasDest = true; u.order = 'move'; u.target = null; // meleeMode stance persists
  u.destFacing = facing; if (width > 0) u.width = width;
  u.revealed = true;
  return true;
}
function orderAttack(u: Unit, target: Unit, melee = false, quiet = false): boolean {
  if (u.state === 'routing') { if (!quiet && isPlayer(u)) toast(`${u.name} is routing and will not obey orders.`, 'bad'); return false; }
  if (!u.awake) { if (!quiet && isPlayer(u)) toast(`${u.name} is asleep and cannot attack yet.`, 'bad'); return false; }
  u.target = target; u.order = melee ? 'melee' : 'attack'; u.hasDest = false;
  u.revealed = true;
  if (!quiet && isPlayer(u)) {
    const friendNear = units.find(f => f.side === u.side && f !== u && f.state !== 'destroyed' &&
      Math.hypot(f.x-target.x, f.z-target.z) < 14);
    if (friendNear && u.def.missile && !melee)
      toast(`Warning: ${friendNear.name} is in the beaten zone - friendly fire risk!`, 'bad');
    const d = Math.hypot(u.x-target.x, u.z-target.z);
    if (u.def.missile && !melee && d > WEAPONS[u.def.missile].range)
      toast(`${u.name} advancing into range (${Math.round(d)}m, weapon range ${WEAPONS[u.def.missile].range}m).`);
  }
  return true;
}
function haltUnit(u: Unit) { u.hasDest = false; u.order = 'idle'; u.target = null; }

// ============================================================ combat helpers
function killSoldier(m: Soldier, shooter: Unit | null, fling = 0) {
  if (!m.alive) return;
  m.alive = false; m.deadT = 0.0001;
  if (fling > 0) {
    const a = rng()*Math.PI*2;
    m.flingX = Math.cos(a)*fling; m.flingZ = Math.sin(a)*fling; m.flingY = fling*.55;
  }
  const u = m.unit;
  u.casualties++; u.recentCas++;
  if (shooter) shooter.kills++;
  if (u.def.general && aliveMen(u) <= Math.max(2, u.initial*0.25) && !u.generalDead) {
    u.generalDead = true;
    const mine = u.side === playerSide;
    toast(`${u.name} has fallen! ${mine ? 'Your' : 'The enemy'} army is shaken.`, mine ? 'bad' : 'good');
    audio.bugle(!mine);
    for (const f of units) if (f.side === u.side && f.state !== 'destroyed') f.morale -= 13;
    if (scenario.id === 'targoviste' && u.side === 'b') { sultanTentStruck = true; raidScore += 3; }
  }
  if (aliveMen(u) === 0) { u.state = 'destroyed'; if (u.banner) u.banner.visible = false; }
}
function effectiveFormation(u: Unit): string {
  // No instant square/testudo bonus on click: formation must actually form.
  if ((u.formation==='square'||u.formation==='schiltron'||u.formation==='testudo'||u.formation==='shieldwall') &&
      battleTime < u.formationReadyAt) return 'line';
  return u.formation;
}
function setFormation(u: Unit, f: string) {
  if (u.formation === f) return;
  u.formation = f;
  u.formationReadyAt = battleTime + (f==='square' ? 7 : f==='schiltron' ? 6 : f==='testudo' || f==='shieldwall' ? 5 : 2.5);
  u.slotsKey = '';
}
function coverFor(target: Unit, fromX: number, fromZ: number): number {
  let cover = 0;
  const mx = (target.x+fromX)/2, mz = (target.z+fromZ)/2;
  for (const f of features) {
    if (f.destroyed) continue;
    const d = f.def;
    const nearTarget = Math.abs(target.x-d.x) < d.w/2+7 && Math.abs(target.z-d.z) < d.d/2+7;
    const between = Math.abs(mx-d.x) < d.w/2+3 && Math.abs(mz-d.z) < d.d/2+3;
    if (!nearTarget && !between) continue;
    // directional: a wall only covers you from the side it stands on
    if ((d.kind==='wall'||d.kind==='building'||d.kind==='tower'||d.kind==='fence'||d.kind==='stakes'||d.kind==='trench'||d.kind==='redoubt') && nearTarget && !between) {
      const dot = (d.x-target.x)*(fromX-target.x) + (d.z-target.z)*(fromZ-target.z);
      if (dot <= 0) continue;
    }
    if (d.kind === 'wall' || d.kind === 'building' || d.kind === 'tower') cover = Math.max(cover, .62);
    else if (d.kind === 'trench' || d.kind === 'redoubt') cover = Math.max(cover, nearTarget ? .68 : .25);
    else if (d.kind === 'fence' || d.kind === 'stakes') cover = Math.max(cover, .34);
    else if (d.kind === 'tent' || d.kind === 'supply') cover = Math.max(cover, .3);
    else if (d.kind === 'woods') cover = Math.max(cover, .38);
  }
  if (inWoods(target.x, target.z)) cover = Math.max(cover, .38);
  if (zoneAt(target.x, target.z, 'marsh')) cover = Math.max(cover, .1);
  if (zoneAt(target.x, target.z, 'mud')) cover = Math.max(cover, .05);
  // frontal shield formations
  const toShooter = Math.atan2(fromX-target.x, -(fromZ-target.z));
  const frontal = Math.abs(angDiff(toShooter, target.facing)) < 1.0;
  if (frontal && effectiveFormation(target) === 'testudo') cover = Math.max(cover, .78);
  else if (frontal && effectiveFormation(target) === 'shieldwall') cover = Math.max(cover, .5);
  if (target.formation === 'loose') cover = Math.max(cover, .22);
  if (target.onWall) {
    const shooterUnit = units.find(u2 => Math.abs(u2.x-fromX) < 1 && Math.abs(u2.z-fromZ) < 1);
    if (!shooterUnit?.onWall && frontal) cover = Math.max(cover, .55); // parapet only vs fire from below/front
  }
  if (effectiveFormation(target) === 'square') cover = Math.min(cover, .08); // dense target
  return cover;
}
function hasLOS(x1:number,z1:number,x2:number,z2:number): boolean {
  const h1 = groundH(x1,z1)+1.7, h2 = groundH(x2,z2)+1.7;
  for (let t = .12; t < .92; t += .1) {
    const x = lerp(x1,x2,t), z = lerp(z1,z2,t);
    if (groundH(x,z) > lerp(h1,h2,t) + 2.2) return false;
  }
  for (const f of features) {
    if (f.destroyed) continue;
    if ((f.def.kind==='building'||f.def.kind==='tower') &&
        distToSegment(f.def.x, f.def.z, x1, z1, x2, z2) < Math.max(f.def.w,f.def.d)*.42) return false;
  }
  return true;
}
function nearestEnemy(u: Unit, maxDist: number, visibleOnly = true): Unit | null {
  let best: Unit | null = null, bd = maxDist;
  for (const e of units) {
    if (e.side === u.side || e.state === 'destroyed' || e.state === 'escaped') continue;
    if (visibleOnly && e.hidden && !e.revealed) continue;
    const d = Math.hypot(e.x-u.x, e.z-u.z);
    if (visibleOnly && d > 55 && isConcealed(e)) continue;
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}
function spawnParticles(x:number,y:number,z:number,n:number,kind:number,spread=1,up=1.4,life=2.2) {
  for (let i = 0; i < n; i++) {
    if (particles.length > 8800) return;
    particles.push({ x: x+(rng()-.5)*spread*2, y: y+(rng()-.5)*.5, z: z+(rng()-.5)*spread*2,
      vx: (rng()-.5)*1.6 + .55, vy: rng()*up, vz: (rng()-.5)*1.6 + .22,
      life: life*(0.6+rng()*.8), maxLife: life, size: 1, kind });
  }
}

// ============================================================ missile fire
function fireVolley(u: Unit, target: Unit) {
  const wkey = u.def.missile!;
  const w = WEAPONS[wkey];
  const shooters = u.men.filter(m => m.alive);
  let frac = u.formation === 'loose' ? .95 : u.formation==='square' ? .34 : u.formation==='column' ? .4 : u.def.mounted ? .8 : .68;
  const platoon = u.fireDrill === 'platoon' && w.smoke > 0;
  if (platoon) frac *= .5; // platoons ripple: half the men, three times as often
  const nShoot = Math.max(3, Math.floor(shooters.length * frac));
  const targetsAll: Soldier[] = [];
  for (const e of units) {
    if (e.state === 'destroyed') continue;
    if (e.side === u.side) {
      // friendly troops inside the beaten zone are at real risk
      if (e !== u && Math.hypot(e.x-target.x, e.z-target.z) < 12)
        targetsAll.push(...e.men.filter(m => m.alive && rng() < .3));
      continue;
    }
    if (Math.hypot(e.x-target.x, e.z-target.z) < 26) targetsAll.push(...e.men.filter(m => m.alive));
  }
  if (!targetsAll.length) return;
  const manTargets = targetsAll.map(m => ({ x: m.x, y: m.y, z: m.z, alive: true }));
  const cover = coverFor(target, u.x, u.z);
  const range = Math.hypot(u.x-target.x, u.z-target.z);
  let quality = u.def.quality / w.sigma * (traitMods(u.side).missileQuality || 1);
  if (smokeBank) quality *= clamp(1 - smokeBank.densityAt(new THREE.Vector3((u.x+target.x)/2, groundH(u.x,u.z)+2, (u.z+target.z)/2), battleTime) * .16, .55, 1);
  if (u.side !== playerSide && !aiVsAi) quality *= difficulty==='hard' ? 1.15 : difficulty==='easy' ? .8 : 1;
  if (scenario.weather === 'fog') quality *= .68;
  if (scenario.weather === 'night') quality *= .6;
  if (u.speedNow > .6) quality *= .62;
  const heightAdv = groundH(u.x,u.z) + (u.onWall?WALL_H:0) - groundH(target.x,target.z) - (target.onWall?WALL_H:0);
  quality *= clamp(1 + heightAdv*.012, .75, 1.3);
  const travel = range / w.speed;
  let hits = 0;
  for (let s = 0; s < nShoot; s++) {
    const shooter = shooters[Math.floor(s * shooters.length / nShoot)];
    if (w.smoke > 0 && rng() < .07) continue; // misfire
    if (cover > 0 && rng() < cover * (w.arc > .6 ? .45 : 1)) continue; // cover absorbs (arcing fire partly over it)
    const aim = targetsAll[Math.floor(rng()*targetsAll.length)];
    const idx = resolveMusketShot(shooter.x, shooter.y+1.45, shooter.z,
      aim.x, aim.y+1.02, aim.z, manTargets, quality, u.fatigue, rng);
    if (idx >= 0 && manTargets[idx].alive) {
      manTargets[idx].alive = false; hits++;
      const victim = targetsAll[idx];
      const toShooter = Math.atan2(u.x-victim.unit.x, -(u.z-victim.unit.z));
      const frontal = Math.abs(angDiff(toShooter, victim.unit.facing)) < 1.1;
      let killChance = w.penetration * (1 - victim.unit.def.armor*.72) *
        (1 - victim.unit.def.shield * (frontal ? .52 : .14));
      if (effectiveFormation(victim.unit) === 'testudo' && frontal) killChance *= .6; // capped stack ~87% total, not 94%
      killChance = clamp(killChance * .78, .03, .92);
      scheduledHits.push({ at: battleTime + travel*(0.85+rng()*.3) + (rng()<.06 ? 1.5+rng()*2.5 : rng()*.7), soldier: victim, shooter: u, killChance });
    }
    // tracer / arrow visual
    if (s % 3 === 0) {
      const dx = aim.x-shooter.x, dz = aim.z-shooter.z;
      const arcUp = w.arc * range * .16;
      particles.push({ x: shooter.x, y: shooter.y+1.5, z: shooter.z,
        vx: dx/travel, vy: (aim.y+1-shooter.y-1.5)/travel + arcUp/travel*1.6, vz: dz/travel,
        life: travel, maxLife: travel, size: .4, kind: w.smoke>0 ? 3 : 4 });
    }
  }
  u.ammo -= platoon ? 1/3 : 1;
  u.reload = w.reload * (traitMods(u.side).reloadMult || 1) * (platoon ? .34 : 1) * (1 + u.fatigue*.006) / clamp(u.def.quality,.7,1.3) * (0.92+rng()*.16);
  u.lastFiredAt = battleTime; u.volleyAt = battleTime;
  u.revealed = true;
  stats.shotsFired += nShoot;
  if (w.smoke > 0) {
    const fx = u.x + Math.sin(u.facing)*4, fz = u.z - Math.cos(u.facing)*4;
    if (smokeBank) {
      const dir = new THREE.Vector3(Math.sin(u.facing), .04, -Math.cos(u.facing));
      const shots = Math.max(2, Math.round(nShoot / 7));
      for (let si = 0; si < shots; si++) {
        const off = (si/(shots-1 || 1) - .5) * unitWidth(u) * .85;
        const mx = fx + Math.cos(u.facing)*off, mz = fz + Math.sin(u.facing)*off;
        const muzzle = new THREE.Vector3(mx, groundH(mx,mz)+1.7, mz);
        if (u.def.missile === 'rifle1877') smokeBank.rifleShot1877(battleTime, muzzle, dir);
        else smokeBank.musketShot(battleTime, muzzle, dir);
      }
    }
    spawnParticles(fx, groundH(fx,fz)+1.5, fz, 10, 2, unitWidth(u)*.4, .4, .22); // muzzle flash
  }
  const camD = Math.hypot(u.x-cam.x, u.z-cam.z);
  const vol = clamp(1.15 - camD/260, .06, .95);
  if (w.smoke > 0) audio.volley(vol, nShoot);
  else if (wkey === 'bow' || wkey === 'compositeBow') audio.thud(vol*.25);
  if (scenario.id === 'targoviste') alarm = Math.min(100, alarm + (w.smoke>0 ? 9 : 3));
  if (u.hidden) u.revealed = true;
  void hits;
}

function spawnPhysBody(kind: string, mesh: THREE.Object3D, x:number,y:number,z:number,
                       vx:number,vy:number,vz:number, radius:number, mass:number,
                       restitution:number, unit: Unit | null, angularDamping = .45): PhysBody | null {
  if (!rapierWorld || !worldGroup) return null;
  const body = rapierWorld.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic().setTranslation(x,y,z).setLinvel(vx,vy,vz)
      .setCcdEnabled(true).setAngularDamping(angularDamping).setLinearDamping(kind==='pellet'?.02:.008));
  const collider = kind === 'log'
    ? RAPIER.ColliderDesc.cylinder(3.2,.42)
    : RAPIER.ColliderDesc.ball(radius);
  rapierWorld.createCollider(collider.setMass(mass).setRestitution(restitution).setFriction(.62)
    .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Max), body);
  mesh.position.set(x,y,z);
  worldGroup.add(mesh);
  const pb: PhysBody = { body, mesh, kind, unit, life: kind==='debris' ? 7 : 16, radius, pierced: 0, hitSet: new Set() };
  physBodies.push(pb);
  return pb;
}
const ballGeo = new THREE.SphereGeometry(.21, 10, 8);
const pelletGeo = new THREE.SphereGeometry(.07, 6, 5);
const boltGeo = new THREE.CylinderGeometry(.05,.02,1.7,6);
function fireGun(u: Unit, gun: Gun, target: Unit) {
  const art = ARTILLERY[u.def.artillery!];
  const gx = gun.x, gz = gun.z, gy = groundH(gx,gz) + 1.25;
  const range = Math.hypot(target.x-gx, target.z-gz);
  const canister = u.artilleryMode === 'canister' && art.canisterRange > 0 && range < art.canisterRange*1.25;
  const aimX = target.x + (rng()-.5)*7, aimZ = target.z + (rng()-.5)*7;
  const dx = aimX-gx, dz = aimZ-gz;
  const dh = Math.hypot(dx,dz) || 1;
  const dy = groundH(aimX,aimZ) + 1 - gy;
  gun.recoil = 1;
  stats.cannonFired++;
  const camD = Math.hypot(gx-cam.x, gz-cam.z);
  audio.cannon(clamp(1.2 - camD/320, .1, 1));
  if (smokeBank && !art.bolt) smokeBank.cannonShot(battleTime,
    new THREE.Vector3(gx + dx/dh*2.4, gy, gz + dz/dh*2.4), new THREE.Vector3(dx/dh, .05, dz/dh));
  else spawnParticles(gx + dx/dh*2, gy, gz + dz/dh*2, 2, 0, 1.7, 1.9, 13);
  spawnParticles(gx + dx/dh*2, gy, gz + dz/dh*2, 6, 2, .8, .5, .2);
  if (scenario.id === 'targoviste') alarm = Math.min(100, alarm + 14);
  if (canister) {
    const speed = 165;
    for (let i = 0; i < 26; i++) {
      const lat = gaussian(rng) * .061, vert = gaussian(rng) * .05; // ~3.5deg sigma
      const px = -dz/dh, pz = dx/dh;
      const vx = (dx/dh + px*lat) * speed, vz = (dz/dh + pz*lat) * speed;
      const vy = (dy/dh + vert + .012) * speed;
      const mesh = new THREE.Mesh(pelletGeo, MAT.iron);
      spawnPhysBody('pellet', mesh, gx+dx/dh*2, gy, gz+dz/dh*2, vx, vy, vz, .09, .12, .18, u, .2);
    }
    return;
  }
  const speed = art.speed * (0.96 + rng()*.08);
  // solve elevation for range with gravity (low arc), add spread
  const g = 9.81;
  const disc = Math.max(0, speed**4 - g*(g*dh*dh + 2*dy*speed*speed));
  let elev = Math.atan((speed*speed - Math.sqrt(disc)) / (g*dh));
  elev += gaussian(rng) * (art.bolt ? .006 : .011);
  const latSpread = gaussian(rng) * (art.bolt ? .005 : .009);
  const px = -dz/dh, pz = dx/dh;
  const vh = Math.cos(elev)*speed;
  const vx = (dx/dh + px*latSpread) * vh, vz = (dz/dh + pz*latSpread) * vh;
  const vy = Math.sin(elev)*speed;
  if (art.bolt) {
    const mesh = new THREE.Mesh(boltGeo, MAT.woodDark);
    mesh.castShadow = true;
    spawnPhysBody('bolt', mesh, gx+dx/dh*2, gy+.3, gz+dz/dh*2, vx, vy, vz, .16, 2.2, .12, u, .1);
  } else {
    const mesh = new THREE.Mesh(ballGeo, MAT.iron);
    mesh.castShadow = true;
    const r = u.def.artillery === 'bombard' ? .34 : .21;
    mesh.scale.setScalar(r/.21);
    spawnPhysBody('ball', mesh, gx+dx/dh*2.2, gy, gz+dz/dh*2.2, vx, vy, vz, r, 7, .45, u, .45);
  }
}
function releaseRocks(feature: FeatureRT) {
  if (feature.destroyed) return;
  feature.destroyed = true;
  const dirX = feature.def.x > 0 ? -1 : 1;
  for (let i = 0; i < 7; i++) {
    const x = feature.def.x + (rng()-.5)*8, z = feature.def.z + (rng()-.5)*8;
    const mesh = new THREE.Mesh(new THREE.DodecahedronGeometry(.75+rng()*.8, 0), MAT.rock);
    mesh.castShadow = true;
    spawnPhysBody('rock', mesh, x, groundH(x,z)+2.2, z, dirX*(2.5+rng()*2.5), 0, (rng()-.5)*3, .95, 260, .32, null, .25);
  }
  for (let i = 0; i < 3; i++) {
    const x = feature.def.x, z = feature.def.z + (i-1)*4;
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(.42,.42,6.4,8), MAT.woodDark);
    mesh.castShadow = true;
    spawnPhysBody('log', mesh, x, groundH(x,z)+2.6, z, dirX*3.4, 0, (rng()-.5)*2, .5, 180, .25, null, .3);
  }
  feature.group.visible = false;
  audio.thud(.9);
  toast('Rocks and logs crash down into the pass!', feature.def.x > 0 ? '' : '');
}
function spawnDebris(x:number,y:number,z:number,n:number,mat:THREE.Material = MAT.wood) {
  for (let i = 0; i < n; i++) {
    const mesh = box(.5+rng()*1.1,.22,.3+rng()*.5,mat);
    spawnPhysBody('debris', mesh, x+(rng()-.5)*2, y+rng()*1.5, z+(rng()-.5)*2,
      (rng()-.5)*9, 2.5+rng()*5, (rng()-.5)*9, .4, 3, .3, null, .6);
  }
}

function updatePhysics(dt: number) {
  if (!rapierWorld) return;
  rapierWorld.timestep = Math.min(dt, 1/30);
  rapierWorld.step();
  for (let i = physBodies.length-1; i >= 0; i--) {
    const pb = physBodies[i];
    pb.life -= dt;
    const t = pb.body.translation(), v = pb.body.linvel(), rot = pb.body.rotation();
    pb.mesh.position.set(t.x, t.y, t.z);
    pb.mesh.quaternion.set(rot.x, rot.y, rot.z, rot.w);
    const speed = Math.hypot(v.x, v.y, v.z);
    // soldier impacts
    if ((pb.kind==='ball' || pb.kind==='rock' || pb.kind==='log' || pb.kind==='bolt' || pb.kind==='pellet') && speed > 5) {
      for (const u of units) {
        if (u.state === 'destroyed' || u.state === 'escaped') continue;
        if (Math.abs(u.x-t.x) > 30 || Math.abs(u.z-t.z) > 30) continue;
        for (const m of u.men) {
          if (!m.alive || pb.hitSet.has(m)) continue;
          const dx = m.x-t.x, dz = m.z-t.z;
          const rr = pb.radius + (pb.kind==='log' ? 1.6 : .48);
          if (dx*dx+dz*dz < rr*rr && t.y < m.y + 2.0 && t.y > m.y - .6) {
            pb.hitSet.add(m);
            const killP = pb.kind==='pellet' ? .82 : pb.kind==='bolt' ? .9 : .96;
            if (rng() < killP) {
              killSoldier(m, pb.unit, pb.kind==='pellet' ? 0 : clamp(speed*.14, 1, 5));
              spawnParticles(m.x, m.y+1, m.z, 3, 1, .6, 1.2, .8);
              u.morale -= pb.kind==='ball' ? .55 : .3;
            }
            if (pb.kind === 'pellet') { pb.life = Math.min(pb.life, .01); }
            else if (pb.kind === 'bolt') {
              pb.pierced++;
              const nv = pb.body.linvel();
              pb.body.setLinvel({ x: nv.x*.55, y: nv.y*.55, z: nv.z*.55 }, true);
              if (pb.pierced >= 3) pb.life = Math.min(pb.life, .05);
            } else {
              const nv = pb.body.linvel();
              pb.body.setLinvel({ x: nv.x*.66, y: nv.y, z: nv.z*.66 }, true);
            }
          }
        }
      }
      // feature damage / debris
      if (speed > 14 && (pb.kind==='ball' || pb.kind==='rock')) {
        for (const f of features) {
          if (f.destroyed || f.def.kind==='woods') continue;
          if (Math.abs(t.x-f.def.x) < f.def.w/2+1 && Math.abs(t.z-f.def.z) < f.def.d/2+1 &&
              t.y < groundH(f.def.x,f.def.z) + 7) {
            f.hp -= speed * (pb.kind==='rock' ? 2.2 : 3.2);
            if (f.hp <= 0 && (f.def.kind==='fence' || f.def.kind==='gate' || f.def.kind==='tent' || f.def.kind==='supply' || f.def.kind==='wall')) {
              f.destroyed = true;
              if (f.def.kind === 'wall') { // passable rubble slope stays visible
                f.group.scale.y = .22;
                for (let ri = 0; ri < 9; ri++) {
                  const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(.8+rng()*1.4, 0), MAT.rock);
                  rock.position.set((rng()-.5)*f.def.w*.8, .5+rng()*1.1, (rng()-.5)*7);
                  rock.rotation.set(rng()*3, rng()*3, rng()*3); rock.castShadow = true;
                  f.group.add(rock);
                }
              } else f.group.visible = false;
              if (f.def.kind === 'wall') toast('Breach! A wall section collapses into rubble.', 'good');
              spawnDebris(f.def.x, groundH(f.def.x,f.def.z)+2, f.def.z, 10,
                f.def.kind==='tent' ? MAT.tent : MAT.wood);
              if (f.def.kind === 'gate') toast('The gate is smashed open!', 'good');
            } else if (f.def.kind==='wall' && f.hp < 450) { f.group.scale.y = .72; if (rng() < .5) spawnDebris(t.x, t.y, t.z, 3, MAT.stone); }
            else if (rng() < .5) {
              spawnDebris(t.x, t.y, t.z, 3, f.def.kind==='wall'||f.def.kind==='building' ? MAT.stone : MAT.wood);
            }
            break;
          }
        }
        // trees fall
        for (const tr of trees) {
          if (tr.fallT === 0 && Math.abs(tr.x-t.x) < 1.4 && Math.abs(tr.z-t.z) < 1.4 && t.y < groundH(tr.x,tr.z)+7) {
            tr.fallT = 0.0001; tr.fallDir = Math.atan2(v.x, v.z);
            spawnDebris(tr.x, groundH(tr.x,tr.z)+3, tr.z, 4, MAT.woodDark);
            break;
          }
        }
      }
    }
    if (pb.life <= 0 || t.y < -30 || Math.abs(t.x) > 340 || Math.abs(t.z) > 300 ||
        (speed < .35 && pb.life < 13 && pb.kind !== 'debris')) {
      worldGroup?.remove(pb.mesh);
      rapierWorld.removeRigidBody(pb.body);
      physBodies.splice(i, 1);
    }
  }
}

// ============================================================ simulation
function sideStrength(side: Side): { fighting: number; total: number; routing: number } {
  let fighting = 0, total = 0, routing = 0;
  for (const u of units) {
    if (u.side !== side) continue;
    const n = aliveMen(u); total += n;
    if (u.state === 'routing') routing += n;
    else if (u.state !== 'destroyed' && u.state !== 'escaped') fighting += n;
  }
  return { fighting, total, routing };
}
function generalOf(side: Side): Unit | null {
  return units.find(u => u.side === side && u.def.general) || null;
}
function updateMorale(u: Unit, dt: number) {
  u.moraleTimer -= dt;
  u.recentCas = Math.max(0, u.recentCas - dt * 1.1);
  if (u.moraleTimer > 0) return;
  u.moraleTimer = .5;
  const alive = aliveMen(u);
  if (!alive) return;
  let flank = false, rear = false, cavNear = false;
  for (const e of units) {
    if (e.side === u.side || e.state === 'destroyed' || e.state === 'escaped' || (e.hidden && !e.revealed)) continue;
    const d = Math.hypot(e.x-u.x, e.z-u.z);
    if (d < 62) {
      const ang = Math.abs(angDiff(Math.atan2(e.x-u.x, -(e.z-u.z)), u.facing));
      if (ang > 2.35) rear = true; else if (ang > 1.25) flank = true;
      if (e.def.mounted && d < 72) cavNear = true;
    }
  }
  let nearbyRouting = 0;
  for (const f of units) if (f.side === u.side && f !== u && f.state === 'routing' &&
      Math.hypot(f.x-u.x, f.z-u.z) < 66) nearbyRouting++;
  const gen = generalOf(u.side);
  const target = moraleTarget({
    base: u.def.morale, lossFraction: 1 - alive/u.initial, recentCasualties: u.recentCas, men: alive,
    flankThreat: flank, rearThreat: rear, nearbyRouting,
    generalNear: !!gen && !gen.generalDead && Math.hypot(gen.x-u.x, gen.z-u.z) < 78 * (traitMods(u.side).auraRadius || 1),
    generalDead: !!gen?.generalDead, fatigue: u.fatigue,
    winningMelee: u.engaged && u.morale > 55, inSquareVsCav: u.formation==='square' && cavNear,
  });
  const rate = target < u.morale ? 2.6 : 1.15;
  u.morale += clamp(target - u.morale, -rate, rate);
  if (u.state !== 'routing' && u.state !== 'destroyed' && u.state !== 'escaped') {
    if (battleTime >= u.feignUntil && u.morale < 17 + (traitMods(u.side).routThreshold || 0) && alive > 3) {
      u.state = 'routing'; routedEver = true; u.routSince = battleTime;
      if (u.morale < 6 || alive < u.initial*.32) u.shattered = true;
      u.hasDest = false; u.order = 'idle'; u.target = null;
      const mine = u.side === playerSide && !aiVsAi;
      toast(`${u.name} is routing!`, mine ? 'bad' : 'good');
      audio.bugle(!mine);
    } else u.state = u.morale < 38 ? 'wavering' : 'steady';
  } else if (u.state === 'routing') {
    const enemyNear = nearestEnemy(u, 78);
    const genNear = gen && !gen.generalDead && Math.hypot(gen.x-u.x, gen.z-u.z) < 70;
    if (!u.shattered && battleTime-u.routSince > 42 && u.morale > 42 && (!enemyNear || genNear) && alive > 5) {
      u.state = 'wavering'; u.hasDest = false;
      toast(`${u.name} rallies!`, u.side === playerSide ? 'good' : '');
    }
  }
}
function onRoad(x: number, z: number): boolean {
  return !!scenario.road?.some(r => distToSegment(x,z,r.x1,r.z1,r.x2,r.z2) < 5);
}
function terrainSpeedFactor(u: Unit, x: number, z: number): number {
  let f = 1;
  if (zoneAt(x,z,'mud')) f *= u.def.mounted ? .35 : .55;
  if (zoneAt(x,z,'marsh')) f *= u.def.mounted ? .42 : .62;
  if (onRoad(x,z) && !zoneAt(x,z,'mud') && !zoneAt(x,z,'marsh')) f *= 1.18;
  if (inWoods(x,z)) f *= u.def.mounted ? .58 : .74;
  if (inRiver(x,z)) f *= .4;
  if (zoneAt(x,z,'rough')) f *= .66;
  for (const ft of features) {
    if (ft.destroyed || (ft.def.kind!=='fence' && ft.def.kind!=='stakes')) continue;
    if (Math.abs(x-ft.def.x) < ft.def.w/2 && Math.abs(z-ft.def.z) < ft.def.d/2+2.5) { f *= .5; break; }
  }
  const slope = groundH(x + Math.sin(u.facing)*4, z - Math.cos(u.facing)*4) - groundH(x,z);
  if (slope > 1.2) f *= clamp(1 - slope*.09, .45, 1);
  else if (slope < -1.2) f *= 1.08;
  return f;
}

// ---- collision: oriented feature rects, tree trunks, soldier separation ----
const BLOCKING = new Set(['wall','building','tower','tent','supply','gate']);
function resolveFeatureCollision(m: {x:number;z:number}, radius: number, checkFeatures = true, checkTrees = true) {
  for (const f of checkFeatures ? features : []) {
    if (f.destroyed || !BLOCKING.has(f.def.kind)) continue;
    const dx = m.x - f.def.x, dz = m.z - f.def.z;
    if (Math.abs(dx) > f.def.w/2 + 3 || Math.abs(dz) > f.def.d/2 + 3) continue;
    const rot = f.def.rot || 0;
    const cos = Math.cos(-rot), sin = Math.sin(-rot);
    let lx = dx*cos - dz*sin, lz = dx*sin + dz*cos;
    const hx = f.def.w/2 + radius, hz = f.def.d/2 + radius;
    if (Math.abs(lx) < hx && Math.abs(lz) < hz) {
      const pushX = hx - Math.abs(lx), pushZ = hz - Math.abs(lz);
      if (pushX < pushZ) lx = Math.sign(lx || 1) * hx;
      else lz = Math.sign(lz || 1) * hz;
      const c2 = Math.cos(rot), s2 = Math.sin(rot);
      m.x = f.def.x + lx*c2 - lz*s2;
      m.z = f.def.z + lx*s2 + lz*c2;
    }
  }
  // tree trunks via static spatial hash (cell 4m)
  if (!checkTrees) return;
  const tcx = Math.floor(m.x/4), tcz = Math.floor(m.z/4);
  for (let gx = tcx-1; gx <= tcx+1; gx++) for (let gz = tcz-1; gz <= tcz+1; gz++) {
    const arr = treeGrid.get(gx+','+gz); if (!arr) continue;
    for (const t of arr) {
      if (t.fallT > 0) continue;
      const dx = m.x - t.x, dz = m.z - t.z;
      if (Math.abs(dx) > 1.6 || Math.abs(dz) > 1.6) continue;
      const d2 = dx*dx + dz*dz, rr = radius + .34*t.s;
      if (d2 < rr*rr && d2 > 0.0001) {
        const d = Math.sqrt(d2);
        m.x = t.x + dx/d*rr; m.z = t.z + dz/d*rr;
      }
    }
  }
}
function soldierRadius(u: Unit): number { return u.def.mounted ? .82 : .38; } // diameter < formation spacing (.82m files, 1.7m horse files)
function applySeparation(dt: number) {
  // spatial hash, cell 2.4m
  const cell = 2.4;
  const grid = new Map<number, Soldier[]>();
  const all: Soldier[] = [];
  for (const u of units) {
    if (u.state==='destroyed' || u.state==='escaped') continue;
    for (const m of u.men) {
      if (!m.alive) continue;
      all.push(m);
      const k = (Math.floor(m.x/cell)+200) * 1000 + (Math.floor(m.z/cell)+200);
      const arr = grid.get(k); if (arr) arr.push(m); else grid.set(k, [m]);
    }
  }
  const push = new Map<Soldier, {x:number;z:number}>();
  for (const m of all) {
    const cx = Math.floor(m.x/cell), cz = Math.floor(m.z/cell);
    const r1 = soldierRadius(m.unit);
    for (let gx = cx-1; gx <= cx+1; gx++) for (let gz = cz-1; gz <= cz+1; gz++) {
      const arr = grid.get((gx+200)*1000+(gz+200)); if (!arr) continue;
      for (const n of arr) {
        if (n === m || n.renderIdx <= m.renderIdx) continue;
        const dx = n.x-m.x, dz = n.z-m.z;
        const rr = r1 + soldierRadius(n.unit);
        const d2 = dx*dx+dz*dz;
        if (d2 >= rr*rr || d2 < 0.000001) continue;
        const d = Math.sqrt(d2), overlap = (rr-d) * .5;
        const ux = dx/d, uz = dz/d;
        const pm = push.get(m) || {x:0,z:0}; pm.x -= ux*overlap; pm.z -= uz*overlap; push.set(m, pm);
        const pn = push.get(n) || {x:0,z:0}; pn.x += ux*overlap; pn.z += uz*overlap; push.set(n, pn);
      }
    }
  }
  const maxPush = 2.6 * dt + .06;
  for (const [m, p] of push) {
    const len = Math.hypot(p.x, p.z);
    const scale = len > maxPush ? maxPush/len : 1;
    m.x += p.x*scale; m.z += p.z*scale;
    resolveFeatureCollision(m, soldierRadius(m.unit));
    m.y = groundH(m.x, m.z);
  }
  // unit footprint avoidance: formations shoulder each other aside instead
  // of passing through; enemy contact stops at melee distance.
  for (let i = 0; i < units.length; i++) for (let j = i+1; j < units.length; j++) {
    const a = units[i], b = units[j];
    if (a.state==='destroyed'||b.state==='destroyed'||a.state==='escaped'||b.state==='escaped') continue;
    if (!aliveMen(a) || !aliveMen(b)) continue;
    const dx = b.x-a.x, dz = b.z-a.z;
    const d = Math.hypot(dx,dz);
    const friendly = a.side === b.side;
    const minD = friendly
      ? Math.max(9, (unitWidth(a)+unitWidth(b))*.30)
      : 7.5;
    if (d < minD && d > .01) {
      const pushAmt = Math.min((minD-d)*.5, 3.2*dt + .05);
      const ux = dx/d, uz = dz/d;
      const aFree = a.state!=='routing', bFree = b.state!=='routing';
      if (friendly) {
        // passage of lines: shoulder laterally past each other (opposite
        // offsets) instead of deadlocking head-on; slight slowdown via
        // separation while files interleave
        const px = -uz, pz = ux;
        if (aFree) { a.x += px*pushAmt*1.15 - ux*pushAmt*.25; a.z += pz*pushAmt*1.15 - uz*pushAmt*.25; }
        if (bFree) { b.x -= px*pushAmt*1.15 + ux*pushAmt*.25; b.z -= pz*pushAmt*1.15 + uz*pushAmt*.25; }
      } else {
        if (aFree) { a.x -= ux*pushAmt; a.z -= uz*pushAmt; }
        if (bFree) { b.x += ux*pushAmt; b.z += uz*pushAmt; }
      }
    }
  }
  // gates can be forced by infantry at close quarters
  for (const f of features) {
    if (f.destroyed || f.def.kind !== 'gate') continue;
    const attackers = units.filter(u => u.state!=='routing' && u.state!=='destroyed' &&
      !u.def.mounted && !u.def.artillery && Math.hypot(u.x-f.def.x, u.z-f.def.z) < 15);
    if (attackers.length) {
      f.hp -= dt * 5 * attackers.length;
      if (rng() < dt*2) spawnParticles(f.def.x, groundH(f.def.x,f.def.z)+2.5, f.def.z, 3, 1, 3, 1.2, .9);
      if (f.hp <= 0) {
        f.destroyed = true; f.group.visible = false;
        spawnDebris(f.def.x, groundH(f.def.x,f.def.z)+2.5, f.def.z, 12, MAT.wood);
        toast('The gate is forced!', 'good');
      }
    }
  }
}
function updateUnitMovement(u: Unit, dt: number) {
  const alive = aliveMen(u);
  if (!alive || u.state === 'destroyed' || u.state === 'escaped') { u.speedNow = 0; return; }
  // --- ladders: infantry ordered beyond a wall climbs it
  if (!u.onWall && !u.def.mounted && !u.def.artillery && u.state !== 'routing') {
    const destZ = u.hasDest ? u.destZ : (u.target ? u.target.z : u.z);
    for (const f of features) {
      if (f.destroyed || f.def.kind !== 'wall' || (f.def.label||'').includes('Stone wall')) continue;
      const horiz = f.def.w > f.def.d;
      if (!horiz) continue;
      const nearFace = Math.abs(u.x - f.def.x) < f.def.w/2 && Math.abs(u.z - (f.def.z + f.def.d/2)) < 9 && u.z > f.def.z;
      const wantsBeyond = destZ < f.def.z - 4;
      if (nearFace && wantsBeyond && u.ladderT === 0) {
        u.ladderT = 0.0001; u.ladderX = u.x; u.ladderZ = f.def.z; u.climbed = 0;
        toast(`Ladders against the wall! ${u.name} climbs - one man every few seconds, defenseless.`,
          u.side===playerSide && !aiVsAi ? 'good' : 'bad');
        if (worldGroup) {
          const lad = new THREE.Group();
          for (const off of [-.55,.55]) {
            const rail = new THREE.Mesh(new THREE.BoxGeometry(.16,7.4,.16), MAT.woodDark);
            rail.position.set(off, 3.4, 0); lad.add(rail);
          }
          for (let i = 0; i < 9; i++) {
            const rung = new THREE.Mesh(new THREE.BoxGeometry(1.25,.13,.13), MAT.wood);
            rung.position.set(0, .6+i*.78, 0); lad.add(rung);
          }
          lad.position.set(u.x, groundH(u.x, f.def.z+f.def.d/2+1.6), f.def.z + f.def.d/2 + 1.6);
          lad.rotation.x = -.28;
          worldGroup.add(lad);
        }
      }
    }
  }
  if (u.ladderT > 0 && !u.onWall) {
    u.ladderT += dt;
    u.speedNow = 0;
    const menAlive = u.men.filter(m => m.alive);
    const shouldBeUp = Math.min(menAlive.length, Math.floor(u.ladderT / 1.4));
    menAlive.forEach((m, i) => {
      if (i < shouldBeUp) {
        const slot = formationSlots(u)[m.slotIdx] || {x:0,z:0};
        m.x = u.ladderX + slot.x*.55; m.z = u.ladderZ + slot.z*.4;
        m.y = groundH(m.x,m.z) + WALL_H;
      } else if (i === shouldBeUp) {
        const frac = (u.ladderT % 1.4) / 1.4;
        m.x = u.ladderX; m.z = u.ladderZ + 4.2 - frac*4.2;
        m.y = groundH(m.x,m.z) + WALL_H * frac;
      }
    });
    u.climbed = shouldBeUp;
    if (shouldBeUp >= Math.max(8, menAlive.length * .62)) {
      u.onWall = true; u.wallBlend = 1; u.ladderT = 0; u.x = u.ladderX; u.z = u.ladderZ;
      if (!u.wallSeg) u.wallSeg = segmentAt(wallSegments, u.x, u.z, 30)?.id ?? null;
      u.hasDest = false; u.order = 'idle';
      toast(`${u.name} is on the wall walk!`, u.side===playerSide && !aiVsAi ? 'good' : 'bad');
    }
    return;
  }
  // wall-walk path: stairs up, along segments, stairs down
  u.wallBlend = clamp(u.wallBlend + ((u.onWall ? 1 : 0) - u.wallBlend) * Math.min(1, dt*1.6), 0, 1);
  if (u.wallPath.length && u.state !== 'routing') {
    const wp = u.wallPath[0];
    const d = Math.hypot(wp.x-u.x, wp.z-u.z);
    if (d < 2.4) {
      u.wallPath.shift();
      u.onWall = wp.onWall;
      if (!u.wallPath.length) {
        u.order = 'idle';
        if (u.onWall && u.destFacing !== null) u.facing = u.destFacing;
      }
    } else {
      const wantFacing = Math.atan2(wp.x-u.x, -(wp.z-u.z));
      u.facing += clamp(angDiff(wantFacing, u.facing), -dt*1.6, dt*1.6);
      const speed = u.def.speed * (u.run ? 1.5 : 1) * (wp.onWall ? .92 : 1);
      u.x += (wp.x-u.x)/d * Math.min(d, speed*dt);
      u.z += (wp.z-u.z)/d * Math.min(d, speed*dt);
      u.speedNow = lerp(u.speedNow, speed, .2);
      u.onWall = wp.onWall || u.wallBlend > .5;
    }
    return;
  }
  // on-wall units ordered along the walk stay at wall z
  if (u.onWall && u.hasDest) { u.destZ = u.z; }
  let tx = u.x, tz = u.z, wantMove = false, wantRun = u.run;
  if (u.state === 'routing') {
    const homeNorthA = ['rovine','vaslui','calugareni','plevna'].includes(scenario.id);
    const exitZ = u.side === 'a' ? (homeNorthA ? -175 : 175)
      : (scenario.id==='posada' || scenario.id==='sarmizegetusa' || scenario.id==='targoviste' || homeNorthA ? (homeNorthA ? 175 : -175) : -175);
    tx = u.x * .55; tz = exitZ; wantMove = true; wantRun = true;
    if (Math.abs(u.z) > 168) { u.state = 'escaped'; if (u.banner) u.banner.visible = false; return; }
  } else if (u.order === 'attack' || u.order === 'melee') {
    const t = u.target;
    if (!t || t.state === 'destroyed' || t.state === 'escaped') { haltUnit(u); }
    else {
      const d = Math.hypot(t.x-u.x, t.z-u.z);
      // melee stop distance is centre-to-centre; front ranks sit near the
      // centre, so 11m left an 11m no-contact gap (Ian Hastings stall)
      let stopAt = 4.5;
      if (u.order === 'attack' && u.def.missile) stopAt = WEAPONS[u.def.missile].range * .8;
      else if (u.order === 'attack' && u.def.artillery) stopAt = ARTILLERY[u.def.artillery].range * .75;
      else if (u.def.mounted) stopAt = 5;
      if (d > stopAt) { tx = t.x; tz = t.z; wantMove = true;
        if (u.order === 'melee' && (u.def.mounted ? d < 85 : d < 34)) wantRun = true; }
      else {
        const wantFacing = Math.atan2(t.x-u.x, -(t.z-u.z));
        u.facing += clamp(angDiff(wantFacing, u.facing), -dt*1.4, dt*1.4);
      }
    }
  } else if (u.hasDest) {
    const d = Math.hypot(u.destX-u.x, u.destZ-u.z);
    if (d < 2.2) {
      u.hasDest = false; u.order = 'idle';
      if (u.destFacing !== null) u.facing = u.destFacing;
    } else { tx = u.destX; tz = u.destZ; wantMove = true; }
  }
  if (wantMove) {
    const wantFacing = Math.atan2(tx-u.x, -(tz-u.z));
    const turnRate = u.def.mounted ? 1.5 : 1.05;
    u.facing += clamp(angDiff(wantFacing, u.facing), -dt*turnRate, dt*turnRate);
    const aligned = Math.abs(angDiff(wantFacing, u.facing)) < .85;
    let speed = u.def.speed * (wantRun ? (u.def.mounted ? 1.62 : 1.95) : 1);
    if (u.formation === 'square' || u.formation === 'shieldwall' || u.formation === 'testudo') speed *= .52;
    if (u.formation === 'schiltron') speed *= .45;
    if (u.formation === 'column') speed *= 1.12;
    if (u.def.artillery) speed = Math.min(speed, 1.5);
    speed *= terrainSpeedFactor(u, u.x, u.z);
    { const tm = traitMods(u.side).terrainMult || 1;
      if (tm !== 1) speed *= 1; // terrain trait applied inside factor via speedMult below
      speed *= (traitMods(u.side).speedMult || 1); }
    if (u.dismounted) speed = Math.min(speed, 1.9);
    speed *= clamp(1 - u.fatigue*.0035, .62, 1);
    if (!aligned) speed *= .3;
    const d = Math.hypot(tx-u.x, tz-u.z);
    const step = Math.min(d, speed*dt);
    if (d > .01) {
      u.x += (tx-u.x)/d * step; u.z += (tz-u.z)/d * step;
    }
    u.speedNow = lerp(u.speedNow, speed, .18);
    u.fatigue = clamp(u.fatigue + dt * (wantRun ? (u.def.mounted ? 1.05 : .8) : .16) * (zoneAt(u.x,u.z,'mud') ? 2.4 : zoneAt(u.x,u.z,'marsh') ? 1.7 : onRoad(u.x,u.z) ? .7 : 1), 0, 100);
    if (u.def.mounted && u.speedNow > 4.4 && rng() < dt*7)
      spawnParticles(u.x, groundH(u.x,u.z)+.6, u.z, 2, 1, unitWidth(u)*.3, .8, 1.6);
  } else {
    u.speedNow = lerp(u.speedNow, 0, .2);
    if (u.speedNow < .25) { if (!u.stillSince) u.stillSince = battleTime; } else u.stillSince = 0;
    u.fatigue = clamp(u.fatigue - dt * (u.engaged ? .12 : 1.05), 0, 100);
    if (u.destFacing !== null && !u.hasDest) {
      u.facing += clamp(angDiff(u.destFacing, u.facing), -dt*1.2, dt*1.2);
    }
  }
  u.x = clamp(u.x, -232, 232); u.z = clamp(u.z, -172, 172);
  const nearBlocking = features.some(f => !f.destroyed && BLOCKING.has(f.def.kind) &&
    Math.abs(u.x-f.def.x) < f.def.w/2 + 26 && Math.abs(u.z-f.def.z) < f.def.d/2 + 26);
  const nearTrees = scenario.zones.some(zn => zn.kind==='woods' &&
      Math.hypot(u.x-zn.x, u.z-zn.z) < zn.r + 24) ||
    features.some(f => f.def.kind==='woods' && Math.abs(u.x-f.def.x) < f.def.w/2+24 && Math.abs(u.z-f.def.z) < f.def.d/2+24);
  if (nearBlocking) resolveFeatureCollision(u, 2.2, true, false);
  // soldiers to slots
  const slots = formationSlots(u);
  const aliveMenList = u.men.filter(m => m.alive);
  // stable slot assignment: when formation shape/count changes, each man
  // takes the nearest free slot instead of reshuffling by list index
  const assignKey = u.slotsKey + '|' + aliveMenList.length;
  if ((u as any)._assignKey !== assignKey) {
    (u as any)._assignKey = assignKey;
    const free = new Set(slots.map((_, i) => i));
    const cosF = Math.cos(-u.facing), sinF = Math.sin(-u.facing);
    const order = [...aliveMenList].sort((a,b) =>
      Math.hypot(a.x-u.x, a.z-u.z) - Math.hypot(b.x-u.x, b.z-u.z));
    for (const m of order) {
      const dx = m.x-u.x, dz = m.z-u.z;
      const lx = dx*cosF - dz*sinF, lz = dx*sinF + dz*cosF;
      let best = -1, bestD = 1e9;
      for (const i of free) {
        const d = (slots[i].x-lx)**2 + (slots[i].z-lz)**2;
        if (d < bestD) { bestD = d; best = i; }
      }
      if (best >= 0) { m.slotIdx = best; free.delete(best); }
    }
  }
  aliveMenList.forEach((m) => {
    const s = slots[m.slotIdx] || slots[0] || {x:0,z:0};
    m.slotX = s.x; m.slotZ = s.z;
    const w = slotWorld(u, s);
    const dx = w.x-m.x, dz = w.z-m.z, d = Math.hypot(dx,dz);
    const maxStep = (u.def.speed * (wantRun?1.95:1.35) + d*.55) * dt;
    if (d > .03) { const st = Math.min(d, maxStep); m.x += dx/d*st; m.z += dz/d*st; }
    if (nearBlocking || nearTrees) resolveFeatureCollision(m, u.def.mounted ? .75 : .5, nearBlocking, nearTrees);
    m.y = groundH(m.x, m.z) + WALL_H * u.wallBlend;
  });
  // guns follow battery slots
  if (u.def.artillery) {
    const art = ARTILLERY[u.def.artillery];
    u.guns.forEach((gun, gi) => {
      const local = { x: (gi-(art.guns-1)/2)*9, z: 0 };
      const w = slotWorld(u, local);
      if (gun.x === 0 && gun.z === 0) { gun.x = w.x; gun.z = w.z; }
      const gdx = w.x-gun.x, gdz = w.z-gun.z, gd = Math.hypot(gdx,gdz);
      const maxStep = 2.1 * dt + gd * dt * .8;
      if (gd > .02) { const st = Math.min(gd, maxStep); gun.x += gdx/gd*st; gun.z += gdz/gd*st; }
      resolveFeatureCollision(gun, 1.25);
      gun.recoil = Math.max(0, gun.recoil - dt*1.5);
      const back = gun.recoil * 1.15;
      gun.group.position.set(gun.x - Math.sin(u.facing)*back, groundH(gun.x,gun.z), gun.z + Math.cos(u.facing)*back);
      gun.group.rotation.y = -u.facing;
      gun.group.visible = aliveMen(u) > 2 && unitVisible(u);
    });
  }
  if (u.banner) {
    const back = slotWorld(u, { x: 0, z: u.def.mounted ? 2 : 3.2 });
    u.banner.position.set(back.x, groundH(back.x,back.z) + (u.def.mounted?1.2:0), back.z);
    u.banner.rotation.y = -u.facing + Math.sin(battleTime*2.2+u.id)*.12;
    const own = u.side === playerSide && !aiVsAi;
    u.banner.visible = flagMode !== 'off' && aliveMen(u) > 0 && unitVisible(u);
    // flags grow as the camera pulls back so they stay readable at battle
    // zoom, and shrink zoomed in so they do not swamp the men
    const zoomScale = clamp(cam.dist / 150, .72, 1.85);
    const baseScale = (own ? 1.55 : 1.2) * (flagMode === 'subtle' ? .68 : 1);
    u.banner.scale.setScalar(baseScale * zoomScale);
    const cloth = u.banner.getObjectByName('cloth') as THREE.Mesh | undefined;
    if (cloth) {
      cloth.rotation.y = Math.sin(battleTime*3.1+u.id*2)*.28;
      // morale on the flag: wavering pulses, routing droops and flashes red
      const flash = u.state==='wavering' ? 1 + Math.sin(battleTime*5)*.12 : 1;
      cloth.scale.set(flash, flash, 1);
      cloth.rotation.z = u.state==='routing' ? -.5 : 0;
      const mat = cloth.material as THREE.MeshStandardMaterial;
      if (u.state==='routing' && u.shattered) {
        // shattered: stays white and dim, no flash - they are done
        mat.emissive.set(0xffffff); mat.emissiveIntensity = .45;
      } else if (u.state==='routing') {
        // Total War routing tell: flag flashes white at ~2Hz, both sides
        const on = Math.floor(battleTime*2 + u.id*.37) % 2 === 0;
        mat.emissiveMap = null; // white flash overlays the faction flag
        mat.emissive.set(0xffffff); mat.emissiveIntensity = on ? 1.15 : 0;
      } else if (u.state==='wavering') {
        // wavering: slower amber pulse, distinct from routing white
        mat.emissive.set(0xffb03a);
        mat.emissiveIntensity = .3 + (Math.sin(battleTime*5)*.5+.5)*.45;
      }
      else if (own) { mat.emissiveMap = mat.map; mat.emissive.set(0xffffff);
        mat.emissiveIntensity = .32; }
      else { mat.emissiveMap = null; mat.emissiveIntensity = 0; }
    }
    const outline = u.banner.getObjectByName('flagOutline');
    if (outline) outline.visible = flagMode === 'obvious';
    const pennant = u.banner.getObjectByName('pennant') as THREE.Mesh | undefined;
    if (pennant) (pennant.material as THREE.MeshBasicMaterial).color.set(
      u.state==='routing' ? (u.shattered || Math.floor(battleTime*2 + u.id*.37) % 2 === 0
        ? 0xffffff : (u.side==='a' ? scenario.colorA : scenario.colorB))
      : u.meleeMode && u.def.missile ? 0xe4572e : (u.side==='a' ? scenario.colorA : scenario.colorB));
  }
}
function updateFire(u: Unit, dt: number) {
  if (u.order === 'melee') { u.reload -= dt; return; } // melee mode: close, don't stop to fire
  u.reload -= dt;
  u.chargeCd -= dt;
  if (u.state === 'routing' || u.state === 'destroyed' || !u.awake) return;
  if (!u.fireAtWill || u.ammo <= 0 || u.reload > 0) return;
  if (u.formation === 'square' && u.def.missile) { /* square can still fire, fewer shooters via frac */ }
  let target: Unit | null = null;
  if (u.def.artillery) {
    const art = ARTILLERY[u.def.artillery];
    if (u.target && u.target.state !== 'destroyed' &&
        Math.hypot(u.target.x-u.x, u.target.z-u.z) < art.range) target = u.target;
    else {
      let bestScore = 0;
      for (const e of units) {
        if (e.side===u.side || e.state==='destroyed' || e.state==='escaped' || (e.hidden&&!e.revealed)) continue;
        const d = Math.hypot(e.x-u.x, e.z-u.z);
        if (d > art.range || d < 26) continue;
        const score = aliveMen(e) / (1 + d/160) * (e.formation==='square' ? 1.5 : 1);
        if (score > bestScore) { bestScore = score; target = e; }
      }
    }
    if (target && u.speedNow < .5 && battleTime - u.stillSince > 5) { // unlimber/settle time
      const t = target;
      u.guns.forEach((gun, gi) => gunQueue.push({ at: battleTime + gi*.45, unit: u, gun, target: t }));
      u.ammo--; u.reload = art.reload * (1+u.fatigue*.005) * (.92+rng()*.16);
      u.lastFiredAt = battleTime;
    }
    return;
  }
  if (!u.def.missile) return;
  const w = WEAPONS[u.def.missile];
  const vis = visibilityRange();
  if (u.target && (u.order==='attack') && u.target.state!=='destroyed') target = u.target;
  else target = nearestEnemy(u, Math.min(w.range*1.2, vis));
  if (!target) return;
  const d = Math.hypot(target.x-u.x, target.z-u.z);
  const heightRange = w.range * clamp(1 + (groundH(u.x,u.z)+(u.onWall?WALL_H:0)-groundH(target.x,target.z)-(target.onWall?WALL_H:0))*.008, .85, 1.2);
  if (d > heightRange || d > vis) return;
  // hold volley to effective range (high-confidence automation; state word shows it)
  if (w.smoke > 0 && d > heightRange * .82 && !(u.order === 'attack' && u.target === target)) return;
  const ang = Math.abs(angDiff(Math.atan2(target.x-u.x, -(target.z-u.z)), u.facing));
  if (ang > 1.15 && u.formation !== 'square') return;
  if (w.arc < .4 && !hasLOS(u.x,u.z,target.x,target.z)) return;
  if (u.speedNow > 1.1 && u.formation !== 'loose' && !u.def.mounted) return;
  fireVolley(u, target);
}
function updateMeleeAndCharges(dt: number) {
  for (const u of units) u.engaged = false;
  for (let i = 0; i < units.length; i++) for (let j = i+1; j < units.length; j++) {
    const a = units[i], b = units[j];
    if (a.side === b.side) continue;
    if (a.state==='destroyed'||b.state==='destroyed'||a.state==='escaped'||b.state==='escaped') continue;
    const d = Math.hypot(a.x-b.x, a.z-b.z);
    if (d > 30) continue;
    // soldier contact sample
    // contact by footprint edge distance, not just sampled men: wide lines
    // fighting at their ends and surrounded units must engage
    const edge = d - (Math.min(unitWidth(a), 26) + Math.min(unitWidth(b), 26)) * .28;
    let contact = d < 13 || edge < 5;
    if (!contact) {
      const aMen = a.men.filter(m => m.alive), bMen = b.men.filter(m => m.alive);
      outer: for (let mi = 0; mi < aMen.length; mi += 2) { const m = aMen[mi];
        for (let ni = 0; ni < bMen.length; ni += 2) { const n = bMen[ni];
          if (Math.abs(m.x-n.x) < 3.4 && Math.abs(m.z-n.z) < 3.4) { contact = true; break outer; } } }
    }
    if (!contact) continue;
    a.engaged = b.engaged = true;
    if (scenario.id === 'targoviste') alarm = Math.min(100, alarm + dt*7);
    // charges
    for (const [cav, def] of [[a,b],[b,a]] as [Unit,Unit][]) {
      if (cav.def.mounted && cav.speedNow > 3.1 && cav.chargeCd <= 0 && def.state !== 'routing') {
        cav.chargeCd = 16; stats.charges++;
        const ang = Math.abs(angDiff(Math.atan2(cav.x-def.x, -(cav.z-def.z)), def.facing));
        const flank = ang > 1.25;
        const inWoodsOrMarsh = inWoods(def.x,def.z) || zoneAt(def.x,def.z,'marsh') || inWoods(cav.x,cav.z) || zoneAt(cav.x,cav.z,'marsh');
        // braced spears: stationary spear infantry facing the charge
        const bracedSpears = !def.def.mounted && def.def.weapon==='spear' && ang < .7 && (def.speedNow < .55 || effectiveFormation(def)==='schiltron');
        // stakes in front of defender
        const onStakes = features.some(f => !f.destroyed && f.def.kind==='stakes' &&
          Math.abs(def.x-f.def.x) < f.def.w/2+6 && Math.abs(def.z-f.def.z) < f.def.d/2+9) && ang < 1.0;
        const heightDrop = groundH(cav.x,cav.z) - groundH(def.x,def.z);
        let chargeScale = clamp(cav.def.charge/1.25, .55, 1.6) * (traitMods(cav.side).chargeMult || 1);       // def.charge wired
        if (cav.formation === 'wedge') chargeScale *= 1.3;              // wedge mass
        chargeScale *= clamp(1 + heightDrop*.03, .55, 1.5);             // downhill/uphill
        if (bracedSpears) chargeScale *= .2;
        if (onStakes) chargeScale *= .1;
        const impact = chargeImpact({
          cavMen: aliveMen(cav), speed: cav.speedNow*1.85 * (inWoodsOrMarsh ? .45 : 1) * chargeScale,
          defenderMen: aliveMen(def), square: effectiveFormation(def)==='square' || effectiveFormation(def)==='shieldwall' || effectiveFormation(def)==='schiltron',
          flank, volleyAtPointBlank: battleTime - def.lastFiredAt < 5,
          defenderQuality: def.def.quality * (def.def.armor+.55),
        });
        const defCas = Math.round(impact.casualties * (0.75+rng()*.5));
        let cavCas = Math.round(impact.cavCasualties * (0.75+rng()*.5));
        if (bracedSpears) cavCas += Math.round(aliveMen(cav)*.16);
        if (onStakes) cavCas += Math.round(aliveMen(cav)*.22);
        if (bracedSpears || onStakes) toast(`${cav.name} breaks on ${onStakes?'the stakes':'braced spears'}: ${cavCas} horsemen down!`,
          cav.side===playerSide && !aiVsAi ? 'bad' : 'good');
        applyCasualties(def, defCas, cav); applyCasualties(cav, cavCas, def);
        def.morale -= impact.moraleShock;
        cav.speedNow *= .3; cav.hasDest = false; cav.order = 'melee'; cav.target = def;
        spawnParticles(def.x, groundH(def.x,def.z)+1, def.z, 16, 1, 5, 1.6, 1.8);
        audio.thud(.8);
        if (defCas >= 6) toast(`${cav.name} charges ${def.name}${flank?' in the flank':''}: ${defCas} down!`,
          def.side===playerSide && !aiVsAi ? 'bad' : 'good');
      }
    }
    // melee grind
    for (const [u, e] of [[a,b],[b,a]] as [Unit,Unit][]) {
      const men = aliveMen(u), emen = aliveMen(e);
      if (!men || !emen) continue;
      let power = u.def.melee * u.def.quality * (traitMods(u.side).meleeMult || 1) * (u.dismounted ? .9 : 1) * (1-u.fatigue*.004) * (u.state==='routing' ? .35 : 1);
      if (u.def.mounted && effectiveFormation(e)==='square') power *= .45;
      if (effectiveFormation(e)==='shieldwall' || effectiveFormation(e)==='testudo') power *= .72;
      // flank / rear melee multiplier
      const eAng = Math.abs(angDiff(Math.atan2(u.x-e.x, -(u.z-e.z)), e.facing));
      if (eAng > 2.35) power *= 1.7; else if (eAng > 1.25) power *= 1.35;
      // height melee: +2%/m above defender, cap +25%
      power *= clamp(1 + (groundH(u.x,u.z)+(u.onWall?WALL_H:0)-groundH(e.x,e.z)-(e.onWall?WALL_H:0))*.02, .78, 1.25);
      if (u.ladderT > 0) power *= .2; // climbers defenseless
      // spears vs mounted / vs infantry
      if (!u.def.mounted && u.def.weapon==='spear') power *= e.def.mounted ? 1.6 : .9;
      if (u.formation==='loose') power *= .75;
      if (zoneAt(u.x,u.z,'marsh')) power *= u.def.mounted ? .65 : .8;
      if (zoneAt(u.x,u.z,'mud')) power *= u.def.mounted ? .55 : .78; // armored men flounder
      if (effectiveFormation(u)==='schiltron' && e.def.mounted) power *= 1.25;
      if (inRiver(u.x,u.z)) power *= .7;
      power *= (1 - e.def.armor*.42*(1-(u.def.ap||0))); // armor-piercing (falx ap .65)
      const rate = Math.min(men, 34) * .0082 * power * clamp(emen/Math.max(12,men), .55, 1.5);
      u.casAcc += rate * dt * (0.8+rng()*.4);
      if (u.casAcc >= 1) {
        const n = Math.floor(u.casAcc); u.casAcc -= n;
        applyCasualties(e, n, u);
      }
      u.fatigue = clamp(u.fatigue + dt*1.7, 0, 100);
      // push
      const push = dt * .55 * clamp(men/Math.max(14,emen), .5, 1.7);
      const dx = e.x-u.x, dz = e.z-u.z, dd = Math.hypot(dx,dz)||1;
      if (e.state !== 'routing' && !e.def.artillery) { e.x += dx/dd*push; e.z += dz/dd*push; }
    }
  }
}
function applyCasualties(u: Unit, n: number, by: Unit | null) {
  const alive = u.men.filter(m => m.alive);
  // front ranks die first: sort by distance to enemy-ish (use facing)
  alive.sort((p,q) => (p.slotZ - q.slotZ));
  for (let i = 0; i < Math.min(n, alive.length); i++) {
    killSoldier(alive[Math.floor(rng()*Math.min(alive.length, Math.max(6, alive.length*.6)))], by);
  }
}

// ============================================================ AI
function aiControlled(u: Unit): boolean { return aiVsAi || u.side !== playerSide; }
function updateAI(u: Unit, dt: number) {
  if (!aiControlled(u) || u.state==='routing' || u.state==='destroyed' || u.state==='escaped') return;
  u.aiTimer -= dt;
  if (u.aiTimer > 0) return;
  const react = aiVsAi || u.side===playerSide ? 1 : difficulty==='hard' ? .55 : difficulty==='easy' ? 1.7 : 1;
  u.aiTimer = (0.85 + rng()*.5) * react;
  if (!u.awake) {
    if (alarm > 22 + (u.id%5)*9) { u.awake = true; if (u.side!==playerSide) toast(`${u.name} wakes and forms up!`, 'bad'); }
    else return;
  }
  const enemy = nearestEnemy(u, 900);
  if (!enemy) return;
  const dEnemy = Math.hypot(enemy.x-u.x, enemy.z-u.z);
  const obj = scenario.objective;
  // ambush: wait hidden, spring when enemy close
  if (u.plan === 'ambush' && u.hidden && !u.revealed) {
    if (dEnemy < 92 || ambushSprung) {
      u.revealed = true; ambushSprung = true;
      toast(`${u.name} springs the ambush!`, u.side===playerSide ? 'good' : 'bad');
      if (u.def.missile) orderAttack(u, enemy, false, true);
      else orderAttack(u, enemy, true, true);
    }
    return;
  }
  // artillery handled by fire control; just choose ammo
  if (u.def.artillery) {
    const art = ARTILLERY[u.def.artillery];
    u.artilleryMode = art.canisterRange && dEnemy < art.canisterRange*.92 ? 'canister' : 'round';
    if (u.plan==='assault' && obj.x!==undefined && dEnemy > art.range*.8) orderMove(u, u.x, u.z - 40*(u.side==='a'?1:-1), null, 0, true);
    return;
  }
  // square vs cavalry (1700s infantry)
  if (!u.def.mounted && u.def.formations.includes('square')) {
    const cav = units.find(e => e.side!==u.side && e.def.mounted && e.state!=='routing' &&
      e.state!=='destroyed' && Math.hypot(e.x-u.x,e.z-u.z) < 88);
    if (cav && u.formation !== 'square') { setFormation(u,'square'); haltUnit(u); return; }
    if (!cav && u.formation === 'square' && dEnemy > 60) setFormation(u,'line');
  }
  // testudo/shieldwall under missile fire while advancing (Romans / shield infantry)
  if (u.def.formations.includes('testudo')) {
    const archers = units.some(e => e.side!==u.side && e.def.missile && e.state!=='destroyed' &&
      Math.hypot(e.x-u.x,e.z-u.z) < 175);
    setFormation(u, archers && dEnemy > 42 ? 'testudo' : 'line');
  }
  const dirToEnemy = Math.sign(enemy.z - u.z) || (u.side === 'a' ? -1 : 1);
  switch (u.plan) {
    case 'wall': {
      if (u.def.missile) { u.target = enemy; u.order = 'attack'; }
      else if (dEnemy < 40) orderAttack(u, enemy, true, true);
      // shift along the wall walk toward ladder climbers / nearest threat sector
      const climber = units.find(e => e.side !== u.side && (e.ladderT > 0 || e.onWall) &&
        e.state !== 'destroyed');
      if (climber && Math.abs(climber.x - u.x) > 26) orderMove(u, clamp(climber.x, -105, 105), u.z, null, 0, true);
      return;
    }
    case 'ladder': {
      if (u.onWall) { orderAttack(u, enemy, true, true); return; }
      // head for wall face below objective, ladders trigger on arrival
      const wx = clamp(u.x, -100, 100);
      const wall = features.find(f => f.def.kind==='wall' && !f.destroyed && Math.abs(f.def.z+70)<3) ||
                   features.find(f => f.def.kind==='wall' && !f.destroyed);
      const wz = wall ? wall.def.z : -70;
      orderMove(u, wx, wz - 16, 0, 0, true); u.run = dEnemy < 120;
      return;
    }
    case 'hold': case 'defend': {
      // defender reserve mans the wall segment nearest a climber (graph AI)
      const climber2 = units.find(e => e.side !== u.side && e.ladderT > 0 && e.state !== 'destroyed');
      if (climber2 && !u.onWall && !u.def.mounted && !u.def.artillery && wallSegments.length) {
        const seg2 = segmentAt(wallSegments, climber2.ladderX, climber2.ladderZ, 40);
        if (seg2 && !wallOccupant(seg2.id, u)) { orderToWall(u, seg2, true); return; }
      }
      if (dEnemy < 46 && !u.def.missile) orderAttack(u, enemy, true, true);
      else if (u.def.missile && dEnemy < WEAPONS[u.def.missile].range) { u.target = enemy; u.order='attack'; }
      return;
    }
    case 'column': {
      // march south down the pass road, fight if blocked close
      if (dEnemy < 34 && enemy.revealed) { orderAttack(u, enemy, !u.def.missile, true); return; }
      const exitDir = Math.sign((obj.z ?? -150) - u.z) || -1;
      orderMove(u, clamp(u.x*.4,-8,8), clamp(u.z + exitDir*55, -158, 158), exitDir < 0 ? 0 : Math.PI, 0, true);
      u.run = ambushSprung;
      return;
    }
    case 'escape': {
      orderMove(u, obj.x ?? 0, obj.z ?? -162, (obj.z ?? -162) < u.z ? 0 : Math.PI, 0, true); u.run = true;
      return;
    }
    case 'raid': {
      const sultan = generalOf(u.side==='a'?'b':'a');
      if (alarm > 72 || sultanTentStruck) { orderMove(u, u.x*.6, 168, Math.PI, 0, true); u.run = true; return; }
      if (sultan && Math.hypot(sultan.x-u.x,sultan.z-u.z) < 58) { orderAttack(u, sultan, true, true); u.run = true; return; }
      orderMove(u, 24 + (u.id%3-1)*22, -88, 0, 0, true); u.run = alarm > 30;
      return;
    }
    case 'decoy': {
      if (battleTime < decoyActiveUntil + 40 && dEnemy > 95) { orderMove(u, 0, 6, Math.PI, 0, true); }
      else { orderMove(u, 0, -96, 0, 0, true); u.run = dEnemy < 80; }
      return;
    }
    case 'screen': case 'skirmish': {
      const cavThreat = units.find(e => e.side!==u.side && e.def.mounted && e.state!=='routing' &&
        Math.hypot(e.x-u.x,e.z-u.z) < 74);
      if (cavThreat) { orderMove(u, u.x, u.z - dirToEnemy*46, null, 0, true); u.run = true; return; }
      if (u.def.missile) {
        const want = WEAPONS[u.def.missile].range * .72;
        if (dEnemy > want + 14) orderAttack(u, enemy, false, true);
        else if (dEnemy < want*.55) orderMove(u, u.x, u.z - dirToEnemy*30, null, 0, true);
        else { haltUnit(u); u.facing = Math.atan2(enemy.x-u.x, -(enemy.z-u.z)); }
      } else if (dEnemy < 60) orderAttack(u, enemy, true, true);
      return;
    }
    case 'flank': {
      if (!u.def.mounted) { orderAttack(u, enemy, !u.def.missile, true); return; }
      // pick exposed target: artillery, light troops, routers, flank of line
      let target: Unit | null = null, best = -1;
      for (const e of units) {
        if (e.side===u.side || e.state==='destroyed' || e.state==='escaped' || (e.hidden&&!e.revealed)) continue;
        const d = Math.hypot(e.x-u.x,e.z-u.z);
        let score = 220 - d;
        if (e.def.artillery) score += 130;
        if (e.state==='routing') score += 110;
        if (e.formation==='loose') score += 60;
        if (e.formation==='square') score -= 220;
        const ang = Math.abs(angDiff(Math.atan2(u.x-e.x, -(u.z-e.z)), e.facing));
        if (ang > 1.25) score += 80;
        if (score > best) { best = score; target = e; }
      }
      if (!target) return;
      const td = Math.hypot(target.x-u.x, target.z-u.z);
      if (td < 95 || u.committed) { u.committed = true; orderAttack(u, target, true, true); u.run = true; }
      else {
        const sideX = target.x + (u.x < target.x ? -95 : 95);
        orderMove(u, sideX, target.z - dirToEnemy*10, null, 0, true); u.run = td < 170;
      }
      return;
    }
    case 'reserve': {
      const friendsEngaged = units.some(f => f.side===u.side && f.engaged);
      const myStrength = sideStrength(u.side), foeStrength = sideStrength(u.side==='a'?'b':'a');
      const losing = myStrength.fighting < foeStrength.fighting * .82;
      if (u.def.general) {
        // stay behind the line, near wavering troops
        const wavering = units.filter(f => f.side===u.side && f.state==='wavering')
          .sort((p,q) => p.morale-q.morale)[0];
        if (wavering) orderMove(u, wavering.x, wavering.z - dirToEnemy*26, null, 0, true);
        else if (dEnemy < 55) orderMove(u, u.x, u.z - dirToEnemy*40, null, 0, true);
        return;
      }
      if (friendsEngaged || losing || dEnemy < 85) { u.committed = true; orderAttack(u, enemy, !u.def.missile, true); u.run = !!u.def.mounted; }
      return;
    }
    case 'counterattack': {
      if (dEnemy < 78 || units.some(f => f.side===u.side && f.engaged)) {
        orderAttack(u, enemy, true, true); u.run = true;
      }
      return;
    }
    case 'assault': {
      if (obj.x !== undefined && obj.z !== undefined &&
          Math.hypot(obj.x-u.x, obj.z-u.z) > (obj.r||30)*.7 && dEnemy > 52) {
        orderMove(u, obj.x + (u.id%5-2)*16, obj.z + 14, null, 0, true); u.run = dEnemy < 130;
      } else orderAttack(u, enemy, (!u.def.missile && !u.def.artillery) || dEnemy < 42, true);
      return;
    }
    default: { // advance
      // Vaslui deception: Ottomans first march on decoy signals
      if (scenario.id==='vaslui' && u.side==='b' && battleTime < decoyActiveUntil) {
        const decoy = units.find(f => f.tag==='decoy' && f.state!=='destroyed');
        if (decoy && Math.hypot(decoy.x-u.x,decoy.z-u.z) > 70) {
          orderMove(u, decoy.x + (u.id%5-2)*18, decoy.z - 30, null, 0, true); return;
        }
      }
      if (u.def.missile && !u.def.mounted) {
        const want = WEAPONS[u.def.missile].range * (u.def.missile==='rifle1877' ? .52 : .64);
        if (dEnemy > want + 10) { orderAttack(u, enemy, false, true); u.run = false; }
        else { haltUnit(u); u.facing = Math.atan2(enemy.x-u.x, -(enemy.z-u.z)); }
      } else if (u.def.mounted) {
        if (dEnemy < 105) { orderAttack(u, enemy, true, true); u.run = true; }
        else orderMove(u, enemy.x + (u.x<enemy.x?-55:55), enemy.z, null, 0, true);
      } else {
        orderAttack(u, enemy, true, true);
        u.run = dEnemy < 58;
      }
    }
  }
}

// ============================================================ objectives

function updateBoxOverlay() {
  if (!showBoxes) { if (boxGroup) boxGroup.visible = false; return; }
  if (!boxGroup) { boxGroup = new THREE.Group(); scene.add(boxGroup); }
  boxGroup.visible = true;
  while (boxGroup.children.length) {
    const c = boxGroup.children[0] as THREE.Line;
    boxGroup.remove(c); c.geometry?.dispose();
  }
  const matA = new THREE.LineBasicMaterial({ color: 0xffd34d });
  const matB = new THREE.LineBasicMaterial({ color: 0xff5a4d });
  const matRing = new THREE.LineBasicMaterial({ color: 0x7df9ff, transparent: true, opacity: .55 });
  for (const u of units) {
    if (u.state==='destroyed' || u.state==='escaped' || !aliveMen(u)) continue;
    const slots = formationSlots(u);
    let maxX = 3, maxZ = 2.2;
    for (const sl of slots) { maxX = Math.max(maxX, Math.abs(sl.x)); maxZ = Math.max(maxZ, Math.abs(sl.z)); }
    const w = maxX + .6, d = maxZ + .6;
    const corners = [[-w,-d],[w,-d],[w,d],[-w,d],[-w,-d]].map(([lx,lz]) => {
      const pt = slotWorld(u, {x:lx,z:lz});
      return new THREE.Vector3(pt.x, groundH(pt.x,pt.z)+.35, pt.z);
    });
    boxGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(corners), u.side===playerSide?matA:matB));
    let shown = 0;
    for (const m of u.men) {
      if (!m.alive || shown >= 14) continue;
      shown++;
      const r = soldierRadius(u), pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 12; i++) {
        const a = i/12*Math.PI*2;
        pts.push(new THREE.Vector3(m.x+Math.cos(a)*r, groundH(m.x,m.z)+.3, m.z+Math.sin(a)*r));
      }
      boxGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), matRing));
    }
  }
}
function objectiveText(): string {
  const gate = features.find(f => f.def.kind==='gate');
  const walls = features.filter(f => f.def.kind==='wall' && !(f.def.label||'').includes('Stone wall'));
  if ((scenario.id==='siege' || scenario.id==='sarmizegetusa') && gate) {
    const weakest = walls.filter(w=>!w.destroyed).sort((a,b)=>a.hp-b.hp)[0];
    const breach = walls.some(w=>w.destroyed);
    const sector = (lo:number, hi:number) => units.filter(u => u.side==='a' && u.state!=='destroyed' &&
      u.x >= lo && u.x < hi && u.z < gate.def.z + 46).reduce((sum,u)=>sum+aliveMen(u),0);
    const sw = sector(-240,-38), sc2 = sector(-38,38), se = sector(38,240);
    const threat = (n:number) => n > 90 ? 'HIGH' : n > 35 ? 'med' : n > 0 ? 'low' : '-';
    return scenario.objective[playerSide==='a'?'textA':'textB'] +
      ` Gate ${gatehouseCaptured?'GATEHOUSE TAKEN':gate.destroyed?'FORCED':Math.max(0,Math.round(gate.hp/520*100))+'%'} · ` +
      (breach ? 'BREACH OPEN' : weakest ? `weakest wall ${Math.round(weakest.hp/900*100)}%` : '') +
      ` · Sectors W:${threat(sw)} C:${threat(sc2)} E:${threat(se)}` +
      (gatehouseTimer > 1 && !gatehouseCaptured ? ` · Gatehouse ${Math.round(gatehouseTimer)}/15s` : '');
  }
  const o = scenario.objective;
  const base = playerSide === 'a' ? o.textA : o.textB;
  if (scenario.id === 'targoviste')
    return `${base} Alarm ${Math.round(alarm)}%. Supplies burned: ${suppliesBurned}. ${sultanTentStruck ? 'Sultan\u2019s tent struck!' : ''}`;
  if (scenario.id === 'calugareni') {
    const phases = ['Phase 1: check the crossing.', 'Phase 2: countercharge, then prepare to withdraw.', 'Phase 3: withdraw south in good order.'];
    return `${base} ${phases[objectivePhase] || ''}`;
  }
  if (o.type === 'capture' || o.type === 'captureHold')
    return `${base} ${captureTimer > 0 ? `Holding: ${Math.round(captureTimer)}s.` : ''} ${holdTimer>0&&o.seconds?`Consolidate ${Math.round(holdTimer)}/${o.seconds}s.` : ''}`;
  if (o.type === 'survive' && o.seconds)
    return `${base} Time: ${fmtTime(Math.max(0, o.seconds - battleTime))} remaining.`;
  return base;
}
function endBattle(winSide: Side, reason: string) {
  if (winner) return;
  winner = winSide; winReason = reason; phase = 'results';
  const playerWon = aiVsAi ? winSide === 'a' : winSide === playerSide;
  audio.bugle(playerWon);
  // stars
  const mine = sideStrength(playerSide), foe = sideStrength(playerSide==='a'?'b':'a');
  const menFrac = mine.total / Math.max(1, initialMen[playerSide]);
  let stars = playerWon ? 1 + (menFrac > .55 ? 1 : 0) + (menFrac > .78 ? 1 : 0) : 0;
  if (scenario.id==='targoviste' && playerSide==='a' && playerWon && sultanTentStruck) stars = 3;
  if (!aiVsAi && scenario.id !== 'custom') {
    try {
      const key = 'voivodes-progress';
      const prog = JSON.parse(localStorage.getItem(key) || '{}');
      prog[scenario.id] = Math.max(prog[scenario.id] || 0, stars);
      localStorage.setItem(key, JSON.stringify(prog));
    } catch { /* storage unavailable */ }
  }
  showResults(playerWon, stars, menFrac, foe);
}
function checkObjectives(dt: number) {
  if (winner) return;
  const o = scenario.objective;
  const A = sideStrength('a'), B = sideStrength('b');
  const genA = generalOf('a'), genB = generalOf('b');
  // generic collapse
  if (battleTime > 20) {
    if (A.fighting < initialMen.a * .1 && B.fighting > initialMen.b * .18) return endBattle('b', `${scenario.factionA} has broken and quit the field.`);
    if (B.fighting < initialMen.b * .1 && A.fighting > initialMen.a * .18) return endBattle('a', `${scenario.factionB} has broken and quit the field.`);
  }
  switch (o.type) {
    case 'rout': {
      if (battleTime > 30 && A.fighting < initialMen.a*.28) return endBattle('b', 'Your army is routed.');
      if (battleTime > 30 && B.fighting < initialMen.b*.28) return endBattle('a', 'The enemy army is routed.');
      if (battleTime > 720) return endBattle(A.fighting >= B.fighting ? 'a' : 'b',
        'Dusk ends the battle; the stronger army holds the field.');
      break;
    }
    case 'capture': case 'captureHold': {
      if (o.x===undefined || o.z===undefined) break;
      const inZone = (side: Side) => units.filter(u => u.side===side && u.state!=='routing' &&
        u.state!=='destroyed' && Math.hypot(u.x-o.x!,u.z-o.z!) < (o.r||30))
        .reduce((s,u) => s+aliveMen(u), 0);
      const aIn = inZone('a'), bIn = inZone('b');
      const holder: Side | null = aIn > 45 && aIn > bIn*1.6 ? 'a' : bIn > 45 && bIn > aIn*1.6 ? 'b' : null;
      if (holder === 'a') {
        captureTimer += dt;
        if (o.type === 'capture' && captureTimer > 18)
          return endBattle('a', scenario.id==='sarmizegetusa' ? 'The citadel terrace is taken. Sarmizegetusa falls.' : 'The objective is taken and held.');
        if (o.type === 'captureHold') {
          if (captureTimer > 12) { holdTimer += dt; objectivePhase = 1; }
          if (o.seconds && holdTimer > o.seconds)
            return endBattle('a', 'The redoubt is taken and held against the counterattack.');
        }
      } else if (holder === 'b' && o.type==='captureHold' && objectivePhase===1) {
        holdTimer = Math.max(0, holdTimer - dt*2);
        if (holdTimer <= 0 && captureTimer > 12) { captureTimer = 0; objectivePhase = 0; toast('The redoubt is retaken by its defenders!', playerSide==='a'?'bad':'good'); }
      } else captureTimer = Math.max(0, captureTimer - dt*.6);
      if (o.type==='capture' && battleTime > 900)
        return endBattle(B.fighting > A.fighting ? 'b' : 'a', 'Night falls on the siege.');
      if (o.type==='captureHold' && battleTime > 840)
        return endBattle(objectivePhase===1 ? 'a' : 'b', 'Darkness ends the assault.');
      break;
    }
    case 'escape': { // Posada: b king escapes south
      if (genB && (genB.state==='escaped' || genB.z < -150))
        return endBattle('b', 'King Charles escapes the pass, as he did in 1330. The column paid for it.');
      if (genB && (genB.state==='destroyed' || genB.generalDead))
        return endBattle('a', 'The king is dead in the pass. Beyond history: Charles escaped in 1330.');
      if (B.fighting < initialMen.b*.16)
        return endBattle('a', 'The Hungarian column is destroyed in the defile.');
      if (battleTime > 780) return endBattle('a', 'The column never breaks out of the pass.');
      break;
    }
    case 'raid': { // Targoviste
      // burn tents/supplies by proximity of raiders
      for (const f of features) {
        if (f.burned || (f.def.kind!=='tent' && f.def.kind!=='supply')) continue;
        const raiderNear = units.some(u => u.side==='a' && u.state!=='routing' && u.state!=='destroyed' &&
          Math.hypot(u.x-f.def.x, u.z-f.def.z) < 17);
        if (raiderNear) {
          f.hp -= dt*9;
          if (rng() < dt*3) spawnParticles(f.def.x, groundH(f.def.x,f.def.z)+3, f.def.z, 4, 2, 3, 2.4, 1.1);
          if (f.hp <= 0) {
            f.burned = true; f.destroyed = true;
            spawnParticles(f.def.x, groundH(f.def.x,f.def.z)+3, f.def.z, 42, 2, 5, 3.2, 2.6);
            spawnParticles(f.def.x, groundH(f.def.x,f.def.z)+4, f.def.z, 30, 0, 5, 2.2, 5);
            f.group.visible = false;
            alarm = Math.min(100, alarm + 16);
            if (f.def.tag === 'sultanTent') { sultanTentStruck = true; raidScore += 3; toast('The sultan\u2019s tent is burning!', playerSide==='a'?'good':'bad'); }
            else if (f.def.tag === 'decoyTent') { raidScore += 1; toast('A grand tent burns, but it was a decoy. The sultan is elsewhere.', playerSide==='a'?'bad':'good'); }
            else if (f.def.kind === 'supply') { suppliesBurned++; raidScore += 1; toast('Supply park burned.', playerSide==='a'?'good':'bad'); }
            else raidScore += .3;
          }
        }
      }
      alarm = clamp(alarm + dt * (units.some(u => u.side==='a' && u.engaged) ? 1.25 : .07), 0, 100);
      const vlad = genA;
      const vladOut = vlad && (vlad.state==='escaped' || vlad.z > 152);
      const raidersLeft = A.fighting;
      if (genB?.generalDead) return endBattle('a', 'Mehmed is dead in his camp. Alternate history: Vlad missed him in 1462.');
      if (vlad && (vlad.state==='destroyed' || vlad.generalDead))
        return endBattle('b', 'Vlad falls in the camp. The raid dies with him.');
      if (vladOut) {
        if (sultanTentStruck || raidScore >= 2.2)
          return endBattle('a', 'The raiders vanish into the dark, camp burning behind them.');
        return endBattle('b', 'The raiders escape, but the camp and sultan survive. A failed raid.');
      }
      if (raidersLeft < initialMen.a*.14)
        return endBattle('b', 'The raiding force is destroyed in the camp.');
      if (battleTime > 660) {
        return endBattle(raidScore >= 2.2 ? 'a' : 'b',
          raidScore >= 2.2 ? 'Dawn comes and the camp is a ruin of burned tents.' : 'Dawn comes; the camp rallies and the raid has failed.');
      }
      break;
    }
    case 'survive': {
      if (B.fighting < initialMen.b*.24) return endBattle('a', 'The Ottoman attack breaks on the marsh.');
      if (A.fighting < initialMen.a*.2) return endBattle('b', 'Mircea\u2019s army is destroyed in the marsh.');
      if (o.seconds && battleTime > o.seconds)
        return endBattle(A.total > initialMen.a*.34 ? 'a' : 'b',
          A.total > initialMen.a*.34 ? 'The Ottomans give up the marsh and withdraw. Wallachia stands.' : 'Too little of the Wallachian army remains.');
      break;
    }
    case 'checkWithdraw': {
      if (objectivePhase === 0 && (B.total < initialMen.b*.8 || battleTime > 210)) {
        objectivePhase = 1; toast('The crossing is checked. Countercharge, then withdraw north in order.', playerSide==='a'?'good':'');
      }
      if (objectivePhase === 1 && battleTime > 360) objectivePhase = 2;
      const withdrawn = units.filter(u => u.side==='a' && (u.state==='escaped' || u.z < -128))
        .reduce((s,u) => s + aliveMen(u), 0);
      if (objectivePhase >= 1 && withdrawn > initialMen.a*.5 && genA && !genA.generalDead)
        return endBattle('a', 'Checked at the river, army withdrawn in order. The historical win.');
      if (B.fighting < initialMen.b*.2)
        return endBattle('a', 'The Ottoman army is routed at the Neajlov. Beyond the historical check.');
      if (A.fighting < initialMen.a*.2 && withdrawn < initialMen.a*.3)
        return endBattle('b', 'Michael\u2019s army is broken before it can withdraw.');
      if (battleTime > 780)
        return endBattle(withdrawn > initialMen.a*.35 ? 'a' : 'b', 'Nightfall on the Neajlov.');
      break;
    }
  }
  void genA; void genB;
}


function updateSiegeSystems(dt: number) {
  const gate = features.find(f => f.def.kind === 'gate');
  if (!gate) return;
  const wallZ = gate.def.z;
  // sector threat readout is in objectiveText; here: oil, gatehouse, ladder push-off, sally
  oilCd -= dt;
  const attackersAtGate = units.filter(u => u.side === 'a' && u.state !== 'routing' && u.state !== 'destroyed' &&
    !u.onWall && Math.hypot(u.x-gate.def.x, u.z-gate.def.z) < 15);
  if (!gate.destroyed && !gatehouseCaptured && attackersAtGate.length) {
    if (oilCd < 3 && !oilWarned) { oilWarned = true;
      toast('Boiling oil is being readied above the gate - move or take it!', attackersAtGate.some(u=>isPlayer(u)) ? 'bad' : ''); }
    if (oilCd <= 0) {
      oilCd = 18; oilWarned = false;
      for (const u of attackersAtGate) {
        const cas = Math.max(2, Math.round(aliveMen(u) * .09));
        applyCasualties(u, cas, null); u.morale -= 7;
        spawnParticles(u.x, groundH(u.x,u.z)+3.4, u.z, 22, 2, 4, .6, 1.2);
      }
      toast('Boiling oil pours from the gatehouse!', attackersAtGate.some(u=>isPlayer(u)) ? 'bad' : 'good');
      audio.thud(.7);
    }
  }
  // gatehouse capture: attackers on the wall walk above the gate hold it 15s
  if (!gatehouseCaptured) {
    const holders = units.filter(u => u.side === 'a' && u.onWall && u.state !== 'routing' &&
      Math.abs(u.x-gate.def.x) < 17 && Math.abs(u.z-wallZ) < 10)
      .reduce((sum,u) => sum + aliveMen(u), 0);
    const defenders = units.filter(u => u.side === 'b' && u.state !== 'routing' && u.state !== 'destroyed' &&
      Math.abs(u.x-gate.def.x) < 17 && Math.abs(u.z-wallZ) < 14)
      .reduce((sum,u) => sum + aliveMen(u), 0);
    if (holders > 14 && holders > defenders) {
      gatehouseTimer += dt;
      if (gatehouseTimer > 15) {
        gatehouseCaptured = true;
        if (!gate.destroyed) { gate.destroyed = true; gate.group.visible = false; }
        toast('Gatehouse captured! Oil and tower fire stop, the gate stands open.', playerSide==='a' ? 'good' : 'bad');
        audio.bugle(playerSide==='a');
      }
    } else gatehouseTimer = Math.max(0, gatehouseTimer - dt);
  }
  // ladder push-off: wall defenders shove ladders away
  for (const u of units) {
    if (u.ladderT <= 0 || u.onWall || u.climbed < 3) continue;
    const defendersNear = units.some(d => d.side !== u.side && d.onWall && d.state !== 'routing' &&
      Math.abs(d.x-u.ladderX) < 22 && Math.abs(d.z-u.ladderZ) < 12);
    if (defendersNear && rng() < dt * .05) {
      const cas = Math.max(1, Math.round(u.climbed * .5));
      applyCasualties(u, cas, null);
      u.ladderT = 0; u.climbed = 0; u.hasDest = false; u.order = 'idle'; u.morale -= 6;
      toast(`Ladder pushed off the wall! ${u.name} loses ${cas} climbers.`, isPlayer(u) ? 'bad' : 'good');
    }
  }
  // defender sally: reserve cavalry sorties vs exposed artillery once gate is open
  // or attackers are shaken; handled via plan flip once
  if (gate.destroyed || gatehouseCaptured) {
    for (const u of units) {
      if (u.side === 'b' && u.def.mounted && u.plan === 'reserve' && !u.committed && aiControlled(u)) {
        const guns = units.find(e => e.side === 'a' && e.def.artillery && e.state !== 'destroyed');
        if (guns) { u.committed = true; u.plan = 'flank';
          toast('The garrison sallies against the guns!', playerSide==='b' ? 'good' : 'bad'); }
      }
    }
  }
}

const WALL_H = 5.4; // wall-walk height above ground
const perfMs: Record<string, number> = {};
let sepAcc = 0;
let simming = false;
function perfMark(name: string, t0: number) { perfMs[name] = (perfMs[name]||0) + performance.now()-t0; return performance.now(); }
function stepSim(dt: number) {
  let _pt = performance.now();
  if (phase !== 'battle' && phase !== 'results') return;
  if (winner) dt = Math.min(dt, .02);
  battleTime += dt;
  // ambush / hidden reveal by proximity
  for (const u of units) {
    if (u.hidden && !u.revealed) {
      const e = nearestEnemy(u, scenario.weather==='fog' ? 72 : 58, false);
      if (e && e.side !== u.side) { u.revealed = true; if (u.plan==='ambush') ambushSprung = true; }
    }
  }
  // Posada rockfalls auto-release when column under them and ambush sprung
  if (scenario.id === 'posada' && ambushSprung) {
    for (const f of features) {
      if (f.def.tag !== 'rocks' || f.destroyed) continue;
      const under = units.some(u => u.side==='b' && u.state!=='destroyed' &&
        Math.abs(u.x-f.def.x) < 46 && Math.abs(u.z-f.def.z) < 26);
      if (under) releaseRocks(f);
    }
  }
  _pt = perfMark('pre', _pt);
  for (const u of units) { updateAI(u, dt); updateMorale(u, dt); }
  _pt = perfMark('aiMorale', _pt);
  for (const u of units) updateUnitMovement(u, dt);
  _pt = perfMark('movement', _pt);
  sepAcc += dt; if (sepAcc >= .1) { applySeparation(sepAcc); sepAcc = 0; }
  _pt = perfMark('separation', _pt);
  for (const u of units) updateFire(u, dt);
  _pt = perfMark('fire', _pt);
  updateMeleeAndCharges(dt);
  _pt = perfMark('melee', _pt);
  // scheduled missile hits
  for (let i = scheduledHits.length-1; i >= 0; i--) {
    const h = scheduledHits[i];
    if (battleTime >= h.at) {
      if (h.soldier.alive && rng() < h.killChance) killSoldier(h.soldier, h.shooter);
      scheduledHits.splice(i, 1);
    }
  }
  for (let i = gunQueue.length-1; i >= 0; i--) {
    const q = gunQueue[i];
    if (battleTime >= q.at) {
      if (aliveMen(q.unit) > 2 && q.target.state !== 'destroyed') fireGun(q.unit, q.gun, q.target);
      gunQueue.splice(i, 1);
    }
  }
  updatePhysics(dt);
  _pt = perfMark('physics', _pt);
  // dead men fall / fling
  for (const u of units) for (const m of u.men) {
    if (!m.alive && m.deadT > 0 && m.deadT < 1) {
      m.deadT = Math.min(1, m.deadT + dt*2.4);
      if (m.flingY !== 0 || m.flingX !== 0) {
        m.x += m.flingX*dt; m.z += m.flingZ*dt; m.y += m.flingY*dt;
        m.flingY -= 9.8*dt;
        const gy = groundH(m.x,m.z);
        if (m.y <= gy) { m.y = gy; m.flingX = m.flingZ = m.flingY = 0; }
      }
    }
  }
  // particles
  for (let i = particles.length-1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) { particles.splice(i,1); continue; }
    if (p.kind === 4 || p.kind === 3) p.vy -= 9.8*dt*(p.kind===4?1:.12); // arrows arc, tracers flatter
    else { p.vx += dt*.55; p.vy += dt*(p.kind===0?.34:.22); p.vx *= (1-dt*.22); p.vz *= (1-dt*.22); }
    p.x += p.vx*dt; p.y += p.vy*dt; p.z += p.vz*dt;
  }
  // campfire flames flicker + smoke
  for (const f of features) if (f.def.kind==='campfire' && !f.destroyed) {
    const flame = f.group.getObjectByName('flame');
    if (flame) flame.scale.set(1+Math.sin(battleTime*11+f.def.x)*.18, 1+Math.sin(battleTime*13+f.def.z)*.25, 1);
    if (rng() < dt*2.2) spawnParticles(f.def.x, groundH(f.def.x,f.def.z)+2.2, f.def.z, 1, 0, .4, 1.3, 2.6);
  }
  for (let i = markers.length-1; i >= 0; i--) {
    markers[i].life -= dt;
    markers[i].mesh.scale.multiplyScalar(1+dt*1.4);
    (markers[i].mesh.material as THREE.MeshBasicMaterial).opacity = clamp(markers[i].life,0,1);
    if (markers[i].life <= 0) { worldGroup?.remove(markers[i].mesh); markers.splice(i,1); }
  }
  for (let i = pendingOrders.length-1; i >= 0; i--)
    if (battleTime >= pendingOrders[i].at) { const po = pendingOrders.splice(i,1)[0]; po.run(); }
  updateSiegeSystems(dt);
  checkObjectives(dt);
  perfMark('rest', _pt);
}

// ============================================================ rendering men
const dummy = new THREE.Object3D();
const baseMat = new THREE.Matrix4(), partMat = new THREE.Matrix4(), tmpMat = new THREE.Matrix4();
const ZERO_MAT = new THREE.Matrix4().makeScale(0,0,0);
function setPart(mesh: THREE.InstancedMesh, idx: number, lx:number,ly:number,lz:number,
                 rx=0,ry=0,rz=0,sx=1,sy=1,sz=1) {
  dummy.position.set(lx,ly,lz); dummy.rotation.set(rx,ry,rz); dummy.scale.set(sx,sy,sz);
  dummy.updateMatrix();
  tmpMat.multiplyMatrices(baseMat, dummy.matrix);
  mesh.setMatrixAt(idx, tmpMat);
}
function renderMen() {
  if (!parts.torso) return;
  for (const u of units) {
    const visible = unitVisible(u);
    const um = unitMeshes.get(u.id);
    if (um) {
      const pose = poseFor(u);
      const loco = pose === 'march' || pose === 'rout' || pose === 'charge' || pose === 'melee' || pose === 'thrust';
      const phaseBucket = loco ? Math.floor(battleTime * 7.5 / (Math.PI*2) * 4) % 4 : 0;
      const poseKey = pose + ':' + phaseBucket;
      if (poseKey !== um.pose) { um.pose = poseKey;
        um.im.geometry = soldierGeometry(um.kit, pose, phaseBucket / 4); }
      um.im.visible = visible;
      if (visible) {
        const moving2 = u.speedNow > .25;
        u.men.forEach((m, i) => {
          const fall = m.alive ? 0 : m.deadT;
          const bob = m.alive && moving2 ? Math.abs(Math.sin(battleTime*(u.state==='routing'?11:7.5)+m.phase))*.09 : 0;
          dummy.position.set(m.x, m.y + bob + (m.alive ? 0 : .12), m.z);
          dummy.rotation.set(-fall*Math.PI/2*.94 + (m.alive&&moving2?Math.sin(battleTime*7.5+m.phase)*.045:0),
            -u.facing, 0, 'YXZ');
          dummy.scale.setScalar(u.def.general ? 1.38 : 1.3);
          dummy.updateMatrix();
          um.im.setMatrixAt(i, dummy.matrix);
        });
        um.im.instanceMatrix.needsUpdate = true;
      }
    }
    const moving = u.speedNow > .25;
    const routing = u.state === 'routing';
    for (const m of (um ? [] : u.men)) {
      const i = m.renderIdx;
      if (!visible) {
        for (const k of usedPartKeys) parts[k].setMatrixAt(i, ZERO_MAT);
        continue;
      }
      const fall = m.alive ? 0 : m.deadT;
      const bob = m.alive && moving ? Math.abs(Math.sin(battleTime*(routing?11:7.5)+m.phase))*.09 : 0;
      const swing = m.alive && moving ? Math.sin(battleTime*(routing?11:7.5)+m.phase)*.62 : 0;
      dummy.position.set(m.x, m.y + bob, m.z);
      dummy.rotation.set(-fall*Math.PI/2*.94, -u.facing, 0, 'YXZ');
      dummy.scale.setScalar(1.16);
      dummy.updateMatrix();
      baseMat.copy(dummy.matrix);
      const riderY = u.def.mounted && m.alive ? 1.62 : 0;
      const dead = !m.alive;
      // torso / head / hat
      setPart(parts.torso, i, 0, .72+riderY, 0, u.engaged&&m.alive?Math.sin(battleTime*6+m.phase)*.14:0);
      setPart(parts.head, i, 0, 1.42+riderY, 0);
      setPart(parts['hat_'+u.def.hat] || parts.hat_none, i, 0, 1.52+riderY, 0);
      // legs
      if (u.def.mounted) {
        setPart(parts.legL, i, -.34, .78+riderY, -.05, -.7, 0, .35);
        setPart(parts.legR, i, .34, .78+riderY, -.05, -.7, 0, -.35);
      } else if (dead && fall > .6) {
        setPart(parts.legL, i, -.13, .72, 0, .15); setPart(parts.legR, i, .13, .72, 0, -.1);
      } else {
        setPart(parts.legL, i, -.13, .74, 0, swing);
        setPart(parts.legR, i, .13, .74, 0, -swing);
      }
      // arms + weapon
      const aiming = m.alive && u.def.missile && u.reload < 1.2 && !moving && u.state!=='routing';
      const meleeSwing = m.alive && u.engaged ? Math.sin(battleTime*7.5+m.phase)*.95 - .4 : 0;
      const reloadPose = m.alive && u.def.missile && u.reload > 1.2 && battleTime-u.volleyAt < 6 && !moving;
      setPart(parts.armL, i, -.33, 1.32+riderY, 0, aiming ? -1.35 : -swing*.7, 0, .14);
      setPart(parts.armR, i, .33, 1.32+riderY, 0,
        aiming ? -1.25 : u.engaged ? meleeSwing : reloadPose ? -.7 : swing*.7, 0, -.14);
      const wepKey = 'wep_' + u.def.weapon;
      let wrx = .12, wry = 0, wrz = 0, wx = .36, wy = 1.05+riderY, wz = -.1;
      if (aiming) { wrx = -Math.PI/2 + .06; wy = 1.38+riderY; wz = -.35; }
      else if (u.engaged && m.alive) { wrx = meleeSwing*1.2; }
      else if (u.def.weapon==='spear' || u.def.weapon==='lance') { wrx = u.def.mounted && moving ? -.95 : .1; }
      else if (u.def.weapon==='bow') { wrx = aiming ? 0 : .2; wry = Math.PI/2; }
      else if (u.def.weapon==='musket' || u.def.weapon==='rifle') { wrz = .5; wrx = -.25; }
      if (dead && fall > .5) { wx = .55; wy = .25; wrx = 1.4; }
      setPart(parts[wepKey] || parts.wep_sword, i, wx, wy, wz, wrx, wry, wrz);
      // shield
      const shKey = 'shield_' + u.def.shieldType;
      if (u.formation==='testudo' && m.alive) setPart(parts[shKey]||parts.shield_none, i, 0, 1.78, -.12, -Math.PI/2.25);
      else setPart(parts[shKey]||parts.shield_none, i, -.42, .12, -.22);
      // horse (riderless horses remain standing where the rider fell)
      if (u.def.mounted && (m.alive || dead)) {
        const gallop = m.alive && moving ? Math.sin(battleTime*9+m.phase)*.55 : 0;
        setPart(parts.horseBody, i, 0, 0, 0);
        setPart(parts.horseNeck, i, 0, 1.32, -.95, (dead ? -.25 : -.72) + (m.alive&&moving?Math.sin(battleTime*9+m.phase)*.07:0));
        setPart(parts.horseLegF, i, -.2, 1.02, -.68, gallop);
        setPart(parts.horseLegB, i, .2, 1.02, .68, -gallop);
        setPart(parts.saddle, i, 0, 0, 0);
      } else {
        parts.horseBody.setMatrixAt(i, ZERO_MAT); parts.horseNeck.setMatrixAt(i, ZERO_MAT);
        parts.horseLegF.setMatrixAt(i, ZERO_MAT); parts.horseLegB.setMatrixAt(i, ZERO_MAT);
        parts.saddle.setMatrixAt(i, ZERO_MAT);
        if (u.def.mounted && dead) { /* rider falls, horse gone (fled) - acceptable abstraction */ }
      }
    }
    // own-unit base ring (subtle) + selection ring (bright)
    if (u.baseRing) {
      const own = u.side === playerSide && !aiVsAi;
      u.baseRing.visible = own && flagMode === 'obvious' && aliveMen(u) > 0 && unitVisible(u);
      if (u.baseRing.visible) {
        const r = Math.max(4.5, unitWidth(u)*.44);
        u.baseRing.scale.set(r, r, 1);
        u.baseRing.position.set(u.x, groundH(u.x,u.z)+.28, u.z);
        (u.baseRing.material as THREE.MeshBasicMaterial).opacity =
          u.state==='routing' ? .25 + Math.abs(Math.sin(battleTime*6))*.4 : .38;
      }
    }
    if (u.ring) {
      const sel = selected.includes(u);
      u.ring.visible = sel && aliveMen(u) > 0;
      if (sel) {
        const r = Math.max(7, unitWidth(u)*.62) * (1 + Math.sin(battleTime*5)*.05);
        u.ring.scale.set(r, r, 1);
        u.ring.position.set(u.x, groundH(u.x,u.z)+.32, u.z);
        (u.ring.material as THREE.MeshBasicMaterial).color.set(u.state==='routing' ? 0xe4572e : 0xffd98a);
      }
    }
  }
  for (const k of usedPartKeys) parts[k].instanceMatrix.needsUpdate = true;
  // trees falling
  if (worldGroup) {
    const trunkIM = worldGroup.getObjectByName('treeTrunks') as THREE.InstancedMesh | null;
    const pineIM = worldGroup.getObjectByName('treePines') as THREE.InstancedMesh | null;
    const leafIM = worldGroup.getObjectByName('treeLeafs') as THREE.InstancedMesh | null;
    if (trunkIM && pineIM && leafIM) {
      let dirty = false;
      trees.forEach((t, i) => {
        if (t.fallT > 0 && t.fallT < 1) {
          t.fallT = Math.min(1, t.fallT + .016*1.4); dirty = true;
          dummy.position.set(t.x, groundH(t.x,t.z), t.z);
          dummy.rotation.set(Math.cos(t.fallDir)*t.fallT*1.45, t.rot, Math.sin(t.fallDir)*t.fallT*1.45);
          dummy.scale.setScalar(t.s); dummy.updateMatrix();
          trunkIM.setMatrixAt(i, dummy.matrix);
          if (i%3!==0) pineIM.setMatrixAt(i, dummy.matrix); else leafIM.setMatrixAt(i, dummy.matrix);
        }
      });
      if (dirty) { trunkIM.instanceMatrix.needsUpdate = true; pineIM.instanceMatrix.needsUpdate = true; leafIM.instanceMatrix.needsUpdate = true; }
    }
  }
  // particles
  if (particlePoints) {
    const pos = particlePoints.geometry.attributes.position as THREE.BufferAttribute;
    const col = particlePoints.geometry.attributes.color as THREE.BufferAttribute;
    const n = Math.min(particles.length, 9000);
    for (let i = 0; i < n; i++) {
      const p = particles[i];
      pos.setXYZ(i, p.x, p.y, p.z);
      const fade = clamp(p.life / p.maxLife, 0, 1);
      if (p.kind === 0) col.setXYZ(i, .82*fade+.2, .8*fade+.2, .76*fade+.2);       // smoke
      else if (p.kind === 1) col.setXYZ(i, .62, .52, .38);                          // dust
      else if (p.kind === 2) col.setXYZ(i, 1, .62, .2);                             // flash/fire
      else if (p.kind === 3) col.setXYZ(i, 1, .9, .6);                              // tracer
      else col.setXYZ(i, .25, .2, .15);                                             // arrow
    }
    particlePoints.geometry.setDrawRange(0, n);
    pos.needsUpdate = true; col.needsUpdate = true;
  }
  // range rings: selected unit, ammo-aware, effective inner ring, label
  if (rangeRing) {
    const ringRange = (u: Unit) => {
      if (u.def.artillery) {
        const art = ARTILLERY[u.def.artillery];
        return u.artilleryMode === 'canister' && art.canisterRange ? art.canisterRange : art.range;
      }
      if (u.def.missile) {
        const w = WEAPONS[u.def.missile];
        return w.range * clamp(1 + (groundH(u.x,u.z)+(u.onWall?WALL_H:0))*.008, .9, 1.2);
      }
      return 0;
    };
    const drawRing = (line: THREE.Line, u: Unit, r: number, n: number) => {
      const pos = line.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i <= n; i++) {
        const a = i/n*Math.PI*2;
        const x = u.x + Math.cos(a)*r, z = u.z + Math.sin(a)*r;
        pos.setXYZ(i, x, groundH(x,z)+.7, z);
      }
      pos.needsUpdate = true;
    };
    const u = selected[0];
    const range = u ? ringRange(u) : 0;
    const show = showRangeRings && !!u && range > 0 && aliveMen(u) > 0;
    rangeRing.visible = show;
    if (rangeRingInner) rangeRingInner.visible = show;
    if (show && u) {
      drawRing(rangeRing, u, range, 96);
      if (rangeRingInner) drawRing(rangeRingInner, u, range * .82, 96);
      const label = u.def.artillery
        ? `${u.artilleryMode === 'canister' ? 'Canister' : 'Round shot'} ${Math.round(range)}m`
        : `${WEAPONS[u.def.missile!].name} ${Math.round(range)}m`;
      if (label !== rangeLabelText) {
        rangeLabelText = label;
        if (rangeLabel) { rangeLabel.parent?.remove(rangeLabel); }
        const cv = document.createElement('canvas'); cv.width = 512; cv.height = 96;
        const g2 = cv.getContext('2d')!;
        g2.fillStyle = 'rgba(16,12,7,.85)'; g2.fillRect(0,0,512,96);
        g2.strokeStyle = '#c9a24b'; g2.lineWidth = 4; g2.strokeRect(2,2,508,92);
        g2.fillStyle = '#ffe9c9'; g2.font = 'bold 44px Georgia, serif';
        g2.textAlign = 'center'; g2.textBaseline = 'middle';
        g2.fillText(label, 256, 50);
        const tex = new THREE.CanvasTexture(cv);
        rangeLabel = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
        rangeLabel.scale.set(34, 6.4, 1); rangeLabel.renderOrder = 20;
        rangeRing.parent?.add(rangeLabel);
      }
      if (rangeLabel) {
        const lx = u.x + Math.sin(u.facing)*range, lz = u.z - Math.cos(u.facing)*range;
        rangeLabel.position.set(lx, groundH(lx,lz)+4, lz);
        rangeLabel.visible = true;
      }
    } else if (rangeLabel) rangeLabel.visible = false;
    extraRings.forEach((el, i) => {
      const uu = selected[i+1];
      const rr = uu ? ringRange(uu) : 0;
      el.visible = showRangeRings && !!uu && rr > 0 && aliveMen(uu) > 0;
      if (el.visible && uu) drawRing(el, uu, rr, 64);
    });
  }
  if (objectiveMarker) {
    const s = 1 + Math.sin(battleTime*2.4)*.035;
    objectiveMarker.scale.set(s, s, 1);
  }
}

// ============================================================ battle setup
function applyWeather() {
  const w = scenario.weather;
  if (w === 'night') {
    scene.background = new THREE.Color(0x0d1420);
    scene.fog = new THREE.FogExp2(0x111a28, scenario.fogDensity);
    hemi.color.set(0x5d7296); hemi.groundColor.set(0x2a2418); hemi.intensity = .95;
    sun.color.set(0x9db8dd); sun.intensity = .95;
  } else if (w === 'fog') {
    scene.background = new THREE.Color(0xb9c2bd);
    scene.fog = new THREE.FogExp2(0xb9c2bd, scenario.fogDensity);
    hemi.color.set(0xd8e2e2); hemi.groundColor.set(0x6b705c); hemi.intensity = 1.0;
    sun.color.set(0xf2e8d2); sun.intensity = 1.15;
  } else if (w === 'dawn') {
    scene.background = new THREE.Color(0xd8b490);
    scene.fog = new THREE.FogExp2(0xd8b490, scenario.fogDensity);
    hemi.intensity = .9; sun.color.set(0xffc98a); sun.intensity = 2.0;
  } else if (w === 'overcast') {
    scene.background = new THREE.Color(0xaebac0);
    scene.fog = new THREE.FogExp2(0xaebac0, scenario.fogDensity);
    hemi.intensity = 1.05; sun.color.set(0xe8e2d2); sun.intensity = 1.5;
  } else {
    scene.background = new THREE.Color(0x9db8c8);
    scene.fog = new THREE.FogExp2(0xa8bfc9, scenario.fogDensity);
    hemi.color.set(0xcfe4f2); hemi.groundColor.set(0x5d6b46); hemi.intensity = .95;
    sun.color.set(0xfff0d0); sun.intensity = 2.4;
  }
  sun.castShadow = quality === 'high';
  renderer.shadowMap.enabled = quality === 'high';
}
function ensureRapier(): Promise<void> {
  if (!rapierPromise) rapierPromise = (async () => {
    const mod = await import('@dimforge/rapier3d-compat');
    RAPIER = (mod as any).default ?? mod;
    await RAPIER.init();
    rapierReady = true;
  })();
  return rapierPromise;
}
function customFromPoints(base: ScenarioDef, army: Record<string, number>, color: 'red'|'blue'): ScenarioDef {
  const suf = color === 'red' ? 'Red' : 'Blue';
  const eSuf = color === 'red' ? 'Blue' : 'Red';
  const deploy = (defs: string[], side: Side, sfx: string): UnitSpawn[] => {
    const f = side === 'a' ? Math.PI : 0, z0 = side === 'a' ? 92 : -92, dz = side === 'a' ? 1 : -1;
    const out: UnitSpawn[] = [];
    let inf = 0, cav = 0, gun = 0, light = 0;
    for (const k of defs) {
      const d = UNITS[k];
      if (d.artillery) out.push({ def:k, side, x:(gun++-1)*38, z:z0+16*dz, facing:f, plan:'hold' });
      else if (d.mounted) out.push({ def:k, side, x:(cav++%2?118:-118), z:z0+6*dz+Math.floor(cav/2)*18*dz, facing:f, plan:'flank' });
      else if (k.startsWith('light') || k.startsWith('rifle'))
        out.push({ def:k, side, x:(light++%2?52:-52), z:z0-22*dz, facing:f, plan:'screen', formation:'loose' });
      else out.push({ def:k, side, x:-78+(inf++%5)*39, z:z0+Math.floor(inf/5)*20*dz, facing:f, plan: side==='a'?'hold':'advance' });
    }
    out.push({ def:'general'+sfx, side, x:0, z:z0+36*dz, facing:f, plan:'reserve', name:'General & Staff', tag:'general' });
    return out;
  };
  const mine: string[] = [];
  for (const [k,n] of Object.entries(army)) for (let i=0;i<n;i++) mine.push(k);
  // enemy: matching points from its own roster, simple greedy
  const budget = mine.reduce((sum,k)=>sum+unitValue(UNITS[k]),0);
  const eTypes = ['lineInf'+eSuf,'grenadier'+eSuf,'lightInf'+eSuf,'heavyCav'+eSuf,'dragoon'+eSuf,'artillery'+eSuf];
  const enemy: string[] = []; let spent = 0, ei = 0;
  while (spent < budget && enemy.length < 15) {
    const k = eTypes[ei++ % eTypes.length];
    if (UNITS[k].artillery && enemy.filter(x=>UNITS[x].artillery).length >= 3) continue;
    enemy.push(k); spent += unitValue(UNITS[k]);
  }
  return { ...base, title:'Custom Battle: Points Army', units:[...deploy(mine,'a',suf), ...deploy(enemy,'b',eSuf)] };
}
function startBattle(sc: ScenarioDef, side: Side, ai = false) {
  scenario = sc; playerSide = side; aiVsAi = ai;
  rng = mulberry32(1000 + sc.id.length*777 + (side==='b'?31:0));
  battleTime = 0; winner = null; winReason = ''; paused = false; speedMul = 1;
  alarm = 0; objectivePhase = 0; captureTimer = 0; holdTimer = 0; raidScore = 0;
  suppliesBurned = 0; sultanTentStruck = false; ambushSprung = false; routedEver = false;
  gatehouseCaptured = false; gatehouseTimer = 0; oilCd = 0; oilWarned = false;
  decoyActiveUntil = sc.id === 'vaslui' ? 95 : 0;
  particles = []; scheduledHits = []; gunQueue = []; physBodies = []; markers = [];
  selected = []; groups = {};
  stats = { shotsFired: 0, cannonFired: 0, charges: 0 };
  if (worldGroup) { scene.remove(worldGroup); }
  worldGroup = new THREE.Group(); scene.add(worldGroup);
  applyWeather();
  buildTerrain(worldGroup);
  smokeBank = new SmokeBank(2400); worldGroup.add(smokeBank.points);
  features = sc.features.map(f => { const rt = buildFeature(f); worldGroup!.add(rt.group); return rt; });
  const wallModel = buildWallSegments(sc.features, sc.objective.z ?? -100);
  wallSegments = wallModel.segments; wallStairs = wallModel.stairs;
  buildStairGeometry(worldGroup);
  buildTrees(worldGroup);
  createUnits();
  for (const u of units) if (u.onWall) u.wallSeg = segmentAt(wallSegments, u.x, u.z, 30)?.id ?? null;
  const totalMen = units.reduce((s,u) => s+u.men.length, 0);
  buildSoldierMeshes(worldGroup, totalMen);
  attachUnitVisuals(worldGroup);
  buildPhysics();
  phase = 'battle';
  // camera start behind player army looking at enemy
  const mine = units.filter(u => u.side === playerSide);
  const cx = mine.reduce((s,u)=>s+u.x,0)/Math.max(1,mine.length);
  const cz = mine.reduce((s,u)=>s+u.z,0)/Math.max(1,mine.length);
  const foeCx0 = units.filter(u=>u.side!==playerSide).reduce((s,u)=>s+u.x,0)/Math.max(1,units.filter(u=>u.side!==playerSide).length);
  const foeCz0 = units.filter(u=>u.side!==playerSide).reduce((s,u)=>s+u.z,0)/Math.max(1,units.filter(u=>u.side!==playerSide).length);
  cam.x = clamp(cx*.62+foeCx0*.38, -120, 120); cam.z = clamp(cz*.62+foeCz0*.38, -130, 130);
  const foeUnits = units.filter(u => u.side !== playerSide);
  const foeCz = foeUnits.reduce((s,u)=>s+u.z,0)/Math.max(1,foeUnits.length);
  cam.yaw = foeCz > cz ? Math.PI : 0; // camera behind player army, looking at enemy
  cam.dist = clamp(Math.hypot(cx-foeCx0, cz-foeCz0)*0.95, 145, 225); cam.pitch = .74;
  if (innerWidth < innerHeight) cam.dist = Math.min(300, cam.dist*1.55); // portrait: pull back so own army is in frame
  if (sc.id === 'posada') { cam.x = 0; cam.z = playerSide==='a' ? 40 : -40; cam.dist = 215; }
  if (sc.id === 'targoviste') { cam.dist = 165; }
  // UI
  $('menu').classList.add('hidden');
  $('setup').classList.add('hidden');
  $('briefing').classList.add('hidden');
  $('results').classList.add('hidden');
  $('topbar').classList.remove('hidden');
  $('minimapWrap').classList.remove('hidden');
  $('unitCards').classList.remove('hidden');
  $('objectiveBar').classList.remove('hidden');
  if (!localStorage.getItem('boe-hint-dismissed')) {
    $('hint').classList.remove('hidden');
    window.setTimeout(() => $('hint').classList.add('hidden'), 30000);
  } else $('hint').classList.add('hidden');
  $('touchControls').classList.remove('hidden');
  $('toasts').innerHTML = '';
  buildUnitCards();
  updateSelPanel();
  const hist = HISTORY[sc.id];
  toast(`${sc.title}, ${sc.year}. You command ${side==='a'?sc.factionA:sc.factionB}.`, 'good');
  if (sc.id==='vaslui' && side==='a') toast('Fog. Your decoy trumpeters are sounding in the valley. Let them come.', '');
  if (sc.id==='posada' && side==='a') toast('Your men are hidden on the heights. Let the column come deep into the pass.', '');
  if (sc.id==='targoviste' && side==='a') toast('Night. Move fast and quiet: the alarm meter is your clock.', '');
  if (hist && sc.id!=='custom') setTimeout(() => toast(hist.hook), 2600);
  audio.unlock(); audio.drum();
  resize(); applyCamera(); renderMen(); updateHUD(true); updateRotateHint();
}

// ============================================================ UI
function moraleWord(u: Unit): string {
  if (u.state==='routing') return u.shattered ? 'SHATTERED' : 'ROUTING';
  if (u.state==='destroyed') return 'Destroyed';
  if (u.state==='escaped') return 'Escaped';
  if (!u.awake) return 'Asleep';
  if (u.morale > 72) return 'Steady';
  if (u.morale > 52) return 'Confident';
  if (u.morale > 38) return 'Shaken';
  return 'Wavering';
}
function unitStateWord(u: Unit): string {
  if ((u.order==='attack'||u.order==='melee') && u.target && !u.engaged &&
      Math.hypot(u.target.x-u.x,u.target.z-u.z) < (u.def.mounted?58:30) &&
      (u.run || u.order==='melee')) return 'Charging';
  if (u.state==='routing') return u.shattered ? 'Shattered' :
    `Broken - rally in ${Math.max(0, Math.ceil(42-(battleTime-u.routSince)))}s`;
  if (u.engaged) return 'In melee';
  if (u.hidden && !u.revealed) return 'Hidden';
  if (!u.awake) return 'Asleep';
  if (u.speedNow > .4) return u.run ? 'Running' : 'Marching';
  if (u.def.artillery) return u.artilleryMode==='canister' ? 'Canister loaded' : 'Round shot loaded';
  if (u.def.missile && u.ammo<=0) return 'Out of ammo';
  if (u.def.missile && battleTime-u.volleyAt < 3) return 'Firing!';
  if (u.def.missile && u.reload > 1 && u.ammo < WEAPONS[u.def.missile].ammo) return `Reloading ${Math.ceil(u.reload)}s`;
  if (u.def.missile && WEAPONS[u.def.missile].smoke > 0) {
    const foe = nearestEnemy(u, WEAPONS[u.def.missile].range * 1.2, true);
    if (foe && Math.hypot(foe.x-u.x, foe.z-u.z) > WEAPONS[u.def.missile].range * .82)
      return 'Holding volley';
  }
  if (u.state==='wavering') return 'Wavering';
  if (!u.fireAtWill && (u.def.missile || u.def.artillery)) return 'Holding fire';
  if (u.meleeMode && u.def.missile) return 'Melee mode';
  return 'Ready';
}
function buildUnitCards() {
  const wrap = $('unitCards'); wrap.innerHTML = '';
  let downX = 0, downY = 0, suppressClick = false;
  wrap.onpointerdown = (ev) => { downX = ev.clientX; downY = ev.clientY; suppressClick = false; };
  wrap.onpointermove = (ev) => {
    if (Math.hypot(ev.clientX-downX, ev.clientY-downY) > 10) suppressClick = true;
  };
  wrap.onclick = (ev) => { if (suppressClick) { ev.stopPropagation(); ev.preventDefault(); suppressClick = false; } };
  for (const u of units.filter(x => x.side === playerSide)) {
    const b = document.createElement('button');
    b.className = 'unit-card'; b.dataset.unitId = String(u.id);
    b.style.borderTop = `3px solid ${FLAG_INFO[sideFlagKey(u.side)].primary}`;
    b.setAttribute('data-tip', `${u.name}: ${u.def.note}`);
    b.innerHTML = `<div class="uc-name">${u.name}</div><div class="uc-men"></div>
      <div class="bar hp"><i></i></div><div class="bar mo"><i></i></div><div class="uc-state"></div>`;
    b.addEventListener('click', () => {
      if (selected.length === 1 && selected[0] === u) clearSelection(`${u.name} deselected.`);
      else { selectUnits([u]); centerOnUnit(u); }
    });
    wrap.appendChild(b);
  }
}
function clearSelection(msg = 'Selection cleared. Tap a unit or card to select.') {
  selected = []; selSig = '';
  updateSelPanel(); updateHUD(true);
  const cb = document.getElementById('clearSelBtn'); if (cb) cb.classList.add('hidden');
  showInfo(msg);
}
function selectUnits(list: Unit[]) {
  selected = list.filter(u => u.state!=='destroyed' && u.state!=='escaped');
  const cb = document.getElementById('clearSelBtn');
  if (cb) cb.classList.toggle('hidden', selected.length === 0);
  updateSelPanel(); updateHUD(true);
  const u = selected[0];
  if (u) {
    // only scroll the strip if the card is actually off-screen, and never
    // smooth-scroll under the player's finger
    const card = document.querySelector(`.unit-card[data-unit-id="${u.id}"]`) as HTMLElement | null;
    const wrap = $('unitCards');
    if (card) {
      const cr = card.getBoundingClientRect(), wr = wrap.getBoundingClientRect();
      if (cr.left < wr.left || cr.right > wr.right)
        wrap.scrollLeft += (cr.left + cr.width/2) - (wr.left + wr.width/2);
    }
  }
}
function centerOnUnit(u: Unit) { cam.x = u.x; cam.z = u.z; }
const hudCache: Record<string,string> = {};
function setText(id: string, v: string) {
  if (hudCache[id] === v) return; hudCache[id] = v; $(id).textContent = v;
}
function setWidth(id: string, pct: number) {
  const v = pct.toFixed(1);
  if (hudCache[id] === v) return; hudCache[id] = v; $(id).style.width = v + '%';
}
let minimapTick = 0;
function updateHUD(force = false) {
  // advisor: at most one suggestion per 45s, dismissible for 3 min
  if (phase === 'battle' && !aiVsAi && battleTime > 12) {
    const threatened = units.find(u => isPlayer(u) && !u.def.mounted && !u.def.artillery &&
      u.def.formations.includes('square') && u.formation !== 'square' && u.state !== 'routing' &&
      units.some(e => e.side !== u.side && e.def.mounted && e.state !== 'routing' &&
        Math.hypot(e.x-u.x, e.z-u.z) < 80));
    if (threatened) advise(`Advisor: cavalry near ${threatened.name}. Form square?`,
      () => { setFormation(threatened, 'square'); selectUnits([threatened]); });
    else {
      const gun = units.find(u => isPlayer(u) && u.def.artillery && u.artilleryMode === 'round' &&
        !!u.def.artillery && ARTILLERY[u.def.artillery].canisterRange &&
        units.some(e => e.side !== u.side && e.state !== 'routing' &&
          Math.hypot(e.x-u.x,e.z-u.z) < (ARTILLERY[u.def.artillery!].canisterRange || 0)));
      if (gun) advise(`Advisor: enemy inside canister range of ${gun.name}. Switch to canister?`,
        () => { gun.artilleryMode = 'canister'; selectUnits([gun]); selSig=''; updateSelPanel(); });
      const dry = units.find(u => isPlayer(u) && u.def.missile && u.ammo <= 0 && u.state !== 'routing');
      if (dry) advise(`Advisor: ${dry.name} is out of ammo. Pull back to the wagons or charge?`,
        () => selectUnits([dry]));
    }
  }
  if (phase !== 'battle' && phase !== 'results') return;
  const mine = sideStrength(playerSide), foe = sideStrength(playerSide==='a'?'b':'a');
  const tot = Math.max(1, mine.fighting + foe.fighting);
  setWidth('balPlayer', mine.fighting/tot*100);
  setText('balPlayerText', `You: ${mine.fighting} fighting${mine.routing?` (${mine.routing} routing)`:''}`);
  setText('balEnemyText', `Enemy: ${foe.fighting} fighting${foe.routing?` (${foe.routing} routing)`:''}`);
  setText('balMid', mine.fighting > foe.fighting*1.15 ? 'You are winning' :
    foe.fighting > mine.fighting*1.15 ? 'Enemy ahead' : 'Evenly matched');
  setText('clock', fmtTime(battleTime));
  setText('objectiveText', objectiveText());
  const alarmWrap = $('alarmWrap');
  if (scenario.id === 'targoviste') {
    alarmWrap.classList.remove('hidden');
    setWidth('alarmFill', alarm);
  } else alarmWrap.classList.add('hidden');
  // cards
  const cards = $('unitCards').children;
  const mineUnits = units.filter(x => x.side === playerSide);
  for (let i = 0; i < cards.length && i < mineUnits.length; i++) {
    const u = mineUnits[i], card = cards[i] as HTMLElement;
    const alive = aliveMen(u);
    const sig = `${alive}|${Math.round(u.morale/2)}|${u.state}|${selected.includes(u)?1:0}|${unitStateWord(u)}`;
    if ((card as any)._sig === sig) continue;
    (card as any)._sig = sig;
    card.classList.toggle('sel', selected.includes(u));
    card.classList.toggle('routing', u.state==='routing');
    card.classList.toggle('dead', alive===0);
    (card.querySelector('.uc-men') as HTMLElement).textContent = `${alive}/${u.initial} men`;
    (card.querySelector('.bar.hp>i') as HTMLElement).style.width = `${alive/u.initial*100}%`;
    (card.querySelector('.bar.mo>i') as HTMLElement).style.width = `${clamp(u.morale,0,100)}%`;
    (card.querySelector('.uc-state') as HTMLElement).textContent = `${moraleWord(u)} · ${unitStateWord(u)}`;
  }
  if (force) updateSelPanel();
  if (force || (++minimapTick % 3 === 0)) drawMinimap();
}
function formationLabel(f: string): string {
  return { line:'Line', column:'Column', loose:'Loose', square:'Square', schiltron:'Schiltron', shieldwall:'Shieldwall',
           testudo:'Testudo', wedge:'Wedge' }[f] || f;
}
function formationTip(u: Unit, f: string): string {
  const tips: Record<string,string> = {
    line: 'Line: 68% of men fire each volley, full frontage. Flank melee against you x1.35, rear x1.7',
    column: 'Column: +12% march speed, only 40% fire. Good for roads, passes, redeploying',
    loose: 'Loose order: 95% fire, 22% of incoming missiles absorbed, melee power x0.75',
    square: 'Square: cavalry charge impact ~x0.15 once formed (7s), only 34% fire, speed x0.52, dense artillery target',
    shieldwall: 'Shieldwall: frontal missile cover + charge blunted once formed (5s), speed x0.52. Braced spears: frontal charge x0.2, melee vs cavalry x1.6',
    testudo: 'Testudo: heavy missile cover once formed (5s), speed x0.52, weak if caught in melee from flank/rear (x1.35/x1.7)',
    wedge: 'Wedge: charge impact x1.3, punches into a line at one point',
    schiltron: 'Schiltron: dense pike ring, frontal charge x0.2 and melee vs cavalry x1.6 even advancing, speed x0.45, helpless under archery if static',
  };
  return tips[f] || f;
}
let panelBuilds = 0;
let panelStructSig = '';
function updateSelPanel() {
  const panel = $('selPanel');
  const u = selected[0];
  if (!u || phase !== 'battle') { panel.classList.add('hidden'); selSig = ''; panelStructSig = ''; return; }
  const alive = aliveMen(u);
  const w = u.def.missile ? WEAPONS[u.def.missile] : null;
  const art = u.def.artillery ? ARTILLERY[u.def.artillery] : null;
  const extra = selected.length > 1 ? ` +${selected.length-1} more selected` : '';
  const cavNear = units.some(e => e.side !== u.side && e.def.mounted && e.state !== 'routing' &&
    Math.hypot(e.x-u.x, e.z-u.z) < 95);
  const formHint = cavNear && u.def.formations.includes('square') && u.formation !== 'square'
    ? ' (cavalry near - square?)' : '';
  // Structure signature: only rebuild the DOM when the set of controls
  // changes. Stats/labels update in place below, so a finger resting on a
  // button or the formation dropdown is never orphaned mid-press (the old
  // code rebuilt innerHTML whenever morale/state changed).
  const structSig = [selected.map(x=>x.id).join(','), selExpanded?1:0,
    u.def.formations.join('/'), w?1:0, art?.canisterRange?1:0, scenario.id,
    formHint].join('|');
  const statsHtml = selExpanded ? `
      <b>${alive}/${u.initial}</b> men · Morale <b>${Math.round(u.morale)}</b> (${moraleWord(u)})<br>
      Fatigue <b>${Math.round(u.fatigue)}</b> · Formation <b>${formationLabel(u.formation)}</b> · ${unitStateWord(u)}<br>
      ${w ? `${w.name}: range ${w.range}m · ammo ${Math.ceil(u.ammo)} volleys · ${u.fireDrill} fire<br>` : ''}
      ${art ? `${art.name}: range ${art.range}m · ammo ${u.ammo}<br>` : ''}
      Morale factors: losses ${Math.round((1-alive/u.initial)*100)}% · fatigue ${Math.round(u.fatigue)}${u.engaged?' · in melee':''}${u.state==='routing'?(u.shattered?' · shattered, will not rally':' · broken, may rally if left alone ~45s'):''}<br>
      <span style="font-style:italic">${u.def.note}</span>`
    : `<b>${alive}/${u.initial}</b> men · Morale <b>${Math.round(u.morale)}</b> · ${unitStateWord(u)}`;
  if (structSig === panelStructSig && !panel.classList.contains('hidden')) {
    const stats = panel.querySelector('#selStats') as HTMLElement | null;
    if (stats && stats.innerHTML !== statsHtml) stats.innerHTML = statsHtml;
    const name = panel.querySelector('#selName') as HTMLElement | null;
    if (name) name.textContent = u.name + extra;
    const setBtn = (act: string, label: string, on: boolean) => {
      const b = panel.querySelector(`button[data-act="${act}"]`) as HTMLElement | null;
      if (b) { if (b.textContent !== label) b.textContent = label; b.classList.toggle('on', on); }
    };
    setBtn('run', u.run ? 'Run: ON' : 'Run', u.run);
    if (w) setBtn('meleemode', u.meleeMode ? '\u2694 Melee' : '\u2694 Fire', u.meleeMode);
    setBtn('fire', u.fireAtWill ? 'Fire at will: ON' : 'Hold fire', u.fireAtWill);
    if (w) setBtn('skirmish', u.autoRetreat ? 'Auto-retreat: ON' : 'Auto-retreat: OFF', u.autoRetreat);
    if (w) setBtn('drill', u.fireDrill==='platoon' ? 'Platoon fire' : 'Volley fire', u.fireDrill==='platoon');
    if (art) setBtn('ammo', u.artilleryMode==='canister' ? 'Canister' : 'Round shot',
      u.artilleryMode==='canister');
    const formSel = panel.querySelector('#formSelect') as HTMLSelectElement | null;
    if (formSel && document.activeElement !== formSel && formSel.value !== u.formation)
      formSel.value = u.formation;
    return;
  }
  panelStructSig = structSig;
  panelBuilds++;
  panel.classList.remove('hidden');
  let btns = '';
  const btn = (id:string,label:string,tip:string,on=false,dis=false) =>
    `<button class="obtn ${on?'on':''}" data-act="${id}" data-tip="${tip}" ${dis?'disabled':''}>${label}</button>`;
  btns += btn('run', u.run?'Run: ON':'Run', 'Run: 70% faster, tires men, shakes formation (R)', u.run);
  btns += btn('halt', 'Halt', 'Halt and face the nearest enemy');
  if (w && !art) btns += btn('meleemode', u.meleeMode?'\u2694 Melee':'\u2694 Fire',
    'Melee mode (M): attack order closes to melee and auto-charges instead of stopping to fire. Fire mode: attack advances into range and shoots. Dragoons default to melee', u.meleeMode);
  if (w || art) btns += btn('fire', u.fireAtWill?'Fire at will: ON':'Hold fire',
    `Fire at will is ON by default (H toggles hold fire). ${w ? `${w.name}: range ${w.range}m, reload ${w.reload}s. ` : ''}Volleys hold to effective range automatically; holding fire for point-blank can break a charge`, u.fireAtWill);
  if (selExpanded && w) btns += btn('skirmish', u.autoRetreat ? 'Auto-retreat: ON' : 'Auto-retreat: OFF',
    'Skirmisher auto-retreat: loose missile troops fall back from melee threat. Toggle per unit', u.autoRetreat);
  if (selExpanded && w && w.smoke > 0) btns += btn('drill', u.fireDrill==='platoon' ? 'Platoon fire' : 'Volley fire',
    'Fire drill: Volley = 68% of men every ~26s. Platoon = half the shooters every ~9s, steady ripple, less shock', u.fireDrill==='platoon');
  // no Charge button: attack order auto-charges at proper distance
  // formation is a manual dropdown (Ian decision), never auto-changed
  const formSelect = u.def.formations.length > 1
    ? `<label class="form-dd"><span>Formation${formHint}</span><select id="formSelect" aria-label="Formation">` +
      u.def.formations.map(f => {
        const short: Record<string,string> = u.def.missile
          ? { line:'68% fire', column:'+12% march, 40% fire',
          loose:'95% fire, 22% missile cover', square:'anti-cavalry, 34% fire',
          schiltron:'anti-cavalry, slow', shieldwall:'50% missile cover, slow',
          testudo:'78% missile cover, slow', wedge:'charge x1.3' }
          : { line:'full frontage', column:'+12% march speed',
          loose:'22% missile cover, melee x0.75', square:'anti-cavalry ring',
          schiltron:'anti-cavalry, slow', shieldwall:'50% missile cover, slow',
          testudo:'78% missile cover, slow', wedge:'charge x1.3' };
        return `<option value="${f}" ${f===u.formation?'selected':''}>${formationLabel(f)} - ${short[f] || ''}</option>`;
      }).join('') +
      `</select></label>`
    : '';
  if (art && art.canisterRange)
    btns += btn('ammo', u.artilleryMode==='canister'?'Canister':'Round shot',
      `Switch ammunition (C). Round shot bounces through ranks at range; canister is a giant shotgun under ${art.canisterRange}m`, u.artilleryMode==='canister');
  if (scenario.id==='posada' && playerSide==='a' && features.some(f=>f.def.tag==='rocks'&&!f.destroyed))
    btns += btn('rocks', 'Release rocks!', 'Drop rockfalls and logs into the pass now, wherever the column is');
  if (scenario.id==='vaslui' && playerSide==='a')
    btns += btn('decoy', 'Sound decoy trumpets', 'Trumpets and drums in the fog draw the Ottomans toward your chosen ground');
  if ((scenario.id==='calugareni' || scenario.id==='targoviste') && playerSide==='a')
    btns += btn('withdraw', scenario.id==='calugareni' ? 'Withdraw north' : 'Withdraw south', 'Order selected units to retire in good order toward home');
  panel.innerHTML = `
    <button id="selClose" data-act="deselect" aria-label="Deselect unit" data-tip="Deselect (Esc)">&#10005;</button>
    <div id="selName">${u.name}${extra}</div>
    <div id="selStats">${statsHtml}</div>
    <div>${formSelect}</div><div id="orderBtns">${btns}<button class="obtn" data-act="${selExpanded?'collapse':'expand'}" data-tip="${selExpanded?'Compact panel':'More orders and details'}">${selExpanded?'Less':'More'}</button></div>`;
  panel.querySelectorAll('button[data-act]').forEach(b => {
    b.addEventListener('click', () => handleOrderButton((b as HTMLElement).dataset.act!));
  });
  const formSel = panel.querySelector('#formSelect') as HTMLSelectElement | null;
  if (formSel) formSel.addEventListener('change', () => {
    for (const uu of selected) setFormation(uu, formSel.value as any);
    formSel.blur();
    updateSelPanel();
  });
}

function handleOrderButton(act: string) {
  if (act === 'expand') { selExpanded = true; selSig=''; updateSelPanel(); return; }
  if (act === 'collapse') { selExpanded = false; selSig=''; updateSelPanel(); return; }
  if (act === 'formcycle') {
    for (const u of selected) {
      const fs = u.def.formations;
      const cavNear = units.some(e => e.side !== u.side && e.def.mounted && e.state !== 'routing' &&
        Math.hypot(e.x-u.x, e.z-u.z) < 95);
      if (cavNear && fs.includes('square') && u.formation !== 'square') setFormation(u, 'square');
      else setFormation(u, fs[(fs.indexOf(u.formation)+1) % fs.length]);
    }
    selSig=''; updateSelPanel(); return;
  }
  audio.unlock();
  if (act === 'deselect') { clearSelection(); return; }
  const list = selected.filter(u => isPlayer(u) || aiVsAi);
  if (!list.length) { toast('Select one of your units first.', 'bad'); return; }
  if (act === 'run') { const v = !list[0].run; list.forEach(u => u.run = v); toast(v?'Running. Watch fatigue.':'Walking pace.'); }
  else if (act === 'halt') { list.forEach(haltUnit); toast('Halted.'); }
  else if (act === 'fire') {
    const v = !list[0].fireAtWill; list.forEach(u => u.fireAtWill = v);
    toast(v ? 'Fire at will ON.' : 'Hold fire. Save it for point-blank.');
  }
  else if (act === 'skirmish') {
    const v = !list[0].autoRetreat;
    list.forEach(u => u.autoRetreat = v);
    toast(v ? 'Skirmisher auto-retreat ON.' : 'Skirmisher auto-retreat OFF: they will stand.');
    selSig=''; updateSelPanel();
  }
  else if (act === 'drill') {
    const v = list[0].fireDrill === 'platoon' ? 'volley' : 'platoon';
    list.forEach(u => u.fireDrill = v);
    toast(v === 'platoon' ? 'Platoon fire: steady ripple, half the men every ~9s.' : 'Volley fire: full crash every ~26s.');
  }
  else if (act === 'meleemode') {
    const v = !list[0].meleeMode;
    for (const u of list) {
      u.meleeMode = v;
      // retarget current attack order immediately
      if (u.target && (u.order === 'attack' || u.order === 'melee'))
        u.order = v || !u.def.missile ? 'melee' : 'attack';
    }
    toast(v ? 'Melee mode: attack orders close and charge, no stopping to fire.'
            : 'Fire mode: attack orders advance into range and shoot.');
    updateSelPanel();
  }
  else if (act === 'melee') {
    let any = false;
    for (const u of list) { u.meleeMode = true; const e = nearestEnemy(u, 900, false); if (e && orderAttack(u, e, true)) any = true; }
    if (any) { toast('Charge!'); audio.drum(); }
  }
  else if (act.startsWith('form:')) {
    const f = act.slice(5);
    let any = false;
    for (const u of list) if (u.def.formations.includes(f)) { setFormation(u, f); any = true; }
    toast(any ? `Forming ${formationLabel(f).toLowerCase()}. ${formationTip(list[0],f)}` :
      `${list[0].name} cannot form ${formationLabel(f).toLowerCase()}.`, any?'':'bad');
  }
  else if (act === 'ammo') {
    for (const u of list) if (u.def.artillery) u.artilleryMode = u.artilleryMode==='canister' ? 'round' : 'canister';
    toast(list[0].artilleryMode==='canister' ? 'Canister loaded. Wait until they are close.' : 'Round shot loaded.');
  }
  else if (act === 'rocks') {
    let n = 0;
    for (const f of features) if (f.def.tag==='rocks' && !f.destroyed) { releaseRocks(f); n++; }
    if (!n) toast('No rockfalls remain.', 'bad');
  }
  else if (act === 'decoy') {
    decoyActiveUntil = battleTime + 95;
    audio.bugle(true); audio.drum();
    toast('Trumpets sound in the fog. The Ottoman advance bends toward the noise.', 'good');
  }
  else if (act === 'withdraw') {
    const wz = scenario.id==='calugareni' ? -158 : 158;
    for (const u of list) { orderMove(u, u.x*.6, wz, wz<0?0:Math.PI, 0, true); u.run = false; }
    toast('Withdrawing in good order. Keep the enemy off your backs.');
  }
  updateSelPanel();
}
function drawMinimap() {
  const cv = $('minimap') as HTMLCanvasElement;
  const g = cv.getContext('2d'); if (!g) return;
  const W = cv.width, H = cv.height;
  const mx = (x:number) => (x+230)/460*W, mz = (z:number) => (z+170)/340*H;
  g.fillStyle = scenario.weather==='night' ? '#16202e' : '#5d7040'; g.fillRect(0,0,W,H);
  for (const zn of scenario.zones) {
    g.fillStyle = zn.kind==='marsh' ? 'rgba(110,96,58,.85)' : zn.kind==='woods' ? 'rgba(46,74,40,.9)' : 'rgba(120,116,104,.7)';
    g.beginPath(); g.arc(mx(zn.x), mz(zn.z), zn.r/460*W, 0, 7); g.fill();
  }
  if (scenario.river) { g.strokeStyle = '#4a86a0'; g.lineWidth = 5; g.beginPath();
    for (const r of scenario.river) { g.moveTo(mx(r.x1),mz(r.z1)); g.lineTo(mx(r.x2),mz(r.z2)); } g.stroke(); }
  for (const f of features) {
    if (f.destroyed) continue;
    g.fillStyle = f.def.kind==='wall'||f.def.kind==='building' ? '#b8b0a0' :
      f.def.kind==='tent' ? '#d8cdb0' : f.def.kind==='trench'||f.def.kind==='redoubt' ? '#7a6242' : 'rgba(0,0,0,0)';
    if (g.fillStyle !== 'rgba(0, 0, 0, 0)') g.fillRect(mx(f.def.x-f.def.w/2), mz(f.def.z-f.def.d/2), f.def.w/460*W, Math.max(2,f.def.d/340*H));
  }
  const o = scenario.objective;
  if (o.x!==undefined && o.z!==undefined) {
    g.strokeStyle = '#ffd98a'; g.lineWidth = 2;
    g.beginPath(); g.arc(mx(o.x), mz(o.z), (o.r||24)/460*W, 0, 7); g.stroke();
  }
  for (const u of units) {
    if (u.state==='destroyed' || u.state==='escaped' || !unitVisible(u)) continue;
    g.fillStyle = FLAG_INFO[sideFlagKey(u.side)].primary;
    if (u.state==='routing') g.fillStyle = '#e8e2d2';
    const s = u.side===playerSide ? 7 : 5;
    g.fillRect(mx(u.x)-s/2, mz(u.z)-s/2, s, s);
    if (u.side===playerSide) { g.strokeStyle = '#ffffff'; g.lineWidth = 1.4;
      g.strokeRect(mx(u.x)-s/2, mz(u.z)-s/2, s, s); }
    if (selected.includes(u)) { g.strokeStyle = '#ffd98a'; g.lineWidth = 2; g.strokeRect(mx(u.x)-6, mz(u.z)-6, 12, 12); }
  }
  g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 1.5;
  g.strokeRect(mx(cam.x)-26, mz(cam.z)-19, 52, 38);
  g.fillStyle = '#f3e9d2'; g.font = 'bold 17px Georgia'; g.fillText('N', W-22, 22);
  g.beginPath(); g.moveTo(W-16,26); g.lineTo(W-21,38); g.lineTo(W-11,38); g.closePath(); g.fill();
}
function showResults(playerWon: boolean, stars: number, menFrac: number, foe: {total:number}) {
  const mine = sideStrength(playerSide);
  const hist = HISTORY[scenario.id];
  const protagonist: Side = scenario.id==='sarmizegetusa' ? 'b' : 'a';
  let aftermath = '';
  if (hist) {
    const protagonistWon = winner === protagonist;
    aftermath = protagonistWon ? hist.aftermathWin : hist.aftermathLose;
  }
  $('resTitle').textContent = aiVsAi ? `${winner==='a'?scenario.factionA:scenario.factionB} wins` :
    playerWon ? 'Victory' : 'Defeat';
  $('resSub').textContent = `${scenario.title}, ${scenario.year}. ${winReason}`;
  const myCas = initialMen[playerSide] - mine.total;
  const foeCas = initialMen[playerSide==='a'?'b':'a'] - foe.total;
  $('resTable').innerHTML = `
    <tr><th></th><th>You (${playerSide==='a'?scenario.factionA:scenario.factionB})</th><th>Enemy</th></tr>
    <tr><td>Men remaining</td><td>${mine.total} / ${initialMen[playerSide]}</td><td>${foe.total} / ${initialMen[playerSide==='a'?'b':'a']}</td></tr>
    <tr><td>Casualties</td><td>${myCas}</td><td>${foeCas}</td></tr>
    <tr><td>Battle time</td><td colspan="2">${fmtTime(battleTime)}</td></tr>
    <tr><td>Volleys / cannon shots / charges</td><td colspan="2">${stats.shotsFired} men fired · ${stats.cannonFired} guns · ${stats.charges} charges</td></tr>
    ${!aiVsAi && scenario.id!=='custom' ? `<tr><td>Rating</td><td colspan="2"><span class="stars" style="font-size:24px">${'★'.repeat(stars)}${'☆'.repeat(3-stars)}</span></td></tr>` : ''}
    ${aftermath ? `<tr><td colspan="3" style="text-align:left;line-height:1.55"><b style="color:var(--brass)">Against history:</b> ${aftermath}</td></tr>` : ''}`;
  setTimeout(() => $('results').classList.remove('hidden'), 1400);
  const banner = $('banner');
  banner.textContent = aiVsAi ? 'Battle decided' : playerWon ? 'Victory' : 'Defeat';
  banner.classList.remove('hidden');
  setTimeout(() => banner.classList.add('hidden'), 3200);
  void menFrac;
}

// ============================================================ menu / briefing
let briefingScenario: ScenarioDef = SCENARIOS[0];
let briefingSide: Side = 'a';
function progressStars(id: string): number {
  try { return (JSON.parse(localStorage.getItem('voivodes-progress') || '{}')[id] || 0) as number; }
  catch { return 0; }
}
let menuSort: 'chapters'|'chrono' = 'chapters';
function menuScenarios(): ScenarioDef[] {
  if (menuSort === 'chrono')
    return [...ALL_SCENARIOS].sort((a,b) => parseInt(a.year) - parseInt(b.year));
  return ALL_SCENARIOS;
}
function buildMenu() {
  const list = $('scenarioList'); list.innerHTML = '';
  let lastChapter = '';
  const chapterOf = (sc: ScenarioDef) => ROMANIAN_IDS.includes(sc.id)
    ? 'Romanian battles campaign' : 'Britain, France and the North';
  for (const sc of menuScenarios()) {
    const hist = HISTORY[sc.id];
    const stars = progressStars(sc.id);
    if (menuSort === 'chapters' && chapterOf(sc) !== lastChapter) {
      lastChapter = chapterOf(sc);
      const h = document.createElement('div');
      h.className = 'sc-year'; h.style.cssText = 'grid-column:1/-1;margin-top:10px;font-size:15px';
      h.textContent = lastChapter;
      list.appendChild(h);
    }
    const card = document.createElement('button');
    card.className = 'sc-card'; card.dataset.scenario = sc.id;
    card.innerHTML = `<div class="sc-year">${sc.year} · ${sc.era}</div>
      <div class="sc-title">${sc.title}</div>
      <div class="sc-hook">${hist ? hist.hook : sc.signature}</div>
      <div class="sc-meta"><span>${sc.commanderA} vs ${sc.commanderB}</span>
      <span class="stars">${stars ? '★'.repeat(stars)+'☆'.repeat(3-stars) : ''}</span></div>`;
    card.addEventListener('click', () => { audio.unlock(); openBriefing(sc.id); });
    list.appendChild(card);
  }
}
function drawDeployment(sc: ScenarioDef) {
  const cv = $('deployCanvas') as HTMLCanvasElement;
  const g = cv.getContext('2d'); if (!g) return;
  const W = cv.width, H = cv.height;
  const mx = (x:number) => (x+235)/470*W, mz = (z:number) => (z+175)/350*H;
  // terrain tint by sampling height/kind
  for (let py = 0; py < H; py += 8) for (let px = 0; px < W; px += 8) {
    const x = px/W*470-235, z = py/H*350-175;
    const save = scenario; scenario = sc;
    const h = groundH(x,z);
    const marsh = zoneAt(x,z,'marsh'), woods = inWoods(x,z);
    scenario = save;
    g.fillStyle = marsh ? '#77683f' : woods ? '#3f5c36' : h > 14 ? '#8d8a80' : h > 7 ? '#7d8a55' : '#667a44';
    g.fillRect(px, py, 8, 8);
  }
  if (sc.river) { g.strokeStyle = '#4a86a0'; g.lineWidth = 9; g.beginPath();
    for (const r of sc.river) { g.moveTo(mx(r.x1),mz(r.z1)); g.lineTo(mx(r.x2),mz(r.z2)); } g.stroke(); }
  if (sc.road) { g.strokeStyle = 'rgba(196,170,120,.9)'; g.lineWidth = 4; g.setLineDash([8,6]); g.beginPath();
    for (const r of sc.road) { g.moveTo(mx(r.x1),mz(r.z1)); g.lineTo(mx(r.x2),mz(r.z2)); } g.stroke(); g.setLineDash([]); }
  g.font = '13px Georgia'; 
  for (const f of sc.features) {
    if (f.kind==='woods') continue;
    g.fillStyle = f.kind==='wall'||f.kind==='building'||f.kind==='tower' ? '#c9c2b2' :
      f.kind==='tent' ? '#e3d6b4' : f.kind==='trench'||f.kind==='redoubt' ? '#8a6d42' :
      f.kind==='bridge' ? '#a8845a' : f.kind==='campfire' ? '#ff9a3a' : 'rgba(230,220,190,.75)';
    g.fillRect(mx(f.x-f.w/2), mz(f.z-f.d/2), Math.max(3,f.w/470*W), Math.max(3,f.d/350*H));
    if (f.label) { g.fillStyle = '#f3e9d2'; g.fillText(f.label, mx(f.x)+6, mz(f.z)-4); }
  }
  const o = sc.objective;
  if (o.x!==undefined && o.z!==undefined) {
    g.strokeStyle = '#ffd98a'; g.lineWidth = 3;
    g.beginPath(); g.arc(mx(o.x), mz(o.z), (o.r||24)/470*W, 0, 7); g.stroke();
    g.fillStyle = '#ffd98a'; g.font = 'bold 20px Georgia'; g.fillText('★', mx(o.x)-8, mz(o.z)+7);
    g.font = '13px Georgia'; g.fillText('Objective', mx(o.x)+14, mz(o.z)+4);
  }
  for (const s of sc.units) {
    const def = UNITS[s.def];
    g.save(); g.translate(mx(s.x), mz(s.z)); g.rotate(s.facing);
    g.fillStyle = FLAG_INFO[flagKeyFor(sc.id, s.side, s.side==='a' ? sc.factionA : sc.factionB)].primary;
    if (s.hidden) g.globalAlpha = .55;
    const wpx = def?.mounted ? 15 : def?.artillery ? 17 : 21;
    g.fillRect(-wpx/2, -5, wpx, 10);
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0,-11); g.lineTo(4,-5); g.lineTo(-4,-5); g.closePath(); g.fill();
    g.restore();
  }
  g.fillStyle = '#f3e9d2'; g.font = 'bold 19px Georgia'; g.fillText('N', W-34, 28);
  g.beginPath(); g.moveTo(W-26,34); g.lineTo(W-33,52); g.lineTo(W-19,52); g.closePath(); g.fill();
  g.font = '14px Georgia';
  g.save(); g.translate(14, H-34); drawFlag(g, flagKeyFor(sc.id,'a',sc.factionA), 30, 20); g.restore();
  g.fillStyle = '#f3e9d2'; g.fillText(sc.factionA, 52, H-20);
  g.save(); g.translate(14, H-60); drawFlag(g, flagKeyFor(sc.id,'b',sc.factionB), 30, 20); g.restore();
  g.fillStyle = '#f3e9d2'; g.fillText(sc.factionB, 52, H-46);
}
function openBriefing(id: string) {
  const sc = ALL_SCENARIOS.find(s => s.id === id) || ALL_SCENARIOS[0];
  briefingScenario = sc; briefingSide = 'a'; phase = 'briefing';
  const hist = HISTORY[sc.id];
  $('briefTitle').textContent = `${sc.title} · ${sc.year}`;
  $('briefDateline').textContent = hist ? `${hist.dateLine} - ${hist.placeLine}` : sc.era;
  const protagonist: Side = sc.id==='sarmizegetusa' ? 'b' : 'a';
  void protagonist;
  $('briefText').innerHTML = hist ? `
    ${hist.briefing.map(p => `<p>${p}</p>`).join('')}
    <h3>Forces</h3><p>${hist.forces}</p>
    <h3>Ground</h3><p>${hist.geography}</p>
    <h3>Starting situation</h3><p>${hist.deployment}</p>
    <h3>What happened</h3><p>${hist.whatHappened}</p>
    <h3>Why it matters</h3><p>${hist.whyItMatters}</p>
    <h3>Honest uncertainty</h3><p>${hist.uncertainty}</p>
    <h3>Signature mechanics</h3><p>${sc.signature}</p>
    <h3>Doctrine</h3><p><b>${sc.factionA}:</b> ${doctrineText('a') || 'No special doctrine.'}</p>
    <p><b>${sc.factionB}:</b> ${doctrineText('b') || 'No special doctrine.'}</p>`
    : `<p>${sc.signature}</p>`;
  $('briefMapNote').textContent = (hist ? hist.compression + ' ' : '') +
    'Deployment diagram generated from the actual scenario data: red/blue blocks are units (arrow = facing), dashed line is the road, gold star is the objective. North is up.';
  const sideSeg = $('briefSide'); sideSeg.innerHTML = '';
  for (const side of ['a','b'] as Side[]) {
    const b = document.createElement('button');
    b.textContent = side==='a' ? `${sc.factionA} (${sc.commanderA})` : `${sc.factionB} (${sc.commanderB})`;
    b.className = side === briefingSide ? 'on' : '';
    b.setAttribute('data-tip', side==='a' ? sc.objective.textA : sc.objective.textB);
    b.addEventListener('click', () => {
      briefingSide = side;
      sideSeg.querySelectorAll('button').forEach(x => x.classList.remove('on'));
      b.classList.add('on');
    });
    sideSeg.appendChild(b);
  }
  $('menu').classList.add('hidden');
  $('setup').classList.add('hidden');
  $('briefing').classList.remove('hidden');
  drawDeployment(sc);
  $('briefing').scrollTop = 0;
}
function segWire(id: string, cb: (v: string) => void) {
  const el = $(id);
  el.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
    el.querySelectorAll('button').forEach(x => x.classList.remove('on'));
    b.classList.add('on');
    cb((b as HTMLElement).dataset.v!);
  }));
}
let customOpts = { difficulty: 'normal', size: 'standard', terrain: 0, side: 'red' };
function wireUI() {
  buildMenu();
  const startTest = async () => {
    audio.unlock(); void tryLandscapeLock(); await ensureRapier();
    difficulty = 'normal';
    startBattle(customBattleScenario(1, 0, false, 1), 'a', false);
    toast('Test Battle: select units, right-click to move or attack. Boxes shows collision footprints.', 'good');
  };
  $('sortToggle').addEventListener('click', () => {
    menuSort = menuSort === 'chapters' ? 'chrono' : 'chapters';
    $('sortToggle').textContent = menuSort === 'chapters' ? 'Order: chapters' : 'Order: chronological (106-1877)';
    buildMenu();
  });
  $('testBtn').addEventListener('click', startTest);
  const startSiege = async (side: Side) => {
    audio.unlock(); void tryLandscapeLock(); await ensureRapier(); difficulty = 'normal';
    startBattle(SIEGE, side, false);
    toast(side==='a' ? 'Siege Test: force the gate, ladder the walls (order infantry beyond them), or breach with ballistae.'
                     : 'Siege Test: your archers man the parapet (55% cover, height bonus). Shift the reserve to the threatened sector.', 'good');
  };
  $('siegeAtkBtn').addEventListener('click', () => startSiege('a'));
  $('siegeDefBtn').addEventListener('click', () => startSiege('b'));
  if (new URLSearchParams(location.search).has('siege')) startSiege('a');
  if (new URLSearchParams(location.search).has('test')) startTest();
  $('rotateDismiss').addEventListener('click', () => { rotateDismissed = true; updateRotateHint(); });
  $('hintDismiss').addEventListener('click', () => {
    localStorage.setItem('boe-hint-dismissed', '1');
    $('hint').classList.add('hidden');
  });
  $('zoomInBtn').addEventListener('click', () => { cam.dist = clamp(cam.dist*.72, 20, 300); });
  $('zoomOutBtn').addEventListener('click', () => { cam.dist = clamp(cam.dist*1.38, 20, 300); });
  $('focusBtn').addEventListener('click', () => {
    const u = selected[0];
    if (u) { cam.x = u.x; cam.z = u.z; cam.dist = clamp(Math.min(cam.dist, 70), 20, 300); showInfo(`Focused ${u.name}.`); }
    else showInfo('Select a unit first, then tap focus.');
  });
  $('clearSelBtn').addEventListener('click', () => clearSelection());
  $('boxBtn').addEventListener('click', () => {
    boxMode = !boxMode;
    $('boxBtn').classList.toggle('on', boxMode);
    showInfo(boxMode ? 'Box select ON: drag a rectangle around your units.' : 'Box select off. Tap units to select.');
  });
  if (isCoarse()) $('hint').innerHTML = 'Tap unit = select &middot; tap ground = move &middot; tap enemy = attack<br>Drag = pan &middot; pinch = zoom/rotate &middot; &#9673; = focus<br>&#9634; = box select several units';
  $('boxesBtn').addEventListener('click', () => {
    showBoxes = !showBoxes;
    $('boxesBtn').classList.toggle('on', showBoxes);
    toast(showBoxes ? 'Collision boxes ON: yellow = unit footprint, rings = soldier separation radius.' : 'Collision boxes off.');
  });
  $('restartBtn').addEventListener('click', async () => {
    await ensureRapier(); startBattle(scenario, playerSide, aiVsAi);
    toast('Battle restarted from deployment.');
  });

  const BUILDER_BUDGET = 1800;
  const builderArmy: Record<string, number> = {};
  const builderTypes = () => {
    const suf = customOpts.side === 'blue' ? 'Blue' : 'Red';
    return ['lineInf'+suf,'grenadier'+suf,'lightInf'+suf,'heavyCav'+suf,'hussar'+suf,'dragoon'+suf,
      ...(suf==='Red' ? ['rifleLightRed'] : ['horseArtilleryBlue']), 'artillery'+suf];
  };
  const builderPoints = () => Object.entries(builderArmy)
    .reduce((sum,[k,n]) => sum + n * unitValue(UNITS[k]), 0);
  const builderCount = () => Object.values(builderArmy).reduce((a,b)=>a+b,0);
  const renderBuilder = () => {
    const rows = $('builderRows'); if (!rows) return; rows.innerHTML = '';
    for (const k of builderTypes()) {
      const d = UNITS[k]; if (!d) continue;
      const row = document.createElement('div'); row.className = 'builder-row';
      row.innerHTML = `<b>${d.name}</b><span>${unitValue(d)} pts - ${d.men} men</span>` +
        `<button aria-label="remove">-</button><span>${builderArmy[k]||0}</span><button aria-label="add">+</button>`;
      const btns2 = row.querySelectorAll('button');
      btns2[0].addEventListener('click', () => { builderArmy[k] = Math.max(0,(builderArmy[k]||0)-1); renderBuilder(); });
      btns2[1].addEventListener('click', () => {
        const art = Object.entries(builderArmy).filter(([kk])=>UNITS[kk].artillery)
          .reduce((a,[,n])=>a+n,0);
        if (builderPoints() + unitValue(d) > BUILDER_BUDGET) { showInfo('Over the 1800 point budget.'); return; }
        if (builderCount() >= POINTS.maxUnits) { showInfo('Max 16 units.'); return; }
        if (d.artillery && art >= POINTS.artilleryCap) { showInfo('Max 3 artillery.'); return; }
        builderArmy[k] = (builderArmy[k]||0)+1; renderBuilder();
      });
      rows.appendChild(row);
    }
    $('builderTotal').textContent = builderCount()
      ? `Your army: ${builderCount()} units, ${builderPoints()} / ${BUILDER_BUDGET} points. Start uses this army.`
      : 'No units picked: Start uses the preset line of battle.';
  };
  $('customBtn').addEventListener('click', () => { renderBuilder();
    audio.unlock();
    $('menu').classList.add('hidden'); $('setup').classList.remove('hidden');
  });
  $('customBackBtn').addEventListener('click', () => {
    $('setup').classList.add('hidden'); $('menu').classList.remove('hidden');
  });
  $('briefBack').addEventListener('click', () => {
    $('briefing').classList.add('hidden'); $('menu').classList.remove('hidden'); phase = 'menu'; buildMenu();
  });
  segWire('briefDiff', v => { difficulty = v as typeof difficulty; });
  $('briefStart').addEventListener('click', async () => {
    audio.unlock(); void tryLandscapeLock(); await ensureRapier();
    startBattle(briefingScenario, briefingSide, false);
  });
  segWire('optDiff', v => { customOpts.difficulty = v; difficulty = v as typeof difficulty; updateDiffNote(); });
  segWire('optSize', v => { customOpts.size = v; });
  segWire('optTerrain', v => { customOpts.terrain = parseInt(v); });
  segWire('optSide', v => { customOpts.side = v; for (const k in builderArmy) delete builderArmy[k]; renderBuilder(); });
  segWire('optQuality', v => { quality = v as typeof quality; applyQuality(); });
  updateDiffNote();
  $('startBtn').addEventListener('click', async () => {
    audio.unlock(); await ensureRapier();
    difficulty = customOpts.difficulty as typeof difficulty;
    const scale = customOpts.size==='small' ? .68 : customOpts.size==='large' ? 1.5 : 1;
    const enemyScale = difficulty==='easy' ? .85 : difficulty==='hard' ? 1.15 : 1;
    let sc2 = customBattleScenario(scale, customOpts.terrain, customOpts.side==='blue', enemyScale);
    if (builderCount() > 0) sc2 = customFromPoints(sc2, builderArmy, customOpts.side==='blue' ? 'blue' : 'red');
    startBattle(sc2, 'a', false);
  });
  const rangeBtn = document.createElement('button');
  rangeBtn.className = 'tbtn'; rangeBtn.textContent = 'Range rings: ON';
  rangeBtn.addEventListener('click', () => {
    showRangeRings = !showRangeRings;
    rangeBtn.textContent = `Range rings: ${showRangeRings ? 'ON' : 'OFF'}`;
  });
  $('pauseBtns').appendChild(rangeBtn);
  const advBtn = document.createElement('button');
  advBtn.className = 'tbtn'; advBtn.textContent = 'Advisor: ON';
  advBtn.addEventListener('click', () => {
    advisorOn = !advisorOn;
    advBtn.textContent = `Advisor: ${advisorOn ? 'ON' : 'OFF'}`;
    if (!advisorOn) $('advisor').classList.add('hidden');
  });
  $('pauseBtns').appendChild(advBtn);
  const flagBtn = document.createElement('button');
  flagBtn.className = 'tbtn'; flagBtn.textContent = 'Flags: OBVIOUS';
  flagBtn.addEventListener('click', () => {
    flagMode = flagMode === 'obvious' ? 'subtle' : flagMode === 'subtle' ? 'off' : 'obvious';
    flagBtn.textContent = `Flags: ${flagMode.toUpperCase()}`;
    showInfo(flagMode === 'obvious' ? 'Your units: big outlined flags, pennant and base ring. Enemy flags dimmer.'
      : flagMode === 'subtle' ? 'Flags subtle: smaller, no base rings.' : 'Flags off.');
  });
  $('pauseBtns').appendChild(flagBtn);
  for (const id of ['soundBtn','qualityBtn','helpBtn','boxesBtn','restartBtn','menuBtn','fps'])
    $('pauseBtns').appendChild($(id));
  $('advisorDo').addEventListener('click', () => {
    $('advisor').classList.add('hidden'); advisorAction?.(); advisorAction = null;
  });
  $('advisorDismiss').addEventListener('click', () => {
    $('advisor').classList.add('hidden'); advisorDismissedUntil = battleTime + 180;
  });
  $('pauseBtn').addEventListener('click', togglePause);
  $('speedBtn').addEventListener('click', cycleSpeed);
  $('soundBtn').addEventListener('click', () => {
    audio.unlock(); audio.setMuted(!audio.muted);
    $('soundBtn').textContent = audio.muted ? 'Muted' : 'Sound';
    $('soundBtn').classList.toggle('on', audio.muted);
  });
  $('qualityBtn').addEventListener('click', () => {
    quality = quality==='high' ? 'low' : 'high'; applyQuality();
    toast(`Graphics: ${quality}. ${quality==='high'?'Shadows on, full resolution.':'Shadows off, lower resolution for speed.'}`);
  });
  $('helpBtn').addEventListener('click', () => $('help').classList.remove('hidden'));
  $('helpClose').addEventListener('click', () => $('help').classList.add('hidden'));
  let exitArmed = 0;
  $('menuBtn').addEventListener('click', () => {
    if (phase === 'battle' && !winner && performance.now() - exitArmed > 4000) {
      exitArmed = performance.now();
      $('menuBtn').textContent = 'Tap again to exit battle';
      toast('Exit to main menu? Tap Exit again to confirm - battle progress is lost.', 'bad');
      window.setTimeout(() => { $('menuBtn').textContent = 'Exit to Main Menu'; }, 4200);
      return;
    }
    exitArmed = 0; $('menuBtn').textContent = 'Exit to Main Menu';
    backToMenu();
  });
  $('rematchBtn').addEventListener('click', async () => {
    $('results').classList.add('hidden'); await ensureRapier();
    startBattle(scenario, playerSide, aiVsAi);
  });
  $('newBattleBtn').addEventListener('click', backToMenu);
  ($('minimap') as HTMLCanvasElement).addEventListener('click', (ev) => {
    const r = (ev.target as HTMLElement).getBoundingClientRect();
    cam.x = ((ev.clientX-r.left)/r.width)*460-230;
    cam.z = ((ev.clientY-r.top)/r.height)*340-170;
  });
}
function updateDiffNote() {
  $('diffNote').textContent = customOpts.difficulty==='easy'
    ? 'Easy: enemy fields 15% fewer men, shoots 20% worse, reacts slowly.'
    : customOpts.difficulty==='hard'
    ? 'Hard: enemy fields 15% more men, +15% accuracy and morale, reacts fast. No hidden cheats beyond that.'
    : 'Normal: even armies, even skill. The honest fight.';
}
function applyQuality() {
  $('qualityBtn').textContent = quality==='high' ? 'High' : 'Low';
  applyWeather(); resize();
}
function togglePause() {
  paused = !paused;
  $('pauseSheet').classList.toggle('hidden', !paused || phase !== 'battle');
  $('pauseBtn').innerHTML = paused ? '&#9654;' : '&#10073;&#10073;';
  $('pauseBtn').classList.toggle('on', paused);
  if (phase==='battle') toast(paused ? 'Paused. Issue orders freely.' : 'Battle resumes.');
}
function cycleSpeed() {
  const speeds = [.5, 1, 2, 3];
  speedMul = speeds[(speeds.indexOf(speedMul)+1) % speeds.length];
  $('speedBtn').textContent = `${speedMul}x`;
}
function backToMenu() {
  phase = 'menu'; winner = null; paused = false; speedMul = 1;
  selected = []; panelStructSig = '';
  $('pauseBtn').innerHTML = '&#10073;&#10073;'; $('pauseBtn').classList.remove('on');
  $('speedBtn').textContent = '1x';
  $('toasts').innerHTML = ''; $('advisor').classList.add('hidden');
  $('rotateHint').classList.add('hidden'); $('banner').classList.add('hidden');
  for (const id of ['topbar','minimapWrap','unitCards','objectiveBar','hint','selPanel','results','briefing','setup','touchControls','infoBar','help'])
    $(id).classList.add('hidden');
  $('pauseSheet').classList.add('hidden');
  $('menu').classList.remove('hidden');
  updateRotateHint();
  buildMenu();
}

// ============================================================ input
const keys = new Set<string>();
window.addEventListener('keydown', (ev) => {
  const k = ev.key.toLowerCase();
  const tag = (ev.target as HTMLElement)?.tagName;
  if (tag === 'SELECT' || tag === 'INPUT' || tag === 'TEXTAREA') return;
  if (k === ' ' && tag === 'BUTTON') ev.preventDefault(); // no double-trigger
  keys.add(k);
  if (phase !== 'battle') return;
  if (k === ' ') { ev.preventDefault(); togglePause(); }
  else if (k === 'r') handleOrderButton('run');
  else if (k === 'h') handleOrderButton('fire');
  else if (k === 'v') handleOrderButton('melee');
  else if (k === 'c') handleOrderButton('ammo');
  else if (k === 'm') handleOrderButton('meleemode');
  else if (k === 'g') {
    const u = selected[0];
    if (u) handleOrderButton('form:' + (u.formation==='square' ? 'line' :
      u.def.formations.includes('square') ? 'square' :
      u.def.formations.includes('shieldwall') ? 'shieldwall' : 'line'));
  }
  else if (/^[1-9]$/.test(k)) {
    if (ev.ctrlKey || ev.metaKey) { groups[k] = [...selected]; toast(`Group ${k} set (${selected.length} units).`); ev.preventDefault(); }
    else if (groups[k]?.length) selectUnits(groups[k]);
  }
  else if (k === 'escape') {
    if (previewState) { previewCancelled = true; clearFormationPreview(); toast('Formation drag cancelled.'); }
    else if (!$('help').classList.contains('hidden')) $('help').classList.add('hidden');
    else if (selected.length && !paused) selectUnits([]);
    else togglePause(); // Esc menu: pause sheet with Exit to Main Menu
  }
});
window.addEventListener('keyup', (ev) => keys.delete(ev.key.toLowerCase()));
window.addEventListener('blur', () => keys.clear());

function groundPoint(clientX: number, clientY: number): { x:number; z:number } | null {
  const rect = renderer.domElement.getBoundingClientRect();
  const nx = ((clientX-rect.left)/rect.width)*2-1;
  const ny = -((clientY-rect.top)/rect.height)*2+1;
  const vec = new THREE.Vector3(nx, ny, .5).unproject(camera);
  const dir = vec.sub(camera.position).normalize();
  // march ray to terrain
  let t = 0, prevY = camera.position.y;
  for (let i = 0; i < 220; i++) {
    t += 3.2;
    const x = camera.position.x + dir.x*t, y = camera.position.y + dir.y*t, z = camera.position.z + dir.z*t;
    if (y <= groundH(x,z)) {
      // refine
      let lo = t-3.2, hi = t;
      for (let j = 0; j < 12; j++) {
        const mid = (lo+hi)/2;
        const mx = camera.position.x+dir.x*mid, my = camera.position.y+dir.y*mid, mz = camera.position.z+dir.z*mid;
        if (my <= groundH(mx,mz)) hi = mid; else lo = mid;
      }
      return { x: camera.position.x+dir.x*hi, z: camera.position.z+dir.z*hi };
    }
    prevY = y; void prevY;
    if (t > 900) break;
  }
  return null;
}
function unitAtGround(x: number, z: number, side: Side | null): Unit | null {
  let best: Unit | null = null, bd = 15;
  for (const u of units) {
    if (u.state==='destroyed' || u.state==='escaped') continue;
    if (side && u.side !== side) continue;
    if (!unitVisible(u)) continue;
    const d = Math.hypot(u.x-x, u.z-z) - unitWidth(u)*.28;
    if (d < bd) { bd = d; best = u; }
  }
  return best;
}
function buildStairGeometry(group: THREE.Group) {
  // visible stone stairs on the inside face: access points you can see
  for (const st of wallStairs) {
    const steps = 7;
    for (let i = 0; i < steps; i++) {
      const t = i / (steps - 1);
      const x = st.groundX + (st.topX - st.groundX) * t;
      const z = st.groundZ + (st.topZ - st.groundZ) * t;
      const step = new THREE.Mesh(new THREE.BoxGeometry(4.6, .8, 1.7), MAT.stone);
      step.position.set(x, groundH(x, z) + WALL_H * t - .4, z);
      step.castShadow = true; step.receiveShadow = true;
      group.add(step);
    }
  }
}
function wallOccupant(segId: string, except?: Unit): Unit | null {
  return units.find(u => u !== except && u.wallSeg === segId && u.onWall &&
    u.state !== 'destroyed' && u.state !== 'escaped' && aliveMen(u) > 0) ?? null;
}
function nearestStair(x: number, z: number): StairNode | null {
  let best: StairNode | null = null, bd = 1e9;
  for (const st of wallStairs) {
    const d = Math.hypot(st.groundX - x, st.groundZ - z);
    if (d < bd) { bd = d; best = st; }
  }
  return best;
}
/** Order a unit onto a wall segment: stairs from inside, walk along the
 *  top, or ladders from outside. Returns false with a reason toast. */
function orderToWall(u: Unit, seg: WallSegment, quiet = false): boolean {
  const say = (msg: string) => { if (!quiet && isPlayer(u)) toast(msg, 'bad'); };
  if (u.def.mounted && !u.dismounted) { say(`${u.name}: cavalry cannot man walls. Dismount first.`); return false; }
  if (u.def.artillery) { say(`${u.name}: guns cannot go on the wall walk.`); return false; }
  const occ = wallOccupant(seg.id, u);
  if (occ && occ.side === u.side) { say(`Wall segment full: ${occ.name} holds it (capacity ~${seg.capacityMen} men).`); return false; }
  if (occ && occ.side !== u.side) { orderAttack(u, occ, true, quiet); return true; }
  const segById = new Map(wallSegments.map(s2 => [s2.id, s2]));
  const path: {x:number;z:number;onWall:boolean}[] = [];
  if (u.onWall && u.wallSeg) {
    const route = wallRoute(wallSegments, u.wallSeg, seg.id);
    if (!route.length) { say('No wall-walk route to that segment.'); return false; }
    for (const id of route.slice(1)) { const s2 = segById.get(id)!; path.push({ x: s2.cx, z: s2.cz, onWall: true }); }
  } else {
    const insideZ = scenario.objective.z ?? -100;
    const inside = Math.sign(u.z - seg.cz) === Math.sign(insideZ - seg.cz) || u.z === seg.cz;
    if (!inside) {
      // outside: ladders (existing climb triggers when ordered beyond wall)
      u.wallSeg = seg.id;
      orderMove(u, seg.cx, seg.cz - Math.sign(seg.cz - insideZ) * 14, seg.outwardFacing, 0, quiet);
      if (!quiet && isPlayer(u)) toast(`${u.name}: ladders against the ${seg.kind === 'gatehouse' ? 'gatehouse' : 'wall'} - climbers are defenseless.`);
      return true;
    }
    const stair = wallStairs.filter(st => st.segmentId === seg.id)[0] ?? nearestStair(u.x, u.z);
    if (!stair) { say('No stairs reachable.'); return false; }
    path.push({ x: stair.groundX, z: stair.groundZ, onWall: false });
    path.push({ x: stair.topX, z: stair.topZ, onWall: true });
    const route = wallRoute(wallSegments, stair.segmentId, seg.id);
    for (const id of route) { const s2 = segById.get(id)!; path.push({ x: s2.cx, z: s2.cz, onWall: true }); }
  }
  u.wallPath = path; u.wallSeg = seg.id;
  u.hasDest = false; u.order = 'move'; u.target = null;
  u.destFacing = seg.outwardFacing;
  if (!quiet && isPlayer(u)) {
    addMarker(seg.cx, seg.cz, 0xffd98a);
    toast(`${u.name} to the ${seg.kind === 'gatehouse' ? 'gatehouse top' : 'wall walk'} (capacity ~${seg.capacityMen} men, parapet cover vs fire from outside).`, 'good');
  }
  return true;
}
function leaveWallTo(u: Unit, x: number, z: number) {
  const stair = nearestStair(u.x, u.z);
  if (!stair) { orderMove(u, x, z, null, 0, true); return; }
  u.wallPath = [
    { x: stair.topX, z: stair.topZ, onWall: true },
    { x: stair.groundX, z: stair.groundZ, onWall: false },
    { x, z, onWall: false },
  ];
  u.wallSeg = null; u.hasDest = false; u.order = 'move'; u.target = null;
}
// ---- formation drag preview (Ian: drag shows ghost footprint + slots) ----
let previewGroup: THREE.Group | null = null;
let previewState: { cx:number; cz:number; facing:number; width:number; ranks:number; valid:boolean } | null = null;
let previewCancelled = false;
function clearFormationPreview() {
  previewState = null;
  if (previewGroup) { scene.remove(previewGroup); previewGroup = null; }
  $('formationDragLabel').classList.add('hidden');
}
function previewBlocked(x: number, z: number): boolean {
  if (Math.abs(x) > 228 || Math.abs(z) > 168) return true;
  for (const f of features) {
    if (f.destroyed) continue;
    if (['wall','gate','tower','building','tent','supply'].includes(f.def.kind) &&
        Math.abs(x-f.def.x) < f.def.w/2 && Math.abs(z-f.def.z) < f.def.d/2) return true;
  }
  return inRiver(x, z);
}
function updateFormationPreview(cx: number, cz: number, facing: number, width: number) {
  const list = selected.filter(u => isPlayer(u));
  if (!list.length || !worldGroup) return;
  clearFormationPreview();
  previewGroup = new THREE.Group();
  const sin = Math.sin(facing), cos = Math.cos(facing);
  const toWorld = (lx: number, lz: number, ox: number, oz: number) =>
    ({ x: cx+ox + lx*cos + lz*sin, z: cz+oz + lx*sin - lz*cos });
  let valid = true, ranks = 0;
  const allSlots: {x:number;z:number}[] = [];
  const baseCx = list.reduce((a,u)=>a+u.x,0)/list.length;
  const baseCz = list.reduce((a,u)=>a+u.z,0)/list.length;
  for (const u of list) {
    const ox = list.length > 1 ? u.x-baseCx : 0, oz = list.length > 1 ? u.z-baseCz : 0;
    const savedWidth = u.width; u.width = width;
    const slots = computeFormationSlots(u);
    u.width = savedWidth;
    let maxZ = 0, maxX = 0;
    for (const sl of slots) {
      const w = toWorld(sl.x, sl.z, ox, oz);
      allSlots.push(w); maxZ = Math.max(maxZ, sl.z); maxX = Math.max(maxX, Math.abs(sl.x));
    }
    ranks = Math.max(ranks, Math.round(maxZ/1.15)+1);
    const c = toWorld(0, maxZ/2, ox, oz);
    const fp = new THREE.Mesh(new THREE.PlaneGeometry(maxX*2+2, maxZ+3),
      new THREE.MeshBasicMaterial({ color: 0x7dd87d, transparent: true, opacity: .18,
        side: THREE.DoubleSide, depthWrite: false }));
    fp.rotation.x = -Math.PI/2; fp.rotation.z = facing;
    fp.position.set(c.x, groundH(c.x,c.z)+.3, c.z);
    fp.name = 'footprint';
    previewGroup.add(fp);
    for (let i = 0; i < slots.length; i += 4) {
      const w = toWorld(slots[i].x, slots[i].z, ox, oz);
      if (previewBlocked(w.x, w.z)) valid = false;
    }
  }
  if (previewBlocked(cx, cz)) valid = false;
  const dots = new THREE.InstancedMesh(new THREE.CircleGeometry(.42, 8),
    new THREE.MeshBasicMaterial({ color: valid ? 0xbff0bf : 0xff9d7a,
      transparent: true, opacity: .85, side: THREE.DoubleSide, depthWrite: false }),
    allSlots.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion()
    .setFromEuler(new THREE.Euler(-Math.PI/2, 0, 0));
  allSlots.forEach((w, i) => {
    m4.compose(new THREE.Vector3(w.x, groundH(w.x,w.z)+.45, w.z), q, new THREE.Vector3(1,1,1));
    dots.setMatrixAt(i, m4);
  });
  previewGroup.add(dots);
  previewGroup.traverse(o => { if (o.name === 'footprint')
    (o as THREE.Mesh).material = new THREE.MeshBasicMaterial({
      color: valid ? 0x7dd87d : 0xe4572e, transparent: true, opacity: .18,
      side: THREE.DoubleSide, depthWrite: false }); });
  const arrow = new THREE.Mesh(new THREE.ConeGeometry(1.6, 5, 4),
    new THREE.MeshBasicMaterial({ color: valid ? 0xffd98a : 0xe4572e, depthWrite: false }));
  arrow.rotation.x = Math.PI/2;
  const holder = new THREE.Group();
  arrow.position.set(0, .6, -6);
  holder.add(arrow);
  holder.position.set(cx, groundH(cx,cz)+.4, cz);
  holder.rotation.y = -facing;
  previewGroup.add(holder);
  scene.add(previewGroup);
  previewState = { cx, cz, facing, width, ranks, valid };
  const label = $('formationDragLabel');
  label.textContent = `${list.length > 1 ? list.length+' units · ' : ''}${Math.round(width)}m wide · ${ranks} ranks · facing ${Math.round(((facing*180/Math.PI)%360+360)%360)}°${valid ? '' : ' · BLOCKED'}`;
  label.classList.toggle('invalid', !valid);
  label.classList.remove('hidden');
}
function dragFormation(start: {x:number;z:number}, gp: {x:number;z:number}) {
  const cx = (start.x+gp.x)/2, cz = (start.z+gp.z)/2;
  const width = clamp(Math.hypot(gp.x-start.x, gp.z-start.z), 10, 64);
  let facing = Math.atan2(gp.x-start.x, -(gp.z-start.z)) + Math.PI/2;
  const u = selected[0];
  if (u && Math.abs(angDiff(facing, u.facing)) > Math.PI/2) facing += Math.PI;
  return { cx, cz, facing, width };
}
function issueOrderAt(x: number, z: number, facing: number | null = null, width = 0) {
  $('hint').classList.add('hidden'); // first order: hint has done its job
  const list = selected.filter(u => isPlayer(u));
  if (!list.length) { toast('Select one of your units first (left-click or tap a unit card).', 'bad'); return; }
  const seg = facing === null ? segmentAt(wallSegments, x, z, 8) : null;
  if (seg && list.some(u => !u.def.mounted && !u.def.artillery)) {
    let any = false;
    for (const u of list) if (orderToWall(u, seg)) any = true;
    if (any) { orderLog.push({kind:'wall', unit:list[0].name, t:battleTime}); audio.drum(); }
    return;
  }
  const enemy = unitAtGround(x, z, playerSide==='a' ? 'b' : 'a');
  if (enemy && facing === null) {
    let any = false;
    for (const u of list) if (orderAttack(u, enemy, u.meleeMode || !u.def.missile && !u.def.artillery)) any = true;
    if (any) { orderLog.push({kind:'attack', unit:list[0].name, t:battleTime}); addMarker(enemy.x, enemy.z, 0xe4572e); audio.drum();
      toast(`Attacking ${enemy.name}.`); }
    return;
  }
  // formation move: keep relative offsets for multiple units
  const cx = list.reduce((s,u)=>s+u.x,0)/list.length;
  const cz = list.reduce((s,u)=>s+u.z,0)/list.length;
  let any = false;
  for (const u of list) {
    const ox = list.length > 1 ? u.x-cx : 0, oz = list.length > 1 ? u.z-cz : 0;
    if (u.onWall && facing === null) { leaveWallTo(u, x+ox, z+oz); any = true; }
    else if (orderMove(u, x+ox, z+oz, facing, width)) any = true;
  }
  if (any) { orderLog.push({kind: facing!==null?'facing':'move', unit:list[0].name, t:battleTime}); addMarker(x, z); audio.drum(); }
}

interface PointerState extends PointerTrack {
  id: number; button: number; type: string; alt: boolean; shift: boolean;
  forming?: boolean; startGround?: {x:number;z:number} | null;
}
const pointers = new Map<number, PointerState>();
let dragStart: { x:number; y:number } | null = null;
let rightDragStart: { x:number; z:number; cx:number; cy:number } | null = null;
let pinchDist = 0, pinchAngle = 0, pinchMid = { x: 0, y: 0 }, twistAcc = 0;
let boxMode = false;
let selSig = '';
let selExpanded = false;
let infoTimer = 0;
function showInfo(text: string) {
  const el = $('infoBar'); el.textContent = text; el.classList.remove('hidden');
  window.clearTimeout(infoTimer);
  infoTimer = window.setTimeout(() => el.classList.add('hidden'), 3200);
}
// Screen-space unit picking: generous thumb radius around unit centre/banner.
function unitAtScreen(clientX: number, clientY: number, side: Side, radiusPx: number): { u: Unit, d: number } | null {
  let best: Unit | null = null, bd = radiusPx;
  for (const u of units) {
    if (u.side !== side || u.state === 'destroyed' || u.state === 'escaped' || !unitVisible(u)) continue;
    const v = new THREE.Vector3(u.x, groundH(u.x,u.z) + (u.onWall ? WALL_H : 0) + 2.2, u.z).project(camera);
    if (v.z > 1) continue;
    const sx = (v.x*.5+.5)*window.innerWidth, sy = (-v.y*.5+.5)*window.innerHeight;
    const d = Math.hypot(sx-clientX, sy-clientY) - Math.min(20, unitWidth(u)*.3);
    if (d < bd) { bd = d; best = u; }
  }
  return best ? { u: best, d: bd } : null;
}
function handleTap(clientX: number, clientY: number) {
  // No double-tap: it fought tap-again-to-deselect and tap-tap orders.
  // Focus is the ◎ button; zoom is pinch or + / -.
  const foeSide: Side = playerSide === 'a' ? 'b' : 'a';
  const mine = unitAtScreen(clientX, clientY, playerSide, selected.length ? 54 : 70);
  const foe = selected.length ? unitAtScreen(clientX, clientY, foeSide, 58) : null;
  if (foe && (!mine || foe.d < mine.d - 10)) {
    issueOrderAt(foe.u.x, foe.u.z);
    showInfo(`Attacking ${foe.u.name}: ${aliveMen(foe.u)} men, morale ${Math.round(foe.u.morale)}.`);
    return;
  }
  if (mine) {
    if (selected.length === 1 && selected[0] === mine.u) {
      clearSelection(`${mine.u.name} deselected.`);
      return;
    }
    selectUnits([mine.u]);
    showInfo(`${mine.u.name} selected: ${aliveMen(mine.u)}/${mine.u.initial} men, morale ${Math.round(mine.u.morale)}. Tap ground to move, tap an enemy to attack.`);
    return;
  }
  const gp = groundPoint(clientX, clientY);
  if (gp) {
    if (selected.length) issueOrderAt(gp.x, gp.z);
    else showInfo('Tap one of your units (big outlined flag) or a card below to select it first.');
  }
}

function boxSelect(x1:number,y1:number,x2:number,y2:number) {
  const picked = units.filter(u => {
    if (u.side !== playerSide || u.state==='destroyed' || u.state==='escaped') return false;
    const v = new THREE.Vector3(u.x, groundH(u.x,u.z)+2, u.z).project(camera);
    const sx = (v.x*.5+.5)*window.innerWidth, sy = (-v.y*.5+.5)*window.innerHeight;
    return sx>=x1 && sx<=x2 && sy>=y1 && sy<=y2;
  });
  if (picked.length) { selectUnits(picked); showInfo(`${picked.length} units selected. Tap ground to move them together.`); }
  else showInfo('No units in that box. Drag around your troops.');
  return picked.length;
}
function panCamera(dx: number, dy: number) {
  // 1:1 finger tracking: ground follows the finger at the camera target
  const scale = worldPerPixel(cam.dist, window.innerHeight);
  const sin = Math.sin(cam.yaw), cos = Math.cos(cam.yaw);
  cam.x = clamp(cam.x - (dx*cos - dy*sin)*scale, -235, 235);
  cam.z = clamp(cam.z - (dx*sin + dy*cos)*scale, -175, 175);
}
function wireInput() {
  const el = renderer.domElement;
  el.addEventListener('contextmenu', e => e.preventDefault());
  document.addEventListener('gesturestart', e => e.preventDefault());
  el.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    // zoom toward the cursor: keep the ground under it fixed
    const before = groundPoint(ev.clientX, ev.clientY);
    cam.dist = clamp(cam.dist * wheelZoomFactor(ev.deltaY, ev.deltaMode, ev.ctrlKey), 20, 300);
    applyCamera();
    const after = groundPoint(ev.clientX, ev.clientY);
    if (before && after) {
      cam.x = clamp(cam.x + (before.x-after.x), -235, 235);
      cam.z = clamp(cam.z + (before.z-after.z), -175, 175);
    }
  }, { passive: false });
  el.addEventListener('pointerdown', (ev) => {
    audio.unlock();
    try { el.setPointerCapture(ev.pointerId); } catch { /* synthetic events */ }
    const p: PointerState = { id: ev.pointerId, x: ev.clientX, y: ev.clientY,
      button: ev.button, type: ev.pointerType, alt: ev.altKey, shift: ev.shiftKey,
      startX: ev.clientX, startY: ev.clientY, startT: performance.now(),
      maxDist: 0, tainted: pointers.size > 0, panning: false };
    pointers.set(ev.pointerId, p);
    if (pointers.size === 2) {
      // both fingers are tainted: neither can ever become a tap, including
      // the one that lifts last (the old pinchActive reset let it tap)
      for (const q of pointers.values()) q.tainted = true;
      const [p1,p2] = [...pointers.values()];
      pinchDist = Math.hypot(p1.x-p2.x, p1.y-p2.y);
      pinchAngle = Math.atan2(p2.y-p1.y, p2.x-p1.x);
      pinchMid = { x: (p1.x+p2.x)/2, y: (p1.y+p2.y)/2 };
      twistAcc = 0; dragStart = null; clearFormationPreview();
      $('dragBox').classList.add('hidden');
    }
    if (phase !== 'battle') return;
    if ((ev.pointerType === 'mouse' && ev.button === 0 && !ev.altKey) ||
        (ev.pointerType === 'touch' && boxMode && pointers.size === 1)) {
      dragStart = { x: ev.clientX, y: ev.clientY };
    }
    if (ev.pointerType === 'mouse' && ev.button === 2) {
      const gp = groundPoint(ev.clientX, ev.clientY);
      if (gp) rightDragStart = { x: gp.x, z: gp.z, cx: ev.clientX, cy: ev.clientY };
      previewCancelled = false;
    }
    if (ev.pointerType === 'touch' && pointers.size === 1 && selected.length && !boxMode)
      p.startGround = groundPoint(ev.clientX, ev.clientY);
  });
  el.addEventListener('pointermove', (ev) => {
    const p = pointers.get(ev.pointerId);
    if (!p) return;
    p.maxDist = Math.max(p.maxDist, Math.hypot(ev.clientX-p.startX, ev.clientY-p.startY));
    if (pointers.size === 2 && p.type === 'touch') {
      p.x = ev.clientX; p.y = ev.clientY;
      const [p1,p2] = [...pointers.values()];
      const d = Math.hypot(p1.x-p2.x, p1.y-p2.y);
      const mid = { x: (p1.x+p2.x)/2, y: (p1.y+p2.y)/2 };
      const ang = Math.atan2(p2.y-p1.y, p2.x-p1.x);
      // Anchor the ground under the fingers' midpoint. This one correction
      // covers zoom, twist and midpoint pan together; the old code also
      // added a separate midpoint pan, double-moving the camera.
      const before = groundPoint(mid.x, mid.y);
      cam.dist = clamp(cam.dist * pinchRatio(pinchDist, d), 20, 300);
      const tw = twistDelta(twistAcc, angDiff(ang, pinchAngle));
      twistAcc = tw.accumulated;
      cam.yaw -= tw.apply;
      applyCamera();
      const after = groundPoint(mid.x, mid.y);
      if (before && after) {
        cam.x = clamp(cam.x + (before.x-after.x), -235, 235);
        cam.z = clamp(cam.z + (before.z-after.z), -175, 175);
      }
      pinchDist = d; pinchAngle = ang; pinchMid = mid;
      return;
    }
    if (phase !== 'battle') { p.x = ev.clientX; p.y = ev.clientY; return; }
    const isBoxDrag = dragStart && ((p.type === 'mouse' && p.button === 0) ||
      (p.type === 'touch' && boxMode));
    if (isBoxDrag) {
      if (p.maxDist > 9) {
        const box = $('dragBox');
        box.classList.remove('hidden');
        box.style.left = Math.min(dragStart!.x, ev.clientX)+'px';
        box.style.top = Math.min(dragStart!.y, ev.clientY)+'px';
        box.style.width = Math.abs(ev.clientX-dragStart!.x)+'px';
        box.style.height = Math.abs(ev.clientY-dragStart!.y)+'px';
      }
      p.x = ev.clientX; p.y = ev.clientY;
      return;
    }
    if (p.type === 'mouse' && p.button === 2 && rightDragStart && selected.length) {
      const gp = groundPoint(ev.clientX, ev.clientY);
      if (gp && Math.hypot(ev.clientX-rightDragStart.cx, ev.clientY-rightDragStart.cy) > 14
          && !previewCancelled) {
        const d = dragFormation(rightDragStart, gp);
        updateFormationPreview(d.cx, d.cz, d.facing, d.width);
      }
      p.x = ev.clientX; p.y = ev.clientY;
      return;
    }
    // mobile: long-press (450ms, finger still) then drag = formation drag.
    // A quick drag still pans, so pan and formation never fight.
    if (p.type === 'touch' && selected.length && !boxMode && pointers.size === 1) {
      if (!p.forming && p.startGround && performance.now()-p.startT > 450 && p.maxDist < 16
          && !unitAtScreen(p.startX, p.startY, playerSide, 54)) {
        p.forming = true; p.tainted = true;
        showInfo('Formation drag: pull to set width and facing, release to move there.');
      }
      if (p.forming && p.startGround) {
        const gp = groundPoint(ev.clientX, ev.clientY);
        if (gp) { const d = dragFormation(p.startGround, gp);
          updateFormationPreview(d.cx, d.cz, d.facing, d.width); }
        p.x = ev.clientX; p.y = ev.clientY;
        return;
      }
    }
    // one-finger drag pan (touch), middle/alt drag (mouse)
    if ((p.type==='mouse' && (p.button===1 || (p.button===0 && p.alt))) ||
        p.type==='touch') {
      const delta = panDelta(p, ev.clientX, ev.clientY);
      if (delta) panCamera(delta.dx, delta.dy);
    }
    p.x = ev.clientX; p.y = ev.clientY;
  });
  const endPointer = (ev: PointerEvent, cancelled: boolean) => {
    const p = pointers.get(ev.pointerId);
    pointers.delete(ev.pointerId);
    $('dragBox').classList.add('hidden');
    // A finger left behind by a pinch re-baselines where it is: it can keep
    // panning smoothly, but lifting it can never fire a tap/order.
    if (pointers.size === 1) {
      const q = [...pointers.values()][0];
      q.startX = q.x; q.startY = q.y; q.startT = performance.now();
      q.maxDist = 0; q.panning = true; q.tainted = true;
    }
    if (!p || cancelled || phase !== 'battle') { dragStart = null; rightDragStart = null; clearFormationPreview(); return; }
    if (p.type === 'touch') {
      if (p.forming && p.startGround) {
        const gp = groundPoint(ev.clientX, ev.clientY);
        const wasValid = previewState?.valid;
        clearFormationPreview();
        if (!cancelled && gp && Math.hypot(ev.clientX-p.startX, ev.clientY-p.startY) > 26) {
          const d = dragFormation(p.startGround, gp);
          issueOrderAt(d.cx, d.cz, d.facing, d.width);
          toast(`Forming ${Math.round(d.width)}m wide${wasValid === false ? ' (partly blocked ground)' : ''}.`);
        }
        dragStart = null; return;
      }
      if (dragStart && boxMode) {
        if (p.maxDist > 9) boxSelect(Math.min(dragStart.x,ev.clientX), Math.min(dragStart.y,ev.clientY),
          Math.max(dragStart.x,ev.clientX), Math.max(dragStart.y,ev.clientY));
        dragStart = null; return;
      }
      if (classifyRelease(p, performance.now()) === 'tap') handleTap(ev.clientX, ev.clientY);
      dragStart = null; return;
    }
    const gp = groundPoint(ev.clientX, ev.clientY);
    if (p.button === 0 && !p.alt) {
      if (p.maxDist > 9 && dragStart) {
        boxSelect(Math.min(dragStart.x,ev.clientX), Math.min(dragStart.y,ev.clientY),
          Math.max(dragStart.x,ev.clientX), Math.max(dragStart.y,ev.clientY));
      } else if (gp) {
        const mine = unitAtScreen(ev.clientX, ev.clientY, playerSide, 44);
        if (mine) {
          if (ev.shiftKey) selectUnits([...selected.filter(u => u !== mine.u), mine.u]);
          else if (selected.length === 1 && selected[0] === mine.u) clearSelection(`${mine.u.name} deselected.`);
          else selectUnits([mine.u]);
        } else if (!ev.shiftKey) selectUnits([]);
      }
      dragStart = null;
    }
    if (p.button === 2 && gp) {
      if (rightDragStart && !previewCancelled &&
          Math.hypot(ev.clientX-rightDragStart.cx, ev.clientY-rightDragStart.cy) > 26) {
        const d = dragFormation(rightDragStart, gp);
        clearFormationPreview();
        issueOrderAt(d.cx, d.cz, d.facing, d.width);
        toast(`Forming line ${Math.round(d.width)}m wide, facing ${Math.round(((d.facing*180/Math.PI)%360+360)%360)}°.`);
      } else if (previewCancelled) {
        clearFormationPreview();
        toast('Formation drag cancelled.');
      } else {
        issueOrderAt(gp.x, gp.z);
      }
      rightDragStart = null;
    }
  };
  el.addEventListener('pointerup', ev => endPointer(ev, false));
  el.addEventListener('pointercancel', ev => endPointer(ev, true));
  window.addEventListener('blur', () => {
    pointers.clear(); dragStart = null; rightDragStart = null;
    $('dragBox').classList.add('hidden');
  });
}


// ============================================================ main loop
let lastT = performance.now(), fpsCount = 0, fpsTime = 0, fps = 0, hudTimer = 0, frameCount = 0;
function loop(now: number) {
  requestAnimationFrame(loop);
  if (simming) return;
  const frameDt = Math.min(.1, (now-lastT)/1000);
  lastT = now;
  fpsCount++; fpsTime += frameDt;
  if (fpsTime >= .5) { fps = Math.round(fpsCount/fpsTime); fpsCount = 0; fpsTime = 0;
    $('fps').textContent = `${fps} fps`; }
  // camera keys
  if (phase === 'battle' || phase === 'results') {
    const panSpeed = cam.dist * .85 * frameDt;
    const sin = Math.sin(cam.yaw), cos = Math.cos(cam.yaw);
    let mx = 0, mz = 0;
    if (keys.has('w') || keys.has('arrowup')) mz -= 1;
    if (keys.has('s') || keys.has('arrowdown')) mz += 1;
    if (keys.has('a') || keys.has('arrowleft')) mx -= 1;
    if (keys.has('d') || keys.has('arrowright')) mx += 1;
    if (mx || mz) {
      cam.x = clamp(cam.x + (mx*cos - mz*sin)*panSpeed, -235, 235);
      cam.z = clamp(cam.z + (mx*sin + mz*cos)*panSpeed, -175, 175);
    }
    if (keys.has('q')) cam.yaw += frameDt*1.5;
    if (keys.has('e')) cam.yaw -= frameDt*1.5;
  }
  if (phase === 'battle' && !paused) {
    let simDt = frameDt * speedMul;
    const steps = Math.max(1, Math.ceil(simDt / (1/30)));
    const sub = simDt/steps;
    for (let i = 0; i < steps; i++) stepSim(sub);
  } else if (phase === 'menu' || phase === 'briefing') {
    // slow scenic orbit behind menu
    cam.yaw += frameDt*.03; cam.dist = 230; cam.x = 0; cam.z = 10; cam.pitch = .82;
    battleTime += frameDt;
  }
  applyCamera();
  const menuPhase = phase==='menu' || phase==='briefing';
  if (worldGroup && !menuPhase) { renderMen(); updateBoxOverlay(); smokeBank?.update(battleTime); }
  if (menuPhase && (frameCount++ % 6 !== 0)) return; // scenic backdrop at ~20fps, keep UI responsive
  hudTimer -= frameDt;
  if (hudTimer <= 0 && (phase==='battle' || phase==='results')) { hudTimer = .3; updateHUD(); updateSelPanel(); }
  renderer.render(scene, camera);
}

// ============================================================ debug / QA API
function getState() {
  const mine = sideStrength(playerSide), foe = sideStrength(playerSide==='a'?'b':'a');
  let nan = false;
  for (const u of units) if (!isFinite(u.x) || !isFinite(u.z) || !isFinite(u.morale)) nan = true;
  const focusUnit = units.find(u => u.engaged) || units.find(u => u.side!==playerSide && u.state!=='destroyed');
  return {
    phase, scenario: scenario.id, winner, winnerSide: winner, objective: objectiveText(),
    objectiveDone: !!winner, battleTime: Math.round(battleTime),
    playerMen: mine.total, enemyMen: foe.total,
    playerFighting: mine.fighting, enemyFighting: foe.fighting,
    playerUnits: units.filter(u=>u.side===playerSide && u.state!=='destroyed').length,
    enemyUnits: units.filter(u=>u.side!==playerSide && u.state!=='destroyed').length,
    routing: units.filter(u=>u.state==='routing').length, routedEver,
    fps, nan, alarm: Math.round(alarm),
    casualties: (initialMen.a-sideStrength('a').total) + (initialMen.b-sideStrength('b').total),
    focus: focusUnit ? { x: focusUnit.x, z: focusUnit.z } : { x: 0, z: 0 },
    units: units.map(u => ({ name:u.name, side:u.side, men:aliveMen(u), morale:Math.round(u.morale),
      state:u.state, x:Math.round(u.x), z:Math.round(u.z), hidden:u.hidden&&!u.revealed, onWall:u.onWall, climbed:u.climbed })),
  };
}
(window as any).__game = {
  version: '1.0.0',
  listScenarios: () => [...ALL_SCENARIOS.map(s => s.id), 'siege', 'custom'],
  openBriefing: (id: string) => openBriefing(id),
  startScenario: async (id: string, side: string) => {
    await ensureRapier();
    const sc = id==='siege' ? SIEGE : id==='custom' ? customBattleScenario(1,0,false,1) : ALL_SCENARIOS.find(s => s.id===id) || ALL_SCENARIOS[0];
    if (side === 'ai') startBattle(sc, 'a', true);
    else startBattle(sc, side === 'b' ? 'b' : 'a', false);
    return getState();
  },
  startBattle: async (opts: any = {}) => {
    await ensureRapier();
    difficulty = opts.difficulty || 'normal';
    const scale = opts.size==='small' ? .68 : opts.size==='large' ? 1.5 : 1;
    const enemyScale = difficulty==='easy' ? .85 : difficulty==='hard' ? 1.15 : 1;
    startBattle(customBattleScenario(scale, opts.terrain||0, false, enemyScale), 'a', !!opts.aiVsAi);
    return getState();
  },
  getState,
  simulate: (seconds: number) => {
    simming = true;
    const steps = Math.floor(seconds / (1/20));
    for (let i = 0; i < steps && !winner; i++) stepSim(1/20);
    simming = false;
    renderMen(); updateHUD(true);
    return getState();
  },
  setPaused: (p: boolean) => { paused = p; return paused; },
  selectUnit: (i: number) => {
    const mine = units.filter(u => u.side===playerSide && u.state!=='destroyed');
    if (mine[i]) selectUnits([mine[i]]);
    return getState();
  },
  orderMove: (x: number, z: number) => { issueOrderAt(x, z); return getState(); },
  setCamera: (x: number, z: number, dist = 120) => { cam.x=x; cam.z=z; cam.dist=dist; cam.pitch=.92; applyCamera(); },
  setCameraTopDown: () => { cam.x=0; cam.z=0; cam.dist=330; cam.pitch=1.52; cam.yaw=0; applyCamera(); },
  setSpeed: (n: number) => { speedMul = n; $('speedBtn').textContent = `${n}x`; },
  perf: () => ({...perfMs}), renderInfo: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, fps }),
  setBoxes: (on: boolean) => { showBoxes = on; updateBoxOverlay(); return showBoxes; },
  getCamera: () => ({ x: cam.x, z: cam.z, dist: cam.dist, yaw: cam.yaw, pitch: cam.pitch }),
  tapAt: (x: number, y: number) => { handleTap(x, y); return getState(); },
  unitScreenPos: (i: number, side: string = 'a') => {
    const list = units.filter(u => u.side===side && u.state!=='destroyed');
    const u = list[i]; if (!u) return null;
    const v = new THREE.Vector3(u.x, groundH(u.x,u.z)+2.2, u.z).project(camera);
    return { name: u.name, x: (v.x*.5+.5)*window.innerWidth, y: (-v.y*.5+.5)*window.innerHeight };
  },
  selectedNames: () => selected.map(u => u.name),
  debugInput: () => ({ pointers: pointers.size, orders: orderLog.slice(-12),
    flagMode, boxMode, panelBuilds }),
  setFlagMode: (m: string) => { flagMode = m as typeof flagMode; return flagMode; },
  formationPreview: () => previewState,
  flagContactSheet: () => {
    const keys = Object.keys(FLAG_INFO) as FlagKey[];
    const c = document.createElement('canvas'); c.width = 4*300; c.height = Math.ceil(keys.length/4)*190;
    const g = c.getContext('2d')!;
    g.fillStyle = '#20242e'; g.fillRect(0,0,c.width,c.height);
    keys.forEach((k, i) => {
      const x = (i%4)*300+20, y = Math.floor(i/4)*190+16;
      g.save(); g.translate(x, y); drawFlag(g, k, 260, 150); g.restore();
      g.fillStyle = '#f3e9d2'; g.font = '15px Georgia'; g.fillText(FLAG_INFO[k].label, x, y+170);
    });
    return c.toDataURL('image/png');
  },
  wallInfo: () => ({ segments: wallSegments.map(s2 => ({ id:s2.id, kind:s2.kind,
      cx:Math.round(s2.cx), cz:Math.round(s2.cz), capacity:s2.capacityMen,
      occupant: wallOccupant(s2.id)?.name ?? null })),
    stairs: wallStairs.length,
    gate: features.filter(f=>f.def.kind==='gate').map(f=>({x:f.def.x,z:f.def.z,w:f.def.w,d:f.def.d,destroyed:f.destroyed})) }),
  orderToWallAt: (x: number, z: number) => { issueOrderAt(x, z); return getState(); },
  debugRout: (i: number, side: string = 'a', shattered = false) => {
    const u = units.filter(x => x.side===side && x.state!=='destroyed')[i];
    if (u) { u.state = 'routing'; u.shattered = shattered; u.morale = 5; u.routSince = battleTime; }
    return u?.name ?? null;
  },
  unitModes: () => units.filter(u => u.side===playerSide).map(u => ({ name:u.name,
    meleeMode:u.meleeMode, order:u.order, target:u.target?.name ?? null,
    x:Math.round(u.x), z:Math.round(u.z), men:aliveMen(u), morale:Math.round(u.morale) })),
  collisionStats: () => {
    let overlapPairs = 0, severe = 0, men = 0;
    const alive: Soldier[] = [];
    for (const u of units) for (const m of u.men) if (m.alive) { alive.push(m); men++; }
    const cell = 2.4, grid = new Map<number, Soldier[]>();
    for (const m of alive) {
      const k = (Math.floor(m.x/cell)+200)*1000+(Math.floor(m.z/cell)+200);
      const arr = grid.get(k); if (arr) arr.push(m); else grid.set(k,[m]);
    }
    for (const m of alive) {
      const cx = Math.floor(m.x/cell), cz = Math.floor(m.z/cell);
      for (let gx=cx-1;gx<=cx+1;gx++) for (let gz=cz-1;gz<=cz+1;gz++) {
        const arr = grid.get((gx+200)*1000+(gz+200)); if (!arr) continue;
        for (const n of arr) {
          if (n.renderIdx <= m.renderIdx) continue;
          const d = Math.hypot(n.x-m.x, n.z-m.z);
          const rr = soldierRadius(m.unit) + soldierRadius(n.unit);
          if (d < rr*.85) overlapPairs++;
          if (d < rr*.5) severe++;
        }
      }
    }
    return { men, overlapPairs, severe, overlapPer100Men: men ? +(overlapPairs/men*100).toFixed(2) : 0 };
  },
  debugMorale: (unitIndex: number, side: string = 'a') => {
    const u = units.filter(u2 => u2.side===side && u2.state!=='destroyed')[unitIndex];
    if (u) { u.morale = 100; if (u.state==='routing') u.state='steady'; }
    return u ? u.morale : null;
  },
  debugTeleport: (unitIndex: number, x: number, z: number, side: string = 'a') => {
    const u = units.filter(u2 => u2.side===side && u2.state!=='destroyed')[unitIndex];
    if (u) { u.x = x; u.z = z; u.morale = 100;
      for (const m of u.men) { m.x = x + (m.slotX||0); m.z = z + (m.slotZ||0); m.y = groundH(m.x,m.z); } }
    return u ? { name: u.name, x: u.x, z: u.z } : null;
  },
  debugOrder: (unitIndex: number, x: number, z: number, side: string = 'a') => {
    const list = units.filter(u => u.side===side && u.state!=='destroyed');
    const u = list[unitIndex];
    if (u) { u.revealed = true; orderMove(u, x, z, null, 0, true); }
    return u ? { name: u.name, x: u.x, z: u.z } : null;
  },
  forceVolley: () => {
    let fired = 0;
    for (const u of units) {
      if (!u.def.missile || u.state==='routing' || u.state==='destroyed') continue;
      const e = nearestEnemy(u, WEAPONS[u.def.missile].range, false);
      if (e) { u.revealed = true; e.revealed = true; fireVolley(u, e); fired++; }
    }
    for (const u of units) if (u.def.artillery && u.state!=='destroyed') {
      const e = nearestEnemy(u, ARTILLERY[u.def.artillery].range, false);
      if (e && u.guns[0]) { fireGun(u, u.guns[0], e); fired++; }
    }
    return { fired, ...getState() };
  },
};

// ============================================================ init
async function init() {
  resize();
  wireUI();
  wireInput();
  void ensureRapier(); // menu is interactive while physics chunk loads
  // scenic backdrop: Vaslui valley behind the menu
  scenario = SCENARIOS.find(s => s.id==='vaslui')!;
  playerSide = 'a'; aiVsAi = false;
  worldGroup = new THREE.Group(); scene.add(worldGroup);
  applyWeather();
  buildTerrain(worldGroup);
  features = scenario.features.map(f => { const rt = buildFeature(f); worldGroup!.add(rt.group); return rt; });
  buildTrees(worldGroup);
  createUnits();
  const totalMen = units.reduce((s,u) => s+u.men.length, 0);
  buildSoldierMeshes(worldGroup, totalMen);
  attachUnitVisuals(worldGroup);
  buildPhysics();
  phase = 'menu';
  renderMen();
  requestAnimationFrame(loop);
}
void init();
