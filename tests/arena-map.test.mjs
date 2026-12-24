// Test arena + map format v1 (lane R): any two defs instant 1v1 on
// flat/hill/woods/wall, map JSON roundtrip + invalid-map rejection,
// authored height reaching the ground math, deployment-zone spawns.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ARENA_TERRAINS, arenaDefSummary, arenaMap, arenaOptsFromParams,
  arenaParams, arenaScenario, arenaSpawns, normalizeArenaOpts,
} from '../src/data/arena.ts';
import {
  mapFromScenario, parseMap, scenarioFromMap, serializeMap, validateMap,
} from '../src/data/map-format.ts';
import { UNITS } from '../src/data/units/index.ts';
import { macroHeight, profileHeight } from '../src/heightmap.ts';
import { SIEGE, customBattleScenario } from '../src/data/custom.ts';
import { ALL_SCENARIOS } from './data-helper.mjs';

test('arena: every unit def can field side A and side B', () => {
  const keys = Object.keys(UNITS);
  assert.ok(keys.length >= 100, `${keys.length} defs`);
  for (const key of keys) {
    for (const opts of [{ a: key }, { b: key }]) {
      const { scenario } = arenaScenario(opts);
      assert.equal(scenario.units.length, 2);
      const spawn = scenario.units.find(u => u.def === key);
      assert.ok(spawn, `${key} spawn present`);
      assert.ok(UNITS[key].formations.includes(spawn.formation),
        `${key} formation ${spawn.formation} legal`);
      assert.ok(Number.isFinite(spawn.x) && Number.isFinite(spawn.z));
    }
  }
  console.log(`[arena] ${keys.length} defs fieldable on both sides`);
});

test('arena: presets flat/hill/woods/wall are valid maps with zones', () => {
  for (const terrain of ARENA_TERRAINS) {
    const map = arenaMap(terrain, 100);
    const v = validateMap(map, UNITS);
    assert.deepEqual(v.errors, [], `${terrain}: ${v.errors.join('; ')}`);
    assert.equal(map.deploymentZones.length, 2);
    const { scenario } = arenaScenario({ terrain });
    assert.equal(scenario.id, 'arena');
    assert.ok(scenario.heightProfile, `${terrain} carries authored height`);
    assert.equal(scenario.objective.type, 'rout');
    const [a, b] = scenario.units;
    assert.equal(a.side, 'a'); assert.equal(b.side, 'b');
    assert.ok(a.z > 0 && b.z < 0, `${terrain}: a south, b north`);
    assert.ok(Math.abs(a.facing) < 0.01, 'a faces north');
    assert.ok(Math.abs(Math.abs(b.facing) - Math.PI) < 0.01, 'b faces south');
  }
  // preset-specific ground truth
  const flat = arenaMap('flat');
  assert.equal(profileHeight(30, 40, flat.height), 0, 'flat is flat');
  const hill = arenaMap('hill', 100);
  assert.ok(profileHeight(0, -50, hill.height)
    > profileHeight(0, 50, hill.height) + 5, 'hill crest under B');
  const woods = arenaMap('woods');
  assert.ok(woods.features.some(f => f.kind === 'woods' && f.woods.species));
  assert.ok(woods.zones.some(z => z.kind === 'woods'));
  const wall = arenaMap('wall');
  assert.equal(wall.features.filter(f => f.kind === 'wall').length, 2);
  assert.ok(wall.features.some(f => f.kind === 'gate'));
});

test('arena: side/plan/formation/scale/seed normalization', () => {
  const play = arenaScenario({ a: 'knight', b: 'longbowman', side: 'b',
    formA: 'wedge', formB: 'square', scale: 2, seed: 7 });
  assert.equal(play.opts.formA, 'wedge');
  assert.equal(play.opts.formB, 'line', 'illegal formation falls back');
  assert.equal(play.scenario.units[0].plan, 'advance', 'AI side advances');
  assert.equal(play.scenario.units[1].plan, 'hold', 'player side holds');
  assert.equal(play.scenario.units[0].scale, 2);
  const watch = arenaScenario({ side: 'ai' });
  assert.ok(watch.scenario.units.every(u => u.plan === 'advance'));
  const junk = normalizeArenaOpts({ a: 'nope', b: '', terrain: 'lava',
    seed: NaN, separation: 9999, scale: 0 });
  assert.equal(junk.a, 'legionary'); assert.equal(junk.terrain, 'flat');
  assert.equal(junk.separation, 240); assert.equal(junk.scale, 0.25);
  const gen = arenaScenario({ a: 'romanGeneral' });
  assert.equal(gen.scenario.units[0].tag, 'general');
  assert.match(arenaDefSummary('legionary'), /men, morale/);
});

