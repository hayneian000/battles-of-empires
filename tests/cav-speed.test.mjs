// Lane N cav-speed (Ian Dec 24 2026: cavalry far too slow). Arena
// timing on flat ground via the movement harness mirror (constants
// parsed from movement.ts), plus pure gait/impact checks. Numbers
// pinned here are the lane report: canter = def.speed, gallop =
// def.speed x2.12, impact speed compressed back to the old scale.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as H from './move-anim-harness.mjs';
import { chargeGait, chargeTurnCap, chargeImpact, chargeImpactSpeed }
  from '../src/ballistics.ts';

const DT = 1 / 30;
// Gallop/canter/run 200 m due north from a dressed start; report the
// time to cover 180 m (before arrival braking), peak speedNow,
// fatigue spent, and mean man-to-slot lag at the end (formation
// string-out check: slot chase must outrun the centre).
function arenaRun(defKey, { run = true, formation } = {}) {
  const u = H.makeUnit(defKey, { x: 0, z: 100, facing: 0, formation });
  let t = 0, peak = 0, t180 = null;
  while (t < 120) {
    H.stepUnit(u, DT, { tx: 0, tz: -100, wantRun: run });
    t += DT;
    peak = Math.max(peak, u.speedNow);
    if (t180 === null && 100 - u.z >= 180) t180 = t;
    if (u.z <= -98) break;
  }
  const lag = u.men.filter(m => m.alive)
    .reduce((s, m) => s + Math.hypot(m.x - (u.x + m.slotX), m.z - (u.z + m.slotZ)), 0)
    / u.men.filter(m => m.alive).length;
  return { t180, peak, fatigue: u.fatigue, lag, z: u.z };
}

test('gallop speeds: heavy ~10.4, hussar ~12.1, ratio vs foot run >3x', () => {
  const heavy = arenaRun('heavyCavRed');       // def.speed 5.0
  const hussar = arenaRun('hussarRed');        // def.speed 5.7
  const knight = arenaRun('knight');           // def.speed 4.9
  const foot = arenaRun('hungarianInf');       // spear foot, run x1.95
  console.log(`[cav-speed] heavy peak=${heavy.peak.toFixed(2)} t180=${heavy.t180.toFixed(1)}s fatigue=${heavy.fatigue.toFixed(0)} lag=${heavy.lag.toFixed(2)}m`);
  console.log(`[cav-speed] hussar peak=${hussar.peak.toFixed(2)} t180=${hussar.t180.toFixed(1)}s knight peak=${knight.peak.toFixed(2)} t180=${knight.t180.toFixed(1)}s foot peak=${foot.peak.toFixed(2)} t180=${foot.t180.toFixed(1)}s`);
  assert.ok(heavy.peak > 10.2 && heavy.peak < 10.8, `heavy gallop ${heavy.peak}`);
  assert.ok(hussar.peak > 11.8 && hussar.peak < 12.4, `hussar gallop ${hussar.peak}`);
  assert.ok(knight.peak > 10.0 && knight.peak < 10.6, `knight gallop ${knight.peak}`);
  assert.ok(heavy.peak / foot.peak > 3.1, `cav/foot run ratio ${heavy.peak / foot.peak}`);
  // 180 m of approach: old heavy gallop (8.1) took ~22.5 s; now <18 s.
  assert.ok(heavy.t180 < 18, `heavy 180m ${heavy.t180}s`);
  assert.ok(hussar.t180 < 15.5, `hussar 180m ${hussar.t180}s`);
  // Formation does not string out behind the faster centre.
  assert.ok(heavy.lag < 2.5, `heavy slot lag ${heavy.lag}m`);
  assert.ok(hussar.lag < 2.5, `hussar slot lag ${hussar.lag}m`);
});

test('canter (run off) is def.speed; column gallop capped at 12.6', () => {
  const canter = arenaRun('heavyCavRed', { run: false });
  assert.ok(canter.peak > 4.8 && canter.peak < 5.2, `canter ${canter.peak}`);
  const col = arenaRun('hussarRed', { formation: 'column' });
  console.log(`[cav-speed] canter peak=${canter.peak.toFixed(2)} hussar column peak=${col.peak.toFixed(2)}`);
  assert.ok(col.peak <= 12.65, `column cap ${col.peak}`);
});

