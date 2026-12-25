// Lane C UI tray/mobile/arena geometry + interaction proof.
// Desktop 1440x900 + 1280x720, iPhone portrait 402x874 + small
// portrait 360x640, landscape 874x402 + 667x375, arena desktop +
// portrait. Real taps/clicks on card, collapse, panel controls and
// arena buttons; zone-overlap, viewport-containment, card-text
// truncation, panel-controls-below-fold and own-line-above-tray
// checks. Screenshots: docs/qa/screenshots/tray-fix-*.png
// (gitignored QA artifacts).
// Manual lane (needs the browser):
//   npm run build && node tests/ui-tray-fix-geometry.mjs
//   QA_ONLY=desktop,portrait,landscape,arena runs a subset.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync, mkdirSync } from 'node:fs';
import http from 'node:http'; import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DIST = path.join(ROOT, 'dist'); const PORT = Number(process.env.QA_PORT || 4251);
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
const browser = await chromium.launch({ timeout:600000, executablePath:'/opt/meta-chromium/chrome',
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

// Measure every HUD zone + card text fit + panel control reachability.
const measure = () => {
  const rect = el => { if (!el) return null;
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    return { x:r.x, y:r.y, w:r.width, h:r.height, right:r.right, bottom:r.bottom,
             display:cs.display, visibility:cs.visibility }; };
  const byId = id => rect(document.getElementById(id));
  const zones = {};
  for (const id of ['topbar','leftStack','minimapWrap','selPanel','unitCards',
                    'touchControls','hint','infoBar','arenaPanel','deployPanel'])
    zones[id] = byId(id);
  // hint/infoBar inside leftStack are part of that zone, not separate
  const stack = document.getElementById('leftStack');
  for (const id of ['hint','infoBar'])
    if (stack && stack.contains(document.getElementById(id)) &&
        getComputedStyle(document.getElementById(id)).position !== 'fixed')
      zones[id] = null;
  const panel = document.getElementById('selPanel');
  const panelRect = rect(panel);
  const controls = panel ? [...panel.querySelectorAll('button,select')].map(el => {
    const r = el.getBoundingClientRect();
    return { label:(el.textContent || el.getAttribute('aria-label') || el.id).trim().slice(0,28),
             x:r.x, y:r.y, w:r.width, h:r.height, right:r.right, bottom:r.bottom,
             disabled: !!el.disabled };
  }) : [];
  const cards = [...document.querySelectorAll('.unit-card')]
    .filter(c => getComputedStyle(c).display !== 'none');
  const trunc = [];
  for (const c of cards) {
    for (const sel of ['.uc-name','.uc-state']) {
      const el = c.querySelector(sel); if (!el) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none') { trunc.push(`${sel} hidden: "${el.textContent}"`); continue; }
      // line-clamp truncation: content taller than the clamped box
      if (el.scrollHeight > el.clientHeight + 2)
        trunc.push(`${sel} clamped ${el.scrollHeight}>${el.clientHeight}: "${el.textContent}"`);
      if (el.scrollWidth > el.clientWidth + 2)
        trunc.push(`${sel} wide ${el.scrollWidth}>${el.clientWidth}: "${el.textContent}"`);
    }
    const cr = c.getBoundingClientRect();
    for (const sel of ['.uc-count','.uc-name','.uc-state','.uc-role']) {
      const el = c.querySelector(sel); if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.height > 0 && (r.bottom > cr.bottom + 1 || r.top < cr.top - 1))
        trunc.push(`${sel} escapes card: "${el.textContent}"`);
    }
  }
  const targets = {};
  for (const sel of ['.tray-pause','.tray-speed','.tray-collapse','.tray-clear',
                     '.tray-medallion','.tray-tab[data-filter="all"]','.unit-card']) {
    const el = document.querySelector(sel);
    if (el) { const r = el.getBoundingClientRect(); targets[sel] = { w:r.width, h:r.height }; }
  }
  return { zones, vw: innerWidth, vh: innerHeight, panelRect, controls, trunc,
           targets, cardCount: cards.length,
           panelScroll: panel ? { sh: panel.scrollHeight, ch: panel.clientHeight } : null,
           trayH: getComputedStyle(document.body).getPropertyValue('--tray-h').trim() };
};

function zoneChecks(tag, m, opts = {}) {
  const live = Object.entries(m.zones)
    .filter(([,z]) => z && z.display !== 'none' && z.w > 0 && z.h > 0)
    .map(([id,z]) => ({ id, ...z }));
  console.log(`\n== ${tag} == tray-h ${m.trayH} cards ${m.cardCount}`);
  for (const z of live)
    console.log(`  ${z.id}: x${Math.round(z.x)} y${Math.round(z.y)} ${Math.round(z.w)}x${Math.round(z.h)}`);
  const overlaps = [];
  for (let i = 0; i < live.length; i++) for (let j = i+1; j < live.length; j++) {
    const a = live[i], b = live[j];
    if (a.id === 'leftStack' || b.id === 'leftStack') {
      const other = a.id === 'leftStack' ? b : a;
      if (other.id === 'hint' || other.id === 'infoBar') continue;
    }
    const ox = Math.min(a.right, b.right) - Math.max(a.x, b.x);
    const oy = Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y);
    if (ox > 1 && oy > 1) overlaps.push(`${a.id} x ${b.id} (${Math.round(ox)}x${Math.round(oy)}px)`);
  }
  check(`${tag} no zone overlap`, overlaps.length === 0, overlaps.join('; ') || 'clean');
  const outside = live.filter(z => z.x < -1 || z.y < -1 || z.right > m.vw + 1 || z.bottom > m.vh + 1)
    .map(z => `${z.id}(${Math.round(z.x)},${Math.round(z.y)}-${Math.round(z.right)},${Math.round(z.bottom)})`);
  check(`${tag} zones inside viewport`, outside.length === 0, outside.join(',') || 'clean');
  const tray = m.zones.unitCards;
  if (tray && tray.h > 0)
    // 667x375 landscape: 98px tray (44px targets x2 rows) is 26%;
    // every other size is <=25%
    check(`${tag} tray <=25% of viewport height`,
      tray.h <= m.vh * (m.vh < 390 && m.vw > m.vh ? 0.27 : 0.25) + 1,
      `${Math.round(tray.h)}px of ${m.vh} (${Math.round(tray.h / m.vh * 100)}%)`);
  check(`${tag} no card text truncation`, m.trunc.length === 0,
    m.trunc.slice(0,4).join('; ') || 'clean');
  if (m.panelRect && m.panelRect.h > 0) {
    const clipped = m.controls.filter(c =>
      c.y < m.panelRect.y - 1 || c.bottom > m.panelRect.bottom + 1 ||
      c.x < m.panelRect.x - 1 || c.right > m.panelRect.right + 1 ||
      c.bottom > m.vh + 1 || c.y < 0);
    check(`${tag} panel controls all visible (no below-fold)`, clipped.length === 0,
      clipped.map(c => `${c.label} y${Math.round(c.y)}-${Math.round(c.bottom)} panel ${Math.round(m.panelRect.y)}-${Math.round(m.panelRect.bottom)}`).join('; ') ||
      `${m.controls.length} controls in panel ${Math.round(m.panelRect.h)}px, scroll ${m.panelScroll.sh}/${m.panelScroll.ch}`);
    if (opts.touch) {
      const small = m.controls.filter(c => c.h < 43.5);
      check(`${tag} panel targets >=44px`, small.length === 0,
        small.map(c => `${c.label} ${Math.round(c.h)}px`).join('; ') || 'clean');
    }
  }
  const smallT = Object.entries(m.targets).filter(([,t]) => t.h < 43.5 || t.w < 43.5)
    .map(([k,t]) => `${k} ${Math.round(t.w)}x${Math.round(t.h)}`);
  check(`${tag} tray targets >=44px`, smallT.length === 0, smallT.join('; ') || 'clean');
  return live;
}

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

