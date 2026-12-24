#!/usr/bin/env node
// Troop-density lane bench: men-per-unit multiplier (1 / 1.5 / 2) x
// footprint (deep shipped candidate / wide / sqrt rejected variants).
//
// Modes (TD_MODE):
//   perf     sim-step cost by phase + separation + renderMen instance
//            update + draw calls/tris + spawn/contact overlap, per
//            battle x config, seeded observer battles simmed in 10s
//            blocks (in-page timing, render frozen). Reps interleaved
//            rep-major so VM contention drift hits configs evenly.
//   observer full AI-vs-AI battles to winner/cap: winner, duration,
//            men remaining - the balance evidence for footprint choice.
//   frame    rAF frame-time proxy at desktop + mobile viewport (mobile
//            with 4x CDP CPU throttle). SwiftShader software raster:
//            frame ms are NOT device numbers; only the 1x->2x delta
//            shape and renderMen CPU are portable. Ian's iPhone is gate.
//
// Run: npm run build && TD_MODE=perf node scripts/qa-troop-density.mjs
// Env: TD_OUT=/tmp/troop-density-perf.json (checkpoint after every row)
//      TD_REPS=3 TD_SEED=1 TD_SIM_S=240 TD_CAP=780 TD_PORT=4241
//      TD_ONLY=agincourt:2:deep,plevna:1:deep   (perf/observer filter)
//      TD_RESUME=1  skip rows already in TD_OUT
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { loadavg } from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const MODE = process.env.TD_MODE || 'perf';
const PORT = Number(process.env.TD_PORT || 4241);
const OUT = process.env.TD_OUT || `/tmp/troop-density-${MODE}.json`;
const REPS = Number(process.env.TD_REPS || 3);
const SEED = Number(process.env.TD_SEED || 1);
const SIM_S = Number(process.env.TD_SIM_S || 240);
const CAP = Number(process.env.TD_CAP || 780);
const RESUME = process.env.TD_RESUME === '1';

if (!existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/index.html missing - run `npm run build` first');
  process.exit(2);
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
await new Promise(r => setTimeout(r, 700));
const policy = '/home/hatch/workspace/browser-fix/policy.txt';
const sha = createHash('sha256').update(readFileSync(policy)).digest('hex');

let browser = null;
const errors = [];
async function launchBrowser() {
  browser = await chromium.launch({
    executablePath: '/opt/meta-chromium/chrome',
    args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--ignore-certificate-errors',
      '--proxy-server=http://127.0.0.1:18080',
      `--hatch-webgl-allowed-domains-file=${policy}`,
      `--hatch-webgl-allowed-domains-sha256=${sha}`],
  });
}
async function newPage(viewport, opts = {}) {
  const page = await browser.newPage({ viewport, ...opts });
  page.setDefaultTimeout(600000);
  page.on('pageerror', e => { errors.push('pageerror: ' + e.message); console.log('PAGEERROR', e.message); });
  page.on('console', m => { if (m.type() === 'error') { errors.push('console: ' + m.text()); console.log('CONSOLE', m.text()); } });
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
  console.log('goto', query, new Date().toISOString());
  await page.goto(`https://example.com/?${query}`, { waitUntil: 'commit', timeout: 120000 });
  console.log('committed, waiting for __game');
  for (let i = 0; i < 90; i++) {
    const ok = await page.evaluate(() => !!(window.__game && window.__game.benchRender)).catch(() => false);
    if (ok) { await page.evaluate(() => window.__game.setSimming(true)).catch(() => {}); console.log('__game ready'); return; }
    await new Promise(r => setTimeout(r, 2000));
  }
  throw new Error('window.__game never appeared');
}
// Start an observer battle. 'test' = custom standard, 'custom-large' =
// custom size large (spawn scale 1.5 stacking with menScale: worst case).
async function startObserver(page, battle, seed) {
  console.log('startObserver', battle, seed);
  const r = await page.evaluate(async ([b, s]) => {
    const g = window.__game;
    let st;
    if (b === 'test') st = await g.startBattle({ aiVsAi: true, seed: s, size: 'standard', terrain: 0, difficulty: 'normal' });
    else if (b === 'custom-large') st = await g.startBattle({ aiVsAi: true, seed: s, size: 'large', terrain: 0, difficulty: 'normal' });
    else st = await g.startScenario(b, 'ai', s);
    g.setSimming(true); // freeze rAF: sim timing must not fight SwiftShader
    return st;
  }, [battle, seed]);
  console.log('started', battle, 'men', r.playerMen + r.enemyMen);
  return r;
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
  writeFileSync(OUT, JSON.stringify({ mode: MODE, loadavg: loadavg(), errors, rows }, null, 1));
}
const rowKey = r => [r.battle, r.men, r.fp, r.rep ?? r.seed, r.viewport || ''].join('|');
const have = new Set(rows.map(rowKey));

