// core.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import { SmokeBank } from './art/smoke';
import { BattleAudio } from './audio';
import { mulberry32 } from './ballistics';
import { UNITS, WEAPONS, type UnitDef } from './data';
import { type FlagKey } from './flags';
import { HISTORY } from './history';
import { type PointerState } from './input';
import { FACTION_TRAITS, MEDIEVAL_FACTION_IDS, MEDIEVAL_HISTORY, MEDIEVAL_SCENARIOS, MEDIEVAL_UNITS, MEDIEVAL_WEAPONS } from './medieval';
import { SCENARIOS, type Feature, type ScenarioDef, type Side } from './scenarios';
import { type PartMeshes } from './scene';
import { type UnitMesh } from './units';
import { type StairNode, type WallSegment } from './walls';
import * as THREE from 'three';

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

export const ALL_SCENARIOS: ScenarioDef[] = [...SCENARIOS, ...MEDIEVAL_SCENARIOS];

export const ROMANIAN_IDS = SCENARIOS.map(s2 => s2.id);

export const FACTION_IDS: Record<string, {a:string;b:string}> = {
  sarmizegetusa:{a:'rome',b:'dacia'}, posada:{a:'wallachia',b:'hungary'},
  rovine:{a:'wallachia',b:'ottoman'}, targoviste:{a:'wallachia',b:'ottoman'},
  vaslui:{a:'moldavia',b:'ottoman'}, calugareni:{a:'wallachia',b:'ottoman'},
  plevna:{a:'romania1877',b:'ottoman1877'}, custom:{a:'redcoats',b:'bluecoats'},
  siege:{a:'besieger',b:'garrison'}, ...MEDIEVAL_FACTION_IDS,
};

export function traitMods(side: Side): Record<string, number> {
  const ids = FACTION_IDS[G.scenario.id];
  const fac = ids ? (FACTION_TRAITS as any)[side === 'a' ? ids.a : ids.b] : null;
  const out: Record<string, number> = {};
  if (fac) for (const t of fac.traits) for (const k in t.mods) out[k] = (out[k] ?? (k.endsWith('Mult') ? 1 : 0)) * (k.endsWith('Mult') ? t.mods[k] : 1) + (k.endsWith('Mult') ? 0 : t.mods[k]);
  return out;
}

export function doctrineText(side: Side): string {
  const ids = FACTION_IDS[G.scenario.id];
  const fac = ids ? (FACTION_TRAITS as any)[side === 'a' ? ids.a : ids.b] : null;
  return fac ? fac.traits.map((t:any) => `${t.label}: ${t.detail}`).join(' ') : '';
}

// ============================================================ types / state
export type Phase = 'menu' | 'briefing' | 'battle' | 'results';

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

export interface PhysBody {
  body: any; mesh: THREE.Object3D; kind: string; unit: Unit | null;
  life: number; radius: number; pierced: number; hitSet: Set<Soldier>;
}

export interface FeatureRT { def: Feature; group: THREE.Group; hp: number; destroyed: boolean; burned: boolean }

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
  rangeRing: THREE.Line | null;
  rangeRingInner: THREE.Line | null;
  rangeLabel: THREE.Sprite | null;
  rangeLabelText: string;
  showRangeRings: boolean;
  advisorOn: boolean;
  flagMode: 'obvious'|'subtle'|'off';
  orderLog: {kind:string; unit:string; t:number}[];
  extraRings: THREE.Line[];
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
  scenario: SCENARIOS[0],
  playerSide: 'a',
  aiVsAi: false,
  difficulty: 'normal',
  showBoxes: false,
  boxGroup: null,
  quality: new URLSearchParams(location.search).get('quality')==='low' ||
  (window.matchMedia?.('(pointer:coarse)').matches && !new URLSearchParams(location.search).has('quality'))
  ? 'low' : 'high',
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
  rangeLabel: null,
  rangeLabelText: '',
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
  briefingScenario: SCENARIOS[0],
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
