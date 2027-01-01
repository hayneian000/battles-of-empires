// Pathfinding walking suite (#74, second group): fence / hedge /
// stakes / woods / river ford + bridge / gate open + closed / wall
// breached while walking / starting touching an obstacle / ordered
// inside one / friendly regiment in the way, each for line infantry,
// column, cavalry and guns where it makes sense. First group (wall /
// building / corner / pocket / closed / gap) is
// tests/pathfinding-suite.test.mjs; this file also carries the #106
// reviewer gap there (a time limit on "told at once").
//
// Same lab and rules as the first group: each test builds its own
// tiny map in the real game (debug.ts startPathLab, flat open ground
// plus only the obstacle it is about, dummy enemy far away, AI
// parked, nobody fires), one real orderMove at run speed, fixed seed
// 74, sampled every fixed tick. Every test checks: arrives or is
// told at once it cannot (route lands within 20 ticks = 1s, and an
// unreachable dest says why and stops at the offered nearest ground);
// planned route never crosses a standing solid; no soldier ever
// inside a standing solid; centre never still > 5s; walked <= 1.3x
// the best geometric route (straight through passable ground, via
// the ford/bridge, or visibility graph round the solids - computed
// here, independent of the game's planner); no men lost; 10s after
// arriving every man <= 1m from his slot. Situation extras: crossing
// cases really cross the feature (centre inside it, slowed), river
// cases never put a man in deep water, gate/breach cases respect
// what is standing, friendly cases bend round the friend without
// shoving him. A failure prints the map, route, where it stopped
// and why.
//
// Cases that fail today are NOT in this suite and the rules are not
// loosened for them; they are listed with numbers in
// docs/changelog/tests-pathfinding-suite-2.md and on issue #74.
// Headlines (Jan 1 2027): a closed gate in a long wall is planned
// through, the regiment halts at the gate face 50m short and loses
// 11 of 64 men; a breach opened while walking is never used, and a
// sealed wall with a 20m breach already in it still reads
// unreachable; a deep river with no crossing is routed round its
// end off the field instead of refused; cavalry/guns at fords and
// bridges leave men 43-55m from their slots.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';

let app;
before(async () => { app = await openApp(); });
after(async () => { await closeApp(app); });

const W = (x, z, w, d) => ({ kind: 'wall', x, z, w, d, label: 'Wall' });
const B = (x, z, w, d) => ({ kind: 'building', x, z, w, d, label: 'Building' });
const F = (kind, x, z, w, d, extra = {}) => ({ kind, x, z, w, d, ...extra });
const SOLIDS = ['wall', 'building', 'tower', 'tent', 'supply', 'gate'];
const GATE_WALL = [W(-54, 0, 92, 5),
  F('gate', 0, 0, 16, 6, { label: 'Gate' }), W(54, 0, 92, 5)];
const WOODS = [F('woods', 0, 0, 60, 40)];
const WOODS_ZONE = [{ x: 0, z: 0, r: 32, kind: 'woods' }];
/** Deep river across the whole field; optional ford reach in the
 *  middle (x -14..14). The only way over is the ford or a bridge. */
const river = (ford) => [
  { x1: -220, z1: 0, x2: -14, z2: 0, width: 18, depth: 1.8, depth2: 1.8, name: 'Test River' },
  ...(ford ? [{ x1: -14, z1: 0, x2: 14, z2: 0, width: 18, depth: 0.45, depth2: 0.45, ford: true, name: 'Test River' }] : []),
  { x1: 14, z1: 0, x2: 220, z2: 0, width: 18, depth: 1.8, depth2: 1.8, name: 'Test River' },
];
const BRIDGE = [F('bridge', 0, 0, 14, 34,
  { capacity: 6, deckH: 1.7, hp: 450, label: 'Bridge' })];

