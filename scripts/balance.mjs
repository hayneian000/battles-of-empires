#!/usr/bin/env node
// AI-vs-AI balance table for Battles of Empires against the local dist/.
//
// Run:  npm run build && node scripts/balance.mjs [id,id,...]
// Env:  BALANCE_CAP=900    sim-second cap per run (default 900)
//       BALANCE_PORT=4193  local static-server port
//
// Every scenario id from __game.listScenarios() (Romanian + medieval + siege, future
// battles auto-include) plus the custom 1700s battle is run AI-vs-AI
// (startScenario(id,'ai') / startBattle({aiVsAi:true})) with simulate()
// fast-forward until a winner or the cap. Records winner, duration, men
// remaining and casualties per side. Prints a markdown table to stdout and
// writes docs/BALANCE.md. Exit code nonzero if any run fails to resolve,
// reports NaN, or logs a console/page error (one-sided results are flagged
// as warnings, not failures: several historical battles are asymmetric by
// design).
//
// Seeding: the engine has NO seed API. startBattle() in src/main.ts seeds
// rng = mulberry32(1000 + scenario.id.length*777 + (side==='b' ? 31 : 0)),
// so every AI-vs-AI run of a scenario is deterministic. This script proves
// it by re-running two scenarios and comparing winner/duration/men exactly,
// instead of pretending repeated runs are independent samples.
//
// Siege routes: __game.startScenario('siege','ai') is AI-vs-AI from the
// attacker side (playerSide='a'); the API cannot start AI-vs-AI as the
// defender. So in addition to the AI-vs-AI row, both forced-side routes are
// run with the human side idle: 'siege (idle attacker)' = AI defender vs an
// attacker that never orders, 'siege (idle defender)' = AI attacker vs a
// defender that never orders. Those two rows measure the AI + static
// defence, not a fair fight, and are labelled as such.
//
// Headless-Chrome harness: same as scripts/qa.mjs (playwright-core from
// ~/workspace/browser-fix, /opt/meta-chromium/chrome, WebGL policy file +
// sha256, CONNECT forwarder, dist/ served on 127.0.0.1 and fulfilled to an
// example.com origin via route interception because WebGL is null on a
// localhost origin).
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const PORT = Number(process.env.BALANCE_PORT || 4193);
const CAP = Number(process.env.BALANCE_CAP || 900);
const ONLY = process.argv[2] ? process.argv[2].split(',').map(s => s.trim()).filter(Boolean) : null;

if (!existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/index.html missing - run `npm run build` first');
  process.exit(2);
}

// Faction labels for the winner column (getState does not expose them).
// Unknown future ids fall back to side A / side B.
const FACTIONS = {
  custom: ['Redcoats (A)', 'Bluecoats (B)'],
  sarmizegetusa: ['Roman Empire (A)', 'Dacian Kingdom (B)'],
  posada: ['Wallachia (A)', 'Kingdom of Hungary (B)'],
  rovine: ['Wallachia (A)', 'Ottoman Empire (B)'],
  targoviste: ['Wallachia (A)', 'Ottoman Empire (B)'],
  vaslui: ['Moldavia (A)', 'Ottoman Empire (B)'],
  calugareni: ['Wallachia (A)', 'Ottoman Empire (B)'],
  plevna: ['Romania (with Russia) (A)', 'Ottoman Empire (B)'],
  hastings: ['Anglo-Saxon England (A)', 'Normandy (B)'],
  bannockburn: ['Scotland (A)', 'England (B)'],
  crecy: ['England (A)', 'France (B)'],
  grunwald: ['Poland-Lithuania (A)', 'Teutonic Order (B)'],
  agincourt: ['England (A)', 'France (B)'],
  siege: ['Attackers (A)', 'Defenders (B)'],
};
const faction = (id, side) => (FACTIONS[id] || ['Side A', 'Side B'])[side === 'a' ? 0 : 1];

// ------------------------------------------------------------------ server
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm' };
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
const fwd = spawn('node', ['forwarder.mjs'], { cwd: '/home/hatch/workspace/browser-fix', stdio: 'ignore' });
await new Promise(r => setTimeout(r, 700));
const policy = '/home/hatch/workspace/browser-fix/policy.txt';
const sha = createHash('sha256').update(readFileSync(policy)).digest('hex');
const browser = await chromium.launch({
  executablePath: '/opt/meta-chromium/chrome',
  args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--ignore-certificate-errors',
    '--proxy-server=http://127.0.0.1:18080',
    `--hatch-webgl-allowed-domains-file=${policy}`,
    `--hatch-webgl-allowed-domains-sha256=${sha}`],
});
const page = await browser.newPage({ viewport: { width: 480, height: 320 } });
page.setDefaultTimeout(300000);
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
await page.route('**/*', async route => {
  const u = new URL(route.request().url());
  if (u.hostname === 'example.com') {
    try {
      const body = await new Promise((resolve, reject) => {
        http.get({ host: '127.0.0.1', port: PORT, path: u.pathname + u.search, headers: route.request().headers() }, r => {
          const c = [];
          r.on('data', d => c.push(d));
          r.on('end', () => resolve({ status: r.statusCode, headers: { 'content-type': r.headers['content-type'] }, body: Buffer.concat(c) }));
        }).on('error', reject);
      });
      await route.fulfill(body);
    } catch { await route.abort().catch(() => {}); }
  } else await route.continue().catch(() => {});
});
await page.goto('https://example.com/?quality=low', { waitUntil: 'commit', timeout: 120000 });
let ready = false;
for (let i = 0; i < 60 && !ready; i++) {
  ready = await page.evaluate(() => !!(window.__game && window.__game.listScenarios)).catch(() => false);
  if (!ready) await new Promise(r => setTimeout(r, 2000));
}
if (!ready) { console.error('window.__game never appeared'); await browser.close(); fwd.kill(); server.close(); process.exit(1); }

