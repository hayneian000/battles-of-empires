#!/usr/bin/env node
// Record and replay battles headlessly (docs/REPLAY.md).
//
//   node scripts/replay-cli.mjs record <plan.json> --out <file>
//   node scripts/replay-cli.mjs record <battle> --side a|b|ai --seed 42
//        [--difficulty easy|normal|hard] [--density 1|1.5|2]
//        [--battle-number 1] [--until <seconds>] --out <file>
//   node scripts/replay-cli.mjs verify <file> [--fps 60 --speed 3 | --matrix]
//   node scripts/replay-cli.mjs rerecord <file>
//
// Exit codes: 0 identical, 1 diverged, 2 bad input.
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { bootGame } from './replay-headless.mjs';
import {
  diffRuns, engineFingerprint, formatReplay, frameDriver, fullSetup, playReplay,
  simDriver, startRecording, TICK, validateReplay,
} from './replay-core.mjs';

const fail = msg => { console.error(`replay: ${msg}`); process.exit(2); };
const read = file => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch (e) { return fail(`${file}: ${e.message}`); } };
const MAX_SECONDS = 1800;

async function record(plan, until = plan.until ?? MAX_SECONDS) {
  const setup = fullSetup(plan.battle);
  const { game, fingerprint } = await bootGame(setup);
  const rec = await startRecording(game, setup);
  for (const { time, tick = Math.round(time / TICK), ...order } of plan.orders ?? []) {
    rec.runTo(tick);
    rec.order(order);
  }
  rec.runTo(Math.round(until / TICK));
  return rec.finish(plan.note ?? '', { fingerprint });
}

const summary = r => `${r.battle.id} seed ${r.battle.seed}: winner ${r.result.winner ?? 'none yet'} at ${r.result.endTime}s, ` +
  `casualties a ${r.result.casualties.a} / b ${r.result.casualties.b}, ${r.orders.length} orders, state ${r.result.hash}`;

let args;
try {
  args = parseArgs({ allowPositionals: true, options: {
    side: { type: 'string', default: 'ai' }, seed: { type: 'string', default: '42' },
    difficulty: { type: 'string', default: 'normal' }, density: { type: 'string', default: '1' },
    quality: { type: 'string', default: 'high' }, 'battle-number': { type: 'string', default: '1' },
    until: { type: 'string' }, out: { type: 'string' }, fps: { type: 'string' },
    speed: { type: 'string', default: '1' }, matrix: { type: 'boolean', default: false },
  } });
} catch (e) { fail(e.message); }
const { values: v, positionals: [cmd, target] } = args;
if (!['record', 'verify', 'rerecord'].includes(cmd) || !target) fail('usage: replay-cli.mjs record|verify|rerecord <target> (see the top of this file)');

if (cmd === 'record') {
  if (!v.out) fail('record needs --out <file>');
  const plan = target.endsWith('.json') ? read(target) : { battle: { id: target, side: v.side, seed: Number(v.seed),
    difficulty: v.difficulty, density: Number(v.density), quality: v.quality, battleNumber: Number(v['battle-number']) } };
  try {
    const r = await record(plan, v.until && Number(v.until));
    writeFileSync(v.out, formatReplay(r));
    console.log(`recorded ${summary(r)}\nwrote ${v.out}`);
  } catch (e) { fail(e.message); }
} else {
  const r = read(target), errors = validateReplay(r);
  if (errors.length) fail(`${target}:\n  ${errors.join('\n  ')}`);
  if (cmd === 'rerecord') {
    // Same orders on today's code: use after an intended balance change.
    const next = await record({ battle: r.battle, orders: r.orders, note: r.note },
      r.result.winner ? undefined : r.endTick * TICK).catch(e => fail(e.message));
    writeFileSync(target, formatReplay(next));
    console.log(`re-recorded ${summary(next)}`);
  } else {
    console.log(`recording ${summary(r)}`);
    const combos = v.matrix ? [null, ...[30, 60, 120].flatMap(f => [1, 3].map(s => [f, s]))]
      : [v.fps ? [Number(v.fps), Number(v.speed)] : null];
    let bad = false;
    for (const c of combos) {
      const { game, frame, fingerprint } = await bootGame(r.battle);
      if (c === combos[0]) {
        if (fingerprint !== r.recordedOn.game) console.log('note: recorded on different game code, so a divergence may be an intended change');
        if (engineFingerprint() !== r.recordedOn.engineMath) console.log('note: recorded on a JavaScript engine with different Math rounding, so exact replay is not expected here');
      }
      const drv = c ? frameDriver(game, frame, ...c) : simDriver(game);
      const diffs = diffRuns(r, await playReplay(game, r, drv));
      bad ||= diffs.length > 0;
      console.log(diffs.length ? `DIVERGED (${drv.name})\n  ${diffs.slice(0, 14).join('\n  ')}${diffs.length > 14 ? `\n  ...and ${diffs.length - 14} more` : ''}`
        : `identical (${drv.name})`);
    }
    process.exitCode = bad ? 1 : 0;
  }
}