// Line infantry 25.5m wide, cavalry 28.9m, guns 29.9m, column 4.3m
// (measured in-game, first group). maxCrossSpeed is the centre's mean
// speed while inside the named feature: crossing must slow it well
// under its open-ground pace (line ~2.9, cavalry ~10, guns ~1.4 m/s).
const CASES = [
  // ---- fence: passable, slows the crossing (all four formations)
  { name: 'fence: line crosses a 60m fence, slowed',
    features: [F('fence', 0, 0, 60, 2, { label: 'Fence' })],
    start: [0, 45], dest: [0, -45], centreIn: 0, maxCrossSpeed: 2.0 },
  { name: 'fence: column crosses, slowed',
    formation: 'column', features: [F('fence', 0, 0, 60, 2)],
    start: [0, 45], dest: [0, -45], centreIn: 0, maxCrossSpeed: 2.2 },
  { name: 'fence: cavalry crosses, slowed',
    unit: 'heavyCavRed', features: [F('fence', 0, 0, 60, 2)],
    start: [0, 45], dest: [0, -45], centreIn: 0, maxCrossSpeed: 7 },
  { name: 'fence: guns cross, slowed',
    unit: 'artilleryRed', features: [F('fence', 0, 0, 60, 2)],
    start: [0, 45], dest: [0, -45], centreIn: 0, maxCrossSpeed: 1.0 },
  // ---- hedge: passable bank, slow + disordered; gap is the lane
  { name: 'hedge: line through a 60m hedge, told it is slow',
    features: [F('hedge', 0, 0, 60, 5, { label: 'Hedge' })],
    start: [0, 45], dest: [0, -45], centreIn: 0, maxCrossSpeed: 1.8,
    reasonMatch: /through hedge/i },
  { name: 'hedge: column through, slowed',
    formation: 'column', features: [F('hedge', 0, 0, 60, 5)],
    start: [0, 45], dest: [0, -45], centreIn: 0, maxCrossSpeed: 2.0,
    reasonMatch: /through hedge/i },
  { name: 'hedge: cavalry through a long hedge, slowed',
    unit: 'heavyCavRed', features: [F('hedge', 0, 0, 160, 5)],
    start: [0, 45], dest: [0, -45], centreIn: 0, maxCrossSpeed: 4,
    reasonMatch: /through hedge/i },
  { name: 'hedge: guns through a long hedge, slowed',
    unit: 'artilleryRed', features: [F('hedge', 0, 0, 160, 5)],
    start: [0, 45], dest: [0, -45], centreIn: 0, maxCrossSpeed: 0.6,
    reasonMatch: /through hedge/i },
  { name: 'hedge: cavalry uses the 24m gap, centre never in the bank',
    unit: 'heavyCavRed',
    features: [F('hedge', -40, 0, 56, 5), F('hedge', 40, 0, 56, 5)],
    start: [0, 45], dest: [0, -45], centreOut: [0, 1], crossAbsMax: 12 },
  // ---- stakes: passable, slows the crossing
  { name: 'stakes: line crosses a 60m stake line, slowed',
    features: [F('stakes', 0, 0, 60, 4, { label: 'Stakes' })],
    start: [0, 45], dest: [0, -45], centreIn: 0, maxCrossSpeed: 2.0 },
  { name: 'stakes: column crosses, slowed',
    formation: 'column', features: [F('stakes', 0, 0, 60, 4)],
    start: [0, 45], dest: [0, -45], centreIn: 0, maxCrossSpeed: 2.2 },
  { name: 'stakes: cavalry crosses, slowed',
    unit: 'heavyCavRed', features: [F('stakes', 0, 0, 60, 4)],
    start: [0, 45], dest: [0, -45], centreIn: 0, maxCrossSpeed: 7 },
  { name: 'stakes: guns cross, slowed',
    unit: 'artilleryRed', features: [F('stakes', 0, 0, 60, 4)],
    start: [0, 45], dest: [0, -45], centreIn: 0, maxCrossSpeed: 1.0 },
  // ---- woods: foot goes through, mounted/guns bend round the edge
  { name: 'woods: line through 60x40 woods, told it is slow',
    features: WOODS, zones: WOODS_ZONE, start: [0, 55], dest: [0, -55],
    centreIn: 0, maxCrossSpeed: 2.6, reasonMatch: /through woods/i },
  { name: 'woods: column through, slowed',
    formation: 'column', features: WOODS, zones: WOODS_ZONE,
    start: [0, 55], dest: [0, -55], centreIn: 0, maxCrossSpeed: 2.8,
    reasonMatch: /through woods/i },
  { name: 'woods: cavalry bends round the edge',
    unit: 'heavyCavRed', features: WOODS, zones: WOODS_ZONE,
    start: [0, 55], dest: [0, -55], routeAbsXMin: 30 },
  { name: 'woods: guns bend round the edge',
    unit: 'artilleryRed', features: WOODS, zones: WOODS_ZONE,
    start: [0, 55], dest: [0, -55], routeAbsXMin: 30 },
  // ---- river: ford and bridge are the only ways over deep water
  { name: 'river ford: line detours to the ford, no man in deep water',
    river: river(true), start: [45, 45], dest: [45, -45],
    bestVia: [0, 0], crossAbsMax: 14, riverCase: true,
    reasonMatch: /river crossing/i },
  { name: 'river ford: column detours to the ford',
    formation: 'column', river: river(true),
    start: [45, 45], dest: [45, -45], bestVia: [0, 0], crossAbsMax: 14,
    riverCase: true, reasonMatch: /river crossing/i },
  { name: 'river ford: guns straight over the ford',
    unit: 'artilleryRed', river: river(true),
    start: [0, 45], dest: [0, -45], crossAbsMax: 14, riverCase: true,
    reasonMatch: /river crossing/i },
  { name: 'river bridge: line detours to the bridge and columns over',
    river: river(false), features: BRIDGE, start: [45, 45], dest: [45, -45],
    bestVia: [0, 0], crossAbsMax: 7, centreIn: 0, riverCase: true,
    expectNarrowed: true },
  { name: 'river bridge: column detours to the bridge',
    formation: 'column', river: river(false), features: BRIDGE,
    start: [30, 45], dest: [30, -45], bestVia: [0, 0], crossAbsMax: 7,
    centreIn: 0, riverCase: true },
  { name: 'river bridge: cavalry straight over, columns through',
    unit: 'heavyCavRed', river: river(false), features: BRIDGE,
    start: [0, 45], dest: [0, -45], crossAbsMax: 7, centreIn: 0,
    riverCase: true, expectNarrowed: true },
  // ---- gate: closed is gone round, open (destroyed) is gone through
  { name: 'gate closed: line goes round the wall, gate untouched',
    features: [W(-24, 0, 32, 5),
      F('gate', 0, 0, 16, 6, { label: 'Gate' }), W(24, 0, 32, 5)],
    start: [0, 60], dest: [0, -60], bestSolids: true,
    crossAbsMin: 40, routeAbsXMin: 40, gateIntact: 1 },
  { name: 'gate open: line columns through the smashed gate',
    features: GATE_WALL, preDestroy: [1], start: [0, 45], dest: [0, -45],
    crossAbsMax: 8, centreIn: 1, expectNarrowed: true },
  { name: 'gate open: column straight through',
    formation: 'column', features: GATE_WALL, preDestroy: [1],
    start: [0, 45], dest: [0, -45], crossAbsMax: 8, centreIn: 1 },
  { name: 'gate open: cavalry columns through',
    unit: 'heavyCavRed', features: GATE_WALL, preDestroy: [1],
    start: [0, 45], dest: [0, -45], crossAbsMax: 8, centreIn: 1,
    expectNarrowed: true },
  // ---- breach while walking: still arrives, standing wall respected
  { name: 'breach: centre wall segment destroyed 3s into the march',
    features: [W(-13, 0, 14, 5), W(0, 0, 12, 5), W(13, 0, 14, 5)],
    breach: { index: 1, atTick: 60 }, start: [0, 45], dest: [0, -45],
    bestSolids: true, breached: 1 },
  { name: 'breach: column, segment destroyed 3s into the march',
    formation: 'column',
    features: [W(-13, 0, 14, 5), W(0, 0, 12, 5), W(13, 0, 14, 5)],
    breach: { index: 1, atTick: 60 }, start: [0, 45], dest: [0, -45],
    bestSolids: true, breached: 1 },
  // ---- starting beside/touching an obstacle
  { name: 'touching: line 7.5m from a wall face rounds the end',
    features: [W(0, 0, 40, 5)], start: [0, 10], dest: [0, -45],
    bestSolids: true },
  { name: 'touching: cavalry 7.5m from a wall face rounds the end',
    unit: 'heavyCavRed', features: [W(0, 0, 40, 5)],
    start: [0, 10], dest: [0, -45], bestSolids: true },
  { name: 'touching: line flank on a building face marches past it',
    features: [B(0, 0, 24, 16)], start: [25, 0], dest: [25, -50],
    bestSolids: true },
  // ---- ordered to a spot inside an obstacle
  { name: 'inside: ordered into a building, told at once, stops outside',
    features: [B(0, 0, 24, 16)], start: [0, 45], dest: [0, 0],
    expect: 'unreachable', bestSolids: true },
  { name: 'inside: ordered into a wall, told at once, stops outside',
    features: [W(0, 0, 60, 5)], start: [0, 45], dest: [0, 0],
    expect: 'unreachable', bestSolids: true },
  { name: 'inside: ordered into woods, arrives and forms up in them',
    features: WOODS, zones: WOODS_ZONE, start: [0, 55], dest: [0, 0],
    centreIn: 0, endInside: 0, reasonMatch: /through woods/i },
  // ---- friendly regiment standing in the way
  { name: 'friendly: line bends round a formed friend',
    friendly: { x: 0, z: 0, facing: 0 }, start: [0, 45], dest: [0, -45],
    friendCase: true },
  { name: 'friendly: column bends round a formed friend',
    formation: 'column', friendly: { x: 0, z: 0, facing: 0 },
    start: [0, 45], dest: [0, -45], friendCase: true },
  { name: 'friendly: cavalry bends round a formed friend',
    unit: 'heavyCavRed', friendly: { x: 0, z: 0, facing: 0 },
    start: [0, 45], dest: [0, -45], friendCase: true },
  { name: 'friendly: guns bend round a formed friend',
    unit: 'artilleryRed', friendly: { x: 0, z: 0, facing: 0 },
    start: [0, 45], dest: [0, -45], friendCase: true },
];

