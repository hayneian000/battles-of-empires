// Issue #109: defenders knocked down their own gate. The gate loop in
// movement.ts counted any infantry within 15m, and the siege Gate
// Archers spawn 6m inside the gate, so an idle attacker won when the
// garrison broke its own gate open. A gate's owning side may not
// force it; defenders standing at it must leave it untouched. The
// arena wall gate has no owner (either side may advance), so side b
// must still be able to force that one.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';

let app;
before(async () => { app = await openApp(); });
after(closeApp);

test('defenders at their own gate do not damage it; attackers do', async () => {
  const r = await app.eval(async () => {
    await window.__game.startScenario('siege', 'b', 11);
    const G = window.T.G;
    const gate = G.features.find(f => f.def.kind === 'gate');
    const hp0 = gate.hp;
    G.units.forEach(u => { u.fireAtWill = false; u.morale = 95; });
    // Park every attacker far south each second so none reaches the
    // gate; the Gate Archers stay 6m inside it the whole time.
    const park = () => G.units.filter(u => u.side === 'a')
      .forEach((u, i) => { u.x = -160 + i * 32; u.z = 165; });
    park();
    for (let t = 0; t < 30; t++) { window.__game.simulate(1); park(); }
    const afterDefenders = { hp: gate.hp, destroyed: gate.destroyed,
      gateArchers: G.units.filter(u => u.side === 'b' && !u.def.mounted &&
        !u.def.artillery &&
        Math.hypot(u.x - gate.def.x, u.z - gate.def.z) < 15)
        .map(u => u.name) };
    // Now put one attacker foot regiment at the gate: it must force it.
    const foot = G.units.find(u => u.side === 'a' && !u.def.mounted &&
      !u.def.artillery && !u.def.general);
    for (let t = 0; t < 10; t++) {
      park(); foot.x = gate.def.x; foot.z = gate.def.z + 12;
      window.__game.simulate(1);
    }
    return { hp0, afterDefenders, hpAfterAttacker: gate.hp,
      attacker: foot.name };
  });
  assert.ok(r.afterDefenders.gateArchers.length > 0,
    `expected defender foot within 15m of gate, actual none`);
  assert.equal(r.afterDefenders.hp, r.hp0,
    `expected gate hp unchanged by defenders (${r.hp0}), ` +
    `actual ${r.afterDefenders.hp} after 30s`);
  assert.equal(r.afterDefenders.destroyed, false,
    'expected gate standing after defenders stood at it, actual destroyed');
  assert.ok(r.hpAfterAttacker < r.hp0,
    `expected attacker ${r.attacker} to damage gate below ${r.hp0}, ` +
    `actual ${r.hpAfterAttacker}`);
  assert.deepEqual(app.errors, []);
});

test('arena wall: advancing side b can force the gate', async () => {
  const r = await app.eval(async () => {
    await window.__game.startArena({ terrain: 'wall', side: 'a', seed: 1 });
    const G = window.T.G;
    const gate = G.features.find(f => f.def.kind === 'gate');
    const hp0 = gate.hp;
    G.units.forEach(u => { u.fireAtWill = false; u.morale = 95; });
    const a = G.units.find(u => u.side === 'a');
    const b = G.units.find(u => u.side === 'b');
    for (let t = 0; t < 10; t++) {
      a.x = -160; a.z = 165;
      b.x = gate.def.x; b.z = gate.def.z - 12;
      window.__game.simulate(1);
    }
    return { hp0, hp: gate.hp, bName: b.name,
      bMounted: !!b.def.mounted, bArtillery: !!b.def.artillery };
  });
  assert.equal(r.bMounted, false, 'expected arena side b foot, actual mounted');
  assert.equal(r.bArtillery, false, 'expected arena side b foot, actual artillery');
  assert.ok(r.hp < r.hp0,
    `expected advancing side b (${r.bName}) to damage arena gate below ` +
    `${r.hp0}, actual ${r.hp}`);
  assert.deepEqual(app.errors, []);
});
