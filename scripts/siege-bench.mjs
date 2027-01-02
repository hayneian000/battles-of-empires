// Siege bench (#32, siege step 3): plays seeded AI sieges headless and
// prints a results table against the targets in section 10 of #25.
//
//   node scripts/siege-bench.mjs [--scenario siege] [--seeds 101-124]
//     [--jobs 4] [--idle-seeds 3] [--max-seconds 960] [--sample 5] [--batter]
//     [--json results.json]
//   node scripts/siege-bench.mjs --compare before.json after.json
//
// Runs the real game through scripts/replay-headless.mjs (used, not
// changed) and reads only the window.__game QA API. Values that API
// cannot show are reported "not measurable yet", never guessed:
// gate-rush, breach-crossing cohesion and ladder-vs-held-wall checks
// need scripted attackers/defenders the API cannot order today.
//
// Modes per seed set: AI against AI for every seed, plus an idle
// attacker (player side a, no orders) and an idle defender (player
// side b, no orders) for the first --idle-seeds seeds.
// Same command, same table: no wall clock or randomness in the output;
// runs are sorted by mode and seed however the workers finish.
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);

// ---------------------------------------------------------------- pure core
export function parseSeeds(text) {
  const seeds = [];
  for (const part of String(text).split(',')) {
    const m = part.trim().match(/^(-?\d+)(?:-(-?\d+))?$/);
    if (!m) throw new Error(`bad seed list "${text}" (use 101-124 or 101,102,103)`);
    const [lo, hi] = [Number(m[1]), m[2] === undefined ? Number(m[1]) : Number(m[2])];
    if (hi < lo) throw new Error(`bad seed range "${part}" (end before start)`);
    for (let s = lo; s <= hi; s++) seeds.push(s);
  }
  return seeds;
}

export function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Stuck = ordered to move to a destination more than 3 m away,
 *  stayed within 2 m for 60 s, not fighting. The 3 m destination
 *  exemption: a unit standing at its ordered spot (wall archers
 *  manning the parapet keep hasDest set) is holding, not stuck.
 *  3 m is just over the sim's 2.2 m arrival radius (movement.ts
 *  clears hasDest inside it), allowing for the 1 m rounding of
 *  positions and destinations in the __game API; a regiment blocked
 *  4-10 m short now counts, where the old 10 m exemption hid it.
 *  samples: [{ t, units: [{ id, name, side, x, z, hasDest, engaged, state }] }]
 *  Returns one event per stuck episode: { id, name, side, since, at }. */
export function findStuck(samples, { radius = 2, seconds = 60 } = {}) {
  const anchors = new Map(); // id -> { x, z, since, reported }
  const events = [];
  for (const sample of samples) {
    const seen = new Set();
    for (const u of sample.units) {
      seen.add(u.id);
      const destFar = u.destX === undefined ||
        Math.hypot(u.destX - u.x, u.destZ - u.z) > 3;
      const ordered = u.hasDest && destFar && !u.engaged &&
        u.state !== 'routing' && u.state !== 'destroyed' && u.state !== 'escaped';
      if (!ordered) { anchors.delete(u.id); continue; }
      const anchor = anchors.get(u.id);
      if (!anchor || Math.hypot(u.x - anchor.x, u.z - anchor.z) > radius) {
        anchors.set(u.id, { x: u.x, z: u.z, since: sample.t, reported: false });
      } else if (!anchor.reported && sample.t - anchor.since >= seconds) {
        anchor.reported = true;
        events.push({ id: u.id, name: u.name, side: u.side, since: anchor.since, at: sample.t });
      }
    }
    for (const id of [...anchors.keys()]) if (!seen.has(id)) anchors.delete(id);
  }
  return events;
}

/** How the battle ended, then how an attacker win was reached.
 *  A run that reaches 900 s ended at nightfall on headcount (the
 *  capture objective's clock), whatever entry happened earlier:
 *  seed 118 forced the gate, ran the full 15:00 and won on numbers,
 *  which is not a gate win and must not count as a breach win either.
 *  Only a win before the clock names its entry route. */