/** Page-side walker: one order, sampled every fixed tick. */
const PAGE_WALK = `
var walkCase = async (c) => {
  await window.__game.startPathLab({ unit: c.unit, formation: c.formation,
    x: c.start[0], z: c.start[1], facing: 0,
    features: c.features || [], zones: c.zones || [],
    river: c.river, friendly: c.friendly, seed: 74 });
  const G = window.T.G; G.simming = true;
  const u = G.units[0];
  const friend = c.friendly ? G.units[1] : null;
  const destroy = (i) => { const f = G.features[i];
    if (f) { f.destroyed = true; if (f.group) f.group.visible = false; } };
  for (const i of (c.preDestroy || [])) destroy(i);
  const depthIn = (f, x, z) => {
    let dx = x - f.x, dz = z - f.z; const r = f.rot || 0;
    if (r) { const co = Math.cos(r), si = Math.sin(r);
      const lx = dx * co + dz * si, lz = -dx * si + dz * co; dx = lx; dz = lz; }
    return Math.min(f.w / 2 - Math.abs(dx), f.d / 2 - Math.abs(dz));
  };
  const SOLIDS = ['wall','building','tower','tent','supply','gate'];
  const menInStandingSolid = () => { let n = 0, dep = -99;
    for (const m of u.men) if (m.alive)
      for (let i = 0; i < (c.features || []).length; i++) {
        const f = c.features[i];
        if (!SOLIDS.includes(f.kind) || G.features[i].destroyed) continue;
        const d = depthIn(f, m.x, m.z);
        if (d > 0) { n++; dep = Math.max(dep, d); break; } }
    return [n, dep]; };
  const initInside = menInStandingSolid()[0];
  window.T.orders.orderMove(u, c.dest[0], c.dest[1], null, 0, true);
  u.run = true;
  let route = null, status = null, reason = '', narrowed = false;
  let destOffered = null, toldTick = null;
  let centrePath = 0, px = u.x, pz = u.z, prevX = u.x, prevZ = u.z;
  let still = 0, maxStill = 0, arrivedAt = null;
  let solidTicks = 0, maxSolid = 0, maxDepth = -99;
  let crossX = null, minFriend = 1e9, deepTicks = 0, maxDeepMen = 0, wetTicks = 0;
  const centreTicks = {}, speedSum = {}, speedN = {};
  let breachDone = false, tick = 0;
  for (; tick < 20 * 300; tick++) {
    if (c.breach && !breachDone && tick >= c.breach.atTick) {
      destroy(c.breach.index); breachDone = true; }
    window.T.sim.stepFixed(1, null, { snapshot: false });
    const lp = window.T.orders.lastPathFor(u);
    if (lp && !lp.result.provisional && !route) {
      route = lp.result.points.map(p => [p.x, p.z]);
      status = lp.result.status; reason = lp.result.reason;
      narrowed = lp.result.narrowed;
      destOffered = [lp.result.destination.x, lp.result.destination.z];
      toldTick = tick + 1;
    }
    const d = Math.hypot(u.x - px, u.z - pz);
    centrePath += d;
    if (arrivedAt === null) {
      if (d / 0.05 < 0.1) { still += 0.05; maxStill = Math.max(maxStill, still); }
      else still = 0;
      if (!u.hasDest && tick > 5) arrivedAt = (tick + 1) * 0.05;
    }
    if (crossX === null && prevZ > 0 && u.z <= 0)
      crossX = prevX + (u.x - prevX) * (prevZ / (prevZ - u.z));
    prevX = u.x; prevZ = u.z; px = u.x; pz = u.z;
    const [sn, sd] = menInStandingSolid();
    if (sn) { solidTicks++; maxSolid = Math.max(maxSolid, sn);
      maxDepth = Math.max(maxDepth, sd); }
    for (let i = 0; i < (c.features || []).length; i++) {
      if (depthIn(c.features[i], u.x, u.z) > 0) {
        centreTicks[i] = (centreTicks[i] || 0) + 1;
        if (arrivedAt === null) {
          speedSum[i] = (speedSum[i] || 0) + d / 0.05;
          speedN[i] = (speedN[i] || 0) + 1; } } }
    if (c.riverCase) {
      let deep = 0, wet = 0;
      for (const m of u.men) if (m.alive) {
        const s = window.T.terrain.terrainAt(m.x, m.z);
        if (s.waterDepth > 1.1 && s.surfaceName !== 'bridgeDeck') deep++;
        if (s.waterDepth > 0.05) wet++; }
      if (deep) { deepTicks++; maxDeepMen = Math.max(maxDeepMen, deep); }
      if (wet) wetTicks++;
    }
    if (friend)
      minFriend = Math.min(minFriend, Math.hypot(u.x - friend.x, u.z - friend.z));
    if (arrivedAt !== null && (tick + 1) * 0.05 >= arrivedAt + 10) { tick++; break; }
  }
  const slots = window.T.units.formationSlots(u);
  let maxSlotErr = 0;
  for (const m of u.men) {
    if (!m.alive) continue;
    const w = window.T.units.slotWorld(u,
      slots[m.slotIdx] || { x: m.slotX || 0, z: m.slotZ || 0 });
    maxSlotErr = Math.max(maxSlotErr, Math.hypot(m.x - w.x, m.z - w.z));
  }
  const avgSpeed = {};
  for (const k in speedN) avgSpeed[k] = speedSum[k] / speedN[k];
  return { width: window.T.units.unitWidth(u),
    menAlive: u.men.filter(m => m.alive).length, menTotal: u.men.length,
    status, reason, narrowed, route, destOffered, toldTick, initInside,
    arrivedAt, simSeconds: tick * 0.05, centrePath, end: [u.x, u.z],
    maxStill, solidTicks, maxSolid, maxDepth, maxSlotErr, crossX,
    centreTicks, avgSpeed, deepTicks, maxDeepMen, wetTicks,
    minFriend: friend ? minFriend : null,
    friendEnd: friend ? [friend.x, friend.z] : null,
    feats: G.features.map(f => ({ kind: f.def.kind, hp: f.hp,
      destroyed: f.destroyed })),
    order: u.order, hasDest: u.hasDest };
};
`;

