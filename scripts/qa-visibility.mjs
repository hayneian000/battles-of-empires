#!/usr/bin/env node
// Visibility-hysteresis QA (Plevna flicker, Ian video Dec 23 2026).
// Seeded live Plevna, player view (side a): assault ordered at both
// redoubts, enemy visibility sampled every 0.25 sim-s (the 4Hz
// unitVisible cache cadence) for 150 sim-s. Counts per-unit visible
// transitions, visible-run lengths, hidden gaps, ghost samples and
// firing-step/ducked samples for the garrisons; captures proof stills
// + a deterministic frame-stepped clip at Grivita 1; then an observer
// (AI-vs-AI) run asserting all-visible, and take-control asserting the
// enemy army does not blink out.
//
// Run:  npm run build && QA_PORT=4291 node scripts/qa-visibility.mjs
// Env:  QA_PORT=4291        local static-server port (unique per lane)
//       VIS_SECONDS=150     player-view sim seconds
//       VIS_SEED=1877       battle seed
//       VIS_SHOTS=0         skip stills/clip (data only)
//       VIS_OBSERVER=0      skip observer + take-control checks
//       VIS_OUT=path        results JSON (default docs/qa/qa-visibility-results.json)
//       VIS_BASELINE_TOTAL=n  fail if total transitions exceed n/3
//                             (before/after comparison runs)
//
// Output: docs/qa/screenshots/visibility-*.jpg,
// docs/qa/videos/visibility-plevna.mp4 + contact strip (both
// gitignored), results JSON (gitignored). Harness: qa-proof-clips
// pattern (playwright-core + browser-fix WebGL policy, example.com
// route interception from dist/, rAF throttled, snapshotPng JPEG patch).
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const SHOTS = path.join(ROOT, 'docs', 'qa', 'screenshots');
const VIDEOS = path.join(ROOT, 'docs', 'qa', 'videos');
const PORT = Number(process.env.QA_PORT || 4291);
const SECONDS = Number(process.env.VIS_SECONDS || 150);
const SEED = Number(process.env.VIS_SEED || 1877);
const DO_SHOTS = process.env.VIS_SHOTS !== '0';
const DO_OBSERVER = process.env.VIS_OBSERVER !== '0';
const OUT = process.env.VIS_OUT || path.join(ROOT, 'docs', 'qa', 'qa-visibility-results.json');
const BASELINE = Number(process.env.VIS_BASELINE_TOTAL || 0);
mkdirSync(SHOTS, { recursive: true });
mkdirSync(VIDEOS, { recursive: true });
if (!existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/index.html missing - run `npm run build` first');
  process.exit(2);
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const t0 = Date.now();
const elapsed = () => `${((Date.now() - t0) / 1000).toFixed(0)}s`;
const checks = [], errors = [];
function check(name, ok, detail = '') {
  checks.push({ name, ok: !!ok, detail: String(detail) });
  console.log(`[${elapsed()}] [${ok ? 'PASS' : 'FAIL'}] ${name}${detail ? ' - ' + detail : ''}`);
  return !!ok;
}

// ------------------------------------------------------------------ server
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
const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
page.setDefaultTimeout(600000);
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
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
for (let i = 0; i < 180 && !ready; i++) {
  ready = await page.evaluate(() => !!(window.__game && window.__game.listScenarios)).catch(() => false);
  if (!ready) await sleep(2000);
}
check('page loads, window.__game ready', ready);
if (!ready) { await browser.close(); server.close(); fwd.kill(); process.exit(1); }
await page.evaluate(() => {
  window.requestAnimationFrame = cb => setTimeout(() => cb(performance.now()), 600000);
  const orig = HTMLCanvasElement.prototype.toDataURL;
  HTMLCanvasElement.prototype.toDataURL = function (type, quality) {
    if (type === 'image/png') return orig.call(this, 'image/jpeg', 0.88);
    return orig.call(this, type, quality);
  };
});
await sleep(800);

async function shoot(label, x, z, distM = 130) {
  if (!DO_SHOTS) return null;
  const dataUrl = await page.evaluate(([cx, cz, d]) => {
    window.__game.setCamera(cx, cz, d);
    return window.__game.snapshotPng();
  }, [x, z, distM]);
  const buf = Buffer.from(dataUrl.split(',')[1], 'base64');
  const file = path.join(SHOTS, `visibility-${label}.jpg`);
  writeFileSync(file, buf);
  console.log(`[${elapsed()}] shot ${label}: ${buf.length}B`);
  return path.relative(ROOT, file);
}

// Staged ghost proof (VIS_ONLY_GHOST=1 runs only this): spot the
// Grivita 1 centre garrison, order it to hold fire
// (debugSetFireAtWill; the HUD only inspects enemy units) so it ducks
// behind the parapet, then sample until it leaves visible for the
// last-known ghost: men/banner hide, fading ring at the frozen spot.
// In the seeded assault above the rifle garrisons stay on the step in
// continuous fire and never ghost (ghostSamples=0), so the ghost
// render path needs this staged proof.
async function ghostProof() {
  await page.evaluate(seed => window.__game.startScenario('plevna', 'a', seed), SEED);
  await page.evaluate(() => window.__game.simulateSampled(20, 0.25, { quiet: true }));
  const before = await page.evaluate(() => {
    const st = window.__game.getState();
    const foe = st.units.filter(u => u.side === 'b' && u.state !== 'destroyed');
    const i = foe.findIndex(u => u.name === 'Grivița 1 garrison' && u.x === -40);
    window.__game.selectUnitAny(i, 'b');
    return { i, unit: foe[i], selected: window.__game.selectedNames() };
  });
  console.log(`[${elapsed()}] ghost stage: ${before.unit.name} #${before.unit.id} ` +
    `at (${before.unit.x},${before.unit.z}) visible=${before.unit.visible} step=${before.unit.onFiringStep}`);
  check('ghost stage: garrison spotted on firing step',
    before.unit.visible && before.unit.onFiringStep);
  const held = await page.evaluate(i =>
    window.__game.debugSetFireAtWill(i, false, 'b'), before.i);
  check('ghost stage: hold fire set on garrison',
    !!held && held.fireAtWill === false, JSON.stringify(held));
  const samples = await page.evaluate(() =>
    window.__game.simulateSampled(5, 0.25, { quiet: true }));
  const track = samples.map(s => {
    const u = s.units.find(u => u.id === before.unit.id);
    return { t: s.battleTime, visible: u.visible, ghost: u.ghost,
      ducked: u.ducked, step: u.onFiringStep, x: u.x, z: u.z };
  });
  for (const p of track.filter((q, i) => i % 4 === 0 || (q.ghost && !q.visible))) {
    console.log(`  t=${p.t} visible=${p.visible} ghost=${p.ghost ? p.ghost.alpha.toFixed(2) : '-'} ` +
      `ducked=${p.ducked} step=${p.step}`);
  }
  const ghosted = track.find(p => !p.visible && p.ghost);
  check('ducked garrison becomes last-known ghost (not visible, ring fading)',
    !!ghosted && ghosted.ducked,
    ghosted ? `alpha=${ghosted.ghost.alpha.toFixed(2)} at (${ghosted.ghost.x},${ghosted.ghost.z})` : 'never ghosted');
  let shot = null;
  if (ghosted) shot = await shoot('ghost-grivita1-ducked', -40, 78, 120);
  return { unit: before.unit.name, id: before.unit.id, track, shot };
}
if (process.env.VIS_ONLY_GHOST === '1') {
  const ghost = await ghostProof();
  writeFileSync(path.join(ROOT, 'docs', 'qa', 'qa-visibility-ghost-results.json'),
    JSON.stringify({ seed: SEED, ghost, checks, errors }, null, 2));
  await browser.close(); server.close(); fwd.kill();
  const failed = checks.filter(c => !c.ok);
  console.log(failed.length ? `FAIL ${failed.length}/${checks.length}` : `ALL ${checks.length} CHECKS PASS`);
  process.exit(failed.length ? 1 : 0);
}

// ------------------------------------------------------------- player view
const init = await page.evaluate(seed => window.__game.startScenario('plevna', 'a', seed), SEED);
console.log(`[${elapsed()}] plevna player view seed=${SEED} units=${init.units.length} ` +
  `men a/b=${init.playerMen}/${init.enemyMen}`);
for (const u of init.units.filter(u => u.side === 'b')) {
  console.log(`  enemy ${u.id} ${u.name} at (${u.x},${u.z}) men=${u.men} visible=${u.visible}`);
}
// Assault ordered at both redoubts (final flipped coords: Grivita 1
// (-40,88), Grivita 2 (62,40)): every side-a infantry unit by name.
const ordered = await page.evaluate(() => {
  const st = window.__game.getState();
  const mine = st.units.filter(u => u.side === 'a' && u.state !== 'destroyed');
  const out = [];
  mine.forEach((u, i) => {
    if (!/Division|Vânători|Russian/.test(u.name)) return;
    const tgt = u.x < 20 ? [-40, 88] : [62, 40];
    window.__game.debugOrder(i, tgt[0], tgt[1], 'a');
    out.push(`${u.name} (${u.x},${u.z}) -> (${tgt[0]},${tgt[1]})`);
  });
  return out;
});
console.log('assault orders:\n  ' + ordered.join('\n  '));

const SAMPLE = 0.25, CHUNK = 2;
const series = new Map(); // id -> {name, pts:[{t,visible,ghost,step,ducked,men,x,z}]}
let last = null, ghostShot = null;
const clipFrames = [];
const frameDir = path.join(VIDEOS, 'visibility-frames');
if (DO_SHOTS) { rmSync(frameDir, { recursive: true, force: true }); mkdirSync(frameDir, { recursive: true }); }
for (let t = 0; t < SECONDS; t += CHUNK) {
  const samples = await page.evaluate(([chunk, every]) =>
    window.__game.simulateSampled(chunk, every, { quiet: true }), [CHUNK, SAMPLE]);
  for (const s of samples) {
    last = s;
    for (const u of s.units.filter(u => u.side === 'b')) {
      if (!series.has(u.id)) series.set(u.id, { name: u.name, pts: [] });
      series.get(u.id).pts.push({
        t: s.battleTime, visible: !!u.visible,
        ghost: u.ghost ? +u.ghost.alpha.toFixed(2) : null,
        step: !!u.onFiringStep, ducked: !!u.ducked,
        men: u.men, x: u.x, z: u.z, state: u.state,
      });
    }
  }
  const now = t + CHUNK;
  if (DO_SHOTS && now >= 60 && now <= 110) {
    // Clip frames: Grivita 1 every 2 sim-s, t=60..110 (4x at 8fps).
    const dataUrl = await page.evaluate(() => {
      window.__game.setCamera(-40, 72, 150);
      return window.__game.snapshotPng();
    });
    const f = path.join(frameDir, `f${String(clipFrames.length).padStart(3, '0')}.jpg`);
    writeFileSync(f, Buffer.from(dataUrl.split(',')[1], 'base64'));
    clipFrames.push({ t: now, file: f });
  }
  if (DO_SHOTS && !ghostShot && last) {
    const g = last.units.find(u => u.side === 'b' && u.ghost && !u.visible);
    if (g) ghostShot = await shoot(`ghost-t${last.battleTime}-${g.name.replace(/\W+/g, '-')}`,
      g.ghost.x, g.ghost.z, 110);
  }
  if (now % 30 === 0) console.log(`[${elapsed()}] sim t=${now}/${SECONDS} men a/b=${last.playerMen}/${last.enemyMen} winner=${last.winner}`);
}
const stills = [];
if (DO_SHOTS) {
  stills.push(await shoot(`plevna-grivita1-t${last.battleTime}`, -40, 72, 150));
  stills.push(await shoot(`plevna-grivita2-t${last.battleTime}`, 62, 28, 150));
  if (ghostShot) stills.push(ghostShot);
}

// ---------------------------------------------------------------- analysis
function runsOf(pts) {
  // Visible runs + hidden gaps while alive; runs touching the first /
  // last sample or ending in death are censored (length is a floor).
  const alive = pts.filter(p => p.men > 0);
  const runs = [], gaps = [];
  let cur = null;
  alive.forEach((p, i) => {
    if (p.visible && !cur) cur = { start: i, censoredStart: i === 0 };
    if (!p.visible && cur) {
      runs.push({ len: (i - cur.start) * SAMPLE, censored: cur.censoredStart });
      cur = null;
    }
  });
  if (cur) runs.push({ len: (alive.length - cur.start) * SAMPLE, censored: true });
  let gap = null;
  alive.forEach((p, i) => {
    if (!p.visible && gap === null && i > 0 && alive[i - 1].visible) gap = i;
    if (p.visible && gap !== null) { gaps.push((i - gap) * SAMPLE); gap = null; }
  });
  return { runs, gaps };
}
const perUnit = [];
let totalTransitions = 0, maxTransitions = 0;
for (const [id, s] of series) {
  const alive = s.pts.filter(p => p.men > 0);
  let trans = 0;
  for (let i = 1; i < alive.length; i++) if (alive[i].visible !== alive[i - 1].visible) trans++;
  const { runs, gaps } = runsOf(s.pts);
  const uncensored = runs.filter(r => !r.censored).map(r => r.len);
  const row = {
    id, name: s.name, transitions: trans,
    visibleSamples: alive.filter(p => p.visible).length,
    ghostSamples: alive.filter(p => p.ghost !== null && !p.visible).length,
    stepSamples: alive.filter(p => p.step).length,
    duckedSamples: alive.filter(p => p.ducked).length,
    shortestVisibleRunS: uncensored.length ? Math.min(...uncensored) : null,
    shortestHiddenGapS: gaps.length ? Math.min(...gaps) : null,
    menEnd: s.pts.at(-1).men,
  };
  perUnit.push(row);
  totalTransitions += trans;
  maxTransitions = Math.max(maxTransitions, trans);
  console.log(`  ${row.name} #${id}: trans=${trans} vis=${row.visibleSamples}/${alive.length} ` +
    `ghost=${row.ghostSamples} step=${row.stepSamples} ducked=${row.duckedSamples} ` +
    `shortRun=${row.shortestVisibleRunS} shortGap=${row.shortestHiddenGapS} menEnd=${row.menEnd}`);
}
console.log(`[${elapsed()}] TOTAL enemy visibility transitions=${totalTransitions} ` +
  `max/unit=${maxTransitions} over ${SECONDS} sim-s at ${SAMPLE}s samples; ` +
  `men end a/b=${last.playerMen}/${last.enemyMen} winner=${last.winner} nan=${last.nan}`);
check('no NaN / console errors (player view)', !last.nan && errors.length === 0, errors.join('; '));
check('transitions bounded per unit', maxTransitions <= 15, `max=${maxTransitions}`);
if (BASELINE) check('total transitions <= baseline/3', totalTransitions <= BASELINE / 3,
  `${totalTransitions} vs baseline ${BASELINE}`);
const shortRuns = perUnit.filter(r => r.shortestVisibleRunS !== null && r.shortestVisibleRunS < 2.5);
check('no uncensored visible run < 2.5s (min-visible dwell)', shortRuns.length === 0,
  shortRuns.map(r => `${r.name}:${r.shortestVisibleRunS}s`).join(', '));

// -------------------------------------------------------------------- clip
let clip = null;
if (DO_SHOTS && clipFrames.length >= 8) {
  try {
    const mp4 = path.join(VIDEOS, 'visibility-plevna.mp4');
    execFileSync('ffmpeg', ['-y', '-framerate', '8', '-i', path.join(frameDir, 'f%03d.jpg'),
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '23', mp4], { stdio: 'ignore' });
    const strip = path.join(VIDEOS, 'visibility-plevna-contact.jpg');
    const picks = [0, Math.floor(clipFrames.length / 2), clipFrames.length - 1]
      .map(i => clipFrames[i].file);
    execFileSync('ffmpeg', ['-y', ...picks.flatMap(f => ['-i', f]),
      '-filter_complex', '[0][1][2]hstack=inputs=3', strip], { stdio: 'ignore' });
    clip = { file: path.relative(ROOT, mp4), bytes: statSync(mp4).size,
      frames: clipFrames.length, contact: path.relative(ROOT, strip) };
    console.log(`[${elapsed()}] clip ${clip.file} ${clip.bytes}B frames=${clip.frames}`);
  } catch (e) { check('clip encode', false, e.message); }
}

// ------------------------------------------------- observer + take-control
let observer = null;
if (DO_OBSERVER) {
  await page.evaluate(seed => window.__game.startScenario('plevna', 'ai', seed), SEED);
  const samples = await page.evaluate(() =>
    window.__game.simulateSampled(60, 0.25, { quiet: true }));
  let obsTrans = 0, obsHidden = 0;
  const prev = new Map();
  for (const s of samples) for (const u of s.units) {
    if (!u.visible) obsHidden++;
    if (prev.has(u.id) && prev.get(u.id) !== !!u.visible) obsTrans++;
    prev.set(u.id, !!u.visible);
  }
  const tc = await page.evaluate(() => window.__game.takeControl('a'));
  const foeAfter = tc.units.filter(u => u.side === 'b' && u.men > 0);
  const foeVisibleAfter = foeAfter.filter(u => u.visible).length;
  observer = { samples: samples.length, transitions: obsTrans, hiddenSamples: obsHidden,
    takeControlOk: tc.ok, foeVisibleAfter, foeAfter: foeAfter.length };
  console.log(`[${elapsed()}] observer 60s: transitions=${obsTrans} hiddenSamples=${obsHidden}; ` +
    `take-control ok=${tc.ok} enemy visible ${foeVisibleAfter}/${foeAfter.length}`);
  check('observer all visible, zero transitions', obsTrans === 0 && obsHidden === 0);
  check('take-control does not blink enemy army', tc.ok && foeVisibleAfter === foeAfter.length,
    `${foeVisibleAfter}/${foeAfter.length} visible immediately after`);
  if (DO_SHOTS) stills.push(await shoot('plevna-take-control', -40, 72, 150));
}

const ghost = await ghostProof();
if (ghost.shot) stills.push(ghost.shot);

const result = {
  seed: SEED, seconds: SECONDS, sampleS: SAMPLE, ordered,
  totalTransitions, maxTransitions, perUnit,
  menEnd: { a: last.playerMen, b: last.enemyMen }, winner: last.winner,
  stills: stills.filter(Boolean), clip, observer, ghost, checks, errors,
};
writeFileSync(OUT, JSON.stringify(result, null, 2));
console.log(`[${elapsed()}] results -> ${OUT}`);
await browser.close(); server.close(); fwd.kill();
const failed = checks.filter(c => !c.ok);
console.log(failed.length ? `FAIL ${failed.length}/${checks.length}` : `ALL ${checks.length} CHECKS PASS`);
process.exit(failed.length ? 1 : 0);
