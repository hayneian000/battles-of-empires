// #43 step 5 (morale and routing): behavior replacements for the
// source-text wiring tests that used to live in rout-flee,
// morale-threats, threat-contact and regiment-breaking. Each test
// drives the real game (app harness) and checks what a regiment
// does, not how morale.ts/movement.ts/combat.ts are worded. The
// pure rules stay covered by those files' function tests.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';

let app;
before(async () => { app = await openApp(); });
after(async () => { await closeApp(app); });

/** Quiet custom field: side-a missile line u at (100,0) facing
 *  north, everyone else parked at the edges, nobody shooting.
 *  fn(u, e, cav, gen, T) runs in the page. */
const scene = fn => app.battle('custom').then(() => app.eval(src => {
  const T = window.T, G = T.G;
  G.units.forEach((x, i) => {
    x.x = -200 + (i % 20) * 4; x.z = x.side === 'a' ? 165 : -165;
    x.morale = 80; x.fireAtWill = false; x.ammo = 0;
  });
  const u = G.units.find(x => x.side === 'a' && x.def.missile
    && !x.def.mounted && x.formation === 'line');
  const e = G.units.find(x => x.side === 'b' && !x.def.mounted && x.def.missile);
  const cav = G.units.find(x => x.side === 'b' && x.def.mounted);
  const gen = G.units.find(x => x.side === 'a' && x.def.general);
  Object.assign(u, { x: 100, z: 0, facing: 0, morale: 80 });
  return (0, eval)(`(${src})`)(u, e, cav, gen, T);
}, String(fn)));
/** Scene with values baked in (page eval cannot see closures). */
const sceneWith = (vals, body) => scene(new Function(
  'u', 'e', 'cav', 'gen', 'T',
  `const V = ${JSON.stringify(vals)}; ${body}`));

test('rout entry drops formation and weapons posture on the spot', async () => {
  const out = await scene((u, e) => {
    Object.assign(u, { morale: 2, reloadTotal: 26, ladderT: 3,
      onWall: true, order: 'attack', target: e, hasDest: true });
    window.__game.simulate(1);
    return { state: u.state, shattered: u.shattered,
      reloadTotal: u.reloadTotal ?? null, ladderT: u.ladderT,
      onWall: u.onWall, order: u.order, hasTarget: !!u.target };
  });
  assert.equal(out.state, 'routing', `expected routing, actual ${out.state}`);
  assert.equal(out.shattered, true, 'morale under 6 routs shattered');
  assert.equal(out.reloadTotal, null, 'reload drill abandoned');
  assert.equal(out.ladderT, 0, 'ladder climb void');
  assert.equal(out.onWall, false, 'wall manning void');
  assert.equal(out.order, 'idle', 'orders void');
  assert.equal(out.hasTarget, false, 'target void');
});

test('router flees to its own edge at run speed and escapes', async () => {
  const out = await scene(u => {
    Object.assign(u, { state: 'routing', morale: 10, x: 100, z: 0 });
    window.__game.simulate(5);
    const mid = { z: u.z, speedNow: u.speedNow, state: u.state };
    u.z = 150;
    window.__game.simulate(20);
    return { mid, endState: u.state, endZ: u.z };
  });
  // Side a in the custom battle flees to +z, its own rear.
  assert.ok(out.mid.z > 12, `expected fleeing +z past 12m in 5s, actual z=${out.mid.z}`);
  assert.ok(out.mid.speedNow >= 3.19,
    `expected panic run speed >= 3.2, actual ${out.mid.speedNow}`);
  assert.equal(out.endState, 'escaped',
    `expected escaped at the edge, actual ${out.endState} at z=${out.endZ}`);
});

test('unshattered router rallies under the general', async () => {
  const out = await scene((u, e, cav, gen) => {
    Object.assign(gen, { x: u.x - 10, z: 0 });
    Object.assign(u, { state: 'routing', shattered: false,
      morale: 60, routSince: -100 });
    window.__game.simulate(2);
    return { state: u.state };
  });
  assert.notEqual(out.state, 'routing',
    `expected rallied, actual still ${out.state}`);
});

