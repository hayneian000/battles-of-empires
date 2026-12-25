#!/usr/bin/env node
// Dec 25 tables harness for Battles of Empires (steps d/e/f of the
// Dec 25 batch). One repeatable script for:
//   full  AI-vs-AI, 5 historical (Agincourt, Plevna, Calugareni,
//         Posada, Targoviste) + custom + siege, seeds 1-20
//   idle  idle-player, same 7 battles, seeds 1-10 (see definition)
// Scope trimmed by Ian Dec 25: Sarmizegetusa, Rovine, Vaslui,
// Bannockburn, Crecy, Grunwald and Hastings are cut from the
// full/idle defaults (--battles can still name them explicitly).
// There is no separate 'test' row: the menu Test Battle is the
// custom 1700s battle, reported as its own `custom` row.
//   perf  step time at ~3000 men (existing scaling-bench config)
// plus the custom-battle 720s dusk-cutoff count derived from `full`.
//
// Run (from the tree that contains the build under test, e.g. the main
// tree after the Posada/Targoviste merge):
//   npm run build
//   node scripts/dec25-tables.mjs                 # full + idle + perf
//   node scripts/dec25-tables.mjs --mode full     # step d only
//   node scripts/dec25-tables.mjs --mode idle     # step e only
//   node scripts/dec25-tables.mjs --mode perf     # step f step-time only
// Smoke (1-2 battles, few seeds):
//   node scripts/dec25-tables.mjs --battles posada,custom --seeds 1,2 \
//     --perf-seconds 30 --out /tmp/dec25-smoke.json --md /tmp/dec25-smoke.md
//
// Options:
//   --mode full|idle|perf|all     default all (comma list allowed)
//   --battles a,b,...             default: agincourt,plevna,calugareni,
//                                  posada,targoviste,custom,siege
//                                  (validated against listScenarios)
//   --seeds 1,2 / 1-20            seeds for BOTH full and idle
//   --full-seeds 1-20             default 1-20
//   --idle-seeds 1-10             default 1-10
//   --cap 960                     sim-second cap per game (siege night
//                                  falls at 900, custom dusk at 720)
//   --wall-cap 1800               wall-second cap per game
//   --out PATH                    checkpoint/result JSON
//                                  (default /tmp/dec25-tables.json)
//   --md PATH                     markdown report
//                                  (default docs/qa/dec25-tables.md)
//   --dist PATH                   build to serve (default <root>/dist);
//                                  point at another tree's dist if the
//                                  script is run from elsewhere
//   --port 4261                   local static-server port (unique per
//                                  concurrent shard process)
//   --jobs N                      N pages in parallel in this process
//                                  (sim results are seed-deterministic;
//                                  wall times are not comparable)
//   --shard i/n                   run only jobs i, i+n, i+2n, ... of
//                                  the ordered job list (0-based i).
//                                  Perf runs only on shard 0 (a step
//                                  time measured beside other shards
//                                  is meaningless). Give each shard its
//                                  own --port and --out, then --merge.
//   --merge a.json,b.json         merge shard JSONs, recompute the
//                                  summary, write --out/--md, no browser
//   --resume                      skip games already in --out JSON
//                                  (crashed/timed-out rows are retried)
//   --perf-seconds 60 --perf-seed 7 --perf-reps 1
//   --no-forwarder                do not spawn the browser-fix CONNECT
//                                  forwarder (one is already running)
//   --dry-run                     print the job plan and exit (no browser)
//   --allow-unresolved            exit 0 even if games are unresolved /
//                                  NaN / errored (report still flags)
//   --help
//
// Idle-player definition (step e): side A is the human playerSide and
// is NEVER ordered or selected; the AI controls side B only. Default
// unit behaviour (return fire, face threat, skirmish fallback) still
// runs, exactly as an idle player experiences it - this is not a
// frozen army. Difficulty normal, menScale 1, same seeds as full.
// Custom: idle A = Redcoats (hold-plan spawn) vs AI Bluecoats.
// Siege: idle A = attackers who never order vs AI defenders on the
// walls, i.e. the assault simply never happens; read it as "does the
// AI defender punish a passive attacker", not as a fair siege. The
// test is deliberately one-sided (A idle only, per the Dec 25 order);
// battles where A is the historical defender may legitimately hold.
//
// Full definition (step d): AI controls both sides
// (startScenario(id,'ai',seed,'normal'); custom via
// startBattle({aiVsAi:true,difficulty:'normal',size:'standard',
// terrain:0,seed})). Idle custom via the same startBattle with
// aiVsAi:false, which leaves playerSide 'a' human and un-ordered.
//
// Custom 720 cutoff: custom is a rout objective; objectives.ts ends
// it at battleTime > 720 ("Dusk ends the battle", stronger fighting
// side wins). A full-mode custom row with duration >= 720 therefore
// resolved on the dusk cutoff, not on a rout. Counted separately
// from unresolved-at-cap (no winner by --cap).
//
// Stuck definition (same as scripts/qa-observer-games.mjs): samples
// every 10 sim-s; a stuck episode is a >=60s window where the unit is
// alive, never routing/destroyed/escaped, never engaged, has a
// destination >10m away (or a melee order) in >=half the samples,
// yet net displacement <3m and path <6m. Holding defenders at their
// post do not count (destination points at themselves). Reported as
// stuck units (distinct units with >=1 episode, summed over games,
// plus max in one game) and stuck episodes. Circling episodes
// (>=60s, path >=25m, net <=8m) are recorded per game in JSON only.
//
// Perf definition (step f): existing scaling-bench config from
// scripts/qa-scaling-bench.mjs - __game.startScalingBench
// 12 units/side x 128 men/unit = 3072 men total (1536/side),
// normanInfantry vs englishInfantry1314, separation 70, seed 7,
// AI-vs-AI, render frozen. Headline is CDP TaskDuration ms per sim
// tick (1/20s) over 10s blocks: median of all blocks, median of
// contact blocks (block end t>=20s), worst block; wall ms/tick
// median alongside. This VM is shared-CPU: absolute ms/step is an
// upper bound / relative measure, not a device claim (the <10ms/step
// at ~3000 men budget is for a mid laptop; see bench-movement.mjs,
// whose grunwald menScale-2 ~2966-man run is the alternative anchor).
// Run perf alone (no --jobs >1, no sibling shards) for a valid number.
//
// Determinism: explicit seed per game through the debug API
// (src/debug.ts startScenario/startBattle seed parameter, forwarded
// to startBattle in src/battle.ts; getState().seed echoes it and is
// asserted per game). Fixed-step simulateSampled, so shard/job
// parallelism cannot change a game's result, only its wall time.
// The JSON records git HEAD + dirty flag of this tree and the dist
// path/mtime; it cannot prove dist was built from that HEAD - build
// immediately before running.
//
// Checkpointing: JSON + markdown are rewritten (atomically for JSON)
// after every game, so a killed run keeps its rows; --resume picks
// up where it stopped. Exit code nonzero if any game is unresolved
// at cap, NaN, errored, crashed or wall-timed-out (unless
// --allow-unresolved). One-sided results are data, not failures.
//
// Headless-Chrome harness: same as scripts/balance.mjs /
// qa-observer-games.mjs (playwright-core from ~/workspace/browser-fix,
// /opt/meta-chromium/chrome, WebGL policy file + sha256, CONNECT
// forwarder, dist/ served on 127.0.0.1 and fulfilled to an
// example.com origin via route interception), plus the rAF stub from
// qa-scaling-bench.mjs / bench-movement.mjs so SwiftShader menu
// rendering does not burn the CPU the sim is using.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync,
} from 'node:fs';
import http from 'node:http';
import { loadavg } from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// ------------------------------------------------------------------ args
const argv = process.argv.slice(2);
const opt = (name, dflt = null) => {
  const i = argv.indexOf('--' + name);
  return i >= 0 ? argv[i + 1] : dflt;
};
const flag = name => argv.includes('--' + name);
if (flag('help') || flag('h')) {
  const src = readFileSync(fileURLToPath(import.meta.url), 'utf8');
  console.log(src.split('\n').filter(l => l.startsWith('//'))
    .map(l => l.replace(/^\/\/ ?/, '')).join('\n'));
  process.exit(0);
}
function parseSeeds(spec, label) {
  const out = [];
  for (const part of String(spec).split(',').map(s => s.trim()).filter(Boolean)) {
    const m = part.match(/^(\d+)-(\d+)$/);
    if (m) { for (let s = +m[1]; s <= +m[2]; s++) out.push(s); }
    else if (/^\d+$/.test(part)) out.push(+part);
    else { console.error(`bad ${label} seed spec: ${part}`); process.exit(2); }
  }
  return [...new Set(out)];
}
const MODES = (opt('mode', 'all') === 'all' ? ['full', 'idle', 'perf']
  : opt('mode').split(',').map(s => s.trim()).filter(Boolean));
