// Runs the REAL app in headless Chrome so UI/render suites can assert on
// what the player sees and what a click does, instead of on how
// hud.ts/menu.ts/input.ts/scene.ts/render.ts happen to be worded (node
// cannot import those modules).
//
// - The bundle is index.html + src/main.ts built by the repo's own vite,
//   from the working tree, on every run (cached per source hash).
// - One substitution: THREE.WebGLRenderer is a no-draw stub, so the suite
//   needs no GPU/SwiftShader. The scene graph, instance matrices, camera,
//   DOM, CSS, input events, physics and sim are all the shipped code.
// - Chrome is driven over --remote-debugging-pipe with node built-ins, so
//   there is no new dependency. Set BOE_CHROME to choose the binary.
//   No Chrome = these suites FAIL, they never skip.
//
// Page-side, window.T holds the live modules (T.hud, T.input, T.G, ...).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync,
} from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const MODULES = ['art/equipment', 'battle', 'combat', 'command', 'core',
  'deployment', 'earthworks', 'hud', 'input', 'menu', 'movement', 'orders', 'render', 'scene',
  'sim', 'terrain', 'units'];

// ---------------------------------------------------------------- build
const ENTRY = `
import '/src/main.ts';
import * as THREE from 'three';
${MODULES.map((m, i) => `import * as m${i} from '/src/${m}.ts';`).join('\n')}
window.T = { THREE, ${MODULES.map((m, i) => `${JSON.stringify(m)}: m${i}`).join(', ')} };
window.T.G = window.T.core.G;
/** Instances an InstancedMesh really draws: position, scale, axes. */
window.T.drawn = im => { const out = [], m = new THREE.Matrix4(), p = new THREE.Vector3(),
  q = new THREE.Quaternion(), s = new THREE.Vector3();
  for (let i = 0; i < im.count; i++) { im.getMatrixAt(i, m); m.decompose(p, q, s);
    if (Math.abs(s.x) > 1e-6) out.push({ i, x: p.x, y: p.y, z: p.z, sx: s.x, sy: s.y, sz: s.z,
      up: new THREE.Vector3(0, 1, 0).applyQuaternion(q).toArray() }); }
  return out; };
/** Draw one frame of the current state without advancing the battle. */
window.T.frame = () => { window.T.scene.applyCamera(); window.T.render.renderMen(); window.T.render.updateBoxOverlay();
  window.T.scene.renderer.render(window.T.scene.scene, window.T.scene.camera); };
`;
const THREE_STUB = `
export * from 'three/real';
export class WebGLRenderer {
  constructor() {
    this.domElement = document.createElement('canvas');
    this.shadowMap = {}; this.info = { render: { calls: 0, triangles: 0 } };
    this.capabilities = { getMaxAnisotropy: () => 1 };
  }
  setSize(w, h) { this.domElement.style.width = w + 'px'; this.domElement.style.height = h + 'px'; }
  setPixelRatio() {}
  render(scene, camera) { // the real one refreshes matrices; picking relies on it
    scene.updateMatrixWorld(); if (!camera.parent) camera.updateMatrixWorld();
  }
}
`;

function sourceHash() {
  const h = createHash('sha256');
  const walk = p => {
    if (statSync(p).isDirectory()) for (const e of readdirSync(p).sort()) walk(join(p, e));
    else h.update(p).update(readFileSync(p));
  };
  for (const p of ['src', 'index.html', 'vite.config.ts', 'package-lock.json',
    'tests/app-harness.mjs']) walk(join(ROOT, p));
  return h.digest('hex').slice(0, 20);
}

