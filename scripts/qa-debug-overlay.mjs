#!/usr/bin/env node
// Lane L QA: debug overlay default-off / ?debug=1 session / pause
// toggle remembered opt-in, diagnostics fields, export JSON, and
// selected-panel no-duplicates, desktop + mobile landscape.
// Run: npm run build && node scripts/qa-debug-overlay.mjs
// Screenshots -> docs/qa/screenshots/debug-overlay-*.png (gitignored).
// Same headless harness as scripts/qa-target-ammo.mjs (browser-fix
// forwarder + WebGL policy, example.com intercepted to local dist).
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync, mkdirSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const SHOTS = path.join(ROOT, 'docs', 'qa', 'screenshots');
const PORT = Number(process.env.QA_PORT || 4213);
mkdirSync(SHOTS, { recursive: true });
if (!existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/index.html missing - run `npm run build` first');
  process.exit(2);
}
const checks = [], errors = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
function check(name, ok, detail = '') {
  checks.push({ name, ok: !!ok });
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name}${detail ? ' - ' + detail : ''}`);
  return !!ok;
}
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

async function newPage(viewport) {
  const ctx = await browser.newContext({ viewport, acceptDownloads: true });
  const page = await ctx.newPage();
  page.setDefaultTimeout(120000);
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.message));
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
  return page;
}

async function goto(page, query) {
  await page.goto(`https://example.com/?quality=low${query}`,
    { waitUntil: 'commit', timeout: 180000 });
  for (let i = 0; i < 90; i++) {
    if (await page.evaluate(() => !!window.__game?.debugOverlay).catch(() => false)) break;
    await sleep(2000);
  }
  await page.evaluate(() => window.__game.freezeRender(true)).catch(() => {});
  await page.waitForTimeout(300);
}

const ev = (page, fn, arg) => page.evaluate(fn, arg);

