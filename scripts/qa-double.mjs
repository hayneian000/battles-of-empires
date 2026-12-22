// Double QA: (A) automated playthrough, (B) adversarial realistic-touch
// playthrough + gesture fuzz, plus laptop mouse/keyboard matrix.
// Real CDP touch dispatch (Input.dispatchTouchEvent), not synthetic
// PointerEvents and not page.touchscreen.tap alone: variable timing,
// finger jitter, drag velocity, multi-touch, interrupted gestures,
// rotate mid-gesture. Usage: npm run build && node scripts/qa-double.mjs [live]
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync, readdirSync, renameSync } from 'node:fs';
import http from 'node:http'; import path from 'node:path';
import { spawn } from 'node:child_process';
const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium, devices } = require('playwright-core');
const ROOT = '/home/hatch/workspace/empire-battle';
const DIST = path.join(ROOT, 'dist'); const PORT = 4217;
const LIVE = process.argv[2] === 'live';
const SHOTS = path.join(ROOT, 'docs/qa/screenshots');
const VIDS = path.join(ROOT, 'docs/qa/videos');
mkdirSync(SHOTS, { recursive: true }); mkdirSync(VIDS, { recursive: true });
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

const results = []; const errors = [];
const check = (pass, name, ok, detail='') => {
  results.push({ pass, name, ok: !!ok, detail: String(detail) });
  console.log(`${ok?'PASS':'FAIL'} [${pass}] ${name}: ${detail}`);
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
// deterministic jitter/fuzz
let seed = 20261221;
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;

async function newPage({ w, h, touch=false, video=null }) {
  const ctx = await browser.newContext({
    viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch,
    deviceScaleFactor: touch ? 2 : 1,
    userAgent: touch
      ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
      : 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
    ...(video ? { recordVideo: { dir: VIDS, size: { width: w, height: h } } } : {}),
  });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  if (!LIVE) await page.route('**/*', async route => { const u = new URL(route.request().url());
    if (u.hostname === 'example.com') {
      const body = await new Promise((resolve,reject)=>{ http.get({host:'127.0.0.1',port:PORT,path:u.pathname+u.search,headers:route.request().headers()},r=>{const c=[];r.on('data',d=>c.push(d));r.on('end',()=>resolve({status:r.statusCode,headers:{'content-type':r.headers['content-type']},body:Buffer.concat(c)}));}).on('error',reject); });
      await route.fulfill(body);
    } else await route.continue().catch(()=>{}); });
  const cdp = await ctx.newCDPSession(page);
  return { ctx, page, cdp };
}
async function gotoBattle(page, q='?test&quality=low') {
  await page.goto((LIVE ? 'https://hayneian000.github.io/battles-of-empires/' : 'https://example.com/') + q,
    { waitUntil: 'commit', timeout: 180000 });
  for (let i = 0; i < 90; i++) {
    if (await page.evaluate(() => window.__game?.getState().phase === 'battle').catch(()=>false)) return true;
    await sleep(1500);
  }
  return false;
}
// ---- CDP touch primitives (real touch pipeline) ----
function touch(cdp, type, points) {
  return cdp.send('Input.dispatchTouchEvent', { type,
    touchPoints: points.map(p => ({ x: p.x, y: p.y, id: p.id ?? 1, radiusX: 12, radiusY: 12, force: 1 })) });
}
async function tap(cdp, x, y, { dur=90, jitter=2 } = {}) {
  await touch(cdp, 'touchStart', [{ x, y }]);
  const steps = Math.max(1, Math.round(dur / 30));
  for (let i = 0; i < steps; i++) {
    await sleep(dur / steps);
    await touch(cdp, 'touchMove', [{ x: x + (rnd()-.5)*2*jitter, y: y + (rnd()-.5)*2*jitter }]);
  }
  await touch(cdp, 'touchEnd', []);
  await sleep(220);
}
async function drag(cdp, x1, y1, x2, y2, { dur=420, jitter=1.5, id=1 } = {}) {
  await touch(cdp, 'touchStart', [{ x: x1, y: y1, id }]);
  const steps = Math.max(4, Math.round(dur / 24));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps, e = t*t*(3-2*t); // ease in/out like a finger
    await sleep(dur / steps);
    await touch(cdp, 'touchMove', [{ x: x1+(x2-x1)*e+(rnd()-.5)*2*jitter,
      y: y1+(y2-y1)*e+(rnd()-.5)*2*jitter, id }]);
  }
  await touch(cdp, 'touchEnd', []);
  await sleep(220);
}
async function pinch(cdp, cx, cy, from, to, { dur=480, rotate=0, lift='both' } = {}) {
  const pt = (d, a, id) => ({ x: cx + Math.cos(a)*d, y: cy + Math.sin(a)*d, id });
  await touch(cdp, 'touchStart', [pt(from, 0, 1)]);
  await sleep(70);
  await touch(cdp, 'touchStart', [pt(from, 0, 1), pt(from, Math.PI, 2)]);
  const steps = Math.max(4, Math.round(dur / 24));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps, d = from + (to-from)*t, a = rotate*t;
    await sleep(dur / steps);
    await touch(cdp, 'touchMove', [pt(d, a, 1), pt(d, Math.PI+a, 2)]);
  }
  if (lift === 'one-then-drag') {
    // lift finger 2, keep finger 1 down and drag (pan), then lift still
    await touch(cdp, 'touchEnd', [pt(to, rotate, 1)]);
    await sleep(120);
    for (let i = 1; i <= 6; i++) {
      await sleep(30);
      await touch(cdp, 'touchMove', [{ x: cx+to+i*14, y: cy+i*6, id: 1 }]);
    }
    await sleep(160); // finger rests, then lifts: must not become a tap
    await touch(cdp, 'touchEnd', []);
  } else {
    await touch(cdp, 'touchEnd', [pt(to, rotate, 1)]); // finger 2 up first
    await sleep(140);                                    // finger 1 rests
    await touch(cdp, 'touchEnd', []);
  }
  await sleep(240);
}
async function capture(page, cdp, name) {
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(path.join(SHOTS, name), Buffer.from(data, 'base64'));
}
const state = page => page.evaluate(() => ({
  sel: window.__game.selectedNames(), cam: window.__game.getCamera(),
  dbg: window.__game.debugInput ? window.__game.debugInput() : null,
  phase: window.__game.getState().phase, nan: window.__game.getState().nan,
}));
const unitPos = (page, i, side='a') => page.evaluate(([i,s]) => window.__game.unitScreenPos(i, s), [i, side]);

