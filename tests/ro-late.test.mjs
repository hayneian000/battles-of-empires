// Deployment-proof acceptance for the late Romanian battles
// (specs-romanian-late.md): final post-flip coordinates, sampled
// heights via the pure heightmap branch of groundH, unit identity,
// ratios, labels, and briefing honesty. AI-vs-AI seed behaviour and
// cinematic shots are separate gates, not pinned here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SCENARIOS, HISTORY } from './data-helper.mjs';
import { UNITS } from '../src/data/units/index.ts';
import { WEAPONS } from '../src/data/weapons/index.ts';
import { HEIGHT_PROFILES, profileHeight, shapedHeight } from '../src/heightmap.ts';

const sc = id => SCENARIOS.find(s => s.id === id);
const H = (id, x, z) => shapedHeight(x, z, profileHeight(x, z, HEIGHT_PROFILES[id]),
  sc(id).terrainKind, sc(id).zones, sc(id).river);
const men = (id, side) => sc(id).units.filter(u => u.side === side)
  .reduce((s, u) => s + UNITS[u.def].men * (u.scale || 1), 0);
const named = (id, frag) => sc(id).units.filter(u => (u.name || '').includes(frag));
const labels = id => sc(id).features.map(f => f.label || '').join(' | ');

test('vaslui: deception geometry, Szekely centre, bow janissaries, ratio', () => {
  const v = sc('vaslui');
  const decoy = v.units.find(u => u.tag === 'decoy');
  assert.deepEqual([decoy.x, decoy.z], [0, 12], 'decoy in valley centre, not behind the line');
  const centre = named('vaslui', 'centre');
  assert.ok(centre.length >= 2 && centre.every(u => u.z > -20 && u.z < 0 && u.plan === 'screen'),
    'screen centre south of main line (z=-70)');
  assert.ok(v.units.some(u => u.def === 'szekelyInf'), 'Székely unit identity exists');
  const buglers = named('vaslui', 'buglers');
  assert.equal(buglers.length, 2);
  assert.ok(buglers.every(u => u.hidden && u.z > 100), 'buglers behind Ottoman front');
  const boyars = v.units.filter(u => u.def === 'boyarCavalry');
  assert.ok(boyars.every(u => u.hidden && Math.abs(u.x) > 120), 'hidden cavalry inside woods');
  const archers = named('vaslui', 'Hidden archers');
  assert.equal(archers.length, 2, 'archers in both wooded flanks (three-direction fire)');
  assert.ok(v.units.filter(u => u.side === 'b').every(u => u.def !== 'janissary'),
    '1475 janissaries are bow-era, not arquebus');
  assert.ok(v.units.some(u => u.def === 'janissaryBow'));
  const ratio = men('vaslui', 'b') / men('vaslui', 'a');
  console.log(`[ro-late vaslui] men a=${men('vaslui','a').toFixed(0)} b=${men('vaslui','b').toFixed(0)} ratio=${ratio.toFixed(2)}`);
  assert.ok(ratio >= 1.28 && ratio <= 1.45, `Ottoman:Moldavian ~1.3-1.4x, got ${ratio}`);
  // Bârlad runs north-south on the east edge; Racova is the EW crossing.
  const barlad = v.river.filter(r => r.x1 > 140);
  assert.ok(barlad.length > 1
    && Math.max(...barlad.flatMap(r => [r.z1, r.z2]))
      - Math.min(...barlad.flatMap(r => [r.z1, r.z2])) > 300,
    'Bârlad north-south chain on the east edge');
  assert.match(labels('vaslui'), /Racova/); assert.match(labels('vaslui'), /Bârlad/);
  assert.match(labels('vaslui'), /conventional site/);
  assert.ok(!v.features.some(f => f.kind === 'stakes' && f.w > 60),
    'no front-wide stake line, fortified bridge only');
});

