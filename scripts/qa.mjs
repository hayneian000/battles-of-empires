#!/usr/bin/env node
// Real-browser QA for "Battles of Empires" (~/workspace/empire-battle).
//
// Run:  node ~/workspace/empire-battle/scripts/qa.mjs
// Requires: ~/workspace/empire-battle/dist/ built (npm run build).
// Screenshots land in ~/workspace/empire-battle/docs/qa/screenshots/.
// Exit code 0 = all checks passed, 1 = at least one failure.
//
// HOW THE BROWSER PART WORKS (see ~/workspace/browser-fix/README.md):
// Headless Chrome on this VM needs the Hatch WebGL domain policy file + its
// sha256, playwright-core from ~/workspace/browser-fix driving
// /opt/meta-chromium/chrome, and the CONNECT forwarder for proxy auth.
// CRITICAL, verified by probe 2026-12-21: WebGL contexts are NULL on a
// 127.0.0.1 origin (localhost cannot be listed in the policy), but work on
// example.com (policy-listed). So this script serves dist/ itself on
// 127.0.0.1:4188, navigates to https://example.com/ (trailing slash!), and
// intercepts every example.com request, fulfilling it from the local server
// via Node http.get with the original request headers forwarded. The page
// therefore runs with an example.com origin and real WebGL (SwiftShader),
// while every byte comes from the local dist/. No real network traffic to
// example.com happens. Do not "simplify" this to navigating to 127.0.0.1:
// the canvas will be black and Three.js will fail to create a context.
//
// Env overrides (defaults are the real paths; overrides exist for testing
// this script against a stub build):
//   QA_DIST       dist directory to serve
//   QA_SHOTS      screenshot output directory
//   QA_PORT       local static-server port (default 4188)
//   QA_BUDGET_MIN wall-clock budget for the AI-vs-AI resolution runs
//                 (default 25). Runs cut off by the budget are reported
//                 as FAIL/timeout, never silently skipped.

import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SCRIPT_DIR, '..');
const DIST = process.env.QA_DIST || path.join(ROOT, 'dist');
const SHOTS = process.env.QA_SHOTS || path.join(ROOT, 'docs', 'qa', 'screenshots');
const PORT = Number(process.env.QA_PORT || 4188);
const BUDGET_MS = Number(process.env.QA_BUDGET_MIN || 25) * 60_000;
const BROWSER_FIX = '/home/hatch/workspace/browser-fix';
const CHROME = '/opt/meta-chromium/chrome';
const ORIGIN = 'https://example.com'; // policy-listed; see header comment
const EXPECTED_SCENARIOS = ['sarmizegetusa', 'posada', 'rovine', 'targoviste', 'vaslui', 'calugareni', 'plevna'];

// ---------------------------------------------------------------- results
const checks = []; // {name, ok, detail}
const consoleErrors = [];
const externalRequests = [];
const scenarioRows = []; // per-scenario summary table
let fpsReport = null;
let casualtyReport = null;

