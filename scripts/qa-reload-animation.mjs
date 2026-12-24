#!/usr/bin/env node
// Reload-animation proof (Lane H, Dec 23 2026): close frame sequences of
// handgunners (Vaslui), line infantry muskets (custom 1700s, front rank
// kneeling) and longbowmen (Agincourt) through one full reload cycle,
// plus a handgunner clip. Deterministic capture: forceVolley starts the
// real reload timer, simulate(dt) advances it, snapshotPng grabs the
// frame - so frame times are seconds into the actual timer, and the
// drill phases must land where docs/qa/reload-animation.md says.
// Harness pattern: qa-proof-clips.mjs (playwright-core + browser-fix
// WebGL policy, example.com route interception, rAF throttled, JPEG
// snapshot patch). Run: npm run build && QA_PORT=4291 node scripts/qa-reload-animation.mjs
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const OUT = path.join(ROOT, 'docs', 'qa', 'screenshots', 'reload-animation');
const PORT = Number(process.env.QA_PORT || 4291);
mkdirSync(OUT, { recursive: true });
if (!existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/index.html missing - run `npm run build` first');
  process.exit(2);
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const errors = [];

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  let rel = decodeURIComponent(u.pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const f = path.join(DIST, rel);
  if (f.startsWith(DIST) && existsSync(f) && f.startsWith(DIST)) {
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
const ctx = await browser.newContext({ viewport: { width: 800, height: 500 } });
const page = await ctx.newPage();
page.setDefaultTimeout(300000);
page.on('pageerror', e => { errors.push(e.message); console.log('PAGEERROR: ' + e.message); });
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
for (let i = 0; i < 180; i++) {
  if (await page.evaluate(() => !!(window.__game && window.__game.listScenarios)).catch(() => false)) break;
  await sleep(2000);
}
await page.evaluate(() => {
  window.requestAnimationFrame = cb => setTimeout(() => cb(performance.now()), 600000);
  const orig = HTMLCanvasElement.prototype.toDataURL;
  HTMLCanvasElement.prototype.toDataURL = function (type, quality) {
    if (type === 'image/png') return orig.call(this, 'image/jpeg', 0.85);
    return orig.call(this, type, quality);
  };
});

const results = [];
async function scene(id, scenario, shooterRe, enemyDist, frameTimes, camDist) {
  console.log(`scene ${id}: ${scenario}`);
  await page.evaluate(async (sc) => {
    await window.__game.startScenario(sc, 'a');
    window.__game.setPaused(true);
  }, scenario);
  await sleep(500);
  const setup = await page.evaluate(([reSrc, dist]) => {
    const re = new RegExp(reSrc);
    const info = window.__game.formationInfo();
    const a = info.filter(u => u.side === 'a'), b = info.filter(u => u.side === 'b');
    const si = a.findIndex(u => re.test(u.name));
    const shooter = a[si];
    // pen everyone else far away; one enemy in volley range to the north
    a.forEach((u, i) => { if (i !== si) window.__game.debugTeleport(i, -280 + (i % 4) * 28, 260 + Math.floor(i / 4) * 28, 'a'); });
    b.forEach((u, i) => window.__game.debugTeleport(i, i === 0 ? shooter.x : 280 - (i % 4) * 28,
      i === 0 ? shooter.z - dist : -260 - Math.floor(i / 4) * 28, 'b'));
    const fired = window.__game.forceVolley().fired;
    // enemy leaves: the drill runs undisturbed for the whole timer
    window.__game.debugTeleport(0, 280, -280, 'b');
    return { name: shooter.name, x: shooter.x, z: shooter.z, fired, formation: shooter.formation };
  }, [shooterRe.source, enemyDist]);
  console.log('  shooter', JSON.stringify(setup));
  await page.evaluate(([x, z, d]) => window.__game.setCameraView(x, z, d, .38, 2.55), [setup.x, setup.z, camDist]);
  let t = 0;
  const frames = [];
  for (const ft of frameTimes) {
    if (ft > t) await page.evaluate(dt => window.__game.simulate(dt), ft - t);
    t = ft;
    const data = await page.evaluate(() => window.__game.snapshotPng());
    const file = `${id}-t${String(ft).replace('.', '_')}s.jpg`;
    writeFileSync(path.join(OUT, file), Buffer.from(data.split(',')[1], 'base64'));
    frames.push(file);
    console.log(`  frame t=${ft}s ${file}`);
  }
  results.push({ id, scenario, ...setup, frames });
  return frames;
}

const handFrames = await scene('handgunners', 'vaslui', /Handgunners/, 55,
  [0.2, 3, 8, 13, 18, 23, 28, 33], 20);
await scene('musket', 'custom', /Line Infantry|Grenadiers/, 70,
  [0.2, 2, 5, 9, 13, 18, 22, 25], 20);
await scene('longbow', 'agincourt', /Longbowmen/, 90,
  [0.2, 1.2, 2.4, 3.6, 4.8], 20);

// contact sheets + handgunner clip from the captured frames
for (const r of results) {
  const list = path.join(OUT, `${r.id}-frames.txt`);
  writeFileSync(list, r.frames.map(f => `file '${f}'`).join('\n'));
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list,
    '-filter_complex', `tile=${Math.ceil(r.frames.length / 2)}x2:margin=4:padding=4`,
    '-frames:v', '1', path.join(OUT, `${r.id}-sheet.jpg`)]);
}
const clipList = path.join(OUT, 'handgunners-clip.txt');
writeFileSync(clipList, handFrames.map(f => `file '${f}'\nduration 0.5`).join('\n') +
  `\nfile '${handFrames[handFrames.length - 1]}'`);
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', clipList,
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-vf', 'scale=800:500',
  path.join(OUT, 'handgunners-reload.mp4')]);
writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ results, errors }, null, 2));
console.log('done, errors:', errors.length, 'frames in', OUT);
await browser.close();
fwd.kill();
server.close();