// Selected panel duplicates: ids, data-act buttons, data-ss stat spans
// must each be unique; panel must carry no debug fields.
const panelProbe = () => {
  const panel = document.getElementById('selPanel');
  const dup = vals => vals.filter((v, i) => vals.indexOf(v) !== i);
  const ids = [...panel.querySelectorAll('[id]')].map(e => e.id);
  const acts = [...panel.querySelectorAll('button[data-act]')].map(e => e.dataset.act);
  const ss = [...panel.querySelectorAll('[data-ss]')].map(e => e.dataset.ss);
  return {
    visible: !panel.classList.contains('hidden'),
    text: panel.innerText.slice(0, 400),
    dupIds: dup(ids), dupActs: dup(acts), dupSs: dup(ss),
    acts, ssCount: ss.length,
    hasDebug: /DEBUG|morale factors|collision\(|visibility visible|seed \d+/.test(panel.innerText),
    overlayCount: document.querySelectorAll('#debugOverlay').length,
    toggleCount: document.querySelectorAll('#debugToggleBtn').length,
    toggleLabel: document.getElementById('debugToggleBtn')?.textContent || '',
    stored: localStorage.getItem('boe-debug-overlay'),
  };
};

async function startAndSelect(page) {
  await ev(page, () => window.__game.startBattle({ seed: 1415, size: 'small' }));
  await ev(page, () => window.__game.freezeRender(true)).catch(() => {});
  await page.waitForTimeout(500);
  // select first player unit, order it far so a live path exists
  const info = await ev(page, () => {
    window.__game.selectUnit(0);
    const st = window.__game.getState();
    const u = st.units.find(x => x.side === 'a');
    window.__game.debugOrder(0, u.x + 40, u.z - 60, 'a');
    window.__game.simulateSampled(2, 2, { quiet: true });
    window.__game.selectUnit(0);
    const snap = window.__game.debugSnapshot();
    return { name: u.name, seed: st.seed, snap };
  });
  await page.waitForTimeout(600); // overlay 250ms refresh tick
  return info;
}

async function shot(page, name) {
  try {
    const p = path.join(SHOTS, name);
    await Promise.race([page.screenshot({ path: p }),
      sleep(120000).then(() => { throw new Error('screenshot timeout'); })]);
    const bytes = statSync(p).size;
    check(`screenshot ${name}`, bytes > 8000, `${bytes} bytes`);
  } catch (e) { check(`screenshot ${name}`, false, String(e.message || e).slice(0, 160)); }
}

const FIELD_WORDS = ['seed', 'fps', 'state', 'order', 'target',
  'morale', 'morale factors', 'path', 'collision', 'visibility'];

async function overlayTextWhen(page, needle) {
  let text = '';
  for (let i = 0; i < 30; i++) {
    text = await ev(page, () =>
      document.getElementById('debugOverlayBody')?.textContent || '');
    if (text.includes(needle)) break;
    await sleep(1000);
  }
  return text;
}

function panelCheck(label, panel, stored) {
  check(`${label}: selected panel visible, no duplicates, no debug fields`,
    panel.visible && !panel.dupIds.length && !panel.dupActs.length
    && !panel.dupSs.length && !panel.hasDebug,
    `acts=${panel.acts.join(',')} dup=${JSON.stringify([panel.dupIds, panel.dupActs, panel.dupSs])}`);
  check(`${label}: exactly one pause toggle, stored=${stored}`,
    panel.toggleCount === 1 && panel.stored === stored,
    `${panel.toggleLabel} stored=${panel.stored}`);
}

async function pauseToggle(page) {
  await ev(page, () => document.getElementById('pauseBtn').click());
  await page.waitForTimeout(400);
  await ev(page, () => document.getElementById('debugToggleBtn').click());
  await page.waitForTimeout(300);
  await ev(page, () => document.getElementById('resumeBtn').click());
  await page.waitForTimeout(300);
}

try {
  // One context, three loads total: plain (default off -> pause-toggle
  // opt-in), plain reload (remembered), ?debug=1 after opt-out
  // (session only). Mobile shots resize the same page.
  const page = await newPage({ width: 1024, height: 640 });

  // 1) Default off: player UI clean.
  await goto(page, '');
  let st = await ev(page, () => window.__game.debugOverlay());
  check('desktop default off', st.enabled === false && st.source === 'default'
    && st.remembered === false && st.togglePresent, JSON.stringify(st));
  let info = await startAndSelect(page);
  let panel = await ev(page, panelProbe);
  panelCheck('desktop off', panel, null);
  check('desktop off: overlay absent from DOM', panel.overlayCount === 0);
  await shot(page, 'debug-overlay-desktop-off.png');

  // 2) Pause toggle = explicit opt-in (remembered), fields + export.
  await pauseToggle(page);
  st = await ev(page, () => window.__game.debugOverlay());
  check('pause toggle on is remembered opt-in',
    st.enabled && st.source === 'pause-toggle' && st.remembered, JSON.stringify(st));
  const overlayText = await overlayTextWhen(page, info.name);
  check('desktop on: overlay fields present',
    FIELD_WORDS.every(w => overlayText.includes(w)),
    overlayText.split('\n').slice(0, 3).join(' | '));
  check('desktop on: overlay shows selected unit + seed',
    overlayText.includes(info.name) && overlayText.includes(`seed ${info.seed}`),
    info.name);
  panel = await ev(page, panelProbe);
  panelCheck('desktop on', panel, '1');
  check('desktop on: exactly one overlay', panel.overlayCount === 1);
  const snap = await ev(page, () => window.__game.debugSnapshot());
  check('snapshot schema + battle seed/fps',
    snap.schema === 'boe-debug-snapshot-v1' && snap.battle.seed === info.seed
    && typeof snap.battle.fps === 'number' && !!snap.battle.perfMs,
    JSON.stringify(snap.battle).slice(0, 200));
  check('snapshot unit diagnostics complete',
    !!snap.unit && !!snap.unit.state && !!snap.unit.order && !!snap.unit.target
    && !!snap.unit.morale?.factors && 'flankThreat' in snap.unit.morale.factors
    && 'terrainMorale' in snap.unit.morale.factors
    && !!snap.unit.path && 'status' in snap.unit.path
    && !!snap.unit.collision && 'contactMen' in snap.unit.collision
    && !!snap.unit.visibility && 'visible' in snap.unit.visibility
    && !!snap.collisionGlobal && !!snap.pathQueue,
    JSON.stringify(snap.unit?.morale?.factors));
  await shot(page, 'debug-overlay-desktop-on.png');
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 60000 }),
    ev(page, () => document.getElementById('debugExportBtn').click()),
  ]);
  const dlPath = path.join(SHOTS, 'debug-overlay-export.json');
  await download.saveAs(dlPath);
  const exported = JSON.parse(readFileSync(dlPath, 'utf8'));
  check('export download JSON fields + filename seed',
    exported.schema === 'boe-debug-snapshot-v1'
    && exported.battle.seed === info.seed && !!exported.unit?.morale?.factors
    && !!exported.unit?.path && !!exported.unit?.collision
    && !!exported.unit?.visibility
    && download.suggestedFilename().includes(`seed${info.seed}`),
    download.suggestedFilename());

  // 3) Plain reload remembers the opt-in; mobile landscape on/off.
  await goto(page, '');
  st = await ev(page, () => window.__game.debugOverlay());
  check('plain reload remembers explicit opt-in',
    st.enabled && st.source === 'remembered', JSON.stringify(st));
  info = await startAndSelect(page);
  await page.setViewportSize({ width: 740, height: 360 });
  await page.waitForTimeout(800);
  const mobileText = await overlayTextWhen(page, info.name);
  check('mobile on: overlay fields present',
    FIELD_WORDS.every(w => mobileText.includes(w))
    && mobileText.includes(info.name));
  panel = await ev(page, panelProbe);
  panelCheck('mobile on', panel, '1');
  await shot(page, 'debug-overlay-mobile-on.png');
  await pauseToggle(page);
  st = await ev(page, () => window.__game.debugOverlay());
  check('pause toggle off clears remembered opt-in',
    !st.enabled && !st.remembered, JSON.stringify(st));
  panel = await ev(page, panelProbe);
  panelCheck('mobile off', panel, null);
  await shot(page, 'debug-overlay-mobile-off.png');

  // 4) ?debug=1 after opt-out: session only, never stored;
  //    ?debug=0 logic is unit-tested (resolveDebugEnabled).
  await goto(page, '&debug=1');
  st = await ev(page, () => window.__game.debugOverlay());
  check('?debug=1 on (url source, not remembered)',
    st.enabled && st.source === 'url' && st.remembered === false,
    JSON.stringify(st));
  await page.context().close();
  check('zero console/page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} finally {
  await browser.close().catch(() => {});
  fwd.kill(); server.close();
}
const failed = checks.filter(c => !c.ok);
console.log(`QA_DEBUG_OVERLAY ${checks.length - failed.length}/${checks.length} pass`);
process.exit(failed.length ? 1 : 0);
