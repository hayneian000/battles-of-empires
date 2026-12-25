#!/usr/bin/env node
// Scaling bench (lane O): how many troops can each side field?
// Matrix units/side x men/unit (total men 768..8192, same-total pairs
// isolate unit-count vs men/unit cost) via __game.startScalingBench
// (debug.ts, deep footprint: fixed 32 files/unit, ranks grow), plus
// real-battle anchors (custom standard, custom large+huge 3270,
// agincourt huge) so synthetic rows calibrate against shipped battles.
//
// Modes (SB_MODE):
//   perf   seeded AI-vs-AI, render frozen, sim in 10s blocks. Headline
//          is CDP TaskDuration ms per sim tick (1/20s): page CPU, robust
//          to other tenants on this shared VM, unlike wall time.
//          Also phase split (perf marks), renderMen instance-update ms,
//          one GL render for draw calls/tris, JS heap, overlap.
//   frame  rAF frame intervals at desktop 1440x900 high and mobile
//          390x844 low (dsf2, 4x CPU throttle) after simming to contact.
//          SwiftShader software raster: frame ms are NOT device numbers;
//          the portable signals are sim CPU/tick + renderMen CPU +
//          calls/tris. Ian's iPhone 17 / MacBook are the frame gate.
//   shot   snapshotPng screenshots of SB_SHOTS configs (desktop+mobile
//          viewports) at SB_SHOT_T sim-seconds, saved under SB_SHOT_DIR.
//
// Run: npm run build && SB_MODE=perf node scripts/qa-scaling-bench.mjs
// Env: SB_OUT=/tmp/scaling-perf.json (checkpoint after every row)
//      SB_REPS=2 SB_SEED=7 SB_ONLY=12x128,anchor:custom-std
//      SB_RESUME=1 skip rows already in SB_OUT; SB_PORT=4257
//      SB_SHOTS=16x256,24x128 SB_SHOT_T=55 SB_SHOT_DIR=docs/screenshots
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import http from 'node:http';
import { loadavg } from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const MODE = process.env.SB_MODE || 'perf';
const PORT = Number(process.env.SB_PORT || 4257);
const OUT = process.env.SB_OUT || `/tmp/scaling-${MODE}.json`;
const REPS = Number(process.env.SB_REPS || 2);
const SEED = Number(process.env.SB_SEED || 7);
const RESUME = process.env.SB_RESUME === '1';
const ONLY = process.env.SB_ONLY ? new Set(process.env.SB_ONLY.split(',')) : null;

if (!existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/index.html missing - run `npm run build` first');
  process.exit(2);
}

// unitsPerSide x menPerUnit; totals 768..8192. Same-total pairs:
// 1536 (12x64 vs 6x128), 3072 (24x64 vs 12x128), 4096 (16x128 vs 8x256),
// 6144 (24x128 vs 12x256), 8192 (16x256 vs 8x512).
const MATRIX = [
  [6, 64], [12, 64], [6, 128], [24, 64], [12, 128],
  [16, 128], [8, 256], [24, 128], [12, 256], [16, 256], [8, 512],
];
const ANCHORS = ['custom-std', 'custom-large-huge', 'agincourt-huge'];
// Sim length by total men: big rows are the expensive ones and their
// contact phase arrives at the same sim-time; 60s still covers it.
const simSecondsFor = total => total <= 3072 ? 60 : 30; // melee contact by ~25s; 30s covers it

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
await new Promise(r => setTimeout(r, 700));
const policy = '/home/hatch/workspace/browser-fix/policy.txt';
const sha = createHash('sha256').update(readFileSync(policy)).digest('hex');

