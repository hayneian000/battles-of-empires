#!/usr/bin/env node
// Owed-proof QA run (Dec 22 2026), proof-first order per Ian ("sieges
// later; field battle melee/collision proof first"):
//   Phase 1: melee/collision proof (Roman face-to-face, Hastings
//     shieldwall, cavalry vs square and vs line) + owed proof shots
//     (arrow trails, order lines, flag closeup, camera tilt), with the
//     contact sheet for those battles shot pristine before manipulation.
//   Phase 2: remaining field battles contact sheet + QA sweep, then fresh
//     QA rows for the phase-1 battles.
//   Phase 3 (last/optional): siege contact+QA, siege defender, test
//     battle via menu reload.
// qa.mjs + contact-sheet.mjs each start every battle again; under
// parallel-lane VM contention that starved (page-ready alone took 407s at
// load 34 on Dec 22). One session, one start per battle per phase, and
// results JSON + sheet index rewritten after every scenario so a starved
// run still leaves proof. Not covered: mobile/touch (qa-double.mjs), FPS
// (rAF throttled), bayonet closeup (when combat branches land).
//
// Run:  npm run build && QA_PORT=4231 node scripts/qa-proof2.mjs
// Env:  QA_PORT=4231          local static-server port (unique per lane)
//       QA_SIM_SECONDS=8      sim-seconds fast-forwarded per QA row
//       QA_PHASE=all|proof|field|test   phase subset (resume support)
//       QA_ONLY=id,id         phase-2 field ids subset
//
// Output: docs/qa/contact-sheet/<id>-{start,feature*,unit}.png + index.html
// (contact-sheet.mjs names/format, VISUAL_QA.md), docs/qa/screenshots/
// qa-<id>.png + proof-*.png, docs/qa/qa-proof2-results.json.
// Screenshots gitignored; JSON committed.
//
// Harness: contact-sheet.mjs pattern (playwright-core + browser-fix WebGL
// policy, example.com route interception from dist/, 640x400, rAF 1fps,
// in-page canvas snapshot, CDP fallback; canvas frames exclude HUD DOM).
// Feature positions parsed from scenario literals with flipNS mirror.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, existsSync, statSync, mkdirSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const SHOTS = path.join(ROOT, 'docs', 'qa', 'screenshots');
const SHEET = path.join(ROOT, 'docs', 'qa', 'contact-sheet');
const PORT = Number(process.env.QA_PORT || 4231);
const SIM_SECONDS = Number(process.env.QA_SIM_SECONDS || 8);
const ONLY = process.env.QA_ONLY ? process.env.QA_ONLY.split(',').map(s => s.trim()).filter(Boolean) : null;
mkdirSync(SHOTS, { recursive: true });
mkdirSync(SHEET, { recursive: true });

if (!existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/index.html missing - run `npm run build` first');
  process.exit(2);
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const t0 = Date.now();
const elapsed = () => `${((Date.now() - t0) / 1000).toFixed(0)}s`;

// ------------------------------------------------------- feature positions
const FLIPPED = new Set(['posada', 'rovine', 'vaslui', 'calugareni', 'plevna']); // flipNS battles in src/data/battles/
function parseFeatures() {
  const byId = new Map();
  const battleDir = path.join(ROOT, 'src/data/battles');
  for (const file of readdirSync(battleDir).filter(f => f.endsWith('.ts')).sort()) {
    const src = readFileSync(path.join(battleDir, file), 'utf8');
    const token = /\bid\s*:\s*'([a-z0-9]+)'|\{\s*kind\s*:\s*'(\w+)'\s*,\s*x\s*:\s*(-?[\d.]+)\s*,\s*z\s*:\s*(-?[\d.]+)\s*,\s*w\s*:\s*([\d.]+)\s*,\s*d\s*:\s*([\d.]+)([^}]*)\}/g;
    let current = null, m;
    while ((m = token.exec(src))) {
      if (m[1]) { current = m[1]; if (!byId.has(current)) byId.set(current, []); continue; }
      if (!current) continue;
      const rest = m[7] || '';
      const label = (rest.match(/label\s*:\s*'([^']*)'/) || [])[1] || '';
      const rot = Number((rest.match(/rot\s*:\s*(-?[\d.]+)/) || [])[1] || 0);
      const f = { kind: m[2], x: +m[3], z: +m[4], w: +m[5], d: +m[6], label, rot };
      if (FLIPPED.has(current)) f.z = -f.z;
      byId.get(current).push(f);
    }
  }
  return byId;
}
const FEATURES = parseFeatures();

