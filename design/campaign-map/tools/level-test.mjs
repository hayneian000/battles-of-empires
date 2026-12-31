// Settlement levels: slots, upgrades locked by townspeople, shrinking, knocking down, looting, and both screen sizes.
import {createRequire} from 'module';import http from 'http';import fs from 'fs';const r=createRequire(import.meta.url);let pw;for(const p of ['/opt/npm-tools/node_modules/playwright-core','/opt/npm-tools/node_modules/playwright','/home/claude/.npm-global/lib/node_modules/playwright-core','/home/claude/.npm-global/lib/node_modules/playwright','playwright'])try{pw=r(p);break}catch{}
const ty={html:'text/html',js:'text/javascript',png:'image/png',jpg:'image/jpeg'};const sv=http.createServer((q,s)=>{const f='../map'+(q.url=='/'?'/index.html':q.url);if(!fs.existsSync(f)){s.writeHead(404);return s.end()}s.writeHead(200,{'content-type':ty[f.split('.').pop()]});s.end(fs.readFileSync(f))}).listen(8128);
const b=await pw.chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});let bad=0;const ok=(n,c,x='')=>{if(!c)bad++;console.log(c?'ok  ':'FAIL',n,x)};
const p=await b.newPage({viewport:{width:1280,height:800}});p.setDefaultTimeout(60000);p.on('pageerror',e=>ok('no page error',0,e.message));p.on('console',m=>m.type()=='error'&&!/ERR_/.test(m.text())&&ok('no console error',0,m.text().slice(0,300)));
await p.route(/googleapis|gstatic/,q=>q.abort());await p.route(/three\.min/,q=>q.fulfill({contentType:'text/javascript',body:fs.readFileSync('../sources/node_modules/three/build/three.min.js')}));await p.goto('http://localhost:8128/');await p.waitForFunction(()=>window.__map);
try{


const T=n=>p.evaluate(n=>{const m=__map,t=m.M.towns.find(t=>t.n==n);return{lv:t.lv,tn:t.tn,b:{...t.b},q:t.q&&{...t.q},s:m.slots(t)}},n),set=(n,o)=>p.evaluate(([n,o])=>{const m=__map,t=m.M.towns.find(t=>t.n==n);Object.assign(t,o);m.build(t)},[n,o]),end=k=>p.evaluate(k=>{for(let i=0;i<k;i++)__map.endTurn()},k);
const open=async n=>{await p.evaluate(n=>{const m=__map,t=m.M.towns.find(t=>t.n==n);if(m.town)m.pickTown(m.town);Object.assign(m.G,{x:t.x,z:t.y+8,d:110});Object.assign(m.C,m.G);m.pickTown(t)},n);await p.waitForTimeout(600)};
ok('nobody starts with more buildings than slots',await p.evaluate(()=>__map.M.towns.every(t=>!t.id||t.k=='native'||Object.keys(t.b).length<=__map.slots(t))));
for(const [w,h,n] of [[1280,800,'desk'],[390,844,'phone']]){await p.setViewportSize({width:w,height:h});await set('Trenton',{lv:2,tn:2000,b:{},q:null});await open('Trenton');
 ok(n+' upgrade is locked below 3,000 people',await p.locator('#town [data-k=main]').getAttribute('aria-disabled')=='true');
 await p.click('#town [data-s="1"] >> nth=0');await p.waitForTimeout(200);await p.click('#town [data-k=market]');ok(n+' an empty slot takes a building',(await T('Trenton')).q.k=='market');await end(2);await p.click('#town [data-s="1"] >> nth=0');await p.waitForTimeout(200);await p.click('#town [data-k=farms]');await end(2);
 let s=await T('Trenton');ok(n+' two slots fill and no more open',Object.keys(s.b).length==2&&await p.locator('#town [data-s="1"]').count()==0,JSON.stringify(s.b));
 await set('Trenton',{tn:3100});await open('Trenton');await p.click('#town [data-k=main]');s=await T('Trenton');ok(n+' enough people unlock the upgrade',s.q&&s.q.k=='main'&&s.q.left==5);await end(5);s=await T('Trenton');ok(n+' it becomes a town with 3 slots',s.lv==3&&s.s==3,await p.innerText('#news'));
 const x=p.locator('#town [data-d=farms]');await x.scrollIntoViewIfNeeded();await x.click();ok(n+' knocking down asks first',!!(await T('Trenton')).b.farms);await p.locator('#town [data-d=farms]').click();ok(n+' then clears the slot',!(await T('Trenton')).b.farms);await p.screenshot({path:`l_${n}.png`})}
await p.setViewportSize({width:1280,height:800});
await set('Trenton',{lv:3,tn:2500,b:{market:3,farms:1,barracks:2},q:null});await end(1);let s=await T('Trenton');ok('17% short: the level holds',s.lv==3,Math.round(s.tn));
await set('Trenton',{tn:2200});await end(1);s=await T('Trenton');ok('over 20% short: it drops, and the least developed building closes',s.lv==2&&!s.b.farms&&s.b.market==2&&s.b.barracks==2,JSON.stringify(s.b)+' '+await p.innerText('#news'));
await set('Lancaster',{tn:40000});await open('Lancaster');ok('minor settlements stop at level 3',await p.locator('#town [data-k=main] em').innerText()=='Finished'&&await p.locator('#town .lock').count()==0);
await set('Crown Point',{b:{walls:2}});await open('Crown Point');ok('defences are not tied to size',(await T('Crown Point')).lv==1&&await p.locator('#town [data-k=walls]').getAttribute('aria-disabled')==null);
const r0=(await T('Reading')).tn;await end(26);const r1=(await T('Reading')).tn;ok('a town draws people in',r1>r0*1.3&&r1<r0*1.8,Math.round(r0)+' to '+Math.round(r1));
await end(60);ok('slots and levels stay valid over three years',await p.evaluate(()=>__map.M.towns.every(t=>!t.id||t.k=='native'||t.ruin||t.lv>=1&&t.lv<=(t.m?5:3)&&Object.keys(t.b).length<=__map.slots(t)&&t.tn<=__map.total(t)+1)));
}catch(e){ok('finished',0,e.message.slice(0,300));await p.screenshot({path:'rx.png'})}
console.log(bad?bad+' failed':'all passed');await b.close();sv.close();process.exit(bad?1:0);
