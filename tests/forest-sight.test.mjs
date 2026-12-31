// Trees between two regiments hide them from each other: no volley across a
// deep wood, whatever ground the target stands on (America 1776 plan, "Deep
// forest"). Before this, men on a forest road were shot at 119 m by a line
// deep in the trees, because only the target's own ground was checked.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { bakeTerrainField } from '../src/terrain-field.ts';
import { TREE_SIGHT } from '../src/woods.ts';
import { closeApp, openApp } from './app-harness.mjs';

after(closeApp);

const wood = (woods, heightAt = () => 0) => bakeTerrainField({
  id: 'flat', heightAt, microScale: 0,
  features: [{ kind: 'woods', x: 0, z: 0, w: 200, d: 200, woods }] });

test('how far you see depends on the wood, not on a flat number', () => {
  const reach = species => {
    const f = wood({ species });
    let d = 4;
    while (d < 180 && f.treeScreen(-d / 2, 0, d / 2, 0) <= TREE_SIGHT) d += 2;
    return d;
  };
  for (const s of ['oak', 'pine', 'coppice', 'beech']) assert.ok(reach(s) >= 40 && reach(s) <= 60, `${s} ${reach(s)} m`);
  assert.equal(reach('orchard'), 180, 'orchard rows hide next to nothing');
});

test('the same both ways, open at the edge, and clear over the tree tops', () => {
  const f = wood({ species: 'oak' });
  assert.ok(Math.abs(f.treeScreen(-60, 5, 30, -20) - f.treeScreen(30, -20, -60, 5)) < 1);
  assert.ok(f.treeScreen(0, -190, 0, -96) < TREE_SIGHT / 4, 'a man at the edge is seen from the field');
  assert.ok(f.treeScreen(0, -190, 0, 0) > TREE_SIGHT, 'a man deep inside is not');
  assert.equal(f.treeScreen(-190, 150, 190, 150), 0, 'open ground');
  // Two hills with the wood in the valley between them.
  const valley = wood({ species: 'oak' }, (x) => (Math.abs(x) > 110 ? 30 : 0));
  assert.equal(valley.treeScreen(-140, 0, 140, 0), 0, 'over the trees');
});

/** Custom battle with oak over the whole field except a road down the middle. */
const forest = (app, seed) => app.eval(async s => {
  const { G, battle } = window.T;
  await window.__game.startBattle({ aiVsAi: true, seed: s });
  const woods = [-104, 110].map(x => ({ kind: 'woods', x, z: 0, w: 190, d: 300, woods: { species: 'oak' } }));
  battle.startBattle({ ...G.scenario, features: woods, zones: [], road: undefined }, 'a', true, s);
  G.simming = true;
}, seed);

test('a deep wood blocks targets, even one that has just fired', async () => {
  const app = await openApp();
  await forest(app, 5);
  const r = await app.eval(() => {
    const { G, combat, units } = window.T;
    const [me, foe] = ['a', 'b'].map(s => G.units.find(u => u.side === s && u.def.missile && !u.def.mounted && u.plan !== 'screen'));
    const put = (u, x, z) => { u.x = x; u.z = z; };
    for (const e of G.units) if (e !== me && e !== foe) put(e, e.side === 'a' ? 180 : -180, e.side === 'a' ? 140 : -140);
    const targets = () => combat.fireCandidates(me, 145, 0).some(c => c.id === foe.id);
    const out = {};
    put(me, -100, 40); put(foe, -100, -50); foe.lastFiredAt = G.battleTime; foe.revealed = true;
    out.fired90 = targets();
    put(foe, -100, 0); out.fired40 = targets();
    put(me, 3, 60); put(foe, 3, -40); foe.lastFiredAt = -99; out.road100 = targets();
    put(me, -80, 0); put(foe, 3, 0); out.woodToRoad = [units.treesHide(me, foe), targets()];
    return out;
  });
  assert.equal(r.fired90, false, '90 m of oak hides even a unit that has just fired');
  assert.equal(r.fired40, true, '40 m does not');
  assert.equal(r.road100, true, 'men on the road see along it');
  assert.deepEqual(r.woodToRoad, [true, false], 'deep in the wood you cannot shoot at the road');
  assert.deepEqual(app.errors, []);
  await app.close();
});

