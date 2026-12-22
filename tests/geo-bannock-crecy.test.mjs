// Geography lane proof: Bannockburn river/axis + Crecy guns/anchors.
// Numeric deployment/height assertions against specs-western.md s3/s4,
// using shapedHeight exactly as groundH layers it (terrain.ts), so the
// numbers here are the heights units actually stand on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MEDIEVAL_SCENARIOS } from './data-helper.mjs';
import { WESTERN_MEDIEVAL_UNITS as MEDIEVAL_UNITS } from '../src/data/units/western-medieval.ts';
import {
  HEIGHT_PROFILES, profileHeight, shapedHeight, distToSegment,
} from '../src/heightmap.ts';

const sc = (id) => MEDIEVAL_SCENARIOS.find(s => s.id === id);
const H = (id, x, z) => {
  const s = sc(id);
  return shapedHeight(x, z, profileHeight(x, z, HEIGHT_PROFILES[id]),
    s.terrainKind, s.zones, s.river);
};
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
// Clearance of a point from every river carve (dist minus width).
const riverClear = (s, x, z) =>
  Math.min(...s.river.map(r => distToSegment(x, z, r.x1, r.z1, r.x2, r.z2) - r.width));

test('bannockburn: Day-2 axis, English between burns, ford, heights', () => {
  const s = sc('bannockburn');
  const scots = s.units.filter(u => u.side === 'a');
  const english = s.units.filter(u => u.side === 'b');

  // Real axis: Scots west facing east, English east facing west.
  assert.ok(scots.every(u => u.x < 0 && Math.abs(u.facing - Math.PI / 2) < 0.01));
  assert.ok(english.every(u => u.x > 0 && Math.abs(u.facing + Math.PI / 2) < 0.01));

  // Burns flank, Forth east: south burn z falls 100->55 eastward, north
  // burn -100->-55 (converging), Forth down the east edge. Lane D:
  // each burn is a meander chain of segments, grouped by position.
  const southSegs = s.river.filter(r => r.z1 > 0 && r.x1 < 190);
  const northSegs = s.river.filter(r => r.z1 < 0 && r.x1 < 190);
  const forthSegs = s.river.filter(r => r.x1 > 190);
  assert.ok(southSegs.length > 1 && northSegs.length > 1 && forthSegs.length > 1,
    'burns/Forth are meander chains');
  const chainZ = (segs) => (x) => {
    const r = segs.find(r => x >= Math.min(r.x1, r.x2) && x <= Math.max(r.x1, r.x2))
      || segs[segs.length - 1];
    return r.z1 + (r.z2 - r.z1) * (x - r.x1) / ((r.x2 - r.x1) || 1);
  };
  const zSouth = chainZ(southSegs), zNorth = chainZ(northSegs);
  const south = { width: 12 }, north = { width: 10 };
  assert.ok(zSouth(-170) > 90 && zNorth(-170) < -90, 'burns flank west');
  assert.ok((zSouth(190) - zNorth(190)) < (zSouth(-170) - zNorth(-170)),
    'burns converge east');
  assert.ok(forthSegs.every(r => r.x1 > 190 && r.x2 > 190),
    'Forth down the east edge');

  // No English unit, camp or supply across or inside a burn: every one
  // sits between the burns with more than a burn-width of clearance,
  // and no unit of either side spawns in a river carve.
  for (const u of english) {
    assert.ok(zSouth(u.x) - u.z > south.width && u.z - zNorth(u.x) > north.width,
      `${u.def} (${u.x},${u.z}) between burns with clearance`);
  }
  for (const u of s.units)
    assert.ok(riverClear(s, u.x, u.z) > 4,
      `${u.def} (${u.x},${u.z}) clear of river carves by ${riverClear(s, u.x, u.z).toFixed(1)}m`);
  const camp = s.features.find(f => /English camp/.test(f.label || ''));
  const supply = s.features.find(f => f.tag === 'supply');
  for (const f of [camp, supply])
    assert.ok(f.z < zSouth(f.x) - south.width && f.z > zNorth(f.x) + north.width,
      `${f.label || 'supply'} on the Carse with the army`);
  const edward = english.find(u => u.def === 'edwardII');
  assert.ok(edward.x > 80 && Math.abs(edward.z) < 5, 'Edward II with his army, not across a burn');

  // Ford: bridge-kind feature (the engine inRiver exemption) centred on
  // the computed road x Bannock Burn intersection.
  const ford = s.features.find(f => /Ford/.test(f.label || ''));
  assert.ok(ford && ford.kind === 'bridge', 'labelled ford at the road crossing');
  const roadSeg = s.road[1]; // park-edge segment crossing the burn
  const fordSeg = southSegs.find(r => r.ford);
  assert.ok(fordSeg, 'authored ford span on the Bannock Burn');
  const r = [roadSeg.x2 - roadSeg.x1, roadSeg.z2 - roadSeg.z1];
  const q = [fordSeg.x2 - fordSeg.x1, fordSeg.z2 - fordSeg.z1];
  const t = ((fordSeg.x1 - roadSeg.x1) * q[1] - (fordSeg.z1 - roadSeg.z1) * q[0]) /
    (r[0] * q[1] - r[1] * q[0]);
  const cross = [roadSeg.x1 + r[0] * t, roadSeg.z1 + r[1] * t];
  assert.ok(Math.hypot(ford.x - cross[0], ford.z - cross[1]) < 3,
    `ford (${ford.x},${ford.z}) on road/burn crossing (${cross.map(v => v.toFixed(0))})`);

  // Keith south-west, north of the burn, with a straight ride east to
  // the Welsh archers that never crosses the burn.
  const keith = scots.find(u => /Keith/.test(u.name || ''));
  const welsh = english.filter(u => u.def === 'englishArcher1314');
  assert.ok(keith.x < -60 && keith.z > 50 && keith.z < zSouth(keith.x) - south.width,
    'Keith south-west, clear north of the Bannock Burn');
  assert.ok(welsh.every(u => u.z > 20), 'Welsh archers offset on the south flank');
  const wx = mean(welsh.map(u => u.x)), wz = mean(welsh.map(u => u.z));
  for (let i = 0; i <= 20; i++) {
    const x = keith.x + (wx - keith.x) * i / 20;
    const z = keith.z + (wz - keith.z) * i / 20;
    assert.ok(z < zSouth(x) - 6, `Keith ride stays north of the burn at x=${x.toFixed(0)}`);
  }

  // Pits flank the approach road: opposite sides, ~14m each, midpoint
  // on the road, both on the approach (south) side of the burn.
  const pits = s.features.filter(f => /Covered pits/.test(f.label || ''));
  assert.equal(pits.length, 2);
  const approach = s.road[0];
  const side = (f) => Math.sign((approach.x2 - approach.x1) * (f.z - approach.z1) -
    (approach.z2 - approach.z1) * (f.x - approach.x1));
  assert.ok(side(pits[0]) !== side(pits[1]), 'pits on opposite sides of the road');
  for (const p of pits) {
    const d = distToSegment(p.x, p.z, approach.x1, approach.z1, approach.x2, approach.z2);
    assert.ok(d > 10 && d < 18, `pit centre ${d.toFixed(1)}m from road line`);
    assert.ok(p.z > zSouth(p.x), 'pits on the English approach side of the burn');
  }
  const mid = [(pits[0].x + pits[1].x) / 2, (pits[0].z + pits[1].z) / 2];
  assert.ok(distToSegment(mid[0], mid[1], approach.x1, approach.z1, approach.x2, approach.z2) < 3,
    'road runs through the gap between the pits');

  // Heights: Scots terrace above the Carse, gentle descent, Bruce not
  // in a dip, English camp lowest. Spec: schiltrons h~3-4.5, knights
  // h~0.8-2.3.
  const schiltrons = scots.filter(u => u.def === 'schiltronSpearman');
  const knights = english.filter(u => u.def === 'englishKnight1314');
  const hSch = schiltrons.map(u => H('bannockburn', u.x, u.z));
  const hKni = knights.map(u => H('bannockburn', u.x, u.z));
  const bruce = scots.find(u => u.def === 'bruce');
  const hBruce = H('bannockburn', bruce.x, bruce.z);
  const hCamp = H('bannockburn', camp.x, camp.z);
  const hEdward = H('bannockburn', edward.x, edward.z);
  console.log(`[geo bannockburn] schiltrons=${hSch.map(v => v.toFixed(2)).join('/')} knights=${hKni.map(v => v.toFixed(2)).join('/')} bruce=${hBruce.toFixed(2)} edward=${hEdward.toFixed(2)} camp=${hCamp.toFixed(2)} ford=(${ford.x},${ford.z}) keith=(${keith.x},${keith.z})`);
  assert.ok(mean(hSch) > 2.9 && mean(hSch) < 4.5, `schiltron mean ${mean(hSch).toFixed(2)}m`);
  assert.ok(hKni.every(h => h > 0.8 && h < 2.3), 'knights on low Carse ground');
  assert.ok(mean(hSch) - mean(hKni) > 0.8 && mean(hSch) - mean(hKni) < 2.5,
    'gentle terrace descent, no hill assault');
  assert.ok(Math.min(...hSch) > Math.max(...hKni), 'every schiltron above every knight unit');
  assert.ok(hBruce >= Math.max(...hSch) - 0.2, 'Bruce reserve not in a dip');
  assert.ok(hCamp < hEdward && hEdward < Math.min(...hKni), 'camp/Edward lowest, wet Carse tongue');
});

