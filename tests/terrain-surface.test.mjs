// Terrain Lane B surface/visual (TERRAIN_PARITY_SPEC s2.3/s3.4/s4/s5):
// splat weights, slope shading for all battles, field parcels, mesh
// density and apron fades - the pure half of scene.ts buildTerrain.
// Pins:
//  - weights sum to 1, layer priority (road causeway over marsh,
//    steep scree over parcel, wet soft edges, churn dirt)
//  - slope shading: face darker than flat, sun-facing lighter than
//    away-facing, crest paler, hollow/canopy darkening, winter snow
//  - parcels deterministic, kinds/angles/edges sane, boundary line
//  - mesh tris inside s5 budget, spacing resolves micro-relief
//  - apron fades: detail dies, road runs to horizon, scree persists
//  - SURF codes stay in sync with Lane A Surface
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SURF, apronFades, parcelAt, parcelTint, polygonEdgeDist,
  roadClassVisual, slopeShade, splatWeights, terrainMeshSegments,
} from '../src/art/terrain-surface.ts';
import { Surface } from '../src/terrain-field.ts';

const base = {
  surface: SURF.Grass, slope: 0, roadDist: Infinity,
  marshEdge: -Infinity, mudEdge: -Infinity, roughEdge: -Infinity,
  riverEdge: Infinity, churn: 0, parcelKind: 'none',
  parcelStrength: 0, parcelEdgeDist: 10, fade: 1, roadFade: 1,
};
const sum = w => w.grass + w.dirt + w.scree + w.plough + w.wet + w.road;

test('SURF codes mirror Lane A Surface', () => {
  for (const [k, v] of Object.entries(SURF)) assert.equal(v, Surface[k], k);
});

test('splat: flat grass is grass, weights always sum to 1', () => {
  const w = splatWeights(base);
  assert.equal(w.grass, 1);
  assert.equal(w.gloss, 0);
  for (const patch of [
    { marshEdge: 20 }, { mudEdge: 20 }, { roughEdge: 20 },
    { roadDist: 0 }, { slope: 0.6 }, { churn: 0.85 },
    { parcelKind: 'plough', parcelStrength: 1 },
    { riverEdge: -3 }, { surface: SURF.Rock },
    { marshEdge: 20, roadDist: 1, slope: 0.3, churn: 0.5 },
  ]) {
    const ww = splatWeights({ ...base, ...patch });
    assert.ok(Math.abs(sum(ww) - 1) < 1e-9, `sum ${sum(ww)} for ${JSON.stringify(patch)}`);
    for (const v of Object.values(ww)) assert.ok(v >= 0 && v <= 1);
  }
});

test('splat: each layer reads where authored', () => {
  assert.ok(splatWeights({ ...base, parcelKind: 'plough', parcelStrength: 1 }).plough > 0.8,
    'plough parcel interior is furrows');
  assert.ok(splatWeights({ ...base, parcelKind: 'plough', parcelStrength: 1, parcelEdgeDist: 0 }).plough < 0.05,
    'furrows fade at the parcel boundary (hedge line marks the edge)');
  assert.ok(splatWeights({ ...base, churn: 0.85 }).dirt > 0.8, 'works apron is dirt');
  assert.ok(splatWeights({ ...base, roughEdge: 20 }).scree > 0.4, 'rough zone is scree-flecked, not a concrete disc');
  assert.ok(splatWeights({ ...base, slope: 0.55 }).scree > 0.8, 'steep face sheds soil to scree');
  const marsh = splatWeights({ ...base, marshEdge: 20 });
  assert.ok(marsh.wet > 0.85 && marsh.gloss > 0.8, 'marsh interior wet + gloss');
  const mud = splatWeights({ ...base, mudEdge: 20, parcelKind: 'plough', parcelStrength: 0.55 });
  assert.ok(mud.wet > 0.6 && mud.plough > 0.08,
    `Agincourt: saturated furrows show through mud (wet ${mud.wet.toFixed(2)} plough ${mud.plough.toFixed(2)})`);
  const bank = splatWeights({ ...base, riverEdge: 1 });
  assert.ok(bank.wet > 0.4 && bank.gloss > 0.7, 'riverbank wet margin');
  assert.ok(splatWeights({ ...base, riverEdge: 30 }).wet === 0, 'dry ground away from river');
});

