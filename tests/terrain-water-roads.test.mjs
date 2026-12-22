// Terrain Lane D water/roads (TERRAIN_PARITY_SPEC s3.3/s3.4, s6.5-6.7):
// river meander/width/depth, ford vs wade vs deep (deep impassable
// except ford/bridge), banks + water level following terrain, bridge
// capacity/HP data, marsh polygon wetness gradient, road classes
// track/road/paved/causeway. A/B crossing speeds are integrated
// moveCost along a transect (time at unit speed), the same contract
// Lane E pathfinding will route on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bakeTerrainField, Surface, IMPASSABLE, waterClass, bridgeCostFactor,
  ROAD_CLASS, WATER_SPEED,
} from '../src/terrain-field.ts';
import { macroHeight } from '../src/heightmap.ts';
import { SCENARIOS, MEDIEVAL_SCENARIOS } from './data-helper.mjs';
import { SIEGE, customBattleScenario } from '../src/data/custom.ts';

const flat = (extra = {}) =>
  bakeTerrainField({ id: 'flat-d', heightAt: () => 0, microScale: 0, ...extra });

// Crossing time along a straight transect at unit base speed:
// integral of moveCost; Infinity if any cell is impassable.
function crossingTime(f, x1, z1, x2, z2, cls = 'foot') {
  const dist = Math.hypot(x2 - x1, z2 - z1), steps = Math.ceil(dist / 1);
  let t = 0;
  for (let i = 0; i <= steps; i++) {
    const c = f.moveCostAt(x1 + (x2 - x1) * i / steps,
      z1 + (z2 - z1) * i / steps, cls);
    if (!Number.isFinite(c)) return Infinity;
    t += c * dist / steps;
  }
  return t;
}

test('depth classes + speed tables match spec s3.3/s3.4', () => {
  assert.equal(waterClass(0.45), 'ford');
  assert.equal(waterClass(0.6), 'ford');
  assert.equal(waterClass(0.85), 'wade');
  assert.equal(waterClass(1.1), 'wade');
  assert.equal(waterClass(1.6), 'deep');
  assert.equal(WATER_SPEED.ford.foot, 0.45);
  assert.equal(WATER_SPEED.wade.artillery, 0, 'guns cannot wade');
  assert.equal(WATER_SPEED.deep.mounted, 0);
  assert.equal(ROAD_CLASS.track.speed, 1.1);
  assert.equal(ROAD_CLASS.road.speed, 1.2);
  assert.equal(ROAD_CLASS.paved.speed, 1.3);
  assert.ok(bridgeCostFactor(4) > bridgeCostFactor(6));
  assert.ok(bridgeCostFactor(6) > bridgeCostFactor(undefined));
  assert.equal(bridgeCostFactor(undefined), 1, 'legacy wide deck free');
});

