// Formation movement robustness (overnight lane N, Dec 23 2026):
// narrowing through gaps, wheel, about-face, column/line transitions,
// stuck recovery, slot crossing, square twist/circling regressions.
// Priority routes: siege gate, Agincourt, Plevna, Calugareni, custom
// (the generic test battle). Seeded, fixed dt.
//
// Fidelity (#43 step 6 piece 2): the steering tests below run the
// real game in headless Chrome (charge lab, plus the siege gate for
// the narrow gap) instead of the copied steering mirror in
// move-anim-harness.mjs. The pure checks stay as they were: real
// extracted assignSlotsOptimal/formationTurnRate/turnFacingToward,
// real foldSlotsToWidth / stuckRecovery / sidestepWaypoint /
// findPath from pathfind.ts, real slots/slotWorld. Route fields are
// baked from the real scenario features/zones/river/road with flat
// height (analytic height is terrain.ts-internal), so route
// assertions pin lane/clearance behaviour, not slope cost. The
// orders-wiring source-text test is step 5 territory, kept for now.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as H from './move-anim-harness.mjs';
import { closeApp, openApp } from './app-harness.mjs';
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

let app;
before(async () => { app = await openApp(); });
after(async () => { await closeApp(app); });

/** Charge-lab scene in the page: attacker dressed at (x, z) facing
 *  `facing`, silent defender 160 m away, then fn(u, T, helpers).
 *  Page eval cannot see closures, so fn is stringified. */
const lab = (opts, fn) => app.eval(async (o) => {
  await window.__game.startChargeLab({
    attacker: o.defKey || 'legionary', defender: 'lineInfBlue',
    distance: 160, angle: 'flank', order: false, seed: 11,
    defenderFireAtWill: false,
    ...(o.formation ? { attackerFormation: o.formation } : {}),
    ...(o.men ? { attackerMen: o.men } : {}),
  });
  const u = window.T.G.units[0];
  u.x = o.x ?? 160; u.z = o.z ?? 0; u.facing = o.facing ?? 0;
  if (o.width) u.width = o.width;
  u.slotsCache = null; u.slotsKey = '';
  const slots = window.T.units.formationSlots(u);
  u.men.forEach((m, i) => {
    const s = slots[i] || { x: 0, z: 0 };
    m.slotX = s.x; m.slotZ = s.z; m.slotIdx = i;
    const w = window.T.units.slotWorld(u, s);
    m.x = w.x; m.z = w.z;
  });
  u.run = o.run ?? true; u.fireAtWill = false;
  const helpers = {
    step: (secs) => window.__game.chargeLabStep(secs),
    angDiff: (a, b) => {
      let d = a - b;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      return d;
    },
    slotErr95: () => {
      const sl = window.T.units.formationSlots(u);
      const errs = u.men.filter(m => m.alive).map(m => {
        const w = window.T.units.slotWorld(u, sl[m.slotIdx] || { x: 0, z: 0 });
        return Math.hypot(m.x - w.x, m.z - w.z);
      }).sort((a, b) => a - b);
      return errs[Math.floor(.95 * errs.length)];
    },
  };
  return (0, eval)(`(${o.fn})`)(u, window.T, helpers);
}, { ...opts, fn: String(fn) });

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

test('wheel in place: a wide line turns 90 degrees one way, settles dressed, never snaps', async () => {
  const r = await lab({ men: 60, width: 36 }, (u, T, h) => {
    u.destFacing = Math.PI / 2;
    let last = u.facing, maxStep = 0, settle = null, mono = true;
    for (let t = 0; t < 30; t += .25) {
      h.step(.25);
      const d = h.angDiff(u.facing, last);
      if (d < -1e-9) mono = false;
      maxStep = Math.max(maxStep, Math.abs(d));
      last = u.facing;
      if (settle === null && Math.abs(h.angDiff(u.facing, Math.PI / 2)) < .01) settle = t + .25;
      if (settle !== null && t > settle + 5) break;
    }
    return { settle, maxStep, mono, slotErr95: h.slotErr95(), width: T.units.unitWidth(u) };
  });
  console.log(`[wheel] width=${r.width.toFixed(0)} settle=${r.settle}s maxFacingStep/0.25s=${r.maxStep.toFixed(3)} slotErr95=${r.slotErr95.toFixed(2)}`);
  assert.ok(r.mono, 'expected wheel monotonic (no circling back), actual facing reversed');
  assert.ok(r.settle !== null && r.settle < 8,
    `expected wheel settled in <8 s, actual ${r.settle}s`);
  assert.ok(r.maxStep < .25,
    `expected no facing snap (step <0.25 rad per 0.25 s), actual ${r.maxStep.toFixed(3)}`);
  assert.ok(r.slotErr95 <= .5,
    `expected men dressed on new heading (slot err95 <=0.5 m), actual ${r.slotErr95.toFixed(2)} m`);
});

