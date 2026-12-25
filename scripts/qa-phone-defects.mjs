// Phone defect proof (PR5 D01-D04, D08, D11, D12, D18, D19, D23, D24):
// real Chromium, touch taps at control centres, geometry assertions.
//   npm run build && node scripts/qa-phone-defects.mjs [live]
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync, mkdirSync } from 'node:fs';
import http from 'node:http'; import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DIST = path.join(ROOT, 'dist'); const PORT = Number(process.env.QA_PORT || 4271);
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
const check = (name, ok, detail='') => { console.log(`${ok?'PASS':'FAIL'} ${name}${detail?': '+detail:''}`); if (!ok) failures++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function newPage(w,h,touch=true){
  const ctx = await browser.newContext({ viewport:{width:w,height:h}, hasTouch:touch, isMobile:touch,
    userAgent: touch ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15' : undefined });
  const page = await ctx.newPage(); page.setDefaultTimeout(120000);
  page.on('pageerror', e=>{console.log('PAGEERROR',e.message);errors.push('pageerror: '+e.message);});
  page.on('response',r=>console.log('RESP',r.status(),r.url().slice(0,90)));
  page.on('requestfailed',r=>console.log('REQFAIL',r.url(),r.failure()?.errorText)); page.on('console', m=>{ console.log('CONSOLE',m.type(),m.text().slice(0,160)); if(m.type()==='error') errors.push('console: '+m.text()); });
  if (!LIVE) await page.route('**/*', async route => { const u=new URL(route.request().url());
    if (u.hostname==='example.com') {
      const body = await new Promise((resolve,reject)=>{ http.get({host:'127.0.0.1',port:PORT,path:u.pathname+u.search,headers:route.request().headers()},r=>{const c=[];r.on('data',d=>c.push(d));r.on('end',()=>resolve({status:r.statusCode,headers:{'content-type':r.headers['content-type']},body:Buffer.concat(c)}));}).on('error',reject); });
      await route.fulfill(body);
    } else await route.continue().catch(()=>{}); });
  await page.addInitScript(()=>{ const orig=window.requestAnimationFrame.bind(window);
    let queue=[]; window.__freezeRaf=true;
    window.requestAnimationFrame=cb=>{ if(window.__freezeRaf){queue.push(cb);return queue.length;} return orig(cb); };
    window.__stepRaf=()=>{ const q=queue; queue=[]; q.forEach(cb=>cb(performance.now())); }; });
  console.log('goto',w,h); await page.goto((LIVE?'https://hayneian000.github.io/battles-of-empires/':'https://example.com/')+'?quality=low',
    { waitUntil:'commit', timeout:120000 });
  console.log('committed'); for (let i=0;i<60;i++){ if(i%10===0) console.log('wait __game',i); if (await Promise.race([page.evaluate(()=>!!window.__game).catch(()=>false),sleep(5000).then(()=>false)])) break; await sleep(1000); }
  await page.evaluate(()=>window.__game.setSimming?.(true));
  return {ctx,page};
}
// Geometry of every visible button matching sel: size, centre hit-test.
const probe = (page, sel) => page.evaluate(s => [...document.querySelectorAll(s)].map(el=>{el.scrollIntoView?.({block:'nearest',inline:'nearest'});return el;})
  .filter(el => { const r=el.getBoundingClientRect(), cs=getComputedStyle(el);
    return r.width>0 && r.height>0 && cs.display!=='none' && cs.visibility!=='hidden'; })
  .map(el => { const r=el.getBoundingClientRect(), cx=r.x+r.width/2, cy=r.y+r.height/2;
    const hit=document.elementFromPoint(cx,cy);
    return { label:(el.getAttribute('aria-label')||el.textContent||'').trim().replace(/\s+/g,' ').slice(0,40),
      x:Math.round(r.x), y:Math.round(r.y), w:Math.round(r.width), h:Math.round(r.height),
      right:Math.round(r.right), bottom:Math.round(r.bottom),
      inView: r.x>=-1 && r.y>=-1 && r.right<=innerWidth+1 && r.bottom<=innerHeight+1,
      hitSelf: !!hit && (hit===el || el.contains(hit)),
      hitLabel: hit ? (hit.getAttribute?.('aria-label')||hit.className||hit.tagName) : 'none' }; }), sel);
async function tap(page, sel){
  const box = await page.evaluate(s=>{ const el=document.querySelector(s); if(!el) return null;
    el.scrollIntoView?.({block:'nearest',inline:'nearest'});
    const r=el.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; }, sel);
  if (!box) return false;
  await sleep(250); await page.touchscreen.tap(box.x, box.y); await sleep(450); return true;
}
async function shot(page,name){ try{ await page.evaluate(()=>{window.__game.setSimming?.(false);window.__stepRaf?.();}); await sleep(900);
  const cdp=await page.context().newCDPSession(page);
  const {data}=await cdp.send('Page.captureScreenshot',{format:'png',fromSurface:false});
  const {writeFileSync}=await import('node:fs'); writeFileSync(path.join(SHOTS,name),Buffer.from(data,'base64'));
  await page.evaluate(()=>{window.__freezeRaf=true;window.__game.setSimming?.(true);}); console.log('shot',name);
 }catch(e){ console.log('SHOT FAIL',name,e.message); failures++; } }
const overlap = (a,b)=> a && b && a.x < b.right && b.x < a.right && a.y < b.bottom && b.y < a.bottom;

async function battleChecks(tag,w,h){
  const {ctx,page} = await newPage(w,h);
  await page.evaluate(async()=>{ await window.__game.startBattle({seed:7}); });
  await sleep(1500);
  await page.evaluate(()=>{ window.__game.selectUnits([1]); window.__game.setPaused(true); });
  await sleep(700);
  const geo = await page.evaluate(()=>{
    const rect=s=>{const el=document.querySelector(s); if(!el) return null; const r=el.getBoundingClientRect();
      return {x:r.x,y:r.y,w:r.width,h:r.height,right:r.right,bottom:r.bottom};};
    const stats=document.getElementById('selStats');
    const card=document.querySelector('.unit-card');
    const portrait=card?.querySelector('.uc-portrait')?.getBoundingClientRect();
    const bars=[...(card?.querySelectorAll('.bar')||[])].map(b=>b.getBoundingClientRect().height);
    return { panel:rect('#selPanel'), top:rect('#topbar'), tray:rect('#unitCards'),
      form:rect('#formSelect'), statsH:stats?stats.getBoundingClientRect().height:0,
      statsScroll:stats?stats.scrollHeight:0, vw:innerWidth, vh:innerHeight,
      portraitH:portrait?portrait.height:0, bars,
      leftStack:rect('#leftStack'), advisor:rect('#advisor:not(.hidden)') };
  });
  const orders = await probe(page, '#orderBtns .obtn');
  const trayBtns = await probe(page, '.tray-foot button');
  console.log(tag, JSON.stringify({geo, orders:orders.map(o=>[o.label,o.w,o.h,o.hitSelf]),
    tray:trayBtns.map(o=>[o.label,o.x,o.y,o.w,o.h,o.hitSelf,o.hitLabel])}));
  check(`${tag} D01 order buttons >=44px both dims`, orders.length>0 && orders.every(o=>o.w>=44&&o.h>=44),
    JSON.stringify(orders.map(o=>[o.label,o.w,o.h])));
  check(`${tag} D01 order button centres tappable`, orders.every(o=>o.hitSelf),
    JSON.stringify(orders.filter(o=>!o.hitSelf)));
  check(`${tag} D01 formation select inside panel`, !!geo.form && geo.form.x>=geo.panel.x-1 && geo.form.right<=geo.panel.right+1,
    JSON.stringify({form:geo.form,panel:geo.panel}));
  check(`${tag} D01 men/morale area visible`, geo.statsH>=34, `statsH=${Math.round(geo.statsH)}`);
  check(`${tag} D01 panel clear of topbar and tray`, !overlap(geo.panel,geo.top) && !overlap(geo.panel,geo.tray),
    JSON.stringify({panel:geo.panel,top:geo.top,tray:geo.tray}));
  check(`${tag} D02/D04 tray centres tappable`, trayBtns.every(o=>o.hitSelf),
    JSON.stringify(trayBtns.filter(o=>!o.hitSelf)));
  check(`${tag} D02/D04 tray buttons in viewport`, trayBtns.every(o=>o.inView),
    JSON.stringify(trayBtns.filter(o=>!o.inView)));
  check(`${tag} D08 card portrait+bars visible`, geo.portraitH>=18 && geo.bars.every(x=>x>=4),
    `portrait=${Math.round(geo.portraitH)} bars=${geo.bars}`);
  // Real taps: zoom out, each filter, collapse/expand, general.
  const dist0 = await page.evaluate(()=>window.__game.getCamera().dist);
  await tap(page,'.tray-zoom-out');
  const dist1 = await page.evaluate(()=>window.__game.getCamera().dist);
  check(`${tag} tap zoom-out zooms`, dist1>dist0, `${Math.round(dist0)}->${Math.round(dist1)}`);
  for (const f of ['melee','missile','cav','all']){
    await tap(page,`.tray-tab[data-filter="${f}"]`);
    const on = await page.evaluate(ff=>document.querySelector(`.tray-tab[data-filter="${ff}"]`)?.classList.contains('on'), f);
    check(`${tag} tap filter ${f}`, !!on);
  }
  await tap(page,'.tray-collapse');
  let collapsed = await page.evaluate(()=>document.getElementById('unitCards').classList.contains('tray-collapsed'));
  check(`${tag} tap collapse tray`, collapsed);
  console.log(tag,'collapsed probe',JSON.stringify(await probe(page,'.tray-foot button')));
  await tap(page,'.tray-collapse');
  collapsed = await page.evaluate(()=>document.getElementById('unitCards').classList.contains('tray-collapsed'));
  check(`${tag} tap expand tray`, !collapsed);
  await tap(page,'.tray-medallion');
  const sel = await page.evaluate(()=>window.__game.selectedNames());
  check(`${tag} tap general medallion selects`, sel.length===1, JSON.stringify(sel));
  await page.evaluate(()=>{ window.__game.selectUnits([1]); window.__game.setPaused(true); });
  await sleep(500);
  await shot(page,`phone-${tag}-selected.png`);
  await ctx.close();
}

const ONLY=process.env.QA_ONLY||'';
if(!ONLY||ONLY==='portrait') await battleChecks('portrait-390x844',390,844);
if(!ONLY||ONLY==='small') await battleChecks('portrait-375x667',375,667);
if(!ONLY||ONLY==='landscape') await battleChecks('landscape-844x390',844,390);
if(!ONLY||ONLY==='wide') await battleChecks('landscape-932x430',932,430);

if(!ONLY||ONLY==='deploy') { // D03 deployment landscape: Auto-deploy tap must not start the battle.
{
  const {ctx,page} = await newPage(844,390);
  await page.evaluate(async()=>{ await window.__game.startDeployment('plevna','b',7); });
  await sleep(1500);
  await page.evaluate(()=>window.__game.selectUnits([0]));
  await sleep(600);
  const btns = await probe(page,'#deployPanel button');
  console.log('deploy', JSON.stringify(btns));
  check('D03 deployment centres tappable', btns.every(o=>o.hitSelf), JSON.stringify(btns.filter(o=>!o.hitSelf)));
  check('D18 deployment targets >=44px', btns.every(o=>o.h>=44&&o.w>=44), JSON.stringify(btns.map(o=>[o.label,o.w,o.h])));
  await shot(page,'phone-landscape-deployment.png');
  await tap(page,'#deployPanel [data-act="auto"]');
  const phase = await page.evaluate(()=>window.__game.getState().phase);
  check('D03 tap Auto-deploy does not start battle', phase==='deployment', phase);
  await tap(page,'#deployPanel [data-act="reset"]');
  const phase2 = await page.evaluate(()=>window.__game.getState().phase);
  check('D03 tap Historical does not start battle', phase2==='deployment', phase2);
  await ctx.close();
}
}
if(!ONLY||ONLY==='briefing') { // D19 briefing To Battle reachable without scrolling; D23 touch wording; D18 chips.
{
  const {ctx,page} = await newPage(390,844);
  await sleep(800);
  await page.evaluate(()=>{ const c=[...document.querySelectorAll('.sc-card')][0]; c?.click(); });
  await sleep(900);
  const brief = await page.evaluate(()=>{
    const r=document.getElementById('briefStart').getBoundingClientRect();
    const chips=[...document.querySelectorAll('#briefing .seg button')].map(b=>b.getBoundingClientRect().height);
    return {y:r.y,bottom:r.bottom,vh:innerHeight,chips}; });
  console.log('briefing',JSON.stringify(brief));
  check('D19 To Battle visible without scroll', brief.y>=0 && brief.bottom<=brief.vh, JSON.stringify(brief));
  check('D18 briefing chips >=44px', brief.chips.every(x=>x>=44), JSON.stringify(brief.chips));
  await shot(page,'phone-portrait-briefing.png');
  const help = await page.evaluate(()=>document.getElementById('help')?.textContent||'');
  check('D23 help has no desktop-only wording on phone', !/left-click|right-click|right-drag|WASD/.test(help),
    help.replace(/\s+/g,' ').slice(0,200));
  await ctx.close();
}
}
if(!ONLY||ONLY==='results') { // D24 results landscape buttons visible.
{
  const {ctx,page} = await newPage(844,390);
  await page.evaluate(async()=>{ await window.__game.startBattle({seed:7}); });
  await sleep(1200);
  await page.evaluate(()=>window.__game.finishBattle('a','QA finish.'));
  const phase=await page.evaluate(()=>window.__game.getState().phase);
  await sleep(1500);
  const btns = await probe(page,'#results button');
  console.log('results',phase,JSON.stringify(btns));
  check('D24 results reached', phase==='results', phase);
  check('D24 results buttons in viewport+tappable', btns.length>0 && btns.every(o=>o.inView&&o.hitSelf),
    JSON.stringify(btns));
  await shot(page,'phone-landscape-results.png');
  await ctx.close();
}
}
if(!ONLY||ONLY==='desktop') { // desktop regression geometry.
{
  const {ctx,page} = await newPage(1366,768,false);
  await page.evaluate(async()=>{ await window.__game.startBattle({seed:7}); });
  await sleep(1500);
  await page.evaluate(()=>{window.__game.selectUnits([1]);window.__game.setPaused(true);});
  await sleep(600);
  const orders = await probe(page,'#orderBtns .obtn');
  const trayBtns = await probe(page,'.tray-foot button');
  check('desktop panel/tray centres clickable', orders.every(o=>o.hitSelf)&&trayBtns.every(o=>o.hitSelf),
    JSON.stringify([...orders,...trayBtns].filter(o=>!o.hitSelf)));
  await shot(page,'phone-desktop-regression.png');
  await ctx.close();
}
}
check('zero console/page errors', errors.length===0, errors.slice(0,5).join(' | '));
console.log(failures?`PHONE QA FAILURES: ${failures}`:'PHONE QA ALL PASS');
await browser.close(); fwd.kill(); if(server) server.close();
process.exit(failures?1:0);
