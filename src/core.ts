// core.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import { SmokeBank } from './art/smoke';
import { BattleAudio } from './audio';
import { mulberry32 } from './ballistics';
import { FACTION_TRAITS } from './data/factions';
import { FACTION_IDS, MENU_SCENARIOS } from './data/index';
import type { Feature, ScenarioDef, Side, UnitDef } from './data/types';
import { type FlagKey } from './flags';
import { type PointerState } from './input';
import { type PartMeshes } from './scene';
import { type UnitMesh } from './units';
import { type StairNode, type WallSegment } from './walls';
import { type EWSegment } from './earthworks';
import * as THREE from 'three';

// Data tables come from the src/data registry (phase 2): era unit/weapon
// files merged in data/units|weapons, battles globbed from data/battles.
// No Object.assign merging or scenario patching here any more - the old
// schiltron/Agincourt-mud patches are baked into the data files.

// traitMods is a pure function of (scenario, side) but was rebuilt -
// object + trait walk - on hot paths (every volley, melee pair, unit
// movement tick). Cached per scenario+side; callers only read fields
// (verified: no caller mutates the result), so sharing is safe.
const traitModsCache = new Map<string, Record<string, number>>();
export function traitMods(side: Side): Record<string, number> {
  const ids = G.scenario.factionIds ?? FACTION_IDS[G.scenario.id];
  const cacheKey = `${G.scenario.id}:${ids ? ids[side] : ''}:${side}`;
  const hit = traitModsCache.get(cacheKey);
  if (hit) return hit;
  const fac = ids ? (FACTION_TRAITS as any)[side === 'a' ? ids.a : ids.b] : null;
  const out: Record<string, number> = {};
  if (fac) for (const t of fac.traits) for (const k in t.mods) out[k] = (out[k] ?? (k.endsWith('Mult') ? 1 : 0)) * (k.endsWith('Mult') ? t.mods[k] : 1) + (k.endsWith('Mult') ? 0 : t.mods[k]);
  traitModsCache.set(cacheKey, out);
  return out;
}

export function doctrineText(side: Side): string {
  const ids = G.scenario.factionIds ?? FACTION_IDS[G.scenario.id];
  const fac = ids ? (FACTION_TRAITS as any)[side === 'a' ? ids.a : ids.b] : null;
  return fac ? fac.traits.map((t:any) => `${t.label}: ${t.detail}`).join(' ') : '';
}

// ============================================================ types / state
export type Phase = 'menu' | 'briefing' | 'deployment' | 'battle' | 'results';

export type UnitState = 'steady' | 'wavering' | 'routing' | 'destroyed' | 'escaped';

export interface Soldier {
  unit: Unit; x: number; y: number; z: number; alive: boolean; deadT: number;
  phase: number; slotX: number; slotZ: number; flingX: number; flingY: number; flingZ: number;
  renderIdx: number; slotIdx: number;
  deadFacing?: number; // frozen at death: bodies never rotate with the unit
  facing?: number; // per-man facing in contact (combat/movement set, render reads); undefined = unit facing
  poseT?: number; // per-man animation state timer (attack/block/hit/knockdown cycles)
  pose?: string; // per-man pose variant key set by combat
}

export interface Gun { x: number; z: number; group: THREE.Group; recoil: number; barrel: THREE.Object3D | null }

