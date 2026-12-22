#!/usr/bin/env node
// Double QA lane B: mobile gestures (iPhone 402x874 + 874x402, real CDP
// touch) + screenshot sweep of every battle start (desktop + mobile).
// Usage: node scripts/qa-double-b.mjs [live|local]
//   live  = https://hayneian000.github.io/battles-of-empires/ (default)
//   local = dist/ of THIS worktree (npm run build first), QA_PORT unique.
// Output: docs/qa/contact-sheet/qa-double-b/{index.html,results.json,*.png}
// Checks: tap select / tap ground move / tap enemy attack / pinch zoom with
// staggered lift (no accidental order) / pan 1:1 vs worldPerPixel /
// deselect X / card-strip scroll / formation dropdown containment /
// HUD overlap + off-viewport geometry / idle-fade wake tap swallowed.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync, readdirSync } from 'node:fs';
import http from 'node:http'; import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LIVE = process.argv[2] !== 'local';
const PORT = Number(process.env.QA_PORT || 4231);
const OUT = path.join(ROOT, 'docs/qa/contact-sheet/qa-double-b');
mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = []; const errors = []; const shots = [];
const PHASE = process.env.QA_PHASE || 'all'; // all|gestures|sweep (split to survive VM restarts)
const ORIENT = process.env.QA_ORIENT || ''; // portrait|landscape filter for gesture pass
const LATE = process.env.QA_FROM === 'late' || process.env.QA_FROM === 'idle'; // checkpoint resume
const IDLE_ONLY = process.env.QA_FROM === 'idle';
const ONLY = process.env.QA_ONLY ? process.env.QA_ONLY.split(',') : null; // sweep subset
const SWEEP_SIDE = process.env.QA_SWEEP || 'both'; // desktop|mobile|both
const TAG = process.env.QA_TAG || ''; // results-file suffix per chunk
const persist = () => { try { writeFileSync(path.join(OUT, `results-${PHASE}${ORIENT ? '-' + ORIENT : ''}${TAG ? '-' + TAG : ''}.json`),
  JSON.stringify({ when: new Date().toISOString(), live: LIVE, phase: PHASE, results, errors, shots }, null, 2)); } catch {} };
const check = (pass, name, ok, detail = '') => {
  results.push({ pass, name, ok: !!ok, detail: String(detail) });
  console.log(`${new Date().toISOString().slice(11,19)} ${ok ? 'PASS' : 'FAIL'} [${pass}] ${name}: ${detail}`); persist();
};
const note = (pass, name, detail) => { results.push({ pass, name, ok: true, detail: 'NOTE ' + detail }); console.log(`NOTE [${pass}] ${name}: ${detail}`); };

// ---- feature positions for closeups (same parse as contact-sheet.mjs) ----
const FLIPPED = new Set(['posada', 'rovine', 'vaslui', 'calugareni', 'plevna']);
function parseFeatures() {
  const byId = new Map();
  for (const file of ['src/scenarios.ts', 'src/medieval.ts']) {
    const src = readFileSync(path.join(ROOT, file), 'utf8');
    const token = /\bid\s*:\s*'([a-z0-9]+)'|\{\s*kind\s*:\s*'(\w+)'\s*,\s*x\s*:\s*(-?[\d.]+)\s*,\s*z\s*:\s*(-?[\d.]+)\s*,\s*w\s*:\s*([\d.]+)\s*,\s*d\s*:\s*([\d.]+)([^}]*)\}/g;
    let current = null, m;
    while ((m = token.exec(src))) {
      if (m[1]) { current = m[1]; if (!byId.has(current)) byId.set(current, []); continue; }
      if (!current) continue;
      const rest = m[7] || '';
      const f = { kind: m[2], x: +m[3], z: +m[4], w: +m[5], d: +m[6],
        label: (rest.match(/label\s*:\s*'([^']*)'/) || [])[1] || '' };
      if (FLIPPED.has(current)) f.z = -f.z;
      byId.get(current).push(f);
    }
  }
  return byId;
}
const FEATURES = parseFeatures();