export function winRoute(run) {
  if (run.length >= 900) return 'nightfall';
  if (run.winner !== 'a') return 'defence held';
  const routes = [
    ['breach', run.firstBreach], ['gate', run.gateForced], ['ladder', run.firstOnWall],
  ].filter(([, t]) => t !== null && t !== undefined &&
    (run.firstEnter === null || run.firstEnter === undefined || t <= run.firstEnter + 30));
  if (!routes.length) return 'collapse';
  routes.sort((a, b) => a[1] - b[1]);
  return routes[0][0];
}

/** "Inside" for firstEnter, from the walls themselves.
 *  When wall segments stand on all four sides (the fort, and the siege
 *  town), inside is the rectangle they outline, shrunk 6 m from the
 *  outermost segment centres: centres sit on the walkway rows, so 6 m
 *  in is past the inner row, and a regiment on the wall or the ramp
 *  top does not count until its centre is through. The gate's side
 *  does not matter, which is the point: the fort's gate is in the back
 *  (north) wall, so "past the gate toward the defenders" called the
 *  attackers' start line inside from the first second.
 *  A single wall line keeps the old rule: past the gate line toward
 *  the defenders' centroid, within the wall span.
 *  wall: { segments: [{ cx, cz }], gate: [{ x, z }] } from wallInfo(). */
export function makeInsideTest(wall, defCentroidZ) {
  const segs = wall.segments ?? [];
  const gate = wall.gate?.[0] ?? null;
  if (segs.length) {
    const minX = Math.min(...segs.map(s => s.cx));
    const maxX = Math.max(...segs.map(s => s.cx));
    const minZ = Math.min(...segs.map(s => s.cz));
    const maxZ = Math.max(...segs.map(s => s.cz));
    const near = (pick, edge) => segs.filter(s => Math.abs(pick(s) - edge) <= 10).length;
    const enclosed = maxX - minX > 40 && maxZ - minZ > 40 &&
      near(s => s.cx, minX) >= 2 && near(s => s.cx, maxX) >= 2 &&
      near(s => s.cz, minZ) >= 2 && near(s => s.cz, maxZ) >= 2;
    if (enclosed) {
      const m = 6;
      return u => !u.onWall &&
        u.x > minX + m && u.x < maxX - m && u.z > minZ + m && u.z < maxZ - m;
    }
    const insideDir = gate && defCentroidZ !== null && defCentroidZ !== undefined
      ? Math.sign(defCentroidZ - gate.z) || -1 : null;
    return u => !!gate && insideDir !== null && !u.onWall &&
      (u.z - gate.z) * insideDir > 4 &&
      u.x >= minX - 20 && u.x <= maxX + 20;
  }
  return () => false;
}

/** Entry events from one sampled state, first time each is seen.
 *  The gate comes from wallInfo().gate[].destroyed, which works on
 *  every map; the objective text only says Gate FORCED / BREACH OPEN
 *  on siege and sarmizegetusa (src/objectives.ts), so reading the
 *  gate from text alone missed every fort gate fall and misnamed
 *  the route. The text still counts: GATEHOUSE TAKEN can open the
 *  way while the gate itself stands, and BREACH OPEN is the only
 *  breach probe there is - where the text never carries it (fort),
 *  firstBreach stays null and summarize marks the breach rows
 *  "not measurable yet" via run.breachMeasurable, never "missed".
 *  Times are sample times, so they are within one sample interval
 *  after the event. Mutates and returns events. */
