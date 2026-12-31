// Cavalry speed (Ian Dec 24 2026: cavalry far too slow), measured in
// the real game (#43 step 6, piece 1). This file used to run the
// copied steering mirror in move-anim-harness.mjs; now each arena run
// is the charge lab in headless Chrome: one regiment dressed facing
// north at x=160, ordered 160 m north parallel to a silent defender
// 160 m away, sampled every 0.25 s of sim time. Canter = def.speed,
// gallop = def.speed x2.12, impact speed compressed to the old scale
// (pure ballistics checks below, imported directly).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';
import { UNITS } from '../src/data/units/index.ts';
import { chargeGait, chargeTurnCap, chargeImpact, chargeImpactSpeed }
  from '../src/ballistics.ts';

let app;
before(async () => { app = await openApp(); });
after(async () => { await closeApp(app); });

/** One arena run in the page; cached, several tests read one run. */
const runs = new Map();
function arenaRun(defKey, { run = true, formation } = {}) {
  const key = `${defKey}|${run}|${formation ?? ''}`;
  if (!runs.has(key)) runs.set(key, app.eval(async (o) => {
    await window.__game.startChargeLab({
      attacker: o.defKey, defender: 'lineInfBlue', distance: 160,
      angle: 'flank', order: false, seed: 11, defenderFireAtWill: false,
      ...(o.formation ? { attackerFormation: o.formation } : {}),
    });
    const u = window.T.G.units[0];
    // Dress facing north at (160, 0) so the run is straight: no turn
    // transient in the speed/fatigue numbers.
    u.x = 160; u.z = 0; u.facing = 0; u.run = o.run;
    for (const m of u.men) {
      const w = window.T.units.slotWorld(u, { x: m.slotX || 0, z: m.slotZ || 0 });
      m.x = w.x; m.z = w.z;
    }
    window.__game.chargeLabOrder('move', 160, -160);
    let peak = 0, t = 0, t100 = null;
    while (t < 120 && -u.z < 140) {
      window.__game.chargeLabStep(0.25);
      t += 0.25;
      peak = Math.max(peak, u.speedNow);
      if (t100 === null && -u.z >= 100) t100 = t;
    }
    const alive = u.men.filter(m => m.alive);
    const lag = alive.reduce((s, m) => {
      const w = window.T.units.slotWorld(u, { x: m.slotX || 0, z: m.slotZ || 0 });
      return s + Math.hypot(m.x - w.x, m.z - w.z);
    }, 0) / alive.length;
    return { peak, t100, fatigue: u.fatigue, lag, z: u.z, men: alive.length };
  }, { defKey, run, formation: formation ?? null }));
  return runs.get(key);
}

test('heavy cavalry gallops at about 10.4 m/s and covers 100 m in under 11.5 s', async () => {
  const heavy = await arenaRun('heavyCavRed'); // def.speed 5.0
  console.log(`[cav-speed] heavy peak=${heavy.peak.toFixed(2)} t100=${heavy.t100}s fatigue=${heavy.fatigue.toFixed(0)} lag=${heavy.lag.toFixed(2)}m`);
  assert.ok(heavy.peak > 10.2 && heavy.peak < 10.8,
    `expected heavy gallop 10.2..10.8, actual ${heavy.peak.toFixed(2)}`);
  assert.ok(heavy.t100 !== null && heavy.t100 < 11.5,
    `expected 100 m in <11.5 s (old gallop ~12.3 s), actual ${heavy.t100}s`);
  assert.ok(heavy.lag < 2.5,
    `expected formation not strung out (lag <2.5 m), actual ${heavy.lag.toFixed(2)} m`);
});

