// Headless game host for the replay harness (docs/REPLAY.md).
//
// Runs the real, unmodified game in plain Node and hands back the same
// window.__game API a browser page has. No Chrome, no GPU, no DOM library.
//
//  - src/main.ts is bundled in memory with esbuild (already installed with
//    vite), exactly like scripts/build-bench.mjs.
//  - THREE.WebGLRenderer is the only class replaced: rendering is output, the
//    sim never reads it back. Everything else in three stays real.
//  - Browser globals (window, document, timers, rAF) resolve to a private host
//    object, so nothing leaks into Node and every bootGame() call is a fresh
//    page with its own module state.
//  - requestAnimationFrame callbacks queue until host.frame(ms) runs them, so
//    the real main.ts loop can be driven at any frame rate without wall time.
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const RENDERER_STUB = `
export * from 'three-real';
export class WebGLRenderer {
  constructor() {
    this.domElement = document.createElement('canvas');
    this.shadowMap = {}; this.capabilities = { getMaxAnisotropy: () => 1 };
    this.info = { render: { calls: 0, triangles: 0 },
      memory: { geometries: 0, textures: 0 }, programs: [] };
  }
  setSize() {} setPixelRatio() {} render() {} compile() {} dispose() {}
  getPixelRatio() { return 1; }
}`;

const plugin = {
  name: 'replay-host',
  setup(b) {
    b.onResolve({ filter: /^three$/ }, args => args.namespace === 'three-stub' ? undefined
      : { path: 'three', namespace: 'three-stub' });
    b.onResolve({ filter: /^three-real$/ }, () =>
      ({ path: path.join(ROOT, 'node_modules/three/build/three.module.js') }));
    b.onLoad({ filter: /.*/, namespace: 'three-stub' }, () =>
      ({ contents: RENDERER_STUB, resolveDir: ROOT, loader: 'js' }));
    // Vite's import.meta.glob, expanded the way Vite does it.
    b.onLoad({ filter: /src\/data\/index\.ts$/ }, args => {
      const files = readdirSync(path.join(ROOT, 'src/data/battles'))
        .filter(f => f.endsWith('.ts')).sort();
      const src = readFileSync(args.path, 'utf8').replace(
        /const modules = import\.meta\.glob\('\.\/battles\/\*\.ts', \{ eager: true \}\);/,
        `${files.map((f, i) => `import * as battle${i} from './battles/${f}';`).join('\n')}
         const modules = {${files.map((f, i) => `'./battles/${f}': battle${i}`).join(',')}};`);
      if (/= import\.meta\.glob/.test(src))
        throw new Error('replay-headless: data/index.ts glob changed, update the shim');
      return { contents: src, loader: 'ts' };
    });
  },
};

const HOST_GLOBALS = ['window', 'document', 'location', 'history', 'navigator',
  'screen', 'localStorage', 'requestAnimationFrame', 'cancelAnimationFrame',
  'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval',
  'innerWidth', 'innerHeight', 'MutationObserver'];

let compiled = null;
/** Bundle once per process. The fingerprint identifies the exact code a
 *  replay was recorded on. */
export function compileGame() {
  compiled ??= build({
    entryPoints: [path.join(ROOT, 'src/main.ts')], absWorkingDir: ROOT,
    bundle: true, format: 'iife', platform: 'browser', target: 'es2022',
    write: false, logLevel: 'error', plugins: [plugin],
    define: Object.fromEntries(HOST_GLOBALS.map(k => [k, `__host.${k}`])),
  }).then(out => {
    const code = out.outputFiles[0].text;
    return {
      run: vm.compileFunction(code, ['__host'], { filename: 'battles-of-empires.bundle.js' }),
      fingerprint: createHash('sha256').update(code).digest('hex').slice(0, 16),
    };
  });
  return compiled;
}

const noop = () => {};