export interface Unit {
  id: number; defKey: string; def: UnitDef; side: Side; name: string;
  x: number; z: number; facing: number; destX: number; destZ: number; hasDest: boolean;
  destFacing: number | null; width: number; formation: string;
  men: Soldier[]; initial: number; morale: number; fatigue: number; state: UnitState;
  reload: number; ammo: number; fireAtWill: boolean; run: boolean; meleeMode: boolean;
  /** Exact seconds combat assigned to `reload` at the last shot (Lane H
   *  reload animation progress = 1 - reload/reloadTotal). Undefined until
   *  the first shot: the unit starts loaded. */
  reloadTotal?: number;
  order: 'idle' | 'move' | 'attack' | 'melee'; target: Unit | null;
  plan: string; hidden: boolean; revealed: boolean; tag: string;
  recentCas: number; casAcc: number; aiTimer: number; chargeCd: number; lastFiredAt: number;
  speedNow: number; kills: number; casualties: number; artilleryMode: 'round' | 'canister';
  guns: Gun[]; banner: THREE.Group | null; ring: THREE.Mesh | null; baseRing: THREE.Mesh | null; moraleTimer: number;
  awake: boolean; waypoint: { x: number; z: number } | null; committed: boolean;
  slotsCache: {x:number;z:number}[] | null; slotsKey: string;
  formationReadyAt: number; shattered: boolean; stillSince: number; routSince: number;
  fireQueue: number; volleyAt: number; generalDead: boolean; engaged: boolean;
  // onWall = manning a work: wall walk (worksH = WALL_H) or earthwork
  // firing step (worksH = segment stepH, earthworks.ts). wallSeg holds
  // either a wall segment id or an earthwork segment id (ew*).
  onWall: boolean; ladderT: number; ladderX: number; ladderZ: number; climbed: number;
  wallSeg: string | null; wallPath: {x:number;z:number;onWall:boolean;h?:number}[]; wallBlend: number;
  worksH: number;
  fireDrill: 'volley'|'platoon'; autoRetreat: boolean; feignUntil: number; feignFromX: number; feignFromZ: number;
  dismounted: boolean; bannerFallen: boolean; orderDelayUntil: number;
}

export interface PhysBody {
  body: any; mesh: THREE.Object3D; kind: string; unit: Unit | null;
  life: number; radius: number; pierced: number; hitSet: Set<Soldier>;
  /** Features this projectile has already damaged (once per feature:
   *  a ball crossing a work must not deal damage per physics step). */
  featHits?: Set<number>;
}

export interface FeatureRT { def: Feature; group: THREE.Group; hp: number; maxHp: number; destroyed: boolean; burned: boolean;
  /** Rapier rigid body for this feature's collider (combat.buildPhysics
   *  writes it; destruction removes it so rubble stops stopping shot). */
  physBody?: any }

export interface Particle { x:number;y:number;z:number;vx:number;vy:number;vz:number;life:number;maxLife:number;size:number;kind:number }

export const $ = (id: string) => document.getElementById(id)!;

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export const dist2 = (x1:number,z1:number,x2:number,z2:number) => (x1-x2)*(x1-x2)+(z1-z2)*(z1-z2);

export function angDiff(a: number, b: number) { let d = a - b; while (d > Math.PI) d -= Math.PI*2; while (d < -Math.PI) d += Math.PI*2; return d; }

export const isCoarse = () => window.matchMedia?.('(pointer:coarse)').matches || 'ontouchstart' in window;

export function fmtTime(s: number) { const m = Math.floor(s/60), ss = Math.floor(s%60); return `${m}:${ss.toString().padStart(2,'0')}`; }

// ---- shared game state (the contract every system module uses) ----
// Owned by core; systems read/write G.* directly. Adding a field here is a
// contract change: integrator merges it first, then dependents rebase.

/** Range ring as a ground ribbon, not a 1px line (Issue #73): four
 *  vertices per sample - dark edge, red, red, dark edge - so the ring
 *  reads about 3px wide with a thin dark outline on any ground.
 *  render.ts fills positions/colors each frame, sized from the camera
 *  so the width holds at every zoom. */
export function makeRangeRingMesh(segments: number, opacity: number): THREE.Mesh {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position',
    new THREE.BufferAttribute(new Float32Array((segments + 1) * 4 * 3), 3));
  geo.setAttribute('color',
    new THREE.BufferAttribute(new Float32Array((segments + 1) * 4 * 3), 3));
  const idx: number[] = [];
  for (let i = 0; i < segments; i++) for (let j = 0; j < 3; j++) {
    const a = i * 4 + j, b = a + 4;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  geo.setIndex(idx);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, opacity,
    depthWrite: false, side: THREE.DoubleSide }));
  mesh.name = 'rangeRing';
  mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = 8;
  return mesh;
}