// ================= Pass A: automated playthrough, iPhone portrait =================
{
  const { ctx, page, cdp } = await newPage({ w: 390, h: 664, touch: true, video: 'mobile' });
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 47, right: 0, bottom: 34, left: 0 } }).catch(()=>{});
  check('A', 'battle loads (portrait)', await gotoBattle(page), LIVE ? 'live' : 'local dist');
  await page.evaluate(() => { window.__game.setPaused(true);
    document.getElementById('rotateDismiss')?.click(); });
  await sleep(400);
  await capture(page, cdp, '/qa2-mobile-portrait.png'.slice(1));
  const pos = await unitPos(page, 1);
  await tap(cdp, pos.x, pos.y);
  let s = await state(page);
  check('A', 'tap selects unit', s.sel.length === 1, JSON.stringify(s.sel));
  // formation dropdown (native picker value change)
  const form = await page.evaluate(() => {
    const sel = document.getElementById('formSelect');
    if (!sel) return null;
    const target = [...sel.options].find(o => o.value === 'column') || sel.options[1];
    sel.value = target.value; sel.dispatchEvent(new Event('change', { bubbles: true }));
    return target.value;
  });
  await sleep(300);
  const formNow = await page.evaluate(() => document.getElementById('formSelect')?.value);
  check('A', 'formation dropdown applies', !!form && formNow === form, `${form} -> ${formNow}`);
  // tap ground = move order (debug order log if present, else unit moves)
  const before = await page.evaluate(() => window.__game.getState().units.filter(u=>u.side==='a')[1]);
  await tap(cdp, 195, 330);
  s = await state(page);
  const orderLogged = s.dbg?.orders?.some(o => o.kind === 'move' || o.kind === 'attack');
  await page.evaluate(() => window.__game.simulate(5));
  const after = await page.evaluate(() => window.__game.getState().units.filter(u=>u.side==='a')[1]);
  check('A', 'tap ground orders move', orderLogged || Math.hypot(after.x-before.x, after.z-before.z) > 3,
    `orderLogged=${!!orderLogged} moved=${Math.hypot(after.x-before.x, after.z-before.z).toFixed(1)}m`);
  // deselect via panel X (real tap)
  const x = await page.evaluate(() => { const r = document.getElementById('selClose')?.getBoundingClientRect();
    return r ? { x: r.x+r.width/2, y: r.y+r.height/2 } : null; });
  if (x) await tap(cdp, x.x, x.y);
  s = await state(page);
  check('A', 'panel X deselects', s.sel.length === 0, JSON.stringify(s.sel));
  // pause sheet via real tap
  const pb = await page.evaluate(() => { const r = document.getElementById('pauseBtn').getBoundingClientRect();
    return { x: r.x+r.width/2, y: r.y+r.height/2 }; });
  await page.evaluate(() => window.__game.setPaused(false));
  await tap(cdp, pb.x, pb.y);
  const sheet = await page.evaluate(() => !document.getElementById('pauseSheet').classList.contains('hidden'));
  check('A', 'pause tap opens sheet', sheet, '');
  await capture(page, cdp, '/qa2-mobile-pause-sheet.png'.slice(1));
  await tap(cdp, pb.x, pb.y); // resume (pause btn still visible above sheet?)
  await sleep(300);
  const sheet2 = await page.evaluate(() => !document.getElementById('pauseSheet').classList.contains('hidden'));
  check('A', 'pause tap resumes', !sheet2, `sheetVisible=${sheet2}`);
  await ctx.close();
}

