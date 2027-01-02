// Issue #17/#72: bayonet charges must finish a shaken regiment and
// badly shake (not instantly rout) a fresh flank, while a careless frontal charge into a fresh
// loaded regiment still fails. Real charge lab, seeds 11/22/33.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';

let app;
before(async () => { app = await openApp(); });
after(async () => { await closeApp(app); });

async function runCase(opts) {
  return app.eval(async (o) => {
    await window.__game.startChargeLab({
      attacker: 'lineInfRed', defender: 'lineInfBlue', distance: 70,
      attackerMen: 64, ...o });
    const [atk, def] = window.T.G.units;
    const atk0 = atk.men.filter(m => m.alive).length;
    const def0 = def.men.filter(m => m.alive).length;
    let contactAt = null, defRoutedAt = null, atkRoutedAt = null;
    let maxDefMoralePreContact = def.morale, snap30 = null;
    let minDefMoralePostContact = def.morale;
    for (let t = 0; t < 180; t++) {
      window.__game.simulate(1);
      const now = window.T.G.battleTime;
      if (contactAt === null && atk.engaged && def.engaged) contactAt = now;
      if (contactAt !== null) minDefMoralePostContact = Math.min(minDefMoralePostContact, def.morale);
      if (contactAt === null)
        maxDefMoralePreContact = Math.max(maxDefMoralePreContact, def.morale);
      if (def.state === 'routing' && defRoutedAt === null) defRoutedAt = now;
      if (atk.state === 'routing' && atkRoutedAt === null) atkRoutedAt = now;
      if (contactAt !== null && snap30 === null && now >= contactAt + 30) {
        snap30 = {
          atkMen: atk.men.filter(m => m.alive).length,
          defMen: def.men.filter(m => m.alive).length,
          defMorale: def.morale, defState: def.state,
        };
      }
      if (snap30 && (defRoutedAt !== null || atkRoutedAt !== null)) break;
      if (contactAt !== null && now >= contactAt + 75) break;
    }
    return { contactAt, defRoutedAt, atkRoutedAt, maxDefMoralePreContact, minDefMoralePostContact,
      atk0, def0, snap30,
      atkMen: atk.men.filter(m => m.alive).length,
      defMen: def.men.filter(m => m.alive).length,
      defMorale: def.morale, atkMorale: atk.morale };
  }, opts);
}

test('bayonet charge routs shaken half-size regiment, morale does not regain', async () => {
  for (const seed of [11, 22, 33]) {
    const r = await runCase({ seed, angle: 'front', defenderMen: 32,
      defenderMorale: 25 });
    assert.ok(r.contactAt !== null, `seed ${seed}: never contacted`);
    assert.ok(r.maxDefMoralePreContact <= 27,
      `seed ${seed}: shaken defender regained morale to ${r.maxDefMoralePreContact} while charged`);
    assert.ok(r.defRoutedAt !== null && r.defRoutedAt <= r.contactAt + 30,
      `seed ${seed}: defender did not rout within 30s of contact (${JSON.stringify(r)})`);
  }
});

test('bayonet charge into fresh flank: stands 20s, then breaks (#72/#103)', async () => {
  for (const seed of [11, 22, 33]) {
    const r = await runCase({ seed, angle: 'flank' });
    assert.ok(r.contactAt !== null, `seed ${seed}: never contacted`);
    // Ian Jan 1 (#103): equal flank usually wins in the end, but
    // the fresh defender stands the first 20 s (#72). Contact here
    // is first engagement, a few seconds before impact.
    assert.ok(r.defRoutedAt !== null && r.defRoutedAt >= r.contactAt + 19
        && r.defRoutedAt <= r.contactAt + 60,
      `seed ${seed}: defender rout timing wrong (${JSON.stringify(r)})`);
    assert.ok(r.atkRoutedAt === null || r.defRoutedAt < r.atkRoutedAt,
      `seed ${seed}: attacker broke first (${JSON.stringify(r)})`);
    assert.ok(r.minDefMoralePostContact <= 45,
      `seed ${seed}: flank charge did not badly shake defender, min morale ${r.minDefMoralePostContact}`);
  }
});

test('frontal bayonet charge into fresh loaded regiment still fails 2 of 3', async () => {
  let fails = 0;
  for (const seed of [11, 22, 33]) {
    const r = await runCase({ seed, angle: 'front' });
    const defRoutedEarly = r.defRoutedAt !== null &&
      r.contactAt !== null && r.defRoutedAt <= r.contactAt + 30;
    if (!defRoutedEarly &&
        (r.atkRoutedAt !== null || r.atkMen <= r.defMen)) fails++;
  }
  assert.ok(fails >= 2, `frontal charge failed only ${fails}/3`);
});
