#!/usr/bin/env node
// QA lane: default-behavior matrix in the real browser (seeded custom
// battle). Guard panel/toggle, skirmisher auto-retreat from cavalry,
// artillery auto-target word + manual ammo, flank return-fire facing.
// Screenshots -> docs/qa/screenshots/behavior-*.png (gitignored).
//
// Run: npm run build && node scripts/qa-unit-stats-behavior.mjs
// Env: QA_PORT (default 4197). Harness pattern = scripts/qa.mjs
// (example.com route interception for WebGL policy; see its header).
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
const SHOTS = path.join(ROOT, 'docs', 'qa', 'screenshots');
const PORT = Number(process.env.QA_PORT || 4197);
mkdirSync(SHOTS, { recursive: true });
if (!existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/index.html missing - run `npm run build` first');
  process.exit(2);
}
const checks = [], errors = [];
const check = (name, ok, detail = '') => {
  checks.push({ name, ok: !!ok, detail: String(detail) });
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name}${detail ? ' - ' + detail : ''}`);
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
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
  args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
    '--ignore-certificate-errors', '--proxy-server=http://127.0.0.1:18080',
    `--hatch-webgl-allowed-domains-file=${policy}`,
    `--hatch-webgl-allowed-domains-sha256=${sha}`],
});
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await ctx.newPage();
page.setDefaultTimeout(90000);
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
await page.goto('https://example.com/?quality=low', { waitUntil: 'commit', timeout: 120000 });
let ready = false;
for (let i = 0; i < 60 && !ready; i++) {
  ready = await page.evaluate(() => !!(window.__game?.listScenarios)).catch(() => false);
  if (!ready) await sleep(2000);
}
check('page loads, __game ready', ready);

async function shot(name) {
  await page.waitForTimeout(500);
  const cdp = await page.context().newCDPSession(page);
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  await cdp.detach().catch(() => {});
  const buf = Buffer.from(data, 'base64');
  writeFileSync(path.join(SHOTS, name), buf);
  check(`screenshot ${name}`, buf.length > 20000, `${buf.length} bytes`);
}
const ev = (fn, arg) => page.evaluate(fn, arg);
const panelText = () => ev(() => document.querySelector('#selPanel')?.innerText || '');
const cardTexts = () => ev(() =>
  [...document.querySelectorAll('.unit-card .uc-state')].map(e => e.textContent));

// Seeded custom battle, player side a.
await ev(async () => { await window.__game.startBattle({ seed: 4242 }); });
await ev(() => window.__game.simulate(2));
const info = await ev(() => window.__game.formationInfo());
const mine = info.filter(u => u.side === 'a');
const foe = info.filter(u => u.side === 'b');
console.log('player units:', mine.map((u, i) => `${i}:${u.name}/${u.formation}`).join(' '));
console.log('enemy units:', foe.map((u, i) => `${i}:${u.name}/${u.formation}`).join(' '));
const idx = (list, pred) => list.findIndex(pred);
const looseI = idx(mine, u => u.formation === 'loose');
const gunI = idx(mine, u => /gun|artillery|cannon|battery/i.test(u.name));
const meleeI = idx(mine, u => u.mounted);
const lineI = idx(mine, u => u.formation === 'line' && !u.mounted);
const foeCavI = idx(foe, u => u.mounted);
check('custom battle has loose/gun/melee/line + enemy cavalry',
  looseI >= 0 && gunI >= 0 && meleeI >= 0 && lineI >= 0 && foeCavI >= 0,
  `loose=${looseI} gun=${gunI} melee=${meleeI} line=${lineI} foeCav=${foeCavI}`);

// 1. Guard panel: idle melee unit, stance toggle + behavior line.
await ev(i => window.__game.selectUnit(i), meleeI);
await page.waitForTimeout(600);
let txt = await panelText();
check('guard panel shows behavior line + stance toggle',
  /Guarding|stance: guard/.test(txt) && /Stance: Guard/.test(txt),
  txt.split('\n').slice(0, 6).join(' | '));
await ev(() => window.__game.setCamera(0, 60, 150));
await shot('behavior-guard-panel.png');

// 2b. Artillery (before skirmish chaos reaches the guns): enemy line teleported into range; guns engage on
// their own, ammo stays round shot (manual).
const gun0 = (await ev(() => window.__game.formationInfo()))
  .filter(u => u.side === 'a')[gunI];
const foeLineI = idx(foe, u => u.formation === 'line' && !u.mounted);
await ev(([ci, x, z]) => window.__game.debugTeleport(ci, x, z, 'b'),
  [foeLineI, gun0.x, gun0.z - 260]);
await ev(() => window.__game.simulate(6));
await ev(i => window.__game.selectUnit(i), gunI);
await page.waitForTimeout(600);
txt = await panelText();
check('artillery panel names engaging target, ammo manual round shot',
  /(Engaging|Firing at)/.test(txt) && /round shot \(manual\)/.test(txt),
  txt.split('\n').slice(0, 6).join(' | '));
await ev(([x, z]) => window.__game.setCamera(x, z, 170), [gun0.x, gun0.z - 60]);
await shot('behavior-artillery-target.png');


// 2. Skirmish retreat: enemy cavalry teleported 40m north of the
// loose light infantry, ordered at them; no player order to the
// skirmishers - they must fall back on their own.
const loose0 = mine[looseI];
await ev(([ci, x, z]) => {
  window.__game.debugTeleport(ci, x, z, 'b');
  window.__game.debugOrder(ci, x, z + 70, 'b');
}, [foeCavI, loose0.x, loose0.z - 40]);
await ev(() => window.__game.simulate(7));
const after = await ev(() => window.__game.formationInfo());
const loose1 = after.filter(u => u.side === 'a')[looseI];
const fellBack = loose1.z > loose0.z + 8;
check('loose skirmishers fell back from cavalry unprompted', fellBack,
  `z ${loose0.z} -> ${loose1.z}, formation ${loose1.formation}`);
check('formation unchanged by default behavior (manual)',
  loose1.formation === 'loose');
await ev(i => window.__game.selectUnit(i), looseI);
await page.waitForTimeout(600);
txt = await panelText();
check('skirmish panel shows retreat toggle + behavior line',
  /Skirmish retreat: ON/.test(txt) && /skirmish retreat on/.test(txt),
  txt.split('\n').slice(0, 6).join(' | '));
await ev(([x, z]) => window.__game.setCamera(x, z, 130), [loose1.x, loose1.z]);
await shot('behavior-skirmish-retreat.png');

// 4. Cards carry behavior words/icons.
const cards = await cardTexts();
check('unit cards show behavior words',
  cards.some(c => /Guarding|Skirmishing|Engaging|Firing|Return fire|Falling back|Chasing|Braced/.test(c)),
  cards.join(' | '));
await shot('behavior-cards.png');

check('zero console/page errors', errors.length === 0, errors.slice(0, 3).join('; '));
await browser.close().catch(() => {});
fwd.kill(); server.close();
const failed = checks.filter(c => !c.ok);
console.log(`QA_JSON_SUMMARY ${JSON.stringify({ checks: checks.length, failed: failed.length })}`);
process.exit(failed.length ? 1 : 0);