for (const m of MODES) if (!['full', 'idle', 'perf'].includes(m)) {
  console.error(`bad --mode ${m} (full|idle|perf|all)`); process.exit(2);
}
const BATTLES = opt('battles')
  ? opt('battles').split(',').map(s => s.trim()).filter(Boolean) : null;
const SEEDS_BOTH = opt('seeds') ? parseSeeds(opt('seeds'), '--seeds') : null;
const FULL_SEEDS = SEEDS_BOTH || parseSeeds(opt('full-seeds', '1-20'), '--full-seeds');
const IDLE_SEEDS = SEEDS_BOTH || parseSeeds(opt('idle-seeds', '1-10'), '--idle-seeds');
const CAP = Number(opt('cap', '960'));
const WALL_CAP = Number(opt('wall-cap', '1800'));
const OUT = path.resolve(opt('out', '/tmp/dec25-tables.json'));
const MD = path.resolve(opt('md', path.join(ROOT, 'docs', 'qa', 'dec25-tables.md')));
const DIST = path.resolve(opt('dist', path.join(ROOT, 'dist')));
const PORT = Number(opt('port', '4261'));
const JOBS = Math.max(1, Number(opt('jobs', '1')));
const PERF_SECONDS = Number(opt('perf-seconds', '60'));
const PERF_SEED = Number(opt('perf-seed', '7'));
const PERF_REPS = Math.max(1, Number(opt('perf-reps', '1')));
let SHARD = null;
if (opt('shard')) {
  const m = opt('shard').match(/^(\d+)\/(\d+)$/);
  if (!m || +m[1] >= +m[2]) { console.error('bad --shard i/n (0-based i < n)'); process.exit(2); }
  SHARD = { i: +m[1], n: +m[2] };
}
const SAMPLE_S = 10;
// Ian's Dec 25 scope trim: 5 historical + custom + siege.
const DEFAULT_BATTLES = ['agincourt', 'plevna', 'calugareni', 'posada',
  'targoviste', 'custom', 'siege'];