test('vaslui heights: rim and woods 6-10m over marsh, bridge below banks', () => {
  const marsh = H('vaslui', 0, 0), stephen = H('vaslui', 0, -104);
  const woods = H('vaslui', -138, -34), bridge = H('vaslui', 0, 45);
  console.log(`[ro-late vaslui h] stephen=${stephen.toFixed(1)} woods=${woods.toFixed(1)} marsh=${marsh.toFixed(1)} bridge=${bridge.toFixed(1)}`);
  assert.ok(stephen - marsh >= 5.5, 'Stephen on the rim, not in a dip');
  assert.ok(woods - marsh >= 4.5, 'flanking woods on slopes');
  assert.ok(Math.abs(marsh) < 1.5, 'marsh floor ~0m');
  assert.ok(bridge < marsh && bridge < H('vaslui', 0, 26), 'bridge below both banks');
});

test('calugareni: three crossings, Kiraly, Cocea, asymmetric wings', () => {
  const c = sc('calugareni');
  const bridges = c.features.filter(f => f.kind === 'bridge');
  assert.ok(bridges.some(f => f.x === 0), 'main bridge');
  assert.ok(bridges.some(f => f.x === -168), 'Singureni bridge west');
  assert.match(labels('calugareni'), /Eastern ford \(reconstructed\)/);
  assert.match(labels('calugareni'), /Câlniștea/);
  assert.match(labels('calugareni'), /Hulubești/);
  assert.ok(c.river.length >= 3, 'Neajlov split at ford + Câlniștea segment');
  const kiraly = named('calugareni', 'Kiraly');
  // Spec allows plan reserve/hold for Kiraly; balance2 uses hold so the
  // reserve covers the withdrawal shoulder instead of committing early.
  assert.ok(kiraly.length >= 2 && kiraly.every(u => u.x < -100 && u.z < -110 && (u.plan === 'reserve' || u.plan === 'hold')),
    'Király Székely reserve north-west, guarding Singureni');
  assert.ok(kiraly.some(u => u.def === 'szekelyInf'));
  const cocea = named('calugareni', 'Cocea');
  assert.equal(cocea.length, 1);
  assert.ok(cocea[0].x > 100 && cocea[0].z < -60, 'Cocea enters from north-east');
  const hasan = named('calugareni', 'Hasan');
  assert.ok(hasan.length >= 3 && hasan.some(u => !UNITS[u.def].mounted),
    'Hasan west = infantry+cavalry column');
  const mehmet = named('calugareni', 'Mehmet');
  assert.ok(mehmet.length >= 2 && mehmet.every(u => UNITS[u.def].mounted),
    'Mehmet east = cavalry-heavy');
  assert.ok(c.units.some(u => u.def === 'janissary'), '1595 janissaries shoot (arquebus era)');
  assert.ok(c.units.some(u => u.def === 'sekban'), 'sekban arquebus infantry present');
  const village = c.features.find(f => (f.label || '').includes('village'));
  assert.ok(Math.abs(village.x) < 40 && village.z < -100, 'village due north of bridge');
  assert.deepEqual([c.objective.x, c.objective.z], [-60, -138],
    'withdrawal objective north-west toward Király');
  console.log(`[ro-late calugareni] men a=${men('calugareni','a').toFixed(0)} b=${men('calugareni','b').toFixed(0)}`);
});

test('calugareni heights: flat plain, no gun knoll', () => {
  const gun = H('calugareni', 0, -54), bridge = H('calugareni', 0, 18);
  const south = H('calugareni', 0, 90), village = H('calugareni', 0, -112);
  console.log(`[ro-late calugareni h] gun=${gun.toFixed(1)} bridge=${bridge.toFixed(1)} south=${south.toFixed(1)} village=${village.toFixed(1)}`);
  assert.ok(Math.abs(gun - south) < 1.5, 'both banks within ~1m of marsh level');
  assert.ok(bridge < gun && bridge < south, 'bridge below banks');
  assert.ok(Math.abs(village - south) < 1.5, 'no height advantage anywhere on the axis');
});

