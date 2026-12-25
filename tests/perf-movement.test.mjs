// Perf lane (movement/separation): exactness guards for the
// determinism-preserving optimizations. Every optimization in this
// lane claims bit-identical arithmetic - same pair visit order, same
// values - so these tests compare the optimized pure core against
// reference implementations of the pre-optimization algorithms
// (transcribed below) on randomized inputs, with strict equality.
// If a future "optimization" reorders the Gauss-Seidel sweep or
// changes a quantile, these fail before the golden bench hashes do.
//
// Also covers the FPS counter fix: frameTiming must report the real
// frame interval for fps (below 10 fps included) while frameDt stays
// capped at 0.1s for the sim.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

function extract(file, beginMark, endMark) {
  const src = readFileSync(new URL(file, import.meta.url), 'utf8');
  const begin = src.indexOf(beginMark);
  const end = src.indexOf(endMark);
  assert.ok(begin > 0 && end > begin, `${beginMark} markers present in ${file}`);
  const block = src.slice(begin, end);
  const js = ts.transpileModule(block, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  new Function('module', 'exports', js)(mod, mod.exports);
  return mod.exports;
}

const core = extract('../src/movement.ts',
  '// === PURE COLLISION CORE BEGIN ===', '// === PURE COLLISION CORE END ===');
const { solveSeparation, overlapStats, assignSlotsOptimal,
  foldFrameFor, overhangFoldFrame, contactDistance, weaponReach,
  FOOT_RADIUS, MOUNTED_RADIUS } = core;
const { frameTiming } = extract('../src/main.ts',
  '// === PURE FRAME TIMING BEGIN ===', '// === PURE FRAME TIMING END ===');

function rng(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

// ---- reference: pre-optimization solver (Map grid, budget sqrts) ----
function refOverlapStats(bodies) {
  const cell = 2.6, grid = new Map();
  let men = 0;
  for (const b of bodies) {
    if (b.kind === 'corpse') continue;
    if (b.kind === 'man') men++;
    const key = (Math.floor(b.x / cell) + 200) * 1000 + (Math.floor(b.z / cell) + 200);
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(b);
  }
  let pairs = 0, severe = 0, maxOverlap = 0;
  const bad = new Set();
  for (const b of bodies) {
    if (b.kind === 'corpse') continue;
    const cx = Math.floor(b.x / cell), cz = Math.floor(b.z / cell);
    for (let gx = cx - 1; gx <= cx + 1; gx++) for (let gz = cz - 1; gz <= cz + 1; gz++) {
      const arr = grid.get((gx + 200) * 1000 + (gz + 200));
      if (!arr) continue;
      for (const n of arr) {
        if (n.idx <= b.idx) continue;
        if (Math.abs((b.y ?? 0) - (n.y ?? 0)) > 2.5) continue;
        const d = Math.hypot(n.x - b.x, n.z - b.z), rr = b.r + n.r;
        if (d >= rr) continue;
        pairs++; maxOverlap = Math.max(maxOverlap, rr - d);
        if (d < rr * .5) severe++;
        if (rr - d > .02) { bad.add(b.idx); bad.add(n.idx); }
      }
    }
  }
  return { men, pairs, severe, maxOverlap,
    interpenetrating: bad.size,
    pctInterpenetrating: men ? bad.size / men * 100 : 0 };
}

function refSolveSeparation(bodies, opts = {}) {
  const iterations = opts.iterations ?? 4;
  const cell = 2.6;
  const live = bodies.filter(b => b.kind !== 'corpse');
  for (const b of live) { b.corrX = 0; b.corrZ = 0; }
  for (let it = 0; it < iterations; it++) {
    const grid = new Map();
    for (const b of live) {
      const key = (Math.floor(b.x / cell) + 200) * 1000 + (Math.floor(b.z / cell) + 200);
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push(b);
    }
    let any = false;
    for (const b of live) {
      const cx = Math.floor(b.x / cell), cz = Math.floor(b.z / cell);
      for (let gx = cx - 1; gx <= cx + 1; gx++) for (let gz = cz - 1; gz <= cz + 1; gz++) {
        const arr = grid.get((gx + 200) * 1000 + (gz + 200));
        if (!arr) continue;
        for (const n of arr) {
          if (n.idx <= b.idx) continue;
          if (Math.abs((b.y ?? 0) - (n.y ?? 0)) > 2.5) continue;
          let dx = n.x - b.x, dz = n.z - b.z;
          const rr = b.r + n.r;
          const d2 = dx * dx + dz * dz;
          if (d2 >= (rr - .002) * (rr - .002)) continue;
          const d = Math.sqrt(d2);
          let ux, uz, overlap;
          if (d < 1e-4) {
            const a = ((b.idx * 73856093) ^ (n.idx * 19349663)) % 628 / 100;
            ux = Math.cos(a); uz = Math.sin(a); overlap = rr;
          } else {
            ux = dx / d; uz = dz / d; overlap = rr - d;
          }
          const wSum = b.invMass + n.invMass;
          if (wSum <= 0) continue;
          let moveB = overlap * b.invMass / wSum;
          let moveN = overlap * n.invMass / wSum;
          const budgetB = (b.maxCorrection ?? opts.maxCorrection ?? .6) - Math.sqrt(b.corrX * b.corrX + b.corrZ * b.corrZ);
          const budgetN = (n.maxCorrection ?? opts.maxCorrection ?? .6) - Math.sqrt(n.corrX * n.corrX + n.corrZ * n.corrZ);
          if (moveB > budgetB) { moveN += moveB - Math.max(0, budgetB); moveB = Math.max(0, budgetB); }
          if (moveN > budgetN) { moveB += moveN - Math.max(0, budgetN); moveN = Math.max(0, budgetN); }
          moveB = Math.min(moveB, Math.max(0, budgetB));
          moveN = Math.min(moveN, Math.max(0, budgetN));
          if (moveB <= 0 && moveN <= 0) continue;
          any = true;
          b.x -= ux * moveB; b.z -= uz * moveB; b.corrX -= ux * moveB; b.corrZ -= uz * moveB;
          n.x += ux * moveN; n.z += uz * moveN; n.corrX += ux * moveN; n.corrZ += uz * moveN;
        }
      }
    }
    if (!any) break;
  }
  return refOverlapStats(bodies);
}

function makeBlob(seed, n, spread) {
  const r = rng(seed);
  const bodies = [];
  for (let i = 0; i < n; i++) {
    const mounted = r() < .18;
    bodies.push({
      x: (r() - .5) * spread, z: (r() - .5) * spread,
      y: r() < .05 ? 5.4 : 0,
      r: mounted ? MOUNTED_RADIUS : FOOT_RADIUS,
      invMass: [.42, .8, 1, 1.2, 1.5, 2.6][Math.floor(r() * 6)],
      side: r() < .5 ? 'a' : 'b',
      kind: r() < .04 ? 'corpse' : 'man',
      weapon: 'sword', mounted, idx: i, corrX: 0, corrZ: 0,
      maxCorrection: mounted ? .85 : .6,
    });
  }
  // a few coincident men (deterministic-split path)
  if (n > 10) { bodies[3].x = bodies[4].x; bodies[3].z = bodies[4].z; }
  return bodies;
}
const clone = bodies => bodies.map(b => ({ ...b }));

test('solveSeparation is bit-identical to the pre-optimization solver', () => {
  for (const [seed, n, spread] of [[1, 300, 14], [2, 800, 22], [3, 120, 60], [4, 500, 9]]) {
    const a = makeBlob(seed, n, spread);
    const b = clone(a);
    const statsA = solveSeparation(a, { iterations: 6 });
    const statsB = refSolveSeparation(b, { iterations: 6 });
    for (let i = 0; i < n; i++) {
      assert.strictEqual(a[i].x, b[i].x, `seed ${seed} body ${i} x`);
      assert.strictEqual(a[i].z, b[i].z, `seed ${seed} body ${i} z`);
      assert.strictEqual(a[i].corrX, b[i].corrX, `seed ${seed} body ${i} corrX`);
      assert.strictEqual(a[i].corrZ, b[i].corrZ, `seed ${seed} body ${i} corrZ`);
    }
    assert.deepStrictEqual(statsA, statsB, `seed ${seed} overlap stats`);
    // second call on the settled blob (budget/corrMag reset path)
    const statsA2 = solveSeparation(a, { iterations: 6 });
    const statsB2 = refSolveSeparation(b, { iterations: 6 });
    for (let i = 0; i < n; i++) {
      assert.strictEqual(a[i].x, b[i].x, `seed ${seed} round2 body ${i} x`);
      assert.strictEqual(a[i].z, b[i].z, `seed ${seed} round2 body ${i} z`);
    }
    assert.deepStrictEqual(statsA2, statsB2, `seed ${seed} round2 stats`);
  }
});

test('overlapStats is identical to the reference scan', () => {
  for (const seed of [11, 12, 13]) {
    const bodies = makeBlob(seed, 600, 18);
    assert.deepStrictEqual(overlapStats(bodies), refOverlapStats(bodies));
  }
});

// ---- reference: pre-optimization slot assignment (hypot per pair) ----
function refAssignSlotsOptimal(men, slots) {
  const n = men.length, m = slots.length;
  const out = new Array(n).fill(-1);
  if (!n || !m) return out;
  const dist = (i, j) => Math.hypot(slots[j].x - men[i].lx, slots[j].z - men[i].lz);
  const free = new Set(slots.map((_, j) => j));
  const order = men.map((_, i) => i).sort((a, b) =>
    (Math.hypot(men[a].lx, men[a].lz) - Math.hypot(men[b].lx, men[b].lz)) || (a - b));
  for (const i of order) {
    let best = -1, bestD = Infinity;
    for (const j of free) { const d = dist(i, j); if (d < bestD) { bestD = d; best = j; } }
    if (best >= 0) { out[i] = best; free.delete(best); }
  }
  for (let i = 0; i < n; i++) if (out[i] < 0) {
    let best = 0, bestD = Infinity;
    for (let j = 0; j < m; j++) { const d = dist(i, j); if (d < bestD) { bestD = d; best = j; } }
    out[i] = best;
  }
  for (let swaps = 0; swaps < n * 3; swaps++) {
    let bi = -1, bk = -1, bestGain = 1e-6;
    for (let i = 0; i < n; i++) for (let k = i + 1; k < n; k++) {
      if (out[i] === out[k]) continue;
      const gain = dist(i, out[i]) + dist(k, out[k]) - dist(i, out[k]) - dist(k, out[i]);
      if (gain > bestGain) { bestGain = gain; bi = i; bk = k; }
    }
    if (bi < 0) break;
    const t = out[bi]; out[bi] = out[bk]; out[bk] = t;
  }
  return out;
}

test('assignSlotsOptimal (distance matrix) matches the hypot-per-pair version', () => {
  for (const seed of [21, 22, 23, 24]) {
    const r = rng(seed);
    const n = 40 + Math.floor(r() * 120);
    const men = Array.from({ length: n }, () => ({
      lx: (r() - .5) * 40, lz: (r() - .5) * 14,
    }));
    const slots = Array.from({ length: n }, (_, i) => ({
      x: (i % 20 - 9.5) * .82, z: Math.floor(i / 20) * 1.15,
    }));
    assert.deepStrictEqual(assignSlotsOptimal(men, slots),
      refAssignSlotsOptimal(men, slots), `seed ${seed}`);
    // more men than slots
    assert.deepStrictEqual(assignSlotsOptimal(men, slots.slice(0, n - 7)),
      refAssignSlotsOptimal(men, slots.slice(0, n - 7)), `seed ${seed} overflow`);
  }
});

// ---- reference: sort-based fold frame ----
function refFoldQuantile(sorted, q) {
  if (!sorted.length) return 0;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.floor(q * sorted.length)));
  return sorted[i];
}
function refFoldFrameFor(enemyMen, enemyFacing, attackerX, attackerZ) {
  if (enemyMen.length < 6) return null;
  let cx = 0, cz = 0;
  for (const m of enemyMen) { cx += m.x; cz += m.z; }
  cx /= enemyMen.length; cz /= enemyMen.length;
  const rightX = Math.cos(enemyFacing), rightZ = Math.sin(enemyFacing);
  let fwdX = Math.sin(enemyFacing), fwdZ = -Math.cos(enemyFacing);
  if ((attackerX - cx) * fwdX + (attackerZ - cz) * fwdZ < 0) { fwdX = -fwdX; fwdZ = -fwdZ; }
  const absLat = [], deps = [];
  for (const m of enemyMen) {
    const dx = m.x - cx, dz = m.z - cz;
    absLat.push(Math.abs(dx * rightX + dz * rightZ));
    deps.push(dx * fwdX + dz * fwdZ);
  }
  absLat.sort((a, b) => a - b); deps.sort((a, b) => a - b);
  const halfWidth = refFoldQuantile(absLat, .92) + .25;
  const front = refFoldQuantile(deps, .95), rear = refFoldQuantile(deps, .05);
  return { cx, cz, rightX, rightZ, fwdX, fwdZ,
    halfWidth, front, rear, depth: Math.max(1, front - rear) };
}

