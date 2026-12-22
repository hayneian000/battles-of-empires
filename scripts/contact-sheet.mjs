#!/usr/bin/env node
// Visual contact sheet for Battles of Empires: screenshots every battle at
// start (battle zoom), a closeup of every building/tower feature, and a
// unit closeup, then writes an index.html grid to eyeball for clipping /
// floating / sunk geometry. See docs/VISUAL_QA.md for the standing process.
//
// Run:  npm run build && QA_PORT=4223 node scripts/contact-sheet.mjs
// Env:  QA_PORT=4223       local static-server port (unique per lane)
//       CS_ONLY=id,id      only these scenario ids (default: all from
//                          __game.listScenarios() = 12 historical + siege
//                          + custom, where custom is the test battle)
//       CS_OUT=dir         output dir (default docs/qa/contact-sheet)
//
// Output: <id>-start.png, <id>-feature.png (largest building/tower),
// <id>-feature-<n>.png (every other building/tower), <id>-unit.png,
// index.html. Screenshots are gitignored; re-run each rolling batch.
//
// Feature positions are not exposed by __game (debug.ts is additive-only
// contract surface), so they are parsed from the feature literals in
// src/data/battles/*.ts. The registry flipNS mirror
// (posada/rovine/vaslui/calugareni/plevna have feature z negated at load)
// is replicated below - keep FLIPPED in sync with flipNS in the battle files.
//
// Headless-Chrome harness: same pattern as scripts/qa.mjs (playwright-core
// from ~/workspace/browser-fix, Hatch WebGL domain-policy file + sha256,
// CONNECT forwarder, example.com route interception fulfilled from dist/
// on 127.0.0.1 with original headers forwarded). Do not "simplify" origin.
// Deviations, learned Dec 21 2026 under parallel-lane VM load (load 25-50
// on 1.5 CPUs, CDP captures starving for minutes): viewport 768x480, the
// game's rAF loop throttled to ~2.5fps (sim paused, picture unchanged),
// and frames grabbed by in-page canvas.toDataURL in the same task as the
// game render, with CDP Page.captureScreenshot as fallback. Canvas frames
// exclude HUD DOM - this sheet judges 3D geometry, not UI.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, existsSync, statSync, mkdirSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const OUT = process.env.CS_OUT ? path.resolve(process.env.CS_OUT)
  : path.join(ROOT, 'docs', 'qa', 'contact-sheet');
const PORT = Number(process.env.QA_PORT || 4223);
const ONLY = process.env.CS_ONLY ? process.env.CS_ONLY.split(',').map(s => s.trim()).filter(Boolean) : null;
mkdirSync(OUT, { recursive: true });

if (!existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/index.html missing - run `npm run build` first');
  process.exit(2);
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ------------------------------------------------------- feature positions
const FLIPPED = new Set(['posada', 'rovine', 'vaslui', 'calugareni', 'plevna']); // flipNS battles in src/data/battles/
function parseFeatures() {
  const byId = new Map();
  const battleDir = path.join(ROOT, 'src/data/battles');
  for (const file of readdirSync(battleDir).filter(f => f.endsWith('.ts')).sort()) {
    const src = readFileSync(path.join(battleDir, file), 'utf8');
    // Walk scenario ids and feature literals in source order.
    const token = /\bid\s*:\s*'([a-z0-9]+)'|\{\s*kind\s*:\s*'(\w+)'\s*,\s*x\s*:\s*(-?[\d.]+)\s*,\s*z\s*:\s*(-?[\d.]+)\s*,\s*w\s*:\s*([\d.]+)\s*,\s*d\s*:\s*([\d.]+)([^}]*)\}/g;
    let current = null, m;
    while ((m = token.exec(src))) {
      if (m[1]) { current = m[1]; if (!byId.has(current)) byId.set(current, []); continue; }
      if (!current) continue;
      const rest = m[7] || '';
      const label = (rest.match(/label\s*:\s*'([^']*)'/) || [])[1] || '';
      const rot = Number((rest.match(/rot\s*:\s*(-?[\d.]+)/) || [])[1] || 0);
      const f = { kind: m[2], x: +m[3], z: +m[4], w: +m[5], d: +m[6], label, rot };
      if (FLIPPED.has(current)) f.z = -f.z;
      byId.get(current).push(f);
    }
  }
  return byId;
}
const FEATURES = parseFeatures();

