// Lane D (path-reload): pather routes around placed deployable works.
// The terrain bake predates deployment, so placed earthwork/gabion/
// cheval rects ride the order as PathOptions.works obstacles with a
// per-class climb cost (deployment-core pathCost). Pins:
//  - gap between works beats climbing (foot, horse, guns)
//  - unbroken long line is climbed, explained, never a wall
//  - cheval checks horse far more than foot; guns pay most
//  - destroyed works are rubble (straight line, no charge)
//  - thin cheval cannot be jumped by the 4m grid / string pull
//  - wide formation flank over a work is charged + explained
//  - direct order crosses straight and warns; preview = order
//  - chunked PathJob = synchronous findPath with works (determinism)
//  - rotated works, endpoint inside/behind own work still routes
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bakeTerrainField } from '../src/terrain-field.ts';
import {
  createPathJob, findPath, previewPath, segmentCost,
} from '../src/pathfind.ts';
import {
  DEPLOYABLES, deployablePathCost,
} from '../src/deployment-core.ts';

const flat = () => bakeTerrainField({
  id: 'pw', heightAt: () => 0, microScale: 0,
});
/** Placed work obstacle as orders.ts snapshots it. */
const work = (kind, x, z, w, cls, facing = 0, extra = {}) => ({
  x, z, hw: w / 2, hd: DEPLOYABLES[kind].depth / 2, facing,
  cost: deployablePathCost(kind, cls),
  label: DEPLOYABLES[kind].label.toLowerCase(), ...extra,
});
const routePts = (sx, sz, r) => [{ x: sx, z: sz }, ...r.points];
/** Sampled route points inside any work rect (pad 0 = true rect). */
function routeInsideWorks(sx, sz, r, works) {
  const pts = routePts(sx, sz, r);
  let inside = 0, total = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 1));
    for (let k = 0; k <= n; k++) {
      const x = a.x + (b.x - a.x) * k / n, z = a.z + (b.z - a.z) * k / n;
      total++;
      for (const w of works) {
        const dx = x - w.x, dz = z - w.z;
        const lat = dx * Math.cos(w.facing) + dz * Math.sin(w.facing);
        const dep = dx * Math.sin(w.facing) - dz * Math.cos(w.facing);
        if (Math.abs(lat) <= w.hw && Math.abs(dep) <= w.hd) { inside++; break; }
      }
    }
  }
  return { inside, total };
}
/** x where the route crosses z=0 (the works line). */
function crossX(sx, sz, r) {
  const pts = routePts(sx, sz, r);
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if ((a.z > 0) === (b.z > 0)) continue;
    return a.x + (b.x - a.x) * (a.z / (a.z - b.z));
  }
  return null;
}

test('pathCost table: climb dearer than crossing, guns/horse-check pinned', () => {
  for (const kind of ['earthwork', 'gabion', 'cheval']) {
    for (const cls of ['foot', 'mounted', 'artillery']) {
      const c = deployablePathCost(kind, cls);
      assert.ok(isFinite(c), `${kind}/${cls} finite - works never wall`);
      assert.ok(c > 1 / DEPLOYABLES[kind].crossing[cls],
        `${kind}/${cls} path cost ${c} includes disorder surcharge`);
      assert.ok(c > 2.5, `${kind}/${cls} dear enough to prefer a gap`);
    }
    assert.ok(deployablePathCost(kind, 'artillery')
      > deployablePathCost(kind, 'foot'), `${kind}: guns pay most`);
  }
  assert.ok(deployablePathCost('cheval', 'mounted')
    > deployablePathCost('earthwork', 'mounted') + 1,
    'cheval checks horse far more than earthwork');
  assert.equal(deployablePathCost('earthwork', 'foot', true), 1,
    'destroyed work is rubble');
  assert.equal(deployablePathCost('wall', 'foot'), 1, 'non-deployable: no charge');
  console.log('[path-works table] ' + ['earthwork', 'gabion', 'cheval'].map(k =>
    `${k} f${deployablePathCost(k, 'foot')}/m${deployablePathCost(k, 'mounted')}/a${deployablePathCost(k, 'artillery')}`).join(' '));
});

