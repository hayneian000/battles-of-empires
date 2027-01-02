// Issue #72: one flank charge must not break a fresh regiment at
// once. Charge lab, 70 m, seeds 11/22/33 (the issue's setup): a fresh
// line regiment hit in the flank by an equal one is badly shaken but
// still standing 20 s after contact; grenadiers lose less ground
// through starting morale only; heavy cavalry in the flank does not
// rout it within 10 s; a regiment already below morale 38, or hit a
// second time, still breaks; rear hurts more than flank, flank more
// than front; a frontal charge into a fresh loaded regiment fails.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';

let app;
before(async () => { app = await openApp(); });
after(async () => { await closeApp(app); });

// Contact = the charge impact itself (stats.charges increments),
// the same clock the issue's table uses.
async function runCase(opts, secondFlank = false) {
  return app.eval(async (o) => {
    await window.__game.startChargeLab({ distance: 70, ...o.opts });
    const [atk, def] = window.T.G.units;
    const men = u => u.men.filter(m => m.alive).length;
    const def0 = men(def), atk0 = men(atk), mor0 = def.morale;
    let contact = null, rout = null, atkRout = null, minMor = 99;
    let secondContact = null, launched = false;
    const snaps = {};
    for (let t = 0; t < 500; t++) {
      window.__game.simulate(0.5);
      const now = window.T.G.battleTime;
      if (contact === null && window.T.G.stats.charges > 0) contact = now;
      if (contact !== null) {
        minMor = Math.min(minMor, def.morale);
        for (const dt of [10, 20, 30])
          if (snaps[dt] === undefined && now >= contact + dt)
            snaps[dt] = { mor: def.morale, men: men(def), state: def.state,
              atkMen: men(atk), atkState: atk.state };
        if (o.secondFlank && !launched && snaps[20]) {
          // A second formed flank charge: the attacker reforms on the
          // defender's current flank, 45 m out, and charges again.
          launched = true;
          const f = def.facing, dx = -Math.cos(f), dz = -Math.sin(f);
          const nx = def.x + dx * 45, nz = def.z + dz * 45;
          const ox = nx - atk.x, oz = nz - atk.z;
          atk.x = nx; atk.z = nz; atk.facing = f + Math.PI / 2;
          for (const m of atk.men) { m.x += ox; m.z += oz; }
          atk.chargeCd = 0; atk.speedNow = 0; atk.run = true;
          atk.engaged = false; atk.hasDest = false;
          window.T.orders.orderAttack(atk, def, true, true);
        }
        if (launched && secondContact === null
            && window.T.G.stats.charges > 1) secondContact = now;
      }
      if (rout === null && def.state === 'routing') rout = now;
      if (atkRout === null && atk.state === 'routing') atkRout = now;
      if (secondContact !== null && now >= secondContact + 30) break;
      if (!o.secondFlank && contact !== null && now >= contact + (o.horizon ?? 40)) break;
      if (o.secondFlank && contact !== null && now >= contact + 110) break;
    }
    return { contact, rout, atkRout, secondContact, def0, atk0, mor0,
      minMor, snaps, defMen: men(def), atkMen: men(atk),
      defMor: def.morale, defState: def.state, atkState: atk.state };
  }, { opts, secondFlank });
}

const line = { attacker: 'lineInfRed', defender: 'lineInfBlue',
  attackerMen: 64 };

test('fresh line flanked by equal line: standing at +20s, morale down 25+', async () => {
  for (const seed of [11, 22, 33]) {
    const r = await runCase({ ...line, seed, angle: 'flank' });
    assert.ok(r.contact !== null, `seed ${seed}: no contact`);
    assert.ok(r.rout === null || r.rout > r.contact + 20,
      `seed ${seed}: routed at ${r.rout}, contact ${r.contact}`);
    assert.ok(r.snaps[20] && r.snaps[20].state !== 'routing',
      `seed ${seed}: not standing at +20s (${JSON.stringify(r.snaps[20])})`);
    assert.ok(r.mor0 - r.snaps[20].mor >= 25,
      `seed ${seed}: morale ${r.mor0} -> ${r.snaps[20].mor} at +20s, not clearly shaken`);
  }
});

