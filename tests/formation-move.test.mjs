// Formation movement robustness (overnight lane N, Dec 23 2026):
// narrowing through gaps, wheel, about-face, column/line transitions,
// stuck recovery, slot crossing, square twist/circling regressions.
// Priority routes: siege gate, Agincourt, Plevna, Calugareni, custom
// (the generic test battle). Seeded, fixed dt.
//
// Fidelity: real extracted pure core (assignSlotsOptimal,
// formationTurnRate, turnFacingToward), real foldSlotsToWidth /
// stuckRecovery / sidestepWaypoint / findPath from pathfind.ts, real
// slots/slotWorld, mirrored centre+slot steering (move-anim-harness).
// Route fields are baked from the real scenario features/zones/river/
// road with flat height (analytic height is terrain.ts-internal), so
// route assertions pin lane/clearance behaviour, not slope cost.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as H from './move-anim-harness.mjs';
import { bakeTerrainField } from '../src/terrain-field.ts';
import {
  findPath, foldSlotsToWidth, stuckRecovery, sidestepWaypoint,
  setFormationNarrowHalfWidth, formationNarrowHalfWidth,
} from '../src/pathfind.ts';
import { SCENARIOS, MEDIEVAL_SCENARIOS } from './data-helper.mjs';
import { SIEGE, customBattleScenario } from '../src/data/custom.ts';

const { unitsFns, pure } = H;
const DT = 1 / 30;
const srcOf = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');

function slotErr95(u, slots = unitsFns.formationSlots(u)) {
  return H.quantile(u.men.filter(m => m.alive).map(m => {
    const w = unitsFns.slotWorld(u, slots[m.slotIdx] || { x: 0, z: 0 });
    return Math.hypot(m.x - w.x, m.z - w.z);
  }), .95);
}
function crossingRate(start, end) {
  let crossings = 0, pairs = 0;
  const orient = (a, b, c) =>
    Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  for (let i = 0; i < start.length; i++) for (let j = i + 1; j < start.length; j++) {
    pairs++;
    if (orient(start[i], end[i], start[j]) * orient(start[i], end[i], end[j]) < 0 &&
        orient(start[j], end[j], start[i]) * orient(start[j], end[j], end[i]) < 0)
      crossings++;
  }
  return pairs ? crossings / pairs : 0;
}
/** Old centre-out greedy assignment (pre-lane-N baseline). */
function assignOldGreedy(men, slots) {
  const free = new Set(slots.map((_, i) => i));
  const order = men.map((m, i) => i)
    .sort((a, b) => Math.hypot(men[a].lx, men[a].lz) - Math.hypot(men[b].lx, men[b].lz));
  const out = new Array(men.length).fill(-1);
  for (const i of order) {
    let best = -1, bestD = 1e9;
    for (const j of free) {
      const d = (slots[j].x - men[i].lx) ** 2 + (slots[j].z - men[i].lz) ** 2;
      if (d < bestD) { bestD = d; best = j; }
    }
    if (best >= 0) { out[i] = best; free.delete(best); }
  }
  return out;
}
const travelOf = (men, slots, assign) =>
  men.map((m, i) => Math.hypot(slots[assign[i]].x - m.lx, slots[assign[i]].z - m.lz));

