// Custom Battle's Deep Forest: loads, is truly closed forest, and leaves the
// other three battlefields as they were.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';

after(closeApp);

test('Deep Forest: closed woods, open clearings, a brook men can wade', async () => {
  const app = await openApp();
  const r = await app.eval(async () => {
    const g = window.__game, { G, terrain, units } = window.T;
    const data = await window.__game.startBattle({ aiVsAi: true, seed: 5, terrain: 3 });
    const f = terrain.terrainField();
    let woods = 0, all = 0;
    for (let x = -200; x <= 200; x += 5) for (let z = -150; z <= 150; z += 5) { all++; if (f.canopyAt(x, z) > .5) woods++; }
    return { woods: woods / all,
      clearings: [[-118, 10], [0, 5], [118, -20]].map(([x, z]) => f.canopyAt(x, z)),
      depth: Math.max(...G.scenario.river.map(s => Math.max(s.depth, s.depth2 ?? 0))),
      ford: G.scenario.river.every(s => s.ford),
      units: G.units.length, title: G.scenario.title,
      hidden: G.units.filter(u => u.side === 'b' && !units.unitVisible(u)).length };
  });
  assert.match(r.title, /Forest/);
  assert.ok(r.woods > .6 && r.woods < .9, `woods cover ${r.woods}`);
  for (const c of r.clearings) assert.ok(c < .1, `clearing canopy ${c}`);
  assert.ok(r.ford && r.depth < .5);
  assert.equal(r.units, 25);
  await app.close();
});

test('the small map shows the woods and the clearings', async () => {
  const app = await openApp();
  const r = await app.eval(async () => {
    const { G, hud } = window.T;
    const sample = async terrain => {
      await window.__game.startBattle({ aiVsAi: true, seed: 5, terrain });
      const cv = document.getElementById('minimap'), g = cv.getContext('2d');
      G.units.forEach(u => { u.state = 'escaped'; }); G.cam.x = G.cam.z = 999;
      hud.drawMinimap();
      const at = (x, z) => [...g.getImageData(
        Math.round((x + 230) / 460 * cv.width), Math.round((z + 170) / 340 * cv.height), 1, 1).data.slice(0, 3)];
      return at;
    };
    const forest = await sample(3);
    const deepWoods = forest(-190, -60), middleClearing = forest(0, -10), westClearing = forest(-118, 10);
    const fields = await sample(0);
    return { deepWoods, middleClearing, westClearing, fieldsWoods: fields(-158, -10) };
  });
  // Woods green is far darker than the open-field green; clearings are not.
  const dark = ([r, g]) => r < 70 && g > r;
  assert.ok(dark(r.deepWoods), `Deep Forest woods on small map ${r.deepWoods}`);
  assert.ok(!dark(r.middleClearing), `middle clearing open on small map ${r.middleClearing}`);
  assert.ok(!dark(r.westClearing), `west clearing open on small map ${r.westClearing}`);
  assert.ok(dark(r.fieldsWoods), `Rolling Fields woods still on small map ${r.fieldsWoods}`);
  await app.close();
});

test('the menu offers it, and picking it starts it', async () => {
  const app = await openApp();
  const r = await app.eval(() => {
    const b = document.querySelector('#optTerrain [data-v="3"]');
    b.click();
    return { text: b.textContent, terrain: window.T.G.customOpts.terrain };
  });
  assert.deepEqual(r, { text: 'Deep Forest', terrain: 3 });
  await app.close();
});
