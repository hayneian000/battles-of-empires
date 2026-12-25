#!/usr/bin/env node
// Playtest-bug lane R QA: menu dev-text scrub, Targoviste withdraw
// north + no objective ring, Ctrl+A select army, fixed speed/dropdown
// geometry, WebGL-unavailable error panel, staged-waking observer run.
// Run: npm run build && node scripts/qa-playtest-bugs.mjs
// Harness: same headless-Chrome setup as scripts/qa-observer.mjs.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync, mkdirSync, appendFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const SHOTS = path.join(ROOT, 'docs', 'qa', 'screenshots');
const PORT = Number(process.env.QA_PORT || 4231);
mkdirSync(SHOTS, { recursive: true });
if (!existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/index.html missing - run `npm run build` first'); process.exit(2);
}
const checks = [], errors = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
function check(name, ok, detail = '') {
  checks.push({ name, ok: !!ok });
  const line = `[${ok ? 'PASS' : 'FAIL'}] ${name}${detail ? ' - ' + detail : ''}`;
  console.log(line);
  try { appendFileSync('/tmp/qa-playtest-bugs.log', line + '\n'); } catch {}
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
const launchArgs = ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
  '--ignore-certificate-errors', '--proxy-server=http://127.0.0.1:18080',
  `--hatch-webgl-allowed-domains-file=${policy}`,
  `--hatch-webgl-allowed-domains-sha256=${sha}`];
const browser = await chromium.launch({
  executablePath: '/opt/meta-chromium/chrome', args: launchArgs,
});
async function newPage(where, viewport, browserInst = browser) {
  const ctx = await browserInst.newContext({ viewport });
  const page = await ctx.newPage();
  page.setDefaultTimeout(300000);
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
  return page;
}
const shot = async (page, name) => {
  await page.screenshot({ path: path.join(SHOTS, name), timeout: 300000 });
  console.log('shot', name);
};

// --- menu: dev text scrubbed ---
const page = await newPage('menu', { width: 900, height: 600 });
for (let i = 0; i < 60; i++) {
  if (await page.evaluate(() => !!window.__game?.listScenarios).catch(() => false)) break;
  await sleep(2000);
}
const menuText = await page.evaluate(() => document.getElementById('menu').innerText);
for (const dev of ['Test Battle', 'Siege Test', 'work in progress',
  'iteration surface', 'proving ground', 'collision'])
  check(`menu free of "${dev}"`, !menuText.includes(dev));
check('menu shows Field Battle + Fortress Siege',
  menuText.includes('Field Battle') && menuText.includes('Fortress Siege'));
await shot(page, 'playtest-bugs-menu.png');

// --- Targoviste: withdraw north, Ctrl+A, no ring (visual) ---
await page.evaluate(async () => { await window.__game.startScenario('targoviste', 'a', 7); window.__game.simulateSampled(0.1, 10, { quiet: true }); });
await sleep(800);
const sel = await page.evaluate(() => window.__game.selectUnits([6])); // Vlad
check('Vlad selected', sel.some(n => n.includes('Vlad')), sel.join(','));
await sleep(600);
const panelText = await page.evaluate(() => document.getElementById('selPanel').innerText);
check('withdraw button reads north', panelText.includes('Withdraw north'), panelText.split('\n').slice(-3).join(' | '));
check('panel free of AI plan dev text', !panelText.includes('AI plan'));
await shot(page, 'playtest-bugs-targoviste.png');
const z0 = await page.evaluate(() =>
  window.__game.getState().units.find(x => x.name.includes('Vlad')).z);
await page.evaluate(() => window.__game.orderButton('withdraw'));
const dest = await page.evaluate(() => {
  const s = window.__game.simulate(6);
  const u = s.units.find(x => x.name.includes('Vlad'));
  return { z: u.z, destZ: u.destZ, order: u.order };
});
check('withdraw order heads north through exit',
  dest.order === 'move' && dest.z < z0, `z ${z0} -> ${JSON.stringify(dest)}`);