async function battlePage(tag, w, h, touch, setup) {
  const { ctx, page } = await newPage(w, h, touch, '?quality=low');
  await setup(page);
  check(`${tag} battle loads`, await waitBattle(page));
  await sleep(800);
  return { ctx, page };
}
const worstCaseCards = () => {
  const cards = document.querySelectorAll('.unit-card');
  if (cards[0]) {
    cards[0].querySelector('.uc-name').textContent =
      "Constable d'Albret & Guard (centre)";
    cards[0].querySelector('.uc-state').textContent =
      'Wavering: Casualties \u00b7 losing';
  }
  if (cards[1]) {
    cards[1].querySelector('.uc-name').textContent =
      'French & Flemish Infantry (Eustace)';
    cards[1].querySelector('.uc-state').textContent =
      'Steady \u00b7 Melee mode - no fire';
  }
};
const startTest = async p => {
  await p.evaluate(async () => { await window.__game.startBattle({});
    window.__game.setPaused(true); });
};
const startCrecy = async p => {
  await p.evaluate(async () => { await window.__game.startScenario('crecy', 'a');
    window.__game.setPaused(true); });
};
// Own-line screen positions at battle start (before any selection):
// every own unit centre must sit above the tray top.
const ownLine = () => {
  const st = window.__game.getState();
  const tray = document.getElementById('unitCards').getBoundingClientRect();
  const n = st.units.filter(u => u.side === st.playerSide).length;
  const pts = Array.from({length:n}, (_,i) =>
    window.__game.unitScreenPos(i, st.playerSide)).filter(Boolean);
  return { trayTop: tray.top, vh: innerHeight,
           maxY: Math.max(...pts.map(p => p.y)), n: pts.length,
           cam: window.__game.getCamera() };
};

