// Verify live GitHub Pages build in real headless Chromium (WebGL policy incl. github.io)
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, mkdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const SHOTS = '/home/hatch/workspace/empire-battle/docs/qa/screenshots';
mkdirSync(SHOTS, { recursive: true });
const fwd = spawn('node', ['forwarder.mjs'], { cwd: '/home/hatch/workspace/browser-fix', stdio: 'ignore' });
await new Promise(r => setTimeout(r, 700));
const policy = '/home/hatch/workspace/empire-battle/scripts/policy-live.txt';
const sha = createHash('sha256').update(readFileSync(policy)).digest('hex');
const browser = await chromium.launch({ executablePath: '/opt/meta-chromium/chrome',
  args: ['--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--ignore-certificate-errors',
    '--proxy-server=http://127.0.0.1:18080',
    `--hatch-webgl-allowed-domains-file=${policy}`,
    `--hatch-webgl-allowed-domains-sha256=${sha}`] });
async function waitGame(page, label) {
  for (let i = 0; i < 90; i++) {
    const ok = await page.evaluate(() => !!(window.__game && window.__game.getState)).catch(() => false);
    if (ok) { console.log(label, 'game ready after ~' + (i*3) + 's'); return true; }
    await new Promise(r => setTimeout(r, 3000));
  }
  console.log(label, 'TIMEOUT waiting __game'); return false;
}
const errors = [];
const page = await browser.newPage({ viewport: { width: 1024, height: 680 } });
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
await page.goto('https://hayneian000.github.io/battles-of-empires/', { waitUntil: 'commit', timeout: 180000 });
await waitGame(page, 'menu');
try{await page.screenshot({path:SHOTS+'/live-menu.png',timeout:120000});console.log('shot /live-menu.png ok');}catch(e){console.log('shot /live-menu.png TIMEOUT');}
console.log('testBtn visible:', await page.evaluate(() => !!document.getElementById('testBtn')));
try{await page.click('#testBtn',{timeout:60000});}catch(e){console.log('real click timed out, dispatching DOM click');await page.evaluate(()=>document.getElementById('testBtn').click());}
await new Promise(r => setTimeout(r, 4000));
let st = await page.evaluate(() => window.__game.getState()).catch(e => ({ err: String(e) }));
console.log('after Test Battle click:', JSON.stringify({ phase: st.phase, scenario: st.scenario, men: st.playerMen, foe: st.enemyMen, nan: st.nan }));
await page.evaluate(() => { window.__game.selectUnit(0); window.__game.orderMove(-30, 30); window.__game.setBoxes(true); });
await page.evaluate(() => window.__game.simulate(25));
st = await page.evaluate(() => window.__game.getState());
console.log('after order+25s sim:', JSON.stringify({ t: st.battleTime, men: st.playerMen, foe: st.enemyMen, cas: st.casualties, nan: st.nan, fps: st.fps }));
console.log('collision:', JSON.stringify(await page.evaluate(() => window.__game.collisionStats())));
try{await page.screenshot({path:SHOTS+'/live-test-battle-boxes.png',timeout:120000});console.log('shot /live-test-battle-boxes.png ok');}catch(e){console.log('shot /live-test-battle-boxes.png TIMEOUT');}
const mob = await browser.newPage({ viewport: { width: 390, height: 844 } });
mob.on('pageerror', e => errors.push('mobile pageerror: ' + e.message));
await mob.goto('https://hayneian000.github.io/battles-of-empires/?test', { waitUntil: 'commit', timeout: 180000 });
await waitGame(mob, 'mobile');
await new Promise(r => setTimeout(r, 4000));
const mst = await mob.evaluate(() => window.__game.getState()).catch(e => ({ err: String(e) }));
console.log('mobile ?test:', JSON.stringify({ phase: mst.phase, men: mst.playerMen, scrollW: await mob.evaluate(() => document.documentElement.scrollWidth) }));
try{await mob.screenshot({path:SHOTS+'/live-mobile-test.png',timeout:120000});console.log('shot /live-mobile-test.png ok');}catch(e){console.log('shot /live-mobile-test.png TIMEOUT');}
console.log('errors:', errors.length, errors.slice(0, 5));
await browser.close(); fwd.kill();
process.exit(errors.length ? 1 : 0);
