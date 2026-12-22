#!/usr/bin/env node
// Observer AI vs AI QA: menu/briefing/custom/test/siege watch entry,
// inspect any unit with no orders, pause graphs+journal, take control
// either side, rematch same/new seed determinism, mobile portrait.
// Run: npm run build && node scripts/qa-observer.mjs
// Harness: same headless-Chrome setup as scripts/qa.mjs (browser-fix
// playwright-core + WebGL policy + example.com route interception).
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const SHOTS = path.join(ROOT, 'docs', 'qa', 'screenshots');
const PORT = Number(process.env.QA_PORT || 4217);
mkdirSync(SHOTS, { recursive: true });
if (!existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/index.html missing - run `npm run build` first'); process.exit(2);
}
const checks = [], errors = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
function check(name, ok, detail = '') {
  checks.push({ name, ok: !!ok, detail: String(detail) });
  const line = `[${ok ? 'PASS' : 'FAIL'}] ${name}${detail ? ' - ' + detail : ''}`;
  console.log(line);
  try { appendFileSync('/tmp/qa-observer-progress.log', line + '\n'); } catch {}
  return !!ok;
}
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
async function newPage(where, viewport, opts = {}) {
  const ctx = await browser.newContext({ viewport, ...opts });
  const page = await ctx.newPage();
  page.setDefaultTimeout(90000);
  page.on('console', m => { if (m.type() === 'error') errors.push({ where, text: m.text() }); });
  page.on('pageerror', e => errors.push({ where, text: e.message }));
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
  await page.goto('https://example.com/?quality=low', { waitUntil: 'commit', timeout: 120000 });
  let ready = false;
  for (let i = 0; i < 60 && !ready; i++) {
    ready = await page.evaluate(() => !!window.__game?.listScenarios).catch(() => false);
    if (!ready) await sleep(2000);
  }
  check(`${where}: page loads`, ready);
  // Freeze the SwiftShader render loop: evaluates/clicks otherwise
  // queue behind multi-second frames under VM contention. Sim and
  // DOM handlers still run; simulate() unfreezes itself per chunk.
  await page.evaluate(() => window.__game.freezeRender(true)).catch(() => {});
  await page.waitForTimeout(300);
  return { ctx, page };
}
async function shot(page, name) {
  if (process.env.QA_NO_SHOTS) { check(`screenshot ${name}`, true, 'skipped QA_NO_SHOTS'); return; }
  try { await shotInner(page, name); }
  catch (e) { check(`screenshot ${name}`, false, e.message.split('\n')[0]); }
}
async function shotInner(page, name) {
  await page.waitForTimeout(500);
  let data = null, lastErr = null;
  for (let attempt = 0; attempt < 2 && !data; attempt++) {
    const cdp = await page.context().newCDPSession(page);
    try {
      ({ data } = await Promise.race([
        cdp.send('Page.captureScreenshot', { format: 'png' }),
        sleep(45000).then(() => { throw new Error('captureScreenshot timeout 45s'); })]));
    } catch (e) { lastErr = e; await sleep(1500); }
    await cdp.detach().catch(() => {});
  }
  if (!data) throw lastErr;
  const buf = Buffer.from(data, 'base64');
  writeFileSync(path.join(SHOTS, name), buf);
  check(`screenshot ${name}`, buf.length > 15000, `${buf.length} bytes`);
}
const ev = (page, fn, arg) => page.evaluate(fn, arg);
async function simulate(page, seconds) {
  let st = await ev(page, () => window.__game.getState());
  let left = seconds;
  while (left > 0 && !st.winner) {
    const step = Math.min(15, left);
    st = await ev(page, s2 => window.__game.simulate(s2), step);
    await ev(page, () => window.__game.freezeRender(true)).catch(() => {});
    left -= step;
    console.log(`  sim t=${st.battleTime} men=${st.playerMen}v${st.enemyMen}`);
  }
  return st;
}
async function waitBattle(page) {
  for (let i = 0; i < 40; i++) {
    const st = await ev(page, () => window.__game.getState()).catch(() => null);
    if (st?.phase === 'battle') return st;
    await sleep(1000);
  }
  return ev(page, () => window.__game.getState());
}