// ---- server (local) / browser ----
let server = null;
if (!LIVE) {
  const DIST = path.join(ROOT, 'dist');
  if (!existsSync(path.join(DIST, 'index.html'))) { console.error('dist missing: npm run build'); process.exit(2); }
  const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm' };
  server = http.createServer((req, res) => { const u = new URL(req.url, 'http://x'); let rel = u.pathname;
    if (rel.endsWith('/')) rel += 'index.html'; const f = path.join(DIST, rel);
    if (existsSync(f) && statSync(f).isFile()) { res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(readFileSync(f)); }
    else { res.writeHead(404); res.end('nf'); } });
  await new Promise(r => server.listen(PORT, '127.0.0.1', r));
}
const fwd = spawn('node', ['forwarder.mjs'], { cwd: '/home/hatch/workspace/browser-fix', stdio: 'ignore' });
await sleep(700);
const policy = LIVE ? path.join(ROOT, 'scripts/policy-live.txt') : '/home/hatch/workspace/browser-fix/policy.txt';
const sha = createHash('sha256').update(readFileSync(policy)).digest('hex');
const browser = await chromium.launch({ executablePath: '/opt/meta-chromium/chrome',
  args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--ignore-certificate-errors',
    '--proxy-server=http://127.0.0.1:18080',
    `--hatch-webgl-allowed-domains-file=${policy}`, `--hatch-webgl-allowed-domains-sha256=${sha}`] });

async function newPage({ w, h, touch = false }) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, deviceScaleFactor: 0.5,
    userAgent: touch
      ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
      : 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36' });
  const page = await ctx.newPage();
  // rAF throttle from birth (see throttleRaf note): ~1.1fps render loop
  await page.addInitScript(() => { const orig = window.requestAnimationFrame.bind(window);
    window.__rafThrottled = true;
    window.requestAnimationFrame = cb => setTimeout(() => orig(cb), 900); });
  page.setDefaultTimeout(300000);
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  if (!LIVE) await page.route('**/*', async route => { const u = new URL(route.request().url());
    if (u.hostname === 'example.com') {
      const body = await new Promise((resolve, reject) => { http.get({ host: '127.0.0.1', port: PORT, path: u.pathname + u.search, headers: route.request().headers() }, r => { const c = []; r.on('data', d => c.push(d)); r.on('end', () => resolve({ status: r.statusCode, headers: { 'content-type': r.headers['content-type'] }, body: Buffer.concat(c) })); }).on('error', reject); });
      await route.fulfill(body);
    } else await route.continue().catch(() => {}); });
  const cdp = await ctx.newCDPSession(page);
  return { ctx, page, cdp };
}
const base = LIVE ? 'https://hayneian000.github.io/battles-of-empires/' : 'https://example.com/';
async function gotoBattle(page, q = '?test&quality=low') {
  await page.goto(base + q, { waitUntil: 'commit', timeout: 180000 });
  for (let i = 0; i < 90; i++) {
    if (await page.evaluate(() => window.__game?.getState().phase === 'battle').catch(() => false)) return true;
    await sleep(1500);
  }
  return false;
}
// Throttle game rAF to ~2.5fps (contact-sheet.mjs precedent): under
// parallel-lane SwiftShader load a full-rate render loop starves CDP
// evaluates/taps for minutes. Gesture handling, order log, camera state,
// card scroll and the idle-fade interval are all event/timer driven, so
// checks are unchanged; snapshotPng renders synchronously for shots.
const throttleRaf = page => page.evaluate(() => {
  if (window.__rafThrottled) return; window.__rafThrottled = true;
  const orig = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = cb => setTimeout(() => orig(cb), 900);
});
// CDP shot (includes HUD); fall back to synchronous canvas snapshotPng.
async function shot(page, cdp, file, label) {
  await sleep(450);
  let buf = null, how = 'cdp';
  try {
    if (globalThis.__cdpDead) throw new Error('cdp capture skipped (earlier timeout)');
    const { data } = await Promise.race([
      cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true }),
      sleep(10000).then(() => { throw new Error('cdp capture timeout'); })]);
    buf = Buffer.from(data, 'base64');
  } catch (e) { globalThis.__cdpDead = true;
    how = 'canvas-snapshotPng (no HUD; cdp failed: ' + e.message.split('\n')[0] + ')';
    const dataUrl = await page.evaluate(() => window.__game.snapshotPng());
    buf = Buffer.from(dataUrl.split(',')[1], 'base64');
  }
  writeFileSync(path.join(OUT, file), buf);
  shots.push({ file, label: `${label} [${how}, ${Math.round(buf.length / 1024)}KB]` });
  console.log(`  shot ${file} ${Math.round(buf.length / 1024)}KB ${how}`);
  if (buf.length < 15000) errors.push(`${file} suspiciously small (${buf.length}B)`);
  return buf.length;
}
async function canvasShot(page, file, label) {
  await sleep(350);
  const dataUrl = await page.evaluate(() => window.__game.snapshotPng());
  const buf = Buffer.from(dataUrl.split(',')[1], 'base64');
  writeFileSync(path.join(OUT, file), buf);
  shots.push({ file, label: `${label} [canvas, ${Math.round(buf.length / 1024)}KB]` });
  console.log(`  shot ${file} ${Math.round(buf.length / 1024)}KB canvas`);
  if (buf.length < 15000) errors.push(`${file} suspiciously small (${buf.length}B)`);
}