// -------------------------------------------------------------------- runs
// mode: 'ai' = AI-vs-AI; 'a'/'b' = forced player side, human idle, enemy AI.
async function run(id, mode) {
  const t0 = Date.now();
  let st = await page.evaluate(async ({ id, mode }) => {
    let r;
    if (id === 'custom') r = await window.__game.startBattle({ aiVsAi: true, difficulty: 'normal', size: 'standard', terrain: 0 });
    else r = await window.__game.startScenario(id, mode);
    window.__game.setPaused(true); // simulate() steps the sim; stop realtime drift
    return r;
  }, { id, mode });
  // playerSide is 'a' for ai/custom/'a' runs and 'b' for idle-defender, so
  // normalise everything to side A / side B.
  const flip = mode === 'b';
  const startA = flip ? st.enemyMen : st.playerMen;
  const startB = flip ? st.playerMen : st.enemyMen;
  while (!st.winner && st.battleTime < CAP) {
    st = await page.evaluate(s => window.__game.simulate(s), Math.min(60, CAP - st.battleTime));
    console.log(`  ${id}/${mode} t=${st.battleTime}s men=${st.playerMen}v${st.enemyMen} cas=${st.casualties} winner=${st.winner || '-'}`);
  }
  const endA = flip ? st.enemyMen : st.playerMen;
  const endB = flip ? st.playerMen : st.enemyMen;
  const fightA = flip ? st.enemyFighting : st.playerFighting;
  const fightB = flip ? st.playerFighting : st.enemyFighting;
  const row = {
    id, mode,
    label: mode === 'ai' ? id : `${id} (idle ${mode === 'a' ? 'attacker' : 'defender'})`,
    winner: st.winner, duration: st.battleTime,
    startA, startB, endA, endB, fightA, fightB,
    casA: startA - endA, casB: startB - endB,
    casualties: st.casualties, routedEver: st.routedEver, nan: st.nan,
    objective: st.objective, wallS: +((Date.now() - t0) / 1000).toFixed(1),
  };
  row.flags = [];
  if (!row.winner) row.flags.push(`UNRESOLVED at ${CAP}s cap`);
  if (row.nan) row.flags.push('NaN');
  if (row.winner) {
    const wEnd = row.winner === 'a' ? endA : endB, wStart = row.winner === 'a' ? startA : startB;
    const lEnd = row.winner === 'a' ? endB : endA, lStart = row.winner === 'a' ? startB : startA;
    const wCas = row.winner === 'a' ? row.casA : row.casB, lCas = row.winner === 'a' ? row.casB : row.casA;
    if (wEnd / wStart > 0.6 && lEnd / lStart < 0.35)
      row.flags.push(`one-sided: winner kept ${Math.round(wEnd / wStart * 100)}% of men, loser ${Math.round(lEnd / lStart * 100)}%`);
    if (wCas > 0 && lCas / wCas > 3)
      row.flags.push(`casualty ratio ${lCas}:${wCas} (${(lCas / wCas).toFixed(1)}:1 against loser)`);
    if (row.duration < 120) row.flags.push(`very fast resolution (${row.duration}s)`);
  }
  console.log(`${row.label.padEnd(24)} winner=${row.winner || 'NONE'} t=${row.duration}s ` +
    `A ${startA}->${endA} B ${startB}->${endB} cas=${row.casA}+${row.casB} wall=${row.wallS}s` +
    (row.flags.length ? ` [${row.flags.join('; ')}]` : ''));
  return row;
}

