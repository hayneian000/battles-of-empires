import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync } from 'node:fs';
import http from 'node:http'; import path from 'node:path';
import { spawn } from 'node:child_process';
const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const DIST='/home/hatch/workspace/empire-battle/dist'; const PORT=4197;
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const server=http.createServer((req,res)=>{const u=new URL(req.url,'http://x');let rel=u.pathname;
 if(rel.endsWith('/'))rel+='index.html'; const f=path.join(DIST,rel);
 if(existsSync(f)&&statSync(f).isFile()){res.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream'});res.end(readFileSync(f));}
 else{res.writeHead(404);res.end('nf');}});
await new Promise(r=>server.listen(PORT,'127.0.0.1',r));
const fwd=spawn('node',['forwarder.mjs'],{cwd:'/home/hatch/workspace/browser-fix',stdio:'ignore'});
await new Promise(r=>setTimeout(r,700));
const policy='/home/hatch/workspace/browser-fix/policy.txt';
const sha=createHash('sha256').update(readFileSync(policy)).digest('hex');
const browser=await chromium.launch({executablePath:'/opt/meta-chromium/chrome',
 args:['--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--ignore-certificate-errors',
 '--proxy-server=http://127.0.0.1:18080',`--hatch-webgl-allowed-domains-file=${policy}`,
 `--hatch-webgl-allowed-domains-sha256=${sha}`]});
const page=await browser.newPage({viewport:{width:760,height:520}});
page.on('pageerror',e=>console.log('ERR',e.message));
await page.route('**/*',async route=>{const u=new URL(route.request().url());
 if(u.hostname==='example.com'){
  const body=await new Promise((resolve,reject)=>{http.get({host:'127.0.0.1',port:PORT,path:u.pathname+u.search,headers:route.request().headers()},r=>{const c=[];r.on('data',d=>c.push(d));r.on('end',()=>resolve({status:r.statusCode,headers:{'content-type':r.headers['content-type']},body:Buffer.concat(c)}));}).on('error',reject);});
  await route.fulfill(body);} else await route.continue().catch(()=>{});});
await page.goto('https://example.com/?quality=low',{waitUntil:'commit',timeout:120000});
for(let i=0;i<60;i++){const ok=await page.evaluate(()=>!!window.__game).catch(()=>false); if(ok)break; await new Promise(r=>setTimeout(r,2000));}
console.log('ready');
await page.evaluate(()=>{window.__game.startBattle({difficulty:'normal',size:'standard',terrain:0});window.__game.setPaused(true);});
for (const secs of [1,2]) {
  const t0=Date.now();
  const st=await page.evaluate(s=>window.__game.simulate(s),secs);
  console.log(`simulate(${secs}s) wall ${Date.now()-t0}ms battleTime=${st.battleTime} cas=${st.casualties}`);
}
console.log('perf',JSON.stringify(await page.evaluate(()=>window.__game.perf()))); console.log('collision',JSON.stringify(await page.evaluate(()=>window.__game.collisionStats())));
await browser.close(); fwd.kill(); server.close();
