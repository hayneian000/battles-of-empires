#!/usr/bin/env node
// Observer QA games for Battles of Empires: AI-vs-AI full battles across
// seeds, sampled every 10 sim-seconds, with stuck-unit and circling
// detection (path length vs net displacement over 60s windows), rout
// accounting, casualty-stall measurement, NaN/console-error capture, and
// screenshots at first contact / first rout / end for eyeballing.
//
// Run:  npm run build && node scripts/qa-observer-games.mjs
// Env:  OBS_ONLY=agincourt,hastings,test,vaslui,plevna   (default: those five)
//       OBS_SEEDS=1,2,3        explicit battle seeds (default 1,2,3)
//       OBS_CAP=900            sim-second cap per game
//       OBS_PORT=4237          local static-server port
//       OBS_OUT=/tmp/observer-qa-results.json   checkpoint JSON (written
//                              after every game, so a killed run keeps rows)
//       OBS_RESUME=1           skip games already present in OBS_OUT
//       OBS_SHOTS=0            disable screenshots (default on; note a hung
//                              snapshotPng evaluate blocks the page queue, so
//                              under heavy VM load run data with OBS_SHOTS=0
//                              and replay seeds for screenshots afterwards)
//       OBS_SHOT_TIMEOUT=60    per-screenshot timeout seconds; first shot
//                              failure disables shots for the rest of the run
//                              (a timed-out snapshotPng evaluate stays queued
//                              in the page and would poison later blocks)
//       OBS_RERUN=0            disable the same-seed determinism re-run
//       OBS_STOP_AFTER_SHOTS=1 screenshot-replay mode: stop each game once
//                              contact+rout shots are taken (row.partial,
//                              no end shot); use a separate OBS_OUT
//       OBS_GAME_WALL_CAP=1200 wall-second cap per game (VM contention)
//
// "test" is the menu Test Battle (1700s custom scenario) started AI-vs-AI
// via __game.startBattle({aiVsAi:true, seed}); the rest go through
// __game.startScenario(id, 'ai', seed). Seeds reach startBattle's explicit
// seed parameter through the debug API (src/debug.ts, additive). Games run
// seed-round-robin (all scenarios at seed 1, then seed 2, ...) ordered
// shortest-first, so a time-boxed partial run still covers every scenario.
//
// Detection definitions (samples every 10 sim-s, unit centre x/z rounded
// to 1m by getState):
// - stuck episode: >=60s window, unit alive, not routing/destroyed/escaped
//   (escaped units freeze off-field with a far destination - Hastings
//   knights were false-flagged stuck 70-600s after escaping), never
//   engaged in the window, has a destination >10m away (or melee order) in
//   >=half the samples, yet net displacement <3m and path <6m. Holding
//   defenders at their post do NOT count (their hasDest points at
//   themselves; first Plevna run flagged every redoubt garrison).
// - circling episode: >=60s window, unit alive and not routing, path
//   >=25m but net displacement <=8m (path/net >= ~3). Whole-battle
//   path-vs-net is also reported per unit (worst 3) but only windows flag.
// - casualty stall: longest zero-casualty stretch after first casualty
//   while the battle is undecided.
// Exit code nonzero on unresolved-at-cap, NaN, console/page error, or a
// wall-cap timeout. Stuck/circling are WARNs for eyeballing, not failures:
// a unit can legitimately mill about in a press the sampler cannot see.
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
const SHOTS = path.join(ROOT, 'docs', 'qa', 'screenshots');
const PORT = Number(process.env.OBS_PORT || 4237);
const CAP = Number(process.env.OBS_CAP || 900);
const WALL_CAP = Number(process.env.OBS_GAME_WALL_CAP || 1200);
const OUT = process.env.OBS_OUT || '/tmp/observer-qa-results.json';
const DO_SHOTS = process.env.OBS_SHOTS !== '0';
const SHOT_TIMEOUT_MS = Number(process.env.OBS_SHOT_TIMEOUT || 60) * 1000;
const DO_RERUN = process.env.OBS_RERUN !== '0';
const STOP_AFTER_SHOTS = process.env.OBS_STOP_AFTER_SHOTS === '1';
const SEEDS = (process.env.OBS_SEEDS || '1,2,3').split(',').map(s => Number(s.trim())).filter(Number.isFinite);
// shortest-first by docs/BALANCE.md durations so partial runs cover all five
const DEFAULT_IDS = ['plevna', 'test', 'vaslui', 'hastings', 'agincourt'];
const IDS = process.env.OBS_ONLY
  ? process.env.OBS_ONLY.split(',').map(s => s.trim()).filter(Boolean)
  : DEFAULT_IDS;
