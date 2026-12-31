// Unit cards for the Six Nations and Cherokee show their own fighters, not the
// European soldier with white belts and a bayonet (#63 review, 31 Dec 2026).
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';

after(closeApp);

test('Native cards have their own figure; other cards are as before', async () => {
  const app = await openApp();
  const r = await app.eval(async () => {
    const { G, battle } = window.T, out = {};
    await window.__game.startBattle({ aiVsAi: false, seed: 5 });
    const base = G.scenario;
    for (const [army, keys] of [['six', ['snWarrior', 'snVeteran', 'snScout', 'snBrant', 'snChief']],
      ['cherokee', ['ckWarrior', 'ckCanoe', 'ckScout', 'ckLeader']], ['britain', ['gbLine']]]) {
      battle.startBattle({ ...base, units: [...keys.map((def, i) => ({ def, side: 'a', x: i * 40 - 80, z: 60, facing: 0, plan: 'hold' })),
        { def: 'usRifle', side: 'b', x: 0, z: -90, facing: Math.PI, plan: 'hold' }] }, 'a', false, 5);
      out[army] = [...document.querySelectorAll('#unitCards .unit-card, .unit-card')].map(c => ({
        id: G.units.find(u => String(u.id) === c.dataset.unitId)?.defKey, svg: c.querySelector('.uc-portrait svg').outerHTML }))
        .filter(c => keys.includes(c.id));
    }
    return out;
  });
  const BELT = '#e8e2d2';                                       // the white cross belt
  const native = [...r.six, ...r.cherokee];
  assert.equal(native.length, 9);
  for (const c of native) {
    assert.ok(!c.svg.includes(BELT), `${c.id}: no cross belt`);
    assert.ok(!/<image|href=|url\(/.test(c.svg), `${c.id}: drawn here, no outside art`);
  }
  assert.equal(new Set(r.six.map(c => c.svg)).size, 5, 'each kind of unit has its own figure');
  assert.equal(new Set(r.cherokee.map(c => c.svg)).size, 4);
  for (const c of r.six) assert.ok(c.svg.includes('#a3281f'), `${c.id}: scarlet leggings, as on the field`);
  assert.ok(!r.six[4].svg.includes('#4a3626'), 'the war leader is on foot, not on a horse');
  assert.ok(r.britain[0].svg.includes(BELT), 'British line keeps its card');
  assert.deepEqual(app.errors, []);
  await app.close();
});
