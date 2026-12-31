// Shared harness for movement-units.test.mjs + animation-units.test.mjs.
//
// Why a harness instead of importing src/movement.ts / src/units.ts /
// src/render.ts: those modules use extensionless imports and DOM/THREE
// state, so node cannot import them (same reason collision.test.mjs and
// ai-stall.test.mjs extract pure cores). Strategy, in descending order of
// fidelity:
//  1. REAL code, extracted and transpiled: the PURE COLLISION CORE from
//     movement.ts (separation solver, contact seek, fold, pressure),
//     formationSlots/computeFormationSlots/slotWorld/assignPhaseGroups/
//     poseFor from units.ts, and the feature-collision resolver +
//     disorder model from movement.ts. Free variables (G, clamp,
//     groundH, ARTILLERY, BLOCKING...) are injected as stubs.
//  2. MIRRORED steering (unit-centre turn/advance + man-to-slot step in
//     updateUnitMovement is inline, not extractable): every numeric
//     constant is PARSED from movement.ts at load time, so tuning changes
//     flow into the mirror automatically, and the direction/sign lines
//     are pinned as static contracts (assertSteeringContracts) so a sign
//     flip in the real code fails these suites instead of silently
//     diverging from the mirror. If the circles/movement lane refactors
//     those lines, update the contract + mirror together - that is the
//     point of the pin.
//  3. Scenario/unit data is imported for real via tests/data-helper.mjs
//     (registry battles + merged era tables; the old core.ts Object.assign
//     merge and schiltron/Agincourt-mud tweaks are baked into src/data).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { SCENARIOS, MEDIEVAL_SCENARIOS } from './data-helper.mjs';
import { SIEGE, customBattleScenario } from '../src/data/custom.ts';
import { WESTERN_MEDIEVAL_UNITS as MEDIEVAL_UNITS } from '../src/data/units/western-medieval.ts';
import { WESTERN_MEDIEVAL_WEAPONS as MEDIEVAL_WEAPONS } from '../src/data/weapons/western-medieval.ts';
import { UNITS } from '../src/data/units/index.ts';
import { WEAPONS, ARTILLERY } from '../src/data/weapons/index.ts';
import { chargeTurnCap, mulberry32 } from '../src/ballistics.ts';
import { foldSlotsToWidth } from '../src/pathfind.ts';
export { foldSlotsToWidth };

export { mulberry32 };
export const srcOf = (file) => readFileSync(new URL(file, import.meta.url), 'utf8');
export const movementSrc = srcOf('../src/movement.ts');
export const unitsSrc = srcOf('../src/units.ts');
export const renderSrc = srcOf('../src/render.ts');
export const artSrc = srcOf('../src/art/art.ts');
export const mainSrc = srcOf('../src/main.ts');
export const simSrc = srcOf('../src/sim.ts');
export const coreSrc = srcOf('../src/core.ts');

// ---- merged unit table from the data registry (era files merged once) ----
export const DEFS = { ...UNITS };
export const ALL_BATTLES = [...SCENARIOS, ...MEDIEVAL_SCENARIOS, SIEGE,
  customBattleScenario(1, 0, false, 1)];

// ---- extraction ------------------------------------------------------------
/** Slice one top-level function declaration out of a TS source file.
 *  Body opens at the first `{\n` after the name (return-type braces are
 *  inline); brace counting then finds the end. Template literals in the
 *  extracted functions are brace-balanced. */
export function extractFnText(src, name, file = '?') {
  const re = new RegExp(`(?:export\\s+)?function\\s+${name}\\s*\\(`);
  const m = re.exec(src);
  assert.ok(m, `${name} not found in ${file} - extraction contract broken, update harness`);
  const open = src.indexOf('{\n', m.index);
  assert.ok(open > 0, `${name} body not found in ${file}`);
  let depth = 0, j = open;
  for (; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}' && --depth === 0) { j++; break; }
  }
  assert.equal(depth, 0, `${name} unbalanced braces in ${file}`);
  return src.slice(m.index, j);
}