test('splat: soft edges, road causeway, apron fades', () => {
  // Marsh edge is a 12m gradient, not the zone circle's hard rim.
  const edge = [-8, -3, 0, 3, 8].map(e => splatWeights({ ...base, marshEdge: e }).wet);
  for (let i = 1; i < edge.length; i++) assert.ok(edge[i] > edge[i-1], 'wet rises across edge');
  assert.ok(edge[0] < 0.05 && edge[4] > 0.8);
  // Road over marsh: causeway wins the crown, marsh keeps the verge.
  const causeway = splatWeights({ ...base, marshEdge: 30, roadDist: 0 });
  assert.ok(causeway.road > 0.9, `road crown over marsh ${causeway.road.toFixed(2)}`);
  const verge = splatWeights({ ...base, marshEdge: 30, roadDist: 6 });
  assert.ok(verge.wet > 0.85 && verge.road < 0.02, 'marsh verge beside road');
  // Road feather (QA-B defect 5, widened): full inside 2m, grass
  // creeping in at 5m, gone by 6.5m - no hard ruled edge.
  assert.ok(splatWeights({ ...base, roadDist: 2 }).road > 0.9);
  const feather = splatWeights({ ...base, roadDist: 5 }).road;
  assert.ok(feather > 0.02 && feather < 0.35, `road feather at 5m ${feather.toFixed(2)}`);
  assert.ok(splatWeights({ ...base, roadDist: 6.5 }).road < 0.02);
  // Apron: detail fades to horizon grass, road runs on, scree stays.
  const far = apronFades(400);
  assert.equal(far.fade, 0);
  assert.ok(far.roadFade > 0.7, 'road still running at 400m past border');
  assert.equal(apronFades(900).roadFade, 0);
  const farW = splatWeights({ ...base, marshEdge: 30, churn: 0.9,
    parcelKind: 'plough', parcelStrength: 1, fade: far.fade, roadFade: far.roadFade });
  assert.ok(farW.grass > 0.99, 'horizon apron is plain grass');
  const farRoad = splatWeights({ ...base, roadDist: 0, fade: far.fade, roadFade: far.roadFade });
  assert.ok(farRoad.road > 0.6, 'road continuity to horizon (s4)');
  const farHill = splatWeights({ ...base, slope: 0.6, fade: 0, roadFade: 0 });
  assert.ok(farHill.scree > 0.8, 'steep apron faces keep scree (backdrop continuity)');
});

const shadeBase = {
  slope: 0, aspect: 0, height: 0, sunAngle: 0,
  wetness: 0.12, canopy: 0, hollow: 0, winter: false,
};
const lum = c => 0.35 * c[0] + 0.5 * c[1] + 0.15 * c[2];

test('slope shading: all-battle hill read (not Hastings only)', () => {
  const flat = slopeShade(shadeBase);
  assert.ok(Math.abs(lum(flat) - 1) < 0.02, `flat open grass ~1 (${lum(flat).toFixed(3)})`);
  // Neutral aspect (perpendicular to sun): aspect lightening is
  // pinned separately below, this is the face-vs-flat read.
  const face = slopeShade({ ...shadeBase, slope: 0.18, height: 3, aspect: Math.PI / 2 });
  assert.ok(lum(face) < lum(flat) - 0.08,
    `15-20% face darker than flat (${lum(face).toFixed(3)} vs ${lum(flat).toFixed(3)})`);
  // Aspect: descent toward the sun vs away from it.
  const toward = slopeShade({ ...shadeBase, slope: 0.25, aspect: 1.2, sunAngle: 1.2 });
  const away = slopeShade({ ...shadeBase, slope: 0.25, aspect: 1.2 + Math.PI, sunAngle: 1.2 });
  assert.ok(lum(toward) > lum(away) + 0.1, 'sun-facing slope lighter');
  // Crest: high flat ground goes pale/dry (red rises fastest).
  const crest = slopeShade({ ...shadeBase, height: 11 });
  assert.ok(crest[0] > 1.15 && crest[0] > crest[2] + 0.15, 'dry pale crest');
  // Hollow + canopy + wetness darken.
  assert.ok(lum(slopeShade({ ...shadeBase, hollow: 1 })) < 0.85, 'wet hollow dark');
  assert.ok(lum(slopeShade({ ...shadeBase, canopy: 0.85 })) < 0.82, 'wood floor dark');
  assert.ok(lum(slopeShade({ ...shadeBase, wetness: 0.9 })) < 0.88, 'saturated ground dark');
  // Contour banding exists on faces, absent on flat.
  let banded = 0;
  for (let h = 0; h < 8; h += 0.25)
    if (lum(slopeShade({ ...shadeBase, slope: 0.2, height: h })) <
        lum(slopeShade({ ...shadeBase, slope: 0.2, height: h + 1 })) - 0.02) banded++;
  assert.ok(banded >= 2, `contour bands on slope face (${banded})`);
  // Winter: snow on gentle high ground, steep face stays dark.
  const snow = slopeShade({ ...shadeBase, height: 6, winter: true });
  const snowFace = slopeShade({ ...shadeBase, height: 6, slope: 0.6, winter: true });
  assert.ok(lum(snow) > 1.25 && lum(snowFace) < lum(snow) - 0.3, 'snow settles, faces dark');
});

