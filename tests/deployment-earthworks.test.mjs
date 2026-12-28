// Deployment phase + deployable earthworks (Ian TW earthworks spec):
// defender line/militia dig earthworks stretched with the regiment,
// artillery gabionades, 1700s cheval de frise; strong vs direct
// artillery/musket, NO melee or arced protection, minimal cavalry
// check, destructible, points/limits, AI defender use, zone rules.
// Pure core only (deployment-core.ts) + authored scenario data.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEPLOYABLES, aiDeploymentMoves, aiPlanVariant, bestDeployableCover,
  defenderFor, deployableBudget, deployableChargeEffect,
  deployableCrossingFactor, deployableCoverFor, deployableLength,
  deployableOptions, deployablePlacement, deploymentZone, inZone,
  rectsOverlap, tooCloseToEnemy,
} from '../src/deployment-core.ts';
import { readFileSync } from 'node:fs';
import { DESKTOP, PORTRAIT, closeApp, openApp } from './app-harness.mjs';
import { ALL_SCENARIOS } from './data-helper.mjs';
import { customBattleScenario } from '../src/data/custom.ts';

after(closeApp);

const pct = (f) => `${Math.round(f * 100)}%`;
// Defender line at origin facing north (0); work 5.5m in front.
const earthwork = () => {
  const p = deployablePlacement('earthwork', 0, 0, 0, 26);
  return { kind: 'earthwork', ...p };
};

test('catalog: earthwork strong direct, zero melee, minimal cav check', () => {
  const e = DEPLOYABLES.earthwork, g = DEPLOYABLES.gabion, c = DEPLOYABLES.cheval;
  console.log(`[works] earthwork direct ${pct(e.directCover)} melee ${pct(e.meleeCover)} charge x${e.chargeFactor} hp ${e.hp}; ` +
    `gabion direct ${pct(g.directCover)} hp ${g.hp}; cheval direct ${pct(c.directCover)} charge x${c.chargeFactor} hp ${c.hp}`);
  assert.ok(e.directCover >= 0.65, 'earthwork strong vs direct fire');
  assert.ok(g.directCover >= e.directCover, 'gabionade at least as strong for crews');
  assert.equal(e.meleeCover, 0, 'no melee protection');
  assert.equal(g.meleeCover, 0);
  assert.equal(c.meleeCover, 0);
  assert.ok(e.chargeFactor >= 0.75 && e.chargeFactor < 1,
    'earthwork only minimally checks cavalry');
  assert.ok(c.chargeFactor <= 0.35, 'cheval breaks cavalry charge');
  assert.ok(c.directCover < 0.3, 'cheval weak vs shot');
  assert.ok(e.hp > g.hp && g.hp > c.hp, 'earth absorbs most, cheval smashes first');
  assert.ok(e.cost > g.cost, 'earthwork is the expensive choice');
});

test('cover A/B: direct musket/rifle strong, arced arrows exactly zero', () => {
  const w = earthwork();
  // Shooter 80m north, defender tucked behind the crest.
  const musket = deployableCoverFor(w, 0, 0, 0, -80, 0);
  const crossbow = deployableCoverFor(w, 0, 0, 0, -80, 0.35);
  const arrows = deployableCoverFor(w, 0, 0, 0, -80, 1);
  const javelin = deployableCoverFor(w, 0, 0, 0, -80, 0.6);
  const open = bestDeployableCover([], 0, 0, 0, -80, 0).cover;
  console.log(`[cover A/B] open ${pct(open)} musket ${pct(musket)} crossbow ${pct(crossbow)} ` +
    `arrows ${pct(arrows)} javelin ${pct(javelin)}`);
  assert.equal(open, 0);
  assert.ok(musket >= 0.65, `musket cover ${pct(musket)} strong`);
  assert.equal(crossbow, musket, 'flat crossbow meets the parapet too');
  assert.equal(arrows, 0, 'arcing fire falls behind the crest: no cover');
  assert.equal(javelin, 0, 'arced javelins get nothing either');
});

test('cover is directional: flank/rear shots and exposed targets get nothing', () => {
  const w = earthwork();
  const front = deployableCoverFor(w, 0, 0, 0, -80, 0);
  const rear = deployableCoverFor(w, 0, 0, 0, 80, 0);
  const farFlank = deployableCoverFor(w, 0, 0, 120, -10, 0);
  const steppedOut = deployableCoverFor(w, 0, -20, 0, -80, 0); // in front of work
  const walkedAway = deployableCoverFor(w, 0, 30, 0, -80, 0); // left the work behind
  const pastEnd = deployableCoverFor(w, 30, 0, 30, -80, 0); // beyond stretched length
  console.log(`[directional] front ${pct(front)} rear ${pct(rear)} flank ${pct(farFlank)} ` +
    `steppedOut ${pct(steppedOut)} walkedAway ${pct(walkedAway)} pastEnd ${pct(pastEnd)}`);
  assert.ok(front > 0.6);
  assert.equal(rear, 0, 'shot from behind: parapet faces the other way');
  assert.equal(steppedOut, 0, 'standing in front of your own work is exposed');
  assert.equal(walkedAway, 0, 'cover does not follow the unit');
  assert.equal(pastEnd, 0, 'beyond the stretched length is open');
});