// ================= Pass B: adversarial touch, portrait + landscape =================
for (const [label, w, h] of [['portrait', 390, 664], ['landscape', 750, 340]]) {
  const { ctx, page, cdp } = await newPage({ w, h, touch: true });
  await cdp.send('Emulation.setSafeAreaInsetsOverride',
    { insets: label === 'portrait' ? { top: 47, right: 0, bottom: 34, left: 0 }
                                   : { top: 0, right: 47, bottom: 21, left: 47 } }).catch(()=>{});
  check('B', `${label} battle loads`, await gotoBattle(page), '');
  await page.evaluate(() => { window.__game.setPaused(true);
    document.getElementById('rotateDismiss')?.click(); });
  await sleep(400);
  const cx = w/2, cy = h/2;
  // B1 pan: drag empty ground, camera must follow finger, no order/selection change
  const pos = await unitPos(page, 1);
  await tap(cdp, pos.x, pos.y);
  let s0 = await state(page);
  await drag(cdp, cx, cy, cx - 130, cy - 60, { dur: 500 });
  let s1 = await state(page);
  const panDist = Math.hypot(s1.cam.x-s0.cam.x, s1.cam.z-s0.cam.z);
  check('B', `${label} drag pans camera`, panDist > 8, `cam moved ${panDist.toFixed(1)}m`);
  check('B', `${label} pan keeps selection, no order`,
    s1.sel.length === s0.sel.length &&
    (s1.dbg?.orders?.length ?? 0) === (s0.dbg?.orders?.length ?? 0),
    `sel ${s0.sel.length}->${s1.sel.length} orders ${s0.dbg?.orders?.length}->${s1.dbg?.orders?.length}`);
  // B2 small pinch, second finger rests then lifts: must NOT tap/order/deselect
  s0 = await state(page);
  await pinch(cdp, cx, cy, 55, 78, { dur: 380 });
  s1 = await state(page);
  check('B', `${label} small pinch zooms`, s1.cam.dist < s0.cam.dist - 3,
    `dist ${s0.cam.dist.toFixed(0)} -> ${s1.cam.dist.toFixed(0)}`);
  check('B', `${label} pinch release is not a tap`,
    s1.sel.length === s0.sel.length &&
    (s1.dbg?.orders?.length ?? 0) === (s0.dbg?.orders?.length ?? 0),
    `sel ${s0.sel.length}->${s1.sel.length} orders ${s0.dbg?.orders?.length}->${s1.dbg?.orders?.length}`);
  // B3 pinch, lift one finger, continue dragging with other, rest, lift
  s0 = await state(page);
  await pinch(cdp, cx, cy, 80, 55, { dur: 380, lift: 'one-then-drag' });
  s1 = await state(page);
  check('B', `${label} pinch-to-pan handoff: no tap on lift`,
    s1.sel.length === s0.sel.length &&
    (s1.dbg?.orders?.length ?? 0) === (s0.dbg?.orders?.length ?? 0),
    `sel ${s0.sel.length}->${s1.sel.length} orders ${s0.dbg?.orders?.length}->${s1.dbg?.orders?.length}`);
  // B4 interrupted gesture: touchCancel mid-drag, then a normal tap still works
  await touch(cdp, 'touchStart', [{ x: cx, y: cy }]);
  await sleep(60); await touch(cdp, 'touchMove', [{ x: cx+50, y: cy+20 }]);
  await touch(cdp, 'touchCancel', []); await sleep(250);
  s1 = await state(page);
  check('B', `${label} touchCancel leaves no stuck pointer`,
    !s1.dbg || s1.dbg.pointers === 0, `pointers=${s1.dbg?.pointers}`);
  const pos2 = await unitPos(page, 2);
  await tap(cdp, pos2.x, pos2.y);
  s1 = await state(page);
  check('B', `${label} tap works after cancel`, s1.sel.length === 1, JSON.stringify(s1.sel));
  // B5 double-tap selected unit quickly: deselect (not zoom-focus)
  const pos3 = await unitPos(page, 2);
  const camBefore = (await state(page)).cam;
  await tap(cdp, pos3.x, pos3.y, { dur: 70 });
  s1 = await state(page);
  check('B', `${label} quick tap on selected unit deselects`,
    s1.sel.length === 0 && Math.abs(s1.cam.dist - camBefore.dist) < 2,
    `sel=${s1.sel.length} dist ${camBefore.dist.toFixed(0)}->${s1.cam.dist.toFixed(0)}`);
  // B6 overlay pass-through: objective bar centre must not eat the tap
  const overlay = await page.evaluate(() => {
    const el = document.getElementById('objectiveBar');
    if (!el || el.classList.contains('hidden')) return null;
    const r = el.getBoundingClientRect();
    const x = r.x + r.width/2, y = r.y + r.height/2;
    const hit = document.elementFromPoint(x, y);
    return { x, y, hit: hit?.id || hit?.tagName };
  });
  check('B', `${label} objective bar does not eat touches`,
    !overlay || overlay.hit === 'CANVAS', JSON.stringify(overlay));
  // B7 card strip: horizontal drag scrolls, does not select
  await page.evaluate(() => window.__game.selectUnit(0));
  await sleep(250);
  const cardBox = await page.evaluate(() => { const r = document.getElementById('unitCards').getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height,
      scrollLeft: document.getElementById('unitCards').scrollLeft }; });
  s0 = await state(page);
  await drag(cdp, cardBox.x + cardBox.w*0.75, cardBox.y + cardBox.h/2,
    cardBox.x + cardBox.w*0.2, cardBox.y + cardBox.h/2, { dur: 450 });
  const scrollAfter = await page.evaluate(() => document.getElementById('unitCards').scrollLeft);
  s1 = await state(page);
  check('B', `${label} card strip drag scrolls without selecting`,
    scrollAfter !== cardBox.scrollLeft && s1.sel.join() === s0.sel.join(),
    `scroll ${cardBox.scrollLeft}->${scrollAfter} sel ${s0.sel}->${s1.sel}`);
  // B8 selected panel DOM stability while battle runs (dropdown/button under finger)
  await page.evaluate(() => { window.__game.selectUnit(1); window.__game.setPaused(false); });
  await sleep(300);
  const panelStable = await page.evaluate(async () => {
    const panel = document.getElementById('selPanel');
    const first = panel.firstElementChild;
    const sel = document.getElementById('formSelect');
    sel?.focus();
    await new Promise(r => setTimeout(r, 2600));
    return { sameNode: panel.firstElementChild === first,
      sameSelect: document.getElementById('formSelect') === sel,
      focused: document.activeElement === sel };
  });
  check('B', `${label} panel DOM stable under finger (no rebuild)`,
    panelStable.sameNode && panelStable.sameSelect, JSON.stringify(panelStable));
  await page.evaluate(() => window.__game.setPaused(true));
  // B9 rotate mid-gesture
  await touch(cdp, 'touchStart', [{ x: cx, y: cy }]);
  await sleep(50);
  await page.setViewportSize({ width: h, height: w });
  await sleep(350);
  await touch(cdp, 'touchMove', [{ x: cx+40, y: cy+10 }]).catch(()=>{});
  await touch(cdp, 'touchEnd', []).catch(()=>{});
  await sleep(300);
  s1 = await state(page);
  check('B', `${label} rotate mid-gesture: sane state`,
    s1.phase === 'battle' && !s1.nan && Number.isFinite(s1.cam.x) &&
    (!s1.dbg || s1.dbg.pointers === 0), JSON.stringify({ phase: s1.phase, nan: s1.nan, pointers: s1.dbg?.pointers }));
  await page.setViewportSize({ width: w, height: h });
  await sleep(300);
  // B10 gesture fuzz: 160 random taps/drags/pinches, assert invariants
  await page.evaluate(() => window.__game.setPaused(false));
  let fuzzOk = true, fuzzDetail = '';
  for (let i = 0; i < 160; i++) {
    const kind = rnd();
    const x = 30 + rnd()*(w-60), y = 90 + rnd()*(h-220);
    try {
      if (kind < 0.4) await tap(cdp, x, y, { dur: 50 + rnd()*160, jitter: 3 });
      else if (kind < 0.75) await drag(cdp, x, y, 30+rnd()*(w-60), 90+rnd()*(h-220), { dur: 180+rnd()*420 });
      else await pinch(cdp, cx, cy, 40+rnd()*50, 40+rnd()*70, { dur: 260+rnd()*300, rotate: (rnd()-.5)*0.5 });
    } catch (e) { fuzzOk = false; fuzzDetail = 'gesture threw: ' + e.message; break; }
    if (i % 20 === 19) {
      const s = await state(page);
      if (s.nan || !Number.isFinite(s.cam.x) || !Number.isFinite(s.cam.dist) ||
          s.cam.dist < 30 || s.cam.dist > 305 || (s.dbg && s.dbg.pointers !== 0)) {
        fuzzOk = false; fuzzDetail = `invariant broken at ${i}: ${JSON.stringify(s)}`; break;
      }
    }
  }
  const sf = await state(page);
  check('B', `${label} gesture fuzz x160 invariants`, fuzzOk && !sf.nan,
    fuzzDetail || `cam=${JSON.stringify(sf.cam)} sel=${sf.sel.length}`);
  // frame times during volley + toasts + selection churn
  await page.evaluate(() => { window.__game.forceVolley(); window.__game.selectUnit(1); });
  const frames = await page.evaluate(() => new Promise(resolve => {
    const deltas = []; let last = performance.now();
    const tick = t => { deltas.push(t-last); last = t;
      if (deltas.length < 150) requestAnimationFrame(tick); else resolve(deltas); };
    requestAnimationFrame(tick);
  }));
  const sorted = [...frames].sort((a,b)=>a-b);
  const med = sorted[Math.floor(sorted.length/2)], p95 = sorted[Math.floor(sorted.length*.95)];
  console.log(`[B] ${label} frame ms median=${med.toFixed(1)} p95=${p95.toFixed(1)} max=${Math.max(...frames).toFixed(1)} (SwiftShader, relative)`);
  results.push({ pass:'B', name:`${label} frame times`, ok:true,
    detail:`median ${med.toFixed(1)}ms p95 ${p95.toFixed(1)}ms max ${Math.max(...frames).toFixed(1)}ms SwiftShader` });
  await capture(page, cdp, `/qa2-mobile-${label}-after-fuzz.png`.slice(1));
  await ctx.close();
}

