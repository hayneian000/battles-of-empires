#!/usr/bin/env node
// Battle scorer (eval/README.md).
//
//   node eval/score.mjs run --out base.json [--root <checkout>] [--first-seed 1]
//        [--ai 24] [--idle 6] [--rush 12] [--jobs 4] [--shard 1/4]
//   node eval/score.mjs show base.json [more.json ...]
//   node eval/score.mjs compare --base a.json,b.json --candidate c.json,d.json
//
// --root plays another checkout, so a trusted copy of this scorer can judge
// a branch. compare exits 0 for KEEP or INCONCLUSIVE and 1 for REJECT.
import { execFile } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { compare, parts, score } from './metrics.mjs';

const HERE = fileURLToPath(import.meta.url);
const cfg = JSON.parse(readFileSync(new URL('./config.json', import.meta.url), 'utf8'));
const { values: v, positionals: [cmd, ...files] } = parseArgs({ allowPositionals: true, options: {
  root: { type: 'string', default: fileURLToPath(new URL('..', import.meta.url)) },
  out: { type: 'string' }, 'first-seed': { type: 'string', default: '1' },
  ai: { type: 'string', default: String(cfg.seeds.aiVsAi) },
  idle: { type: 'string', default: String(cfg.seeds.idlePerSide) },
  rush: { type: 'string', default: String(cfg.seeds.rushPerSide) },
  jobs: { type: 'string', default: String(cpus().length) }, shard: { type: 'string', default: '1/1' },
  base: { type: 'string' }, candidate: { type: 'string' },
} });
const load = list => list.flatMap(f => JSON.parse(readFileSync(f, 'utf8')).games);
const pct = x => `${Math.round(x * 100)}%`;

if (cmd === 'one') { // internal: a single battle in its own process
  const [root, mode, seed] = files;
  const use = f => import(pathToFileURL(join(root, 'scripts', f)).href);
  const { bootGame } = await use('replay-headless.mjs');
  const { startRecording, TICK } = await use('replay-core.mjs');
  const setup = { id: cfg.battle, side: mode === 'ai' ? 'ai' : mode.slice(-1), seed: +seed };
  const { game } = await bootGame();
  const rec = await startRecording(game, setup), end = Math.round(cfg.duskSeconds * 1.25 / TICK);
  let orders = 0;
  if (mode.startsWith('rush-')) for (let t = 0; t < end && !rec.ended; t += 10 / TICK) {
    // every 10 seconds, every unit that can still take orders goes for the nearest enemy
    const all = game.getState().units.filter(u => u.state !== 'destroyed' && u.state !== 'routing')
      .map(u => ({ id: u.id, side: u.side, at: game.unitTrace(u.id) }));
    const living = game.getState().units.filter(u => u.side === setup.side && u.state !== 'destroyed');
    const foes = all.filter(u => u.side !== setup.side);
    for (const u of all.filter(x => x.side === setup.side)) {
      const far = f => Math.hypot(f.at.x - u.at.x, f.at.z - u.at.z);
      const foe = foes.reduce((b, f) => !b || far(f) < far(b) ? f : b, null);
      if (!foe) continue;
      game.selectUnits([living.findIndex(x => x.id === u.id)]);
      game.orderMove(foe.at.x, foe.at.z);
      orders++;
    }
    rec.runTo(Math.min(end, t + 10 / TICK));
  }
  const { result } = rec.runTo(end).finish();
  if (mode.startsWith('rush-') && !orders) throw new Error('rush player gave no orders');
  console.log(`GAME ${JSON.stringify({ mode, seed: +seed, winner: result.winner ?? null, endTime: result.endTime, casualties: result.casualties })}`);
  process.exit(0);
} else if (cmd === 'run') {
  if (!v.out) throw new Error('eval: run needs --out');
  const list = [], first = +v['first-seed'];
  for (let i = 0; i < +v.ai; i++) list.push(['ai', first + i]);
  for (const m of ['idle-a', 'idle-b']) for (let i = 0; i < +v.idle; i++) list.push([m, first + i]);
  for (const m of ['rush-a', 'rush-b']) for (let i = 0; i < +v.rush; i++) list.push([m, first + i]);
  const [k, n] = v.shard.split('/').map(Number);
  const mine = list.filter((_, i) => i % n === k - 1), games = [];
  await Promise.all(Array.from({ length: Math.max(1, +v.jobs) }, async () => {
    for (let job; (job = mine.shift());) {
      const out = await new Promise((ok, bad) => execFile(process.execPath, [HERE, 'one', resolve(v.root), job[0], String(job[1])],
        { maxBuffer: 1 << 26 }, (e, stdout, stderr) => e ? bad(new Error(`${job.join(' seed ')}: ${stderr || e.message}`)) : ok(stdout)));
      const g = JSON.parse(out.split('\n').find(l => l.startsWith('GAME ')).slice(5));
      games.push(g);
      console.log(`${g.mode} seed ${g.seed}: ${g.winner ?? 'nobody'} at ${g.endTime}s`);
    }
  }));
  games.sort((a, b) => a.mode.localeCompare(b.mode) || a.seed - b.seed);
  writeFileSync(v.out, `{"games":[\n${games.map(g => JSON.stringify(g)).join(',\n')}\n]}\n`);
} else if (cmd === 'show') {
  const games = load(files);
  console.log(`score ${score(games, cfg).toFixed(1)} from ${games.length} games`);
  for (const [name, x] of Object.entries(parts(games, cfg))) console.log(`  ${name}: ${pct(x)}`);
} else if (cmd === 'compare') {
  const r = compare(load(v.base.split(',')), load(v.candidate.split(',')), cfg);
  console.log(`## Battle score: ${r.verdict}\n\n| | Base | This change |\n|---|---:|---:|\n| **Score** | ${r.base.toFixed(1)} | ${r.candidate.toFixed(1)} |`);
  for (const name of Object.keys(cfg.weights)) console.log(`| ${name} | ${pct(r.parts.base[name])} | ${pct(r.parts.candidate[name])} |`);
  console.log(`\nLikely change: ${r.low.toFixed(1)} to ${r.high.toFixed(1)} points.${r.fell.length ? ` Fell too far: ${r.fell.join(', ')}.` : ''}`);
  process.exit(r.verdict === 'REJECT' ? 1 : 0);
} else { console.error('eval: use run, show or compare'); process.exit(2); }