test('A/B crossing: bridge < ford < wade, deep is a wall (s6.5)', () => {
  // One river, three reaches: wade west, deep centre with a ford
  // span, deep east with a bridge. Road runs to the ford.
  const f = flat({
    river: [
      { x1: -200, z1: 0, x2: -60, z2: 0, width: 12, depth: 0.85, current: 0.35 },
      { x1: -60, z1: 0, x2: -14, z2: 0, width: 14, depth: 1.7, current: 0.5 },
      { x1: -14, z1: 0, x2: 14, z2: 0, width: 14, depth: 0.45, ford: true, current: 0.3 },
      { x1: 14, z1: 0, x2: 200, z2: 0, width: 14, depth: 1.7, current: 0.5 },
    ],
    road: [{ x1: 0, z1: -80, x2: 0, z2: 80, cls: 'road', width: 8 }],
    features: [{ kind: 'bridge', x: 90, z: 0, w: 12, d: 30, capacity: 6, deckH: 1.6, hp: 420 }],
  });
  assert.equal(f.surfaceAt(-120, 0), Surface.ShallowWater, 'wade reach');
  assert.equal(f.surfaceAt(-40, 0), Surface.DeepWater, 'deep reach');
  assert.equal(f.surfaceAt(0, 0), Surface.Ford, 'ford span in deep river');
  assert.equal(f.surfaceAt(90, 0), Surface.BridgeDeck, 'bridge over deep');
  assert.equal(f.surfaceAt(50, 0), Surface.DeepWater);
  assert.ok(f.impassableAt(50, 0, 'foot') && f.impassableAt(50, 0, 'mounted')
    && f.impassableAt(50, 0, 'artillery'), 'deep impassable to all');
  assert.ok(f.impassableAt(-120, 0, 'artillery'), 'artillery cannot wade');
  assert.ok(!f.impassableAt(0, 0, 'artillery'), 'artillery can ford');
  assert.ok(!f.impassableAt(90, 0, 'artillery'), 'artillery can bridge');

  const tBridge = crossingTime(f, 90, -30, 90, 30);
  const tFord = crossingTime(f, 0, -30, 0, 30);
  const tWade = crossingTime(f, -120, -30, -120, 30);
  const tDeep = crossingTime(f, 50, -30, 50, 30);
  const tGrass = crossingTime(f, -120, -90, -120, -30);
  console.log(`[water-roads] crossing 60m foot: grass ${tGrass.toFixed(1)} bridge ${tBridge.toFixed(1)} ford ${tFord.toFixed(1)} wade ${tWade.toFixed(1)} deep ${tDeep}`);
  assert.ok(tBridge < tFord, 'bridge faster than ford');
  assert.ok(tFord < tWade * 1.15, 'ford no slower than wade (road approaches)');
  assert.equal(tDeep, Infinity, 'deep crossing impossible');
  assert.ok(tFord > tGrass * 1.25, 'ford still costs real time vs grass');
  // Mounted ford faster than foot ford (x0.5 vs x0.45); guns slowest.
  assert.ok(crossingTime(f, 0, -30, 0, 30, 'mounted')
    < crossingTime(f, 0, -30, 0, 30, 'foot'));
  assert.ok(crossingTime(f, 0, -30, 0, 30, 'artillery')
    > crossingTime(f, 0, -30, 0, 30, 'foot'));
  assert.equal(crossingTime(f, -120, -30, -120, 30, 'artillery'), Infinity);
  // Bridge capacity bottleneck: narrow deck costs more than wide.
  const narrow = flat({
    river: [{ x1: -100, z1: 0, x2: 100, z2: 0, width: 14, depth: 1.7 }],
    features: [{ kind: 'bridge', x: 0, z: 0, w: 12, d: 30, capacity: 4, deckH: 1.6, hp: 300 }],
  });
  assert.ok(narrow.moveCostAt(0, 0, 'foot') > f.moveCostAt(90, 0, 'foot'),
    'capacity 4 deck slower than capacity 6');
  // Deck height: bake ground on the bridge is the deck, above water.
  assert.ok(f.heightAt(90, 0) > f.waterLevelAt(90, 0) + 1,
    'deck arch above water level');
  assert.ok(f.waterDepthAt(90, 0) > 1.1, 'deep water under the deck');
});

