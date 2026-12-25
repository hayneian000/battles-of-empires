// Movement/separation perf bench (perf lane): fixed-seed AI-vs-AI
// Grunwald at menScale 1 (~1481 men) and 2 (~2966 men), simulated in
// 10 sim-second chunks so the heavy-contact step cost is visible per
// chunk, not averaged away over the approach march. Reports ms per
// stepSim(1/20) (the simulate() fixed step), per-system perf-mark
// deltas, and the exact stateHash() golden at each chunk boundary -
// a determinism-preserving change must reproduce every hash.
//
// Headless Chromium via ~/workspace/browser-fix (same harness as
// bench-engine.mjs). CAVEAT: this VM is a shared-CPU sandbox, not a
// mid laptop; absolute ms/step here is an upper bound / relative
// before-after measure, not a device claim. The budget it is checked
// against (<10ms/step at ~3000 men) is for a mid laptop.
//
// Usage:
//   npm run build
//   node scripts/bench-movement.mjs [--seconds 180] [--seed 424242]
//        [--scales 1,2] [--battle grunwald] [--json out.json]
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http'; import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = args.indexOf('--' + name);
  return i >= 0 ? args[i + 1] : dflt;
};
const SECONDS = Number(opt('seconds', '180'));
const SEED = Number(opt('seed', '424242'));
const SCALES = opt('scales', '1,2').split(',').map(Number);
const BATTLE = opt('battle', 'grunwald');
const JSON_OUT = opt('json', '');
const DIST = path.resolve(ROOT, opt('dist', 'dist'));
const PORT = 4201;

const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'); let rel = u.pathname;
  if (rel.endsWith('/')) rel += 'index.html';
  const f = path.join(DIST, rel);
  if (existsSync(f) && statSync(f).isFile()) {
    res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' });
    res.end(readFileSync(f));
  } else { res.writeHead(404); res.end('nf'); }
});
await new Promise(r => server.listen(PORT, '127.0.0.1', r));
const fwd = spawn('node', ['forwarder.mjs'], { cwd: '/home/hatch/workspace/browser-fix', stdio: 'ignore' });
await new Promise(r => setTimeout(r, 700));
const policy = '/home/hatch/workspace/browser-fix/policy.txt';
const sha = createHash('sha256').update(readFileSync(policy)).digest('hex');
const browser = await chromium.launch({
  executablePath: '/opt/meta-chromium/chrome',
  timeout: 900000, // VM contention: default 180s launch timeout fires
  args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--ignore-certificate-errors',
    '--proxy-server=http://127.0.0.1:18080', `--hatch-webgl-allowed-domains-file=${policy}`,
    `--hatch-webgl-allowed-domains-sha256=${sha}`,
    '--enable-precise-memory-info', '--js-flags=--expose-gc'],
});
const page = await browser.newPage({ viewport: { width: 380, height: 260 } });
// Stub rAF: the menu/battle render loop (SwiftShader) otherwise burns
// the CPU this bench is trying to measure and starves evaluate under
// VM contention. The sim is driven directly via simulateSampled;
// startBattle resets battleTime, and loop sim steps were already
// gated by setSimming/setPaused, so state hashes are unaffected.
await page.addInitScript(() => { window.requestAnimationFrame = () => 0; });
page.on('pageerror', e => console.log('PAGEERR', e.message));
page.on('console', m => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 200)); });
await page.route('**/*', async route => {
  const u = new URL(route.request().url());
  if (u.hostname === 'example.com') {
    const body = await new Promise((resolve, reject) => {
      http.get({ host: '127.0.0.1', port: PORT, path: u.pathname + u.search, headers: route.request().headers() },
        r => { const c = []; r.on('data', d => c.push(d)); r.on('end', () => resolve({
          status: r.statusCode, headers: { 'content-type': r.headers['content-type'] }, body: Buffer.concat(c) })); })
        .on('error', reject);
    });
    await route.fulfill(body);
  } else await route.continue().catch(() => {});
});
await page.goto('https://example.com/?quality=low', { waitUntil: 'commit', timeout: 300000 });
await page.waitForFunction(() => !!window.__game, null, { timeout: 900000, polling: 1000 });
console.log('page ready');