export function observeEntry(events, state, wall, isInside) {
  // Destroyed-wall probe (#114): wallInfo().walls[] carries every
  // wall feature's destroyed flag, fort sections included, so first
  // breach is measurable where the objective text never says it.
  // Bastions are walls too but can never be destroyed.
  if (events.firstBreach === null
      && ((wall?.walls ?? []).some(w => w.destroyed)
        || /BREACH OPEN/.test(state.objective)))
    events.firstBreach = state.battleTime;
  if (events.gateForced === null &&
      ((wall?.gate ?? []).some(g => g.destroyed) ||
       /Gate (FORCED|GATEHOUSE TAKEN)/.test(state.objective)))
    events.gateForced = state.battleTime;
  if (events.firstOnWall === null && state.units.some(u => u.side === 'a' && u.onWall &&
      u.state !== 'routing' && u.state !== 'destroyed'))
    events.firstOnWall = state.battleTime;
  if (events.firstEnter === null && state.units.some(u => u.side === 'a' &&
      u.state !== 'routing' && u.state !== 'destroyed' && u.men > 0 && isInside(u)))
    events.firstEnter = state.battleTime;
  return events;
}

const pct = (n, d) => d ? Math.round(n / d * 100) : null;
const mins = s => s === null || s === undefined ? '-' : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

/** Summary rows against #25 section 10: [check, target, measured, verdict]
 *  verdict is 'met', 'missed' or 'not measurable yet'. */
export function summarize(runs) {
  const ai = runs.filter(r => r.mode === 'ai');
  const idleAtk = runs.filter(r => r.mode === 'idle-attacker');
  const idleDef = runs.filter(r => r.mode === 'idle-defender');
  const atkWins = ai.filter(r => r.winner === 'a').length;
  const defWins = ai.filter(r => r.winner === 'b').length;
  const lengths = ai.map(r => r.length);
  const med = median(lengths);
  const inBand = lengths.filter(s => s >= 360 && s <= 900).length;
  const batter = runs.filter(r => r.mode === 'batter');
  const breaches = (batter.length ? batter : ai)
    .map(r => r.firstBreach).filter(t => t !== null && t !== undefined);
  const breachMed = median(breaches);
  const breachWins = ai.filter(r => r.winner === 'a' && winRoute(r) === 'breach').length;
  const stuckTotal = runs.reduce((n, r) => n + r.stuck.length, 0);
  const rows = [];
  const row = (check, target, measured, verdict) => rows.push({ check, target, measured, verdict });
  row('AI against AI win split', 'each side 35-65%',
    ai.length ? `attacker ${atkWins}/${ai.length} (${pct(atkWins, ai.length)}%), defender ${defWins}/${ai.length} (${pct(defWins, ai.length)}%)` : 'no runs',
    !ai.length ? 'not measurable yet'
      : pct(atkWins, ai.length) >= 35 && pct(atkWins, ai.length) <= 65 &&
        pct(defWins, ai.length) >= 35 && pct(defWins, ai.length) <= 65 ? 'met' : 'missed');
  row('Length (standard fort target)', 'median 8-12 min, 9 in 10 between 6 and 15',
    ai.length ? `median ${mins(med)}, ${inBand}/${ai.length} in 6-15 min` : 'no runs',
    !ai.length ? 'not measurable yet'
      : med >= 480 && med <= 720 && inBand / ai.length >= 0.9 ? 'met' : 'missed');
  // A breach is only visible where the objective text carries
  // BREACH OPEN (siege/sarmizegetusa). On the fort there is no probe
  // for a destroyed wall section yet, so the rows say so instead of
  // scoring an unseen breach as missed.
  const breachBlind = !batter.length && ai.some(r => r.breachMeasurable === false);
  row('First breach', '2-4 min',
    breachBlind ? 'not measurable yet: no destroyed-wall probe on this scenario'
      : breaches.length ? `median ${mins(breachMed)} over ${breaches.length}/${(batter.length ? batter : ai).length} runs${batter.length ? ' (scripted batter, two batteries on one section)' : ''}` : 'no breach in any run',
    !(ai.length || batter.length) || breachBlind ? 'not measurable yet'
      : breaches.length && breachMed >= 120 && breachMed <= 240 ? 'met' : 'missed');
  row('Attacker wins through a breach', 'at least 3 in 4',
    breachBlind ? 'not measurable yet: no destroyed-wall probe on this scenario'
      : atkWins ? `${breachWins}/${atkWins} attacker wins` : 'no attacker wins',
    !atkWins || breachBlind ? 'not measurable yet' : breachWins / atkWins >= 0.75 ? 'met' : 'missed');
  row('Idle attacker', 'loses every time',
    idleAtk.length ? `attacker won ${idleAtk.filter(r => r.winner === 'a').length}/${idleAtk.length}` : 'no runs',
    !idleAtk.length ? 'not measurable yet'
      : idleAtk.every(r => r.winner === 'b') ? 'met' : 'missed');
  row('Idle defender', 'loses at least 9 in 10',
    idleDef.length ? `defender lost ${idleDef.filter(r => r.winner === 'a').length}/${idleDef.length}` : 'no runs',
    !idleDef.length ? 'not measurable yet'
      : idleDef.filter(r => r.winner === 'a').length / idleDef.length >= 0.9 ? 'met' : 'missed');
  row('Everyone rushes the gate', 'loses at least 3 in 4',
    'no scripted gate-rush order in the __game API', 'not measurable yet');
  row('Breach crossing together', 'at least two thirds of the regiment arrives together',
    'per-man positions not in the __game API', 'not measurable yet');
  row('Climbing an empty wall', 'succeeds at least 9 in 10',
    'no scripted ladder order in the __game API', 'not measurable yet');
  row('Climbing a held wall', 'fails at least 3 in 4',
    'no scripted ladder order in the __game API', 'not measurable yet');
  row('Stuck units', 'none still for 60 s while ordered to move more than 3 m',
    `${stuckTotal} stuck episode(s) in ${runs.length} runs`,
    stuckTotal === 0 ? 'met' : 'missed');
  row('Repeatable', 'same seed, same result',
    'seeded sim; run the same command twice and compare (--compare)',
    'not measurable yet');
  return rows;
}

