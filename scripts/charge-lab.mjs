#!/usr/bin/env node
// Private 1v1 cavalry charge lab. Drives __game.startChargeLab in headless
// Chromium (browser-fix harness), samples per-man state every 0.25 sim-s,
// and scores each cell against Ian-footage acceptance (CATAPHRACT / SQUARE /
// FOOTAGE_MASTER_SPEC B2-B6). Usage:
//   npm run build && node scripts/charge-lab.mjs [--only id,id] [--seeds 11,22,33]
//   [--out docs/qa/charge-lab] [--video id,id]
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import http from 'node:http'; import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const args = process.argv.slice(2);
const argVal = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i+1] : d; };
const ONLY = argVal('--only', '')?.split(',').filter(Boolean);
const VIDEO = argVal('--video', '')?.split(',').filter(Boolean) || [];
const SEEDS = (argVal('--seeds', '11,22,33')).split(',').map(Number);
const OUT = path.resolve(ROOT, argVal('--out', 'docs/qa/charge-lab'));
const PORT = Number(process.env.QA_PORT || 4291);
mkdirSync(OUT, { recursive: true });
if (!existsSync(path.join(DIST, 'index.html'))) { console.error('build first'); process.exit(2); }

// Native-scale cells. Defender morale boosted where the footage target says
// "steady + general near" (lab is strict 1v1, so general aura is folded in).
const CELLS = [
 { id:'heavy-vs-sword-3r', attacker:'frenchKnight1346', defender:'ladderTeam', attackerMen:60, defenderMen:120, defenderRanks:3, defenderMorale:88, defenderFireAtWill:false, seconds:45 },
 { id:'heavy-vs-sword-2r', attacker:'frenchKnight1346', defender:'ladderTeam', attackerMen:60, defenderMen:120, defenderRanks:2, defenderMorale:88, defenderFireAtWill:false, seconds:45 },
 { id:'heavy-vs-sword-4r', attacker:'frenchKnight1346', defender:'ladderTeam', attackerMen:60, defenderMen:120, defenderRanks:4, defenderMorale:88, defenderFireAtWill:false, seconds:45 },
 { id:'heavy-vs-sword-6r', attacker:'frenchKnight1346', defender:'ladderTeam', attackerMen:60, defenderMen:120, defenderRanks:6, defenderMorale:88, defenderFireAtWill:false, seconds:45 },
 { id:'heavy-vs-spear-3r', attacker:'frenchKnight1346', defender:'szekelyInf', attackerMen:60, defenderMen:120, defenderRanks:3, defenderMorale:88, defenderFireAtWill:false, seconds:45 },
 { id:'heavy-vs-spear-6r', attacker:'frenchKnight1346', defender:'szekelyInf', attackerMen:60, defenderMen:120, defenderRanks:6, defenderMorale:88, defenderFireAtWill:false, seconds:45 },
 { id:'heavy-vs-schiltron', attacker:'englishKnight1314', defender:'schiltronSpearman', attackerMen:48, defenderMen:120, defenderFormation:'schiltron', defenderMorale:90, defenderFireAtWill:false, seconds:45 },
 { id:'light-vs-square', attacker:'hussarRed', defender:'lineInfBlue', attackerMen:45, defenderMen:120, defenderFormation:'square', defenderMorale:88, defenderFireAtWill:true, seconds:75 },
 { id:'heavy-vs-square-nofire', attacker:'heavyCavRed', defender:'lineInfBlue', attackerMen:45, defenderMen:120, defenderFormation:'square', defenderMorale:88, defenderFireAtWill:false, seconds:60 },
 { id:'heavy-vs-musket-line-fire', attacker:'heavyCavRed', defender:'lineInfBlue', attackerMen:48, defenderMen:120, defenderRanks:3, defenderMorale:84, defenderFireAtWill:true, seconds:45 },
 { id:'heavy-vs-musket-line-nofire', attacker:'heavyCavRed', defender:'lineInfBlue', attackerMen:48, defenderMen:120, defenderRanks:3, defenderMorale:84, defenderFireAtWill:false, seconds:45 },
 { id:'heavy-vs-sword-flank', attacker:'frenchKnight1346', defender:'ladderTeam', attackerMen:60, defenderMen:120, defenderRanks:3, angle:'flank', defenderMorale:88, defenderFireAtWill:false, seconds:45 },
 { id:'heavy-vs-spear-flank', attacker:'frenchKnight1346', defender:'szekelyInf', attackerMen:60, defenderMen:120, defenderRanks:3, angle:'flank', defenderMorale:88, defenderFireAtWill:false, seconds:45 },
 { id:'heavy-vs-sword-rear', attacker:'frenchKnight1346', defender:'ladderTeam', attackerMen:60, defenderMen:120, defenderRanks:3, angle:'rear', defenderMorale:88, defenderFireAtWill:false, seconds:45 },
 { id:'light-vs-sword-3r', attacker:'scotsLightHorse', defender:'ladderTeam', attackerMen:45, defenderMen:120, defenderRanks:3, defenderMorale:88, defenderFireAtWill:false, seconds:45 },
 { id:'lance-vs-sword-wedge', attacker:'boyarCavalry', defender:'ladderTeam', attackerMen:54, defenderMen:120, defenderRanks:3, attackerFormation:'wedge', defenderMorale:88, defenderFireAtWill:false, seconds:45 },
 { id:'heavy-tired-vs-sword', attacker:'frenchKnight1346', defender:'ladderTeam', attackerMen:60, defenderMen:120, defenderRanks:3, attackerFatigue:75, defenderMorale:88, defenderFireAtWill:false, seconds:45 },
 { id:'heavy-vs-sword-wavering', attacker:'frenchKnight1346', defender:'ladderTeam', attackerMen:60, defenderMen:120, defenderRanks:3, defenderMorale:42, defenderFireAtWill:false, seconds:45 },
 { id:'heavy-vs-shieldwall', attacker:'normanKnight', defender:'housecarl', attackerMen:48, defenderMen:112, defenderFormation:'shieldwall', defenderMorale:95, defenderFireAtWill:false, seconds:45 },
 { id:'spec60-square', attacker:'heavyCavRed', defender:'lineInfBlue', attackerMen:60, defenderMen:120, defenderFormation:'square', defenderMorale:88, defenderFireAtWill:true, seconds:75 },
 { id:'heavy-short-runup', attacker:'frenchKnight1346', defender:'ladderTeam', attackerMen:60, defenderMen:120, defenderRanks:3, distance:24, defenderMorale:88, defenderFireAtWill:false, seconds:35 },
];
const cells = ONLY?.length ? CELLS.filter(c => ONLY.includes(c.id)) : CELLS;
const MIME = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.wasm':'application/wasm', '.png':'image/png' };
const server = http.createServer((req,res)=>{ const u=new URL(req.url,'http://x'); let rel=decodeURIComponent(u.pathname); if(rel.endsWith('/'))rel+='index.html'; const f=path.join(DIST,rel); if(f.startsWith(DIST)&&existsSync(f)){res.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream'});res.end(readFileSync(f));}else{res.writeHead(404);res.end('nf');} });
await new Promise(r=>server.listen(PORT,'127.0.0.1',r));
const fwd = spawn('node',['forwarder.mjs'],{cwd:'/home/hatch/workspace/browser-fix',stdio:'ignore'});
await new Promise(r=>setTimeout(r,700));
const policy='/home/hatch/workspace/browser-fix/policy.txt';
const sha=createHash('sha256').update(readFileSync(policy)).digest('hex');
const browser=await chromium.launch({executablePath:'/opt/meta-chromium/chrome',args:['--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--ignore-certificate-errors','--proxy-server=http://127.0.0.1:18080',`--hatch-webgl-allowed-domains-file=${policy}`,`--hatch-webgl-allowed-domains-sha256=${sha}`]});
const ctx=await browser.newContext({viewport:{width:640,height:400}});
await ctx.addInitScript(()=>{ window.requestAnimationFrame=cb=>setTimeout(()=>cb(performance.now()),600000); });
const page=await ctx.newPage(); page.setDefaultTimeout(300000);
const errors=[]; page.on('pageerror',e=>errors.push(e.message)); page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
await page.route('**/*',async route=>{const u=new URL(route.request().url()); if(u.hostname==='example.com'){try{const body=await new Promise((resolve,reject)=>{http.get({host:'127.0.0.1',port:PORT,path:u.pathname+u.search,headers:route.request().headers()},r=>{const c=[];r.on('data',d=>c.push(d));r.on('end',()=>resolve({status:r.statusCode,headers:{'content-type':r.headers['content-type']},body:Buffer.concat(c)}));}).on('error',reject);});await route.fulfill(body);}catch{await route.abort().catch(()=>{});}}else await route.continue().catch(()=>{});});
console.log('goto',new Date().toISOString()); await page.goto('https://example.com/?quality=low',{waitUntil:'commit',timeout:300000}); console.log('committed',new Date().toISOString());
for(let i=0;i<180;i++){ if(await page.evaluate(()=>!!window.__game?.startChargeLab).catch(()=>false))break; await new Promise(r=>setTimeout(r,1000)); }
console.log('game ready',new Date().toISOString()); await page.evaluate(()=>{ window.requestAnimationFrame=cb=>setTimeout(()=>cb(performance.now()),600000);
 const orig=HTMLCanvasElement.prototype.toDataURL; HTMLCanvasElement.prototype.toDataURL=function(t,q){return t==='image/png'?orig.call(this,'image/jpeg',0.85):orig.call(this,t,q);}; });

function metrics(cell, samples){
 const s0=samples[0];
 // contact = first sample with a casualty or engaged with centre gap < 16
 let ci=samples.findIndex(s=>s.charges>0 || (s.attacker.engaged && Math.hypot(s.attacker.x-s.defender.x,s.attacker.z-s.defender.z)<18));
 if(ci<0) ci=samples.findIndex(s=>s.attacker.engaged);
 const contact=ci>=0?samples[ci]:null;
 const at=(dt)=>{ if(!contact)return null; let best=null; for(const s of samples){ if(s.t>=contact.t+dt){best=s;break;} } return best||samples[samples.length-1]; };
 const pct=(s,side)=>s?+(100*(1-s[side].men/s0[side].initial)).toFixed(1):null;
 // charge axis: attacker start -> defender start
 const ax=s0.defender.x-s0.attacker.x, az=s0.defender.z-s0.attacker.z, al=Math.hypot(ax,az)||1, dx=ax/al, dz=az/al, lx=-dz, lz=dx;
 const proj=(m)=> (m.x-s0.defender.x)*dx+(m.z-s0.defender.z)*dz;
 const lat=(m)=> Math.abs((m.x-s0.defender.x)*lx+(m.z-s0.defender.z)*lz);
 const defFront0=Math.min(...s0.defender.menList.map(proj));
 const defBack0=Math.max(...s0.defender.menList.map(proj));
 const depthM=Math.max(1.15,defBack0-defFront0);
 let maxPen=0,maxPenCentre=0,laneCas=0,totalDefCas=0,overlapMax=0,overlapPairsMax=0;
 const deadSeen=new Set();
 for(const s of samples){
   for(const m of s.attacker.menList) if(m.alive) maxPen=Math.max(maxPen,(proj(m)-defFront0)/1.15);
   maxPenCentre=Math.max(maxPenCentre,((s.attacker.x-s0.defender.x)*dx+(s.attacker.z-s0.defender.z)*dz-defFront0)/1.15);
   s.defender.menList.forEach((m,i)=>{ if(!m.alive&&!deadSeen.has(i)){deadSeen.add(i);totalDefCas++; if(lat(m)<=s0.attacker.width/2+2)laneCas++;} });
   // overlap pairs across both units (alive)
   const men=[...s.attacker.menList.filter(m=>m.alive).map(m=>({...m,r:.8})),...s.defender.menList.filter(m=>m.alive).map(m=>({...m,r:.34}))];
   let pairs=0; const cellg=new Map();
   men.forEach((m,i)=>{const k=`${Math.floor(m.x/2)},${Math.floor(m.z/2)}`; if(!cellg.has(k))cellg.set(k,[]); cellg.get(k).push(i);});
   men.forEach((m,i)=>{ for(let gx=-1;gx<=1;gx++)for(let gz=-1;gz<=1;gz++){ for(const j of cellg.get(`${Math.floor(m.x/2)+gx},${Math.floor(m.z/2)+gz}`)||[]){ if(j<=i)continue; const n=men[j],d=Math.hypot(m.x-n.x,m.z-n.z),rr=m.r+n.r; if(d<rr*.85)pairs++; if(rr-d>overlapMax)overlapMax=rr-d; } } });
   overlapPairsMax=Math.max(overlapPairsMax,pairs);
 }
 const speeds=samples.map(s=>({t:s.t,v:s.attacker.speedNow,gap:+Math.hypot(s.attacker.x-s.defender.x,s.attacker.z-s.defender.z).toFixed(1)}));
 const peakSpeed=Math.max(...speeds.map(s=>s.v));
 const speedAtContact=contact?contact.attacker.speedNow:null;
 const slowAfter=contact?samples.find(s=>s.t>=contact.t&&s.attacker.speedNow<1):null;
 const routAt=samples.find(s=>s.defender.state==='routing')?.t??null;
 const atkRoutAt=samples.find(s=>s.attacker.state==='routing')?.t??null;
 const last=samples[samples.length-1];
 return { id:cell.id, contactT:contact?.t??null, peakSpeed:+peakSpeed.toFixed(2), speedAtContact,
   timeToSlow:slowAfter&&contact?+(slowAfter.t-contact.t).toFixed(2):null,
   defLoss2:pct(at(2),'defender'), defLoss5:pct(at(5),'defender'), defLoss15:pct(at(15),'defender'), defLoss30:pct(at(30),'defender'), defLossEnd:pct(last,'defender'),
   atkLoss2:pct(at(2),'attacker'), atkLoss5:pct(at(5),'attacker'), atkLoss15:pct(at(15),'attacker'), atkLoss30:pct(at(30),'attacker'), atkLossEnd:pct(last,'attacker'),
   defMorale0:s0.defender.morale, defMoraleContact:contact?.defender.morale??null, defMorale15:at(15)?.defender.morale??null, defMoraleEnd:last.defender.morale,
   defRoutAt:routAt, atkRoutAt, maxPenRanks:+maxPen.toFixed(2), maxPenCentreRanks:+maxPenCentre.toFixed(2),
   defDepthM:+depthM.toFixed(1), defDisplace:+Math.hypot(last.defender.x-s0.defender.x,last.defender.z-s0.defender.z).toFixed(2),
   defDisplace15:at(15)?+Math.hypot(at(15).defender.x-s0.defender.x,at(15).defender.z-s0.defender.z).toFixed(2):null,
   laneCasPct:totalDefCas?Math.round(100*laneCas/totalDefCas):null,
   overlapMax:+overlapMax.toFixed(3), overlapPairsMax,
   atkSpread0:s0.attacker.spread, atkSpread15:at(15)?.attacker.spread??null, atkSpreadEnd:last.attacker.spread,
   defSpread0:s0.defender.spread, defSpreadEnd:last.defender.spread,
   contactMen15:at(15)?.attacker.contactMen??null, winner:last.winner,
   speedProfile:speeds.filter((_,i)=>i%4===0), lastCharge:last.attacker.lastCharge, defFormation:last.defender.formation, atkGait:last.attacker.gait, atkCohesion:last.attacker.cohesion };
}

const results=[];
for(const cell of cells){
 for(const seed of SEEDS){
  const samples=[];
  console.log('start',cell.id,seed,new Date().toISOString()); let s=await page.evaluate((o)=>window.__game.startChargeLab(o),{...cell,seed}); console.log('started',cell.id,'t',s.t);
  samples.push(s);
  const wantVideo=VIDEO.includes(cell.id)&&seed===SEEDS[0];
  const framesDir=path.join(OUT,'frames-'+cell.id); if(wantVideo)mkdirSync(framesDir,{recursive:true});
  let fi=0;
  const totalSteps=Math.round(Math.min(cell.seconds||45, wantVideo?32:999)/0.25);
  if(!wantVideo){
    // One evaluate for the whole run: per-step CDP round-trips starve
    // under parallel-lane VM load (measured Dec 23).
    const batch=await page.evaluate((n)=>{ const out=[]; for(let i=0;i<n;i++){ const s=window.__game.chargeLabStep(0.25); out.push(s); if(s.winner&&s.t>20)break; } return out; },totalSteps);
    samples.push(...batch); s=samples[samples.length-1];
  } else for(let i=0;i<totalSteps;i++){
    s=await page.evaluate(()=>window.__game.chargeLabStep(0.25));
    samples.push(s);
    if(i%4===0){ const data=await page.evaluate((s)=>{ window.__game.chargeLabCam((s.attacker.x+s.defender.x)/2,(s.attacker.z+s.defender.z)/2,54,0.52,Math.PI/2); return window.__game.chargeLabSnapshot(); },s); writeFileSync(path.join(framesDir,`f${String(fi++).padStart(4,'0')}.jpg`),Buffer.from(data.split(',')[1],'base64')); }
    if(s.winner&&s.t>20)break;
  }
  const m=metrics(cell,samples); m.seed=seed; results.push(m);
  console.log(`${cell.id} seed${seed}: contact=${m.contactT}s defLoss2/15/end=${m.defLoss2}/${m.defLoss15}/${m.defLossEnd}% atkLoss5/end=${m.atkLoss5}/${m.atkLossEnd}% pen=${m.maxPenRanks}r centre=${m.maxPenCentreRanks}r displace=${m.defDisplace}m lane=${m.laneCasPct}% morale ${m.defMorale0}->${m.defMorale15} rout=${m.defRoutAt} slow=${m.timeToSlow}s overlap=${m.overlapMax}m/${m.overlapPairsMax}`);
  if(wantVideo&&fi>4){
    const mp4=path.join(OUT,cell.id+'.mp4');
    execFileSync('ffmpeg',['-y','-framerate','4','-i',path.join(framesDir,'f%04d.jpg'),'-c:v','libx264','-pix_fmt','yuv420p','-crf','23',mp4],{stdio:'ignore'});
    execFileSync('ffmpeg',['-y','-i',mp4,'-vf','select=\'eq(n\\,8)+eq(n\\,24)+eq(n\\,48)+eq(n\\,80)\',tile=4x1','-frames:v','1',path.join(OUT,cell.id+'-contact.jpg')],{stdio:'ignore'});
    console.log(' video',mp4,'frames',fi);
  }
 }
}
// aggregate means
const agg={};
for(const r of results){ (agg[r.id]??=[]).push(r); }
const mean=(rows,k)=>{const v=rows.map(r=>r[k]).filter(x=>x!==null&&x!==undefined);return v.length?+(v.reduce((a,b)=>a+b,0)/v.length).toFixed(2):null;};
const summary=Object.entries(agg).map(([id,rows])=>({id,n:rows.length,
 defLoss2:mean(rows,'defLoss2'),defLoss15:mean(rows,'defLoss15'),defLossEnd:mean(rows,'defLossEnd'),
 atkLoss5:mean(rows,'atkLoss5'),atkLossEnd:mean(rows,'atkLossEnd'),pen:mean(rows,'maxPenRanks'),
 penCentre:mean(rows,'maxPenCentreRanks'),displace:mean(rows,'defDisplace'),lane:mean(rows,'laneCasPct'),
 morale15:mean(rows,'defMorale15'),routs:rows.filter(r=>r.defRoutAt!==null).length,
 slow:mean(rows,'timeToSlow'),overlap:mean(rows,'overlapMax'),spread15:mean(rows,'atkSpread15')}));
console.log('\nSUMMARY (means)');
for(const r of summary)console.log(`${r.id}: def2=${r.defLoss2}% def15=${r.defLoss15}% defEnd=${r.defLossEnd}% atk5=${r.atkLoss5}% atkEnd=${r.atkLossEnd}% pen=${r.pen}r centre=${r.penCentre}r disp=${r.displace}m lane=${r.lane}% morale15=${r.morale15} routs=${r.routs}/${r.n} slow=${r.slow}s overlap=${r.overlap}`);
writeFileSync(path.join(OUT,'results.json'),JSON.stringify({generated:new Date().toISOString(),seeds:SEEDS,summary,results,errors},null,1));
console.log('wrote',path.join(OUT,'results.json'),'errors',errors.length);
await browser.close(); server.close(); fwd.kill();