const SAMPLE_S = 10;

if (!existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/index.html missing - run `npm run build` first');
  process.exit(2);
}
mkdirSync(SHOTS, { recursive: true });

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
// Browser/page are relaunchable: headless Chromium's GPU process dies
// under VM contention (observed Dec 22 2026 mid-Plevna; balance.mjs hit
// the same on Hastings), and one crash must not lose the whole matrix.
let browser = null, page = null;
const errors = [];
async function launchPage() {
  browser = await chromium.launch({
    executablePath: '/opt/meta-chromium/chrome',
    args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--ignore-certificate-errors',
      '--proxy-server=http://127.0.0.1:18080',
      `--hatch-webgl-allowed-domains-file=${policy}`,
      `--hatch-webgl-allowed-domains-sha256=${sha}`],
  });
  // Small viewport throughout: SwiftShader render cost, and viewport resizes
  // before snapshotPng were observed stalling for minutes under VM load
  // (Dec 22 2026, load 15-38). Screenshots are 480x320 - enough to eyeball.
  page = await browser.newPage({ viewport: { width: 384, height: 256 } });
  page.setDefaultTimeout(300000);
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
  await page.goto('https://example.com/?quality=low', { waitUntil: 'commit', timeout: 120000 });
  let ready = false;
  for (let i = 0; i < 90 && !ready; i++) {
    ready = await page.evaluate(() => !!(window.__game && window.__game.listScenarios)).catch(() => false);
    if (!ready) await new Promise(r => setTimeout(r, 2000));
  }
  if (!ready) throw new Error('window.__game never appeared');
  console.log('page ready');
}
async function relaunchPage() {
  try { await browser?.close(); } catch { /* already dead */ }
  await launchPage();
}
await launchPage();

// ------------------------------------------------------------------ helpers
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

let shotsBroken = null;
async function shoot(label, x, z, distM = 140) {
  if (!DO_SHOTS || shotsBroken) return shotsBroken ? { file: null, error: 'shots disabled: ' + shotsBroken } : null;
  const shotT0 = Date.now();
  try {
    // Timeout race: a hung capture must not stall the whole matrix. The
    // abandoned evaluate may still finish later; its result is discarded.
    const dataUrl = await Promise.race([
      page.evaluate(([cx, cz, d]) => {
        window.__game.setCamera(cx, cz, d);
        return window.__game.snapshotPng();
      }, [x, z, distM]),
      new Promise((_, reject) => setTimeout(
        () => reject(new Error(`snapshotPng timed out after ${SHOT_TIMEOUT_MS / 1000}s`)), SHOT_TIMEOUT_MS)),
    ]);
    const buf = Buffer.from(dataUrl.split(',')[1], 'base64');
    const file = path.join(SHOTS, `observer-${label}.png`);
    writeFileSync(file, buf);
    console.log(`  shot ${label}: ${buf.length}B in ${((Date.now() - shotT0) / 1000).toFixed(1)}s`);
    return { file: path.relative(ROOT, file), bytes: buf.length, wallS: +((Date.now() - shotT0) / 1000).toFixed(1) };
  } catch (e) {
    shotsBroken = String(e.message || e).slice(0, 200);
    console.log(`  shot ${label} FAILED after ${((Date.now() - shotT0) / 1000).toFixed(1)}s: ${shotsBroken} - shots disabled for rest of run`);
    return { file: null, error: shotsBroken };
  }
}

// Merge overlapping flagged 60s windows (per unit, per kind) into episodes.
function episodes(samples, kind) {
  const W = 6; // 6 samples * 10s = 60s window (7 points inclusive)
  const out = [];
  for (const u of samples.units.values()) {
    const pts = u.pts;
    let open = null;
    for (let i = 0; i + W < pts.length; i++) {
      const win = pts.slice(i, i + W + 1);
      const a = win[0], b = win[win.length - 1];
      if (a.men <= 0 || b.men <= 0) continue;
      let pathLen = 0;
      for (let j = 1; j < win.length; j++) pathLen += dist(win[j - 1], win[j]);
      const net = dist(a, b);
      const routing = win.some(p => ['routing', 'destroyed', 'escaped'].includes(p.state));
      let flag = false;
      if (kind === 'stuck') {
        const ordered = win.filter(p => (p.hasDest && Math.hypot(p.destX - p.x, p.destZ - p.z) > 10)
          || p.order === 'melee').length;
        flag = !routing && !win.some(p => p.engaged) && ordered >= 4 && net < 3 && pathLen < 6;
      } else { // circling (routing var also covers destroyed/escaped)
        flag = !routing && pathLen >= 25 && net <= 8;
      }
      if (flag) {
        if (!open) open = { unit: u.name, unitId: u.id, side: u.side, from: a.t, to: b.t, path: pathLen, net };
        else { open.to = b.t; open.path = Math.max(open.path, pathLen); open.net = Math.min(open.net, net); }
      } else if (open) { out.push(open); open = null; }
    }
    if (open) out.push(open);
  }
  return out.map(e => ({ ...e, path: +e.path.toFixed(0), net: +e.net.toFixed(0),
    ratio: e.net > 0 ? +(e.path / e.net).toFixed(1) : null }))
    .sort((x, y) => (y.to - y.from) - (x.to - x.from));
}

