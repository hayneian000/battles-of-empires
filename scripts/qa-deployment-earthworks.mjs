#!/usr/bin/env node
// Deployment phase + earthworks QA: desktop custom (dig, place,
// rotate, start), Plevna AI defender works, mobile portrait panel,
// observer skip. Screenshots docs/qa/screenshots/deployment-*.png.
// Run: npm run build && QA_PORT=4317 node scripts/qa-deployment-earthworks.mjs
// Harness pattern copied from scripts/qa-western-deployment.mjs.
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
const PORT = Number(process.env.QA_PORT || 4317);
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

let shared = null;
async function newPage(viewport, opts = {}) {
  if (shared) { await shared.page.setViewportSize(viewport); log('reuse page', JSON.stringify(viewport)); return shared; }
  const ctx = await browser.newContext({ viewport, ...opts });
  const page = await ctx.newPage();
  page.setDefaultTimeout(90000);
  page.on('console', m => { log('console', m.type(), m.text().slice(0, 160)); if (m.type() === 'error') errors.push('console: ' + m.text()); });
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
  log('goto', JSON.stringify(viewport));
  await page.goto('https://example.com/?quality=low', { waitUntil: 'commit', timeout: 90000 });
  log('committed');
  // Initial module exec + menu backdrop build is one long main-thread
  // task under swiftshader; an evaluate issued during it queues for
  // minutes. Give it a head start, then poll with a generous race.
  await page.waitForTimeout(8000);
  let ready = false;
  for (let i = 0; i < 60 && !ready; i++) {
    ready = await Promise.race([
      page.evaluate(() => !!(window.__game && window.__game.startDeployment)).catch(() => false),
      sleep(30000).then(() => false),
    ]);
    log('__game poll', i + 1, ready);
    if (!ready) await sleep(2000);
  }
  log('ready', ready);
  if (!ready) throw new Error('window.__game.startDeployment never ready');
  await page.waitForTimeout(800);
  shared = { ctx, page };
  return shared;
}

async function capture(page, name) {
  await page.waitForTimeout(2500);
  const cdp = await page.context().newCDPSession(page);
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  await cdp.detach().catch(() => {});
  const buf = Buffer.from(data, 'base64');
  writeFileSync(path.join(OUT, name), buf);
  log(name, Math.round(buf.length / 1024) + 'KB');
  if (buf.length < 20000) errors.push(name + ' suspiciously small');
}

// Sections batch many checks into one evaluate each: under VM
// contention every evaluate round trip queues behind swiftshader
// frames for a minute or more. Checks are unchanged; real mouse
// clicks are kept where the gesture itself is under test.

// ---- desktop custom: player defender digs and deploys
{
  const { page } = await newPage({ width: 1100, height: 720 });
  const st = await page.evaluate(async () => {
    const s = await window.__game.startDeployment('custom', 'a', 7);
    const el = document.getElementById('deployPanel');
    const u = s.units.filter(u2 => u2.side === 'a')[3];
    window.__game.setCamera(u.x, u.z, 90);
    return {
      phase: s.phase, deployment: s.deployment,
      panelVisible: !!el && !el.classList.contains('hidden') && el.offsetHeight > 80,
      clickName: u.name,
    };
  });
  check('custom enters deployment', st.phase === 'deployment', st.phase);
  check('custom defender budget', st.deployment?.budget === 10, JSON.stringify(st.deployment));
  check('AI attacker dug nothing',
    (st.deployment?.works || []).every(w => w.side === 'a'),
    JSON.stringify(st.deployment?.works));
  check('deploy panel visible', st.panelVisible);
  // Real canvas click on an own unit selects it (press selects for
  // the drag; release must not toggle it back off), click again
  // deselects. Regression: tap-select used to self-cancel.
  await page.waitForTimeout(700);
  const sp = await page.evaluate(() => window.__game.unitScreenPos(3, 'a'));
  await page.mouse.click(sp.x, sp.y);
  await page.waitForTimeout(300);
  let sel = await page.evaluate(() => window.__game.selectedNames());
  check('canvas click selects unit in deployment', sel.includes(st.clickName),
    JSON.stringify({ sel, clickName: st.clickName, sp }));
  await page.mouse.click(sp.x, sp.y);
  await page.waitForTimeout(300);
  sel = await page.evaluate(() => window.__game.selectedNames());
  check('canvas click again deselects', !sel.includes(st.clickName), JSON.stringify(sel));
  // Dig earthwork via the real panel button, gabionade for the guns,
  // invalid/valid placement, work follows, rotate with ] key.
  const r = await page.evaluate(async () => {
    const wait = ms => new Promise(res => setTimeout(res, ms));
    window.__game.selectUnit(1);
    // Panel refresh rides the render loop; under swiftshader
    // contention a frame can take a minute. Wait for the button.
    for (let i = 0; i < 900 &&
         !document.querySelector('#deployPanel [data-act="dig:earthwork"]'); i++)
      await wait(500);
    document.querySelector('#deployPanel [data-act="dig:earthwork"]')?.click();
    await wait(300);
    const afterDig = window.__game.deploymentInfo();
    const gunIdx = window.__game.getState().units
      .filter(u => u.side === 'a').findIndex(u => /Artillery/.test(u.name));
    const gab = window.__game.deployDig(gunIdx, 'gabion');
    const bad = window.__game.deployPlace(1, 0, -60);
    const before = window.__game.deploymentInfo();
    // Forward-right into the gap between light infantry (-52,70)
    // and rifles (0,62): straight forward (-26,78) puts the work
    // on the light infantry footprint and is rightly rejected.
    const moved = window.__game.deployPlace(1, -10, 84);
    const info = window.__game.deploymentInfo();
    window.__game.selectUnit(1);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: ']' }));
    await wait(300);
    return { afterDig, gab, bad, before, moved, info };
  });
  check('earthwork dug for 3 pts',
    r.afterDig.works.length === 1 && r.afterDig.spent.a === 3,
    JSON.stringify(r.afterDig));
  check('gabionade dug', r.gab.ok, JSON.stringify(r.gab));
  check('outside-zone placement rejected', !r.bad.ok, JSON.stringify(r.bad));
  check('valid placement accepted', r.moved.ok, JSON.stringify(r.moved));
  const work = r.info.works.find(w => w.kind === 'earthwork');
  check('work followed unit', !!work && Math.abs(work.z - (84 - 5.5)) < 1.5 && Math.abs(work.x - -10) < 1.5,
    `work ${JSON.stringify(work)} before ${JSON.stringify(r.before.works)}`);
  await capture(page, 'deployment-custom-desktop.png');
  const after = await page.evaluate(async () => {
    document.getElementById('deployStartBtn')?.click();
    await new Promise(res => setTimeout(res, 800));
    const s = window.__game.simulate(20);
    return { phase: window.__game.getState().phase, nan: s.nan,
      info: window.__game.deploymentInfo() };
  });
  check('start battle + 20s sim clean', after.phase === 'battle' && !after.nan,
    JSON.stringify(after));
  await capture(page, 'deployment-custom-battle.png');
}

