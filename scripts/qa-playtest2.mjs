#!/usr/bin/env node
// Playtest2 lane 3i-3m QA: results Against-history row (Posada,
// Hungary wins), Vaslui seed-5 east Boyars unstuck, Plevna cavalry
// parapet-charge rejection toast. Screenshots docs/qa/screenshots/
// playtest2-*.png (gitignored). Harness pattern copied from
// scripts/qa-deployment-earthworks.mjs.
// Run: npm run build && QA_PORT=4321 node scripts/qa-playtest2.mjs
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, mkdirSync, writeFileSync, writeSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const OUT = path.join(ROOT, 'docs', 'qa', 'screenshots');
const PORT = Number(process.env.QA_PORT || 4321);
mkdirSync(OUT, { recursive: true });
if (!existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/index.html missing - run `npm run build` first');
  process.exit(2);
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = (...a) => writeSync(1, new Date().toISOString().slice(11, 19) + ' ' + a.join(' ') + '\n');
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
const check = (name, cond, extra = '') => {
  log(cond ? 'PASS' : 'FAIL', name, extra);
  if (!cond) errors.push(`${name} ${extra}`);
};

const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
page.setDefaultTimeout(120000);
page.on('console', m => { if (m.type() === 'error') { errors.push('console: ' + m.text()); log('console error', m.text().slice(0, 160)); } });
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
await page.goto('https://example.com/?quality=low', { waitUntil: 'commit', timeout: 90000 });
await page.waitForTimeout(8000);
let ready = false;
for (let i = 0; i < 60 && !ready; i++) {
  const diag = await Promise.race([
    page.evaluate(() => ({ href: location.href, title: document.title,
      ready: !!(window.__game && window.__game.finishBattle),
      scripts: [...document.scripts].map(s => s.src.split('/').pop()) }))
      .catch(e => ({ err: String(e).slice(0, 120) })),
    sleep(30000).then(() => ({ timeout: true })),
  ]);
  ready = !!diag.ready;
  log('__game poll', i + 1, JSON.stringify(diag));
  if (!ready) await sleep(2000);
}
if (!ready) throw new Error('window.__game never ready');

async function capture(name) {
  await page.waitForTimeout(1500);
  const cdp = await page.context().newCDPSession(page);
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  await cdp.detach().catch(() => {});
  const buf = Buffer.from(data, 'base64');
  writeFileSync(path.join(OUT, name), buf);
  log(name, Math.round(buf.length / 1024) + 'KB');
  if (buf.length < 20000) errors.push(name + ' suspiciously small');
}

// ---- 3j: Vaslui seed 5, east Boyars must leave spawn and engage/move
{
  const r = await page.evaluate(async () => {
    const g = window.__game;
    await g.startScenario('vaslui', 'ai', 5);
    g.setPaused(true);
    const before = g.getState().units.filter(u => /Boyar/.test(u.name));
    g.setSimming(true);
    const samples = g.simulateSampled(150, 30, { quiet: true });
    const last = samples[samples.length - 1];
    const after = last.units.filter(u => /Boyar/.test(u.name));
    const traces = after.map(u => g.unitTrace(u.id));
    g.setSimming(false); g.setPaused(false);
    const east = after.reduce((m, u) => (u.x > (m?.x ?? -999) ? u : m), null);
    if (east) g.setCamera(east.x, east.z, 150);
    return { before, after, traces, t: last.battleTime, winner: last.winner };
  });
  log('vaslui before', JSON.stringify(r.before));
  log('vaslui after t=' + r.t, JSON.stringify(r.after));
  log('vaslui traces', JSON.stringify(r.traces));
  for (const b of r.before) {
    const a = r.after.find(u => u.id === b.id);
    const moved = a ? Math.hypot(a.x - b.x, a.z - b.z) : 0;
    check(`3j ${b.name} moved from spawn`, moved > 25 || a?.engaged,
      `moved=${moved.toFixed(0)}m engaged=${a?.engaged} state=${a?.state}`);
  }
  await capture('playtest2-vaslui-boyars.png');
}

// ---- 3k/3l: Plevna player cavalry ordered onto enemy parapet
{
  const r = await page.evaluate(async () => {
    const g = window.__game;
    await g.startScenario('plevna', 'a', 5);
    g.setPaused(true);
    const modes = g.unitModes();
    const cavIdx = modes.findIndex(u => /Cavalry|Cossack|Hussar|Dragoon/i.test(u.name)
      && !u.artillery);
    const info = g.earthworkInfo();
    const seg = info.segments.find(s => s.occupant) || info.segments[0];
    let selected = [], toasts = [];
    if (cavIdx >= 0 && seg) {
      selected = g.selectUnits([cavIdx]);
      g.orderMove(seg.cx, seg.cz);
      toasts = [...document.querySelectorAll('#toasts .toast')].map(e => e.textContent);
      g.setCamera(seg.cx, seg.cz, 170);
    }
    return { cav: modes[cavIdx] ?? null, seg, selected, toasts,
      occupants: info.occupants.slice(0, 4) };
  });
  log('plevna', JSON.stringify(r));
  check('3k cavalry parapet order rejected with named reason',
    r.toasts.some(t => /cavalry cannot (charge men on|man)/.test(t)),
    JSON.stringify(r.toasts));
  await capture('playtest2-plevna-cav-reject.png');
}

// ---- 3i: Posada results, Hungary (b) wins = historical king escape
{
  const r = await page.evaluate(async () => {
    const g = window.__game;
    await g.startScenario('posada', 'b', 5);
    g.finishBattle('b', 'QA finish: king escapes.');
    return { table: document.getElementById('resTable')?.textContent ?? '',
      title: document.getElementById('resTitle')?.textContent ?? '' };
  });
  log('posada results', r.title, '|', r.table.replace(/\s+/g, ' ').slice(0, 400));
  check('3i results label names actual winner',
    /Against history \(.*wins\)/.test(r.table), r.table.slice(0, 200));
  check('3i Posada b-win shows king-escape text',
    /Charles gets out, as he did/.test(r.table));
  await capture('playtest2-results-posada.png');
}

await browser.close().catch(() => {});
fwd.kill();
server.close();
log(errors.length ? `FAILURES: ${errors.join(' | ')}` : 'ALL PASS');
process.exit(errors.length ? 1 : 0);
