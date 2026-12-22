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

async function newPage(where, viewport, opts = {}) {
  const ctx = await browser.newContext({ viewport, ...opts });
  const page = await ctx.newPage();
  page.setDefaultTimeout(60000);
  page.on('console', m => { if (m.type() === 'error') errors.push({ where, text: 'console: ' + m.text() }); });
  page.on('pageerror', e => errors.push({ where, text: 'pageerror: ' + e.message }));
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
  await page.goto('https://example.com/?quality=low', { waitUntil: 'commit', timeout: 120000 });
  // Rapier init + scenic backdrop can take a while under SwiftShader.
  let ready = false;
  for (let i = 0; i < 60 && !ready; i++) {
    ready = await page.evaluate(() => !!(window.__game && window.__game.listScenarios)).catch(() => false);
    if (!ready) await sleep(2000);
  }
  check(`${where}: page loads, window.__game ready`, ready);
  await page.waitForTimeout(800);
  return page;
}

// CDP capture: Playwright's page.screenshot() waits for page stability and
// took ~85s per shot under SwiftShader here; Page.captureScreenshot grabs
// the current surface directly.
async function capture(page) {
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const cdp = await page.context().newCDPSession(page);
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
      await cdp.detach().catch(() => {});
      return Buffer.from(data, 'base64');
    } catch (e) { lastErr = e; await sleep(1500); } // transient 'Unable to capture screenshot'
  }
  throw lastErr;
}
async function shot(page, name) {
  const file = path.join(SHOTS, name);
  try {
    await page.waitForTimeout(450); // let a few frames render
    const buf = await capture(page);
    writeFileSync(file, buf);
    screenshots.push({ file: `docs/qa/screenshots/${name}`, bytes: buf.length });
    check(`screenshot ${name} non-blank (>20KB)`, buf.length > 20000, `${buf.length} bytes`);
    return buf;
  } catch (e) {
    check(`screenshot ${name}`, false, e.message.split('\n')[0]);
    return null;
  }
}

const state = page => page.evaluate(() => window.__game.getState());
async function simulate(page, seconds) {
  // Chunked so a hung sim is visible and each evaluate stays bounded.
  let st = await state(page);
  let left = seconds;
  while (left > 0 && !st.winner) {
    const step = Math.min(15, left);
    st = await page.evaluate(s => window.__game.simulate(s), step);
    left -= step;
  }
  return st;
}

function assertBattle(where, st, expectScenario) {
  const okPhase = st.phase === 'battle' || st.phase === 'results';
  check(`${where}: battle running`, okPhase && st.playerMen > 0 && st.enemyMen > 0,
    `phase=${st.phase} scenario=${st.scenario} men=${st.playerMen}v${st.enemyMen} units=${st.playerUnits}v${st.enemyUnits}`);
  if (expectScenario) check(`${where}: scenario id is ${expectScenario}`, st.scenario === expectScenario, `got ${st.scenario}`);
  check(`${where}: no NaN`, st.nan === false);
  return okPhase;
}