test('marching wheel: a wide regiment wheels slower than a narrow one', async () => {
  // The marching turn (movement.ts) must use formationTurnRate with
  // the real width, not just the idle turn. Ordered 90 degrees to
  // the side, a 36 m line's largest facing step per 0.05 s is well
  // under a 10 m line's; ignoring width makes them equal.
  const steps = {};
  for (const width of [10, 36]) {
    const r = await lab({ men: 60, width }, (u, T, h) => {
      T.orders.orderMove(u, u.x + 90, u.z, null, 0, true);
      let last = u.facing, maxStep = 0;
      for (let t = 0; t < 10; t += .05) {
        h.step(.05);
        maxStep = Math.max(maxStep, Math.abs(h.angDiff(u.facing, last)));
        last = u.facing;
      }
      return { maxStep, width: T.units.unitWidth(u) };
    });
    steps[width] = r.maxStep;
    console.log(`[march-wheel] width=${r.width.toFixed(0)} maxFacingStep/0.05s=${r.maxStep.toFixed(4)}`);
  }
  assert.ok(steps[10] > .04,
    `expected narrow line wheels briskly (step >0.04 rad per 0.05 s), actual ${steps[10].toFixed(4)}`);
  assert.ok(steps[36] < steps[10] * .75,
    `expected wide line wheels slower on the march (step <75% of narrow ${steps[10].toFixed(4)}), actual ${steps[36].toFixed(4)}`);
});

test('about-face move to own rear: arrives dressed without circling', async () => {
  const r = await lab({}, (u, T, h) => {
    const start = u.men.map(m => [m.x, m.z]);
    T.orders.orderMove(u, 160, 45, null, 0, true);
    let totalTurn = 0, last = u.facing, arrived = null, path = 0, px = u.x, pz = u.z;
    for (let t = 0; t < 60; t += .25) {
      h.step(.25);
      totalTurn += Math.abs(h.angDiff(u.facing, last)); last = u.facing;
      path += Math.hypot(u.x - px, u.z - pz); px = u.x; pz = u.z;
      if (!u.hasDest && arrived === null) arrived = t + .25;
      if (arrived !== null && t > arrived + 5) break;
    }
    const travel = u.men.map((m, i) => Math.hypot(m.x - start[i][0], m.z - start[i][1]))
      .sort((a, b) => a - b);
    return { arrived, totalTurn, eff: path / 45,
      travel95: travel[Math.floor(.95 * travel.length)], slotErr95: h.slotErr95() };
  });
  console.log(`[about-face] arrived=${r.arrived}s totalTurn=${r.totalTurn.toFixed(2)} eff=${r.eff.toFixed(3)} manTravel95=${r.travel95.toFixed(1)} slotErr95=${r.slotErr95.toFixed(2)}`);
  assert.ok(r.arrived !== null && r.arrived < 35,
    `expected arrival in <35 s, actual ${r.arrived}s`);
  assert.ok(r.totalTurn < Math.PI * 1.35,
    `expected total turn <${(Math.PI * 1.35).toFixed(2)} rad (no circling), actual ${r.totalTurn.toFixed(2)}`);
  assert.ok(r.eff <= 1.12,
    `expected path efficiency <=1.12, actual ${r.eff.toFixed(3)}`);
  assert.ok(r.slotErr95 <= .5,
    `expected dressed after about-face march (slot err95 <=0.5 m), actual ${r.slotErr95.toFixed(2)} m`);
});

test('column and line transitions settle dressed with bounded crossing', async () => {
  for (const [from, to] of [['line', 'column'], ['column', 'line']]) {
    const r = await lab({ formation: from, facing: .5 }, (u, T, h) => {
      const start = u.men.map(m => [m.x, m.z]);
      window.__game.debugSetFormation(0, u.formation === 'line' ? 'column' : 'line');
      for (let t = 0; t < 16; t += .25) h.step(.25);
      const travel = u.men.map((m, i) => Math.hypot(m.x - start[i][0], m.z - start[i][1]))
        .sort((a, b) => a - b);
      return { start, end: u.men.map(m => [m.x, m.z]),
        travel95: travel[Math.floor(.95 * travel.length)],
        slotErr95: h.slotErr95(),
        unique: new Set(u.men.filter(m => m.alive).map(m => m.slotIdx)).size,
        men: u.men.filter(m => m.alive).length };
    });
    const cross = crossingRate(r.start, r.end);
    console.log(`[transition] ${from}->${to} travel95=${r.travel95.toFixed(1)} slotErr95=${r.slotErr95.toFixed(2)} crossing=${(cross * 100).toFixed(1)}%`);
    assert.ok(r.slotErr95 <= .45,
      `expected ${from}->${to} settled on slots (err95 <=0.45 m), actual ${r.slotErr95.toFixed(2)} m`);
    assert.ok(cross <= .12,
      `expected ${from}->${to} crossing <=12%, actual ${(cross * 100).toFixed(1)}%`);
    assert.equal(r.unique, r.men,
      `expected unique slots for ${r.men} men, actual ${r.unique}`);
  }
});

