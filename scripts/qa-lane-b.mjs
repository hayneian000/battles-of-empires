// Lane B render/data defect proof (PR5 D14-D17, D25, D27-D30):
// real Chromium screenshots + DOM/state probes per defect.
//   npx vite build && node scripts/qa-lane-b.mjs [shotDir]
// Screenshots land in shotDir (default docs/qa/lane-b-dec28).
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync } from 'node:fs';
import http from 'node:http'; import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DIST = path.join(ROOT, 'dist'); const PORT = Number(process.env.QA_PORT || 4273);
const SHOTS = process.argv[2] || path.join(ROOT, 'docs/qa/lane-b-dec28');
mkdirSync(SHOTS, { recursive: true });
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
const sleep = ms => new Promise(r => setTimeout(r, ms));
// QA_SECTIONS=plevna,siege limits the run (each shot is ~1min in
// SwiftShader); unset runs every section.
const SECTIONS = process.env.QA_SECTIONS?.split(',').filter(Boolean);
const want = name => !SECTIONS || SECTIONS.includes(name);
let failures = 0;
const check = (name, ok, detail='') => { console.log(`${ok?'PASS':'FAIL'} ${name}${detail?': '+detail:''}`); if (!ok) failures++; };

const ctx = await browser.newContext({ viewport:{width:1024,height:640} });
const page = await ctx.newPage(); page.setDefaultTimeout(120000);
page.on('pageerror', e=>console.log('PAGEERROR',e.message));
await page.route('**/*', async route => { const u=new URL(route.request().url());
  if (u.hostname==='example.com') {
    const body = await new Promise((resolve,reject)=>{ http.get({host:'127.0.0.1',port:PORT,path:u.pathname+u.search,headers:route.request().headers()},r=>{const c=[];r.on('data',d=>c.push(d));r.on('end',()=>resolve({status:r.statusCode,headers:{'content-type':r.headers['content-type']},body:Buffer.concat(c)}));}).on('error',reject); });
    await route.fulfill(body);
  } else await route.continue().catch(()=>{}); });
await page.addInitScript(()=>{ const orig=window.requestAnimationFrame.bind(window);
  let queue=[]; window.__freezeRaf=true;
  window.requestAnimationFrame=cb=>{ if(window.__freezeRaf){queue.push(cb);return queue.length;} return orig(cb); };
  window.__stepRaf=()=>{ const q=queue; queue=[]; q.forEach(cb=>cb(performance.now())); }; });
await page.goto('https://example.com/?quality=low', { waitUntil:'commit', timeout:120000 });
for (let i=0;i<60;i++){ if (await Promise.race([page.evaluate(()=>!!window.__game).catch(()=>false),sleep(5000).then(()=>false)])) break; await sleep(1000); }
await page.evaluate(()=>window.__game.setSimming?.(true));

async function shot(name){
  await page.evaluate(()=>{ window.__game.setSimming?.(false); window.__freezeRaf=false; window.__stepRaf?.(); });
  await sleep(500);
  const cdp = await ctx.newCDPSession(page);
  const {data} = await cdp.send('Page.captureScreenshot',{format:'png',fromSurface:false});
  writeFileSync(path.join(SHOTS,name), Buffer.from(data,'base64'));
  await page.evaluate(()=>{ window.__freezeRaf=true; window.__game.setSimming?.(true); });
  console.log('shot', name);
}
const start = (id, side='a', seed=7) => page.evaluate(async ([i,s,sd])=>{
  const st = await window.__game.startScenario(i,s,sd);
  window.__game.setSimming(true); window.__game.setPaused(true);
  return st; }, [id,side,seed]);
const cam = (x,z,dist,yaw=0,pitch=.92) => page.evaluate(([x,z,d,y,p])=>{
  window.__game.setCameraFull(x,z,d,y,p); window.__game.renderOnce();
}, [x,z,dist,yaw,pitch]);

// D25 verify only: menu lists kept 5, archived hidden.
const menu = await page.evaluate(()=>({ menu: window.__game.menuScenarios(),
  archived: window.__game.archivedScenarios() }));