test('crecy: English guns, Maye/Crecy west, Wadicourt east, windmill highest', () => {
  const s = sc('crecy');
  const english = s.units.filter(u => u.side === 'a');
  const french = s.units.filter(u => u.side === 'b');

  // Bombards English or absent, never French; in front of the battles,
  // behind the pits.
  const guns = s.units.filter(u => (MEDIEVAL_UNITS[u.def] || {}).artillery);
  assert.ok(guns.length >= 1 && guns.every(u => u.side === 'a'),
    'bombards on the English side only');
  assert.ok(!french.some(u => (MEDIEVAL_UNITS[u.def] || {}).artillery),
    'no French artillery at Crecy');
  const men = english.filter(u => u.def === 'englishManAtArms1346');
  assert.ok(guns.every(u => u.z > Math.max(...men.map(m => m.z)) && u.z < -18),
    'guns before the men-at-arms, behind the pits (z=-18)');

  // Anchor ordering west to east: Maye, Crecy village, west copse,
  // English line, east copse, Wadicourt. Villages behind the flanks.
  const at = (frag) => s.features.find(f => (f.label || '').startsWith(frag));
  const maye = s.river[0];
  assert.ok(Math.max(maye.x1, maye.x2) < at('Crécy').x, 'Maye beyond Crecy village, west edge');
  assert.ok(at('Crécy').x < at('Copse (right').x, 'Crecy behind the right anchor copse');
  assert.ok(at('Copse (right').x < Math.min(...english.map(u => u.x)), 'west copse inside the anchor');
  assert.ok(Math.max(...english.map(u => u.x)) < at('Copse (left').x, 'east copse inside the anchor');
  assert.ok(at('Copse (left').x < at('Wadicourt').x, 'Wadicourt behind the left anchor copse');
  assert.ok(at('Crécy').z < 0 && at('Wadicourt').z < 0, 'both villages behind the English line');
  assert.ok(english.every(u => riverClear(s, u.x, u.z) > 40), 'no English spawn in the Maye');

  // Three battles in depth: Prince west/forward, Arundel east/back,
  // Welsh spearmen behind each battle, Edward reserve behind Prince.
  const princeMen = men.filter(u => u.x < 0), arundelMen = men.filter(u => u.x > 0);
  assert.ok(Math.min(...princeMen.map(u => u.z)) > Math.min(...arundelMen.map(u => u.z)) + 5,
    'Prince battle forward, Arundel back');
  const welsh = english.filter(u => u.def === 'welshSpearman');
  assert.equal(welsh.length, 2);
  assert.ok(welsh.find(u => u.x < 0).z < Math.min(...princeMen.map(u => u.z)),
    'Welsh spearmen behind the Prince battle');
  assert.ok(welsh.find(u => u.x > 0).z < Math.min(...arundelMen.map(u => u.z)),
    'Welsh spearmen behind the Arundel battle');
  const prince = english.find(u => u.def === 'blackPrince');
  const edward = english.find(u => u.def === 'edwardIII');
  assert.ok(edward.x < 0 && edward.z < prince.z - 20, 'Edward reserve behind the Prince');

  // French arrival column: Genoese van, knights, second wave, foot,
  // Philip rearguard, all south facing north; road ends at slope foot.
  const zOf = (def) => mean(french.filter(u => u.def === def).map(u => u.z));
  assert.ok(zOf('genoeseCrossbowman') < 60 && zOf('frenchKnight1346') > zOf('genoeseCrossbowman'));
  assert.ok(zOf('frenchInfantry') > zOf('frenchKnight1346'));
  assert.ok(french.find(u => u.def === 'philipVI').z > zOf('frenchInfantry'));
  assert.ok(french.every(u => Math.abs(u.facing) < 0.01), 'French facing north, uphill');
  assert.ok(s.road.every(r => r.z2 > 0), 'Abbeville road ends at the slope foot');

  // Heights: windmill the highest ground on the field (grid scan),
  // Edward above every other English unit, gentle slope west steeper
  // than east, Vallee des Clercs dip in front.
  const windmill = at('Windmill');
  const hWind = H('crecy', windmill.x, windmill.z);
  const hEdward = H('crecy', edward.x, edward.z);
  let gridMax = { h: -Infinity, x: 0, z: 0 };
  for (let x = -220; x <= 220; x += 2)
    for (let z = -160; z <= 160; z += 2) {
      const h = H('crecy', x, z);
      if (h > gridMax.h) gridMax = { h, x, z };
    }
  const hLineW = H('crecy', -55, -38), hLineE = H('crecy', 42, -52);
  const hValley = H('crecy', 0, 25);
  const gradW = (hLineW - H('crecy', -55, 76)) / 114;
  const gradE = (hLineE - H('crecy', 42, 76)) / 128;
  console.log(`[geo crecy] windmill=${hWind.toFixed(2)} gridMax=${gridMax.h.toFixed(2)}@(${gridMax.x},${gridMax.z}) edward=${hEdward.toFixed(2)} princeLine=${hLineW.toFixed(2)} arundelLine=${hLineE.toFixed(2)} valley=${hValley.toFixed(2)} gradW=${gradW.toFixed(3)} gradE=${gradE.toFixed(3)} guns=${guns.map(u => `(${u.x},${u.z})`).join(' ')}`);
  assert.ok(hWind > 7.5 && gridMax.h - hWind < 0.15,
    `windmill ${hWind.toFixed(2)}m is the field high point (grid max ${gridMax.h.toFixed(2)}m)`);
  assert.ok(Math.hypot(gridMax.x - windmill.x, gridMax.z - windmill.z) < 30,
    'grid maximum at the windmill knoll, not elsewhere');
  assert.ok(hEdward > hLineW && english.filter(u => u !== edward)
    .every(u => H('crecy', u.x, u.z) < hEdward), 'Edward lookout above his whole line');
  assert.ok(gradW > gradE && gradE > 0.03 && gradW < 0.06,
    `gentle slope, west/right steeper (1:${(1 / gradW).toFixed(0)}) than east/left (1:${(1 / gradE).toFixed(0)})`);
  assert.ok(hValley < hLineE - 2 && hValley < H('crecy', 0, -18) - 1.5,
    'Vallee des Clercs dip below pits and line');
  assert.ok(mean(men.map(u => H('crecy', u.x, u.z))) -
    mean(french.filter(u => u.def === 'frenchKnight1346').map(u => H('crecy', u.x, u.z))) > 3.5,
    'French knights start well below the English battles');
});