// ---- CDP touch primitives ----
const touch = (cdp, type, points) => cdp.send('Input.dispatchTouchEvent', { type,
  touchPoints: points.map(p => ({ x: p.x, y: p.y, id: p.id ?? 1, radiusX: 12, radiusY: 12, force: 1 })) });
async function tap(cdp, x, y, dur = 90) {
  const sent = [touch(cdp, 'touchStart', [{ x, y }])];
  await sleep(dur);
  sent.push(touch(cdp, 'touchMove', [{ x: x + 1, y: y + 1 }]));
  await sleep(30);
  sent.push(touch(cdp, 'touchEnd', []));
  await Promise.all(sent); await sleep(300);
}
async function drag(cdp, x1, y1, x2, y2, dur = 360) {
  const sent = [touch(cdp, 'touchStart', [{ x: x1, y: y1 }])];
  const steps = Math.max(6, Math.round(dur / 24));
  for (let i = 1; i <= steps; i++) { const t = i / steps, e = t * t * (3 - 2 * t);
    await sleep(dur / steps);
    sent.push(touch(cdp, 'touchMove', [{ x: x1 + (x2 - x1) * e, y: y1 + (y2 - y1) * e }])); }
  sent.push(touch(cdp, 'touchEnd', []));
  await Promise.all(sent); await sleep(300);
}
async function pinch(cdp, cx, cy, from, to, dur = 480) {
  const sent = [touch(cdp, 'touchStart', [{ x: cx + from, y: cy, id: 1 }])];
  await sleep(70);
  sent.push(touch(cdp, 'touchStart', [{ x: cx + from, y: cy, id: 1 }, { x: cx - from, y: cy, id: 2 }]));
  const steps = Math.max(6, Math.round(dur / 24));
  for (let i = 1; i <= steps; i++) { const d = from + (to - from) * i / steps;
    await sleep(dur / steps);
    sent.push(touch(cdp, 'touchMove', [{ x: cx + d, y: cy, id: 1 }, { x: cx - d, y: cy, id: 2 }])); }
  sent.push(touch(cdp, 'touchEnd', [{ x: cx + to, y: cy, id: 1 }])); // finger 2 lifts first
  await sleep(220);                                              // finger 1 rests...
  sent.push(touch(cdp, 'touchEnd', []));                              // ...then lifts: must not tap/order
  await Promise.all(sent); await sleep(350);
}
const state = page => page.evaluate(() => ({ sel: window.__game.selectedNames(),
  cam: window.__game.getCamera(), dbg: window.__game.debugInput(),
  phase: window.__game.getState().phase, nan: window.__game.getState().nan,
  hudIdle: document.body.classList.contains('hud-idle') }));
const orders = s => s.dbg.orders.map(o => o.kind).join(',');

