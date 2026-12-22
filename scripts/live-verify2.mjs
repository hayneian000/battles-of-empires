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
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
await page.goto('https://hayneian000.github.io/battles-of-empires/?siege', { waitUntil: 'commit', timeout: 180000 });
await waitGame(page, 'siege');
await new Promise(r=>setTimeout(r,5000));
let st = await page.evaluate(() => window.__game.getState());
console.log('live siege:', JSON.stringify({phase:st.phase,scenario:st.scenario,men:st.playerMen,foe:st.enemyMen,objective:st.objective,nan:st.nan}));
await page.evaluate(() => window.__game.setPaused(true));
try{await page.screenshot({path:SHOTS+'/live-siege.png',timeout:120000});console.log('shot live-siege ok');}catch(e){console.log('shot timeout');}
const mob = await browser.newPage({ viewport: { width: 390, height: 844 } });
mob.on('pageerror', e => errors.push('mobile pageerror: ' + e.message));
await mob.goto('https://hayneian000.github.io/battles-of-empires/?test', { waitUntil: 'commit', timeout: 180000 });
await waitGame(mob, 'mobile');
await new Promise(r=>setTimeout(r,5000));
let ms = await mob.evaluate(() => ({...window.__game.getState(), sw: document.documentElement.scrollWidth}));
console.log('live mobile:', JSON.stringify({phase:ms.phase,men:ms.playerMen,sw:ms.sw,nan:ms.nan}));
await mob.evaluate(() => window.__game.setPaused(true));
try{await mob.screenshot({path:SHOTS+'/live-mobile-test2.png',timeout:120000});console.log('shot live-mobile-test2 ok');}catch(e){console.log('shot timeout');}
console.log('errors:', errors.length, JSON.stringify(errors.slice(0,5)));
await browser.close(); fwd.kill();
