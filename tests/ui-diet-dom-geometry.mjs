// DOM/CSS geometry + coverage harness (fast lane): serves index.html with
// the JS bundle blocked and representative HUD content injected (selected
// panel + unit cards copied from hud.ts templates), then measures zone
// overlap, viewport containment, 44px targets, and HUD coverage %
// (awake + idle-faded, opacity-weighted) at MacBook 16 1728x1117,
// iPhone 17 portrait 402x874 and landscape 874x402.
// This measures CSS geometry exactly; it does NOT prove the 3D scene or
// live wiring - that is tests/ui-diet-geometry.mjs / ui-mobile-coverage.mjs
// (real app, needs an uncontended browser lane).
// Usage: node tests/ui-diet-dom-geometry.mjs [tag] [htmlPath]
//   tag      screenshot prefix (default after)
//   htmlPath index.html to serve (default ../index.html; pass a git-show
//            copy of the old file for before/after)
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, mkdirSync } from 'node:fs';
import http from 'node:http'; import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const TAG = process.argv[2] || 'after';
const HTML = readFileSync(process.argv[3] || path.join(ROOT, 'index.html'), 'utf8');
const PORT = 4203;
const SHOTS = path.join(ROOT, 'docs/qa/screenshots'); mkdirSync(SHOTS, { recursive: true });
const server = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html' }); res.end(HTML);
});
await new Promise(r => server.listen(PORT, '127.0.0.1', r));
const fwd = spawn('node', ['forwarder.mjs'], { cwd: '/home/hatch/workspace/browser-fix', stdio: 'ignore' });
await new Promise(r => setTimeout(r, 700));
const policy = '/home/hatch/workspace/browser-fix/policy.txt';
const sha = createHash('sha256').update(readFileSync(policy)).digest('hex');
const browser = await chromium.launch({ executablePath: '/opt/meta-chromium/chrome',
  args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--ignore-certificate-errors',
    '--proxy-server=http://127.0.0.1:18080',
    `--hatch-webgl-allowed-domains-file=${policy}`, `--hatch-webgl-allowed-domains-sha256=${sha}`] });
