// Siege wall QA: order units onto wall top via stairs, move along wall,
// leave wall, gate sealed sweep (unit probe), ladder route, exit to menu,
// closest zoom, Roman march/melee facing screenshots.
// Usage: npm run build && node scripts/qa-siege-walls.mjs [live]
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync } from 'node:fs';
import http from 'node:http'; import path from 'node:path';
import { spawn } from 'node:child_process';
const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = '/home/hatch/workspace/empire-battle';
const DIST = path.join(ROOT, 'dist'); const PORT = 4221;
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
async function capture(cdp, name) {
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(path.join(SHOTS, name), Buffer.from(data, 'base64'));
}
async function newPage(w, h, touch=false) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h },
    hasTouch: touch, isMobile: touch });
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
async function goto(page, q) {
  await page.goto((LIVE ? 'https://hayneian000.github.io/battles-of-empires/' : 'https://example.com/') + q,
    { waitUntil: 'commit', timeout: 180000 });
  for (let i = 0; i < 90; i++) {
    if (await page.evaluate(() => window.__game?.getState().phase === 'battle').catch(()=>false)) return true;
    await sleep(1500);
  }
  return false;
}

// ---- defender: order ground unit onto wall, along wall, leave wall ----
{
  const { ctx, page, cdp } = await newPage(1366, 768);
  check('siege defender loads', await goto(page, '?test&quality=low'), '');
  await page.evaluate(async () => { await window.__game.startScenario('siege', 'b');
    window.__game.setPaused(true); });
  await sleep(600);
  const info = await page.evaluate(() => window.__game.wallInfo());
  check('wall segments + stairs exist', info.segments.length >= 8 && info.stairs >= 3,
    `${info.segments.length} segments, ${info.stairs} stairs`);
  const gateSeg = info.segments.find(s => s.kind === 'gatehouse');
  // select Courtyard Reserve (ground infantry inside), order onto gatehouse
  const idx = await page.evaluate(() => {
    const modes = window.__game.unitModes();
    const i = modes.findIndex(m => m.name === 'Courtyard Reserve');
    window.__game.selectUnit(i); return i;
  });
  await page.evaluate(([x, z]) => window.__game.orderToWallAt(x, z), [gateSeg.cx, gateSeg.cz]);
  await page.evaluate(() => window.__game.simulate(45));
  let u = await page.evaluate(i => window.__game.getState().units.filter(x=>x.side==='b')[i], idx);
  check('unit climbs stairs onto gatehouse top', u.onWall && Math.abs(u.z - gateSeg.cz) < 8,
    `onWall=${u.onWall} pos=${u.x},${u.z} gate=${gateSeg.cx},${gateSeg.cz}`);
  await page.evaluate(() => { window.__game.setCamera(0, -70, 95); });
  await sleep(700);
  await capture(cdp, 'qa2-wall-top-laptop.png');
  // move along wall to west segment
  const west = info.segments.filter(s => s.cz === gateSeg.cz && s.cx < -40)
    .sort((a,b) => b.cx - a.cx)[0];
  await page.evaluate(i => window.__game.selectUnit(i), idx);
  await page.evaluate(([x, z]) => window.__game.orderToWallAt(x, z), [west.cx, west.cz]);
  await page.evaluate(() => window.__game.simulate(40));
  u = await page.evaluate(i => window.__game.getState().units.filter(x=>x.side==='b')[i], idx);
  check('unit redeploys along wall walk', u.onWall && Math.abs(u.x - west.cx) < 10,
    `onWall=${u.onWall} pos=${u.x},${u.z} target=${west.cx},${west.cz}`);
  // leave wall to courtyard
  await page.evaluate(i => window.__game.selectUnit(i), idx);
  await page.evaluate(() => window.__game.orderToWallAt(0, -100));
  await page.evaluate(() => window.__game.simulate(45));
  u = await page.evaluate(i => window.__game.getState().units.filter(x=>x.side==='b')[i], idx);
  check('unit leaves wall via stairs', !u.onWall && u.z < -88, `onWall=${u.onWall} pos=${u.x},${u.z}`);
  // exit to main menu (pause sheet, confirm arm), re-enter clean
  await page.evaluate(() => window.__game.setPaused(false));
  await page.keyboard.press('Escape'); await sleep(400);
  const sheet = await page.evaluate(() => !document.getElementById('pauseSheet').classList.contains('hidden'));
  check('Esc opens pause menu', sheet, '');
  await page.evaluate(() => document.getElementById('menuBtn').click()); await sleep(300);
  const armed = await page.evaluate(() => document.getElementById('menuBtn').textContent);
  check('exit asks confirm', /again/.test(armed), armed);
  await page.evaluate(() => document.getElementById('menuBtn').click()); await sleep(600);
  const menuVisible = await page.evaluate(() => !document.getElementById('menu').classList.contains('hidden')
    && window.__game.getState().phase === 'menu');
  check('exit to main menu', menuVisible, '');
  await capture(cdp, 'qa2-exit-menu.png');
  await ctx.close();
}

