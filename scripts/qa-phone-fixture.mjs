// CSS geometry fixture: real Chromium + the game's own index.html CSS,
// DOM replicated from hud.ts/deployment.ts. Used when the full bundle
// cannot load under VM contention; labelled fixture evidence, not a
// substitute for the actual-game run in qa-phone-defects.mjs.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, mkdirSync } from 'node:fs';
import path from 'node:path'; import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SHOTS = path.join(ROOT, 'docs/qa/screenshots'); mkdirSync(SHOTS, { recursive: true });
let html = readFileSync(path.join(ROOT, 'index.html'), 'utf8');
html = html.replace(/<script type="module"[^>]*><\/script>/, '')
  .replace(/<script>[\s\S]*?WebGL probe[\s\S]*?<\/script>/, '');
const card = i => `<button class="unit-card"><span class="uc-count">48/91</span>
  <span class="bar hp"><i style="width:53%"></i></span><span class="bar mo"><i style="width:62%"></i></span>
  <span class="uc-portrait"><svg viewBox="0 0 10 10"><rect width="10" height="10" fill="#7a4"/></svg></span>
  <span class="uc-name">1st Line Infantry ${i}</span><span class="uc-state">Steady - holding fire</span>
  <span class="uc-role">R</span></button>`;
const fixture = `
<div id="topbar"><div id="balanceWrap"><div id="balanceBar"><div id="balPlayer" style="width:48%"></div><div id="balEnemy"></div></div>
<div id="balText"><span>You 480 (19 routing)</span><span>Enemy 512</span></div></div><div id="clock">7:00</div>
<div id="objectiveBar">Hold the ridge</div></div>
<div id="leftStack"><div id="toasts"><div class="toast">Toast that must not cover panel</div></div></div>
<div id="selPanel" class="sc-panel">
  <button id="selClose">x</button><div id="selName">1st Line</div>
  <div id="selStats"><div class="sc-compact-head"><span class="sc-compact-name">1st Line Infantry</span>
  <span class="sc-compact-meta">48/91 men - morale 62</span></div>
  <div class="sc-bars"><div class="sc-bar-row">HP<span class="sc-bar"><i style="width:53%"></i></span><b>53%</b></div>
  <div class="sc-bar-row">MO<span class="sc-bar"><i style="width:62%"></i></span><b>62</b></div></div></div>
  <div class="sc-orders" id="orderBtns">
    <div class="sc-order-group"><span class="sc-order-label">Move</span><div class="sc-order-btns">
      <button class="obtn">Run</button><button class="obtn">Halt</button><button class="obtn">Withdraw north</button></div></div>
    <div class="sc-order-group"><span class="sc-order-label">Fire</span><div class="sc-order-btns">
      <button class="obtn">Fire ON</button><button class="obtn">Melee mode</button><button class="obtn">Auto-retreat</button></div></div>
    <div class="sc-order-group"><span class="sc-order-label">Formation</span><div class="sc-order-btns">
      <label class="form-dd"><span>Formation</span><select id="formSelect">
      <option>Line - 68% fire</option><option>Square - anti-cavalry</option></select></label>
      <button class="obtn">Guard</button></div></div>
    <div class="sc-order-group"><span class="sc-order-label">Details</span><div class="sc-order-btns">
      <button class="obtn">More</button></div></div>
  </div></div>
<div id="unitCards"><div class="tray-frame">
  <div class="tray-scroll">${[1,2,3,4,5,6].map(card).join('')}</div>
  <div class="tray-foot">
    <div class="tray-foot-l"><button class="tray-round tray-pause" aria-label="Pause">||</button>
    <button class="tray-round tray-speed" aria-label="Speed">1x</button>
    <button class="tray-round tray-collapse" aria-label="Collapse tray">v</button></div>
    <div class="tray-foot-cam"><button class="tray-round tray-zoom-out" aria-label="Zoom out">-</button>
    <button class="tray-round tray-focus" aria-label="Focus">o</button>
    <button class="tray-round tray-zoom-in" aria-label="Zoom in">+</button>
    <button class="tray-round tray-box" aria-label="Box select">[]</button></div>
    <button class="tray-medallion" aria-label="General" style="background:#a33">G</button>
    <div class="tray-foot-r"><div class="tray-tabs">
      <button class="tray-tab on" data-filter="all">All</button><button class="tray-tab" data-filter="melee">Melee</button>
      <button class="tray-tab" data-filter="missile">Missile</button><button class="tray-tab" data-filter="cav">Cav</button>
    </div></div>
    <button class="tray-round tray-clear" aria-label="Deselect">x</button>
  </div></div></div>
<div id="deployPanel" class="hidden"><div class="deploy-scroll">
  <div class="deploy-head"><b>Deployment</b><span class="deploy-pts">40 pts</span></div>
  <div class="deploy-sub">1st Division - drag to move, tap ground to place</div>
  <div class="deploy-row"><button class="obtn">Rotate 15</button><button class="obtn">Rotate -15</button>
  <select><option>line</option></select></div>
  <div class="deploy-row"><button class="obtn deploy-dig">Earthworks (20 pts)</button>
  <button class="obtn deploy-dig">Chevaux (10 pts)</button></div>
  <div class="deploy-row"><button class="obtn" data-act="auto">Auto-deploy</button>
  <button class="obtn" data-act="reset">Historical</button><button class="obtn" data-act="exit">Exit</button></div>
  </div><button id="deployStartBtn">Start Battle</button></div>
<script>
document.getElementById('menu').classList.add('hidden');
for (const id of ['topbar','leftStack','selPanel','unitCards','deployPanel']) {
  const els=[...document.querySelectorAll('#'+id)]; els.slice(0,-1).forEach(e=>e.remove()); }
document.querySelectorAll('.tray-tab').forEach(t=>t.onclick=()=>{
  document.querySelectorAll('.tray-tab').forEach(x=>x.classList.remove('on')); t.classList.add('on');});
document.querySelector('.tray-collapse').onclick=e=>{
  const u=document.getElementById('unitCards'); u.classList.toggle('tray-collapsed');
  document.body.classList.toggle('tray-collapsed');};
document.querySelector('.tray-medallion').onclick=()=>{window.__general=true;};
document.querySelector('.tray-zoom-out').onclick=()=>{window.__zoom=(window.__zoom||0)+1;};
document.querySelectorAll('#deployPanel [data-act]').forEach(b=>b.onclick=()=>{window.__deploy=b.dataset.act;});
</script>`;
html = html.replace('</body>', fixture + '</body>');
const fwd = spawn('node', ['forwarder.mjs'], { cwd:'/home/hatch/workspace/browser-fix', stdio:'ignore' });
await new Promise(r=>setTimeout(r,700));
const policy='/home/hatch/workspace/browser-fix/policy.txt';
const sha=createHash('sha256').update(readFileSync(policy)).digest('hex');
const browser=await chromium.launch({executablePath:'/opt/meta-chromium/chrome',
  args:['--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--ignore-certificate-errors',
  '--proxy-server=http://127.0.0.1:18080',`--hatch-webgl-allowed-domains-file=${policy}`,
  `--hatch-webgl-allowed-domains-sha256=${sha}`]});
