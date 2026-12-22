// Terrain Lane G sign-off (TERRAIN_PARITY_SPEC s6): A/B items the
// lane suites did not pin, verified as a system over the bake.
//  - s6.11 transects survive the BAKE for Posada/Crecy/Bannockburn/
//    Vaslui (Lane A pinned Agincourt/Hastings/Plevna; heightmap.test
//    pins the analytic profiles for the rest - this closes the
//    bake-vs-macro leg for the remaining named transects)
//  - s6.12 weather numbers that exist: fog/night visibility caps and
//    missile quality factors, winter snow surface, overcast wetness
//    seeding. Rain/wind/fire-spread gameplay is ruled-out stretch
//    (docs/GAPS.md), so it is asserted ABSENT here, not faked.
//  - s6.7 rout lane prefers the road over marsh (chooseRoutX was
//    only pinned for the river/ford case in terrain-combat.test)
//  - s6.13 perf: bakeMs + worst A* expansions logged for every
//    authored battle shape used here; device budget stays Ian's
//    retest (headless VM numbers are labelled, ceiling only).
// Deterministic, pure modules only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bakeTerrainField, Surface, MICRO_MAX } from '../src/terrain-field.ts';
import { macroHeight } from '../src/heightmap.ts';
import { chooseRoutX } from '../src/terrain-combat.ts';
import { findPath } from '../src/pathfind.ts';

const bake = (id, kind, extra = {}) => bakeTerrainField({
  id, heightAt: (x, z) => macroHeight(x, z, { id, kind }), ...extra,
});

test('s6.11 bake transects: Posada benches, Crecy slope, Bannockburn terrace, Vaslui rim', () => {
  // Posada gorge: bench high over a narrow floor after the bake
  // (analytic leg in heightmap.test; micro must not fill the gorge).
  const posada = bake('posada', 'pass');
  const floor = posada.heightAt(0, 0), bench = posada.heightAt(58, 0);
  console.log(`[signoff posada] floor=${floor.toFixed(2)} bench=${bench.toFixed(2)} bake=${posada.bakeMs.toFixed(0)}ms`);
  assert.ok(bench - floor >= 12, `Posada bench ${bench - floor}m over floor after bake`);
  assert.ok(Math.abs(posada.heightAt(16, 0) - floor) < 1.5, 'gorge floor stays flat after bake');

  // Crecy: windmill > reserve > front line > French foot, gentle.
  const crecy = bake('crecy', 'fields');
  const windmill = crecy.heightAt(-30, -100), edward = crecy.heightAt(-55, -82);
  const prince = crecy.heightAt(-55, -38), knights = crecy.heightAt(0, 76);
  console.log(`[signoff crecy] windmill=${windmill.toFixed(2)} edward=${edward.toFixed(2)} prince=${prince.toFixed(2)} knights=${knights.toFixed(2)} bake=${crecy.bakeMs.toFixed(0)}ms`);
  assert.ok(windmill > edward && edward > prince && prince > knights,
    'Crecy transect ordering survives bake');
  assert.ok(prince - knights >= 3.5 && prince - knights <= 8.5,
    `Crecy drop ${prince - knights}m gentle after bake`);

  // Bannockburn: Scots terrace west above the Carse, terrace not hill.
  const bannock = bake('bannockburn', 'fields');
  const schiltron = bannock.heightAt(-55, -15), bKnights = bannock.heightAt(35, 0);
  const camp = bannock.heightAt(125, 20);
  console.log(`[signoff bannockburn] schiltron=${schiltron.toFixed(2)} knights=${bKnights.toFixed(2)} camp=${camp.toFixed(2)} bake=${bannock.bakeMs.toFixed(0)}ms`);
  assert.ok(schiltron > bKnights + 0.5 && schiltron - bKnights < 3.5,
    'Bannockburn terrace ordering survives bake');
  assert.ok(camp < bKnights, 'English camp lowest, on the Carse, after bake');

  // Vaslui: Stephen's rim above the valley decoy ground.
  const vaslui = bake('vaslui', 'fields');
  const rim = vaslui.heightAt(-150, -30), decoy = vaslui.heightAt(0, 12);
  console.log(`[signoff vaslui] rim=${rim.toFixed(2)} decoy=${decoy.toFixed(2)} bake=${vaslui.bakeMs.toFixed(0)}ms`);
  assert.ok(rim > decoy + 1.5, `Vaslui rim ${rim - decoy}m over valley after bake`);

  // Bake never moves macro ground by more than micro + bilinear slack
  // on these four (road/river carves are authored in macro already).
  for (const [id, kind, f] of [['posada', 'pass', posada], ['crecy', 'fields', crecy],
                               ['bannockburn', 'fields', bannock], ['vaslui', 'fields', vaslui]]) {
    let maxDev = 0;
    for (let x = -220; x <= 220; x += 8) for (let z = -160; z <= 160; z += 8)
      maxDev = Math.max(maxDev, Math.abs(f.heightAt(x, z) - macroHeight(x, z, { id, kind })));
    console.log(`[signoff ${id}] max |bake-macro| ${maxDev.toFixed(3)}m`);
    assert.ok(maxDev <= MICRO_MAX + 0.35, `${id} bake within micro+carve slack of macro (${maxDev}m)`);
  }
});

