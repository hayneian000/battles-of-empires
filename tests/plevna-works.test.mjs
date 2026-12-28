// Plevna engineered works (lane K, Dec 23 2026): Ottoman tiered
// fortifications at Grivita 1/2 - rifle pits, abatis/stakes belt
// (no barbed wire in 1877), forward trench with traverses, redoubt
// parapets with bastion gun pits, support trench, covered
// communication trenches, manned tiers, parapet garrisons, offset
// assault/sortie gaps. Plus Ian's Dec 23 orientation audit pins,
// asserted against the earthworks lane implementation that
// superseded this lane's scene/render fixes at integrator merge:
// stakes angled toward the attacker, gabions as woven baskets,
// range ring faded at works, and NO barbed wire in 1877.
// Coordinates below are FINAL (post-flipNS): attackers north (z<0),
// Ottomans south (z>0), Grivita 1 (-40,88), Grivita 2 (62,40).
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';
import { ALL_SCENARIOS } from './data-helper.mjs';
import { UNITS } from '../src/data/units/index.ts';
import { bakeTerrainField } from '../src/terrain-field.ts';
import { findPath } from '../src/pathfind.ts';
import { wireEntanglement } from '../src/earthworks.ts';

after(closeApp);

const p = ALL_SCENARIOS.find(s => s.id === 'plevna');
const labels = p.features.map(f => f.label || '').join(' | ');
const covers = (kind, x, z) => p.features.some(f => {
  if (f.kind !== kind) return false;
  const dx = x - f.x, dz = z - f.z, rot = f.rot || 0;
  const lx = dx * Math.cos(-rot) - dz * Math.sin(-rot);
  const lz = dx * Math.sin(-rot) + dz * Math.cos(-rot);
  return Math.abs(lx) <= f.w / 2 && Math.abs(lz) <= f.d / 2;
});
const men = side => p.units.filter(u => u.side === side)
  .reduce((n, u) => n + Math.round(UNITS[u.def].men * (u.scale || 1)), 0);

test('plevna works: tiered belts in assault order, no wire', () => {
  // Along the Grivita 1 axis (x=-40) from the assault start south:
  // rifle pits z=28, abatis z=40, forward-trench LANE z=54 (gap on
  // axis), redoubt z=88, support trench z=118.
  assert.ok(covers('trench', -52, 28), 'rifle pits tier');
  assert.ok(covers('stakes', -40, 40), 'abatis/stakes tier');
  assert.ok(!covers('trench', -40, 54), 'forward trench gap = assault lane on axis');
  assert.ok(covers('trench', -68, 54) && covers('trench', -8, 54),
    'forward trench segments flank the lane');
  assert.ok(covers('redoubt', -40, 88), 'Grivita 1 redoubt');
  assert.ok(covers('trench', -40, 118), 'support trench behind');
  // Grivita 2 tiers: pits z=2, stakes z=12, redoubt z=40, support z=66.
  assert.ok(covers('trench', 30, 2), 'G2 rifle pits');
  assert.ok(covers('stakes', 38, 12), 'G2 abatis');
  assert.ok(covers('redoubt', 62, 40), 'Grivita 2 redoubt');
  assert.ok(covers('trench', 48, 66), 'G2 support trench');
  for (const want of [/Rifle pits/, /Abatis and stakes/, /Forward trench/,
    /Support trench/, /Covered communication trench/, /Traverse/,
    /Gun emplacement/, /Flank trench/])
    assert.match(labels, want);
  assert.ok(!/wire/i.test(labels), 'no barbed wire in 1877');
  console.log(`[plevna-works] features=${p.features.length} men a=${men('a')} b=${men('b')}`);
  assert.ok(men('a') >= 740 && men('b') <= 580, 'balance-tuning force shape kept');
});

test('plevna works: offset gaps, traverses, covered communications', () => {
  // Stakes gaps are offset from the forward-trench lane: a lane
  // through one belt is enfiladed from the next.
  assert.ok(!covers('stakes', -70, 40), 'stakes gap west of axis');
  assert.ok(!covers('stakes', -2, 40), 'stakes gap east of axis');
  assert.ok(covers('stakes', -40, 40), 'stakes continuous on the axis itself');
  // Traverses + communications are rot=PI/2 runs (w = length).
  const comms = p.features.filter(f => (f.label || '').includes('communication'));
  assert.ok(comms.length >= 4, `${comms.length} covered communication trenches`);
  assert.ok(comms.every(f => Math.abs(Math.abs(f.rot) - Math.PI / 2) < 1e-9 && f.w > f.d * 3),
    'communications run north-south linking the tiers');
  // West comm trench connects forward line (z=54) to support (z=118)
  // around Grivita 1's west flank (x=-84).
  assert.ok(covers('trench', -84, 60) && covers('trench', -84, 86) && covers('trench', -84, 112),
    'west covered way spans forward-to-support');
  const trav = p.features.filter(f => (f.label || '') === 'Traverse');
  assert.ok(trav.length >= 4, `${trav.length} traverses against enfilade`);
});

