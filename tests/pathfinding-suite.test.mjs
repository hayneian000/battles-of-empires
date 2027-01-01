// Pathfinding walking suite (#74, first group): wall / building /
// between buildings / corner / dead-end pocket / closed area / gap,
// for line infantry plus column, cavalry and guns samples.
//
// Each test builds its own tiny map in the real game (debug.ts
// startPathLab: billiard-flat open ground plus only the obstacle the
// test is about, one regiment, a dummy enemy parked in the far corner
// so the rout objective cannot end the battle, AI timers parked,
// nobody fires), gives one real orderMove, then walks it at the real
// fixed tick (1/20s, run speed - the game's default) sampling every
// tick. No copied steering, no historical map, no shared setup: a
// test passes alone, in any order, and twice in a row (fixed seed 74).
//
// Every walking test checks the #74 rules:
//  - arrives, or is told at once it cannot (unreachable + reason, and
//    it stops at the nearest reachable ground it was offered);
//  - the planned route never crosses something solid;
//  - no soldier is ever inside something solid (sampled every tick);
//  - the centre is never still for more than 5s on the way;
//  - it walks no more than 1.3x the best geometric route (visibility
//    graph round the solid rects, corners inflated 1.5m - computed
//    here, independent of the game's planner);
//  - 10s after arriving, every man is with his regiment (<=1m from
//    his slot; measured 0-0.28m in the passing cases).
// A failure prints the map (ASCII), the planned route, where the unit
// stopped and why (status/reason + every measured number).
//
// The closed-area "told at once" is timed: the routed result must
// land within 20 ticks (1s) of the order (#106 review gap; measured
// 12 ticks when the limit was added).
//
// Cases that fail today are NOT in this suite and the rules above are
// not loosened for them; they are listed with their numbers in
// docs/changelog/tests-pathfinding-suite.md and on issue #74, to be
// added as passing tests with their fixes. Headlines (Dec 31 2026):
// an 8m gap in long walls says "will column" then marches 206m round
// the end (2.29x best); flank men pass through a 30x20 building (up
// to 9.8m deep) and through a 60m wall's end (2.5m deep); a 20m gap
// between buildings (line is 25.5m wide) is refused and the regiment
// marches 1.76x best round the outside; guns clip every corner they
// round. Second PR (#74 rest): fence/hedge/stakes/woods/river/gate/
// breach/touching/inside/friendly, and the remaining formations.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';

let app;
before(async () => { app = await openApp(); });
after(async () => { await closeApp(app); });

const W = (x, z, w, d) => ({ kind: 'wall', x, z, w, d, label: 'Wall' });
const B = (x, z, w, d) => ({ kind: 'building', x, z, w, d, label: 'Building' });
const SOLIDS = ['wall', 'building', 'tower', 'tent', 'supply'];