async function runGame(id, seed, { shots = DO_SHOTS } = {}) {
  const t0 = Date.now();
  const errStart = errors.length;
  console.log(`starting ${id}/s${seed} ...`);
  let st = await Promise.race([
    page.evaluate(async ({ id, seed }) => {
    let r;
    if (id === 'test') r = await window.__game.startBattle({ aiVsAi: true, difficulty: 'normal', size: 'standard', terrain: 0, seed });
    else r = await window.__game.startScenario(id, 'ai', seed);
      window.__game.setPaused(true); // simulate() steps the sim; stop realtime drift
      window.__game.setSimming(true); // suspend rAF render loop; manual renders only
      return r;
    }, { id, seed }),
    new Promise((_, reject) => setTimeout(
      () => reject(new Error(`start ${id}/s${seed} timed out after 240s (Rapier load / startBattle hang)`)), 240000)),
  ]);
  console.log(`started ${id}/s${seed}: ${st.playerMen}v${st.enemyMen} men, scenario=${st.scenario}`);
  const startA = st.playerMen, startB = st.enemyMen; // playerSide is 'a' in AI-vs-AI
  const units = new Map(); // id -> tracker
  const track = (state) => {
    for (const u of state.units) {
      let tr = units.get(u.id);
      if (!tr) {
        tr = { id: u.id, name: u.name, side: u.side, startMen: u.men,
          pts: [], path: 0, routEpisodes: 0, wasRouting: false,
          engagedSamples: 0, firstRoutT: null };
        units.set(u.id, tr);
      }
      const prev = tr.pts[tr.pts.length - 1];
      if (prev) tr.path += dist(prev, u);
      tr.pts.push({ t: state.battleTime, x: u.x, z: u.z, men: u.men,
        state: u.state, engaged: !!u.engaged, order: u.order, hasDest: !!u.hasDest,
        destX: u.destX, destZ: u.destZ });
      if (u.engaged) tr.engagedSamples++;
      const routing = u.state === 'routing';
      if (routing && !tr.wasRouting) {
        tr.routEpisodes++;
        if (tr.firstRoutT === null) tr.firstRoutT = state.battleTime;
      }
      tr.wasRouting = routing;
      tr.endMen = u.men; tr.endState = u.state; tr.endMorale = u.morale;
    }
  };
  track(st);
  const perf0 = await page.evaluate(() => window.__game.perf()).catch(() => ({}));
  let firstContactT = null, firstCasualtyT = null, firstRoutT = null;
  let nanSeen = !!st.nan, timedOut = false;
  const shotFiles = {};
  let lastCas = 0, stallStart = null, longestStall = 0, stallWindow = null;
  while (!st.winner && st.battleTime < CAP) {
    if ((Date.now() - t0) / 1000 > WALL_CAP) { timedOut = true; break; }
    // 60 sim-s blocks, sampled every 10s inside the page; early-stops at
    // first contact / first rout sample so screenshots land on the event.
    const blockT0 = Date.now();
    const samples = await page.evaluate(
      ({ secs, every, stopOnEngaged, stopOnRout }) =>
        window.__game.simulateSampled(secs, every, { stopOnEngaged, stopOnRout, quiet: true }),
      { secs: Math.min(60, CAP - st.battleTime), every: SAMPLE_S,
        stopOnEngaged: shots && firstContactT === null,
        stopOnRout: shots && firstRoutT === null });
    for (const s of samples) {
      st = s;
      track(st);
      if (st.nan || st.units.some(u => !isFinite(u.x) || !isFinite(u.z))) nanSeen = true;
      if (firstContactT === null && st.units.some(u => u.engaged)) firstContactT = st.battleTime;
      if (firstCasualtyT === null && st.casualties > 0) firstCasualtyT = st.battleTime;
      if (firstRoutT === null && st.units.some(u => u.state === 'routing')) firstRoutT = st.battleTime;
      if (firstCasualtyT !== null && !st.winner) {
        if (st.casualties === lastCas) {
          if (stallStart === null) stallStart = st.battleTime - SAMPLE_S;
          const len = st.battleTime - stallStart;
          if (len > longestStall) { longestStall = len; stallWindow = [stallStart, st.battleTime]; }
        } else stallStart = null;
      }
      lastCas = st.casualties;
    }
    console.log(`  ${id}/s${seed} t=${st.battleTime}s men=${st.playerMen}v${st.enemyMen} cas=${st.casualties} rout=${st.routing} block=${((Date.now() - blockT0) / 1000).toFixed(1)}s wall=${((Date.now() - t0) / 1000).toFixed(0)}s load=${loadavg()[0].toFixed(1)}`);
    if (shots && firstContactT !== null && !shotFiles.contact) {
      const e = st.units.find(u => u.engaged) || st.units[0];
      shotFiles.contact = { t: st.battleTime, ...(await shoot(`${id}-s${seed}-contact`, e.x, e.z)) };
    }
    if (shots && firstRoutT !== null && !shotFiles.rout) {
      const r = st.units.find(u => u.state === 'routing') || st.units[0];
      shotFiles.rout = { t: st.battleTime, ...(await shoot(`${id}-s${seed}-rout`, r.x, r.z)) };
    }
    if (STOP_AFTER_SHOTS && shotFiles.contact && shotFiles.rout) break;
  }
  if (shots && !STOP_AFTER_SHOTS) {
    const alive = st.units.filter(u => u.men > 0);
    const cx = alive.reduce((s, u) => s + u.x, 0) / Math.max(1, alive.length);
    const cz = alive.reduce((s, u) => s + u.z, 0) / Math.max(1, alive.length);
    shotFiles.end = { t: st.battleTime, ...(await shoot(`${id}-s${seed}-end`, cx, cz, 190)) };
  }
  const unitRows = [...units.values()].map(tr => {
    const first = tr.pts[0], last = tr.pts[tr.pts.length - 1];
    const net = dist(first, last);
    return { id: tr.id, name: tr.name, side: tr.side, startMen: tr.startMen, endMen: tr.endMen,
      endState: tr.endState, path: +tr.path.toFixed(0), net: +net.toFixed(0),
      ratio: net > 1 ? +(tr.path / net).toFixed(1) : null,
      engagedS: tr.engagedSamples * SAMPLE_S, routEpisodes: tr.routEpisodes,
      firstRoutT: tr.firstRoutT };
  });
  const row = {
    id, seed, scenario: st.scenario, winner: st.winner, objective: st.objective,
    duration: st.battleTime, startA, startB, endA: st.playerMen, endB: st.enemyMen,
    fightA: st.playerFighting, fightB: st.enemyFighting,
    casA: startA - st.playerMen, casB: startB - st.enemyMen,
    firstContactT, firstCasualtyT, firstRoutT,
    routEpisodes: unitRows.reduce((s, u) => s + u.routEpisodes, 0),
    unitsRouted: unitRows.filter(u => u.routEpisodes > 0).length,
    routingAtEnd: st.routing, routedEver: st.routedEver,
    longestCasualtyStallS: longestStall, stallWindow,
    stuck: episodes({ units }, 'stuck'),
    circling: episodes({ units }, 'circling'),
    worstPathNet: [...unitRows].filter(u => u.ratio !== null)
      .sort((a, b) => b.ratio - a.ratio).slice(0, 3),
    neverEngagedAlive: unitRows.filter(u => u.engagedS === 0 && u.endMen > 0)
      .map(u => `${u.name} (${u.side}, ${u.endMen} men, path ${u.path}m)`),
    nan: nanSeen, timedOut, partial: STOP_AFTER_SHOTS && !st.winner, errors: errors.slice(errStart),
    perf: await page.evaluate((p0) => { const p = window.__game.perf();
      const d = {}; for (const k of Object.keys(p)) d[k] = Math.round(p[k] - (p0[k] || 0)); return d; }, perf0).catch(() => null),
    shots: shotFiles, wallS: +((Date.now() - t0) / 1000).toFixed(1),
    units: unitRows,
  };
  console.log(`${id}/s${seed}: winner=${row.winner || 'NONE'} t=${row.duration}s ` +
    `A ${startA}->${row.endA} B ${startB}->${row.endB} cas=${row.casA}+${row.casB} ` +
    `contact=${firstContactT} rout=${firstRoutT} routEp=${row.routEpisodes} ` +
    `stall=${longestStall}s stuck=${row.stuck.length} circling=${row.circling.length} ` +
    `nan=${nanSeen} err=${row.errors.length} wall=${row.wallS}s${timedOut ? ' WALL-CAP-TIMEOUT' : ''}`);
  for (const e of row.stuck) console.log(`  WARN stuck: ${e.unit} #${e.unitId} (${e.side}) ${e.from}-${e.to}s path=${e.path}m net=${e.net}m`);
  for (const e of row.circling) console.log(`  WARN circling: ${e.unit} #${e.unitId} (${e.side}) ${e.from}-${e.to}s path=${e.path}m net=${e.net}m ratio=${e.ratio}`);
  return row;
}

