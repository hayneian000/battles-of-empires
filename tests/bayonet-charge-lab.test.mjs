// Issue #17: bayonet charges must finish a shaken regiment and
// punish a flank, while a careless frontal charge into a fresh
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
    for (let t = 0; t < 180; t++) {
      window.__game.simulate(1);
      const now = window.T.G.battleTime;
      if (contactAt === null && atk.engaged && def.engaged) contactAt = now;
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
    return { contactAt, defRoutedAt, atkRoutedAt, maxDefMoralePreContact,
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

test('bayonet charge into fresh flank routs or out-kills defender', async () => {
  for (const seed of [11, 22, 33]) {
    const r = await runCase({ seed, angle: 'flank' });
    // Defender may break at the decision point before steel contact.
    const contact = r.contactAt ?? r.defRoutedAt;
    assert.ok(contact !== null, `seed ${seed}: never contacted`);
    const routed = r.defRoutedAt !== null && r.defRoutedAt <= contact + 30;
    const outKilled = r.snap30 &&
      (r.def0 - r.snap30.defMen) > (r.atk0 - r.snap30.atkMen);
    assert.ok(routed || outKilled,
      `seed ${seed}: flank charge neither routed nor out-killed (${JSON.stringify(r)})`);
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
