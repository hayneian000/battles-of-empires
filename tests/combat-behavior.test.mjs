// Combat rules in the running game (#43 step 5, combat area).
// Replaces the source-text wiring tests that used to sit in
// melee-mode.test.mjs (fire suppression + attack-order tail),
// cav-arty.test.mjs ('combat and AI actually run the model') and
// terrain-combat.test.mjs ('wiring: combat/movement/AI/HUD consume
// the exposure model'). The pure models stay unit-tested in those
// files; here the same rules are driven through the real sim
// (charge lab / custom battle via tests/app-harness.mjs).
//
// Not covered here, left for their own areas: AI-only reads
// (ai.ts guardingGuns, maybeTerrainShift/aiAdvance) and minimap
// dead-ground spotting; their pure models remain tested where they
// were. Five rules whose area PR has not landed yet keep their old
// source-check lines until then (#64 review): deep-water
// guardImpassable, threatCostAt and HUD coverLabel in
// terrain-combat.test.mjs; AI artillerySupport scoring and
// artilleryDiscipline in cav-arty.test.mjs.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';

let app;
before(async () => { app = await openApp(); });
after(closeApp);

test('melee mode: no fire at will while ON (square too), reload ticks, OFF resumes', async () => {
  const r = await app.eval(async () => {
    const out = {};
    for (const square of [false, true]) {
      await window.__game.startChargeLab({ attacker: 'lineInfRed',
        defender: 'lineInfBlue', distance: 80, seed: 7, order: false });
      const [me, foe] = window.T.G.units;
      foe.fireAtWill = false;
      if (square) { me.formation = 'square'; me.formationReadyAt = -99; }
      me.meleeMode = true; me.fireAtWill = true; me.reload = 5;
      const ammo0 = me.ammo;
      window.__game.simulate(10);
      const on = { ammo0, ammo: me.ammo, reload: me.reload, last: me.lastFiredAt };
      me.meleeMode = false;
      window.__game.simulate(5);
      out[square ? 'square' : 'line'] = { on,
        off: { ammo: me.ammo, last: me.lastFiredAt } };
    }
    return out;
  });
  for (const [kind, v] of Object.entries(r)) {
    assert.equal(v.on.ammo, v.on.ammo0,
      `${kind}: melee mode ON at 80m fired anyway (ammo ${v.on.ammo0} -> ${v.on.ammo})`);
    assert.equal(v.on.last, -99, `${kind}: volley while ON (lastFiredAt ${v.on.last})`);
    assert.ok(v.on.reload <= 0,
      `${kind}: reload should tick down while suppressed (5 -> ${v.on.reload})`);
    assert.ok(v.off.ammo < v.on.ammo && v.off.last > 0,
      `${kind}: fire should resume at once when OFF (ammo ${v.off.ammo}, last ${v.off.last})`);
  }
  assert.deepEqual(app.errors, []);
});

test('attack orders: fire mode stops at 80% musket range and shoots, melee mode closes to contact', async () => {
  const r = await app.eval(async () => {
    const out = {};
    for (const melee of [false, true]) {
      await window.__game.startChargeLab({ attacker: 'lineInfRed',
        defender: 'lineInfBlue', distance: 170, seed: 7, order: false });
      const [me, foe] = window.T.G.units;
      foe.fireAtWill = false; me.meleeMode = melee;
      window.T.orders.orderAttack(me, foe, melee, false);
      const toast = [...document.querySelectorAll('.toast')].at(-1)?.textContent ?? '';
      let minD = 999, firedD = null, contact = false;
      for (let t = 0; t < 90; t++) {
        window.__game.simulate(1);
        const d = Math.hypot(me.x - foe.x, me.z - foe.z);
        minD = Math.min(minD, d);
        if (firedD === null && me.lastFiredAt > 0) firedD = d;
        if (me.engaged) contact = true;
        if (!melee && firedD !== null && me.speedNow < 0.3) break;
        if (melee && contact) break;
      }
      out[melee ? 'melee' : 'fire'] = { toast, minD, firedD, contact,
        ammo: me.ammo, order: me.order };
    }
    return out;
  });
  // Musket range 145m, so the fire-mode stop is 116m.
  assert.ok(r.fire.firedD !== null && r.fire.minD > 100 && r.fire.minD < 130,
    `fire mode should stop near 116m and shoot (min ${r.fire.minD.toFixed(0)}m, fired at ${r.fire.firedD?.toFixed(0)}m)`);
  assert.equal(r.fire.order, 'attack');
  assert.match(r.melee.toast, /closing to melee - will not stop to fire/,
    `melee order toast: ${r.melee.toast}`);
  assert.ok(r.melee.contact && r.melee.minD < 30,
    `melee mode should close to contact (min ${r.melee.minD.toFixed(0)}m, contact ${r.melee.contact})`);
  assert.equal(r.melee.firedD, null,
    `melee mode must not stop to shoot on the way in (fired at ${r.melee.firedD}m)`);
  assert.deepEqual(app.errors, []);
});