test('gap beats climb: two earthworks, foot routes through the gap', () => {
  const f = flat();
  // Works x -56..-12 and 12..56 at z=0: 24m gap at x=0. Start aligned
  // with the left work's centre, so straight = climb, gap = detour.
  const works = [work('earthwork', -34, 0, 44, 'foot'),
                 work('earthwork', 34, 0, 44, 'foot')];
  const r = findPath(f, -34, 45, -34, -45, { cls: 'foot', width: 16, works });
  console.log(`[path-works gap foot] len=${r.length.toFixed(0)} cost=${r.cost.toFixed(0)} worksM=${r.worksMetres.toFixed(1)} crossX=${crossX(-34, 45, r)?.toFixed(0)} "${r.tooltip}" pts=${JSON.stringify(r.points.map(p => [Math.round(p.x), Math.round(p.z)]))}`);
  assert.equal(r.status, 'ok');
  assert.ok(Math.abs(crossX(-34, 45, r)) < 12, 'crosses the line in the gap');
  assert.ok(r.worksMetres <= 2.5,
    `centre through gap, at most flank clips (${r.worksMetres.toFixed(1)}m)`);
  assert.equal(routeInsideWorks(-34, 45, r, works).inside, 0,
    'sampled route never inside a work rect (string pull held)');
  assert.match(r.reason, /around field works|flanks over earthwork/);
  assert.ok(r.cost < r.directCost, 'gap route beats climbing straight');
});

test('gap beats climb for guns and horse (gabion / cheval)', () => {
  const f = flat();
  const gabions = [work('gabion', -30, 0, 36, 'artillery'),
                   work('gabion', 30, 0, 36, 'artillery')];
  const guns = findPath(f, -30, 45, -30, -45,
    { cls: 'artillery', width: 20, works: gabions });
  console.log(`[path-works gap guns] len=${guns.length.toFixed(0)} cost=${guns.cost.toFixed(0)} worksM=${guns.worksMetres.toFixed(1)} crossX=${crossX(-28, 45, guns)?.toFixed(0)} "${guns.tooltip}"`);
  assert.ok(Math.abs(crossX(-30, 45, guns)) < 12, 'limbers use the gap');
  assert.ok(guns.worksMetres <= 2);

  const chevaux = [work('cheval', -30, 0, 36, 'mounted'),
                   work('cheval', 30, 0, 36, 'mounted')];
  const horse = findPath(f, -30, 45, -30, -45,
    { cls: 'mounted', width: 16, works: chevaux });
  console.log(`[path-works gap horse] len=${horse.length.toFixed(0)} cost=${horse.cost.toFixed(0)} worksM=${horse.worksMetres.toFixed(1)} crossX=${crossX(-28, 45, horse)?.toFixed(0)} "${horse.tooltip}"`);
  assert.ok(Math.abs(crossX(-30, 45, horse)) < 12,
    'horse does not charge the spiked beam when a gap is near');
  assert.ok(horse.worksMetres <= 2);
});

test('unbroken long line: foot climbs, explained, not unreachable', () => {
  const f = flat();
  // 120m of earthwork end to end; around-the-end is a gross detour.
  const works = [work('earthwork', -30, 0, 60, 'foot'),
                 work('earthwork', 30, 0, 60, 'foot')];
  const r = findPath(f, 0, 40, 0, -40, { cls: 'foot', width: 16, works });
  console.log(`[path-works climb foot] len=${r.length.toFixed(0)} cost=${r.cost.toFixed(0)} worksM=${r.worksMetres.toFixed(1)} label=${r.worksLabel} "${r.tooltip}"`);
  assert.equal(r.status, 'ok', 'climb, never a wall');
  assert.ok(r.worksMetres > 4, 'climb charged');
  assert.equal(r.worksLabel, 'earthwork');
  assert.match(r.reason, /over earthwork - climb, disordered/);
  assert.ok(r.length < 100, 'did not march around the far end');
  assert.deepEqual(r.destination, { x: 0, z: -40 });
});