/** Transpile extracted TS declarations and evaluate with stub free vars. */
export function evalExtracted(texts, stubs = {}, exportNames = []) {
  const tail = exportNames.map(n => `exports.${n} = ${n};`).join('\n');
  const js = ts.transpileModule(texts.join('\n') + '\n' + tail,
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const names = Object.keys(stubs);
  const mod = { exports: {} };
  new Function('module', 'exports', ...names, js)(mod, mod.exports, ...names.map(n => stubs[n]));
  return mod.exports;
}

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export function angDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// units.ts real functions. G.battleTime is mutable so poseFor tests can
// drive the volley/reload clock; groundH is flat (slotWorld terrain bend
// is a render-dressing offset, not steering; flat keeps facing math exact).
export const unitsG = { battleTime: 0 };
export const PHASE_GROUPS = (() => {
  const m = /export const PHASE_GROUPS = (\d+);/.exec(unitsSrc);
  assert.ok(m, 'PHASE_GROUPS const in units.ts');
  return Number(m[1]);
})();
export const unitsFns = evalExtracted(
  // Troop-density pure block + scaledRanks: computeFormationSlots reads
  // the density snapshot (battleMenScale/Footprint, stubbed to standard
  // 1x deep here so these suites keep testing authored geometry).
  ['const unitWidthCache = new WeakMap();', // engine-core width cache
   unitsSrc.slice(unitsSrc.indexOf('// === PURE TROOP DENSITY BEGIN ==='),
     unitsSrc.indexOf('// === PURE TROOP DENSITY END ===')),
   extractFnText(unitsSrc, 'scaledRanks', 'units.ts'),
   ...['aliveMen', 'formationSlots', 'computeFormationSlots', 'slotWorld',
   'unitWidth', 'assignPhaseGroups', 'poseFor']
    .map(n => extractFnText(unitsSrc, n, 'units.ts'))],
  { G: unitsG, clamp, ARTILLERY, WEAPONS, PHASE_GROUPS, groundH: () => 0,
    battleMenScale: 1, battleMenFootprint: 'deep' });

// movement.ts pure collision core (real solver/seek/fold/pressure).
export const pure = (() => {
  const begin = movementSrc.indexOf('// === PURE COLLISION CORE BEGIN ===');
  const end = movementSrc.indexOf('// === PURE COLLISION CORE END ===');
  assert.ok(begin > 0 && end > begin, 'pure collision core markers in movement.ts');
  return evalExtracted([movementSrc.slice(begin, end)]);
})();

// movement.ts feature collision + disorder (real code, stubbed G).
export const moveG = { features: [], treeGrid: new Map(), battleTime: 0, scenario: { id: 'test', zones: [] } };
const BLOCKING = (() => {
  const m = /export const BLOCKING = new Set\(\[([^\]]+)\]\);/.exec(movementSrc);
  assert.ok(m, 'BLOCKING set in movement.ts');
  return new Set([...m[1].matchAll(/'(\w+)'/g)].map(x => x[1]));
})();
const horseSamplesText = (() => {
  const m = /const HORSE_SAMPLES = \[[\s\S]*?\n\];/.exec(movementSrc);
  assert.ok(m, 'HORSE_SAMPLES in movement.ts');
  return m[0];
})();
const mountedRadiusText = /export const MOUNTED_FEATURE_RADIUS = ([\d.]+);/.exec(movementSrc);
assert.ok(mountedRadiusText, 'MOUNTED_FEATURE_RADIUS in movement.ts');
export const featureFns = evalExtracted([
  `const MOUNTED_FEATURE_RADIUS = ${mountedRadiusText[1]};`,
  horseSamplesText,
  'const lastResolved = new WeakMap();',
  // Perf lane: resolvePointCollision reads cached kind lists, tree
  // neighbourhood memo and pooled mounted-collision scratch.
  'const featureListCache = new WeakMap();',
  'let treeMemoGrid = null, treeMemoCx = 0, treeMemoCz = 0;',
  'const treeMemoBuckets = new Array(9);',
  'const mountedScratchP = { x: 0, z: 0 };',
  'const mountedScratchPrev = { x: 0, z: 0 };',
  'const BARRICADE_TAG = \'barricade\';',
  extractFnText(movementSrc, 'isBarricadeFeature', 'movement.ts'),
  extractFnText(movementSrc, 'featureLists', 'movement.ts'),
  extractFnText(movementSrc, 'sweptPrev', 'movement.ts'),
  extractFnText(movementSrc, 'resolvePointCollision', 'movement.ts'),
  extractFnText(movementSrc, 'resolveFeatureCollision', 'movement.ts'),
  extractFnText(movementSrc, 'resolveMountedCollision', 'movement.ts'),
  // disorder model: state WeakMap + hash01 are module-private in movement.ts
  'const disorderState = new WeakMap();',
  'const hash01 = (n) => { const s = Math.sin(n) * 43758.5453; return s - Math.floor(s); };',
  extractFnText(movementSrc, 'disorderTarget', 'movement.ts'),
  extractFnText(movementSrc, 'updateDisorder', 'movement.ts'),
  extractFnText(movementSrc, 'unitDisorder', 'movement.ts'),
  'exports.__hash01 = hash01;',
], { G: moveG, clamp, angDiff, BLOCKING,
  isDeployableKind: (k) => k === 'earthwork' || k === 'gabion' || k === 'cheval',
  // Terrain Lane F disorder inputs: flat open ground in the harness
  // (terrain cohesion itself is pinned in terrain-combat.test.mjs).
  terrainField: () => ({}),
  sampleAt: () => ({ surface: 0, canopy: 0, wetness: 0, waterDepth: 0, roadClass: null, hedge: 0 }),
  // Pike disorder inputs (lane D): pure model pinned in pikes.test.mjs;
  // harness ground is flat open, so the pike term contributes 0 here.
  isPikeWeapon: (w) => w === 'pike',
  pikeGroundFromSurface: () => 'open',
  pikeDisorderTarget: () => 0,
  Surface: { Marsh: 4, Mud: 3 },
  isCrossingSurface: () => false,
  slopeAlong: () => 0 },
  ['resolveFeatureCollision', 'resolveMountedCollision', 'updateDisorder', 'unitDisorder']);
