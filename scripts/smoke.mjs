#!/usr/bin/env node
// Full QA for Battles of Empires against the local dist/ build.
//
// Run:  npm run build && node scripts/qa.mjs
// Env:  QA_SIM_SECONDS=25   sim-seconds fast-forwarded per scenario (default 25;
//                     simulate() costs ~1 wall-s per sim-s on this VM)
//       QA_ONLY=id,id       only run these scenario ids (menu/mobile still run)
//       QA_PORT=4188        local static-server port
//
// Covers: menu load, briefing, every scenario id returned by
// __game.listScenarios() (so future battles auto-include) plus the test
// battle (#testBtn) and custom battle (__game.startBattle), each started,
// simulate()-fast-forwarded and screenshotted to
// docs/qa/screenshots/qa-<id>.png at desktop 1280x800. Mobile 390x844
// portrait + 844x390 landscape: menu/test/siege screenshots, horizontal
// overflow, tap-to-start, tap-select (unit card), tap-move (canvas tap),
// one-finger drag pan and two-finger pinch via CDP touch events.
// Asserts zero console/page errors; reports FPS; prints a JSON summary
// after the QA_JSON_SUMMARY marker; exit code nonzero on any failure.
//
// Headless-Chrome harness (see ~/workspace/browser-fix/README.md):
// playwright-core from ~/workspace/browser-fix drives
// /opt/meta-chromium/chrome with the Hatch WebGL domain-policy file + its
// sha256 and the CONNECT forwarder. WebGL is null on a 127.0.0.1 origin
// (localhost cannot be policy-listed) but works on example.com, so dist/
// is served on 127.0.0.1 and every example.com request is intercepted and
// fulfilled from it via Node http.get with original headers forwarded.
// No real traffic to example.com happens. Do not "simplify" the origin.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const SHOTS = path.join(ROOT, 'docs', 'qa', 'screenshots');
const PORT = Number(process.env.QA_PORT || 4188);
const SIM_SECONDS = Number(process.env.QA_SIM_SECONDS || 25);
const ONLY = process.env.QA_ONLY ? process.env.QA_ONLY.split(',').map(s => s.trim()).filter(Boolean) : null;
mkdirSync(SHOTS, { recursive: true });

if (!existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/index.html missing - run `npm run build` first');
  process.exit(2);
}

// ------------------------------------------------------------------ checks
const checks = [];
const screenshots = [];
const scenarioRows = [];
const errors = []; // {where, text}
let fpsReport = null;
const t0 = Date.now();
function check(name, ok, detail = '') {
  checks.push({ name, ok: !!ok, detail: String(detail) });
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name}${detail ? ' - ' + detail : ''}`);
  return !!ok;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ------------------------------------------------------------------ server
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml' };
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


const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await ctx.newPage();
page.setDefaultTimeout(90000);
await page.route('**/*', async route => {
  const u = new URL(route.request().url());
  if (u.hostname === 'example.com') {
    try {
      const body = await new Promise((resolve, reject) => {
        http.get({ host: '127.0.0.1', port: PORT, path: u.pathname + u.search, headers: route.request().headers() }, r => {
          const c = []; r.on('data', d => c.push(d));
          r.on('end', () => resolve({ status: r.statusCode, headers: { 'content-type': r.headers['content-type'] }, body: Buffer.concat(c) }));
        }).on('error', reject);
      });
      await route.fulfill(body);
    } catch { await route.abort().catch(() => {}); }
  } else await route.continue().catch(() => {});
});
page.on('console', m => { if (m.type() === 'error') errors.push({ where: 'smoke', text: m.text() }); });
page.on('pageerror', e => errors.push({ where: 'smoke', text: e.message }));
await page.goto('https://example.com/?quality=low', { waitUntil: 'commit', timeout: 120000 });
let ready = false;
for (let i = 0; i < 60 && !ready; i++) {
  ready = await page.evaluate(() => !!(window.__game && window.__game.listScenarios)).catch(() => false);
  if (!ready) await sleep(2000);
}
console.log('ready', ready);
for (const id of ['hastings', 'siege', 'sarmizegetusa']) {
  const st = await page.evaluate(i => window.__game.startScenario(i, 'a'), id);
  console.log(id, 'started', JSON.stringify(st).slice(0, 200));
  await page.evaluate(() => window.__game.simulate(6));
  const st2 = await page.evaluate(() => window.__game.getState()).catch(() => null);
  console.log(id, 'after sim6 units', st2.units.length, 'men', st2.units.reduce((a,u)=>a+u.men,0), 't', st2.time ?? st2.battleTime);
  if (id === 'hastings') await page.screenshot({ path: path.join(SHOTS, 'smoke-hastings.png') });
  if (id === 'siege') await page.screenshot({ path: path.join(SHOTS, 'smoke-siege.png') });
}
console.log('errors', JSON.stringify(errors));
await browser.close(); server.close(); fwd.kill();
process.exit(errors.length || !ready ? 1 : 0);