let browser = null;
const errors = [];
async function launchBrowser() {
  browser = await chromium.launch({
    timeout: 600000, // shared VM: launch alone can starve for minutes
    executablePath: '/opt/meta-chromium/chrome',
    args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--ignore-certificate-errors',
      '--proxy-server=http://127.0.0.1:18080',
      `--hatch-webgl-allowed-domains-file=${policy}`,
      `--hatch-webgl-allowed-domains-sha256=${sha}`,
      '--enable-precise-memory-info', '--js-flags=--expose-gc'],
  });
}
async function newPage(viewport, opts = {}) {
  const page = await browser.newPage({ viewport, ...opts });
  if (MODE !== 'frame') {
    // Freeze rAF: the menu backdrop loop renders the Vaslui scene via
    // SwiftShader continuously and starves evaluate polls for tens of
    // minutes under VM contention (observed 25-95min to __game ready).
    // Perf/shot modes drive sim + render manually (simulateSampled,
    // renderOnce, snapshotPng), so the frame loop is pure overhead.
    // Frame mode keeps real rAF - it measures it.
    await page.addInitScript(() => { window.requestAnimationFrame = () => 0; });
  }
  page.setDefaultTimeout(900000);
  page.on('pageerror', e => { errors.push('pageerror: ' + e.message); console.log('PAGEERROR', e.message); });
  page.on('console', m => { if (m.type() === 'error') { errors.push('console: ' + m.text()); console.log('CONSOLE', m.text()); } });
  if (process.env.SB_DEBUG) {
    page.on('requestfailed', r => console.log('REQFAIL', r.url().slice(0, 100), r.failure()?.errorText));
    page.on('response', r => console.log('RESP', r.status(), r.url().slice(0, 100)));
  }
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
  return page;
}
async function gotoGame(page, query) {
  console.log('goto', query, new Date().toISOString(), 'load', loadavg()[0].toFixed(1));
  await page.goto(`https://example.com/?${query}`, { waitUntil: 'commit', timeout: 180000 });
  console.log('committed, waiting for __game');
  page.setDefaultTimeout(60000);
  for (let i = 0; i < 240; i++) {
    const ok = await page.evaluate(() => !!(window.__game && window.__game.startScalingBench)).catch(() => false);
    if (ok) {
      page.setDefaultTimeout(900000);
      await page.evaluate(() => window.__game.setSimming(true)).catch(() => {});
      console.log('__game ready'); return;
    }
    if (i % 15 === 14) console.log('still waiting', i + 1, 'load', loadavg()[0].toFixed(1));
    await new Promise(r => setTimeout(r, 2000));
  }
  page.setDefaultTimeout(900000);
  throw new Error('window.__game.startScalingBench never appeared');
}

// Start one config; returns initial state summary.
async function startConfig(page, cfg) {
  return page.evaluate(async ([c, seed]) => {
    const g = window.__game;
    if (window.gc) window.gc();
    const heapBefore = performance.memory?.usedJSHeapSize ?? null;
    let st, meta = {};
    if (c.kind === 'anchor') {
      if (c.id === 'custom-std') { g.setMenScale(1); st = await g.startBattle({ aiVsAi: true, seed, size: 'standard', terrain: 0, difficulty: 'normal' }); }
      else if (c.id === 'custom-large-huge') { g.setMenScale(2); st = await g.startBattle({ aiVsAi: true, seed, size: 'large', terrain: 0, difficulty: 'normal' }); }
      else { g.setMenScale(2); st = await g.startScenario('agincourt', 'ai', seed); }
    } else {
      const r = await g.startScalingBench({
        unitsPerSide: c.units, menPerUnit: c.men, seed,
        defA: c.defA, defB: c.defB, separation: 70,
      });
      st = r; meta = { perRow: r.perRow, spacing: r.spacing, width: r.width, files: r.files, ranks: r.ranks };
    }
    g.setSimming(true); // freeze rAF: sim timing must not fight SwiftShader
    g.setPaused(false);
    return {
      heapBeforeMB: heapBefore != null ? Math.round(heapBefore / 104857.6) / 10 : null,
      menA: st.playerMen, menB: st.enemyMen, units: st.units.length,
      scenario: st.scenario, meta,
    };
  }, [cfg, SEED]);
}

// ------------------------------------------------------------------ stats
const sorted = a => [...a].sort((x, y) => x - y);
const median = a => { const s = sorted(a); return s.length ? s[Math.floor(s.length / 2)] : null; };
const p95 = a => { const s = sorted(a); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * .95))] : null; };
const r3 = v => v == null ? null : +v.toFixed(3);

let rows = [];
if (RESUME && existsSync(OUT)) {
  try { rows = JSON.parse(readFileSync(OUT, 'utf8')).rows || []; } catch { rows = []; }
  console.log(`resume: ${rows.length} rows already in ${OUT}`);
}
function checkpoint() {
  writeFileSync(OUT, JSON.stringify({ mode: MODE, seed: SEED, loadavg: loadavg(), errors, rows }, null, 1));
}
const rowKey = r => [r.config, r.rep ?? 0, r.viewport || ''].join('|');
const have = new Set(rows.map(rowKey));