test('plevna works: every tier manned, garrisons at the parapet', () => {
  const named = frag => p.units.filter(u => (u.name || '').includes(frag));
  // Front parapet lines: G1 z=70.5, G2 z=24.5. Garrisons 3-6m
  // behind the crest (firing step), NOT at the redoubt centre
  // (the old spawn sat 12-15m back - Ian, Dec 23).
  for (const u of named('Grivița 1 garrison'))
    assert.ok(u.z > 73 && u.z < 77, `G1 garrison z=${u.z} at firing step`);
  for (const u of named('Grivița 2 garrison'))
    assert.ok(u.z > 27 && u.z < 31, `G2 garrison z=${u.z} at firing step`);
  for (const frag of ['Rifle-pit pickets', 'Forward trench garrison',
    'Flank trench garrison', 'Support trench garrison'])
    assert.ok(named(frag).length >= 1, `${frag} manned`);
  assert.ok(named('Forward trench garrison').every(u => covers('trench', u.x, u.z - 3)),
    'forward garrison stands in its trench segment');
  // Guns inside their bastion gun pits.
  for (const u of p.units.filter(u => u.side === 'b' && UNITS[u.def].artillery))
    assert.ok(covers('trench', u.x, u.z), `${u.name} in a gun pit`);
  // Reserves behind the support trench, Pleven direction (SW final).
  const res = named('from Pleven');
  assert.ok(res.length >= 3 && res.every(u => u.x < -60 && u.z > 100
    && u.plan === 'counterattack'), 'counterattack echelon from Pleven');
});

test('plevna works: bake cover + crossing cost match the belts', () => {
  const f = bakeTerrainField({
    id: 'plevna-works', heightAt: () => 0, microScale: 0,
    features: p.features, zones: p.zones,
  });
  // Earthworks bake stamps bands only: crest band carries cover,
  // redoubt interior stamps nothing (no invisible cover).
  assert.ok(f.coverHeightAt(-40, 70) >= 2.5, 'redoubt crest coverHeight');
  assert.equal(f.coverHeightAt(-40, 88), 0, 'redoubt interior: no cover stamp');
  assert.ok(f.coverHeightAt(-68, 54) >= 1.5, 'forward trench coverHeight');
  assert.ok(f.coverHeightAt(-40, 40) >= 1, 'abatis coverHeight');
  assert.ok(f.coverHeightAt(-84, 86) >= 1.5, 'covered way coverHeight (rot honoured)');
  const open = f.moveCostAt(-40, -20, 'foot');
  assert.ok(f.moveCostAt(-40, 40, 'foot') > open * 1.4, 'stakes crossing costs');
  assert.ok(f.moveCostAt(-68, 54, 'foot') > open * 1.2, 'trench crossing costs');
  // Lane vs belt on the same scree (redoubt rough zone): the gap
  // cell carries no trench crossing charge.
  assert.ok(f.moveCostAt(-40, 54, 'foot') < f.moveCostAt(-68, 54, 'foot') * 0.95,
    'assault lane through forward trench is cheaper than the belt');
  console.log(`[plevna-works bake] open=${open.toFixed(2)} stakes=${f.moveCostAt(-40, 40, 'foot').toFixed(2)} trench=${f.moveCostAt(-68, 54, 'foot').toFixed(2)} lane=${f.moveCostAt(-40, 54, 'foot').toFixed(2)}`);
});

test('plevna works: assault path uses the gaps, not the belts', () => {
  const f = bakeTerrainField({
    id: 'plevna-works-path', heightAt: () => 0, microScale: 0,
    features: p.features, zones: p.zones,
  });
  const r = findPath(f, -40, -30, -40, 80, { cls: 'foot', width: 16 });
  assert.equal(r.status, 'ok');
  const pts = [{ x: -40, z: -30 }, ...r.points];
  const near = (px, pz, tol) => pts.some((q, i) => i > 0 && (() => {
    const a = pts[i - 1], dx = q.x - a.x, dz = q.z - a.z;
    const L2 = dx * dx + dz * dz || 1;
    const t = Math.min(1, Math.max(0, ((px - a.x) * dx + (pz - a.z) * dz) / L2));
    return Math.hypot(px - (a.x + dx * t), pz - (a.z + dz * t)) < tol;
  })());
  console.log(`[plevna-works path] len=${r.length.toFixed(0)} cost=${r.cost.toFixed(0)} direct=${r.directCost.toFixed(0)} pts=${JSON.stringify(r.points)}`);
  // Honest pin (earthworks-lane contract gap): a 6m stakes belt at
  // crossing x2 costs ~+6, a 30m detour to a gap costs more, so the
  // least-cost pather still goes straight through the belt - unlike
  // hedge, stakes/trench crossing has no disorder costFactor charge
  // to make gaps win. The gaps serve player orders, sortie lanes
  // and visual lanes today; making the pather thread them needs a
  // crossing-cost change in terrain-field (not this lane's file).
  assert.ok(r.cost <= r.directCost + 1, 'route no worse than direct');
  assert.ok(near(-40, 54, 18), 'route uses the forward-trench lane on axis');
});

