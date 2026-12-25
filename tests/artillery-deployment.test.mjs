// Artillery deployment visuals (lane I): crews stood gunless through
// deployment because gun groups are created at the world origin and
// only the battle sim positioned them - deployment has no sim ticks.
// Pins: every artillery type has a buildable gun model with a real
// instance count, authored scenarios' expected gun totals, and the
// dressing wiring (scene hidden-until-dressed, deployment spawn
// dress + placeUnit, battle-start dress, render non-battle net).
// Live positions/rotation/crew distance: scripts/qa-arty-deploy.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ARTILLERY } from '../src/data/weapons/artillery.ts';
import { UNITS } from '../src/data/units/index.ts';
import { buildBallista, buildCannon } from '../src/art/equipment.ts';
import { ALL_SCENARIOS } from './data-helper.mjs';

const src = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');

// Mirror of scene.buildGun's model choice, pinned against its source
// below so this table cannot drift from the shipped mapping.
const modelFor = (key) => ARTILLERY[key].bolt ? buildBallista()
  : buildCannon(key === 'cannon1877' ? '1877' : key === 'bombard' ? 'bombard' : '1700');

test('instance count: every artillery type builds its full battery', () => {
  const types = Object.keys(ARTILLERY).sort();
  assert.deepEqual(types,
    ['ballista', 'bombard', 'cannon1700', 'cannon1877', 'scorpion']);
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
  assert.equal(totalPieces, 3 + 3 + 2 + 4 + 4);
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

test('wiring: guns hidden at origin until dressed, named per type', () => {
  const scene = src('scene.ts');
  assert.match(scene, /art\.bolt \? buildBallista\(\)/);
  assert.match(scene, /defKey === 'cannon1877' \? '1877' : defKey === 'bombard' \? 'bombard' : '1700'/);
  assert.match(scene, /g\.name = `gun:\$\{defKey\}`/);
  assert.match(scene, /g\.visible = false;/);
});

test('wiring: deployment dresses spawns, move/rotate re-dresses guns+crew', () => {
  const dep = src('deployment.ts');
  // Spawn dress for every unit before the AI plan runs.
  assert.match(dep, /for \(const u of G\.units\) dressUnitAtSpawn\(u\);/);
  assert.ok(dep.indexOf('dressUnitAtSpawn(u);') < dep.indexOf('applyPlan(aiSide'),
    'dress before AI deployment moves');
  // placeUnit (drag / tap-place / rotate / formation) positions each
  // piece on the 9m battery layout, rotated with the unit, on the
  // earthwork profile, and marks it dressed.
  assert.match(dep, /\(gi - \(u\.guns\.length - 1\) \/ 2\) \* 9/);
  assert.match(dep, /gun\.group\.rotation\.y = -u\.facing;/);
  assert.match(dep, /gun\.group\.userData\.dressed = true;/);
  assert.match(dep, /surfaceHAt\(G\.scenario\.features, w\.x, w\.z\)/);
  // Crew feet follow the same profile (no sinking into gun pits).
  assert.match(dep, /m\.y = standY\(w\.x, w\.z\);/);
});

test('wiring: battle start and non-battle render dress guns', () => {
  const battle = src('battle.ts');
  assert.match(battle, /attachUnitVisuals\(G\.worldGroup\);\n(?:.*\n)*?\s*for \(const u of G\.units\) dressUnitAtSpawn\(u\);/);
  const render = src('render.ts');
  assert.match(render, /function dressGunsOutsideBattle/);
  assert.match(render, /if \(!simOwnsGuns\) dressGunsOutsideBattle\(u, visible\);/);
  assert.match(render, /gun\.group\.visible = visible && aliveMen\(u\) > 2;/);
});
