#!/usr/bin/env node
// Probe: per-unit centre path length / net displacement / velocity-heading
// rotation over N sim-s from spawn, for idle-circling diagnosis.
// Usage: node scripts/probe-circles.mjs [scenario] [mode a|ai] [seconds]
// Needs dist/ built. Harness copied from scripts/balance.mjs.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const PORT = Number(process.env.PROBE_PORT || 4197);
const SCEN = process.argv[2] || 'agincourt';
const MODES = (process.argv[3] || 'a,ai').split(',');
const SECS = Number(process.argv[4] || 60);
const SHOT = process.env.PROBE_SHOT || '';

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm' };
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
await new Promise(r => setTimeout(r, 700));
const policy = '/home/hatch/workspace/browser-fix/policy.txt';
const sha = createHash('sha256').update(readFileSync(policy)).digest('hex');
const browser = await chromium.launch({
  executablePath: '/opt/meta-chromium/chrome',
  args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--ignore-certificate-errors',
    '--proxy-server=http://127.0.0.1:18080',
    `--hatch-webgl-allowed-domains-file=${policy}`,
    `--hatch-webgl-allowed-domains-sha256=${sha}`],
});
const page = await browser.newPage({ viewport: { width: 480, height: 320 } });
page.setDefaultTimeout(300000);
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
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
await page.goto('https://example.com/?quality=low', { waitUntil: 'commit', timeout: 120000 });
let ready = false;
for (let i = 0; i < 60 && !ready; i++) {
  ready = await page.evaluate(() => !!(window.__game && window.__game.listScenarios)).catch(() => false);
  if (!ready) await new Promise(r => setTimeout(r, 2000));
}
if (!ready) { console.error('window.__game never appeared'); process.exit(1); }

const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };

for (const mode of MODES) {
  let st = await page.evaluate(async ({ id, mode }) => {
    const r = await window.__game.startScenario(id, mode);
    window.__game.setPaused(true);
    return r;
  }, { id: SCEN, mode });
  const track = st.units.map(u => ({ name: u.name, side: u.side, x0: u.x, z0: u.z,
    px: u.x, pz: u.z, path: 0, maxStep: 0, headRot: 0, lastHead: null, trail: [[u.x, u.z]] }));
  if (SHOT) {
    const png = await page.evaluate(() => { window.__game.setCameraTopDown(); return window.__game.snapshotPng(); });
    mkdirSync(path.dirname(SHOT), { recursive: true });
    writeFileSync(SHOT.replace('.png', `-${mode}-t0.png`), Buffer.from(png.split(',')[1], 'base64'));
  }
  // One in-page batch: simulate(1) x SECS collecting unit centres, so CDP
  // round-trips do not dominate under VM load.
  const samples = await page.evaluate(secs => {
    const out = [];
    for (let t = 0; t < secs; t += 2) {
      const s = window.__game.simulate(2);
      out.push({ battleTime: s.battleTime, casualties: s.casualties, winner: s.winner,
        units: s.units.map(u => ({ x: u.x, z: u.z })) });
      if (s.winner) break;
    }
    return out;
  }, SECS);
  for (const sample of samples) {
    st = { ...st, ...sample };
    sample.units.forEach((u, i) => {
      const tr = track[i]; if (!tr) return;
      const dx = u.x - tr.px, dz = u.z - tr.pz, step = Math.hypot(dx, dz);
      tr.path += step; tr.maxStep = Math.max(tr.maxStep, step);
      if (step > 0.5) {
        const h = Math.atan2(dx, -dz);
        if (tr.lastHead !== null) tr.headRot += Math.abs(angDiff(h, tr.lastHead));
        tr.lastHead = h;
      }
      tr.px = u.x; tr.pz = u.z; tr.trail.push([u.x, u.z]);
    });
    if (st.winner) { console.log(`winner ${st.winner} at ${st.battleTime}s`); break; }
  }
  if (SHOT) {
    const png = await page.evaluate(() => { window.__game.setCameraTopDown(); return window.__game.snapshotPng(); });
    writeFileSync(SHOT.replace('.png', `-${mode}-t${SECS}.png`), Buffer.from(png.split(',')[1], 'base64'));
  }
  console.log(`\n=== ${SCEN} mode=${mode} ${SECS} sim-s, casualties=${st.casualties} ===`);
  console.log('unit'.padEnd(38), 'side', 'start'.padEnd(11), 'end'.padEnd(11), 'path', ' net', 'ratio', 'headRot', 'maxStep/s');
  for (const tr of track) {
    const net = Math.hypot(tr.px - tr.x0, tr.pz - tr.z0);
    console.log(tr.name.slice(0, 37).padEnd(38), tr.side,
      `(${tr.x0},${tr.z0})`.padEnd(11), `(${tr.px},${tr.pz})`.padEnd(11),
      tr.path.toFixed(1).padStart(6), net.toFixed(1).padStart(5),
      (tr.path / Math.max(net, 0.01)).toFixed(1).padStart(6),
      (tr.headRot * 180 / Math.PI).toFixed(0).padStart(6) + 'deg',
      tr.maxStep.toFixed(1).padStart(6));
  }
  const idleSide = mode === 'a' ? 'a' : null;
  const worst = track.filter(t => !idleSide || t.side === idleSide)
    .sort((p, q) => q.path - p.path)[0];
  if (worst) console.log(`worst${idleSide ? ' player' : ''}: ${worst.name} path=${worst.path.toFixed(1)}m trail(5s)=` +
    worst.trail.filter((_, i) => i % 5 === 0).map(p => `(${p[0]},${p[1]})`).join(' '));
}
console.log('errors:', errors.length ? errors : 'none');
await browser.close(); fwd.kill(); server.close();
