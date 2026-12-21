// AI-vs-AI balance smoke: every scenario + custom must resolve with a winner.
// Usage: node scripts/balance.mjs [id,id,...]   (dist must be built)
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync } from 'node:fs';
import http from 'node:http'; import path from 'node:path';
import { spawn } from 'node:child_process';
const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = '/home/hatch/workspace/empire-battle';
const DIST = path.join(ROOT, 'dist'); const PORT = 4193;
const MIME = {'.html':'text/html','.js':'text/javascript','.css':'text/css','.wasm':'application/wasm'};
const server = http.createServer((req,res)=>{const u=new URL(req.url,'http://x');let rel=u.pathname;
 if(rel.endsWith('/'))rel+='index.html'; const f=path.join(DIST,rel);
 if(existsSync(f)&&statSync(f).isFile()){res.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream'});res.end(readFileSync(f));}
 else{res.writeHead(404);res.end('nf');}});
await new Promise(r=>server.listen(PORT,'127.0.0.1',r));
const fwd = spawn('node',['forwarder.mjs'],{cwd:'/home/hatch/workspace/browser-fix',stdio:'ignore'});
await new Promise(r=>setTimeout(r,700));
const policy='/home/hatch/workspace/browser-fix/policy.txt';
const sha=createHash('sha256').update(readFileSync(policy)).digest('hex');
const browser=await chromium.launch({executablePath:'/opt/meta-chromium/chrome',
 args:['--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--ignore-certificate-errors',
 '--proxy-server=http://127.0.0.1:18080',`--hatch-webgl-allowed-domains-file=${policy}`,
 `--hatch-webgl-allowed-domains-sha256=${sha}`]});
const page=await browser.newPage({viewport:{width:900,height:620}});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
await page.route('**/*',async route=>{const u=new URL(route.request().url());
 if(u.hostname==='example.com'){
  const body=await new Promise((resolve,reject)=>{http.get({host:'127.0.0.1',port:PORT,path:u.pathname+u.search,headers:route.request().headers()},r=>{const c=[];r.on('data',d=>c.push(d));r.on('end',()=>resolve({status:r.statusCode,headers:{'content-type':r.headers['content-type']},body:Buffer.concat(c)}));}).on('error',reject);});
  await route.fulfill(body);} else await route.continue().catch(()=>{});});
await page.goto('https://example.com/?quality=low');
for(let i=0;i<60;i++){const ok=await page.evaluate(()=>!!window.__game).catch(()=>false); if(ok)break; await new Promise(r=>setTimeout(r,2000));}
const ids = process.argv[2] ? process.argv[2].split(',')
  : ['custom','sarmizegetusa','posada','rovine','targoviste','vaslui','calugareni','plevna'];
let failures=0;
for(const id of ids){
 const t0=Date.now();
 let st=await page.evaluate(async(id)=>{
   let r; if(id==='custom') r=await window.__game.startBattle({aiVsAi:true,difficulty:'normal',size:'standard',terrain:0}); else r=await window.__game.startScenario(id,'ai'); window.__game.setPaused(true); return r;
 },id);
 const startMen=st.playerMen+st.enemyMen;
 let routed=false;
 while(!st.winner && st.battleTime<900){
   st=await page.evaluate(()=>window.__game.simulate(60));
   if(st.routedEver) routed=true;
 }
 const wall=((Date.now()-t0)/1000).toFixed(1);
 const ok=!!st.winner && !st.nan;
 if(!ok) failures++;
 console.log(`${id.padEnd(15)} winner=${st.winner||'NONE'} t=${st.battleTime}s men ${startMen}->${st.playerMen}+${st.enemyMen} cas=${st.casualties} routed=${routed} nan=${st.nan} wall=${wall}s ${ok?'OK':'FAIL'}`);
}
console.log('console errors:',errors.length,errors.slice(0,5));
await browser.close(); fwd.kill(); server.close();
process.exit(failures||errors.length?1:0);