// ------------------------------------------------------------------ server
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  let rel = decodeURIComponent(u.pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const f = path.join(DIST, rel);
  if (f.startsWith(DIST) && existsSync(f) && statSync(f).isFile()) {
    res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' });
    res.end(readFileSync(f));
  } else { res.writeHead(404); res.end('nf'); }
});
await new Promise(r => server.listen(PORT, '127.0.0.1', r));
const fwd = spawn('node', ['forwarder.mjs'], { cwd: '/home/hatch/workspace/browser-fix', stdio: 'ignore' });
await sleep(700);
const policy = '/home/hatch/workspace/browser-fix/policy.txt';
const sha = createHash('sha256').update(readFileSync(policy)).digest('hex');
const browser = await chromium.launch({
  executablePath: '/opt/meta-chromium/chrome',
  args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--ignore-certificate-errors',
    '--proxy-server=http://127.0.0.1:18080',
    `--hatch-webgl-allowed-domains-file=${policy}`,
    `--hatch-webgl-allowed-domains-sha256=${sha}`],
});

const errors = [];
const shots = []; // {id, file, label}
async function newPage() {
  // 768x480, smaller than qa.mjs 1280x800: SwiftShader capture starves at
  // full size under parallel-lane load; closeups still fill the frame.
  const ctx = await browser.newContext({ viewport: { width: 768, height: 480 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(300000); // VM load: startScenario can take minutes under parallel lanes
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('pageerror', e => { errors.push('pageerror: ' + e.message); console.log('  PAGEERROR: ' + e.message); });
  await page.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.hostname === 'example.com') {
      try {
        const body = await new Promise((resolve, reject) => {
          http.get({ host: '127.0.0.1', port: PORT, path: u.pathname + u.search, headers: route.request().headers() }, r => {
            const c = [];
            r.on('data', d => c.push(d));
            r.on('end', () => resolve({ status: r.statusCode, headers: { 'content-type': r.headers['content-type'] }, body: Buffer.concat(c) }));
          }).on('error', reject);
        });
        await route.fulfill(body);
      } catch { await route.abort().catch(() => {}); }
    } else await route.continue().catch(() => {});
  });
  await page.goto('https://example.com/?quality=low', { waitUntil: 'commit', timeout: 300000 });
  let ready = false;
  for (let i = 0; i < 150 && !ready; i++) {
    ready = await page.evaluate(() => !!(window.__game && window.__game.listScenarios)).catch(() => false);
    if (!ready) await sleep(2000);
  }
  if (!ready) throw new Error('window.__game never became ready');
  // Throttle the game's rAF render loop to ~2.5fps: under SwiftShader +
  // parallel-lane load a full-rate render loop starves evaluates and CDP
  // captures for minutes per shot. The sim is paused for every shot, so
  // frame rate does not change what is pictured; setCamera + the 500ms
  // settle in shot() still guarantee a fresh frame at the new camera.
  await page.evaluate(() => {
    // Also snapshot the WebGL canvas in the same task as the game render
    // when __wantFrame is set: CDP Page.captureScreenshot starves for
    // minutes under SwiftShader + parallel-lane load, and the drawing
    // buffer is only valid before compositing. Canvas-only frames exclude
    // HUD DOM, which is fine - this sheet judges 3D geometry.
    window.__wantFrame = false; window.__frame = null;
    window.requestAnimationFrame = cb => setTimeout(() => {
      try { cb(performance.now()); } finally {
        if (window.__wantFrame) {
          window.__wantFrame = false;
          const c = document.querySelector('#app canvas') || document.querySelector('canvas');
          try { window.__frame = c ? c.toDataURL('image/png') : 'NO-CANVAS'; }
          catch (e) { window.__frame = 'ERR:' + e.message; }
        }
      }
    }, 400);
  });
  await page.waitForTimeout(800);
  return page;
}