// One case = one situation. Line infantry is 25.5m wide in line,
// heavy cavalry 28.9m, foot artillery 29.9m, line infantry in column
// 4.3m (measured in-game; asserted from the run, not assumed here).
const CASES = [
  { name: 'open ground: straight there (harness control)',
    features: [], start: [0, 40], dest: [0, -40] },
  { name: 'wall head-on: rounds the end of a 40m wall',
    features: [W(0, 0, 40, 5)], start: [0, 45], dest: [0, -45] },
  { name: 'wall off-centre: start and dest offset across a 60m wall',
    features: [W(0, 0, 60, 5)], start: [-18, 45], dest: [14, -45] },
  { name: 'wall foot: ordered to the foot of a 60m wall, stops there',
    features: [W(0, 0, 60, 5)], start: [0, 45], dest: [0, 9] },
  { name: 'building: rounds a 24x16 building',
    features: [B(0, 0, 24, 16)], start: [0, 45], dest: [0, -45] },
  { name: 'between buildings, wide enough: 34m gap, line is 25.5m',
    features: [B(-35, 0, 36, 20), B(35, 0, 36, 20)],
    start: [0, 45], dest: [0, -45] },
  { name: 'between buildings, too narrow: 8m gap, goes round',
    features: [B(-12, 0, 16, 12), B(12, 0, 16, 12)],
    start: [0, 45], dest: [0, -45] },
  { name: 'corner: rounds the tip of an L of two walls',
    features: [W(-25, 0, 90, 5), W(17.5, -25, 5, 55)],
    start: [-40, 45], dest: [45, -45] },
  { name: 'dead-end pocket: does not march into the U, goes round',
    features: [W(0, -20, 80, 5), W(-37.5, 5, 5, 55), W(37.5, 5, 5, 55)],
    start: [0, 60], dest: [0, -50] },
  { name: 'closed area: told at once it cannot, stops outside',
    features: [W(0, -25, 60, 5), W(0, 25, 60, 5),
      W(-27.5, 0, 5, 55), W(27.5, 0, 5, 55)],
    start: [0, 70], dest: [0, 0], expect: 'unreachable' },
  { name: 'gap wider than the line: 30m gap in long walls, straight',
    features: [W(-55, 0, 80, 5), W(55, 0, 80, 5)],
    start: [0, 45], dest: [0, -45] },
  { name: 'gap narrower than the line: 16m gap, columns through',
    features: [W(-48, 0, 80, 5), W(48, 0, 80, 5)],
    start: [0, 45], dest: [0, -45], expectNarrowed: true },
  { name: 'column: 8m gap in long walls, straight through',
    formation: 'column',
    features: [W(-44, 0, 80, 5), W(44, 0, 80, 5)],
    start: [0, 45], dest: [0, -45] },
  { name: 'cavalry: rounds a 24x16 building',
    unit: 'heavyCavRed',
    features: [B(0, 0, 24, 16)], start: [0, 45], dest: [0, -45] },
  { name: 'guns: 40m gap in long walls, straight through',
    unit: 'artilleryRed',
    features: [W(-60, 0, 80, 5), W(60, 0, 80, 5)],
    start: [0, 40], dest: [0, -40] },
];

/** Page-side walker: one order, sampled every fixed tick. Returns
 *  numbers only; every assertion (and the failure map) is node-side. */
const PAGE_WALK = `
var walkCase = async (c) => {
  await window.__game.startPathLab({ unit: c.unit, formation: c.formation,
    x: c.start[0], z: c.start[1], facing: 0,
    features: c.features, seed: 74 });
  const G = window.T.G; G.simming = true; // tests advance time
  const u = G.units[0];
  const solids = c.features.filter(f =>
    ['wall','building','tower','tent','supply'].includes(f.kind));
  const depth = (x, z) => solids.length ? Math.max(...solids.map(f => {
    let dx = x - f.x, dz = z - f.z; const r = f.rot || 0;
    if (r) { const co = Math.cos(r), si = Math.sin(r);
      const lx = dx * co + dz * si, lz = -dx * si + dz * co; dx = lx; dz = lz; }
    return Math.min(f.w / 2 - Math.abs(dx), f.d / 2 - Math.abs(dz));
  })) : -99;
  window.T.orders.orderMove(u, c.dest[0], c.dest[1], null, 0, true);
  u.run = true; // run is the game's default move speed
  let route = null, status = null, reason = '', narrowed = false;
  let destOffered = null, routeLen = null, toldTick = null;
  let centrePath = 0, px = u.x, pz = u.z;
  let still = 0, maxStill = 0, arrivedAt = null;
  let menInsideTicks = 0, maxMenInside = 0, maxDepth = -99;
  let tick = 0;
  for (; tick < 20 * 300; tick++) { // 300s sim cap; cases take 10-70s
    window.T.sim.stepFixed(1, null, { snapshot: false });
    const lp = window.T.orders.lastPathFor(u);
    if (lp && !lp.result.provisional && !route) {
      route = lp.result.points.map(p => [p.x, p.z]);
      status = lp.result.status; reason = lp.result.reason;
      narrowed = lp.result.narrowed; routeLen = lp.result.length;
      destOffered = [lp.result.destination.x, lp.result.destination.z];
      toldTick = tick + 1;
    }
    const d = Math.hypot(u.x - px, u.z - pz);
    centrePath += d; px = u.x; pz = u.z;
    if (arrivedAt === null) {
      if (d / 0.05 < 0.1) { still += 0.05; maxStill = Math.max(maxStill, still); }
      else still = 0;
      if (!u.hasDest && tick > 5) arrivedAt = (tick + 1) * 0.05;
    }
    let insideNow = 0;
    for (const m of u.men) if (m.alive) {
      const dep = depth(m.x, m.z);
      if (dep > 0) { insideNow++; maxDepth = Math.max(maxDepth, dep); }
    }
    if (insideNow) {
      menInsideTicks++;
      maxMenInside = Math.max(maxMenInside, insideNow);
    }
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
  return { width: window.T.units.unitWidth(u),
    menAlive: u.men.filter(m => m.alive).length, menTotal: u.men.length,
    status, reason, narrowed, route, routeLen, destOffered,
    arrivedAt, toldTick, simSeconds: tick * 0.05, centrePath,
    end: [u.x, u.z], maxStill, menInsideTicks, maxMenInside, maxDepth,
    maxSlotErr, order: u.order, hasDest: u.hasDest, winner: G.winner };
};
`;