test('slot assignment: optimal beats centre-out greedy (crossing + travel)', () => {
  // Seeded transitions: line->column, column->line, about-face local
  // mirror, casualty-thinned line. Men start dressed on old slots.
  for (const [from, to, seed] of [['line', 'column', 11], ['column', 'line', 12],
      ['line', 'shieldwall', 13], ['loose', 'line', 14]]) {
    const u = H.makeUnit('legionary', { formation: from, seed });
    const men = u.men.map(m => ({ lx: m.slotX, lz: m.slotZ }));
    u.formation = to; u.slotsKey = ''; u.slotsCache = null;
    const slots = unitsFns.formationSlots(u);
    const opt = pure.assignSlotsOptimal(men, slots);
    const old = assignOldGreedy(men, slots);
    assert.equal(new Set(opt).size, men.length, `${from}->${to} unique slots`);
    const tOpt = travelOf(men, slots, opt), tOld = travelOf(men, slots, old);
    const endOpt = men.map((m, i) => [slots[opt[i]].x, slots[opt[i]].z]);
    const endOld = men.map((m, i) => [slots[old[i]].x, slots[old[i]].z]);
    const start = men.map(m => [m.lx, m.lz]);
    const cOpt = crossingRate(start, endOpt), cOld = crossingRate(start, endOld);
    console.log(`[assign] ${from}->${to} travel95 opt=${H.quantile(tOpt, .95).toFixed(1)} old=${H.quantile(tOld, .95).toFixed(1)} ` +
      `mean opt=${H.mean(tOpt).toFixed(2)} old=${H.mean(tOld).toFixed(2)} crossing opt=${(cOpt * 100).toFixed(1)}% old=${(cOld * 100).toFixed(1)}%`);
    assert.ok(H.mean(tOpt) <= H.mean(tOld) + 1e-9, `${from}->${to} mean travel not worse`);
    assert.ok(cOpt <= cOld + .01, `${from}->${to} crossing not worse (${cOpt} vs ${cOld})`);
    assert.ok(cOpt <= .10, `${from}->${to} crossing ${(cOpt * 100).toFixed(1)}% ceiling`);
  }
  // About-face: men dressed facing north, unit now faces south, so in
  // the new local frame each man sits at (-lx, -lz) of his old slot.
  const u = H.makeUnit('legionary', { formation: 'line', seed: 15 });
  const slots = unitsFns.formationSlots(u);
  const men = u.men.map(m => ({ lx: -m.slotX, lz: -m.slotZ }));
  const opt = pure.assignSlotsOptimal(men, slots);
  const t = travelOf(men, slots, opt);
  console.log(`[assign] about-face travel95=${H.quantile(t, .95).toFixed(1)} mean=${H.mean(t).toFixed(2)} ` +
    `crossing=${(crossingRate(men.map(m => [m.lx, m.lz]), men.map((m, i) => [slots[opt[i]].x, slots[opt[i]].z])) * 100).toFixed(1)}%`);
  assert.ok(H.quantile(t, .95) <= 4, 'about-face re-dress is a short step, not a rigid rotation chase');
});

test('foldSlotsToWidth: wide line columns into the lane, identity kept', () => {
  const u = H.makeUnit('legionary', { count: 60, width: 36, seed: 21 });
  const slots = unitsFns.formationSlots(u);
  const wide = Math.max(...slots.map(s => Math.abs(s.x)));
  assert.ok(wide > 15, `fixture is wide (${wide.toFixed(1)}m half)`);
  for (const half of [6, 4.5, 2.5]) {
    const folded = foldSlotsToWidth(slots, half);
    assert.equal(folded.length, slots.length);
    const maxX = Math.max(...folded.map(s => Math.abs(s.x)));
    const maxZ = Math.max(...folded.map(s => s.z));
    let minD = Infinity;
    for (let i = 0; i < folded.length; i++) for (let j = i + 1; j < folded.length; j++)
      minD = Math.min(minD, Math.hypot(folded[i].x - folded[j].x, folded[i].z - folded[j].z));
    console.log(`[fold] half=${half} max|x|=${maxX.toFixed(2)} depth=${maxZ.toFixed(1)} minSlotDist=${minD.toFixed(2)}`);
    assert.ok(maxX <= half + .45, `folded inside lane half ${half}: ${maxX}`);
    assert.ok(minD > .6, `folded slots not coincident (min ${minD})`);
    assert.ok(maxZ > Math.max(...slots.map(s => s.z)), 'depth grows as width shrinks');
  }
  // Already fits: unchanged (same array, no churn).
  const narrow = H.makeUnit('legionary', { formation: 'column', seed: 22 });
  const cs = unitsFns.formationSlots(narrow);
  assert.equal(foldSlotsToWidth(cs, 6), cs, 'fitting formation untouched');
  // Registry: set/clear round-trip, clamped.
  const key = {};
  setFormationNarrowHalfWidth(key, 99);
  assert.equal(formationNarrowHalfWidth(key), 12, 'clamped to clearance cap');
  setFormationNarrowHalfWidth(key, null);
  assert.equal(formationNarrowHalfWidth(key), null, 'cleared = reform');
});