// ============================================================ desktop flow
try {
const page = await newPage('desktop', { width: 1280, height: 800 });
const menuInfo = await page.evaluate(() => ({
  cards: document.querySelectorAll('.sc-card').length,
  menuVisible: !document.getElementById('menu').classList.contains('hidden'),
  scrollWidth: document.documentElement.scrollWidth,
  ids: window.__game.listScenarios(),
}));
check('desktop menu visible with scenario cards', menuInfo.menuVisible && menuInfo.cards >= 1,
  `cards=${menuInfo.cards} listScenarios=${JSON.stringify(menuInfo.ids)}`);
check('desktop menu: no horizontal overflow', menuInfo.scrollWidth <= 1281, `scrollWidth=${menuInfo.scrollWidth}`);
await shot(page, 'qa-menu.png');

// Briefing for a historical scenario, then back to menu.
await page.evaluate(() => window.__game.openBriefing('vaslui'));
await page.waitForTimeout(500);
const brief = await page.evaluate(() => ({
  visible: !document.getElementById('briefing').classList.contains('hidden'),
  title: document.getElementById('briefTitle').textContent,
}));
check('briefing opens (vaslui)', brief.visible && /Vaslui/i.test(brief.title), brief.title);
await shot(page, 'qa-briefing-vaslui.png');
await page.evaluate(() => document.getElementById('briefBack').scrollIntoView({ block: 'center' }));
await page.click('#briefBack', { force: true });
await page.waitForTimeout(400);

// Scenario list: test + custom + everything the game itself reports.
const listed = menuInfo.ids; // e.g. [7 Romanian..., 'siege']
const allIds = [...new Set(['test', 'custom', ...listed])];
const ids = ONLY ? allIds.filter(id => ONLY.includes(id)) : allIds;
console.log(`scenarios to run: ${ids.join(', ')} (simulate ${SIM_SECONDS}s each)`);

for (const id of ids) {
  const tStart = Date.now();
  let st;
  if (id === 'test') {
    // Real UI path: menu button. Only reachable before any battle starts,
    // and 'test' is first, so the menu is still up here.
    await page.evaluate(() => document.getElementById('testBtn').scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(300);
    await page.click('#testBtn', { force: true }); // force: menu cards animate; actionability wait can stall under SwiftShader
    await page.waitForTimeout(600);
    st = await state(page);
    assertBattle('test', st, 'custom'); // test battle is the 1700s custom scenario
  } else if (id === 'custom') {
    st = await page.evaluate(() => window.__game.startBattle({ difficulty: 'normal', size: 'standard', terrain: 0 }));
    assertBattle('custom', st, 'custom');
    // FPS: unpaused realtime rendering for ~2.5s (SwiftShader software GL,
    // so this is a floor, not a real-GPU number).
    await page.evaluate(() => window.__game.setPaused(false));
    const raf = await page.evaluate(() => new Promise(resolve => {
      let n = 0; const start = performance.now();
      const tick = () => { n++; if (performance.now() - start < 2000) requestAnimationFrame(tick);
        else resolve({ frames: n, ms: Math.round(performance.now() - start) }); };
      requestAnimationFrame(tick);
    }));
    st = await state(page);
    fpsReport = { gameFps: st.fps, rafFrames: raf.frames, rafWindowMs: raf.ms,
      rafFps: +(raf.frames / (raf.ms / 1000)).toFixed(2),
      note: 'headless SwiftShader software rendering, quality=low, 1280x800; rAF is a floor under CPU contention' };
    check('fps reported > 0', Number.isFinite(st.fps) && st.fps > 0,
      `__game fps=${st.fps} rAF=${raf.frames} frames/${raf.ms}ms (${fpsReport.rafFps} fps) (${fpsReport.note})`);
  } else {
    st = await page.evaluate(i => window.__game.startScenario(i, 'a'), id);
    assertBattle(id, st, id);
  }
  await page.evaluate(() => window.__game.setPaused(true));
  const startMen = { player: st.playerMen, enemy: st.enemyMen };
  st = await simulate(page, SIM_SECONDS);
  check(`${id}: simulate(${SIM_SECONDS}s) advances clock, no NaN`,
    st.battleTime >= Math.min(SIM_SECONDS, st.battleTime) && st.battleTime > 0 && st.nan === false,
    `t=${st.battleTime}s men=${st.playerMen}v${st.enemyMen} cas=${st.casualties} routing=${st.routing} winner=${st.winner || '-'}`);
  // Frame the action for the screenshot.
  await page.evaluate(() => { const s = window.__game.getState(); window.__game.setCamera(s.focus.x, s.focus.z, 130); });
  await shot(page, `qa-${id}.png`);
  scenarioRows.push({
    id, viewport: '1280x800', startMen, endMen: { player: st.playerMen, enemy: st.enemyMen },
    battleTime: st.battleTime, casualties: st.casualties, routing: st.routing,
    winner: st.winner, nan: st.nan, wallMs: Date.now() - tStart,
  });
  console.log(`  ${id}: ${startMen.player}v${startMen.enemy} -> ${st.playerMen}v${st.enemyMen}, cas=${st.casualties}, t=${st.battleTime}s, ${((Date.now() - tStart) / 1000).toFixed(1)}s wall`);
}

// Siege defender route (desktop): start as side b, brief sim, screenshot.
if (!ONLY || ONLY.includes('siege')) {
  let st = await page.evaluate(() => window.__game.startScenario('siege', 'b'));
  assertBattle('siege-defender', st, 'siege');
  await page.evaluate(() => window.__game.setPaused(true));
  st = await simulate(page, 30);
  check('siege-defender: simulate(30s) no NaN', st.nan === false && st.battleTime > 0,
    `t=${st.battleTime}s men=${st.playerMen}v${st.enemyMen} cas=${st.casualties}`);
  await shot(page, 'qa-siege-defender.png');
  scenarioRows.push({ id: 'siege-defender', viewport: '1280x800', endMen: { player: st.playerMen, enemy: st.enemyMen }, battleTime: st.battleTime, casualties: st.casualties, winner: st.winner, nan: st.nan });
}
await page.context().close();

// ============================================================= mobile flow
async function tapCenter(page, selector) {
  const box = await page.evaluate(sel => {
    const el = document.querySelector(sel);
    if (!el) return null;
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
  }, selector);
  if (!box) return null;
  await page.waitForTimeout(250);
  await page.touchscreen.tap(box.x, box.y);
  return box;
}

const cdpSessions = new WeakMap(); // touch state is per CDP session: reuse one
async function cdpTouch(page, type, points) {
  let cdp = cdpSessions.get(page);
  if (!cdp) { cdp = await page.context().newCDPSession(page); cdpSessions.set(page, cdp); }
  await cdp.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: points.map((p, i) => ({ x: p.x, y: p.y, id: i + 1 })),
  });
  return cdp;
}

