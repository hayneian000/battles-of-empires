// QA-B fix proof (defects 1+2): portrait HUD overlap + mobile start framing.
// Manual lane (needs the browser): npm run build && node tests/qa-b-fix-geometry.mjs
// iPhone 17 portrait 402x874 (safe-area top 47 / bottom 34) and landscape
// 874x402 (safe-area left/right 47 / bottom 21), real CDP safe-area override.
// Per battle start (default camera, paused): HUD leaf-zone overlaps,
// friendly/enemy unit centres in frame, tappable friendly (centre on
// canvas, QA-B margins), then a forced worst-case HUD state (selected +
// advisor + 2 toasts + infoBar + hint + rotate hint) geometry pass.
// Screenshots: docs/qa/screenshots/qa-b-fix/*.png (gitignored).
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync } from 'node:fs';
import http from 'node:http'; import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DIST = path.join(ROOT, 'dist'); const PORT = Number(process.env.QA_PORT || 4247);
const SHOTS = path.join(ROOT, 'docs/qa/screenshots/qa-b-fix');
mkdirSync(SHOTS, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => { const u = new URL(req.url, 'http://x'); let rel = u.pathname;
  if (rel.endsWith('/')) rel += 'index.html'; const f = path.join(DIST, rel);
  if (existsSync(f) && statSync(f).isFile()) { res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(readFileSync(f)); }
  else { res.writeHead(404); res.end('nf'); } });
await new Promise(r => server.listen(PORT, '127.0.0.1', r));
const fwd = spawn('node', ['forwarder.mjs'], { cwd: '/home/hatch/workspace/browser-fix', stdio: 'ignore' });
await sleep(700);
const policy = '/home/hatch/workspace/browser-fix/policy.txt';
const sha = createHash('sha256').update(readFileSync(policy)).digest('hex');
const browser = await chromium.launch({ executablePath: '/opt/meta-chromium/chrome',
  args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--ignore-certificate-errors',
    '--proxy-server=http://127.0.0.1:18080',
    `--hatch-webgl-allowed-domains-file=${policy}`, `--hatch-webgl-allowed-domains-sha256=${sha}`] });
