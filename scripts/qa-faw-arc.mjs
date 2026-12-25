#!/usr/bin/env node
// FAW arc QA (Ian: fire-at-will twisted the whole formation to face
// its target). Staged custom battle, real browser:
//  1. Player musket line idle, enemy on its east flank inside range:
//     FAW holds - anchor unchanged, no volley (ammo unchanged),
//     panel word 'Holding fire - out of arc', screenshot.
//  2. Explicit attack order on that enemy: formation turns to face
//     it and fires (ammo drops), screenshot.
//  3. Player artillery idle, enemy east outside traverse arc: guns
//     hold (ammo unchanged, out-of-arc word), screenshot; explicit
//     attack re-lays the battery and it fires.
// Run: npm run build && QA_PORT=4297 node scripts/qa-faw-arc.mjs
// Output: docs/qa/screenshots/faw-arc-*.jpg (gitignored), checks to stdout.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const SHOTS = path.join(ROOT, 'docs', 'qa', 'screenshots');
const PORT = Number(process.env.QA_PORT || 4297);
mkdirSync(SHOTS, { recursive: true });
if (!existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/index.html missing - run `npm run build` first');
  process.exit(2);
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const checks = [], errors = [];
function check(name, ok, detail = '') {
  checks.push({ name, ok: !!ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' - ' + detail : ''}`);
}
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm' };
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
const page = await browser.newPage({ viewport: { width: 800, height: 500 } });
page.setDefaultTimeout(300000);
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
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
for (let i = 0; i < 120 && !ready; i++) {
  ready = await Promise.race([
    page.evaluate(() => !!(window.__game && window.__game.listScenarios)).catch(() => false),
    sleep(15000).then(() => false),
  ]);
  if (i % 10 === 0) console.log(`waiting for __game (${i}) ready=${ready}`);
  if (!ready) await sleep(2000);
}
check('page loads, window.__game ready', ready);
if (!ready) { await browser.close(); server.close(); fwd.kill(); process.exit(1); }
await page.evaluate(() => {
  window.requestAnimationFrame = cb => setTimeout(() => cb(performance.now()), 600000);
  const orig = HTMLCanvasElement.prototype.toDataURL;
  HTMLCanvasElement.prototype.toDataURL = function (type, quality) {
    if (type === 'image/png') return orig.call(this, 'image/jpeg', 0.9);
    return orig.call(this, type, quality);
  };
});
await sleep(500);

async function shoot(label, x, z, distM = 150) {
  const dataUrl = await page.evaluate(([cx, cz, d]) => {
    window.__game.setCamera(cx, cz, d);
    return window.__game.snapshotPng();
  }, [x, z, distM]);
  const buf = Buffer.from(dataUrl.split(',')[1], 'base64');
  const file = path.join(SHOTS, `faw-arc-${label}.jpg`);
  writeFileSync(file, buf);
  console.log(`shot ${label}: ${path.relative(ROOT, file)} ${buf.length}B`);
}

// Stage: everyone far away except hero (player, at hx,hz facing
// north as spawned) and one enemy due east of the hero, hold-fire
// so its AI plan cannot shoot the hero during the FAW window.
async function stage(heroKind, hx, hz, ex, ez) {
  return page.evaluate(([kind, hx2, hz2, ex2, ez2]) => {
    const g = window.__game;
    const modes = g.unitModes();
    const heroIdx = modes.findIndex(u => kind === 'artillery'
      ? u.artillery : (u.missile && !u.artillery));
    const st = g.getState();
    const foes = st.units.filter(u => u.side === 'b' && u.state !== 'destroyed');
    const foeIdx = 0;
    modes.forEach((u, i) => g.debugTeleport(i, -190 + (i % 6) * 8, 155, 'a'));
    foes.forEach((u, i) => g.debugTeleport(i, 190 - (i % 6) * 8, -155, 'b'));
    g.debugTeleport(heroIdx, hx2, hz2, 'a');
    g.debugTeleport(foeIdx, ex2, ez2, 'b');
    g.debugSetFireAtWill(foeIdx, false, 'b');
    g.selectUnit(heroIdx);
    const hero = g.unitModes()[heroIdx];
    return { heroIdx, foeIdx, hero, foeName: foes[foeIdx].name };
  }, [heroKind, hx, hz, ex, ez]);
}
const heroState = idx => page.evaluate(i => {
  const g = window.__game;
  g.selectUnit(i);
  return { hero: g.unitModes()[i],
           panel: document.body.innerText.slice(0, 4000) };
}, idx);

// ---- 1+2: musket line, flank enemy
await page.evaluate(() => window.__game.startBattle(
  { difficulty: 'normal', size: 'standard', terrain: 0, seed: 4242 }));
await sleep(300);
let s = await stage('musket', 0, 40, 80, 40);
console.log('stage musket:', JSON.stringify(s));
check('musket hero staged', !!s.hero.missile, s.hero.name);
await page.evaluate(() => window.__game.simulate(8));
let after = await heroState(s.heroIdx);
console.log('after FAW 8s:', JSON.stringify(after.hero));
check('FAW flank: anchor unchanged',
  after.hero.x === 0 && after.hero.z === 40,
  `at (${after.hero.x},${after.hero.z})`);
check('FAW flank: no volley (ammo unchanged)',
  after.hero.ammo === s.hero.ammo, `ammo ${s.hero.ammo} -> ${after.hero.ammo}`);
check('FAW flank: still idle (no auto-turn order)',
  after.hero.order === 'idle', after.hero.order);
check('FAW flank: out-of-arc state word',
  /out of arc/.test(after.panel),
  (after.panel.match(/[^\n]*out of arc[^\n]*/) || ['(not in panel)'])[0]);
await shoot('1-musket-faw-hold-flank', 40, 40, 160);

await page.evaluate(() => window.__game.orderMove(80, 40)); // explicit attack
await page.evaluate(() => window.__game.simulate(7));
after = await heroState(s.heroIdx);
console.log('after explicit attack 7s:', JSON.stringify(after.hero));
check('explicit attack: order is attack', after.hero.order === 'attack',
  `${after.hero.order} -> ${after.hero.target}`);
check('explicit attack: turned and fired (ammo dropped)',
  after.hero.ammo < s.hero.ammo, `ammo ${s.hero.ammo} -> ${after.hero.ammo}`);
await shoot('2-musket-explicit-attack-turned', 40, 40, 160);

// ---- 3: artillery traverse bound
await page.evaluate(() => window.__game.startBattle(
  { difficulty: 'normal', size: 'standard', terrain: 0, seed: 4243 }));
await sleep(300);
s = await stage('artillery', 0, 60, 130, 60);
console.log('stage artillery:', JSON.stringify(s));
check('artillery hero staged', !!s.hero.artillery, s.hero.name);
await page.evaluate(() => window.__game.simulate(9));
after = await heroState(s.heroIdx);
console.log('after FAW 9s:', JSON.stringify(after.hero));
check('FAW artillery flank: anchor unchanged',
  after.hero.x === 0 && after.hero.z === 60,
  `at (${after.hero.x},${after.hero.z})`);
check('FAW artillery flank: guns hold (ammo unchanged)',
  after.hero.ammo === s.hero.ammo, `ammo ${s.hero.ammo} -> ${after.hero.ammo}`);
check('FAW artillery flank: out-of-arc state word',
  /out of arc/.test(after.panel),
  (after.panel.match(/[^\n]*out of arc[^\n]*/) || ['(not in panel)'])[0]);
await shoot('3-artillery-faw-hold-flank', 55, 60, 190);

await page.evaluate(() => window.__game.orderMove(130, 60)); // explicit attack
await page.evaluate(() => window.__game.simulate(12));
after = await heroState(s.heroIdx);
console.log('after explicit attack 12s:', JSON.stringify(after.hero));
check('explicit attack artillery: re-laid and fired (ammo dropped)',
  after.hero.ammo < s.hero.ammo, `ammo ${s.hero.ammo} -> ${after.hero.ammo}`);
await shoot('4-artillery-explicit-attack-relayed', 55, 60, 190);

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close(); server.close(); fwd.kill();
const failed = checks.filter(c => !c.ok);
console.log(failed.length ? `FAIL ${failed.length}/${checks.length}` : `ALL ${checks.length} CHECKS PASS`);
process.exit(failed.length ? 1 : 0);