// ---------------------------------------------------------- geometry
const rectOf = (f, pad = 0) =>
  [f.x - f.w / 2 - pad, f.x + f.w / 2 + pad, f.z - f.d / 2 - pad, f.z + f.d / 2 + pad];
/** Segment crosses the interior of rect [xmin,xmax,zmin,zmax]?
 *  Grazing a face does not count. */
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
/** Best geometric centre route: visibility graph round the solid
 *  rects with corners inflated 1.5m (a centre cannot hug the stone).
 *  Independent of the game's planner on purpose. */
function bestRoute(start, dest, features, pad = 1.5) {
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
      // Blocking rect shrunk a hair so grazing an inflated edge is legal.
      if (rects.some(r => segHitsRect(pts[u], pts[v],
        [r[0] + 0.05, r[1] - 0.05, r[2] + 0.05, r[3] - 0.05]))) continue;
      const d = dist[u] + Math.hypot(pts[u][0] - pts[v][0], pts[u][1] - pts[v][1]);
      if (d < dist[v]) dist[v] = d;
    }
  }
  return dist[1];
}
/** ASCII map for a failure: # solid, * planned route, S start,
 *  D ordered dest, E where the unit stopped. North (-z) is up. */
function asciiMap(c, r) {
  const xs = [c.start[0], c.dest[0], r.end[0],
    ...c.features.flatMap(f => [f.x - f.w / 2, f.x + f.w / 2])];
  const zs = [c.start[1], c.dest[1], r.end[1],
    ...c.features.flatMap(f => [f.z - f.d / 2, f.z + f.d / 2])];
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
      const solid = c.features.some(f => SOLIDS.includes(f.kind)
        && Math.abs(x - f.x) <= f.w / 2 && Math.abs(z - f.z) <= f.d / 2);
      row += solid ? '#'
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
  const best = bestRoute(c.start, r.destOffered ?? c.dest, c.features);
  const ratio = r.centrePath / best;
  const endErr = Math.hypot(r.end[0] - c.dest[0], r.end[1] - c.dest[1]);
  const offeredErr = r.destOffered
    ? Math.hypot(r.end[0] - r.destOffered[0], r.end[1] - r.destOffered[1])
    : Infinity;
  const diag = `\nmap (# solid, * route, S start, D dest, E stopped):\n`
    + `${asciiMap(c, r)}\n`
    + `route=${JSON.stringify((r.route || []).map(p => p.map(v => Math.round(v))))} `
    + `status=${r.status} narrowed=${r.narrowed} reason="${r.reason}" toldTick=${r.toldTick}\n`
    + `stopped at (${r.end.map(v => v.toFixed(1)).join(',')}), `
    + `dest (${c.dest.join(',')}) err=${endErr.toFixed(1)}m, `
    + `offered=${JSON.stringify(r.destOffered)} err=${offeredErr.toFixed(1)}m, `
    + `arrivedAt=${r.arrivedAt?.toFixed(1)}s order=${r.order} hasDest=${r.hasDest}\n`
    + `walked=${r.centrePath.toFixed(1)}m best=${best.toFixed(1)}m `
    + `ratio=${ratio.toFixed(3)} maxStill=${r.maxStill.toFixed(2)}s `
    + `menInsideTicks=${r.menInsideTicks} maxMenInside=${r.maxMenInside} `
    + `maxDepth=${r.maxDepth.toFixed(2)}m maxSlotErr=${r.maxSlotErr.toFixed(2)}m `
    + `width=${r.width.toFixed(1)}m men=${r.menAlive}/${r.menTotal}`;
  console.log(`[path-suite] ${c.name}: walked=${r.centrePath.toFixed(1)}m `
    + `best=${best.toFixed(1)}m ratio=${ratio.toFixed(3)} `
    + `arrived=${r.arrivedAt?.toFixed(1)}s still=${r.maxStill.toFixed(2)}s `
    + `insideTicks=${r.menInsideTicks} slotErr=${r.maxSlotErr.toFixed(2)}m `
    + `status=${r.status}${r.narrowed ? ' narrowed' : ''}`);

  assert.ok(r.route, `no planned route ever landed${diag}`);
  assert.ok(r.toldTick !== null && r.toldTick <= 20,
    `route must land at once (<=20 ticks = 1s), took ${r.toldTick}${diag}`);
  if (c.expect === 'unreachable') {
    assert.equal(r.status, 'unreachable',
      `closed dest must be told at once it cannot${diag}`);
    assert.match(r.reason, /no route/i,
      `unreachable must say why${diag}`);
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
  assert.ok(r.arrivedAt !== null && r.arrivedAt < 300,
    `never arrived within the 300s cap${diag}`);
  assert.equal(r.hasDest, false, `still has a destination after arrival${diag}`);
  assert.equal(r.menAlive, r.menTotal, `men lost on an empty map${diag}`);

  // Planned route never crosses something solid (grazing a face is ok).
  const pts = [c.start, ...r.route];
  for (const f of c.features.filter(f2 => SOLIDS.includes(f2.kind))) {
    const rect = rectOf(f, -0.02);
    for (let i = 1; i < pts.length; i++)
      assert.ok(!segHitsRect(pts[i - 1], pts[i], rect),
        `planned route crosses ${f.kind} at (${f.x},${f.z}) ${f.w}x${f.d}${diag}`);
  }
  assert.equal(r.menInsideTicks, 0,
    `soldiers inside something solid on ${r.menInsideTicks} ticks `
    + `(max ${r.maxMenInside} men, ${r.maxDepth.toFixed(2)}m deep)${diag}`);
  assert.ok(r.maxStill <= 5,
    `still for ${r.maxStill.toFixed(1)}s on the way (> 5s)${diag}`);
  assert.ok(ratio <= 1.3,
    `walked ${ratio.toFixed(2)}x the best route (> 1.3x)${diag}`);
  assert.ok(r.maxSlotErr <= 1,
    `10s after arriving a man is ${r.maxSlotErr.toFixed(1)}m from his slot `
    + `(not with his regiment)${diag}`);
}

for (const c of CASES) {
  test(`pathfinding: ${c.name}`, async () => {
    const r = await app.eval(async (page, c2) => {
      eval(page);
      return walkCase(c2);
    }, PAGE_WALK, c);
    checkWalking(c, r);
    assert.deepEqual(app.errors, []);
  });
}