export function compareResults(before, after) {
  const lines = [];
  const key = r => `${r.mode}:${r.seed}`;
  const bMap = new Map(before.runs.map(r => [key(r), r]));
  const aMap = new Map(after.runs.map(r => [key(r), r]));
  const wins = runs => runs.filter(r => r.mode === 'ai' && r.winner === 'a').length;
  const aiCount = runs => runs.filter(r => r.mode === 'ai').length;
  lines.push(`scenario ${before.scenario} -> ${after.scenario}`);
  lines.push(`AI attacker wins ${wins(before.runs)}/${aiCount(before.runs)} -> ${wins(after.runs)}/${aiCount(after.runs)}`);
  const med = runs => median(runs.filter(r => r.mode === 'ai').map(r => r.length));
  lines.push(`AI median length ${mins(med(before.runs))} -> ${mins(med(after.runs))}`);
  const stuck = runs => runs.reduce((n, r) => n + r.stuck.length, 0);
  lines.push(`stuck episodes ${stuck(before.runs)} -> ${stuck(after.runs)}`);
  for (const k of [...new Set([...bMap.keys(), ...aMap.keys()])].sort()) {
    const b = bMap.get(k), a = aMap.get(k);
    if (!b || !a) { lines.push(`${k}: only in ${b ? 'before' : 'after'}`); continue; }
    if (b.winner !== a.winner || b.length !== a.length)
      lines.push(`${k}: winner ${b.winner} ${mins(b.length)} -> ${a.winner} ${mins(a.length)}`);
  }
  if (lines.length === 4) lines.push('every run identical');
  return lines;
}