export interface GameState {
  RAPIER: any;
  rng: () => number;
  audio: BattleAudio;
  phase: Phase;
  scenario: ScenarioDef;
  playerSide: Side;
  aiVsAi: boolean;
  difficulty: 'easy'|'normal'|'hard';
  showBoxes: boolean;
  boxGroup: THREE.Group | null;
  quality: 'high'|'low';
  /** Troops-per-unit multiplier chosen by the player (1 / 1.5 / 2).
   *  Read once per battle by units.createUnits and snapshotted there,
   *  so changing it mid-battle applies to the NEXT battle, never to
   *  units already on the field. Contract change (troop-density lane):
   *  integrator merges first. See docs/changelog/troop-density.md. */
  menScale: number;
  units: Unit[];
  features: FeatureRT[];
  physBodies: PhysBody[];
  particles: Particle[];
  battleTime: number;
  speedMul: number;
  paused: boolean;
  winner: Side | null;
  winReason: string;
  routedEver: boolean;
  selected: Unit[];
  groups: Record<string, Unit[]>;
  alarm: number;
  objectivePhase: number;
  captureTimer: number;
  holdTimer: number;
  holdSquarePhase: string; // Issue #31 countdown phase, objectives.ts
  raidScore: number;
  suppliesBurned: number;
  sultanTentStruck: boolean;
  decoyActiveUntil: number;
  ambushSprung: boolean;
  gatehouseCaptured: boolean;
  gatehouseTimer: number;
  oilCd: number;
  oilWarned: boolean;
  wallSegments: WallSegment[];
  wallStairs: StairNode[];
  earthSegments: EWSegment[];
  initialMen: Record<Side, number>;
  stats: { shotsFired: number; cannonFired: number; charges: number };
  trees: { x:number; z:number; s:number; rot:number; fallT:number; fallDir:number }[];
  treeGrid: any;
  scheduledHits: { at:number; soldier:Soldier; shooter:Unit; killChance:number }[];
  gunQueue: { at:number; unit:Unit; gun:Gun; target:Unit }[];
  markers: { mesh: THREE.Mesh; life: number }[];
  smokeBank: SmokeBank | null;
  pendingOrders: { at: number; run: () => void }[];
  worldGroup: THREE.Group | null;
  rapierWorld: any;
  rapierReady: boolean;
  rapierPromise: Promise<void> | null;
  cam: { x: number; z: number; yaw: number; dist: number; pitch: number };
  rotateDismissed: boolean;
  parts: PartMeshes;
  particlePoints: THREE.Points | null;
  rangeRing: THREE.Mesh | null;
  rangeRingInner: THREE.Line | null;
  showRangeRings: boolean;
  advisorOn: boolean;
  flagMode: 'obvious'|'subtle'|'off';
  orderLog: {kind:string; unit:string; t:number}[];
  extraRings: THREE.Mesh[];
  objectiveMarker: THREE.Mesh | null;
  flagTexCache: any;
  nextUnitId: number;
  usedPartKeys: string[];
  unitMeshes: any;
  advisorAction: (() => void) | null;
  advisorCooldownUntil: number;
  advisorDismissedUntil: number;
  sepAcc: number;
  simming: boolean;
  hudCache: Record<string,string>;
  minimapTick: number;
  panelBuilds: number;
  panelStructSig: string;
  briefingScenario: ScenarioDef;
  briefingSide: Side;
  menuSort: 'chapters'|'chrono';
  customOpts: { difficulty: string; size: string; terrain: number; side: string };
  keys: any;
  previewGroup: THREE.Group | null;
  previewState: { cx:number; cz:number; facing:number; width:number; ranks:number; valid:boolean } | null;
  previewCancelled: boolean;
  pointers: any;
  dragStart: { x:number; y:number } | null;
  rightDragStart: { x:number; z:number; cx:number; cy:number } | null;
  pinchDist: number;
  pinchAngle: number;
  pinchMid: { x: number; y: number };
  twistAcc: number;
  boxMode: boolean;
  selSig: string;
  selExpanded: boolean;
  infoTimer: number;
  lastT: any;
  fpsCount: number;
  fpsTime: number;
  fps: number;
  hudTimer: number;
  frameCount: number;
}
export const G: GameState = {
  RAPIER: null,
  rng: mulberry32(12345),
  audio: new BattleAudio(),
  phase: 'menu',
  scenario: MENU_SCENARIOS[0],
  playerSide: 'a',
  aiVsAi: false,
  difficulty: 'normal',
  showBoxes: false,
  boxGroup: null,
  quality: new URLSearchParams(location.search).get('quality')==='low' ||
  (window.matchMedia?.('(pointer:coarse)').matches && !new URLSearchParams(location.search).has('quality'))
  ? 'low' : 'high',
  // Troops per unit: ?men=1|1.5|2 (QA/bench override) wins, then the
  // player's saved choice, then Standard (1). Default stays 1 until
  // the bench matrix completes and Ian's iPhone gate passes Huge;
  // flipping it is this one return value. See
  // docs/changelog/troop-density.md.
  menScale: (() => {
    const q = parseFloat(new URLSearchParams(location.search).get('men') || '');
    if (q === 1 || q === 1.5 || q === 2) return q;
    try {
      const saved = parseFloat(localStorage.getItem('boe-men-scale') || '');
      if (saved === 1 || saved === 1.5 || saved === 2) return saved;
    } catch { /* private mode: fall through to default */ }
    return 1;
  })(),
  units: [],
  features: [],
  physBodies: [],
  particles: [],
  battleTime: 0,
  speedMul: 1,
  paused: false,
  winner: null,
  winReason: '',
  routedEver: false,
  selected: [],
  groups: {},
  alarm: 0,
  objectivePhase: 0,
  captureTimer: 0,
  holdTimer: 0,
  holdSquarePhase: 'idle',
  raidScore: 0,
  suppliesBurned: 0,
  sultanTentStruck: false,
  decoyActiveUntil: 0,
  ambushSprung: false,
  gatehouseCaptured: false,
  gatehouseTimer: 0,
  oilCd: 0,
  oilWarned: false,
  wallSegments: [],
  wallStairs: [],
  earthSegments: [],
  initialMen: { a: 0, b: 0 },
  stats: { shotsFired: 0, cannonFired: 0, charges: 0 },
  trees: [],
  treeGrid: new Map<string, typeof G.trees>(),
  scheduledHits: [],
  gunQueue: [],
  markers: [],
  smokeBank: null,
  pendingOrders: [],
  worldGroup: null,
  rapierWorld: null,
  rapierReady: false,
  rapierPromise: null,
  cam: { x: 0, z: 60, yaw: 0, dist: 190, pitch: 0.8 },
  rotateDismissed: false,
  parts: {},
  particlePoints: null,
  rangeRing: null,
  rangeRingInner: null,
  showRangeRings: true,
  advisorOn: true,
  flagMode: 'obvious',
  orderLog: [],
  extraRings: [],
  objectiveMarker: null,
  flagTexCache: new Map<FlagKey, THREE.CanvasTexture>(),
  nextUnitId: 1,
  usedPartKeys: [],
  unitMeshes: new Map<number, UnitMesh>(),
  advisorAction: null,
  advisorCooldownUntil: 0,
  advisorDismissedUntil: 0,
  sepAcc: 0,
  simming: false,
  hudCache: {},
  minimapTick: 0,
  panelBuilds: 0,
  panelStructSig: '',
  briefingScenario: MENU_SCENARIOS[0],
  briefingSide: 'a',
  menuSort: 'chapters',
  customOpts: { difficulty: 'normal', size: 'standard', terrain: 0, side: 'red' },
  keys: new Set<string>(),
  previewGroup: null,
  previewState: null,
  previewCancelled: false,
  pointers: new Map<number, PointerState>(),
  dragStart: null,
  rightDragStart: null,
  pinchDist: 0,
  pinchAngle: 0,
  pinchMid: { x: 0, y: 0 },
  twistAcc: 0,
  boxMode: false,
  selSig: '',
  selExpanded: false,
  infoTimer: 0,
  lastT: performance.now(),
  fpsCount: 0,
  fpsTime: 0,
  fps: 0,
  hudTimer: 0,
  frameCount: 0,
};
