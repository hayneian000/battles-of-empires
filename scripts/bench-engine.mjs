// Engine-core benchmark (lane M): fixed-seed AI-vs-AI sim throughput +
// per-system perf marks + draw calls/tris for the priority battles.
// Headless Chromium (SwiftShader) via ~/workspace/browser-fix, same
// harness as scripts/bench.mjs. Sim numbers are CPU-comparable across
// runs on this VM; renderInfo is draw-call/triangle counts (not GPU
// frame time - SwiftShader raster is not a device proxy).
//
// Usage:
//   npm run build
//   node scripts/bench-engine.mjs [--seconds 120] [--quality low|high]
//        [--battles test,siege,agincourt,plevna,calugareni]
//        [--seed 424242] [--dist dist] [--json out.json] [--repeat 1]
//
// Each battle: startObserver(seed), simulate in 20s chunks (perf marks
// are cumulative, so deltas are taken around the whole run), then one
// snapshotPng() render to read renderer.info. The state fingerprint
// (battleTime/casualties/men/winner) must be identical before/after a
// determinism-preserving change.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http'; import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = args.indexOf('--' + name);
  return i >= 0 ? args[i + 1] : dflt;
};
const SECONDS = Number(opt('seconds', '120'));
const QUALITY = opt('quality', 'low');
const SEED = Number(opt('seed', '424242'));
const REPEAT = Number(opt('repeat', '1'));
const BATTLES = opt('battles', 'test,siege,agincourt,plevna,calugareni').split(',');
const DIST = path.resolve(ROOT, opt('dist', 'dist'));
const JSON_OUT = opt('json', '');
const PORT = 4199;

const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'); let rel = u.pathname;
  if (rel.endsWith('/')) rel += 'index.html';
  const f = path.join(DIST, rel);
  if (existsSync(f) && statSync(f).isFile()) {
    res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' });
    res.end(readFileSync(f));
  } else { res.writeHead(404); res.end('nf'); }
});
await new Promise(r => server.listen(PORT, '127.0.0.1', r));
const fwd = spawn('node', ['forwarder.mjs'], { cwd: '/home/hatch/workspace/browser-fix', stdio: 'ignore' });
await new Promise(r => setTimeout(r, 700));
const policy = '/home/hatch/workspace/browser-fix/policy.txt';
const sha = createHash('sha256').update(readFileSync(policy)).digest('hex');
const browser = await chromium.launch({
  executablePath: '/opt/meta-chromium/chrome',
  args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--ignore-certificate-errors',
    '--proxy-server=http://127.0.0.1:18080', `--hatch-webgl-allowed-domains-file=${policy}`,
    `--hatch-webgl-allowed-domains-sha256=${sha}`,
    '--enable-precise-memory-info', '--js-flags=--expose-gc'],
});
// Small viewport: SwiftShader raster cost only; draw calls/tris unchanged.
const page = await browser.newPage({ viewport: { width: 380, height: 260 } });
page.on('pageerror', e => console.log('PAGEERR', e.message));
page.on('console', m => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 200)); });
page.on('requestfailed', r => console.log('REQFAIL', r.url().slice(0, 120), r.failure()?.errorText));
await page.route('**/*', async route => {
  const u = new URL(route.request().url());
  if (u.hostname === 'example.com') {
    const body = await new Promise((resolve, reject) => {
      http.get({ host: '127.0.0.1', port: PORT, path: u.pathname + u.search, headers: route.request().headers() },
        r => { const c = []; r.on('data', d => c.push(d)); r.on('end', () => resolve({
          status: r.statusCode, headers: { 'content-type': r.headers['content-type'] }, body: Buffer.concat(c) })); })
        .on('error', reject);
    });
    console.log('REQ', u.pathname, body.status, body.body.length);
    await route.fulfill(body);
  } else await route.continue().catch(() => {});
});
console.log('browser up, goto');
await page.goto(`https://example.com/?quality=${QUALITY}`, { waitUntil: 'commit', timeout: 300000 });
console.log('goto committed, waiting for __game');
await page.waitForFunction(() => !!window.__game, null, { timeout: 900000, polling: 1000 });

console.log('page ready');
const results = [];
for (let rep = 0; rep < REPEAT; rep++) {
  for (const id of BATTLES) {
    console.log(`starting ${id} rep${rep}`);
    const r = await page.evaluate(async ({ id, seed, seconds }) => {
      const g = window.__game;
      await g.startObserver(id, seed);
      g.setPaused(true); g.setSimming(true);
      const heap0 = performance.memory?.usedJSHeapSize ?? null;
      if (window.gc) window.gc();
      const perf0 = g.perf();
      const t0 = performance.now();
      let st = g.getState();
      for (let done = 0; done < seconds && !st.winner; done += 20)
        st = g.simulate(Math.min(20, seconds - done));
      const wallMs = performance.now() - t0;
      const perf1 = g.perf();
      const heap1 = performance.memory?.usedJSHeapSize ?? null;
      if (window.gc) window.gc();
      const heapGc = performance.memory?.usedJSHeapSize ?? null;
      const perf = {};
      for (const k of Object.keys(perf1)) perf[k] = Math.round(((perf1[k] || 0) - (perf0[k] || 0)) * 10) / 10;
      // renderMen + one real render for draw calls (snapshotPng), timed:
      // renderMen CPU is the per-frame instancing cost.
      const rt0 = performance.now();
      g.snapshotPng();
      const renderMs = performance.now() - rt0;
      const info = g.renderInfo();
      const col = g.collisionStats();
      return {
        id, seed, simSeconds: st.battleTime, wallMs: Math.round(wallMs),
        msPerSimSecond: Math.round(wallMs / Math.max(1, st.battleTime) * 10) / 10,
        perf, renderMs: Math.round(renderMs * 10) / 10,
        drawCalls: info.calls, tris: info.tris,
        heapDeltaMB: heap0 != null && heap1 != null ? Math.round((heap1 - heap0) / 104857.6) / 10 : null,
        heapGcMB: heapGc != null ? Math.round(heapGc / 104857.6) / 10 : null,
        fingerprint: {
          battleTime: st.battleTime, casualties: st.casualties,
          playerMen: st.playerMen, enemyMen: st.enemyMen,
          winner: st.winner, nan: st.nan,
          units: st.units.map(u => `${u.men}@${u.x},${u.z}:${u.state}`).join('|'),
        },
        collision: col,
        engine: g.engineStats ? g.engineStats() : null,
      };
    }, { id, seed: SEED, seconds: SECONDS });
    r.rep = rep;
    results.push(r);
    console.log(`${id} rep${rep}: sim ${r.simSeconds}s wall ${r.wallMs}ms ` +
      `(${r.msPerSimSecond} ms/sim-s) perf=${JSON.stringify(r.perf)} ` +
      `render ${r.renderMs}ms calls=${r.drawCalls} tris=${r.tris} ` +
      `heapΔ=${r.heapDeltaMB}MB cas=${r.fingerprint.casualties} ` +
      `men=${r.fingerprint.playerMen}+${r.fingerprint.enemyMen} winner=${r.fingerprint.winner} ` +
      `overlap/100=${r.collision.overlapPer100Men}`);
  }
}
await browser.close(); fwd.kill(); server.close();
if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify({ quality: QUALITY, seconds: SECONDS, seed: SEED, results }, null, 1));
const tot = results.reduce((s, r) => s + r.wallMs, 0);
console.log(`TOTAL wall ${tot}ms over ${results.length} battle-runs`);