// ------------------------------------------------------------------ perf
async function perfRow(page, battle, men, fp, rep) {
  await page.evaluate(([m, f]) => { window.__game.setMenScale(m); window.__game.setMenFootprint(f); }, [men, fp]);
  const st0 = await startObserver(page, battle, SEED);
  const setup = await page.evaluate(() => {
    const g = window.__game;
    return { coll0: g.collisionStats(), render0: g.benchRender(10, false), perf0: g.perf() };
  });
  // CDP TaskDuration = page CPU seconds: robust to other tenants on
  // this shared VM, unlike in-page wall time (load swung 0.5 -> 6.5
  // between two smoke runs and swamped the 1x/2x difference).
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const cpuOf = async () => {
    const { metrics } = await cdp.send('Performance.getMetrics');
    const m = Object.fromEntries(metrics.map(x => [x.name, x.value]));
    return { task: m.TaskDuration, script: m.ScriptDuration };
  };
  const cpu0 = await cpuOf();
  const sim = await page.evaluate(async (simS) => {
    const g = window.__game;
    const blocks = []; // {t sim-s, msPerStep wall, men, engaged}
    let simmed = 0;
    while (simmed < simS) {
      const t0 = performance.now();
      const samples = g.simulateSampled(10, 10, { quiet: true });
      const wall = performance.now() - t0;
      const s = samples[samples.length - 1];
      blocks.push({ t: s.battleTime, msPerStep: wall / 200, men: s.playerMen + s.enemyMen,
        engaged: s.units.filter(u => u.engaged).length, winner: s.winner });
      simmed += 10;
      if (s.winner) break;
    }
    return { blocks, perf1: g.perf() };
  }, SIM_S);
  const cpu1 = await cpuOf();
  await cdp.detach().catch(() => {});
  const data = await page.evaluate(() => {
    const g = window.__game;
    return { coll1: g.collisionStats(), render1: g.benchRender(10, false), state: g.getState() };
  });
  data.coll0 = setup.coll0; data.render0 = setup.render0; data.blocks = sim.blocks;
  const steps = sim.blocks.length * 200;
  data.phasePerStep = {};
  for (const k in sim.perf1) data.phasePerStep[k] = ((sim.perf1[k] || 0) - (setup.perf0[k] || 0)) / steps;
  data.cpuMsPerStep = (cpu1.task - cpu0.task) * 1000 / steps;
  data.scriptMsPerStep = (cpu1.script - cpu0.script) * 1000 / steps;
  const contact = data.blocks.filter(b => b.t >= 50);
  const all = data.blocks;
  return {
    battle, men, fp, rep, seed: SEED,
    initialMen: st0.playerMen + st0.enemyMen,
    menA: st0.playerMen, menB: st0.enemyMen, units: st0.units.length,
    simS: data.state.battleTime, winner: data.state.winner,
    endMen: data.state.playerMen + data.state.enemyMen,
    stepMsMedian: r3(median(contact.map(b => b.msPerStep))),
    stepMsP95: r3(p95(contact.map(b => b.msPerStep))),
    stepMsMedianAll: r3(median(all.map(b => b.msPerStep))),
    stepMsP95All: r3(p95(all.map(b => b.msPerStep))),
    worstBlockMsPerStep: r3(Math.max(...all.map(b => b.msPerStep))),
    cpuMsPerStep: r3(data.cpuMsPerStep), scriptMsPerStep: r3(data.scriptMsPerStep),
    phasesMsPerStep: Object.fromEntries(Object.entries(data.phasePerStep).map(([k, v]) => [k, r3(v)])),
    renderMenMsStart: r3(data.render0.renderMenMs), renderMenMsEnd: r3(data.render1.renderMenMs),
    glMsEnd: r3(data.render1.glMs), calls: data.render1.calls, tris: data.render1.tris,
    overlap0Per100: data.coll0.overlapPer100Men, overlap0Severe: data.coll0.severe,
    overlap1Per100: data.coll1.overlapPer100Men, overlap1Severe: data.coll1.severe,
    blocks: data.blocks.map(b => ({ t: b.t, ms: r3(b.msPerStep), men: b.men, eng: b.engaged })),
    load: loadavg().map(v => +v.toFixed(2)),
  };
}