test('meander width/depth variation, banks, water level follows terrain', () => {
  // River flowing east down a slope: banks fall eastward, so the
  // water surface must fall with them (not a fixed plane).
  const f = bakeTerrainField({
    id: 'slope-river', microScale: 0,
    heightAt: (x) => 6 - 0.03 * (x + 200),
    river: [
      { x1: -200, z1: -20, x2: -100, z2: 10, width: 8, width2: 14, depth: 0.5, depth2: 1.6, current: 0.6 },
      { x1: -100, z1: 10, x2: 0, z2: -15, width: 14, width2: 10, depth: 1.6, depth2: 0.9, current: 0.5 },
      { x1: 0, z1: -15, x2: 200, z2: 5, width: 10, width2: 16, depth: 0.9, depth2: 1.8, current: 0.55 },
    ],
  });
  const west = f.terrainAt(-198, -19), mid = f.terrainAt(-100, 10),
    east = f.terrainAt(190, 4);
  console.log(`[water-roads] level west ${west.waterLevel?.toFixed(2)} mid ${mid.waterLevel?.toFixed(2)} east ${east.waterLevel?.toFixed(2)}`);
  assert.ok(west.waterLevel > mid.waterLevel
    && mid.waterLevel > east.waterLevel, 'water level falls downstream');
  assert.ok(west.waterLevel > 3.5,
    'level stays near the local bank on steep ground, no canyon');
  assert.ok(west.waterDepth < 0.6 && mid.waterDepth > 1.1,
    'depth varies per vertex: ford head, deep middle');
  assert.equal(west.surface, Surface.Ford);
  assert.equal(mid.surface, Surface.DeepWater);
  assert.ok(mid.current >= 0.5 && mid.flowHeading !== null, 'current + flow');
  // Bed sits below the level by the depth; banks rise either side.
  assert.ok(Math.abs((mid.waterLevel - f.heightAt(-100, 10)) - mid.waterDepth) < 0.35,
    'bed = level - depth at channel centre');
  assert.ok(f.heightAt(-100, 26) > mid.waterLevel, 'south bank above water');
  assert.ok(f.heightAt(-100, -6) > mid.waterLevel, 'north bank above water');
  // Wet margin band beside the channel.
  const margin = [-100, 20, 22, 24, 28].map(z => f.surfaceAt(-100, z));
  assert.ok(margin.includes(Surface.Sand), 'sand/wet margin on the bank');
  assert.ok(f.wetnessAt(-100, 21) > f.wetnessAt(-100, 60),
    'bank margin wetter than dry grass');
});

test('A/B road classes + causeway through marsh (s6.6/s6.7)', () => {
  const f = flat({
    zones: [{ x: 60, z: 0, r: 45, kind: 'marsh', wetness: 0.92, falloff: 12,
      points: [[105, 0], [92, 32], [60, 45], [28, 32], [15, 0], [28, -32], [60, -45], [92, -32]] }],
    road: [
      { x1: -120, z1: -80, x2: -120, z2: 80, cls: 'track', width: 6 },
      { x1: -80, z1: -80, x2: -80, z2: 80, cls: 'road', width: 8 },
      { x1: -40, z1: -80, x2: -40, z2: 80, cls: 'paved', width: 9 },
      { x1: 60, z1: -80, x2: 60, z2: 80, cls: 'causeway', width: 8 },
    ],
  });
  const cTrack = f.moveCostAt(-120, 0, 'foot');
  const cRoad = f.moveCostAt(-80, 0, 'foot');
  const cPaved = f.moveCostAt(-40, 0, 'foot');
  const cCause = f.moveCostAt(60, 0, 'foot');
  const cMarsh = f.moveCostAt(85, 0, 'foot');
  console.log(`[water-roads] road cost track ${cTrack.toFixed(2)} road ${cRoad.toFixed(2)} paved ${cPaved.toFixed(2)} causeway ${cCause.toFixed(2)} marsh ${cMarsh.toFixed(2)}`);
  assert.ok(cTrack > cRoad && cRoad > cPaved, 'track < road < paved speed');
  assert.ok(Math.abs(1 / cPaved - 1.3) < 0.03, 'paved x1.3');
  assert.ok(Math.abs(1 / cTrack - 1.1) < 0.03, 'track x1.1');
  assert.equal(f.roadClassAt(-40, 0), 'paved');
  assert.equal(f.surfaceAt(-120, 0), Surface.Track);
  assert.equal(f.surfaceAt(60, 0), Surface.Road, 'causeway surface wins over marsh');
  assert.ok(cCause < cMarsh * 0.6, 'causeway far cheaper than marsh');
  assert.ok(f.heightAt(60, 0) > f.heightAt(85, 0) + 0.2,
    'causeway raised above the marsh floor');
  const tCause = crossingTime(f, 60, -60, 60, 60, 'mounted');
  const tMarsh = crossingTime(f, 85, -60, 85, 60, 'mounted');
  console.log(`[water-roads] mounted 120m causeway ${tCause.toFixed(1)} marsh ${tMarsh.toFixed(1)}`);
  assert.ok(tCause < tMarsh * 0.55, 'cavalry on causeway vs marsh A/B');
});

