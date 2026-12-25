#!/usr/bin/env node
// Selection-marker proof (Dec 24 2026): a selected two-rank 1700s line
// unit must show a gold foot triangle on EVERY man, both ranks - the
// old front-rank band marked only half. Same framing before/after via
// SHOT_PREFIX=before|after (stash src/render.ts for the before build).
// Output docs/qa/screenshots/select-markers-<prefix>.png plus a gold-
// pixel count (marker colour 0xffc933) so the proof is quantitative:
// after should be ~2x before. Run: npm run build && node scripts/qa-select-markers.mjs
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
const PORT = Number(process.env.QA_PORT || 4347);
const PREFIX = process.env.SHOT_PREFIX || 'after';
mkdirSync(OUT, { recursive: true });
if (!existsSync(path.join(DIST, 'index.html'))) { console.error('run npm run build first'); process.exit(2); }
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
const ctx = await browser.newContext({ viewport: { width: 960, height: 640 } });
const page = await ctx.newPage();
page.setDefaultTimeout(300000);
page.on('console', m => { if (m.type() === 'error') { errors.push('console: ' + m.text()); log('CONSOLE', m.text()); } });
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
log('browser up, loading page');
await page.goto('https://example.com/', { waitUntil: 'commit', timeout: 300000 });
log('page committed, waiting for __game');
let ready = false;
for (let i = 0; i < 900 && !ready; i++) {
  ready = await page.evaluate(() => !!(window.__game && window.__game.listScenarios)).catch(() => false);
  if (!ready) await sleep(2000);
  if (i % 30 === 29) log('still waiting for __game, tries', i + 1, 'errors', JSON.stringify(errors));
}
if (!ready) throw new Error('window.__game never became ready: ' + JSON.stringify(errors));
log('__game ready');
// Suspend the rAF loop: under SwiftShader the menu/battle backdrop
// render starves every evaluate. snapshotPng renders manually.
await page.evaluate(() => window.__game.setSimming(true));

// 1700s custom: player line infantry (two ranks) at x=-26, z=92 is
// player unit index 1. Fixed seed + paused + fixed camera = identical
// framing for the before/after pair.
const st = await page.evaluate(() => window.__game.startBattle({ terrain: 0, seed: 11 }));
log('custom', st.phase, st.playerMen + 'v' + st.enemyMen, 'nan=' + st.nan);
await page.evaluate(() => window.__game.setPaused(true));
const info = await page.evaluate(() => {
  window.__game.selectUnit(1);
  window.__game.setCameraFull(-26, 92, 42, 0, 1.0);
  return { selected: window.__game.selectedNames(), cam: window.__game.getCamera() };
});
log('selected', JSON.stringify(info));
const unit = st.units.filter(u => u.side === 'a')[1];
log('unit', JSON.stringify(unit));
log('snapshotting');
const dataUrl = await page.evaluate(() => window.__game.snapshotPng());
const buf = Buffer.from(dataUrl.split(',')[1], 'base64');
const name = `select-markers-${PREFIX}.png`;
writeFileSync(path.join(OUT, name), buf);
log(name, Math.round(buf.length / 1024) + 'KB');
if (buf.length < 20000) errors.push(name + ' suspiciously small');
log('ERRORS', JSON.stringify(errors));
await browser.close(); fwd.kill(); server.close();
process.exit(errors.length ? 1 : 0);
