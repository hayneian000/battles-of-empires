// Melee collision framework tests (movement/collision owner).
// The pure core lives inside src/movement.ts between PURE markers (that
// file imports three/hud/combat, so it cannot be imported by node);
// extract it, transpile with the repo's typescript, and simulate the
// exact solver/seek/pressure code the game runs.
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
  FOOT_RADIUS, MOUNTED_RADIUS, RIDERLESS_HORSE_RADIUS,
  weaponReach, contactDistance, invMassFor,
  overlapStats, solveSeparation, seekContactStep, pressureSpeedFactor,
} = mod.exports;

// Deterministic rng (mulberry32) so numbers are reproducible.
function rng(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
let nextIdx = 0;
function body(x, z, o = {}) {
  return { x, z, y: 0, r: o.mounted ? MOUNTED_RADIUS : FOOT_RADIUS,
    invMass: invMassFor(o), side: o.side ?? 'a', kind: o.kind ?? 'man',
    weapon: o.weapon ?? 'sword', mounted: !!o.mounted,
    idx: nextIdx++, corrX: 0, corrZ: 0,
    maxCorrection: o.maxCorrection ?? (o.mounted ? .85 : .6),
    spread: o.spread ?? 0, home: o.home ?? null, unit: o.unit ?? null, rankZ: o.rankZ ?? 0 };
}
function line(cx, cz, files, ranks, o = {}) {
  const spacing = o.spacing ?? .82, rankGap = o.rankGap ?? 1.15;
  const dir = o.dir ?? 1; // facing/advance direction; ranks extend behind
  const men = [];
  for (let r = 0; r < ranks; r++) for (let f = 0; f < files; f++) {
    const x = cx + (f - (files - 1) / 2) * spacing, z = cz - dir * r * rankGap;
    men.push(body(x, z, { ...o, home: { x, z }, rankZ: r * rankGap, spread: (rng(nextIdx * 7 + 1)() - .5) * 2 }));
  }
  return men;
}
function nearestEnemy(m, bodies) {
  let best = null, bestD = 1e9;
  for (const n of bodies) {
    if (n.side === m.side || n.kind !== 'man') continue;
    const d = Math.hypot(n.x - m.x, n.z - m.z);
    if (d < bestD) { bestD = d; best = n; }
  }
  return { enemy: best, dist: bestD };
}
function contactMen(bodies, side) {
  let count = 0; const dists = [];
  for (const m of bodies) {
    if (m.side !== side || m.kind !== 'man') continue;
    const { enemy, dist } = nearestEnemy(m, bodies);
    if (enemy && dist < contactDistance(m, enemy) + .35) { count++; dists.push(dist); }
  }
  return { count, meanDist: dists.length ? dists.reduce((a, b) => a + b, 0) / dists.length : 0 };
}
/** Simulate the game's loop: movement ticks at 30Hz (contact seek or
 *  home-slot hold), separation at 10Hz, exactly as sim.ts schedules it. */
function simulate(bodies, seconds, opts = {}) {
  const dt = 1 / 30;
  if (opts.advanceTotal) opts.advanceLeft = { ...opts.advanceTotal };
  let sepAcc = 0, worst = overlapStats(bodies), stats = worst;
  const tickAdvance = () => {
    if (opts.advanceLeft) for (const s in opts.advanceLeft)
      opts.advanceLeft[s] = Math.max(0, opts.advanceLeft[s] - Math.abs(opts.advance[s]) * dt);
  };
  const seekR = opts.seekR ?? 4.6;
  for (let t = 0; t < seconds; t += dt) {
    tickAdvance();
    for (const m of bodies) {
      if (m.kind !== 'man') continue;
      if (opts.holdSides?.includes(m.side) && m.home) {
        const dx = m.home.x - m.x, dz = m.home.z - m.z, d = Math.hypot(dx, dz);
        const step = Math.min(d, (opts.holdSpeed ?? .9) * dt);
        if (d > .01) { m.x += dx / d * step; m.z += dz / d * step; }
        continue;
      }
      const { enemy, dist } = nearestEnemy(m, bodies);
      const seekEligible = enemy && dist < seekR && (m.rankZ < 1.8 || dist < 2.3);
      if (seekEligible) {
        let ally = null, allyD = 2.2;
        for (const n of bodies) {
          if (n === m || n.side !== m.side || n.kind !== 'man') continue;
          const d = Math.hypot(n.x - m.x, n.z - m.z);
          if (d < allyD) { allyD = d; ally = n; }
        }
        const s = seekContactStep(m, enemy, dt, opts.seekSpeed ?? 2.4, false, ally ?? undefined);
        m.x = s.x; m.z = s.z;
      } else if (m.home && opts.slotHold) {
        if (opts.advance?.[m.side] && (opts.advanceLeft?.[m.side] ?? Infinity) > 0)
          m.home.z += opts.advance[m.side] * dt;
        if (opts.homeToCentre?.includes(m.side)) {
          const hd = Math.hypot(m.home.x, m.home.z);
          if (hd > 3.2) { m.home.x -= m.home.x / hd * 1.3 * dt; m.home.z -= m.home.z / hd * 1.3 * dt; }
        }
        const dx = m.home.x - m.x, dz = m.home.z - m.z, d = Math.hypot(dx, dz);
        // mirrors movement slot damping near the enemy (cap ~1.05 m/s)
        const cap = enemy && dist < 3.5 ? 1.05 * dt : Infinity;
        const step = Math.min(d, (2.0 * dt + d * dt) * .5, cap);
        if (d > .01) { m.x += dx / d * step; m.z += dz / d * step; }
      } else if (opts.closeIn && enemy) {
        // unit-centre advance: close until contact seeking takes over
        const dx = enemy.x - m.x, dz = enemy.z - m.z, d = Math.hypot(dx, dz) || 1;
        m.x += dx / d * 2.2 * dt; m.z += dz / d * 2.2 * dt;
      } else if (opts.advance?.[m.side]) {
        m.z += opts.advance[m.side] * dt;
        if (m.home) m.home.z += opts.advance[m.side] * dt;
      }
    }
    sepAcc += dt;
    if (sepAcc >= .1) {
      const pre = overlapStats(bodies);
      stats = solveSeparation(bodies, { iterations: 6 });
      if (stats.maxOverlap > worst.maxOverlap) worst = stats;
      if (pre.maxOverlap > (worst.preMaxOverlap ?? 0)) {
        worst.preMaxOverlap = pre.maxOverlap; worst.preAt = t;
        let wp = null;
        for (const m of bodies) for (const n of bodies) {
          if (n.idx <= m.idx) continue;
          const ov = m.r + n.r - Math.hypot(n.x - m.x, n.z - m.z);
          if (!wp || ov > wp.ov) wp = { ov, m, n };
        }
        if (wp) worst.prePair = `${wp.m.side} rank${wp.m.rankZ.toFixed(2)} (${wp.m.x.toFixed(2)},${wp.m.z.toFixed(2)}) vs ` +
          `${wp.n.side} rank${wp.n.rankZ.toFixed(2)} (${wp.n.x.toFixed(2)},${wp.n.z.toFixed(2)})`;
      }
      worst.postPct = Math.max(worst.postPct ?? 0, stats.pctInterpenetrating);
      sepAcc = 0;
      opts.onSeparation?.(t, bodies, stats);
    }
  }
  return { stats: solveSeparation(bodies, { iterations: 6 }), worst };
}

test('radii fit formation spacing; weapon reach orders sensibly', () => {
  assert.ok(FOOT_RADIUS * 2 < .72, 'foot diameter under shieldwall spacing .72');
  assert.ok(MOUNTED_RADIUS * 2 < 1.7, 'horse diameter under mounted spacing 1.7');
  assert.ok(weaponReach('lance', true) > weaponReach('spear'));
  assert.ok(weaponReach('spear') > weaponReach('falx'));
  assert.ok(weaponReach('falx') > weaponReach('sword'));
  const spear = body(0, 0, { weapon: 'spear' }), sword = body(0, 0, { weapon: 'sword' });
  const d = contactDistance(spear, sword);
  assert.ok(d > 1.15 && d < 1.55, `spear-vs-sword spacing ${d.toFixed(2)} between sword and spear reach`);
  assert.ok(invMassFor({ mounted: true, speedNow: 5.5 }) < invMassFor({ mounted: true, speedNow: 0 }),
    'charging horse harder to shove than standing horse');
  assert.ok(invMassFor({ formation: 'shieldwall' }) < invMassFor({ formation: 'loose' }));
  assert.ok(invMassFor({ kind: 'horse' }) > 2, 'riderless horse yields readily');
  console.log(`[reach] lance=${weaponReach('lance', true)} spear=${weaponReach('spear')} ` +
    `falx=${weaponReach('falx')} sword=${weaponReach('sword')} spearVsSword=${d.toFixed(2)}`);
});

test('melee blob: two 60-man lines, no interpenetration, weapon-reach spacing', () => {
  nextIdx = 0;
  const a = line(0, -3.2, 20, 3, { side: 'a', weapon: 'sword' });
  const b = line(0, 3.2, 20, 3, { side: 'b', weapon: 'sword', dir: -1 });
  const bodies = [...a, ...b];
  const { stats, worst } = simulate(bodies, 12, { advance: { a: .8, b: -.8 }, advanceTotal: { a: 2.65, b: 2.65 }, slotHold: true });
  const ca = contactMen(bodies, 'a'), cb = contactMen(bodies, 'b');
  console.log(`[blob sword] postSolve maxOverlap=${stats.maxOverlap.toFixed(3)}m worstPost=${worst.maxOverlap.toFixed(3)}m ` +
    `transientPreSolve=${(worst.preMaxOverlap ?? 0).toFixed(3)}m@ ${(worst.preAt ?? 0).toFixed(1)}s pair=${worst.prePair} interpenetrating=${stats.pctInterpenetrating.toFixed(1)}% ` +
    `worstPostPct=${(worst.postPct ?? 0).toFixed(1)}% severe=${stats.severe} ` +
    `contact a=${ca.count}/60 b=${cb.count}/60 meanContactDist=${((ca.meanDist + cb.meanDist) / 2).toFixed(2)}m`);
  assert.ok(worst.maxOverlap < .05, `post-solve max overlap ${worst.maxOverlap.toFixed(3)}m`);
  assert.ok((worst.preMaxOverlap ?? 0) < .14, `transient overlap ${(worst.preMaxOverlap ?? 0).toFixed(3)}m between 10Hz solves`);
  assert.ok(stats.pctInterpenetrating < 12, `${stats.pctInterpenetrating.toFixed(1)}% interpenetrating post-solve`);
  assert.equal(stats.severe, 0);
  assert.ok(ca.count >= 18 && cb.count >= 18, `front ranks in contact a=${ca.count} b=${cb.count}`);
  const mean = (ca.meanDist + cb.meanDist) / 2;
  assert.ok(mean > .75 && mean < 1.3, `sword contact spacing ${mean.toFixed(2)}m near reach .98`);
});

test('spear line holds swordsmen at spear spacing', () => {
  nextIdx = 0;
  const a = line(0, -3.2, 20, 3, { side: 'a', weapon: 'spear' });
  const b = line(0, 3.2, 20, 3, { side: 'b', weapon: 'sword', dir: -1 });
  const bodies = [...a, ...b];
  const { stats } = simulate(bodies, 10, { advance: { a: .7, b: -.7 }, advanceTotal: { a: 2.5, b: 2.5 }, slotHold: true });
  const ca = contactMen(bodies, 'a');
  console.log(`[blob spear] meanContactDist=${ca.meanDist.toFixed(2)}m contact=${ca.count}/60 maxOverlap=${stats.maxOverlap.toFixed(3)}m`);
  assert.ok(ca.meanDist > 1.1, `spear spacing ${ca.meanDist.toFixed(2)}m > sword spacing`);
  assert.ok(stats.maxOverlap < .05, `spear blob post-solve overlap ${stats.maxOverlap.toFixed(3)}m`);
});

test('coincident men split instead of stalling forever', () => {
  nextIdx = 0;
  const bodies = Array.from({ length: 12 }, () => body(0, 0, {}));
  for (let i = 0; i < 10; i++) solveSeparation(bodies, { iterations: 4 });
  const stats = overlapStats(bodies);
  console.log(`[coincident] 12 men at one point -> maxOverlap=${stats.maxOverlap.toFixed(3)}m pairs=${stats.pairs}`);
  assert.ok(stats.maxOverlap < .05, `max overlap ${stats.maxOverlap.toFixed(3)}m after 1s of solves`);
});

test('push propagates rank to rank within one call (bulge mechanism)', () => {
  // Compressed chain against an immovable man: with 1 iteration the far
  // end barely moves; 4 iterations transmit the shove down the chain.
  const mk = () => {
    nextIdx = 0;
    const bodies = [body(0, 0, { invMass: undefined, maxCorrection: 0 })];
    bodies[0].invMass = 0;
    for (let i = 1; i <= 10; i++) bodies.push(body(i * .45, 0, {}));
    return bodies;
  };
  const one = mk(); const x1 = one[10].x;
  solveSeparation(one, { iterations: 1 });
  const four = mk(); const x4 = four[10].x;
  solveSeparation(four, { iterations: 4 });
  console.log(`[push] far-end displacement 1 iter=${(one[10].x - x1).toFixed(3)}m 4 iter=${(four[10].x - x4).toFixed(3)}m`);
  assert.ok(four[10].x - x4 > .4, 'shove reaches far end of chain in one call');
  assert.ok(four[10].x - x4 > 1.8 * (one[10].x - x1), 'iterations propagate push further');
  assert.ok(overlapStats(four).maxOverlap < overlapStats(one).maxOverlap,
    'iterations leave less residual overlap');
});

test('deep formation shoves shallow line back (bulge), no interpenetration', () => {
  nextIdx = 0;
  const deep = line(0, -4.5, 16, 4, { side: 'a', weapon: 'sword' });   // 64 men, 4 ranks
  const shallow = line(0, 2.5, 16, 1, { side: 'b', weapon: 'sword', dir: -1 }); // 16 men, 1 rank
  const bodies = [...deep, ...shallow];
  const shallowZ0 = shallow.reduce((s, m) => s + m.z, 0) / shallow.length;
  // Deep centre follows through at .8 m/s; shallow centre is pushed back
  // at .35 m/s (combat.ts centre push, ratio-capped). Movement's job is
  // that the contact line actually travels with them, bulging, without
  // interpenetration - not that men lean a held line over by themselves.
  const { stats } = simulate(bodies, 12, { advance: { a: .8, b: .35 },
    advanceTotal: { a: 10, b: 4.2 }, slotHold: true });
  const shallowZ1 = shallow.reduce((s, m) => s + m.z, 0) / shallow.length;
  console.log(`[bulge] shallow line pushed ${(shallowZ1 - shallowZ0).toFixed(2)}m in 12s, ` +
    `maxOverlap=${stats.maxOverlap.toFixed(3)}m interpenetrating=${stats.pctInterpenetrating.toFixed(1)}%`);
  assert.ok(shallowZ1 - shallowZ0 > 0.9, `shallow line gave ground ${(shallowZ1 - shallowZ0).toFixed(2)}m`);
  assert.ok(stats.maxOverlap < .06, `bulge post-solve overlap ${stats.maxOverlap.toFixed(3)}m`);
});

test('surrounded unit engages on all sides within seconds (no stall)', () => {
  nextIdx = 0;
  const defenders = line(0, 0, 8, 5, { side: 'b', weapon: 'sword' }); // 40 men
  const attackers = [];
  [[0, -9], [0, 9], [-9, 0], [9, 0]].forEach(([cx, cz], block) => {
    // 30 men per side in a block facing the centre
    for (let r = 0; r < 3; r++) for (let f = 0; f < 10; f++) {
      const along = (f - 4.5) * .82, depth = r * 1.15;
      const x = cx === 0 ? along : cx + Math.sign(cx) * depth;
      const z = cz === 0 ? along : cz + Math.sign(cz) * depth;
      attackers.push(body(x, z, { side: 'a', weapon: 'sword', home: { x, z }, rankZ: depth, unit: block,
        spread: (rng(nextIdx * 3 + 5)() - .5) * 2 }));
    }
  });
  const bodies = [...defenders, ...attackers];
  let contactAt6 = null;
  const { stats } = simulate(bodies, 12, {
    slotHold: true, homeToCentre: ['a'],
    onSeparation: (t) => { if (contactAt6 === null && t >= 6) contactAt6 = contactMen(bodies, 'b').count; },
  });
  // attackers out of seek range must close first: give them advance via seek
  // radius - rerun check is on final state; log both.
  const cd = contactMen(bodies, 'b'), ca = contactMen(bodies, 'a');
  const quadrants = new Set();
  const dcx = defenders.reduce((s, m) => s + m.x, 0) / defenders.length;
  const dcz = defenders.reduce((s, m) => s + m.z, 0) / defenders.length;
  for (const m of defenders) {
    const { enemy, dist } = nearestEnemy(m, bodies);
    if (enemy && dist < contactDistance(m, enemy) + .35) {
      const ang = Math.atan2(enemy.x - dcx, enemy.z - dcz);
      quadrants.add(Math.floor(((ang + Math.PI) / (Math.PI / 2))) % 4);
    }
  }
  // Loss-rate proxy if combat uses contactMen: current grind formula is
  // min(men,34)*.0082*power/s regardless of surround; contact-based is
  // attackerContactMen*.0082*power/s.
  const losses10sContact = ca.count * .0082 * 10;
  const losses10sCapped = Math.min(120, 34) * .0082 * 10;
  const perBlock = [0, 1, 2, 3].map(bl => attackers.filter(m => m.unit === bl &&
    nearestEnemy(m, bodies).dist < 1.33).length);
  const dCent = defenders.reduce((s, m) => [s[0] + m.x / 40, s[1] + m.z / 40], [0, 0]);
  console.log(`[surrounded] contactPerBlock(N,S,W,E)=${perBlock.join('/')} defenderCentroid=(${dCent[0].toFixed(1)},${dCent[1].toFixed(1)})`);
  console.log(`[surrounded] defender contact=${cd.count}/40 attacker contact=${ca.count}/120 ` +
    `quadrants=${quadrants.size}/4 maxOverlap=${stats.maxOverlap.toFixed(3)}m ` +
    `losses/10s contact-based=${losses10sContact.toFixed(1)} vs capped=${losses10sCapped.toFixed(1)}`);
  assert.ok(cd.count >= 20, `half the surrounded unit fighting, got ${cd.count}/40`);
  assert.ok(quadrants.size >= 3, `engaged on ${quadrants.size} sides`);
  assert.ok(Math.min(...perBlock) >= 5, `every attacking block in contact: ${perBlock.join('/')}`);
  assert.ok(stats.maxOverlap < .06, `surrounded post-solve overlap ${stats.maxOverlap.toFixed(3)}m`);
});

/** Charge harness: cavalry gallops +z through/into foot who hold slots.
 *  Horse speed decays by aggregate pressure exactly as movement does
 *  (pressureSpeedFactor on mean opposing correction velocity); once
 *  stalled below seek speed horses seek contact (wrap). */
function chargeScenario(ranks, formation) {
  nextIdx = 0;
  const foot = line(0, 0, 20, ranks, { side: 'b', weapon: 'spear', formation, dir: -1 });
  const cav = [];
  for (let r = 0; r < 2; r++) for (let f = 0; f < 15; f++) {
    cav.push(body((f - 7) * 1.7, -14 - r * 2.6,
      { side: 'a', weapon: 'lance', mounted: true, spread: (rng(nextIdx * 11 + 2)() - .5) * 2 }));
  }
  const bodies = [...foot, ...cav];
  let speed = 5.6, sepAcc = 0, pressure = 0;
  const dt = 1 / 30;
  for (let t = 0; t < 10; t += dt) {
    for (const h of cav) h.invMass = invMassFor({ mounted: true, speedNow: speed });
    for (const m of bodies) {
      if (m.side === 'b') { // foot hold their ground, stepping back to slot
        const dx = m.home.x - m.x, dz = m.home.z - m.z, d = Math.hypot(dx, dz);
        const step = Math.min(d, 1.1 * dt);
        if (d > .01) { m.x += dx / d * step; m.z += dz / d * step; }
      } else if (speed > 3.1) {
        m.z += speed * dt; // ploughing: no seek, momentum carries through
      } else {
        const { enemy, dist } = nearestEnemy(m, bodies);
        if (enemy && dist < 6.5) {
          const s = seekContactStep(m, enemy, dt, 3.1, false);
          m.x = s.x; m.z = s.z;
        } else m.z += Math.max(speed, 1.6) * dt;
      }
    }
    sepAcc += dt;
    if (sepAcc >= .1) {
      solveSeparation(bodies, { iterations: 4 });
      const opp = cav.reduce((s, h) => s + Math.max(0, -h.corrZ), 0) / cav.length / sepAcc;
      pressure = opp;
      // Momentum: pressure bleeds gallop speed; the centre cap in movement
      // (pressureSpeedFactor, engaged trot cap 3.0) is the other half.
      speed = Math.max(.4, speed - opp * 2.6 * sepAcc);
      sepAcc = 0;
    }
  }
  const meanZ = cav.reduce((s, h) => s + h.z, 0) / cav.length;
  const rearZ = (ranks - 1) * 1.15;
  const lateral = Math.sqrt(cav.reduce((s, h) => s + h.x * h.x, 0) / cav.length);
  const stats = solveSeparation(bodies, { iterations: 6 });
  return { meanZ, rearZ, speed, pressure, lateral, stats,
    footDisplaced: foot.reduce((s, m) => s + Math.hypot(m.x - m.home.x, m.z - m.home.z), 0) / foot.length };
}

test('charge bursts through thin line, stalls and wraps on deep braced block', () => {
  const thin = chargeScenario(2, 'line');
  const deep = chargeScenario(6, 'shieldwall');
  console.log(`[charge thin 2-rank] meanHorseZ=${thin.meanZ.toFixed(1)} (rear rank z=${thin.rearZ.toFixed(1)}) ` +
    `speed=${thin.speed.toFixed(1)} footDisplaced=${thin.footDisplaced.toFixed(2)}m maxOverlap=${thin.stats.maxOverlap.toFixed(3)}m`);
  console.log(`[charge deep 6-rank shieldwall] meanHorseZ=${deep.meanZ.toFixed(1)} (rear rank z=${deep.rearZ.toFixed(1)}) ` +
    `speed=${deep.speed.toFixed(1)} lateralSpread=${deep.lateral.toFixed(1)}m maxOverlap=${deep.stats.maxOverlap.toFixed(3)}m`);
  assert.ok(thin.meanZ > thin.rearZ, `thin line penetrated past rear rank: mean z ${thin.meanZ.toFixed(1)} vs rear ${thin.rearZ.toFixed(1)}`);
  assert.ok(deep.meanZ < deep.rearZ - 1.5, `deep block stalls charge inside formation: mean z ${deep.meanZ.toFixed(1)} vs rear ${deep.rearZ.toFixed(1)}`);
  assert.ok(thin.footDisplaced > deep.footDisplaced,
    `thin-line foot shoved aside more (${thin.footDisplaced.toFixed(2)}m vs ${deep.footDisplaced.toFixed(2)}m)`);
  assert.ok(deep.speed < 2.2, `stalled speed ${deep.speed.toFixed(1)}`);
  assert.ok(deep.lateral > 6.5, `horses spread/wrap laterally ${deep.lateral.toFixed(1)}m rms`);
  assert.ok(thin.stats.maxOverlap < .09 && deep.stats.maxOverlap < .09, `overlap bounded through charge thin=${thin.stats.maxOverlap.toFixed(3)} deep=${deep.stats.maxOverlap.toFixed(3)}`);
});

test('dead bodies are not obstacles and never move', () => {
  nextIdx = 0;
  const corpses = [];
  for (let i = 0; i < 30; i++) corpses.push(body((i % 6 - 2.5) * .8, Math.floor(i / 6) * .8,
    { kind: 'corpse', side: 'b' }));
  const walker = body(0, -4, { side: 'a' });
  const before = corpses.map(c => [c.x, c.z]);
  const bodies = [walker, ...corpses];
  for (let t = 0; t < 6; t += 1 / 30) {
    walker.z += 1.8 / 30;
    if (Math.round(t * 30) % 3 === 0) solveSeparation(bodies, { iterations: 4 });
  }
  console.log(`[corpses] walker reached z=${walker.z.toFixed(1)} through 30 corpses, corr=${Math.hypot(walker.corrX, walker.corrZ).toFixed(3)}m`);
  assert.ok(walker.z > 5, 'man steps over the dead unimpeded');
  corpses.forEach((c, i) => assert.deepEqual([c.x, c.z], before[i], 'corpse never moves'));
});

test('riderless horses yield instead of blocking absurdly', () => {
  nextIdx = 0;
  const horses = [];
  for (let i = 0; i < 8; i++) horses.push(body((i - 3.5) * 1.1, 0,
    { kind: 'horse', side: 'b', r: RIDERLESS_HORSE_RADIUS, maxCorrection: .5 }));
  horses.forEach(h => { h.r = RIDERLESS_HORSE_RADIUS; });
  const men = line(0, -5, 8, 2, { side: 'a', weapon: 'sword' });
  const bodies = [...men, ...horses];
  const horseStart = horses.map(h => ({ x: h.x, z: h.z }));
  let maxHorseStep = 0;
  const { stats } = simulate(bodies, 8, {
    advance: { a: 1.5 },
    onSeparation: () => {
      for (const h of horses) maxHorseStep = Math.max(maxHorseStep, Math.hypot(h.corrX, h.corrZ));
    },
  });
  const meanZ = men.reduce((s, m) => s + m.z, 0) / men.length;
  const horseMoved = horses.reduce((s, h, i) =>
    s + Math.hypot(h.x - horseStart[i].x, h.z - horseStart[i].z), 0) / horses.length;
  console.log(`[riderless] men mean z=${meanZ.toFixed(1)} (horses at 0), horses displaced avg ${horseMoved.toFixed(2)}m, ` +
    `max horse correction/call=${maxHorseStep.toFixed(2)}m maxOverlap=${stats.maxOverlap.toFixed(3)}m`);
  assert.ok(meanZ > 2.5, `men push through horse line to z=${meanZ.toFixed(1)}`);
  assert.ok(horseMoved > .4, 'horses step aside');
  assert.ok(maxHorseStep <= .51, 'no horse teleports');
});

test('solver perf: 2000-man blob separation call', () => {
  nextIdx = 0;
  const bodies = [];
  const r = rng(42);
  for (let i = 0; i < 2000; i++) {
    const blob = i < 600; // 600 men in two melee blobs, rest dispersed
    bodies.push(body(blob ? (r() - .5) * 36 : (r() - .5) * 320,
      blob ? (r() - .5) * 14 : (r() - .5) * 220,
      { side: i % 2 ? 'a' : 'b', weapon: 'sword' }));
  }
  let ms = Infinity, stats;
  for (let k = 0; k < 5; k++) {
    const t0 = performance.now();
    stats = solveSeparation(bodies, { iterations: 6 });
    ms = Math.min(ms, performance.now() - t0);
  }
  console.log(`[perf] 2000 bodies, 6 iterations best-of-5: ${ms.toFixed(1)}ms, maxOverlap=${stats.maxOverlap.toFixed(3)}m`);
  assert.ok(ms < 250, `separation call ${ms.toFixed(1)}ms at 10Hz must stay cheap`);
});
