#!/usr/bin/env node
// Artillery deployment visuals QA (lane I): guns must dress beside
// their crews in the deployment phase for every artillery type,
// follow move/rotate, and sit on the earthwork profile in bastion
// gun pits. Before the fix, gun groups stayed at the world origin
// (only the battle sim positioned them) and crews stood gunless.
// Run: npm run build && QA_PORT=4321 node scripts/qa-arty-deploy.mjs
// Screenshots: docs/qa/screenshots/arty-deploy-*.png
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, mkdirSync, writeFileSync, writeSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const OUT = path.join(ROOT, 'docs', 'qa', 'screenshots');
const PORT = Number(process.env.QA_PORT || 4321);
mkdirSync(OUT, { recursive: true });
if (!existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/index.html missing - run `npm run build` first');
  process.exit(2);
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = (...a) => writeSync(1, new Date().toISOString().slice(11, 19) + ' ' + a.join(' ') + '\n');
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
const errors = [];
const check = (name, cond, extra = '') => {
  log(cond ? 'PASS' : 'FAIL', name, extra);
  if (!cond) errors.push(`${name} ${extra}`);
};

const ctx = await browser.newContext({ viewport: { width: 880, height: 560 } });
const page = await ctx.newPage();
page.setDefaultTimeout(180000);
page.on('console', m => { if (m.type() === 'error') log('console', m.text().slice(0, 160)); });
page.on('pageerror', e => { errors.push('pageerror: ' + e.message); log('PAGEERROR', e.message); });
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
await page.goto('https://example.com/?quality=low', { waitUntil: 'commit', timeout: 90000 });
await page.waitForTimeout(8000);
let ready = false;
for (let i = 0; i < 60 && !ready; i++) {
  ready = await Promise.race([
    page.evaluate(() => !!(window.__game && window.__game.artilleryInfo)).catch(() => false),
    sleep(30000).then(() => false),
  ]);
  log('__game poll', i + 1, ready);
  if (!ready) await sleep(2000);
}
if (!ready) throw new Error('window.__game.artilleryInfo never ready');

async function capture(name) {
  await page.waitForTimeout(2500);
  const cdp = await page.context().newCDPSession(page);
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  await cdp.detach().catch(() => {});
  const buf = Buffer.from(data, 'base64');
  writeFileSync(path.join(OUT, name), buf);
  log(name, Math.round(buf.length / 1024) + 'KB');
  if (buf.length < 20000) errors.push(name + ' suspiciously small');
}

// In-page battery audit: instance count, dressed flag, group at the
// battery (not the origin pile), rotation with the unit, crew
// centroid beside the pieces, player pieces visible.
const audit = (label) => page.evaluate((label) => {
  const out = [];
  for (const b of window.__game.artilleryInfo()) {
    const gx = b.guns.reduce((s, g) => s + g.groupX, 0) / Math.max(1, b.guns.length);
    const gz = b.guns.reduce((s, g) => s + g.groupZ, 0) / Math.max(1, b.guns.length);
    out.push({
      label, name: b.name, type: b.artillery, side: b.side,
      count: b.guns.length, expected: b.expectedGuns,
      meshes: b.guns.map(g => g.meshes),
      dressed: b.guns.every(g => g.dressed),
      named: b.guns.every(g => g.name === `gun:${b.artillery}`),
      distUnit: Math.hypot(gx - b.x, gz - b.z),
      distCrew: Math.hypot(gx - b.crewCx, gz - b.crewCz),
      rotErr: Math.max(...b.guns.map(g => Math.abs(g.rotY + b.facing))),
      spread: b.guns.length > 1
        ? Math.hypot(b.guns.at(-1).groupX - b.guns[0].groupX,
                     b.guns.at(-1).groupZ - b.guns[0].groupZ) : 0,
      visible: b.guns.map(g => g.visible),
      x: b.x, z: b.z, facing: b.facing,
    });
  }
  return out;
}, label);

function checkBatteries(rows, types) {
  for (const r of rows) {
    check(`${r.label} ${r.name} (${r.type}) instances`,
      r.count === r.expected && r.meshes.every(m => m === 2),
      `${r.count}/${r.expected} meshes ${r.meshes}`);
    check(`${r.label} ${r.name} dressed beside crew`,
      r.dressed && r.named && r.distUnit < 3 && r.distCrew < 9,
      `distUnit ${r.distUnit.toFixed(1)} distCrew ${r.distCrew.toFixed(1)}`);
    check(`${r.label} ${r.name} rotation + spread`,
      r.rotErr < 0.01 && Math.abs(r.spread - (r.expected - 1) * 9) < 0.5,
      `rotErr ${r.rotErr.toFixed(3)} spread ${r.spread.toFixed(1)}`);
    if (r.side === 'a')
      check(`${r.label} ${r.name} player guns visible`,
        r.visible.every(Boolean), JSON.stringify(r.visible));
  }
  for (const t of types)
    check(`${rows[0]?.label || '?'} fields ${t}`, rows.some(r => r.type === t));
}

// custom: cannon1700 both sides + move/rotate the player battery.
{
  await page.evaluate(async () => {
    await window.__game.startDeployment('custom', 'a', 7);
    const b = window.__game.artilleryInfo().find(x => x.side === 'a');
    window.__game.setCameraView(b.x, b.z + 4, 46, 0.62, 0);
    window.__game.renderOnce();
  });
  checkBatteries(await audit('custom'), ['cannon1700']);
  await capture('arty-deploy-custom.png');
  const moved = await page.evaluate(async () => {
    const units = window.__game.getState().units.filter(u => u.side === 'a');
    const idx = units.findIndex(u => /Artillery/.test(u.name));
    const before = window.__game.artilleryInfo().find(x => x.side === 'a');
    // Shift the battery and rotate it 35 degrees in one placement
    // (the drag + panel-rotate paths both land in placeUnit).
    const r = window.__game.deployPlace(idx, before.x - 14, before.z + 10, before.facing + 0.61);
    const after = window.__game.artilleryInfo().find(x => x.side === 'a');
    window.__game.setCameraView(after.x, after.z + 4, 46, 0.62, 0);
    window.__game.renderOnce();
    return { r, before: { x: before.x, z: before.z }, after: { x: after.x, z: after.z, facing: after.facing } };
  });
  check('custom battery move+rotate accepted', moved.r.ok, JSON.stringify(moved));
  checkBatteries(await audit('custom-moved'), ['cannon1700']);
  await capture('arty-deploy-custom-moved.png');
}

// sarmizegetusa: ballista + scorpion (bolt engines).
{
  await page.evaluate(async () => {
    await window.__game.startDeployment('sarmizegetusa', 'a', 7);
    const b = window.__game.artilleryInfo().find(x => x.side === 'a');
    window.__game.setCameraView(b.x + 15, b.z + 4, 70, 0.62, 0);
    window.__game.renderOnce();
  });
  checkBatteries(await audit('sarmizegetusa'), ['ballista', 'scorpion']);
  await capture('arty-deploy-sarmizegetusa.png');
}

// vaslui: bombard both sides.
{
  await page.evaluate(async () => { await window.__game.startDeployment('vaslui', 'a', 7); });
  checkBatteries(await audit('vaslui'), ['bombard']);
}

// plevna: cannon1877, Ottoman pieces in bastion gun pits.
{
  await page.evaluate(async () => {
    await window.__game.startDeployment('plevna', 'a', 11);
    const b = window.__game.artilleryInfo().find(x => x.side === 'a');
    window.__game.setCameraView(b.x, b.z + 4, 46, 0.62, 0);
    window.__game.renderOnce();
  });
  checkBatteries(await audit('plevna'), ['cannon1877']);
  await capture('arty-deploy-plevna.png');
  const fin = await page.evaluate(() => {
    const r = window.__game.finishDeployment();
    const s = window.__game.simulate(5);
    return { phase: r.phase, nan: s.nan };
  });
  check('plevna battle starts after deployment', fin.phase === 'battle' && !fin.nan,
    JSON.stringify(fin));
  // Battle: movement owns the pieces now (limber lag while moving),
  // so assert count/dressed/near-unit rather than exact slot dress.
  for (const r of await audit('plevna-battle'))
    check(`plevna-battle ${r.name} guns with unit`,
      r.count === r.expected && r.dressed && r.distUnit < 9,
      `${r.count}/${r.expected} distUnit ${r.distUnit.toFixed(1)}`);
}

await browser.close().catch(() => {});
fwd.kill();
server.close();
if (errors.length) { log('FAILURES', errors.length); errors.forEach(e => log(' -', e)); process.exit(1); }
log('ALL PASS');