// ------------------------------------------------------------------ checks
const checks = [];
const errors = [];
const rows = [];       // per-scenario QA rows
const sheetShots = []; // {id, file, label, bytes}
const proofShots = [];
function check(name, ok, detail = '') {
  checks.push({ name, ok: !!ok, detail: String(detail) });
  console.log(`[${elapsed()}] [${ok ? 'PASS' : 'FAIL'}] ${name}${detail ? ' - ' + detail : ''}`);
  return !!ok;
}

// ------------------------------------------------------------------ server
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml' };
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

async function newPage() {
  const ctx = await browser.newContext({ viewport: { width: 640, height: 400 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(300000);
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('pageerror', e => { errors.push('pageerror: ' + e.message); console.log('  PAGEERROR: ' + e.message); });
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
  for (let i = 0; i < 150 && !ready; i++) {
    ready = await page.evaluate(() => !!(window.__game && window.__game.listScenarios)).catch(() => false);
    if (!ready) await sleep(2000);
  }
  check('page loads, window.__game ready', ready);
  if (!ready) throw new Error('window.__game never became ready');
  // rAF throttle + in-page canvas snapshot: see contact-sheet.mjs header.
  await page.evaluate(() => {
    window.__wantFrame = false; window.__frame = null;
    window.requestAnimationFrame = cb => setTimeout(() => {
      try { cb(performance.now()); } finally {
        if (window.__wantFrame) {
          window.__wantFrame = false;
          const c = document.querySelector('#app canvas') || document.querySelector('canvas');
          try { window.__frame = c ? c.toDataURL('image/png') : 'NO-CANVAS'; }
          catch (e) { window.__frame = 'ERR:' + e.message; }
        }
      }
    }, 1000);
  });
  await page.waitForTimeout(800);
  return page;
}

async function capture(page) {
  // Primary: synchronous in-page render+snapshot probe (debug.ts
  // snapshotPng). rAF-scheduled canvas snapshots and CDP surface capture
  // both starved for minutes under parallel-lane load (Dec 22 2026:
  // first contact shot never landed in 25 min). One evaluate, bounded.
  const dataUrl = await page.evaluate(() => window.__game.snapshotPng());
  if (!dataUrl.startsWith('data:image/png')) throw new Error('snapshotPng: ' + dataUrl);
  const buf = Buffer.from(dataUrl.split(',')[1], 'base64');
  if (buf.length <= 20000) throw new Error(`snapshotPng small (${buf.length}B)`);
  return buf;
}

async function shotTo(page, dir, name, label) {
  const cam = await page.evaluate(() => window.__game.getCamera()).catch(() => null);
  if (cam) label += `, yaw ${cam.yaw.toFixed(2)} pitch ${cam.pitch.toFixed(2)}`;
  try {
    const buf = await capture(page);
    writeFileSync(path.join(dir, name), buf);
    console.log(`[${elapsed()}]   ${name} (${Math.round(buf.length / 1024)}KB) - ${label}`);
    check(`screenshot ${name} non-blank (>20KB)`, buf.length > 20000, `${buf.length} bytes`);
    return { file: name, label, bytes: buf.length };
  } catch (e) {
    // A failed capture is a failed check, never a run abort: under VM
    // contention the remaining scenarios/proof still matter.
    check(`screenshot ${name}`, false, e.message.split('\n')[0]);
    return { file: name, label, bytes: 0, error: e.message.split('\n')[0] };
  }
}
const setCam = (page, x, z, dist) =>
  page.evaluate(([x, z, d]) => window.__game.setCamera(x, z, d), [x, z, dist]);
const state = page => page.evaluate(() => window.__game.getState());

function assertBattle(where, st, expectScenario) {
  const okPhase = st.phase === 'battle' || st.phase === 'results';
  check(`${where}: battle running`, okPhase && st.playerMen > 0 && st.enemyMen > 0,
    `phase=${st.phase} scenario=${st.scenario} men=${st.playerMen}v${st.enemyMen} units=${st.playerUnits}v${st.enemyUnits}`);
  if (expectScenario) check(`${where}: scenario id is ${expectScenario}`, st.scenario === expectScenario, `got ${st.scenario}`);
  check(`${where}: no NaN`, st.nan === false);
  return okPhase;
}

async function simulate(page, seconds) {
  let st = await state(page);
  let left = seconds;
  while (left > 0 && !st.winner) {
    const step = Math.min(5, left);
    st = await page.evaluate(s => window.__game.simulate(s), step);
    left -= step;
  }
  return st;
}

// Contact-sheet shots for one started battle (paused, at start state).
async function contactShots(page, id, st) {
  const us = st.units.filter(u => u.men > 0);
  const cx = us.reduce((a, u) => a + u.x, 0) / Math.max(1, us.length);
  const cz = us.reduce((a, u) => a + u.z, 0) / Math.max(1, us.length);
  await setCam(page, Math.round(cx), Math.round(cz), 190);
  sheetShots.push({ id, ...await shotTo(page, SHEET, `${id}-start.png`, `${id} start, battle zoom (190m)`) });

  const feats = FEATURES.get(id) || [];
  let targets = feats.filter(f => f.kind === 'building' || f.kind === 'tower')
    .sort((a, b) => b.w * b.d - a.w * a.d);
  if (!targets.length)
    targets = feats.filter(f => f.kind !== 'woods').sort((a, b) => b.w * b.d - a.w * a.d).slice(0, 1);
  if (!targets.length) check(`${id}: feature parsed from scenario data`, false, 'none parsed');
  for (let i = 0; i < targets.length; i++) {
    const f = targets[i];
    const dist = Math.round(Math.min(95, Math.max(42, Math.max(f.w, f.d) * 2.1)));
    await setCam(page, f.x, f.z, dist);
    const name = i === 0 ? `${id}-feature.png` : `${id}-feature-${i + 1}.png`;
    sheetShots.push({ id, ...await shotTo(page, SHEET, name,
      `${id} ${f.kind}${f.label ? ' "' + f.label + '"' : ''} at (${f.x},${f.z}) ${f.w}x${f.d}, cam ${dist}m`) });
  }

  const u = st.units.find(u2 => u2.side === 'a' && u2.men > 0) || us[0];
  if (u) {
    await setCam(page, u.x, u.z, 42);
    sheetShots.push({ id, ...await shotTo(page, SHEET, `${id}-unit.png`,
      `${id} unit "${u.name}" at (${u.x},${u.z}), cam 42m`) });
  }
}

// ------------------------------------------------------- incremental save
// Results JSON + sheet index are rewritten after every scenario/proof, so
// a run starved by VM contention still leaves usable proof on disk.
let listed = [];
const contactDone = new Set();
function saveResults(final = false) {
  const byId = new Map();
  for (const s of sheetShots) { if (!byId.has(s.id)) byId.set(s.id, []); byId.get(s.id).push(s); }
  const sections = [...byId.entries()].map(([id, list]) => `
<section><h2>${esc(id)}</h2><div class="grid">${list.map(s => `
<figure><a href="${esc(s.file)}"><img src="${esc(s.file)}" loading="lazy" alt="${esc(s.label)}"></a>
<figcaption>${esc(s.file)}<br>${esc(s.label)}</figcaption></figure>`).join('')}
</div></section>`).join('\n');
  writeFileSync(path.join(SHEET, 'index.html'), `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<title>Battles of Empires - visual contact sheet</title>
<style>
body{font-family:system-ui,sans-serif;background:#1c1f26;color:#e8e4da;margin:24px}
h1{font-size:20px} h2{font-size:16px;margin:28px 0 8px;text-transform:capitalize}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(420px,1fr));gap:14px}
figure{margin:0;background:#262a33;padding:8px;border-radius:8px}
img{width:100%;height:auto;display:block;border-radius:4px}
figcaption{font-size:12px;color:#b9b3a4;margin-top:6px;word-break:break-word}
</style></head><body>
<h1>Visual contact sheet - ${new Date().toISOString().slice(0, 10)}</h1>
<p>Field battles first, siege last (Ian, Dec 22 2026: sieges later). Every
battle start at battle zoom, every building/tower closeup, one unit closeup
per battle. Eyeball each frame for clipping / floating / sunk geometry;
process in docs/VISUAL_QA.md. Regenerate:
<code>npm run build &amp;&amp; QA_PORT=4231 node scripts/qa-proof2.mjs</code></p>
${sections}
</body></html>
`);
  const passed = checks.filter(c => c.ok).length;
  const failed = checks.filter(c => !c.ok);
  writeFileSync(path.join(ROOT, 'docs', 'qa', 'qa-proof2-results.json'), JSON.stringify({
    ok: final && failed.length === 0 && errors.length === 0, final,
    date: new Date().toISOString(), simSecondsPerScenario: SIM_SECONDS,
    listedScenarios: listed, passed, failed: failed.length,
    checks, scenarios: rows, contactSheet: sheetShots, proofShots,
    melee: meleeRows, errors, wallMs: Date.now() - t0,
    notes: 'Proof-first order (melee/collision, field contact+QA, siege/test last). ' +
      'Single session; mobile/touch = qa-double.mjs; FPS not measured (rAF throttled).',
  }, null, 2));
  return { passed, failed };
}
const meleeRows = [];

// ------------------------------------------------------------ battle utils
async function startBattleById(page, id, side = 'a') {
  const st = id === 'custom'
    ? await page.evaluate(() => window.__game.startBattle({ difficulty: 'normal', size: 'standard', terrain: 0 }))
    : await page.evaluate(([i, s]) => window.__game.startScenario(i, s), [id, side]);
  assertBattle(id, st, id);
  await page.evaluate(() => window.__game.setPaused(true));
  return st;
}
async function startAndContact(page, id) {
  const st = await startBattleById(page, id);
  if (!contactDone.has(id)) { await contactShots(page, id, st); contactDone.add(id); saveResults(); }
  return st;
}
async function qaRow(page, id, st, simSeconds = SIM_SECONDS) {
  const tStart = Date.now();
  const startMen = { player: st.playerMen, enemy: st.enemyMen };
  st = await simulate(page, simSeconds);
  check(`${id}: simulate(${simSeconds}s) advances clock, no NaN`,
    st.battleTime > 0 && st.nan === false,
    `t=${st.battleTime}s men=${st.playerMen}v${st.enemyMen} cas=${st.casualties} routing=${st.routing} winner=${st.winner || '-'}`);
  await page.evaluate(() => { const s = window.__game.getState(); window.__game.setCamera(s.focus.x, s.focus.z, 130); });
  await shotTo(page, SHOTS, `qa-${id}.png`, `${id} after simulate(${simSeconds}s)`);
  rows.push({ id, startMen, endMen: { player: st.playerMen, enemy: st.enemyMen },
    battleTime: st.battleTime, casualties: st.casualties, routing: st.routing,
    winner: st.winner, nan: st.nan, wallMs: Date.now() - tStart });
  console.log(`[${elapsed()}]   ${id}: ${startMen.player}v${startMen.enemy} -> ${st.playerMen}v${st.enemyMen}, cas=${st.casualties}, t=${st.battleTime}s`);
  saveResults();
  return st;
}
const sideList = (st, side) => st.units.filter(u => u.side === side && u.men > 0);
function pickIdx(st, side, re, fallbackMounted = null) {
  const list = sideList(st, side);
  let i = list.findIndex(u => re.test(u.name));
  if (i < 0 && fallbackMounted !== null) {
    // formationInfo carries mounted; caller passes names to avoid extra trip
    i = list.findIndex(u => fallbackMounted.includes(u.name));
  }
  return i < 0 ? 0 : i;
}
// Teleport foe `dist` metres from friend, on the line toward the foe
// centroid (i.e. in front of the friend's deployment facing), order both
// into each other, simulate until engaged/casualties, screenshot + stats.
async function meleeProof(page, label, st, friendIdx, foeIdx, dist, shotName, maxSim = 28) {
  const friends = sideList(st, 'a'), foes = sideList(st, 'b');
  const fr = friends[friendIdx], fo = foes[foeIdx];
  const ecx = foes.reduce((s, u) => s + u.x, 0) / foes.length;
  const ecz = foes.reduce((s, u) => s + u.z, 0) / foes.length;
  const dx = ecx - fr.x, dz = ecz - fr.z, dl = Math.hypot(dx, dz) || 1;
  const tx = Math.round(fr.x + dx / dl * dist), tz = Math.round(fr.z + dz / dl * dist);
  await page.evaluate(([i, x, z]) => window.__game.debugTeleport(i, x, z, 'b'), [foeIdx, tx, tz]);
  await page.evaluate(([i, x, z]) => window.__game.debugOrder(i, x, z, 'b'), [foeIdx, fr.x, fr.z]);
  await page.evaluate(i => window.__game.selectUnit(i), friendIdx);
  await page.evaluate(([x, z]) => window.__game.orderMove(x, z), [tx, tz]);
  const menBefore = { friend: fr.men, foe: fo.men };
  let engaged = false, cas = 0, simmed = 0, cur = st;
  while (simmed < maxSim && !engaged) {
    cur = await simulate(page, 4); simmed += 4;
    const info = await page.evaluate(() => window.__game.formationInfo());
    engaged = info.some(u => u.engaged && (u.name === fr.name || u.name === fo.name));
    cas = cur.casualties;
    console.log(`[${elapsed()}]   ${label}: sim ${simmed}s engaged=${engaged} cas=${cas} men=${cur.playerMen}v${cur.enemyMen}`);
    if (engaged && cas > 0) break;
  }
  if (engaged) { cur = await simulate(page, 3); simmed += 3; cas = cur.casualties; }
  const coll = await page.evaluate(() => window.__game.collisionStats());
  const info = await page.evaluate(() => window.__game.formationInfo());
  const frNow = info.find(u => u.name === fr.name && u.side === 'a');
  const foNow = info.find(u => u.name === fo.name && u.side === 'b');
  check(`${label}: melee engaged with casualties`, engaged && cas > 0,
    `"${fr.name}" (${frNow?.formation}) vs "${fo.name}" (${foNow?.formation}), sim=${simmed}s cas=${cas}`);
  check(`${label}: collision overlap bounded`, coll.severe <= Math.max(20, coll.men * 0.08),
    `men=${coll.men} overlapPairs=${coll.overlapPairs} severe=${coll.severe} per100=${coll.overlapPer100Men}`);
  check(`${label}: no NaN`, cur.nan === false);
  const cx = frNow ? frNow.x : fr.x, cz = frNow ? frNow.z : fr.z;
  await setCam(page, cx, cz, 48);
  proofShots.push(await shotTo(page, SHOTS, shotName,
    `${label}: "${fr.name}" (${frNow?.formation}, ${frNow?.men} men) vs "${fo.name}" (${foNow?.men} men), cas=${cas}, overlap severe=${coll.severe}/${coll.men}`));
  meleeRows.push({ label, friend: fr.name, foe: fo.name, formation: frNow?.formation,
    menBefore, menAfter: { friend: frNow?.men, foe: foNow?.men },
    engaged, casualties: cas, simSeconds: simmed, collision: coll, shot: shotName });
  saveResults();
  return cur;
}
async function setFormationByName(page, st, side, formation, preferRe) {
  const list = sideList(st, side);
  const order = list.map((u, i) => [preferRe.test(u.name) ? 0 : 1, i])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([, i]) => i);
  for (const i of order) {
    const r = await page.evaluate(([idx, f, s]) => window.__game.debugSetFormation(idx, f, s),
      [i, formation, side]);
    if (r && r.formation === formation) return { idx: i, name: r.name };
  }
  return null;
}

// ==================================================================== run
try {
  const page = await newPage();
  const menuInfo = await page.evaluate(() => ({
    cards: document.querySelectorAll('.sc-card').length,
    menuVisible: !document.getElementById('menu').classList.contains('hidden'),
    scrollWidth: document.documentElement.scrollWidth,
    ids: window.__game.listScenarios(),
  }));
  listed = menuInfo.ids;
  check('menu visible with scenario cards', menuInfo.menuVisible && menuInfo.cards >= 1,
    `cards=${menuInfo.cards} listScenarios=${JSON.stringify(listed)}`);
  check('menu: no horizontal overflow (640px)', menuInfo.scrollWidth <= 641, `scrollWidth=${menuInfo.scrollWidth}`);
  await page.evaluate(() => window.__game.openBriefing('vaslui'));
  await page.waitForTimeout(400);
  const brief = await page.evaluate(() => ({
    visible: !document.getElementById('briefing').classList.contains('hidden'),
    title: document.getElementById('briefTitle').textContent,
  }));
  check('briefing opens (vaslui)', brief.visible && /Vaslui/i.test(brief.title), brief.title);
  saveResults();

  const phase = process.env.QA_PHASE || 'all'; // proof | field | all
  const fieldIds = listed.filter(id => id !== 'siege' && id !== 'custom');
  const proofIds = ['sarmizegetusa', 'hastings', 'agincourt'];

  // ================= PHASE 1: melee/collision + owed proof, field first ==
  if (phase === 'all' || phase === 'proof') {
    // ---- Roman face-to-face: Sarmizegetusa legionary vs Dacian ----
    {
      const st = await startAndContact(page, 'sarmizegetusa');
      const fi = pickIdx(st, 'a', /legion/i);
      const ei = pickIdx(st, 'b', /falx|dacian|warrior|noble/i);
      await meleeProof(page, 'roman-melee', st, fi, ei, 26, 'proof-roman-melee.png');
    }
    // ---- Hastings: contact, tilt, flag, order lines, shieldwall ----
    {
      const st = await startAndContact(page, 'hastings');
      // tilt first: needs no selection, pristine start guarantees it
      const selBefore = await page.evaluate(() => window.__game.selectedNames());
      check('proof-tilt: nothing selected at press (right-drag = tilt)', selBefore.length === 0,
        selBefore.join(', ') || 'none');
      const camBefore = await page.evaluate(() => window.__game.getCamera());
      const ordersBefore = await page.evaluate(() => window.__game.debugInput().orders.length);
      await page.mouse.move(320, 250);
      await page.mouse.down({ button: 'right' });
      for (let i = 1; i <= 8; i++) {
        await page.mouse.move(320 + i * 9, 250 - i * 16);
        await page.waitForTimeout(60);
      }
      await page.mouse.up({ button: 'right' });
      await page.waitForTimeout(400);
      const camAfter = await page.evaluate(() => window.__game.getCamera());
      const selAfter = await page.evaluate(() => window.__game.selectedNames());
      const ordersAfter = await page.evaluate(() => window.__game.debugInput().orders.length);
      check('proof-tilt: right-drag changed pitch and yaw',
        Math.abs(camAfter.pitch - camBefore.pitch) > 0.05 && Math.abs(camAfter.yaw - camBefore.yaw) > 0.02,
        `pitch ${camBefore.pitch.toFixed(2)}->${camAfter.pitch.toFixed(2)} yaw ${camBefore.yaw.toFixed(2)}->${camAfter.yaw.toFixed(2)}`);
      check('proof-tilt: drag issued no order, selected nothing',
        ordersAfter === ordersBefore && selAfter.length === 0,
        `orders ${ordersBefore}->${ordersAfter}, selected=${selAfter.join(', ') || 'none'}`);
      proofShots.push(await shotTo(page, SHOTS, 'proof-camera-tilt.png',
        `hastings after right-drag tilt, pitch ${camAfter.pitch.toFixed(2)} yaw ${camAfter.yaw.toFixed(2)} dist ${Math.round(camAfter.dist)}m`));
      saveResults();

      const u0 = sideList(st, 'a')[0];
      await page.evaluate(() => window.__game.setFlagMode('obvious'));
      await setCam(page, u0.x, u0.z, 22);
      proofShots.push(await shotTo(page, SHOTS, 'proof-flag-closeup.png',
        `hastings flag closeup, unit "${u0.name}" at (${u0.x},${u0.z}), cam 22m, flagMode=obvious`));

      await page.evaluate(() => window.__game.selectUnit(0));
      const sel = await page.evaluate(() => window.__game.selectedNames());
      check('proof-order: unit selected', sel.length > 0, sel.join(', '));
      const dest = { x: u0.x + 25, z: u0.z - 75 };
      await page.evaluate(([x, z]) => window.__game.orderMove(x, z), [dest.x, dest.z]);
      const modes = await page.evaluate(() => window.__game.unitModes());
      check('proof-order: selected unit has move order',
        modes.some(m => m.order && m.order !== 'idle'),
        JSON.stringify(modes.filter(m => m.order && m.order !== 'idle').slice(0, 3)));
      await setCam(page, Math.round((u0.x + dest.x) / 2), Math.round((u0.z + dest.z) / 2), 135);
      proofShots.push(await shotTo(page, SHOTS, 'proof-order-lines.png',
        `hastings order line, "${u0.name}" (${u0.x},${u0.z}) -> (${dest.x},${dest.z}), cam 135m`));
      saveResults();

      // shieldwall melee last (destructive): fresh Hastings so the order
      // above does not pollute it; contact already done, no re-shoot.
      const st2 = await startBattleById(page, 'hastings');
      const sw = await setFormationByName(page, st2, 'a', 'shieldwall', /huscarl|fyrd|spear|thegn/i);
      check('shieldwall: formation set', !!sw, sw ? sw.name : 'no unit allows shieldwall');
      if (sw) {
        await simulate(page, 6); // 5s formation-ready time
        const st3 = await state(page);
        const info = await page.evaluate(() => window.__game.formationInfo());
        const mountedNames = info.filter(u => u.side === 'b' && u.mounted).map(u => u.name);
        const ei = pickIdx(st3, 'b', /knight|cavalry|horsemen/i, mountedNames);
        await meleeProof(page, 'shieldwall-melee', st3, sw.idx, ei, 34, 'proof-shieldwall-melee.png');
      }
    }
    // ---- Arrow trails: Agincourt longbows ----
    {
      const st = await startAndContact(page, 'agincourt');
      const archers = sideList(st, 'a').filter(u => /longbow|archer/i.test(u.name));
      check('proof-arrow: longbow/archer units present', archers.length > 0,
        archers.map(u => u.name).join(', ') || 'none');
      const a0 = archers[0] || sideList(st, 'a')[0];
      const foes = sideList(st, 'b');
      const ecx = foes.reduce((s, u) => s + u.x, 0) / foes.length;
      const ecz = foes.reduce((s, u) => s + u.z, 0) / foes.length;
      const dx = ecx - a0.x, dz = ecz - a0.z, dl = Math.hypot(dx, dz) || 1;
      const tx = Math.round(a0.x + dx / dl * 115), tz = Math.round(a0.z + dz / dl * 115);
      await page.evaluate(([x, z]) => window.__game.debugTeleport(0, x, z, 'b'), [tx, tz]);
      let volley = await page.evaluate(() => window.__game.forceVolley());
      for (let i = 0; i < 6 && !(volley.fired > 0); i++) {
        await simulate(page, 5);
        volley = await page.evaluate(() => window.__game.forceVolley());
      }
      check('proof-arrow: forceVolley fired missile units', volley.fired > 0, `fired=${volley.fired}`);
      await page.evaluate(() => window.__game.simulate(1));
      await setCam(page, Math.round((a0.x + tx) / 2), Math.round((a0.z + tz) / 2), 175);
      proofShots.push(await shotTo(page, SHOTS, 'proof-arrow-trails.png',
        `agincourt longbow volley trails, shooter (${a0.x},${a0.z}) target (${tx},${tz}), fired=${volley.fired}`));
      saveResults();
    }
    // ---- Cavalry vs square, then vs line (1700s custom) ----
    for (const formation of ['square', 'line']) {
      const st = formation === 'square'
        ? await startAndContact(page, 'custom')
        : await startBattleById(page, 'custom');
      const sq = await setFormationByName(page, st, 'a', formation, /line infantry|musketeer|grenadier|infantry/i);
      check(`cav-vs-${formation}: formation set`, !!sq, sq ? sq.name : `no unit allows ${formation}`);
      if (!sq) continue;
      await simulate(page, formation === 'square' ? 8 : 3); // square needs 7s to form
      const st2 = await state(page);
      const info = await page.evaluate(() => window.__game.formationInfo());
      const mountedNames = info.filter(u => u.side === 'b' && u.mounted).map(u => u.name);
      check(`cav-vs-${formation}: enemy cavalry present`, mountedNames.length > 0,
        mountedNames.join(', ') || 'none');
      const ei = pickIdx(st2, 'b', /cavalry|hussar|dragoon|cuirassier/i, mountedNames);
      await meleeProof(page, `cav-vs-${formation}`, st2, sq.idx, ei, 55,
        `proof-cav-vs-${formation}.png`, 36);
    }
  }

  // ================= PHASE 2: field contact sheet + QA sweep =============
  if (phase === 'all' || phase === 'field') {
    const only = ONLY ? fieldIds.filter(id => ONLY.includes(id)) : fieldIds;
    for (const id of only) {
      if (proofIds.includes(id)) continue; // contact done in phase 1
      const st = await startAndContact(page, id);
      await qaRow(page, id, st);
    }
    // Fresh QA rows for proof battles + custom (contact already shot).
    for (const id of [...proofIds, 'custom']) {
      if (ONLY && !ONLY.includes(id)) continue;
      const st = await startBattleById(page, id);
      await qaRow(page, id, st);
    }
  }

  // ================= PHASE 3 (last/optional): siege + test ===============
  if (phase === 'all' || phase === 'test') {
    if (phase === 'all') { const st = await startAndContact(page, 'siege');
    await qaRow(page, 'siege', st);
    const stD = await startBattleById(page, 'siege', 'b');
    await qaRow(page, 'siege-defender', stD, 15); }
    // Test battle needs the menu: reload, click #testBtn (test = custom
    // scenario via UI path). Last because reload is the priciest step.
    await page.goto('https://example.com/?quality=low', { waitUntil: 'commit', timeout: 300000 });
    let ready = false;
    for (let i = 0; i < 150 && !ready; i++) {
      ready = await page.evaluate(() => !!(window.__game && window.__game.listScenarios)).catch(() => false);
      if (!ready) await sleep(2000);
    }
    check('test: page reloads, __game ready', ready);
    if (ready) {
      await page.evaluate(() => {
        window.__wantFrame = false; window.__frame = null;
        window.requestAnimationFrame = cb => setTimeout(() => {
          try { cb(performance.now()); } finally {
            if (window.__wantFrame) {
              window.__wantFrame = false;
              const c = document.querySelector('#app canvas') || document.querySelector('canvas');
              try { window.__frame = c ? c.toDataURL('image/png') : 'NO-CANVAS'; }
              catch (e) { window.__frame = 'ERR:' + e.message; }
            }
          }
        }, 1000);
      });
      await page.evaluate(() => document.getElementById('testBtn').scrollIntoView({ block: 'center' }));
      await page.waitForTimeout(300);
      await page.click('#testBtn', { force: true });
      await page.waitForTimeout(600);
      const stT = await state(page);
      assertBattle('test', stT, 'custom');
      await page.evaluate(() => window.__game.setPaused(true));
      await qaRow(page, 'test', stT);
    }
  }
  await page.context().close();
} catch (e) {
  check('qa-proof2 run completed without exception', false, e.message.split('\n')[0]);
}

// ------------------------------------------------------------------ summary
check('zero console/page errors', errors.length === 0,
  errors.length ? JSON.stringify(errors.slice(0, 6)) : 'none');
const { passed, failed } = saveResults(true);
console.log(`\nQA-PROOF2: ${passed}/${checks.length} checks passed, ${failed.length} failed, ` +
  `${sheetShots.length} contact-sheet shots, ${proofShots.length} proof shots, ` +
  `${rows.length} scenario rows, ${meleeRows.length} melee rows, ${elapsed()} wall`);
for (const f of failed) console.log(`  FAILED: ${f.name} - ${f.detail}`);
console.log('QA_PROOF2_JSON_SUMMARY');
console.log(JSON.stringify({ ok: failed.length === 0 && errors.length === 0, passed,
  failed: failed.length, scenarios: rows.map(r => r.id),
  contactSheetShots: sheetShots.length, proofShots: proofShots.map(p => p.file),
  melee: meleeRows.map(m => m.label), wallMs: Date.now() - t0 }));

await browser.close();
fwd.kill();
server.close();
process.exit(failed.length || errors.length ? 1 : 0);