if (flag('dry-run')) {
  const battles = BATTLES || DEFAULT_BATTLES;
  const full = MODES.includes('full') ? battles.length * FULL_SEEDS.length : 0;
  const idle = MODES.includes('idle') ? battles.length * IDLE_SEEDS.length : 0;
  console.log(`dry-run: modes=${MODES.join(',')} battles=${battles.join(',')}`);
  console.log(`full: ${full} games (${battles.length} battles x seeds ${FULL_SEEDS.join(',')})`);
  console.log(`idle: ${idle} games (${battles.length} battles x seeds ${IDLE_SEEDS.join(',')})`);
  console.log(`perf: ${MODES.includes('perf') ? `${PERF_REPS} rep(s) x ${PERF_SECONDS}s at 3072 men` : 'off'}` +
    (SHARD ? `; shard ${SHARD.i}/${SHARD.n} takes ~${Math.ceil((full + idle) / SHARD.n)} of ${full + idle} games` : ''));
  process.exit(0);
}

function gitInfo() {
  try {
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT }).toString().trim();
    const branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: ROOT }).toString().trim();
    const dirty = execFileSync('git', ['status', '--porcelain'], { cwd: ROOT }).toString().trim().length > 0;
    return { head, short: head.slice(0, 7), branch, dirty };
  } catch { return { head: null, short: 'unknown', branch: null, dirty: null }; }
}

// ------------------------------------------------------------------ stats
const sorted = a => [...a].sort((x, y) => x - y);
function median(a) {
  if (!a.length) return null;
  const s = sorted(a), mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}
const range = a => a.length ? [Math.min(...a), Math.max(...a)] : [null, null];
const fmtMedRange = (a, unit = '') => {
  if (!a.length) return '-';
  const [lo, hi] = range(a);
  return `${median(a)}${unit} (${lo}-${hi})`;
};

