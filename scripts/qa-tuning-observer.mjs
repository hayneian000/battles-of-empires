#!/usr/bin/env node
// Tuning-longer observer A/B harness (Dec 24 2026): lean variant of
// qa-observer-games.mjs for VM-contention conditions - page-ready
// wait is 15 min (the stock 180s expired at load 50+ before any
// game started), wall cap per game is hours, checkpoint/resume
// after every game, no screenshots. Same sim path as the stock
// harness: startScenario(id,'ai',seed) / startBattle aiVsAi,
// simulateSampled 60 sim-s blocks sampled every 10s, same row
// fields for winner/duration/casualties/end men/stall/stuck/
// circling so rows compare directly with docs/qa/observer-*.md.
// Env: OBS_ONLY, OBS_SEEDS, OBS_CAP, OBS_PORT, OBS_OUT, OBS_RESUME.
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
const DIST = process.env.OBS_DIST ? path.resolve(process.env.OBS_DIST) : path.join(ROOT, 'dist');
const PORT = Number(process.env.OBS_PORT || 4327);
const CAP = Number(process.env.OBS_CAP || 900);
const WALL_CAP = Number(process.env.OBS_GAME_WALL_CAP || 14400);
const OUT = process.env.OBS_OUT || '/tmp/tuning-observer.json';
const SEEDS = (process.env.OBS_SEEDS || '1').split(',').map(Number);
const IDS = (process.env.OBS_ONLY || 'agincourt').split(',').map(s => s.trim()).filter(Boolean);
if (!existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/index.html missing - run `npm run build` first'); process.exit(2);
}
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
  page = await browser.newPage({ viewport: { width: 384, height: 256 } });
  page.setDefaultTimeout(3600000);
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.hostname === 'example.com') {
      try {
        const body = await new Promise((resolve, reject) => {
          http.get({ host: '127.0.0.1', port: PORT, path: u.pathname + u.search,
            headers: route.request().headers() }, r => {
            const c = [];
            r.on('data', d => c.push(d));
            r.on('end', () => resolve({ status: r.statusCode,
              headers: { 'content-type': r.headers['content-type'] }, body: Buffer.concat(c) }));
          }).on('error', reject);
        });
        await route.fulfill(body);
      } catch { await route.abort().catch(() => {}); }
    } else await route.continue().catch(() => {});
  });
  await page.goto('https://example.com/?quality=low', { waitUntil: 'commit', timeout: 900000 });
  let ready = false;
  for (let i = 0; i < 450 && !ready; i++) {
    ready = await page.evaluate(() => !!(window.__game && window.__game.listScenarios)).catch(() => false);
    if (!ready) await new Promise(r => setTimeout(r, 2000));
  }
  if (!ready) throw new Error('window.__game never appeared (15 min)');
  console.log('page ready, load', loadavg()[0].toFixed(1));
}
await launchPage();

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
function episodes(samples, kind) {
  const W = 6, out = [];
  for (const u of samples.values()) {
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
      } else flag = !routing && pathLen >= 25 && net <= 8;
      if (flag) {
        if (!open) open = { unit: u.name, unitId: u.id, side: u.side, from: a.t, to: b.t };
        else open.to = b.t;
      } else if (open) { out.push(open); open = null; }
    }
    if (open) out.push(open);
  }
  return out;
}

