// The sea battle page in headless Chrome: from the main menu's link to a
// battle under way. Set BOE_CHROME to choose the browser. The renderer is a
// no-draw stub, as in tests/app-harness.mjs, so no graphics card is needed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const STUB = `export * from 'three/real';
export class WebGLRenderer {
  constructor(o = {}) { this.domElement = o.canvas ?? document.createElement('canvas'); this.info = { render: {} }; }
  setSize() {} setPixelRatio() {} getPixelRatio() { return 1; } dispose() {} forceContextLoss() {}
  render(scene, camera) { scene.updateMatrixWorld(); camera.updateMatrixWorld(); }
}`;
const MIME = { '.html': 'text/html', '.js': 'text/javascript' };
let dist, chrome, profile, send;
const errors = [];

before(async () => {
  dist = mkdtempSync(join(tmpdir(), 'boe-naval-'));
  const { build } = await import('vite');
  await build({
    root: ROOT, configFile: join(ROOT, 'vite.naval.config.ts'), logLevel: 'error', build: { outDir: dist, minify: false },
    plugins: [{ name: 'stub', enforce: 'pre',
      resolveId: id => (id === 'three' ? '\0three-stub' : id === 'three/real' ? join(ROOT, 'node_modules/three/build/three.module.js') : null),
      load: id => (id === '\0three-stub' ? STUB : null) }],
  });
  const exe = [process.env.BOE_CHROME, '/opt/pw-browsers/chromium', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p => p && existsSync(p));
  assert.ok(exe, 'needs Chrome or Chromium: install it or set BOE_CHROME');
  profile = mkdtempSync(join(tmpdir(), 'boe-chrome-'));
  chrome = spawn(exe, ['--headless=new', '--remote-debugging-pipe', `--user-data-dir=${profile}`, '--no-sandbox', '--disable-gpu', '--mute-audio',
    '--disable-dev-shm-usage', '--no-first-run', '--no-proxy-server', '--window-size=1280,760', 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  chrome.stdio[3].on('error', () => {});
  const waiting = new Map();
  let id = 0, buf = '', session;
  const raw = (method, params = {}, sessionId = session) => new Promise((ok, no) => {
    waiting.set(++id, { ok, no }); chrome.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0');
  });
  chrome.stdio[4].setEncoding('utf8').on('data', chunk => {
    buf += chunk;
    for (let i; (i = buf.indexOf('\0')) >= 0; buf = buf.slice(i + 1)) {
      const m = JSON.parse(buf.slice(0, i));
      if (m.id) { const w = waiting.get(m.id); waiting.delete(m.id); if (m.error) w.no(new Error(m.error.message)); else w.ok(m.result); }
      else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
      else if (m.method === 'Fetch.requestPaused') {
        // The menu page itself, straight from the repo: only its link matters here.
        const path = new URL(m.params.request.url).pathname, file = path === '/' ? join(ROOT, 'index.html') : join(dist, path), found = existsSync(file) && !path.startsWith('/src');
        raw('Fetch.fulfillRequest', { requestId: m.params.requestId, responseCode: found ? 200 : 404,
          responseHeaders: [{ name: 'content-type', value: MIME[extname(file)] ?? 'text/plain' }], body: found ? readFileSync(file).toString('base64') : '' }).catch(() => {});
      }
    }
  });
  const { targetId } = await raw('Target.createTarget', { url: 'about:blank' });
  session = (await raw('Target.attachToTarget', { targetId, flatten: true })).sessionId;
  send = raw;
  await send('Runtime.enable'); await send('Page.enable'); await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
});
after(async () => {
  const gone = new Promise(r => chrome?.once('exit', r));
  chrome?.kill(); await gone;
  for (const p of [dist, profile]) rmSync(p, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});
async function page(fn, ...args) {
  const r = await send('Runtime.evaluate', { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}
async function until(fn, ...args) {
  for (let i = 0; i < 300; i++) { if (await page(fn, ...args).catch(() => false)) return; await new Promise(r => setTimeout(r, 50)); }
  assert.fail(`never happened within 15 s: ${fn} ${args}`);
}
const open = async path => { await send('Page.navigate', { url: `https://example.com${path}` }); };
async function mouse(x, y, button = 'left') {
  for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button, clickCount: 1,
    buttons: type === 'mousePressed' ? (button === 'right' ? 2 : 1) : 0 }); // without `buttons` Chrome sends no pointerdown
}
/** A real click on the middle of an element, which must be the thing on top there. */
async function click(sel) {
  await until(s => { const e = document.querySelector(s); return !!e && !e.hidden && !e.disabled; }, sel);
  const at = await page(s => {
    const e = document.querySelector(s); e.scrollIntoView({ block: 'center' });
    const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
    return { x, y, top: e.contains(document.elementFromPoint(x, y)) };
  }, sel);
  assert.ok(at.top, `${sel} is covered by something`);
  await mouse(at.x, at.y);
}
async function battle() {
  await open('/naval.html');
  await click('#start'); await click('#begin');
  await until(() => window.__naval.battle.phase === 'fight' && window.__naval.battle.t > .2);
}

test('the main menu link opens the fleet screen', async () => {
  await open('/');
  await until(() => !!document.querySelector('#navalLink'));
  // The land game's script is not served here, so the menu is shown by hand.
  const href = await page(() => new URL(document.querySelector('#navalLink').href).pathname);
  await open(href);
  await until(() => document.querySelectorAll('.type').length >= 6);
});
test('a fleet can be deployed and the battle starts, with no page errors', async () => {
  errors.length = 0;
  await battle();
  assert.deepEqual(errors, []);
});
test('ships are under way from the start of the battle', async () => {
  await battle();
  assert.deepEqual(await page(() => [...new Set(window.__naval.battle.lines.filter(l => !l.team).map(l => window.__naval.battle.ships[l.ids[0]].order.k))]), ['head']);
});
test('Space pauses, also right after clicking a button', async () => {
  await battle();
  await click('#cards .ship:first-child');
  for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: ' ', code: 'Space', windowsVirtualKeyCode: 32, ...(type === 'keyDown' ? { text: ' ' } : {}) });
  await until(() => document.querySelector('#pause').textContent === 'Resume');
});
test('right-clicking an enemy sends the picked line to attack her', async () => {
  await battle();
  await click('#pause'); await click('#cards .ship:first-child');
  const enemy = await page(() => {
    const n = window.__naval, o = n.battle.ships.find(s => s.team);
    Object.assign(o, { x: 0, z: 0 }); Object.assign(n.cam, { x: 0, z: -60, d: 300, yaw: 0, pitch: .7 });
    return o.id;
  });
  await new Promise(r => setTimeout(r, 200));
  const at = await page(i => { const n = window.__naval, o = n.battle.ships[i]; return n.project(o.x, 6, o.z); }, enemy);
  await mouse(at.x, at.y, 'right');
  await until(i => window.__naval.battle.lines.find(l => !l.team).prey === i, enemy);
});