// ---- desktop ----
if (!ONLY || ONLY.includes('desktop')) {
  for (const [w,h] of [[1440,900],[1280,720]]) {
    const tag = `desktop ${w}x${h}`;
    const { ctx, page } = await battlePage(tag, w, h, false, startCrecy);
    await page.evaluate(() => window.__game.setSimming(true));
    await sleep(300);
    let own = await page.evaluate(ownLine).catch(e => ({ err: String(e) }));
    console.log(`  own line: ${JSON.stringify(own)}`);
    if (own.maxY !== undefined)
      check(`${tag} own line above tray at start`, own.maxY < own.trayTop,
        `lowest own unit y${Math.round(own.maxY)} tray top ${Math.round(own.trayTop)}`);
    await page.screenshot({ path: path.join(SHOTS, `tray-fix-desktop-${w}.png`), timeout: 240000 });
    // select via card click: centre-on-unit must land above the tray
    await page.evaluate(() => window.__game.setSimming(false));
    await tapSel(page, '.unit-card[data-unit-id]', false);
    let sel = await page.evaluate(() => window.__game.selectedNames());
    check(`${tag} card click selects`, sel.length === 1, sel.join(','));
    await sleep(300);
    own = await page.evaluate(ownLine).catch(e => ({ err: String(e) }));
    const selPos = await page.evaluate(() => {
      const st = window.__game.getState();
      const tray = document.getElementById('unitCards').getBoundingClientRect();
      return { trayTop: tray.top, vh: innerHeight, cam: window.__game.getCamera() };
    });
    console.log(`  after card select cam ${JSON.stringify(selPos.cam)} trayTop ${Math.round(selPos.trayTop)}`);
    const selY = await page.evaluate(() => {
      const st = window.__game.getState();
      const name = window.__game.selectedNames()[0];
      const mine = st.units.filter(u => u.side === st.playerSide);
      const i = mine.findIndex(u => u.name === name);
      const pos = i >= 0 ? window.__game.unitScreenPos(i, st.playerSide) : null;
      const tray = document.getElementById('unitCards').getBoundingClientRect();
      return { name, y: pos?.y, trayTop: tray.top, vh: innerHeight };
    });
    console.log(`  selected unit pos: ${JSON.stringify(selY)}`);
    if (selY.y !== undefined && selY.y !== null)
      check(`${tag} centred unit above tray`, selY.y < selY.trayTop - 20,
        `${selY.name} y${Math.round(selY.y)} tray top ${Math.round(selY.trayTop)}`);
    await page.evaluate(() => { document.getElementById('hint').classList.remove('hidden');
      window.__game.setSimming(true); });
    await sleep(300);
    await page.evaluate(worstCaseCards);
    const m = await page.evaluate(measure);
    zoneChecks(tag, m);
    await page.screenshot({ path: path.join(SHOTS, `tray-fix-desktop-${w}-selected.png`), timeout: 240000 });
    // collapse / expand by click
    await page.evaluate(() => window.__game.setSimming(false));
    const h0 = await page.evaluate(() => document.getElementById('unitCards').getBoundingClientRect().height);
    await tapSel(page, '.tray-collapse', false);
    const hc = await page.evaluate(() => document.getElementById('unitCards').getBoundingClientRect().height);
    check(`${tag} collapse shrinks tray`, hc < h0 - 50, `${Math.round(h0)} -> ${Math.round(hc)}px`);
    await tapSel(page, '.tray-collapse', false);
    const h1 = await page.evaluate(() => document.getElementById('unitCards').getBoundingClientRect().height);
    check(`${tag} expand restores tray`, Math.abs(h1 - h0) < 2, `${Math.round(h1)}px`);
    await ctx.close();
  }
}

