// Melee-mode + flag-prominence QA: dragoons charge in melee mode, stop and
// fire in fire mode; own flags obvious at battle zoom (screenshots).
// Usage: npm run build && node scripts/qa-melee-flags.mjs [live]
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync, mkdirSync } from 'node:fs';
import http from 'node:http'; import path from 'node:path';
import { spawn } from 'node:child_process';
const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium, devices } = require('playwright-core');
const ROOT = '/home/hatch/workspace/empire-battle';
const DIST = path.join(ROOT, 'dist'); const PORT = 4219;
const LIVE = process.argv[2] === 'live';
const SHOTS = path.join(ROOT, 'docs/qa/screenshots'); mkdirSync(SHOTS, { recursive: true });
const MIME = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.wasm':'application/wasm' };
let server = null;
if (!LIVE) {
  server = http.createServer((req,res)=>{ const u=new URL(req.url,'http://x'); let rel=u.pathname;
    if (rel.endsWith('/')) rel += 'index.html'; const f = path.join(DIST, rel);
    if (existsSync(f) && statSync(f).isFile()) { res.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream'}); res.end(readFileSync(f)); }
    else { res.writeHead(404); res.end('nf'); } });
  await new Promise(r => server.listen(PORT, '127.0.0.1', r));
}
const fwd = spawn('node', ['forwarder.mjs'], { cwd:'/home/hatch/workspace/browser-fix', stdio:'ignore' });
await new Promise(r => setTimeout(r, 700));
const policy = LIVE ? ROOT + '/scripts/policy-live.txt' : '/home/hatch/workspace/browser-fix/policy.txt';
const sha = createHash('sha256').update(readFileSync(policy)).digest('hex');
const browser = await chromium.launch({ executablePath:'/opt/meta-chromium/chrome',
  args:['--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--ignore-certificate-errors',
    '--proxy-server=http://127.0.0.1:18080',
    `--hatch-webgl-allowed-domains-file=${policy}`, `--hatch-webgl-allowed-domains-sha256=${sha}`] });
let failures = 0; const errors = [];
const check = (name, ok, detail) => { console.log(`${ok?'PASS':'FAIL'} ${name}: ${detail}`); if (!ok) failures++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function capture(page, cdp, name) {
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
  const { writeFileSync } = await import('node:fs');
  writeFileSync(path.join(SHOTS, name), Buffer.from(data, 'base64'));
}
async function newCtx(profile) {
  const ctx = await browser.newContext(profile);
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  if (!LIVE) await page.route('**/*', async route => { const u = new URL(route.request().url());
    if (u.hostname === 'example.com') {
      const body = await new Promise((resolve,reject)=>{ http.get({host:'127.0.0.1',port:PORT,path:u.pathname+u.search,headers:route.request().headers()},r=>{const c=[];r.on('data',d=>c.push(d));r.on('end',()=>resolve({status:r.statusCode,headers:{'content-type':r.headers['content-type']},body:Buffer.concat(c)}));}).on('error',reject); });
      await route.fulfill(body);
    } else await route.continue().catch(()=>{}); });
  const cdp = await ctx.newCDPSession(page);
  return { ctx, page, cdp };
}
async function gotoBattle(page) {
  await page.goto((LIVE ? 'https://hayneian000.github.io/battles-of-empires/' : 'https://example.com/') + '?test&quality=low',
    { waitUntil: 'commit', timeout: 180000 });
  for (let i = 0; i < 90; i++) {
    if (await page.evaluate(() => window.__game?.getState().phase === 'battle').catch(()=>false)) return true;
    await sleep(1500);
  }
  return false;
}

// ---- mobile: flags before/after + melee toggle in panel ----
{
  const iphone = { ...devices['iPhone 14'] }; delete iphone.defaultBrowserType;
  const { ctx, page, cdp } = await newCtx({ ...iphone, deviceScaleFactor: 2 });
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 47, right: 0, bottom: 34, left: 0 } });
  check('mobile battle loads', await gotoBattle(page), 'iPhone 14 profile 390x664 + safe area');
  await page.evaluate(() => { window.__game.setPaused(true);
    document.getElementById('rotateDismiss')?.click(); });
  await sleep(600);
  await capture(page, cdp, 'qa2-flags-obvious-mobile.png');
  await page.evaluate(() => window.__game.setFlagMode('off'));
  await sleep(500);
  await capture(page, cdp, 'qa2-flags-off-mobile.png');
  await page.evaluate(() => window.__game.setFlagMode('obvious'));
  const modes = await page.evaluate(() => window.__game.unitModes());
  const dragIdx = modes.findIndex(m => m.name === 'Dragoons');
  check('dragoons present, default melee mode', dragIdx >= 0 && modes[dragIdx].meleeMode === true,
    JSON.stringify(modes[dragIdx]));
  await page.evaluate(i => window.__game.selectUnit(i), dragIdx);
  await sleep(400);
  const toggle = await page.evaluate(() => {
    const b = document.querySelector('button[data-act="meleemode"]');
    return b ? { label: b.textContent, h: b.getBoundingClientRect().height } : null;
  });
  check('melee toggle in compact panel', !!toggle && /Melee/.test(toggle.label) && toggle.h >= 44,
    JSON.stringify(toggle));
  await capture(page, cdp, 'qa2-melee-panel-mobile.png');
  // tap toggle -> fire mode, tap again -> melee (real CDP touch)
  const box = await page.evaluate(() => { const r = document.querySelector('button[data-act="meleemode"]').getBoundingClientRect();
    return { x: r.x + r.width/2, y: r.y + r.height/2 }; });
  const tap = async (x, y) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
    await sleep(90);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(350);
  };
  await tap(box.x, box.y);
  let m = await page.evaluate(i => window.__game.unitModes()[i], dragIdx);
  check('toggle tap -> fire mode', m.meleeMode === false, JSON.stringify(m));
  await tap(box.x, box.y);
  m = await page.evaluate(i => window.__game.unitModes()[i], dragIdx);
  check('toggle tap -> melee mode', m.meleeMode === true, JSON.stringify(m));
  await ctx.close();
}