// ---- gate sealed: unit probe through junction seams ----
{
  const { ctx, page, cdp } = await newPage(1280, 720);
  await goto(page, '?test&quality=low');
  await page.evaluate(async () => { await window.__game.startScenario('siege', 'a');
    window.__game.setPaused(true); });
  await sleep(500);
  // teleport a ladder team just outside each gate junction, order inside
  for (const sideX of [-9.5, 9.5]) {
    await page.evaluate((x) => { window.__game.debugTeleport(0, x, -58, 'a');
      window.__game.selectUnit(0); window.__game.orderMove(x, -88); }, sideX);
    await page.evaluate(() => window.__game.simulate(18));
    const u = await page.evaluate(() => window.__game.getState().units.filter(x=>x.side==='a')[0]);
    check(`gate junction x=${sideX} sealed (no leak inside)`, u.z > -76 || u.onWall,
      `pos=${u.x},${u.z} onWall=${u.onWall}`);
  }
  await page.evaluate(() => window.__game.setCamera(0, -70, 80));
  await sleep(600);
  await capture(cdp, 'qa2-gate-sealed.png');
  await ctx.close();
}

// ---- Roman march + melee facing, closest zoom ----
{
  const { ctx, page, cdp } = await newPage(1366, 768);
  await goto(page, '?test&quality=low');
  await page.evaluate(async () => { await window.__game.startScenario('sarmizegetusa', 'a');
    window.__game.setPaused(true); });
  await sleep(600);
  // order a legion forward, camera side-on close
  const setup = await page.evaluate(() => {
    const st = window.__game.getState();
    const i = st.units.findIndex(u => u.side === 'a' && /Legion|Cohort|Roman/.test(u.name));
    window.__game.selectUnit(Math.max(0, i));
    const u = st.units[Math.max(0, i)];
    window.__game.orderMove(u.x, u.z - 60);
    window.__game.setCamera(u.x, u.z - 10, 42);
    window.__game.setPaused(false);
    return u;
  });
  await sleep(2600);
  await capture(cdp, 'qa2-roman-march-side.png');
  // closest zoom detail
  await page.evaluate(() => { const c = window.__game.getCamera();
    window.__game.setCamera(c.x, c.z, 20); });
  await sleep(700);
  const dist = await page.evaluate(() => window.__game.getCamera().dist);
  check('closest zoom reaches 20m', dist <= 21, `dist=${dist}`);
  await capture(cdp, 'qa2-closest-zoom.png');
  await ctx.close();
}
// faction flags contact sheet + England vs France + formation preview
{
  const { ctx, page, cdp } = await newPage(1366, 768);
  await goto(page, '?test&quality=low');
  const sheet = await page.evaluate(() => window.__game.flagContactSheet());
  writeFileSync(path.join(SHOTS, 'qa2-faction-flags-contact-sheet.png'),
    Buffer.from(sheet.split(',')[1], 'base64'));
  check('flag contact sheet', sheet.length > 10000, `${sheet.length} chars`);
  await page.evaluate(async () => { await window.__game.startScenario('agincourt', 'a');
    window.__game.setPaused(true); window.__game.setCamera(0, 0, 150); });
  await sleep(900);
  await capture(cdp, 'qa2-england-vs-france-flags.png');
  // formation drag preview mid-drag (right mouse)
  await page.evaluate(() => { window.__game.selectUnit(0); });
  const pos = await page.evaluate(() => window.__game.unitScreenPos(0, 'a'));
  await page.mouse.move(pos.x, pos.y - 120);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(pos.x + 220, pos.y - 100, { steps: 12 });
  await sleep(500);
  const prev = await page.evaluate(() => window.__game.formationPreview());
  check('formation drag preview live', !!prev && prev.width > 10, JSON.stringify(prev));
  await capture(cdp, 'qa2-formation-preview.png');
  await page.keyboard.press('Escape');
  await page.mouse.up({ button: 'right' });
  await sleep(300);
  const after = await page.evaluate(() => window.__game.formationPreview());
  check('Esc cancels preview, no order', after === null, '');
  await ctx.close();
}
check('zero console/page errors', errors.length === 0, JSON.stringify(errors.slice(0,5)));
console.log(failures ? `SIEGE WALL QA FAILURES: ${failures}` : 'SIEGE WALL QA ALL PASS');
await browser.close(); fwd.kill(); if (server) server.close();
process.exit(failures ? 1 : 0);
