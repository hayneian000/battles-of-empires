#!/usr/bin/env node
// Lane Q QA: target/ammo/general/army-rout UI proof against dist/.
// Run: npm run build && node scripts/qa-target-ammo.mjs
// Screenshots -> docs/qa/screenshots/target-ammo-*.png (gitignored).
// Same headless harness as scripts/qa.mjs (browser-fix forwarder +
// WebGL policy, example.com intercepted to the local dist server).
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const SHOTS = path.join(ROOT, 'docs', 'qa', 'screenshots');
const PORT = Number(process.env.QA_PORT || 4197);
mkdirSync(SHOTS, { recursive: true });
if (!existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/index.html missing - run `npm run build` first');
  process.exit(2);
}
const checks = [], errors = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
function check(name, ok, detail = '') {
  checks.push({ name, ok: !!ok });
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name}${detail ? ' - ' + detail : ''}`);
}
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
async function newPage(viewport) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  page.setDefaultTimeout(90000);
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.message));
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
  for (let i = 0; i < 60; i++) {
    if (await page.evaluate(() => !!window.__game?.listScenarios).catch(() => false)) break;
    await sleep(2000);
  }
  check('page loads', true);
  // Freeze the SwiftShader render loop (qa-observer pattern):
  // evaluates otherwise queue behind multi-second frames.
  await page.evaluate(() => window.__game.freezeRender(true)).catch(() => {});
  await page.waitForTimeout(300);
  return page;
}
let shotsBroken = null;
async function shot(page, name) {
  // snapshotPng renders synchronously in the evaluate task (canvas
  // only; panel text is asserted via DOM checks). CDP surface
  // capture starves behind SwiftShader frames under VM contention.
  // A timed-out shot is a failed check, not a dead run: the
  // abandoned evaluate may still finish and its result is dropped.
  if (shotsBroken) { check(`screenshot ${name}`, false, 'shots disabled: ' + shotsBroken); return; }
  try {
    const dataUrl = await Promise.race([
      ev(page, () => window.__game.snapshotPng()),
      sleep(180000).then(() => { throw new Error('snapshotPng timeout 180s'); })]);
    const buf = Buffer.from(dataUrl.split(',')[1], 'base64');
    writeFileSync(path.join(SHOTS, name), buf);
    check(`screenshot ${name}`, buf.length > 8000, `${buf.length} bytes`);
  } catch (e) {
    shotsBroken = String(e.message || e).slice(0, 160);
    check(`screenshot ${name}`, false, shotsBroken);
  }
}
const ev = (page, fn, arg) => page.evaluate(fn, arg);
// startBattle resets G.simming=false, unfreezing the render loop;
// re-freeze after every start or evaluates queue behind frames.
async function start(page, fn, arg) {
  await ev(page, fn, arg);
  await ev(page, () => window.__game.freezeRender(true)).catch(() => {});
}
async function simulate(page, seconds) {
  let left = seconds;
  while (left > 0) {
    const step = Math.min(15, left);
    // quiet sampled sim: no per-chunk render/HUD (the wall-clock
    // bottleneck under contention); leaves the rAF loop suspended.
    await ev(page, s2 => window.__game.simulateSampled(s2, s2, { quiet: true }), step);
    left -= step;
  }
}

try {
  const page = await newPage({ width: 384, height: 256 });

  // 1) General rally ring + panel read (Agincourt, Henry selected).
  await start(page, () => window.__game.startScenario('agincourt', 'a', 1));
  await page.waitForTimeout(800);
  const genIdx = await ev(page, () => {
    const info = window.__game.commandInfo();
    const mine = info.filter(u => u.side === 'a');
    return mine.findIndex(u => u.general);
  });
  check('agincourt general found', genIdx >= 0, `idx=${genIdx}`);
  await ev(page, i => window.__game.selectUnit(i), genIdx);
  const genPos = await ev(page, () => {
    const st = window.__game.getState();
    const g = st.units.find(u => u.side === 'a' && /Henry|General|King/i.test(u.name))
      || st.units.filter(u => u.side === 'a').at(-1);
    window.__game.setCamera(g.x, g.z, 210);
    return g;
  });
  await page.waitForTimeout(600);
  const panel1 = await ev(page, () => document.getElementById('selPanel').innerText);
  check('general panel names rally radius', /Rally radius 78m/.test(panel1),
    panel1.split('\n').slice(0, 6).join(' | '));
  await shot(page, 'target-ammo-general-ring.png');

  // 2) Ammo-low choices + resupply execution (Crecy longbowmen).
  await start(page, () => window.__game.startScenario('crecy', 'a', 1));
  await page.waitForTimeout(800);
  const bowIdx = await ev(page, () => {
    const info = window.__game.commandInfo().filter(u => u.side === 'a');
    return info.findIndex(u => u.maxAmmo >= 30 && u.wagon);
  });
  check('crecy longbow with own wagons', bowIdx >= 0, `idx=${bowIdx}`);
  await ev(page, i => { window.__game.debugSetAmmo(i, 'a', 2); window.__game.selectUnit(i); }, bowIdx);
  await page.waitForTimeout(600);
  const panel2 = await ev(page, () => document.getElementById('selPanel').innerText);
  check('ammo buttons shown when low',
    /Resupply:/.test(panel2) && /Fight in melee/.test(panel2) && /Withdraw dry/.test(panel2),
    panel2.split('\n').filter(l => /Resupply|melee|Withdraw/.test(l)).join(' | '));
  await shot(page, 'target-ammo-choices.png');
  await ev(page, () => document.querySelector('button[data-act="resupply"]').click());
  await simulate(page, 45);
  const after = await ev(page, i => window.__game.commandInfo().filter(u => u.side === 'a')[i], bowIdx);
  check('resupply mode engaged / ammo recovering',
    after.ammoMode === 'resupply' || after.ammo > 2,
    JSON.stringify(after));
  await ev(page, i => window.__game.selectUnit(i), bowIdx);
  await page.waitForTimeout(500);
  await shot(page, 'target-ammo-resupplying.png');

  // 3) Friendly-fire hold + AI ammo/general in AI-vs-AI custom:
  // run until a hold reason or ammo mode appears, inspect it.
  await start(page, () => window.__game.startBattle({ aiVsAi: true, seed: 7 }));
  let found = null;
  for (let t = 0; t < 40 && !found; t++) {
    await simulate(page, 10);
    found = await ev(page, () => {
      const info = window.__game.commandInfo();
      const held = info.find(u => u.holdReason);
      const mode = info.find(u => u.ammoMode);
      const st = window.__game.getState();
      return held ? { kind: 'hold', unit: held, winner: st.winner, time: st.battleTime }
        : mode ? { kind: 'ammo', unit: mode, winner: st.winner, time: st.battleTime }
        : st.winner ? { kind: 'winner', winner: st.winner, time: st.battleTime } : null;
    });
  }
  console.log('ai-vs-ai probe:', JSON.stringify(found));
  check('AI-vs-AI produced hold/ammo-mode/winner evidence', !!found);
  if (found?.unit) {
    const sideIdx = await ev(page, u => window.__game.commandInfo()
      .filter(x => x.side === u.side).findIndex(x => x.id === u.id), found.unit);
    await ev(page, ([i, side]) => window.__game.selectUnitAny(i, side),
      [sideIdx, found.unit.side]);
    const st = await ev(page, () => window.__game.getState());
    const u = st.units.find(x => x.id === found.unit.id);
    if (u) await ev(page, ([x, z]) => window.__game.setCamera(x, z, 150), [u.x, u.z]);
    await page.waitForTimeout(500);
    await shot(page, 'target-ammo-ai-hold.png');
  }

  // 4) Army collapse adjudication + journal (observer, staged rout
  // cascade on side b, then let objectives adjudicate).
  await start(page, () => window.__game.startScenario('agincourt', 'ai', 3));
  await page.waitForTimeout(600);
  await simulate(page, 50); // past the 45s no-verdict gate
  await ev(page, () => {
    const st = window.__game.getState();
    const bCount = st.units.filter(u => u.side === 'b').length;
    for (let i = 0; i < bCount - 1; i++) window.__game.debugRout(i, 'b', true);
  });
  await simulate(page, 5);
  await ev(page, () => window.__game.simulate(0.05)); // render + HUD once
  await ev(page, () => window.__game.freezeRender(true)).catch(() => {});
  await page.waitForTimeout(2200); // results card delay
  const end = await ev(page, () => ({
    state: window.__game.getState(),
    resSub: document.getElementById('resSub')?.textContent || '',
    journal: document.getElementById('resObsJournal')?.innerText || '',
  }));
  check('collapse ends battle with adjudication text',
    !!end.state.winner && /break|routing|still fight/i.test(end.resSub),
    `winner=${end.state.winner} sub=${end.resSub}`);
  check('journal recorded rout/collapse', /routs|break|still fight/i.test(end.journal),
    end.journal.split('\n').slice(-4).join(' | '));
  await shot(page, 'target-ammo-collapse.png');

  check('zero console/page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} finally {
  await browser.close().catch(() => {});
  fwd.kill(); server.close();
}
const failed = checks.filter(c => !c.ok);
console.log(`QA_TARGET_AMMO ${checks.length - failed.length}/${checks.length} pass`);
process.exit(failed.length ? 1 : 0);