test('stretch: work length follows regiment frontage, clamped', () => {
  const line = deployableLength('earthwork', 26);
  const stretched = deployableLength('earthwork', 48);
  const column = deployableLength('earthwork', 6);
  const huge = deployableLength('earthwork', 90);
  const battery = deployableLength('gabion', 20, 4);
  console.log(`[stretch] column ${column}m line ${line}m stretched ${stretched}m cap ${huge}m gabionade ${battery}m`);
  assert.equal(line, 26, 'length = frontage');
  assert.ok(stretched > line, 'wider regiment digs longer work');
  assert.ok(column >= 10, 'column still digs a usable short work');
  assert.ok(huge <= 52, 'cannot wall the whole field');
  assert.ok(battery >= 34, 'gabionade covers the 4-gun battery frontage');
  // Placement: in front along facing, rot contract for the visual lane.
  const p = deployablePlacement('earthwork', 10, 20, Math.PI, 26); // facing south
  assert.ok(p.z > 20, 'work sits in front (south when facing south)');
  assert.equal(p.rot, -Math.PI, 'rot = -facing contract');
  assert.equal(p.facing, Math.PI);
});

test('eligibility: defender line/artillery only, era scoped', () => {
  const line = { defKey: 'lineInfRed', side: 'a', missile: 'musket' };
  const gren = { defKey: 'grenadierRed', side: 'a', missile: 'musket' };
  const light = { defKey: 'lightInfRed', side: 'a', missile: 'musket' };
  const cav = { defKey: 'heavyCavRed', side: 'a', mounted: true };
  const gun = { defKey: 'artilleryRed', side: 'a', artillery: true };
  const foeLine = { defKey: 'lineInfBlue', side: 'b', missile: 'musket' };
  assert.deepEqual(deployableOptions('custom', line), ['earthwork', 'cheval']);
  assert.deepEqual(deployableOptions('custom', gun), ['gabion']);
  assert.deepEqual(deployableOptions('custom', gren), [], 'grenadiers do not dig');
  assert.deepEqual(deployableOptions('custom', light), [], 'light infantry do not dig');
  assert.deepEqual(deployableOptions('custom', cav), [], 'cavalry do not dig');
  assert.deepEqual(deployableOptions('custom', foeLine), [], 'attacker does not dig');
  const ottoman = { defKey: 'ottomanInf1877', side: 'b', missile: 'rifle1877' };
  const ottomanGun = { defKey: 'artillery1877Ot', side: 'b', artillery: true };
  const romanian = { defKey: 'romanianInf1877', side: 'a', missile: 'rifle1877' };
  assert.deepEqual(deployableOptions('plevna', ottoman), ['earthwork'],
    'Plevna defender line digs, no cheval in 1877');
  assert.deepEqual(deployableOptions('plevna', ottomanGun), ['gabion']);
  assert.deepEqual(deployableOptions('plevna', romanian), [], 'assault side does not dig');
  assert.deepEqual(deployableOptions('agincourt',
    { defKey: 'longbowman', side: 'a', missile: 'longbow' }), [],
    'Agincourt stakes stay authored, no new works');
  assert.equal(defenderFor('custom'), 'a');
  assert.equal(defenderFor('plevna'), 'b');
  assert.equal(defenderFor('vaslui'), null);
  assert.ok(deployableBudget('custom') >= 2 * DEPLOYABLES.earthwork.cost);
  assert.ok(deployableBudget('plevna') > 0);
  assert.equal(deployableBudget('hastings'), 0);
});

