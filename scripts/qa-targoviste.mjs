#!/usr/bin/env node
// Targoviste raid observer measure: AI-vs-AI over seeds, sampled every
// 5 sim-s. Reports duration/winner/casualties plus the raid shape the
// Dec 25 tuning targets: alarm-wave crossing times, first contact,
// how many camp units ever engaged, deepest raider penetration, and
// whether the sultan's tent was struck (objective text).
// Run: npm run build && node scripts/qa-targoviste.mjs
// Env: TARG_SEEDS=1,2,.. (default 1..20) TARG_CAP=700 TARG_PORT=4291
//      TARG_OUT=/tmp/targoviste.json (checkpoint after every game)
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync, writeFileSync, appendFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const PORT = Number(process.env.TARG_PORT || 4291);
const CAP = Number(process.env.TARG_CAP || 700);
const OUT = process.env.TARG_OUT || '/tmp/targoviste-observer.json';
const LOG = process.env.TARG_LOG || '/tmp/targ-progress.log';
const log = (m) => { console.log(m); try { appendFileSync(LOG, m + '\n'); } catch {} };
const SEEDS = (process.env.TARG_SEEDS
  || Array.from({ length: 20 }, (_, i) => i + 1).join(','))
  .split(',').map(s => Number(s.trim())).filter(Number.isFinite);
if (!existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/index.html missing - run `npm run build` first');
  process.exit(2);
}
const MIME = { '.html': 'text/html', '.js': 'text/javascript',
  '.css': 'text/css', '.wasm': 'application/wasm' };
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
const fwd = spawn('node', ['forwarder.mjs'],
  { cwd: '/home/hatch/workspace/browser-fix', stdio: 'ignore' });