test('wheel rate: wide/braced slower, narrow keeps agility, never snaps', () => {
  assert.equal(pure.formationTurnRate(1.05, 10, false), 1.05, 'narrow line full rate');
  assert.ok(pure.formationTurnRate(1.05, 36, false) < .65, 'wide line wheels slower');
  assert.ok(pure.formationTurnRate(1.2, 10, true) <= .66, 'square dresses, does not spin');
  assert.ok(pure.formationTurnRate(1.5, 60, false) >= .35, 'floor keeps it moving');
  // turnFacingToward: bounded step, exact arrival, shortest arc.
  let f = 0;
  for (let i = 0; i < 200; i++) {
    const nf = pure.turnFacingToward(f, Math.PI, DT, .66);
    assert.ok(Math.abs(H.angDiff(nf, f)) <= .66 * DT + 1e-9, 'per-tick facing step bounded');
    f = nf;
  }
  assert.ok(Math.abs(Math.abs(f) - Math.PI) < 1e-6, 'about-face completes exactly');
  assert.ok(Math.abs(pure.turnFacingToward(3.0, -3.0, 10, 1) - (3.0 + (Math.PI * 2 - 6))) < 1e-9,
    'shortest arc across the wrap');
});

test('wheel in place (destFacing 90deg, wide line): monotonic, settles dressed', () => {
  H.moveG.features = [];
  const u = H.makeUnit('legionary', { count: 60, width: 36, facing: 0, seed: 31 });
  u.destFacing = Math.PI / 2;
  const rate = pure.formationTurnRate(1.2, unitsFns.unitWidth(u), false);
  let last = u.facing, maxStep = 0, settleT = null;
  for (let t = 0; t < 30; t += DT) {
    H.stepUnit(u, DT);
    if (Math.round(t / DT) % 3 === 0) H.applySeparation([u], .1);
    maxStep = Math.max(maxStep, Math.abs(H.angDiff(u.facing, last)));
    assert.ok(H.angDiff(u.facing, last) >= -1e-9, 'wheel is monotonic (no circling back)');
    last = u.facing;
    if (settleT === null && Math.abs(H.angDiff(u.facing, Math.PI / 2)) < .01) settleT = t;
    if (settleT !== null && t > settleT + 5) break;
  }
  console.log(`[wheel] width=${unitsFns.unitWidth(u).toFixed(0)} rate=${rate.toFixed(2)} settle=${settleT?.toFixed(1)}s ` +
    `maxFacingStep=${maxStep.toFixed(4)} slotErr95=${slotErr95(u).toFixed(2)} epoch=${u._turnEpoch}`);
  assert.ok(settleT !== null && settleT < 8, 'wheel completes promptly');
  assert.ok(maxStep <= rate * DT + 1e-6, 'no facing snap during wheel');
  assert.ok(slotErr95(u) <= .5, 'men dressed on new heading');
  assert.ok(u._turnEpoch >= 1, 're-dress epoch fired during the swing');
});