test('arena: debug URL params roundtrip, absent = null', () => {
  assert.equal(arenaOptsFromParams(new URLSearchParams('?test')), null);
  const opts = arenaOptsFromParams(new URLSearchParams(
    '?arena&a=knight&b=schiltronSpearman&formA=wedge&terrain=wall&seed=42&sep=80&side=b'));
  assert.equal(opts.a, 'knight'); assert.equal(opts.terrain, 'wall');
  assert.equal(opts.seed, 42); assert.equal(opts.separation, 80);
  assert.equal(opts.side, 'b'); assert.equal(opts.formA, 'wedge');
  const again = arenaOptsFromParams(
    new URLSearchParams(arenaParams(opts).slice(1)));
  assert.deepEqual(
    { a: again.a, b: again.b, terrain: again.terrain, seed: again.seed,
      separation: again.separation, side: again.side, formA: again.formA },
    { a: 'knight', b: 'schiltronSpearman', terrain: 'wall', seed: 42,
      separation: 80, side: 'b', formA: 'wedge' });
  const ai = arenaOptsFromParams(new URLSearchParams('?arena&ai=1'));
  assert.equal(ai.side, 'ai');
});

test('map: preset + custom map JSON roundtrip is stable', () => {
  for (const terrain of ARENA_TERRAINS) {
    const map = arenaMap(terrain, 90);
    const parsed = parseMap(serializeMap(map), UNITS);
    assert.deepEqual(parsed, map, `${terrain} roundtrip`);
    assert.equal(serializeMap(parsed), serializeMap(map));
  }
  const custom = arenaMap('woods', 120);
  custom.id = 'my-map-1'; custom.title = 'My Map';
  custom.height.hills.push([40, -20, 5, 40]);
  custom.features.push({ kind: 'fence', x: -30, z: 10, w: 50, d: 2, rot: 0.3 });
  custom.river = [{ x1: -220, z1: 0, x2: 220, z2: 6, width: 11, depth: 1.4 }];
  custom.road = [{ x1: 0, z1: 160, x2: 0, z2: -160, cls: 'road', width: 8 }];
  custom.units = [{ def: 'knight', side: 'a', x: 0, z: 60, facing: 0,
    formation: 'wedge', plan: 'advance' }];
  const parsed = parseMap(serializeMap(custom), UNITS);
  assert.deepEqual(parsed, custom);
  const sc = scenarioFromMap(parsed);
  assert.equal(sc.units.length, 1);
  assert.deepEqual(sc.heightProfile, custom.height);
  assert.deepEqual(sc.deploymentZones, custom.deploymentZones);
  // arena on imported map: authored units replaced, zones used
  const arena = arenaScenario({ map: parsed, a: 'falxman', b: 'legionary' });
  assert.equal(arena.scenario.id, 'my-map-1');
  assert.deepEqual(arena.scenario.units.map(u => u.def),
    ['falxman', 'legionary']);
  assert.equal(arena.scenario.units[0].z,
    custom.deploymentZones[0].z);
});

test('map: exporting live scenarios yields valid maps', () => {
  for (const sc of [SIEGE, customBattleScenario(1, 0, false, 1),
                    ...ALL_SCENARIOS]) {
    const map = mapFromScenario(sc);
    const v = validateMap(map, UNITS);
    assert.deepEqual(v.errors, [], `${sc.id}: ${v.errors.join('; ')}`);
    assert.equal(map.units.length, sc.units.length);
    const back = scenarioFromMap(parseMap(serializeMap(map), UNITS));
    assert.equal(back.id, sc.id);
    assert.equal(back.units.length, sc.units.length);
    // JSON compare: authored -0 (flipNS) roundtrips to 0
    assert.equal(JSON.stringify(back.features), JSON.stringify(sc.features));
  }
  console.log(`[map] ${ALL_SCENARIOS.length + 2} scenarios export valid maps`);
});

