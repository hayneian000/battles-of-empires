// Measurable collision test: crossing units + ordered through a fortress wall.
// Usage: node scripts/collision-test.mjs  (dist must be built)
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync } from 'node:fs';
import http from 'node:http'; import path from 'node:path';
import { spawn } from 'node:child_process';
const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = '/home/hatch/workspace/empire-battle';
const DIST = path.join(ROOT,'dist'); const PORT = 4195;
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.wasm':'application/wasm'};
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
const errors=[]; page.on('pageerror',e=>errors.push(e.message));
await page.route('**/*',async route=>{const u=new URL(route.request().url());
 if(u.hostname==='example.com'){
  const body=await new Promise((resolve,reject)=>{http.get({host:'127.0.0.1',port:PORT,path:u.pathname+u.search,headers:route.request().headers()},r=>{const c=[];r.on('data',d=>c.push(d));r.on('end',()=>resolve({status:r.statusCode,headers:{'content-type':r.headers['content-type']},body:Buffer.concat(c)}));}).on('error',reject);});
  await route.fulfill(body);} else await route.continue().catch(()=>{});});
await page.goto('https://example.com/?quality=low');
for(let i=0;i<100;i++){const ok=await page.evaluate(()=>!!window.__game).catch(()=>false); if(ok){console.log('game ready ~'+(i*3)+'s');break;} await new Promise(r=>setTimeout(r,3000));}
let failures=0;
const ONLY=process.argv[2]||'';
const check=(name,ok,detail)=>{console.log(`${ok?'PASS':'FAIL'} ${name}: ${detail}`); if(!ok)failures++;};

if(!ONLY||ONLY==='crossing'){ // 1. Two friendly units ordered through each other on crossing paths.
await page.evaluate(()=>{window.__game.startBattle({difficulty:'normal',size:'standard',terrain:0});window.__game.setPaused(true);});
let before=await page.evaluate(()=>window.__game.collisionStats());
console.log('baseline overlap',JSON.stringify(before));
// unit 0 at (-78,92) -> east; unit 3 at (78,92) -> west: head-on crossing
await page.evaluate(()=>{window.__game.debugOrder(0,80,92,'a');window.__game.debugOrder(3,-80,92,'a');});
let worst={overlapPairs:0,severe:0};
for(let i=0;i<6;i++){
  await page.evaluate(()=>window.__game.simulate(10));
  const s=await page.evaluate(()=>window.__game.collisionStats());
  if(s.overlapPairs>worst.overlapPairs)worst=s;
  console.log(`crossing t=${(i+1)*10}s`,JSON.stringify(s));
}
const after=await page.evaluate(()=>window.__game.getState());
const u0=after.units.filter(u=>u.side==='a')[0], u3=after.units.filter(u=>u.side==='a')[3];
console.log('crossed positions',JSON.stringify({u0:{x:u0.x,z:u0.z},u3:{x:u3.x,z:u3.z}}));
check('crossing overlap bounded', worst.severe<=12 && worst.overlapPer100Men<14,
  `worst overlapPairs=${worst.overlapPairs} severe=${worst.severe} per100=${worst.overlapPer100Men}`);
check('units actually crossed', u0.x>-10 && u3.x<10, `u0.x=${u0.x} u3.x=${u3.x}`);

} if(!ONLY||ONLY==='wall'){ // 2. Unit ordered through fortress wall (not gate) at Sarmizegetusa.
await page.evaluate(()=>{window.__game.startScenario('sarmizegetusa','a');window.__game.setPaused(true);});
// legionary unit 0 at (-66,78) ordered to (-66,-112): wall segment at z=-92 spans x -125..-15
await page.evaluate(()=>{window.__game.debugTeleport(0,-66,-80,'a');window.__game.debugOrder(0,-66,-112,'a');});
let minZ=999;
for(let i=0;i<5;i++){
  await page.evaluate(()=>{window.__game.debugMorale(0,'a');window.__game.simulate(10);});
  const st=await page.evaluate(()=>window.__game.getState());
  const u=st.units.filter(x=>x.side==='a')[0];
  minZ=Math.min(minZ,u.z);
  console.log(`wall t=${(i+1)*10}s unit z=${u.z} men=${u.men} state=${u.state}`);
}
check('no through-wall', minZ>-98, `deepest unit centre z=${minZ} (wall at z=-92, gate is at x=0)`);

} if(!ONLY||ONLY==='woods'){ // 3. Unit ordered through woods/trees at Vaslui: overlap stays bounded.
await page.evaluate(()=>{window.__game.startScenario('vaslui','a');window.__game.setPaused(true);});
await page.evaluate(()=>window.__game.debugOrder(0,-150,-40,'a'));
await page.evaluate(()=>window.__game.simulate(40));
const woods=await page.evaluate(()=>window.__game.collisionStats());
console.log('woods overlap',JSON.stringify(woods));
check('woods overlap bounded', woods.severe<=12, `severe=${woods.severe} pairs=${woods.overlapPairs}`);
} console.log('console/page errors:',errors.length,errors.slice(0,4));
if(errors.length)failures++;
await browser.close(); fwd.kill(); server.close();
process.exit(failures?1:0);