test('about-face move to own rear: re-dress, arrival, bounded turn/travel', () => {
  H.moveG.features = [];
  const u = H.makeUnit('legionary', { x: 0, z: 0, facing: 0, run: true, seed: 32 });
  const start = u.men.map(m => [m.x, m.z]);
  u.destX = 0; u.destZ = 45; u.hasDest = true; u.order = 'move';
  let totalTurn = 0, last = u.facing, arrived = null, centrePath = 0, px = u.x, pz = u.z;
  for (let t = 0; t < 60; t += DT) {
    H.stepUnit(u, DT);
    if (Math.round(t / DT) % 3 === 0) H.applySeparation([u], .1);
    totalTurn += Math.abs(H.angDiff(u.facing, last)); last = u.facing;
    centrePath += Math.hypot(u.x - px, u.z - pz); px = u.x; pz = u.z;
    if (!u.hasDest && arrived === null) arrived = t;
    if (arrived !== null && t > arrived + 5) break;
  }
  const travel = u.men.map((m, i) => Math.hypot(m.x - start[i][0], m.z - start[i][1]));
  console.log(`[about-face] arrived=${arrived?.toFixed(1)}s totalTurn=${totalTurn.toFixed(2)} eff=${(centrePath / 45).toFixed(3)} ` +
    `manTravel95=${H.quantile(travel, .95).toFixed(1)} slotErr95=${slotErr95(u).toFixed(2)} epoch=${u._turnEpoch}`);
  assert.ok(arrived !== null && arrived < 35, 'arrived');
  assert.ok(totalTurn < Math.PI * 1.35, `total turn ${totalTurn.toFixed(2)} - no circling`);
  assert.ok(centrePath / 45 <= 1.12, 'path efficiency bounded');
  assert.ok(slotErr95(u) <= .5, 'dressed after about-face march');
});

test('column<->line transitions settle dressed with bounded crossing', () => {
  H.moveG.features = [];
  for (const [from, to] of [['line', 'column'], ['column', 'line']]) {
    const u = H.makeUnit('legionary', { formation: from, facing: .5, seed: 41 });
    const start = u.men.map(m => [m.x, m.z]);
    u.formation = to; u.slotsKey = ''; u.slotsCache = null; // setFormation
    H.resetMetrics(u);
    H.runSim([u], 16, DT);
    const end = u.men.map(m => [m.x, m.z]);
    const travel = u.men.map((m, i) => Math.hypot(m.x - start[i][0], m.z - start[i][1]));
    const cross = crossingRate(start, end);
    console.log(`[transition] ${from}->${to} travel95=${H.quantile(travel, .95).toFixed(1)} ` +
      `slotErr95=${slotErr95(u).toFixed(2)} crossing=${(cross * 100).toFixed(1)}%`);
    assert.ok(slotErr95(u) <= .45, `${from}->${to} settled on slots`);
    assert.ok(cross <= .12, `${from}->${to} crossing ${(cross * 100).toFixed(1)}% ceiling`);
    assert.equal(new Set(u.men.map(m => m.slotIdx)).size, u.men.length, 'unique slots');
  }
});

test('square move + about-face facing order: no snap, footprint holds', () => {
  H.moveG.features = [];
  const u = H.makeUnit('legionary', { formation: 'square', facing: 0, seed: 51 });
  u.destX = 0; u.destZ = -35; u.hasDest = true; u.order = 'move';
  u.destFacing = Math.PI; // face back south on arrival
  const rate = pure.formationTurnRate(1.2, unitsFns.unitWidth(u), true);
  let last = u.facing, maxStep = 0, arrived = null;
  for (let t = 0; t < 90; t += DT) {
    H.stepUnit(u, DT);
    if (Math.round(t / DT) % 3 === 0) H.applySeparation([u], .1);
    maxStep = Math.max(maxStep, Math.abs(H.angDiff(u.facing, last))); last = u.facing;
    if (!u.hasDest && arrived === null) arrived = t;
    if (arrived !== null && Math.abs(H.angDiff(u.facing, Math.PI)) < .01 && t > arrived + 14) break;
  }
  const extX = Math.max(...u.men.map(m => m.x)) - Math.min(...u.men.map(m => m.x));
  const extZ = Math.max(...u.men.map(m => m.z)) - Math.min(...u.men.map(m => m.z));
  console.log(`[square] arrived=${arrived?.toFixed(1)}s facing=${u.facing.toFixed(2)} maxStep=${maxStep.toFixed(4)} ` +
    `extent=${extX.toFixed(1)}x${extZ.toFixed(1)} slotErr95=${slotErr95(u).toFixed(2)}`);
  assert.ok(arrived !== null, 'square arrived');
  assert.ok(Math.abs(H.angDiff(u.facing, Math.PI)) < .05, 'square completed about-face');
  assert.ok(maxStep <= Math.max(rate, pure.formationTurnRate(1.05, unitsFns.unitWidth(u), true)) * DT + 1e-6,
    'square facing never snapped/twisted in one tick');
  assert.ok(Math.abs(extX - extZ) < 2.5, 'footprint still square after move+turn');
  assert.ok(slotErr95(u) <= .6, 'men back on the ring');
});