test('map: invalid maps rejected with paths, all errors at once', () => {
  const good = arenaMap('flat');
  const cases = [
    ['not json at all', /does not parse/],
    [JSON.stringify({ ...good, format: 'other' }), /\$\.format/],
    [JSON.stringify({ ...good, version: 99 }), /\$\.version/],
    [JSON.stringify({ ...good, id: 'Bad Id!' }), /\$\.id/],
    [JSON.stringify({ ...good, weather: 'hail' }), /\$\.weather/],
    [JSON.stringify({ ...good, height: { slopeZ: 9, hills: [[0, 0, 5, 0]] } }),
      /\$\.height\.slopeZ/],
    [JSON.stringify({ ...good, features: [{ kind: 'castle', x: 0, z: 0, w: 10, d: 10 }] }),
      /features\[0\]\.kind/],
    [JSON.stringify({ ...good, features: [{ kind: 'wall', x: 9999, z: 0, w: 10, d: 5 }] }),
      /features\[0\]\.x/],
    [JSON.stringify({ ...good,
      zones: [{ x: 0, z: 0, r: 40, kind: 'woods', woods: { species: 'bamboo' } }] }),
      /species/],
    [JSON.stringify({ ...good,
      deploymentZones: [{ side: 'a', x: 0, z: 50, w: 100, d: 40 }] }),
      /no zone for side "b"/],
    [JSON.stringify({ ...good, objective: { type: 'capture', textA: 'x', textB: 'y' } }),
      /capture needs x\/z/],
    [JSON.stringify({ ...good,
      units: [{ def: 'dragon', side: 'a', x: 0, z: 0, facing: 0 }] }),
      /unknown unit def/],
    [JSON.stringify({ ...good,
      units: [{ def: 'knight', side: 'a', x: 0, z: 0, facing: 0, formation: 'blob' }] }),
      /formation/],
    [JSON.stringify({ ...good, factions: { a: good.factions.a,
      b: { ...good.factions.b, color: -1 } } }), /factions\.b\.color/],
  ];
  for (const [json, re] of cases)
    assert.throws(() => parseMap(json, UNITS), re, String(re));
  // multiple problems reported together, validateMap never throws
  const v = validateMap({ format: 'x', version: 2 }, UNITS);
  assert.equal(v.ok, false);
  assert.ok(v.errors.length >= 5, v.errors.join('; '));
  assert.equal(validateMap(null).ok, false);
  assert.equal(validateMap([1, 2]).ok, false);
  // unknown keys warn, do not fail
  const w = validateMap({ ...good, futureField: 1 }, UNITS);
  assert.equal(w.ok, true);
  assert.ok(w.warnings.some(x => x.includes('futureField')));
});

test('map: authored height drives macroHeight (arena ground is real)', () => {
  const hill = arenaMap('hill', 100);
  const h = (x, z) => macroHeight(x, z,
    { id: 'arena', kind: 'fields', profile: hill.height });
  assert.ok(h(0, -50) > h(0, 50) + 5, 'B crest above A in ground math');
  const flat = arenaMap('flat');
  assert.ok(macroHeight(80, -70,
    { id: 'arena', kind: 'fields', profile: flat.height }) === 0);
  // without the profile the same id falls back to procedural ground -
  // the profile is what makes imported maps reproducible
  const fallback = macroHeight(0, -50,
    { id: 'arena', kind: 'fields', fallback: () => 3 });
  assert.equal(fallback, 3);
  // spawns sit in their deployment zones
  const spawns = arenaSpawns(normalizeArenaOpts({}), hill);
  for (const s of spawns) {
    const dz = hill.deploymentZones.find(z => z.side === s.side);
    assert.ok(Math.abs(s.x - dz.x) <= dz.w / 2
      && Math.abs(s.z - dz.z) <= dz.d / 2);
  }
});
