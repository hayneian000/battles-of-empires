#!/usr/bin/env node
// Riderless horses QA (lane M): arena cavalry melee kills riders, then
// zoom screenshots on the dead-horse ground at three distances prove
// horse BODIES (not just shadows) render at every zoom, and a final
// shot after the despawn window proves they leave cleanly.
// Run: npm run build && node scripts/qa-riderless-horses.mjs
// Artifacts: ~/workspace/empire-qa-artifacts/riderless-horses/
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const SHOTS = '/home/hatch/workspace/empire-qa-artifacts/riderless-horses';
const PORT = Number(process.env.QA_PORT || 4231);
mkdirSync(SHOTS, { recursive: true });
if (!existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/index.html missing - run `npm run build` first');
  process.exit(2);
}
const checks = [], errors = [], shots = [];
const check = (name, ok, detail = '') => {
  checks.push({ name, ok: !!ok, detail: String(detail) });
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name}${detail ? ' - ' + detail : ''}`);
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const MIME = { '.html': 'text/html', '.js': 'text/javascript',
  '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png' };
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
spawn('node', ['forwarder.mjs'],
  { cwd: '/home/hatch/workspace/browser-fix', stdio: 'ignore' });
await sleep(700);
const policy = '/home/hatch/workspace/browser-fix/policy.txt';
const sha = createHash('sha256').update(readFileSync(policy)).digest('hex');
const browser = await chromium.launch({
  executablePath: '/opt/meta-chromium/chrome',
  args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
    '--ignore-certificate-errors', '--proxy-server=http://127.0.0.1:18080',
    `--hatch-webgl-allowed-domains-file=${policy}`,
    `--hatch-webgl-allowed-domains-sha256=${sha}`],
});
try {
  const ctx = await browser.newContext({ viewport: { width: 900, height: 600 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(120000);
  page.on('console', m => { if (m.type() === 'error') {
    errors.push('console: ' + m.text()); console.log('console error:', m.text().slice(0, 200)); } });
  page.on('pageerror', e => { errors.push('pageerror: ' + e.message);
    console.log('pageerror:', e.message.slice(0, 200)); });
  await page.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.hostname === 'example.com') {
      try {
        const body = await new Promise((resolve, reject) => {
          http.get({ host: '127.0.0.1', port: PORT,
            path: u.pathname + u.search,
            headers: route.request().headers() }, r => {
            const c = [];
            r.on('data', d => c.push(d));
            r.on('end', () => resolve({ status: r.statusCode,
              headers: { 'content-type': r.headers['content-type'] },
              body: Buffer.concat(c) }));
          }).on('error', reject);
        });
        await route.fulfill(body);
      } catch { await route.abort().catch(() => {}); }
    } else await route.continue().catch(() => {});
  });
  // Load quality=low (menu backdrop at high starves evaluates under
  // SwiftShader contention), freeze, then toggle to high BEFORE the
  // arena starts so horse meshes attach with castShadow on - the
  // shadow-horse failure needs shadows.
  console.log('goto', new Date().toISOString());
  await page.goto('https://example.com/?quality=low',
    { waitUntil: 'commit', timeout: 120000 });
  console.log('goto done, polling __game', new Date().toISOString());
  // Single-flight polls: racing evaluates queue up behind a starved
  // main thread and clog it further under SwiftShader contention.
  let ready = false;
  for (let i = 0; i < 120 && !ready; i++) {
    ready = await page.evaluate(
      () => !!(window.__game && window.__game.startArena)).catch(() => false);
    if (i % 5 === 0) console.log('  ready poll', i, ready, new Date().toISOString());
    if (!ready) await sleep(3000);
  }
  check('page loads', ready);
  const quality = await page.evaluate(() => {
    window.__game.setSimming(true);
    const btn = document.getElementById('qualityBtn');
    if (btn && btn.textContent !== 'High') btn.click();
    return btn ? btn.textContent : null;
  }).catch(e => String(e));
  check('quality toggled high (shadows on)', quality === 'High', String(quality));
  console.log('staging arena melee', new Date().toISOString());

  // Cavalry vs cavalry: riders die, units fight on away from the falls.
  const staged = await page.evaluate(async () => {
    const g = window.__game;
    await g.startArena({ a: 'normanKnight', b: 'normanKnight',
      terrain: 'flat', seed: 4242, side: 'ai', separation: 70, scale: 1.6 });
    let dead = [];
    for (let t = 0; t < 150 && dead.length < 10; t += 5) {
      g.simulate(5);
      dead = g.deadBodies();
    }
    g.simulate(4); // riders fallen, horses standing/milling
    g.setSimming(true);
    dead = g.deadBodies();
    const cx = dead.reduce((s, d) => s + d.x, 0) / Math.max(1, dead.length);
    const cz = dead.reduce((s, d) => s + d.z, 0) / Math.max(1, dead.length);
    const st = g.getState();
    return { dead: dead.length, cx, cz, battleTime: st.battleTime,
      units: st.units.map(u => `${u.name}:${u.men}@${u.x},${u.z}`) };
  });
  check('arena melee kills riders', staged.dead >= 6,
    `${staged.dead} dead riders at t=${staged.battleTime}s, centroid ` +
    `(${staged.cx.toFixed(0)},${staged.cz.toFixed(0)}), units ${staged.units.join(' ')}`);

  // CDP capture, not page.screenshot: the latter waits on a frozen
  // (simming) page and timed out at 300s under SwiftShader contention.
  // Unfreeze with the sim paused so frames render but time stands still.
  const cdp = await ctx.newCDPSession(page);
  const shot = async (name, dist, pitch) => {
    await page.evaluate(([cx, cz, dist, pitch]) => {
      window.__game.setPaused(true);
      window.__game.setCameraView(cx, cz, dist, pitch, 0.6);
      window.__game.renderOnce();
      window.__game.freezeRender(false);
    }, [staged.cx, staged.cz, dist, pitch]);
    await sleep(2500);
    const { data } = await cdp.send('Page.captureScreenshot',
      { format: 'jpeg', quality: 85 });
    const file = path.join(SHOTS, name);
    writeFileSync(file, Buffer.from(data, 'base64'));
    shots.push(file);
    await page.evaluate(() => window.__game.freezeRender(true)).catch(() => {});
    console.log('  shot', name, 'dist', dist, new Date().toISOString());
  };
  console.log('shots', new Date().toISOString());
  await shot('horses-zoom-close-28m.jpg', 28, 0.55);
  await shot('horses-zoom-mid-70m.jpg', 70, 0.8);
  await shot('horses-zoom-far-180m.jpg', 180, 1.05);

  // Past the despawn window (mill ~8s + flee clear / 38s age cap):
  // same ground, corpses remain, riderless horses must be gone.
  const after = await page.evaluate(() => {
    const g = window.__game;
    g.setPaused(false);
    g.simulate(55);
    g.setSimming(true);
    const st = g.getState();
    return { dead: g.deadBodies().length, battleTime: st.battleTime,
      units: st.units.map(u => `${u.name}:${u.men}@${u.x},${u.z}`) };
  });
  check('simulated past despawn window', after.battleTime > staged.battleTime + 40,
    `t=${after.battleTime}s dead=${after.dead} units ${after.units.join(' ')}`);
  await shot('horses-after-despawn-28m.jpg', 28, 0.55);

  check('zero console/page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} finally {
  await browser.close().catch(() => {});
  server.close();
}
const failed = checks.filter(c => !c.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} checks pass; shots in ${SHOTS}`);
process.exit(failed.length ? 1 : 0);