await page.keyboard.press('Control+a');
await sleep(400);
const ctrlA = await page.evaluate(() => ({
  selected: window.__game.selectedNames().length,
  playerUnits: window.__game.getState().playerUnits,
  textSelection: String(window.getSelection() || ''),
}));
check('Ctrl+A selects whole army', ctrlA.selected === ctrlA.playerUnits,
  JSON.stringify(ctrlA));
check('Ctrl+A selects no page text', ctrlA.textSelection === '');

// --- fixed geometry: speed button + formation dropdown (custom battle) ---
await page.evaluate(async () => { await window.__game.startBattle({}); window.__game.simulateSampled(0.1, 10, { quiet: true }); });
await sleep(800);
await page.evaluate(() => window.__game.selectUnits([0]));
await sleep(600);
const geo1 = await page.evaluate(() => {
  const r = id => { const e = document.getElementById(id);
    if (!e) return null; const b = e.getBoundingClientRect();
    return { x: Math.round(b.x), w: Math.round(b.width), h: Math.round(b.height),
      text: e.textContent }; };
  return { speed: r('speedBtn'), clock: r('clock'), form: r('formSelect') };
});
await page.evaluate(() => document.getElementById('speedBtn').click()); // 1x -> 2x
await sleep(300);
await page.evaluate(() => document.getElementById('speedBtn').click()); // 2x -> 3x
await sleep(300);
await page.evaluate(() => document.getElementById('speedBtn').click()); // 3x -> 0.5x
await sleep(300);
const geo2 = await page.evaluate(() => {
  const e = document.getElementById('speedBtn');
  const b = e.getBoundingClientRect();
  return { x: Math.round(b.x), w: Math.round(b.width), text: e.textContent };
});
check('speed button geometry fixed 1x->0.5x',
  geo1.speed.w === geo2.w && geo1.speed.x === geo2.x,
  `${JSON.stringify(geo1.speed)} -> ${JSON.stringify(geo2)}`);
check('formation dropdown present with fixed height',
  !!geo1.form && geo1.form.h >= 38, JSON.stringify(geo1.form));
await shot(page, 'playtest-bugs-hud-geometry.png');

// --- staged waking/hunting: observer Targoviste resolves ---
const obs = await page.evaluate(async () => {
  await window.__game.startScenario('targoviste', 'ai', 7);
  const s = window.__game.simulate(700);
  return { winner: s.winner, battleTime: s.battleTime, alarm: s.alarm,
    objective: s.objective };
});
check('observer Targoviste resolves (existing dawn cap 660)',
  !!obs.winner && obs.battleTime <= 700, JSON.stringify(obs));

// --- WebGL unavailable: error panel, not dead menu ---
const noGl = await chromium.launch({
  executablePath: '/opt/meta-chromium/chrome',
  args: [...launchArgs, '--disable-webgl', '--disable-webgl2'],
});
const glPage = await newPage('webgl', { width: 1100, height: 800 }, noGl);
await sleep(2500);
const glState = await glPage.evaluate(() => ({
  errorVisible: !document.getElementById('webglError').classList.contains('hidden'),
  menuHidden: document.getElementById('menu').classList.contains('hidden'),
  text: document.getElementById('webglError').innerText.slice(0, 80),
}));
check('WebGL error panel shown', glState.errorVisible, glState.text);
check('dead menu hidden', glState.menuHidden);
await shot(glPage, 'playtest-bugs-webgl-error.png');
await noGl.close();

await browser.close();
server.close();
fwd.kill();
const failed = checks.filter(c => !c.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed; ` +
  `${errors.length} console/page errors`);
for (const e of errors.slice(0, 10)) console.log('ERR', e.where, e.text.slice(0, 200));
process.exit(failed.length ? 1 : 0);