async function runGame(id, seed) {
  const t0 = Date.now();
  console.log(`starting ${id}/s${seed} load=${loadavg()[0].toFixed(1)}`);
  let st = await page.evaluate(async ({ id, seed }) => {
    let r;
    if (id === 'test') r = await window.__game.startBattle({ aiVsAi: true, difficulty: 'normal', size: 'standard', terrain: 0, seed });
    else r = await window.__game.startScenario(id, 'ai', seed);
    window.__game.setPaused(true);
    window.__game.setSimming(true);
    return r;
  }, { id, seed });
  const startA = st.playerMen, startB = st.enemyMen;
  const units = new Map();
  const track = (state) => {
    for (const u of state.units) {
      let tr = units.get(u.id);
      if (!tr) {
        tr = { id: u.id, name: u.name, side: u.side, startMen: u.men, pts: [],
          routEpisodes: 0, wasRouting: false, firstRoutT: null };
        units.set(u.id, tr);
      }
      tr.pts.push({ t: state.battleTime, x: u.x, z: u.z, men: u.men,
        state: u.state, engaged: !!u.engaged, order: u.order, hasDest: !!u.hasDest,
        destX: u.destX, destZ: u.destZ });
      const routing = u.state === 'routing';
      if (routing && !tr.wasRouting) {
        tr.routEpisodes++;
        if (tr.firstRoutT === null) tr.firstRoutT = state.battleTime;
      }
      tr.wasRouting = routing;
      tr.endMen = u.men; tr.endState = u.state;
    }
  };
  track(st);
  let firstContactT = null, firstCasualtyT = null, firstRoutT = null;
  let lastCas = 0, stallStart = null, longestStall = 0, timedOut = false;
  while (!st.winner && st.battleTime < CAP) {
    if ((Date.now() - t0) / 1000 > WALL_CAP) { timedOut = true; break; }
    const samples = await page.evaluate(
      ({ secs, every }) => window.__game.simulateSampled(secs, every, { quiet: true }),
      { secs: Math.min(60, CAP - st.battleTime), every: 10 });
    for (const s of samples) {
      st = s; track(st);
      if (firstContactT === null && st.units.some(u => u.engaged)) firstContactT = st.battleTime;
      if (firstCasualtyT === null && st.casualties > 0) firstCasualtyT = st.battleTime;
      if (firstRoutT === null && st.units.some(u => u.state === 'routing')) firstRoutT = st.battleTime;
      if (firstCasualtyT !== null && !st.winner) {
        if (st.casualties === lastCas) {
          if (stallStart === null) stallStart = st.battleTime - 10;
          longestStall = Math.max(longestStall, st.battleTime - stallStart);
        } else stallStart = null;
      }
      lastCas = st.casualties;
    }
    console.log(`  ${id}/s${seed} t=${st.battleTime}s men=${st.playerMen}v${st.enemyMen} cas=${st.casualties} wall=${((Date.now() - t0) / 1000).toFixed(0)}s load=${loadavg()[0].toFixed(1)}`);
  }
  const unitRows = [...units.values()].map(tr => ({
    id: tr.id, name: tr.name, side: tr.side, startMen: tr.startMen,
    endMen: tr.endMen, endState: tr.endState,
    routEpisodes: tr.routEpisodes, firstRoutT: tr.firstRoutT }));
  const row = { id, seed, winner: st.winner, duration: st.battleTime,
    startA, startB, endA: st.playerMen, endB: st.enemyMen,
    fightA: st.playerFighting, fightB: st.enemyFighting,
    casA: startA - st.playerMen, casB: startB - st.enemyMen,
    firstContactT, firstCasualtyT, firstRoutT,
    routEpisodes: unitRows.reduce((s, u) => s + u.routEpisodes, 0),
    longestCasualtyStallS: longestStall,
    stuck: episodes(units, 'stuck'), circling: episodes(units, 'circling'),
    nan: !!st.nan, timedOut, errors: [...errors],
    wallS: +((Date.now() - t0) / 1000).toFixed(1), units: unitRows };
  console.log(`${id}/s${seed}: winner=${row.winner || 'NONE'} t=${row.duration}s cas=${row.casA}+${row.casB} end=${row.endA}v${row.endB} fight=${row.fightA}v${row.fightB} stall=${longestStall}s stuck=${row.stuck.length} circ=${row.circling.length} wall=${row.wallS}s`);
  return row;
}

let results = { generated: new Date().toISOString(), cap: CAP, games: [] };
if (process.env.OBS_RESUME === '1' && existsSync(OUT)) {
  results = JSON.parse(readFileSync(OUT, 'utf8'));
  results.games = results.games.filter(g => !g.timedOut && !g.crashed);
  console.log(`resume: ${results.games.length} games in ${OUT}`);
}
const done = new Set(results.games.map(g => `${g.id}:${g.seed}`));
const checkpoint = () => writeFileSync(OUT, JSON.stringify(results, null, 1));
for (const seed of SEEDS) for (const id of IDS) {
  if (done.has(`${id}:${seed}`)) { console.log(`skip ${id}/s${seed}`); continue; }
  let row = null;
  for (let attempt = 1; attempt <= 2 && !row; attempt++) {
    try { row = await runGame(id, seed); }
    catch (e) {
      console.log(`CRASH ${id}/s${seed} attempt ${attempt}: ${String(e.message || e).slice(0, 200)}`);
      if (attempt === 2) row = { id, seed, crashed: true, winner: null, stuck: [], circling: [] };
      try { await browser?.close(); } catch {}
      await launchPage().catch(err => console.log('relaunch failed: ' + err.message));
    }
  }
  results.games.push(row); checkpoint();
}
await browser.close(); fwd.kill(); server.close();
console.log(`done: ${results.games.length} games -> ${OUT}`);