let failures = 0; const errors = []; const report = [];
const check = (name, ok, detail) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${detail}`);
  report.push({ name, ok: !!ok, detail }); if (!ok) failures++; };

async function newPage(w, h, insets) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true,
    deviceScaleFactor: 0.5,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' });
  const page = await ctx.newPage();
  await page.addInitScript(() => { const orig = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = cb => setTimeout(() => orig(cb), 900); });
  page.setDefaultTimeout(300000);
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.route('**/*', async route => { const u = new URL(route.request().url());
    if (u.hostname === 'example.com') {
      const body = await new Promise((resolve, reject) => { http.get({ host: '127.0.0.1', port: PORT, path: u.pathname + u.search, headers: route.request().headers() }, r => { const c = []; r.on('data', d => c.push(d)); r.on('end', () => resolve({ status: r.statusCode, headers: { 'content-type': r.headers['content-type'] }, body: Buffer.concat(c) })); }).on('error', reject); });
      await route.fulfill(body);
    } else await route.continue().catch(() => {}); });
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets }).catch(() => {});
  await page.goto('https://example.com/?test&quality=low', { waitUntil: 'commit', timeout: 180000 });
  for (let i = 0; i < 90; i++) {
    if (await page.evaluate(() => window.__game?.getState().phase === 'battle').catch(() => false)) break;
    await sleep(1500);
  }
  return { ctx, page, cdp };
}

// Leaf-zone rects + pairwise overlaps + off-viewport (qa-double-b method,
// plus individual toasts). Ancestor leftStack excluded: children are leaves.
const hudGeometry = page => page.evaluate(() => {
  const ids = ['topbar', 'minimapWrap', 'selPanel', 'unitCards', 'touchControls',
    'advisor', 'infoBar', 'hint', 'rotateHint'];
  const rects = [];
  const push = (id, el) => { if (!el) return;
    const cs = getComputedStyle(el), r = el.getBoundingClientRect();
    if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return;
    if (r.width < 2 || r.height < 2) return;
    rects.push({ id, x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height),
      right: Math.round(r.right), bottom: Math.round(r.bottom) }); };
  for (const id of ids) push(id, document.getElementById(id));
  document.querySelectorAll('#toasts .toast').forEach((el, i) => push('toast' + i, el));
  const overlaps = [];
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
    const a = rects[i], b = rects[j];
    const ow = Math.min(a.right, b.right) - Math.max(a.x, b.x);
    const oh = Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y);
    if (ow > 2 && oh > 2) overlaps.push(`${a.id}x${b.id} ${ow}x${oh}px`);
  }
  const off = rects.filter(r => r.x < -1 || r.y < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1)
    .map(r => `${r.id} [${r.x},${r.y}..${r.right},${r.bottom}] vs ${innerWidth}x${innerHeight}`);
  return { rects, overlaps, off,
    toastDiag: [...document.querySelectorAll('#toasts .toast')].map(el =>
      `${getComputedStyle(el).display}/${getComputedStyle(el).opacity}/${Math.round(el.getBoundingClientRect().height)}`) };
});

// Framing: unit centres (unitScreenPos) in frame / tappable.
const framing = page => page.evaluate(() => {
  const st = window.__game.getState();
  const side = st.playerSide, foe = side === 'a' ? 'b' : 'a';
  const probe = s => {
    const list = st.units.filter(u => u.side === s && u.men > 0);
    let inFrame = 0, tappable = 0, qaMargin = 0; const pts = [];
    list.forEach((u, i) => { const p = window.__game.unitScreenPos(i, s); if (!p) return;
      pts.push({ name: u.name, x: Math.round(p.x), y: Math.round(p.y), hidden: u.hidden });
      const inside = p.x >= 0 && p.y >= 0 && p.x <= innerWidth && p.y <= innerHeight;
      if (inside) inFrame++;
      const hit = inside ? document.elementFromPoint(p.x, p.y) : null;
      if (hit && hit.tagName === 'CANVAS' && p.x >= 16 && p.y >= 16 &&
          p.x <= innerWidth - 16 && p.y <= innerHeight - 16) tappable++;
      // QA-B's original tappable window
      if (hit && hit.tagName === 'CANVAS' && p.x >= 30 && p.y >= 80 &&
          p.x <= innerWidth - 30 && p.y <= innerHeight - 140) qaMargin++;
    });
    return { n: list.length, inFrame, tappable, qaMargin, pts };
  };
  return { cam: window.__game.getCamera(), mine: probe(side), foe: probe(foe),
           vw: innerWidth, vh: innerHeight };
});

// CDP capture (includes HUD) with timeout; page.screenshot hangs under
// SwiftShader + throttled rAF. Fall back to canvas snapshot (no HUD).
async function shot(page, cdp, file) {
  await page.evaluate(() => document.body.classList.remove('hud-idle')).catch(() => {});
  await sleep(350);
  try {
    const { data } = await Promise.race([
      cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true }),
      sleep(Number(process.env.QA_SHOT_MS || 20000)).then(() => { throw new Error('cdp capture timeout'); })]);
    writeFileSync(path.join(SHOTS, file), Buffer.from(data, 'base64'));
  } catch (e) {
    try { await page.screenshot({ path: path.join(SHOTS, file), timeout: 90000 }); return; }
    catch { /* fall through to canvas */ }
    console.log(`  shot ${file} cdp failed (${e.message.split('\n')[0]}), canvas fallback`);
    const dataUrl = await page.evaluate(() => window.__game.snapshotPng());
    writeFileSync(path.join(SHOTS, file), Buffer.from(dataUrl.split(',')[1], 'base64'));
  }
}
const BATTLES = (process.env.QA_BATTLES || 'custom,siege,posada,agincourt,vaslui').split(',');
for (const [label, w, h, insets] of [
    ['portrait', 402, 874, { top: 47, right: 0, bottom: 34, left: 0 }],
    ['landscape', 874, 402, { top: 0, right: 47, bottom: 21, left: 47 }]]
    .filter(([l]) => !process.env.QA_ORIENT || l === process.env.QA_ORIENT)) {
  const { ctx, page, cdp } = await newPage(w, h, insets);
  for (const id of (process.env.QA_SKIP_BATTLES ? [] : BATTLES)) { console.log(`${new Date().toISOString().slice(11,19)} ${label} ${id} starting`);
    await page.evaluate(async i => {
      if (i === 'custom') await window.__game.startBattle({ difficulty: 'normal', size: 'standard', terrain: 0 });
      else await window.__game.startScenario(i, 'a');
      window.__game.setPaused(true);
    }, id);
    await sleep(700);
    const geo = await hudGeometry(page);
    check(`${label} ${id} start HUD geometry`, geo.overlaps.length === 0 && geo.off.length === 0,
      `overlaps=${JSON.stringify(geo.overlaps)} off=${JSON.stringify(geo.off)} rects=${geo.rects.map(r => `${r.id}:${r.w}x${r.h}@${r.x},${r.y}`).join(' ')}`);
    const fr = await framing(page);
    const frac = fr.mine.n ? fr.mine.inFrame / fr.mine.n : 0;
    check(`${label} ${id} start framing`, fr.mine.tappable >= 3 && frac >= 0.5 && fr.foe.inFrame >= 1,
      `cam x${fr.cam.x.toFixed(0)} z${fr.cam.z.toFixed(0)} dist${fr.cam.dist.toFixed(0)} yaw${fr.cam.yaw.toFixed(2)} pitch${fr.cam.pitch.toFixed(2)} ` +
      `friendly inFrame ${fr.mine.inFrame}/${fr.mine.n} tappable ${fr.mine.tappable} qaMargin ${fr.mine.qaMargin}; enemy inFrame ${fr.foe.inFrame}/${fr.foe.n}; ` +
      `friendly pts ${fr.mine.pts.map(p => `${p.x},${p.y}`).join(' ')}`);
    await shot(page, cdp, `${id}-${label}-start.png`);
  }
  if (!process.env.QA_SKIP_BATTLES) { // Hint state: hint + toasts + rotate tip at battle start (no advisor)
  await page.evaluate(async () => {
    await window.__game.startScenario('agincourt', 'a');
    window.__game.setPaused(true);
    const show = id2 => document.getElementById(id2).classList.remove('hidden');
    document.getElementById('advisor').classList.add('hidden');
    document.getElementById('infoBar').classList.add('hidden');
    const toasts = document.getElementById('toasts'); toasts.innerHTML = '';
    for (const t of ['Agincourt, 1415. You command the English.',
                     'Mud and frontage: armour weight against rain-soaked plough.']) {
      const d = document.createElement('div'); d.className = 'toast'; d.textContent = t;
      toasts.appendChild(d);
    }
    show('hint'); show('rotateHint');
    document.body.classList.remove('hud-idle');
  });
  await sleep(700);
  const hgeo = await hudGeometry(page);
  check(`${label} hint-state HUD geometry (hint+toast+rotate, long objective)`,
    hgeo.overlaps.length === 0 && hgeo.off.length === 0,
    `overlaps=${JSON.stringify(hgeo.overlaps)} off=${JSON.stringify(hgeo.off)} toasts=${JSON.stringify(hgeo.toastDiag)} rects=${hgeo.rects.map(r => `${r.id}:${r.w}x${r.h}@${r.x},${r.y}`).join(' ')}`);
  await shot(page, cdp, `hintstate-${label}.png`); }
  // Worst-case HUD: selected + advisor + toasts + infoBar + hint (+rotate).
  // Portrait design: hint/rotate yield to the advisor (index.html QA-B
  // block), so the forced hint is display:none there by design. 
  await page.evaluate(async () => {
    await window.__game.startBattle({ difficulty: 'normal', size: 'standard', terrain: 0 });
    window.__game.setPaused(true);
    window.__game.selectUnit(0);
    const show = (id2, text) => { const el = document.getElementById(id2);
      el.classList.remove('hidden'); if (text) el.textContent = text; };
    document.getElementById('advisorText').textContent =
      'Advisor: cavalry near the 1st Line Infantry. Form square before they charge?';
    show('advisor');
    const toasts = document.getElementById('toasts'); toasts.innerHTML = '';
    for (const t of ['Custom Battle, c. 1750. You command the Redcoats.',
                     'Volley fire: full crash every ~26s. Watch morale on the flank.']) {
      const d = document.createElement('div'); d.className = 'toast'; d.textContent = t;
      toasts.appendChild(d);
    }
    show('infoBar', '1st Line Infantry selected: 120/120 men, morale 82. Tap ground to move, tap an enemy to attack.');
    show('hint'); show('rotateHint');
    document.body.classList.remove('hud-idle');
  });
  await sleep(700);
  const geo = await hudGeometry(page);
  check(`${label} worst-case HUD geometry (selected+advisor+toast+info+hint)`,
    geo.overlaps.length === 0 && geo.off.length === 0,
    `overlaps=${JSON.stringify(geo.overlaps)} off=${JSON.stringify(geo.off)} toasts=${JSON.stringify(geo.toastDiag)} rects=${geo.rects.map(r => `${r.id}:${r.w}x${r.h}@${r.x},${r.y}`).join(' ')}`);
  await shot(page, cdp, `worstcase-${label}.png`);
  await ctx.close();
}
check('zero page/console errors', errors.length === 0, errors.slice(0, 3).join(' | ') || 'clean');
writeFileSync(path.join(SHOTS, 'results.json'), JSON.stringify({ when: new Date().toISOString(), report, errors }, null, 2));
await browser.close(); server.close(); fwd.kill();
console.log(failures ? `\n${failures} FAILURES` : '\nALL QA-B FIX CHECKS PASS');
process.exit(failures ? 1 : 0);
