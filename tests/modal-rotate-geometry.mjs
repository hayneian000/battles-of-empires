// Modal rotate-sequence DOM geometry (index.html, JS bundle blocked -
// the tests/ui-diet-dom-geometry.mjs pattern; CSS geometry exact, live
// wiring covered by the static contract in modal-stable.test.mjs and
// hud.ts visualViewport sync). Representative modal content injected.
// portrait 402x874 -> landscape 874x402 -> portrait, for menu, briefing,
// setup, pause sheet, help, results, and the battle popups (rotate hint,
// advisor, toasts, selected panel + formation dropdown, info bar,
// banner). Asserts every visible modal rect stays inside the viewport,
// centered cards stay centered (<=2px), and returning to portrait
// reproduces the original rect (<=1.5px drift - the "slip").
// Usage: npm run build && node tests/modal-rotate-geometry.mjs
// Harness pattern (route interception, WebGL policy, CDP capture) is
// scripts/qa.mjs; see ~/workspace/browser-fix/README.md.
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
const HTML = readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const SHOTS = path.join(ROOT, 'docs', 'qa', 'screenshots');
const PORT = Number(process.env.QA_PORT || 4217);
mkdirSync(SHOTS, { recursive: true });
let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' - ' + detail : ''}`);
  if (!ok) failures++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html' }); res.end(HTML);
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
const ctx = await browser.newContext({
  viewport: { width: 402, height: 874 }, hasTouch: true, isMobile: true,
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15',
});
const page = await ctx.newPage();
page.setDefaultTimeout(60000);
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
await page.route('**/*', async route => {
  const u = new URL(route.request().url());
  if (u.pathname.endsWith('favicon.ico')) { await route.fulfill({ status: 204, body: '' }); return; }
  if (u.hostname === 'example.com' && (u.pathname === '/' || u.pathname.endsWith('.html'))) {
    try {
      const body = await new Promise((resolve, reject) => {
        http.get({ host: '127.0.0.1', port: PORT, path: '/', headers: route.request().headers() }, r => {
          const c = [];
          r.on('data', d => c.push(d));
          r.on('end', () => resolve({ status: r.statusCode, headers: { 'content-type': r.headers['content-type'] }, body: Buffer.concat(c) }));
        }).on('error', reject);
      });
      await route.fulfill(body);
    } catch { await route.fulfill({ status: 200, body: '' }).catch(() => {}); }
  } else await route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }).catch(() => {}); // bundle blocked
});
await page.goto('https://example.com/?quality=low', { waitUntil: 'commit', timeout: 120000 });
await page.waitForTimeout(400);
check('page loads (DOM mode, bundle blocked)',
  await page.evaluate(() => !!document.getElementById('pauseSheet')));
// Representative content the live app would render.
await page.evaluate(() => {
  document.body.style.background = 'linear-gradient(#7a9a5b,#4a6a3b)';
  document.getElementById('briefTitle').textContent = 'Vaslui \u00b7 1475';
  document.getElementById('briefDateline').textContent = '10 January 1475 - Vaslui, Moldavia';
  document.getElementById('briefText').innerHTML =
    '<p>' + 'Stephen the Great drew the Ottoman host into the marshy valley. '.repeat(6) + '</p>' +
    '<h3>Forces</h3><p>' + 'Moldavian levies, arquebusiers and light cavalry. '.repeat(4) + '</p>';
  document.getElementById('selPanel').innerHTML =
    '<button id="selClose" aria-label="Deselect unit">\u2715</button>' +
    '<div id="selName">1st Line Infantry</div>' +
    '<div id="selStats"><b>120/120</b> men \u00b7 Morale <b>82</b> \u00b7 Ready</div>' +
    '<label class="form-dd"><span>Formation</span><select id="formSelect" aria-label="Formation">' +
    '<option>Line - 68% fire</option><option>Square - anti-cavalry</option></select></label>' +
    '<div id="orderBtns"><button class="obtn on">Run: ON</button><button class="obtn">Halt</button>' +
    '<button class="obtn">Fire at will: ON</button><button class="obtn">More</button></div>';
  const cards = document.getElementById('unitCards');
  for (const n of ['1st Line Infantry','Grenadiers','Heavy Cavalry','Foot Artillery']) {
    const b = document.createElement('button'); b.className = 'unit-card';
    b.innerHTML = `<div class="uc-name">${n}</div><div class="uc-men">120/120 men</div>` +
      '<div class="bar hp"><i style="width:100%"></i></div><div class="uc-state">Steady</div>';
    cards.appendChild(b);
  }
});

async function capture(name) {
  await page.waitForTimeout(250);
  const buf = await page.screenshot({ path: path.join(SHOTS, name) });
  console.log(`  shot docs/qa/screenshots/${name} (${buf.length}B)`);
}
// Measure rects by id or selector; returns viewport + vv vars + lock state.
const measure = sels => page.evaluate(list => {
  const out = { vw: innerWidth, vh: innerHeight,
    vvTop: document.documentElement.style.getPropertyValue('--vv-top'),
    vvHeight: document.documentElement.style.getPropertyValue('--vv-height'),
    modalOpen: document.body.classList.contains('modal-open'), rects: {} };
  for (const sel of list) {
    const el = document.querySelector(sel);
    if (!el) { out.rects[sel] = null; continue; }
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    out.rects[sel] = { x: r.x, y: r.y, right: r.right, bottom: r.bottom,
      w: r.width, h: r.height, display: cs.display,
      scrollable: el.scrollHeight > el.clientHeight + 1 };
  }
  return out;
}, sels);
function assertInside(label, m, sels) {
  for (const sel of sels) {
    const r = m.rects[sel];
    if (!r || r.display === 'none' || r.w === 0) { check(`${label} ${sel} visible`, false, JSON.stringify(r)); continue; }
    const ok = r.x >= -1 && r.y >= -1 && r.right <= m.vw + 1 && r.bottom <= m.vh + 1;
    check(`${label} ${sel} inside ${m.vw}x${m.vh}`, ok,
      `${Math.round(r.w)}x${Math.round(r.h)} @${Math.round(r.x)},${Math.round(r.y)}..${Math.round(r.right)},${Math.round(r.bottom)}`);
  }
}
async function rotate(w, h) {
  await page.setViewportSize({ width: w, height: h });
  await page.evaluate(() => window.dispatchEvent(new Event('orientationchange')));
  await page.waitForTimeout(650); // past the 350ms settle re-pin
}
// Centered-card sequence: portrait (already) -> landscape -> portrait.
async function cardSeq(label, sel, shotBase, shots = ['portrait','landscape','portrait-again']) {
  const p1 = await measure([sel]);
  assertInside(`${label} portrait`, p1, [sel]);
  const c1 = p1.rects[sel];
  check(`${label} portrait centered`, Math.abs(c1.x + c1.w / 2 - p1.vw / 2) <= 2,
    `cx=${(c1.x + c1.w / 2).toFixed(1)} vs ${p1.vw / 2}; vv-top=${p1.vvTop} vv-height=${p1.vvHeight} modal-open=${p1.modalOpen}`);
  if (shots.includes('portrait')) await capture(`${shotBase}-portrait.png`);
  await rotate(874, 402);
  const l = await measure([sel]);
  assertInside(`${label} landscape`, l, [sel]);
  const cl = l.rects[sel];
  check(`${label} landscape centered`, Math.abs(cl.x + cl.w / 2 - l.vw / 2) <= 2,
    `cx=${(cl.x + cl.w / 2).toFixed(1)} vs ${l.vw / 2}; card scrollable=${cl.scrollable}`);
  if (shots.includes('landscape')) await capture(`${shotBase}-landscape.png`);
  await rotate(402, 874);
  const p2 = await measure([sel]);
  assertInside(`${label} portrait-again`, p2, [sel]);
  const c2 = p2.rects[sel];
  const drift = Math.max(Math.abs(c2.x - c1.x), Math.abs(c2.y - c1.y),
    Math.abs(c2.w - c1.w), Math.abs(c2.h - c1.h));
  check(`${label} no drift after rotate round-trip`, drift <= 1.5, `drift=${drift.toFixed(2)}px`);
  if (shots.includes('portrait-again')) await capture(`${shotBase}-portrait-again.png`);
  return p2;
}

try {
  // Menu (scroll screen) + briefing + setup.
  assertInside('menu portrait', await measure(['#menu', '.menu-inner']), ['#menu']);
  await page.evaluate(() => document.body.classList.add('modal-open'));
  check('body.modal-open scroll lock class applies', (await measure([])).modalOpen === true);
  await page.evaluate(() => {
    document.getElementById('menu').classList.add('hidden');
    document.getElementById('briefing').classList.remove('hidden');
  });
  await page.waitForTimeout(300);
  {
    const seq = [];
    for (const [label, w, h] of [['portrait',402,874],['landscape',874,402],['portrait-again',402,874]]) {
      if (label !== 'portrait') await rotate(w, h);
      const m = await measure(['#briefing', '.brief-card']);
      assertInside(`briefing ${label}`, m, ['#briefing']);
      const c = m.rects['.brief-card'];
      check(`briefing ${label} card horizontally inside, top anchored`,
        c.x >= -1 && c.right <= m.vw + 1 && c.y >= -1 && c.y <= 40,
        `${Math.round(c.w)}x${Math.round(c.h)} @${Math.round(c.x)},${Math.round(c.y)} (scrolls in #briefing)`);
      seq.push(c);
      await capture(`modal-briefing-${label}.png`);
    }
    const drift = Math.max(Math.abs(seq[2].x-seq[0].x), Math.abs(seq[2].y-seq[0].y),
      Math.abs(seq[2].w-seq[0].w), Math.abs(seq[2].h-seq[0].h));
    check('briefing no drift after rotate round-trip', drift <= 1.5, `drift=${drift.toFixed(2)}px`);
  }
  await page.evaluate(() => {
    document.getElementById('briefing').classList.add('hidden');
    document.getElementById('setup').classList.remove('hidden');
  });
  await page.waitForTimeout(300);
  await cardSeq('setup', '.setup-card', 'modal-setup');
  await page.evaluate(() => document.getElementById('setup').classList.add('hidden'));
  await page.waitForTimeout(200);

  // Battle popups: rotate hint, advisor, toast, info, banner, selPanel.
  await page.evaluate(() => {
    for (const id of ['topbar','minimapWrap','unitCards','touchControls','selPanel'])
      document.getElementById(id).classList.remove('hidden');
    document.getElementById('objectiveBar').classList.remove('hidden');
    document.getElementById('objectiveText').textContent = 'Break the enemy army.';
    const adv = document.getElementById('advisor');
    document.getElementById('advisorText').textContent =
      'Advisor: cavalry near the 1st Line Infantry. Form square before they charge?';
    adv.classList.remove('hidden');
    const t = document.createElement('div');
    t.className = 'toast'; t.textContent = 'Volley fire: full crash every ~26s.';
    document.getElementById('toasts').appendChild(t);
    const info = document.getElementById('infoBar');
    info.textContent = '1st Line Infantry selected: 120/120 men, morale 82.';
    info.classList.remove('hidden');
    const b = document.getElementById('banner');
    b.textContent = 'Battle Joined'; b.classList.remove('hidden');
    document.getElementById('rotateHint').classList.remove('hidden');
  });
  // toast slide-in must finish before the baseline rect (drift check)
  await page.evaluate(async () => {
    const t = document.querySelector('.toast');
    await Promise.all(t.getAnimations().map(a => a.finished.catch(() => {})));
  });
  const popups = ['#rotateHint', '#advisor', '.toast', '#selPanel', '#formSelect', '#infoBar', '#banner'];
  const bp1 = await measure(popups);
  assertInside('battle popups portrait', bp1, popups);
  await capture('modal-battle-popups-portrait.png');
  await rotate(874, 402);
  const bl = await measure(popups);
  assertInside('battle popups landscape', bl, popups.filter(s => s !== '#rotateHint'));
  check('rotate hint hidden in landscape', bl.rects['#rotateHint'].display === 'none',
    `display=${bl.rects['#rotateHint'].display}`);
  await capture('modal-battle-popups-landscape.png');
  await rotate(402, 874);
  await page.evaluate(() => document.getElementById('rotateHint').classList.remove('hidden'));
  await page.waitForTimeout(300);
  const bp2 = await measure(popups);
  assertInside('battle popups portrait-again', bp2, popups);
  for (const sel of ['#selPanel', '#advisor', '.toast', '#rotateHint']) {
    const a = bp1.rects[sel], b = bp2.rects[sel];
    const drift = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y),
      Math.abs(b.w - a.w), Math.abs(b.h - a.h));
    check(`${sel} no drift after rotate round-trip`, drift <= 1.5, `drift=${drift.toFixed(2)}px`);
  }
  await capture('modal-battle-popups-portrait-again.png');
  const selFont = await page.evaluate(() =>
    getComputedStyle(document.getElementById('formSelect')).fontSize);
  check('formation select font >=16px (no iOS focus zoom)', parseFloat(selFont) >= 16, selFont);
  await page.evaluate(() => {
    for (const id of ['advisor', 'infoBar', 'banner', 'rotateHint'])
      document.getElementById(id).classList.add('hidden');
    document.getElementById('toasts').innerHTML = '';
  });

  // Pause sheet -> help -> results (centered cards).
  await page.evaluate(() => document.getElementById('pauseSheet').classList.remove('hidden'));
  await page.waitForTimeout(300);
  await cardSeq('pause sheet', '#pauseSheet .card', 'modal-pause');
  await page.evaluate(() => {
    document.getElementById('pauseSheet').classList.add('hidden');
    document.getElementById('help').classList.remove('hidden');
  });
  await page.waitForTimeout(400);
  await cardSeq('help', '#help .card', 'modal-help');
  await page.evaluate(() => document.getElementById('help').classList.add('hidden'));
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    document.getElementById('resTitle').textContent = 'Victory';
    document.getElementById('resSub').textContent = 'Test Battle, c. 1750. The enemy quits the field.';
    document.getElementById('resTable').innerHTML =
      '<tr><th></th><th>You</th><th>Enemy</th></tr>' +
      '<tr><td>Men remaining</td><td>412 / 480</td><td>96 / 480</td></tr>' +
      '<tr><td>Casualties</td><td>68</td><td>384</td></tr>' +
      '<tr><td>Battle time</td><td colspan="2">12:34</td></tr>';
    document.getElementById('results').classList.remove('hidden');
  });
  await page.waitForTimeout(400);
  await cardSeq('results', '#results .card', 'modal-results');
  // visualViewport offset simulation: hud.ts sets these vars when Safari
  // chrome offsets the visual viewport; overlay must pin to them.
  const pinned = await page.evaluate(() => {
    const r = document.documentElement.style;
    r.setProperty('--vv-top', '24px'); r.setProperty('--vv-left', '10px');
    r.setProperty('--vv-width', '382px'); r.setProperty('--vv-height', '800px');
    r.setProperty('--vv-bottom', '50px');
    const o = document.getElementById('results').getBoundingClientRect();
    const sel = document.getElementById('selPanel').getBoundingClientRect();
    return { ox: o.x, oy: o.y, ow: o.width, oh: o.height, selBottom: sel.bottom, vh: innerHeight };
  });
  check('overlay pins to --vv-top/left/width/height',
    pinned.ox === 10 && pinned.oy === 24 && pinned.ow === 382 && pinned.oh === 800,
    JSON.stringify(pinned));
  check('selPanel lifts by --vv-bottom above browser chrome',
    pinned.vh - pinned.selBottom >= 118 + 50 - 1,
    `gap below panel=${Math.round(pinned.vh - pinned.selBottom)}px (118 zone + 50 chrome)`);
  await page.evaluate(() => {
    const r = document.documentElement.style;
    for (const v of ['--vv-top','--vv-left','--vv-width','--vv-height','--vv-bottom'])
      r.removeProperty(v);
  });
} catch (e) {
  check('rotate geometry run completed', false, e.message.split('\n')[0]);
}
check('zero console/page errors', errors.length === 0, errors.slice(0, 4).join(' | ') || 'none');
await browser.close(); server.close(); fwd.kill();
console.log(failures ? `\n${failures} FAILURES` : '\nALL MODAL ROTATE CHECKS PASS');
process.exit(failures ? 1 : 0);
