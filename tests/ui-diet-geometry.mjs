// UI diet geometry proof: HUD zones must not overlap at MacBook 16
// (1728x1117 CSS px), iPhone 17 portrait (402x874) and iPhone 17 landscape
// (874x402) sizes, with worst-case transients forced on
// (advisor + 3 toasts + info + hint + rotate tip + formation label +
// selected panel). Also captures laptop + mobile-landscape screenshots.
// Manual lane (needs the browser): npm run build && node tests/ui-diet-geometry.mjs
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync, mkdirSync } from 'node:fs';
import http from 'node:http'; import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DIST = path.join(ROOT, 'dist'); const PORT = 4199;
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
let failures = 0;
const check = (name, ok, detail) => { console.log(`${ok?'PASS':'FAIL'} ${name}: ${detail}`); if (!ok) failures++; };
const errors = [];

async function newPage(w, h, touch) {
  const ctx = await browser.newContext({ viewport:{width:w,height:h}, hasTouch:touch, isMobile:touch,
    userAgent: touch ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15' : undefined });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.route('**/*', async route => { const u = new URL(route.request().url());
    if (u.hostname === 'example.com') {
      const body = await new Promise((resolve,reject)=>{ http.get({host:'127.0.0.1',port:PORT,path:u.pathname+u.search,headers:route.request().headers()},r=>{const c=[];r.on('data',d=>c.push(d));r.on('end',()=>resolve({status:r.statusCode,headers:{'content-type':r.headers['content-type']},body:Buffer.concat(c)}));}).on('error',reject); });
      await route.fulfill(body);
    } else await route.continue().catch(()=>{}); });
  console.log(`loading ${w}x${h}...`);
  await page.goto('https://example.com/?test&quality=low', { waitUntil:'commit', timeout:120000 });
  for (let i = 0; i < 120; i++) {
    const phase = await page.evaluate(() => window.__game?.getState().phase).catch(()=>null);
    if (phase === 'battle') { await page.evaluate(() => window.__game.setPaused?.(true)).catch(()=>{}); break; }
    await new Promise(r => setTimeout(r, 1500));
  }
  return { ctx, page };
}

// Force every transient zone on with long representative text, then report
// rects of the independent zones (stack children are contained by design;
// hint/infoBar count separately only when fixed-positioned outside it).
const forceAndMeasure = () => {
  window.__game.selectUnit(0);
  const show = (id, text) => { const el = document.getElementById(id);
    el.classList.remove('hidden'); if (text) el.textContent = text; return el; };
  document.getElementById('advisorText').textContent =
    'Advisor: cavalry near the 1st Line Infantry. Form square before they charge?';
  show('advisor');
  const toasts = document.getElementById('toasts'); toasts.innerHTML = '';
  for (const t of ['Test Battle, c. 1750. You command the Redcoats.',
                   'Volley fire: full crash every ~26s. Watch morale on the flank.',
                   'Enemy cavalry is moving around your left wing toward the guns.']) {
    const d = document.createElement('div'); d.className = 'toast'; d.textContent = t;
    toasts.appendChild(d);
  }
  show('infoBar', '1st Line Infantry selected: 120/120 men, morale 82. Tap ground to move, tap an enemy to attack.');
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
  for (const id of ['pauseBtn','speedBtn','advisorDo','advisorDismiss','selClose'])
    targets[id] = rect(id);
  const card = document.querySelector('.unit-card');
  if (card) { const r = card.getBoundingClientRect();
    targets.unitCard = { w:r.width, h:r.height }; }
  const form = document.getElementById('formSelect');
  if (form) { const r = form.getBoundingClientRect(); targets.formSelect = { w:r.width, h:r.height }; }
  return { zones, targets, vw: innerWidth, vh: innerHeight,
           selText: document.getElementById('selPanel').textContent.slice(0, 60) };
};

for (const [tag, w, h, touch, shot] of [
    ['macbook16 1728x1117', 1728, 1117, false, 'ui-diet-laptop.png'],
    ['iphone17-portrait 402x874', 402, 874, true, 'ui-diet-iphone17-portrait.png'],
    ['iphone17-landscape 874x402', 874, 402, true, 'ui-diet-mobile-landscape.png']]) {
  const { ctx, page } = await newPage(w, h, touch);
  await page.evaluate(() => window.__game.selectUnit(0));
  await new Promise(r => setTimeout(r, 1200));
  if (shot) await page.screenshot({ path: path.join(SHOTS, shot) });
  const m = await page.evaluate(forceAndMeasure);
  const live = m.zones.filter(z => z.display !== 'none' && z.w > 0 && z.h > 0);
  console.log(`\n== ${tag} == sel: ${m.selText}`);
  for (const z of live)
    console.log(`  ${z.id}: x${Math.round(z.x)} y${Math.round(z.y)} ${Math.round(z.w)}x${Math.round(z.h)}`);
  let overlaps = [];
  for (let i = 0; i < live.length; i++) for (let j = i+1; j < live.length; j++) {
    const a = live[i], b = live[j];
    const ox = Math.min(a.right, b.right) - Math.max(a.x, b.x);
    const oy = Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y);
    if (ox > 1 && oy > 1) overlaps.push(`${a.id} x ${b.id} (${Math.round(ox)}x${Math.round(oy)}px)`);
  }
  check(`${tag} no zone overlap`, overlaps.length === 0, overlaps.join('; ') || 'clean');
  const outside = live.filter(z => z.x < -1 || z.y < -1 || z.right > m.vw + 1 || z.bottom > m.vh + 1)
    .map(z => z.id);
  check(`${tag} zones inside viewport`, outside.length === 0, outside.join(',') || 'clean');
  if (touch) {
    const small = Object.entries(m.targets)
      .filter(([,t]) => t.h < 44 || (t.w !== undefined && t.w < 44 && t.h < 60))
      .map(([k,t]) => `${k} ${Math.round(t.w)}x${Math.round(t.h)}`);
    check(`${tag} touch targets >=44px`, small.length === 0, small.join('; ') || 'clean');
  }
  if (tag.includes('landscape')) {
    // pause sheet: every control reachable, resume works by real tap
    const pb = await page.evaluate(() => { const r = document.getElementById('pauseBtn').getBoundingClientRect();
      return { x:r.x + r.width/2, y:r.y + r.height/2 }; });
    await page.touchscreen.tap(pb.x, pb.y);
    await new Promise(r => setTimeout(r, 600));
    const sheet = await page.evaluate(() => {
      const ids = ['resumeBtn','soundBtn','qualityBtn','helpBtn','boxesBtn','restartBtn','menuBtn'];
      return { open: !document.getElementById('pauseSheet').classList.contains('hidden'),
        btns: ids.map(id => { const el = document.getElementById(id);
          const r = el.getBoundingClientRect();
          return { id, visible: getComputedStyle(el).display !== 'none' && r.height >= 44,
                   label: el.textContent.trim() }; }) };
    });
    check('pause tap opens sheet', sheet.open, '');
    check('pause sheet controls visible >=44px',
      sheet.btns.every(b => b.visible), sheet.btns.map(b => `${b.id}="${b.label}"`).join(' '));
    const rb = await page.evaluate(() => { const r = document.getElementById('resumeBtn').getBoundingClientRect();
      return { x:r.x + r.width/2, y:r.y + r.height/2 }; });
    await page.touchscreen.tap(rb.x, rb.y);
    await new Promise(r => setTimeout(r, 600));
    const closed = await page.evaluate(() =>
      document.getElementById('pauseSheet').classList.contains('hidden'));
    check('resume tap closes sheet', closed, '');
  }
  await ctx.close();
}
check('zero page/console errors', errors.length === 0, errors.slice(0,3).join(' | ') || 'clean');
await browser.close(); server.close(); fwd.kill();
console.log(failures ? `\n${failures} FAILURES` : '\nALL GEOMETRY CHECKS PASS');
process.exit(failures ? 1 : 0);
