#!/usr/bin/env node
// Arena QA (lane R): menu card, setup/map-editor overlay, and the four
// preset grounds (flat/hill/woods/wall) loaded instant via the debug
// URL / __game.startArena, simulated, screenshotted to
// docs/screenshots/arena-*.jpg. Asserts 2 units, stats panel, map
// validate/export roundtrip in-page, zero console/page errors.
//
// Run: npm run build && node scripts/qa-arena.mjs
// Harness: same headless-Chrome setup as scripts/qa.mjs (playwright-core
// from ~/workspace/browser-fix, WebGL policy, example.com origin served
// from local dist via route interception). Do not simplify the origin.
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
const SHOTS = path.join(ROOT, 'docs', 'screenshots');
const PORT = Number(process.env.QA_PORT || 4191);
mkdirSync(SHOTS, { recursive: true });
if (!existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/index.html missing - run `npm run build` first');
  process.exit(2);
}
const checks = [], errors = [], shots = [];
const check = (name, ok, detail = '') => {
  checks.push({ name, ok: !!ok, detail: String(detail) });
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name}${detail ? ' - ' + detail : ''}`);
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

const MIME = { '.html': 'text/html', '.js': 'text/javascript',
  '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png' };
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
const fwd = spawn('node', ['forwarder.mjs'],
  { cwd: '/home/hatch/workspace/browser-fix', stdio: 'ignore' });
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

async function newPage(viewport, query = '?quality=low') {
  console.log('newPage', query, new Date().toISOString());
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  page.setDefaultTimeout(60000);
  page.on('console', m => {
    if (m.type() === 'error') errors.push('console: ' + m.text());
  });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await page.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.hostname === 'example.com') {
      try {
        const body = await new Promise((resolve, reject) => {
          http.get({ host: '127.0.0.1', port: PORT,
            path: u.pathname + u.search,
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
  await page.goto('https://example.com/' + query,
    { waitUntil: 'commit', timeout: 120000 });
  console.log('goto done', query, new Date().toISOString());
  let ready = false;
  for (let i = 0; i < 60 && !ready; i++) {
    ready = await page.evaluate(
      () => !!(window.__game && window.__game.startArena)).catch(() => false);
    console.log('ready?', ready, i, new Date().toISOString());
    if (!ready) await sleep(2000);
  }
  check(`page loads (${query})`, ready);
  // Freeze the rAF loop: SwiftShader menu-backdrop frames take tens of
  // seconds under VM contention and starve every evaluate/screenshot.
  // simulate() + snapshot rendering still work while frozen; re-freeze
  // after each simulate (it clears the flag).
  if (ready) await page.evaluate(() => window.__game.setSimming(true))
    .catch(() => {});
  return page;
}
async function shot(page, name) {
  console.log('  shooting', name, new Date().toISOString());
  const file = path.join(SHOTS, name);
  await page.screenshot({ path: file, timeout: 300000,
    type: 'jpeg', quality: 82 });
  shots.push(file);
  console.log(`  shot ${name}`);
}

try {
  // Menu card + setup overlay
  const page = await newPage({ width: 1100, height: 700 });
  await page.waitForTimeout(1200);
  check('arena menu card present',
    await page.evaluate(() => !!document.getElementById('arenaCard')));
  await page.evaluate(() =>
    document.getElementById('arenaCard').scrollIntoView());
  await page.waitForTimeout(400);
  await shot(page, 'arena-menu.jpg');
  await page.click('#arenaSetupBtn');
  await page.waitForTimeout(600);
  const setup = await page.evaluate(() => ({
    visible: !document.getElementById('arenaSetup').classList.contains('hidden'),
    defs: document.getElementById('arenaDefA').options.length,
    json: document.getElementById('arenaMapJson').value.includes('"boe-map"'),
  }));
  check('setup overlay: visible, all defs, map JSON loaded',
    setup.visible && setup.defs >= 100 && setup.json, JSON.stringify(setup));
  await shot(page, 'arena-setup.jpg');
  // Validate + import path in-page (editor roundtrip)
  const mapCheck = await page.evaluate(() => {
    const g = window.__game;
    const json = g.arenaMapJson('woods', 100);
    const v = g.validateMap(json);
    const bad = g.validateMap('{"format":"nope"}');
    return { ok: v.ok, badOk: bad.ok, badErrors: bad.errors.length,
      defs: g.listUnitDefs().length };
  });
  check('map validate in-page (good ok, bad rejected)',
    mapCheck.ok && !mapCheck.badOk && mapCheck.badErrors > 0,
    JSON.stringify(mapCheck));

  // Four preset grounds, instant start + simulate + stats panel
  const presets = [
    ['flat', 'legionary', 'falxman'],
    ['hill', 'housecarl', 'normanKnight'],
    ['woods', 'wallachianArcher', 'janissary'],
    ['wall', 'ladderTeam', 'wallArcher'],
  ];
  for (const [terrain, a, b] of presets) {
    const state = await page.evaluate(async ([terrain, a, b]) => {
      const s = await window.__game.startArena(
        { a, b, terrain, seed: 12345, side: 'ai' });
      window.__game.simulate(12);
      window.__game.setSimming(true);
      return { ...window.__game.arenaState(), phase: s.phase };
    }, [terrain, a, b]);
    check(`arena ${terrain}: 2 units, stats readout`,
      state.units.length === 2 && state.stats.includes('seed=12345'),
      state.units.map(u => `${u.defKey}:${u.men}/${u.initial}`).join(' '));
    // One synchronous render (rAF is frozen) so the canvas shows the
    // arena, not the menu backdrop frame.
    await page.evaluate(() => { window.__game.snapshotPng(); });
    await page.waitForTimeout(300);
    await shot(page, `arena-${terrain}.jpg`);
  }
  // Export current (wall) battle as a map, re-import it as arena ground
  const reimport = await page.evaluate(async () => {
    const json = window.__game.exportMap();
    const v = window.__game.validateMap(json);
    const s = await window.__game.startArena(
      { a: 'knight', b: 'schiltronSpearman', map: json, seed: 7 });
    return { valid: v.ok, errors: v.errors, units: s.units.length,
      map: s.opts.map };
  });
  check('export -> validate -> re-import as arena ground',
    reimport.valid && reimport.units === 2, JSON.stringify(reimport));

  // Debug URL instant arena (fresh page, no clicks)
  const urlPage = await newPage({ width: 1100, height: 700 },
    '?quality=low&arena&a=longbowman&b=frenchKnight1346&terrain=hill&seed=99&ai=1');
  await urlPage.waitForTimeout(2500);
  const urlState = await urlPage.evaluate(() => window.__game.arenaState());
  check('debug URL ?arena starts instant 1v1',
    urlState.active && urlState.units.length === 2
      && urlState.opts.seed === 99,
    JSON.stringify(urlState.opts));
  await urlPage.evaluate(() => { window.__game.snapshotPng(); });
  await shot(urlPage, 'arena-url.jpg');

  // Mobile setup overlay
  const mob = await newPage({ width: 390, height: 844 });
  await mob.waitForTimeout(1000);
  await mob.evaluate(() => window.__game.openArenaSetup());
  await mob.waitForTimeout(600);
  await shot(mob, 'arena-setup-mobile.jpg');
} finally {
  await browser.close().catch(() => {});
  fwd.kill();
  server.close();
}
check('zero console/page errors', errors.length === 0, errors.join(' | '));
const failed = checks.filter(c => !c.ok);
console.log(`QA_ARENA_JSON ${JSON.stringify({ checks: checks.length,
  failed: failed.length, shots })}`);
process.exit(failed.length ? 1 : 0);