test('cavalry reaching the guns mauls and routs the crew, silences and captures the battery', async () => {
  const r = await app.eval(async () => {
    const alive = u => u.men.filter(m => m.alive).length;
    await window.__game.startChargeLab({ attacker: 'hussarRed',
      defender: 'artilleryBlue', distance: 70, seed: 11 });
    const [cav, gun] = window.T.G.units;
    const men0 = alive(gun);
    let contact = null, routed = null, ammoAtRout = null;
    for (let t = 0; t < 70; t++) {
      window.__game.simulate(1);
      if (contact === null && cav.engaged) contact = window.T.G.battleTime;
      if (routed === null && gun.state === 'routing') {
        routed = { at: window.T.G.battleTime, men: alive(gun) };
        ammoAtRout = gun.ammo;
      }
      if (routed && window.T.G.battleTime >= routed.at + 35) break;
    }
    return { men0, contact, routed, ammoAtRout, ammo: gun.ammo,
      men: alive(gun), state: gun.state, cavMen: alive(cav),
      captured: window.T.combat.gunsCaptured(gun),
      toasts: [...document.querySelectorAll('.toast')].map(e => e.textContent) };
  });
  assert.ok(r.contact !== null, 'hussars never reached the guns');
  assert.ok(r.routed && r.routed.at <= r.contact + 15,
    `crew should break soon after contact (contact ${r.contact}s, routed ${JSON.stringify(r.routed)})`);
  assert.ok(r.routed.men <= r.men0 * 0.7,
    `crew mauled at impact: ${r.men0} -> ${r.routed.men} men by the rout`);
  assert.ok(r.toasts.some(t => /abandons its guns/.test(t)),
    `abandonment announced: ${JSON.stringify(r.toasts)}`);
  assert.equal(r.ammo, r.ammoAtRout,
    `silenced battery must not fire again (ammo ${r.ammoAtRout} -> ${r.ammo})`);
  assert.ok(r.captured || r.state === 'destroyed',
    `battery captured or crew destroyed (captured ${r.captured}, state ${r.state}, men ${r.men})`);
  assert.deepEqual(app.errors, []);
});

