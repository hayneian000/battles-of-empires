// The running game makes its sounds: a real battle in headless Chrome, at
// the 48 kHz most devices use (an echo baked at 44.1 kHz was refused there
// and silenced the whole sound test page, Dec 31 2026).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';

const at48k = () => { const Real = window.AudioContext;
  window.AudioContext = class extends Real { constructor(o) { super({ ...o, sampleRate: 48000 }); window.heard = this; } }; };
let app;
before(async () => { app = await openApp({ before: at48k }); });
after(closeApp);

/** Runs the real frame loop until the battle clock reaches `until`, noting each sound. */
const listen = until => app.eval(async t => {
  const { G } = window.T, a = G.audio, real = a.at.bind(a), log = [];
  a.at = (name, x, z, loud) => { log.push({ name, x, z, t: G.battleTime }); real(name, x, z, loud); };
  G.simming = false; G.lastT = 0; window.__game.setSpeed(3);
  while (G.battleTime < t && !G.winner) await new Promise(r => setTimeout(r, 30));
  G.simming = true; delete a.at; window.__game.setSpeed(1);
  return log;
}, until);

test('all the sounds are ready soon after the first click', async () => {
  await app.eval(() => window.T.G.audio.unlock());
  await app.waitFor(() => window.T.G.audio.ready >= 38);
  assert.equal(await app.eval(() => window.heard.sampleRate), 48000);
  assert.deepEqual(app.errors, []);
});

test('marching, volleys, cannon and bayonets are heard where they happen', async () => {
  await app.battle('custom', 'ai', 7);
  const early = await listen(20);
  assert.ok(early.some(s => s.name === 'step'), 'no marching feet');
  await app.eval(() => { const s = window.__game.simulateSampled(400, 1, { stopOnEngaged: true, quiet: true }); return s.length; });
  await app.eval(() => { const u = window.T.G.units.find(u => u.engaged); window.__game.setCamera(u.x, u.z, 90); });
  const now = await app.eval(() => window.T.G.battleTime), late = await listen(now + 25);
  for (const name of ['volley', 'melee']) assert.ok(late.some(s => s.name === name), `no ${name} in ${[...new Set(late.map(s => s.name))]}`);
  const far = await app.eval(log => log.filter(s => s.name === 'melee')
    .filter(s => !window.T.G.units.some(u => Math.hypot(u.x - s.x, u.z - s.z) < 60)).length, late);
  assert.equal(far, 0, 'a fight is heard where nobody is');
  assert.deepEqual(app.errors, []);
});

test('a muted, paused or fast-forwarded battle makes no new sound', async () => {
  await app.battle('custom', 'ai', 7);
  const count = setup => app.eval(async s => {
    const { G } = window.T, a = G.audio; let n = 0; a.at = () => { n++; };
    if (s === 'paused') { G.simming = false; G.paused = true; await new Promise(r => setTimeout(r, 400)); G.paused = false; G.simming = true; }
    else window.__game.simulateSampled(60, 10, { quiet: true });
    delete a.at; return n;
  }, setup);
  assert.equal(await count('paused'), 0);
  assert.equal(await count('fast-forwarded'), 0);
  const made = await app.eval(() => { const { G } = window.T, a = G.audio, was = a.voices; a.setMuted(true); a.at('cannon', G.cam.x, G.cam.z); const n = a.voices - was; a.setMuted(false); return n; });
  assert.equal(made, 0, 'muted');
});

test('the battle comes out the same whether it is heard or not', async () => {
  await app.battle('custom', 'ai', 11);
  await listen(40);
  const heard = await app.eval(() => window.__game.stateHash());
  await app.battle('custom', 'ai', 11);
  const silent = await app.eval(t => { while (window.T.G.battleTime < t - 1e-6) window.__game.simulateSampled(.05, 1, { quiet: true }); return window.__game.stateHash(); }, heard.battleTime);
  assert.deepEqual(silent, heard);
});