// ---------------------------------------------------------------- one run
async function playRun({ scenario, mode, seed, maxSeconds, sample }) {
  const { bootGame } = await import('./replay-headless.mjs');
  // Low quality is shadows/particles/trails only; no sim number reads it.
  const { game, fingerprint } = await bootGame({ quality: 'low' });
  const side = mode === 'ai' ? 'ai' : mode === 'idle-defender' ? 'b' : 'a';
  let state = await game.startScenario(scenario, side, seed);
  if (mode === 'batter') {
    // Scripted batter (#114): both attacker batteries onto the south
    // section the wall line stands on; first breach is the target
    // row. The rest of the army holds, so the clock is guns only.
    const mine = state.units.filter(u => u.side === 'a');
    const guns = mine.map((u, i) => u.defKey.includes('artillery') ? i : -1)
      .filter(i => i >= 0);
    game.selectUnits(guns);
    game.orderMove(-6, 49);
  }
  const wall = game.wallInfo();
  const menOf = (units, s) => units.filter(u => u.side === s)
    .reduce((n, u) => n + u.men, 0);
  const initial = { a: menOf(state.units, 'a'), b: menOf(state.units, 'b') };
  // Inside from the wall outline (makeInsideTest): the fort's gate is
  // at the back, so a gate-line rule counts the start line as inside.
  const defZ = state.units.filter(u => u.side === 'b');
  const defCentroidZ = defZ.length
    ? defZ.reduce((n, u) => n + u.z, 0) / defZ.length : null;
  const isInside = makeInsideTest(wall, defCentroidZ);

  const samples = [{ t: 0, units: state.units }];
  const entry = { firstBreach: null, gateForced: null, firstOnWall: null, firstEnter: null };
  // wallInfo() is re-read every sample: its gate[].destroyed is the
  // gate probe that works on the fort, where the objective text
  // never mentions the gate.
  const observe = s => observeEntry(entry, s, game.wallInfo(), isInside);
  observe(state);
  while (!state.winner && state.battleTime < maxSeconds
      && !(mode === 'batter' && entry.firstBreach !== null)) {
    const chunk = game.simulateSampled(sample, sample, { quiet: true });
    state = chunk.at(-1);
    samples.push({ t: state.battleTime, units: state.units });
    observe(state);
  }
  const final = { a: menOf(state.units, 'a'), b: menOf(state.units, 'b') };
  const run = {
    mode, seed, scenario,
    winner: state.winner ?? 'none',
    length: state.battleTime,
    losses: { a: initial.a - final.a, b: initial.b - final.b },
    initial, ...entry,
    // BREACH OPEN only appears in the objective text on these two
    // scenarios; elsewhere a breach cannot be seen yet.
    breachMeasurable: true, // wallInfo().walls destroyed probe (#114)
    stuck: findStuck(samples),
    nan: state.nan, fingerprint,
  };
  run.route = mode === 'batter' ? 'batter' : winRoute(run);
  return run;
}

// ---------------------------------------------------------------- CLI
function parseArgs(argv) {
  const opts = {
    scenario: 'siege', seeds: parseSeeds('101-124'),
    jobs: Math.max(1, Math.min(4, os.cpus().length)),
    idleSeeds: 3, maxSeconds: 960, sample: 5, json: null, compare: null, batter: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i], next = () => argv[++i];
    if (arg === '--scenario') opts.scenario = next();
    else if (arg === '--seeds') opts.seeds = parseSeeds(next());
    else if (arg === '--jobs') opts.jobs = Math.max(1, Number(next()) || 1);
    else if (arg === '--idle-seeds') opts.idleSeeds = Math.max(0, Number(next()) || 0);
    else if (arg === '--max-seconds') opts.maxSeconds = Number(next()) || 960;
    else if (arg === '--sample') opts.sample = Math.max(1, Number(next()) || 5);
    else if (arg === '--json') opts.json = next();
    else if (arg === '--batter') opts.batter = true;
    else if (arg === '--compare') opts.compare = [next(), next()];
    else if (arg === '--help' || arg === '-h') opts.help = true;
    else throw new Error(`unknown option ${arg} (see --help)`);
  }
  return opts;
}

const HELP = `usage:
  node scripts/siege-bench.mjs [--scenario siege|fort] [--seeds 101-124]
    [--jobs 4] [--idle-seeds 3] [--max-seconds 960] [--sample 5] [--batter]
    [--json results.json]
  node scripts/siege-bench.mjs --compare before.json after.json`;