test('shattered router never rallies, general or not', async () => {
  const out = await scene((u, e, cav, gen) => {
    Object.assign(gen, { x: u.x - 10, z: 0 });
    Object.assign(u, { state: 'routing', shattered: true,
      morale: 60, routSince: -100 });
    window.__game.simulate(2);
    return { state: u.state };
  });
  assert.equal(out.state, 'routing',
    `expected shattered to keep routing, actual ${out.state}`);
});

test('pursuit cuts routers down and barely costs the pursuer', async () => {
  const run = routing => app.eval(async routing => {
    await window.__game.startChargeLab({
      attacker: 'heavyCavRed', defender: 'lineInfBlue',
      attackerMen: 36, defenderMen: 64, defenderFireAtWill: false,
      angle: 'front', seed: 11, distance: 30 });
    const [atk, def] = window.T.G.units;
    if (routing) { def.state = 'routing'; def.morale = 10; }
    for (let t = 0; t < 25; t++) window.__game.simulate(1);
    const alive = x => x.men.filter(m => m.alive).length;
    return { atkMen: alive(atk), defMen: alive(def) };
  }, routing);
  const formed = await run(false);
  const routed = await run(true);
  assert.ok(routed.defMen <= 41 && routed.defMen < formed.defMen - 5,
    `expected routers cut down harder (pursuit grind): formed defender ${formed.defMen} men left, routing ${routed.defMen}`);
  assert.ok(routed.atkMen > formed.atkMen,
    `expected routers barely fight back: pursuer ${formed.atkMen} left vs formed, ${routed.atkMen} vs routing`);
});

test('close enemy in the rear costs morale; idle one 40m off costs far less', async () => {
  const moraleAfter = setup => sceneWith(setup, `
    e.x = u.x; e.z = V.z;
    const factors = [];
    for (let t = 0; t < 8; t++) {
      const ez = e.z; window.__game.simulate(0.5); e.x = u.x; e.z = ez;
      factors.push(T.hud.moraleRead(u).factor);
    }
    return { morale: u.morale, factors };`);
  const idle = await moraleAfter({ z: 40 });
  const close = await moraleAfter({ z: 20 });
  assert.ok(close.morale < idle.morale - 5,
    `expected close rear enemy to cost morale: idle40=${idle.morale}, close20=${close.morale}`);
  // With turn-about (#23) both units face round and engage by ~1.5s,
  // so the label reads 'In melee' at 4s; 'Flanked' shows while the
  // rear enemy is closing (0-3.5s). The panel must warn of the rear
  // attack at some step, not necessarily the last one.
  assert.ok(close.factors.includes('Flanked'),
    `expected HUD to warn 'Flanked' at some step, actual ${close.factors.join(', ')}`);
});

test('square is steadier than line with cavalry near', async () => {
  const moraleAfter = formation => sceneWith({ formation }, `
    cav.x = u.x + 30; cav.z = 0; u.formation = V.formation;
    window.__game.simulate(2);
    return { morale: u.morale };`);
  const line = await moraleAfter('line');
  const square = await moraleAfter('square');
  assert.ok(square.morale > line.morale + 3,
    `expected square steadier vs cav: line=${line.morale}, square=${square.morale}`);
});

test('recent casualties drain at 1.1 per second', async () => {
  const out = await scene(u => {
    u.recentCas = 11;
    window.__game.simulate(1);
    return { recentCas: u.recentCas };
  });
  assert.ok(Math.abs(out.recentCas - 9.9) < 0.2,
    `expected recentCas 11 -> 9.9 in 1s, actual ${out.recentCas}`);
});

test('sudden heavy casualties drop morale within seconds', async () => {
  const out = await scene(u => {
    window.__game.simulate(0.2); // start the casualty tracker
    u.casualties += 25;
    u.men.slice(0, 25).forEach(m => { m.alive = false; });
    window.__game.simulate(8);
    return { morale: u.morale, initial: u.initial };
  });
  assert.ok(out.morale < 56,
    `expected 25/${out.initial} sudden losses to drop morale under 56 in 8s (loss shock, not just loss fraction), actual ${out.morale}`);
});

