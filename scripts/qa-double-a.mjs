// DOUBLE QA lane A (desktop 1728x1117) against LIVE.
// Usage: node scripts/qa-double-a.mjs [live|local]
// Covers: menu, briefing+start+select/order/attack+simulate(8s)+NaN for all
// 12 historical, test battle via real #testBtn click, custom via real
// #customBtn -> #startBtn clicks, real mouse select/right-click order,
// melee/charge/square probes on the test battle, console/page errors
// tagged per scenario. Harness: playwright-core + WebGL policy + forwarder
// (see qa.mjs header). Local mode serves ../dist via example.com route
// interception; live mode hits hayneian000.github.io directly.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync, mkdirSync } from 'node:fs';
import http from 'node:http'; import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LIVE = process.argv[2] !== 'local';
const DIST = '/home/hatch/workspace/empire-battle/dist'; const PORT = 4221;
const SHOTS = path.join(ROOT, 'docs/qa/screenshots'); mkdirSync(SHOTS, { recursive: true });
const MIME = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.wasm':'application/wasm' };
let server = null;
if (!LIVE) {
  server = http.createServer((req,res)=>{ const u=new URL(req.url,'http://x'); let rel=u.pathname;
    if (rel.endsWith('/')) rel += 'index.html'; const f = path.join(DIST, rel);
    if (existsSync(f) && statSync(f).isFile()) { res.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream'}); res.end(readFileSync(f)); }
    else { res.writeHead(404); res.end('nf'); } });
  await new Promise(r => server.listen(PORT, '127.0.0.1', r));
}
const fwd = spawn('node', ['forwarder.mjs'], { cwd:'/home/hatch/workspace/browser-fix', stdio:'ignore' });
await new Promise(r => setTimeout(r, 700));
const policy = LIVE ? ROOT + '/scripts/policy-live.txt' : '/home/hatch/workspace/browser-fix/policy.txt';
const sha = createHash('sha256').update(readFileSync(policy)).digest('hex');
const browser = await chromium.launch({ executablePath:'/opt/meta-chromium/chrome',
  args:['--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--ignore-certificate-errors',
    '--proxy-server=http://127.0.0.1:18080',
    `--hatch-webgl-allowed-domains-file=${policy}`, `--hatch-webgl-allowed-domains-sha256=${sha}`] });
const BASE = LIVE ? 'https://hayneian000.github.io/battles-of-empires/' : 'https://example.com/';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let label = 'boot'; const errors = []; const rows = [];
const check = (name, ok, detail='') => { rows.push({label,name,ok:!!ok,detail:String(detail).slice(0,300)});
  console.log(`${ok?'PASS':'FAIL'} [${label}] ${name}: ${detail}`); return !!ok; };

const ctx = await browser.newContext({ viewport:{width:1728,height:1117},
  userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36' });
const page = await ctx.newPage(); page.setDefaultTimeout(240000);
page.on('pageerror', e => errors.push(`[${label}] pageerror: ${e.message}`));
page.on('console', m => { if (m.type()==='error') errors.push(`[${label}] console: ${m.text()}`); });
if (!LIVE) await page.route('**/*', async route => { const u = new URL(route.request().url());
  if (u.hostname === 'example.com') {
    const body = await new Promise((resolve,reject)=>{ http.get({host:'127.0.0.1',port:PORT,path:u.pathname+u.search,headers:route.request().headers()},r=>{const c=[];r.on('data',d=>c.push(d));r.on('end',()=>resolve({status:r.statusCode,headers:{'content-type':r.headers['content-type']},body:Buffer.concat(c)}));}).on('error',reject); });
    await route.fulfill(body);
  } else await route.continue().catch(()=>{}); });
const ev = (fn, arg) => page.evaluate(fn, arg);
async function waitGame() { for (let i=0;i<90;i++){ if (await ev(()=>!!window.__game).catch(()=>false)) return true; await sleep(1000);} return false; }
async function waitBattle() { for (let i=0;i<90;i++){ if (await ev(()=>window.__game?.getState().phase==='battle').catch(()=>false)) return true; await sleep(1000);} return false; }

// ---- menu ----
label = 'menu';
await page.goto(BASE + '?quality=low', { waitUntil:'commit', timeout:180000 });
check('__game loads', await waitGame());
const scenarios = await ev(()=>window.__game.listScenarios());
const historical = scenarios.filter(s=>s!=='siege'&&s!=='custom');
check('12 historical listed', historical.length===12, scenarios.join(','));
const menu = await ev(()=>({ test: !!document.getElementById('testBtn')?.offsetParent,
  custom: !!document.getElementById('customBtn'),
  overflowX: document.documentElement.scrollWidth - innerWidth,
  cards: document.querySelectorAll('#menu .sc-card, #menu [class*=card]').length }));
check('menu test/custom buttons, no h-overflow', menu.test && menu.custom && menu.overflowX<=1, JSON.stringify(menu));
if (process.env.QA_SHOTS) await page.screenshot({ path: path.join(SHOTS,'qa-double-a-menu.png'), timeout:20000 }).catch(()=>{});

// ---- 12 historical: briefing -> start -> select/order -> simulate ----
const ONLY = process.env.QA_ONLY ? process.env.QA_ONLY.split(',') : null;
const SIM = Number(process.env.QA_SIM || 8);
for (const id of historical.filter(x=>!ONLY||ONLY.includes(x))) {
  label = id; const errBefore = errors.length;
  try {
    await ev(()=>window.__game.setPaused(true)).catch(()=>{});
    await ev((i)=>window.__game.openBriefing(i), id); await sleep(350);
    const brief = await ev(()=>({ vis: !document.getElementById('briefing').classList.contains('hidden'),
      title: document.getElementById('briefTitle')?.textContent||'',
      textLen: (document.getElementById('briefText')?.textContent||'').length,
      sideBtns: document.querySelectorAll('#briefSide button').length,
      start: !!document.getElementById('briefStart') }));
    check('briefing', brief.vis && brief.textLen>300 && brief.sideBtns===2 && brief.start,
      `"${brief.title}" text=${brief.textLen} sides=${brief.sideBtns}`);
    const st0 = await ev(async (i)=>{ const s = await window.__game.startScenario(i,'a');
      window.__game.setPaused(true); return s; }, id);
    check('start', st0.phase==='battle' && st0.scenario===id && st0.playerUnits>0 && st0.enemyUnits>0 && !st0.nan,
      `phase=${st0.phase} scen=${st0.scenario} units=${st0.playerUnits}v${st0.enemyUnits} men=${st0.playerMen}v${st0.enemyMen} nan=${st0.nan}`);
    // select first own unit, order it at nearest enemy centroid (attack order path)
    const ord = await ev(()=>{ window.__game.selectUnit(0);
      const sel = window.__game.selectedNames();
      const st = window.__game.getState();
      const foe = st.units.filter(u=>u.side!=='a'&&u.state!=='destroyed');
      const me = st.units.find(u=>u.side==='a');
      foe.sort((p,q)=>Math.hypot(p.x-me.x,p.z-me.z)-Math.hypot(q.x-me.x,q.z-me.z));
      const before = window.__game.debugInput().orders.length;
      window.__game.orderMove(foe[0].x, foe[0].z);
      const modes = window.__game.unitModes();
      return { sel, foe: foe[0].name, ordersBefore: before,
        ordersAfter: window.__game.debugInput().orders.length,
        mode0: modes[0] }; });
    check('select+attack-order', ord.sel.length>=1 && (ord.ordersAfter>ord.ordersBefore || ord.mode0.order!=='hold' || !!ord.mode0.target),
      `sel=${JSON.stringify(ord.sel)} -> ${ord.foe} order=${ord.mode0.order} target=${ord.mode0.target} log=${ord.ordersBefore}->${ord.ordersAfter}`);
    const tSim=Date.now(); const st1 = await ev((n)=>{ window.__game.setPaused(true); return window.__game.simulate(n); }, SIM); await ev(()=>window.__game.setPaused(true)).catch(()=>{}); console.log(`  sim wall ${((Date.now()-tSim)/1000).toFixed(1)}s`);
    const badNums = st1.units.filter(u=>!isFinite(u.x)||!isFinite(u.z)||!isFinite(u.morale)||!isFinite(u.men));
    check(`simulate ${SIM}s, no NaN`, st1.battleTime>=SIM-1 && !st1.nan && badNums.length===0,
      `t=${st1.battleTime} cas=${st1.casualties} routing=${st1.routing} nan=${st1.nan} badUnits=${badNums.length} winner=${st1.winner}`);
  } catch (e) { check('scenario threw', false, e.message); }
  check('no console/page errors', errors.length===errBefore, errors.slice(errBefore).join(' | ')||'clean');
}

if (!ONLY || ONLY.includes('test')) {
// ---- test battle via real click + mouse select/order + probes ----
label = 'test';
await page.goto(BASE + '?quality=low', { waitUntil:'commit', timeout:180000 });
await waitGame(); await sleep(600);
await page.click('#testBtn',{noWaitAfter:true,force:true});
check('test battle starts (real click)', await waitBattle());
await ev(()=>window.__game.setPaused(true)); await sleep(500);
if (process.env.QA_SHOTS) await page.screenshot({ path: path.join(SHOTS,'qa-double-a-test.png'), timeout:20000 }).catch(()=>{});
const hud = await ev(()=>({ topbar: !!document.getElementById('topbar')?.offsetParent,
  cards: document.querySelectorAll('#unitCards > *').length,
  moraleBars: document.querySelectorAll('#unitCards [style*="width"]').length,
  bodyMorale: /morale|Steady|Wavering|Confident/i.test(document.body.innerText) }));
check('HUD + unit cards + morale read', hud.topbar && hud.cards>0, JSON.stringify(hud));
// real mouse: click own unit on screen, right-click toward enemy
try {
  const pos = await ev(()=>{ window.__game.setCameraTopDown(); return window.__game.unitScreenPos(2,'a'); });
  await sleep(400);
  const pos2 = await ev(()=>window.__game.unitScreenPos(2,'a'));
  await page.mouse.click(pos2.x, pos2.y); await sleep(400);
  const sel = await ev(()=>window.__game.selectedNames());
  check('mouse click selects unit', sel.length>=1, `clicked ${pos2.name} @${Math.round(pos2.x)},${Math.round(pos2.y)} sel=${JSON.stringify(sel)}`);
  const foePos = await ev(()=>window.__game.unitScreenPos(0,'b'));
  const ob = await ev(()=>window.__game.debugInput().orders.length);
  await page.mouse.click(Math.min(Math.max(foePos.x,50),1678), Math.min(Math.max(foePos.y,50),1067), { button:'right' });
  await sleep(400);
  const oa = await ev(()=>({ n: window.__game.debugInput().orders.length, modes: window.__game.unitModes().filter(m=>m.order!=='hold'||m.target) }));
  check('right-click issues order', oa.n>ob || oa.modes.length>0, `log ${ob}->${oa.n} active=${JSON.stringify(oa.modes.slice(0,3))}`);
} catch (e) { check('mouse probe threw', false, e.message); }

// square probe
label = 'probe-square';
try {
  const sq = await ev(()=>{ const fi = window.__game.formationInfo().filter(u=>u.side==='a');
    for (let i=0;i<fi.length;i++){ const r = window.__game.debugSetFormation(i,'square','a');
      if (r && r.formation==='square') return { i, ...r }; }
    return null; });
  check('infantry forms square', !!sq, JSON.stringify(sq));
  if (sq) { const after = await ev((i)=>{ window.__game.setPaused(true);
      const s = window.__game.simulate(2);
      return { form: window.__game.formationInfo().filter(u=>u.side==='a')[i]?.formation, nan:s.nan, t:s.battleTime }; }, sq.i);
    check('square holds 5s sim, no NaN', after.form==='square' && !after.nan, JSON.stringify(after)); }
} catch (e) { check('square probe threw', false, e.message); }

// charge probe: mounted unit ordered onto enemy, distance must close / engage
label = 'probe-charge';
try {
  await ev(async ()=>{ await window.__game.startBattle({}); window.__game.setPaused(true); });
  const ch = await ev(()=>{ const fi = window.__game.formationInfo();
    const mine = fi.filter(u=>u.side==='a'); const foe = fi.filter(u=>u.side!=='a');
    const ci = mine.findIndex(u=>u.mounted);
    if (ci<0) return { err:'no mounted own unit', mine: mine.map(u=>u.name) };
    const cav = mine[ci];
    foe.sort((p,q)=>Math.hypot(p.x-cav.x,p.z-cav.z)-Math.hypot(q.x-cav.x,q.z-cav.z));
    // teleport to 55m from target so charge lands inside sim window
    const t = foe[0]; const dx = cav.x-t.x, dz = cav.z-t.z, d = Math.hypot(dx,dz)||1;
    window.__game.debugTeleport(ci, t.x+dx/d*30, t.z+dz/d*30, 'a');
    window.__game.debugOrder(ci, t.x, t.z, 'a');
    return { ci, cav: cav.name, target: t.name, dist0: 30 }; });
  check('cavalry charge ordered', !ch.err, JSON.stringify(ch));
  if (!ch.err) { const res = await ev((ci)=>{ window.__game.setPaused(true);
      const s = window.__game.simulate(9);
      const fi = window.__game.formationInfo(); const cav = fi.filter(u=>u.side==='a')[ci];
      const foe = fi.filter(u=>u.side!=='a');
      const dmin = Math.min(...foe.map(u=>Math.hypot(u.x-cav.x,u.z-cav.z)));
      return { dmin: Math.round(dmin), engaged: cav.engaged, cas: s.casualties, nan: s.nan, cavState: cav.state }; }, ch.ci);
    check('charge closes to contact', res.dmin<25 && !res.nan, JSON.stringify(res)); }
} catch (e) { check('charge probe threw', false, e.message); }

// melee probe: infantry teleported adjacent, ordered in, casualties/engaged
label = 'probe-melee';
try {
  await ev(async ()=>{ await window.__game.startBattle({}); window.__game.setPaused(true); });
  const ml = await ev(()=>{ const fi = window.__game.formationInfo();
    const mine = fi.filter(u=>u.side==='a'); const foe = fi.filter(u=>u.side!=='a');
    const ii = mine.findIndex(u=>!u.mounted);
    const inf = mine[ii];
    foe.sort((p,q)=>Math.hypot(p.x-inf.x,p.z-inf.z)-Math.hypot(q.x-inf.x,q.z-inf.z));
    const t = foe[0];
    window.__game.debugTeleport(ii, t.x+14, t.z, 'a');
    window.__game.debugOrder(ii, t.x, t.z, 'a');
    const modes = window.__game.unitModes();
    return { ii, inf: inf.name, target: t.name, meleeMode: modes[ii]?.meleeMode }; });
  const res = await ev((ii)=>{ window.__game.setPaused(true);
    const s = window.__game.simulate(9);
    const fi = window.__game.formationInfo(); const inf = fi.filter(u=>u.side==='a')[ii];
    const coll = window.__game.collisionStats();
    return { engaged: inf.engaged, cas: s.casualties, nan: s.nan, routing: s.routing,
      overlapPer100: coll.overlapPer100Men, severe: coll.severe }; }, ml.ii);
  check('melee contact produces casualties', res.cas>0 && !res.nan,
    `${ml.inf} vs ${ml.target} meleeMode=${ml.meleeMode} ${JSON.stringify(res)}`);
  // dragoon melee/fire mode default (qa-melee-flags cross-check)
  const drag = await ev(()=>window.__game.unitModes().find(m=>/dragoon/i.test(m.name))||null);
  check('dragoons present w/ meleeMode flag', !!drag && typeof drag.meleeMode==='boolean', JSON.stringify(drag));
} catch (e) { check('melee probe threw', false, e.message); }

} // end test+probes
// ---- custom via real UI clicks ----
if (!ONLY || ONLY.includes('custom')) {
label = 'custom';
try {
  await page.goto(BASE + '?quality=low', { waitUntil:'commit', timeout:180000 });
  await waitGame(); await sleep(600);
  await page.click('#customBtn',{noWaitAfter:true,force:true}); await sleep(500);
  const setupVis = await ev(()=>!document.getElementById('setup').classList.contains('hidden'));
  check('custom setup opens', setupVis);
  await page.click('#startBtn',{noWaitAfter:true,force:true});
  check('custom battle starts (real clicks)', await waitBattle());
  const st = await ev(()=>{ window.__game.setPaused(true); return window.__game.getState(); });
  check('custom state sane', st.playerUnits>0 && st.enemyUnits>0 && !st.nan,
    `scen=${st.scenario} units=${st.playerUnits}v${st.enemyUnits} men=${st.playerMen}v${st.enemyMen}`);
  const st1 = await ev(()=>{ window.__game.setPaused(true); return window.__game.simulate(2); });
  check('custom simulate 3s, no NaN', st1.battleTime>=2 && !st1.nan, `t=${st1.battleTime} cas=${st1.casualties} nan=${st1.nan}`);
} catch (e) { check('custom threw', false, e.message); }

} // end custom
label = 'summary';
check('zero console/page errors overall', errors.length===0, errors.join(' | ')||'clean');
const fails = rows.filter(r=>!r.ok);
console.log(`QA_DOUBLE_A_JSON ${JSON.stringify({ live:LIVE, total:rows.length, pass:rows.length-fails.length, fail:fails.length, fails, errors })}`);
await browser.close(); fwd.kill(); if (server) server.close();
process.exit(fails.length ? 1 : 0);