// -------------------------------------------------------------------- runs
let results = { generated: new Date().toISOString(), cap: CAP, games: [], rerun: null };
if (process.env.OBS_RESUME === '1' && existsSync(OUT)) {
  try { results = JSON.parse(readFileSync(OUT, 'utf8')); } catch { /* start fresh */ }
  // Timed-out rows are not results: drop them so resume retries the game.
  results.games = (results.games || []).filter(g => !g.timedOut && !g.crashed && !g.partial);
  console.log(`resume: ${results.games.length} games already in ${OUT}`);
}
const done = new Set(results.games.map(g => `${g.id}:${g.seed}`));
const checkpoint = () => writeFileSync(OUT, JSON.stringify(results, null, 1));
console.log(`observer QA: ${IDS.join(', ')} x seeds ${SEEDS.join(',')} (cap ${CAP} sim-s, sample ${SAMPLE_S}s)`);
for (const seed of SEEDS) {
  for (const id of IDS) {
    if (done.has(`${id}:${seed}`)) { console.log(`skip ${id}/s${seed} (resumed)`); continue; }
    let row = null;
    for (let attempt = 1; attempt <= 2 && !row; attempt++) {
      try { row = await runGame(id, seed); }
      catch (e) {
        console.log(`CRASH ${id}/s${seed} attempt ${attempt}: ${String(e.message || e).slice(0, 200)}`);
        if (attempt === 2) row = { id, seed, crashed: true, winner: null,
          error: String(e.message || e).slice(0, 300), stuck: [], circling: [], errors: [] };
        await relaunchPage().catch(err => console.log('relaunch failed: ' + err.message));
      }
    }
    results.games.push(row);
    checkpoint();
  }
}