test('parcels: deterministic, mixed kinds, boundary line', () => {
  const a = parcelAt(37, -61, 1234), b = parcelAt(37, -61, 1234);
  assert.deepEqual(a, b, 'same seed, same parcel');
  const kinds = new Set();
  for (let x = -240; x <= 240; x += 17)
    for (let z = -180; z <= 180; z += 17) {
      const p = parcelAt(x, z, 987);
      kinds.add(p.kind);
      assert.ok(p.edgeDist >= 0 && p.edgeDist <= 26);
      assert.ok(p.x0 <= x && x < p.x1 && p.z0 <= z && z < p.z1, 'point inside its parcel');
      assert.ok(p.angle === 0 || p.angle === Math.PI / 2);
    }
  assert.deepEqual([...kinds].sort(), ['dry', 'pasture', 'plough'],
    'all three parcel kinds appear across a battlefield');
  const dry = { kind: 'dry', edgeDist: 20, angle: 0, hash: 0.5, x0: 0, x1: 68, z0: 0, z1: 52 };
  const tintIn = parcelTint(dry, 1), tintEdge = parcelTint({ ...dry, edgeDist: 0 }, 1);
  assert.ok(tintIn[0] > 1.15 && tintIn[2] < 0.85, 'dry parcel straw tint');
  assert.ok(lum(tintEdge) < lum(tintIn) - 0.07, 'dark boundary line at parcel edge');
  assert.deepEqual(parcelTint(dry, 0), [1, 1, 1], 'ineligible ground untinted');
});

test('mesh density: s5 tri budget, micro-relief resolved', () => {
  const desk = terrainMeshSegments('high'), mob = terrainMeshSegments('low');
  console.log(`[terrain-surface] desktop ${desk.sx}x${desk.sz} spacing ${desk.spacing.toFixed(2)}m ${desk.tris} tris; ` +
    `mobile ${mob.sx}x${mob.sz} spacing ${mob.spacing.toFixed(2)}m ${mob.tris} tris`);
  assert.ok(desk.tris <= 60000, `desktop ${desk.tris} <= 60k (s5)`);
  assert.ok(mob.tris <= 35000, `mobile ${mob.tris} <= 35k (s5)`);
  assert.ok(desk.spacing < 2.8, 'desktop spacing resolves 6m micro octave');
  assert.ok(mob.spacing <= 3.6 && mob.spacing > desk.spacing);
});

test('Lane D preserved: road class/width, ford gravel, polygon zones', () => {
  // Class table mirrors main's tint rule (track faint, paved pale).
  assert.ok(roadClassVisual('track').strength < roadClassVisual('road').strength);
  assert.equal(roadClassVisual('paved').pale, true);
  assert.equal(roadClassVisual(undefined).strength, roadClassVisual('road').strength);
  // Corridor width: a width-8 road is full at 2.8m, a width-6 track
  // at the same offset is already feathering and fainter overall.
  const road8 = splatWeights({ ...base, roadDist: 2.8, roadHalfWidth: 4, roadStrength: 0.94 });
  const track6 = splatWeights({ ...base, roadDist: 2.8, roadHalfWidth: 3,
    roadStrength: roadClassVisual('track').strength });
  assert.ok(road8.road > 0.9, `road crown ${road8.road.toFixed(2)}`);
  assert.ok(track6.road < 0.45, `track feather ${track6.road.toFixed(2)}`);
  assert.ok(splatWeights({ ...base, roadDist: 0, roadHalfWidth: 3,
    roadStrength: roadClassVisual('track').strength }).road < 0.65,
    'track centreline never reads as a paved highway');
  // Ford: gravel dirt wins the bed, bank far less wet than deep reach.
  const ford = splatWeights({ ...base, surface: SURF.Ford, riverEdge: -2, fordBank: true });
  const deep = splatWeights({ ...base, surface: SURF.DeepWater, riverEdge: -2 });
  assert.ok(ford.dirt > 0.6 && ford.wet < deep.wet - 0.4,
    `ford gravel dirt ${ford.dirt.toFixed(2)} wet ${ford.wet.toFixed(2)} vs deep wet ${deep.wet.toFixed(2)}`);
  assert.ok(ford.gloss < deep.gloss, 'ford sheens less than deep bed');
  // Polygon zone edge: inside +, outside -, follows the polygon not
  // the legacy circle (Agincourt mud polygons).
  const poly = [[-40, -30], [40, -30], [40, 30], [-40, 30]];
  assert.ok(Math.abs(polygonEdgeDist(poly, 0, 0) - 30) < 1e-9);
  assert.ok(Math.abs(polygonEdgeDist(poly, 50, 0) + 10) < 1e-9);
  assert.ok(polygonEdgeDist(poly, 39, 29) > 0 && polygonEdgeDist(poly, 41, 0) < 0);
});