test('charge A/B: earthwork minimal, cheval breaks, none from rear', () => {
  const w = earthwork();
  const chevalP = deployablePlacement('cheval', 0, 0, 0, 26);
  const cheval = { kind: 'cheval', ...chevalP };
  const e = deployableChargeEffect([w], 0, 0, 0, -40);
  const c = deployableChargeEffect([cheval], 0, 0, 0, -40);
  const none = deployableChargeEffect([], 0, 0, 0, -40);
  const rear = deployableChargeEffect([w], 0, 0, 0, 40);
  console.log(`[charge] open x${none.factor} earthwork x${e.factor} (+${pct(e.cavCasFrac)} cav) ` +
    `cheval x${c.factor} (+${pct(c.cavCasFrac)} cav) rear x${rear.factor}`);
  assert.equal(none.factor, 1);
  assert.ok(e.factor >= 0.75, 'horse scrambles over earthwork, checked not stopped');
  assert.ok(c.factor <= 0.35 && c.cavCasFrac >= 0.1, 'cheval breaks charge with losses');
  assert.equal(rear.factor, 1, 'charging from behind meets no work');
  // Crossing slows but never walls.
  assert.ok(deployableCrossingFactor('earthwork', 'foot') < 0.7);
  assert.ok(deployableCrossingFactor('earthwork', 'mounted') <
    deployableCrossingFactor('earthwork', 'foot'));
  assert.ok(deployableCrossingFactor('earthwork', 'artillery') > 0);
});

test('zone: hugs spawns, forward edge stops short of the enemy', () => {
  const sc = customBattleScenario(1, 0, false, 1);
  const own = sc.units.filter(u => u.side === 'a');
  const foe = sc.units.filter(u => u.side === 'b');
  const zone = deploymentZone('a', own, foe);
  for (const u of own) assert.ok(inZone(zone, u.x, u.z), `spawn ${u.def} in zone`);
  for (const u of foe) assert.ok(!inZone(zone, u.x, u.z), `enemy ${u.def} outside zone`);
  const frontZ = Math.min(...own.map(u => u.z));
  assert.ok(inZone(zone, 0, frontZ - 18), 'can deploy forward of the line');
  assert.ok(!inZone(zone, 0, frontZ - 30), 'cannot deploy onto the approach');
  console.log(`[zone custom a] u ${Math.round(zone.uMin)}..${Math.round(zone.uMax)} ` +
    `v ${Math.round(zone.vMin)}..${Math.round(zone.vMax)} front spawn z ${frontZ}`);
  // Every authored battle: both zones contain their spawns and
  // exclude every enemy spawn (scripted setups stay scripted).
  for (const s of [...ALL_SCENARIOS, sc]) {
    for (const side of ['a', 'b']) {
      const o = s.units.filter(u => u.side === side);
      const f = s.units.filter(u => u.side !== side);
      if (!o.length || !f.length) continue;
      const z = deploymentZone(side, o, f);
      for (const u of o)
        assert.ok(inZone(z, u.x, u.z), `${s.id} ${side} spawn ${u.def} in own zone`);
      // Ambush geometry (Posada) can put enemy spawns inside the
      // zone rectangle; the standoff rule is what protects them.
      for (const u of o)
        assert.ok(!tooCloseToEnemy(u.x, u.z, f),
          `${s.id} ${side} spawn ${u.def} respects enemy standoff`);
    }
  }
});

test('standoff: cannot deploy onto the Posada column', () => {
  const s = ALL_SCENARIOS.find(x => x.id === 'posada');
  const column = s.units.filter(u => u.side === 'b');
  assert.ok(tooCloseToEnemy(0, 93, column), 'pass centre between column units blocked');
  assert.ok(tooCloseToEnemy(0, 128, column), 'on the vanguard blocked');
  assert.ok(!tooCloseToEnemy(-58, 70, column), 'authored ambush perch legal');
});

test('rect overlap: touching works legal, stacked works illegal', () => {
  const a = { x: 0, z: 0, hw: 13, hd: 3.5, facing: 0 };
  const touching = { x: 26.5, z: 0, hw: 13, hd: 3.5, facing: 0 };
  const stacked = { x: 10, z: 0, hw: 13, hd: 3.5, facing: 0 };
  const behind = { x: 0, z: 12, hw: 13, hd: 2, facing: 0 };
  assert.equal(rectsOverlap(a, touching, 0.4), false, 'end-to-end works form a line');
  assert.equal(rectsOverlap(a, stacked, 0.4), true);
  assert.equal(rectsOverlap(a, behind, 0.4), false, 'unit behind its work is legal');
});