test('AI guns hold canister for closing cavalry; player ammunition stays manual', async () => {
  const r = await app.eval(async () => {
    const alive = u => u.men.filter(m => m.alive).length;
    const out = {};
    // AI battery (side b): horse already closing, gun loaded.
    await window.__game.startChargeLab({ attacker: 'hussarRed',
      defender: 'artilleryBlue', distance: 280, seed: 11, order: false });
    let [cav, gun] = window.T.G.units;
    gun.reload = 999;
    window.T.orders.orderAttack(cav, gun, true, true);
    for (let t = 0; t < 30 && Math.hypot(cav.x - gun.x, cav.z - gun.z) > 195; t++)
      window.__game.simulate(1);
    gun.reload = 0; gun.stillSince = -99;
    const ai = { ammo0: gun.ammo, cav0: alive(cav), held: [], firedD: null };
    for (let t = 0; t < 16; t++) {
      window.__game.simulate(1);
      const d = Math.hypot(cav.x - gun.x, cav.z - gun.z);
      if (gun.ammo === ai.ammo0)
        ai.held.push({ d, mode: gun.artilleryMode,
          reason: window.T.command.peekCommandState(gun)?.holdReason ?? '' });
      else if (ai.firedD === null) ai.firedD = d;
    }
    ai.ammo = gun.ammo; ai.cavMen = alive(cav);
    out.ai = ai;
    // Player battery (side a), same closing horse: no discipline
    // override - the round load the player chose is fired as round.
    await window.__game.startChargeLab({ attacker: 'artilleryRed',
      defender: 'hussarBlue', distance: 280, seed: 11, order: false });
    let [pg, ec] = window.T.G.units;
    pg.reload = 999; pg.artilleryMode = 'round';
    ec.order = 'melee'; ec.target = pg; ec.run = true;
    for (let t = 0; t < 30 && Math.hypot(ec.x - pg.x, ec.z - pg.z) > 195; t++)
      window.__game.simulate(1);
    pg.reload = 0; pg.stillSince = -99;
    const ammo0 = pg.ammo;
    window.__game.simulate(3);
    out.player = { ammo0, ammo: pg.ammo, mode: pg.artilleryMode,
      reason: window.T.command.peekCommandState(pg)?.holdReason ?? '' };
    return out;
  });
  assert.ok(r.ai.held.length >= 3 && r.ai.held.every(h =>
    h.mode === 'canister' && /holding canister/.test(h.reason)),
  `AI gun should hold the load as canister while horse closes: ${JSON.stringify(r.ai.held)}`);
  assert.ok(r.ai.firedD !== null && r.ai.firedD < 110,
    `canister let go inside canister range (fired at ${r.ai.firedD?.toFixed(0)}m)`);
  assert.ok(r.ai.cavMen < r.ai.cav0,
    `canister hurts the horse (${r.ai.cav0} -> ${r.ai.cavMen})`);
  assert.ok(r.player.ammo < r.player.ammo0 && r.player.mode === 'round'
    && !/holding canister/.test(r.player.reason),
  `player gun fires its chosen round load, no discipline hold: ${JSON.stringify(r.player)}`);
  assert.deepEqual(app.errors, []);
});

test('guns traverse onto a flank target before firing', async () => {
  const r = await app.eval(async () => {
    await window.__game.startChargeLab({ attacker: 'lineInfRed',
      defender: 'artilleryBlue', distance: 200, seed: 11, order: false,
      angle: 'flank' });
    const [inf, gun] = window.T.G.units;
    inf.fireAtWill = false; gun.reload = 0; gun.stillSince = -99;
    const facing0 = gun.facing, ammo0 = gun.ammo, samples = [];
    for (let t = 0; t < 20; t++) {
      window.__game.simulate(1);
      samples.push({ facing: gun.facing, ammo: gun.ammo,
        reason: window.T.command.peekCommandState(gun)?.holdReason ?? '' });
      if (gun.ammo < ammo0 && t > 8) break;
    }
    return { facing0, ammo0, samples };
  });
  const held = r.samples.filter(s => s.ammo === r.ammo0);
  assert.ok(held.length >= 3 && held.every(s => /traversing guns/.test(s.reason)),
    `flank target: guns hold while traversing: ${JSON.stringify(r.samples.slice(0, 8))}`);
  const last = r.samples.at(-1);
  assert.ok(last.ammo < r.ammo0 && Math.abs(last.facing - r.facing0) > 0.5,
    `guns fire only after slewing onto the target (facing ${r.facing0.toFixed(2)} -> ${last.facing.toFixed(2)}, ammo ${r.ammo0} -> ${last.ammo})`);
  assert.deepEqual(app.errors, []);
});