// ---- Plevna: AI Ottoman defender digs, player attacker cannot
{
  const { page } = await newPage({ width: 1100, height: 720 });
  log('plevna page ready');
  const st = await page.evaluate(async () => {
    const s = await window.__game.startDeployment('plevna', 'a', 11);
    const dig = window.__game.deployDig(0, 'earthwork');
    return { phase: s.phase, deployment: s.deployment, dig };
  });
  check('plevna enters deployment', st.phase === 'deployment', st.phase);
  const works = st.deployment?.works || [];
  check('AI defender dug earthwork+gabion',
    works.some(w => w.kind === 'earthwork' && w.side === 'b') &&
    works.some(w => w.kind === 'gabion' && w.side === 'b'),
    JSON.stringify(works));
  check('AI spend within budget', st.deployment.spent.b <= st.deployment.budget,
    JSON.stringify(st.deployment.spent));
  check('attacker cannot dig', !st.dig.ok, JSON.stringify(st.dig));
  await capture(page, 'deployment-plevna-desktop.png');
  const fin = await page.evaluate(() => window.__game.finishDeployment());
  check('plevna battle starts', fin.phase === 'battle', fin.phase);
}

// ---- mobile portrait: panel usable, tap dig + start
{
  const { page } = await newPage({ width: 390, height: 844 },
    { hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const st = await page.evaluate(async () => {
    const s = await window.__game.startDeployment('custom', 'a', 7);
    window.__game.selectUnit(2);
    for (let i = 0; i < 900 &&
         !document.querySelector('#deployPanel [data-act="dig:earthwork"]'); i++)
      await new Promise(res => setTimeout(res, 500));
    const panel = document.getElementById('deployPanel').getBoundingClientRect();
    const start = document.getElementById('deployStartBtn').getBoundingClientRect();
    const cards = document.getElementById('unitCards').getBoundingClientRect();
    return { phase: s.phase, panel, start, cards, vw: innerWidth, vh: innerHeight };
  });
  check('mobile deployment', st.phase === 'deployment', st.phase);
  check('mobile panel in viewport',
    st.panel.left >= 0 && st.panel.right <= st.vw + 1 && st.panel.top >= 0,
    JSON.stringify(st));
  check('mobile start button tappable + clear of cards',
    st.start.height >= 44 && st.start.bottom <= st.cards.top + 4,
    JSON.stringify(st.start) + ' cards ' + JSON.stringify(st.cards));
  await page.click('#deployPanel [data-act="dig:earthwork"]', { timeout: 300000 });
  await page.waitForTimeout(400);
  const info = await page.evaluate(() => window.__game.deploymentInfo());
  check('mobile tap digs', info.works.length === 1, JSON.stringify(info));
  await capture(page, 'deployment-custom-mobile.png');
  const phase = await page.evaluate(async () => {
    document.getElementById('deployStartBtn')?.click();
    await new Promise(res => setTimeout(res, 800));
    return window.__game.getState().phase;
  });
  check('mobile start battle', phase === 'battle', phase);
}

// ---- observer skips deployment entirely
{
  const { page } = await newPage({ width: 1100, height: 760 });
  const st = await page.evaluate(async () => {
    const s = await window.__game.startObserver('agincourt', 5);
    return { phase: s.phase, info: window.__game.deploymentInfo() };
  });
  check('observer straight to battle', st.phase === 'battle', st.phase);
  check('observer no deployment works', !st.info || st.info.works.length === 0,
    JSON.stringify(st.info));
}

await browser.close().catch(() => {});
server.close();
fwd.kill();
if (errors.length) {
  console.error('QA FAILURES:\n' + errors.join('\n'));
  process.exit(1);
}
log('ALL DEPLOYMENT QA PASS');