test('narrow gap: folded formation threads it, reforms after', () => {
  // Wall with a 20m gap; unit is 36m wide. With the lane fold the men
  // column through; centre path is straight (orders routed it).
  const walls = [
    { def: { kind: 'building', x: -45, z: 0, w: 70, d: 5, rot: 0 }, destroyed: false },
    { def: { kind: 'building', x: 45, z: 0, w: 70, d: 5, rot: 0 }, destroyed: false },
  ];
  H.moveG.features = walls;
  const u = H.makeUnit('legionary', { count: 60, width: 36, x: 0, z: 35, facing: 0, seed: 61 });
  u._narrowHalf = 5; // orders: narrowed route, clearance 5
  u.destX = 0; u.destZ = -55; u.hasDest = true; u.order = 'move';
  let arrived = null, maxGapX = 0, insideWall = 0, centrePath = 0, px = u.x, pz = u.z;
  for (let t = 0; t < 90; t += DT) {
    H.stepUnit(u, DT);
    if (Math.round(t / DT) % 3 === 0) H.applySeparation([u], .1);
    centrePath += Math.hypot(u.x - px, u.z - pz); px = u.x; pz = u.z;
    for (const m of u.men) {
      if (Math.abs(m.z) < 6) maxGapX = Math.max(maxGapX, Math.abs(m.x));
      if (Math.abs(m.z) < 2.9 && Math.abs(m.x) > 9.6 && Math.abs(m.x) < 80) insideWall++;
    }
    if (!u.hasDest && arrived === null) arrived = t;
    if (arrived !== null && t > arrived + 4) break;
  }
  const folded = foldSlotsToWidth(unitsFns.formationSlots(u), 5);
  console.log(`[gap] arrived=${arrived?.toFixed(1)}s eff=${(centrePath / 90).toFixed(3)} max|x|inGap=${maxGapX.toFixed(1)} ` +
    `insideWallSamples=${insideWall} foldedErr95=${slotErr95(u, folded).toFixed(2)}`);
  assert.ok(arrived !== null && arrived < 60, 'threaded the gap and arrived (not jammed)');
  assert.equal(insideWall, 0, 'no man inside the wall rect while threading');
  assert.ok(maxGapX <= 9.5, `men stayed in the 20m gap (max |x| ${maxGapX.toFixed(1)})`);
  assert.ok(centrePath / 90 <= 1.1, 'centre path efficient through gap');
  // Reform on arrival: orders clears the fold.
  u._narrowHalf = null;
  H.runSim([u], 12, DT);
  const maxX = Math.max(...u.men.map(m => Math.abs(m.x - u.x)));
  console.log(`[gap-reform] max|x-centre|=${maxX.toFixed(1)} slotErr95=${slotErr95(u).toFixed(2)}`);
  assert.ok(maxX > 12, 'reformed to full width after the gap');
  assert.ok(slotErr95(u) <= .5, 'dressed wide again');
  H.moveG.features = [];
});