test('armies in a forest still find each other, and shoot at close range', async () => {
  const app = await openApp();
  await forest(app, 22);
  const r = await app.eval(() => {
    const { G, sim } = window.T, shots = [], last = new Map(), start = new Map(G.units.map(u => [u.id, u.z]));
    let gap0;
    const lines = s => G.units.filter(u => u.side === s && u.plan === (s === 'a' ? 'hold' : 'advance'));
    const mean = s => lines(s).reduce((n, u) => n + u.z, 0) / lines(s).length;
    gap0 = mean('a') - mean('b');
    let walked = 0;
    while (G.battleTime < 210) {
      sim.stepSim();
      for (const u of G.units) if (u.def.missile && u.lastFiredAt > 0 && last.get(u.id) !== u.lastFiredAt) {
        last.set(u.id, u.lastFiredAt);
        const d = Math.min(...G.units.filter(e => e.side !== u.side && e.state !== 'destroyed').map(e => Math.hypot(e.x - u.x, e.z - u.z)));
        shots.push(d);
      }
      if (!walked && G.battleTime > 60) walked = lines('b').reduce((n, u) => n + Math.abs(u.z - start.get(u.id)), 0) / lines('b').length;
    }
    shots.sort((a, b) => a - b);
    return { n: shots.length, median: shots[Math.floor(shots.length / 2)], gap0, gap: mean('a') - mean('b'), walked };
  });
  assert.ok(r.walked > 15, `the attacking line walks on although it sees nobody (${r.walked.toFixed(0)} m in 60 s)`);
  assert.ok(r.gap < r.gap0 / 2, `the lines meet (${r.gap0.toFixed(0)} m to ${r.gap.toFixed(0)} m)`);
  assert.ok(r.n >= 8, `they fight (${r.n} volleys)`);
  assert.ok(r.median < 60, `at close range (median ${r.median.toFixed(0)} m)`);
  assert.deepEqual(app.errors, []);
  await app.close();
});

test('a player attack order through trees closes until it can fire', async () => {
  const app = await openApp();
  await forest(app, 5);
  const r = await app.eval(() => {
    const { G, orders, sim, units, command } = window.T;
    G.aiVsAi = false; G.playerSide = 'a';
    const me = G.units.find(u => u.side === 'a' && u.def.missile && !u.def.mounted && !u.def.artillery && u.plan !== 'screen');
    const foe = G.units.find(u => u.side === 'b' && u.def.missile && !u.def.mounted && !u.def.artillery && u.plan !== 'screen');
    const gun = G.units.find(u => u.side === 'a' && u.def.artillery);
    const put = (u, x, z) => { u.x = x; u.z = z; };
    for (const e of G.units) if (e !== me && e !== foe && e !== gun)
      put(e, e.side === 'a' ? 180 : -180, e.side === 'a' ? 140 : -140);
    // 100 m apart in deep oak: trees hide them from each other.
    put(me, -100, 50); put(foe, -100, -50);
    me.facing = Math.PI; foe.facing = 0;
    const hidden0 = units.treesHide(me, foe);
    orders.orderAttack(me, foe, false, true);
    let firedAt = -1, minD = 999;
    const z0 = me.z;
    while (G.battleTime < 120) {
      sim.stepSim();
      const d = Math.hypot(foe.x - me.x, foe.z - me.z);
      minD = Math.min(minD, d);
      if (firedAt < 0 && me.lastFiredAt > 0) firedAt = G.battleTime;
      if (firedAt > 0 && G.battleTime > firedAt + 2) break;
    }
    // Guns ordered at a tree-hidden target: reason on the card, no
    // walking into the wood.
    let gunReason = null, gunMoved = null;
    if (gun) {
      put(gun, -60, 50); put(foe, -60, -50);
      gun.facing = Math.PI; gun.lastFiredAt = -99; gun.reload = 0;
      orders.orderAttack(gun, foe, false, true);
      const gz = gun.z, tEnd = G.battleTime + 30;
      gunReason = '';
      while (G.battleTime < tEnd) { sim.stepSim();
        gunReason ||= command.peekCommandState(gun)?.holdReason ?? ''; }
      gunMoved = Math.abs(gun.z - gz);
    }
    return { hidden0, firedAt, minD, moved: Math.abs(me.z - z0),
      order: me.order, gunReason, gunMoved, hasGun: !!gun };
  });
  assert.equal(r.hidden0, true, 'trees hide them at 100 m');
  assert.ok(r.firedAt > 0, `player regiment closes and fires (firedAt ${r.firedAt}, minD ${r.minD.toFixed(0)} m, moved ${r.moved.toFixed(0)} m)`);
  assert.ok(r.moved > 20, `it walked toward the enemy (${r.moved.toFixed(0)} m)`);
  assert.equal(r.hasGun, true, 'custom battle has guns to test');
  if (r.hasGun) {
    assert.match(r.gunReason, /trees|hidden|wood/i, `gun card gives a reason (${r.gunReason})`);
    assert.ok(r.gunMoved < 15, `guns do not walk into the wood (${r.gunMoved.toFixed(0)} m)`);
  }
  assert.deepEqual(app.errors, []);
  await app.close();
});

