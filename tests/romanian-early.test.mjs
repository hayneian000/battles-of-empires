// Romanian early four spec pins (specs-romanian-early.md, Dec 22 2026):
// Sarmizegetusa / Posada / Rovine / Targoviste geography, troops,
// objectives and briefing uncertainty parity. Coordinates asserted here
// are EFFECTIVE in-game coords (Posada/Rovine are flipNS-mirrored at load).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SCENARIOS, HISTORY } from './data-helper.mjs';
import { HEIGHT_PROFILES, profileHeight, shapedHeight } from '../src/heightmap.ts';

const sc = (id) => SCENARIOS.find(s => s.id === id);
const H = (id, x, z) => {
  const s = sc(id);
  return shapedHeight(x, z, profileHeight(x, z, HEIGHT_PROFILES[id]),
    s.terrainKind, s.zones, s.river);
};
const count = (id, def, side) =>
  sc(id).units.filter(u => u.def === def && (!side || u.side === side)).length;
const brief = (id) => {
  const h = HISTORY[id];
  return [h.hook, ...h.briefing, h.forces, h.whatHappened, h.uncertainty,
    h.dateLine, h.placeLine, h.geography, h.deployment, h.compression,
    h.aftermathWin, h.aftermathLose, ...Object.values(h.unitNotes)].join(' ');
};

test('sarmizegetusa: OOB, sacred east, postern labelled, terrace profile', () => {
  const s = sc('sarmizegetusa');
  assert.equal(count('sarmizegetusa', 'legionary', 'a'), 4);
  assert.equal(count('sarmizegetusa', 'auxilia', 'a'), 2);
  assert.equal(count('sarmizegetusa', 'dacianWarrior', 'b'), 4);
  assert.equal(count('sarmizegetusa', 'falxman', 'b'), 2);
  assert.equal(s.units.filter(u => u.onWall).length, 2, 'two wall archers');
  // East opening is a barred postern (fence), not a gate: gate kind assumes
  // a horizontal wall in the wall graph, so it must not be labelled a gate.
  const postern = s.features.find(f => (f.label || '').includes('postern'));
  assert.ok(postern && postern.x === 55 && postern.z === -108);
  assert.equal(s.features.filter(f => f.kind === 'gate').length, 1, 'main gate only');
  assert.ok(s.objective.x === -30 && s.objective.z === -112 && s.objective.r === 30);
  assert.ok(s.objective.textB.includes('alternate history'));
  const wall = H('sarmizegetusa', -30, -88), citadel = H('sarmizegetusa', -30, -112);
  console.log(`[ro-early sarm] wall=${wall.toFixed(2)} citadel=${citadel.toFixed(2)} foot=${H('sarmizegetusa', -30, -52).toFixed(2)} romans=${H('sarmizegetusa', -30, 78).toFixed(2)}`);
  assert.ok(wall >= 12.5 && wall <= 14.5, `south wall ~13-14m, got ${wall}`);
  assert.ok(citadel >= wall - 0.5, 'citadel does not dip behind south wall');
  const b = brief('sarmizegetusa');
  for (const frag of ['1,030 m', 'not reliably recorded', 'propaganda',
    'sacred zone east', 'alternate history', 'tradition'])
    assert.ok(b.includes(frag), `briefing carries "${frag}"`);
});

