// Turns battle results into one score, and compares two versions seed by
// seed. Pure functions, so tests/eval-metrics.test.mjs can pin them.
//
// A game is { mode, seed, winner, endTime }. Modes: 'ai' (AI on
// both sides), 'idle-a/b' (that side gets no orders) and 'rush-a/b' (that
// side sends everything at the nearest enemy, all battle).
const mean = xs => xs.reduce((s, x) => s + x, 0) / xs.length;

/** Each part runs 0 (bad) to 1 (on target). */
export function parts(games, cfg) {
  const ai = games.filter(g => g.mode === 'ai');
  const idle = games.filter(g => g.mode.startsWith('idle-'));
  const rush = games.filter(g => g.mode.startsWith('rush-'));
  if (!ai.length || !idle.length || !rush.length) throw new Error('eval: need AI, idle and rush games');
  const beaten = gs => mean(gs.map(g => +(!!g.winner && g.winner !== g.mode.slice(-1))));
  const [lo, hi] = cfg.durationBand;
  // distance outside the band, fading to 0 credit two minutes away
  const length = g => Math.max(0, 1 - Math.max(0, lo - g.endTime, g.endTime - hi) / 120);
  const off = Math.max(0, Math.abs(mean(ai.map(g => +(g.winner === 'a'))) - .5) - cfg.balanceTolerance);
  return {
    length: mean(ai.map(length)),
    resolved: mean(ai.map(g => +(!!g.winner && g.endTime <= cfg.duskSeconds))),
    balance: 1 - off / (.5 - cfg.balanceTolerance),
    // a player who gives no orders must lose
    punishesIdle: beaten(idle),
    // full marks at the target: a mindless rush should usually lose, not always
    beatsRush: Math.min(1, beaten(rush) / cfg.beatsRushTarget),
  };
}

export function score(games, cfg) {
  const p = parts(games, cfg);
  return 100 * Object.entries(cfg.weights).reduce((s, [k, w]) => s + w * p[k], 0);
}

function rng(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A part 'fell' when it dropped by more than guardDrop and seed luck does
 *  not explain it. KEEP: better by more than seed luck and no part fell. REJECT: worse by
 *  more than seed luck, or a part fell. Otherwise INCONCLUSIVE. */
export function compare(base, cand, cfg, rounds = 2000) {
  const key = g => `${g.mode}:${g.seed}`;
  const byKey = new Map(cand.map(g => [key(g), g]));
  const pairs = base.map(g => [g, byKey.get(key(g))]);
  if (base.length !== cand.length || pairs.some(p => !p[1])) throw new Error('eval: both versions must play the same seeds');
  const groups = ['ai', 'idle-a', 'idle-b', 'rush-a', 'rush-b'].map(m => pairs.filter(p => p[0].mode === m)).filter(g => g.length);
  const names = Object.keys(cfg.weights), rand = rng(1), diffs = [], partDiffs = names.map(() => []);
  for (let i = 0; i < rounds; i++) {
    const draw = groups.flatMap(g => g.map(() => g[Math.floor(rand() * g.length)]));
    const b = parts(draw.map(p => p[0]), cfg), c = parts(draw.map(p => p[1]), cfg);
    diffs.push(100 * names.reduce((s, k) => s + cfg.weights[k] * (c[k] - b[k]), 0));
    names.forEach((k, j) => partDiffs[j].push(c[k] - b[k]));
  }
  diffs.sort((a, b) => a - b);
  const low = diffs[Math.floor(rounds * .05)], high = diffs[Math.floor(rounds * .95)];
  const pb = parts(base, cfg), pc = parts(cand, cfg);
  const fell = names.filter((k, j) => pc[k] < pb[k] - cfg.guardDrop
    && partDiffs[j].sort((a, b) => a - b)[Math.floor(rounds * .95)] < 0);
  const verdict = fell.length || high < 0 ? 'REJECT' : low > 0 ? 'KEEP' : 'INCONCLUSIVE';
  return { verdict, base: score(base, cfg), candidate: score(cand, cfg), low, high, fell, parts: { base: pb, candidate: pc } };
}