test('stuck recovery: circling does not reset the clock; bounded escalation', () => {
  // Unit oscillates (displacement every tick) but never gets closer
  // than 20m to the waypoint: old displacement rule never fired.
  let st = { bestDist: 20, since: 0 };
  let action = 'none';
  for (let t = 0; t <= 8; t += .25) {
    const v = stuckRecovery({ dist: 20 + Math.sin(t * 3) * 2, now: t,
      bestDist: st.bestDist, since: st.since, attempts: 0, engaged: false });
    st = v; if (v.action !== 'none') { action = v.action; break; }
  }
  assert.equal(action, 'sidestep', 'circling unit is detected stuck');
  // Real progress resets.
  const prog = stuckRecovery({ dist: 15, now: 10, bestDist: 20, since: 0, attempts: 0, engaged: false });
  assert.equal(prog.action, 'none'); assert.equal(prog.bestDist, 15); assert.equal(prog.since, 10);
  // Engaged never triggers (melee pressure stall is combat, not a jam).
  assert.equal(stuckRecovery({ dist: 20, now: 99, bestDist: 20, since: 0, attempts: 0, engaged: true }).action, 'none');
  // Escalation sequence is bounded and ends in halt.
  const seq = [0, 1, 2, 3, 4].map(attempts =>
    stuckRecovery({ dist: 20, now: 99, bestDist: 20, since: 0, attempts, engaged: false }).action);
  assert.deepEqual(seq, ['sidestep', 'repath-narrow', 'repath-route', 'halt', 'halt']);
  // Sidestep point: perpendicular, 7m, correct side.
  const r = sidestepWaypoint(0, 30, { x: 0, z: -30 }, 1);
  assert.ok(Math.abs(r.x - 7) < 1e-9 && Math.abs(r.z - 30) < 1e-9, `right sidestep ${JSON.stringify(r)}`);
  const l = sidestepWaypoint(0, 30, { x: 0, z: -30 }, -1);
  assert.ok(Math.abs(l.x + 7) < 1e-9, 'left sidestep');
});

