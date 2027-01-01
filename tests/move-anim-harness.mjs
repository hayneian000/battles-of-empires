// Shared fixtures for the movement/animation suites.
//
// #43 step 6 piece 4 (Dec 31 2026): the copied steering mirror that
// used to live here (stepUnit / runSim / applySeparation, the STEER
// constants parsed from movement.ts, and assertSteeringContracts) is
// deleted. Every steering rule it checked is now measured in the real
// game (cav-speed, formation-move, movement-units, animation-units
// via tests/app-harness.mjs). What remains is not copied steering:
//  1. REAL code, extracted and transpiled: the PURE COLLISION CORE
//     from movement.ts (separation solver, contact seek, fold,
//     pressure) and formationSlots/computeFormationSlots/slotWorld/
//     assignPhaseGroups/poseFor from units.ts, because node cannot
//     import those DOM/THREE modules. Free variables (G, clamp,
//     groundH, ARTILLERY...) are injected as stubs.
//  2. makeUnit/dressMen fixtures: a unit object dressed on its real
//     formation slots, for geometry/pose tests.
//  3. Scenario/unit data imported for real via tests/data-helper.mjs
//     (registry battles + merged era tables).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { SCENARIOS, MEDIEVAL_SCENARIOS } from './data-helper.mjs';
import { SIEGE, customBattleScenario } from '../src/data/custom.ts';
import { UNITS } from '../src/data/units/index.ts';
import { WEAPONS, ARTILLERY } from '../src/data/weapons/index.ts';
import { mulberry32 } from '../src/ballistics.ts';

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

// ---- unit factory ------------------------------------------------------------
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
  };
  for (let i = 0; i < count; i++) u.men.push({
    unit: u, x: u.x, y: 0, z: u.z, alive: true, deadT: 0,
    phase: rng() * Math.PI * 2, slotX: 0, slotZ: 0,
    flingX: 0, flingY: 0, flingZ: 0, renderIdx: nextRenderIdx++, slotIdx: i,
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
    m.x = w.x; m.z = w.z;
  });
}
export const quantile = (arr, q) => {
  const s = [...arr].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 0;
};
export const mean = (arr) => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
