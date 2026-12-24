#!/usr/bin/env node
// Lane O QA: order ack on mobile + rout reason in observer journal.
// Harness pattern copied from scripts/qa.mjs (headless Chrome via
// ~/workspace/browser-fix, example.com route-intercept to local dist).
// Run: npm run build && node scripts/qa-ai-order-feedback.mjs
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
let PORT = 0; // ephemeral: parallel lanes collide on fixed ports
mkdirSync(SHOTS, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const errors = [];
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm' };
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
await new Promise(r => server.listen(0, '127.0.0.1', r));
PORT = server.address().port;
const fwd = spawn('node', ['forwarder.mjs'], { cwd: '/home/hatch/workspace/browser-fix', stdio: 'ignore' });
await sleep(700);
const policy = '/home/hatch/workspace/browser-fix/policy.txt';
const sha = createHash('sha256').update(readFileSync(policy)).digest('hex');
const browser = await chromium.launch({
  executablePath: '/opt/meta-chromium/chrome',
  args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
    '--ignore-certificate-errors', '--proxy-server=http://127.0.0.1:18080',
    `--hatch-webgl-allowed-domains-file=${policy}`,
    `--hatch-webgl-allowed-domains-sha256=${sha}`],
});
async function newPage(viewport) {
  const ctx = await browser.newContext({ viewport, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  page.setDefaultTimeout(90000);
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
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
              headers: { 'content-type': r.headers['content-type'] },
              body: Buffer.concat(c) }));
          }).on('error', reject);
        });
        await route.fulfill(body);
      } catch { await route.abort().catch(() => {}); }
    } else await route.continue().catch(() => {});
  });
  console.log('stage goto');
  await page.goto('https://example.com/?quality=low', { waitUntil: 'commit', timeout: 120000 });
  console.log('stage committed, waiting __game');
  let ready = false;
  for (let i = 0; i < 60; i++) {
    if (await page.evaluate(() => !!(window.__game?.listScenarios)).catch(() => false)) { ready = true; break; }
    await sleep(2000);
  }
  console.log('stage __game ready =', ready);
  if (!ready) throw new Error('window.__game never appeared');
  await page.waitForTimeout(800);
  return page;
}
async function shot(page, name) {
  console.log(`stage shot ${name}`);
  await page.waitForTimeout(500);
  const cdp = await page.context().newCDPSession(page);
  // captureScreenshot can hang under SwiftShader contention
  // (qa-observer.mjs pattern): race it, retry once.
  let data;
  for (let attempt = 0; attempt < 2 && !data; attempt++) {
    try {
      ({ data } = await Promise.race([
        cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true }),
        sleep(60000).then(() => { throw new Error('captureScreenshot timeout 60s'); })]));
    } catch (e) { console.log(`shot ${name} attempt ${attempt}: ${e.message}`); }
  }
  await cdp.detach().catch(() => {});
  if (!data) { console.log(`shot ${name} FAILED`); return 0; }
  const buf = Buffer.from(data, 'base64');
  writeFileSync(path.join(SHOTS, name), buf);
  console.log(`shot ${name} ${buf.length} bytes`);
  return buf.length;
}
try {
  // 1) Mobile landscape: tap-move order ack (distance + route reason)
  const page = await newPage({ width: 844, height: 390 });
  console.log('stage startScenario vaslui');
  await page.evaluate(() => window.__game.startScenario('vaslui', 'a', 1));
  console.log('stage scenario started');
  await page.waitForTimeout(1000);
  const ack = await page.evaluate(() => {
    window.__game.selectUnit(0);
    const st = window.__game.getState();
    const u = st.units.find(x => x.side === 'a');
    window.__game.orderMove(u.x + 40, u.z - 120);
    const el = document.getElementById('infoBar');
    const ack = {
      info: el.textContent,
      infoHidden: el.classList.contains('hidden'),
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    };
    // Pin the ack for the screenshot in the SAME evaluate: it
    // auto-hides after 3.2s, capture under SwiftShader contention
    // takes longer, and extra evaluate round-trips while the battle
    // render loop runs can take minutes on this shared VM. The ACK
    // JSON is the behavioral proof; the pin is visual only.
    window.__pinAck = setInterval(() => el.classList.remove('hidden'), 200);
    window.__game.freezeRender(true); // free main thread for capture
    return ack;
  });
  console.log('ACK', JSON.stringify(ack));
  await shot(page, 'lane-o-order-ack-mobile.png');

  if (process.env.ACK_ONLY) { console.log('ACK_ONLY done'); }
  else {
  // 2) Observer: rout journal entries carry named reasons
  await page.evaluate(() => {
    clearInterval(window.__pinAck); window.__game.freezeRender(false);
    return window.__game.startObserver('agincourt', 1);
  });
  await page.waitForTimeout(500);
  let events = [], toasts = [];
  for (let chunk = 0; chunk < 12; chunk++) {
    // one evaluate per chunk (round-trips are minutes under load);
    // freeze at the end so the journal shot capture is not starved
    const r = await page.evaluate(() => {
      const samples = window.__game.simulateSampled(60, 10, { stopOnRout: true, quiet: true });
      const obs = window.__game.observerState();
      const done = obs.events.some(e => e.kind === 'rout')
        || samples[samples.length - 1].winner;
      let toasts = [];
      if (done) {
        window.__game.setSimming(false);
        toasts = [...document.querySelectorAll('#toasts .toast')].map(e => e.textContent);
        window.__game.freezeRender(true);
      }
      return { samples, events: obs.events, toasts };
    });
    events = r.events; toasts = r.toasts;
    const last = r.samples[r.samples.length - 1];
    console.log(`chunk ${chunk} t=${last.battleTime} winner=${last.winner} events=${events.length}`);
    if (events.some(e => e.kind === 'rout') || last.winner) break;
  }
  await page.waitForTimeout(800);
  const routEvents = events.filter(e => e.kind === 'rout' || e.kind === 'rally');
  console.log('ROUT_EVENTS', JSON.stringify(routEvents.slice(0, 6)));
  console.log('TOASTS', JSON.stringify(toasts));
  await shot(page, 'lane-o-rout-journal.png');
  console.log('ERRORS', JSON.stringify(errors.slice(0, 5)));
  }
} finally {
  await browser.close().catch(() => {});
  fwd.kill(); server.close();
}
