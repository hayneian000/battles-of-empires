#!/usr/bin/env node
// Idle-player eval for Battles of Empires (lane Q: AI passivity).
//
// Run:  npm run build && node scripts/qa-idle-player.mjs
// Env:  IDLE_ONLY=agincourt,hastings   scenario subset (default: all listed)
//       IDLE_SIDES=a,b                 idle player sides (default both)
//       IDLE_DIFF=easy,normal,hard     difficulties (default all three)
//       IDLE_OBSERVER=1                add one AI-vs-AI observer row per
//                                      scenario (normal/even terms)
//       IDLE_CAP=960                   sim-second cap per run
//       IDLE_PORT=4241                 local static-server port
//       IDLE_OUT=/tmp/idle-player-results.json  checkpoint (after every run)
//       IDLE_RESUME=1                  skip runs already in IDLE_OUT
//       IDLE_WALL_CAP=1500             wall-second cap per run
//
// The human side is started and then never ordered: default behavior
// (return fire, face threat, skirmish fallback) still runs, exactly as
// an idle player experiences it. Posture comes from the PURE POSTURE
// CORE in src/ai.ts (extracted + transpiled, single source of truth):
// an idle ATTACKER or EVEN side should lose - doing nothing must not
// win a battle you have to attack in. That is the gate on normal and
// hard (easy is reported: a weak AI may legitimately fail to punish).
// An idle DEFENDER is nuanced - holding a ridge/works/stakes by
// standing still is sometimes the historical result - so defender
// rows are reported, never gated. Observer rows report winner,
// duration, first casualty/contact, longest quiet stretch and engaged
// fraction; unresolved/NaN/page errors fail.
//
// Difficulty reaches historical battles through the additive
// startScenario(id, side, seed, difficulty) debug parameter. Custom
// battle men stay even here (difficulty = AI morale/quality/reaction/
// terrain competence, as in historical battles).
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const PORT = Number(process.env.IDLE_PORT || 4241);
const CAP = Number(process.env.IDLE_CAP || 960);
const WALL_CAP = Number(process.env.IDLE_WALL_CAP || 1500);
const OUT = process.env.IDLE_OUT || '/tmp/idle-player-results.json';
const ONLY = process.env.IDLE_ONLY
  ? process.env.IDLE_ONLY.split(',').map(s => s.trim()).filter(Boolean) : null;
const SIDES = (process.env.IDLE_SIDES || 'a,b').split(',').map(s => s.trim()).filter(Boolean);
const DIFFS = (process.env.IDLE_DIFF || 'easy,normal,hard').split(',').map(s => s.trim()).filter(Boolean);
const OBSERVER = process.env.IDLE_OBSERVER === '1';

if (!existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/index.html missing - run `npm run build` first');
  process.exit(2);
}