await new Promise(r => setTimeout(r, 700));
const policy = '/home/hatch/workspace/browser-fix/policy.txt';
const sha = createHash('sha256').update(readFileSync(policy)).digest('hex');
// Fresh browser per seed: renderer memory grows across startBattle
// calls and a shared page hung after ~5 games under VM contention.
const errors = [];
async function launchPage() {
  const browser = await chromium.launch({
    executablePath: '/opt/meta-chromium/chrome',
    args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
      '--ignore-certificate-errors', '--proxy-server=http://127.0.0.1:18080',
      `--hatch-webgl-allowed-domains-file=${policy}`,
      `--hatch-webgl-allowed-domains-sha256=${sha}`],
  });
  const page = await browser.newPage({ viewport: { width: 384, height: 256 } });
  page.setDefaultTimeout(300000);
  page.on('pageerror', e => { errors.push('pageerror: ' + e.message); log('PAGEERROR ' + e.message); });
  page.on('console', m => { if (m.type() === 'error') { errors.push('console: ' + m.text()); log('CONSOLE ' + m.text()); } });
  await page.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.hostname === 'example.com') {
      try {
        const body = await new Promise((resolve, reject) => {
          http.get({ host: '127.0.0.1', port: PORT,
            path: u.pathname + u.search, headers: route.request().headers() },
            r => { const c = []; r.on('data', d => c.push(d));
              r.on('end', () => resolve({ status: r.statusCode,
                headers: { 'content-type': r.headers['content-type'] },
                body: Buffer.concat(c) })); }).on('error', reject);
        });
        await route.fulfill(body);
      } catch { await route.abort().catch(() => {}); }
    } else await route.continue().catch(() => {});
  });
  log('goto');
  await page.goto('https://example.com/?quality=low',
    { waitUntil: 'commit', timeout: 120000 });
  log('goto done, waiting __game');
  let ready = false;
  for (let i = 0; i < 90 && !ready; i++) {
    ready = await page.evaluate(() => !!window.__game?.listScenarios).catch(() => false);
    if (!ready) await new Promise(r => setTimeout(r, 2000));
  }
  if (!ready) throw new Error('window.__game never appeared');
  log('page ready');
  return { browser, page };
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2]
    : Math.round((s[s.length / 2 - 1] + s[s.length / 2]) / 2);
};
let rows = [];
if (process.env.TARG_RESUME === '1' && existsSync(OUT)) {
  try { rows = JSON.parse(readFileSync(OUT, 'utf8')).rows || []; } catch { rows = []; }
  console.log(`resume: ${rows.length} rows in ${OUT}`);
}
const { browser, page } = await launchPage();
for (const seed of SEEDS) {
  if (rows.some(r => r.seed === seed)) { console.log(`skip s${seed} (resumed)`); continue; }
  const err0 = errors.length;
  let st = await page.evaluate(async (seed) => {
    const r = await window.__game.startScenario('targoviste', 'ai', seed);
    window.__game.setPaused(true);
    window.__game.setSimming(true);
    return r;
  }, seed);
  log(`s${seed} started ${st.playerMen}v${st.enemyMen}`);
  const startA = st.playerMen, startB = st.enemyMen;
  const alarmAt = { 25: null, 50: null, 75: null, 100: null };
  let firstContact = null, deepestZ = -999, tentStruckAt = null;
  const engagedEver = new Set(), engagedSamples = {};
  const track = (s) => {
    for (const th of [25, 50, 75, 100])
      if (alarmAt[th] === null && s.alarm >= th) alarmAt[th] = s.battleTime;
    if (firstContact === null && s.units.some(u => u.engaged))
      firstContact = s.battleTime;
    if (tentStruckAt === null && /tent struck/.test(s.objective || ''))
      tentStruckAt = s.battleTime;
    for (const u of s.units) {
      if (u.side === 'a' && u.z > deepestZ && !/Gale/.test(u.name))
        deepestZ = u.z;
      if (u.engaged) {
        engagedEver.add(`${u.side}:${u.id}:${u.name}`);
        engagedSamples[u.side] = (engagedSamples[u.side] || 0) + 1;
      }
    }
  };
  track(st);
  while (!st.winner && st.battleTime < CAP) {
    const samples = await page.evaluate(
      (secs) => window.__game.simulateSampled(secs, 5, { quiet: true }),
      Math.min(15, CAP - st.battleTime));
    for (const s of samples) { st = s; track(st); }
    if (!samples.length) break;
    log(`  s${seed} t=${st.battleTime} men=${st.playerMen}v${st.enemyMen} ` +
      `alarm=${st.alarm} cas=${st.casualties} winner=${st.winner || '-'}`);
  }
  const vlad = st.units.find(u => /Vlad/.test(u.name) && u.side === 'a');
  const sultan = st.units.find(u => /Mehmed/.test(u.name));
  const supplies = Number((st.objective.match(/Supplies burned: (\d+)/) || [])[1] ?? -1);
  const row = {
    seed, winner: st.winner, duration: st.battleTime,
    startA, startB, endA: st.playerMen, endB: st.enemyMen,
    casA: startA - st.playerMen, casB: startB - st.enemyMen,
    fightA: st.playerFighting, fightB: st.enemyFighting,
    alarm: st.alarm, alarmAt, firstContact, tentStruckAt, supplies,
    deepestRaiderZ: deepestZ,
    engagedUnitsA: [...engagedEver].filter(k => k.startsWith('a:')).length,
    engagedUnitsB: [...engagedEver].filter(k => k.startsWith('b:')).length,
    engagedSamplesA: engagedSamples.a || 0,
    engagedSamplesB: engagedSamples.b || 0,
    vlad: vlad && { x: vlad.x, z: vlad.z, men: vlad.men, state: vlad.state },
    sultan: sultan && { x: sultan.x, z: sultan.z, men: sultan.men, state: sultan.state },
    objective: st.objective, nan: st.nan, errors: errors.slice(err0),
  };
  rows.push(row);
  writeFileSync(OUT, JSON.stringify({ rows }, null, 1));
  log(`s${seed}: winner=${row.winner || 'NONE'} t=${row.duration}s ` +
    `casA=${row.casA}/${startA} casB=${row.casB}/${startB} alarm=${row.alarm} ` +
    `alarm25/50/75/100=${alarmAt[25]}/${alarmAt[50]}/${alarmAt[75]}/${alarmAt[100]} ` +
    `contact=${firstContact} tentAt=${tentStruckAt} supplies=${supplies} ` +
    `deepZ=${deepestZ} engUnits=${row.engagedUnitsA}v${row.engagedUnitsB} ` +
    `vlad=${vlad?.x},${vlad?.z},${vlad?.state} nan=${row.nan} err=${row.errors.length}`);
}
await browser.close().catch(() => {}); fwd.kill(); server.close();
const done = rows.filter(r => r.winner);
console.log(`\n${rows.length} games: Wallachia(a) ${rows.filter(r => r.winner === 'a').length}` +
  ` Ottoman(b) ${rows.filter(r => r.winner === 'b').length}` +
  ` unresolved ${rows.length - done.length}`);
if (done.length) {
  console.log(`duration med=${median(done.map(r => r.duration))}s ` +
    `range=${Math.min(...done.map(r => r.duration))}-${Math.max(...done.map(r => r.duration))}s`);
  console.log(`casA med=${median(done.map(r => r.casA))} casB med=${median(done.map(r => r.casB))} ` +
    `contact med=${median(done.map(r => r.firstContact ?? 0))}s ` +
    `tentStruck ${done.filter(r => r.tentStruckAt !== null).length}/${done.length}`);
}
console.log(`results: ${OUT}`);
process.exit(rows.some(r => !r.winner || r.nan || r.errors.length) ? 1 : 0);
