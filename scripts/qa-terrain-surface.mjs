#!/usr/bin/env node
// Terrain Lane B surface/visual proof (spec s4): splat, slope shading,
// parcels/hedges, apron seam + road-to-horizon, backdrop. Hastings /
// Agincourt / Plevna / Posada tactical + seam views, build timing and
// draw calls logged per battle (headless numbers, labeled as such).
// Output docs/qa/screenshots/terrain-b-*.png.
// Run: npm run build && QA_PORT=4321 node scripts/qa-terrain-surface.mjs
// Harness pattern copied from scripts/contact-sheet.mjs (playwright-core
// from ~/workspace/browser-fix, Hatch WebGL policy, CONNECT forwarder,
// example.com route fulfilled from dist/). Canvas frames exclude HUD.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const OUT = path.join(ROOT, 'docs', 'qa', 'screenshots');
const PORT = Number(process.env.QA_PORT || 4299);
mkdirSync(OUT, { recursive: true });
if (!existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/index.html missing - run `npm run build` first');
  process.exit(2);
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  let rel = decodeURIComponent(u.pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const f = path.join(DIST, rel);
  if (f.startsWith(DIST) && existsSync(f)) {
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
const errors = [];
const ctx = await browser.newContext({ viewport: { width: 1100, height: 750 } });
const page = await ctx.newPage();
page.setDefaultTimeout(300000);
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
page.on('pageerror', e => { errors.push('pageerror: ' + e.message); log('PAGEERROR', e.message); });
await page.route('**/*', async route => {
  const u = new URL(route.request().url());
  if (u.hostname === 'example.com') {
    try {
      const body = await new Promise((resolve, reject) => {
        http.get({ host: '127.0.0.1', port: PORT, path: u.pathname + u.search, headers: route.request().headers() }, r => {
          const c = [];
          r.on('data', d => c.push(d));
          r.on('end', () => resolve({ status: r.statusCode, headers: { 'content-type': r.headers['content-type'] }, body: Buffer.concat(c) }));
        }).on('error', reject);
      });
      await route.fulfill(body);
    } catch { await route.abort().catch(() => {}); }
  } else await route.continue().catch(() => {});
});
log('goto');
await page.goto('https://example.com/', { waitUntil: 'commit', timeout: 300000 });
let ready = false;
for (let i = 0; i < 150 && !ready; i++) {
  ready = await page.evaluate(() => !!(window.__game && window.__game.listScenarios)).catch(() => false);
  if (!ready) await sleep(2000);
}
if (!ready) throw new Error('window.__game never became ready');
log('ready');
await page.waitForTimeout(800);

async function capture(name) {
  await page.waitForTimeout(3000); // let a fresh frame render at the new camera under load
  // CDP capture (includes HUD/minimap); canvas snapshot starved at
  // top-down under parallel-lane load, CDP is contact-sheet's fallback.
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const cdp = await page.context().newCDPSession(page);
      const { data } = await Promise.race([
        cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true }),
        sleep(180000).then(() => { throw new Error('cdp timeout'); }),
      ]);
      await cdp.detach().catch(() => {});
      const buf = Buffer.from(data, 'base64');
      writeFileSync(path.join(OUT, name), buf);
      log(name, Math.round(buf.length / 1024) + 'KB');
      if (buf.length < 20000) errors.push(name + ' suspiciously small');
      return;
    } catch (e) { log(name, 'capture attempt', attempt, e.message.split('\n')[0]); if (attempt === 3) throw e; }
  }
}

// [id, camX, camZ, dist, name]
const SHOTS = [
  ['hastings', 0, 15, 215, 'terrain-b-hastings-tactical.png'],
  ['hastings', 0, -140, 245, 'terrain-b-hastings-seam.png'],
  ['agincourt', 0, 5, 215, 'terrain-b-agincourt-tactical.png'],
  ['agincourt', 0, 25, 115, 'terrain-b-agincourt-mud.png'],
  ['plevna', 0, -15, 225, 'terrain-b-plevna-tactical.png'],
  ['plevna', 0, -140, 245, 'terrain-b-plevna-seam.png'],
  ['posada', 0, 0, 205, 'terrain-b-posada-tactical.png'],
  ['posada', 0, -140, 235, 'terrain-b-posada-seam.png'],
];
let lastId = null;
const only = process.env.QA_SHOTS;
for (const [id, x, z, dist, name] of SHOTS.filter(s => !only || s[4].includes(only))) {
  if (id !== lastId) {
    log(id, 'starting');
    const t0 = Date.now();
    const st = await page.evaluate(i => window.__game.startScenario(i, 'a'), id);
    log(id, 'startScenario ms', Date.now() - t0, st.phase, st.playerMen + 'v' + st.enemyMen, 'nan=' + st.nan);
    await page.evaluate(() => window.__game.setPaused(true));
    await page.evaluate(() => {
      for (const el of document.body.children) if (el.id !== 'app') el.style.display = 'none';
    });
    if (st.nan) errors.push(id + ' nan state');
    lastId = id;
  }
  await page.evaluate(([x, z, d]) => window.__game.setCamera(x, z, d), [x, z, dist]);
  await capture(name);
  const info = await page.evaluate(() => window.__game.renderInfo());
  log(name, 'drawCalls', info.calls, 'tris', info.tris);
}
log('ERRORS', JSON.stringify(errors));
await browser.close(); fwd.kill(); server.close();
process.exit(errors.length ? 1 : 0);
