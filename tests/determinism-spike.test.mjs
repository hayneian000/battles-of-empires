// Determinism spike (?spike=1, src/spike.ts): two fresh pages running
// the same fixed seed + scripted orders must produce identical
// checkpoint hashes, and battle time must be exactly ticks/20 - any
// extra tick means the live rAF loop advanced the sim alongside the
// spike (startBattle resets G.simming, so runSpike must re-set it),
// which makes same-browser runs disagree and the cross-device
// comparison meaningless. Short run (1000 of 12000 ticks) so CI
// covers it; scripts/qa-determinism-spike.mjs is the full-length
// builder-machine version. Different viewports per run, matching the
// review reproduction (900x700 vs 390x800).
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';

after(closeApp);

const MAX_TICKS = 1000;

async function runOnce(width, height) {
  const app = await openApp({ width, height });
  try {
    return await app.eval(async maxTicks => {
      const r = await window.__spike.run(null, maxTicks);
      return { ...r, battleTime: window.T.G.battleTime };
    }, MAX_TICKS);
  } finally {
    await app.close();
  }
}

test('two fresh spike runs match and no outside tick leaks in', async () => {
  const a = await runOnce(900, 700);
  const b = await runOnce(390, 800);
  for (const [label, r] of [['900x700', a], ['390x800', b]]) {
    assert.equal(r.ticks, MAX_TICKS, `${label}: ran ${r.ticks} ticks`);
    assert.ok(Math.abs(r.battleTime - r.ticks / 20) < 1e-6,
      `${label}: battleTime ${r.battleTime} != ticks/20 ${r.ticks / 20} `
      + '- the live loop added clock-paced ticks during the spike');
    assert.equal(r.checkpoints.length, MAX_TICKS / 100, label);
  }
  assert.equal(a.fineFinal, b.fineFinal,
    `fine hashes differ: ${a.fineFinal} vs ${b.fineFinal}`);
  assert.equal(a.coarseFinal, b.coarseFinal,
    `coarse hashes differ: ${a.coarseFinal} vs ${b.coarseFinal}`);
  assert.deepEqual(a.checkpoints, b.checkpoints);
  console.log(`[spike] ${MAX_TICKS} ticks x2 fresh pages identical: `
    + `fine=${a.fineFinal} coarse=${a.coarseFinal} men=${a.men}`);
});