let failures = 0;
const check = (name, ok, detail) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${detail}`); if (!ok) failures++; };

const inject = () => {
  document.body.style.background = 'linear-gradient(#7a9a5b,#4a6a3b)';
  for (const el of document.querySelectorAll('.overlay,#menu,#app,#setup,#briefing'))
    el.style.display = 'none';
  const show = id => document.getElementById(id).classList.remove('hidden');
  for (const id of ['topbar','minimapWrap','unitCards','touchControls','selPanel',
                    'advisor','infoBar','hint','rotateHint','objectiveBar']) show(id);
  document.getElementById('advisorText').textContent =
    'Advisor: cavalry near the 1st Line Infantry. Form square before they charge?';
  document.getElementById('infoBar').textContent =
    '1st Line Infantry selected: 120/120 men, morale 82.';
  document.getElementById('objectiveText').textContent = 'Break the enemy army.';
  const toasts = document.getElementById('toasts');
  for (const t of ['Test Battle, c. 1750. You command the Redcoats.',
                   'Volley fire: full crash every ~26s. Watch morale on the flank.']) {
    const d = document.createElement('div'); d.className = 'toast'; d.textContent = t;
    toasts.appendChild(d);
  }
  document.getElementById('selPanel').innerHTML = `
    <button id="selClose" aria-label="Deselect unit">&#10005;</button>
    <div id="selName">1st Line Infantry</div>
    <div id="selStats"><b>120/120</b> men · Morale <b>82</b> · Ready</div>
    <div><label class="form-dd"><span>Formation</span>
      <select id="formSelect" aria-label="Formation">
      <option>Line - 68% fire</option><option>Square - anti-cavalry, 34% fire</option>
      </select></label></div>
    <div id="orderBtns">
      <button class="obtn on">Run: ON (default)</button><button class="obtn">Halt</button>
      <button class="obtn">&#9876; Fire</button><button class="obtn on">Fire at will: ON</button>
      <button class="obtn">More</button></div>`;
  const cards = document.getElementById('unitCards');
  for (const n of ['1st Line Infantry','2nd Line Infantry','Grenadiers','Light Infantry',
                   'Heavy Cavalry','Hussars','Dragoons','Foot Artillery']) {
    const b = document.createElement('button'); b.className = 'unit-card';
    b.innerHTML = `<div class="uc-name">${n}</div><div class="uc-men">120/120 men</div>
      <div class="bar hp"><i style="width:100%"></i></div>
      <div class="bar mo"><i style="width:82%"></i></div>
      <div class="uc-state">Steady · Ready</div>`;
    cards.appendChild(b);
  }
  const fl = document.getElementById('formationDragLabel');
  fl.classList.remove('hidden'); fl.textContent = 'Line: 24 men wide, facing north-east';
};

const measure = () => {
  const zones = ['topbar','leftStack','minimapWrap','selPanel','unitCards',
                 'touchControls','formationDragLabel'];
  const rects = [];
  for (const id of zones) { const el = document.getElementById(id);
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    if (cs.display === 'none' || r.width === 0 || r.height === 0) continue;
    let op = 1, n = el;
    while (n && n !== document.body) { op *= parseFloat(getComputedStyle(n).opacity); n = n.parentElement; }
    rects.push({ id, x: r.x, y: r.y, right: r.right, bottom: r.bottom, op: +op.toFixed(2) }); }
  for (const id of ['hint','infoBar']) { const el = document.getElementById(id);
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    if (cs.position === 'fixed' && cs.display !== 'none' && r.width > 0)
      rects.push({ id, x: r.x, y: r.y, right: r.right, bottom: r.bottom, op: 1 }); }
  const vw = innerWidth, vh = innerHeight; let covered = 0, effective = 0, total = 0;
  for (let y = 1; y < vh; y += 2) for (let x = 1; x < vw; x += 2) { total++;
    let m = 0;
    for (const r of rects) if (x >= r.x && x < r.right && y >= r.y && y < r.bottom) m = Math.max(m, r.op);
    if (m > 0) { covered++; effective += m; } }
  const targets = {};
  for (const id of ['pauseBtn','speedBtn','advisorDo','advisorDismiss','selClose','formSelect']) {
    const r = document.getElementById(id).getBoundingClientRect();
    targets[id] = { w: Math.round(r.width), h: Math.round(r.height) }; }
  const card = document.querySelector('.unit-card').getBoundingClientRect();
  targets.unitCard = { w: Math.round(card.width), h: Math.round(card.height) };
  return { rects, targets, vw, vh,
           coveredPct: +(covered / total * 100).toFixed(1),
           effectivePct: +(effective / total * 100).toFixed(1) };
};

for (const [name, w, h, touch] of [
    ['macbook16', 1728, 1117, false],
    ['iphone17-portrait', 402, 874, true],
    ['iphone17-landscape', 874, 402, true]]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h },
    hasTouch: touch, isMobile: touch,
    userAgent: touch ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15' : undefined });
  const page = await ctx.newPage();
  await page.route('**/*', async route => { const u = new URL(route.request().url());
    if (u.hostname === 'example.com' && (u.pathname === '/' || u.pathname.endsWith('.html'))) {
      const body = await new Promise((resolve, reject) => {
        http.get({ host: '127.0.0.1', port: PORT, path: '/', headers: route.request().headers() },
          r => { const c = []; r.on('data', d => c.push(d));
            r.on('end', () => resolve({ status: 200, headers: { 'content-type': 'text/html' }, body: Buffer.concat(c) })); }
        ).on('error', reject); });
      await route.fulfill(body);
    } else await route.abort().catch(() => {}); });
  await page.goto('https://example.com/', { waitUntil: 'commit', timeout: 60000 });
  await page.evaluate(inject);
  await new Promise(r => setTimeout(r, 300));
  const awake = await page.evaluate(measure);
  if (touch) await page.screenshot({ path: path.join(SHOTS, `ui-dom-${TAG}-${name}.png`) });
  await page.evaluate(() => document.body.classList.add('hud-idle'));
  await new Promise(r => setTimeout(r, 700));
  const idle = await page.evaluate(measure);
  if (touch) await page.screenshot({ path: path.join(SHOTS, `ui-dom-${TAG}-${name}-idle.png`) });
  console.log(`\n== ${TAG} ${name} ${w}x${h} ==`);
  for (const r of awake.rects)
    console.log(`  ${r.id}: ${Math.round(r.right - r.x)}x${Math.round(r.bottom - r.y)} @${Math.round(r.x)},${Math.round(r.y)}`);
  console.log(`  HUD covered awake ${awake.coveredPct}% (battlefield visible ${+(100 - awake.coveredPct).toFixed(1)}%)` +
    ` | idle effective ${idle.effectivePct}% (battlefield visible ${+(100 - idle.effectivePct).toFixed(1)}% effective)`);
  let overlaps = [];
  const live = awake.rects;
  for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
    const a = live[i], b = live[j];
    const ox = Math.min(a.right, b.right) - Math.max(a.x, b.x);
    const oy = Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y);
    if (ox > 1 && oy > 1) overlaps.push(`${a.id} x ${b.id} (${Math.round(ox)}x${Math.round(oy)}px)`);
  }
  check(`${name} no zone overlap`, overlaps.length === 0, overlaps.join('; ') || 'clean');
  const outside = live.filter(z => z.x < -1 || z.y < -1 || z.right > awake.vw + 1 || z.bottom > awake.vh + 1)
    .map(z => z.id);
  check(`${name} zones inside viewport`, outside.length === 0, outside.join(',') || 'clean');
  if (touch) {
    const small = Object.entries(awake.targets)
      .filter(([, t]) => t.h < 44 || (t.w < 44 && t.h < 60))
      .map(([k, t]) => `${k} ${t.w}x${t.h}`);
    check(`${name} touch targets >=44px`, small.length === 0, small.join('; ') || 'clean');
  }
  // steady state: no transients (advisor/toasts/info/hint/rotate/objective
  // all gone), selected panel + cards up - the typical mid-battle screen
  await page.evaluate(() => {
    document.body.classList.remove('hud-idle');
    for (const id of ['advisor','infoBar','hint','rotateHint','objectiveBar','formationDragLabel'])
      document.getElementById(id).classList.add('hidden');
    document.getElementById('toasts').innerHTML = '';
  });
  await new Promise(r => setTimeout(r, 600));
  const steady = await page.evaluate(measure);
  await page.evaluate(() => document.body.classList.add('hud-idle'));
  await new Promise(r => setTimeout(r, 700));
  const steadyIdle = await page.evaluate(measure);
  console.log(`  steady-state HUD covered ${steady.coveredPct}% (battlefield visible ${+(100 - steady.coveredPct).toFixed(1)}%)` +
    ` | steady idle effective ${steadyIdle.effectivePct}% (visible ${+(100 - steadyIdle.effectivePct).toFixed(1)}%)`);
  await ctx.close();
}
await browser.close(); server.close(); fwd.kill();
console.log(failures ? `\n${failures} FAILURES` : '\nALL DOM GEOMETRY CHECKS PASS');
process.exit(failures ? 1 : 0);