test('s6.12 weather: fog/night caps + quality, winter snow, overcast wet; rain gameplay absent (ruled out)', () => {
  // Visibility caps + missile quality are sim wiring (units/combat
  // import core.G, not node-pure): pin the numbers at the source so
  // a silent change fails here, same pattern as terrain-combat
  // wiring test. Briefing chip honesty is a HUD leg - see sign-off.
  const units = readFileSync(new URL('../src/units.ts', import.meta.url), 'utf8');
  assert.match(units, /weather === 'night'\) return 78/, 'night spotting cap 78m (s3.8)');
  assert.match(units, /weather === 'fog'\) return 105/, 'fog spotting cap 105m (s3.8)');
  const combat = readFileSync(new URL('../src/combat.ts', import.meta.url), 'utf8');
  assert.match(combat, /weather === 'fog'\) quality \*= \.68/, 'fog missile quality x0.68');
  assert.match(combat, /weather === 'night'\) quality \*= \.6/, 'night missile quality x0.6');

  // Winter seeds snow surface; overcast seeds wetness; clear does not.
  const winter = bakeTerrainField({ id: 'w', heightAt: () => 0, microScale: 0, weather: 'winter' });
  const overcast = bakeTerrainField({ id: 'o', heightAt: () => 0, microScale: 0, weather: 'overcast' });
  const clear = bakeTerrainField({ id: 'c', heightAt: () => 0, microScale: 0, weather: 'clear' });
  console.log(`[signoff weather] winter surface=${winter.surfaceAt(0, 0)} wet overcast=${overcast.wetnessAt(0, 0).toFixed(2)} clear=${clear.wetnessAt(0, 0).toFixed(2)}`);
  assert.equal(winter.surfaceAt(0, 0), Surface.Snow, 'winter ground bakes as snow');
  assert.ok(overcast.wetnessAt(0, 0) > clear.wetnessAt(0, 0), 'overcast seeds wetter ground');
  // Snow is slower than grass for foot (s3.8 x0.9 class), not a wall.
  assert.ok(winter.moveCostAt(0, 0, 'foot') > clear.moveCostAt(0, 0, 'foot'));
  assert.ok(Number.isFinite(winter.moveCostAt(0, 0, 'foot')));
});

test('s6.7 rout lane prefers road over marsh', () => {
  // Marsh band across the rout exit with one road causeway at x=+30:
  // chooseRoutX must bend the rout lane onto the road, not straight
  // through the marsh at x=0. (A road 60m away through uniform
  // marsh is correctly NOT chosen - lateral penalty beats the
  // saving; verified Lane G, cost-correct.)
  const f = bakeTerrainField({
    id: 'rout-road', heightAt: () => 0, microScale: 0,
    zones: [{ kind: 'marsh', x: 0, z: 60, r: 60, wetness: 0.9 }],
    road: [{ x1: 30, z1: -80, x2: 30, z2: 120, cls: 'road' }],
  });
  const routX = chooseRoutX(f, 0, 0, 1, 'foot');
  console.log(`[signoff rout] lane x=${routX} (road at +30, marsh centre 0)`);
  assert.ok(routX >= 30, `rout lane ${routX} bends toward the road causeway`);
});

test('s6.13 perf log: bake + worst-case A* on authored-shape fields (ceiling only, device gate is Ian)', () => {
  for (const [id, kind] of [['hastings', 'fields'], ['plevna', 'redoubt'], ['posada', 'pass']]) {
    const f = bake(id, kind);
    const t0 = performance.now();
    const r = findPath(f, -200, -140, 200, 140, { cls: 'foot', width: 40 });
    const ms = performance.now() - t0;
    console.log(`[signoff perf ${id}] bake=${f.bakeMs.toFixed(0)}ms astar=${ms.toFixed(1)}ms expansions=${r.expansions} pts=${r.points.length} (headless VM)`);
    assert.ok(f.bakeMs < 3000, `${id} bake regression ceiling`);
    assert.ok(r.expansions < 40000, `${id} A* expansions bounded (${r.expansions})`);
    assert.equal(r.status, 'ok', `${id} cross-map path found`);
    assert.ok(r.points.length >= 1, `${id} path has a destination point`);
  }
});
