// BOE-060/#72 in-game: a real flank charge through startChargeLab must
// disorder and badly shake a half-strength line regiment at normal sizes
// without instantly routing it (softer flank rule, Ian tests-approved)
// (36 heavy cav vs 32 lineInfBlue, general folded in as morale 88).
// Removing the noteChargeDisorder call or the morale disorder term
// fails this - the pure-function suite alone did not (review, Dec 30).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';

let app;
before(async () => { app = await openApp(); });
after(async () => { await closeApp(app); });

test('real flank charge badly shakes half-strength line infantry (#72)', async () => {
  const out = await app.eval(async () => {
    await window.__game.startChargeLab({
      attacker: 'heavyCavRed', defender: 'lineInfBlue',
      attackerMen: 36, defenderMen: 32, defenderRanks: 3,
      defenderFormation: 'line', defenderMorale: 88,
      defenderFireAtWill: false, angle: 'flank', seed: 11 });
    let minMorale = 99, routedAt = null;
    for (let t = 0; t < 40; t++) {
      window.__game.simulate(1);
      const d = window.T.G.units[1];
      minMorale = Math.min(minMorale, d.morale);
      if (d.state === 'routing' && routedAt === null)
        routedAt = window.T.G.battleTime;
    }
    return { minMorale, routedAt };
  });
  assert.ok(out.minMorale < 35,
    `defender not badly shaken (min morale ${out.minMorale}) - disorder wiring missing?`);
  assert.ok(out.routedAt === null || out.routedAt > 25,
    `routed at ${out.routedAt}s - fresh regiment should not break at once under #72`);
});