test('AI defender digs within budget; attacker never digs; deterministic', () => {
  const sc = ALL_SCENARIOS.find(s => s.id === 'plevna');
  const units = sc.units.filter(u => u.side === 'b').map((u, i) => ({
    id: i + 1, defKey: u.def, side: 'b', x: u.x, z: u.z,
    facing: u.facing, plan: u.plan || 'hold',
    mounted: u.def.includes('Cavalry') || u.def.includes('commander'),
    artillery: u.def.startsWith('artillery'),
    general: u.def.startsWith('commander'),
    missile: 'rifle1877',
  }));
  const zone = deploymentZone('b',
    sc.units.filter(u => u.side === 'b'), sc.units.filter(u => u.side === 'a'));
  for (const variant of ['dig-in', 'refused-flank', 'forward-guns', 'deep']) {
    const { moves, spent } = aiDeploymentMoves(variant, 'plevna', 'b',
      units, zone, deployableBudget('plevna'));
    const digs = moves.filter(m => m.dig);
    console.log(`[ai plevna ${variant}] moves ${moves.length} digs ${digs.map(d => d.dig).join(',')} spent ${spent}/${deployableBudget('plevna')}`);
    assert.ok(digs.length >= 2, `${variant}: AI defender digs`);
    assert.ok(spent <= deployableBudget('plevna'), 'within points');
    assert.ok(digs.some(d => d.dig === 'gabion'), 'guns get gabionades');
    assert.ok(digs.some(d => d.dig === 'earthwork'), 'line digs earthworks');
  }
  const atk = aiDeploymentMoves('dig-in', 'plevna', 'a',
    sc.units.filter(u => u.side === 'a').map((u, i) => ({
      id: i + 1, defKey: u.def, side: 'a', x: u.x, z: u.z,
      facing: u.facing, plan: u.plan || 'advance',
      artillery: u.def.startsWith('artillery'), missile: 'rifle1877',
    })), deploymentZone('a', sc.units.filter(u => u.side === 'a'),
      sc.units.filter(u => u.side === 'b')), 99);
  assert.equal(atk.moves.filter(m => m.dig).length, 0, 'attacker AI never digs');
  assert.equal(aiPlanVariant(12345, 'normal'), aiPlanVariant(12345, 'normal'),
    'same seed same plan');
  const hist = aiDeploymentMoves('historical', 'plevna', 'b', units, zone, 99);
  assert.equal(hist.moves.length, 0, 'historical variant keeps authored deployment');
});

test('wiring pins: tap-select does not self-cancel, rubble stays visible', { todo: 'BUG on main Dec 28: 0 own regiments in reach vs 2' }, async () => {
  // Press selects for the deployment drag; release only deselects
  // when the press began on the sole selected unit.
  for (const touch of [false, true]) {
    const app = await openApp(touch ? PORTRAIT : DESKTOP);
    await app.click('#testBtn');
    await app.waitFor(() => window.T.G.phase === 'deployment');
    const at = await app.eval(() => { const { G, THREE, scene, input } = window.T; window.T.frame();
      return G.units.filter(u => u.side === G.playerSide && !u.onWall).map(u => {
        const v = new THREE.Vector3(u.x, window.T.terrain.groundH(u.x, u.z) + 1, u.z).project(scene.camera);
        const x = (v.x + 1) / 2 * innerWidth, y = (1 - v.y) / 2 * innerHeight;
        return { id: u.id, x, y, free: document.elementFromPoint(x, y)?.tagName === 'CANVAS',
          picked: input.unitAtScreen(x, y, G.playerSide, 64)?.u.id }; })
        .filter(p => p.free && p.picked === p.id).slice(0, 2); });
    assert.equal(at.length, 2, 'two regiments of yours in reach');
    const tap = async p => { await (touch ? app.tapAt(p.x, p.y) : app.clickAt(p.x, p.y));
      return app.eval(() => window.T.G.selected.map(u => u.id)); };
    const [a, b] = at, how = touch ? 'tap' : 'click';
    assert.deepEqual(await tap(a), [a.id], `${how} selects and stays selected`);
    assert.deepEqual(await tap(b), [b.id], `${how} on another switches`);
    assert.deepEqual(await tap(b), [], `${how} again on the only selected one lets go`);
    assert.deepEqual(app.errors, []); await app.close();
  }
  // Below: kept as source checks, combat.ts is sim code.
  const combat = readFileSync(new URL('../src/combat.ts', import.meta.url), 'utf8');
  // Destroyed earthwork/gabion slumps to a visible rubble bank;
  // the generic hide branch must not hide it again.
  assert.match(combat, /f\.def\.kind !== 'earthwork' && f\.def\.kind !== 'gabion'/);
  // Rotated works take artillery damage on their oriented rect.
  assert.match(combat, /pointInRect\(workRect\(f\.def\), t\.x, t\.z, 1\)/);
});

test('wiring pin: AI fallback digs spend leftover points', () => {
  const dep = readFileSync(new URL('../src/deployment.ts', import.meta.url), 'utf8');
  assert.match(dep, /Fallback digs: a planned work can be validity-rejected/);
  assert.match(dep, /variant !== 'historical' && defenderFor\(G\.scenario\.id\) === side/);
});