function summarise(games) {
  // One summary row per (mode, battle), in first-seen order.
  const groups = new Map();
  for (const g of games) {
    const k = `${g.mode}|${g.battle}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(g);
  }
  const rows = [];
  for (const [k, gs] of groups) {
    const [mode, battle] = k.split('|');
    const done = gs.filter(g => !g.crashed && !g.timedOut);
    const resolved = done.filter(g => g.winner);
    rows.push({
      mode, battle, n: gs.length,
      seeds: sorted(gs.map(g => g.seed)),
      startA: done.length ? range(done.map(g => g.startA)) : [null, null],
      startB: done.length ? range(done.map(g => g.startB)) : [null, null],
      winsA: resolved.filter(g => g.winner === 'a').length,
      winsB: resolved.filter(g => g.winner === 'b').length,
      unresolved: done.filter(g => !g.winner).length,
      crashed: gs.filter(g => g.crashed).length,
      timedOut: gs.filter(g => g.timedOut).length,
      cutoff720: done.filter(g => g.cutoff720).length,
      durationMedian: median(resolved.map(g => g.duration)),
      durationRange: range(resolved.map(g => g.duration)),
      casAMedian: median(done.map(g => g.casA)),
      casARange: range(done.map(g => g.casA)),
      casBMedian: median(done.map(g => g.casB)),
      casBRange: range(done.map(g => g.casB)),
      stuckUnitsTotal: done.reduce((s, g) => s + (g.stuckUnitCount || 0), 0),
      stuckUnitsMax: done.length ? Math.max(...done.map(g => g.stuckUnitCount || 0)) : 0,
      stuckEpisodes: done.reduce((s, g) => s + (g.stuck || []).length, 0),
      nanGames: done.filter(g => g.nan).length,
      errorCount: gs.reduce((s, g) => s + (g.errors || []).length, 0),
    });
  }
  return rows;
}

function buildMarkdown(result) {
  const { meta, games, perf } = result;
  const summary = summarise(games);
  const lines = [];
  lines.push('# Dec 25 tables');
  lines.push('');
  lines.push(`Generated by \`node scripts/dec25-tables.mjs\` on ${meta.generated} ` +
    `against \`${meta.dist}\` (headless Chromium, quality=low, difficulty normal, menScale 1).`);
  lines.push(`Commit: \`${meta.git.short}\` (${meta.git.branch || 'detached'}` +
    `${meta.git.dirty ? ', tree DIRTY at run time' : ''}); dist/index.html mtime ${meta.distMtime}. ` +
    'The harness cannot prove dist was built from that commit - build immediately before running.');
  if (meta.shard) lines.push(`Shard ${meta.shard.i}/${meta.shard.n} of the job list` +
    (meta.mergedFrom ? `; merged from ${meta.mergedFrom.join(', ')}` : '') + '.');
  if (meta.mergedFrom && !meta.shard)
    lines.push(`Merged from shard files: ${meta.mergedFrom.join(', ')}.`);
  lines.push('');
  lines.push('Method: full = AI-vs-AI both sides; idle = side A human playerSide, never ' +
    'ordered/selected, AI controls B only (default return-fire/face-threat behaviour still ' +
    'runs). Custom idle A = Redcoats vs AI Bluecoats; siege idle A = attackers who never ' +
    'order vs AI defenders (assault never happens - read as passive-attacker punishment, ' +
    'not a fair siege). Explicit seed per game via the debug API, fixed-step ' +
    'simulateSampled, cap ' + meta.cap + ' sim-s. Duration median/range is over resolved ' +
    'games only; casualty median/range over all completed games. Stuck = >=60s window, ' +
    'alive, never routing/destroyed/escaped/engaged, destination >10m away (or melee ' +
    'order) in >=half of 10s samples, net <3m and path <6m (qa-observer-games definition); ' +
    '"stuck units" is distinct units per game summed over games (max in one game in ' +
    'parentheses). Custom cutoff = full-mode custom duration >=720s, i.e. resolved by the ' +
    'rout-objective dusk rule (battleTime > 720), not by a rout.');
  lines.push('');
  for (const mode of ['full', 'idle']) {
    const rows = summary.filter(r => r.mode === mode);
    if (!rows.length) continue;
    lines.push(mode === 'full'
      ? `## Full table - AI-vs-AI (${rows[0].n} seeds/battle${rows.some(r => r.n !== rows[0].n) ? ', varies' : ''})`
      : `## Idle-player table - idle A vs AI B (${rows[0].n} seeds/battle${rows.some(r => r.n !== rows[0].n) ? ', varies' : ''})`);
    lines.push('');
    lines.push('| Battle | Men A v B | Wins A | Wins B | Unres. | Duration s med (range) | Cas A med (range) | Cas B med (range) | Stuck units (max/game) | Stuck ep. | NaN | Errors |');
    lines.push('|---|---|---:|---:|---:|---|---|---|---:|---:|---:|---:|');
    for (const r of rows) {
      const men = r.startA[0] === null ? '-'
        : `${r.startA[0] === r.startA[1] ? r.startA[0] : r.startA.join('-')} v ` +
          `${r.startB[0] === r.startB[1] ? r.startB[0] : r.startB.join('-')}`;
      const dur = r.durationMedian === null ? '-'
        : `${r.durationMedian} (${r.durationRange[0]}-${r.durationRange[1]})`;
      lines.push(`| ${r.battle} | ${men} | ${r.winsA}/${r.n} | ${r.winsB}/${r.n} | ` +
        `${r.unresolved + r.crashed + r.timedOut} | ${dur} | ` +
        `${fmtMedRange(games.filter(g => g.mode === mode && g.battle === r.battle && !g.crashed && !g.timedOut).map(g => g.casA))} | ` +
        `${fmtMedRange(games.filter(g => g.mode === mode && g.battle === r.battle && !g.crashed && !g.timedOut).map(g => g.casB))} | ` +
        `${r.stuckUnitsTotal} (${r.stuckUnitsMax}) | ${r.stuckEpisodes} | ${r.nanGames} | ${r.errorCount} |`);
    }
    lines.push('');
  }
  const customFull = games.filter(g => g.mode === 'full' && g.battle === 'custom'
    && !g.crashed && !g.timedOut);
  if (customFull.length) {
    const cut = customFull.filter(g => g.cutoff720);
    lines.push('## Custom 720s cutoff (from full)');
    lines.push('');
    lines.push(`Custom AI-vs-AI resolved on the 720s dusk cutoff in ` +
      `**${cut.length}/${customFull.length}** games` +
      (cut.length ? ` (seeds ${cut.map(g => g.seed).join(', ')}; winners ` +
        `${cut.map(g => g.winner).join(', ')})` : '') +
      `. Unresolved at the ${meta.cap}s cap: ${customFull.filter(g => !g.winner).length}.`);
    lines.push('');
  }
  if (perf && perf.length) {
    lines.push('## Step time at ~3000 men');
    lines.push('');
    lines.push('Scaling-bench config: 12 units/side x 128 men/unit = 3072 men, ' +
      'normanInfantry vs englishInfantry1314, separation 70, AI-vs-AI, render frozen. ' +
      'CDP TaskDuration ms per sim tick (1/20s) over 10s blocks. Shared-CPU VM: ' +
      'absolute ms/step is an upper bound, not a device claim.');
    lines.push('');
    lines.push('| Rep | Seed | Men | Sim s | CPU ms/tick med | CPU ms/tick contact med (t>=20) | Worst block | Wall ms/tick med | Winner | NaN |');
    lines.push('|---:|---:|---:|---:|---:|---:|---:|---:|---|---|');
    for (const p of perf)
      lines.push(`| ${p.rep} | ${p.seed} | ${p.men} | ${p.simS} | ${p.cpuMsPerTickMedian} | ` +
        `${p.cpuMsPerTickContact} | ${p.cpuMsPerTickMaxBlock} | ${p.wallMsPerTickMedian} | ` +
        `${p.winner || '-'} | ${p.nan} |`);
    if (perf.length > 1)
      lines.push(`\nMedian of contact medians across reps: ` +
        `${median(perf.map(p => p.cpuMsPerTickContact))} ms/tick.`);
    lines.push('');
  }
  const bad = games.filter(g => g.crashed || g.timedOut || !g.winner || g.nan
    || (g.errors || []).length);
  lines.push('## Health');
  lines.push('');
  lines.push(`- Games recorded: ${games.length} ` +
    `(full ${games.filter(g => g.mode === 'full').length}, ` +
    `idle ${games.filter(g => g.mode === 'idle').length}).`);
  lines.push(`- Unresolved at ${meta.cap}s cap: ${games.filter(g => !g.winner && !g.crashed && !g.timedOut).length}` +
    `; crashed: ${games.filter(g => g.crashed).length}` +
    `; wall-timed-out: ${games.filter(g => g.timedOut).length}` +
    `; NaN games: ${games.filter(g => g.nan).length}` +
    `; console/page errors: ${games.reduce((s, g) => s + (g.errors || []).length, 0)}.`);
  if (bad.length)
    lines.push('- Flagged games: ' + bad.map(g =>
      `${g.mode}/${g.battle}/s${g.seed}` +
      ` (${[g.crashed && 'crashed', g.timedOut && 'wall-timeout',
        !g.winner && !g.crashed && !g.timedOut && 'unresolved',
        g.nan && 'NaN', (g.errors || []).length && `${g.errors.length} errors`]
        .filter(Boolean).join(', ')})`).join('; ') + '.');
  lines.push('');
  return lines.join('\n');
}