// CDP capture, as in qa.mjs: page.screenshot() stalls under SwiftShader.
async function capture(page) {
  // Primary: in-page canvas snapshot (see rAF throttle in newPage).
  try {
    await page.evaluate(() => { window.__frame = null; window.__wantFrame = true; });
    await page.waitForFunction(() => window.__frame, null, { timeout: 90000, polling: 500 });
    const dataUrl = await page.evaluate(() => window.__frame);
    if (!dataUrl.startsWith('data:image/png')) throw new Error('snapshot: ' + dataUrl);
    const buf = Buffer.from(dataUrl.split(',')[1], 'base64');
    if (buf.length > 20000) return buf;
    console.log(`  canvas snapshot small (${buf.length}B), falling back to CDP`);
  } catch (e) {
    console.log(`  canvas snapshot failed (${e.message.split('\n')[0]}), falling back to CDP`);
  }
  let lastErr;
  for (let attempt = 0; attempt < 4; attempt++) {
    const cdp = await page.context().newCDPSession(page);
    try {
      const { data } = await Promise.race([
        cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true }),
        sleep(90000).then(() => { throw new Error('captureScreenshot timed out (90s)'); }),
      ]);
      await cdp.detach().catch(() => {});
      return Buffer.from(data, 'base64');
    } catch (e) { lastErr = e; await cdp.detach().catch(() => {}); await sleep(1500); }
  }
  throw lastErr;
}
async function shot(page, id, name, label) {
  // setCamera does not reset yaw (menu orbit drifts it), so record the
  // actual azimuth in the label for before/after comparability.
  const cam = await page.evaluate(() => window.__game.getCamera()).catch(() => null);
  if (cam) label += `, yaw ${cam.yaw.toFixed(2)} pitch ${cam.pitch.toFixed(2)}`;
  console.log(`  capturing ${name}...`);
  await page.waitForTimeout(500); // let a few frames render at the new camera
  const buf = await capture(page);
  writeFileSync(path.join(OUT, name), buf);
  shots.push({ id, file: name, label, bytes: buf.length });
  console.log(`  ${name} (${Math.round(buf.length / 1024)}KB) - ${label}`);
  if (buf.length < 20000) errors.push(`${name} suspiciously small (${buf.length}B) - blank frame?`);
}
const setCam = (page, x, z, dist) =>
  page.evaluate(([x, z, d]) => window.__game.setCamera(x, z, d), [x, z, dist]);