test('hussars gallop at about 12.1 m/s, knights at about 10.4 m/s', async () => {
  const hussar = await arenaRun('hussarRed'); // def.speed 5.7
  const knight = await arenaRun('knight');    // def.speed 4.9
  console.log(`[cav-speed] hussar peak=${hussar.peak.toFixed(2)} t100=${hussar.t100}s knight peak=${knight.peak.toFixed(2)} t100=${knight.t100}s`);
  assert.ok(hussar.peak > 11.8 && hussar.peak < 12.4,
    `expected hussar gallop 11.8..12.4, actual ${hussar.peak.toFixed(2)}`);
  assert.ok(knight.peak > 10.0 && knight.peak < 10.6,
    `expected knight gallop 10.0..10.6, actual ${knight.peak.toFixed(2)}`);
  assert.ok(hussar.t100 !== null && hussar.t100 < 10,
    `expected hussar 100 m in <10 s, actual ${hussar.t100}s`);
  assert.ok(hussar.lag < 2.5,
    `expected hussar formation not strung out (lag <2.5 m), actual ${hussar.lag.toFixed(2)} m`);
});

test('a gallop is more than three times a foot run', async () => {
  const heavy = await arenaRun('heavyCavRed');
  const foot = await arenaRun('hungarianInf'); // spear foot, run x1.95
  console.log(`[cav-speed] foot peak=${foot.peak.toFixed(2)} ratio=${(heavy.peak / foot.peak).toFixed(2)}`);
  assert.ok(heavy.peak / foot.peak > 3.1,
    `expected cav/foot run ratio >3.1, actual ${(heavy.peak / foot.peak).toFixed(2)}`);
});

test('canter with run off is def.speed, and column gallop stays under the 12.6 cap', async () => {
  const canter = await arenaRun('heavyCavRed', { run: false });
  const col = await arenaRun('hussarRed', { formation: 'column' });
  console.log(`[cav-speed] canter peak=${canter.peak.toFixed(2)} hussar column peak=${col.peak.toFixed(2)}`);
  assert.ok(canter.peak > 4.8 && canter.peak < 5.2,
    `expected canter 4.8..5.2 (= def.speed 5.0), actual ${canter.peak.toFixed(2)}`);
  assert.ok(col.peak <= 12.65,
    `expected column gallop capped at 12.6, actual ${col.peak.toFixed(2)}`);
});

test('fatigue prices the gallop, and canter is cheaper per metre', async () => {
  const gallop = await arenaRun('heavyCavRed');
  const canter = await arenaRun('heavyCavRed', { run: false });
  console.log(`[cav-speed] fatigue over 140 m gallop=${gallop.fatigue.toFixed(0)} canter=${canter.fatigue.toFixed(0)}`);
  assert.ok(gallop.fatigue > 16 && gallop.fatigue < 30,
    `expected gallop fatigue 16..30 over 140 m, actual ${gallop.fatigue.toFixed(1)}`);
  assert.ok(canter.fatigue < gallop.fatigue * 0.75,
    `expected canter fatigue <75% of gallop, actual ${canter.fatigue.toFixed(1)} vs ${gallop.fatigue.toFixed(1)}`);
});

test('the slowest mounted regiment still gallops over 9.5 m/s and the fastest stays under 12.6', async () => {
  // Extremes measured in the real game; every other mounted def sits
  // between them in def.speed (data check), and gallop rises with it.
  const mounted = Object.entries(UNITS).filter(([, d]) => d.mounted);
  assert.ok(mounted.length >= 20, `expected >=20 mounted defs, actual ${mounted.length}`);
  const bySpeed = [...mounted].sort((a, b) => a[1].speed - b[1].speed);
  const [slowKey, slowDef] = bySpeed[0];
  const [fastKey, fastDef] = bySpeed.at(-1);
  const slow = await arenaRun(slowKey);
  const fast = await arenaRun(fastKey);
  console.log(`[cav-speed] slowest ${slowKey} def.speed=${slowDef.speed} peak=${slow.peak.toFixed(2)}; fastest ${fastKey} def.speed=${fastDef.speed} peak=${fast.peak.toFixed(2)}`);
  assert.ok(slow.peak >= 9.5,
    `expected slowest gallop >=9.5, actual ${slowKey} ${slow.peak.toFixed(2)}`);
  assert.ok(fast.peak <= 12.6,
    `expected fastest gallop <=12.6, actual ${fastKey} ${fast.peak.toFixed(2)}`);
});

