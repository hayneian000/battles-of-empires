#!/usr/bin/env node
// Stat-card QA (lane E): briefing roster -> pike card, arena-setup
// cards for melee/missile/cavalry/artillery/pike, builder Stats,
// selected-unit tap-expand in battle, mobile portrait/landscape.
// Asserts card content, tap-to-explain, and panel/tray non-overlap;
// screenshots to docs/screenshots/stat-card-*.jpg.
//
// Run: npm run build && node scripts/qa-stat-card.mjs
// Harness: same headless-Chrome setup as scripts/qa-arena.mjs.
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
const DIST = process.env.QA_DIST ? path.resolve(process.env.QA_DIST) : path.join(ROOT, 'dist');
const SHOTS = path.join(ROOT, 'docs', 'screenshots');
const PORT = Number(process.env.QA_PORT || 4193);
mkdirSync(SHOTS, { recursive: true });
if (!existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/index.html missing - run `npm run build` first');
  process.exit(2);
}
const checks = [], errors = [], shots = [];
const check = (name, ok, detail = '') => {
  checks.push({ name, ok: !!ok, detail: String(detail) });
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name}${detail ? ' - ' + detail : ''}`);
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const MIME = { '.html': 'text/html', '.js': 'text/javascript',
  '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png' };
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

async function newPage(viewport, { touch = false } = {}) {
  const ctx = await browser.newContext({
    viewport, hasTouch: touch, isMobile: touch,
    userAgent: touch
      ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15'
      : undefined,
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(60000);
  page.on('console', m => {
    if (m.type() === 'error') errors.push('console: ' + m.text());
  });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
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
  await page.goto('https://example.com/?quality=low',
    { waitUntil: 'commit', timeout: 120000 });
  let ready = false;
  for (let i = 0; i < 60 && !ready; i++) {
    ready = await page.evaluate(
      () => !!(window.__game && window.__game.startArena)).catch(() => false);
    if (!ready) await sleep(2000);
  }
  check(`page loads ${viewport.width}x${viewport.height}`, ready);
  if (ready) await page.evaluate(() => window.__game.setSimming(true))
    .catch(() => {});
  return page;
}
async function shot(page, name) {
  const file = path.join(SHOTS, name);
  await page.screenshot({ path: file, timeout: 300000,
    type: 'jpeg', quality: 80 });
  shots.push(file);
  console.log(`  shot ${name}`);
}
const cardText = page => page.evaluate(() =>
  document.querySelector('#scOverlay .sc-card')?.textContent || '');
const overlap = page => page.evaluate(() => {
  const r = id => {
    const el = document.getElementById(id);
    if (!el || el.classList.contains('hidden')) return null;
    const b = el.getBoundingClientRect();
    return b.width && b.height ? b : null;
  };
  const panel = r('selPanel'), tray = r('unitCards'), touch = r('touchControls');
  const hit = (a, b) => !!(a && b && a.left < b.right && b.left < a.right &&
    a.top < b.bottom && b.top < a.bottom);
  return {
    panel: panel && [panel.left, panel.top, panel.right, panel.bottom].map(Math.round),
    tray: tray && [tray.left, tray.top, tray.right, tray.bottom].map(Math.round),
    panelTray: hit(panel, tray), panelTouch: hit(panel, touch),
    inViewport: !!panel && panel.left >= -1 && panel.top >= -1 &&
      panel.right <= innerWidth + 1 && panel.bottom <= innerHeight + 1,
  };
});

try {
  // ---------- desktop: briefing roster -> pike card
  const page = await newPage({ width: 1280, height: 800 });
  await page.waitForTimeout(1000);
  await page.evaluate(() => window.__game.openBriefing('bannockburn'));
  await page.waitForTimeout(600);
  const roster = await page.evaluate(() => ({
    chips: document.querySelectorAll('#scRoster .sc-chip').length,
    pike: !!document.querySelector('#scRoster .sc-chip[data-def="schiltronSpearman"]'),
  }));
  check('briefing roster chips incl. pike', roster.chips >= 8 && roster.pike,
    JSON.stringify(roster));
  await page.evaluate(() =>
    document.getElementById('scRoster').scrollIntoView());
  await page.waitForTimeout(300);
  await shot(page, 'stat-card-briefing-roster.jpg');
  await page.click('#scRoster .sc-chip[data-def="schiltronSpearman"]');
  await page.waitForTimeout(400);
  let text = await cardText(page);
  check('pike card: bonus vs cav + charge defence + traits',
    /Bonus vs Cavalry/.test(text) && /Charge Defence/.test(text) &&
    /Pike Block/.test(text) && /Doctrine:/.test(text));
  await shot(page, 'stat-card-pike.jpg');
  // Tap a stat row: formula tip box opens.
  await page.click('#scOverlay [data-sc-key="bonusVsCav"]');
  await page.waitForTimeout(300);
  const tip = await page.evaluate(() =>
    document.querySelector('#scOverlay [data-sc-tipbox]')?.textContent || '');
  check('tap stat row explains formula', /multiplier vs mounted/.test(tip), tip.slice(0, 90));
  await page.click('#scOverlay .sc-close');
  await page.waitForTimeout(300);
  check('overlay closes', await page.evaluate(() => !document.getElementById('scOverlay')));

  // ---------- desktop: arena setup cards, five unit types
  await page.evaluate(() => {
    document.getElementById('briefBack').click();
    window.__game.openArenaSetup();
  });
  await page.waitForTimeout(600);
  const types = [
    ['falxman', 'melee', /Armour-Piercing\s*65%/],
    ['romanArcher', 'missile', /Missile Range/],
    ['romanCavalry', 'cavalry', /Shock Cavalry/],
    ['artilleryRed', 'artillery', /Canister/],
    ['schiltronSpearman', 'pike-arena', /Pike Block/],
  ];
  for (const [def, label, re] of types) {
    await page.evaluate(d => {
      const sel = document.getElementById('arenaDefA');
      sel.value = d;
      sel.dispatchEvent(new Event('change'));
    }, def);
    await page.waitForTimeout(200);
    await page.evaluate(() => {
      [...document.querySelectorAll('#arenaSetup .sc-open-btn')]
        .find(b => b.textContent.includes('Unit A'))?.click();
    });
    await page.waitForTimeout(400);
    text = await cardText(page);
    check(`arena card ${label} (${def})`,
      re.test(text) && /Melee Attack/.test(text) && /Leadership/.test(text));
    await shot(page, `stat-card-${label}.jpg`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
  }

  // ---------- desktop: custom builder Stats
  await page.evaluate(() => {
    document.getElementById('arenaSetup').classList.add('hidden');
    document.getElementById('customBtn').click();
  });
  await page.waitForTimeout(600);
  const builder = await page.evaluate(() => ({
    rows: document.querySelectorAll('#builderRows .builder-row').length,
    stats: document.querySelectorAll('#builderRows .sc-open-btn').length,
    total: document.getElementById('builderTotal')?.textContent || '',
  }));
  check('builder rows + Stats buttons', builder.rows >= 7 && builder.stats === builder.rows,
    JSON.stringify(builder));
  await page.evaluate(() =>
    document.getElementById('builderWrap').scrollIntoView());
  await page.waitForTimeout(300);
  await shot(page, 'stat-card-builder.jpg');
  await page.evaluate(() =>
    document.querySelector('#builderRows .sc-open-btn').click());
  await page.waitForTimeout(400);
  text = await cardText(page);
  check('builder card opens (line infantry, missile group)',
    /Missile/.test(text) && /Ammo/.test(text));
  await shot(page, 'stat-card-builder-card.jpg');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);

  // ---------- desktop: battle tap-expand (selected unit)
  await page.evaluate(async () => {
    document.getElementById('setup').classList.add('hidden');
    await window.__game.startArena(
      { a: 'legionary', b: 'falxman', terrain: 'flat', seed: 42, side: 'a' });
    window.__game.simulate(6);
    window.__game.setSimming(true);
    window.__game.selectUnit(0);
  });
  await page.waitForTimeout(600);
  const compact = await page.evaluate(() => {
    const panel = document.getElementById('selPanel');
    return {
      header: panel.querySelector('.sc-compact-head')?.textContent.replace(/\s+/g, ' ') || '',
      bars: panel.querySelectorAll('.sc-bar-row').length,
      tiles: panel.querySelectorAll('.sc-tile').length,
      groups: [...panel.querySelectorAll('.sc-order-label')].map(e => e.textContent),
      text: panel.textContent,
      wall: !!panel.querySelector('[data-ss="mode"], [data-ss="behavior"], [data-ss="ground"]'),
      meleeAria: panel.querySelector('button[data-act="meleemode"]')?.getAttribute('aria-label'),
      meleeVisible: panel.querySelector('button[data-act="meleemode"]')?.textContent,
    };
  });
  check('compact header one line: name men morale state',
    /Legionaries/.test(compact.header) && /72\/72/.test(compact.header) &&
    /86/.test(compact.header), compact.header);
  check('compact bars + stat grid', compact.bars === 4 && compact.tiles === 4,
    `bars ${compact.bars} tiles ${compact.tiles}`);
  check('orders grouped Move/Fire/Formation/Details',
    JSON.stringify(compact.groups) === JSON.stringify(['Move', 'Fire', 'Formation', 'Details']),
    compact.groups.join(','));
  check('compact has no duplicated wall text',
    !compact.wall && !/Eager|formation:|fire at will|Morale factors/.test(compact.text));
  check('melee toggle short label, full aria',
    compact.meleeVisible === '\u2694 Melee OFF' &&
    compact.meleeAria === '\u2694 Melee mode: OFF (fire mode)',
    `${compact.meleeVisible} | ${compact.meleeAria}`);
  await page.evaluate(() => window.__game.snapshotPng());
  await page.waitForTimeout(300);
  await shot(page, 'stat-card-compact-desktop.jpg');
  // Tap tests: run / melee / fire toggles + formation dropdown.
  const taps = await page.evaluate(() => {
    const q = a => document.querySelector(`#selPanel button[data-act="${a}"]`);
    const out = {};
    q('run').click(); out.run = q('run').textContent;
    q('meleemode').click(); out.melee = q('meleemode').textContent;
    q('meleemode').click();
    q('fire').click(); out.fire = q('fire').textContent;
    q('fire').click();
    const sel = document.getElementById('formSelect');
    sel.value = 'shieldwall';
    sel.dispatchEvent(new Event('change'));
    out.formation = document.getElementById('formSelect')?.value;
    return out;
  });
  check('tap toggles run/melee/fire + formation dropdown',
    /Walk/.test(taps.run) && /Melee ON/.test(taps.melee) &&
    /Hold fire/.test(taps.fire) && taps.formation === 'shieldwall',
    JSON.stringify(taps));
  await page.click('#selPanel button[data-act="expand"]');
  await page.waitForTimeout(500);
  const panelCard = await page.evaluate(() => ({
    card: !!document.querySelector('#selPanel .sc-card'),
    text: document.querySelector('#selPanel .sc-card')?.textContent || '',
    scOpen: document.getElementById('selPanel').classList.contains('sc-open'),
  }));
  check('expanded panel shows full card live',
    panelCard.card && panelCard.scOpen && /Kills \d+/.test(panelCard.text) &&
    /XP rank/.test(panelCard.text));
  check('details text wall only in expanded', await page.evaluate(() =>
    !!document.querySelector('#selPanel .sc-details [data-ss="mode"]')));
  let ov = await overlap(page);
  check('desktop panel no tray overlap, in viewport',
    !ov.panelTray && ov.inViewport, JSON.stringify(ov));
  await page.evaluate(() => window.__game.snapshotPng());
  await page.waitForTimeout(300);
  await shot(page, 'stat-card-battle-desktop.jpg');
  // Arena panel Card A live overlay.
  await page.evaluate(() => {
    [...document.querySelectorAll('#arenaPanel button')]
      .find(b => b.textContent === 'Card A')?.click();
  });
  await page.waitForTimeout(400);
  check('arena panel Card A live overlay', /Legionaries/.test(await cardText(page)));
  await page.keyboard.press('Escape');

  // ---------- mobile portrait: battle expand + briefing
  const mob = await newPage({ width: 390, height: 844 }, { touch: true });
  await mob.waitForTimeout(1000);
  await mob.evaluate(async () => {
    await window.__game.startArena(
      { a: 'romanArcher', b: 'romanCavalry', terrain: 'flat', seed: 7, side: 'a' });
    window.__game.simulate(4);
    window.__game.setSimming(true);
    window.__game.selectUnit(0);
  });
  await mob.waitForTimeout(600);
  check('portrait compact header/groups, no wall', await mob.evaluate(() => {
    const panel = document.getElementById('selPanel');
    return !!panel.querySelector('.sc-compact-head') &&
      panel.querySelectorAll('.sc-order-group').length >= 4 &&
      !panel.querySelector('[data-ss="mode"]');
  }));
  await mob.evaluate(() => window.__game.snapshotPng());
  await mob.waitForTimeout(300);
  await shot(mob, 'stat-card-compact-portrait.jpg');
  await mob.tap('#selPanel button[data-act="expand"]');
  await mob.waitForTimeout(500);
  ov = await overlap(mob);
  check('portrait panel no tray/touch overlap, in viewport',
    !ov.panelTray && !ov.panelTouch && ov.inViewport, JSON.stringify(ov));
  check('portrait card present', await mob.evaluate(() =>
    !!document.querySelector('#selPanel .sc-card')));
  await mob.evaluate(() => window.__game.snapshotPng());
  await mob.waitForTimeout(300);
  await shot(mob, 'stat-card-battle-portrait.jpg');
  // Tap a row on mobile: tip box.
  await mob.evaluate(() =>
    document.querySelector('#selPanel [data-sc-key="accuracy"]')?.scrollIntoView());
  await mob.evaluate(() =>
    document.querySelector('#selPanel [data-sc-key="accuracy"]')?.click());
  await mob.waitForTimeout(300);
  const mobTip = await mob.evaluate(() =>
    document.querySelector('#selPanel [data-sc-tipbox]')?.textContent || '');
  check('portrait tap row explains accuracy', /quality/.test(mobTip), mobTip.slice(0, 80));
  await shot(mob, 'stat-card-battle-portrait-tip.jpg');

  // ---------- mobile landscape: battle expand
  const land = await newPage({ width: 844, height: 390 }, { touch: true });
  await land.waitForTimeout(1000);
  await land.evaluate(async () => {
    await window.__game.startArena(
      { a: 'artilleryRed', b: 'heavyCavRed', terrain: 'flat', seed: 9, side: 'a' });
    window.__game.simulate(4);
    window.__game.setSimming(true);
    window.__game.selectUnit(0);
  });
  await land.waitForTimeout(600);
  await land.evaluate(() => window.__game.snapshotPng());
  await land.waitForTimeout(300);
  await shot(land, 'stat-card-compact-landscape.jpg');
  await land.tap('#selPanel button[data-act="expand"]');
  await land.waitForTimeout(500);
  ov = await overlap(land);
  check('landscape panel no tray/touch overlap, in viewport',
    !ov.panelTray && !ov.panelTouch && ov.inViewport, JSON.stringify(ov));
  check('landscape artillery card present', await land.evaluate(() =>
    /Artillery/.test(document.querySelector('#selPanel .sc-card')?.textContent || '')));
  await land.evaluate(() => window.__game.snapshotPng());
  await land.waitForTimeout(300);
  await shot(land, 'stat-card-battle-landscape.jpg');
} finally {
  await browser.close().catch(() => {});
  fwd.kill();
  server.close();
}
check('zero console/page errors', errors.length === 0, errors.join(' | '));
const failed = checks.filter(c => !c.ok);
console.log(`QA_STAT_CARD_JSON ${JSON.stringify({ checks: checks.length,
  failed: failed.length, shots })}`);
process.exit(failed.length ? 1 : 0);
