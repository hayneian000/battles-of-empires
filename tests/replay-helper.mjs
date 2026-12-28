// Shared by the replay-*.test.mjs suites (not a suite itself).
import assert from 'node:assert/strict';
import { bootGame } from '../scripts/replay-headless.mjs';
import { diffRuns, frameDriver, playReplay, startRecording, TICK } from '../scripts/replay-core.mjs';

export async function record(battle, until, orders = []) {
  const { game, fingerprint } = await bootGame(battle);
  const rec = await startRecording(game, battle);
  for (const [time, order] of orders) rec.runTo(Math.round(time / TICK)).order(order);
  return rec.runTo(Math.round(until / TICK)).finish('', { fingerprint });
}

/** Replay on a fresh page; [] means identical. */
export async function replay(r, fps, speed) {
  const { game, frame } = await bootGame(r.battle);
  return diffRuns(r, await playReplay(game, r, fps ? frameDriver(game, frame, fps, speed) : undefined));
}

/** A tampered recording must differ; stops at the checkpoint that shows it. */
export async function assertDiverges(r, what) {
  const { game } = await bootGame(r.battle);
  const diffs = diffRuns(r, await playReplay(game, r, undefined, { stopEarly: true })).join('\n');
  assert.match(diffs, /first divergence between/, what);
  assert.match(diffs, /final state hash/, what);
}