test('winning the melee exchange steadies morale', async () => {
  const moraleAfter = kills => sceneWith({ kills }, `
    e.x = u.x; e.z = -12; e.engaged = true; u.engaged = true;
    e.target = u; u.target = e;
    window.__game.simulate(0.2);
    u.kills += V.kills; u.recentCas = 4; u.morale = 80;
    window.__game.simulate(2);
    return { morale: u.morale };`);
  const losing = await moraleAfter(0);
  const winning = await moraleAfter(12);
  assert.ok(winning.morale > losing.morale + 3,
    `expected recent kills to steady morale: 0 kills=${losing.morale}, 12 kills=${winning.morale}`);
});

// --- Review round on #60: rules the old wiring tests guarded that
// the first behavior pass missed. One test per rule.

test('rear melee contact costs far more morale than front contact', async () => {
  const moraleAfter = rear => sceneWith({ rear }, `
    const ez = V.rear ? 12 : -12;
    e.x = u.x; e.z = ez; e.facing = V.rear ? 0 : Math.PI;
    u.target = e; e.target = u;
    // Freeze the enemy's AI: a charging enemy earns the full
    // penalty on its own, which would hide the contact rule.
    e.awake = false; e.order = 'idle'; e.speedNow = 0;
    for (let t = 0; t < 32; t++) {
      window.__game.simulate(0.25);
      // Pin the fight in place and wipe casualty bookkeeping so
      // only the contact face differs between the two runs.
      u.x = 100; u.z = 0; u.facing = 0; e.x = u.x; e.z = ez;
      e.awake = false; e.order = 'idle'; e.speedNow = 0; u.speedNow = 0;
      u.casualties = 0; u.recentCas = 0; u.kills = 0;
      u.men.forEach(m => { m.alive = true; });
      e.men.forEach(m => { m.alive = true; });
    }
    return { morale: u.morale, engaged: u.engaged };`);
  const front = await moraleAfter(false);
  const rear = await moraleAfter(true);
  assert.ok(rear.morale < front.morale - 12,
    `expected rear contact (full penalty) far below front contact: front=${front.morale}, rear=${rear.morale}`);
});

test('rout reason says hit in the rear only on rear contact', async () => {
  const out = await scene((u, e, cav, gen, T) => {
    e.x = u.x; e.z = 12; e.facing = 0;
    u.target = e; e.target = u;
    // Real melee contact in the rear; pin facing so the regiment
    // cannot turn to face its attacker between morale ticks.
    for (let t = 0; t < 10; t++) {
      window.__game.simulate(0.1);
      u.x = 100; u.z = 0; u.facing = 0; e.x = u.x; e.z = 12;
    }
    const engaged = u.engaged;
    u.morale = 10;
    for (let t = 0; t < 20 && u.state !== 'routing'; t++) {
      window.__game.simulate(0.1);
      u.facing = 0; e.x = u.x; e.z = u.z + 12;
    }
    return { engaged, state: u.state,
      factor: T.hud.moraleRead(u)?.factor ?? null };
  });
  assert.equal(out.state, 'routing', `expected routing, actual ${out.state}`);
  assert.match(out.factor ?? '', /hit in the rear/i,
    `expected rout reason to name the rear hit, actual factor=${out.factor}`);
});

test('rout entry clears the chosen ammunition mode', async () => {
  const out = await scene((u, e, cav, gen, T) => {
    T.command.commandState(u).ammoMode = 'withdraw';
    u.morale = 2;
    window.__game.simulate(1);
    return { state: u.state,
      mode: T.command.peekCommandState(u)?.ammoMode ?? null };
  });
  assert.equal(out.state, 'routing', `expected routing, actual ${out.state}`);
  assert.equal(out.mode, null,
    `expected ammunition mode cleared on rout, actual ${out.mode}`);
});