// HUD geometry: visible leaf zones, pairwise overlap + off-viewport.
const hudGeometry = page => page.evaluate(() => {
  const ids = ['topbar', 'minimapWrap', 'selPanel', 'unitCards', 'touchControls',
    'advisor', 'infoBar', 'hint', 'rotateHint'];
  const rects = [];
  for (const id of ids) { const el = document.getElementById(id); if (!el) continue;
    const cs = getComputedStyle(el), r = el.getBoundingClientRect();
    if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) continue;
    if (r.width < 2 || r.height < 2) continue;
    rects.push({ id, x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height),
      right: Math.round(r.right), bottom: Math.round(r.bottom) }); }
  const overlaps = [];
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
    const a = rects[i], b = rects[j];
    const ow = Math.min(a.right, b.right) - Math.max(a.x, b.x);
    const oh = Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y);
    if (ow > 2 && oh > 2) overlaps.push(`${a.id}x${b.id} ${ow}x${oh}px`);
  }
  const off = rects.filter(r => r.x < -1 || r.y < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1)
    .map(r => `${r.id} [${r.x},${r.y}..${r.right},${r.bottom}] vs ${innerWidth}x${innerHeight}`);
  return { rects, overlaps, off };
});
// A ground point on canvas, far from every unit's screen pos.
const groundPoint = page => page.evaluate(() => {
  const pts = [];
  for (const side of ['a', 'b']) for (let i = 0; i < 24; i++) {
    const p = window.__game.unitScreenPos(i, side); if (p) pts.push(p); }
  let best = null;
  for (let gx = 40; gx < innerWidth - 30; gx += 26) for (let gy = 90; gy < innerHeight - 130; gy += 26) {
    const hit = document.elementFromPoint(gx, gy);
    if (!hit || hit.tagName !== 'CANVAS') continue;
    const d = Math.min(...pts.map(p => Math.hypot(p.x - gx, p.y - gy)), 9999);
    if (!best || d > best.d) best = { x: gx, y: gy, d: Math.round(d) };
  }
  return best;
});
const unitOnCanvas = (page, side) => page.evaluate(s => {
  for (let i = 0; i < 24; i++) { const p = window.__game.unitScreenPos(i, s); if (!p) continue;
    if (p.x < 30 || p.y < 80 || p.x > innerWidth - 30 || p.y > innerHeight - 140) continue;
    const hit = document.elementFromPoint(p.x, p.y);
    if (hit && hit.tagName === 'CANVAS') return { i, ...p }; }
  return null;
}, side);

