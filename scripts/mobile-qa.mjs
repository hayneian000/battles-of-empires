// Mobile QA: iPhone viewport, tap select/move/deselect, pinch zoom, box select.
// Usage: npm run build && node scripts/mobile-qa.mjs [live]
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync, mkdirSync } from 'node:fs';
import http from 'node:http'; import path from 'node:path';
import { spawn } from 'node:child_process';
const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = '/home/hatch/workspace/empire-battle';
const DIST = path.join(ROOT, 'dist'); const PORT = 4196;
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
let failures = 0;
const check = (name, ok, detail) => { console.log(`${ok?'PASS':'FAIL'} ${name}: ${detail}`); if (!ok) failures++; };
const errors = [];
async function newMobilePage(w, h) {
  const ctx = await browser.newContext({ viewport:{width:w,height:h}, hasTouch:true, isMobile:true,
    userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15' });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  if (!LIVE) await page.route('**/*', async route => { const u = new URL(route.request().url());
    if (u.hostname === 'example.com') {
      const body = await new Promise((resolve,reject)=>{ http.get({host:'127.0.0.1',port:PORT,path:u.pathname+u.search,headers:route.request().headers()},r=>{const c=[];r.on('data',d=>c.push(d));r.on('end',()=>resolve({status:r.statusCode,headers:{'content-type':r.headers['content-type']},body:Buffer.concat(c)}));}).on('error',reject); });
      await route.fulfill(body);
    } else await route.continue().catch(()=>{}); });
  return { ctx, page };
}
async function gotoGame(page, q) {
  await page.goto((LIVE ? 'https://hayneian000.github.io/battles-of-empires/' : 'https://example.com/') + q,
    { waitUntil:'commit', timeout:180000 });
  for (let i = 0; i < 90; i++) {
    if (await page.evaluate(() => !!window.__game).catch(()=>false)) return true;
    await new Promise(r => setTimeout(r, 2000));
  }
  return false;
}
// ---- portrait ----
const { ctx, page } = await newMobilePage(390, 844);
check('game loads', await gotoGame(page, '?test&quality=low'), LIVE ? 'live' : 'local dist');
for (let i=0;i<40;i++){ if (await page.evaluate(()=>window.__game.getState().phase==='battle').catch(()=>false)) break;
  await new Promise(r=>setTimeout(r,1500)); }
await page.evaluate(()=>window.__game.setPaused(true));
let st = await page.evaluate(() => window.__game.getState());
console.log('portrait state', JSON.stringify({phase:st.phase, scenario:st.scenario, men:st.playerMen, nan:st.nan}));
await page.screenshot({ timeout:120000, path: SHOTS + '/mobile-portrait-battle.png' });
await page.evaluate(() => document.getElementById('rotateDismiss')?.click());
// tap select nearest friendly (screen pos from debug API, real touchscreen tap)
const pos = await page.evaluate(() => window.__game.unitScreenPos(1, 'a'));
console.log('tap target', JSON.stringify(pos));
await page.touchscreen.tap(pos.x, pos.y);
await new Promise(r => setTimeout(r, 600));
let sel = await page.evaluate(() => window.__game.selectedNames());
check('tap select', sel.length === 1, JSON.stringify(sel));
const panelVisible = await page.evaluate(() => !document.getElementById('selPanel').classList.contains('hidden')
  && !!document.getElementById('selClose'));
check('selected panel + X button', panelVisible, 'selPanel visible with close');
await page.screenshot({ timeout:120000, path: SHOTS + '/mobile-portrait-selected.png' });
// tap ground = move (upper-middle of screen, away from units)
const before = await page.evaluate(() => window.__game.getState().units.filter(u=>u.side==='a')[1]);
await page.touchscreen.tap(195, 300);
await page.evaluate(() => window.__game.simulate(6));
const after = await page.evaluate(() => window.__game.getState().units.filter(u=>u.side==='a')[1]);
check('tap ground moves unit', Math.hypot(after.x-before.x, after.z-before.z) > 3,
  `from ${before.x},${before.z} to ${after.x},${after.z}`);
// tap selected unit again = deselect
await page.evaluate(() => document.getElementById('selClose')?.click());
await new Promise(r => setTimeout(r, 500));
sel = await page.evaluate(() => window.__game.selectedNames());
check('panel X deselects', sel.length === 0, JSON.stringify(sel));
// card tap select, card tap again deselect
const card = await page.evaluate(() => { const c = document.querySelectorAll('.unit-card')[2];
  const r = c.getBoundingClientRect(); return { x:r.x+r.width/2, y:r.y+r.height/2, h:r.height }; });
check('card thumb target >=44px', card.h >= 44, `h=${Math.round(card.h)}`);
await page.touchscreen.tap(card.x, card.y);
await new Promise(r => setTimeout(r, 500));
sel = await page.evaluate(() => window.__game.selectedNames());
check('card tap selects', sel.length === 1, JSON.stringify(sel));
const card2 = await page.evaluate(() => { const c = document.querySelector('.unit-card.sel');
  const r = c.getBoundingClientRect(); return { x:r.x+r.width/2, y:r.y+r.height/2 }; });
await page.evaluate(() => document.querySelector('.unit-card.sel')?.click());
await new Promise(r => setTimeout(r, 500));
sel = await page.evaluate(() => window.__game.selectedNames());
check('card tap again deselects', sel.length === 0, JSON.stringify(sel));
// pinch zoom via dispatched pointer events on canvas
const pinch = async (from, to) => page.evaluate(([f,t]) => {
  const el = document.querySelector('#app canvas');
  const fire = (type, id, x, y) => el.dispatchEvent(new PointerEvent(type,
    { pointerId:id, pointerType:'touch', clientX:x, clientY:y, bubbles:true, isPrimary:id===1 }));
  fire('pointerdown', 1, 195-f, 420); fire('pointerdown', 2, 195+f, 420);
  for (let i = 1; i <= 6; i++) { const d = f + (t-f)*i/6;
    fire('pointermove', 1, 195-d, 420); fire('pointermove', 2, 195+d, 420); }
  fire('pointerup', 1, 195-t, 420); fire('pointerup', 2, 195+t, 420);
  return window.__game.getCamera();
}, [from, to]);
const cam0 = await page.evaluate(() => window.__game.getCamera());
const camIn = await pinch(40, 110);
check('pinch out zooms in', camIn.dist < cam0.dist - 10, `dist ${Math.round(cam0.dist)} -> ${Math.round(camIn.dist)}`);
const camOut = await pinch(110, 40);
check('pinch in zooms out', camOut.dist > camIn.dist + 10, `dist ${Math.round(camIn.dist)} -> ${Math.round(camOut.dist)}`);
sel = await page.evaluate(() => window.__game.selectedNames());
check('pinch issues no order/selection', sel.length === 0, JSON.stringify(sel));
// box select mode
await page.evaluate(() => document.getElementById('boxBtn').click());
await page.evaluate(() => {
  const el = document.querySelector('#app canvas');
  const fire = (type,x,y) => el.dispatchEvent(new PointerEvent(type,
    { pointerId:7, pointerType:'touch', clientX:x, clientY:y, bubbles:true, isPrimary:true }));
  fire('pointerdown', 30, 380); fire('pointermove', 200, 560); fire('pointermove', 365, 700);
  fire('pointerup', 365, 700);
});
await new Promise(r => setTimeout(r, 500));
sel = await page.evaluate(() => window.__game.selectedNames());
check('box select multi', sel.length >= 2, `${sel.length} selected: ${sel.join(', ')}`);
await page.evaluate(() => document.getElementById('boxBtn').click());
await page.evaluate(() => document.getElementById('clearSelBtn').click());
sel = await page.evaluate(() => window.__game.selectedNames());
check('clear-selection button', sel.length === 0, JSON.stringify(sel));
// frame timing during volleys/toasts (UI stability): sample rAF deltas 4s while sim runs
await page.evaluate(() => { window.__game.setPaused(false); window.__game.forceVolley(); });
const frames = await page.evaluate(() => new Promise(resolve => {
  const deltas = []; let last = performance.now();
  const tick = (t) => { deltas.push(t-last); last = t;
    if (deltas.length < 120) requestAnimationFrame(tick); else resolve(deltas); };
  requestAnimationFrame(tick);
}));
const sorted = [...frames].sort((a,b)=>a-b);
const med = sorted[Math.floor(sorted.length/2)], p95 = sorted[Math.floor(sorted.length*.95)];
console.log(`frame ms median=${med.toFixed(1)} p95=${p95.toFixed(1)} max=${Math.max(...frames).toFixed(1)} (SwiftShader headless, relative only)`);
await page.screenshot({ timeout:120000, path: SHOTS + '/mobile-portrait-volley.png' });
// menu portrait
await page.evaluate(() => document.getElementById('menuBtn').click());
await new Promise(r => setTimeout(r, 800));
await page.screenshot({ timeout:120000, path: SHOTS + '/mobile-portrait-menu.png' });
const menuBtnH = await page.evaluate(() => document.getElementById('testBtn').getBoundingClientRect().height);
check('menu button >=44px', menuBtnH >= 44, `h=${Math.round(menuBtnH)}`);
await ctx.close();
// ---- landscape ----
const land = await newMobilePage(844, 390);
check('landscape loads', await gotoGame(land.page, '?test&quality=low'), '844x390');
for (let i=0;i<40;i++){ if (await land.page.evaluate(()=>window.__game.getState().phase==='battle').catch(()=>false)) break;
  await new Promise(r=>setTimeout(r,1500)); }
await land.page.evaluate(()=>window.__game.setPaused(true));
const lpos = await land.page.evaluate(() => window.__game.unitScreenPos(1, 'a'));
await land.page.touchscreen.tap(lpos.x, lpos.y);
await new Promise(r => setTimeout(r, 600));
const lsel = await land.page.evaluate(() => window.__game.selectedNames());
check('landscape tap select', lsel.length === 1, JSON.stringify(lsel));
await land.page.screenshot({ timeout:120000, path: SHOTS + '/mobile-landscape-selected.png' });
await land.ctx.close();
check('zero console/page errors', errors.length === 0, JSON.stringify(errors.slice(0,5)));
console.log(failures ? `MOBILE QA FAILURES: ${failures}` : 'MOBILE QA ALL PASS');
await browser.close(); fwd.kill(); if (server) server.close();
process.exit(failures ? 1 : 0);