/** Custom battle reduced to one pair of units on authored ground. */
const pair = (app2, cfg) => app2.eval(async c => {
  const { G, battle, combat, orders } = window.T;
  const alive = u => u.men.filter(m => m.alive).length;
  const put = (u, x, z) => {
    for (const s of u.men) { s.x += x - u.x; s.z += z - u.z; }
    u.x = x; u.z = z;
  };
  await window.__game.startBattle({ aiVsAi: true, seed: 5 });
  const setup = (extra, pickA, pickB, seed = 5) => {
    battle.startBattle({ ...G.scenario, features: [], zones: [],
      road: undefined, river: undefined, ...extra }, 'a', true, seed);
    G.simming = true; G.aiVsAi = false; G.playerSide = 'a';
    const me = G.units.find(u => u.side === 'a' && pickA(u));
    const foe = G.units.find(u => u.side === 'b' && pickB(u));
    G.units = G.units.filter(u => u === me || u === foe);
    return [me, foe];
  };
  const line = u => u.def.missile && !u.def.mounted && !u.def.artillery;
  const cav = u => u.def.mounted && !u.def.missile && !u.def.general;
  const gun = u => !!u.def.artillery;
  const flat = { heightProfile: { slopeZ: 0, micro: 0, hills: [] } };
  const out = {};

  if (c === 'exposure') {
    const hill = { heightProfile: { slopeZ: 0, micro: 0, hills: [[0, 0, 7, 26]] } };
    // Same 100m shot: target in dead ground behind the hill vs open.
    for (const [name, meZ, foeZ] of [['dead', -70, 30], ['open', 130, 30]]) {
      const [me, foe] = setup(hill, line, line);
      put(me, 0, meZ); me.facing = meZ < foeZ ? Math.PI : 0;
      put(foe, 0, foeZ); foe.facing = meZ < foeZ ? 0 : Math.PI;
      foe.fireAtWill = false; foe.revealed = true; foe.hidden = false;
      foe.lastFiredAt = -99;
      const read = combat.coverDetailFor(foe, me.x, me.z, 0);
      const cand = combat.fireCandidates(me, 145, 0).find(x => x.id === foe.id);
      me.reload = 0;
      const ammo0 = me.ammo, men0 = alive(foe);
      window.__game.simulate(12);
      out[name] = { exposure: read.exposure, canTargetFlat: read.canTargetFlat,
        label: read.coverLabel, candExposure: cand?.exposure ?? null,
        ammo0, ammo: me.ammo, men0, men: alive(foe) };
    }
    // Wall cover: four volleys at a tucked target vs the same in open.
    for (const wall of [false, true]) {
      const [me, foe] = setup({ ...flat,
        features: wall ? [{ kind: 'wall', x: 0, z: 24, w: 60, d: 3 }] : [] },
        line, line);
      put(me, 0, -70); me.facing = Math.PI;
      put(foe, 0, 30); foe.facing = 0; foe.fireAtWill = false; foe.revealed = true;
      const read = combat.coverDetailFor(foe, me.x, me.z, 0);
      const men0 = alive(foe);
      for (let v = 0; v < 4; v++) {
        me.reload = 0; me.ammo = 16; window.__game.simulate(3);
      }
      out[wall ? 'wall' : 'nowall'] = { exposure: read.exposure,
        label: read.coverLabel, men0, men: alive(foe) };
    }
  }

  if (c === 'slope') {
    // Downhill charge vs the SAME charge on the flat, averaged over
    // seeds, losses read at the impact tick. Down-vs-up does not
    // isolate chargeSlopeFactor: slope speed alone (11.2 vs 6.2 m/s
    // at impact) makes downhill win even with the factor removed.
    // Against flat the speed edge is only ~12% (11.2 vs 10.0 m/s,
    // worth ~1.25x impact casualties); the slope factor takes the
    // casualty ratio to ~1.6x. Asserting >= 1.35x therefore fails
    // if chargeSlopeFactor stops being applied (mutation-checked).
    out.charges = [];
    for (const seed of [5, 6, 7, 8, 9, 10]) {
      for (const [name, prof] of [['down',
          { slopeZ: 0.15, micro: 0, hills: [] }], ['flat', flat.heightProfile]]) {
        const [me, foe] = setup({ heightProfile: prof }, cav, line, seed);
        put(me, 0, 75); put(foe, 0, 10);
        foe.fireAtWill = false; foe.facing = Math.PI; me.facing = 0;
        const men0 = alive(foe);
        orders.orderAttack(me, foe, true, true);
        let loss = null;
        for (let t = 0; t < 200 && loss === null; t++) {
          window.__game.simulate(0.1);
          if (me._lastCharge) loss = men0 - alive(foe);
        }
        out.charges.push({ seed, name, loss });
      }
    }
    // Marching 60m uphill takes materially longer than on the flat.
    for (const [name, prof] of [['uphill', { slopeZ: 0.15, micro: 0, hills: [] }],
      ['flat', flat.heightProfile]]) {
      const [me, foe] = setup({ heightProfile: prof }, line, line);
      put(me, 0, -30); put(foe, 150, -140);
      foe.fireAtWill = false; me.fireAtWill = false;
      orders.orderMove(me, 0, 30, null, 0, true);
      let arrived = null;
      for (let t = 0; t < 80; t++) {
        window.__game.simulate(1);
        if (Math.abs(me.z - 30) < 3) { arrived = G.battleTime; break; }
      }
      out['march_' + name] = { arrived, z: me.z };
    }
    // Melee grind in a marsh kills slower than on open ground.
    // Centres 8m apart (already in contact, so marsh movement
    // speed cannot explain the gap) and morale pinned (no rout
    // either side): the remaining difference is surfaceMeleeFactor
    // (foot x0.8). Averaged over two seeds; asserting marsh losses
    // <= 0.8x open fails if the factor stops being applied
    // (mutation-checked; without it the ratio is 0.89).
    out.marshMelee = [];
    for (const seed of [5, 6]) {
      for (const marsh of [false, true]) {
        const [me, foe] = setup({ ...flat,
          zones: marsh ? [{ x: 0, z: 0, r: 60, kind: 'marsh' }] : [] },
          line, line, seed);
        put(me, 0, 4); put(foe, 0, -4);
        me.facing = 0; foe.facing = Math.PI;
        me.fireAtWill = false; foe.fireAtWill = false;
        orders.orderAttack(me, foe, true, true);
        foe.order = 'melee'; foe.target = me;
        const men0 = alive(me) + alive(foe);
        for (let t = 0; t < 40; t++) {
          me.morale = 100; foe.morale = 100;
          window.__game.simulate(1);
        }
        out.marshMelee.push({ seed, marsh,
          loss: men0 - alive(me) - alive(foe) });
      }
    }
    // Marching 60m through marsh vs open ground: surfaceSpeedFactor
    // (foot marsh core x0.6) is the only difference between the two
    // runs, so arrival must be materially later in the marsh.
    out.marshMarch = [];
    for (const marsh of [false, true]) {
      const [me, foe] = setup({ ...flat,
        zones: marsh ? [{ x: 0, z: 0, r: 70, kind: 'marsh' }] : [] },
        line, line);
      put(me, 0, -30); put(foe, 150, -140);
      foe.fireAtWill = false; me.fireAtWill = false;
      orders.orderMove(me, 0, 30, null, 0, true);
      let arrived = null;
      for (let t = 0; t < 120 && arrived === null; t++) {
        window.__game.simulate(1);
        if (Math.abs(me.z - 30) < 3) arrived = G.battleTime;
      }
      out.marshMarch.push({ marsh, arrived });
    }
  }
  if (c === 'gunCrew') {
    // Horse already among the guns, no charge impact (chargeCd
    // pinned): the grind alone must cut the crew down far faster
    // than foot in the same spot, and the crew's sidearms barely
    // answer. That is gunCrewMeleeFactor (mounted vs crew x2.3,
    // crew vs mounted x0.3; foot vs crew x1.5). Morale pinned so
    // neither side routs out of the measurement.
    out.crew = [];
    for (const seed of [5, 6, 7]) {
      for (const [name, pick] of [['cav', cav], ['foot', line]]) {
        const [me, foe] = setup(flat, pick, gun, seed);
        put(me, 0, 10); put(foe, 0, 0);
        me.facing = 0; foe.facing = Math.PI;
        me.fireAtWill = false; foe.fireAtWill = false;
        orders.orderAttack(me, foe, true, true);
        foe.order = 'melee'; foe.target = me;
        me.chargeCd = 999; foe.chargeCd = 999; me.speedNow = 0;
        const me0 = alive(me), foe0 = alive(foe);
        for (let t = 0; t < 20; t++) {
          me.morale = 100; foe.morale = 100;
          window.__game.simulate(1);
        }
        out.crew.push({ seed, name, crewLoss: foe0 - alive(foe),
          atkLoss: me0 - alive(me) });
      }
    }
  }
  return out;
}, cfg);

