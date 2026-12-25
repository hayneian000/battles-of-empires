// Lane S design geometry + tap proof (manual browser lane):
// desktop menu (historical first) + battle tray camera/aggregate,
// iPhone portrait battle taps. Screenshots docs/qa/screenshots/
// design-ui-*.png (gitignored QA artifacts).
//   npm run build && node tests/design-ui-geometry.mjs
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync, mkdirSync } from 'node:fs';
import http from 'node:http'; import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DIST = path.join(ROOT, 'dist'); const PORT = Number(process.env.QA_PORT || 4257);
const SHOTS = path.join(ROOT, 'docs/qa/screenshots'); mkdirSync(SHOTS, { recursive: true });
const MIME = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.wasm':'application/wasm' };
const server = http.createServer((req,res)=>{ const u=new URL(req.url,'http://x'); let rel=u.pathname;
  if (rel.endsWith('/')) rel += 'index.html'; const f = path.join(DIST, rel);
  if (existsSync(f) && statSync(f).isFile()) { res.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream'}); res.end(readFileSync(f)); }
  else { res.writeHead(404); res.end('nf'); } });
await new Promise(r => server.listen(PORT, '127.0.0.1', r));
const fwd = spawn('node', ['forwarder.mjs'], { cwd:'/home/hatch/workspace/browser-fix', stdio:'ignore' });
await new Promise(r => setTimeout(r, 700));
const policy = '/home/hatch/workspace/browser-fix/policy.txt';
const sha = createHash('sha256').update(readFileSync(policy)).digest('hex');
const browser = await chromium.launch({ executablePath:'/opt/meta-chromium/chrome',
  args:['--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--ignore-certificate-errors',
    '--proxy-server=http://127.0.0.1:18080',
    `--hatch-webgl-allowed-domains-file=${policy}`, `--hatch-webgl-allowed-domains-sha256=${sha}`] });
let failures = 0;
const check = (name, ok, detail='') => { process.stderr.write(`${ok?'PASS':'FAIL'} ${name}\n`); console.log(`${ok?'PASS':'FAIL'} ${name}${detail?': '+detail:''}`); if (!ok) failures++; };
const errors = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const stage = m => process.stderr.write(`[stage] ${m}\n`);

async function newPage(w, h, touch, seedLedger = false) {
  const ctx = await browser.newContext({ viewport:{width:w,height:h}, hasTouch:touch, isMobile:touch,
    userAgent: touch ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15' : undefined });
  if (seedLedger) await ctx.addInitScript(() => {
    try { localStorage.setItem('boe-consequence-ledger', JSON.stringify({
      title:'Agincourt', year:'1415', faction:'England', won:true, kills:210, losses:64,
      surviving:[{name:'Longbowmen',alive:44,initial:50},{name:'Men-at-arms',alive:31,initial:40}],
      destroyed:[], turningPoint:{t:420,text:'French cavalry breaks and routs.'} })); } catch {}
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(120000);
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.route('**/*', async route => { const u = new URL(route.request().url());
    if (u.hostname === 'example.com') {
      const body = await new Promise((resolve,reject)=>{ http.get({host:'127.0.0.1',port:PORT,path:u.pathname+u.search,headers:route.request().headers()},r=>{const c=[];r.on('data',d=>c.push(d));r.on('end',()=>resolve({status:r.statusCode,headers:{'content-type':r.headers['content-type']},body:Buffer.concat(c)}));}).on('error',reject); });
      await route.fulfill(body);
    } else await route.continue().catch(()=>{}); });
  stage(`goto ${w}x${h}`);
  await page.goto('https://example.com/?quality=low', { waitUntil:'commit', timeout:120000 });
  stage('committed');
  for (let i = 0; i < 360; i++) {
    if (await page.evaluate(() => !!window.__game).catch(()=>false)) break;
    if (i % 10 === 0) stage(`waiting __game ${i}`);
    await sleep(1000);
  }
  stage('__game ready');
  return { ctx, page };
}
async function tapSel(page, sel, touch) {
  const box = await page.evaluate(s => {
    const el = document.querySelector(s); if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x:r.x + r.width/2, y:r.y + r.height/2, w:r.width, h:r.height };
  }, sel);
  if (!box) return null;
  if (touch) await page.touchscreen.tap(box.x, box.y);
  else await page.mouse.click(box.x, box.y);
  await sleep(500);
  return box;
}
async function battleChecks(tag, page, touch, shot) { stage(`battle ${tag}`);
  await page.evaluate(async () => { await window.__game.startBattle({ seed: 7 }); });
  await sleep(1200);
  await page.evaluate(() => { window.__game.selectUnits([0,1,2]); window.__game.setPaused(true); });
  await sleep(600);
  const dom = await page.evaluate(() => {
    const disp = id => getComputedStyle(document.getElementById(id)).display;
    const rect = sel => { const r = document.querySelector(sel).getBoundingClientRect();
      return { x:r.x, y:r.y, w:r.width, h:r.height, right:r.right, bottom:r.bottom }; };
    return { pauseDisp: disp('pauseBtn'), speedDisp: disp('speedBtn'),
      touchDisp: disp('touchControls'),
      agg: document.querySelector('[data-ss="aggregate"]')?.textContent || '',
      selName: document.getElementById('selName')?.textContent || '',
      cam: rect('.tray-foot-cam'), foot: rect('.tray-foot'),
      tray: rect('#unitCards'), vw: innerWidth, vh: innerHeight,
      targets: ['.tray-pause','.tray-speed','.tray-zoom-in','.tray-zoom-out',
        '.tray-focus','.tray-box','.tray-clear'].map(s => rect(s)) };
  });
  check(`${tag} duplicate pause/speed hidden`, dom.pauseDisp === 'none' && dom.speedDisp === 'none');
  check(`${tag} floating touch column hidden`, dom.touchDisp === 'none');
  check(`${tag} multi-select aggregate panel`, /3 units/.test(dom.agg) && /3 units selected/.test(dom.selName), dom.agg);
  check(`${tag} tray inside viewport`, dom.tray.x >= -1 && dom.tray.right <= dom.vw + 1 && dom.tray.bottom <= dom.vh + 1,
    JSON.stringify(dom.tray));
  check(`${tag} tray targets >=44px`, dom.targets.every(t => t.w >= 43.5 && t.h >= 43.5),
    JSON.stringify(dom.targets.map(t => [Math.round(t.w), Math.round(t.h)])));
  const dist0 = await page.evaluate(() => window.__game.getCamera().dist);
  await tapSel(page, '.tray-zoom-in', touch);
  const dist1 = await page.evaluate(() => window.__game.getCamera().dist);
  check(`${tag} tray zoom-in tap zooms camera`, dist1 < dist0, `${dist0} -> ${dist1}`);
  await tapSel(page, '.tray-box', touch);
  const boxOn = await page.evaluate(() =>
    document.querySelector('.tray-box').classList.contains('on'));
  check(`${tag} tray box tap toggles box select`, boxOn);
  await tapSel(page, '.tray-box', touch);
  await page.evaluate(() => window.__game.setSimming?.(true));
  await sleep(400);
  await page.screenshot({ path: path.join(SHOTS, shot), timeout: 60000 });
  console.log('shot', shot);
  await page.evaluate(() => window.__game.setSimming?.(false));
}

// Desktop: menu order + ledger line, then battle.
{
  const { ctx, page } = await newPage(1280, 800, false, true);
  await sleep(800);
  const menu = await page.evaluate(() => {
    const y = id => document.getElementById(id).getBoundingClientRect().y + scrollY;
    const el = document.getElementById('menu');
    return { hist: y('historicalSection'), list: y('scenarioList'),
      sandbox: y('sandboxSection'), test: y('testBtn'),
      ledger: document.getElementById('consequenceLine').textContent,
      ledgerHidden: document.getElementById('consequenceLine').classList.contains('hidden'),
      scrollTop: el.scrollTop };
  });
  check('desktop menu historical before sandbox',
    menu.hist < menu.list && menu.list < menu.sandbox && menu.sandbox < menu.test,
    JSON.stringify(menu));
  check('desktop menu consequence ledger shown',
    !menu.ledgerHidden && /Longbowmen \(44\/50\)/.test(menu.ledger), menu.ledger);
  await page.evaluate(() => window.__game.setSimming?.(true)); await sleep(300);
  await page.screenshot({ path: path.join(SHOTS, 'design-ui-menu-desktop.png'), timeout: 60000 });
  await page.evaluate(() => window.__game.setSimming?.(false));
  console.log('shot design-ui-menu-desktop.png');
  await battleChecks('desktop', page, false, 'design-ui-battle-desktop.png');
  // Results: fast-forward the idle army battle to a decision.
  let phase = '';
  for (let i = 0; i < 12; i++) {
    phase = await page.evaluate(() => {
      window.__game.setPaused(false); window.__game.simulate(45);
      return window.__game.getState().phase; });
    if (phase === 'results') break;
  }
  check('results reached by simulation', phase === 'results', phase);
  if (phase === 'results') {
    await sleep(2200);
    const res = await page.evaluate(() => ({
      hidden: document.getElementById('results').classList.contains('hidden'),
      table: document.getElementById('resTable').textContent,
      ledger: localStorage.getItem('boe-consequence-ledger') || '' }));
    check('results visible with kills/losses/turning/ledger',
      !res.hidden && /Kills credited/.test(res.table) && /Losses/.test(res.table) &&
      /Regiments surviving/.test(res.table) && /Aftermath ledger/.test(res.table),
      res.table.replace(/\s+/g,' ').slice(0, 300));
    check('results ledger saved', /surviving/.test(res.ledger));
    await page.evaluate(() => window.__game.setSimming?.(true)); await sleep(300);
    await page.screenshot({ path: path.join(SHOTS, 'design-ui-results-desktop.png'), timeout: 60000 });
    console.log('shot design-ui-results-desktop.png');
  }
  await ctx.close();
}
// Mobile portrait battle taps.
{
  const { ctx, page } = await newPage(402, 874, true);
  await battleChecks('mobile', page, true, 'design-ui-battle-mobile.png');
  await ctx.close();
}
check('no page/console errors', errors.length === 0, errors.slice(0,3).join(' | '));
await browser.close(); server.close(); fwd.kill();
console.log(failures ? `${failures} FAILURES` : 'ALL PASS');
process.exit(failures ? 1 : 0);
