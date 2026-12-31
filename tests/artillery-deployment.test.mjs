// Artillery deployment visuals (lane I): crews stood gunless through
// deployment because gun groups are created at the world origin and
// only the battle sim positioned them - deployment has no sim ticks.
// Pins: every artillery type has a buildable gun model with a real
// instance count, authored scenarios' expected gun totals, and guns
// standing with their crews on the running app (tests/app-harness.mjs).
// Live positions/rotation/crew distance: scripts/qa-arty-deploy.mjs.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';
import { ARTILLERY } from '../src/data/weapons/artillery.ts';
import { UNITS } from '../src/data/units/index.ts';
import { buildBallista, buildCannon } from '../src/art/equipment.ts';
import { ALL_SCENARIOS } from './data-helper.mjs';

// Mirror of scene.buildGun's model choice, compared with the real one
// below so this table cannot drift from the shipped mapping.
const modelFor = (key) => ARTILLERY[key].bolt ? buildBallista()
  : buildCannon(key === 'cannon1877' ? '1877' : key === 'bombard' ? 'bombard' : '1700');

test('instance count: every artillery type builds its full battery', () => {
  const types = Object.keys(ARTILLERY).sort();
  assert.deepEqual(types,
    ['ballista', 'bombard', 'cannon1700', 'cannon1877', 'gun3', 'gun4', 'gun6', 'gun8', 'scorpion']);
  let totalPieces = 0, totalMeshes = 0;
  for (const key of types) {
    const art = ARTILLERY[key];
    assert.ok(art.guns >= 2 && art.guns <= 4, `${key} guns ${art.guns}`);
    for (let i = 0; i < art.guns; i++) {
      const g = modelFor(key);
      // One merged vertex-color mesh + one steel mesh per piece:
      // barrel/carriage/trail/kit all ride in these two draw calls.
      assert.equal(g.children.length, 2, `${key} piece ${i} mesh count`);
      for (const mesh of g.children) {
        const pos = mesh.geometry.getAttribute('position');
        assert.ok(pos && pos.count > 100, `${key} mesh has geometry`);
        mesh.geometry.computeBoundingBox();
        const bb = mesh.geometry.boundingBox;
        assert.ok(bb.max.x - bb.min.x > 1 && bb.max.y - bb.min.y > 0.5,
          `${key} mesh has real extent`);
      }
      totalPieces++; totalMeshes += g.children.length;
    }
    // A unit def fields this type (no orphan artillery table rows).
    assert.ok(Object.values(UNITS).some(d => d.artillery === key),
      `${key} fielded by some unit def`);
  }
  console.log(`[arty instances] ${types.length} types, ${totalPieces} pieces ` +
    `per full set, ${totalMeshes} merged meshes`);
  assert.equal(totalPieces, 3 + 3 + 2 + 4 + 4 + (3 + 3 + 4 + 4)); // last four: American war guns
  assert.equal(totalMeshes, totalPieces * 2);
});

test('instance count: authored scenarios expect dressed gun totals', () => {
  const byScenario = {};
  for (const sc of ALL_SCENARIOS) {
    let pieces = 0;
    for (const spawn of sc.units) {
      const def = UNITS[spawn.def];
      if (def?.artillery) pieces += ARTILLERY[def.artillery].guns;
    }
    if (pieces) byScenario[sc.id] = pieces;
  }
  console.log('[arty instances] scenario gun totals', JSON.stringify(byScenario));
  // Spot totals from authored spawns (batteries x pieces per battery).
  assert.equal(byScenario.sarmizegetusa, 3 + 3, 'ballista + scorpion');
  assert.equal(byScenario.plevna, 4 * 4, 'two Romanian + two Ottoman batteries');
  assert.equal(byScenario.vaslui, 2 + 2 + 2, 'two Moldavian + one Ottoman');
  assert.ok(Object.keys(byScenario).length >= 6,
    'artillery appears across the roster');
});

