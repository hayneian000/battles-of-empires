#!/usr/bin/env node
// Cinematic intro proof lane: Agincourt geography gate screenshots
// (top-down deployment + briefing diagram) FIRST, then intro shots
// desktop + mobile, skip/Esc restore checks, short video clip.
// Run: npm run build && node scripts/qa-cinematic.mjs
// Env: QA_PORT (default 4191). Shots land in docs/qa/screenshots/cine-*.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, mkdirSync, renameSync, readdirSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const SHOTS = path.join(ROOT, 'docs/qa/screenshots');
const VIDS = path.join(ROOT, 'docs/qa/videos');
const PORT = Number(process.env.QA_PORT || 4191);
mkdirSync(SHOTS, { recursive: true }); mkdirSync(VIDS, { recursive: true });
if (!existsSync(path.join(DIST, 'index.html'))) { console.error('build first'); process.exit(2); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ONLY = process.env.QA_ONLY || '';
const want = (s) => !ONLY || ONLY.split(',').includes(s);
const errors = []; const checks = [];
const check = (name, ok, detail = '') => { checks.push({ name, ok: !!ok, detail });
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name} ${detail}`); };

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  let rel = decodeURIComponent(u.pathname); if (rel.endsWith('/')) rel += 'index.html';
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
async function newPage(viewport, record = false) {
  const ctx = await browser.newContext({ viewport,
    ...(record ? { recordVideo: { dir: VIDS, size: viewport } } : {}) });
  const page = await ctx.newPage();
  page.setDefaultTimeout(90000);
  await page.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.hostname === 'example.com') {
      try {
        const body = await new Promise((resolve, reject) => {
          http.get({ host: '127.0.0.1', port: PORT, path: u.pathname + u.search,
            headers: route.request().headers() }, r => {
            const c = []; r.on('data', d => c.push(d));
            r.on('end', () => resolve({ status: r.statusCode,
              headers: { 'content-type': r.headers['content-type'] }, body: Buffer.concat(c) }));
          }).on('error', reject);
        });
        await route.fulfill(body);
      } catch { await route.abort().catch(() => {}); }
    } else await route.continue().catch(() => {});
  });
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('https://example.com/?quality=low', { waitUntil: 'commit', timeout: 120000 });
  for (let i = 0; i < 90; i++) {
    if (await page.evaluate(() => !!window.__game?.listScenarios &&
      !!document.querySelector('[data-scenario="agincourt"]')).catch(() => false)) break;
    await sleep(2000);
  }
  return { ctx, page };
}
const snap = async (page, name) => {
  for (let i = 0; i < 3; i++) {
    try {
      const cdp = await page.context().newCDPSession(page);
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
      const { writeFileSync } = await import('node:fs');
      writeFileSync(path.join(SHOTS, name), Buffer.from(data, 'base64'));
      await cdp.detach().catch(() => {});
      return true;
    } catch (e) { console.log('[shot retry]', name, e.message.slice(0, 80)); await sleep(3000); }
  }
  return false;
};
const domClick = (page, sel) => page.evaluate((q) => {
  const el = document.querySelector(q); el?.scrollIntoView(); el?.click();
}, sel);
const waitShot = async (page, id, timeout = 90000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const s = await page.evaluate(() => window.__cinematic?.shot).catch(() => null);
    if (s === id) return true;
    if (s === undefined) return false;
    await sleep(400);
  }
  return false;
};

// ---- 1. geography gate: briefing diagram + top-down deployment
if (want('gate')) {
  const { ctx, page } = await newPage({ width: 880, height: 660 });
  await domClick(page, '[data-scenario="agincourt"]');
  await sleep(1200);
  const btns = await page.evaluate(() => ({
    intro: document.getElementById('briefIntroBtn')?.textContent,
    toggle: document.getElementById('briefIntroToggle')?.textContent,
    introVisible: !document.getElementById('briefIntroBtn')?.classList.contains('hidden'),
  }));
  check('briefing intro + toggle buttons', btns.introVisible && /Intro/.test(btns.intro || ''),
    JSON.stringify(btns));
  await snap(page, 'cine-agincourt-briefing.png');
  await page.evaluate(() => window.__game.startScenario('agincourt', 'a'));
  await sleep(2500);
  await page.evaluate(() => {
    window.__game.setCameraTopDown();
    for (const id of ['topbar', 'minimapWrap', 'unitCards', 'objectiveBar', 'hint', 'touchControls'])
      document.getElementById(id)?.classList.add('hidden');
  });
  await sleep(1500);
  await snap(page, 'cine-agincourt-topdown.png');
  const st = await page.evaluate(() => window.__game.getState());
  console.log('[gate] units', st.units.length, 'men', st.units.reduce((a, u) => a + u.men, 0));
  await ctx.close();
}

// ---- 2. desktop intro shots + Esc skip restore
if (want('desktop')) {
  const { ctx, page } = await newPage({ width: 880, height: 660 }, process.env.QA_VIDEO === '1');
  await domClick(page, '[data-scenario="agincourt"]');
  await sleep(800);
  await domClick(page, '#briefIntroBtn');
  check('intro starts', await waitShot(page, 'title', 30000));
  await sleep(2600);
  await snap(page, 'cine-desktop-title.png');
  const hudHidden = await page.evaluate(() =>
    document.getElementById('topbar').classList.contains('hidden') &&
    !!document.getElementById('cineRoot'));
  check('no HUD during intro', hudHidden);
  for (const shot of ['english', 'funnel', 'french', 'volley']) {
    check(`shot ${shot}`, await waitShot(page, shot));
    await sleep(shot === 'volley' ? 2400 : 2200);
    await snap(page, `cine-desktop-${shot}.png`);
  }
  await page.keyboard.press('Escape');
  await sleep(1800);
  const after = await page.evaluate(() => ({
    cine: !!document.getElementById('cineRoot'),
    hud: !document.getElementById('topbar').classList.contains('hidden'),
    state: window.__game.getState(),
  }));
  check('Esc skip restores HUD, removes overlay', !after.cine && after.hud);
  const archers = after.state.units.filter(u => u.def === 'longbowman');
  check('deployment restored after skip',
    archers.length === 6 && archers.every(u => Math.abs(u.z - 66) < 3),
    JSON.stringify(archers.map(u => [Math.round(u.x), Math.round(u.z)])));
  await ctx.close(); // flushes video
  const vids = readdirSync(VIDS).filter(f => f.endsWith('.webm'));
  if (vids.length) renameSync(path.join(VIDS, vids[vids.length - 1]),
    path.join(VIDS, 'cine-agincourt-intro.webm'));
  if (process.env.QA_VIDEO === '1') check('video recorded', vids.length > 0, vids.join(','));
}

// ---- 3. mobile portrait + landscape, tap skip
for (const [name, vp] of (want('mobile') ? [['mobile-portrait', { width: 390, height: 844 }],
                          ['mobile-landscape', { width: 844, height: 390 }]] : [])) {
  const { ctx, page } = await newPage(vp);
  await domClick(page, '[data-scenario="agincourt"]');
  await sleep(800);
  await domClick(page, '#briefIntroBtn');
  check(`${name} intro starts`, await waitShot(page, 'title', 30000));
  await sleep(2600);
  await snap(page, `cine-${name}-title.png`);
  check(`${name} english shot`, await waitShot(page, 'english', 30000));
  await sleep(1800);
  await snap(page, `cine-${name}-english.png`);
  await page.tap('#cineRoot .cine-skip').catch(() => domClick(page, '#cineRoot .cine-skip'));
  for (let i = 0; i < 30; i++) {
    if (!await page.evaluate(() => !!document.getElementById('cineRoot')).catch(() => false)) break;
    await sleep(1000);
  }
  const after = await page.evaluate(() => ({
    cine: !!document.getElementById('cineRoot'),
    hud: !document.getElementById('topbar').classList.contains('hidden'),
  }));
  check(`${name} skip restores`, !after.cine && after.hud, JSON.stringify(after));
  await ctx.close();
}

check('zero console/page errors', errors.length === 0, errors.slice(0, 5).join(' | '));
console.log('CINE_QA_JSON', JSON.stringify({ checks, errors }));
await browser.close(); server.close(); fwd.kill();
process.exit(checks.every(c => c.ok) ? 0 : 1);