test('terrain exposure in game: dead ground cannot be shot, wall cover cuts casualties', async () => {
  const r = await pair(app, 'exposure');
  assert.equal(r.dead.canTargetFlat, false,
    `dead-ground target should not be flat-fireable (${r.dead.label})`);
  assert.ok(r.dead.candExposure !== null && r.dead.candExposure < 0.15,
    `fire candidate exposure in dead ground: ${r.dead.candExposure}`);
  assert.equal(r.dead.ammo, r.dead.ammo0,
    `no volley into dead ground (ammo ${r.dead.ammo0} -> ${r.dead.ammo})`);
  assert.equal(r.dead.men, r.dead.men0, 'dead-ground target takes no casualties');
  assert.ok(r.open.ammo < r.open.ammo0 && r.open.men < r.open.men0,
    `same shot in the open fires and kills (ammo ${r.open.ammo0} -> ${r.open.ammo}, men ${r.open.men0} -> ${r.open.men})`);
  const wallLoss = r.wall.men0 - r.wall.men, openLoss = r.nowall.men0 - r.nowall.men;
  assert.ok(r.wall.exposure < 0.5 && wallLoss < openLoss * 0.6,
    `wall cover: exposure ${r.wall.exposure.toFixed(2)} (${r.wall.label}), losses ${wallLoss} vs ${openLoss} in the open`);
  assert.deepEqual(app.errors, []);
});

