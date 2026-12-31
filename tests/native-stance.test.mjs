// Native nations' fighters do not stand on parade: they cradle the gun, crouch
// or kneel near an enemy and in cover, and advance bent low (Ian, 31 Dec 2026).
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildSoldier, soldierGeometry } from '../src/art/art.ts';
import { applyStance, kneelsToFire, LOW_M, stanceFor, staysLow } from '../src/art/woodland-stance.ts';
import { kitFromUnitDef } from '../src/art/kits.ts';
import { UNITS } from '../src/data/units/index.ts';
import { closeApp, openApp } from './app-harness.mjs';

after(closeApp);
const kit = kitFromUnitDef('snWarrior', UNITS.snWarrior);
const height = stance => { const g = soldierGeometry(kit, stance === 'run' ? 'march' : 'stand', 0, { stance });
  g.computeBoundingBox(); return g.boundingBox; };

test('low stances are lower, feet stay on the ground, both hands hold the gun', () => {
  const up = height('ease').max.y;
  assert.ok(up - height('crouch').max.y > .08 && up - height('run').max.y > .08);
  assert.ok(up - height('kneel').max.y > .35);
  for (const s of ['ease', 'crouch', 'kneel', 'run']) assert.ok(Math.abs(height(s).min.y) < .13, `${s} ${height(s).min.y}`);
  for (const s of ['ease', 'crouch', 'kneel']) {
    const rig = buildSoldier(kit, { seed: 3 }); rig.setPose('stand'); applyStance(rig.group, s); rig.group.updateMatrixWorld(true);
    const gun = rig.group.getObjectByName('weapon'), hand = rig.sockets.handL.getWorldPosition(new THREE.Vector3());
    const line = new THREE.Line3(gun.localToWorld(new THREE.Vector3(0, -.4, .02)), gun.localToWorld(new THREE.Vector3(0, .9, .03)));
    const gap = line.closestPointToPoint(hand, true, new THREE.Vector3()).distanceTo(hand);
    assert.ok(gap < .15, `${s}: left hand ${gap.toFixed(2)} from the gun`);
  }
});

test('who does what', () => {
  assert.deepEqual([0, 1, 2, 3].map(g => stanceFor('stand', g, true)), ['crouch', 'kneel', 'crouch', 'kneel']);
  assert.equal(stanceFor('march', 0, true), 'run');
  assert.equal(stanceFor('march', 0, false), undefined);
  assert.equal([0, 1, 2, 3].filter(g => kneelsToFire(g, false)).length, 2);
  assert.equal([0, 1, 2, 3].filter(g => kneelsToFire(g, true)).length, 3);
  assert.ok(staysLow(false, true, Infinity), 'cover');
  assert.ok(!staysLow(false, false, LOW_M + 5) && staysLow(true, false, LOW_M + 5), 'no bobbing at the edge');
});

test('in the game: low near a seen enemy, upright far away, other armies unchanged, no hint of a hidden enemy', async () => {
  const app = await openApp();
  const r = await app.eval(async () => {
    const { G, battle } = window.T, out = {};
    for (const [name, z, conceal, def] of [['far', -150, false, 'snWarrior'], ['near', -60, false, 'snWarrior'],
      ['unseen', -60, true, 'snWarrior'], ['line', -60, false, 'gbLine'], ['lineFar', -150, false, 'gbLine']]) {
      await window.__game.startBattle({ aiVsAi: false, seed: 5 });
      battle.startBattle({ ...G.scenario, features: [], zones: [], river: undefined, road: undefined, units: [
        { def, side: 'a', x: 0, z: 60, facing: 0, plan: 'hold' },
        { def: 'usRifle', side: 'b', x: 0, z, facing: Math.PI, plan: 'hold' }] }, 'a', false, 5);
      G.phase = 'battle';
      const me = G.units[0], foe = G.units[1];
      foe.hidden = conceal; foe.revealed = !conceal; me.reload = 20; me.reloadTotal = 0;
      G.battleTime += 2; window.__game.renderOnce(); G.battleTime += 2; window.__game.renderOnce();
      const geo = G.unitMeshes.get(me.id).aliveIms[1].geometry; geo.computeBoundingBox();
      out[name] = geo.boundingBox.max.y;
    }
    return out;
  });
  assert.ok(r.near < r.far - .3, `kneeling near the enemy ${JSON.stringify(r)}`);
  assert.ok(Math.abs(r.unseen - r.far) < .01, `an unseen enemy changes nothing ${JSON.stringify(r)}`);
  assert.equal(r.line, r.lineFar, 'a British line stands the same, near or far');
  assert.deepEqual(app.errors, []);
  await app.close();
});
