#!/usr/bin/env node
// Flag front/back + trees + deployment-label QA (Ian: British line in
// test deployment was a blank white banner from the front - the solid
// white own-flag outline plane covered the cloth from that side).
// Screenshots own banners from FRONT (yaw pi, enemy side) and BACK
// (yaw 0) in deployment for custom (redcoats), agincourt (england),
// grunwald as teutonic (white cloth, black cross - the faction most
// easily confused with the bug), plus a wide custom deployment shot
// for the labelled zone + faded canopy.
// Run: npm run build && QA_PORT=4321 node scripts/qa-flag-trees.mjs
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
  executablePath: '/opt/meta-chromium/chrome', timeout: 600000,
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
const ctx = await browser.newContext({ viewport: { width: 1100, height: 720 } });
const page = await ctx.newPage();
page.setDefaultTimeout(120000);
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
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
    page.evaluate(() => !!(window.__game && window.__game.startDeployment)).catch(() => false),
    sleep(30000).then(() => false),
  ]);
  log('__game poll', i + 1, ready);
  if (!ready) await sleep(2000);
}
if (!ready) throw new Error('window.__game never ready');

async function capture(name) {
  await page.waitForTimeout(1800);
  const cdp = await page.context().newCDPSession(page);
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  await cdp.detach().catch(() => {});
  const buf = Buffer.from(data, 'base64');
  writeFileSync(path.join(OUT, name), buf);
  log(name, Math.round(buf.length / 1024) + 'KB');
  if (buf.length < 20000) errors.push(name + ' suspiciously small');
}

// Front = camera on the enemy side of the player's line (yaw pi for a
// south-side player facing north); back = yaw 0. Pitch .5, dist 48:
// banner cloth + icon + men all in frame.
async function shoot(id, side, label) {
  const st = await page.evaluate(async ([id, side]) => {
    const s = await window.__game.startDeployment(id, side, 7);
    const own = s.units.filter(u => u.side === s.playerSide);
    // centre own unit nearest the army centroid, so the banner is framed
    const cx = own.reduce((a, u) => a + u.x, 0) / own.length;
    const cz = own.reduce((a, u) => a + u.z, 0) / own.length;
    const u = own.slice().sort((a, b) =>
      Math.hypot(a.x - cx, a.z - cz) - Math.hypot(b.x - cx, b.z - cz))[0];
    return { phase: s.phase, unit: u, states: [...new Set(own.map(u2 => u2.state))] };
  }, [id, side]);
  check(`${label} deployment, all own steady (no routing white)`,
    st.phase === 'deployment' && st.states.every(s => s === 'steady'),
    JSON.stringify(st));
  for (const [view, yaw] of [['front', Math.PI], ['back', 0]]) {
    await page.evaluate(([u, yaw]) => {
      // player side b faces south: front/back yaws swap
      const flip = u.side === 'b' ? Math.PI : 0;
      window.__game.setCameraFull(u.x, u.z, 48, yaw + flip, 0.5);
    }, [st.unit, yaw]);
    await capture(`flag-${label}-${view}.png`);
  }
  return st;
}

await shoot('custom', 'a', 'custom-redcoats');
await shoot('agincourt', 'a', 'agincourt-england');
await shoot('grunwald', 'b', 'grunwald-teutonic');

// Wide custom deployment: labelled zone on the forward edge, faded
// canopy over the flank woods, whole British line.
{
  await page.evaluate(async () => {
    await window.__game.startDeployment('custom', 'a', 7);
    window.__game.setCameraFull(0, 78, 190, 0, 0.85);
  });
  await capture('flag-custom-deployment-wide.png');
  // Same framing from the front (Ian's view): label + line + trees.
  await page.evaluate(() => window.__game.setCameraFull(0, 78, 190, Math.PI, 0.85));
  await capture('flag-custom-deployment-wide-front.png');
}

// Square ground contact (Ian: whole square floating above ground /
// canopy - manStandH slotZ term). Battle, not deployment: movement
// sets m.y every tick. Low front-quarter camera so any feet/ground
// gap reads; square formed from a line battalion, settled 6 sim-sec.
{
  const sq = await page.evaluate(async () => {
    await window.__game.startScenario('custom', 'a', 7);
    const r = window.__game.debugSetFormation(1, 'square', 'a');
    window.__game.simulate(6);
    const info = window.__game.formationInfo().filter(u => u.side === 'a')[1];
    window.__game.setCameraFull(info.x, info.z, 58, Math.PI - 0.55, 0.42);
    return { r, info };
  });
  check('square formed for ground shot', sq.r?.formation === 'square', JSON.stringify(sq));
  await capture('flag-square-ground.png');
}

await browser.close().catch(() => {});
fwd.kill();
server.close();
log(errors.length ? `FAILURES: ${errors.join(' | ')}` : 'ALL PASS');
process.exit(errors.length ? 1 : 0);