test('marsh polygon wetness gradient: core > rim > halo > dry', () => {
  const f = flat({
    zones: [{ x: 0, z: 0, r: 40, kind: 'marsh', wetness: 0.92, falloff: 12,
      points: [[40, 0], [28, 28], [0, 40], [-28, 28], [-40, 0], [-28, -28], [0, -40], [28, -28]] }],
  });
  const core = f.terrainAt(0, 0), rim = f.terrainAt(34, 0),
    halo = f.terrainAt(46, 0), dry = f.terrainAt(90, 0);
  console.log(`[water-roads] marsh wet core ${core.wetness.toFixed(2)} rim ${rim.wetness.toFixed(2)} halo ${halo.wetness.toFixed(2)} dry ${dry.wetness.toFixed(2)}`);
  assert.equal(core.surface, Surface.Marsh);
  assert.ok(core.wetness > rim.wetness && rim.wetness > halo.wetness
    && halo.wetness > dry.wetness, 'wetness gradient falls outward');
  assert.ok(core.moveCost.mounted > rim.moveCost.mounted,
    'marsh core costs cavalry more than the rim');
  assert.ok(core.conceal >= 0.25, 'reed concealment at the core');
  // Polygon, not circle: the corner cut at (34,34) is outside the
  // octagon though inside the legacy r=40 circle's bounding square.
  assert.notEqual(f.surfaceAt(36, 36), Surface.Marsh);
});

// ---- authored battle data -------------------------------------------
const ALL = [...SCENARIOS, ...MEDIEVAL_SCENARIOS, SIEGE,
  customBattleScenario(1, 2, false, 1)];
function bakeScenario(sc) {
  // Mirrors terrain.ts bakeCurrentTerrain. Agincourt mud is baked into
  // its battle file (code-split phase 2), no marsh->mud patch needed.
  const zones = sc.zones;
  return bakeTerrainField({
    id: sc.id,
    heightAt: (x, z) => macroHeight(x, z,
      { id: sc.id, kind: sc.terrainKind, zones: sc.zones, river: sc.river }),
    zones, river: sc.river, road: sc.road, features: sc.features,
    weather: sc.weather,
  });
}
const byId = Object.fromEntries(ALL.map(s => [s.id, s]));

test('authored data: every river has depth, road a class, bridge capacity/HP', () => {
  for (const sc of ALL) {
    for (const r of sc.river ?? [])
      assert.ok(r.depth !== undefined, `${sc.id} river segment has depth`);
    for (const r of sc.road ?? [])
      assert.ok(r.cls && r.width, `${sc.id} road segment has class+width`);
    for (const f of sc.features.filter(x => x.kind === 'bridge')) {
      assert.ok(f.capacity && f.hp, `${sc.id} bridge ${f.label} capacity+hp`);
      if (!f.ford) assert.ok(f.deckH, `${sc.id} bridge ${f.label} deckH`);
    }
    for (const z of sc.zones.filter(x => x.kind === 'marsh'))
      assert.ok(z.points && z.points.length >= 3,
        `${sc.id} marsh zone has polygon`);
  }
  // Road class spread actually used across the roster.
  const classes = new Set(ALL.flatMap(s => (s.road ?? []).map(r => r.cls)));
  assert.deepEqual([...classes].sort(), ['causeway', 'paved', 'road', 'track']);
});

