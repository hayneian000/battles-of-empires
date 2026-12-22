// Dissolution QA (footage gap #4): dragoon charge aftermath should read as
// a loose crowd, not a rectangle; routing dragoons string out individually.
// Usage: npm run build && node scripts/qa-dissolution.mjs
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync } from 'node:fs';
import http from 'node:http'; import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DIST = path.join(ROOT, 'dist'); const PORT = 4231;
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
const errors = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
const page = await ctx.newPage();
page.on('pageerror', e => errors.push(e.message));
await page.route('**/*', async route => { const u = new URL(route.request().url());
  if (u.hostname === 'example.com') {
    const body = await new Promise((resolve,reject)=>{ http.get({host:'127.0.0.1',port:PORT,path:u.pathname+u.search,headers:route.request().headers()},r=>{const c=[];r.on('data',d=>c.push(d));r.on('end',()=>resolve({status:r.statusCode,headers:{'content-type':r.headers['content-type']},body:Buffer.concat(c)}));}).on('error',reject); });
    await route.fulfill(body);
  } else await route.continue().catch(()=>{}); });
const cdp = await ctx.newCDPSession(page);
async function capture(name) {
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(path.join(SHOTS, name), Buffer.from(data, 'base64'));
  console.log('shot', name);
}
await page.goto('https://example.com/?test&quality=low', { waitUntil: 'commit', timeout: 180000 });
for (let i = 0; i < 90; i++) {
  if (await page.evaluate(() => window.__game?.getState().phase === 'battle').catch(()=>false)) break;
  await sleep(1500);
}
const setup = await page.evaluate(() => {
  window.__game.setPaused(true);
  const modes = window.__game.unitModes();
  const i = modes.findIndex(m => m.name === 'Dragoons');
  window.__game.selectUnit(i);
  const d = modes[i];
  window.__game.debugTeleport(1, d.x, d.z - 75, 'b');
  window.__game.setCamera(d.x, d.z - 38, 95);
  window.__cavIdx = i;
  return { i, d };
});
console.log('setup', JSON.stringify(setup));
await sleep(400);
await capture('qa-dissolution-formed.png');
const epos = await page.evaluate(() => window.__game.unitScreenPos(1, 'b'));
await page.mouse.click(epos.x, epos.y, { button: 'right' });
await sleep(300);
for (const [secs, name] of [[9,'qa-dissolution-impact.png'],[8,'qa-dissolution-aftermath.png'],[14,'qa-dissolution-late.png']]) {
  const st = await page.evaluate(s => {
    const r = window.__game.simulate(s);
    const cav = r.units.find(u => u.name === 'Dragoons');
    const foe = r.units.filter(u => u.side === 'b')[1];
    window.__game.setCamera((cav.x + foe.x)/2, (cav.z + foe.z)/2, 70);
    return { t: r.battleTime, cav, foe, routing: r.routing, casualties: r.casualties, nan: r.nan };
  }, secs);
  console.log(name, JSON.stringify(st));
  await sleep(500);
  await capture(name);
}
const rout = await page.evaluate(() => {
  window.__game.debugRout(window.__cavIdx, 'a');
  const r = window.__game.simulate(10);
  const cav = r.units.find(u => u.name === 'Dragoons');
  window.__game.setCamera(cav.x, cav.z, 85);
  return { t: r.battleTime, cav, nan: r.nan };
});
console.log('rout', JSON.stringify(rout));
await sleep(500);
await capture('qa-dissolution-rout.png');
console.log('errors', JSON.stringify(errors.slice(0,5)));
await browser.close(); server.close(); fwd.kill();