function runWorker(job) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SELF, '--worker', JSON.stringify(job)],
      { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    child.stdout.on('data', d => out += d);
    child.stderr.on('data', d => err += d);
    child.on('error', reject);
    child.on('close', (code, signal) => {
      if (code !== 0) return reject(new Error(
        `siege-bench worker ${job.mode} seed ${job.seed} failed (${signal ?? code}): ${err.trim().slice(-500)}`));
      try { resolve(JSON.parse(out.trim().split('\n').at(-1))); }
      catch { reject(new Error(`siege-bench worker ${job.mode} seed ${job.seed}: bad output ${out.slice(-200)}`)); }
    });
  });
}

async function runPool(jobs, width) {
  const results = new Array(jobs.length);
  let next = 0, done = 0;
  await Promise.all(Array.from({ length: Math.min(width, jobs.length) }, async () => {
    while (next < jobs.length) {
      const i = next++;
      results[i] = await runWorker(jobs[i]);
      // Progress on stderr: a full bench is 30 sieges and takes a while;
      // stdout stays the deterministic table.
      console.error(`siege-bench: ${++done}/${jobs.length} ${jobs[i].mode} seed ${jobs[i].seed} done`);
    }
  }));
  return results;
}

function printTable(scenario, runs) {
  console.log(`siege bench: scenario=${scenario} runs=${runs.length}`);
  console.log('mode           seed  winner  route        length  losses a/b  breach  gate   wall   enter  stuck');
  for (const r of runs) {
    console.log([
      r.mode.padEnd(14), String(r.seed).padEnd(5),
      (r.winner === 'a' ? 'attack' : r.winner === 'b' ? 'defend' : r.winner).padEnd(7),
      r.route.padEnd(12), mins(r.length).padEnd(7),
      `${r.losses.a}/${r.losses.b}`.padEnd(11),
      mins(r.firstBreach).padEnd(7), mins(r.gateForced).padEnd(6),
      mins(r.firstOnWall).padEnd(6), mins(r.firstEnter).padEnd(6),
      r.stuck.length,
    ].join(' '));
    for (const s of r.stuck)
      console.log(`  stuck: ${s.name} (side ${s.side}) still from ${mins(s.since)} to ${mins(s.at)}`);
  }
  console.log('\ntargets (#25 section 10):');
  for (const row of summarize(runs))
    console.log(`  [${row.verdict}] ${row.check}: target ${row.target}; measured ${row.measured}`);
}

async function main(argv) {
  if (argv[0] === '--worker') {
    const run = await playRun(JSON.parse(argv[1]));
    console.log(JSON.stringify(run));
    return;
  }
  const opts = parseArgs(argv);
  if (opts.help) { console.log(HELP); return; }
  if (opts.compare) {
    const [before, after] = opts.compare.map(f => JSON.parse(readFileSync(f, 'utf8')));
    console.log(compareResults(before, after).join('\n'));
    return;
  }
  const idle = opts.seeds.slice(0, opts.idleSeeds);
  const jobs = (opts.batter
    ? opts.seeds.map(seed => ({ mode: 'batter', seed }))
    : [
      ...opts.seeds.map(seed => ({ mode: 'ai', seed })),
      ...idle.map(seed => ({ mode: 'idle-attacker', seed })),
      ...idle.map(seed => ({ mode: 'idle-defender', seed })),
    ]).map(j => ({ ...j, scenario: opts.scenario,
      maxSeconds: opts.maxSeconds, sample: opts.sample }));
  const runs = await runPool(jobs, opts.jobs);
  const order = { batter: 0, ai: 1, 'idle-attacker': 2, 'idle-defender': 3 };
  runs.sort((a, b) => order[a.mode] - order[b.mode] || a.seed - b.seed);
  printTable(opts.scenario, runs);
  if (opts.json) {
    const payload = { scenario: opts.scenario, seeds: opts.seeds,
      fingerprint: runs[0]?.fingerprint ?? null, runs, summary: summarize(runs) };
    writeFileSync(opts.json, JSON.stringify(payload, null, 2) + '\n');
    console.log(`\nwrote ${opts.json}`);
  }
  if (runs.some(r => r.nan)) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === SELF) {
  main(process.argv.slice(2)).catch(err => {
    console.error(`siege-bench: ${err.message}`);
    process.exitCode = 2;
  });
}