// --- portrait 390x844: menu, tap-start test battle, tap-select, tap-move,
//     drag-pan, pinch, then siege.
{
  const mob = await newPage('mobile-portrait', { width: 390, height: 844 }, { hasTouch: true, isMobile: true });
  const info = await mob.evaluate(() => ({
    menuVisible: !document.getElementById('menu').classList.contains('hidden'),
    scrollWidth: document.documentElement.scrollWidth,
  }));
  check('mobile portrait menu visible, no horizontal overflow',
    info.menuVisible && info.scrollWidth <= 391, `scrollWidth=${info.scrollWidth}`);
  await shot(mob, 'qa-mobile-menu.png');

  const btn = await tapCenter(mob, '#testBtn');
  await mob.waitForTimeout(900);
  let st = await state(mob);
  check('mobile portrait: tap #testBtn starts test battle', !!btn && st.phase === 'battle',
    `phase=${st.phase} men=${st.playerMen}v${st.enemyMen}`);
  await mob.evaluate(() => window.__game.setPaused(true));
  await shot(mob, 'qa-mobile-test.png');
  const overflow = await mob.evaluate(() => document.documentElement.scrollWidth);
  check('mobile portrait battle: no horizontal overflow', overflow <= 391, `scrollWidth=${overflow}`);

  // Tap-select via unit card (real touchscreen tap).
  const card = await tapCenter(mob, '.unit-card');
  await mob.waitForTimeout(500);
  const sel = await mob.evaluate(() => {
    const p = document.getElementById('selPanel');
    return { visible: !p.classList.contains('hidden'), text: p.textContent.trim().slice(0, 80) };
  });
  check('mobile tap-select: unit card tap selects, selPanel shows', !!card && sel.visible && sel.text.length > 0, sel.text);

  // Tap-move: camera centred on the selected (first player) unit, tap the
  // ground ahead of it on the canvas, then fast-forward and see it move.
  st = await state(mob);
  const unit0 = st.units.find(u => u.side === 'a');
  await mob.evaluate(u => window.__game.setCamera(u.x, u.z, 90), unit0);
  await mob.waitForTimeout(500);
  await mob.touchscreen.tap(195, 330); // upper-centre canvas = ground ahead (north)
  await mob.waitForTimeout(400);
  const selAfterTap = await mob.evaluate(() => !document.getElementById('selPanel').classList.contains('hidden'));
  st = await simulate(mob, 12);
  const unit0After = st.units.find(u => u.side === 'a');
  const moved = Math.hypot(unit0After.x - unit0.x, unit0After.z - unit0.z);
  check('mobile tap-move: canvas tap orders selected unit, it moves',
    selAfterTap && moved > 4,
    `unit ${unit0.name} (${unit0.x},${unit0.z}) -> (${unit0After.x},${unit0After.z}), moved=${moved.toFixed(1)}m in 12 sim-s`);
  await shot(mob, 'qa-mobile-tap-move.png');

  // One-finger drag pan + two-finger pinch via CDP touch events. There is
  // no camera getter in __game, so the observable is that the rendered
  // frame actually changes (screenshot bytes differ). If CDP touch is
  // unavailable, fall back to the debug-API equivalent (setCamera) and say so.
  let pinchNote = 'CDP Input.dispatchTouchEvent two-finger spread; verified by frame change (no camera getter in __game)';
  try {
    const before = await capture(mob);
    await cdpTouch(mob, 'touchStart', [{ x: 150, y: 420 }, { x: 240, y: 420 }]);
    for (let i = 1; i <= 5; i++) {
      await cdpTouch(mob, 'touchMove', [{ x: 150 - i * 12, y: 420 }, { x: 240 + i * 12, y: 420 }]);
      await mob.waitForTimeout(120);
    }
    await cdpTouch(mob, 'touchEnd', []);
    await mob.waitForTimeout(600);
    const after = await capture(mob); writeFileSync(path.join(SHOTS, 'qa-mobile-pinch.png'), after);
    screenshots.push({ file: 'docs/qa/screenshots/qa-mobile-pinch.png', bytes: after.length });
    check('mobile pinch: two-finger spread zooms (frame changes)', !before.equals(after),
      `before=${before.length}B after=${after.length}B; ${pinchNote}`);
  } catch (e) {
    pinchNote = `CDP pinch failed (${e.message.split('\n')[0]}); fell back to __game.setCamera dist change`;
    const before = await capture(mob);
    await mob.evaluate(() => { const s = window.__game.getState(); window.__game.setCamera(s.focus.x, s.focus.z, 55); });
    await mob.waitForTimeout(500);
    const after = await capture(mob); writeFileSync(path.join(SHOTS, 'qa-mobile-pinch.png'), after);
    screenshots.push({ file: 'docs/qa/screenshots/qa-mobile-pinch.png', bytes: after.length });
    check('mobile pinch (debug-API fallback): setCamera zoom changes frame', !before.equals(after), pinchNote);
  }
  console.log(`  pinch method: ${pinchNote}`);

  // Siege on portrait.
  st = await mob.evaluate(() => window.__game.startScenario('siege', 'a'));
  assertBattle('mobile-portrait siege', st, 'siege');
  await mob.evaluate(() => window.__game.setPaused(true));
  st = await simulate(mob, 20);
  check('mobile portrait siege: simulate(20s) no NaN', st.nan === false && st.battleTime > 0,
    `t=${st.battleTime}s men=${st.playerMen}v${st.enemyMen} cas=${st.casualties}`);
  await shot(mob, 'qa-mobile-siege.png');
  await mob.context().close();
}