// ------------------------------------------------------------------ observer
async function observerRow(page, battle, men, fp, seed) {
  await page.evaluate(([m, f]) => { window.__game.setMenScale(m); window.__game.setMenFootprint(f); }, [men, fp]);
  const st0 = await startObserver(page, battle, seed);
  const t0 = Date.now();
  const end = await page.evaluate(async (cap) => {
    const g = window.__game;
    let s = g.getState();
    let firstContact = null, firstRout = null;
    while (!s.winner && s.battleTime < cap) {
      const samples = g.simulateSampled(10, 10, { quiet: true });
      s = samples[samples.length - 1];
      if (firstContact == null && s.units.some(u => u.engaged)) firstContact = s.battleTime;
      if (firstRout == null && s.routing > 0) firstRout = s.battleTime;
    }
    return { ...s, firstContact, firstRout, coll: g.collisionStats() };
  }, CAP);
  return {
    battle, men, fp, seed,
    initialA: st0.playerMen, initialB: st0.enemyMen,
    winner: end.winner, durationS: end.battleTime,
    menA: end.playerMen, menB: end.enemyMen,
    fightingA: end.playerFighting, fightingB: end.enemyFighting,
    casualties: end.casualties, firstContact: end.firstContact, firstRout: end.firstRout,
    overlapPer100: end.coll.overlapPer100Men, nan: end.nan,
    wallS: +((Date.now() - t0) / 1000).toFixed(1),
    load: loadavg().map(v => +v.toFixed(2)),
  };
}