async function buildApp() {
  const out = join(tmpdir(), `boe-app-${sourceHash()}`);
  if (existsSync(join(out, 'index.html'))) return out;
  for (const old of readdirSync(tmpdir()).filter(f => f.startsWith('boe-app-'))) {
    const p = join(tmpdir(), old);
    if (Date.now() - statSync(p).mtimeMs > 3600e3) rmSync(p, { recursive: true, force: true });
  }
  const { build } = await import('vite');
  const tmp = mkdtempSync(join(tmpdir(), 'boe-app-build-'));
  await build({
    root: ROOT, configFile: join(ROOT, 'vite.config.ts'), logLevel: 'error',
    build: { outDir: tmp, emptyOutDir: true, minify: false, reportCompressedSize: false },
    plugins: [{
      name: 'boe-test-entry', enforce: 'pre',
      resolveId(id) {
        if (id === 'three') return '\0three-stub';
        if (id === 'three/real') return join(ROOT, 'node_modules/three/build/three.module.js');
        if (id === '/boe-test-entry.js') return '\0boe-test-entry';
      },
      load(id) {
        if (id === '\0three-stub') return THREE_STUB;
        if (id === '\0boe-test-entry') return ENTRY;
      },
      transformIndexHtml: { order: 'pre', handler: html => {
        assert.ok(html.includes('src="/src/main.ts"'), 'index.html loads /src/main.ts');
        return html.replace('src="/src/main.ts"', 'src="/boe-test-entry.js"');
      } },
    }],
  });
  try { renameSync(tmp, out); }
  catch { rmSync(tmp, { recursive: true, force: true }); } // another suite won the race
  return out;
}

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm' };
async function serve(dir) {
  const server = http.createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    const file = join(dir, path === '/' ? 'index.html' : path);
    if (!existsSync(file)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
    res.end(readFileSync(file));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return server;
}

// --------------------------------------------------------------- chrome
function chromePath() {
  const found = [process.env.BOE_CHROME, '/opt/meta-chromium/chrome',
    '/opt/pw-browsers/chromium', '/usr/bin/google-chrome', '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].find(p => p && existsSync(p));
  assert.ok(found, 'UI behaviour suites need Chrome/Chromium: install it or set BOE_CHROME');
  return found;
}

function launch() {
  const profile = mkdtempSync(join(tmpdir(), 'boe-chrome-'));
  const exe = chromePath();
  // Meta Chromium on the Muse VM refuses to start without a WebGL domain
  // policy; pass it when present (absent on CI/dev machines: no flags).
  const policy = [process.env.BOE_WEBGL_POLICY,
    join(process.env.HOME ?? '', 'workspace/browser-fix/policy.txt')].find(f => f && existsSync(f));
  const policyArgs = exe.includes('meta-chromium') && policy
    ? [`--hatch-webgl-allowed-domains-file=${policy}`,
       `--hatch-webgl-allowed-domains-sha256=${createHash('sha256').update(readFileSync(policy)).digest('hex')}`]
    : [];
  const proc = spawn(exe, ['--headless=new', '--remote-debugging-pipe', ...policyArgs,
    `--user-data-dir=${profile}`, '--no-sandbox', '--disable-gpu', '--mute-audio',
    '--disable-dev-shm-usage', '--no-first-run', '--no-proxy-server',
    '--disable-background-networking', '--hide-scrollbars',
    // Headless has no input device, so (pointer:fine)/(hover:hover) rules
    // would silently not apply: give it a mouse. Touch emulation overrides.
    '--blink-settings=primaryPointerType=4,availablePointerTypes=4,'
      + 'primaryHoverType=2,availableHoverTypes=2', 'about:blank'],
  { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  const pending = new Map(), listeners = new Set();
  let id = 0, buf = '', dead = null;
  proc.on('exit', code => {
    dead = new Error(`Chrome exited (${code})`);
    for (const p of pending.values()) p.reject(dead);
    pending.clear();
  });
  proc.stdio[3].on('error', () => {});
  proc.stdio[4].setEncoding('utf8').on('data', chunk => {
    buf += chunk;
    for (let i; (i = buf.indexOf('\0')) >= 0; buf = buf.slice(i + 1)) {
      const msg = JSON.parse(buf.slice(0, i));
      if (!msg.id) { for (const l of listeners) l(msg); continue; }
      const p = pending.get(msg.id); pending.delete(msg.id);
      if (msg.error) p?.reject(new Error(`${p.method}: ${msg.error.message}`));
      else p?.resolve(msg.result);
    }
  });
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    if (dead) { reject(dead); return; }
    pending.set(++id, { resolve, reject, method });
    proc.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0');
  });
  const close = async () => {
    const gone = new Promise(r => proc.once('exit', r));
    if (!dead) { send('Browser.close').catch(() => {}); await gone; }
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
    catch { /* a helper process still holds the temp profile */ }
  };
  return { send, listeners, close };
}

// ----------------------------------------------------------------- app
let shared = null;
/** Call from the suite's after() hook. */
export async function closeApp() {
  if (!shared) return;
  const { chrome, server } = await shared; shared = null;
  await chrome.close(); server.close(); server.closeAllConnections();
}

export const DESKTOP = { width: 1440, height: 900 };
export const PORTRAIT = { width: 402, height: 874, touch: true };
export const LANDSCAPE = { width: 874, height: 402, touch: true };

/** Load the app in a fresh page. `before(...beforeArgs)` runs in the page
 *  ahead of every script (seed storage, fake a browser signal). webgl:
 *  false loads it on a browser without WebGL. */
export async function openApp({ width = 1440, height = 900, touch = false,
  query = '', before = null, beforeArgs = [], webgl = true } = {}) {
  shared ??= (async () => {
    const dir = await buildApp();
    return { dir, server: await serve(dir), chrome: launch() };
  })();
  const { dir, server, chrome } = await shared;
  const { browserContextId } = await chrome.send('Target.createBrowserContext');
  const { targetId } = await chrome.send('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await chrome.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (method, params) => chrome.send(method, params, sessionId);
  const errors = [];
  const listen = msg => {
    if (msg.sessionId !== sessionId || msg.method !== 'Runtime.exceptionThrown') return;
    const d = msg.params.exceptionDetails;
    errors.push(d.exception?.description ?? d.text);
  };
  chrome.listeners.add(listen);

  const app = {
    errors, send,
    /** Run fn(...args) in the page and return its (JSON) result. */
    async eval(fn, ...args) {
      const r = await send('Runtime.evaluate', {
        expression: `(${fn})(...${JSON.stringify(args)})`,
        awaitPromise: true, returnByValue: true, userGesture: true });
      if (r.exceptionDetails)
        throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    },
    async waitFor(fn, ...args) {
      for (let t = 0; t < 400; t++) {
        if (await app.eval(fn, ...args)) return;
        await new Promise(r => setTimeout(r, 50));
      }
      assert.fail(`never happened within 20s: ${fn}`);
    },
    async viewport(w, h, isTouch = touch) {
      await send('Emulation.setTouchEmulationEnabled', { enabled: isTouch, maxTouchPoints: isTouch ? 5 : 1 });
      await send('Emulation.setDeviceMetricsOverride',
        { width: w, height: h, deviceScaleFactor: 1, mobile: isTouch,
          screenOrientation: w > h ? { type: 'landscapePrimary', angle: 90 }
            : { type: 'portraitPrimary', angle: 0 } });
    },
    safeArea: insets => send('Emulation.setSafeAreaInsetsOverride', { insets }),
    media: features => send('Emulation.setEmulatedMedia', { features }),
    /** Real mouse event at viewport coordinates. */
    mouse: (type, x, y, o = {}) => send('Input.dispatchMouseEvent', { type, x, y,
      button: 'none', buttons: 0, clickCount: type === 'mouseMoved' ? 0 : 1, ...o }),
    async clickAt(x, y, { button = 'left', modifiers = 0 } = {}) {
      const o = { button, modifiers, buttons: button === 'right' ? 2 : 1 };
      await app.mouse('mouseMoved', x, y, { modifiers });
      await app.mouse('mousePressed', x, y, o);
      await app.mouse('mouseReleased', x, y, { ...o, buttons: 0 });
    },
    async drag(from, to, { button = 'left', steps = 6 } = {}) {
      const buttons = button === 'right' ? 2 : 1;
      await app.mouse('mouseMoved', ...from);
      await app.mouse('mousePressed', ...from, { button, buttons });
      for (let i = 1; i <= steps; i++)
        await app.mouse('mouseMoved', from[0] + (to[0] - from[0]) * i / steps,
          from[1] + (to[1] - from[1]) * i / steps, { button, buttons });
      await app.mouse('mouseReleased', ...to, { button, buttons: 0 });
    },
    async tapAt(x, y) {
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    },
    /** Click (or tap) an element the way a player must: it has to be
     *  on screen and on top at its own centre. */
    async click(sel, opts) {
      const at = await app.eval(s => {
        const el = document.querySelector(s);
        if (!el) return { why: 'not in the DOM' };
        el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        const r = el.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
        const top = document.elementFromPoint(x, y);
        if (!r.width || !top || !(el.contains(top) || top.contains(el) && top.tagName === 'LABEL'))
          return { why: `not reachable at ${x},${y} (hits ${top?.id || top?.className || top?.tagName})` };
        return { x, y };
      }, sel);
      assert.ok(!at.why, `click ${sel}: ${at.why}`);
      await (touch ? app.tapAt(at.x, at.y) : app.clickAt(at.x, at.y, opts));
    },
    async key(key, { ctrl = false, meta = false } = {}) {
      const o = { key, modifiers: (ctrl ? 2 : 0) | (meta ? 4 : 0),
        code: /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : key,
        windowsVirtualKeyCode: key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0 };
      const text = key.length === 1 && !ctrl && !meta ? { text: key } : {};
      // CDP does not synthesise editor shortcuts; name the native one.
      const native = (ctrl || meta) && key.toLowerCase() === 'a' ? { commands: ['selectAll'] } : {};
      await send('Input.dispatchKeyEvent', { type: 'keyDown', ...o, ...text, ...native });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...o });
    },
    /** Layout + computed style of the first match, null if absent. */
    box: sel => app.eval(s => {
      const el = document.querySelector(s); if (!el) return null;
      const r = el.getBoundingClientRect(), c = getComputedStyle(el);
      return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom,
        shown: r.width > 0 && r.height > 0 && c.visibility !== 'hidden',
        text: el.textContent };
    }, sel),
    css: (sel, prop) => app.eval((s, p) =>
      getComputedStyle(document.querySelector(s)).getPropertyValue(p), sel, prop),
    text: sel => app.eval(s => document.querySelector(s).textContent, sel),
    /** Reload in the same browser profile: localStorage survives. */
    async reload() {
      await app.eval(() => { window.T = undefined; location.reload(); });
      await app.waitFor(() => !!window.T?.G.worldGroup);
    },
    async close() {
      chrome.listeners.delete(listen);
      await chrome.send('Target.disposeBrowserContext', { browserContextId });
    },
    /** Start a scenario and freeze the frame loop: tests advance time. */
    battle: (id = 'custom', side = 'a', seed = 7) => app.eval(async (i, s, n) => {
      await window.__game.startScenario(i, s, n);
      window.T.G.simming = true; // main.loop returns early: no ticks, no HUD
      window.T.hud.updateHUD(true);
      window.T.frame();
    }, id, side, seed),
  };
  await send('Runtime.enable'); await send('Page.enable');
  await app.viewport(width, height, touch);
  if (before) await send('Page.addScriptToEvaluateOnNewDocument',
    { source: `(${before})(...${JSON.stringify(beforeArgs)})` });
  // No GPU in tests: answer index.html's WebGL2 probe ourselves.
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `{
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
      return kind === 'webgl2' ? ${webgl ? '{ getExtension: () => null }' : 'null'}
        : real.call(this, kind, ...rest);
    };
  }` });
  // Meta Chromium blocks localhost navigation (Private Network Access):
  // navigate to example.com and fulfil every request from the build dir
  // via CDP Fetch interception, like scripts/qa-phone-defects.mjs.
  const intercept = msg => {
    if (msg.sessionId !== sessionId || msg.method !== 'Fetch.requestPaused') return;
    const { requestId, request } = msg.params;
    const u = new URL(request.url);
    if (u.hostname !== 'example.com') {
      send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }).catch(() => {});
      return;
    }
    const file = join(dir, u.pathname === '/' ? 'index.html' : u.pathname);
    if (!existsSync(file)) {
      send('Fetch.fulfillRequest', { requestId, responseCode: 404, body: '' }).catch(() => {});
      return;
    }
    send('Fetch.fulfillRequest', { requestId, responseCode: 200,
      responseHeaders: [{ name: 'content-type', value: MIME[extname(file)] ?? 'application/octet-stream' }],
      body: readFileSync(file).toString('base64') }).catch(() => {});
  };
  chrome.listeners.add(intercept);
  await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await send('Page.navigate', { url: `https://example.com/${query}` });
  await app.waitFor(() => !!window.T?.G.worldGroup);
  assert.equal(await app.eval(() => matchMedia('(pointer:fine)').matches
    ? 'fine' : matchMedia('(pointer:coarse)').matches ? 'coarse' : 'none'),
  touch ? 'coarse' : 'fine', 'emulated pointer reaches the CSS');
  return app;
}
