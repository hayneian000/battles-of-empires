// Mobile HUD coverage: % of screen covered by HUD zones (union of rects),
// awake and idle-faded (opacity-weighted effective coverage), iPhone 17
// portrait 402x874 + landscape 874x402, worst-case transients forced on.
// Usage: npm run build && node tests/ui-mobile-coverage.mjs <tag>
// Screenshots: docs/qa/screenshots/ui-mobile-<tag>-{portrait,landscape}.png
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync, mkdirSync } from 'node:fs';
import http from 'node:http'; import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DIST = path.join(ROOT, 'dist'); const PORT = 4201;
const TAG = process.argv[2] || 'after';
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
const errors = [];

const measure = () => {
  window.__game.selectUnit(0);
  const show = (id, text) => { const el = document.getElementById(id);
    el.classList.remove('hidden'); if (text) el.textContent = text; };
  document.getElementById('advisorText').textContent =
    'Advisor: cavalry near the 1st Line Infantry. Form square before they charge?';
  show('advisor');
  const toasts = document.getElementById('toasts'); toasts.innerHTML = '';
  for (const t of ['Test Battle, c. 1750. You command the Redcoats.',
                   'Volley fire: full crash every ~26s. Watch morale on the flank.']) {
    const d = document.createElement('div'); d.className = 'toast'; d.textContent = t;
    toasts.appendChild(d);
  }
  show('infoBar', '1st Line Infantry selected: 120/120 men, morale 82.');
  show('hint'); show('rotateHint'); show('objectiveBar');
  const zones = ['topbar','leftStack','minimapWrap','selPanel','unitCards','touchControls'];
  const rects = [];
  for (const id of zones) { const el = document.getElementById(id);
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    if (cs.display === 'none' || r.width === 0 || r.height === 0) continue;
    // effective opacity incl. ancestors up to body
    let op = 1, n = el;
    while (n && n !== document.body) { op *= parseFloat(getComputedStyle(n).opacity); n = n.parentElement; }
    rects.push({ id, x:r.x, y:r.y, right:r.right, bottom:r.bottom, op:+op.toFixed(2) }); }
  // union area via grid sampling 2px (exact enough, deterministic)
  const vw = innerWidth, vh = innerHeight; let covered = 0, effective = 0, total = 0;
  for (let y = 1; y < vh; y += 2) for (let x = 1; x < vw; x += 2) { total++;
    let m = 0;
    for (const r of rects) if (x >= r.x && x < r.right && y >= r.y && y < r.bottom) m = Math.max(m, r.op);
    if (m > 0) { covered++; effective += m; } }
  return { rects, vw, vh, coveredPct: +(covered/total*100).toFixed(1),
           effectivePct: +(effective/total*100).toFixed(1) };
};

for (const [name, w, h] of [['portrait',402,874],['landscape',874,402]]) {
  const ctx = await browser.newContext({ viewport:{width:w,height:h}, hasTouch:true, isMobile:true,
    userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15' });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.route('**/*', async route => { const u = new URL(route.request().url());
    if (u.hostname === 'example.com') {
      const body = await new Promise((resolve,reject)=>{ http.get({host:'127.0.0.1',port:PORT,path:u.pathname+u.search,headers:route.request().headers()},r=>{const c=[];r.on('data',d=>c.push(d));r.on('end',()=>resolve({status:r.statusCode,headers:{'content-type':r.headers['content-type']},body:Buffer.concat(c)}));}).on('error',reject); });
      await route.fulfill(body);
    } else await route.continue().catch(()=>{}); });
  console.log(`loading ${name} ${w}x${h} (${TAG})...`);
  await page.goto('https://example.com/?test&quality=low', { waitUntil:'commit', timeout:120000 });
  for (let i = 0; i < 120; i++) {
    const phase = await page.evaluate(() => window.__game?.getState().phase).catch(()=>null);
    if (phase === 'battle') { await page.evaluate(() => window.__game.setPaused(true)).catch(()=>{}); break; }
    await new Promise(r => setTimeout(r, 1500));
  }
  await page.evaluate(() => window.__game.selectUnit(0));
  await new Promise(r => setTimeout(r, 1000));
  const awake = await page.evaluate(measure);
  await page.screenshot({ path: path.join(SHOTS, `ui-mobile-${TAG}-${name}.png`) });
  // idle-faded state (class may not exist in the before build)
  await page.evaluate(() => document.body.classList.add('hud-idle'));
  await new Promise(r => setTimeout(r, 900)); // let the fade transition finish
  const idle = await page.evaluate(measure);
  await page.screenshot({ path: path.join(SHOTS, `ui-mobile-${TAG}-${name}-idle.png`) });
  console.log(`== ${TAG} ${name} ${w}x${h} ==`);
  for (const r of awake.rects)
    console.log(`  ${r.id}: ${Math.round(r.right-r.x)}x${Math.round(r.bottom-r.y)} @${Math.round(r.x)},${Math.round(r.y)} op=${r.op}`);
  console.log(`  HUD covered: awake ${awake.coveredPct}% (battlefield visible ${+(100-awake.coveredPct).toFixed(1)}%)` +
    ` | idle geometric ${idle.coveredPct}% effective(opacity-weighted) ${idle.effectivePct}%` +
    ` (battlefield visible ${+(100-idle.effectivePct).toFixed(1)}% effective)`);
  await ctx.close();
}
console.log(errors.length ? `ERRORS: ${errors.slice(0,3).join(' | ')}` : 'zero page/console errors');
await browser.close(); server.close(); fwd.kill();
process.exit(errors.length ? 1 : 0);