// ---- mobile portrait + landscape ----
const mobileCases = [
  ['portrait 402x874', 402, 874, 'portrait'],
  ['portrait-small 360x640', 360, 640, 'portrait'],
  ['landscape 874x402', 874, 402, 'landscape'],
  ['landscape-small 667x375', 667, 375, 'landscape'],
].filter(([, , , kind]) => !ONLY || ONLY.includes(kind) || ONLY.includes('mobile'));
for (const [tag, w, h] of mobileCases) {
  const { ctx, page } = await battlePage(tag, w, h, true, startTest);
  await page.evaluate(() => window.__game.setSimming(true));
  await sleep(300);
  const own = await page.evaluate(ownLine).catch(e => ({ err: String(e) }));
  console.log(`  own line: ${JSON.stringify(own)}`);
  if (own.maxY !== undefined)
    check(`${tag} own line above tray at start`, own.maxY < own.trayTop,
      `lowest own unit y${Math.round(own.maxY)} tray top ${Math.round(own.trayTop)}`);
  await page.screenshot({ path: path.join(SHOTS, `tray-fix-${tag.replace(/[^a-z0-9]+/gi,'-')}.png`), timeout: 240000 });
  // tap a card (real touchscreen): panel appears, controls reachable
  await page.evaluate(() => window.__game.setSimming(false));
  await tapSel(page, '.unit-card', true);
  let sel = await page.evaluate(() => window.__game.selectedNames());
  check(`${tag} card tap selects`, sel.length === 1, sel.join(','));
  await page.evaluate(() => { document.getElementById('hint').classList.remove('hidden');
    window.__game.setSimming(true); });
  await sleep(300);
  await page.evaluate(worstCaseCards);
  let m = await page.evaluate(measure);
  zoneChecks(tag, m, { touch: true });
  await page.screenshot({ path: path.join(SHOTS, `tray-fix-${tag.replace(/[^a-z0-9]+/gi,'-')}-selected.png`), timeout: 240000 });
  // expanded panel: controls still reachable (scroll allowed only
  // inside stats, never hiding the order buttons)
  await page.evaluate(() => window.__game.setSimming(false));
  await tapSel(page, '#selPanel button[data-act="expand"]', true);
  await page.evaluate(() => window.__game.setSimming(true));
  await sleep(300);
  m = await page.evaluate(measure);
  zoneChecks(`${tag} expanded`, m, { touch: true });
  await page.screenshot({ path: path.join(SHOTS, `tray-fix-${tag.replace(/[^a-z0-9]+/gi,'-')}-expanded.png`), timeout: 240000 });
  await page.evaluate(() => window.__game.setSimming(false));
  await tapSel(page, '#selPanel button[data-act="collapse"]', true);
  // collapse tray by tap, expand again
  const h0 = await page.evaluate(() => document.getElementById('unitCards').getBoundingClientRect().height);
  await tapSel(page, '.tray-collapse', true);
  const hc = await page.evaluate(() => document.getElementById('unitCards').getBoundingClientRect().height);
  check(`${tag} collapse shrinks tray`, hc < h0 - 40, `${Math.round(h0)} -> ${Math.round(hc)}px`);
  await tapSel(page, '.tray-collapse', true);
  await ctx.close();
}

