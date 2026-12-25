// Melee mode QA (lane G): mixed-selection panel semantics, artillery
// exclusion, persistent card badge, fire-at-will suppression while
// ON (idle) + resume OFF, bayonet attack closing without firing,
// named ranged families (line/grenadier/rifle/Janissary/archer/
// dragoon) panel presence, desktop + mobile screenshots.
// Usage: npm run build && node scripts/qa-melee-mode.mjs
// Artifacts: ~/workspace/empire-qa-artifacts/melee-mode-ranged/
// Batched in-page sequences + freezeRender between screenshots:
// SwiftShader rAF under parallel-lane contention makes per-step
// evaluates take minutes each.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync } from 'node:fs';
import http from 'node:http'; import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium, devices } = require('playwright-core');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist'); const PORT = 4227;
const SHOTS = '/home/hatch/workspace/empire-qa-artifacts/melee-mode-ranged';
mkdirSync(SHOTS, { recursive: true });
const MIME = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.wasm':'application/wasm' };
const server = http.createServer((req,res)=>{ const u=new URL(req.url,'http://x'); let rel=u.pathname;
  if (rel.endsWith('/')) rel += 'index.html'; const f = path.join(DIST, rel);
  if (existsSync(f) && statSync(f).isFile()) { res.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream'}); res.end(readFileSync(f)); }
  else { res.writeHead(404); res.end('nf'); } });
await new Promise(r => server.listen(PORT, '127.0.0.1', r));
spawn('node', ['forwarder.mjs'], { cwd:'/home/hatch/workspace/browser-fix', stdio:'ignore' });
await new Promise(r => setTimeout(r, 700));
const policy = '/home/hatch/workspace/browser-fix/policy.txt';
const sha = createHash('sha256').update(readFileSync(policy)).digest('hex');
const browser = await chromium.launch({ executablePath:'/opt/meta-chromium/chrome',
  args:['--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--ignore-certificate-errors',
    '--proxy-server=http://127.0.0.1:18080',
    `--hatch-webgl-allowed-domains-file=${policy}`, `--hatch-webgl-allowed-domains-sha256=${sha}`] });
let failures = 0; const errors = []; const results = [];
const check = (name, ok, detail) => { results.push({ name, ok, detail });
  console.log(`${ok?'PASS':'FAIL'} ${name}: ${detail}`); if (!ok) failures++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function newPage(profile) {
  const ctx = await browser.newContext(profile);
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.route('**/*', async route => { const u = new URL(route.request().url());
    if (u.hostname === 'example.com') {
      const body = await new Promise((resolve,reject)=>{ http.get({host:'127.0.0.1',port:PORT,path:u.pathname+u.search,headers:route.request().headers()},r=>{const c=[];r.on('data',d=>c.push(d));r.on('end',()=>resolve({status:r.statusCode,headers:{'content-type':r.headers['content-type']},body:Buffer.concat(c)}));}).on('error',reject); });
      await route.fulfill(body);
    } else await route.continue().catch(()=>{}); });
  const cdp = await ctx.newCDPSession(page);
  return { ctx, page, cdp };
}
async function capture(page, cdp, name) {
  // unfreeze briefly so the canvas is live in the shot, then refreeze
  await page.evaluate(() => window.__game.freezeRender(false)).catch(()=>{});
  await sleep(900);
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(path.join(SHOTS, name), Buffer.from(data, 'base64'));
  await page.evaluate(() => window.__game.freezeRender(true)).catch(()=>{});
  console.log('shot', name);
}
async function gotoBattle(page) {
  await page.goto('https://example.com/?test&quality=low',
    { waitUntil: 'commit', timeout: 180000 });
  for (let i = 0; i < 240; i++) {
    const phase = await Promise.race([
      page.evaluate(() => window.__game?.getState().phase).catch(()=>null),
      sleep(20000).then(() => 'evaluate-timeout')]);
    if (i % 10 === 0) console.log('  phase poll', i, phase);
    if (phase === 'battle') {
      await page.evaluate(() => { window.__game.setPaused(true);
        window.__game.freezeRender(true); });
      return true;
    }
    await sleep(1500);
  }
  return false;
}

// ---- desktop: panel semantics + seeded behaviour, batched ----
{
  const { ctx, page, cdp } = await newPage({ viewport: { width: 1100, height: 700 } });
  check('desktop battle loads', await gotoBattle(page), '1100x700 ?test');
  const R = await page.evaluate(async () => {
    const g = window.__game, out = {};
    const btn = act => { const b = document.querySelector(
      `#selPanel button[data-act="${act}"]`);
      return b ? { label: b.getAttribute('aria-label'), visible: b.textContent, tip: b.dataset.tip || '', cls: b.className } : null; }; // compact icon toggle: full wording in aria-label
    const modeLine = () => document.querySelector(
      '#selPanel [data-ss="mode"]')?.textContent || '';
    await g.startBattle({ seed: 20261223 });
    g.setPaused(true); g.freezeRender(true);
    let m = g.unitModes();
    const idx = k => m.findIndex(u => u.defKey === k);
    const line = idx('lineInfRed'), gren = idx('grenadierRed'),
      rifle = idx('rifleLightRed'), drag = idx('dragoonRed'),
      gun = idx('artilleryRed'), cav = idx('heavyCavRed');
    out.indices = { line, gren, rifle, drag, gun, cav };
    out.defaults = { drag: m[drag].meleeMode, line: m[line].meleeMode };
    g.selectUnit(line); out.lineBtn = btn('meleemode');
    g.selectUnit(drag); out.dragBtn = btn('meleemode');
    const card = document.querySelectorAll('.unit-card')[drag];
    const badgeEl = card?.querySelector('.uc-mode');
    out.badge = badgeEl ? { text: badgeEl.textContent,
      hidden: badgeEl.classList.contains('hidden'), cardCls: card.className } : null;
    // mixed, gun first
    g.selectUnits([gun, line, drag]);
    out.mixedBtn = btn('meleemode');
    document.querySelector('#selPanel button[data-act="expand"]')?.click();
    out.mixedLine = modeLine(); // mode text wall lives in Details now
    out.mixedSel = g.selectedNames();
    return out;
  });
  console.log(JSON.stringify(R.indices));
  check('custom army has line/grenadier/rifle/dragoon/artillery/cavalry',
    Object.values(R.indices).every(i => i >= 0), JSON.stringify(R.indices));
  check('dragoons default melee ON, line OFF',
    R.defaults.drag === true && R.defaults.line === false, JSON.stringify(R.defaults));
  check('line panel label OFF (fire mode)',
    R.lineBtn?.label === '\u2694 Melee mode: OFF (fire mode)', R.lineBtn?.label);
  check('dragoon panel label ON + persistent card badge',
    R.dragBtn?.label === '\u2694 Melee mode: ON' &&
    R.badge?.text === '\u2694 MELEE MODE' && !R.badge.hidden &&
    /melee-mode/.test(R.badge.cardCls), JSON.stringify(R.badge));
  check('mixed gun-first selection reads MIXED (1/2 on), exclusion named',
    R.mixedBtn?.label === '\u2694 Melee mode: MIXED (1/2 on)' &&
    /mixed/.test(R.mixedBtn.cls) && /unaffected/.test(R.mixedLine) &&
    /no fire at will/.test(R.mixedLine),
    `${R.mixedBtn?.label} | ${R.mixedLine}`);
  await capture(page, cdp, 'melee-mode-mixed-desktop.png');

  const R2 = await page.evaluate(() => {
    const g = window.__game, out = {};
    const btn = act => document.querySelector(
      `#selPanel button[data-act="${act}"]`)?.getAttribute('aria-label') || null;
    const click = act => document.querySelector(
      `#selPanel button[data-act="${act}"]`)?.click();
    let m = g.unitModes();
    const idx = k => m.findIndex(u => u.defKey === k);
    const line = idx('lineInfRed'), drag = idx('dragoonRed'), gun = idx('artilleryRed');
    click('meleemode'); // mixed -> all ranged ON
    m = g.unitModes();
    out.afterOn = { line: m[line].meleeMode, drag: m[drag].meleeMode,
      gun: m[gun].meleeMode, btn: btn('meleemode') };
    click('meleemode'); // -> OFF
    m = g.unitModes();
    out.afterOff = { line: m[line].meleeMode, drag: m[drag].meleeMode,
      gun: m[gun].meleeMode, btn: btn('meleemode') };
    // artillery only: n/a + M no-op with toast
    g.selectUnit(gun);
    const b = document.querySelector('#selPanel button[data-act="meleemode"]');
    out.gunBtn = b ? { label: b.getAttribute('aria-label'), tip: b.dataset.tip || '' } : null;
    const orderBefore = g.unitModes()[gun].order;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'm' }));
    m = g.unitModes();
    out.gunAfterM = { meleeMode: m[gun].meleeMode, order: m[gun].order, orderBefore,
      toasts: [...document.querySelectorAll('.toast')].map(t => t.textContent) };
    return out;
  });
  check('mixed toggle unifies ranged ON, artillery untouched',
    R2.afterOn.line === true && R2.afterOn.drag === true &&
    R2.afterOn.gun === false && R2.afterOn.btn === '\u2694 Melee mode: ON (2/2)',
    JSON.stringify(R2.afterOn));
  check('second toggle turns ranged OFF, artillery still untouched',
    R2.afterOff.line === false && R2.afterOff.drag === false &&
    R2.afterOff.gun === false &&
    R2.afterOff.btn === '\u2694 Melee mode: OFF (fire mode) (0/2)',
    JSON.stringify(R2.afterOff));
  check('artillery panel n/a explained; M changes nothing',
    R2.gunBtn?.label === '\u2694 Melee mode: n/a (artillery)' &&
    /Artillery has no melee mode/.test(R2.gunBtn.tip) &&
    R2.gunAfterM.meleeMode === false &&
    R2.gunAfterM.order === R2.gunAfterM.orderBefore &&
    R2.gunAfterM.toasts.some(x => /Artillery has no melee mode/.test(x)),
    JSON.stringify(R2.gunAfterM));
  await capture(page, cdp, 'melee-mode-artillery-desktop.png');

  // seeded behaviour: idle suppression + resume, bayonet close
  const R3 = await page.evaluate(async () => {
    const g = window.__game, out = {};
    const click = act => document.querySelector(
      `#selPanel button[data-act="${act}"]`)?.click();
    await g.startBattle({ seed: 20261223 });
    g.setPaused(true); g.freezeRender(true);
    let m = g.unitModes();
    const li = m.findIndex(u => u.defKey === 'lineInfRed');
    g.debugTeleport(li, 0, 30, 'a'); g.debugTeleport(0, 0, -30, 'b');
    g.selectUnit(li); click('meleemode'); // ON
    out.ammo0 = g.unitModes()[li].ammo;
    g.simulate(10); g.freezeRender(true);
    m = g.unitModes();
    out.idleOn = { meleeMode: m[li].meleeMode, order: m[li].order, ammo: m[li].ammo };
    g.selectUnit(li); click('meleemode'); // OFF
    g.simulate(12); g.freezeRender(true);
    m = g.unitModes();
    out.idleOff = { meleeMode: m[li].meleeMode, ammo: m[li].ammo };
    // bayonet charge from 120m
    await g.startBattle({ seed: 20261223 });
    g.setPaused(true); g.freezeRender(true);
    m = g.unitModes();
    const li2 = m.findIndex(u => u.defKey === 'lineInfRed');
    g.debugTeleport(li2, 0, 80, 'a'); g.debugTeleport(0, 0, -40, 'b');
    g.selectUnit(li2); click('meleemode'); // ON
    out.ammoB = g.unitModes()[li2].ammo;
    g.orderMove(0, -40); // attack the enemy there
    m = g.unitModes();
    out.bayonetOrder = { order: m[li2].order, target: m[li2].target };
    g.simulate(40); g.freezeRender(true);
    const st = g.getState(); m = g.unitModes();
    const foe = st.units.find(u => u.side === 'b');
    out.bayonet = { dist: Math.hypot(m[li2].x - foe.x, m[li2].z - foe.z),
      engaged: m[li2].engaged, ammo: m[li2].ammo, men: m[li2].men,
      order: m[li2].order };
    g.selectUnit(li2); g.setCamera(0, -20, 130);
    return out;
  });
  check('idle melee-mode line holds fire-at-will (seeded, 60m, 10s)',
    R3.idleOn.meleeMode === true && R3.idleOn.order === 'idle' &&
    R3.idleOn.ammo === R3.ammo0, `ammo ${R3.ammo0} -> ${R3.idleOn.ammo}`);
  check('melee mode OFF resumes fire-at-will',
    R3.idleOff.meleeMode === false && R3.idleOff.ammo < R3.ammo0,
    `ammo ${R3.ammo0} -> ${R3.idleOff.ammo}`);
  check('bayonet attack order is a melee order',
    R3.bayonetOrder.order === 'melee' && !!R3.bayonetOrder.target,
    JSON.stringify(R3.bayonetOrder));
  check('bayonet charge closes to contact without firing (seeded)',
    (R3.bayonet.engaged || R3.bayonet.dist < 25) &&
    R3.bayonet.ammo === R3.ammoB,
    `dist=${R3.bayonet.dist.toFixed(1)} engaged=${R3.bayonet.engaged} ` +
    `ammo ${R3.ammoB} -> ${R3.bayonet.ammo} men=${R3.bayonet.men}`);
  await capture(page, cdp, 'melee-mode-bayonet-desktop.png');

  // named families in their own battles: Janissary, archer, rifle
  for (const [scenario, side, key, label] of [
    ['calugareni', 'b', 'janissary', 'Janissary'],
    ['agincourt', 'a', 'longbowman', 'archer (longbow)'],
    ['plevna', 'a', 'romanianInf1877', 'rifle 1877'],
  ]) {
    const r = await page.evaluate(async ([id, sd, k]) => {
      const g = window.__game;
      await g.startScenario(id, sd, 20261223);
      g.setPaused(true); g.freezeRender(true);
      const m = g.unitModes();
      const i = m.findIndex(u => u.defKey === k);
      if (i >= 0) g.selectUnit(i);
      const b = document.querySelector('#selPanel button[data-act="meleemode"]');
      return { i, label: b?.getAttribute('aria-label') || null };
    }, [scenario, side, key]);
    check(`${label} panel melee-mode control present (${scenario})`,
      r.i >= 0 && /Melee mode: (ON|OFF)/.test(r.label || ''), JSON.stringify(r));
  }
  await ctx.close();
}

