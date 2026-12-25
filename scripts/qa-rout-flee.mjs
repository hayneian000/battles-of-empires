#!/usr/bin/env node
// Rout/flee clip proof (lane K, Dec 24 2026): Hastings side a deploys
// NORTH; the old hardcoded exit sent its routers south through the
// Normans to rally at their rear and sit aiming. This stages a
// shattered Saxon archer unit (missile - the aiming read) and a
// non-shattered shieldwall fyrd, then steps the sim in 3s chunks,
// capturing a frame per chunk and asserting from getState():
//   - z strictly decreases (flee north to the OWN edge)
//   - no idle window: >5m displacement per 6s until escaped
//   - both end 'escaped' (despawn at edge), never rally/idle/aim
// Frames encode to docs/qa/videos/rout-flee.mp4 + contact strip
// (gitignored, qa-proof-clips pattern: snapshotPng with JPEG patch,
// deterministic sim steps, ffmpeg H.264).
// Run: npm run build && QA_PORT=4291 node scripts/qa-rout-flee.mjs
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const VIDEOS = path.join(ROOT, 'docs', 'qa', 'videos');
const FRAMES = path.join(VIDEOS, 'rout-flee-frames');
const PORT = Number(process.env.QA_PORT || 4291);
mkdirSync(FRAMES, { recursive: true });
if (!existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/index.html missing - run `npm run build` first');
  process.exit(2);
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const t0 = Date.now();
const elapsed = () => `${((Date.now() - t0) / 1000).toFixed(0)}s`;
let failures = 0;
function check(name, ok, detail = '') {
  if (!ok) failures++;
  console.log(`[${elapsed()}] [${ok ? 'PASS' : 'FAIL'}] ${name} - ${detail}`);
}

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  let rel = decodeURIComponent(u.pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const f = path.join(DIST, rel);
  if (f.startsWith(DIST) && existsSync(f)) {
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
try {
  const ctx = await browser.newContext({ viewport: { width: 480, height: 300 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(300000);
  page.on('pageerror', e => { errors.push(e.message); console.log('PAGEERROR', e.message); });
  await page.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.hostname === 'example.com') {
      try {
        const body = await new Promise((resolve, reject) => {
          http.get({ host: '127.0.0.1', port: PORT, path: u.pathname + u.search,
            headers: route.request().headers() }, r => {
            const c = []; r.on('data', d => c.push(d));
            r.on('end', () => resolve({ status: r.statusCode,
              headers: { 'content-type': r.headers['content-type'] },
              body: Buffer.concat(c) }));
          }).on('error', reject);
        });
        await route.fulfill(body);
      } catch { await route.abort().catch(() => {}); }
    } else await route.continue().catch(() => {});
  });
  await page.goto('https://example.com/?test&quality=low', { waitUntil: 'commit', timeout: 180000 });
  for (let i = 0; i < 120; i++) {
    if (await page.evaluate(() => !!window.__game?.getState).catch(() => false)) break;
    await sleep(1500);
  }
  // JPEG-encode patch (qa-proof-clips: PNG encode is ~100x slower here)
  await page.evaluate(() => {
    const orig = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL = function (type, q) {
      return orig.call(this, 'image/jpeg', 0.85);
    };
  });
  const setup = await page.evaluate(async () => {
    const g = window.__game;
    await g.startScenario('hastings', 'a', 1234);
    g.setPaused(true);
    const st = g.getState();
    const mine = st.units.filter(u => u.side === 'a');
    const archerIdx = mine.findIndex(u => /Archer/.test(u.name));
    const fyrdIdx = mine.findIndex(u => /Fyrd \(west\)/.test(u.name));
    const a = g.debugRout(archerIdx, 'a', true);   // shattered missile
    const f = g.debugRout(fyrdIdx, 'a', false);    // shieldwall, far from Harold
    const after = g.getState();
    return { a, f, archerIdx, fyrdIdx,
      units: after.units.filter(u => u.side === 'a')
        .map(u => ({ name: u.name, state: u.state, x: u.x, z: u.z, shattered: u.shattered })) };
  });
  console.log('setup', JSON.stringify(setup));
  const tracked = [setup.a, setup.f];
  // One evaluate for the whole run: per-chunk Playwright roundtrips
  // starve under parallel-lane load (each chunk took tens of minutes
  // wall-clock Dec 24); sim+snapshot inside the page is the same work
  // without the gaps.
  const samples = await page.evaluate((names) => {
    const g = window.__game;
    const out = [];
    for (let chunk = 0; chunk < 13; chunk++) {
      const st = g.simulate(3);
      const us = names.map(n => st.units.find(u => u.name === n));
      const focus = us[0];
      g.setCamera(focus.x, focus.z + 18, 105);
      out.push({ t: st.battleTime, winner: st.winner,
        units: us.map(u => ({ name: u.name, state: u.state, x: u.x, z: u.z,
          shattered: u.shattered, men: u.men })),
        png: g.snapshotPng() });
      if (us.every(u => u.state === 'escaped')) break;
      if (st.winner) break;
    }
    return out;
  }, tracked);
  let frame = 0;
  for (const snap of samples) {
    writeFileSync(path.join(FRAMES, `f${String(frame++).padStart(3, '0')}.jpg`),
      Buffer.from(snap.png.split(',')[1], 'base64'));
    console.log(`t=${snap.t}`, JSON.stringify(snap.units));
  }
  for (let k = 0; k < tracked.length; k++) {
    const seq = samples.map(s => s.units[k]);
    const live = seq.filter(u => u.state !== 'escaped');
    check(`${tracked[k]} flees north (own edge)`,
      live.every((u, i) => i === 0 || u.z <= live[i - 1].z + 1)
        && seq.at(-1).z < -150,
      `z ${seq[0].z} -> ${seq.at(-1).z}`);
    check(`${tracked[k]} never rallies/idles (routing -> escaped only)`,
      seq.every(u => u.state === 'routing' || u.state === 'escaped'),
      seq.map(u => u.state).join(','));
    let idleWindows = 0;
    for (let i = 0; i + 2 < seq.length; i++) {
      if (seq[i + 2].state === 'escaped') continue;
      const d = Math.hypot(seq[i + 2].x - seq[i].x, seq[i + 2].z - seq[i].z);
      if (d <= 5) idleWindows++;
    }
    check(`${tracked[k]} no idle 6s window`, idleWindows === 0,
      `${idleWindows} idle windows`);
    check(`${tracked[k]} despawns escaped at edge`,
      seq.at(-1).state === 'escaped', `final ${seq.at(-1).state} z=${seq.at(-1).z}`);
  }
  check('no page errors', errors.length === 0, errors.join('; '));
  // Encode clip + contact strip
  const mp4 = path.join(VIDEOS, 'rout-flee.mp4');
  execFileSync('ffmpeg', ['-y', '-framerate', '2', '-i',
    path.join(FRAMES, 'f%03d.jpg'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
    '-vf', 'scale=480:300', mp4], { stdio: 'ignore' });
  const picks = [0, Math.floor(frame / 2), frame - 1]
    .map(i => path.join(FRAMES, `f${String(i).padStart(3, '0')}.jpg`));
  execFileSync('ffmpeg', ['-y', '-i', picks[0], '-i', picks[1], '-i', picks[2],
    '-filter_complex', '[0][1][2]hstack=inputs=3',
    path.join(VIDEOS, 'rout-flee-contact.jpg')], { stdio: 'ignore' });
  console.log(`clip ${mp4} frames=${frame}`);
  if (!process.env.CLIPS_KEEP_FRAMES) rmSync(FRAMES, { recursive: true, force: true });
} finally {
  await browser.close().catch(() => {});
  fwd.kill();
  server.close();
}
console.log(failures ? `FAILURES ${failures}` : 'ALL PASS');
process.exit(failures ? 1 : 0);