// ---- arena: stats panel vs hint/tray/panel ----
if (!ONLY || ONLY.includes('arena')) {
  for (const [tag, w, h, touch] of [['arena desktop 1440x900',1440,900,false],
                                    ['arena portrait 402x874',402,874,true],
                                    ['arena landscape 874x402',874,402,true]]) {
    const { ctx, page } = await newPage(w, h, touch, '?quality=low');
    await page.evaluate(async () => { await window.__game.startArena({});
      window.__game.setPaused(true); });
    check(`${tag} battle loads`, await waitBattle(page));
    await sleep(600);
    await page.evaluate(() => { window.__game.selectUnit(0);
      document.getElementById('hint').classList.remove('hidden');
      window.__game.setSimming(true); });
    await sleep(400);
    const m = await page.evaluate(measure);
    zoneChecks(tag, m, { touch });
    const arena = await page.evaluate(() => {
      const p = document.getElementById('arenaPanel');
      const r = p.getBoundingClientRect();
      const btns = [...p.querySelectorAll('button')].map(b => {
        const br = b.getBoundingClientRect();
        return { label: b.textContent, y: br.y, bottom: br.bottom, h: br.height }; });
      return { y: r.y, bottom: r.bottom, h: r.height, btns,
               stats: document.getElementById('arenaStats').textContent.slice(0, 80) };
    });
    console.log(`  arena panel y${Math.round(arena.y)}-${Math.round(arena.bottom)} btns ${arena.btns.map(b=>b.label).join('/')}`);
    const clippedBtns = arena.btns.filter(b => b.bottom > m.vh + 1 || b.y < 0);
    check(`${tag} arena buttons inside viewport`, clippedBtns.length === 0,
      clippedBtns.map(b => b.label).join(',') || 'clean');
    await page.screenshot({ path: path.join(SHOTS, `tray-fix-${tag.replace(/[^a-z0-9]+/gi,'-')}.png`), timeout: 240000 });
    // stats toggle by real tap/click
    await page.evaluate(() => window.__game.setSimming(false));
    const before = await page.evaluate(() =>
      document.getElementById('arenaStats').style.display);
    await page.evaluate(() => {
      const b = [...document.querySelectorAll('#arenaPanel button')]
        .find(x => x.textContent.includes('Stats'));
      const r = b.getBoundingClientRect();
      window.__arenaBtn = { x: r.x + r.width/2, y: r.y + r.height/2 };
    });
    const pt = await page.evaluate(() => window.__arenaBtn);
    if (touch) await page.touchscreen.tap(pt.x, pt.y); else await page.mouse.click(pt.x, pt.y);
    await sleep(400);
    const after = await page.evaluate(() =>
      document.getElementById('arenaStats').style.display);
    check(`${tag} arena stats toggle works`, before !== after, `${before} -> ${after}`);
    await ctx.close();
  }
}

check('zero page/console errors', errors.length === 0, errors.slice(0,3).join(' | ') || 'clean');
await browser.close(); server.close(); fwd.kill();
console.log(failures ? `\n${failures} FAILURES` : '\nALL TRAY-FIX CHECKS PASS');
process.exit(failures ? 1 : 0);