let rerunIdentical = null;
if (DO_RERUN && results.games.length) {
  const first = results.games[0];
  console.log(`determinism re-run: ${first.id}/s${first.seed}`);
  let again;
  try { again = await runGame(first.id, first.seed, { shots: false }); }
  catch (e) { console.log('determinism re-run crashed: ' + String(e.message || e).slice(0, 200));
    results.rerun = { id: first.id, seed: first.seed, identical: null, crashed: true };
    checkpoint(); again = null; }
  if (again) {
  rerunIdentical = again.winner === first.winner && again.duration === first.duration &&
    again.endA === first.endA && again.endB === first.endB &&
    again.casA === first.casA && again.casB === first.casB &&
    again.routEpisodes === first.routEpisodes;
  results.rerun = { id: first.id, seed: first.seed, identical: rerunIdentical,
    winner: again.winner, duration: again.duration, endA: again.endA, endB: again.endB };
  checkpoint();
  console.log(`determinism re-run ${first.id}/s${first.seed}: ${rerunIdentical ? 'IDENTICAL' : 'DIFFERS'}`);
  }
}

await browser.close();
fwd.kill();
server.close();

const bad = results.games.filter(g => (!g.winner && !g.partial) || g.nan || (g.errors || []).length || g.timedOut || g.crashed);
console.log(`\n${results.games.length} games, ${bad.length} failed (unresolved/NaN/errors/timeout), ` +
  `stuck episodes=${results.games.reduce((s, g) => s + g.stuck.length, 0)}, ` +
  `circling episodes=${results.games.reduce((s, g) => s + g.circling.length, 0)}, ` +
  `rerun=${rerunIdentical === null ? 'skipped' : rerunIdentical ? 'identical' : 'DIFFERS'}`);
console.log(`results: ${OUT}`);
process.exit(bad.length || rerunIdentical === false ? 1 : 0);