// ---------------------------------------------------------- geometry
const rectOf = (f, pad = 0) =>
  [f.x - f.w / 2 - pad, f.x + f.w / 2 + pad, f.z - f.d / 2 - pad, f.z + f.d / 2 + pad];
function segHitsRect(a, b, r) {
  let t0 = 0, t1 = 1;
  const dx = b[0] - a[0], dz = b[1] - a[1];
  for (const [p, q] of [[-dx, a[0] - r[0]], [dx, r[1] - a[0]],
      [-dz, a[1] - r[2]], [dz, r[3] - a[1]]]) {
    if (Math.abs(p) < 1e-9) { if (q <= 0) return false; }
    else {
      const t = q / p;
      if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; }
      else { if (t < t0) return false; if (t < t1) t1 = t; }
    }
  }
  return t1 - t0 > 1e-6;
}
/** Best geometric centre route round the solid rects (corners
 *  inflated 1.5m), independent of the game's planner. */
function bestRoundSolids(start, dest, features, pad = 1.5) {
  const rects = features.filter(f => SOLIDS.includes(f.kind))
    .map(f => rectOf(f, pad));
  const pts = [start, dest];
  for (const r of rects)
    for (const x of [r[0], r[1]]) for (const z of [r[2], r[3]]) pts.push([x, z]);
  const n = pts.length;
  const dist = Array(n).fill(Infinity), done = Array(n).fill(false);
  dist[0] = 0;
  for (let k = 0; k < n; k++) {
    let u = -1, bd = Infinity;
    for (let i = 0; i < n; i++) if (!done[i] && dist[i] < bd) { bd = dist[i]; u = i; }
    if (u < 0) break;
    done[u] = true;
    for (let v = 0; v < n; v++) {
      if (v === u || done[v]) continue;
      if (rects.some(r => segHitsRect(pts[u], pts[v],
        [r[0] + 0.05, r[1] - 0.05, r[2] + 0.05, r[3] - 0.05]))) continue;
      const d = dist[u] + Math.hypot(pts[u][0] - pts[v][0], pts[u][1] - pts[v][1]);
      if (d < dist[v]) dist[v] = d;
    }
  }
  return dist[1];
}
function bestRoute(c, r) {
  const dest = r.destOffered ?? c.dest;
  if (c.bestVia)
    return Math.hypot(c.start[0] - c.bestVia[0], c.start[1] - c.bestVia[1])
      + Math.hypot(dest[0] - c.bestVia[0], dest[1] - c.bestVia[1]);
  if (c.bestSolids) return bestRoundSolids(c.start, dest, c.features || []);
  return Math.hypot(c.start[0] - dest[0], c.start[1] - dest[1]);
}
function asciiMap(c, r) {
  const feats = c.features || [];
  const xs = [c.start[0], c.dest[0], r.end[0],
    ...feats.flatMap(f => [f.x - f.w / 2, f.x + f.w / 2])];
  const zs = [c.start[1], c.dest[1], r.end[1],
    ...feats.flatMap(f => [f.z - f.d / 2, f.z + f.d / 2])];
  const cell = 4;
  const x0 = Math.floor((Math.min(...xs) - 8) / cell) * cell;
  const x1 = Math.ceil((Math.max(...xs) + 8) / cell) * cell;
  const z0 = Math.floor((Math.min(...zs) - 8) / cell) * cell;
  const z1 = Math.ceil((Math.max(...zs) + 8) / cell) * cell;
  const routePts = [c.start, ...(r.route || [])];
  const nearRoute = (x, z) => {
    for (let i = 1; i < routePts.length; i++) {
      const [ax, az] = routePts[i - 1], [bx, bz] = routePts[i];
      const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
      const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / L2));
      if (Math.hypot(x - (ax + dx * t), z - (az + dz * t)) < cell * 0.6) return true;
    }
    return false;
  };
  const rows = [];
  for (let z = z0; z <= z1; z += cell) {
    let row = '';
    for (let x = x0; x <= x1; x += cell) {
      const solid = feats.some(f => SOLIDS.includes(f.kind)
        && Math.abs(x - f.x) <= f.w / 2 && Math.abs(z - f.z) <= f.d / 2);
      const soft = feats.some(f => !SOLIDS.includes(f.kind)
        && Math.abs(x - f.x) <= f.w / 2 && Math.abs(z - f.z) <= f.d / 2);
      row += solid ? '#' : soft ? '~'
        : Math.hypot(x - c.start[0], z - c.start[1]) < cell ? 'S'
        : Math.hypot(x - c.dest[0], z - c.dest[1]) < cell ? 'D'
        : Math.hypot(x - r.end[0], z - r.end[1]) < cell ? 'E'
        : nearRoute(x, z) ? '*' : '.';
    }
    rows.push(row);
  }
  return rows.join('\n');
}