test('orders wiring: narrowing recorded/cleared, stuck explains itself', () => {
  const orders = srcOf('../src/orders.ts');
  const movement = srcOf('../src/movement.ts');
  assert.match(orders, /applyNarrowing\(u, result\)/, 'routed result folds formation');
  assert.match(orders, /setFormationNarrowHalfWidth\(u, null\); \/\/ arrived: reform/,
    'arrival reforms');
  assert.match(orders, /stuckRecovery\(\{/, 'follower uses distance-improvement stuck check');
  assert.match(orders, /sidestepping and narrowing/, 'sidestep explained to player');
  assert.match(orders, /re-routing in column/, 'repath explained');
  assert.match(orders, /cannot get through - halting here/, 'halt explained, not silent');
  assert.match(orders, /direct: false, extraCostAt: orderStamp\(u\)/,
    'stuck repath is routed, never direct');
  assert.ok(!/progressed > 1\.5/.test(orders), 'displacement progress rule gone');
  assert.match(movement, /formationNarrowHalfWidth\(u\)/, 'movement reads lane fold');
  assert.ok(!/u\.facing = u\.destFacing/.test(movement), 'no facing snap anywhere');
});

test('seeded path efficiency + heading across headings/formations', () => {
  H.moveG.features = [];
  for (const [defKey, formation, seed] of [['legionary', 'line', 71],
      ['legionary', 'column', 72], ['knight', 'line', 73],
      ['lineInfRed', 'line', 74], ['wallachianArcher', 'loose', 75]]) {
    const rng = H.mulberry32(seed);
    const heading = rng() * Math.PI * 2;
    const dx = Math.sin(heading) * 55, dz = -Math.cos(heading) * 55;
    const u = H.makeUnit(defKey, { formation, facing: heading + 1.2, run: seed % 2 === 0, seed });
    u.destX = dx; u.destZ = dz; u.hasDest = true; u.order = 'move';
    u.destFacing = heading;
    let centrePath = 0, px = u.x, pz = u.z, arrived = null;
    for (let t = 0; t < 90; t += DT) {
      H.stepUnit(u, DT);
      centrePath += Math.hypot(u.x - px, u.z - pz); px = u.x; pz = u.z;
      if (!u.hasDest && arrived === null) arrived = t;
      if (arrived !== null && t > arrived + 6) break;
    }
    const eff = centrePath / 55;
    const headErr = Math.abs(H.angDiff(u.facing, heading));
    console.log(`[seeded] ${defKey}/${formation} seed=${seed} eff=${eff.toFixed(3)} arrived=${arrived?.toFixed(1)}s ` +
      `headErr=${headErr.toFixed(3)} slotErr95=${slotErr95(u).toFixed(2)}`);
    assert.ok(arrived !== null, `${defKey} arrived`);
    assert.ok(eff <= 1.12, `${defKey} efficiency ${eff.toFixed(3)}`);
    assert.ok(headErr < .08, `${defKey} final heading dressed`);
    assert.ok(slotErr95(u) <= .55, `${defKey} men dressed`);
  }
});

test('priority routes: siege gate / Agincourt / Plevna / Calugareni / custom', () => {
  const all = [...SCENARIOS, ...MEDIEVAL_SCENARIOS, SIEGE,
    customBattleScenario(1, 0, false, 1)];
  const cases = [
    // id, sx, sz, tx, tz, width, expectNarrowed
    ['siege', 0, 80, 0, -80, 30, true],        // through the gatehouse lane
    ['agincourt', -60, 60, 60, -60, 24, false], // diagonal through mud/woods
    ['plevna', 0, 80, 0, -80, 30, false],       // redoubt approach
    ['calugareni', 0, 80, 0, -80, 30, true],    // causeway/marsh lane
    ['custom', -78, 92, -26, -92, 30, false],   // generic test battle advance
  ];
  for (const [id, sx, sz, tx, tz, width, expectNarrowed] of cases) {
    const sc = all.find(s => s.id === id);
    assert.ok(sc, `scenario ${id}`);
    const field = bakeTerrainField({ id: sc.id, heightAt: () => 0, microScale: 0,
      zones: sc.zones, river: sc.river, road: sc.road,
      features: sc.features, weather: sc.weather });
    const r = findPath(field, sx, sz, tx, tz, { cls: 'foot', width });
    const eff = r.length / Math.max(1, r.directLength);
    // Folded width the men will actually march at on this route.
    const probe = H.makeUnit('legionary', { count: 60, width, seed: 81 });
    const half = r.narrowed ? Math.min(6, Math.max(2.5, r.clearance)) : width / 2;
    const folded = foldSlotsToWidth(unitsFns.formationSlots(probe), half);
    const marchHalf = Math.max(...folded.map(s => Math.abs(s.x)));
    console.log(`[route] ${id} ${r.status} len=${r.length.toFixed(0)} eff=${eff.toFixed(2)} ` +
      `narrowed=${r.narrowed} clearance=${r.clearance} marchHalf=${marchHalf.toFixed(1)} "${r.reason}"`);
    assert.equal(r.status, 'ok', `${id} route exists`);
    assert.deepEqual(r.destination, { x: tx, z: tz }, `${id} reaches destination`);
    assert.ok(eff <= 1.3, `${id} route efficiency ${eff.toFixed(2)}`);
    assert.equal(r.narrowed, expectNarrowed, `${id} narrowed flag`);
    if (r.narrowed)
      assert.ok(marchHalf <= r.clearance + .5,
        `${id} folded men fit the lane (half ${marchHalf.toFixed(1)} <= clearance ${r.clearance})`);
    for (const p of r.points)
      assert.ok(isFinite(field.moveCostAt(p.x, p.z, 'foot')),
        `${id} waypoint (${p.x.toFixed(0)},${p.z.toFixed(0)}) on standable ground`);
  }
});