function writeOutputs(result) {
  result.summary = summarise(result.games);
  mkdirSync(path.dirname(OUT), { recursive: true });
  const tmp = OUT + '.tmp';
  writeFileSync(tmp, JSON.stringify(result, null, 1));
  renameSync(tmp, OUT);
  mkdirSync(path.dirname(MD), { recursive: true });
  writeFileSync(MD, buildMarkdown(result));
}

// ------------------------------------------------------------------ merge
if (opt('merge')) {
  const files = opt('merge').split(',').map(s => path.resolve(s.trim()));
  const byKey = new Map();
  let perf = [], meta0 = null;
  for (const f of files) {
    const r = JSON.parse(readFileSync(f, 'utf8'));
    if (!meta0) meta0 = r.meta;
    else {
      if (r.meta.git.head !== meta0.git.head)
        console.log(`WARN ${f}: commit ${r.meta.git.short} != ${meta0.git.short}`);
      if (r.meta.cap !== meta0.cap)
        console.log(`WARN ${f}: cap ${r.meta.cap} != ${meta0.cap}`);
    }
    for (const g of r.games) {
      if (byKey.has(g.key)) console.log(`WARN duplicate game ${g.key} in ${f} (kept first)`);
      else byKey.set(g.key, g);
    }
    perf = perf.concat(r.perf || []);
  }
  const games = [...byKey.values()].sort((a, b) =>
    a.mode.localeCompare(b.mode) || a.battle.localeCompare(b.battle) || a.seed - b.seed);
  const result = {
    meta: { ...meta0, generated: new Date().toISOString(), mergedFrom: files, shard: null },
    games, perf,
  };
  writeOutputs(result);
  console.log(`merged ${games.length} games + ${perf.length} perf rows from ${files.length} files`);
  console.log(`wrote ${OUT} and ${MD}`);
  const bad = games.filter(g => g.crashed || g.timedOut || !g.winner || g.nan
    || (g.errors || []).length);
  process.exit(bad.length && !flag('allow-unresolved') ? 1 : 0);
}

// ------------------------------------------------------------------ setup
if (!existsSync(path.join(DIST, 'index.html'))) {
  console.error(`dist/index.html missing under ${DIST} - run \`npm run build\` first (or pass --dist)`);
  process.exit(2);
}
const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');

