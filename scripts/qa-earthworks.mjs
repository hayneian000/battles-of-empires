// Earthworks QA: Plevna redoubt/trench + siege stakes screenshots,
// manning order probe, draw-call count, Plevna observer seeds.
// Usage: npm run build && node scripts/qa-earthworks.mjs [prefix] [seeds]
// Screenshots land in docs/qa/screenshots/<prefix>-*.png (default earthworks).
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync } from 'node:fs';
import http from 'node:http'; import path from 'node:path';
import { spawn } from 'node:child_process';
const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DIST = path.join(ROOT, 'dist'); let PORT = 0;
const PREFIX = process.argv[2] || 'earthworks';
const SEEDS = Number(process.argv[3] || 0);
const SHOTS = path.join(ROOT, 'docs/qa/screenshots'); mkdirSync(SHOTS, { recursive: true });
const MIME = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.wasm':'application/wasm' };
const server = http.createServer((req,res)=>{ const u=new URL(req.url,'http://x'); let rel=u.pathname;
  if (rel.endsWith('/')) rel += 'index.html'; const f = path.join(DIST, rel);
  if (existsSync(f) && statSync(f).isFile()) { res.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream'}); res.end(readFileSync(f)); }
  else { res.writeHead(404); res.end('nf'); } });
await new Promise(r => server.listen(0, '127.0.0.1', r)); PORT = server.address().port;
const fwd = spawn('node', ['forwarder.mjs'], { cwd:'/home/hatch/workspace/browser-fix', stdio:'ignore' });
await new Promise(r => setTimeout(r, 700));
const policy = '/home/hatch/workspace/browser-fix/policy.txt';
const sha = createHash('sha256').update(readFileSync(policy)).digest('hex');
const browser = await chromium.launch({ executablePath:'/opt/meta-chromium/chrome',
  args:['--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--ignore-certificate-errors','--proxy-server=http://127.0.0.1:18080',
    
    `--hatch-webgl-allowed-domains-file=${policy}`, `--hatch-webgl-allowed-domains-sha256=${sha}`] });
const errors = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ctx = await browser.newContext({ viewport: { width: 1100, height: 700 } });
const page = await ctx.newPage();
// Freeze the rAF loop: swiftshader menu rendering starves evaluate.
// Frames are rendered explicitly via __game.renderOnce before shots.
await page.addInitScript(() => { window.requestAnimationFrame = () => 0; });
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { console.log('PAGE', m.type(), m.text().slice(0,160)); if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => console.log('PAGEERROR', e.message.slice(0,200)));
page.on('crash', () => console.log('PAGE CRASH'));
await page.route('**/*', async route => { const u = new URL(route.request().url()); console.log('route', u.href.slice(0,80));
  if (u.hostname === 'example.com') {
    const body = await new Promise((resolve,reject)=>{ http.get({host:'127.0.0.1',port:PORT,path:u.pathname+u.search,headers:route.request().headers()},r=>{const c=[];r.on('data',d=>c.push(d));r.on('end',()=>resolve({status:r.statusCode,headers:{'content-type':r.headers['content-type']},body:Buffer.concat(c)}));}).on('error',reject); });
    await route.fulfill(body);
  } else await route.abort().catch(()=>{}); });
const cdp = await ctx.newCDPSession(page);
async function shot(name) {
  console.log('render', name, JSON.stringify(await page.evaluate(() => window.__game.renderOnce())));
  await sleep(400);
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(path.join(SHOTS, `${PREFIX}-${name}.png`), Buffer.from(data, 'base64'));
  console.log('shot', `${PREFIX}-${name}.png`);
}
async function cam(x, z, dist, yaw, pitch) {
  await page.evaluate(([x,z,d,y,p]) => {
    if (window.__game.setCameraFull) window.__game.setCameraFull(x,z,d,y,p);
    else window.__game.setCamera(x,z,d);
  }, [x,z,dist,yaw,pitch]);
}
async function start(id, side='a', seed) {
  console.log('goto', id);
  await page.goto('https://example.com/?quality=low', { waitUntil:'commit', timeout:180000 });
  for (let i=0;i<300;i++) { const ok = await Promise.race([page.evaluate(()=>!!window.__game?.listScenarios).catch(()=>false), sleep(5000).then(()=>false)]); console.log('wait game', i, ok); if (ok) break; await sleep(1000); }
  await page.evaluate(([i,s,sd]) => window.__game.startScenario(i,s,sd), [id,side,seed]);
  await page.evaluate(() => window.__game.setPaused(true));
  await sleep(600);
}
const SEEDS_ONLY = PREFIX === 'seeds';
if (!SEEDS_ONLY) {
// --- Plevna: Grivita 1 centre (-40,88), front faces -z (attackers south)
console.log('launch ok, starting plevna');
await start('plevna', 'ai', 7); // observer: both sides visible
console.log('plevna started');
console.log('plevna state', JSON.stringify(await page.evaluate(() => {
  const s = window.__game.getState();
  return { units:s.units.filter(u=>u.side==='b').map(u=>`${u.name}@${u.x},${u.z}`),
           info: window.__game.earthworkInfo ? window.__game.earthworkInfo() : 'no probe',
           render: window.__game.renderInfo() };
})));
await cam(-40, 72, 42, Math.PI, 0.38); await shot('plevna-front-close');
await cam(-40, 88, 95, Math.PI, 1.05); await shot('plevna-top');
await cam(-40, 84, 48, 0, 0.5); await shot('plevna-rear-crew');
await cam(-110, 64, 55, Math.PI, 0.45); await shot('plevna-trench-close');
// manning probe: order a Romanian unit to a redoubt segment, run 40s
const man = await page.evaluate(() => window.__game.manEarthworkProbe ? window.__game.manEarthworkProbe() : 'no probe');
console.log('manEarthworkProbe', JSON.stringify(man));
if (man && man !== 'no probe') {
  await page.evaluate(() => { window.__game.setPaused(false); window.__game.simulate(45); window.__game.setPaused(true); });
  console.log('after manning run', JSON.stringify(await page.evaluate(() =>
    window.__game.earthworkInfo ? window.__game.earthworkInfo().occupants : 'no probe')));
  await cam(-40, 80, 70, Math.PI, 0.5); await shot('plevna-manned');
}
// --- Siege test: stakes + wall front
await start('siege', 'ai', 7);
await cam(0, -52, 80, 0, 0.5); await shot('siege-stakes');
await cam(-62, -58, 95, 0, 0.95); await shot('siege-top');
console.log('siege render', JSON.stringify(await page.evaluate(() => window.__game.renderInfo())));
}
// --- Plevna observer seeds (balance smoke)
for (let i = 0; i < SEEDS; i++) {
  await start('plevna', 'ai', 1000 + i * 77);
  const res = await page.evaluate(() => {
    window.__game.setPaused(false);
    let s = window.__game.simulate(60);
    for (let t = 0; t < 14 && !s.winner; t++) s = window.__game.simulate(60);
    return { winner: s.winner, t: s.battleTime, a: s.playerMen, b: s.enemyMen, nan: s.nan };
  });
  console.log(`observer seed ${1000 + i * 77}`, JSON.stringify(res));
}
console.log('page errors', JSON.stringify(errors.slice(0, 8)));
await browser.close(); server.close(); fwd.kill();