test('general rides to a rallyable router, not a shattered one', async () => {
  // Agincourt, not custom: the army commander owns custom battles
  // and would give the general a different job than his plan.
  const destAfter = shattered => app.battle('agincourt').then(() =>
    app.eval(shattered => {
      const T = window.T, G = T.G;
      G.units.forEach((x, i) => {
        x.x = -200 + (i % 20) * 4; x.z = x.side === 'a' ? 165 : -165;
        x.morale = 80; x.fireAtWill = false; x.ammo = 0;
        x.state = 'steady'; x.shattered = false;
      });
      const genB = G.units.find(x => x.side === 'b' && x.def.general);
      const router = G.units.find(x => x.side === 'b' && !x.def.general
        && !x.def.mounted && !x.def.artillery);
      Object.assign(genB, { x: 0, z: -100, plan: 'reserve', awake: true,
        aiTimer: 0, hasDest: false, order: 'idle', state: 'steady' });
      // A known enemy in sight, or the AI never reaches his plan.
      const foe = G.units.find(x => x.side === 'a' && !x.def.general);
      Object.assign(foe, { x: 30, z: -40, state: 'steady' });
      Object.assign(router, { x: 60, z: -60, state: 'routing',
        shattered, morale: 10, routSince: -100 });
      window.__game.simulate(2);
      return { hasDest: genB.hasDest, destX: genB.destX, destZ: genB.destZ };
    }, shattered));
  const rallyable = await destAfter(false);
  const shattered = await destAfter(true);
  assert.ok(rallyable.hasDest && rallyable.destZ < -65,
    `expected general to ride toward the rallyable router, actual dest=(${rallyable.destX},${rallyable.destZ}) hasDest=${rallyable.hasDest}`);
  assert.ok(!shattered.hasDest,
    `expected general to leave a shattered router, actual dest=(${shattered.destX},${shattered.destZ}) hasDest=${shattered.hasDest}`);
});

test('routing square counts as loose, not formed', async () => {
  const out = await scene((u, e, cav, gen, T) => {
    u.formation = 'square'; u.formationReadyAt = 0;
    const steady = T.combat.effectiveFormation(u);
    u.state = 'routing';
    return { steady, routing: T.combat.effectiveFormation(u) };
  });
  assert.equal(out.steady, 'square',
    `expected steady square to count as square, actual ${out.steady}`);
  assert.equal(out.routing, 'loose',
    `expected routing square to count as loose, actual ${out.routing}`);
});

test('routing men lose their formation in movement', async () => {
  const out = await scene((u, e, cav, gen, T) => {
    u.formation = 'square';
    Object.assign(u, { state: 'routing', shattered: false, morale: 10 });
    window.__game.simulate(3);
    return { disorder: T.movement.unitDisorder(u), state: u.state };
  });
  assert.ok(out.disorder > 0.85,
    `expected routing square at full disorder, actual disorder=${out.disorder} state=${out.state}`);
});

test('Agincourt horn that routs off is shattered', async () => {
  const out = await app.battle('agincourt').then(() => app.eval(() => {
    const T = window.T, G = T.G;
    G.aiVsAi = true;
    G.units.forEach(x => { x.fireAtWill = false; x.ammo = 0; });
    const horn = G.units.find(x => x.tag === 'agincourt-horn-west');
    if (!horn) return { found: false };
    Object.assign(horn, { morale: 20, awake: true, aiTimer: 0 });
    window.__game.simulate(2); // morale repulse: horn begins retiring
    for (let t = 0; t < 40 && horn.state !== 'routing'; t++) {
      // Stand the retiring horn on its rally point, still shaken,
      // so the retire finishes and the rally-or-rout call is made.
      horn.x = -68; horn.z = -112; horn.morale = 20; horn.aiTimer = 0;
      window.__game.simulate(0.5);
    }
    return { found: true, state: horn.state, shattered: horn.shattered };
  }));
  assert.ok(out.found, 'expected the west horn in the Agincourt deployment');
  assert.equal(out.state, 'routing',
    `expected shaken horn to rout off, actual ${out.state}`);
  assert.equal(out.shattered, true,
    'expected a horn that routs off to be shattered (never rallies)');
});
