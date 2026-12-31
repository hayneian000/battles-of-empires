// Issue #17 review: charge disorder must cut the DISORDERED
// regiment's own melee power, not its opponent's. A flank bayonet
// charge disorders the defender for ~48 s (full cut while files
// redress, then fading). With both morales held >= 75 so the melee
// continues instead of routing, compare damage dealt in an early
// window (disorder full) against a late window (redressed), for
// both regiments: the double ratio cancels contact geometry,
// fatigue and declining men. Fixed wiring: defender early/late
// ~0.7, attacker ~1, double ratio ~0.7. Inverted wiring (the bug):
// attacker early/late ~0.7, defender ~1, double ratio ~1.4.
// Also: only bayonet-armed foot announces a "bayonet charge";
// Falxmen/Longbowmen announce a plain "charge".
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';

let app;
before(async () => { app = await openApp(); });
after(async () => { await closeApp(app); });

async function flankMelee(seed) {
  return app.eval(async (s) => {
    await window.__game.startChargeLab({
      attacker: 'grenadierRed', defender: 'grenadierBlue', distance: 70,
      attackerMen: 104, defenderMen: 104, angle: 'flank', seed: s,
      // No shooting: point-blank volleys would swamp the melee grind.
      defenderFireAtWill: false,
      attackerOpts: { fireAtWill: false, ammo: 0 },
      defenderOpts: { fireAtWill: false, ammo: 0 } });
    const [atk, def] = window.T.G.units;
    const men = u => u.men.filter(m => m.alive).length;
    let contactAt = null;
    const snap = {};
    for (let t = 0; t < 320; t++) {
      // Hold morale up: disorder/shock must not rout either side,
      // the melee grind is what is being measured.
      atk.morale = Math.max(atk.morale, 75);
      def.morale = Math.max(def.morale, 75);
      window.__game.simulate(0.5);
      const now = window.T.G.battleTime;
      if (contactAt === null && atk.engaged && def.engaged) contactAt = now;
      if (contactAt === null) continue;
      const dt = now - contactAt;
      for (const [key, at] of [['e0', 8], ['e1', 23], ['l0', 52], ['l1', 67]])
        if (snap[key] === undefined && dt >= at)
          snap[key] = { atk: men(atk), def: men(def) };
      if (snap.l1) break;
    }
    return { contactAt, snap, atkState: atk.state, defState: def.state };
  }, seed);
}

test('disordered regiment deals less melee damage while disordered', async () => {
  let defEarly = 0, defLate = 0, atkEarly = 0, atkLate = 0;
  for (const seed of [11, 22, 33]) {
    const r = await flankMelee(seed);
    assert.ok(r.contactAt !== null && r.snap.e0 && r.snap.l1,
      `seed ${seed}: no sustained melee (${JSON.stringify(r)})`);
    assert.notEqual(r.defState, 'routing', `seed ${seed}: defender routed`);
    // Damage dealt BY the defender = attacker men lost, and vice versa.
    const dE = r.snap.e0.atk - r.snap.e1.atk;
    const dL = r.snap.l0.atk - r.snap.l1.atk;
    const aE = r.snap.e0.def - r.snap.e1.def;
    const aL = r.snap.l0.def - r.snap.l1.def;
    defEarly += dE; defLate += dL; atkEarly += aE; atkLate += aL;
    console.log(`[disorder seed ${seed}] defender dealt early ${dE} ` +
      `late ${dL}; attacker dealt early ${aE} late ${aL}`);
  }
  assert.ok(defLate >= 10 && atkLate >= 10,
    `melee too bloodless to judge: late def ${defLate} atk ${atkLate}`);
  const ratio = (defEarly / defLate) / (atkEarly / atkLate);
  console.log(`[disorder] double ratio ${ratio.toFixed(2)} ` +
    `(def ${defEarly}/${defLate}, atk ${atkEarly}/${atkLate})`);
  assert.ok(ratio < 1.0,
    `double ratio ${ratio.toFixed(2)} >= 1: disorder is not cutting ` +
    'the disordered regiment\'s own melee power');
});

async function chargeToast(attacker, defender) {
  return app.eval(async (o) => {
    await window.__game.startChargeLab({
      attacker: o.attacker, defender: o.defender, distance: 70,
      angle: 'flank', seed: 11 });
    const seen = new Set();
    for (let t = 0; t < 120; t++) {
      window.__game.simulate(0.5);
      for (const el of document.querySelectorAll('#toasts .toast'))
        seen.add(el.textContent);
      if ([...seen].some(x => /charge( in the (flank|rear))? into/.test(x))) break;
    }
    return [...seen];
  }, { attacker, defender });
}

test('charge toast names the bayonet only for bayonet-armed foot', async () => {
  const musket = await chargeToast('lineInfRed', 'lineInfBlue');
  assert.ok(musket.some(x => x.includes('bayonet charge')),
    `musket charge toast missing bayonet: ${JSON.stringify(musket)}`);
  for (const key of ['falxman', 'longbowman']) {
    const toasts = await chargeToast(key, 'lineInfBlue');
    const charge = toasts.filter(x => /charge( in the (flank|rear))? into/.test(x));
    assert.ok(charge.length > 0,
      `${key}: no charge toast (${JSON.stringify(toasts)})`);
    assert.ok(charge.every(x => !x.includes('bayonet')),
      `${key}: non-bayonet troops announced a bayonet charge: ` +
      JSON.stringify(charge));
  }
});
