// Light foot with guns, in any army, kneel when they stand still in loose order
// and are a little harder to hit: 30% of shots miss instead of 22%
// (Ian, 31 Dec 2026).
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';

after(closeApp);

test('who gets it, and when', async () => {
  const app = await openApp();
  const r = await app.eval(async () => {
    const { G, battle, combat } = window.T;
    await window.__game.startBattle({ aiVsAi: false, seed: 5 });
    const base = G.scenario, out = {};
    const cover = (def, change = () => {}) => {
      battle.startBattle({ ...base, features: [], zones: [], river: undefined, road: undefined, units: [
        { def, side: 'a', x: 0, z: 60, facing: 0, plan: 'hold' },
        { def: 'lineInfBlue', side: 'b', x: 0, z: -20, facing: Math.PI, plan: 'hold' }] }, 'a', false, 5);
      const u = G.units[0]; u.formation = 'loose'; u.speedNow = 0; change(u);
      const d = combat.coverDetailFor(u, 0, -20);
      return { cover: +d.formationCover.toFixed(2), label: d.coverLabel };
    };
    for (const def of ['lightInfRed', 'gbLight', 'usRifle', 'deJager', 'frChasseur', 'snWarrior', 'ckWarrior', 'romanianHunter1877'])
      out[def] = cover(def).cover;
    out.label = cover('gbLight').label;
    out.moving = cover('gbLight', u => { u.speedNow = 1.5; }).cover;
    out.melee = cover('gbLight', u => { u.engaged = true; }).cover;
    out.routing = cover('gbLight', u => { u.state = 'routing'; });
    out.line = cover('gbLight', u => { u.formation = 'line'; }).cover;
    out.lineLoose = cover('gbLine').cover;
    out.archers = cover('wallachianArcher').cover;
    // Loose order first but javelins, not guns: the gun rule is what leaves
    // them out (wallachianArcher starts in line, so it cannot prove that).
    out.javelins = cover('peasantMilitia').cover;
    return out;
  });
  for (const def of ['lightInfRed', 'gbLight', 'usRifle', 'deJager', 'frChasseur', 'snWarrior', 'ckWarrior', 'romanianHunter1877'])
    assert.equal(r[def], .3, `${def}: the same rule for every army`);
  assert.match(r.label, /kneeling/);
  assert.equal(r.moving, .22, 'not while moving');
  assert.equal(r.melee, .22, 'not in hand-to-hand fighting');
  assert.equal(r.routing.cover, .22, 'not while routing: running men do not kneel');
  assert.doesNotMatch(r.routing.label, /kneeling/, 'routing label does not claim kneeling');
  assert.equal(r.line, 0, 'not in a close line');
  assert.equal(r.lineLoose, .22, 'line infantry in loose order: as before');
  assert.equal(r.archers, .22, 'bowmen: as before');
  assert.equal(r.javelins, .22, 'javelin men in loose order, no guns: as before');
  await app.close();
});

test('the picture: light foot of another army kneel near a seen enemy, and when shot at from far off', async () => {
  const app = await openApp();
  const r = await app.eval(async () => {
    const { G, battle } = window.T, out = {};
    // British light infantry (no Native dress): standing in loose order.
    // Group 1 is a kneeling group when low, so its geometry drops.
    for (const [name, z, change] of [
      ['far', -150, () => {}],                       // 210m away: upright
      ['near', -60, () => {}],                       // 120m away: kneeling
      ['shotAt', -150, (me, foe) => { foe.target = me; foe.lastFiredAt = G.battleTime; }],
      ['lineNear', -60, me => { me.formation = 'line'; }],
    ]) {
      await window.__game.startBattle({ aiVsAi: false, seed: 5 });
      battle.startBattle({ ...G.scenario, features: [], zones: [], river: undefined, road: undefined, units: [
        { def: 'gbLight', side: 'a', x: 0, z: 60, facing: 0, plan: 'hold' },
        { def: 'lineInfBlue', side: 'b', x: 0, z, facing: Math.PI, plan: 'hold' }] }, 'a', false, 5);
      G.phase = 'battle';
      const me = G.units[0], foe = G.units[1];
      me.formation = 'loose'; me.speedNow = 0; me.reload = 20; me.reloadTotal = 0;
      foe.hidden = false; foe.revealed = true;
      change(me, foe);
      G.battleTime += 2; window.__game.renderOnce(); G.battleTime += 2; window.__game.renderOnce();
      const geo = G.unitMeshes.get(me.id).aliveIms[1].geometry; geo.computeBoundingBox();
      out[name] = geo.boundingBox.max.y;
    }
    return out;
  });
  assert.ok(r.near < r.far - .2, `kneeling near a seen enemy ${JSON.stringify(r)}`);
  assert.ok(r.shotAt < r.far - .2, `kneeling when shot at, even from far off ${JSON.stringify(r)}`);
  assert.ok(Math.abs(r.lineNear - r.far) < .01, `in a close line they stand, near or far ${JSON.stringify(r)}`);
  assert.deepEqual(app.errors, []);
  await app.close();
});

test('the Formation menu says it briefly and stays inside the panel', async () => {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 1280, height: 720 }]) {
    const app = await openApp(viewport);
    const r = await app.eval(async () => {
      const { G, hud } = window.T;
      await window.__game.startBattle({ aiVsAi: false, seed: 5 });
      return [/^lightInf/, /^artillery/].map(kind => {
        const u = G.units.find(x => x.side === G.playerSide && kind.test(x.defKey));
        hud.selectUnits([u]);
        const menu = document.querySelector('#formSelect'), box = menu.getBoundingClientRect();
        return { key: u.defKey, right: box.right, width: box.width,
          panel: document.querySelector('#selPanel').getBoundingClientRect().right,
          loose: menu.querySelector('[value="loose"]').textContent };
      });
    });
    assert.equal(await app.eval(() => innerWidth), viewport.width, 'the size under test');
    for (const m of r) {
      assert.ok(m.width > 150, `${m.key}: menu is on screen, ${m.width} px wide`);
      assert.ok(m.right <= m.panel, `${viewport.width}: ${m.key} menu ends at ${m.right}, panel at ${m.panel}`);
    }
    assert.match(r[0].loose, /30% cover if still/);
    assert.doesNotMatch(r[1].loose, /30%/, 'gunners do not kneel for cover');
    await app.close();
  }
});