// ================= Laptop matrix =================
for (const [w, h] of [[1280,720],[1366,768],[1920,1080]]) {
  const tag = `${w}x${h}`;
  const { ctx, page, cdp } = await newPage({ w, h, video: w === 1366 ? 'laptop' : null });
  check('L', `${tag} battle loads`, await gotoBattle(page, '?test'), '');
  await page.evaluate(() => window.__game.setPaused(true));
  await sleep(350);
  const pos = await unitPos(page, 1);
  await page.mouse.click(pos.x, pos.y);
  await sleep(250);
  let s = await state(page);
  check('L', `${tag} click selects`, s.sel.length === 1, JSON.stringify(s.sel));
  // drag-box around own line
  const p0 = await unitPos(page, 0), p3 = await unitPos(page, 3);
  await page.mouse.move(Math.min(p0.x,p3.x)-70, Math.min(p0.y,p3.y)-50);
  await page.mouse.down();
  await page.mouse.move(Math.max(p0.x,p3.x)+70, Math.max(p0.y,p3.y)+60, { steps: 14 });
  await page.mouse.up(); await sleep(250);
  s = await state(page);
  check('L', `${tag} drag-box multi-selects`, s.sel.length >= 2, `${s.sel.length} selected`);
  // right-click move order
  const orders0 = s.dbg?.orders?.length ?? 0;
  await page.mouse.click(w/2, h*0.38, { button: 'right' });
  await sleep(250);
  s = await state(page);
  check('L', `${tag} right-click orders`, !s.dbg || s.dbg.orders.length > orders0,
    `orders ${orders0}->${s.dbg?.orders?.length}`);
  // right-drag facing/width
  await page.mouse.move(w*0.35, h*0.42);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(w*0.62, h*0.42, { steps: 12 });
  await page.mouse.up({ button: 'right' }); await sleep(250);
  s = await state(page);
  check('L', `${tag} right-drag facing order`, !s.dbg || s.dbg.orders.some(o => o.kind === 'facing'),
    JSON.stringify(s.dbg?.orders?.slice(-2)));
  // wheel zoom + ctrl-wheel (trackpad pinch)
  const d0 = s.cam.dist;
  await page.mouse.move(w/2, h/2); await page.mouse.wheel(0, -240); await sleep(200);
  const d1 = (await state(page)).cam.dist;
  check('L', `${tag} wheel zooms in`, d1 < d0 - 2, `dist ${d0.toFixed(0)}->${d1.toFixed(0)}`);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, 60); await sleep(200);
  await page.keyboard.up('Control');
  const d2 = (await state(page)).cam.dist;
  check('L', `${tag} ctrl-wheel gentle (trackpad pinch)`, d2 > d1 && d2 < d1*1.35,
    `dist ${d1.toFixed(0)}->${d2.toFixed(0)}`);
  // hotkeys: space pause toggle, G square, Esc deselect, group set/recall
  await page.evaluate(() => window.__game.setPaused(true));
  await page.keyboard.press(' '); await sleep(200);
  const sheet = await page.evaluate(() => !document.getElementById('pauseSheet').classList.contains('hidden'));
  check('L', `${tag} space pauses + sheet`, sheet, '');
  await page.keyboard.press(' '); await sleep(200);
  await page.evaluate(() => window.__game.selectUnit(1));
  await page.keyboard.press('g'); await sleep(250);
  const form = await page.evaluate(() => document.getElementById('formSelect')?.value);
  check('L', `${tag} G forms square`, form === 'square', `formation=${form}`);
  await page.keyboard.press('Control+1'); await sleep(150);
  await page.keyboard.press('Escape'); await sleep(200);
  s = await state(page);
  check('L', `${tag} Esc deselects`, s.sel.length === 0, JSON.stringify(s.sel));
  await page.keyboard.press('1'); await sleep(200);
  s = await state(page);
  check('L', `${tag} group recall`, s.sel.length === 1, JSON.stringify(s.sel));
  // resize mid-battle
  await page.setViewportSize({ width: 1024, height: 640 }); await sleep(400);
  s = await state(page);
  check('L', `${tag} resize keeps battle sane`, s.phase === 'battle' && !s.nan, s.phase);
  await capture(page, cdp, `/qa2-laptop-${tag}.png`.slice(1));
  await ctx.close();
}

check('ALL', 'zero console/page errors', errors.length === 0, JSON.stringify(errors.slice(0,5)));
const failures = results.filter(r => !r.ok);
writeFileSync(path.join(ROOT, 'docs/qa/double-qa-results.json'),
  JSON.stringify({ when: new Date().toISOString(), live: LIVE, results, errors }, null, 2));
// rename videos to stable names
try {
  const vids = readdirSync(VIDS).filter(f => f.endsWith('.webm')).sort();
  vids.forEach((f, i) => renameSync(path.join(VIDS, f), path.join(VIDS, `qa2-playthrough-${i+1}.webm`)));
  console.log('videos:', vids.length);
} catch (e) { console.log('video rename:', e.message); }
console.log(failures.length ? `DOUBLE QA FAILURES: ${failures.length}` : 'DOUBLE QA ALL PASS');
await browser.close(); fwd.kill(); if (server) server.close();
process.exit(failures.length ? 1 : 0);