// ---- laptop: dragoon charge vs fire behaviour, simulated ----
for (const mode of ['melee', 'fire']) {
  const { ctx, page, cdp } = await newCtx({ viewport: { width: 1366, height: 768 } });
  check(`${mode}: battle loads`, await gotoBattle(page), '');
  const setup = await page.evaluate((mode) => {
    window.__game.setPaused(true);
    const modes = window.__game.unitModes();
    const i = modes.findIndex(m => m.name === 'Dragoons');
    window.__game.selectUnit(i);
    // park an enemy line 110m ahead of the dragoons, both steady
    const d = modes[i];
    window.__game.debugTeleport(1, d.x, d.z - 110, 'b');
    if (mode === 'fire') document.querySelector('button[data-act="meleemode"]')?.click();
    return { i, d };
  }, mode);
  await sleep(300);
  // attack order via debug tap path: right-click enemy screen position
  const epos = await page.evaluate(() => window.__game.unitScreenPos(1, 'b'));
  await page.mouse.click(epos.x, epos.y, { button: 'right' });
  await sleep(300);
  let m = await page.evaluate(i => window.__game.unitModes()[i], setup.i);
  check(`${mode}: attack order kind`, m.order === (mode === 'melee' ? 'melee' : 'attack'),
    `order=${m.order} target=${m.target}`);
  const enemyBefore = await page.evaluate(() => window.__game.getState().units.filter(u=>u.side==='b')[1]);
  await page.evaluate(() => window.__game.simulate(28));
  m = await page.evaluate(i => window.__game.unitModes()[i], setup.i);
  const enemyAfter = await page.evaluate(() => window.__game.getState().units.filter(u=>u.side==='b')[1]);
  const dist = Math.hypot(m.x - enemyAfter.x, m.z - enemyAfter.z);
  if (mode === 'melee') {
    check('melee: dragoons close to contact', dist < 22, `final dist ${dist.toFixed(0)}m`);
    check('melee: enemy takes charge/melee casualties or morale hit',
      enemyAfter.men < enemyBefore.men || enemyAfter.morale < enemyBefore.morale - 4,
      `enemy men ${enemyBefore.men}->${enemyAfter.men} morale ${enemyBefore.morale}->${enemyAfter.morale}`);
  } else {
    check('fire: dragoons stop at musket range', dist > 55, `final dist ${dist.toFixed(0)}m`);
  }
  await capture(page, cdp, `qa2-dragoon-${mode}-laptop.png`);
  await ctx.close();
}
// ---- routing flags flash white: screenshot sequence both phases ----
{
  const { ctx, page, cdp } = await newCtx({ viewport: { width: 1366, height: 768 } });
  check('routing: battle loads', await gotoBattle(page), '');
  await page.evaluate(() => { window.__game.setPaused(false);
    window.__game.debugRout(1, 'a'); window.__game.debugRout(2, 'b');
    window.__game.debugRout(3, 'a', true); });
  await sleep(700);
  await capture(page, cdp, 'qa2-routing-flash-1.png');
  await sleep(260); // ~half a 2Hz cycle later: opposite phase
  await capture(page, cdp, 'qa2-routing-flash-2.png');
  const cardState = await page.evaluate(() =>
    document.querySelectorAll('.unit-card.routing').length);
  check('routing card state matches flag', cardState >= 1, `routing cards=${cardState}`);
  await ctx.close();
}
check('zero console/page errors', errors.length === 0, JSON.stringify(errors.slice(0,5)));
console.log(failures ? `MELEE/FLAGS QA FAILURES: ${failures}` : 'MELEE/FLAGS QA ALL PASS');
await browser.close(); fwd.kill(); if (server) server.close();
process.exit(failures ? 1 : 0);