// ------------------------------------------------------------------ perf
async function perfRow(page, cfg, rep) {
  const t0 = Date.now();
  console.log(`  ${cfg.id} starting load=${loadavg()[0].toFixed(0)}`);
  const st0 = await startConfig(page, cfg);
  console.log(`  ${cfg.id} started men=${st0.menA + st0.menB}`);
  const total0 = st0.menA + st0.menB;
  const simS = cfg.simS ?? simSecondsFor(total0);
  const setup = await page.evaluate(() => {
    const g = window.__game;
    return { coll0: g.collisionStats(), render0: g.benchRender(10, false),
      perf0: g.perf(), info0: g.scalingInfo() };
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const cpuOf = async () => {
    const { metrics } = await cdp.send('Performance.getMetrics');
    const m = Object.fromEntries(metrics.map(x => [x.name, x.value]));
    return m.TaskDuration;
  };
  // Per-block CPU: CDP read between 10s evaluate blocks (200 ticks each).
  const blocks = [];
  let cpuPrev = await cpuOf();
  let perf1 = setup.perf0, state = null;
  for (let done = 0; done < simS; done += 10) {
    const r = await page.evaluate(() => {
      const g = window.__game;
      const w0 = performance.now();
      const samples = g.simulateSampled(10, 10, { quiet: true });
      const wall = performance.now() - w0;
      const s = samples[samples.length - 1];
      return { wall, perf: g.perf(), state: s };
    });
    const cpuNow = await cpuOf();
    state = r.state; perf1 = r.perf;
    blocks.push({
      t: state.battleTime, wallMsPerTick: r.wall / 200,
      cpuMsPerTick: (cpuNow - cpuPrev) * 1000 / 200,
      men: state.playerMen + state.enemyMen,
      engaged: state.units.filter(u => u.engaged).length,
      routing: state.routing, winner: state.winner,
    });
    cpuPrev = cpuNow;
    console.log(`  ${cfg.id} block t=${state.battleTime} cpu/tick=${blocks[blocks.length-1].cpuMsPerTick.toFixed(1)} men=${state.playerMen+state.enemyMen} load=${loadavg()[0].toFixed(0)}`);
    if (state.winner) break;
  }
  await cdp.detach().catch(() => {});
  const end = await page.evaluate((doGl) => {
    const g = window.__game;
    const render1 = g.benchRender(10, false);
    // One real GL render: draw calls / tris / submission+raster time.
    // Skipped above 4096 men: SwiftShader raster of 20M+ tris (plus
    // shadow pass) starves for tens of minutes under VM contention;
    // tris/calls there are linear extrapolations in the report, and
    // frame/shot modes still render those configs once.
    const g0 = performance.now();
    const once = doGl ? g.renderOnce() : { calls: null, tris: null };
    const glMs = doGl ? performance.now() - g0 : null;
    if (window.gc) window.gc();
    return { coll1: g.collisionStats(), render1, once, glMs,
      info1: g.scalingInfo(), state: g.getState() };
  }, total0 <= 4096);
  const ticks = blocks.length * 200;
  const phases = {};
  for (const k in perf1) phases[k] = r3(((perf1[k] || 0) - (setup.perf0[k] || 0)) / ticks);
  const contact = blocks.filter(b => b.t >= 20);
  const cpuAll = blocks.map(b => b.cpuMsPerTick);
  const cpuContact = contact.map(b => b.cpuMsPerTick);
  return {
    config: cfg.id, kind: cfg.kind, unitsPerSide: cfg.units ?? null,
    menPerUnit: cfg.men ?? null, defA: cfg.defA ?? null, defB: cfg.defB ?? null,
    rep, seed: SEED, meta: st0.meta,
    initialMen: total0, menA: st0.menA, menB: st0.menB, units: st0.units,
    simS: end.state.battleTime, winner: end.state.winner,
    endMen: end.state.playerMen + end.state.enemyMen,
    casualties: end.state.casualties, nan: end.state.nan,
    cpuMsPerTickMedian: r3(median(cpuAll)), cpuMsPerTickP95: r3(p95(cpuAll)),
    cpuMsPerTickContact: r3(median(cpuContact.length ? cpuContact : cpuAll)),
    cpuMsPerTickMaxBlock: r3(Math.max(...cpuAll)),
    wallMsPerTickMedian: r3(median(blocks.map(b => b.wallMsPerTick))),
    phasesMsPerTick: phases,
    renderMenMsStart: r3(setup.render0.renderMenMs),
    renderMenMsEnd: r3(end.render1.renderMenMs),
    glRenderMs: r3(end.glMs), calls: end.once.calls, tris: end.once.tris,
    heapBeforeMB: st0.heapBeforeMB, heapStartMB: setup.info0.heapMB,
    heapEndMB: end.info1.heapMB,
    geometries: end.info1.geometries, textures: end.info1.textures,
    programs: end.info1.programs, particles: end.info1.particles,
    overlap0Per100: setup.coll0.overlapPer100Men,
    overlap1Per100: end.coll1.overlapPer100Men,
    engagedMax: Math.max(...blocks.map(b => b.engaged)),
    blocks: blocks.map(b => ({ t: b.t, cpu: r3(b.cpuMsPerTick), wall: r3(b.wallMsPerTick), men: b.men, eng: b.engaged })),
    wallS: +((Date.now() - t0) / 1000).toFixed(1),
    load: loadavg().map(v => +v.toFixed(2)),
  };
}

// ------------------------------------------------------------------ frame
async function frameRow(cfg, vp) {
  const page = await newPage(vp.size, vp.opts || {});
  if (vp.throttle) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: vp.throttle });
  }
  await page.addInitScript(t => { window.__sbFrameT = t; }, Number(process.env.SB_FRAME_T || 50));
  await gotoGame(page, `quality=${vp.quality}`);
  const st0 = await startConfig(page, cfg);
  const frames = await page.evaluate(async () => {
    const g = window.__game;
    const ft = Number(window.__sbFrameT || 50); g.simulateSampled(ft, ft, { quiet: true }); // to contact, render frozen
    const before = g.getState();
    const render = g.benchRender(20, false);
    const once = g.renderOnce();
    g.setSimming(false); g.setPaused(false); g.setSpeed(1);
    const times = [];
    await new Promise(resolve => {
      let last = performance.now(), t0 = null;
      const tick = (now) => {
        if (t0 === null) t0 = now;
        times.push(now - last); last = now;
        if (now - t0 > 8000) resolve(); else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    g.setSimming(true);
    return { times: times.slice(2), before, render, once, after: g.getState(),
      info: g.scalingInfo() };
  });
  await page.close().catch(() => {});
  return {
    config: cfg.id, rep: 0, viewport: vp.name, quality: vp.quality,
    throttle: vp.throttle || 1,
    initialMen: st0.menA + st0.menB,
    menAtContact: frames.before.playerMen + frames.before.enemyMen,
    frameMsMedian: r3(median(frames.times)), frameMsP95: r3(p95(frames.times)),
    frames: frames.times.length,
    simAdvanceS: frames.after.battleTime - frames.before.battleTime,
    renderMenMs: r3(frames.render.renderMenMs),
    calls: frames.once.calls, tris: frames.once.tris,
    heapMB: frames.info.heapMB,
    load: loadavg().map(v => +v.toFixed(2)),
  };
}

// ------------------------------------------------------------------ shot
async function shotRow(cfg, vp, dir, simT) {
  const page = await newPage(vp.size, vp.opts || {});
  await gotoGame(page, `quality=${vp.quality}`);
  const st0 = await startConfig(page, cfg);
  const shot = await page.evaluate(async (t) => {
    const g = window.__game;
    if (t > 0) g.simulateSampled(t, t, { quiet: true });
    const s = g.getState();
    // Frame the whole army: dist scales with units/side frontage.
    const dist = Math.min(340, 150 + s.units.length * 7);
    g.setCameraView(0, 10, dist, 0.72, 0);
    const png = g.snapshotPng();
    return { png, state: s, info: g.scalingInfo(), dist };
  }, simT);
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `scaling-${cfg.id}-${vp.name}.png`);
  writeFileSync(file, Buffer.from(shot.png.split(',')[1], 'base64'));
  console.log('shot', file, 'men', shot.state.playerMen + shot.state.enemyMen,
    't', shot.state.battleTime, 'calls', shot.info.calls, 'tris', shot.info.tris);
  await page.close().catch(() => {});
  return { config: cfg.id, rep: 0, viewport: vp.name, file,
    initialMen: st0.menA + st0.menB, simT: shot.state.battleTime,
    men: shot.state.playerMen + shot.state.enemyMen,
    calls: shot.info.calls, tris: shot.info.tris, heapMB: shot.info.heapMB };
}

// ------------------------------------------------------------------ main
// Primary matrix is pure melee foot (norman vs english, both 60-man
// defs): lines close and stay in contact, so separation/melee churn -
// the scaling worst case - is exercised every tick. Musket lines stand
// off and volley (smoke row: engaged=0 for 90s), understating cost;
// one musket row at 4096 bounds the difference.
const cfgOf = ([units, men]) => ({ kind: 'matrix', id: `${units}x${men}`, units, men,
  defA: 'normanInfantry', defB: 'englishInfantry1314' });
await launchBrowser();
try {
  if (MODE === 'perf') {
    let configs = [
      ...MATRIX.map(cfgOf),
      { kind: 'matrix', id: '16x128-musket', units: 16, men: 128, defA: 'lineInfRed', defB: 'lineInfBlue' },
      ...ANCHORS.map(id => ({ kind: 'anchor', id: `anchor:${id}` })),
    ];
    if (ONLY) configs = configs.filter(c => ONLY.has(c.id));
    // Tiny viewport: SwiftShader menu-backdrop raster starves evaluate
    // polls at larger sizes under VM contention; sim/draw counts are
    // viewport-independent.
    const page = await newPage({ width: 192, height: 128 });
    await gotoGame(page, 'quality=low');
    for (let rep = 0; rep < REPS; rep++) {
      // Rotate order per rep so VM contention drift hits configs evenly.
      const order = configs.map((_, i) => configs[(i + rep * 5) % configs.length]);
      for (const cfg of order) {
        // Rep 1 only where the decision boundary sits (VM wall cost).
        const rep1Only = new Set((process.env.SB_REP1_ONLY ||
          '12x128,16x128,16x256,anchor:custom-large-huge').split(','));
        if (rep > 0 && !rep1Only.has(cfg.id)) continue;
        const key = [cfg.id, rep, ''].join('|');
        if (have.has(key)) { console.log('skip', key); continue; }
        const row = await perfRow(page, cfg, rep);
        rows.push(row); have.add(key); checkpoint();
        console.log(`${cfg.id} rep${rep}: men0=${row.initialMen} cpu/tick med=${row.cpuMsPerTickMedian} contact=${row.cpuMsPerTickContact} max=${row.cpuMsPerTickMaxBlock} sep=${row.phasesMsPerTick.separation} renderMen=${row.renderMenMsEnd} gl=${row.glRenderMs} calls=${row.calls} tris=${row.tris} heap=${row.heapEndMB}MB ovl0=${row.overlap0Per100} eng=${row.engagedMax} wall=${row.wallS}s load=${row.load[0]}`);
      }
    }
    await page.close().catch(() => {});
  } else if (MODE === 'frame') {
    const vps = [
      { name: 'desktop-1440x900', size: { width: 1440, height: 900 }, quality: 'high' },
      { name: 'mobile-390x844-throttle4', size: { width: 390, height: 844 }, quality: 'low', throttle: 4, opts: { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } },
    ];
    let configs = [[12, 64], [12, 128], [16, 128], [12, 256], [16, 256]].map(cfgOf);
    if (ONLY) configs = configs.filter(c => ONLY.has(c.id));
    for (const vp of vps) for (const cfg of configs) {
      const key = [cfg.id, 0, vp.name].join('|');
      if (have.has(key)) { console.log('skip', key); continue; }
      const row = await frameRow(cfg, vp);
      rows.push(row); have.add(key); checkpoint();
      console.log(`${vp.name} ${cfg.id}: frame med=${row.frameMsMedian} p95=${row.frameMsP95}ms frames=${row.frames} simAdv=${row.simAdvanceS}s renderMen=${row.renderMenMs} calls=${row.calls} tris=${row.tris} load=${row.load[0]}`);
    }
  } else if (MODE === 'shot') {
    const dir = path.resolve(ROOT, process.env.SB_SHOT_DIR || 'docs/screenshots');
    const simT = Number(process.env.SB_SHOT_T || 55);
    const ids = (process.env.SB_SHOTS || '16x256').split(',');
    const vps = [
      { name: 'desktop', size: { width: 1440, height: 900 }, quality: process.env.SB_SHOT_DESKTOP_QUALITY || 'high' },
      { name: 'mobile', size: { width: 844, height: 390 }, quality: 'low', opts: { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } },
    ];
    for (const id of ids) {
      const m = id.match(/^(\d+)x(\d+)$/);
      if (!m) { console.log('bad shot id', id); continue; }
      const cfg = cfgOf([Number(m[1]), Number(m[2])]);
      for (const vp of vps) {
        const row = await shotRow(cfg, vp, dir, simT);
        rows.push(row); checkpoint();
      }
    }
  } else {
    console.error('unknown SB_MODE', MODE); process.exit(2);
  }
} finally {
  checkpoint();
  console.log('errors:', errors.length ? errors.slice(0, 10) : 'none');
  console.log('wrote', OUT, rows.length, 'rows');
  await browser?.close().catch(() => {});
  fwd.kill(); server.close();
}