function makeContext2d() {
  const special = {
    measureText: () => ({ width: 10 }),
    createLinearGradient: () => ({ addColorStop: noop }),
    createRadialGradient: () => ({ addColorStop: noop }),
    createPattern: () => ({}),
    getImageData: (_x, _y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
  };
  return new Proxy(special, {
    get: (t, k) => k in t ? t[k] : noop,
    set: (t, k, v) => { t[k] = v; return true; },
  });
}

class HostElement {
  constructor(tag = 'div') {
    this.tagName = tag.toUpperCase(); this.nodeName = this.tagName;
    this.dataset = {}; this.children = []; this.childNodes = this.children;
    this.attributes = {}; this.parentElement = null; this.parentNode = null;
    this.textContent = ''; this.innerHTML = ''; this.value = ''; this.className = '';
    this.width = 300; this.height = 150; this.scrollTop = 0; this.scrollLeft = 0;
    this.style = { setProperty: noop, removeProperty: noop, getPropertyValue: () => '' };
    const cls = new Set();
    this.classList = {
      add: (...c) => c.forEach(x => cls.add(x)),
      remove: (...c) => c.forEach(x => cls.delete(x)),
      contains: c => cls.has(c),
      toggle: (c, on = !cls.has(c)) => { if (on) cls.add(c); else cls.delete(c); return on; },
    };
    this.found = new Map();
  }
  get firstChild() { return this.children[0] ?? null; }
  get firstElementChild() { return this.children[0] ?? null; }
  get lastElementChild() { return this.children.at(-1) ?? null; }
  get childElementCount() { return this.children.length; }
  appendChild(c) { this.children.push(c); c.parentElement = c.parentNode = this; return c; }
  append(...cs) { cs.forEach(c => typeof c === 'object' && this.appendChild(c)); }
  prepend(...cs) { this.append(...cs); }
  insertBefore(c) { return this.appendChild(c); }
  insertAdjacentElement(_w, c) { return this.appendChild(c); }
  insertAdjacentHTML() {}
  replaceChildren(...cs) { this.children.length = 0; this.append(...cs); }
  removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); return c; }
  remove() { this.parentElement?.removeChild(this); this.parentElement = this.parentNode = null; }
  after() {} before() {}
  // Markup is never parsed; a query answers with a stable placeholder.
  querySelector(s) { if (!this.found.has(s)) this.found.set(s, new HostElement()); return this.found.get(s); }
  querySelectorAll() { return []; }
  closest() { return null; }
  contains() { return false; }
  matches() { return false; }
  addEventListener() {} removeEventListener() {} dispatchEvent() { return true; }
  setAttribute(k, v) { this.attributes[k] = String(v); }
  getAttribute(k) { return this.attributes[k] ?? null; }
  hasAttribute(k) { return k in this.attributes; }
  removeAttribute(k) { delete this.attributes[k]; }
  getBoundingClientRect() { return { left: 0, top: 0, right: 900, bottom: 600, width: 900, height: 600, x: 0, y: 0 }; }
  setPointerCapture() {} releasePointerCapture() {} scrollIntoView() {} scrollTo() {}
  focus() {} blur() {} click() {}
  getContext(kind) { return kind === '2d' ? (this.ctx2d ??= makeContext2d()) : null; }
  toDataURL() { return ''; }
}

function makeHost(quality) {
  const byId = new Map(), store = new Map(), frames = [];
  const el = id => { if (!byId.has(id)) { const e = new HostElement(); e.id = id; byId.set(id, e); } return byId.get(id); };
  const listen = { addEventListener: noop, removeEventListener: noop, dispatchEvent: () => true };
  const document = {
    ...listen, body: new HostElement('body'), head: new HostElement('head'),
    documentElement: new HostElement('html'), hidden: false, visibilityState: 'visible',
    activeElement: null, getElementById: el, createElement: t => new HostElement(t),
    createElementNS: (_n, t) => new HostElement(t), createTextNode: () => new HostElement('#text'),
    createDocumentFragment: () => new HostElement('#fragment'),
    querySelector: s => document.body.querySelector(s), querySelectorAll: () => [],
  };
  const host = {
    ...listen, document,
    location: { search: `?quality=${quality}`, href: 'http://replay.invalid/', pathname: '/', hash: '' },
    history: { replaceState: noop, pushState: noop },
    navigator: { userAgent: 'boe-replay', maxTouchPoints: 0 }, screen: {},
    localStorage: {
      getItem: k => store.get(k) ?? null, setItem: (k, v) => { store.set(k, String(v)); },
      removeItem: k => { store.delete(k); },
    },
    innerWidth: 900, innerHeight: 600, devicePixelRatio: 1,
    matchMedia: () => ({ ...listen, matches: false }),
    requestAnimationFrame: f => frames.push(f), cancelAnimationFrame: noop,
    // Timers in the game are toasts, hints and panels, never sim.
    setTimeout: () => 0, clearTimeout: noop, setInterval: () => 0, clearInterval: noop,
    MutationObserver: class { observe() {} disconnect() {} },
  };
  host.window = host;
  /** Run one animation frame of the real main.ts loop at `ms`. */
  host.frame = ms => { for (const f of frames.splice(0)) f(ms); };
  return host;
}

/** A fresh game page. Returns { game: window.__game, frame, fingerprint }. */
export async function bootGame({ quality = 'high' } = {}) {
  const { run, fingerprint } = await compileGame();
  const host = makeHost(quality);
  run(host);
  if (!host.__game) throw new Error('replay-headless: window.__game was not installed');
  return { game: host.__game, frame: host.frame, fingerprint };
}