// Posture table: extract the pure core from src/ai.ts exactly as the
// game runs it (same pattern as tests/ai-stall.test.mjs).
function postureCore() {
  const src = readFileSync(path.join(ROOT, 'src/ai.ts'), 'utf8');
  const a = src.indexOf('// === PURE POSTURE CORE BEGIN ===');
  const b = src.indexOf('// === PURE POSTURE CORE END ===');
  if (a < 0 || b <= a) throw new Error('PURE POSTURE CORE markers missing in src/ai.ts');
  const js = ts.transpileModule(src.slice(a, b), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  new Function('module', 'exports', js)(mod, mod.exports);
  return mod.exports;
}
const { postureOf } = postureCore();

// ------------------------------------------------------------------ server
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  let rel = decodeURIComponent(u.pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const f = path.join(DIST, rel);
  if (f.startsWith(DIST) && existsSync(f) && !f.endsWith('/')) {
    try { res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(readFileSync(f)); return; } catch { /* fall through */ }
  }
  res.writeHead(404); res.end('nf');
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

// -------------------------------------------------------------------- runs
async function runOne(id, side, difficulty) {
  // side: 'a' | 'b' idle player, or 'ai' observer AI-vs-AI.
  const key = `${id}|${side}|${difficulty}`;
  const t0 = Date.now();
  const errStart = errors.length;
  let st = await page.evaluate(async ({ id, side, difficulty }) => {
    const r = await window.__game.startScenario(id, side, undefined, difficulty);
    window.__game.setPaused(true);
    window.__game.setSimming(true); // suspend rAF render loop between chunks
    return r;
  }, { id, side, difficulty });
  const flip = side === 'b';
  const startA = flip ? st.enemyMen : st.playerMen;
  const startB = flip ? st.playerMen : st.enemyMen;
  // Observer metrics from 15s samples.
  let firstCasualty = null, firstContact = null, lastCasualtyT = 0, lastCas = 0;
  let longestQuiet = 0, engagedSamples = 0, samples = 0;
  const track = (s) => {
    samples++;
    if (s.units.some(u => u.engaged)) {
      engagedSamples++;
      if (firstContact === null) firstContact = s.battleTime;
    }
    if (s.casualties > lastCas) {
      if (firstCasualty === null) firstCasualty = s.battleTime;
      else longestQuiet = Math.max(longestQuiet, s.battleTime - lastCasualtyT);
      lastCas = s.casualties; lastCasualtyT = s.battleTime;
    }
  };
  while (!st.winner && st.battleTime < CAP) {
    if ((Date.now() - t0) / 1000 > WALL_CAP) throw new Error(`wall cap ${WALL_CAP}s`);
    const chunk = Math.min(120, CAP - st.battleTime);
    const sampled = await page.evaluate(
      ({ chunk }) => window.__game.simulateSampled(chunk, 15, { quiet: true }),
      { chunk });
    for (const s of sampled) track(s);
    st = sampled[sampled.length - 1];
    console.log(`  ${key} t=${st.battleTime}s men=${st.playerMen}v${st.enemyMen} cas=${st.casualties} winner=${st.winner || '-'}`);
  }
  if (firstCasualty !== null && !st.winner)
    longestQuiet = Math.max(longestQuiet, st.battleTime - lastCasualtyT);
  const endA = flip ? st.enemyMen : st.playerMen;
  const endB = flip ? st.playerMen : st.enemyMen;
  const idlePosture = side === 'ai' ? 'observer' : postureOf(id, side);
  const idleWon = side !== 'ai' && st.winner === side;
  const row = {
    key, id, side, difficulty, idlePosture,
    winner: st.winner || null, duration: st.battleTime,
    startA, startB, endA, endB, casA: startA - endA, casB: startB - endB,
    firstCasualty, firstContact, longestQuiet,
    engagedFrac: samples ? +(engagedSamples / samples).toFixed(2) : 0,
    idleWon, nan: st.nan, wallS: +((Date.now() - t0) / 1000).toFixed(1),
    errors: errors.slice(errStart),
  };
  row.verdict = !row.winner ? 'UNRESOLVED'
    : side === 'ai' ? 'observer'
    : idlePosture === 'defender' ? (idleWon ? 'idle defender held (nuanced)' : 'idle defender beaten')
    : idleWon ? 'FAIL idle attacker/even won' : 'idle attacker/even lost (ok)';
  console.log(`${key.padEnd(28)} posture=${idlePosture} winner=${row.winner || 'NONE'} t=${row.duration}s ` +
    `A ${startA}->${endA} B ${startB}->${endB} firstCas=${firstCasualty} contact=${firstContact} ` +
    `quiet=${longestQuiet} engaged=${row.engagedFrac} wall=${row.wallS}s ${row.verdict}`);
  return row;
}

const listed = await page.evaluate(() => window.__game.listScenarios());
let ids = [...new Set(listed)];
if (ONLY) ids = ids.filter(id => ONLY.includes(id));
const jobs = [];
for (const id of ids) {
  if (OBSERVER) jobs.push([id, 'ai', 'normal']);
  for (const side of SIDES) for (const d of DIFFS) jobs.push([id, side, d]);
}
console.log(`idle-player eval: ${jobs.length} runs (${ids.join(', ')}) cap=${CAP} sim-s`);

let rows = [];
if (process.env.IDLE_RESUME === '1' && existsSync(OUT)) {
  try { rows = JSON.parse(readFileSync(OUT, 'utf8')).rows || []; } catch { rows = []; }
  console.log(`resume: ${rows.length} rows in ${OUT}`);
}
const done = new Set(rows.map(r => r.key));
for (const [id, side, difficulty] of jobs) {
  const key = `${id}|${side}|${difficulty}`;
  if (done.has(key)) { console.log(`skip ${key} (resume)`); continue; }
  let row = null;
  for (let attempt = 0; attempt < 2 && !row; attempt++) {
    try { row = await runOne(id, side, difficulty); }
    catch (e) {
      console.log(`${key} attempt ${attempt + 1} failed: ${String(e.message || e).slice(0, 200)}`);
      if (attempt === 0) await relaunchPage().catch(() => {});
    }
  }
  if (!row) row = { key, id, side, difficulty, winner: null, verdict: 'ERROR', errors: ['run failed twice'] };
  rows.push(row);
  writeFileSync(OUT, JSON.stringify({ generated: new Date().toISOString(), rows }, null, 1));
}

// ------------------------------------------------------------------ report
const md = [
  '| Scenario | Idle side | Posture | Difficulty | Winner | t (sim-s) | Men A | Men B | First cas | Contact | Quiet | Engaged | Verdict |',
  '|---|---|---|---|---|---:|---|---|---:|---:|---:|---:|---|',
  ...rows.map(r => `| ${r.id} | ${r.side} | ${r.idlePosture || '-'} | ${r.difficulty} | ${r.winner || '**none**'} | ${r.duration ?? '-'} | ` +
    `${r.endA ?? '-'} / ${r.startA ?? '-'} | ${r.endB ?? '-'} / ${r.startB ?? '-'} | ${r.firstCasualty ?? '-'} | ${r.firstContact ?? '-'} | ` +
    `${r.longestQuiet ?? '-'} | ${r.engagedFrac ?? '-'} | ${r.verdict || '-'} |`),
].join('\n');
console.log('\n' + md);
const gateFails = rows.filter(r => r.side !== 'ai' && r.idlePosture !== 'defender'
  && r.idleWon && r.difficulty !== 'easy');
const easyIdleWins = rows.filter(r => r.side !== 'ai' && r.idlePosture !== 'defender'
  && r.idleWon && r.difficulty === 'easy');
const defenderRows = rows.filter(r => r.idlePosture === 'defender');
const unresolved = rows.filter(r => !r.winner);
const nanRows = rows.filter(r => r.nan);
console.log(`\nsummary: ${rows.length} runs; idle attacker/even wins normal+hard=${gateFails.length} (gate), ` +
  `easy=${easyIdleWins.length} (reported); idle defender held ${defenderRows.filter(r => r.idleWon).length}/${defenderRows.length} (nuanced); ` +
  `unresolved=${unresolved.length}; NaN=${nanRows.length}; page errors=${errors.length}`);
for (const r of gateFails) console.log(`  GATE FAIL ${r.key} winner=${r.winner} t=${r.duration}`);
console.log(`checkpoint: ${OUT}`);
await browser.close().catch(() => {});
fwd.kill(); server.close();
process.exit(gateFails.length || unresolved.length || nanRows.length || errors.length ? 1 : 0);