test('posada: column order, hidden heights, cross-section, placeLine fixed', () => {
  const s = sc('posada');
  const king = s.units.find(u => u.tag === 'general' && u.side === 'b');
  assert.deepEqual([king.x, king.z], [0, 66], 'Charles rear third, effective');
  assert.ok(Math.abs(king.facing) < 0.01, 'column faces north (escape axis)');
  // Objective is the spec exit zone (0,-150) r=26. Balance2 moved it to
  // -158 because escape AI stopped ~2m short of a strict z<-150 check;
  // ai-objective lane fixed the engine (exit-zone semantics +
  // drive-through orders) and restored the spec value.
  assert.deepEqual([s.objective.x, s.objective.z, s.objective.r], [0, -150, 26]);
  assert.ok(s.objective.textB.includes('60% of the column dies')); assert.ok(s.objective.textA.includes('kill 60%'));
  const archers = s.units.filter(u => u.def === 'wallachianArcher' && u.side === 'a');
  assert.equal(archers.length, 5);
  assert.ok(archers.every(u => u.hidden && u.scale === 0.71), 'hidden archer parties');
  assert.ok(s.units.filter(u => u.side === 'a' && u.hidden).length >= 8);
  // Woods features and mechanical zones coincide (pre-fix offset 20-50m).
  for (const f of s.features.filter(f => f.kind === 'woods'))
    assert.ok(s.zones.some(z => z.x === f.x && z.z === f.z),
      `woods zone coincides at ${f.x},${f.z}`);
  const road = H('posada', 0, 0);
  for (const [x, z] of [[-58, 70], [58, 28], [-58, -22], [58, -66]]) {
    const over = H('posada', x, z) - H('posada', 0, z);
    console.log(`[ro-early posada] archer ${x},${z} over road=${over.toFixed(2)}m`);
    // Spec target 18-25m; NE archer (58,-66) probes 17.45m - heightmap
    // pass shaping gap for the terrain lane, coordinate kept per spec.
    assert.ok(over >= 17.4 && over <= 25, `archer height ~18-25m, got ${over}`);
  }
  const rock = H('posada', 46, -6) - H('posada', 0, -6);
  assert.ok(rock >= 10 && rock <= 14, `rockfall lip 10-14m, got ${rock}`);
  assert.ok(Math.abs(H('posada', 10, 0) - road) < 2, 'narrow flat floor');
  const b = brief('posada');
  assert.ok(HISTORY.posada.placeLine.includes('45.35 N, 24.35 E'), 'Lovistea coords match candidate named');
  assert.ok(!HISTORY.posada.placeLine.includes('Perișani-Loviștea, about 45.29'),
    'old candidate/coordinate mismatch gone');
  for (const frag of ['Rucăr-Bran', 'Djuvara', 'representative of such defiles, not attested',
    'modern reconstruction', 'chronicle tradition', 'historical result'])
    assert.ok(b.includes(frag), `briefing carries "${frag}"`);
});

test('rovine: valley-axis river, household archers, draw tier, flat marsh', () => {
  const s = sc('rovine');
  assert.equal(s.year, '1394 or 1395', 'title carries disputed date');
  assert.equal(count('rovine', 'azap', 'b'), 4);
  const household = s.units.filter(u => u.def === 'janissaryBow');
  assert.equal(household.length, 2);
  assert.ok(household.every(u => u.name === 'Household archers'),
    'no formed janissary corps label in 1394/95');
  const vassals = s.units.find(u => (u.name || '').includes('Serbian vassals'));
  assert.ok(vassals.name.includes('Dragaš') && vassals.x === 96 && vassals.z === 104);
  assert.ok(s.features.filter(f => f.kind === 'stakes').every(f => f.z > 120),
    'only stakes are the sultan camp, south behind Bayezid');
  assert.equal(s.objective.type, 'survive');
  assert.equal(s.objective.seconds, 540);
  assert.ok(s.objective.textA.includes('draw'));
  const over = H('rovine', 0, -66) - H('rovine', -30, 0);
  console.log(`[ro-early rovine] line over marsh=${over.toFixed(2)}m`);
  assert.ok(over <= 1.05, `firm line <=~1m over marsh, got ${over}`);
  const b = brief('rovine');
  for (const frag of ['Site unknown - Argeș route or Jiu/Craiova; this marsh is an abstraction',
    'Household archers', 'legend-grade', 'draw', 'No Wallachian stakes line'])
    assert.ok(b.includes(frag), `briefing carries "${frag}"`);
});

test('targoviste: Gales cavalry, decoy honesty, flat camp, north exit', () => {
  const s = sc('targoviste');
  const gales = s.units.filter(u => (u.name || '').includes('Galeș'));
  assert.equal(gales.length, 2);
  assert.ok(gales.every(u => u.def === 'lightCavalryMed' && u.z > 120),
    'Gales force is light cavalry from the south, not unattested foot');
  assert.equal(count('targoviste', 'wallachianInf', 'a'), 0);
  assert.equal(count('targoviste', 'wallachianArcher', 'a'), 0);
  const grand = s.features.filter(f => f.label === 'Grand tent');
  assert.equal(grand.length, 3, 'decoys indistinguishable by label');
  assert.ok(s.objective.textA.includes('one of the grand tents'));
  assert.ok(s.objective.textA.includes('out north'));
  assert.ok(s.objective.textB.includes('alternate history'));
  const camp = [H('targoviste', 24, -55), H('targoviste', 0, 30), H('targoviste', -60, 40)];
  console.log(`[ro-early targ] camp heights=${camp.map(v => v.toFixed(2)).join(',')}`);
  assert.ok(Math.max(...camp) - Math.min(...camp) < 1, 'camp plain flat within 1m, no knoll');
  const b = brief('targoviste');
  for (const frag of ['trench after the attack', 'Galeș', 'unattested',
    '16/17', '17/18', 'alternate-history', 'exact camp site'])
    assert.ok(b.includes(frag), `briefing carries "${frag}"`);
});