test('cheval climb: horse pays far more than foot over the same line', () => {
  const f = flat();
  const line = cls => [work('cheval', -30, 0, 60, cls),
                       work('cheval', 30, 0, 60, cls)];
  const foot = findPath(f, 0, 40, 0, -40,
    { cls: 'foot', width: 16, works: line('foot') });
  const horse = findPath(f, 0, 40, 0, -40,
    { cls: 'mounted', width: 16, works: line('mounted') });
  console.log(`[path-works cheval climb] foot cost=${foot.cost.toFixed(0)} worksM=${foot.worksMetres.toFixed(1)}; horse cost=${horse.cost.toFixed(0)} worksM=${horse.worksMetres.toFixed(1)} len=${horse.length.toFixed(0)} "${horse.tooltip}"`);
  assert.equal(foot.status, 'ok');
  assert.equal(horse.status, 'ok', 'even horse climbs when there is no gap');
  assert.ok(horse.cost > foot.cost + 8,
    'spiked beam costs horse much more than foot');
  assert.match(horse.reason, /over cheval de frise/);
});

test('thin cheval cannot be jumped: segment chord + grid both charge', () => {
  const f = flat();
  const works = [work('cheval', 0, 0, 44, 'mounted')];
  // Direct segment straight over the 4m-deep beam.
  const seg = segmentCost(f, 0, 30, 0, -30, 'mounted', 4, undefined, 2,
    false, undefined);
  assert.equal(seg.worksMetres, 0, 'no works passed = no charge (baseline)');
  const segW = segmentCost(f, 0, 30, 0, -30, 'mounted', 4, undefined, 2,
    false, works);
  console.log(`[path-works segment chord] worksM=${segW.worksMetres.toFixed(1)} cost=${segW.cost.toFixed(0)} vs open ${seg.cost.toFixed(0)}`);
  assert.ok(segW.worksMetres > 4 && segW.worksMetres < 8,
    'analytic chord = beam depth + pad, not a sampled guess');
  assert.ok(segW.cost > seg.cost + 20, 'horse-over-cheval surcharge in segment cost');
  assert.equal(segW.worksLabel, 'cheval de frise');
  const r = findPath(f, 0, 30, 0, -30, { cls: 'mounted', width: 12, works });
  console.log(`[path-works thin cheval] len=${r.length.toFixed(0)} cost=${r.cost.toFixed(0)} direct=${r.directCost.toFixed(0)} worksM=${r.worksMetres.toFixed(1)} "${r.tooltip}"`);
  // Either around the end or over with the charge - never free through.
  assert.ok(r.worksMetres > 2 || r.length > 75,
    'route pays the beam or detours around its end');
  assert.ok(r.directCost > 60 + 15,
    `direct cost charges the chord (direct=${r.directCost.toFixed(0)} vs 60m open)`);
});

test('destroyed works are rubble: straight, uncharged', () => {
  const f = flat();
  const works = [work('earthwork', 0, 0, 52, 'foot', 0, { destroyed: true })];
  const r = findPath(f, 0, 45, 0, -45, { cls: 'foot', width: 16, works });
  console.log(`[path-works rubble] len=${r.length.toFixed(0)} cost=${r.cost.toFixed(0)} worksM=${r.worksMetres} pts=${r.points.length} "${r.tooltip}"`);
  assert.equal(r.points.length, 1, 'clean straight shortcut over rubble');
  assert.equal(r.worksMetres, 0);
  assert.equal(r.worksLabel, null);
});

test('wide formation: flank over a work is charged and explained', () => {
  const f = flat();
  // 14m gap, 44m-wide line: centre can thread it, flanks cannot.
  const works = [work('earthwork', -29, 0, 44, 'foot'),
                 work('earthwork', 29, 0, 44, 'foot')];
  const wide = findPath(f, 0, 45, 0, -45, { cls: 'foot', width: 44, works });
  console.log(`[path-works wide flank] len=${wide.length.toFixed(0)} cost=${wide.cost.toFixed(0)} worksM=${wide.worksMetres.toFixed(1)} narrowed=${wide.narrowed} "${wide.tooltip}"`);
  assert.equal(wide.status, 'ok');
  assert.ok(wide.worksMetres > 1 || wide.length > 110,
    'flanks over the works are charged, or the line marches around');
  assert.match(wide.reason, /earthwork|field works|column/,
    'never a silent clean route through a too-narrow gap');
});

