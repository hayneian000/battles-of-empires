// D05 (PR5): army-wide order onto the Ottoman earthworks at Plevna.
// The wallPath centre walked away while its men stayed put (76-93m in
// 60s) because the wallPath branch returned before the men update.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { openApp, closeApp } from './app-harness.mjs';

after(closeApp);

test('plevna army order onto works: men follow their centres', async () => {
  const a = await openApp({});
  await a.battle('plevna', 'a', 7);
  const near = await a.eval(() => {
    const G = window.T.G;
    const mine = G.units.filter(u => u.side === 'a');
    const cx = mine.reduce((s, u) => s + u.x, 0) / mine.length;
    const cz = mine.reduce((s, u) => s + u.z, 0) / mine.length;
    const foe = G.units.filter(u => u.side === 'b')
      .sort((p, q) => ((p.x - cx) ** 2 + (p.z - cz) ** 2) - ((q.x - cx) ** 2 + (q.z - cz) ** 2))[0];
    window.T.hud.selectUnits(mine);
    return { x: foe.x, z: foe.z };
  });
  await a.eval((x, z) => window.__game.orderMove(x, z), near.x, near.z);
  await a.eval(() => window.__game.simulate(30));
  const rows = await a.eval(() => window.T.G.units.filter(u => u.side === 'a').map(u => {
    const alive = u.men.filter(m => m.alive);
    const mx = alive.reduce((s, m) => s + m.x, 0) / Math.max(1, alive.length);
    const mz = alive.reduce((s, m) => s + m.z, 0) / Math.max(1, alive.length);
    return { name: u.name, lag: Math.round(Math.hypot(u.x - mx, u.z - mz)) };
  }).sort((p, q) => q.lag - p.lag));
  assert.ok(rows[0].lag < 15, `worst centre-men lag ${rows[0].name} ${rows[0].lag}m`);
});
