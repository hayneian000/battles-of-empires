#!/usr/bin/env node
// Compact selected-panel QA (lane E, Ian duplicate-wall redesign):
// ONE page load, three viewports (desktop / portrait / landscape via
// setViewportSize), compact header+bars+grid, grouped icon orders,
// tap toggles + formation dropdown, expand to card+Details, overlap
// assertions. Full-surface QA is scripts/qa-stat-card.mjs; this is
// the fast lane check when the VM is contended.
//
// Run: npm run build && node scripts/qa-compact-panel.mjs
// QA_DIST=dist-qa node scripts/qa-compact-panel.mjs  (esbuild bundle)
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync, mkdirSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = process.env.QA_DIST ? path.resolve(process.env.QA_DIST)
  : path.join(ROOT, 'dist');
const SHOTS = path.join(ROOT, 'docs', 'screenshots');
const PORT = Number(process.env.QA_PORT || 4194);
mkdirSync(SHOTS, { recursive: true });
if (!existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/index.html missing - run `npm run build` first');
  process.exit(2);
}
const checks = [], errors = [], shots = [];
const check = (name, ok, detail = '') => {
  checks.push({ name, ok: !!ok });
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name}${detail ? ' - ' + detail : ''}`);
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const MIME = { '.html': 'text/html', '.js': 'text/javascript',
  '.css': 'text/css', '.wasm': 'application/wasm' };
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
const fwd = spawn('node', ['forwarder.mjs'],
  { cwd: '/home/hatch/workspace/browser-fix', stdio: 'ignore' });
await sleep(700);
const policy = '/home/hatch/workspace/browser-fix/policy.txt';
const sha = createHash('sha256').update(readFileSync(policy)).digest('hex');
const browser = await chromium.launch({
  executablePath: '/opt/meta-chromium/chrome',
  args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
    '--ignore-certificate-errors', '--proxy-server=http://127.0.0.1:18080',
    `--hatch-webgl-allowed-domains-file=${policy}`,
    `--hatch-webgl-allowed-domains-sha256=${sha}`],
});
const ctx = await browser.newContext({
  viewport: { width: 1280, height: 800 }, hasTouch: true,
});
const page = await ctx.newPage();
page.setDefaultTimeout(120000);
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push(e.message));
await page.route('**/*', async route => {
  const u = new URL(route.request().url());
  if (u.hostname === 'example.com') {
    try {
      const body = await new Promise((resolve, reject) => {
        http.get({ host: '127.0.0.1', port: PORT,
          path: u.pathname + u.search,
          headers: route.request().headers() }, r => {
          const c = [];
          r.on('data', d => c.push(d));
          r.on('end', () => resolve({ status: r.statusCode,
            headers: { 'content-type': r.headers['content-type'] },
            body: Buffer.concat(c) }));
        }).on('error', reject);
      });
      await route.fulfill(body);
    } catch { await route.abort().catch(() => {}); }
  } else await route.continue().catch(() => {});
});
async function shot(name) {
  const file = path.join(SHOTS, name);
  await page.screenshot({ path: file, timeout: 300000, type: 'jpeg', quality: 80 });
  shots.push(file); console.log(`  shot ${name}`);
}
const overlap = () => page.evaluate(() => {
  const r = id => {
    const el = document.getElementById(id);
    if (!el || el.classList.contains('hidden')) return null;
    const b = el.getBoundingClientRect();
    return b.width && b.height ? b : null;
  };
  const panel = r('selPanel'), tray = r('unitCards'), touch = r('touchControls');
  const hit = (a, b) => !!(a && b && a.left < b.right && b.left < a.right &&
    a.top < b.bottom && b.top < a.bottom);
  return { panelTray: hit(panel, tray), panelTouch: hit(panel, touch),
    inViewport: !!panel && panel.left >= -1 && panel.top >= -1 &&
      panel.right <= innerWidth + 1 && panel.bottom <= innerHeight + 1,
    panel: panel && [panel.left, panel.top, panel.right, panel.bottom].map(Math.round) };
});

try {
  await page.goto('https://example.com/?quality=low',
    { waitUntil: 'commit', timeout: 180000 });
  let ready = false;
  for (let i = 0; i < 90 && !ready; i++) {
    ready = await page.evaluate(
      () => !!(window.__game && window.__game.startArena)).catch(() => false);
    if (!ready) await sleep(2000);
  }
  check('page loads', ready);
  await page.evaluate(async () => {
    window.__game.setSimming(true);
    await window.__game.startArena(
      { a: 'legionary', b: 'falxman', terrain: 'flat', seed: 42, side: 'a' });
    window.__game.simulate(6);
    window.__game.setSimming(true);
    window.__game.selectUnit(0);
  });
  await page.waitForTimeout(800);

  for (const [label, vp] of [
    ['desktop', { width: 1280, height: 800 }],
    ['portrait', { width: 390, height: 844 }],
    ['landscape', { width: 844, height: 390 }],
  ]) {
    await page.setViewportSize(vp);
    await page.waitForTimeout(600);
    const c = await page.evaluate(() => {
      const panel = document.getElementById('selPanel');
      return {
        header: panel.querySelector('.sc-compact-head')?.textContent.replace(/\s+/g, ' ') || '',
        bars: panel.querySelectorAll('.sc-bar-row').length,
        tiles: panel.querySelectorAll('.sc-tile').length,
        groups: [...panel.querySelectorAll('.sc-order-label')].map(e => e.textContent),
        wall: !!panel.querySelector('[data-ss="mode"], [data-ss="behavior"]'),
        text: panel.textContent,
        btnH: panel.querySelector('button[data-act="meleemode"]')
          ?.getBoundingClientRect().height || 0,
      };
    });
    check(`${label} compact header/bars/grid/groups`,
      /Legionaries/.test(c.header) && /72\/72/.test(c.header) &&
      c.bars === 4 && c.tiles === 4 &&
      JSON.stringify(c.groups) === JSON.stringify(['Move', 'Fire', 'Formation', 'Details']),
      `${c.header} | ${c.groups.join(',')}`);
    check(`${label} compact no duplicate wall, 44px toggles`,
      !c.wall && !/Eager|formation:|fire at will|Morale factors/.test(c.text) &&
      c.btnH >= 44, `btnH ${c.btnH}`);
    let ov = await overlap();
    check(`${label} compact no overlap`, !ov.panelTray && ov.inViewport,
      JSON.stringify(ov));
    await page.evaluate(() => window.__game.snapshotPng());
    await page.waitForTimeout(300);
    await shot(`stat-card-compact-${label}.jpg`);
    if (label === 'desktop') {
      const taps = await page.evaluate(() => {
        const q = a => document.querySelector(`#selPanel button[data-act="${a}"]`);
        const out = {};
        q('run').click(); out.run = q('run').textContent;
        q('meleemode').click(); out.melee = q('meleemode').textContent;
        out.meleeAria = q('meleemode').getAttribute('aria-label');
        q('meleemode').click();
        q('fire').click(); out.fire = q('fire').textContent;
        q('fire').click();
        const sel = document.getElementById('formSelect');
        sel.value = 'shieldwall';
        sel.dispatchEvent(new Event('change'));
        out.formation = document.getElementById('formSelect')?.value;
        document.querySelector('#selPanel .sc-tile')?.click();
        out.tip = document.querySelector('#selPanel [data-sc-tipbox]')?.textContent || '';
        return out;
      });
      check('tap toggles + formation + tile tip',
        /Walk/.test(taps.run) && /Melee ON/.test(taps.melee) &&
        taps.meleeAria === '⚔ Melee mode: ON' && /Hold fire/.test(taps.fire) &&
        taps.formation === 'shieldwall' && /armour/i.test(taps.tip),
        JSON.stringify(taps).slice(0, 160));
    }
    // Expand -> card + Details, screenshot, collapse back.
    await page.evaluate(() =>
      document.querySelector('#selPanel button[data-act="expand"]')?.click());
    await page.waitForTimeout(600);
    const ex = await page.evaluate(() => ({
      card: !!document.querySelector('#selPanel .sc-card'),
      details: !!document.querySelector('#selPanel .sc-details [data-ss="mode"]'),
      text: document.querySelector('#selPanel .sc-card')?.textContent || '',
    }));
    check(`${label} expanded card + Details only there`,
      ex.card && ex.details && /Melee Attack/.test(ex.text) && /XP rank/.test(ex.text));
    ov = await overlap();
    check(`${label} expanded no tray overlap`, !ov.panelTray && ov.inViewport,
      JSON.stringify(ov));
    await page.evaluate(() => window.__game.snapshotPng());
    await page.waitForTimeout(300);
    await shot(`stat-card-battle-${label}.jpg`);
    await page.evaluate(() =>
      document.querySelector('#selPanel button[data-act="collapse"]')?.click());
    await page.waitForTimeout(400);
  }
} finally {
  await browser.close().catch(() => {});
  fwd.kill(); server.close();
}
check('zero console/page errors', errors.length === 0, errors.join(' | '));
const failed = checks.filter(c => !c.ok);
console.log(`QA_COMPACT_JSON ${JSON.stringify({ checks: checks.length,
  failed: failed.length, shots })}`);
process.exit(failed.length ? 1 : 0);