// ------------------------------------------------------------------ frame
async function frameRow(browserCtx, battle, men, fp, vp) {
  const page = await newPage(vp.size, vp.opts || {});
  if (vp.throttle) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: vp.throttle });
  }
  await gotoGame(page, `quality=${vp.quality}&men=${men}&menfp=${fp}`);
  const st0 = await startObserver(page, battle, SEED);
  // Sim to contact with render frozen, then release rAF at speed 1 and
  // collect real frame intervals for 10 wall-seconds.
  const frames = await page.evaluate(async () => {
    const g = window.__game;
    g.simulateSampled(120, 120, { quiet: true });
    const before = g.getState();
    const render = g.benchRender(10);
    g.setSimming(false);
    const times = [];
    await new Promise(resolve => {
      let last = performance.now();
      const tick = (now) => {
        times.push(now - last); last = now;
        if (times.length >= 600 || now - (times._t0 || (times._t0 = now)) > 10000) resolve();
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    g.setSimming(true);
    return { times: times.slice(2), before, render, after: g.getState() };
  });
  await page.close().catch(() => {});
  return {
    battle, men, fp, rep: 0, viewport: vp.name, quality: vp.quality, throttle: vp.throttle || 1,
    initialMen: st0.playerMen + st0.enemyMen,
    menAtContact: frames.before.playerMen + frames.before.enemyMen,
    frameMsMedian: r3(median(frames.times)), frameMsP95: r3(p95(frames.times)),
    frames: frames.times.length,
    simAdvanceS: frames.after.battleTime - frames.before.battleTime,
    renderMenMs: r3(frames.render.renderMenMs), glMs: r3(frames.render.glMs),
    calls: frames.render.calls, tris: frames.render.tris,
    load: loadavg().map(v => +v.toFixed(2)),
  };
}

// ------------------------------------------------------------------ main
await launchBrowser();
try {
  if (MODE === 'perf') {
    let configs = [];
    for (const b of ['agincourt', 'plevna', 'test'])
      for (const men of [1, 1.5, 2]) configs.push([b, men, 'deep']);
    for (const men of [1, 2]) configs.push(['grunwald', men, 'deep']);
    configs.push(['custom-large', 2, 'deep']);
    for (const fp of ['wide', 'sqrt']) configs.push(['agincourt', 2, fp]);
    if (process.env.TD_ONLY) {
      const want = new Set(process.env.TD_ONLY.split(','));
      configs = configs.filter(([b, m, f]) => want.has(`${b}:${m}:${f}`));
    }
    const page = await newPage({ width: 384, height: 256 });
    await gotoGame(page, 'quality=low');
    for (let rep = 0; rep < REPS; rep++) {
      // rotate config order per rep so drift does not favour one config
      const order = configs.map((_, i) => configs[(i + rep * 7) % configs.length]);
      for (const [b, men, fp] of order) {
        const key = [b, men, fp, rep, ''].join('|');
        if (have.has(key)) { console.log('skip', key); continue; }
        const row = await perfRow(page, b, men, fp, rep);
        rows.push(row); have.add(key); checkpoint();
        console.log(`${b} men=${men} ${fp} rep${rep}: men0=${row.initialMen} cpu/step=${row.cpuMsPerStep}ms wall med=${row.stepMsMedian} p95=${row.stepMsP95} sepShare=${row.phasesMsPerStep.separation} renderMen=${row.renderMenMsEnd}ms calls=${row.calls} tris=${row.tris} ovl0=${row.overlap0Per100} load=${row.load[0]}`);
      }
    }
    await page.close().catch(() => {});
  } else if (MODE === 'observer') {
    // seed1: all battles x deep 1/1.5/2 + agincourt/plevna wide/sqrt@2;
    // seed2: agincourt/plevna deep only (repeatability where it matters).
    const plan = [];
    for (const b of ['agincourt', 'grunwald', 'plevna', 'test'])
      for (const men of [1, 1.5, 2]) plan.push([b, men, 'deep', 1]);
    for (const b of ['agincourt', 'plevna']) {
      for (const fp of ['wide', 'sqrt']) plan.push([b, 2, fp, 1]);
      for (const men of [1, 1.5, 2]) plan.push([b, men, 'deep', 2]);
    }
    const battles = [], configs = [], seeds = [1]; // legacy loop vars unused below
    const page = await newPage({ width: 384, height: 256 });
    await gotoGame(page, 'quality=low');
    for (const [b, men, fp, seed] of plan) {
      if (process.env.TD_ONLY && !process.env.TD_ONLY.split(',').includes(`${b}:${men}:${fp}`)) continue;
      const key = [b, men, fp, seed, ''].join('|');
      if (have.has(key)) { console.log('skip', key); continue; }
      const row = await observerRow(page, b, men, fp, seed);
      rows.push(row); have.add(key); checkpoint();
      console.log(`${b} men=${men} ${fp} seed${seed}: winner=${row.winner} dur=${row.durationS}s men ${row.initialA}+${row.initialB} -> ${row.menA}+${row.menB} cas=${row.casualties} wall=${row.wallS}s`);
    }
    await page.close().catch(() => {});
  } else if (MODE === 'frame') {
    const vps = [
      { name: 'desktop-1440x900', size: { width: 1440, height: 900 }, quality: 'high' },
      { name: 'mobile-390x844-throttle4', size: { width: 390, height: 844 }, quality: 'low', throttle: 4, opts: { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } },
      { name: 'mobile-390x844', size: { width: 390, height: 844 }, quality: 'low', opts: { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } },
    ];
    for (const vp of vps) for (const men of [1, 1.5, 2]) {
      const key = ['agincourt', men, 'deep', 0, vp.name].join('|');
      if (have.has(key)) { console.log('skip', key); continue; }
      const row = await frameRow(browser, 'agincourt', men, 'deep', vp);
      rows.push(row); have.add(key); checkpoint();
      console.log(`${vp.name} men=${men}: frame med=${row.frameMsMedian} p95=${row.frameMsP95}ms frames=${row.frames} simAdv=${row.simAdvanceS}s renderMen=${row.renderMenMs} gl=${row.glMs} calls=${row.calls} tris=${row.tris}`);
    }
  } else {
    console.error('unknown TD_MODE', MODE); process.exit(2);
  }
} finally {
  checkpoint();
  console.log('errors:', errors.length ? errors.slice(0, 10) : 'none');
  console.log('wrote', OUT, rows.length, 'rows');
  await browser?.close().catch(() => {});
  fwd.kill(); server.close();
}
