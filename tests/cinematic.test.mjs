// Cinematic intro data + pure engine helpers, and the Agincourt
// geography/troops gate (GEOGRAPHY_AUDIT) the shots are locked against.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AGINCOURT_INTRO, HASTINGS_INTRO, INTRO_BY_SCENARIO, introForScenario, MEDIEVAL_SCENARIOS, MEDIEVAL_HISTORY } from './data-helper.mjs';
import { HEIGHT_PROFILES, profileHeight, shapedHeight } from '../src/heightmap.ts';
import { sampleCam, shotAt, introDuration, validateIntro }
  from '../src/cinematic.ts';

test('both intros validate; Agincourt respects the 30-45s spec length', () => {
  assert.deepEqual(validateIntro(AGINCOURT_INTRO), []);
  assert.deepEqual(validateIntro(HASTINGS_INTRO), []);
  const total = introDuration(AGINCOURT_INTRO);
  console.log(`[cinematic] agincourt ${total}s, hastings ${introDuration(HASTINGS_INTRO)}s`);
  assert.ok(total >= 30 && total <= 45, `agincourt intro ${total}s`);
  assert.equal(introForScenario({ id: 'agincourt' }), AGINCOURT_INTRO);
  assert.equal(introForScenario({ id: 'vaslui' }), null);
  assert.ok(INTRO_BY_SCENARIO.hastings, 'second battle is data-only');
});

test('camera spline hits its keys and takes the short yaw arc', () => {
  const keys = [
    { x: 0, z: 0, yaw: 3.0, dist: 50, pitch: .4 },
    { x: 10, z: -10, yaw: -3.0, dist: 80, pitch: .6 },
    { x: 20, z: -20, yaw: -2.8, dist: 120, pitch: .8 },
  ];
  const start = sampleCam(keys, 0), end = sampleCam(keys, 1), mid = sampleCam(keys, .5);
  assert.ok(Math.abs(start.x) < 2 && Math.abs(start.dist - 50) < 3, 'starts at first key');
  assert.ok(Math.abs(end.x - 20) < 2 && Math.abs(end.dist - 120) < 3, 'ends at last key');
  // yaw wraps through pi, never swings the long way through 0
  for (let t = 0; t <= 1; t += .05)
    assert.ok(Math.abs(sampleCam(keys, t).yaw) > 2.4, `yaw short arc at t=${t}`);
  assert.ok(mid.dist > start.dist && mid.dist < end.dist, 'monotonic-ish dolly');
});

test('shotAt walks the timeline; side-b variant data exists', () => {
  assert.equal(shotAt(AGINCOURT_INTRO, 0).shot.id, 'title');
  assert.equal(shotAt(AGINCOURT_INTRO, introDuration(AGINCOURT_INTRO) - .1).shot.id, 'mud');
  assert.deepEqual(AGINCOURT_INTRO.swapForSideB, ['english', 'french']);
  const last = AGINCOURT_INTRO.shots[AGINCOURT_INTRO.shots.length - 1];
  assert.ok(last.subtitleB?.includes('nightfall'), 'French final caption');
  assert.ok(last.endAtPlayerCam, 'ends at player camera');
  assert.ok(AGINCOURT_INTRO.shots.some(s => s.volley), 'volley silhouette shot');
  assert.ok(AGINCOURT_INTRO.shots.some(s => s.titleCard), 'title card shot');
  assert.ok(AGINCOURT_INTRO.shots.filter(s => s.bannerSide).length >= 2, 'banner close-ups both sides');
});

const ag = MEDIEVAL_SCENARIOS.find(s => s.id === 'agincourt');
const h = (x, z) => shapedHeight(x, z, profileHeight(x, z, HEIGHT_PROFILES.agincourt), 'marsh', [], undefined);