const result = {
  meta: {
    generated: new Date().toISOString(),
    git: gitInfo(), dist: DIST,
    distMtime: statSync(path.join(DIST, 'index.html')).mtime.toISOString(),
    cap: CAP, wallCap: WALL_CAP, modes: MODES,
    fullSeeds: FULL_SEEDS, idleSeeds: IDLE_SEEDS,
    battles: BATTLES, shard: SHARD, jobs: JOBS,
    perf: { seconds: PERF_SECONDS, seed: PERF_SEED, reps: PERF_REPS },
    loadavgStart: loadavg().map(v => +v.toFixed(2)),
  },
  games: [], perf: [],
};
if (flag('resume') && existsSync(OUT)) {
  try {
    const prev = JSON.parse(readFileSync(OUT, 'utf8'));
    result.games = (prev.games || []).filter(g => !g.crashed && !g.timedOut);
    result.perf = prev.perf || [];
    console.log(`resume: ${result.games.length} games + ${result.perf.length} perf rows in ${OUT}`);
  } catch { console.log(`resume: ${OUT} unreadable, starting fresh`); }
}
const doneKeys = new Set(result.games.map(g => g.key));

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
let fwd = null;
if (!flag('no-forwarder')) {
  fwd = spawn('node', ['forwarder.mjs'],
    { cwd: '/home/hatch/workspace/browser-fix', stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 700));
}
const policy = '/home/hatch/workspace/browser-fix/policy.txt';
const sha = createHash('sha256').update(readFileSync(policy)).digest('hex');
let browser = null;
async function launchBrowser() {
  browser = await chromium.launch({
    timeout: 900000,
    executablePath: '/opt/meta-chromium/chrome',
    args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
      '--ignore-certificate-errors', '--proxy-server=http://127.0.0.1:18080',
      `--hatch-webgl-allowed-domains-file=${policy}`,
      `--hatch-webgl-allowed-domains-sha256=${sha}`,
      '--enable-precise-memory-info', '--js-flags=--expose-gc'],
  });
}
async function newWorker(id) {
  const page = await browser.newPage({ viewport: { width: 384, height: 256 } });
  // rAF stub (qa-scaling-bench/bench-movement): sim is driven directly
  // via simulateSampled; the SwiftShader render loop is pure overhead.
  await page.addInitScript(() => { window.requestAnimationFrame = () => 0; });
  page.setDefaultTimeout(900000);
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.hostname === 'example.com') {
      try {
        const body = await new Promise((resolve, reject) => {
          http.get({ host: '127.0.0.1', port: PORT, path: u.pathname + u.search,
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
    { waitUntil: 'commit', timeout: 300000 });
  let ready = false;
  for (let i = 0; i < 180 && !ready; i++) {
    ready = await page.evaluate(() =>
      !!(window.__game && window.__game.listScenarios)).catch(() => false);
    if (!ready) await new Promise(r => setTimeout(r, 2000));
  }
  if (!ready) throw new Error(`worker ${id}: window.__game never appeared`);
  console.log(`worker ${id} page ready`);
  return { id, page, errors };
}
await launchBrowser();

// ------------------------------------------------------------------ games
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
// Stuck/circling episodes: identical definition to qa-observer-games.mjs.
function episodes(units, kind) {
  const W = 6; // 6 samples * 10s = 60s window (7 points inclusive)
  const out = [];
  for (const u of units.values()) {
    const pts = u.pts;
    let open = null;
    for (let i = 0; i + W < pts.length; i++) {
      const win = pts.slice(i, i + W + 1);
      const a = win[0], b = win[win.length - 1];
      if (a.men <= 0 || b.men <= 0) continue;
      let pathLen = 0;
      for (let j = 1; j < win.length; j++) pathLen += dist2(win[j - 1], win[j]);
      const net = dist2(a, b);
      const routing = win.some(p => ['routing', 'destroyed', 'escaped'].includes(p.state));
      let flagEp = false;
      if (kind === 'stuck') {
        const ordered = win.filter(p =>
          (p.hasDest && Math.hypot(p.destX - p.x, p.destZ - p.z) > 10)
          || p.order === 'melee').length;
        flagEp = !routing && !win.some(p => p.engaged) && ordered >= 4
          && net < 3 && pathLen < 6;
      } else {
        flagEp = !routing && pathLen >= 25 && net <= 8;
      }
      if (flagEp) {
        if (!open) open = { unit: u.name, unitId: u.id, side: u.side, from: a.t, to: b.t, path: pathLen, net };
        else { open.to = b.t; open.path = Math.max(open.path, pathLen); open.net = Math.min(open.net, net); }
      } else if (open) { out.push(open); open = null; }
    }
    if (open) out.push(open);
  }
  return out.map(e => ({ ...e, path: +e.path.toFixed(0), net: +e.net.toFixed(0),
    ratio: e.net > 0 ? +(e.path / e.net).toFixed(1) : null }))
    .sort((x, y) => (y.to - y.from) - (x.to - x.from));
}

async function runGame(worker, job) {
  const { mode, battle, seed } = job;
  const key = `${mode}|${battle}|${seed}`;
  const t0 = Date.now();
  const errStart = worker.errors.length;
  let st = await Promise.race([
    worker.page.evaluate(async ({ mode, battle, seed }) => {
      const g = window.__game;
      g.setMenScale(1);
      let r;
      if (battle === 'custom')
        r = await g.startBattle({ aiVsAi: mode === 'full', difficulty: 'normal',
          size: 'standard', terrain: 0, seed });
      else
        r = await g.startScenario(battle, mode === 'full' ? 'ai' : 'a', seed, 'normal');
      g.setPaused(true);  // simulateSampled steps the sim; no realtime drift
      g.setSimming(true); // suspend render loop between blocks
      return r;
    }, { mode, battle, seed }),
    new Promise((_, reject) => setTimeout(
      () => reject(new Error(`start ${key} timed out after 300s`)), 300000)),
  ]);
  const assertErrors = [];
  if (st.seed !== (seed >>> 0)) assertErrors.push(`seed echo ${st.seed} != ${seed}`);
  if (st.playerSide !== 'a') assertErrors.push(`playerSide ${st.playerSide} != a`);
  if (!!st.aiVsAi !== (mode === 'full'))
    assertErrors.push(`aiVsAi ${st.aiVsAi} != ${mode === 'full'}`);
  // playerSide is always 'a' here, so player/enemy map to A/B directly.
  const startA = st.playerMen, startB = st.enemyMen;
  const units = new Map();
  const track = state => {
    for (const u of state.units) {
      let tr = units.get(u.id);
      if (!tr) {
        tr = { id: u.id, name: u.name, side: u.side, defKey: u.defKey, pts: [] };
        units.set(u.id, tr);
      }
      tr.pts.push({ t: state.battleTime, x: u.x, z: u.z, men: u.men,
        state: u.state, engaged: !!u.engaged, order: u.order,
        hasDest: !!u.hasDest, destX: u.destX, destZ: u.destZ, ammo: u.ammo });
    }
  };
  const casTimeline = [{ t: st.battleTime, cas: st.casualties }];
  track(st);
  let firstContactT = null, firstCasualtyT = null;
  let nanSeen = !!st.nan, timedOut = false;
  while (!st.winner && st.battleTime < CAP) {
    if ((Date.now() - t0) / 1000 > WALL_CAP) { timedOut = true; break; }
    const samples = await worker.page.evaluate(
      ({ secs, every }) =>
        window.__game.simulateSampled(secs, every, { quiet: true }),
      { secs: Math.min(60, CAP - st.battleTime), every: SAMPLE_S });
    for (const s of samples) {
      st = s;
      track(st); casTimeline.push({ t: st.battleTime, cas: st.casualties });
      if (st.nan || st.units.some(u => !isFinite(u.x) || !isFinite(u.z))) nanSeen = true;
      if (firstContactT === null && st.units.some(u => u.engaged))
        firstContactT = st.battleTime;
      if (firstCasualtyT === null && st.casualties > 0)
        firstCasualtyT = st.battleTime;
    }
    console.log(`  [w${worker.id}] ${key} t=${st.battleTime}s ` +
      `men=${st.playerMen}v${st.enemyMen} cas=${st.casualties} ` +
      `winner=${st.winner || '-'} wall=${((Date.now() - t0) / 1000).toFixed(0)}s ` +
      `load=${loadavg()[0].toFixed(1)}`);
  }
  const stuck = episodes(units, 'stuck');
  const row = {
    key, mode, battle, seed, scenario: st.scenario,
    winner: st.winner || null, objective: st.objective,
    duration: st.battleTime, startA, startB,
    endA: st.playerMen, endB: st.enemyMen,
    fightA: st.playerFighting, fightB: st.enemyFighting,
    casA: startA - st.playerMen, casB: startB - st.enemyMen,
    firstContactT, firstCasualtyT,
    cutoff720: battle === 'custom' && !!st.winner && st.battleTime >= 720,
    unresolved: !st.winner && !timedOut,
    stuck, stuckUnitCount: new Set(stuck.map(e => e.unitId)).size,
    circling: episodes(units, 'circling'),
    nan: nanSeen, timedOut, crashed: false,
    errors: [...assertErrors, ...worker.errors.slice(errStart)],
    ammoDry: [...units.values()].map(tr => {
      const start = tr.pts[0]?.ammo ?? 0;
      const dry = tr.pts.find(p => start > 0 && p.ammo <= 0 && p.men > 0);
      const low = tr.pts.find(p => start > 0 && p.ammo <= start * 0.25 && p.men > 0);
      return { unit: tr.name, defKey: tr.defKey, side: tr.side, startAmmo: start,
        dryT: dry ? dry.t : null, lowT: low ? low.t : null,
        endAmmo: tr.pts[tr.pts.length - 1]?.ammo ?? null,
        endMen: tr.pts[tr.pts.length - 1]?.men ?? null };
    }).filter(u => u.startAmmo > 0),
    casPerMin: (() => { const out = []; let prev = casTimeline[0];
      for (const p of casTimeline) { if (p.t - prev.t >= 60 || p === casTimeline[casTimeline.length-1]) {
        if (p.t > prev.t) out.push({ from: prev.t, to: p.t, cas: p.cas - prev.cas,
          perMin: +(((p.cas - prev.cas) / (p.t - prev.t)) * 60).toFixed(1) }); prev = p; } }
      return out; })(),
    wallS: +((Date.now() - t0) / 1000).toFixed(1),
  };
  console.log(`[w${worker.id}] ${key}: winner=${row.winner || 'NONE'} ` +
    `t=${row.duration}s A ${startA}->${row.endA} B ${startB}->${row.endB} ` +
    `cas=${row.casA}+${row.casB} stuckUnits=${row.stuckUnitCount} ` +
    `stuckEp=${stuck.length}${row.cutoff720 ? ' CUTOFF720' : ''} ` +
    `nan=${nanSeen} err=${row.errors.length} wall=${row.wallS}s` +
    `${timedOut ? ' WALL-CAP-TIMEOUT' : ''}`);
  return row;
}

// Job list: mode, then battle (DEFAULT_BATTLES order), then seed.
// Default battles are validated against the build's listScenarios()
// so a merged tree missing one fails loudly; --battles can name any
// listed id explicitly (unknown ids are an error, never dropped).
const probe = await newWorker(0);
const listed = await probe.page.evaluate(() => window.__game.listScenarios());
let battles = BATTLES || DEFAULT_BATTLES;
{
  const unknown = battles.filter(b => !listed.includes(b));
  if (unknown.length) {
    console.error(`unknown battle id(s): ${unknown.join(', ')}; listed: ${listed.join(', ')}`);
    await browser.close().catch(() => {}); fwd?.kill(); server.close();
    process.exit(2);
  }
}
result.meta.battles = battles;
result.meta.listedScenarios = listed;
let jobs = [];
for (const mode of ['full', 'idle']) {
  if (!MODES.includes(mode)) continue;
  for (const battle of battles)
    for (const seed of (mode === 'full' ? FULL_SEEDS : IDLE_SEEDS))
      jobs.push({ mode, battle, seed, key: `${mode}|${battle}|${seed}` });
}
const totalJobs = jobs.length;
if (SHARD) jobs = jobs.filter((_, idx) => idx % SHARD.n === SHARD.i);
jobs = jobs.filter(j => !doneKeys.has(j.key));
console.log(`dec25-tables: modes=${MODES.join(',')} battles=${battles.join(',')} ` +
  `fullSeeds=${FULL_SEEDS.join(',')} idleSeeds=${IDLE_SEEDS.join(',')} cap=${CAP} ` +
  `jobs=${jobs.length}/${totalJobs}${SHARD ? ` shard=${SHARD.i}/${SHARD.n}` : ''} ` +
  `parallel=${JOBS} commit=${result.meta.git.short}${result.meta.git.dirty ? '-dirty' : ''}`);
writeOutputs(result);

const workers = [probe];
for (let i = 1; i < Math.min(JOBS, Math.max(1, jobs.length)); i++)
  workers.push(await newWorker(i));
let nextJob = 0;
async function workerLoop(worker) {
  while (nextJob < jobs.length) {
    const job = jobs[nextJob++];
    let row = null;
    for (let attempt = 1; attempt <= 2 && !row; attempt++) {
      try { row = await runGame(worker, job); }
      catch (e) {
        console.log(`CRASH ${job.key} attempt ${attempt}: ${String(e.message || e).slice(0, 200)}`);
        if (attempt === 2)
          row = { key: job.key, mode: job.mode, battle: job.battle, seed: job.seed,
            winner: null, duration: null, crashed: true, timedOut: false,
            cutoff720: false, unresolved: false, stuck: [], stuckUnitCount: 0,
            circling: [], nan: false,
            errors: [String(e.message || e).slice(0, 300)] };
        else {
          try { await worker.page.close(); } catch { /* dead */ }
          Object.assign(worker, await newWorker(worker.id));
        }
      }
    }
    result.games.push(row);
    writeOutputs(result); // checkpoint after every game
  }
}
await Promise.all(workers.map(w => workerLoop(w)));

// ------------------------------------------------------------------ perf
const doPerf = MODES.includes('perf') && (!SHARD || SHARD.i === 0);
if (MODES.includes('perf') && SHARD && SHARD.i !== 0)
  console.log(`perf skipped on shard ${SHARD.i}/${SHARD.n} (shard 0 runs it)`);
if (doPerf) {
  const worker = workers[0];
  const haveReps = new Set(result.perf.map(p => p.rep));
  for (let rep = 0; rep < PERF_REPS; rep++) {
    if (flag('resume') && haveReps.has(rep)) { console.log(`perf rep ${rep} resumed`); continue; }
    const t0 = Date.now();
    const errStart = worker.errors.length;
    const st0 = await worker.page.evaluate(async seed => {
      const g = window.__game;
      const r = await g.startScalingBench({ unitsPerSide: 12, menPerUnit: 128,
        seed, defA: 'normanInfantry', defB: 'englishInfantry1314', separation: 70 });
      g.setSimming(true); g.setPaused(false);
      return { menA: r.playerMen, menB: r.enemyMen, units: r.units.length,
        seed: r.seed, meta: { perRow: r.perRow, spacing: r.spacing,
          width: r.width, files: r.files, ranks: r.ranks } };
    }, PERF_SEED);
    const cdp = await worker.page.context().newCDPSession(worker.page);
    await cdp.send('Performance.enable');
    const cpuOf = async () => {
      const { metrics } = await cdp.send('Performance.getMetrics');
      return Object.fromEntries(metrics.map(x => [x.name, x.value])).TaskDuration;
    };
    const blocks = [];
    let cpuPrev = await cpuOf(), state = null;
    for (let done = 0; done < PERF_SECONDS; done += 10) {
      const secs = Math.min(10, PERF_SECONDS - done);
      const r = await worker.page.evaluate(s => {
        const w0 = performance.now();
        const samples = window.__game.simulateSampled(s, s, { quiet: true });
        return { wallMs: performance.now() - w0, state: samples[samples.length - 1] };
      }, secs);
      const cpuNow = await cpuOf();
      state = r.state;
      const ticks = secs * 20; // FIXED_DT = 1/20
      blocks.push({ t: state.battleTime,
        cpuMsPerTick: (cpuNow - cpuPrev) * 1000 / ticks,
        wallMsPerTick: r.wallMs / ticks,
        men: state.playerMen + state.enemyMen,
        engaged: state.units.filter(u => u.engaged).length,
        winner: state.winner });
      cpuPrev = cpuNow;
      console.log(`  perf rep${rep} block t=${state.battleTime} ` +
        `cpu/tick=${blocks[blocks.length - 1].cpuMsPerTick.toFixed(2)}ms ` +
        `men=${blocks[blocks.length - 1].men} load=${loadavg()[0].toFixed(1)}`);
      if (state.winner) break;
    }
    await cdp.detach().catch(() => {});
    const r3 = v => v == null ? null : +v.toFixed(3);
    const contact = blocks.filter(b => b.t >= 20);
    const row = {
      rep, seed: PERF_SEED, config: '12x128 normanInfantry v englishInfantry1314 sep70',
      men: st0.menA + st0.menB, menA: st0.menA, menB: st0.menB, units: st0.units,
      meta: st0.meta, simS: state.battleTime, winner: state.winner || null,
      endMen: state.playerMen + state.enemyMen, casualties: state.casualties,
      cpuMsPerTickMedian: r3(median(blocks.map(b => b.cpuMsPerTick))),
      cpuMsPerTickContact: r3(median((contact.length ? contact : blocks)
        .map(b => b.cpuMsPerTick))),
      cpuMsPerTickMaxBlock: r3(Math.max(...blocks.map(b => b.cpuMsPerTick))),
      wallMsPerTickMedian: r3(median(blocks.map(b => b.wallMsPerTick))),
      engagedMax: Math.max(...blocks.map(b => b.engaged)),
      blocks: blocks.map(b => ({ t: b.t, cpu: r3(b.cpuMsPerTick),
        wall: r3(b.wallMsPerTick), men: b.men, eng: b.engaged })),
      nan: !!state.nan, errors: worker.errors.slice(errStart),
    wallS: +((Date.now() - t0) / 1000).toFixed(1),
      load: loadavg().map(v => +v.toFixed(2)),
    };
    result.perf.push(row);
    writeOutputs(result);
    console.log(`perf rep${rep}: men=${row.men} cpu/tick med=${row.cpuMsPerTickMedian} ` +
      `contact=${row.cpuMsPerTickContact} maxBlock=${row.cpuMsPerTickMaxBlock} ` +
      `wall/tick med=${row.wallMsPerTickMedian} nan=${row.nan} err=${row.errors.length}`);
  }
}

result.meta.loadavgEnd = loadavg().map(v => +v.toFixed(2));
writeOutputs(result);
await browser.close().catch(() => {});
fwd?.kill();
server.close();

const bad = result.games.filter(g => g.crashed || g.timedOut || !g.winner || g.nan
  || (g.errors || []).length);
const perfBad = result.perf.filter(p => p.nan || (p.errors || []).length);
console.log(`\n${result.games.length} games recorded, ${bad.length} flagged ` +
  `(unresolved/NaN/errors/crash/timeout); perf rows=${result.perf.length}` +
  `${perfBad.length ? `, ${perfBad.length} flagged` : ''}`);
console.log(`wrote ${OUT} and ${MD}`);
process.exit((bad.length || perfBad.length) && !flag('allow-unresolved') ? 1 : 0);