test('preserved crossings: Bannockburn ford, Calugareni, Posada, Vaslui', () => {
  const bann = bakeScenario(byId.bannockburn);
  assert.equal(bann.surfaceAt(-86, 90), Surface.Ford, 'Bannock Burn ford');
  assert.ok(bann.waterDepthAt(-86, 90) <= 0.6);
  assert.equal(bann.surfaceAt(60, 68), Surface.DeepWater, 'burn deep east');
  assert.equal(bann.surfaceAt(198, 0), Surface.DeepWater, 'Forth deep');
  assert.ok(crossingTime(bann, -86, 62, -86, 118) < Infinity,
    'ford crossing passable');
  assert.equal(crossingTime(bann, 60, 40, 60, 96), Infinity,
    'deep burn crossing impassable');

  const calu = bakeScenario(byId.calugareni);
  for (const [x, z, label] of [[0, 18, 'Neajlov bridge'],
      [-168, 20, 'Singureni bridge'], [-168, 67, 'Calnistea bridge']]) {
    assert.equal(calu.surfaceAt(x, z), Surface.BridgeDeck, label);
    assert.ok(calu.heightAt(x, z) > calu.waterLevelAt(x, z),
      `${label} deck above water`);
  }
  assert.equal(calu.surfaceAt(132, 14), Surface.Ford, 'eastern ford preserved');
  assert.equal(calu.surfaceAt(60, 15), Surface.DeepWater, 'Neajlov deep between crossings');
  assert.equal(calu.surfaceAt(-100, 38), Surface.ShallowWater,
    'Calnistea wade reach');
  assert.ok(calu.impassableAt(-100, 38, 'artillery'),
    'guns need the Calnistea bridge');

  const pos = bakeScenario(byId.posada);
  assert.equal(pos.surfaceAt(25, 0), Surface.Ford,
    'Posada stream ford-depth beside the track');
  assert.equal(pos.roadClassAt(0, 0), null, 'track pinch stays narrow');
  assert.ok(crossingTime(pos, 40, 0, 8, 0) < Infinity,
    'archers east of the stream can cross to the track');

  const vas = bakeScenario(byId.vaslui);
  assert.equal(vas.surfaceAt(0, 45), Surface.BridgeDeck, 'Podul Inalt');
  assert.equal(vas.surfaceAt(80, 42), Surface.DeepWater, 'Racova deep');
  assert.equal(vas.surfaceAt(-80, 50), Surface.DeepWater, 'Racova deep west');
  assert.equal(vas.roadClassAt(0, 20), 'causeway', 'causeway to bridgehead');

  const hast = bakeScenario(byId.hastings);
  assert.equal(hast.surfaceAt(0, 28), Surface.Ford, 'London road ford');
  assert.equal(hast.surfaceAt(80, 25), Surface.ShallowWater,
    'stream wade either side - Normans can still cross');
  assert.equal(hast.roadClassAt(0, 20), 'causeway');

  const agin = bakeScenario(byId.agincourt);
  assert.equal(agin.roadClassAt(0, 0), 'causeway', 'Calais road causeway');
  assert.ok(agin.moveCostAt(0, 0, 'mounted')
    < agin.moveCostAt(30, 0, 'mounted') * 0.5,
    'causeway vs mud for cavalry');
  assert.equal(agin.surfaceAt(30, 0), Surface.Mud);
});

test('all battles bake; no spawn in deep/wade water', () => {
  for (const sc of ALL) {
    const f = bakeScenario(sc);
    console.log(`[water-roads] ${sc.id} bake ${f.bakeMs.toFixed(0)}ms (headless VM)`);
    for (const u of sc.units) {
      const s = f.surfaceAt(u.x, u.z);
      assert.ok(s !== Surface.DeepWater && s !== Surface.ShallowWater,
        `${sc.id} ${u.def} spawns in water at ${u.x},${u.z}`);
    }
    // Every bridge/ford feature is a passable gate in the bake.
    for (const feat of sc.features.filter(x => x.kind === 'bridge'))
      assert.ok(!f.impassableAt(feat.x, feat.z, 'foot'),
        `${sc.id} ${feat.label} passable`);
  }
});