test('square move then about-face: no snap, footprint stays square', async () => {
  // Real square: lineInfRed (the mirror let legionary form square,
  // which its formation list does not allow).
  const r = await lab({ defKey: 'lineInfRed', formation: 'square' }, (u, T, h) => {
    T.orders.orderMove(u, 160, -35, Math.PI, 0, true);
    let last = u.facing, maxStep = 0, arrived = null;
    for (let t = 0; t < 90; t += .25) {
      h.step(.25);
      maxStep = Math.max(maxStep, Math.abs(h.angDiff(u.facing, last))); last = u.facing;
      if (!u.hasDest && arrived === null) arrived = t + .25;
      if (arrived !== null && Math.abs(h.angDiff(u.facing, Math.PI)) < .01 && t > arrived + 14) break;
    }
    const xs = u.men.filter(m => m.alive).map(m => m.x);
    const zs = u.men.filter(m => m.alive).map(m => m.z);
    return { arrived, facingErr: Math.abs(h.angDiff(u.facing, Math.PI)), maxStep,
      extX: Math.max(...xs) - Math.min(...xs), extZ: Math.max(...zs) - Math.min(...zs),
      slotErr95: h.slotErr95() };
  });
  console.log(`[square] arrived=${r.arrived}s facingErr=${r.facingErr.toFixed(3)} maxStep/0.25s=${r.maxStep.toFixed(3)} extent=${r.extX.toFixed(1)}x${r.extZ.toFixed(1)} slotErr95=${r.slotErr95.toFixed(2)}`);
  assert.ok(r.arrived !== null, 'expected square to arrive, actual still moving at 90 s');
  assert.ok(r.facingErr < .05,
    `expected square completed about-face (err <0.05 rad), actual ${r.facingErr.toFixed(3)}`);
  assert.ok(r.maxStep < .25,
    `expected square facing never snapped (step <0.25 rad per 0.25 s), actual ${r.maxStep.toFixed(3)}`);
  assert.ok(Math.abs(r.extX - r.extZ) < 2.5,
    `expected footprint still square, actual ${r.extX.toFixed(1)}x${r.extZ.toFixed(1)} m`);
  assert.ok(r.slotErr95 <= .6,
    `expected men back on the ring (slot err95 <=0.6 m), actual ${r.slotErr95.toFixed(2)} m`);
});