const PHASES = (process.env.QA_ONLY || 'desktop,menu,mobile').split(',');
// ---------- desktop: briefing watch, inspect, pause, take control
if (PHASES.includes('desktop')) {
  const { ctx, page } = await newPage('desktop', { width: 960, height: 600 });
  await ev(page, () => window.__game.openBriefing('vaslui'));
  await page.waitForTimeout(400);
  check('briefing has Watch AI vs AI', await ev(page,
    () => !!document.getElementById('briefWatchBtn') &&
      !document.getElementById('briefWatchBtn').classList.contains('hidden')));
  await shot(page, 'observer-briefing-desktop.png');
  console.log('clicking briefWatchBtn'); await ev(page, () => document.getElementById('briefWatchBtn').click()); console.log('clicked, waiting battle');
  let st = await waitBattle(page);
  check('briefing watch starts AI vs AI', st.aiVsAi && st.scenario === 'vaslui',
    `aiVsAi=${st.aiVsAi} seed=${st.seed} men=${st.playerMen}v${st.enemyMen}`);
  const seed1 = st.seed;
  await ev(page, () => { window.__game.setPaused(true); window.__game.freezeRender(true); });
  let obs = await ev(page, () => window.__game.observerState());
  check('cards cover both armies', obs.cards === st.playerUnits + st.enemyUnits,
    `cards=${obs.cards} units=${st.playerUnits}+${st.enemyUnits}`);
  check('box select hidden while watching', await ev(page,
    () => document.getElementById('boxBtn').classList.contains('hidden')));
  // inspect an enemy (side b) unit by real mouse click at its screen pos
  await ev(page, () => window.__game.setCamera(0, 0, 260));
  await page.waitForTimeout(400);
  const posB = await ev(page, () => window.__game.unitScreenPos(2, 'b'));
  await page.mouse.click(posB.x, posB.y);
  await page.waitForTimeout(400);
  obs = await ev(page, () => window.__game.observerState());
  check('click inspects side-b unit', obs.selected.length === 1, JSON.stringify(obs.selected));
  check('inspect panel: take-control only, no order acts',
    obs.panelActs.includes('takecontrol') &&
    !obs.panelActs.some(a => ['run','halt','fire','meleemode','ammo'].includes(a)),
    JSON.stringify(obs.panelActs));
  check('no formation dropdown while inspecting', await ev(page,
    () => !document.getElementById('formSelect')));
  // right-click ground must not order
  const ordersBefore = obs.orderLog;
  await page.mouse.click(640, 300, { button: 'right' });
  await page.waitForTimeout(300);
  obs = await ev(page, () => window.__game.observerState());
  check('right-click issues no order', obs.orderLog === ordersBefore,
    `orderLog ${ordersBefore} -> ${obs.orderLog}`);
  await shot(page, 'observer-inspect-desktop.png');
  // fast-forward: graphs + journal fill with true timestamps
  await ev(page, () => { window.__game.freezeRender(false); window.__game.setPaused(false); });
  st = await simulate(page, 45);
  obs = await ev(page, () => window.__game.observerState());
  check('graph samples accumulate', obs.samples > 14, `samples=${obs.samples}`);
  check('journal has events', obs.events.length >= 2,
    obs.events.slice(0, 4).map(e => `${e.t}s ${e.kind}`).join(', '));
  check('journal timestamps ordered + within battle',
    obs.events.every((e, i, a) => i === 0 || e.t >= a[i-1].t) &&
    obs.events.at(-1).t <= st.battleTime + 1);
  await ev(page, () => window.__game.freezeRender(true));
  // pause sheet: graph canvas painted, journal listed, take buttons
  console.log('clicking pauseBtn'); await page.click('#pauseBtn');
  await page.waitForTimeout(500);
  const pauseInfo = await ev(page, () => {
    const box = document.getElementById('obsBox');
    const cv = document.getElementById('obsGraph');
    const g = cv.getContext('2d');
    const px = g.getImageData(0, 0, cv.width, cv.height).data;
    let painted = 0;
    for (let i = 3; i < px.length; i += 16) if (px[i] > 0) painted++;
    return { boxVisible: !box.classList.contains('hidden'), painted,
      journalRows: document.querySelectorAll('#obsJournal .obs-ev').length,
      seedText: document.getElementById('obsSeed').textContent,
      takeA: document.getElementById('obsTakeA').textContent,
      takeB: document.getElementById('obsTakeB').textContent };
  });
  check('pause observer box + graph painted', pauseInfo.boxVisible && pauseInfo.painted > 5000,
    JSON.stringify(pauseInfo));
  check('pause journal rows', pauseInfo.journalRows >= 2, `rows=${pauseInfo.journalRows}`);
  await shot(page, 'observer-pause-desktop.png');
  // take control of side b from pause
  console.log('clicking obsTakeB'); await ev(page, () => document.getElementById('obsTakeB').click());
  await page.waitForTimeout(500);
  st = await ev(page, () => window.__game.getState());
  obs = await ev(page, () => window.__game.observerState());
  check('take control B: AI off for B, playerSide=b',
    !st.aiVsAi && st.playerSide === 'b' && obs.takenSide === 'b',
    `aiVsAi=${st.aiVsAi} side=${st.playerSide}`);
  const bCount = st.units.filter(u => u.side === 'b').length;
  check('cards now side B only', obs.cards === bCount,
    `cards=${obs.cards} bUnits=${bCount}`);
  check('journal records take-control',
    obs.events.some(e => e.kind === 'takecontrol'));
  await shot(page, 'observer-takecontrol-desktop.png');
  // rematch same seed reproduces; new seed differs
  await ev(page, s => window.__game.startObserver('vaslui', s), seed1);
  const run1 = await simulate(page, 20);
  await ev(page, () => window.__game.rematchObserver(false));
  const run2 = await simulate(page, 20);
  check('rematch same seed deterministic',
    run1.playerMen === run2.playerMen && run1.enemyMen === run2.enemyMen &&
    run1.battleTime === run2.battleTime,
    `${run1.playerMen}v${run1.enemyMen} vs ${run2.playerMen}v${run2.enemyMen}`);
  const stNew = await ev(page, () => window.__game.rematchObserver(true));
  check('rematch new seed differs', stNew.seed !== seed1 && stNew.aiVsAi,
    `${seed1} -> ${stNew.seed}`);
  await ctx.close();
}