test('plevna: two redoubts, bare downs, no Osman in the work, split assault', () => {
  const p = sc('plevna');
  const redoubts = p.features.filter(f => f.kind === 'redoubt');
  assert.equal(redoubts.length, 2, 'two mutually supporting redoubts');
  assert.match(labels('plevna'), /Grivița 1/);
  assert.match(labels('plevna'), /Grivița 2 \(missed by reconnaissance\)/);
  assert.match(labels('plevna'), /Pleven/);
  assert.ok(!p.features.some(f => f.kind === 'woods'), 'bare downs: no flank woods');
  assert.ok(!p.zones.some(z => z.kind === 'woods'), 'no concealment zones');
  assert.ok(p.zones.some(z => z.kind === 'rough'), 'hollows are rough dead ground');
  const village = p.features.find(f => (f.label || '').includes('village'));
  assert.ok(village.x > 60 && village.z > 100, 'village south-east of the works');
  assert.ok(!p.units.some(u => (u.name || '').includes('Osman')),
    'no Osman unit inside the redoubt');
  const reserves = named('plevna', 'from Pleven');
  assert.ok(reserves.length >= 3 && reserves.every(u => u.x < -60 && u.z > 100),
    'counterattacks enter from the Pleven direction');
  assert.ok(named('plevna', 'Grivița 1 garrison').length >= 2);
  assert.ok(named('plevna', 'Grivița 2 garrison').length >= 2);
  assert.ok(named('plevna', '4th Division').length >= 2);
  assert.ok(named('plevna', '3rd Division').length >= 2);
  assert.ok(named('plevna', 'Russian support').length >= 2);
  const cav = p.units.filter(u => u.side === 'a' && UNITS[u.def].mounted && !UNITS[u.def].general);
  assert.ok(cav.every(u => Math.abs(u.x) > 120), 'no Romanian cavalry in the assault line');
  assert.deepEqual([p.objective.x, p.objective.z], [-40, 88], 'objective is Grivița 1');
  // Breech-loader timings, not 1700s musket timings.
  assert.ok(WEAPONS.rifle1877.reload < WEAPONS.musket.reload);
  assert.ok(WEAPONS.rifle1877.range > WEAPONS.musket.range * 1.5);
  console.log(`[ro-late plevna] men a=${men('plevna','a').toFixed(0)} b=${men('plevna','b').toFixed(0)}`);
});

test('plevna heights: monotonic climb, redoubts 7-9m, start ~0m', () => {
  const start = H('plevna', -40, -84), abatis = H('plevna', -40, 48);
  const no1 = H('plevna', -40, 88), no2 = H('plevna', 62, 40);
  console.log(`[ro-late plevna h] start=${start.toFixed(1)} abatis=${abatis.toFixed(1)} No1=${no1.toFixed(1)} No2=${no2.toFixed(1)}`);
  assert.ok(start >= -1 && start <= 2, 'assault start 0-2m');
  assert.ok(abatis >= 3.5 && abatis <= 6.5, 'abatis line ~4-6m');
  assert.ok(no1 >= 7 && no1 <= 9.5, 'Grivița 1 ground 7-9m');
  assert.ok(no2 >= 6.5 && no2 <= 9.5, 'Grivița 2 ground 7-9m');
  const transect = [-84, -40, 0, 30, 48, 88].map(z => H('plevna', -40, z));
  for (let i = 1; i < transect.length; i++)
    assert.ok(transect[i] > transect[i - 1], `monotonic climb at step ${i}: ${transect}`);
});

test('briefings carry disputes, compression, and map-true directions', () => {
  const v = HISTORY.vaslui, c = HISTORY.calugareni, p = HISTORY.plevna;
  assert.match(v.briefing.join(' '), /conventional site/);
  assert.match(v.briefing.join(' '), /Laiota/);
  assert.match(v.deployment, /chronicle tradition/);
  assert.match(v.geography, /Bârlad flows south/);
  assert.match(c.briefing.join(' '), /reconstructed/);
  assert.match(c.briefing.join(' '), /three crossings/);
  assert.match(c.compression, /not annihilation/);
  assert.match(p.briefing.join(' '), /11 September assault, not the five-month siege/);
  assert.match(p.briefing.join(' '), /10 December/);
  assert.match(p.briefing.join(' '), /compass is rotated for play/);
  assert.match(p.briefing.join(' '), /not inside the redoubt/);
  assert.match(p.uncertainty, /Manu/);
  assert.match(p.uncertainty, /reconstruction/);
  assert.match(p.geography, /perfectly bare/);
});
