#!/usr/bin/env node
// Terrain Lane G perf probe (TERRAIN_PARITY_SPEC s5/s6.13): per-battle
// bake time + worst cross-map A* time, node-pure (no browser), so the
// numbers are CPU-only and repeatable. Bakes exactly what
// bakeCurrentTerrain() bakes in game (same macro height, zones, river,
// road, features, weather, default woods species), min of 3 runs.
// A* routes: both diagonals + both long axes, foot width 40 and
// mounted width 24; worst wall time + expansions reported.
//
// Headless VM numbers are labelled as such: the s5 device budget
// (bake <150ms, A* 2ms/frame queue) is gated on Ian's iPhone 17 /
// MacBook 16 retest, not here. This script flags regressions and
// order-of-magnitude device risk (bake >1s, A* spikes).
//
// Perf lane update: bake uses the prepared macro closure exactly as
// terrain.ts analyticGroundH does in game; A* column also reports
// sim ticks to resolve the worst route through the path queue at
// PATH_BUDGET_PER_TICK expansions/tick (the frame cost is the budget,
// ~2-3.4ms VM CPU, not the synchronous total).
//
// Run: node scripts/qa-terrain-perf.mjs
import { bakeTerrainField } from '../src/terrain-field.ts';
import { prepareMacroHeight } from '../src/heightmap.ts';
import { terrainHeight } from '../src/ballistics.ts';
import { resolveWoods } from '../src/woods.ts';
import {
  createPathJob, findPath, PATH_BUDGET_PER_TICK, prebuildPathGrids,
} from '../src/pathfind.ts';
import { ALL_SCENARIOS } from '../tests/data-helper.mjs';
import { SIEGE, customBattleScenario } from '../src/data/custom.ts';

const ROUTES = [
  [-200, -140, 200, 140], [200, -140, -200, 140],
  [0, -150, 0, 150], [-220, 0, 220, 0],
];

function bakeScenario(sc) {
  const withWoods = (list) => (list ?? []).map(f => f.kind === 'woods' && !f.woods
    ? { ...f, woods: { species: resolveWoods(undefined, sc.id).species } } : f);
  return bakeTerrainField({
    id: sc.id,
    heightAt: prepareMacroHeight({
      id: sc.id, kind: sc.terrainKind, zones: sc.zones, river: sc.river,
      fallback: (fx, fz) => terrainHeight(fx, fz, sc.terrain),
    }),
    zones: withWoods(sc.zones), river: sc.river, road: sc.road,
    features: withWoods(sc.features), weather: sc.weather,
  });
}

console.log(`loadavg at start: ${(await import('node:os')).loadavg().map(v => v.toFixed(1)).join(' ')}`);
console.log('battle            bakeMs(min/med)  astarWorstMs  expansions  queueTicks  gridKB');
let worstBake = 0, worstAstar = 0;
for (const sc of [...ALL_SCENARIOS, SIEGE, customBattleScenario(1, 2, false, 1)]) {
  const times = [];
  let field = null;
  for (let i = 0; i < 3; i++) { field = bakeScenario(sc); times.push(field.bakeMs); }
  times.sort((a, b) => a - b);
  prebuildPathGrids(field); // as battle load does; grid build not in A* time
  let astarMs = 0, expansions = 0, queueTicks = 0;
  for (const [ax, az, bx, bz] of ROUTES) {
    for (const [cls, width] of [['foot', 40], ['mounted', 24]]) {
      const t0 = performance.now();
      const r = findPath(field, ax, az, bx, bz, { cls, width });
      const ms = performance.now() - t0;
      if (ms > astarMs) { astarMs = ms; expansions = r.expansions; }
      const job = createPathJob(field, ax, az, bx, bz, { cls, width });
      let ticks = 0;
      while (!job.done && ticks < 1000) { job.step(PATH_BUDGET_PER_TICK); ticks++; }
      if (ticks > queueTicks) queueTicks = ticks;
    }
  }
  // 11 Float32 grids + 4 moveCost grids + 2 Uint8 grids (terrain-field.ts)
  const gridKB = Math.round((field.height.byteLength * 15 + field.surface.byteLength * 2) / 1024);
  worstBake = Math.max(worstBake, times[0]);
  worstAstar = Math.max(worstAstar, astarMs);
  console.log(
    `${sc.id.padEnd(18)}${times[0].toFixed(0).padStart(6)}/${times[1].toFixed(0).padEnd(6)}` +
    `${astarMs.toFixed(1).padStart(12)}${String(expansions).padStart(12)}` +
    `${String(queueTicks).padStart(12)}${String(gridKB).padStart(8)}`);
}
console.log(`worst bake (min-of-3) ${worstBake.toFixed(0)}ms; worst A* ${worstAstar.toFixed(1)}ms (headless VM, CPU only)`);