// ---------- desktop: menu entries test / siege / custom watch
if (PHASES.includes('menu')) {
  const { ctx, page } = await newPage('menu-entries', { width: 960, height: 600 });
  await shot(page, 'observer-menu-desktop.png');
  await page.click('#testWatchBtn');
  let st = await waitBattle(page);
  check('test watch AI vs AI', st.aiVsAi && st.playerMen > 0, `seed=${st.seed}`);
  await ev(page, () => window.__game.setPaused(false)); // was debug-paused for inspect
  await ev(page, () => document.getElementById('pauseBtn').click());
  await page.waitForTimeout(300);
  await ev(page, () => document.getElementById('menuBtn').click());
  await page.waitForTimeout(300);
  await ev(page, () => document.getElementById('menuBtn').click());
  await page.waitForTimeout(600);
  await page.click('#siegeWatchBtn');
  st = await waitBattle(page);
  check('siege watch AI vs AI', st.aiVsAi && st.scenario === 'siege', `seed=${st.seed}`);
  await ev(page, () => window.__game.startObserver('custom', 777));
  st = await ev(page, () => window.__game.getState());
  check('custom watch AI vs AI seed plumbing', st.aiVsAi && st.seed === 777);
  await ctx.close();
}

// ---------- mobile portrait: tap inspect, pause fits
if (PHASES.includes('mobile')) {
  const { ctx, page } = await newPage('mobile', { width: 390, height: 844 },
    { hasTouch: true, isMobile: true,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15' });
  // DOM click for entry (tap dispatch ack stalls under VM contention);
  // the unit inspect below is a real touchscreen tap.
  await ev(page, () => document.getElementById('testWatchBtn').click());
  let st = await waitBattle(page);
  check('mobile test watch starts', st.aiVsAi, `seed=${st.seed}`);
  await ev(page, () => { window.__game.setPaused(true); window.__game.freezeRender(true); window.__game.setCamera(0, 0, 280); });
  await page.waitForTimeout(500);
  await shot(page, 'observer-mobile.png');
  const pos = await ev(page, () => window.__game.unitScreenPos(1, 'b'));
  await page.touchscreen.tap(pos.x, pos.y);
  await page.waitForTimeout(500);
  let obs = await ev(page, () => window.__game.observerState());
  check('mobile tap inspects side-b unit, no orders',
    obs.selected.length === 1 && obs.orderLog === 0 &&
    !obs.panelActs.some(a => ['run','halt','fire'].includes(a)),
    JSON.stringify({ sel: obs.selected, acts: obs.panelActs }));
  await shot(page, 'observer-mobile-inspect.png');
  await simulate(page, 15);
  // DOM click: Playwright tap's synthesized mouse click ghost-clicks
  // the resume button that appears under the same point.
  await ev(page, () => window.__game.setPaused(false)); // debug-paused for inspect
  await ev(page, () => document.getElementById('pauseBtn').click());
  await page.waitForTimeout(600);
  const fit = await ev(page, () => {
    const card = document.querySelector('#pauseSheet .card');
    const r = card.getBoundingClientRect();
    return { sheetOpen: !document.getElementById('pauseSheet').classList.contains('hidden'),
      left: r.left, right: r.right, top: r.top, bottom: r.bottom,
      vw: innerWidth, vh: innerHeight,
      boxVisible: !document.getElementById('obsBox').classList.contains('hidden'),
      hOverflow: document.documentElement.scrollWidth > innerWidth + 1 };
  });
  check('mobile pause observer fits viewport',
    fit.sheetOpen && fit.boxVisible && fit.left >= -1 && fit.right <= fit.vw + 1 && fit.bottom > fit.top && !fit.hOverflow,
    JSON.stringify(fit));
  await shot(page, 'observer-mobile-pause.png');
  await ctx.close();
}

check('zero console/page errors', errors.length === 0, JSON.stringify(errors.slice(0, 3)));
const failed = checks.filter(c => !c.ok);
console.log(`\nQA_OBSERVER ${checks.length - failed.length}/${checks.length} passed`);
await browser.close().catch(() => {});
server.close(); fwd.kill();
process.exit(failed.length ? 1 : 0);
