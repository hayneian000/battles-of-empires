// Quick visual probe: menu, custom battle, a few scenarios. Full QA is qa.mjs.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync, mkdirSync } from 'node:fs';
import http from 'node:http'; import path from 'node:path';
import { spawn } from 'node:child_process';
const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = '/home/hatch/workspace/empire-battle';
const DIST = path.join(ROOT,'dist'), SHOTS = path.join(ROOT,'docs/qa/screenshots');
mkdirSync(SHOTS,{recursive:true});
const PORT = 4191;
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.wasm':'application/wasm'};
const server=http.createServer((req,res)=>{const u=new URL(req.url,'http://x');let rel=u.pathname;if(rel.endsWith('/'))rel+='index.html';
 const f=path.join(DIST,rel); if(existsSync(f)&&statSync(f).isFile()){res.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream'});res.end(readFileSync(f));}
 else{res.writeHead(404);res.end('nf');}});
await new Promise(r=>server.listen(PORT,'127.0.0.1',r));
const fwd=spawn('node',['forwarder.mjs'],{cwd:'/home/hatch/workspace/browser-fix',stdio:'ignore'});
await new Promise(r=>setTimeout(r,700));
const policy='/home/hatch/workspace/browser-fix/policy.txt';
const sha=createHash('sha256').update(readFileSync(policy)).digest('hex');
const browser=await chromium.launch({executablePath:'/opt/meta-chromium/chrome',args:['--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--ignore-certificate-errors','--proxy-server=http://127.0.0.1:18080',`--hatch-webgl-allowed-domains-file=${policy}`,`--hatch-webgl-allowed-domains-sha256=${sha}`]});
const errors=[];
async function newPage(w=1280,h=800){const ctx=await browser.newContext({viewport:{width:w,height:h}});const page=await ctx.newPage();
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
 page.on('pageerror',e=>errors.push('pageerror: '+e.message));
 await page.route('**/*',async route=>{const u=new URL(route.request().url());
  if(u.hostname==='example.com'){const body=await new Promise((resolve,reject)=>{http.get({host:'127.0.0.1',port:PORT,path:u.pathname+u.search,headers:route.request().headers()},r=>{const c=[];r.on('data',d=>c.push(d));r.on('end',()=>resolve({status:r.statusCode,headers:{'content-type':r.headers['content-type']},body:Buffer.concat(c)}));}).on('error',reject);});
   await route.fulfill(body);} else await route.continue().catch(()=>{});});
 await page.goto('https://example.com/',{waitUntil:'load'});
 try{await page.waitForFunction(()=>window.__game&&document.querySelectorAll('.sc-card').length===7,null,{timeout:90000,polling:500});}
 catch(e){console.log('WAIT FAIL errors=',errors);console.log('title',await page.title());
 console.log('body',(await page.evaluate(()=>document.body.innerHTML.slice(0,600))));
 console.log('game',await page.evaluate(()=>typeof window.__game));
 await page.screenshot({timeout:90000,path:path.join(SHOTS,'probe-fail.png')}); throw e;}
 await page.waitForTimeout(900);
 return page;}
const page=await newPage();
await page.screenshot({timeout:90000,path:path.join(SHOTS,'menu.png')});
console.log('menu ok');
await page.evaluate(()=>window.__game.openBriefing('vaslui'));
await page.waitForTimeout(500);
await page.screenshot({timeout:90000,path:path.join(SHOTS,'briefing-vaslui.png')});
console.log('briefing ok');
let st; if(!process.argv[2]){ st=await page.evaluate(()=>window.__game.startBattle({difficulty:'normal',size:'standard',terrain:0}));
console.log('custom start',JSON.stringify({men:st.playerMen,foe:st.enemyMen,units:st.playerUnits}));
await page.waitForTimeout(1200);
await page.screenshot({timeout:90000,path:path.join(SHOTS,'custom-overview.png')});
st=await page.evaluate(()=>window.__game.simulate(75));
console.log('custom 75s',JSON.stringify({t:st.battleTime,men:st.playerMen,foe:st.enemyMen,cas:st.casualties,routing:st.routing,nan:st.nan}));
await page.evaluate(()=>{const s=window.__game.getState();window.__game.setCamera(s.focus.x,s.focus.z,85);});
await page.waitForTimeout(700);
await page.screenshot({timeout:90000,path:path.join(SHOTS,'custom-combat.png')});
const fv=await page.evaluate(()=>window.__game.forceVolley());
console.log('forceVolley fired',fv.fired);
await page.waitForTimeout(350);
await page.screenshot({timeout:90000,path:path.join(SHOTS,'volley.png')}); }
for(const id of (process.argv[2]?process.argv[2].split(','):['sarmizegetusa','posada','rovine','targoviste','vaslui','calugareni','plevna'])){
 st=await page.evaluate((id)=>window.__game.startScenario(id,'a'),id);
 await page.waitForTimeout(650);
 await page.screenshot({timeout:90000,path:path.join(SHOTS,'scenario-'+id+'.png')});
 st=await page.evaluate(()=>window.__game.simulate(30));
 console.log(id,JSON.stringify({men:st.playerMen,foe:st.enemyMen,cas:st.casualties,nan:st.nan,alarm:st.alarm}));
 await page.evaluate(()=>window.__game.setCameraTopDown());
 await page.waitForTimeout(450);
 await page.screenshot({timeout:90000,path:path.join(SHOTS,'topdown-'+id+'.png')});
}
const mob=await newPage(390,844);
await mob.evaluate(()=>window.__game.startScenario('vaslui','a'));
await mob.waitForTimeout(900);
await mob.screenshot({timeout:90000,path:path.join(SHOTS,'mobile.png')});
const overflow=await mob.evaluate(()=>document.documentElement.scrollWidth);
console.log('mobile scrollWidth',overflow);
console.log('console errors:',errors.length,errors.slice(0,8));
await browser.close(); fwd.kill(); server.close();