test('agincourt gate: gentle rises, shallow dip, Maisoncelle south', () => {
  assert.ok(h(0, 72) > h(0, 0) + .8, `English rise ${h(0, 72)} over dip ${h(0, 0)}`);
  assert.ok(h(0, -58) > h(0, 0) + .8, `French rise ${h(0, -58)} over dip ${h(0, 0)}`);
  assert.ok(h(0, 72) < 4 && h(0, -58) < 4, 'gentle, not a hill position');
  const maison = ag.features.find(f => f.label === 'Maisoncelle');
  assert.ok(maison && maison.z > 120, 'Maisoncelle behind the English (south)');
  const az = ag.features.find(f => f.label === 'Woods of Azincourt');
  const tr = ag.features.find(f => f.label === 'Woods of Tramecourt');
  assert.ok(az.x < 0 && tr.x > 0, 'Azincourt wood west, Tramecourt east');
});

test('agincourt gate: funnel narrows south, French front wider', () => {
  const woods = ag.features.filter(f => f.kind === 'woods');
  const gapAt = (z) => {
    const west = Math.max(...woods.filter(f => f.x < 0 && Math.abs(z - f.z) < f.d / 2).map(f => f.x + f.w / 2));
    const east = Math.min(...woods.filter(f => f.x > 0 && Math.abs(z - f.z) < f.d / 2).map(f => f.x - f.w / 2));
    return east - west;
  };
  console.log(`[cinematic gate] funnel gap north ${gapAt(-58)}m, south ${gapAt(66)}m`);
  assert.ok(gapAt(-58) > gapAt(66) + 30, 'funnel wider at the French end');
  const front = (def, side) => {
    const xs = ag.units.filter(u => u.def === def && u.side === side).map(u => u.x);
    return Math.max(...xs) - Math.min(...xs);
  };
  assert.ok(front('frenchManAtArms1415', 'b') > front('longbowman', 'a'),
    'French vanguard wider than the English archer front');
});

test('agincourt gate: deployment shape and uncertainty text', () => {
  const by = (def) => ag.units.filter(u => u.def === def);
  const henry = by('henryV')[0], maa = by('englishManAtArms1415');
  assert.ok(Math.abs(henry.x) < 5 && henry.z < 84, 'Henry centre, in/just behind the line');
  assert.ok(maa.every(u => Math.abs(u.x) <= 28), 'men-at-arms centre');
  // Wedges between the battles (|x|=14), larger wings on the flanks.
  const wedges = by('longbowman').filter(u => /wedge/.test(u.tag || ''));
  const wingArchers = by('longbowman').filter(u => /wing/.test(u.tag || ''));
  assert.equal(wedges.length, 2, 'archer wedge between each pair of battles');
  assert.ok(wedges.every(u => Math.abs(u.x) === 14 && u.z < maa[0].z), 'wedges forward, between battles');
  assert.ok(wingArchers.length === 6 && wingArchers.every(u => Math.abs(u.x) >= 42),
    'longbow wings on flanks into the wood edges');
  for (const s of [-1, 1]) assert.ok(
    Math.min(...by('longbowman').filter(u => Math.sign(u.x) === s).map(u => u.z)) < maa[0].z,
    'each longbow wing front forward of the centre');
  assert.ok(ag.features.filter(f => f.kind === 'stakes').every(f => f.z < 66),
    'stakes in front of the archers');
  const horns = by('frenchKnight1346');
  const vanZ = Math.min(...by('frenchManAtArms1415').map(u => u.z));
  assert.ok(horns.length === 2 && horns.every(u => u.z > vanZ - 20 && Math.abs(u.x) > 60),
    'mounted horns forward on both flanks');
  assert.ok(by('crossbowman').every(u => u.z < -90 && u.x < 0) && by('bombardCrewWest')[0].z < -90,
    'crossbows west rear only, guns behind them');
  assert.ok(ag.zones.some(z => z.kind === 'marsh' || z.kind === 'mud'), 'mud corridor zones');
  assert.match(MEDIEVAL_HISTORY.agincourt.forces, /Curry/);
  assert.match(MEDIEVAL_HISTORY.agincourt.uncertainty, /contested/);
});
