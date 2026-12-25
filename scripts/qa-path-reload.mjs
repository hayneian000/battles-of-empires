#!/usr/bin/env node
// Lane D proof (path-reload, Dec 24 2026): three deterministic close
// clips from the real dist build -
//  1. reload-musket: line infantry full musket reload drill
//     (forceVolley starts the real timer, simulate(dt) steps it,
//     snapshotPng frames at named seconds into the timer).
//  2. square-close: line infantry in square, enemy cavalry closing.
//  3. earthworks-gap: deployment-dug earthworks, artillery ordered
//     across the line - pathInfo probe asserts the routed path bends
//     around a work end / through the gap instead of climbing the
//     parapet (lane D pather), frames show the guns marching it.
// Env: SCENES_ONLY=reload-musket,square-close,earthworks-gap subset.
// Frames -> ffmpeg H.264 mp4 + contact sheet per scene; ffprobe
// metadata recorded in results.json. Harness pattern:
// qa-reload-animation.mjs (playwright-core + browser-fix WebGL
// policy, example.com route interception, rAF throttled, JPEG
// snapshot patch). Run: npm run build && QA_PORT=4293 \
//   QA_OUT=~/workspace/empire-qa-artifacts/path-reload \
//   node scripts/qa-path-reload.mjs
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
const OUT = process.env.QA_OUT
  ? path.resolve(process.env.QA_OUT.replace(/^~/, process.env.HOME))
  : path.join(ROOT, 'docs', 'qa', 'screenshots', 'path-reload');