test('no foot regiment outruns the slowest cavalry canter', async () => {
  const mounted = Object.values(UNITS).filter(d => d.mounted);
  const foot = Object.entries(UNITS).filter(([, d]) => !d.mounted && !d.artillery);
  const slowestCanter = Math.min(...mounted.map(d => d.speed)); // canter = def.speed, measured above
  const [fastFootKey, fastFootDef] = [...foot].sort((a, b) => b[1].speed - a[1].speed)[0];
  const fastFoot = await arenaRun(fastFootKey);
  console.log(`[cav-speed] slowest canter=${slowestCanter} fastest foot ${fastFootKey} def.speed=${fastFootDef.speed} run peak=${fastFoot.peak.toFixed(2)}`);
  assert.ok(slowestCanter > fastFoot.peak,
    `expected slowest canter ${slowestCanter} > fastest foot run, actual foot peak ${fastFoot.peak.toFixed(2)}`);
});

test('charge impact is preserved: compressed gallop equals the old impact speed', () => {
  for (const key of ['knight', 'heavyCavRed', 'hussarRed']) {
    const d = UNITS[key];
    const oldSpeed = d.speed * 1.62;                    // pre-lane gallop
    const newImpact = chargeImpactSpeed(d.speed * 2.12);
    assert.ok(Math.abs(newImpact - oldSpeed) / oldSpeed < 0.03,
      `expected ${key} impact speed within 3% of old ${oldSpeed.toFixed(2)}, actual ${newImpact.toFixed(2)}`);
    const opts = { cavMen: 36, defenderMen: 120, square: false, flank: false,
      volleyAtPointBlank: false, defenderQuality: 0.9, defenderRanks: 3, burstFactor: 1 };
    const before = chargeImpact({ ...opts, speed: oldSpeed });
    const after = chargeImpact({ ...opts, speed: newImpact });
    assert.ok(Math.abs(after.casualties - before.casualties) / before.casualties < 0.04,
      `expected ${key} impact casualties within 4% of ${before.casualties}, actual ${after.casualties}`);
    assert.ok(Math.abs(after.moraleShock - before.moraleShock) < 1.5,
      `expected ${key} shock within 1.5 of ${before.moraleShock}, actual ${after.moraleShock}`);
  }
  // Canter charge is deliberately weaker than gallop charge.
  assert.ok(chargeImpactSpeed(5.0) < chargeImpactSpeed(5.0 * 1.62) - 0.5,
    'expected canter impact well under gallop impact');
});

test('gaits and turn radius at the gallop speeds', () => {
  assert.equal(chargeGait(1.5, 80, false), 'walk');
  assert.equal(chargeGait(3.0, 80, false), 'trot');
  assert.equal(chargeGait(5.0, 80, false), 'canter');   // def.speed approach
  assert.equal(chargeGait(10.6, 80, false), 'gallop');
  assert.equal(chargeGait(10.6, 30, false), 'charge');
  assert.equal(chargeGait(2, 10, true), 'charge');      // 15 m lock
  const radius = 10.6 / chargeTurnCap(10.6, true);
  assert.ok(radius > 20 && radius < 30,
    `expected gallop turn radius 20..30 m, actual ${radius.toFixed(1)} m`);
  assert.ok(chargeTurnCap(10.6, true) < chargeTurnCap(3, true) / 2,
    'expected gallop turn cap under half the trot turn cap');
});

test('guns keep a real canister window against the faster approach', async () => {
  const heavy = await arenaRun('heavyCavRed');
  // cannon1700: canisterRange 110, reload 38 s. Time inside canister
  // range at gallop: guns get their canister shot, cavalry does not
  // teleport through it.
  const canisterSecs = 110 / heavy.peak;
  console.log(`[cav-speed] canister window ${canisterSecs.toFixed(1)}s (old ${(110 / 8.1).toFixed(1)}s), 100 m approach ${heavy.t100}s vs cannon reload 38s`);
  assert.ok(canisterSecs > 9 && canisterSecs < 12,
    `expected canister window 9..12 s, actual ${canisterSecs.toFixed(1)} s`);
  assert.ok(heavy.t100 !== null && heavy.t100 < 12,
    `expected 100 m approach inside a third of a cannon reload, actual ${heavy.t100}s`);
});
