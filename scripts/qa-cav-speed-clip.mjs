#!/usr/bin/env node
// Lane N cav-speed proof clip: heavy cavalry gallop approach + charge
// impact vs sword line (charge-lab cell heavy-vs-sword-3r), captured
// in ONE page.evaluate (step + snapshot in-page) so parallel-lane VM
// load cannot starve it via CDP round-trips. Writes mp4 + contact
// strip + timing JSON to docs/qa/cav-speed/.
// Usage: npm run build && QA_PORT=4399 node scripts/qa-cav-speed-clip.mjs
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import http from 'node:http'; import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const OUT = path.join(ROOT, 'docs/qa/cav-speed');
const PORT = Number(process.env.QA_PORT || 4399);
mkdirSync(OUT, { recursive: true });
if (!existsSync(path.join(DIST, 'index.html'))) { console.error('build first'); process.exit(2); }
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png' };
const server = http.createServer((req, res) => { const u = new URL(req.url, 'http://x'); let rel = decodeURIComponent(u.pathname); if (rel.endsWith('/')) rel += 'index.html'; const f = path.join(DIST, rel); if (f.startsWith(DIST) && existsSync(f)) { res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(readFileSync(f)); } else { res.writeHead(404); res.end('nf'); } });
await new Promise(r => server.listen(PORT, '127.0.0.1', r));
const fwd = spawn('node', ['forwarder.mjs'], { cwd: '/home/hatch/workspace/browser-fix', stdio: 'ignore' });
await new Promise(r => setTimeout(r, 700));
const policy = '/home/hatch/workspace/browser-fix/policy.txt';
const sha = createHash('sha256').update(readFileSync(policy)).digest('hex');
const browser = await chromium.launch({ executablePath: '/opt/meta-chromium/chrome', args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--ignore-certificate-errors', '--proxy-server=http://127.0.0.1:18080', `--hatch-webgl-allowed-domains-file=${policy}`, `--hatch-webgl-allowed-domains-sha256=${sha}`] });
const ctx = await browser.newContext({ viewport: { width: 480, height: 300 } });
await ctx.addInitScript(() => { window.requestAnimationFrame = cb => setTimeout(() => cb(performance.now()), 600000); });
const page = await ctx.newPage(); page.setDefaultTimeout(900000);
const errors = []; page.on('pageerror', e => errors.push(e.message));
await page.route('**/*', async route => { const u = new URL(route.request().url()); if (u.hostname === 'example.com') { try { const body = await new Promise((resolve, reject) => { http.get({ host: '127.0.0.1', port: PORT, path: u.pathname + u.search, headers: route.request().headers() }, r => { const c = []; r.on('data', d => c.push(d)); r.on('end', () => resolve({ status: r.statusCode, headers: { 'content-type': r.headers['content-type'] }, body: Buffer.concat(c) })); }).on('error', reject); }); await route.fulfill(body); } catch { await route.abort().catch(() => {}); } } else await route.continue().catch(() => {}); });
console.log('goto', new Date().toISOString());
await page.goto('https://example.com/?quality=low', { waitUntil: 'commit', timeout: 900000 });
for (let i = 0; i < 600; i++) { if (await page.evaluate(() => !!window.__game?.startChargeLab).catch(() => false)) break; await new Promise(r => setTimeout(r, 1000)); }
console.log('game ready', new Date().toISOString());
await page.evaluate(() => { window.requestAnimationFrame = cb => setTimeout(() => cb(performance.now()), 600000);
  const orig = HTMLCanvasElement.prototype.toDataURL; HTMLCanvasElement.prototype.toDataURL = function (t, q) { return t === 'image/png' ? orig.call(this, 'image/jpeg', 0.85) : orig.call(this, t, q); }; });

// One evaluate: start, step 26 sim-s at 0.25, snapshot every 1 sim-s.
const out = await page.evaluate(async () => {
  const cell = { id: 'heavy-vs-sword-3r', attacker: 'frenchKnight1346', defender: 'ladderTeam',
    attackerMen: 60, defenderMen: 120, defenderRanks: 3, defenderMorale: 88,
    defenderFireAtWill: false, seconds: 45, seed: 11 };
  let s = await window.__game.startChargeLab(cell);
  const frames = [], samples = [];
  const snap = (s) => { window.__game.chargeLabCam((s.attacker.x + s.defender.x) / 2,
    (s.attacker.z + s.defender.z) / 2, 54, 0.52, Math.PI / 2);
    frames.push(window.__game.chargeLabSnapshot()); };
  const rec = (s) => samples.push({ t: +s.t.toFixed(2), v: +s.attacker.speedNow.toFixed(2),
    gap: +Math.hypot(s.attacker.x - s.defender.x, s.attacker.z - s.defender.z).toFixed(1),
    atkMen: s.attacker.men, defMen: s.defender.men, charges: s.charges,
    gait: s.attacker.gait, defMorale: Math.round(s.defender.morale),
    lastCharge: s.attacker.lastCharge });
  rec(s); snap(s);
  for (let i = 1; i <= 88; i++) {
    s = window.__game.chargeLabStep(0.25);
    if (i % 2 === 0) rec(s);
    if (i % 8 === 0) snap(s); // frame every 2 sim-s: ReadPixels stalls under lane load
    if (s.winner && s.t > 20) break;
  }
  return { frames, samples };
});
console.log('captured', out.frames.length, 'frames', out.samples.length, 'samples; errors', errors.length);
const framesDir = path.join(OUT, 'frames');
rmSync(framesDir, { recursive: true, force: true }); mkdirSync(framesDir, { recursive: true });
out.frames.forEach((d, i) => writeFileSync(path.join(framesDir, `f${String(i).padStart(4, '0')}.jpg`),
  Buffer.from(d.split(',')[1], 'base64')));
const mp4 = path.join(OUT, 'heavy-vs-sword-3r.mp4');
execFileSync('ffmpeg', ['-y', '-framerate', '4', '-i', path.join(framesDir, 'f%04d.jpg'),
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '23', mp4], { stdio: 'ignore' });
execFileSync('ffmpeg', ['-y', '-i', mp4, '-vf',
  "select='eq(n\\,2)+eq(n\\,8)+eq(n\\,14)+eq(n\\,20)',tile=4x1",
  '-frames:v', '1', path.join(OUT, 'heavy-vs-sword-3r-contact.jpg')], { stdio: 'ignore' });
const peak = Math.max(...out.samples.map(s => s.v));
const contact = out.samples.find(s => s.charges > 0);
const timing = { cell: 'heavy-vs-sword-3r', seed: 11, peakSpeedNow: peak,
  contactT: contact?.t ?? null, speedAtContact: contact?.v ?? null,
  samples: out.samples, errors };
writeFileSync(path.join(OUT, 'timing.json'), JSON.stringify(timing, null, 1));
console.log(`peak=${peak} contactT=${timing.contactT} speedAtContact=${timing.speedAtContact}`);
console.log('video', mp4);
await browser.close(); server.close(); fwd.kill();