test('fatigue prices the gallop: ~25 pts per 200 m, canter cheaper per m', () => {
  const gallop = arenaRun('heavyCavRed');
  assert.ok(gallop.fatigue > 20 && gallop.fatigue < 34,
    `gallop fatigue ${gallop.fatigue} (same cost/metre as old 1.05/s at 8.1)`);
  const canter = arenaRun('heavyCavRed', { run: false });
  assert.ok(canter.fatigue < gallop.fatigue * 0.75,
    `canter fatigue ${canter.fatigue} vs gallop ${gallop.fatigue}`);
});

test('every mounted def gallops 9.5..12.6; no foot def outruns cavalry canter', () => {
  const mounted = Object.values(H.DEFS).filter(d => d.mounted);
  const foot = Object.values(H.DEFS).filter(d => !d.mounted && !d.artillery);
  assert.ok(mounted.length >= 20, `mounted defs ${mounted.length}`);
  for (const d of mounted) {
    const g = Math.min(12.6, d.speed * H.STEER.runMounted);
    assert.ok(g >= 9.5 && g <= 12.6, `${d.name} gallop ${g}`);
  }
  const slowestCanter = Math.min(...mounted.map(d => d.speed));
  const fastestFootRun = Math.max(...foot.map(d => d.speed * H.STEER.runFoot));
  assert.ok(slowestCanter > fastestFootRun,
    `slowest canter ${slowestCanter} vs fastest foot run ${fastestFootRun}`);
});

test('charge impact preserved: compressed gallop = old impact speed per type', () => {
  for (const key of ['knight', 'heavyCavRed', 'hussarRed']) {
    const d = H.DEFS[key];
    const oldSpeed = d.speed * 1.62;                    // pre-lane gallop
    const newImpact = chargeImpactSpeed(d.speed * 2.12);
    assert.ok(Math.abs(newImpact - oldSpeed) / oldSpeed < 0.03,
      `${key} impact speed ${newImpact.toFixed(2)} vs old ${oldSpeed.toFixed(2)}`);
    const opts = { cavMen: 36, defenderMen: 120, square: false, flank: false,
      volleyAtPointBlank: false, defenderQuality: 0.9, defenderRanks: 3, burstFactor: 1 };
    const before = chargeImpact({ ...opts, speed: oldSpeed });
    const after = chargeImpact({ ...opts, speed: newImpact });
    assert.ok(Math.abs(after.casualties - before.casualties) / before.casualties < 0.04,
      `${key} impact casualties ${after.casualties} vs ${before.casualties}`);
    assert.ok(Math.abs(after.moraleShock - before.moraleShock) < 1.5,
      `${key} shock ${after.moraleShock} vs ${before.moraleShock}`);
  }
  // Canter charge is deliberately weaker than gallop charge.
  assert.ok(chargeImpactSpeed(5.0) < chargeImpactSpeed(5.0 * 1.62) - 0.5);
});

test('gaits and turn radius at the new speeds', () => {
  assert.equal(chargeGait(1.5, 80, false), 'walk');
  assert.equal(chargeGait(3.0, 80, false), 'trot');
  assert.equal(chargeGait(5.0, 80, false), 'canter');   // def.speed approach
  assert.equal(chargeGait(10.6, 80, false), 'gallop');
  assert.equal(chargeGait(10.6, 30, false), 'charge');
  assert.equal(chargeGait(2, 10, true), 'charge');      // 15 m lock
  const radius = 10.6 / chargeTurnCap(10.6, true);
  assert.ok(radius > 20 && radius < 30, `gallop turn radius ${radius}m (old ~24)`);
  assert.ok(chargeTurnCap(10.6, true) < chargeTurnCap(3, true) / 2);
});

test('artillery exposure: faster approach, still a real canister window', () => {
  const heavy = arenaRun('heavyCavRed');
  // cannon1700: canisterRange 110, reload 38 s. Time inside canister
  // range at gallop ~10.4 s (old ~13.6 s): guns get their canister
  // shot, cavalry does not teleport through it.
  const canisterSecs = 110 / heavy.peak;
  console.log(`[cav-speed] canister window ${canisterSecs.toFixed(1)}s (old ${(110 / 8.1).toFixed(1)}s), 180m approach ${heavy.t180.toFixed(1)}s vs cannon reload 38s`);
  assert.ok(canisterSecs > 9 && canisterSecs < 12, `canister window ${canisterSecs}s`);
  assert.ok(heavy.t180 < 19, 'approach inside half a cannon reload cycle');
});