// ================= gesture pass, both orientations =================
for (const [label, w, h] of (PHASE === 'sweep' ? [] : [['portrait-402x874', 402, 874], ['landscape-874x402', 874, 402]].filter(([l]) => !ORIENT || l.startsWith(ORIENT)))) {
  const { ctx, page, cdp } = await newPage({ w, h, touch: true });
  await cdp.send('Emulation.setSafeAreaInsetsOverride',
    { insets: label.startsWith('portrait') ? { top: 47, right: 0, bottom: 34, left: 0 }
                                           : { top: 0, right: 47, bottom: 21, left: 47 } }).catch(() => {});
  check(label, 'test battle loads live', await gotoBattle(page), LIVE ? 'live' : 'local');
  await throttleRaf(page);
  await page.evaluate(() => window.__game.setPaused(true));
  await sleep(500);
  // dismiss rotate hint with a real tap if shown
  const rot = await page.evaluate(() => { const el = document.getElementById('rotateHint');
    if (!el || el.classList.contains('hidden')) return null;
    const r = document.getElementById('rotateDismiss').getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  if (rot) await tap(cdp, rot.x, rot.y);
  let s, s0;
  if (LATE) {
    await page.evaluate(() => { window.__game.selectUnit(1); window.__game.setCamera(0, 0, 114); });
    await sleep(500); s = await state(page); s0 = s;
    check(label, 'late-entry setup (select via API, cam dist 114)', s.sel.length === 1, JSON.stringify(s.sel));
  } else {
  let geo = await hudGeometry(page);
  check(label, 'HUD no overlap/off-viewport (no selection)',
    geo.overlaps.length === 0 && geo.off.length === 0,
    `overlaps=${JSON.stringify(geo.overlaps)} off=${JSON.stringify(geo.off)} rects=${geo.rects.map(r => `${r.id}:${r.w}x${r.h}@${r.x},${r.y}`).join(' ')}`);
  await shot(page, cdp, `gesture-${label}-start.png`, `${label} test battle start, HUD`);

  // tap select (natural camera first; reframe only if none tappable)
  let target = await unitOnCanvas(page, 'a');
  if (!target) {
    await page.evaluate(() => { const u = window.__game.getState().units.find(u => u.side === 'a');
      window.__game.setCamera(u.x, u.z, 130); });
    await sleep(500); target = await unitOnCanvas(page, 'a');
    note(label, 'tap select setup', 'no friendly tappable at default camera; reframed via setCamera');
  }
  await tap(cdp, target.x, target.y);
  s = await state(page);
  check(label, 'tap select', s.sel.length === 1, `tapped ${target.name} @${Math.round(target.x)},${Math.round(target.y)} sel=${JSON.stringify(s.sel)}`);
  geo = await hudGeometry(page);
  check(label, 'HUD no overlap/off-viewport (selected)',
    geo.overlaps.length === 0 && geo.off.length === 0,
    `overlaps=${JSON.stringify(geo.overlaps)} off=${JSON.stringify(geo.off)} rects=${geo.rects.map(r => `${r.id}:${r.w}x${r.h}@${r.x},${r.y}`).join(' ')}`);
  await shot(page, cdp, `gesture-${label}-selected.png`, `${label} unit selected, HUD`);

  // formation dropdown contained in panel + viewport, and applies
  const form = await page.evaluate(() => { const sel = document.getElementById('formSelect');
    const panel = document.getElementById('selPanel'); if (!sel || !panel) return null;
    const r = sel.getBoundingClientRect(), p = panel.getBoundingClientRect();
    return { rect: { x: r.x, y: r.y, right: r.right, bottom: r.bottom, w: r.width, h: r.height },
      panel: { x: p.x, y: p.y, right: p.right, bottom: p.bottom },
      options: [...sel.options].map(o => o.value), value: sel.value,
      panelScrollH: panel.scrollHeight, panelClientH: panel.clientHeight }; });
  if (!form) check(label, 'formation dropdown present', false, 'no #formSelect for selected unit');
  else {
    const contained = form.rect.x >= form.panel.x - 1 && form.rect.right <= form.panel.right + 1 &&
      form.rect.y >= form.panel.y - 1 && form.rect.bottom <= form.panel.bottom + 1 &&
      form.rect.x >= 0 && form.rect.right <= w && form.rect.bottom <= h;
    check(label, 'formation dropdown contained (panel+viewport)', contained,
      `select ${Math.round(form.rect.w)}x${Math.round(form.rect.h)}@${Math.round(form.rect.x)},${Math.round(form.rect.y)} panel ${Math.round(form.panel.x)},${Math.round(form.panel.y)}..${Math.round(form.panel.right)},${Math.round(form.panel.bottom)} options=${form.options.join('/')} panelScroll=${form.panelScrollH}/${form.panelClientH}`);
    const other = form.options.find(v => v !== form.value);
    if (other) {
      await page.evaluate(v => { const sel = document.getElementById('formSelect');
        sel.value = v; sel.dispatchEvent(new Event('change', { bubbles: true })); }, other);
      await sleep(350);
      const now = await page.evaluate(() => document.getElementById('formSelect')?.value);
      check(label, 'formation dropdown applies', now === other, `${form.value} -> ${now}`);
    }
  }

  // tap ground = move order
  s0 = await state(page);
  const gp = await groundPoint(page);
  await tap(cdp, gp.x, gp.y);
  s = await state(page);
  let groundAttempts = 1;
  if (!(s.dbg.orders.length > s0.dbg.orders.length)) { groundAttempts = 2;
    await tap(cdp, gp.x, gp.y); s = await state(page); }
  check(label, 'tap ground orders move', s.dbg.orders.length > s0.dbg.orders.length &&
    s.dbg.orders.at(-1).kind === 'move' && s.sel.length === 1,
    `ground @${gp.x},${gp.y} (${gp.d}px from nearest unit, attempts=${groundAttempts}) orders ${orders(s0)} -> ${orders(s)} sel=${JSON.stringify(s.sel)}`);

  // tap enemy = attack order (reframe on enemy first)
  const foe = await page.evaluate(() => { const st = window.__game.getState();
    const list = st.units.filter(u => u.side === 'b');
    const i = list.findIndex(u => !u.hidden && u.men > 0);
    const u = list[i]; window.__game.setCamera(u.x, u.z, 110);
    return { i, name: u.name }; });
  await sleep(600);
  const foePos = await page.evaluate(i => window.__game.unitScreenPos(i, 'b'), foe.i);
  s0 = await state(page);
  await tap(cdp, foePos.x, foePos.y);
  s = await state(page);
  let foeAttempts = 1;
  if (!(s.dbg.orders.length > s0.dbg.orders.length)) { foeAttempts = 2;
    await tap(cdp, foePos.x, foePos.y); s = await state(page); }
  check(label, 'tap enemy orders attack', s.dbg.orders.length > s0.dbg.orders.length &&
    s.dbg.orders.at(-1).kind === 'attack' && s.sel.length === 1,
    `enemy ${foe.name} @${Math.round(foePos.x)},${Math.round(foePos.y)} attempts=${foeAttempts} orders ${orders(s0)} -> ${orders(s)} sel=${JSON.stringify(s.sel)}`);

  // pinch zoom out-fingers = zoom in; staggered lift issues no order
  await page.evaluate(() => window.__game.setCamera(0, 0, 170)); await sleep(500);
  s0 = await state(page);
  await pinch(cdp, w / 2, h / 2 - 40, 45, 95);
  s = await state(page);
  check(label, 'pinch out zooms in', s.cam.dist < s0.cam.dist * 0.8,
    `dist ${s0.cam.dist.toFixed(0)} -> ${s.cam.dist.toFixed(0)} (finger spread 90->190px)`);
  check(label, 'pinch lift: no accidental order/selection change',
    s.dbg.orders.length === s0.dbg.orders.length && s.sel.join() === s0.sel.join() && s.dbg.pointers === 0,
    `orders ${orders(s0)} -> ${orders(s)} sel ${s0.sel} -> ${s.sel} pointers=${s.dbg.pointers}`);
  } // end full-sequence block
  if (!IDLE_ONLY) {
  s0 = s;
  await pinch(cdp, w / 2, h / 2 - 40, 95, 45);
  s = await state(page);
  check(label, 'pinch in zooms out, lift clean', s.cam.dist > s0.cam.dist * 1.25 &&
    s.dbg.orders.length === s0.dbg.orders.length && s.sel.join() === s0.sel.join(),
    `dist ${s0.cam.dist.toFixed(0)} -> ${s.cam.dist.toFixed(0)} orders ${orders(s0)} -> ${orders(s)}`);

  // pan 1:1: cam delta magnitude = dragPx * 2*dist*tan(25deg)/viewportH
  await page.evaluate(() => window.__game.setCamera(0, 0, 140)); await sleep(500);
  s0 = await state(page);
  const dx = -110, dy = 55, sx = w / 2 + 60, sy = h / 2 - 70;
  await drag(cdp, sx, sy, sx + dx, sy + dy, 320);
  s = await state(page);
  const expected = Math.hypot(dx, dy) * (2 * s0.cam.dist * Math.tan(25 * Math.PI / 180) / h);
  const actual = Math.hypot(s.cam.x - s0.cam.x, s.cam.z - s0.cam.z);
  check(label, 'pan 1:1 finger tracking', actual / expected > 0.85 && actual / expected < 1.15,
    `drag ${dx},${dy}px dist=${s0.cam.dist.toFixed(0)} expected cam move ${expected.toFixed(1)}m actual ${actual.toFixed(1)}m ratio ${(actual / expected).toFixed(3)} cam ${s0.cam.x.toFixed(1)},${s0.cam.z.toFixed(1)} -> ${s.cam.x.toFixed(1)},${s.cam.z.toFixed(1)}`);
  check(label, 'pan: no order, selection kept',
    s.dbg.orders.length === s0.dbg.orders.length && s.sel.join() === s0.sel.join(),
    `orders ${orders(s0)} -> ${orders(s)} sel=${JSON.stringify(s.sel)}`);

  // card strip scroll (no selection change)
  const cards = await page.evaluate(() => { const el = document.getElementById('unitCards');
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height, scrollLeft: el.scrollLeft,
      scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, n: el.children.length }; });
  s0 = await state(page);
  await drag(cdp, cards.x + cards.w * 0.78, cards.y + cards.h / 2,
    cards.x + cards.w * 0.18, cards.y + cards.h / 2, 420);
  const scrollAfter = await page.evaluate(() => document.getElementById('unitCards').scrollLeft);
  s = await state(page);
  check(label, 'card strip drag scrolls, no select change',
    cards.scrollWidth > cards.clientWidth && scrollAfter !== cards.scrollLeft && s.sel.join() === s0.sel.join(),
    `${cards.n} cards scrollW/clientW ${cards.scrollWidth}/${cards.clientWidth} scrollLeft ${cards.scrollLeft} -> ${scrollAfter} sel ${s0.sel} -> ${s.sel}`);

  // deselect X (real tap)
  const x = await page.evaluate(() => { const r = document.getElementById('selClose')?.getBoundingClientRect();
    return r ? { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height } : null; });
  if (x) await tap(cdp, x.x, x.y);
  s = await state(page);
  check(label, 'deselect X tap', !!x && s.sel.length === 0,
    `X ${x ? `${Math.round(x.w)}x${Math.round(x.h)}@${Math.round(x.x)},${Math.round(x.y)}` : 'missing'} sel=${JSON.stringify(s.sel)}`);

  } // end pinch/pan/cards/X block
  // idle fade + wake tap swallowed, next tap orders
  await page.evaluate(() => { window.__game.selectUnit(1); window.__game.setPaused(false); });
  let idle = false;
  for (let i = 0; i < 30 && !idle; i++) { await sleep(700);
    idle = await page.evaluate(() => document.body.classList.contains('hud-idle')).catch(() => false); }
  check(label, 'HUD idle-fades (unpaused, >4s no touch)', idle, `hud-idle=${idle}`);
  // Battle runs during the idle wait (minutes of wall time under VM load):
  // the selected unit can rout/die and drop the selection. Reselect and
  // re-idle once so the wake tap is tested with a live selection.
  if (idle && (await state(page)).sel.length === 0) {
    note(label, 'idle selection lost while battle ran', 'reselecting and re-idling');
    await page.evaluate(() => window.__game.selectUnit(1));
    idle = false;
    for (let i = 0; i < 30 && !idle; i++) { await sleep(700);
      idle = await page.evaluate(() => document.body.classList.contains('hud-idle')).catch(() => false); }
    check(label, 'HUD re-idle-fades after reselect', idle, `hud-idle=${idle} sel=${JSON.stringify((await state(page)).sel)}`);
  }
  if (idle) {
    await shot(page, cdp, `gesture-${label}-hud-idle.png`, `${label} HUD idle-faded`);
    const gp2 = await groundPoint(page);
    s0 = await state(page);
    // HUD re-idles 4s after the wake tap; under VM load the state read can
    // land minutes later, so record the wake transition in-page.
    await page.evaluate(() => { window.__wakeSeen = false;
      new MutationObserver(() => { if (!document.body.classList.contains('hud-idle')) window.__wakeSeen = true; })
        .observe(document.body, { attributes: true, attributeFilter: ['class'] }); });
    await tap(cdp, gp2.x, gp2.y);
    s = await state(page);
    const wakeSeen = await page.evaluate(() => !!window.__wakeSeen);
    check(label, 'wake tap wakes HUD, swallowed (no order)',
      wakeSeen && s.dbg.orders.length === s0.dbg.orders.length && s.sel.join() === s0.sel.join(),
      `tap @${gp2.x},${gp2.y} hudIdle ${s0.hudIdle}->${s.hudIdle} wakeSeen=${wakeSeen} orders ${orders(s0)} -> ${orders(s)} sel ${JSON.stringify(s0.sel)} -> ${JSON.stringify(s.sel)}`);
    await page.evaluate(() => window.__game.setPaused(true)); // freeze units under the tap point
    const gp3 = await groundPoint(page);
    await tap(cdp, gp3.x, gp3.y);
    const s2 = await state(page);
    check(label, 'tap after wake orders normally',
      s2.dbg.orders.length > s.dbg.orders.length,
      `orders ${orders(s)} -> ${orders(s2)}`);
  }
  await page.evaluate(() => window.__game.setPaused(true)).catch(() => {});
  await ctx.close();
}

// ================= screenshot sweep: all starts desktop + mobile =================
if (PHASE !== 'gestures') {
  let desk = null, mob = null;
  if (SWEEP_SIDE !== 'mobile') {
    desk = await newPage({ w: 1280, h: 800 });
    check('sweep', 'desktop loads', await gotoBattle(desk.page, '?test&quality=low'), '1280x800');
    await throttleRaf(desk.page);
  }
  if (SWEEP_SIDE !== 'desktop') {
    mob = await newPage({ w: 402, h: 874, touch: true });
    await mob.cdp.send('Emulation.setSafeAreaInsetsOverride',
      { insets: { top: 47, right: 0, bottom: 34, left: 0 } }).catch(() => {});
    check('sweep', 'mobile loads', await gotoBattle(mob.page), '402x874');
    await throttleRaf(mob.page);
  }
  const allIds = await (desk || mob).page.evaluate(() => window.__game.listScenarios());
  const ids = ONLY ? allIds.filter(i => ONLY.includes(i)) : allIds;
  note('sweep', 'scenario list', ids.join(','));
  for (const id of ids) {
    if (SWEEP_SIDE !== 'mobile') {
    // desktop start (default camera, HUD) + unit closeup + feature closeup
    const st = await desk.page.evaluate(async i => {
      const s = i === 'custom'
        ? await window.__game.startBattle({ difficulty: 'normal', size: 'standard', terrain: 0 })
        : await window.__game.startScenario(i, 'a');
      window.__game.setPaused(true); return s;
    }, id);
    check('sweep', `${id} desktop start state`, st.phase === 'battle' && !st.nan,
      `${st.playerMen}v${st.enemyMen} men ${st.playerUnits}v${st.enemyUnits} units phase=${st.phase} nan=${st.nan}`);
    await shot(desk.page, desk.cdp, `${id}-desktop-start.png`, `${id} desktop start (default cam)`);
    const u = st.units.find(u2 => u2.side === 'a' && u2.men > 0);
    if (u) { await desk.page.evaluate(([x, z]) => window.__game.setCamera(x, z, 42), [u.x, u.z]);
      await canvasShot(desk.page, `${id}-unit.png`, `${id} unit "${u.name}" closeup 42m`); }
    const feats = (FEATURES.get(id) || []).filter(f => f.kind === 'building' || f.kind === 'tower')
      .sort((a, b) => b.w * b.d - a.w * a.d);
    const f = feats[0] || (FEATURES.get(id) || []).filter(f2 => f2.kind !== 'woods')
      .sort((a, b) => b.w * b.d - a.w * a.d)[0];
    if (f) { const dist = Math.round(Math.min(95, Math.max(42, Math.max(f.w, f.d) * 2.1)));
      await desk.page.evaluate(([x, z, d]) => window.__game.setCamera(x, z, d), [f.x, f.z, dist]);
      await canvasShot(desk.page, `${id}-feature.png`,
        `${id} ${f.kind}${f.label ? ' "' + f.label + '"' : ''} (${f.x},${f.z}) ${f.w}x${f.d} cam ${dist}m`);
    } else note('sweep', `${id} feature`, 'no building/tower/non-woods feature parsed');
    } // end desktop
    if (SWEEP_SIDE === 'desktop') continue;
    // mobile start (default camera, HUD) + geometry
    const mst = await mob.page.evaluate(async i => {
      const s = i === 'custom'
        ? await window.__game.startBattle({ difficulty: 'normal', size: 'standard', terrain: 0 })
        : await window.__game.startScenario(i, 'a');
      window.__game.setPaused(true);
      document.getElementById('rotateDismiss')?.click(); return s;
    }, id);
    const geo = await hudGeometry(mob.page);
    check('sweep', `${id} mobile start HUD geometry`,
      mst.phase === 'battle' && !mst.nan && geo.overlaps.length === 0 && geo.off.length === 0,
      `phase=${mst.phase} nan=${mst.nan} overlaps=${JSON.stringify(geo.overlaps)} off=${JSON.stringify(geo.off)}`);
    await shot(mob.page, mob.cdp, `${id}-mobile-start.png`, `${id} mobile 402x874 start (default cam)`);
  }
  if (desk) await desk.ctx.close(); if (mob) await mob.ctx.close();
}

check('ALL', 'zero console/page errors', errors.length === 0, JSON.stringify(errors.slice(0, 6)));
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
writeFileSync(path.join(OUT, 'index.html'), `<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>QA double lane B contact sheet</title><style>
body{font-family:system-ui,sans-serif;background:#1c1f26;color:#e8e4da;margin:24px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(420px,1fr));gap:14px}
figure{margin:0;background:#262a33;padding:8px;border-radius:8px}img{width:100%;height:auto;display:block}
figcaption{font-size:12px;color:#b9b3a4;margin-top:6px}</style></head><body>
<h1>QA double lane B - ${LIVE ? 'live' : 'local'} - ${new Date().toISOString()}</h1>
<p>Gesture shots + every battle start desktop/mobile + unit/feature closeups.
Eyeball for clipping / floating / sunk / terrain seam / backwards models.</p>
<div class="grid">${readdirSync(OUT).filter(f => f.endsWith('.png')).sort().map(f => { const s = shots.find(x => x.file === f); return `<figure><a href="${esc(f)}"><img src="${esc(f)}" loading="lazy"></a><figcaption>${esc(f)}<br>${esc(s ? s.label : '')}</figcaption></figure>`; }).join('\n')}</div>
</body></html>`);
persist(); writeFileSync(path.join(OUT, 'results.json'),
  JSON.stringify({ when: new Date().toISOString(), live: LIVE, results, errors, shots }, null, 2));
const failures = results.filter(r => !r.ok);
console.log(`\n${shots.length} screenshots -> ${path.join(OUT, 'index.html')}`);
console.log(failures.length ? `QA-DOUBLE-B FAILURES: ${failures.length}` : 'QA-DOUBLE-B ALL PASS');
await browser.close(); fwd.kill(); if (server) server.close();
process.exit(failures.length ? 1 : 0);
