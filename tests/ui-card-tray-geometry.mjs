// Bottom unit-card tray geometry + interaction proof (lane E).
// Desktop 1440x900 (Crecy, medieval portraits), iPhone 17
// portrait 402x874 and landscape 874x402 (test battle, gunpowder
// portraits), worst-case transients forced on, real taps/clicks for
// card select/deselect, medallion, X, filter tabs, group chip,
// pause/speed round buttons and collapse. Screenshots:
// docs/qa/screenshots/card-tray-*.png (gitignored QA artifacts).
// Manual lane (needs the browser):
//   npm run build && node tests/ui-card-tray-geometry.mjs
//   QA_ONLY=portrait,landscape (or desktop) runs a subset.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync, mkdirSync } from 'node:fs';
import http from 'node:http'; import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DIST = path.join(ROOT, 'dist'); const PORT = Number(process.env.QA_PORT || 4249);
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
const ONLY = process.env.QA_ONLY || '';
let failures = 0;
const check = (name, ok, detail='') => { console.log(`${ok?'PASS':'FAIL'} ${name}${detail?': '+detail:''}`); if (!ok) failures++; };
const errors = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function newPage(w, h, touch, query) {
  const ctx = await browser.newContext({ viewport:{width:w,height:h}, hasTouch:touch, isMobile:touch,
    userAgent: touch ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15' : undefined });
  const page = await ctx.newPage();
  page.setDefaultTimeout(300000);
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.route('**/*', async route => { const u = new URL(route.request().url());
    if (u.hostname === 'example.com') {
      const body = await new Promise((resolve,reject)=>{ http.get({host:'127.0.0.1',port:PORT,path:u.pathname+u.search,headers:route.request().headers()},r=>{const c=[];r.on('data',d=>c.push(d));r.on('end',()=>resolve({status:r.statusCode,headers:{'content-type':r.headers['content-type']},body:Buffer.concat(c)}));}).on('error',reject); });
      await route.fulfill(body);
    } else await route.continue().catch(()=>{}); });
  console.log(`loading ${w}x${h} ${query}...`);
  await page.goto('https://example.com/' + query, { waitUntil:'commit', timeout:120000 });
  for (let i = 0; i < 120; i++) {
    if (await page.evaluate(() => !!window.__game).catch(()=>false)) break;
    await sleep(1500);
  }
  return { ctx, page };
}
async function waitBattle(page) {
  for (let i = 0; i < 120; i++) {
    const phase = await page.evaluate(() => window.__game?.getState().phase).catch(()=>null);
    if (phase === 'battle') return true;
    await sleep(1500);
  }
  return false;
}

// Force every transient zone on, then measure independent zones.
const forceAndMeasure = () => {
  const show = (id, text) => { const el = document.getElementById(id);
    el.classList.remove('hidden'); if (text) el.textContent = text; return el; };
  document.getElementById('advisorText').textContent =
    'Advisor: cavalry near the 1st Line Infantry. Form square before they charge?';
  show('advisor');
  const toasts = document.getElementById('toasts'); toasts.innerHTML = '';
  for (const t of ['Battle begins. You command the army.',
                   'Volley fire: full crash every ~26s. Watch morale on the flank.',
                   'Enemy cavalry is moving around your left wing toward the guns.']) {
    const d = document.createElement('div'); d.className = 'toast'; d.textContent = t;
    toasts.appendChild(d);
  }
  show('infoBar', 'Unit selected. Tap ground to move, tap an enemy to attack.');
  show('hint'); show('rotateHint');
  show('formationDragLabel', 'Line: 24 men wide, facing north-east');
  const rect = id => { const el = document.getElementById(id);
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    return { id, x:r.x, y:r.y, w:r.width, h:r.height, right:r.right, bottom:r.bottom,
             display:cs.display, position:cs.position }; };
  const zones = ['topbar','leftStack','minimapWrap','selPanel','unitCards','touchControls',
                 'formationDragLabel'].map(rect);
  for (const id of ['hint','infoBar']) { const r = rect(id);
    if (r.position === 'fixed' && r.display !== 'none') zones.push(r); }
  const targets = {};
  for (const sel of ['.tray-pause','.tray-speed','.tray-collapse','.tray-clear',
                     '.tray-medallion','.tray-tab[data-filter="all"]','.unit-card']) {
    const el = document.querySelector(sel);
    if (el) { const r = el.getBoundingClientRect();
      targets[sel] = { w:r.width, h:r.height }; }
  }
  const cards = [...document.querySelectorAll('.unit-card')];
  return { zones, targets, vw: innerWidth, vh: innerHeight,
    cardCount: cards.length,
    portraitSvgs: document.querySelectorAll('.uc-portrait svg').length,
    roleTiles: document.querySelectorAll('.uc-role svg').length,
    counts: cards.map(c => c.querySelector('.uc-count').textContent),
    roles: cards.map(c => c.dataset.role),
    tabs: [...document.querySelectorAll('.tray-tab[data-filter]')]
      .map(t => t.textContent.trim()) };
};

async function tapSel(page, sel, touch) {
  const box = await page.evaluate(s => {
    const el = document.querySelector(s);
    if (!el) return null;
    el.scrollIntoView({ block:'nearest', inline:'center' });
    const r = el.getBoundingClientRect();
    return { x:r.x + r.width/2, y:r.y + r.height/2, w:r.width, h:r.height };
  }, sel);
  if (!box) return null;
  await sleep(250);
  if (touch) await page.touchscreen.tap(box.x, box.y);
  else await page.mouse.click(box.x, box.y);
  await sleep(450);
  return box;
}

async function runViewport(tag, w, h, touch, shot, setup) {
  const { ctx, page } = await newPage(w, h, touch, '?quality=low');
  await setup(page);
  check(`${tag} battle loads`, await waitBattle(page));
  await sleep(800);
  await page.evaluate(() => { window.__game.selectUnit(1); window.__game.setPaused(true); });
  await sleep(500);
  // Suspend the rAF render loop for capture: SwiftShader at desktop
  // size saturates the main thread and screenshot font-wait starves.
  await page.evaluate(() => window.__game.setSimming(true));
  await sleep(400);
  await page.screenshot({ path: path.join(SHOTS, shot), timeout: 240000 });
  const m = await page.evaluate(forceAndMeasure);
  const live = m.zones.filter(z => z.display !== 'none' && z.w > 0 && z.h > 0);
  console.log(`\n== ${tag} == cards ${m.cardCount} roles ${m.roles.join(',')} tabs ${m.tabs.join(' ')}`);
  for (const z of live)
    console.log(`  ${z.id}: x${Math.round(z.x)} y${Math.round(z.y)} ${Math.round(z.w)}x${Math.round(z.h)}`);
  const overlaps = [];
  for (let i = 0; i < live.length; i++) for (let j = i+1; j < live.length; j++) {
    const a = live[i], b = live[j];
    const ox = Math.min(a.right, b.right) - Math.max(a.x, b.x);
    const oy = Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y);
    if (ox > 1 && oy > 1) overlaps.push(`${a.id} x ${b.id} (${Math.round(ox)}x${Math.round(oy)}px)`);
  }
  check(`${tag} no zone overlap (advisor/objective/panel/minimap/tray)`,
    overlaps.length === 0, overlaps.join('; ') || 'clean');
  const outside = live.filter(z => z.x < -1 || z.y < -1 || z.right > m.vw + 1 || z.bottom > m.vh + 1)
    .map(z => z.id);
  check(`${tag} zones inside viewport`, outside.length === 0, outside.join(',') || 'clean');
  check(`${tag} every card has portrait + role tile + numeric count`,
    m.portraitSvgs === m.cardCount && m.roleTiles === m.cardCount &&
    m.counts.every(c => /^\d+$/.test(c)),
    `${m.portraitSvgs} portraits, counts ${m.counts.join(',')}`);
  const small = Object.entries(m.targets)
    .filter(([,t]) => t.h < 44 || t.w < 44)
    .map(([k,t]) => `${k} ${Math.round(t.w)}x${Math.round(t.h)}`);
  check(`${tag} tray targets >=44px`, small.length === 0, small.join('; ') || 'clean');
  // clear forced transients for interaction checks
  await page.evaluate(() => {
    for (const id of ['advisor','infoBar','formationDragLabel','rotateHint'])
      document.getElementById(id).classList.add('hidden');
    document.getElementById('toasts').innerHTML = '';
  });
  return { ctx, page };
}

// ---- desktop: Agincourt (medieval) ----
if (!ONLY || ONLY.includes('desktop')) {
  const { ctx, page } = await runViewport('desktop 1440x900', 1440, 900, false,
    'card-tray-desktop.png',
    async p => { await p.evaluate(async () => {
      await window.__game.startScenario('crecy', 'a');
      window.__game.setSimming(true); window.__game.setPaused(true); }); });
  // card tap select, tap again deselect
  await tapSel(page, '.unit-card[data-unit-id]', false);
  let sel = await page.evaluate(() => window.__game.selectedNames());
  check('desktop card click selects', sel.length === 1, sel.join(','));
  const firstId = await page.evaluate(() =>
    document.querySelector('.unit-card.sel')?.dataset.unitId);
  await tapSel(page, `.unit-card[data-unit-id="${firstId}"]`, false);
  sel = await page.evaluate(() => window.__game.selectedNames());
  check('desktop tap selected card again deselects', sel.length === 0, sel.join(','));
  // medallion selects general, X deselects
  await tapSel(page, '.tray-medallion', false);
  sel = await page.evaluate(() => window.__game.selectedNames());
  check('desktop medallion selects general', sel.length === 1, sel.join(','));
  await tapSel(page, '.tray-clear', false);
  sel = await page.evaluate(() => window.__game.selectedNames());
  check('desktop tray X deselects', sel.length === 0);
  // filter tabs: cav shows only mounted-role cards, all restores
  await tapSel(page, '.tray-tab[data-filter="cav"]', false);
  let vis = await page.evaluate(() => [...document.querySelectorAll('.unit-card')]
    .filter(c => getComputedStyle(c).display !== 'none').map(c => c.dataset.role));
  const cavEmpty = await page.evaluate(() => {
    const e = document.querySelector('.tray-empty');
    return e && !e.classList.contains('hidden') ? e.textContent : ''; });
  check('desktop Cav tab filters to cavalry/general-mounted only (Crecy: honestly empty)',
    vis.every(r => r === 'cavalry' || r === 'general') &&
    (vis.length > 0 || /No cav units/.test(cavEmpty)),
    vis.join(',') || cavEmpty);
  await tapSel(page, '.tray-tab[data-filter="missile"]', false);
  vis = await page.evaluate(() => [...document.querySelectorAll('.unit-card')]
    .filter(c => getComputedStyle(c).display !== 'none').map(c => c.dataset.role));
  check('desktop Missile tab filters to missile/artillery only',
    vis.length > 0 && vis.every(r => r === 'missile' || r === 'artillery'), vis.join(','));
  await tapSel(page, '.tray-tab[data-filter="all"]', false);
  vis = await page.evaluate(() => [...document.querySelectorAll('.unit-card')]
    .filter(c => getComputedStyle(c).display !== 'none').length);
  const total = await page.evaluate(() => document.querySelectorAll('.unit-card').length);
  check('desktop All tab restores every card', vis === total, `${vis}/${total}`);
  // control group chip appears only after a group is set, recalls it
  await page.evaluate(() => window.__game.selectUnit(2));
  await page.keyboard.press('Control+1');
  await sleep(300);
  await page.evaluate(() => window.__game.selectUnit(0)); // HUD tick rebuilds chips
  const chip = await page.evaluate(() =>
    document.querySelector('.tray-group')?.textContent || null);
  check('desktop group chip G1 appears after Ctrl+1', chip === 'G1', String(chip));
  await tapSel(page, '.tray-group', false);
  sel = await page.evaluate(() => window.__game.selectedNames());
  check('desktop group chip recalls group', sel.length === 1, sel.join(','));
  // speed round button cycles existing control; pause opens sheet
  const speed0 = await page.evaluate(() => document.querySelector('.tray-speed').textContent);
  await tapSel(page, '.tray-speed', false);
  const speed1 = await page.evaluate(() => ({
    tray: document.querySelector('.tray-speed').textContent,
    top: document.getElementById('speedBtn').textContent }));
  check('desktop tray speed drives existing speed control',
    speed0 === '1x' && speed1.tray === '2x' && speed1.top === '2x',
    `${speed0} -> tray ${speed1.tray} top ${speed1.top}`);
  await page.evaluate(() => window.__game.setPaused(false));
  await tapSel(page, '.tray-pause', false);
  const sheetOpen = await page.evaluate(() =>
    !document.getElementById('pauseSheet').classList.contains('hidden'));
  check('desktop tray pause opens pause sheet', sheetOpen);
  await page.evaluate(() => document.getElementById('resumeBtn').click());
  await sleep(400);
  // collapse / expand
  const h0 = await page.evaluate(() =>
    document.getElementById('unitCards').getBoundingClientRect().height);
  await tapSel(page, '.tray-collapse', false);
  const collapsed = await page.evaluate(() => ({
    h: document.getElementById('unitCards').getBoundingClientRect().height,
    scroll: getComputedStyle(document.querySelector('.tray-scroll')).display,
    selname: document.querySelector('.tray-selname').textContent }));
  check('desktop collapse shrinks tray, footer stays',
    collapsed.scroll === 'none' && collapsed.h < h0 - 80,
    `${Math.round(h0)} -> ${Math.round(collapsed.h)}px, selname "${collapsed.selname}"`);
  await tapSel(page, '.tray-collapse', false);
  const h1 = await page.evaluate(() =>
    document.getElementById('unitCards').getBoundingClientRect().height);
  check('desktop expand restores tray', Math.abs(h1 - h0) < 2, `${Math.round(h1)}px`);
  // routing white-flash + shattered dim states, live
  await page.evaluate(() => { window.__game.debugRout(3, 'a', false);
                              window.__game.debugRout(4, 'a', true);
                              window.__game.selectUnit(0); }); // HUD tick paints states
  await sleep(400);
  const states = await page.evaluate(() => ({
    routing: document.querySelectorAll('.unit-card.routing').length,
    shattered: document.querySelectorAll('.unit-card.shattered').length }));
  check('desktop routing + shattered card classes live',
    states.routing >= 1 && states.shattered >= 1, JSON.stringify(states));
  await page.evaluate(() => window.__game.setSimming(true));
  await sleep(400);
  await page.screenshot({ path: path.join(SHOTS, 'card-tray-desktop-states.png'), timeout: 240000 });
  await ctx.close();
}

// ---- mobile portrait + landscape: test battle (gunpowder) ----
for (const [tag, w, h, shot] of [
    ['iphone17-portrait 402x874', 402, 874, 'card-tray-mobile-portrait.png'],
    ['iphone17-landscape 874x402', 874, 402, 'card-tray-mobile-landscape.png']]
    .filter(([tag]) => !ONLY || ONLY.split(',').some(k => tag.includes(k)))) {
  const { ctx, page } = await runViewport(tag, w, h, true, shot,
    async p => { await p.goto('https://example.com/?test&quality=low',
        { waitUntil:'commit', timeout:120000 }).catch(()=>{});
      for (let i = 0; i < 120; i++) {
        const ok = await p.evaluate(() => {
          if (!window.__game) return false;
          if (window.__game.getState().phase === 'battle') {
            window.__game.setSimming(true); window.__game.setPaused(true);
            return true;
          } return false;
        }).catch(()=>false);
        if (ok) break;
        await sleep(1500);
      } });
  // tray actually scrolls horizontally, and a drag-scroll ending on
  // a card does not select it (capture-phase guard in hud.ts)
  const drag = await page.evaluate(() => {
    const sc = document.querySelector('.tray-scroll');
    const card = sc.querySelector('.unit-card');
    const before = window.__game.selectedNames().join(',');
    const r = card.getBoundingClientRect();
    const opts = (x) => ({ bubbles: true, clientX: x, clientY: r.y + 20, pointerId: 7 });
    card.dispatchEvent(new PointerEvent('pointerdown', opts(r.x + 10)));
    card.dispatchEvent(new PointerEvent('pointermove', opts(r.x + 70)));
    card.dispatchEvent(new PointerEvent('pointerup', opts(r.x + 70)));
    card.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: r.x + 70 }));
    sc.scrollLeft = 120;
    return { before, after: window.__game.selectedNames().join(','),
             scrollable: sc.scrollWidth > sc.clientWidth + 40,
             scrolled: sc.scrollLeft > 0 };
  });
  check(`${tag} tray scrolls, drag does not tap-select`,
    drag.scrollable && drag.scrolled && drag.before === drag.after,
    JSON.stringify(drag));
  await page.evaluate(() => { document.querySelector('.tray-scroll').scrollLeft = 0; });
  // tap card select / tap again deselect (real touchscreen)
  await tapSel(page, '.unit-card', true);
  let sel = await page.evaluate(() => window.__game.selectedNames());
  check(`${tag} card tap selects`, sel.length === 1, sel.join(','));
  const selId = await page.evaluate(() =>
    document.querySelector('.unit-card.sel')?.dataset.unitId);
  await tapSel(page, `.unit-card[data-unit-id="${selId}"]`, true);
  sel = await page.evaluate(() => window.__game.selectedNames());
  check(`${tag} tap selected card again deselects`, sel.length === 0, sel.join(','));
  // filter + medallion + X + collapse by tap
  await tapSel(page, '.tray-tab[data-filter="cav"]', true);
  const vis = await page.evaluate(() => [...document.querySelectorAll('.unit-card')]
    .filter(c => getComputedStyle(c).display !== 'none').map(c => c.dataset.role));
  check(`${tag} Cav tab filters`, vis.length > 0 &&
    vis.every(r => r === 'cavalry' || r === 'general'), vis.join(','));
  await tapSel(page, '.tray-tab[data-filter="all"]', true);
  await tapSel(page, '.tray-medallion', true);
  sel = await page.evaluate(() => window.__game.selectedNames());
  check(`${tag} medallion tap selects general`, sel.length === 1, sel.join(','));
  await tapSel(page, '.tray-clear', true);
  sel = await page.evaluate(() => window.__game.selectedNames());
  check(`${tag} tray X tap deselects`, sel.length === 0);
  const h0 = await page.evaluate(() =>
    document.getElementById('unitCards').getBoundingClientRect().height);
  await tapSel(page, '.tray-collapse', true);
  const hc = await page.evaluate(() =>
    document.getElementById('unitCards').getBoundingClientRect().height);
  check(`${tag} collapse shrinks tray`, hc < h0 - 50,
    `${Math.round(h0)} -> ${Math.round(hc)}px`);
  await tapSel(page, '.tray-collapse', true);
  await ctx.close();
}

check('zero page/console errors', errors.length === 0, errors.slice(0,3).join(' | ') || 'clean');
await browser.close(); server.close(); fwd.kill();
console.log(failures ? `\n${failures} FAILURES` : '\nALL CARD TRAY CHECKS PASS');
process.exit(failures ? 1 : 0);
