// Siege QA: AI-vs-AI assault resolves; ladders/wall-top/gate/breach evidence.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync, mkdirSync } from 'node:fs';
import http from 'node:http'; import path from 'node:path';
import { spawn } from 'node:child_process';
const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const DIST='/home/hatch/workspace/empire-battle/dist'; const PORT=4199;
const SHOTS='/home/hatch/workspace/empire-battle/docs/qa/screenshots'; mkdirSync(SHOTS,{recursive:true});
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
const page=await browser.newPage({viewport:{width:1024,height:680}});
const errors=[]; page.on('pageerror',e=>errors.push(e.message));
await page.route('**/*',async route=>{const u=new URL(route.request().url());
 if(u.hostname==='example.com'){
  const body=await new Promise((resolve,reject)=>{http.get({host:'127.0.0.1',port:PORT,path:u.pathname+u.search,headers:route.request().headers()},r=>{const c=[];r.on('data',d=>c.push(d));r.on('end',()=>resolve({status:r.statusCode,headers:{'content-type':r.headers['content-type']},body:Buffer.concat(c)}));}).on('error',reject);});
  await route.fulfill(body);} else await route.continue().catch(()=>{});});
await page.goto('https://example.com/?quality=low',{waitUntil:'commit',timeout:120000});
for(let i=0;i<60;i++){const ok=await page.evaluate(()=>!!window.__game).catch(()=>false); if(ok)break; await new Promise(r=>setTimeout(r,2000));}
await page.evaluate(async()=>{await window.__game.startScenario('siege','ai');window.__game.setPaused(true);});
let st=await page.evaluate(()=>window.__game.getState());
console.log('siege start',JSON.stringify({men:st.playerMen,foe:st.enemyMen,objective:st.objective}));
console.log('wall garrison',JSON.stringify(st.units.filter(u=>u.onWall).map(u=>u.name)));
try{await page.evaluate(()=>window.__game.setCamera(0,-40,190));await page.screenshot({path:SHOTS+'/siege-start.png',timeout:120000});console.log('shot siege-start ok');}catch(e){console.log('shot timeout');}
let sawLadder=false, sawOnWallAtk=false;
for(let t=0;t<12;t++){
  st=await page.evaluate(()=>window.__game.simulate(30));
  const atkWall=st.units.filter(u=>u.side==='a'&&u.onWall).length;
  const climbing=st.units.filter(u=>u.climbed>0).length;
  if(climbing)sawLadder=true; if(atkWall)sawOnWallAtk=true;
  console.log(`t=${st.battleTime} men=${st.playerMen} foe=${st.enemyMen} cas=${st.casualties} winner=${st.winner} atkOnWall=${atkWall} climbingUnits=${climbing} nan=${st.nan}`);
  console.log(' objective:',st.objective.slice(-70));
  if(st.winner)break;
  if(t===3){try{await page.evaluate(()=>window.__game.setCamera(0,-55,150));await page.screenshot({path:SHOTS+'/siege-assault.png',timeout:120000});console.log('shot siege-assault ok');}catch(e){console.log('shot timeout');}}
}
console.log('sawLadder',sawLadder,'sawAttackerOnWall',sawOnWallAtk,'winner',st.winner,'errors',errors.length,errors.slice(0,3));
await browser.close(); fwd.kill(); server.close();
process.exit(errors.length||st.nan?1:0);