test('direct order crosses straight and warns; preview = order', () => {
  const f = flat();
  const works = [work('earthwork', -34, 0, 44, 'foot'),
                 work('earthwork', 34, 0, 44, 'foot')];
  const d = findPath(f, -34, 45, -34, -45,
    { cls: 'foot', width: 16, works, direct: true });
  console.log(`[path-works direct] cost=${d.cost.toFixed(0)} worksM=${d.worksMetres.toFixed(1)} "${d.tooltip}"`);
  assert.equal(d.status, 'direct');
  assert.equal(d.points.length, 1, 'direct = straight, player control');
  assert.ok(d.worksMetres > 4);
  assert.match(d.reason, /direct - over earthwork/);
  const routed = findPath(f, -34, 45, -34, -45, { cls: 'foot', width: 16, works });
  const prev = previewPath(f, -34, 45, -34, -45, { cls: 'foot', width: 16, works });
  assert.ok(Math.abs(prev.cost - routed.cost) < 1e-6, 'preview = order search');
  assert.ok(d.cost > routed.cost, 'climbing direct costs more than the gap');
});

test('rotated work + endpoint behind own work still routes', () => {
  const f = flat();
  // Earthwork at 45 degrees across the direct line.
  const works = [work('earthwork', 0, 0, 52, 'foot', Math.PI / 4)];
  const r = findPath(f, -45, 45, 45, -45, { cls: 'foot', width: 16, works });
  console.log(`[path-works rotated] len=${r.length.toFixed(0)} cost=${r.cost.toFixed(0)} worksM=${r.worksMetres.toFixed(1)} "${r.tooltip}"`);
  assert.equal(r.status, 'ok');
  assert.ok(r.worksMetres > 2 || r.length > 140,
    'rotated rect charged or avoided, not phased through');
  // Defender tucked behind its own work, ordered just in front of it:
  // climbs its own parapet (short hop), does not detour or stall.
  const own = [work('earthwork', 0, -5.5, 26, 'foot')];
  const hop = findPath(f, 0, 0, 0, -22, { cls: 'foot', width: 16, works: own });
  console.log(`[path-works own-work hop] len=${hop.length.toFixed(0)} worksM=${hop.worksMetres.toFixed(1)} "${hop.tooltip}"`);
  assert.equal(hop.status, 'ok');
  assert.ok(hop.length < 30, 'short hop over own work');
  assert.deepEqual(hop.destination, { x: 0, z: -22 });
});

test('chunked job = synchronous result with works (determinism)', () => {
  const f = flat();
  const works = [work('earthwork', -30, 0, 44, 'artillery'),
                 work('gabion', 30, 0, 40, 'artillery')];
  const opts = { cls: 'artillery', width: 24, works };
  const sync = findPath(f, -60, 60, 40, -60, opts);
  const job = createPathJob(f, -60, 60, 40, -60, opts);
  let guard = 0;
  while (!job.done && guard++ < 10000) job.step(137);
  const chunked = job.result;
  console.log(`[path-works chunked] sync cost=${sync.cost.toFixed(2)} chunked=${chunked.cost.toFixed(2)} pts=${sync.points.length}/${chunked.points.length} exp=${sync.expansions}`);
  assert.deepEqual(chunked.points, sync.points);
  assert.ok(Math.abs(chunked.cost - sync.cost) < 1e-9);
  assert.equal(chunked.worksMetres, sync.worksMetres);
});

test('no works: unchanged open-ground behaviour, worksMetres 0', () => {
  const f = flat();
  const r = findPath(f, -100, 50, 100, -50, { cls: 'foot', width: 20 });
  assert.equal(r.points.length, 1);
  assert.equal(r.worksMetres, 0);
  assert.equal(r.worksLabel, null);
  assert.doesNotMatch(r.reason, /works/);
});

test('wiring pins: orders snapshots live works on every path site', () => {
  const orders = readFileSync(new URL('../src/orders.ts', import.meta.url), 'utf8');
  assert.match(orders, /function worksForPath\(cls: MoveClass\)/);
  assert.equal((orders.match(/works: worksForPath\(/g) || []).length, 3,
    'preview + repath + orderMove all pass placed works');
  assert.match(orders, /f\.destroyed \|\| !isDeployableKind\(f\.def\.kind\)/,
    'destroyed works drop out of the snapshot');
  const movement = readFileSync(new URL('../src/movement.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(movement, /path grid does not know placed works yet/,
    'named gap comment retired');
  const debug = readFileSync(new URL('../src/debug.ts', import.meta.url), 'utf8');
  assert.match(debug, /pathInfo:/, 'QA probe exposes routed path + works');
});
