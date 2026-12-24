// Engine-core lane: typed-array spatial hash equivalence + allocation
// flatline, LOD profile gates, solver perf ceiling (min-of-N, generous
// headroom so VM contention cannot flake it; measured values in
// docs/ENGINE_AUDIT.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import {
  QUALITY_PROFILES, lodGate, particleStride, qualityProfile, unitCullRadius,
} from '../src/engine-lod.ts';

const src = readFileSync(new URL('../src/movement.ts', import.meta.url), 'utf8');
const begin = src.indexOf('// === PURE COLLISION CORE BEGIN ===');
const end = src.indexOf('// === PURE COLLISION CORE END ===');
assert.ok(begin > 0 && end > begin, 'pure collision core markers present');
const js = ts.transpileModule(src.slice(begin, end), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const mod = { exports: {} };
new Function('module', 'exports', js)(mod, mod.exports);
const {
  makeSpatialScratch, spatialEnsureItems, buildSpatialGrid, spatialHead,
  overlapStats, solveSeparation, solverScratchStats,
} = mod.exports;

function rng(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
function bodies(seed, n, spreadX = 90, spreadZ = 60) {
  const r = rng(seed), out = [];
  for (let i = 0; i < n; i++) out.push({
    x: (r() - .5) * spreadX, z: (r() - .5) * spreadZ, y: r() < .08 ? 5.4 : 0,
    r: .34, invMass: .42 + r(), side: i % 2 ? 'a' : 'b',
    kind: r() < .05 ? 'corpse' : 'man', weapon: 'sword', mounted: false,
    idx: i, corrX: 0, corrZ: 0, maxCorrection: .6, spread: 0,
  });
  return out;
}

test('spatial hash visits cells/items in old Map-grid order', () => {
  const bs = bodies(42, 900);
  const cell = 2.6;
  // Reference: the pre-lane Map<number, index[]> grid.
  const grid = new Map();
  bs.forEach((b, i) => {
    const k = (Math.floor(b.x / cell) + 200) * 1000 + (Math.floor(b.z / cell) + 200);
    const arr = grid.get(k); if (arr) arr.push(i); else grid.set(k, [i]);
  });
  const sc = makeSpatialScratch();
  spatialEnsureItems(sc, bs.length);
  bs.forEach((b, i) => { sc.xs[i] = b.x; sc.zs[i] = b.z; });
  buildSpatialGrid(sc, bs.length, cell);
  // Same pair visitation sequence as the old solver loops.
  const refPairs = [], newPairs = [];
  for (const b of bs) {
    const cx = Math.floor(b.x / cell), cz = Math.floor(b.z / cell);
    for (let gx = cx - 1; gx <= cx + 1; gx++) for (let gz = cz - 1; gz <= cz + 1; gz++) {
      const arr = grid.get((gx + 200) * 1000 + (gz + 200));
      if (arr) for (const ni of arr) if (ni > b.idx) refPairs.push(b.idx * 100000 + ni);
      for (let ni = spatialHead(sc, gx, gz); ni !== -1; ni = sc.next[ni])
        if (ni > b.idx) newPairs.push(b.idx * 100000 + ni);
    }
  }
  assert.deepEqual(newPairs, refPairs);
  assert.ok(refPairs.length > 300, 'pair sample is meaningful');
});

test('solver + overlap stats deterministic across repeated runs', () => {
  const a = bodies(7, 900, 55, 34), b = bodies(7, 900, 55, 34);
  const sa = solveSeparation(a, { iterations: 6 });
  const sb = solveSeparation(b, { iterations: 6 });
  assert.deepEqual(sb, sa);
  for (let i = 0; i < a.length; i++) {
    assert.equal(b[i].x, a[i].x);
    assert.equal(b[i].z, a[i].z);
  }
  assert.deepEqual(overlapStats(b), overlapStats(a));
});

test('scratch allocation flatlines after warmup (no per-call growth)', () => {
  const bs = bodies(99, 1400, 70, 46);
  solveSeparation(bs, { iterations: 6 }); // warm to full size
  const before = solverScratchStats();
  for (let i = 0; i < 12; i++) {
    const again = bodies(99 + i, 1400, 70, 46);
    solveSeparation(again, { iterations: 6 });
    overlapStats(again);
  }
  const after = solverScratchStats();
  assert.equal(after.grows, before.grows, 'typed arrays never regrow at steady size');
  assert.ok(after.builds > before.builds + 50, 'grid still rebuilt per iteration');
  console.log('[engine] scratch', JSON.stringify(after));
});

test('solver perf ceiling: 1600-man dense blob, min of 9', () => {
  const bs = bodies(11, 1600, 46, 24);
  const snap = bs.map(b => [b.x, b.z]);
  let best = Infinity;
  for (let run = 0; run < 9; run++) {
    bs.forEach((b, i) => { b.x = snap[i][0]; b.z = snap[i][1]; });
    const t0 = performance.now();
    solveSeparation(bs, { iterations: 6 });
    best = Math.min(best, performance.now() - t0);
  }
  console.log(`[engine] 1600-body blob solve min ${best.toFixed(1)}ms`);
  // Ceiling is a regression tripwire, not a target: ~4x the min
  // measured on a heavily contended VM (see ENGINE_AUDIT.md).
  assert.ok(best < 600, `solve min ${best.toFixed(1)}ms exceeds 600ms ceiling`);
});

test('LOD profile: low quality strictly cheaper than high', () => {
  const hi = qualityProfile('high'), lo = qualityProfile('low');
  assert.ok(lo.roleSplitDist < hi.roleSplitDist);
  assert.ok(lo.litterDist < hi.litterDist);
  assert.ok(lo.particleDrawCap < hi.particleDrawCap);
  assert.ok(lo.pixelRatioCap <= hi.pixelRatioCap);
  assert.equal(QUALITY_PROFILES.high, hi);
});

test('lodGate hysteresis: on inside, off only past band', () => {
  assert.equal(lodGate(false, 100, 135), true);
  assert.equal(lodGate(false, 140, 135), false);
  assert.equal(lodGate(true, 140, 135), true); // inside band: stays on
  assert.equal(lodGate(true, 150, 135), false); // past 135+14
  assert.equal(lodGate(true, 149, 135, 14), false);
  assert.equal(lodGate(true, 148, 135, 14), true);
});

test('particleStride caps draw count with even sampling', () => {
  assert.equal(particleStride(100, 4200), 1);
  assert.equal(particleStride(4200, 4200), 1);
  assert.equal(particleStride(8400, 4200), 2);
  assert.ok(Math.ceil(9000 / particleStride(9000, 4200)) <= 4200);
});

test('unitCullRadius: dead trail wider than alive footprint', () => {
  assert.ok(unitCullRadius(30, true) > unitCullRadius(30, false));
  assert.ok(unitCullRadius(30, false) >= 45);
});