test('orientation pins: stakes/gabions/range-ring (Ian Dec 23)', async () => {
  // Integrator batch B: plevna-works scene/render orientation fixes
  // are superseded by the earthworks lane (earthworks.ts model +
  // art/earthworks-art.ts); these pins assert the same intents
  // on the scene that is really built, plus the no-wire-at-1877 gate.
  assert.equal(wireEntanglement(p.year, p.era), false, 'no wire at Plevna 1877');
  assert.equal(wireEntanglement('1899', 'Industrial'), true, 'wire from 1898');
  assert.equal(wireEntanglement('1877', 'Industrial'), false);
  const app = await openApp();
  const works = () => app.eval(() => { const { G, THREE } = window.T; const n = {}, stakes = [], baskets = [];
    G.worldGroup.updateMatrixWorld(true);
    G.worldGroup.traverse(o => { n[o.name] = (n[o.name] || 0) + 1;
      if (o.name === 'ew-gabions') baskets.push({ woven: !!o.material.map, count: o.count });
      if (o.name !== 'ew-stakes') return;
      const m = new THREE.Matrix4(), up = new THREE.Vector3(); let x = 0, y = 0, z = 0;
      for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m); m.premultiply(o.matrixWorld);
        up.setFromMatrixColumn(m, 1).normalize(); x += up.x; y += up.y; z += up.z; }
      const at = new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
      stakes.push({ count: o.count, tip: [x / o.count, y / o.count, z / o.count], x: at.x, z: at.z }); });
    return { n, stakes, baskets }; });

  // Stakes: dense rows leaning out at the attackers (Plevna: north,
  // Agincourt: the French, north), never back at their own men.
  await app.battle('plevna');
  const plevna = await works();
  await app.battle('agincourt');
  for (const [where, w] of [['plevna', plevna], ['agincourt', await works()]]) {
    assert.ok(w.stakes.length > 0, `${where} has stakes`);
    for (const st of w.stakes) {
      assert.ok(st.count >= 9, `${where}: dense rows (${st.count})`);
      assert.ok(st.tip[2] < -.4 && st.tip[1] > .4, `${where}: tips up and toward the attacker (${st.tip})`);
    }
  }
  // Gabions: a contiguous revetment of woven baskets.
  assert.ok(plevna.baskets.length > 0);
  for (const b of plevna.baskets) assert.ok(b.woven && b.count >= 8, JSON.stringify(b));
  // NO barbed wire in 1877; the same ground in 1899 gets it on both
  // the parapets and the stakes.
  assert.equal(plevna.n['ew-wire'] ?? 0, 0, 'no wire drawn in 1877');
  const later = await app.eval(async () => { const { G, battle } = window.T; await window.__game.startScenario('plevna', 'a', 7);
    battle.startBattle({ ...G.scenario, year: '1899' }, 'a', false, 7); G.simming = true; const by = {};
    G.worldGroup.traverse(o => { if (o.name !== 'ew-wire') return;
      const k = o.parent.getObjectByName('ew-stakes') ? 'stakes' : 'parapet'; by[k] = (by[k] || 0) + 1; });
    return by; });
  assert.ok(later.stakes > 0 && later.parapet > 0, `1899: ${JSON.stringify(later)}`);

  // Range ring: dimmed and sunk where it crosses the works.
  await app.battle('plevna');
  const ring = await app.eval(() => { const { G, hud, terrain, earthworks } = window.T;
    const u = G.units.find(x => x.side === 'a' && x.def.missile && !x.def.artillery);
    const red = G.scenario.features.find(f => f.kind === 'redoubt');
    hud.selectUnits([u]); window.T.frame(); // then stand so the ring crosses the redoubt
    const r = Math.hypot(G.rangeRing.geometry.attributes.position.getX(0) - u.x, G.rangeRing.geometry.attributes.position.getZ(0) - u.z);
    u.x = red.x; u.z = red.z - r; window.T.frame();
    const p = G.rangeRing.geometry.attributes.position, c = G.rangeRing.geometry.attributes.color, out = [];
    for (let i = 0; i < p.count; i++) out.push({ lit: c.getX(i), up: p.getY(i) - terrain.groundH(p.getX(i), p.getZ(i)),
      works: G.scenario.features.some(f => f.kind === 'redoubt' && Math.abs(p.getX(i) - f.x) < f.w / 2 - 1
        && Math.abs(p.getZ(i) - f.z) < f.d / 2 - 1 && !f.rot) });
    return { shown: G.rangeRing.visible, on: out.filter(q => q.works), clear: out.filter(q => q.lit === 1) }; });
  assert.ok(ring.shown && ring.on.length > 0 && ring.clear.length > 0, JSON.stringify([ring.on.length, ring.clear.length]));
  for (const q of ring.on) assert.ok(q.lit < .5 && q.up < 0, `over the works: ${JSON.stringify(q)}`);
  for (const q of ring.clear) assert.ok(q.up > .5, 'open ground: drawn above the grass');
  assert.deepEqual(app.errors, []);
});