let app;
before(async () => { app = await openApp(); });
after(closeApp);
/** Every battery: its pieces against its crew, slots and the ground. */
const batteries = () => app.eval(() => { const { G, terrain, units, earthworks } = window.T; window.T.frame();
  const floor = p => terrain.groundH(p.x, p.z) + earthworks.surfaceHAt(G.scenario.features, p.x, p.z); // pits included
  return G.units.filter(u => u.def.artillery && !u.onWall).map(u => {
    const men = u.men.filter(m => m.alive), p = u.guns.map(g => g.group.position);
    return { side: u.side, name: u.name, seen: units.unitVisible(u), shown: u.guns.map(g => g.group.visible),
      gap: p.slice(1).map((q, i) => +Math.hypot(q.x - p[i].x, q.z - p[i].z).toFixed(2)),
      off: Math.hypot(p.reduce((s, q) => s + q.x, 0) / p.length - u.x, p.reduce((s, q) => s + q.z, 0) / p.length - u.z),
      crew: Math.max(...p.map(q => Math.min(...men.map(m => Math.hypot(m.x - q.x, m.z - q.z))))),
      turned: u.guns.every(g => Math.abs(g.group.rotation.y + u.facing) < 1e-6),
      sunk: Math.min(...p.map(q => q.y - floor(q)), ...men.map(m => m.y - floor(m))) }; }); });
const beside = (b, what) => {
  assert.ok(b.gap.every(g => g === 9), `${what}: 9m between pieces (${b.gap})`);
  assert.ok(b.off < 0.1 && b.crew < 6, `${what}: guns with their crew (${b.crew.toFixed(1)}m, ${b.off})`);
  assert.ok(b.turned, `${what}: facing with the battery`);
  assert.ok(b.sunk > -0.01, `${what}: nothing sunk in the ground`);
};
const deploy = async sel => { await app.eval(() => window.T.menu.backToMenu()); await app.click(sel);
  await app.waitFor(() => window.T.G.phase === 'deployment'); };

test('guns hidden at origin until dressed, one model per type', async () => {
  const built = await app.eval(keys => keys.map(k => { const g = window.T.scene.buildGun(k).group;
    return { name: g.name, visible: g.visible, verts: g.children.map(c => c.geometry.getAttribute('position').count) }; }),
  Object.keys(ARTILLERY));
  Object.keys(ARTILLERY).forEach((k, i) => assert.deepEqual(built[i], { name: `gun:${k}`, visible: false,
    verts: modelFor(k).children.map(c => c.geometry.getAttribute('position').count) }));
});

test('deployment dresses spawns, move/rotate re-dresses guns+crew', async () => {
  await deploy('#testBtn');
  const all = await batteries();
  assert.ok(all.some(b => b.side === 'a') && all.some(b => b.side === 'b'));
  for (const b of all) { beside(b, `${b.side} ${b.name}`);
    assert.ok(b.shown.every(v => v === b.seen), 'pieces show exactly when their battery is seen'); }
  assert.ok(all.filter(b => b.side === 'a').every(b => b.shown.every(Boolean)), 'your own always');
  await app.eval(() => { const u = window.T.G.units.find(x => x.side === 'a' && x.def.artillery);
    window.T.deployment.placeUnit(u, u.x + 12, u.z + 4, u.facing + 0.6); });
  beside((await batteries()).find(b => b.side === 'a'), 'after a move and a turn');
});

test('battle start and non-battle render dress guns', async () => {
  for (const id of ['custom', 'plevna']) {
    await app.battle(id); // no sim tick has run yet
    const all = await batteries(); assert.ok(all.length >= 2);
    for (const b of all) beside(b, `${id} ${b.name}`);
    assert.ok(all.filter(b => b.side === 'a').every(b => b.shown.every(Boolean)), `${id}: visible on the first frame`);
  }
  // outside battle the renderer alone keeps them placed, and hides a dead crew's guns
  await deploy('#testBtn');
  const lost = await app.eval(() => { const { G } = window.T, [u, v] = G.units.filter(x => x.side === 'a' && x.def.artillery);
    u.guns.forEach(g => { g.group.position.set(0, 0, 0); g.group.visible = false; });
    v.men.slice(2).forEach(m => { m.alive = false; }); return [u, v].map(x => G.units.filter(y => y.def.artillery).indexOf(x)); });
  const after2 = await batteries();
  beside(after2[lost[0]], 'renderer net'); assert.ok(after2[lost[0]].shown.every(Boolean));
  assert.ok(after2[lost[1]].shown.every(v => !v), 'two men cannot man a battery');
  assert.deepEqual(app.errors, []);
});