function checkWalking(c, r) {
  const best = bestRoute(c, r);
  const ratio = r.centrePath / best;
  const endErr = Math.hypot(r.end[0] - c.dest[0], r.end[1] - c.dest[1]);
  const offeredErr = r.destOffered
    ? Math.hypot(r.end[0] - r.destOffered[0], r.end[1] - r.destOffered[1])
    : Infinity;
  const diag = `\nmap (# solid, ~ passable, * route, S start, D dest, E stopped):\n`
    + `${asciiMap(c, r)}\n`
    + `route=${JSON.stringify((r.route || []).map(p => p.map(v => Math.round(v))))} `
    + `status=${r.status} narrowed=${r.narrowed} reason="${r.reason}" toldTick=${r.toldTick}\n`
    + `stopped at (${r.end.map(v => v.toFixed(1)).join(',')}), `
    + `dest (${c.dest.join(',')}) err=${endErr.toFixed(1)}m, `
    + `offered=${JSON.stringify(r.destOffered)} err=${offeredErr.toFixed(1)}m, `
    + `arrivedAt=${r.arrivedAt?.toFixed(1)}s order=${r.order} hasDest=${r.hasDest}\n`
    + `walked=${r.centrePath.toFixed(1)}m best=${best.toFixed(1)}m `
    + `ratio=${ratio.toFixed(3)} maxStill=${r.maxStill.toFixed(2)}s `
    + `solidTicks=${r.solidTicks} maxSolid=${r.maxSolid} `
    + `maxDepth=${r.maxDepth.toFixed(2)}m maxSlotErr=${r.maxSlotErr.toFixed(2)}m `
    + `crossX=${r.crossX?.toFixed(1)} centreTicks=${JSON.stringify(r.centreTicks)} `
    + `avgSpeed=${JSON.stringify(Object.fromEntries(
        Object.entries(r.avgSpeed).map(([k, v]) => [k, +v.toFixed(2)])))} `
    + `deepTicks=${r.deepTicks} wetTicks=${r.wetTicks} `
    + `minFriend=${r.minFriend?.toFixed(1)} width=${r.width.toFixed(1)}m `
    + `men=${r.menAlive}/${r.menTotal} feats=${JSON.stringify(r.feats)}`;
  console.log(`[path-suite-2] ${c.name}: walked=${r.centrePath.toFixed(1)}m `
    + `best=${best.toFixed(1)}m ratio=${ratio.toFixed(3)} `
    + `arrived=${r.arrivedAt?.toFixed(1)}s still=${r.maxStill.toFixed(2)}s `
    + `solidTicks=${r.solidTicks} slotErr=${r.maxSlotErr.toFixed(2)}m `
    + `toldTick=${r.toldTick} status=${r.status}${r.narrowed ? ' narrowed' : ''}`);

  assert.ok(r.route, `no planned route ever landed${diag}`);
  assert.ok(r.toldTick !== null && r.toldTick <= 20,
    `route must land at once (<=20 ticks = 1s), took ${r.toldTick}${diag}`);
  assert.equal(r.initInside, 0,
    `men start inside a standing solid${diag}`);
  if (c.expect === 'unreachable') {
    assert.equal(r.status, 'unreachable',
      `inside a solid must be told at once it cannot${diag}`);
    assert.match(r.reason, /no route/i, `unreachable must say why${diag}`);
    assert.ok(offeredErr <= 2.7,
      `must stop at the nearest reachable ground offered${diag}`);
  } else {
    assert.equal(r.status, 'ok', `route must be planned ok${diag}`);
    assert.ok(endErr <= 2.7,
      `must arrive (2.2m arrival radius + 0.5)${diag}`);
  }
  if (c.expectNarrowed !== undefined)
    assert.equal(r.narrowed, c.expectNarrowed,
      `narrowed flag must match the lane${diag}`);
  if (c.reasonMatch)
    assert.match(r.reason, c.reasonMatch,
      `plan must name the ground it crosses${diag}`);
  assert.ok(r.arrivedAt !== null && r.arrivedAt < 300,
    `never arrived within the 300s cap${diag}`);
  assert.equal(r.hasDest, false, `still has a destination after arrival${diag}`);
  assert.equal(r.menAlive, r.menTotal, `men lost on an empty map${diag}`);

  // Planned route never crosses a solid that was standing when it
  // was planned (pre-destroyed gate excluded; breach segment was
  // standing at plan time, so it counts).
  const pts = [c.start, ...r.route];
  (c.features || []).forEach((f, i) => {
    if (!SOLIDS.includes(f.kind) || (c.preDestroy || []).includes(i)) return;
    const rect = rectOf(f, -0.02);
    for (let k = 1; k < pts.length; k++)
      assert.ok(!segHitsRect(pts[k - 1], pts[k], rect),
        `planned route crosses ${f.kind} at (${f.x},${f.z}) ${f.w}x${f.d}${diag}`);
  });
  assert.equal(r.solidTicks, 0,
    `soldiers inside a standing solid on ${r.solidTicks} ticks `
    + `(max ${r.maxSolid} men, ${r.maxDepth.toFixed(2)}m deep)${diag}`);
  assert.ok(r.maxStill <= 5,
    `still for ${r.maxStill.toFixed(1)}s on the way (> 5s)${diag}`);
  assert.ok(ratio <= 1.3,
    `walked ${ratio.toFixed(2)}x the best route (> 1.3x)${diag}`);
  assert.ok(r.maxSlotErr <= 1,
    `10s after arriving a man is ${r.maxSlotErr.toFixed(1)}m from his slot `
    + `(not with his regiment)${diag}`);

  if (c.centreIn !== undefined) {
    assert.ok((r.centreTicks[c.centreIn] || 0) > 0,
      `centre never entered feature ${c.centreIn} - it did not cross it${diag}`);
    if (c.maxCrossSpeed !== undefined)
      assert.ok(r.avgSpeed[c.centreIn] < c.maxCrossSpeed,
        `crossing speed ${r.avgSpeed[c.centreIn]?.toFixed(2)}m/s is not slowed `
        + `(< ${c.maxCrossSpeed})${diag}`);
  }
  for (const i of c.centreOut || [])
    assert.equal(r.centreTicks[i] || 0, 0,
      `centre entered feature ${i} it should have used the gap past${diag}`);
  if (c.crossAbsMax !== undefined) {
    assert.ok(r.crossX !== null && Math.abs(r.crossX) <= c.crossAbsMax,
      `crossed z=0 at x=${r.crossX?.toFixed(1)}, outside the lane `
      + `(|x| <= ${c.crossAbsMax})${diag}`);
  }
  if (c.crossAbsMin !== undefined) {
    assert.ok(r.crossX !== null && Math.abs(r.crossX) >= c.crossAbsMin,
      `crossed z=0 at x=${r.crossX?.toFixed(1)}, through what is standing `
      + `(|x| >= ${c.crossAbsMin})${diag}`);
  }
  if (c.routeAbsXMin !== undefined)
    assert.ok(r.route.some(p => Math.abs(p[0]) >= c.routeAbsXMin),
      `planned route never bends round (|x| >= ${c.routeAbsXMin})${diag}`);
  if (c.riverCase) {
    assert.equal(r.deepTicks, 0,
      `men in deep water on ${r.deepTicks} ticks (max ${r.maxDeepMen})${diag}`);
    assert.ok(r.wetTicks > 0, `nobody got wet - it did not cross the river${diag}`);
  }
  if (c.gateIntact !== undefined) {
    const g = r.feats[c.gateIntact];
    assert.ok(g && !g.destroyed && g.hp >= 520,
      `closed gate was damaged/destroyed instead of gone round${diag}`);
  }
  if (c.breached !== undefined)
    assert.ok(r.feats[c.breached]?.destroyed,
      `breach segment was not destroyed during the march${diag}`);
  if (c.endInside !== undefined) {
    const f = c.features[c.endInside];
    assert.ok(Math.abs(r.end[0] - f.x) < f.w / 2
      && Math.abs(r.end[1] - f.z) < f.d / 2,
      `did not end inside feature ${c.endInside}${diag}`);
  }
  if (c.friendCase) {
    assert.ok(r.minFriend >= 4,
      `centres came within ${r.minFriend?.toFixed(1)}m - it marched `
      + `through the friend, not round him${diag}`);
    assert.ok(Math.abs(r.crossX) >= 3,
      `crossed the friend's line at x=${r.crossX?.toFixed(1)} - no bend${diag}`);
    const shoved = Math.hypot(r.friendEnd[0] - c.friendly.x,
      r.friendEnd[1] - c.friendly.z);
    assert.ok(shoved <= 2,
      `friend was shoved ${shoved.toFixed(1)}m from where he stood${diag}`);
  }
}

for (const c of CASES) {
  test(`pathfinding 2: ${c.name}`, async () => {
    const r = await app.eval(async (page, c2) => {
      eval(page);
      return walkCase(c2);
    }, PAGE_WALK, c);
    checkWalking(c, r);
    assert.deepEqual(app.errors, []);
  });
}