test('foldFrameFor (quickselect quantiles) matches the sort version exactly', () => {
  for (const seed of [31, 32, 33, 34, 35]) {
    const r = rng(seed);
    const n = 6 + Math.floor(r() * 300);
    // quantized coordinates force duplicate lat/dep values (pivot band)
    const men = Array.from({ length: n }, () => ({
      x: Math.round((r() - .5) * 60) / 2, z: Math.round((r() - .5) * 24) / 2,
    }));
    const facing = r() * Math.PI * 2;
    const ax = (r() - .5) * 80, az = (r() - .5) * 80;
    assert.deepStrictEqual(foldFrameFor(men, facing, ax, az),
      refFoldFrameFor(men, facing, ax, az), `seed ${seed} n=${n}`);
    // overhang gate: wide own line vs the same enemy
    const own = Array.from({ length: 120 }, (_, i) => ({
      x: (i % 40 - 19.5) * .82, z: 8 + Math.floor(i / 40) * 1.15,
    }));
    const got = overhangFoldFrame(own, men, 0, 0, 20, 32);
    const refFrame = refFoldFrameFor(men, 0, 0, 20);
    if (!refFrame) { assert.strictEqual(got, null); continue; }
    const lats = own.map(m => (m.x - refFrame.cx) * refFrame.rightX +
      (m.z - refFrame.cz) * refFrame.rightZ).sort((a, b) => a - b);
    const ownLo = refFoldQuantile(lats, .04), ownHi = refFoldQuantile(lats, .96);
    const expectNull = 32 < refFrame.halfWidth * 2 * 1.35 + 2 ||
      ownHi < -refFrame.halfWidth || ownLo > refFrame.halfWidth;
    if (expectNull) assert.strictEqual(got, null, `seed ${seed} gate`);
    else assert.deepStrictEqual(got, refFrame, `seed ${seed} frame`);
  }
});