function check(name, ok, detail = '') {
  checks.push({ name, ok: !!ok, detail });
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name}${detail ? ' - ' + detail : ''}`);
  return !!ok;
}
function info(msg) { console.log(`  .. ${msg}`); }
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const fmt = (n) => (typeof n === 'number' && Number.isFinite(n) ? Math.round(n).toLocaleString('en-US') : String(n));

// ------------------------------------------------------------ PNG analysis
// Minimal PNG decoder (8-bit RGB/RGBA, non-interlaced: what Chromium emits)
// so we can fail loudly on a blank/black canvas instead of trusting file size.
function analyzePng(buf) {
  try {
    if (buf.length < 8 || buf.readUInt32BE(0) !== 0x89504e47) return null;
    let off = 8, w = 0, h = 0, bitDepth = 0, colorType = 0;
    const idat = [];
    while (off < buf.length) {
      const len = buf.readUInt32BE(off);
      const type = buf.toString('ascii', off + 4, off + 8);
      const data = buf.subarray(off + 8, off + 8 + len);
      if (type === 'IHDR') {
        w = data.readUInt32BE(0); h = data.readUInt32BE(4);
        bitDepth = data[8]; colorType = data[9];
        if (data[12] !== 0) return null; // interlaced: bail to fallback
      } else if (type === 'IDAT') idat.push(data);
      else if (type === 'IEND') break;
      off += 12 + len;
    }
    if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) return null;
    const bpp = colorType === 6 ? 4 : 3;
    const raw = inflateSync(Buffer.concat(idat));
    const stride = w * bpp;
    const px = Buffer.alloc(stride * h);
    for (let y = 0; y < h; y++) {
      const filter = raw[y * (stride + 1)];
      const rowIn = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
      const rowOut = px.subarray(y * stride, (y + 1) * stride);
      const prev = y > 0 ? px.subarray((y - 1) * stride, y * stride) : null;
      for (let x = 0; x < stride; x++) {
        const a = x >= bpp ? rowOut[x - bpp] : 0;
        const b = prev ? prev[x] : 0;
        const c = prev && x >= bpp ? prev[x - bpp] : 0;
        let v = rowIn[x];
        if (filter === 1) v = (v + a) & 255;
        else if (filter === 2) v = (v + b) & 255;
        else if (filter === 3) v = (v + ((a + b) >> 1)) & 255;
        else if (filter === 4) {
          const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
          v = (v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
        }
        rowOut[x] = v;
      }
    }
    let sum = 0, sumSq = 0, nearBlack = 0, n = 0;
    const colors = new Set();
    const step = Math.max(1, Math.floor((w * h) / 20000)); // sample ~20k px
    for (let i = 0; i < w * h; i += step) {
      const r = px[i * bpp], g = px[i * bpp + 1], b = px[i * bpp + 2];
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      sum += lum; sumSq += lum * lum; n++;
      if (lum < 12) nearBlack++;
      colors.add((r >> 4) << 8 | (g >> 4) << 4 | (b >> 4));
    }
    const mean = sum / n;
    const stdev = Math.sqrt(Math.max(0, sumSq / n - mean * mean));
    return {
      width: w, height: h, meanLum: +mean.toFixed(1), stdev: +stdev.toFixed(1),
      nearBlackPct: +(100 * nearBlack / n).toFixed(1), distinctColors: colors.size,
      blank: stdev < 2 || nearBlack / n > 0.98 || colors.size < 8,
    };
  } catch { return null; }
}

// ------------------------------------------------------------ static server
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.wasm': 'application/wasm', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.webp': 'image/webp', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8', '.map': 'application/json',
};
function startStaticServer() {
  const server = http.createServer((req, res) => {
    try {
      const u = new URL(req.url, 'http://127.0.0.1');
      let rel = decodeURIComponent(u.pathname);
      if (rel.endsWith('/')) rel += 'index.html';
      const file = path.normalize(path.join(DIST, rel));
      if (!file.startsWith(path.normalize(DIST))) { res.writeHead(403); res.end('forbidden'); return; }
      if (!existsSync(file) || !statSync(file).isFile()) {
        // SPA-style fallback for extensionless paths; real 404 for assets.
        if (!path.extname(rel) && existsSync(path.join(DIST, 'index.html'))) {
          res.writeHead(200, { 'content-type': MIME['.html'] });
          res.end(readFileSync(path.join(DIST, 'index.html')));
        } else { res.writeHead(404); res.end('not found: ' + rel); }
        return;
      }
      res.writeHead(200, {
        'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
        'cache-control': 'no-store',
      });
      res.end(readFileSync(file));
    } catch (e) { res.writeHead(500); res.end(String(e)); }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(PORT, '127.0.0.1', () => resolve(server));
  });
}

// ------------------------------------------------------------ page helpers
function fetchLocal(pathnameAndSearch, headers) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: PORT, path: pathnameAndSearch, headers }, (r) => {
      const chunks = [];
      r.on('data', c => chunks.push(c));
      r.on('end', () => {
        const h = { ...r.headers };
        // Playwright sets its own framing; stale values here hang the page.
        delete h['content-length']; delete h['transfer-encoding']; delete h['connection'];
        resolve({ status: r.statusCode, headers: h, body: Buffer.concat(chunks) });
      });
    }).on('error', reject);
  });
}

async function wirePage(page, label) {
  page.setDefaultTimeout(60_000);
  page.on('console', m => {
    if (m.type() === 'error') consoleErrors.push(`${label}: console: ${m.text()}`);
  });
  page.on('pageerror', e => consoleErrors.push(`${label}: pageerror: ${e.message}`));
  page.on('requestfailed', r => {
    if (r.url().startsWith(ORIGIN)) consoleErrors.push(`${label}: requestfailed: ${r.url()} ${r.failure()?.errorText || ''}`);
  });
  // Intercept everything: example.com is fulfilled from local dist/ (see
  // header). Anything else is let through the proxy forwarder but logged,
  // so a surprise CDN dependency is visible in the report.
  await page.route('**/*', async (route) => {
    const req = route.request();
    let u;
    try { u = new URL(req.url()); } catch { await route.abort().catch(() => {}); return; }
    if (u.hostname === 'example.com') {
      try {
        const res = await fetchLocal(u.pathname + u.search, req.headers());
        if (res.status === 404) consoleErrors.push(`${label}: 404 from dist: ${u.pathname}`);
        await route.fulfill(res);
      } catch (e) {
        consoleErrors.push(`${label}: local fetch failed for ${u.pathname}: ${e.message}`);
        await route.fulfill({ status: 502, body: 'qa proxy error' }).catch(() => {});
      }
    } else if (u.protocol === 'http:' || u.protocol === 'https:') {
      externalRequests.push(`${label}: ${req.url()}`);
      await route.continue().catch(() => {});
    } else {
      await route.continue().catch(() => {});
    }
  });
}

async function loadGame(page, label) {
  await page.goto(ORIGIN + '/', { waitUntil: 'load', timeout: 60_000 });
  // Wait for the debug API; a missing __game is a hard failure with a clear
  // message, not a hang.
  const hasGame = await page.waitForFunction(
    () => !!(window.__game && typeof window.__game.getState === 'function'),
    null, { timeout: 90_000, polling: 500 },
  ).then(() => true).catch(() => false);
  if (!hasGame) {
    check(`${label}: window.__game debug API present`, false,
      'window.__game.getState never appeared within 30s of load');
    return false;
  }
  return true;
}

async function getState(page) {
  try {
    return await page.evaluate(() => {
      try { return window.__game.getState(); } catch (e) { return { __error: String(e) }; }
    });
  } catch (e) { return { __error: String(e) }; }
}

async function callGame(page, fnName, args = []) {
  return page.evaluate(([fn, a]) => {
    const g = window.__game;
    if (!g || typeof g[fn] !== 'function') return { __missing: fn };
    try {
      const r = g[fn](...a);
      // Only return JSON-safe values across the boundary.
      return r === undefined ? { __ok: true } : JSON.parse(JSON.stringify(r ?? null));
    } catch (e) { return { __error: String(e && e.message || e) }; }
  }, [fnName, args]);
}

const isBattlePhase = (s) => !!s && !s.__error && typeof s.phase === 'string'
  && !/setup|menu|title|briefing/i.test(s.phase);
const menTotal = (s) => (Number(s?.playerMen) || 0) + (Number(s?.enemyMen) || 0);
const unitsTotal = (s) => (Number(s?.playerUnits) || 0) + (Number(s?.enemyUnits) || 0);
function routingCount(s) {
  const r = s?.routing;
  if (typeof r === 'number') return r;
  if (typeof r === 'boolean') return r ? 1 : 0;
  if (Array.isArray(r)) return r.length;
  return 0;
}
function focusPoint(s) {
  if (!s) return null;
  for (const k of ['focus', 'focusPoint', 'cameraFocus', 'actionPoint', 'combatFocus', 'center']) {
    const v = s[k];
    if (Array.isArray(v) && v.length >= 2 && v.every(Number.isFinite)) return { x: v[0], z: v[1] };
    if (v && Number.isFinite(v.x) && Number.isFinite(v.z)) return { x: v.x, z: v.z };
    if (v && Number.isFinite(v.x) && Number.isFinite(v.y)) return { x: v.x, z: v.y };
  }
  if (Number.isFinite(s.focusX) && Number.isFinite(s.focusZ)) return { x: s.focusX, z: s.focusZ };
  return null;
}

async function shot(page, name, { blankCheck = true } = {}) {
  const file = path.join(SHOTS, name);
  const buf = await page.screenshot({ path: file, fullPage: false });
  const stats = analyzePng(buf);
  const detail = stats
    ? `${file} (${Math.round(buf.length / 1024)} KB, meanLum=${stats.meanLum}, stdev=${stats.stdev}, nearBlack=${stats.nearBlackPct}%, colors=${stats.distinctColors})`
    : `${file} (${Math.round(buf.length / 1024)} KB, PNG analysis unavailable)`;
  if (blankCheck) {
    const ok = stats ? !stats.blank : buf.length > 20_000;
    check(`screenshot ${name} not blank/black`, ok, detail);
  } else {
    info(`screenshot ${name}: ${detail}`);
  }
  return { file, stats };
}

async function waitBattle(page, label, timeoutMs = 30_000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const s = await getState(page);
    if (isBattlePhase(s) && menTotal(s) > 0) return s;
    await sleep(300);
  }
  const s = await getState(page);
  check(`${label}: battle phase reached`, false,
    `phase=${JSON.stringify(s?.phase)} playerMen=${s?.playerMen} enemyMen=${s?.enemyMen}`);
  return s;
}

// Advance the sim in chunks, polling state. Returns final state plus the
// sim-seconds actually advanced and whether routing was ever observed.
// stopWhen(state) -> true ends early (e.g. winner declared).
async function simulateChunks(page, totalSeconds, { chunk = 20, label = 'sim', stopWhen = null, deadline = Infinity } = {}) {
  let advanced = 0, routedEver = false, s = await getState(page);
  while (advanced < totalSeconds) {
    if (stopWhen && stopWhen(s)) break;
    if (Date.now() > deadline) return { state: s, advanced, routedEver, budgetCut: true };
    const step = Math.min(chunk, totalSeconds - advanced);
    const t0 = Date.now();
    const r = await callGame(page, 'simulate', [step]);
    if (r && (r.__missing || r.__error)) {
      check(`${label}: __game.simulate works`, false, JSON.stringify(r));
      break;
    }
    advanced += step;
    s = await getState(page);
    if (routingCount(s) > 0 || s?.routedEver === true) routedEver = true;
    if (s?.nan === true) { check(`${label}: nan===false during simulate`, false, `nan reported at +${advanced}s`); break; }
    info(`${label}: +${advanced}s sim (chunk took ${((Date.now() - t0) / 1000).toFixed(1)}s real) men=${fmt(s?.playerMen)}v${fmt(s?.enemyMen)} phase=${s?.phase} winner=${JSON.stringify(s?.winner ?? null)}`);
  }
  return { state: s, advanced, routedEver, budgetCut: false };
}

async function findStartButton(page) {
  const byId = page.locator('#startBtn');
  if (await byId.count() > 0) return byId.first();
  const byText = page.locator('button', { hasText: /start/i });
  if (await byText.count() > 0) return byText.first();
  return null;
}

// ------------------------------------------------------------------- main
async function main() {
  console.log('=== Battles of Empires - real-browser QA ===');
  console.log(`dist: ${DIST}\nscreenshots: ${SHOTS}\nlocal server: 127.0.0.1:${PORT} (page origin ${ORIGIN} via route interception)`);

  if (!existsSync(path.join(DIST, 'index.html'))) {
    check('dist built', false, `${path.join(DIST, 'index.html')} missing - run: cd ${ROOT} && npm run build`);
    return finish(null, null, null);
  }
  mkdirSync(SHOTS, { recursive: true });

  let chromium;
  try {
    ({ chromium } = createRequire(path.join(BROWSER_FIX, 'package.json'))('playwright-core'));
  } catch (e) {
    check('playwright-core loadable from browser-fix', false, String(e.message || e));
    return finish(null, null, null);
  }
  const policy = path.join(BROWSER_FIX, 'policy.txt');
  if (!existsSync(policy) || !existsSync(CHROME)) {
    check('browser-fix policy + chrome present', false, `policy=${policy} chrome=${CHROME}`);
    return finish(null, null, null);
  }
  const sha = createHash('sha256').update(readFileSync(policy)).digest('hex');

  const server = await startStaticServer().catch(e => {
    check('static server starts', false, `port ${PORT}: ${e.message} (set QA_PORT to change)`);
    return null;
  });
  if (!server) return finish(null, null, null);

  // CONNECT forwarder for proxy auth (only needed if the page makes a real
  // external request; harmless if one is already running on 18080).
  const fwd = spawn('node', ['forwarder.mjs'], { cwd: BROWSER_FIX, stdio: 'ignore' });
  await sleep(800);

  const browser = await chromium.launch({
    executablePath: CHROME,
    args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
      '--ignore-certificate-errors',
      '--disable-features=PrivateNetworkAccessSendPreflights,PrivateNetworkAccessRespectPreflightResults',
      '--proxy-server=http://127.0.0.1:18080',
      `--hatch-webgl-allowed-domains-file=${policy}`,
      `--hatch-webgl-allowed-domains-sha256=${sha}`],
  });

  const aiDeadline = Date.now() + BUDGET_MS;
  try {
    await desktopFlow(browser, aiDeadline);
    await mobileFlow(browser);
  } catch (e) {
    check('QA script completed without crashing', false, String(e.stack || e));
  } finally {
    await browser.close().catch(() => {});
    fwd.kill();
    server.close();
  }
  return finish();
}

async function desktopFlow(browser, aiDeadline) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await wirePage(page, 'desktop');
  if (!await loadGame(page, 'desktop')) { await ctx.close(); return; }
  await page.waitForTimeout(1200);

  // --- API surface -------------------------------------------------------
  const api = await page.evaluate(() => {
    const g = window.__game || {};
    const names = ['getState', 'simulate', 'selectUnit', 'orderMove', 'setCamera',
      'setCameraTopDown', 'forceVolley', 'startBattle', 'listScenarios',
      'startScenario', 'openBriefing'];
    return Object.fromEntries(names.map(n => [n, typeof g[n] === 'function']));
  });
  const missing = Object.entries(api).filter(([, v]) => !v).map(([k]) => k);
  check('debug API surface complete', missing.length === 0,
    missing.length ? `missing: ${missing.join(', ')}` : Object.keys(api).join(', '));

  // --- WebGL actually works on this origin -------------------------------
  const gl = await page.evaluate(() => {
    const c = document.createElement('canvas');
    const g = c.getContext('webgl2') || c.getContext('webgl');
    if (!g) return { ok: false };
    const ext = g.getExtension('WEBGL_debug_renderer_info');
    return {
      ok: true,
      renderer: ext ? g.getParameter(ext.UNMASKED_RENDERER_WEBGL) : String(g.getParameter(g.RENDERER)),
      version: g.getParameter(g.VERSION),
      gameCanvases: [...document.querySelectorAll('canvas')].map(cv => `${cv.width}x${cv.height}`),
    };
  });
  check('WebGL context available (canvas not black by construction)', gl.ok,
    gl.ok ? `${gl.version}, ${gl.renderer}, game canvases: ${gl.gameCanvases.join(' ') || 'none yet'}`
          : 'getContext returned null - policy/origin problem, see script header');

  // --- Menu / setup screen -------------------------------------------------
  const menuState = await getState(page);
  info(`menu state: phase=${JSON.stringify(menuState?.phase)} scenario=${JSON.stringify(menuState?.scenario ?? null)}`);
  await shot(page, 'setup.png', { blankCheck: false });

  const scenariosRes = await callGame(page, 'listScenarios');
  const scenarioIds = Array.isArray(scenariosRes) ? scenariosRes.map(String) : [];
  const missingScenarios = EXPECTED_SCENARIOS.filter(id => !scenarioIds.includes(id));
  check('listScenarios returns the 7 historical scenarios', missingScenarios.length === 0,
    `got [${scenarioIds.join(', ')}]${missingScenarios.length ? ' missing: ' + missingScenarios.join(', ') : ''}`);

  // --- Briefing screen (Vaslui) --------------------------------------------
  if (api.openBriefing) {
    const r = await callGame(page, 'openBriefing', ['vaslui']);
    info(`openBriefing('vaslui') -> ${JSON.stringify(r)}`);
    await page.waitForTimeout(1000);
    const bs = await getState(page);
    info(`briefing state: phase=${JSON.stringify(bs?.phase)} scenario=${JSON.stringify(bs?.scenario ?? null)} objective=${JSON.stringify(bs?.objective ?? null)}`);
    await shot(page, 'briefing-vaslui.png', { blankCheck: false });
    // Back to a clean menu for the custom-battle click-through.
    await loadGame(page, 'desktop-reload');
    await page.waitForTimeout(800);
  } else {
    check('briefing-vaslui.png captured', false, '__game.openBriefing missing');
  }

  // --- Custom battle click-through -----------------------------------------
  const startBtn = await findStartButton(page);
  if (!check('Start Battle button present (#startBtn or Start button)', !!startBtn)) {
    await ctx.close(); return;
  }
  await startBtn.scrollIntoViewIfNeeded().catch(() => {});
  await startBtn.click();
  let s = await waitBattle(page, 'custom battle');
  await page.waitForTimeout(2000); // let frames render, fps settle
  s = await getState(page);
  const initialMen = menTotal(s);
  info(`custom battle start: phase=${s?.phase} men=${fmt(s?.playerMen)}v${fmt(s?.enemyMen)} units=${s?.playerUnits}v${s?.enemyUnits} fps=${s?.fps}`);
  check('custom battle men finite and > 0',
    Number.isFinite(s?.playerMen) && Number.isFinite(s?.enemyMen) && s.playerMen > 0 && s.enemyMen > 0 && s.nan === false,
    `playerMen=${s?.playerMen} enemyMen=${s?.enemyMen} nan=${s?.nan}`);
  await shot(page, 'battle-overview.png');

  // FPS sampling over real time (SwiftShader: expect low, report honestly).
  const fpsSamples = [];
  for (let i = 0; i < 4; i++) { await page.waitForTimeout(700); const st = await getState(page); if (Number.isFinite(st?.fps)) fpsSamples.push(st.fps); }
  fpsReport = fpsSamples.length ? Math.max(...fpsSamples) : null;
  info(`fps samples: ${fpsSamples.join(', ') || 'none reported'}`);

  // Select via API, then via a real click on a unit card if present.
  const sel = await callGame(page, 'selectUnit', [0]);
  info(`selectUnit(0) -> ${JSON.stringify(sel)}`);
  const cards = page.locator('.unit-card');
  const cardCount = await cards.count().catch(() => 0);
  if (cardCount > 0) {
    await cards.first().click().catch(e => info(`unit-card click failed: ${e.message}`));
    info(`clicked .unit-card (of ${cardCount})`);
    await page.waitForTimeout(400);
  } else {
    info('no .unit-card elements present (skipping card click)');
  }

  // Order a move (toward focus point if exposed, else map centre 0,0).
  const focus0 = focusPoint(await getState(page));
  const moveTarget = focus0 || { x: 0, z: 0 };
  const mv = await callGame(page, 'orderMove', [moveTarget.x, moveTarget.z]);
  info(`orderMove(${moveTarget.x}, ${moveTarget.z}) -> ${JSON.stringify(mv)}`);

  const after20 = await simulateChunks(page, 20, { chunk: 5, label: 'custom click-through' });
  s = after20.state;
  check('after select+move+simulate(20s): men finite > 0, nan===false',
    Number.isFinite(s?.playerMen) && Number.isFinite(s?.enemyMen) && s.playerMen > 0 && s.enemyMen > 0 && s.nan === false,
    `playerMen=${fmt(s?.playerMen)} enemyMen=${fmt(s?.enemyMen)} nan=${s?.nan}`);

  // --- Combat: force/observe up to 240 sim-seconds total -------------------
  let simTotal = 20;
  let casualties = initialMen - menTotal(s);
  if (casualties <= 0) {
    const fv = await callGame(page, 'forceVolley');
    info(`forceVolley() -> ${JSON.stringify(fv)}`);
  }
  while (casualties <= 0 && simTotal < 240 && !s?.winner) {
    const r = await simulateChunks(page, Math.min(20, 240 - simTotal),
      { chunk: 10, label: 'custom combat', stopWhen: st => !!st?.winner });
    simTotal += r.advanced;
    s = r.state;
    casualties = initialMen - menTotal(s);
    if (casualties <= 0 && simTotal % 60 === 0) {
      const fv = await callGame(page, 'forceVolley');
      info(`forceVolley() at ${simTotal}s -> ${JSON.stringify(fv)}`);
    }
  }
  casualtyReport = { initialMen, menNow: menTotal(s), casualties, simSeconds: simTotal };
  check('custom battle: casualties > 0 within 240 sim-seconds', casualties > 0,
    casualties > 0
      ? `${fmt(casualties)} casualties by ${simTotal}s (${fmt(initialMen)} -> ${fmt(menTotal(s))} men)`
      : `NO casualties after ${simTotal} sim-seconds (${fmt(initialMen)} men still standing) - units never engaged or fire does no damage`);

  // Close-up volley shot: camera near the action, close enough to judge
  // soldier readability.
  const focus = focusPoint(s);
  if (focus) {
    await callGame(page, 'setCamera', [focus.x, focus.z, 32]);
    info(`setCamera(${focus.x}, ${focus.z}, 32) for volley close-up`);
  } else {
    info('getState exposes no focus point; volley.png uses default camera framing');
  }
  await page.waitForTimeout(1200);
  await shot(page, 'volley.png');

  // Artillery: more sim + another forced exchange, best effort; the shot
  // must show the battlefield, not a menu.
  await callGame(page, 'forceVolley');
  const art = await simulateChunks(page, 30, { chunk: 10, label: 'custom artillery', stopWhen: st => !!st?.winner });
  s = art.state;
  check('artillery shot taken in battle phase (not a menu)', isBattlePhase(s) || !!s?.winner,
    `phase=${s?.phase} winner=${JSON.stringify(s?.winner ?? null)}`);
  await page.waitForTimeout(1000);
  await shot(page, 'artillery.png');

  // --- Per-scenario: top-down, 30s smoke, close-up for Vaslui --------------
  const idsToRun = scenarioIds.length ? scenarioIds : EXPECTED_SCENARIOS;
  for (const id of idsToRun) {
    const row = { id, objective: null, startMen: null, menAfter30: null, winner: null, objectiveDone: null, resolveSimSeconds: null, routed: null, result: 'not run' };
    scenarioRows.push(row);
    const r = await callGame(page, 'startScenario', [id, 'a']);
    if (r && (r.__missing || r.__error)) {
      check(`scenario ${id}: startScenario('${id}','a')`, false, JSON.stringify(r));
      row.result = 'FAIL start';
      continue;
    }
    s = await waitBattle(page, `scenario ${id}`);
    await page.waitForTimeout(1200);
    s = await getState(page);
    row.objective = typeof s?.objective === 'string' ? s.objective : null;
    row.startMen = menTotal(s);
    info(`scenario ${id}: phase=${s?.phase} men=${fmt(s?.playerMen)}v${fmt(s?.enemyMen)} units=${s?.playerUnits}v${s?.enemyUnits} objective=${JSON.stringify(row.objective)}`);

    if (api.setCameraTopDown) {
      await callGame(page, 'setCameraTopDown');
      await page.waitForTimeout(900);
    } else {
      check(`scenario ${id}: setCameraTopDown available`, false, '__game.setCameraTopDown missing');
    }
    await shot(page, `topdown-${id}.png`);

    const smoke = await simulateChunks(page, 30, { chunk: 10, label: `scenario ${id} smoke`, stopWhen: st => !!st?.winner });
    s = smoke.state;
    row.menAfter30 = menTotal(s);
    check(`scenario ${id}: 30s smoke, nan===false and units present`,
      s?.nan === false && unitsTotal(s) > 0 && menTotal(s) > 0,
      `men ${fmt(row.startMen)} -> ${fmt(row.menAfter30)}, units=${s?.playerUnits}v${s?.enemyUnits}, nan=${s?.nan}, winner=${JSON.stringify(s?.winner ?? null)}`);
    await page.waitForTimeout(800);
    await shot(page, `scenario-${id}.png`);

    if (id === 'vaslui') {
      const f = focusPoint(s);
      if (f) await callGame(page, 'setCamera', [f.x, f.z, 32]);
      else info('vaslui close-up: no focus point exposed, using current framing');
      await page.waitForTimeout(1000);
      await shot(page, 'close-vaslui.png');
    }
  }

  // --- Per-scenario AI-vs-AI resolution (up to 900 sim-seconds each) -------
  for (const row of scenarioRows) {
    const id = row.id;
    const r = await callGame(page, 'startScenario', [id, 'ai']);
    if (r && (r.__missing || r.__error)) {
      check(`scenario ${id} AI-vs-AI: startScenario('${id}','ai')`, false, JSON.stringify(r));
      row.result = 'FAIL start (ai)';
      continue;
    }
    await waitBattle(page, `scenario ${id} ai`);
    const run = await simulateChunks(page, 900, {
      chunk: 20, label: `scenario ${id} ai-vs-ai`, deadline: aiDeadline,
      stopWhen: st => !!st?.winner || st?.objectiveDone === true,
    });
    s = run.state;
    row.winner = s?.winner ?? null;
    row.objectiveDone = s?.objectiveDone ?? null;
    row.resolveSimSeconds = run.advanced;
    row.routed = run.routedEver;
    const resolved = !!row.winner || row.objectiveDone === true;
    row.result = resolved ? 'PASS' : (run.budgetCut ? 'FAIL wall-clock budget' : 'FAIL timeout 900s');
    check(`scenario ${id} AI-vs-AI resolves within 900 sim-seconds`,
      resolved && s?.nan === false,
      resolved
        ? `winner=${JSON.stringify(row.winner)} objectiveDone=${row.objectiveDone} at ${run.advanced}s, men left ${fmt(s?.playerMen)}v${fmt(s?.enemyMen)}, routed=${run.routedEver}, nan=${s?.nan}`
        : run.budgetCut
          ? `cut off by QA wall-clock budget after ${run.advanced}s sim, winner=${JSON.stringify(row.winner)}, men ${fmt(s?.playerMen)}v${fmt(s?.enemyMen)}`
          : `no winner/objective after 900s sim, men ${fmt(s?.playerMen)}v${fmt(s?.enemyMen)}, nan=${s?.nan}`);
  }

  // --- Custom battle AI-vs-AI smoke (startBattle aiVsAi) --------------------
  await loadGame(page, 'desktop-custom-ai');
  await page.waitForTimeout(600);
  const sb = await callGame(page, 'startBattle',
    [{ difficulty: 'normal', size: 'standard', terrain: 0, aiVsAi: true }]);
  if (sb && (sb.__missing || sb.__error)) {
    check('custom AI-vs-AI: startBattle({aiVsAi:true})', false, JSON.stringify(sb));
  } else {
    await waitBattle(page, 'custom ai-vs-ai');
    const run = await simulateChunks(page, 900, {
      chunk: 20, label: 'custom ai-vs-ai', deadline: aiDeadline,
      stopWhen: st => !!st?.winner,
    });
    s = run.state;
    check('custom AI-vs-AI: winner declared within 900 sim-seconds, nan===false',
      !!s?.winner && s?.nan === false,
      `winner=${JSON.stringify(s?.winner ?? null)} at ${run.advanced}s sim, men left ${fmt(s?.playerMen)}v${fmt(s?.enemyMen)}, routed=${run.routedEver}, nan=${s?.nan}${run.budgetCut ? ' (cut off by QA wall-clock budget)' : ''}`);
  }

  await ctx.close();
}

async function mobileFlow(browser) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  });
  const page = await ctx.newPage();
  await wirePage(page, 'mobile');
  if (!await loadGame(page, 'mobile')) { await ctx.close(); return; }
  await page.waitForTimeout(1000);

  const startBtn = await findStartButton(page);
  let tappable = false, tapDetail = 'start button not found';
  if (startBtn) {
    await startBtn.scrollIntoViewIfNeeded().catch(() => {});
    const box = await startBtn.boundingBox().catch(() => null);
    if (box) {
      tapDetail = `button box x=${Math.round(box.x)} y=${Math.round(box.y)} w=${Math.round(box.width)} h=${Math.round(box.height)}`;
      const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
      if (cx >= 0 && cx <= 390 && cy >= 0 && cy <= 844) {
        await page.touchscreen.tap(cx, cy);
        tappable = true;
      } else {
        tapDetail += ' (centre outside 390x844 viewport)';
      }
    } else tapDetail = 'start button has no bounding box (not visible)';
  }
  const s = tappable ? await waitBattle(page, 'mobile battle') : await getState(page);
  check('mobile: start button tappable and battle starts',
    tappable && isBattlePhase(s) && menTotal(s) > 0,
    `${tapDetail}; phase=${s?.phase} men=${fmt(s?.playerMen)}v${fmt(s?.enemyMen)}`);
  await page.waitForTimeout(1500);
  const overflow = await page.evaluate(() => ({
    doc: document.documentElement.scrollWidth,
    body: document.body ? document.body.scrollWidth : null,
    inner: window.innerWidth,
  }));
  check('mobile: no horizontal overflow (scrollWidth <= 391)',
    overflow.doc <= 391 && (overflow.body === null || overflow.body <= 391),
    JSON.stringify(overflow));
  await shot(page, 'mobile.png');
  await ctx.close();
}

// ---------------------------------------------------------------- summary
function finish() {
  console.log('\n=== QA SUMMARY ===');
  if (scenarioRows.length) {
    console.log('Per-scenario results:');
    console.log('  scenario        men@start  men@30s  winner        objectiveDone  resolve@s  routed  result');
    for (const r of scenarioRows) {
      console.log('  ' + [
        String(r.id).padEnd(15),
        String(r.startMen === null ? '-' : fmt(r.startMen)).padStart(9),
        String(r.menAfter30 === null ? '-' : fmt(r.menAfter30)).padStart(8),
        String(r.winner ?? '-').padEnd(13),
        String(r.objectiveDone ?? '-').padEnd(14),
        String(r.resolveSimSeconds ?? '-').padStart(9),
        String(r.routed ?? '-').padEnd(7),
        r.result,
      ].join(' '));
      if (r.objective) console.log(`    objective: ${r.objective}`);
    }
  }
  if (casualtyReport) {
    console.log(`Custom battle casualties: ${fmt(casualtyReport.casualties)} (${fmt(casualtyReport.initialMen)} -> ${fmt(casualtyReport.menNow)} men in ${casualtyReport.simSeconds} sim-seconds)`);
  }
  console.log(`FPS (custom battle, SwiftShader software rendering): ${fpsReport === null ? 'not reported' : fpsReport}`);
  console.log(`Screenshots: ${SHOTS}/ (setup, briefing-vaslui, battle-overview, volley, artillery, topdown-<id>, scenario-<id>, close-vaslui, mobile)`);
  console.log(`Console/page errors: ${consoleErrors.length}`);
  for (const e of consoleErrors.slice(0, 30)) console.log(`  ERROR ${e}`);
  if (consoleErrors.length > 30) console.log(`  ... and ${consoleErrors.length - 30} more`);
  if (externalRequests.length) {
    console.log(`External (non-dist) requests let through proxy: ${externalRequests.length}`);
    for (const r of [...new Set(externalRequests)].slice(0, 10)) console.log(`  EXT ${r}`);
  }
  const failed = checks.filter(c => !c.ok);
  console.log(`Checks: ${checks.length - failed.length}/${checks.length} passed`);
  for (const f of failed) console.log(`  FAILED: ${f.name}${f.detail ? ' - ' + f.detail : ''}`);
  const pass = failed.length === 0 && consoleErrors.length === 0;
  console.log(pass ? 'RESULT: PASS' : 'RESULT: FAIL');
  process.exitCode = pass ? 0 : 1;
}

main().catch(e => {
  console.error('QA script crashed:', e);
  process.exitCode = 1;
});