test('grenadiers lose less ground than line, starting morale only', async () => {
  for (const seed of [11, 22, 33]) {
    const l = await runCase({ ...line, seed, angle: 'flank' });
    // Same test: an equal-sized attacker (52 grenadiers, so 52 line).
    const g = await runCase({ ...line, seed, angle: 'flank',
      defender: 'grenadierBlue', attackerMen: 52 });
    assert.ok(g.rout === null || g.rout > g.contact + 20,
      `seed ${seed}: grenadiers routed at ${g.rout}`);
    assert.ok(g.snaps[20].mor > l.snaps[20].mor,
      `seed ${seed}: grenadier morale ${g.snaps[20].mor} at +20s not above line ${l.snaps[20].mor}`);
  }
});

test('heavy cavalry flank does not rout fresh line within 10s', async () => {
  for (const seed of [11, 22, 33]) {
    const r = await runCase({ attacker: 'heavyCavRed',
      defender: 'lineInfBlue', seed, angle: 'flank' });
    assert.ok(r.contact !== null, `seed ${seed}: no contact`);
    assert.ok(r.rout === null || r.rout > r.contact + 10,
      `seed ${seed}: routed ${r.rout - r.contact}s after contact`);
  }
});

test('regiment already below morale 38 breaks when flanked, 3 of 3', async () => {
  for (const seed of [11, 22, 33]) {
    const r = await runCase({ ...line, seed, angle: 'flank',
      defenderMorale: 35 });
    assert.ok(r.rout !== null && r.rout <= r.contact + 20,
      `seed ${seed}: shaken regiment did not break (${JSON.stringify(r)})`);
  }
});

test('second flank charge breaks the fresh line regiment', async () => {
  for (const seed of [11, 22, 33]) {
    const r = await runCase({ ...line, seed, angle: 'flank' }, true);
    assert.ok(r.snaps[20] && r.snaps[20].state !== 'routing',
      `seed ${seed}: not standing before the second charge`);
    // #103: on some seeds the first hit now breaks it just after
    // +20 s, before the second charge can land on a routing
    // regiment - that is the same break, earlier.
    assert.ok(r.rout !== null && (r.secondContact === null
        || r.rout <= r.secondContact + 30),
      `seed ${seed}: second flank charge did not break it (${JSON.stringify(r)})`);
  }
});

test('rear hurts more than flank, flank more than front', async () => {
  for (const seed of [11, 22, 33]) {
    const front = await runCase({ ...line, seed, angle: 'front' });
    const flank = await runCase({ ...line, seed, angle: 'flank' });
    const rear = await runCase({ ...line, seed, angle: 'rear' });
    assert.ok(flank.minMor < front.minMor,
      `seed ${seed}: flank min morale ${flank.minMor} not below front ${front.minMor}`);
    // Both may rout inside the window now (#103), and routed
    // morale floors at 0 either way; compare at +20 s instead.
    assert.ok(rear.snaps[20].mor < flank.snaps[20].mor,
      `seed ${seed}: rear morale at +20s ${rear.snaps[20].mor} not below flank ${flank.snaps[20].mor}`);
  }
});

test('frontal charge into fresh loaded regiment still fails 2 of 3', async () => {
  let fails = 0;
  for (const seed of [11, 22, 33]) {
    const r = await runCase({ ...line, seed, angle: 'front' });
    const defRoutedEarly = r.rout !== null && r.rout <= r.contact + 30;
    if (!defRoutedEarly && (r.atkRout !== null || r.atkMen <= r.defMen))
      fails++;
  }
  assert.ok(fails >= 2, `frontal charge failed only ${fails}/3`);
});

// Ian Jan 1 (#103 review): equal flank should usually win in the
// end - defender stands shaken at +20 s, then breaks before the
// attacker does. Same for rear.
for (const angle of ['flank', 'rear']) {
  test(`equal ${angle} charge usually wins: defender breaks first`, async () => {
    let wins = 0; const rows = [];
    for (const seed of [11, 22, 33, 44, 55, 66]) {
      const r = await runCase({ ...line, seed, angle, horizon: 110 });
      const stood = r.snaps[20] && r.snaps[20].state !== 'routing';
      const won = stood && r.rout !== null
        && (r.atkRout === null || r.rout < r.atkRout);
      if (won) wins++;
      rows.push(`seed ${seed}: contact ${r.contact?.toFixed(1)} ` +
        `defRout ${r.rout?.toFixed(1)} atkRout ${r.atkRout?.toFixed(1)} ` +
        `men def ${r.defMen} atk ${r.atkMen} mor20 ${r.snaps[20]?.mor?.toFixed(0)}`);
    }
    console.log(`[${angle} equal] wins ${wins}/6\n  ` + rows.join('\n  '));
    assert.ok(wins >= 5, `equal ${angle} charge won only ${wins}/6`);
  });
}