test('contactDistance reach cache returns the identical value', () => {
  for (const wa of ['lance', 'pike', 'spear', 'sword', 'musket', undefined])
    for (const wb of ['sword', 'axe', 'bow', undefined])
      for (const mounted of [false, true]) {
        const a = { x: 0, z: 0, r: FOOT_RADIUS, invMass: 1, side: 'a',
          kind: 'man', weapon: wa, mounted, idx: 0, corrX: 0, corrZ: 0 };
        const b = { ...a, weapon: wb, idx: 1 };
        const plain = contactDistance(a, b);
        a.reach = weaponReach(wa, mounted);
        b.reach = weaponReach(wb, mounted);
        assert.strictEqual(contactDistance(a, b), plain, `${wa}/${wb}/${mounted}`);
      }
});

test('frameTiming: fps interval is real below 10 fps, sim dt stays capped', () => {
  // 4 fps slideshow: 250ms frames. Old counter accumulated the capped
  // 0.1s and reported 10 fps; fpsDt must be the real 0.25s.
  let lastT = 1000, fpsCount = 0, fpsTime = 0, fps = 0;
  for (let i = 0; i < 20; i++) {
    const now = lastT + 250;
    const { frameDt, fpsDt } = frameTiming(now, lastT);
    assert.strictEqual(frameDt, .1);
    assert.strictEqual(fpsDt, .25);
    lastT = now;
    fpsCount++; fpsTime += fpsDt;
    if (fpsTime >= .5) { fps = Math.round(fpsCount / fpsTime); fpsCount = 0; fpsTime = 0; }
  }
  assert.strictEqual(fps, 4);
  // 60 fps: both intervals are the real dt
  const t60 = frameTiming(1016.7, 1000);
  assert.ok(Math.abs(t60.frameDt - .0167) < 1e-9);
  assert.strictEqual(t60.fpsDt, t60.frameDt);
  // battle-start sentinel lastT=0: bogus raw interval, sim credits 0
  assert.deepStrictEqual(frameTiming(50000, 0), { frameDt: 0, fpsDt: .1 }); // T1 sentinel: no first-frame burst
  // negative raw (lastT seeded after the rAF timestamp): fps counts 0
  const neg = frameTiming(900, 1000);
  assert.strictEqual(neg.fpsDt, 0);
  assert.strictEqual(neg.frameDt, -.1); // historical sim behaviour kept
});
