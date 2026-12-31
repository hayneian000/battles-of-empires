// What your men can shoot at in a wood, you can see, and the other way round.
// The old view hid an enemy beyond about 30 m of trees while the musketry rule
// let men fire at 45 m, so regiments shot at what looked like empty forest.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';

after(closeApp);

test('in deep woods, seen and shootable are the same thing', async () => {
  const app = await openApp();
  const r = await app.eval(async () => {
    const { G, battle, units, combat } = window.T;
    await window.__game.startBattle({ aiVsAi: false, seed: 5 });
    battle.startBattle({ ...G.scenario, road: undefined, zones: [], river: undefined,
      features: [{ kind: 'woods', x: 0, z: 0, w: 420, d: 310, woods: { species: 'oak' } }] }, 'a', false, 5);
    G.phase = 'battle';
    const me = G.units.find(u => u.side === 'a' && /lineInf/.test(u.defKey));
    const foe = G.units.find(u => u.side === 'b' && /lineInf/.test(u.defKey));
    for (const u of G.units) if (u !== me && u !== foe) { u.x = 200; u.z = u.side === 'a' ? 150 : -150; }
    const out = [];
    for (const speed of [0, 2]) for (let d = 34; d <= 70; d += 4) {
      me.x = 0; me.z = d / 2; foe.x = 0; foe.z = -d / 2; foe.speedNow = speed; foe.lastFiredAt = -999;
      // Out of sight long enough to be forgotten, then looked for afresh.
      foe.z = -150; for (let i = 0; i < 80; i++) { G.battleTime += .3; units.unitVisible(foe); }
      const hiddenFar = !units.unitVisible(foe);
      foe.z = -d / 2; for (let i = 0; i < 12; i++) { G.battleTime += .3; units.unitVisible(foe); }
      out.push({ d, speed, hiddenFar, seen: units.unitVisible(foe),
        shoot: combat.fireCandidates(me, 145, 0).some(c => c.id === foe.id) });
    }
    return out;
  });
  assert.ok(r.every(x => x.hiddenFar), 'far off in the trees he is out of view');
  for (const x of r) assert.equal(x.seen, x.shoot, `${x.d} m, speed ${x.speed}: seen ${x.seen}, can shoot ${x.shoot}`);
  assert.ok(r.some(x => x.seen && x.d >= 42) && r.some(x => !x.seen && x.d <= 58), JSON.stringify(r));
  await app.close();
});