// ---- mobile: mixed panel + badge fit, touch target size ----
{
  const iphone = { ...devices['iPhone 14'] }; delete iphone.defaultBrowserType;
  const { ctx, page, cdp } = await newPage({ ...iphone, deviceScaleFactor: 1 });
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 47, right: 0, bottom: 34, left: 0 } });
  check('mobile battle loads', await gotoBattle(page), 'iPhone 14 profile');
  const r = await page.evaluate(async () => {
    const g = window.__game;
    await g.startBattle({ seed: 20261223 });
    g.setPaused(true); g.freezeRender(true);
    document.getElementById('rotateDismiss')?.click();
    const m = g.unitModes();
    const idx = k => m.findIndex(u => u.defKey === k);
    g.selectUnits([idx('artilleryRed'), idx('lineInfRed'), idx('dragoonRed')]);
    const b = document.querySelector('#selPanel button[data-act="meleemode"]');
    const p = document.getElementById('selPanel').getBoundingClientRect();
    return { label: b?.getAttribute('aria-label') || null,
      h: b?.getBoundingClientRect().height || 0,
      left: p.left, right: p.right, vw: window.innerWidth,
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1 };
  });
  check('mobile mixed panel fits, toggle is a 44px touch target',
    r.label === '\u2694 Melee mode: MIXED (1/2 on)' && r.h >= 44 &&
    r.left >= 0 && r.right <= r.vw + 1 && !r.overflow, JSON.stringify(r));
  await capture(page, cdp, 'melee-mode-mixed-mobile.png');
  await ctx.close();
}

check('no page/console errors', errors.length === 0, errors.slice(0, 3).join(' | ') || 'clean');
writeFileSync(path.join(SHOTS, 'qa-melee-mode-results.json'),
  JSON.stringify({ failures, errors, results }, null, 2));
await browser.close(); server.close();
console.log(failures ? `\n${failures} FAILURES` : '\nALL PASS');
process.exit(failures ? 1 : 0);