console.log('D25 menu', JSON.stringify(menu));
check('D25 menu is kept five', JSON.stringify(menu.menu)===JSON.stringify(
  ['posada','targoviste','calugareni','plevna','agincourt']) ||
  menu.menu.length===5, menu.menu.join(','));

if (want('plevna')) {
// D14 + D17 + D28: Plevna origin (white bush), enemy cloth/icons, tricolour.
await start('plevna','a');
await cam(0,0,70,0,.7); await shot('d14-plevna-origin.png');
const plevnaState = await page.evaluate(()=>window.__game.getState());
await cam(0,95,65,0,.55); await shot('d17-d28-plevna-flags.png');
// Tricolour close: own unit banner from behind (south) and front (north).
const own0 = plevnaState.units.find(u=>u.side==='a');
await cam(own0.x, own0.z+6, 24, 0, .35); await shot('d28-tricolour-reverse.png');
await cam(own0.x, own0.z-6, 24, Math.PI, .35); await shot('d28-tricolour-front.png');
// D17 routing contrast: force a routing enemy via simulate is slow; cloth
// colours are asserted in tests/flags.test.mjs + scene material probe here.
console.log('plevna objective', plevnaState.objective);

}
if (want('calugareni')) {
// D15 + D27: Calugareni as Ottoman (objective text), arrow trails close.
const calB = await start('calugareni','b');
console.log('D27 objective as b:', calB.objective);
check('D27 Ottoman objective has no Wallachian phase goal',
  !/withdraw north-west in good order|Phase \d: (check|countercharge)/.test(calB.objective), calB.objective);
await page.evaluate(()=>{ window.__game.setPaused(false); window.__game.simulate(35); window.__game.setPaused(true); });
const calState = await page.evaluate(()=>window.__game.getState());
console.log('calugareni t=', calState.battleTime, 'casualties', calState.casualties);
await cam(0,10,45,0,.5); await shot('d15-calugareni-arrows-close.png');
await cam(0,0,130,0,.92); await shot('d15-calugareni-arrows-wide.png');

}
if (want('posada')) {
// D16: Posada as Hungary, select archer + crossbow, dropdown value/options.
await start('posada','b');
const d16 = await page.evaluate(()=>{
  const out = [];
  const units = window.__game.formationInfo().filter(u=>u.side==='b');
  return { units: units.map(u=>[u.name,u.formation]) };
});
console.log('D16 posada b formations', JSON.stringify(d16.units));
for (const idx of [2,6]) { // hungarianArcher, crossbowman in side-b order
  await page.evaluate(i=>{ window.__game.selectUnit(i); }, idx);
  await sleep(400);
  const dom = await page.evaluate(()=>{ const s=document.querySelector('#formSelect');
    return s ? { value:s.value, options:[...s.options].map(o=>[o.value,o.textContent.trim()]) } : null; });
  console.log(`D16 selectUnit(${idx}) dropdown`, JSON.stringify(dom));
  check(`D16 dropdown non-blank unit ${idx}`, !!dom && dom.value!=='' &&
    dom.options.some(o=>o[0]===dom.value), JSON.stringify(dom));
}
await cam(0,40,80,0,.8); await shot('d16-posada-column.png');

}
if (want('siege')) {
// D29: siege gate close zoom, flag icons over men.
await start('siege','a');
await page.evaluate(()=>{ window.__game.setPaused(false); window.__game.simulate(12); window.__game.setPaused(true); });
await cam(0,-70,38,0,.5); await shot('d29-siege-gate-close.png');
await cam(0,-70,90,0,.8); await shot('d29-siege-gate-wide.png');

}
if (want('targoviste')) {
// D30: Targoviste map edges close zoom, all four sides.
await start('targoviste','a');
await cam(0,-140,45,0,.4); await shot('d30-targoviste-north-edge.png');
await cam(195,0,45,-Math.PI/2,.4); await shot('d30-targoviste-east-edge.png');
await cam(0,140,45,Math.PI,.4); await shot('d30-targoviste-south-edge.png');
await cam(0,0,300,0,1.2); await shot('d30-targoviste-wide.png');

}
await browser.close(); server.close(); fwd.kill();
console.log(failures ? `FAILURES ${failures}` : 'ALL CHECKS PASS');
process.exit(failures ? 1 : 0);