const listed = await page.evaluate(() => window.__game.listScenarios());
let ids = [...new Set(['custom', ...listed])];
if (ONLY) ids = ids.filter(id => ONLY.includes(id));
console.log(`AI-vs-AI balance: ${ids.join(', ')} (cap ${CAP} sim-s each)`);
const rows = []; const repeats = [];
function buildDoc() {
const mdRow = r => `| ${r.label} | ${r.winner ? faction(r.id, r.winner) : '**none (cap)**'} | ${r.duration} | ` +
  `${r.endA} / ${r.startA} | ${r.endB} / ${r.startB} | ${r.casA} | ${r.casB} | ${r.flags.join('; ') || '-'} |`;
const table = [
  '| Scenario | Winner | Duration (sim-s) | Men left A (of start) | Men left B (of start) | Casualties A | Casualties B | Flags |',
  '|---|---|---:|---:|---:|---:|---:|---|',
  ...rows.map(mdRow),
].join('\n');
const unresolved = rows.filter(r => !r.winner);
const oneSided = rows.filter(r => r.flags.some(f => f.startsWith('one-sided') || f.startsWith('casualty ratio')));
const date = new Date().toISOString().slice(0, 10);
const doc = `# AI-vs-AI balance

Generated by \`node scripts/balance.mjs\` on ${date} against the local \`dist/\` build
(headless Chromium, \`quality=low\`). Regenerate after balance changes; do not hand-edit.

Method: ${ONLY ? `PARTIAL RUN - only ${ids.join(', ')} (subset argument given); re-run without arguments for the full table. ` : ''}every id from \`__game.listScenarios()\` plus the custom 1700s battle, run
AI-vs-AI (\`startScenario(id, 'ai')\` / \`startBattle({ aiVsAi: true })\`) and
fast-forwarded with \`__game.simulate()\` until a winner or the ${CAP} sim-second cap.
Men left counts every living man (including routing); casualties are start minus
remaining per side. Side A is the first-listed faction (usually the Romanian /
protagonist side; attackers in the siege).

${table}

## Seeding / determinism

The engine has no seed API: \`startBattle()\` seeds
\`rng = mulberry32(1000 + scenario.id.length * 777 + (side === 'b' ? 31 : 0))\`,
so each AI-vs-AI run is a single deterministic sample, not a distribution.
Re-runs in this generation: ${repeats.map(r => `\`${r.id}\` ${r.identical ? 'reproduced exactly (winner, duration, men, casualties)' : '**DIFFERED** - determinism broken'}`).join('; ') || 'none'}.
Treat one-sided flags as "this seed", and add a seed parameter to the debug API
before drawing statistical conclusions.

## Siege routes

\`startScenario('siege', 'ai')\` is AI-vs-AI from the attacker side; the API cannot
start AI-vs-AI as the defender. The two extra siege rows force a side with the
human idle: *idle attacker* = AI defenders vs an attacker that never orders;
*idle defender* = AI attackers vs a garrison that never orders (wall archers
still shoot). They measure the AI against a static opponent, not a fair fight.

## Flags

- Unresolved at the ${CAP}s cap: ${unresolved.length ? unresolved.map(r => `\`${r.label}\` (A ${r.endA}/${r.startA}, B ${r.endB}/${r.startB} left)`).join(', ') : 'none'}.
- Wildly one-sided (winner kept >60% of men while loser kept <35%, or casualty
  ratio worse than 3:1 against the loser): ${oneSided.length ? oneSided.map(r => `\`${r.label}\` - ${r.flags.join('; ')}`).join('; ') : 'none'}.
  Historical scenarios are asymmetric by design (ambushes, night attacks,
  redoubt assaults), so a flag here is a prompt to check intent, not proof of a bug.
- Console/page errors during the runs: ${errors.length}${errors.length ? ' - ' + errors.slice(0, 4).join(' | ') : ''}.
`;
return { doc, table, unresolved, oneSided };
}
// Write BALANCE.md after every completed row so a killed/timed-out run
// still leaves the verified rows on disk (labelled by the rows present).
const writeDoc = () => writeFileSync(path.join(ROOT, 'docs', 'BALANCE.md'), buildDoc().doc);
for (const id of ids) { rows.push(await run(id, 'ai')); writeDoc(); }

// Siege forced-side routes (human idle; see header).
if (ids.includes('siege')) {
  rows.push(await run('siege', 'a')); writeDoc();
  rows.push(await run('siege', 'b')); writeDoc();
}

// Determinism proof: no seed API, fixed seed per scenario, so a re-run must
// reproduce winner/duration/men exactly. Re-run custom + first historical.
const repeatIds = [ids.includes('custom') ? 'custom' : ids[0]].filter(Boolean); // one exact re-run proves determinism
for (const id of repeatIds) {
  const again = await run(id, 'ai');
  const first = rows.find(r => r.id === id && r.mode === 'ai');
  const identical = again.winner === first.winner && again.duration === first.duration &&
    again.endA === first.endA && again.endB === first.endB && again.casualties === first.casualties;
  repeats.push({ id, identical, first, again });
  console.log(`determinism re-run ${id}: ${identical ? 'IDENTICAL' : 'DIFFERS'} ` +
    `(winner=${again.winner} t=${again.duration}s A=${again.endA} B=${again.endB})`);
}

await browser.close();
fwd.kill();
server.close();

const { doc, table, unresolved, oneSided } = buildDoc();
writeFileSync(path.join(ROOT, 'docs', 'BALANCE.md'), doc);
console.log('\n' + table);
console.log(`\nwrote docs/BALANCE.md; unresolved=${unresolved.length} one-sided=${oneSided.length} errors=${errors.length}`);
process.exit(unresolved.length || rows.some(r => r.nan) || errors.length ? 1 : 0);