const t0 = Date.now();
try {
  const page = await newPage();
  const listed = await page.evaluate(() => window.__game.listScenarios());
  const ids = ONLY ? listed.filter(id => ONLY.includes(id)) : listed;
  console.log(`contact sheet: ${ids.join(', ')} -> ${OUT}`);

  for (const id of ids) {
    console.log(`${id}: starting...`);
    const st = id === 'custom'
      ? await page.evaluate(() => window.__game.startBattle({ difficulty: 'normal', size: 'standard', terrain: 0 }))
      : await page.evaluate(i => window.__game.startScenario(i, 'a'), id);
    await page.evaluate(() => window.__game.setPaused(true));
    if (!(st.phase === 'battle' || st.phase === 'results') || st.nan)
      errors.push(`${id}: bad start state phase=${st.phase} nan=${st.nan}`);
    console.log(`${id}: ${st.playerMen}v${st.enemyMen} men, ${st.playerUnits}v${st.enemyUnits} units`);

    // Battle zoom at start: midpoint of both deployments.
    const us = st.units.filter(u => u.men > 0);
    const cx = us.reduce((a, u) => a + u.x, 0) / Math.max(1, us.length);
    const cz = us.reduce((a, u) => a + u.z, 0) / Math.max(1, us.length);
    await setCam(page, Math.round(cx), Math.round(cz), 190);
    await shot(page, id, `${id}-start.png`, `${id} start, battle zoom (190m)`);

    // Feature closeups: every building/tower (largest first = -feature.png);
    // fall back to the largest non-woods feature if a battle has neither.
    const feats = FEATURES.get(id) || [];
    let targets = feats.filter(f => f.kind === 'building' || f.kind === 'tower')
      .sort((a, b) => b.w * b.d - a.w * a.d);
    if (!targets.length)
      targets = feats.filter(f => f.kind !== 'woods').sort((a, b) => b.w * b.d - a.w * a.d).slice(0, 1);
    if (!targets.length) errors.push(`${id}: no feature parsed from scenario data`);
    for (let i = 0; i < targets.length; i++) {
      const f = targets[i];
      const dist = Math.round(Math.min(95, Math.max(42, Math.max(f.w, f.d) * 2.1)));
      await setCam(page, f.x, f.z, dist);
      const name = i === 0 ? `${id}-feature.png` : `${id}-feature-${i + 1}.png`;
      await shot(page, id, name,
        `${id} ${f.kind}${f.label ? ' "' + f.label + '"' : ''} at (${f.x},${f.z}) ${f.w}x${f.d}, cam ${dist}m`);
    }

    // Unit closeup: first player unit.
    const u = st.units.find(u2 => u2.side === 'a' && u2.men > 0) || us[0];
    if (u) {
      await setCam(page, u.x, u.z, 42);
      await shot(page, id, `${id}-unit.png`, `${id} unit "${u.name}" at (${u.x},${u.z}), cam 42m`);
    }
  }
  await page.context().close();
} catch (e) {
  errors.push('exception: ' + e.message.split('\n')[0]);
}

// ------------------------------------------------------------------- index
const byId = new Map();
for (const s of shots) { if (!byId.has(s.id)) byId.set(s.id, []); byId.get(s.id).push(s); }
const sections = [...byId.entries()].map(([id, list]) => `
<section><h2>${esc(id)}</h2><div class="grid">${list.map(s => `
<figure><a href="${esc(s.file)}"><img src="${esc(s.file)}" loading="lazy" alt="${esc(s.label)}"></a>
<figcaption>${esc(s.file)}<br>${esc(s.label)}</figcaption></figure>`).join('')}
</div></section>`).join('\n');
writeFileSync(path.join(OUT, 'index.html'), `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<title>Battles of Empires - visual contact sheet</title>
<style>
body{font-family:system-ui,sans-serif;background:#1c1f26;color:#e8e4da;margin:24px}
h1{font-size:20px} h2{font-size:16px;margin:28px 0 8px;text-transform:capitalize}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(420px,1fr));gap:14px}
figure{margin:0;background:#262a33;padding:8px;border-radius:8px}
img{width:100%;height:auto;display:block;border-radius:4px}
figcaption{font-size:12px;color:#b9b3a4;margin-top:6px;word-break:break-word}
</style></head><body>
<h1>Visual contact sheet - ${new Date().toISOString().slice(0, 10)}</h1>
<p>Every battle start at battle zoom, every building/tower closeup, one unit
closeup per battle. Eyeball each frame for clipping / floating / sunk
geometry; process and sign-off checklist in docs/VISUAL_QA.md.
Regenerate: <code>npm run build &amp;&amp; QA_PORT=4223 node scripts/contact-sheet.mjs</code></p>
${sections}
</body></html>
`);

console.log(`\ncontact sheet: ${shots.length} screenshots, ${byId.size} scenarios, ` +
  `${((Date.now() - t0) / 1000).toFixed(1)}s wall -> ${path.join(OUT, 'index.html')}`);
if (errors.length) { console.log('ERRORS:'); for (const e of errors) console.log('  ' + e); }
await browser.close();
fwd.kill();
server.close();
process.exit(errors.length ? 1 : 0);