test('an attack order also reaches an enemy who stands still and silent in the trees', async () => {
  const app = await openApp();
  const r = await app.eval(async () => {
    const { G, battle, sim, command } = window.T, out = [];
    for (const [d, fires] of [[70, true], [100, true], [70, false]]) {
      await window.__game.startBattle({ aiVsAi: false, seed: 5 });
      battle.startBattle({ ...G.scenario, road: undefined, zones: [], river: undefined,
        features: [{ kind: 'woods', x: 0, z: 0, w: 420, d: 310, woods: { species: 'oak' } }] }, 'a', false, 5);
      G.phase = 'battle'; G.simming = true;
      const [me, foe, gun] = [/^lineInf/, /^lineInf/, /^artillery/].map((k, i) =>
        G.units.find(u => u.side === (i === 1 ? 'b' : 'a') && k.test(u.defKey)));
      const move = (u, x, z) => { for (const s of u.men) { s.x += x - u.x; s.z += z - u.z; } u.x = x; u.z = z; };
      G.units = G.units.filter(u => u === me || u === foe || u === gun);
      move(me, 0, d / 2); move(foe, 0, -d / 2); move(gun, 60, 70);
      for (const u of [me, gun]) { u.target = foe; u.order = 'attack'; u.hasDest = false; }
      const ammo = me.ammo, gz = gun.z; let at = 0, why = '';
      while (G.battleTime < 120 && !at) {
        move(foe, 0, -d / 2); foe.hasDest = false; foe.ammo = 0; if (fires) foe.lastFiredAt = G.battleTime;
        sim.stepSim();
        why ||= command.commandState(gun).holdReason;
        if (me.ammo < ammo) at = Math.hypot(me.x - foe.x, me.z - foe.z);
      }
      out.push({ d, fires, at, left: Math.hypot(me.x - foe.x, me.z - foe.z), time: G.battleTime, gunMoved: Math.abs(gun.z - gz), why });
    }
    return out;
  });
  for (const x of r) {
    assert.ok(x.at > 10 && x.at < 56, `shoots once he is in view: ${JSON.stringify(x)}`);
    assert.ok(x.gunMoved < 5 && /trees/.test(x.why), `guns stay and say why: ${JSON.stringify(x)}`);
  }
  await app.close();
});

test('dragoons ordered to shoot stop at carbine range, they do not ride into melee', async () => {
  const app = await openApp();
  const r = await app.eval(async () => {
    const { G, orders, sim } = window.T;
    await window.__game.startBattle({ aiVsAi: false, seed: 5 });
    const me = G.units.find(u => u.side === 'a' && u.def.mounted && u.def.missile);
    const foe = G.units.find(u => u.side === 'b' && /^lineInf/.test(u.defKey));
    G.phase = 'battle'; G.simming = true; G.units = G.units.filter(u => u === me || u === foe);
    const move = (u, x, z) => { for (const s of u.men) { s.x += x - u.x; s.z += z - u.z; } u.x = x; u.z = z; };
    move(me, 0, 75); orders.orderAttack(me, foe, false, true);
    let near = 999;
    while (G.battleTime < 60) {
      move(foe, 0, -60); foe.ammo = 0; foe.lastFiredAt = G.battleTime;
      sim.stepSim(); near = Math.min(near, Math.hypot(me.x - foe.x, me.z - foe.z));
    }
    return { near, order: me.order };
  });
  assert.ok(r.near > 40 && r.order === 'attack', JSON.stringify(r));
  await app.close();
});