const PORT = Number(process.env.QA_PORT || 4293);
mkdirSync(OUT, { recursive: true });
if (!existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/index.html missing - run `npm run build` first');
  process.exit(2);
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const errors = [];
const checks = [];
const check = (name, ok, detail = '') => {
  checks.push({ name, ok: !!ok, detail: String(detail) });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${detail}`);
};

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
const ctx = await browser.newContext({ viewport: { width: 640, height: 400 } });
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

async function snap(id, label) {
  const data = await page.evaluate(() => window.__game.snapshotPng());
  const file = `${id}-${label}.jpg`;
  writeFileSync(path.join(OUT, file), Buffer.from(data.split(',')[1], 'base64'));
  console.log(`  frame ${file}`);
  return file;
}
const scenes = [];
const ONLY = process.env.SCENES_ONLY
  ? process.env.SCENES_ONLY.split(',').map(x => x.trim()) : null;
const want = id => !ONLY || ONLY.includes(id);
function finishScene(id, frames, extra = {}) {
  const list = path.join(OUT, `${id}-frames.txt`);
  writeFileSync(list, frames.map(f => `file '${f}'`).join('\n'));
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list,
    '-filter_complex', `tile=${Math.ceil(frames.length / 2)}x2:margin=4:padding=4`,
    '-frames:v', '1', path.join(OUT, `${id}-sheet.jpg`)]);
  const clipList = path.join(OUT, `${id}-clip.txt`);
  writeFileSync(clipList, frames.map(f => `file '${f}'\nduration 0.5`).join('\n')
    + `\nfile '${frames[frames.length - 1]}'`);
  const mp4 = path.join(OUT, `${id}.mp4`);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', clipList,
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-vf', 'scale=640:400', mp4]);
  const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error',
    '-select_streams', 'v:0', '-count_frames',
    '-show_entries', 'stream=codec_name,width,height,nb_read_frames,r_frame_rate',
    '-show_entries', 'format=duration,size', '-of', 'json', mp4], { encoding: 'utf8' }));
  const stream = probe.streams?.[0] || {};
  const clip = {
    file: `${id}.mp4`, sheet: `${id}-sheet.jpg`, frames,
    codec: stream.codec_name, width: stream.width, height: stream.height,
    nbFrames: Number(stream.nb_read_frames || 0),
    durationS: Number(probe.format?.duration || 0),
    sizeBytes: Number(probe.format?.size || 0),
  };
  check(`${id} clip ffprobe`, clip.codec === 'h264' && clip.width === 640
    && clip.height === 400 && clip.nbFrames >= frames.length - 1
    && clip.durationS > 0, JSON.stringify(clip));
  scenes.push({ id, ...extra, clip });
}

// ---------------------------------------------------------- 1. reload
if (want('reload-musket')) {
  console.log('scene reload-musket');
  await page.evaluate(async () => {
    await window.__game.startScenario('custom', 'a');
    window.__game.setPaused(true);
  });
  await sleep(500);
  const setup = await page.evaluate(() => {
    const info = window.__game.formationInfo();
    const a = info.filter(u => u.side === 'a'), b = info.filter(u => u.side === 'b');
    const si = a.findIndex(u => /Line Infantry/.test(u.name));
    const shooter = a[si];
    a.forEach((u, i) => { if (i !== si) window.__game.debugTeleport(i, -280 + (i % 4) * 28, 260 + Math.floor(i / 4) * 28, 'a'); });
    b.forEach((u, i) => window.__game.debugTeleport(i,
      i === 0 ? shooter.x : 280 - (i % 4) * 28,
      i === 0 ? shooter.z - 70 : -260 - Math.floor(i / 4) * 28, 'b'));
    const fired = window.__game.forceVolley().fired;
    window.__game.debugTeleport(0, 280, -280, 'b');
    return { name: shooter.name, x: shooter.x, z: shooter.z, fired, formation: shooter.formation };
  });
  console.log('  shooter', JSON.stringify(setup));
  check('reload volley fired (real timer started)', setup.fired > 0, JSON.stringify(setup));
  await page.evaluate(([x, z]) => window.__game.setCameraView(x, z, 20, .38, 2.55),
    [setup.x, setup.z]);
  const frames = [];
  let t = 0;
  for (const ft of [0.2, 2, 5, 8, 11, 14, 17, 20, 23, 25]) {
    await page.evaluate(dt => window.__game.simulate(dt), ft - t);
    t = ft;
    frames.push(await snap('reload-musket', `t${String(ft).replace('.', '_')}s`));
  }
  finishScene('reload-musket', frames, { setup, frameTimesS: [0.2, 2, 5, 8, 11, 14, 17, 20, 23, 25] });
}

// ---------------------------------------------------------- 2. square
if (want('square-close')) {
  console.log('scene square-close');
  await page.evaluate(async () => {
    await window.__game.startScenario('custom', 'a');
    window.__game.setPaused(true);
  });
  await sleep(500);
  const setup = await page.evaluate(() => {
    const info = window.__game.formationInfo();
    const a = info.filter(u => u.side === 'a'), b = info.filter(u => u.side === 'b');
    const si = a.findIndex(u => /Line Infantry/.test(u.name));
    const ci = b.findIndex(u => /Cavalry/.test(u.name));
    const sq = window.__game.debugSetFormation(si, 'square', 'a');
    const unit = a[si];
    a.forEach((u, i) => { if (i !== si) window.__game.debugTeleport(i, -280 + (i % 4) * 28, 260 + Math.floor(i / 4) * 28, 'a'); });
    b.forEach((u, i) => window.__game.debugTeleport(i,
      i === ci ? unit.x + 18 : 280 - (i % 4) * 28,
      i === ci ? unit.z - 62 : -260 - Math.floor(i / 4) * 28, 'b'));
    window.__game.debugOrder(ci, unit.x, unit.z, 'b');
    return { sq, cav: b[ci]?.name, x: unit.x, z: unit.z };
  });
  console.log('  square', JSON.stringify(setup));
  check('square formation set', setup.sq?.formation === 'square', JSON.stringify(setup.sq));
  await page.evaluate(([x, z]) => window.__game.setCameraView(x, z - 12, 36, .45, 2.8),
    [setup.x, setup.z]);
  const frames = [];
  for (let i = 0; i < 5; i++) {
    await page.evaluate(() => window.__game.simulate(2));
    frames.push(await snap('square-close', `t${(i + 1) * 2}s`));
  }
  finishScene('square-close', frames, { setup });
}

// ------------------------------------------------- 3. earthworks gap
if (want('earthworks-gap')) {
  console.log('scene earthworks-gap');
  const setup = await page.evaluate(async () => {
    const s = await window.__game.startDeployment('custom', 'a', 7);
    const dig1 = window.__game.deployDig(1, 'earthwork');
    const dig2 = window.__game.deployDig(2, 'earthwork');
    const info = window.__game.deploymentInfo();
    const fin = window.__game.finishDeployment();
    // Pen everyone except the two line regiments behind the works
    // and the battery, so the guns march undisturbed and the sim
    // stays cheap under VM contention (full-army AI pathing made
    // simulate() frames take minutes at load ~95, Dec 24 2026).
    const st = window.__game.getState();
    st.units.filter(u => u.side === 'b').forEach((u, i) =>
      window.__game.debugTeleport(i, 280 - (i % 4) * 28, -260 - Math.floor(i / 4) * 28, 'b'));
    st.units.filter(u => u.side === 'a').forEach((u, i) => {
      if (![1, 2, 10].includes(i))
        window.__game.debugTeleport(i, -280 + (i % 4) * 28, 260 + Math.floor(i / 4) * 28, 'a');
    });
    window.__game.debugOrder(10, -34, 35, 'a'); // artillery across the line
    window.__game.simulate(1);
    const path = window.__game.pathInfo(10, 'a');
    return { phase: s.phase, dig1: dig1.ok, dig2: dig2.ok,
      works: info.works, finPhase: fin.phase, path };
  });
  console.log('  earthworks', JSON.stringify(setup));
  check('two earthworks dug in deployment', setup.dig1 && setup.dig2
    && setup.works.length === 2, JSON.stringify(setup.works));
  check('battle started after deployment', setup.finPhase === 'battle', setup.finPhase);
  const p = setup.path?.path;
  check('artillery route resolved (not provisional)', !!p && !p.provisional,
    JSON.stringify(p));
  // Guns at x=-34, works span -38..-14 and 14..38: the cheap way
  // across is around the left work's end (or the centre gap), never
  // straight over the parapet (full climb = ~8.6 worksMetres).
  check('artillery routes around work end/gap, not over earthwork',
    !!p && p.worksMetres < 5
      && p.points.some(pt => pt.x < -40 || pt.x > -14),
    `worksM=${p?.worksMetres} reason="${p?.reason}" pts=${JSON.stringify(p?.points)}`);
  await page.evaluate(() => window.__game.setCameraView(-6, 78, 58, .5, 2.9));
  const frames = [await snap('earthworks-gap', 't0s')];
  for (let i = 0; i < 3; i++) {
    await page.evaluate(() => window.__game.simulate(4));
    frames.push(await snap('earthworks-gap', `t${(i + 1) * 4}s`));
  }
  const after = await page.evaluate(() => window.__game.pathInfo(10, 'a'));
  console.log('  artillery after march', JSON.stringify(after));
  finishScene('earthworks-gap', frames, { setup, after });
}

writeFileSync(path.join(OUT, 'results.json'),
  JSON.stringify({ scenes, checks, errors }, null, 2));
console.log('done, errors:', errors.length, 'checks failed:',
  checks.filter(c => !c.ok).length, 'out:', OUT);
await browser.close();
fwd.kill();
server.close();
if (errors.length || checks.some(c => !c.ok)) process.exit(1);