test('narrow gap: a wide regiment folds through the siege gate and reforms after', async () => {
  const r = await app.eval(async () => {
    await window.__game.startScenario('siege', 'a', 11);
    const G = window.T.G;
    // Everyone else off the field, so the sim only carries this
    // regiment (a full siege battle at 0.5 s steps is slow).
    let keptEnemy = false;
    G.units.forEach((x) => {
      x.fireAtWill = false;
      if (x.side !== 'a' && !keptEnemy) { keptEnemy = true; x.x = -200; x.z = -165; x.morale = 90; }
      else x.state = 'destroyed';
    });
    const u = G.units.find(x => x.side === 'a' && !x.def.mounted &&
      !x.def.artillery && !x.def.general);
    Object.assign(u, { x: 0, z: 80, facing: 0, width: 30, run: true, formation: 'line', state: 'steady', morale: 90 });
    u.slotsCache = null; u.slotsKey = '';
    const slots = window.T.units.formationSlots(u);
    u.men.forEach((m, i) => {
      const s = slots[i] || { x: 0, z: 0 };
      m.slotX = s.x; m.slotZ = s.z; m.slotIdx = i;
      const w = window.T.units.slotWorld(u, s);
      m.x = w.x; m.z = w.z;
    });
    window.T.orders.orderMove(u, 0, -80, null, 0, true);
    let arrived = null, maxGapX = 0, path = 0, px = u.x, pz = u.z;
    for (let t = 0; t < 180; t += .5) {
      window.__game.chargeLabStep(.5);
      path += Math.hypot(u.x - px, u.z - pz); px = u.x; pz = u.z;
      for (const m of u.men)
        if (m.alive && Math.abs(m.z) < 10) maxGapX = Math.max(maxGapX, Math.abs(m.x));
      if (!u.hasDest && arrived === null) arrived = t + .5;
      if (arrived !== null && t > arrived + 6) break;
    }
    const sl = window.T.units.formationSlots(u);
    const errs = u.men.filter(m => m.alive).map(m => {
      const w = window.T.units.slotWorld(u, sl[m.slotIdx] || { x: 0, z: 0 });
      return Math.hypot(m.x - w.x, m.z - w.z);
    }).sort((a, b) => a - b);
    return { arrived, maxGapX, eff: path / 160, x: u.x, z: u.z,
      maxXAfter: Math.max(...u.men.filter(m => m.alive).map(m => Math.abs(m.x - u.x))),
      slotErr95: errs[Math.floor(.95 * errs.length)] };
  });
  console.log(`[gap] arrived=${r.arrived}s eff=${r.eff.toFixed(3)} max|x|inGate=${r.maxGapX.toFixed(1)} reformMax|x|=${r.maxXAfter.toFixed(1)} slotErr95=${r.slotErr95.toFixed(2)} end=(${r.x.toFixed(0)},${r.z.toFixed(0)})`);
  assert.ok(r.arrived !== null && r.arrived < 120,
    `expected threaded the gate and arrived in <120 s, actual ${r.arrived}s`);
  assert.ok(r.maxGapX <= 9.5,
    `expected men folded inside the gate lane (max |x| <=9.5 m), actual ${r.maxGapX.toFixed(1)} m`);
  assert.ok(r.eff <= 1.1,
    `expected centre path efficiency <=1.1, actual ${r.eff.toFixed(3)}`);
  assert.ok(r.maxXAfter > 12,
    `expected reformed to full width after the gate (max |x-centre| >12 m), actual ${r.maxXAfter.toFixed(1)} m`);
  assert.ok(r.slotErr95 <= .5,
    `expected dressed wide again (slot err95 <=0.5 m), actual ${r.slotErr95.toFixed(2)} m`);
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

test('ordered moves across headings and formations arrive dressed on the ordered heading', async () => {
  // Same five def/formation cases as the mirror version; headings
  // chosen so the 55 m move stays in bounds and clear of the lab
  // defender. Initial facing is 1.2 rad off the heading.
  const cases = [
    // defKey, formation, heading, startX, startZ, run
    ['legionary', 'line', 0, 160, 60, false],
    ['legionary', 'column', 1.31, 100, 60, true],
    ['knight', 'line', -1.58, 160, 0, false],
    ['lineInfRed', 'line', 0.92, 100, 60, true],
    ['wallachianArcher', 'loose', 1.52, 100, 0, false],
  ];
  for (const [defKey, formation, heading, sx, sz, run] of cases) {
    const r = await lab({ defKey, formation, x: sx, z: sz, facing: heading + 1.2, run },
      (u, T, h) => {
        const heading = u.facing - 1.2;
        const dx = u.x + Math.sin(heading) * 55;
        const dz = u.z - Math.cos(heading) * 55;
        T.orders.orderMove(u, dx, dz, heading, 0, true);
        let path = 0, px = u.x, pz = u.z, arrived = null;
        for (let t = 0; t < 90; t += .25) {
          h.step(.25);
          path += Math.hypot(u.x - px, u.z - pz); px = u.x; pz = u.z;
          if (!u.hasDest && arrived === null) arrived = t + .25;
          if (arrived !== null && t > arrived + 6) break;
        }
        return { arrived, eff: path / 55,
          headErr: Math.abs(h.angDiff(u.facing, heading)), slotErr95: h.slotErr95() };
      });
    console.log(`[seeded] ${defKey}/${formation} heading=${heading} eff=${r.eff.toFixed(3)} arrived=${r.arrived}s headErr=${r.headErr.toFixed(3)} slotErr95=${r.slotErr95.toFixed(2)}`);
    assert.ok(r.arrived !== null, `expected ${defKey} to arrive, actual still moving at 90 s`);
    assert.ok(r.eff <= 1.12,
      `expected ${defKey} efficiency <=1.12, actual ${r.eff.toFixed(3)}`);
    assert.ok(r.headErr < .08,
      `expected ${defKey} final heading dressed (err <0.08 rad), actual ${r.headErr.toFixed(3)}`);
    assert.ok(r.slotErr95 <= .55,
      `expected ${defKey} men dressed (slot err95 <=0.55 m), actual ${r.slotErr95.toFixed(2)} m`);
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