const results = [];
for (const scale of SCALES) {
  console.log(`[${new Date().toISOString()}] starting ${BATTLE} scale=${scale}`);
  const head = await page.evaluate(async ({ battle, seed, scale }) => {
    const g = window.__game;
    g.setMenScale(scale);
    await g.startObserver(battle, seed);
    g.setPaused(true); g.setSimming(true);
    return { hash: g.stateHash(), perf: g.perf() };
  }, { battle: BATTLE, seed: SEED, scale });
  console.log(`  t=0 men=${head.hash.men} hash=${head.hash.hash}`);
  const chunks = [];
  let perf0 = head.perf;
  const t0 = Date.now();
  for (let done = 0; done < SECONDS; done += 10) {
    const c = await page.evaluate(() => {
      const g = window.__game;
      const ct0 = performance.now();
      const samples = g.simulateSampled(10, 10, { quiet: true });
      const wallMs = performance.now() - ct0;
      const st = samples[samples.length - 1];
      const hash = g.stateHash();
      return {
        wallMs, perf: g.perf(), hash: hash.hash,
        toSec: Math.round(hash.battleTime), men: hash.men, alive: hash.alive,
        casualties: st.casualties, winner: st.winner,
        engagedUnits: st.units.filter(u => u.engaged).length,
        routingUnits: st.routing,
      };
    });
    const perf = {};
    for (const k of Object.keys(c.perf))
      perf[k] = Math.round(((c.perf[k] || 0) - (perf0[k] || 0)) * 10) / 10;
    perf0 = c.perf;
    const chunk = {
      toSec: c.toSec, wallMs: Math.round(c.wallMs),
      msPerStep: Math.round(c.wallMs / 200 * 100) / 100,
      perf, hash: c.hash, men: c.men, alive: c.alive,
      casualties: c.casualties, winner: c.winner,
      engagedUnits: c.engagedUnits, routingUnits: c.routingUnits,
    };
    chunks.push(chunk);
    console.log(`  to ${String(chunk.toSec).padStart(3)}s ${String(chunk.msPerStep).padStart(7)} ms/step ` +
      `alive=${chunk.alive} cas=${chunk.casualties} eng=${chunk.engagedUnits} rout=${chunk.routingUnits} ` +
      `hash=${chunk.hash} perf=${JSON.stringify(chunk.perf)}`);
    if (chunk.winner) break;
  }
  const totalMs = Date.now() - t0;
  const last = chunks[chunks.length - 1];
  const contact = chunks.filter(c => c.engagedUnits > 0).map(c => c.msPerStep).sort((a, b) => a - b);
  const r = {
    battle: BATTLE, seed: SEED, scale, men: last.men, simSeconds: last.toSec,
    totalMs, msPerStepAvg: Math.round(totalMs / (last.toSec * 20) * 100) / 100,
    contactMsPerStep: contact.length ? {
      median: contact[Math.floor(contact.length / 2)],
      worst: contact[contact.length - 1], chunks: contact.length,
    } : null,
    finalHash: last.hash, casualties: last.casualties, winner: last.winner,
    chunks,
  };
  results.push(r);
  console.log(`${r.battle} scale=${r.scale} men=${r.men} seed=${r.seed} sim=${r.simSeconds}s ` +
    `avg ${r.msPerStepAvg} ms/step contact=${JSON.stringify(r.contactMsPerStep)} ` +
    `cas=${r.casualties} winner=${r.winner} finalHash=${r.finalHash}`);
}
await browser.close(); fwd.kill(); server.close();
if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify({ battle: BATTLE, seed: SEED, seconds: SECONDS, results }, null, 1));