let failures=0; const errors=[];
const check=(n,ok,d='')=>{console.log(`${ok?'PASS':'FAIL'} ${n}${d?': '+d:''}`); if(!ok)failures++;};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function pageAt(w,h){
  const ctx=await browser.newContext({viewport:{width:w,height:h},hasTouch:true,isMobile:true,
    userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15'});
  const page=await ctx.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  await page.setContent(html,{waitUntil:'load',timeout:60000});
  await sleep(400); return {ctx,page};
}
const probe=(page,sel)=>page.evaluate(s=>[...document.querySelectorAll(s)].map(el=>{el.scrollIntoView({block:'nearest',inline:'nearest'});return el;})
  .filter(el=>{const r=el.getBoundingClientRect();return r.width>0&&r.height>0;})
  .map(el=>{const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
    return{label:(el.getAttribute('aria-label')||el.textContent).trim().slice(0,30),
    x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height),
    right:Math.round(r.right),bottom:Math.round(r.bottom),
    inView:r.x>=-1&&r.y>=-1&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1,
    hitSelf:!!hit&&(hit===el||el.contains(hit))};}),sel);
async function tap(page,sel){
  const b=await page.evaluate(s=>{const el=document.querySelector(s);el.scrollIntoView({block:'nearest',inline:'nearest'});
    const r=el.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};},sel);
  await sleep(200); await page.touchscreen.tap(b.x,b.y); await sleep(350);
}
for(const [tag,w,h] of [['portrait-390x844',390,844],['portrait-375x667',375,667],
                        ['landscape-844x390',844,390],['landscape-932x430',932,430]]){
  const {ctx,page}=await pageAt(w,h);
  const orders=await probe(page,'#orderBtns .obtn');
  const tray=await probe(page,'.tray-foot button');
  const geo=await page.evaluate(()=>{const r=s=>{const b=document.querySelector(s).getBoundingClientRect();
    return{x:b.x,y:b.y,w:b.width,h:b.height,right:b.right,bottom:b.bottom};};
    return{panel:r('#selPanel'),top:r('#topbar'),tray:r('#unitCards'),form:r('#formSelect'),
    statsH:document.getElementById('selStats').getBoundingClientRect().height,
    portraitH:document.querySelector('.uc-portrait').getBoundingClientRect().height};});
  console.log(tag,JSON.stringify({geo,orders:orders.map(o=>[o.label,o.w,o.h,o.hitSelf]),
    tray:tray.map(o=>[o.label,o.x,o.y,o.w,o.h,o.hitSelf])}));
  check(`${tag} D01 orders >=44 + tappable`,orders.every(o=>o.w>=44&&o.h>=44&&o.hitSelf));
  check(`${tag} D01 form in panel, stats visible`,geo.form.right<=geo.panel.right+1&&geo.statsH>=34,
    `statsH=${Math.round(geo.statsH)}`);
  const ov=(a,b)=>a.x<b.right&&b.x<a.right&&a.y<b.bottom&&b.y<a.bottom;
  check(`${tag} D01 panel clear topbar/tray`,!ov(geo.panel,geo.top)&&!ov(geo.panel,geo.tray));
  check(`${tag} D02/D04 tray tappable+in view`,tray.every(o=>o.hitSelf&&o.inView),
    JSON.stringify(tray.filter(o=>!o.hitSelf||!o.inView)));
  check(`${tag} D08 portrait visible`,geo.portraitH>=18,`h=${Math.round(geo.portraitH)}`);
  await tap(page,'.tray-zoom-out');
  check(`${tag} tap zoom-out`,await page.evaluate(()=>window.__zoom===1));
  for(const f of ['melee','missile','cav','all']){
    await tap(page,`.tray-tab[data-filter="${f}"]`);
    check(`${tag} tap filter ${f}`,await page.evaluate(ff=>
      document.querySelector(`.tray-tab[data-filter="${ff}"]`).classList.contains('on'),f));
  }
  await tap(page,'.tray-collapse');
  check(`${tag} tap collapse`,await page.evaluate(()=>
    document.getElementById('unitCards').classList.contains('tray-collapsed')));
  await tap(page,'.tray-collapse');
  await tap(page,'.tray-medallion');
  check(`${tag} tap general`,await page.evaluate(()=>window.__general===true));
  await page.screenshot({path:path.join(SHOTS,`phone-fixture-${tag}.png`),timeout:60000});
  console.log('shot',`phone-fixture-${tag}.png`);
  await ctx.close();
}
{ // D03 deployment landscape
  const {ctx,page}=await pageAt(844,390);
  await page.evaluate(()=>{document.getElementById('selPanel').classList.add('hidden');
    document.getElementById('deployPanel').classList.remove('hidden');});
  await sleep(300);
  const btns=await probe(page,'#deployPanel button');
  console.log('deploy',JSON.stringify(btns));
  check('D03 deploy centres tappable',btns.every(o=>o.hitSelf),JSON.stringify(btns.filter(o=>!o.hitSelf)));
  check('D18 deploy targets >=44',btns.every(o=>o.w>=44&&o.h>=44));
  await page.screenshot({path:path.join(SHOTS,'phone-fixture-landscape-deployment.png'),timeout:60000});
  await tap(page,'#deployPanel [data-act="auto"]');
  check('D03 tap Auto-deploy (not Start)',await page.evaluate(()=>window.__deploy)==='auto');
  await tap(page,'#deployPanel [data-act="reset"]');
  check('D03 tap Historical (not Start)',await page.evaluate(()=>window.__deploy)==='reset');
  await ctx.close();
}
check('zero page errors',errors.length===0,errors.join(' | '));
console.log(failures?`FIXTURE FAILURES: ${failures}`:'FIXTURE ALL PASS');
await browser.close(); fwd.kill();
process.exit(failures?1:0);
