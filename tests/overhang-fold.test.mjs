// Overhang fold tests (movement/collision owner).
// Footage clip 4 / INFANTRY_DEPTH_EVAL acceptance A3: equal men, wide
// 48x2 vs narrow 12x8 head-on - by +15s after contact wide contactMen
// >= 1.5x narrow, >= 25% of wide contact is flank/rear, wide span
// shrinks >= 25% by +20s; wide-wide and narrow-narrow controls stay
// ~50/50; no interpenetration regression. Extracts the pure core from
// src/movement.ts exactly as tests/collision.test.mjs does and mirrors
// updateUnitMovement's per-man order: fold step (overhang man, owns him
// until arrival at his perimeter target, even through contact) ->
// contact seek (front rank at range / enemy right on him / fold man,
// front arc only - formation discipline, see movement.ts) -> slot
// hold, separation at 10Hz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const src = readFileSync(new URL('../src/movement.ts', import.meta.url), 'utf8');
const begin = src.indexOf('// === PURE COLLISION CORE BEGIN ===');
const end = src.indexOf('// === PURE COLLISION CORE END ===');
assert.ok(begin > 0 && end > begin, 'pure collision core markers present in movement.ts');
const block = src.slice(begin, end);
const js = ts.transpileModule(block, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const mod = { exports: {} };
new Function('module', 'exports', js)(mod, mod.exports);
const {
  FOOT_RADIUS, weaponReach, contactDistance, invMassFor,
  overlapStats, solveSeparation, seekContactStep,
  foldFrameFor, foldLocal, overhangFoldFrame, overhangFoldTarget, foldStep,
} = mod.exports;

function rng(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
let nextIdx = 0;
// Side a faces north (facing 0, front rank at frontZ, ranks behind at
// -z); side b faces south (facing PI, ranks behind at +z). Front ranks
// start 1.1m apart: t=0 is contact, acceptance times are +15s/+20s.
function unit(side, files, ranks, frontZ, seed) {
  const r = rng(seed), men = [], dir = side === 'a' ? -1 : 1;
  for (let rank = 0; rank < ranks; rank++) for (let f = 0; f < files; f++) {
    const x = (f - (files - 1) / 2) * .82, z = frontZ + dir * rank * 1.15;
    men.push({ x, z, y: 0, r: FOOT_RADIUS, invMass: invMassFor({}),
      side, kind: 'man', weapon: 'sword', mounted: false,
      idx: nextIdx++, corrX: 0, corrZ: 0, maxCorrection: .6,
      spread: (r() - .5) * 2, home: { x, z }, rankZ: rank * 1.15,
      foldJitter: (r() - .5) * .35 });
  }
  men.dressedSpan = (files - 1) * .82; // formation width, as unitWidth() in game
  return men;
}
const FACING = { a: 0, b: Math.PI };
function centroid(men) {
  return { x: men.reduce((s, m) => s + m.x, 0) / men.length,
           z: men.reduce((s, m) => s + m.z, 0) / men.length };
}
function nearest(m, bodies, sameSide) {
  let best = null, bestD = 1e9;
  for (const n of bodies) {
    if (n === m || (n.side === m.side) !== sameSide) continue;
    const d = Math.hypot(n.x - m.x, n.z - m.z);
    if (d < bestD) { bestD = d; best = n; }
  }
  return { man: best, dist: bestD };
}
function contactInfo(bodies, side, frame) {
  let count = 0, flankRear = 0;
  for (const m of bodies) {
    if (m.side !== side) continue;
    const { man: enemy, dist } = nearest(m, bodies, false);
    if (!enemy || dist >= contactDistance(m, enemy) + .35) continue;
    count++;
    if (frame) {
      const { lat, dep } = foldLocal(frame, m.x, m.z);
      if (Math.abs(lat) > frame.halfWidth || dep < frame.front - 1.15) flankRear++;
    }
  }
  return { count, flankRear };
}
function span(men) {
  const xs = men.map(m => m.x);
  return Math.max(...xs) - Math.min(...xs);
}

/** Mirror of the game loop for two foot units in melee: per tick each
 *  side's fold frame is recomputed from live positions (game does the
 *  same in foldFrameForUnit, incl. the closing-gap gate), then per man
 *  fold -> seek -> slot hold; separation 10Hz, 6 iterations. */
function simulate(aMen, bMen, seconds, sampleAt = []) {
  const bodies = [...aMen, ...bMen], dt = 1 / 30;
  const sides = { a: aMen, b: bMen };
  let sepAcc = 0, worst = overlapStats(bodies), worstPre = 0;
  const samples = {};
  const sample = (t) => {
    const ca = centroid(aMen);
    const frameB = foldFrameFor(bMen, FACING.b, ca.x, ca.z);
    samples[t] = {
      a: contactInfo(bodies, 'a', frameB),
      b: contactInfo(bodies, 'b', null),
      spanA: span(aMen), spanB: span(bMen),
    };
  };
  sample(0);
  for (let tick = 1; tick <= Math.round(seconds / dt); tick++) {
    const t = tick * dt;
    const frames = {};
    for (const side of ['a', 'b']) {
      const own = sides[side], foe = sides[side === 'a' ? 'b' : 'a'];
      const c = centroid(own);
      const frame = overhangFoldFrame(own, foe, FACING[side === 'a' ? 'b' : 'a'], c.x, c.z, own.dressedSpan);
      frames[side] = frame && foldLocal(frame, c.x, c.z).dep - frame.front <= 12 ? frame : null;
    }
    for (const m of bodies) {
      const { man: enemy, dist } = nearest(m, bodies, false);
      const frame = frames[m.side];
      let foldMan = false, moved = false;
      if (frame) { // fold owns him until arrival, even through contact
        const ft = overhangFoldTarget(m, frame, {
          reach: weaponReach(m.weapon),
          alongOffset: Math.min(m.rankZ, 2.3) * .36 + m.foldJitter,
          dressedLat: foldLocal(frame, m.home.x, m.home.z).lat,
        });
        if (ft) {
          foldMan = true;
          if (Math.hypot(ft.x - m.x, ft.z - m.z) > .45) {
            const ally = nearest(m, bodies, true);
            const s = foldStep(m, ft, frame, dt, 2.71,
              ally.dist < 2.2 ? ally.man : undefined);
            m.x = s.x; m.z = s.z; moved = true;
          }
        }
      }
      if (moved) continue;
      const arcDot = enemy ? (enemy.z - m.z) * (m.side === 'a' ? 1 : -1) / Math.max(dist, 1e-4) : 0;
      if (enemy && dist < 4.6 && (foldMan || arcDot > .2) &&
          (m.rankZ < .6 || dist < weaponReach(m.weapon) + .65 || foldMan)) {
        const ally = nearest(m, bodies, true);
        const s = seekContactStep(m, enemy, dt, 2.48, false,
          ally.dist < 2.2 ? ally.man : undefined);
        m.x = s.x; m.z = s.z;
      } else {
        const dx = m.home.x - m.x, dz = m.home.z - m.z, d = Math.hypot(dx, dz);
        const cap = enemy && dist < 3.5 ? 1.05 * dt : Infinity;
        const step = Math.min(d, (2.0 * dt + d * dt) * .5, cap);
        if (d > .01) { m.x += dx / d * step; m.z += dz / d * step; }
      }
    }
    sepAcc += dt;
    if (sepAcc >= .1) {
      worstPre = Math.max(worstPre, overlapStats(bodies).maxOverlap);
      const stats = solveSeparation(bodies, { iterations: 6 });
      if (stats.maxOverlap > worst.maxOverlap) worst = stats;
      sepAcc = 0;
    }
    for (const st of sampleAt) if (Math.abs(t - st) < dt / 2) sample(st);
  }
  return { samples, worst, worstPre,
    final: solveSeparation(bodies, { iterations: 6 }) };
}

test('fold gate: clear overhang folds, even frontages and flank attacks do not', () => {
  nextIdx = 0;
  const wide = unit('a', 48, 2, -.55, 1), narrow = unit('b', 12, 8, .55, 2);
  const frame = overhangFoldFrame(wide, narrow, FACING.b, 0, -1.1);
  assert.ok(frame, '48x2 vs 12x8 folds');
  console.log(`[gate] narrow halfWidth=${frame.halfWidth.toFixed(2)}m depth=${frame.depth.toFixed(2)}m ` +
    `front=${frame.front.toFixed(2)} rear=${frame.rear.toFixed(2)}`);
  assert.ok(frame.halfWidth > 4 && frame.halfWidth < 5.2, 'half-width near dressed 4.51m');
  assert.ok(frame.depth > 6.5 && frame.depth < 9.5, 'depth near dressed 8.05m');

  const wideB = unit('b', 48, 2, .55, 3);
  assert.equal(overhangFoldFrame(wide, wideB, FACING.b, 0, -1.1), null, 'wide-wide: no fold');
  const narrowA = unit('a', 12, 8, -.55, 4);
  assert.equal(overhangFoldFrame(narrowA, narrow, FACING.b, 0, -4.5), null, 'narrow-narrow: no fold');
  // pure flank attack: wide unit wholly past the narrow flank, no overlap
  const flankers = wide.map(m => ({ ...m, x: m.x + 40 }));
  assert.equal(overhangFoldFrame(flankers, narrow, FACING.b, 40, -1.1), null, 'no lat overlap: no fold');
});

test('fold targets: edge file takes front flank, wing tip takes rear, inside man none', () => {
  nextIdx = 0;
  const wide = unit('a', 48, 2, -.55, 1), narrow = unit('b', 12, 8, .55, 2);
  const frame = overhangFoldFrame(wide, narrow, FACING.b, 0, -1.1);
  const at = (x) => overhangFoldTarget({ x, z: -.55 }, frame, { reach: .98 });
  assert.equal(at(0), null, 'centre file inside enemy frontage: normal seek');
  assert.equal(at(frame.halfWidth + .3), null, 'barely past flank: normal seek');
  const edge = at(frame.halfWidth + 1.6);
  assert.ok(edge && !edge.rear && edge.dep > frame.front - 1.5,
    `edge file -> front flank (dep ${edge?.dep.toFixed(2)} vs front ${frame.front.toFixed(2)})`);
  const mid = at(frame.halfWidth + 6);
  assert.ok(mid && !mid.rear && mid.dep < frame.front - 2 && mid.dep > frame.rear,
    `mid wing -> flank face (dep ${mid?.dep.toFixed(2)})`);
  const tip = at(19.27);
  assert.ok(tip && tip.rear && tip.dep <= frame.rear - .9,
    `wing tip -> rear face (dep ${tip?.dep.toFixed(2)} vs rear ${frame.rear.toFixed(2)})`);
  const tipL = at(-19.27);
  // side is the enemy-lat sign (facing PI flips lat vs world x), so the
  // +x tip has side -1; what matters: opposite wings, target lat sign
  // matches side, and world x stays on the man's own side.
  assert.ok(tipL && tipL.rear && tipL.side === -tip.side &&
    Math.sign(tip.lat) === tip.side && Math.sign(tipL.lat) === tipL.side &&
    Math.sign(tip.x) === 1 && Math.sign(tipL.x) === -1, 'both wings fold to their own side');
  // rear targets route via the rear corner, flank targets go straight
  const body = { x: 19.27, z: -.55, r: FOOT_RADIUS, idx: 0, corrX: 0, corrZ: 0 };
  assert.ok(foldStep(body, tip, frame, 1 / 30, 2.71).viaCorner, 'rear target via corner (no cut through block)');
  const edgeBody = { x: frame.halfWidth + 1.6, z: -.55, r: FOOT_RADIUS, idx: 1, corrX: 0, corrZ: 0 };
  assert.ok(!foldStep(edgeBody, edge, frame, 1 / 30, 2.71).viaCorner, 'flank target straight');
  console.log(`[targets] edge dep=${edge.dep.toFixed(2)} mid dep=${mid.dep.toFixed(2)} ` +
    `tip lat=${tip.lat.toFixed(2)} dep=${tip.dep.toFixed(2)} (frame front=${frame.front.toFixed(2)} rear=${frame.rear.toFixed(2)})`);
});

test('acceptance: wide 48x2 wraps narrow 12x8 by +15s (3 seeds)', () => {
  for (const seed of [11, 23, 37]) {
    nextIdx = 0;
    const wide = unit('a', 48, 2, -.55, seed), narrow = unit('b', 12, 8, .55, seed + 100);
    const span0 = span(wide);
    const { samples, worst, worstPre, final } = simulate(wide, narrow, 20, [5, 10, 15, 20]);
    for (const t of [0, 5, 10, 15, 20]) {
      const s = samples[t];
      console.log(`[fold seed${seed} +${t}s] wide contact=${s.a.count} (flank/rear ${s.a.flankRear}) ` +
        `narrow contact=${s.b.count} ratio=${(s.a.count / Math.max(1, s.b.count)).toFixed(2)} ` +
        `wide span=${s.spanA.toFixed(1)}m (start ${span0.toFixed(1)}m)`);
    }
    console.log(`[fold seed${seed}] worstPostOverlap=${worst.maxOverlap.toFixed(3)}m ` +
      `transientPre=${worstPre.toFixed(3)}m interpenetrating=${final.pctInterpenetrating.toFixed(1)}% severe=${final.severe}`);
    const s15 = samples[15], s20 = samples[20];
    assert.ok(s15.a.count >= 1.5 * s15.b.count,
      `seed${seed} +15s wide contact ${s15.a.count} >= 1.5x narrow ${s15.b.count}`);
    assert.ok(s15.a.flankRear >= .25 * s15.a.count,
      `seed${seed} +15s flank/rear ${s15.a.flankRear}/${s15.a.count} >= 25%`);
    assert.ok(s20.spanA <= .75 * span0,
      `seed${seed} +20s span ${s20.spanA.toFixed(1)}m shrunk >=25% from ${span0.toFixed(1)}m`);
    assert.ok(worst.maxOverlap < .06, `seed${seed} post-solve overlap ${worst.maxOverlap.toFixed(3)}m`);
    assert.equal(final.severe, 0, `seed${seed} no severe interpenetration`);
  }
});

test('controls stay sane: wide-wide and narrow-narrow ~50/50, no fold', () => {
  for (const [name, files, ranks] of [['wide-wide 48x2', 48, 2], ['narrow-narrow 12x8', 12, 8]]) {
    nextIdx = 0;
    const a = unit('a', files, ranks, -.55, 51), b = unit('b', files, ranks, .55, 52);
    const { samples, worst } = simulate(a, b, 15, [15]);
    const s = samples[15], ratio = s.a.count / Math.max(1, s.b.count);
    console.log(`[control ${name} +15s] contact a=${s.a.count} b=${s.b.count} ratio=${ratio.toFixed(2)} ` +
      `spanA=${s.spanA.toFixed(1)}m worstPostOverlap=${worst.maxOverlap.toFixed(3)}m`);
    assert.ok(ratio > .85 && ratio < 1.18, `${name} contact ratio ${ratio.toFixed(2)} ~50/50`);
    assert.ok(worst.maxOverlap < .06, `${name} post-solve overlap ${worst.maxOverlap.toFixed(3)}m`);
  }
});

test('native shape: line 32x3 wraps deep 16x6 (96v96)', () => {
  nextIdx = 0;
  const wide = unit('a', 32, 3, -.55, 61), deep = unit('b', 16, 6, .55, 62);
  const span0 = span(wide);
  const { samples, worst } = simulate(wide, deep, 20, [15, 20]);
  const s15 = samples[15], s20 = samples[20];
  console.log(`[32x3v16x6 +15s] wide contact=${s15.a.count} (flank/rear ${s15.a.flankRear}) ` +
    `deep contact=${s15.b.count} ratio=${(s15.a.count / Math.max(1, s15.b.count)).toFixed(2)} ` +
    `span +20s=${s20.spanA.toFixed(1)}m (start ${span0.toFixed(1)}m) worstPostOverlap=${worst.maxOverlap.toFixed(3)}m`);
  assert.ok(s15.a.count > 1.25 * s15.b.count, 'wider line puts more men in contact');
  assert.ok(s20.spanA < .85 * span0, 'span visibly shrinks');
  assert.ok(worst.maxOverlap < .06, `post-solve overlap ${worst.maxOverlap.toFixed(3)}m`);
});