test('slope and surface in game: downhill charge hits harder than flat, uphill and marsh marches slower, marsh melee slower', async () => {
  const r = await pair(app, 'slope');
  const avg = xs => xs.reduce((a, b) => a + b, 0) / xs.length;
  const downLoss = avg(r.charges.filter(x => x.name === 'down').map(x => x.loss));
  const flatLoss = avg(r.charges.filter(x => x.name === 'flat').map(x => x.loss));
  assert.ok(r.charges.every(x => x.loss !== null),
    `every charge landed: ${JSON.stringify(r.charges)}`);
  assert.ok(downLoss >= flatLoss * 1.35 && downLoss >= flatLoss + 4,
    `downhill impact losses ${downLoss.toFixed(1)} vs flat ${flatLoss.toFixed(1)} ` +
    `(ratio ${(downLoss / flatLoss).toFixed(2)}; without the factor it is 1.25)`);
  assert.ok(r.march_uphill.arrived > r.march_flat.arrived * 1.25,
    `60m march uphill ${r.march_uphill.arrived}s vs flat ${r.march_flat.arrived}s`);
  const marshArr = r.marshMarch.find(x => x.marsh).arrived;
  const openArr = r.marshMarch.find(x => !x.marsh).arrived;
  assert.ok(marshArr > openArr * 1.35,
    `60m march through marsh ${marshArr}s vs open ${openArr}s`);
  const marshLoss = avg(r.marshMelee.filter(x => x.marsh).map(x => x.loss));
  const openLoss = avg(r.marshMelee.filter(x => !x.marsh).map(x => x.loss));
  assert.ok(marshLoss <= openLoss * 0.8,
    `marsh melee losses ${marshLoss.toFixed(1)} vs open ${openLoss.toFixed(1)} in 40s ` +
    `(ratio ${(marshLoss / openLoss).toFixed(2)})`);
  assert.deepEqual(app.errors, []);
});

test('horse among the guns cuts the crew down far faster than foot, crew barely answers', async () => {
  const r = await pair(app, 'gunCrew');
  const avg = xs => xs.reduce((a, b) => a + b, 0) / xs.length;
  const cav = r.crew.filter(x => x.name === 'cav');
  const foot = r.crew.filter(x => x.name === 'foot');
  const cavCrew = avg(cav.map(x => x.crewLoss));
  const footCrew = avg(foot.map(x => x.crewLoss));
  assert.ok(cavCrew >= 5 && cavCrew >= footCrew + 4,
    `crew losses in 20s of grind: horse ${cavCrew.toFixed(1)} vs foot ` +
    `${footCrew.toFixed(1)} (${JSON.stringify(r.crew)})`);
  assert.ok(avg(cav.map(x => x.atkLoss)) <= 1,
    `crew sidearms barely answer horse: ${JSON.stringify(cav)}`);
  assert.deepEqual(app.errors, []);
});
