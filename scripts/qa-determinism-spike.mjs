#!/usr/bin/env node
// Determinism spike QA: run ?spike=1 twice in fresh headless-Chrome
// pages and require identical fine/coarse checkpoint hashes. This is
// the same-engine half of the lockstep feasibility test; the
// cross-engine half is opening the same build with ?spike=1 on a
// second device/browser (e.g. iPhone Safari) and comparing the
// printed fine/coarse finals. See src/spike.ts.
// Run: npm run build && node scripts/qa-determinism-spike.mjs
// Harness: same headless-Chrome setup as scripts/qa-observer.mjs.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const PORT = Number(process.env.QA_PORT || 4219);
if (!existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/index.html missing - run `npm run build` first'); process.exit(2);
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  let rel = decodeURIComponent(u.pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const f = path.join(DIST, rel);
  if (f.startsWith(DIST) && existsSync(f) && statSync(f).isFile()) {
    res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' });
    res.end(readFileSync(f));
  } else { res.writeHead(404); res.end('nf'); }
});
await new Promise(r => server.listen(PORT, '127.0.0.1', r));
const fwd = spawn('node', ['forwarder.mjs'], { cwd: '/home/hatch/workspace/browser-fix', stdio: 'ignore' });
await sleep(700);
const policy = '/home/hatch/workspace/browser-fix/policy.txt';
const sha = createHash('sha256').update(readFileSync(policy)).digest('hex');
const browser = await chromium.launch({
  executablePath: '/opt/meta-chromium/chrome',
  args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--ignore-certificate-errors',
    '--proxy-server=http://127.0.0.1:18080',
    `--hatch-webgl-allowed-domains-file=${policy}`,
    `--hatch-webgl-allowed-domains-sha256=${sha}`],
});

async function runOnce(label) {
  const ctx = await browser.newContext({ viewport: { width: 900, height: 700 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(600000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.hostname === 'example.com') {
      try {
        const body = await new Promise((resolve, reject) => {
          http.get({ host: '127.0.0.1', port: PORT, path: u.pathname + u.search,
            headers: route.request().headers() }, r => {
            const c = [];
            r.on('data', d => c.push(d));
            r.on('end', () => resolve({ status: r.statusCode,
              headers: { 'content-type': r.headers['content-type'] }, body: Buffer.concat(c) }));
          }).on('error', reject);
        });
        await route.fulfill(body);
      } catch { await route.abort().catch(() => {}); }
    } else await route.continue().catch(() => {});
  });
  await page.goto('https://example.com/?spike=1', { waitUntil: 'commit', timeout: 120000 });
  // ?spike=1 auto-runs; poll the status line so a slow/contended VM
  // shows tick progress instead of a silent timeout.
  const deadline = Date.now() + 1500000;
  for (;;) {
    const st = await page.evaluate(() => ({
      done: !!window.__spikeResult,
      status: document.getElementById('spike-status')?.textContent || '(no status yet)',
    })).catch(e => ({ done: false, status: `(evaluate failed: ${e.message.split('\n')[0]})` }));
    console.log(`${label}: ${st.status}`);
    if (st.status.startsWith('FAILED')) throw new Error(`${label}: ${st.status}`);
    if (st.done) break;
    if (Date.now() > deadline) throw new Error(`${label}: spike did not finish in 25 min`);
    await sleep(20000);
  }
  const r = await page.evaluate(() => window.__spikeResult);
  console.log(`${label}: ticks=${r.ticks} battleSeconds=${r.battleSeconds} `
    + `winner=${r.winner} men=${r.men} wall=${r.wallSeconds}s `
    + `msPerTick=${r.msPerTick} fine=${r.fineFinal} coarse=${r.coarseFinal}`
    + (errors.length ? ` pageerrors=${errors.join('; ')}` : ''));
  await ctx.close();
  return r;
}

const runs = Number(process.env.SPIKE_RUNS || 2);
const a = await runOnce('run1');
const b = runs > 1 ? await runOnce('run2') : a;
let ok = a.fineFinal === b.fineFinal && a.coarseFinal === b.coarseFinal
  && a.ticks === b.ticks && a.checkpoints.length === b.checkpoints.length
  && a.battleSeconds === a.ticks / 20 && b.battleSeconds === b.ticks / 20;
if (ok) {
  for (let i = 0; i < a.checkpoints.length; i++) {
    if (a.checkpoints[i].fine !== b.checkpoints[i].fine
        || a.checkpoints[i].coarse !== b.checkpoints[i].coarse) { ok = false; break; }
  }
}
console.log(ok
  ? `[PASS] same-engine determinism: ${a.checkpoints.length} checkpoints identical, fine=${a.fineFinal} coarse=${a.coarseFinal}`
  : '[FAIL] checkpoint hashes differ between two fresh runs');
await browser.close();
fwd.kill();
server.close();
process.exit(ok ? 0 : 1);