export const hash01 = featureFns.__hash01;

// ---- steering constants parsed from movement.ts -----------------------------
function parseNum(re, label) {
  const m = re.exec(movementSrc);
  assert.ok(m, `steering constant not found: ${label} - movement.ts changed, update harness mirror`);
  return Number(m[1]);
}
export const STEER = {
  turnMounted: parseNum(/: u\.def\.mounted \? ([\d.]+)/, 'turnRate mounted (routing/dismounted fallback; gait cap is chargeTurnCap)'),
  turnFoot: parseNum(/isPikeWeapon\(u\.def\.weapon\) \? pikeTurnRate\(u\.formation\) : ([\d.]+);/, 'turnRate foot'),
  alignedArc: parseNum(/const aligned = Math\.abs\(angDiff\(wantFacing, u\.facing\)\) < ([\d.]+);/, 'aligned arc'),
  runMounted: parseNum(/wantRun \? \(u\.def\.mounted \? ([\d.]+) : [\d.]+\)/, 'run mult mounted'),
  runFoot: parseNum(/wantRun \? \(u\.def\.mounted \? [\d.]+ : ([\d.]+)\)/, 'run mult foot'),
  unalignedFactor: parseNum(/if \(!aligned && !routingNow\) speed \*= mounted \? ([\d.]+) : [\d.]+;/, 'unaligned factor mounted (routers exempt: lane K)'),
  unalignedFoot: parseNum(/if \(!aligned && !routingNow\) speed \*= mounted \? [\d.]+ : ([\d.]+);/, 'unaligned factor foot'),
  arrivalRadius: parseNum(/const d = Math\.hypot\(u\.destX-u\.x, u\.destZ-u\.z\);\s*\n\s*if \(d < ([\d.]+)\)/, 'arrival radius'),
  speedNowLerp: parseNum(/const step = Math\.min\(d, speed\*dt\);[\s\S]{0,420}?u\.speedNow = lerp\(u\.speedNow, speed, mounted \? ([\d.]+) : [\d.]+\)/, 'speedNow lerp mounted'),
  speedNowLerpFoot: parseNum(/u\.speedNow = lerp\(u\.speedNow, speed, mounted \? [\d.]+ : ([\d.]+)\)/, 'speedNow lerp foot'),
  slotWalkMult: parseNum(/let maxStep = \(u\.def\.speed \* \(wantRun\?\(u\.def\.mounted&&!u\.dismounted\?[\d.]+:[\d.]+\)\:([\d.]+)\)/, 'slot walk mult'),
  slotRunMult: parseNum(/let maxStep = \(u\.def\.speed \* \(wantRun\?\(u\.def\.mounted&&!u\.dismounted\?[\d.]+:([\d.]+)\)/, 'slot run mult foot'),
  slotRunMultMounted: parseNum(/let maxStep = \(u\.def\.speed \* \(wantRun\?\(u\.def\.mounted&&!u\.dismounted\?([\d.]+):/, 'slot run mult mounted'),
  slotCatchup: parseNum(/let maxStep = \(u\.def\.speed \* \(wantRun\?\(u\.def\.mounted&&!u\.dismounted\?[\d.]+:[\d.]+\)\:[\d.]+\) \+ d\*([\d.]+)\) \* dt/, 'slot catchup'),
  slotDeadband: parseNum(/const deadband = idleFormed \? [\d.]+ : ([\d.]+);/, 'slot deadband'),
  idleDeadband: parseNum(/const deadband = idleFormed \? ([\d.]+) : [\d.]+;/, 'idle dressed tolerance'),
  nearEnemyCap: parseNum(/maxStep = Math\.min\(maxStep \* \.5, ([\d.]+) \* dt\);/, 'near-enemy slot cap'),
  engagedMountedCap: parseNum(/\(u\.chargeCd > 0 \|\| unitContactInfo\(u\)\.contactMen > 0\)\)\s*\n\s*speed = Math\.min\(speed, ([\d.]+)\);/, 'engaged mounted cap (post-impact only)'),
  seekRadiusFoot: parseNum(/near\.dist < \(u\.def\.mounted \? [\d.]+ : ([\d.]+)\)/, 'seek radius foot'),
  seekRadiusMounted: parseNum(/near\.dist < \(u\.def\.mounted \? ([\d.]+) : [\d.]+\)/, 'seek radius mounted'),
  chargeSeekCutoff: parseNum(/!\(u\.def\.mounted && u\.speedNow > ([\d.]+)\)/, 'charge seek cutoff'),
};

/** Direction/sign lines of the mirrored steering. If movement.ts flips a
 *  sign, these fail even though the mirror still passes - that is the
 *  red-green tripwire for idle steering and facing. */
export function assertSteeringContracts() {
  const lines = [
    [/const wantFacing = Math\.atan2\(tx-u\.x, -\(tz-u\.z\)\);/, 'centre wantFacing atan2(tx-x, -(tz-z))'],
    [/u\.facing = turnFacingToward\(u\.facing, wantFacing, dt, effTurnRate\);/, 'centre turn toward wantFacing (width-capped rate, no snap)'],
    [/formationTurnRate\(turnRate, getWidth\(\),/, 'wheel rate capped by formation width (cached slots width, perf lane)'],
    [/assignSlotsOptimal\(/, 'slot assignment is global-greedy + swap improvement'],
    [/foldSlotsToWidth\(rawSlots, narrowHalf!/, 'narrowed march folds slots to lane width'],
    [/u\.x \+= \(tx-u\.x\)\/d \* step; u\.z \+= \(tz-u\.z\)\/d \* step;/, 'centre steps toward target'],
    [/const dx = w\.x-m\.x, dz = w\.z-m\.z, d = Math\.hypot\(dx,dz\);/, 'man slot delta toward slot'],
    [/if \(!slotBlocked && d > deadband\) \{[\s\S]{0,220}?m\.x \+= dx\/d\*st; m\.z \+= dz\/d\*st;/, 'man steps toward slot (not away)'],
    [/const cosF = Math\.cos\(-u\.facing\), sinF = Math\.sin\(-u\.facing\);/, 'slot assignment inverse rotation'],
    [/let pf = pressureSpeedFactor\(unitContactInfo\(u\)\.pressure, speed\);/, 'pressure drag wiring'],
    [/G\.sepAcc \+= dt; if \(G\.sepAcc >= \.1\) \{ applySeparation\(G\.sepAcc\); G\.sepAcc = 0; \}/, 'separation 10Hz schedule (sim.ts)'],
  ];
  for (const [re, label] of lines) {
    const hay = label.includes('sim.ts') ? simSrc : movementSrc;
    assert.ok(re.test(hay), `steering contract broken: ${label}`);
  }
  assert.ok(!/u\.facing = u\.destFacing/.test(movementSrc),
    'arrival must never snap facing to destFacing (square twist)');
  // slotWorld facing convention (extracted real code, but pin the signs):
  // local +x right (cos,sin), local +z rear (-sin,cos) - depth behind centre.
  assert.ok(/return \{ x: u\.x \+ lx\*cos - lz\*sin, z: u\.z \+ lx\*sin \+ lz\*cos \};/.test(unitsSrc),
    'slotWorld rotation signs (facing 0 = north/-z, local +z = rear)');
  // friendly avoidance wiring: real pure step, idle anchors (circles fix)
  assert.ok(/friendlyAvoidanceStep\(fillFriendly\(sepFriendlyA, a\), fillFriendly\(sepFriendlyB, b\), minD, dt\)/.test(movementSrc),
    'applySeparation routes through friendlyAvoidanceStep');
  assert.ok(/out\.mobility = routing \? 0 : active \? 1 : \.08;/.test(movementSrc),
    'friendlyBody mobility: routing 0 / active 1 / idle .08');
}

// ---- unit factory + mirrored step -------------------------------------------
let nextId = 1, nextRenderIdx = 0;
export function makeUnit(defKey, opts = {}) {
  const def = DEFS[defKey];
  assert.ok(def, `unit def ${defKey}`);
  const count = opts.count ?? Math.max(6, Math.round(def.men * (opts.scale ?? 1)));
  const rng = mulberry32(opts.seed ?? 1234);
  const u = {
    id: opts.id ?? nextId++, defKey, def, side: opts.side ?? 'a', name: def.name,
    x: opts.x ?? 0, z: opts.z ?? 0, facing: opts.facing ?? 0,
    destX: 0, destZ: 0, hasDest: false, destFacing: null,
    width: opts.width ?? 0,
    formation: opts.formation || (def.artillery ? 'line' : def.formations[0]),
    men: [], initial: count, fatigue: 0, state: opts.state ?? 'steady',
    reload: 99, ammo: 0, fireAtWill: true, run: !!opts.run, meleeMode: false,
    order: 'idle', target: null, plan: 'hold', hidden: false, revealed: true,
    tag: '', recentCas: 0, speedNow: 0, volleyAt: -99, engaged: false,
    onWall: false, wallBlend: 0, wallPath: [], wallSeg: null, ladderT: 0,
    slotsCache: null, slotsKey: '', stillSince: 0, shattered: false,
    dismounted: false, banner: null, guns: [],
    // harness-only knobs (terrain/pressure are inputs, not mirrored state)
    _terrainFactor: opts.terrainFactor ?? 1, _pressure: 0, _assignKey: null,
    _narrowHalf: opts.narrowHalf ?? null, _turnEpoch: 0, _turnFacing: opts.facing ?? 0,
  };
  for (let i = 0; i < count; i++) u.men.push({
    unit: u, x: u.x, y: 0, z: u.z, alive: true, deadT: 0,
    phase: rng() * Math.PI * 2, slotX: 0, slotZ: 0,
    flingX: 0, flingY: 0, flingZ: 0, renderIdx: nextRenderIdx++, slotIdx: i,
    // metrics
    _x0: 0, _z0: 0, _path: 0, _turn: 0, _lastHeading: null, _maxStep: 0,
  });
  dressMen(u);
  return u;
}
/** Place men exactly on their slots (createUnits behaviour). */
export function dressMen(u) {
  const slots = unitsFns.formationSlots(u);
  u.men.forEach((m, i) => {
    const s = slots[i] || { x: 0, z: 0 };
    m.slotX = s.x; m.slotZ = s.z; m.slotIdx = i;
    const w = unitsFns.slotWorld(u, s);
    m.x = w.x; m.z = w.z; m._x0 = w.x; m._z0 = w.z;
    m._path = 0; m._turn = 0; m._lastHeading = null; m._maxStep = 0;
  });
  u._assignKey = u.slotsKey + '|' + u.men.filter(m => m.alive).length +
    '|' + (u._narrowHalf ? u._narrowHalf.toFixed(1) : '-') + '|' + (u._turnEpoch ?? 0);
  u._assignFormation = u.formation;
  u._turnFacing = u.facing;
  u._assignEpoch = u._turnEpoch ?? 0;
}
export function resetMetrics(u) {
  for (const m of u.men) {
    m._x0 = m.x; m._z0 = m.z; m._path = 0; m._turn = 0;
    m._lastHeading = null; m._maxStep = 0;
  }
}
function track(m, px, pz, dt) {
  const dx = m.x - px, dz = m.z - pz, d = Math.hypot(dx, dz);
  m._path += d;
  if (dt > 0) m._maxStep = Math.max(m._maxStep, d / dt);
  if (d > 1e-4) {
    const h = Math.atan2(dx, -dz);
    if (m._lastHeading !== null) m._turn += Math.abs(angDiff(h, m._lastHeading));
    m._lastHeading = h;
  }
}

/** Mirror of updateUnitMovement's centre steering + man-to-slot step
 *  (no ladders/walls/fold/seek; seek is exercised via the real pure core).
 *  opts: {tx,tz,wantRun,arrive} explicit target, else u.hasDest/order. */
export function stepUnit(u, dt, opts = {}) {
  moveG.battleTime += dt;
  const alive = u.men.filter(m => m.alive);
  if (!alive.length || u.state === 'destroyed' || u.state === 'escaped') { u.speedNow = 0; return; }
  let tx = u.x, tz = u.z, wantMove = false, wantRun = u.run;
  if (opts.tx !== undefined) { tx = opts.tx; tz = opts.tz; wantMove = true; wantRun = opts.wantRun ?? u.run; }
  else if (u.state === 'routing') {
    tx = u.x * .55; tz = opts.exitZ ?? 175; wantMove = true; wantRun = true;
  } else if (u.hasDest) {
    const d = Math.hypot(u.destX - u.x, u.destZ - u.z);
    if (d < STEER.arrivalRadius) {
      u.hasDest = false; u.order = 'idle'; // destFacing dressed by idle turn, no snap
    } else { tx = u.destX; tz = u.destZ; wantMove = true; }
  }
  if (wantMove) {
    const wantFacing = Math.atan2(tx - u.x, -(tz - u.z));
    const turnRate = u.def.mounted && !u.dismounted && u.state !== 'routing'
      ? chargeTurnCap(u.speedNow, true)
      : u.def.mounted ? STEER.turnMounted : STEER.turnFoot;
    const braced = ['square', 'schiltron', 'shieldwall', 'testudo'].includes(u.formation);
    const effTurnRate = u.state === 'routing' ? turnRate
      : pure.formationTurnRate(turnRate, unitsFns.unitWidth(u), braced);
    u.facing = pure.turnFacingToward(u.facing, wantFacing, dt, effTurnRate);
    const aligned = Math.abs(angDiff(wantFacing, u.facing)) < STEER.alignedArc;
    let speed = u.def.speed * (wantRun ? (u.def.mounted ? STEER.runMounted : STEER.runFoot) : 1);
    if (u.formation === 'square' || u.formation === 'shieldwall' || u.formation === 'testudo') speed *= .52;
    if (u.formation === 'schiltron') speed *= .45;
    if (u.formation === 'column') speed *= 1.12;
    if (u.def.mounted && !u.dismounted) speed = Math.min(speed, 12.6); // column gallop cap mirror
    if (u.def.artillery) speed = Math.min(speed, 1.5);
    speed *= u._terrainFactor;
    if (u.dismounted) speed = Math.min(speed, 1.9);
    speed *= clamp(1 - u.fatigue * .0035, .62, 1);
    if (!aligned) speed *= (u.def.mounted && !u.dismounted) ? STEER.unalignedFactor : STEER.unalignedFoot;
    if (u.state !== 'routing') speed *= pure.pressureSpeedFactor(u._pressure, speed);
    if (u.engaged && u.def.mounted) speed = Math.min(speed, STEER.engagedMountedCap);
    const d = Math.hypot(tx - u.x, tz - u.z);
    const step = Math.min(d, speed * dt);
    if (d > .01) { u.x += (tx - u.x) / d * step; u.z += (tz - u.z) / d * step; }
    u.speedNow = lerp(u.speedNow, speed, (u.def.mounted && !u.dismounted) ? STEER.speedNowLerp : STEER.speedNowLerpFoot);
    u._lastMoveAt = moveG.battleTime;
    u.fatigue = clamp(u.fatigue + dt * (wantRun ? (u.def.mounted ? 1.35 : .8) : (u.def.mounted ? .38 : .16)), 0, 100);
    u._lastSpeedCap = speed;
  } else {
    u.speedNow = lerp(u.speedNow, 0, .2);
    u.fatigue = clamp(u.fatigue - dt * (u.engaged ? .12 : 1.05), 0, 100);
    if (u.destFacing !== null && !u.hasDest) {
      const braced = ['square', 'schiltron', 'shieldwall', 'testudo'].includes(u.formation);
      u.facing = pure.turnFacingToward(u.facing, u.destFacing, dt,
        pure.formationTurnRate(1.2, unitsFns.unitWidth(u), braced));
    }
    u._lastSpeedCap = 0;
  }
  u.x = clamp(u.x, -232, 232); u.z = clamp(u.z, -172, 172);
  if (moveG.features.length && !u.onWall)
    featureFns.resolveFeatureCollision(u, 2.2, true, false);
  // narrowed-march fold mirror (real foldSlotsToWidth from pathfind.ts)
  const rawSlots = unitsFns.formationSlots(u);
  const foldable = u._narrowHalf !== null && u._narrowHalf !== undefined &&
    !u.def.artillery && u.formation !== 'square' && u.formation !== 'schiltron';
  const slots = foldable
    ? foldSlotsToWidth(rawSlots, u._narrowHalf,
        u.def.mounted ? 1.7 : .82, u.def.mounted ? 2.6 : 1.15)
    : rawSlots;
  // wheel/about-face re-dress epoch mirror
  if (u._turnFacing === undefined) { u._turnFacing = u.facing; u._turnEpoch = 0; }
  if ((wantMove || u.destFacing !== null) && !u.engaged &&
      Math.abs(angDiff(u.facing, u._turnFacing)) > 1.15) {
    u._turnEpoch++; u._turnFacing = u.facing;
  }
  const assignKey = u.slotsKey + '|' + alive.length +
    '|' + (foldable ? u._narrowHalf.toFixed(1) : '-') + '|' + u._turnEpoch;
  if (u._assignKey !== assignKey) {
    u._assignKey = assignKey;
    const prevEpoch = u._assignEpoch;
    u._assignEpoch = u._turnEpoch;
    const cosF = Math.cos(-u.facing), sinF = Math.sin(-u.facing);
    const localOf = (m) => {
      const dx = m.x - u.x, dz = m.z - u.z;
      return { lx: dx * cosF - dz * sinF, lz: dx * sinF + dz * cosF };
    };
    if (u.formation === 'square' || u.formation === 'schiltron') {
      const keepSlots = u._assignFormation === u.formation &&
        prevEpoch === u._turnEpoch &&
        alive.every(m => m.slotIdx >= 0 && m.slotIdx < slots.length) &&
        new Set(alive.map(m => m.slotIdx)).size === alive.length;
      if (!keepSlots) {
        const men = alive.map(m => ({ m, ...localOf(m) }))
          .sort((a, b) => Math.atan2(a.lz, a.lx) - Math.atan2(b.lz, b.lx));
        const ring = slots.map((s2, i) => ({ s: s2, i }))
          .sort((a, b) => Math.atan2(a.s.z, a.s.x) - Math.atan2(b.s.z, b.s.x));
        const pick = (k, r) =>
          ring[Math.floor((k * ring.length) / Math.max(1, men.length) + r) % ring.length];
        let bestRot = 0, bestCost = Infinity;
        for (let r = 0; r < ring.length; r++) {
          let cost = 0;
          for (let k = 0; k < men.length; k++) {
            const s2 = pick(k, r).s;
            cost += (s2.x - men[k].lx) ** 2 + (s2.z - men[k].lz) ** 2;
            if (cost >= bestCost) break;
          }
          if (cost < bestCost) { bestCost = cost; bestRot = r; }
        }
        men.forEach((e, k) => { e.m.slotIdx = pick(k, bestRot).i; });
      }
    } else {
      const assigned = pure.assignSlotsOptimal(alive.map(m => localOf(m)), slots);
      alive.forEach((m, i) => { if (assigned[i] >= 0) m.slotIdx = assigned[i]; });
    }
  }
  u._assignFormation = u.formation;
  const disorder = featureFns.updateDisorder(u, dt);
  const routing = u.state === 'routing';
  const halfWidth = unitsFns.unitWidth(u) / 2 + 1;
  for (const m of alive) {
    const px = m.x, pz = m.z;
    const s = slots[m.slotIdx] || slots[0] || { x: 0, z: 0 };
    m.slotX = s.x; m.slotZ = s.z;
    let lx = s.x, lz = s.z, speedFactor = 1;
    if (disorder > .01) {
      const h1 = hash01(m.phase * 127.1 + u.id * 17.3);
      const h2 = hash01(m.phase * 311.7 + u.id * 29.1);
      const h3 = hash01(m.phase * 74.7 + u.id * 7.7);
      const ang = h1 * Math.PI * 2 + moveG.battleTime * (h3 - .5) * .12 * disorder;
      const mag = disorder * (u.def.mounted ? 3.8 : 2.0) * (routing ? 1.8 : 1) *
        (u.engaged && !routing ? .45 : 1) * (.25 + .75 * h2);
      lx += Math.cos(ang) * mag;
      lz += Math.sin(ang) * mag;
      if (routing) {
        lz += (h2 - .5) * 2 * disorder * (u.def.mounted ? 7 : 5.5);
        speedFactor = 1 + (h3 - .5) * .85;
      } else {
        speedFactor = 1 + disorder * (h3 - .5) * .45;
        if (u.engaged) {
          const frontness = Math.exp(-Math.max(0, s.z) / 2.5);
          const centerness = 1 - Math.min(1, Math.abs(s.x) / halfWidth) * .45;
          lz -= disorder * (u.def.mounted ? 2.6 : 1.6) * frontness * centerness * (.4 + .9 * h1);
        }
      }
    }
    const w = unitsFns.slotWorld(u, { x: lx, z: lz });
    const dx = w.x - m.x, dz = w.z - m.z, d = Math.hypot(dx, dz);
    let maxStep = (u.def.speed * (wantRun ? (u.def.mounted && !u.dismounted ? STEER.slotRunMultMounted : STEER.slotRunMult) : STEER.slotWalkMult) + d * STEER.slotCatchup) * dt * speedFactor;
    if (!wantMove && !routing && moveG.battleTime - (u._lastMoveAt ?? -99) < 8) maxStep *= 1.6; // halted dressing mirror
    if (opts.nearEnemyDist !== undefined && opts.nearEnemyDist < 3.5 && !routing)
      maxStep = Math.min(maxStep * .5, STEER.nearEnemyCap * dt);
    m._capSpeed = maxStep / dt;
    // idle jitter dampers mirror (movement.ts slot step): dressed
    // tolerance, slot inside blocking feature unreachable, ally-occupied
    // slot creep. Nearest ally from applySeparation scan below.
    const braced = ['square', 'schiltron', 'shieldwall', 'testudo'].includes(u.formation);
    const idleFormed = !wantMove && !routing && (disorder <= .01 || braced);
    const deadband = idleFormed ? STEER.idleDeadband : STEER.slotDeadband;
    let slotBlocked = false;
    if (moveG.features.length) {
      const rr = u.def.mounted ? 1.15 : .5;
      for (const f of moveG.features) {
        if (f.destroyed || !BLOCKING.has(f.def.kind)) continue;
        const fdx = w.x - f.def.x, fdz = w.z - f.def.z;
        if (Math.abs(fdx) > f.def.w / 2 + rr || Math.abs(fdz) > f.def.d / 2 + rr) continue;
        const rot = f.def.rot || 0, cos = Math.cos(-rot), sin = Math.sin(-rot);
        const lx2 = fdx * cos - fdz * sin, lz2 = fdx * sin + fdz * cos;
        if (Math.abs(lx2) < f.def.w / 2 + rr && Math.abs(lz2) < f.def.d / 2 + rr) {
          slotBlocked = true; break;
        }
      }
    }
    if (!slotBlocked && d < 1.1) {
      const ra = u.def.mounted ? pure.MOUNTED_RADIUS : pure.FOOT_RADIUS;
      const other = (m._nearestAlly && m._nearestAlly.alive &&
          Math.hypot(w.x - m._nearestAlly.x, w.z - m._nearestAlly.z) <
            ra + (m._nearestAlly.unit.def.mounted ? pure.MOUNTED_RADIUS : pure.FOOT_RADIUS) - .05)
        ? m._nearestAlly
        : (m._nearestEnemy && m._nearestEnemy.alive &&
          Math.hypot(w.x - m._nearestEnemy.x, w.z - m._nearestEnemy.z) <
            ra + (m._nearestEnemy.unit.def.mounted ? pure.MOUNTED_RADIUS : pure.FOOT_RADIUS) - .05)
        ? m._nearestEnemy : null;
      if (other) maxStep *= .25;
    }
    if (!slotBlocked && d > deadband) { const st = Math.min(d, maxStep); m.x += dx / d * st; m.z += dz / d * st; }
    if (moveG.features.length) {
      if (u.def.mounted) featureFns.resolveMountedCollision(m, u.facing, true, false);
      else featureFns.resolveFeatureCollision(m, .5, true, false);
    }
    track(m, px, pz, dt);
  }
}

/** Real separation solver over all units' alive men (applySeparation
 *  body construction mirror; corpses excluded, riderless horses omitted -
 *  covered in collision.test.mjs) + friendly centre shouldering mirror. */
export function applySeparation(units, dt) {
  const refs = [], bodies = [];
  let idx = 0;
  for (const u of units) {
    if (u.state === 'destroyed' || u.state === 'escaped') continue;
    for (const m of u.men) {
      if (!m.alive) continue;
      const body = {
        x: m.x, z: m.z, y: 0, r: u.def.mounted ? pure.MOUNTED_RADIUS : pure.FOOT_RADIUS,
        invMass: pure.invMassFor({ mounted: u.def.mounted, formation: u.formation,
          routing: u.state === 'routing', speedNow: u.speedNow }),
        side: u.side, kind: 'man', weapon: u.def.weapon, mounted: !!u.def.mounted,
        idx: idx++, corrX: 0, corrZ: 0, maxCorrection: u.def.mounted ? .85 : .6,
        spread: (hash01(m.phase * 53.7 + u.id * 3.1) - .5) * 2,
      };
      bodies.push(body); refs.push({ body, man: m, unit: u });
    }
  }
  // nearest-ally scan (mirror of applySeparation's; feeds slot creep)
  {
    const cell = 2.6, grid = new Map();
    for (const ref of refs) {
      const k = (Math.floor(ref.body.x / cell) + 200) * 1000 + (Math.floor(ref.body.z / cell) + 200);
      const arr = grid.get(k); if (arr) arr.push(ref); else grid.set(k, [ref]);
    }
    for (const ref of refs) {
      const cx = Math.floor(ref.body.x / cell), cz = Math.floor(ref.body.z / cell);
      let best = null, bestD = 2.2, bestE = null, bestED = 7;
      for (let gx = cx - 2; gx <= cx + 2; gx++) for (let gz = cz - 2; gz <= cz + 2; gz++) {
        const arr = grid.get((gx + 200) * 1000 + (gz + 200)); if (!arr) continue;
        for (const other of arr) {
          if (other.man === ref.man) continue;
          const dd = Math.hypot(other.body.x - ref.body.x, other.body.z - ref.body.z);
          if (other.unit.side === ref.unit.side) {
            if (dd < bestD) { bestD = dd; best = other.man; }
          } else if (dd < bestED) { bestED = dd; bestE = other.man; }
        }
      }
      ref.man._nearestAlly = best;
      ref.man._nearestEnemy = bestE;
    }
  }
  const stats = pure.solveSeparation(bodies, { iterations: 6 });
  for (const { body, man, unit } of refs) {
    if (Math.hypot(body.corrX, body.corrZ) < .001) continue;
    const px = man.x, pz = man.z;
    man.x = body.x; man.z = body.z;
    if (moveG.features.length) {
      if (unit.def.mounted) featureFns.resolveMountedCollision(man, unit.facing, true, false);
      else featureFns.resolveFeatureCollision(man, pure.FOOT_RADIUS, true, false);
    }
    track(man, px, pz, dt);
  }
  // friendly footprint avoidance: REAL friendlyAvoidanceStep from the pure
  // core (extracted above) with the applySeparation friendlyBody wiring
  // mirrored (contract-pinned in assertSteeringContracts). Idle pairs are
  // never pushed; the old shear push orbited them (circles bug).
  const friendlyBody = (u) => {
    const routing = u.state === 'routing';
    const active = routing || u.hasDest || u.order === 'attack' ||
      u.order === 'melee' || u.speedNow > .5;
    return { x: u.x, z: u.z,
      vx: Math.sin(u.facing) * u.speedNow, vz: -Math.cos(u.facing) * u.speedNow,
      facing: u.facing, mobility: routing ? 0 : active ? 1 : .08, active };
  };
  for (let i = 0; i < units.length; i++) for (let j = i + 1; j < units.length; j++) {
    const a = units[i], b = units[j];
    if (a.side !== b.side) continue;
    if (a.state === 'destroyed' || b.state === 'destroyed') continue;
    const minD = Math.max(9, (unitsFns.unitWidth(a) + unitsFns.unitWidth(b)) * .30);
    if (Math.hypot(b.x - a.x, b.z - a.z) < minD) {
      const st = pure.friendlyAvoidanceStep(friendlyBody(a), friendlyBody(b), minD, dt);
      a.x += st.ax; a.z += st.az; b.x += st.bx; b.z += st.bz;
    }
  }
  return stats;
}

/** Run units for `seconds` at dt, separation at 10Hz (sim.ts schedule). */
export function runSim(units, seconds, dt, opts = {}) {
  let sepAcc = 0, worstOverlap = 0;
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i++) {
    for (const u of units) stepUnit(u, dt, opts.perUnit?.(u, i * dt) ?? {});
    sepAcc += dt;
    if (sepAcc >= .1) {
      const st = applySeparation(units, sepAcc);
      worstOverlap = Math.max(worstOverlap, st.maxOverlap);
      sepAcc = 0;
    }
    opts.onTick?.(i * dt);
  }
  return { worstOverlap };
}

export const quantile = (arr, q) => {
  const s = [...arr].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 0;
};
export const mean = (arr) => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