// --- landscape 844x390: menu, test (tap-start), siege.
{
  const land = await newPage('mobile-landscape', { width: 844, height: 390 }, { hasTouch: true, isMobile: true });
  const info = await land.evaluate(() => ({
    menuVisible: !document.getElementById('menu').classList.contains('hidden'),
    scrollWidth: document.documentElement.scrollWidth,
  }));
  check('mobile landscape menu visible, no horizontal overflow',
    info.menuVisible && info.scrollWidth <= 845, `scrollWidth=${info.scrollWidth}`);
  await shot(land, 'qa-mobile-landscape-menu.png');
  const btn = await tapCenter(land, '#testBtn');
  await land.waitForTimeout(900);
  let st = await state(land);
  check('mobile landscape: tap #testBtn starts test battle', !!btn && st.phase === 'battle',
    `phase=${st.phase} men=${st.playerMen}v${st.enemyMen}`);
  await land.evaluate(() => window.__game.setPaused(true));
  st = await simulate(land, 15);
  check('mobile landscape test: simulate(15s) no NaN', st.nan === false && st.battleTime > 0,
    `t=${st.battleTime}s cas=${st.casualties}`);
  await shot(land, 'qa-mobile-landscape-test.png');
  const overflow = await land.evaluate(() => document.documentElement.scrollWidth);
  check('mobile landscape battle: no horizontal overflow', overflow <= 845, `scrollWidth=${overflow}`);

  st = await land.evaluate(() => window.__game.startScenario('siege', 'a'));
  assertBattle('mobile-landscape siege', st, 'siege');
  await land.evaluate(() => window.__game.setPaused(true));
  st = await simulate(land, 15);
  check('mobile landscape siege: simulate(15s) no NaN', st.nan === false && st.battleTime > 0,
    `t=${st.battleTime}s cas=${st.casualties}`);
  await shot(land, 'qa-mobile-landscape-siege.png');
  await land.context().close();
}

} catch (e) {
  check('qa run completed without exception', false, e.message.split('\n')[0]);
}
// ================================================================= summary
check('zero console/page errors (all pages)', errors.length === 0,
  errors.length ? JSON.stringify(errors.slice(0, 6)) : 'none');
const passed = checks.filter(c => c.ok).length;
const failed = checks.filter(c => !c.ok);
console.log(`\nQA: ${passed}/${checks.length} checks passed, ${failed.length} failed, ` +
  `${screenshots.length} screenshots, ${((Date.now() - t0) / 1000).toFixed(1)}s wall`);
if (fpsReport) console.log(`FPS: game=${fpsReport.gameFps} rAF=${fpsReport.rafFps} (${fpsReport.note})`);
for (const f of failed) console.log(`  FAILED: ${f.name} - ${f.detail}`);
console.log('QA_JSON_SUMMARY');
console.log(JSON.stringify({
  ok: failed.length === 0, passed, failed: failed.length,
  checks, scenarios: scenarioRows, fps: fpsReport, screenshots,
  errors, simSecondsPerScenario: SIM_SECONDS, wallMs: Date.now() - t0,
}, null, 2));

await browser.close();
fwd.kill();
server.close();
process.exit(failed.length ? 1 : 0);
