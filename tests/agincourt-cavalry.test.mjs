// Agincourt mounted horns (lane B): scenario-aware cavalry AI.
// Layout contract: French horns tagged agincourt-horn-west/east
// (Rambures west, Cligny de Brabant east), plan flank at the wood
// edges; English archer wedges/wings behind stakes. The pure core
// is extracted from src/ai.ts exactly as the game runs it (ai.ts
// cannot be imported by node), same pattern as ai-objective tests.
// Wiring is asserted as a static contract; live behaviour is the
// observer Agincourt seeds in docs/changelog/agincourt-cavalry.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { MEDIEVAL_SCENARIOS } from './data-helper.mjs';
import { UNITS } from '../src/data/units/index.ts';

function extract(file, beginMark, endMark) {
  const src = readFileSync(new URL(file, import.meta.url), 'utf8');
  const begin = src.indexOf(beginMark);
  const end = src.indexOf(endMark);
  assert.ok(begin > 0 && end > begin, `pure core markers present in ${file}`);
  const js = ts.transpileModule(src.slice(begin, end), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  new Function('module', 'exports', js)(mod, mod.exports);
  return mod.exports;
}
const horn = extract('../src/ai.ts',
  '// === PURE AGINCOURT HORN CORE BEGIN ===',
  '// === PURE AGINCOURT HORN CORE END ===');
const aiSrc = readFileSync(new URL('../src/ai.ts', import.meta.url), 'utf8');
const agincourt = MEDIEVAL_SCENARIOS.find(s => s.id === 'agincourt');

const hornUnit = (extra = {}) => ({
  scenarioId: 'agincourt', side: 'b', plan: 'flank', mounted: true,
  tag: '', name: '', x: -86, ...extra,
});

test('identification: layout tags/names, pre-layout fallback, gates', () => {
  assert.equal(horn.agincourtHornSide(hornUnit({
    tag: 'agincourt-horn-west', name: 'Rambures', x: -86 })), -1);
  assert.equal(horn.agincourtHornSide(hornUnit({
    tag: 'agincourt-horn-east', name: 'Cligny de Brabant', x: 86 })), 1);
  // Names alone (tag lost in a merge) still identify the horns.
  assert.equal(horn.agincourtHornSide(hornUnit({ name: 'Rambures' })), -1);
  assert.equal(horn.agincourtHornSide(hornUnit({
    name: 'Cligny de Brabant', x: 86 })), 1);
  // Pre-layout data on this base: Mounted Horn names by position.
  assert.equal(horn.agincourtHornSide(hornUnit({
    name: 'Mounted Horn (Richemont, west)' })), -1);
  assert.equal(horn.agincourtHornSide(hornUnit({
    name: 'Mounted Horn (Vendôme, east)', x: 86 })), 1);
  // Generic flank AI elsewhere is untouched.
  assert.equal(horn.agincourtHornSide(hornUnit({
    scenarioId: 'crecy', tag: 'agincourt-horn-west' })), 0);
  assert.equal(horn.agincourtHornSide(hornUnit({ side: 'a' })), 0);
  assert.equal(horn.agincourtHornSide(hornUnit({ plan: 'advance' })), 0);
  assert.equal(horn.agincourtHornSide(hornUnit({ mounted: false })), 0,
    'foot (incl. idle square) never enters the horn machine');
});

test('scenario data: exactly two horns identify, wings behind stakes', () => {
  const horns = agincourt.units.filter(u => horn.agincourtHornSide({
    scenarioId: 'agincourt', side: u.side, plan: u.plan,
    mounted: !!UNITS[u.def].mounted, tag: u.tag || '',
    name: u.name || '', x: u.x }) !== 0);
  assert.equal(horns.length, 2, 'two mounted horns');
  assert.deepEqual(horns.map(u => Math.sign(u.x)).sort(), [-1, 1]);
  const stakes = agincourt.features.filter(f => f.kind === 'stakes');
  assert.equal(stakes.length, 2, 'stake lines both wings');
  for (const s of stakes) {
    const wing = agincourt.units.filter(u => u.side === 'a'
      && UNITS[u.def].missile && Math.sign(u.x) === Math.sign(s.x)
      && u.z > s.z);
    assert.ok(wing.length >= 2, `archer wing behind stakes x=${s.x}`);
  }
});

// Deployment-shaped candidate set (ids arbitrary, positions authored).
const cand = (id, x, z, extra = {}) => ({
  id, x, z, missile: true, general: false, artillery: false,
  mounted: false, state: 'steady', formation: 'line', ...extra,
});
const FIELD = [
  cand(1, -62, 62), cand(2, -44, 66),           // west wing
  cand(3, 44, 66), cand(4, 62, 62),             // east wing
  cand(5, -54, 80), cand(6, 54, 80),            // second echelon
  cand(7, 0, 70, { missile: false }),           // centre battle
  cand(8, 0, 77, { missile: false, general: true }), // Henry
  cand(9, 0, -104, { artillery: true }),        // French guns (enemy side n/a)
  cand(10, 0, 60),                              // centre archers, if any
];

test('target choice: nearest own wing, never centre/general/artillery', () => {
  assert.equal(horn.pickHornTarget(-1, -86, -42, FIELD, -1), 1,
    'west horn takes the west outer wing');
  assert.equal(horn.pickHornTarget(1, 86, -42, FIELD, -1), 4,
    'east horn takes the east outer wing');
  // From deep in the lane the lock holds even if the inner wing
  // becomes marginally nearer (no flip-flop).
  assert.equal(horn.pickHornTarget(-1, -52, 30, FIELD, 1), 1);
  assert.equal(horn.pickHornTarget(1, 52, 30, FIELD, 4), 4);
  // Routing wing is dropped for the next same-side archers.
  const routed = FIELD.map(c => c.id === 1 ? { ...c, state: 'routing' } : c);
  assert.equal(horn.pickHornTarget(-1, -86, -42, routed, 1), 2);
  // A formed square is never orbited: excluded outright.
  const squared = FIELD.map(c => c.id <= 2 || c.id === 5
    ? { ...c, formation: 'square' } : c);
  assert.equal(horn.pickHornTarget(-1, -86, -42, squared, -1), null);
});

test('lane bounds: own wood edge in, through the front, rally behind', () => {
  for (const sign of [-1, 1]) {
    const adv = horn.hornAdvanceLane(sign, sign * 86, -42, sign * 62, 52);
    for (const p of adv) {
      assert.equal(Math.sign(p.x), sign, 'advance stays on its own side');
      assert.ok(Math.abs(p.x) >= 58 && Math.abs(p.x) <= 88,
        `advance lane |x|=${Math.abs(p.x)} in wood-edge bounds`);
    }
    for (let i = 1; i < adv.length; i++)
      assert.ok(adv[i].z > adv[i - 1].z, 'advance z monotonic south');
    const check = adv.at(-1);
    assert.ok(check.z < 52 && check.z > 24,
      `check point z=${check.z} just north of the stakes`);
    const ret = horn.hornRetireLane(sign);
    for (const p of ret) {
      assert.equal(Math.sign(p.x), sign, 'retire stays on its own side');
      assert.ok(Math.abs(p.x) >= 58 && Math.abs(p.x) <= 76,
        `retire lane |x|=${Math.abs(p.x)} through the front flank`);
    }
    for (let i = 1; i < ret.length; i++)
      assert.ok(ret[i].z < ret[i - 1].z, 'retire z monotonic north');
    assert.ok(ret.at(-1).z < -88, 'rally point behind the French main battle');
    // Leg-to-leg heading change is bounded: gentle bends plus the
    // single wheeling-about at the repulse, never a circle.
    const pts = [{ x: sign * 86, z: -42 }, ...adv, ...ret];
    let totalVar = 0, prev = null, reversals = 0;
    for (let i = 1; i < pts.length; i++) {
      const h = Math.atan2(pts[i].x - pts[i - 1].x, -(pts[i].z - pts[i - 1].z));
      if (prev !== null) {
        let d = h - prev;
        while (d > Math.PI) d -= 2 * Math.PI;
        while (d < -Math.PI) d += 2 * Math.PI;
        if (Math.abs(d) > 1.0) reversals++;
        else assert.ok(Math.abs(d) < 0.65,
          `lane bend ${d.toFixed(2)} rad is gentle`);
        totalVar += Math.abs(d);
      }
      prev = h;
    }
    assert.equal(reversals, 1,
      'exactly one wheeling-about, at the repulse');
    assert.ok(totalVar < 4.6,
      `heading total variation ${totalVar.toFixed(2)} rad, no circling`);
    console.log(`[horn lane ${sign < 0 ? 'west' : 'east'}] adv=${adv.map(p => `${p.x},${p.z}`).join(' ')} headingTV=${totalVar.toFixed(2)}`);
  }
});

test('repulse trigger: stakes + fire, casualties, morale, bounded dwell', () => {
  const base = { distToStakes: 60, lossFraction: 0, recentCas: 0,
    morale: 88, checkDwellS: 0 };
  assert.equal(horn.hornRepulse(base), null, 'fresh horn advances');
  assert.equal(horn.hornRepulse({ ...base, distToStakes: 10 }), null,
    'stakes alone, first instant: check, not yet break');
  assert.equal(horn.hornRepulse({ ...base, distToStakes: 10,
    lossFraction: 0.04 }), 'stakes-fire');
  assert.equal(horn.hornRepulse({ ...base, distToStakes: 10,
    recentCas: 1.5 }), 'stakes-fire');
  assert.equal(horn.hornRepulse({ ...base, distToStakes: 10,
    morale: 52 }), 'stakes-fire');
  assert.equal(horn.hornRepulse({ ...base, distToStakes: 10,
    checkDwellS: horn.HORN_CHECK_DWELL_S }), 'stakes-check',
    'no casualties still breaks after the bounded check');
  assert.equal(horn.hornRepulse({ ...base, distToStakes: 30,
    checkDwellS: horn.HORN_CHECK_DWELL_MAX_S }), 'stakes-check');
  assert.equal(horn.hornRepulse({ ...base, distToStakes: 35,
    lossFraction: 0.11 }), 'casualties');
  assert.equal(horn.hornRepulse({ ...base, lossFraction: 0.2 }),
    'casualties', 'shot to pieces on the approach breaks early');
  assert.equal(horn.hornRepulse({ ...base, morale: 25 }), 'morale');
});

test('disorder: bounded, once per unit, radius-gated; rally outcome', () => {
  assert.deepEqual(horn.hornDisorder(10, false),
    { morale: horn.HORN_DISORDER_MORALE, fatigue: horn.HORN_DISORDER_FATIGUE });
  assert.deepEqual(horn.hornDisorder(10, true), { morale: 0, fatigue: 0 },
    'same unit never disordered twice by one horn');
  assert.deepEqual(horn.hornDisorder(horn.HORN_DISORDER_RADIUS + 1, false),
    { morale: 0, fatigue: 0 });
  assert.ok(horn.HORN_DISORDER_MORALE <= 8 && horn.HORN_DISORDER_FATIGUE <= 10,
    'effect bounded: disorders, does not rout fresh troops alone');
  assert.equal(horn.hornRallyOutcome(55, 0.1, false), 'rally');
  assert.equal(horn.hornRallyOutcome(30, 0.1, false), 'rout');
  assert.equal(horn.hornRallyOutcome(55, 0.5, false), 'rout');
  assert.equal(horn.hornRallyOutcome(55, 0.1, true), 'rout');
});

// Deterministic seeded follower over the pure core: advance the
// lane, check at the stakes under scripted longbow loss, repulse,
// retire through a scripted French front (disorder applied), rally.
// Movement model mirrors movement.ts bounds: mounted turn cap
// 1.5 rad/s, waypoint arrival radii as wired in ai.ts.
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function simulateHorn(sign, seed) {
  const rng = mulberry32(seed);
  const dt = 0.05;
  let x = sign * 86, z = -42, heading = Math.PI; // facing south
  let phase = 'advance', wpIdx = 0, checkDwell = 0, loss = 0;
  let lane = horn.hornAdvanceLane(sign, x, z, sign * 62, 52);
  const front = [ // French dismounted front/main battle, own side
    { id: 101, x: sign * 72, z: -40, morale: 82, fatigue: 5 },
    { id: 102, x: sign * 54, z: -80, morale: 82, fatigue: 5 },
    { id: 103, x: sign * 20, z: -58, morale: 82, fatigue: 5 }, // centre: untouched
  ];
  const disordered = new Set();
  const headings = [heading];
  let pathLen = 0, maxStepTurn = 0, repulseAt = null, t = 0;
  const speedJitter = 0.9 + rng() * 0.2;
  for (let step = 0; step < 20000 && phase !== 'done'; step++) {
    t += dt;
    // Longbow fire while closing/checking: seeded loss accrual.
    if (phase === 'advance' && z > -10) loss += dt * 0.0016 * (0.5 + rng());
    if (phase === 'check') { checkDwell += dt; loss += dt * 0.004 * (0.5 + rng()); }
    const stakesDist = Math.hypot(
      Math.max(Math.abs(x - sign * 50) - 28, 0),
      Math.max(Math.abs(z - 52) - 2, 0));
    if (phase === 'advance' || phase === 'check') {
      const reason = horn.hornRepulse({
        distToStakes: stakesDist, lossFraction: loss,
        recentCas: phase === 'check' ? 1.5 : 0.4,
        morale: 88 - loss * 160, checkDwellS: checkDwell });
      if (reason) {
        phase = 'retire'; wpIdx = 0; repulseAt = t;
        lane = horn.hornRetireLane(sign);
      }
    }
    if (phase === 'check') { headings.push(heading); continue; } // halted anchor
    while (wpIdx < lane.length) {
      const p = lane[wpIdx], last = wpIdx === lane.length - 1;
      const d = Math.hypot(p.x - x, p.z - z);
      const passed = phase === 'advance' ? z > p.z + 6 : z < p.z - 6;
      if (d < (last ? 14 : 13) || (!last && passed)) wpIdx++;
      else break;
    }
    if (wpIdx >= lane.length) {
      if (phase === 'advance') { phase = 'check'; continue; }
      phase = 'done'; break;
    }
    const p = lane[wpIdx];
    const want = Math.atan2(p.x - x, -(p.z - z));
    let dh = want - heading;
    while (dh > Math.PI) dh -= 2 * Math.PI;
    while (dh < -Math.PI) dh += 2 * Math.PI;
    const turn = Math.max(-1.5 * dt, Math.min(1.5 * dt, dh));
    heading += turn;
    maxStepTurn = Math.max(maxStepTurn, Math.abs(turn));
    headings.push(heading);
    const speed = (phase === 'advance' ? 6.2 : 7.0) * speedJitter
      * (Math.abs(dh) > 0.85 ? 0.3 : 1);
    const d = Math.hypot(p.x - x, p.z - z);
    const stepLen = Math.min(d, speed * dt);
    x += (p.x - x) / d * stepLen; z += (p.z - z) / d * stepLen;
    pathLen += stepLen;
    assert.equal(Math.sign(x), sign, 'never crosses to the other wing');
    if (phase === 'advance')
      assert.ok(Math.abs(x) >= 50, `advance lane x=${x.toFixed(0)}`);
    if (phase === 'retire') {
      for (const f of front) {
        const eff = horn.hornDisorder(Math.hypot(f.x - x, f.z - z),
          disordered.has(f.id));
        if (eff.morale) {
          disordered.add(f.id);
          f.morale -= eff.morale; f.fatigue += eff.fatigue;
        }
      }
    }
  }
  let totalVar = 0, signedVar = 0;
  for (let i = 1; i < headings.length; i++) {
    let d = headings[i] - headings[i - 1];
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    totalVar += Math.abs(d); signedVar += d;
  }
  return { x, z, phase, repulseAt, loss, front, disordered,
    totalVar, signedVar, maxStepTurn, pathLen, t };
}

test('seeded sim: lane, check, repulse, disorder, rally, no circles', () => {
  for (const sign of [-1, 1]) {
    for (let seed = 1; seed <= 8; seed++) {
      const r = simulateHorn(sign, seed * 7919 + (sign > 0 ? 13 : 0));
      assert.equal(r.phase, 'done', `seed ${seed} completes`);
      assert.ok(r.repulseAt !== null && r.repulseAt < 60,
        `seed ${seed} repulsed at ${r.repulseAt?.toFixed(1)}s`);
      assert.ok(r.z < -84, `seed ${seed} rallies behind the line z=${r.z.toFixed(0)}`);
      assert.ok(Math.abs(r.x) >= 54 && Math.abs(r.x) <= 82,
        `seed ${seed} rally x=${r.x.toFixed(0)}`);
      assert.ok(r.maxStepTurn <= 1.5 * 0.05 + 1e-9,
        'heading change per step within mounted turn cap');
      assert.ok(r.totalVar < 4.8,
        `heading total variation ${r.totalVar.toFixed(2)} rad`);
      assert.ok(Math.abs(r.signedVar) < 2 * Math.PI,
        `net winding ${r.signedVar.toFixed(2)} rad: no full circle`);
      // Disorder landed on the front flank units it passed, once,
      // bounded; the centre block was never touched.
      assert.ok(r.disordered.size >= 1,
        `seed ${seed} disordered ${r.disordered.size} front units`);
      for (const f of r.front) {
        if (r.disordered.has(f.id)) {
          assert.equal(f.morale, 82 - horn.HORN_DISORDER_MORALE);
          assert.equal(f.fatigue, 5 + horn.HORN_DISORDER_FATIGUE);
        } else {
          assert.equal(f.morale, 82, 'unpassed unit untouched');
        }
      }
      assert.ok(!r.disordered.has(103), 'centre block not disordered');
      assert.equal(horn.hornRallyOutcome(88 - r.loss * 160, r.loss, false),
        'rally', `seed ${seed} loss ${(r.loss * 100).toFixed(1)}% rallies`);
    }
    const r = simulateHorn(sign, 42);
    console.log(`[horn sim ${sign < 0 ? 'west' : 'east'}] repulse=${r.repulseAt.toFixed(1)}s rally=(${r.x.toFixed(0)},${r.z.toFixed(0)}) headingTV=${r.totalVar.toFixed(2)} path=${r.pathLen.toFixed(0)}m disordered=${[...r.disordered].join(',')}`);
  }
});

test('wiring: horn machine owns horns before pressure/generic flank', () => {
  const hornCall = aiSrc.indexOf('if (updateAgincourtHorn(u)) return;');
  const pressure = aiSrc.indexOf('if (level >= 1 && applyPressure(u, enemy, level, posture)) return;');
  const flank = aiSrc.indexOf("case 'flank':", pressure);
  assert.ok(hornCall > 0 && pressure > hornCall && flank > pressure,
    'horns bypass anti-stall pressure and generic flank scoring');
  assert.ok(aiSrc.includes("orderMove(u, p.x, p.z, facing, 0, true, { direct: true })"),
    'direct lane legs: router cannot cut the mud centre');
  assert.ok(aiSrc.includes('panicking back through the French front, disordering'),
    'named disorder toast');
  assert.ok(aiSrc.includes('breaking on the stakes and longbow fire'),
    'named repulse toast');
  assert.ok(aiSrc.includes('rallying and reforming behind the French line'));
  assert.ok(aiSrc.includes('hornRoutingTick(u)'),
    'routing horn still disorders the front it passes');
  assert.ok(aiSrc.includes('hornStates.clear()'), 'state reset per battle');
  // Generic flank square penalty preserved verbatim. Idle-square
  // handling is lane O's hysteresis form (batch C): form inside
  // 88m, unform only past 118m - horns still bypass it entirely
  // via the horn call asserted above.
  assert.ok(aiSrc.includes("if (e.formation==='square') score -= 220;"),
    'generic flank square penalty unchanged');
  assert.ok(aiSrc.includes("const wantSquare = bracedWanted(u.formation === 'square', cavDist, 88, 118);"),
    'idle square hysteresis band (lane O)');
  assert.ok(aiSrc.includes("if (wantSquare && u.formation !== 'square') { setFormation(u,'square'); haltUnit(u); return; }"),
    'idle square formation handling, hysteresis form');
});
