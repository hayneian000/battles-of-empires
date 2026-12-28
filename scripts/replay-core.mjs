// Battle recorder + replayer over the existing window.__game API
// (docs/REPLAY.md). Pure: no Node imports, no game imports, so it works on
// any object with the __game API, headless or a real browser page.
//
// A battle is a function of its setup and of which orders land on which
// fixed 1/20s tick. A recording stores exactly that; a replay repeats it and
// compares everything the battle produced.

export const FORMAT = 'boe-replay';
export const VERSION = 1;
export const TICK = 1 / 20; // contracts/timestep.ts FIXED_DT
export const CHECKPOINT_TICKS = 200; // 10 sim-seconds
export const BATTLES = ['posada', 'targoviste', 'calugareni', 'plevna',
  'agincourt', 'custom', 'test', 'siege'];
export const ORDER_TYPES = ['move', 'attack', 'formation', 'shot', 'button'];

const DENSITIES = [1, 1.5, 2];
const oneOf = (v, list, what, errors) => {
  if (!list.includes(v)) errors.push(`${what} must be one of ${list.join(', ')} (got ${JSON.stringify(v)})`);
};
const ids = v => Array.isArray(v) && v.length > 0 && v.every(Number.isInteger);

/** All problems with a replay file, in words. Empty = usable. */
export function validateReplay(r) {
  const e = [];
  if (r?.format !== FORMAT) return [`not a ${FORMAT} file`];
  if (r.version !== VERSION) e.push(`version ${r.version} is not supported (this harness reads ${VERSION})`);
  const b = r.battle ?? {};
  oneOf(b.id, BATTLES, 'battle.id', e);
  oneOf(b.side, ['a', 'b', 'ai'], 'battle.side', e);
  if (!Number.isInteger(b.seed) || b.seed < 0 || b.seed > 0xffffffff) e.push('battle.seed must be a 32-bit unsigned integer');
  oneOf(b.difficulty, ['easy', 'normal', 'hard'], 'battle.difficulty', e);
  oneOf(b.density, DENSITIES, 'battle.density', e);
  oneOf(b.quality, ['high', 'low'], 'battle.quality', e);
  if (!Number.isInteger(b.battleNumber) || b.battleNumber < 1) e.push('battle.battleNumber must be 1 or more');
  if (!Number.isInteger(r.endTick) || r.endTick < 1) e.push('endTick must be a positive integer');
  if (!Array.isArray(r.orders)) return [...e, 'orders must be a list'];
  if (b.side === 'ai' && r.orders.length) e.push('an AI vs AI battle takes no player orders');
  let last = 0;
  r.orders.forEach((o, i) => {
    const at = `orders[${i}]`;
    if (!Number.isInteger(o.tick) || o.tick < 0 || o.tick >= r.endTick) e.push(`${at}.tick must be inside the battle (0 to endTick)`);
    else { if (o.tick < last) e.push(`${at} is out of time order`); last = o.tick; }
    oneOf(o.type, ORDER_TYPES, `${at}.type`, e);
    if (!ids(o.units)) e.push(`${at}.units must list unit ids`);
    if ((o.type === 'move' || o.type === 'attack') && !(Number.isFinite(o.x) && Number.isFinite(o.z))) e.push(`${at} needs x and z`);
    if (o.type === 'attack' && !Number.isInteger(o.target)) e.push(`${at} needs a target unit id`);
    if (o.type === 'formation' && !o.formation) e.push(`${at} needs a formation`);
    if (o.type === 'shot') oneOf(o.shot, ['round', 'canister'], `${at}.shot`, e);
    if (o.type === 'button' && !o.action) e.push(`${at} needs an action`);
    for (const k of ['facing', 'width', 'direct']) if (o[k] !== undefined)
      e.push(`${at}.${k} is reserved: window.__game.orderMove takes only x and z, so it cannot be replayed yet (docs/REPLAY.md, missing hooks)`);
  });
  return e;
}

/** Hash of this JS engine's Math results. V8 releases and Safari round the
 *  last digit of sin/exp/atan differently, and a battle amplifies that, so
 *  exact replay needs the engine family the recording was made on. */
export function engineFingerprint() {
  const dv = new DataView(new ArrayBuffer(8));
  let h = 0x811c9dc5, s = 1;
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296 * 6 - 3; };
  for (let i = 0; i < 4000; i++) {
    const a = rnd(), b = rnd();
    for (const v of [Math.sin(a), Math.cos(a), Math.atan(a), Math.atan2(a, b),
      Math.exp(a), Math.log(Math.abs(a) + 1e-3), Math.pow(Math.abs(a), b), Math.hypot(a, b)]) {
      dv.setFloat64(0, v);
      h = Math.imul(h ^ dv.getUint32(0), 0x01000193);
      h = Math.imul(h ^ dv.getUint32(4), 0x01000193);
    }
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export const tickOf = game => Math.round(game.stateHash().battleTime / TICK);

const seconds = tick => +(tick * TICK).toFixed(2);

export async function startFromSetup(game, b) {
  game.setMenScale(b.density);
  const start = () => {
    // 'test' (Field Battle) is the standard custom map: startObserver knows
    // the id, startScenario does not and would load another battle.
    const id = b.id === 'test' ? 'custom' : b.id;
    return game.startScenario(id, b.side, b.seed, b.difficulty);
  };
  // Smoke wind comes from how many battles the page has started, not from
  // the seed, so the nth battle on a page needs n-1 starts before it.
  for (let i = 1; i < b.battleNumber; i++) await start();
  const st = await start();
  if (st.scenario !== (b.id === 'test' ? 'custom' : b.id)) throw new Error(`asked for ${b.id}, game started ${st.scenario}`);
  if (st.seed !== b.seed) throw new Error(`asked for seed ${b.seed}, game used ${st.seed}`);
  if (st.aiVsAi !== (b.side === 'ai') || (!st.aiVsAi && st.playerSide !== b.side)) throw new Error('game started with the wrong side');
  return st;
}

function select(game, wanted) {
  const st = game.getState();
  // selectUnits takes positions in the living player roster, which shift as
  // units die; files store stable unit ids.
  const mine = st.units.filter(u => u.side === st.playerSide && u.state !== 'destroyed');
  const idx = wanted.map(id => mine.findIndex(u => u.id === id));
  const gone = wanted.filter((_, i) => idx[i] < 0);
  if (gone.length) throw new Error(`unit ${gone.join(', ')} is not a living player unit`);
  game.selectUnits(idx);
}

/** Issue one order through window.__game. Throws if it did not land. */
export function issue(game, o) {
  select(game, o.units);
  if (o.type === 'move' || o.type === 'attack') game.orderMove(o.x, o.z);
  else if (o.type === 'formation') game.orderButton(`form:${o.formation}`);
  else if (o.type === 'shot') game.orderButton('ammo');
  else game.orderButton(o.action);
  const orders = o.units.map(id => game.unitTrace(id));
  if (o.type === 'attack' && !orders.some(u => u.target?.id === o.target && ['attack', 'melee'].includes(u.order)))
    throw new Error(`attack on unit ${o.target} did not land (unit ${o.units[0]} has order '${orders[0].order}', target ${orders[0].target?.id ?? 'none'})`);
  if (o.type === 'move' && orders.some(u => ['attack', 'melee'].includes(u.order)))
    throw new Error('move turned into an attack: the point is on a visible enemy');
  if (o.type === 'formation') {
    // formationInfo carries no id but lists living units in getState order
    const living = game.getState().units.filter(u => u.state !== 'destroyed');
    const rows = game.formationInfo();
    for (const id of o.units) if (rows[living.findIndex(u => u.id === id)].formation !== o.formation)
      throw new Error(`unit ${id} did not form ${o.formation}`);
  }
}

/** Fast-forward driver: the game's own fixed-step sim, no frames. */
export function simDriver(game) {
  return { name: 'simulate', advance(from, to) {
    // half a tick of slack: seconds/FIXED_DT is floored inside the game
    game.simulateSampled((to - from + .5) * TICK, 1e9, { quiet: true });
  } };
}

/** Live-loop driver: the real main.ts frame loop at a given fps and speed.
 *  The last frame before a stop is shortened so orders land on their tick,
 *  as a real order does between two frames. */
export function frameDriver(game, frame, fps, speed) {
  let now = 5000, bank = 0, primed = false;
  const drv = { name: `${fps}fps ${speed}x`, frames: 0, advance(from, to) {
    game.setSimming(false);
    game.setSpeed(speed);
    if (!primed) { frame(now); primed = true; } // battle-start frame credits 0
    let tick = from;
    while (tick < to) {
      const dt = Math.min(1 / fps, ((to - tick) * TICK - bank + 1e-7) / speed);
      now += dt * 1000;
      frame(now);
      drv.frames++;
      const t = tickOf(game);
      bank = Math.max(0, bank + dt * speed - (t - tick) * TICK);
      if (t > to) throw new Error(`frame overshot tick ${to} (at ${t})`);
      tick = t;
      if (game.stateHash().winner) return;
    }
  } };
  return drv;
}

/** Everything a battle produced. `hash` covers the raw 64-bit position,
 *  facing, morale and speed of every unit and every man, so equal hashes
 *  mean identical, not just equal after rounding. */
export function snapshot(game, startUnits) {
  const st = game.getState(), h = game.stateHash();
  const initial = new Map(startUnits.map(u => [u.id, u.men]));
  const casualties = { a: 0, b: 0 };
  for (const u of st.units) casualties[u.side] += initial.get(u.id) - u.men;
  return {
    winner: h.winner, endTime: seconds(Math.round(h.battleTime / TICK)), casualties, hash: h.hash,
    units: st.units.map(u => {
      const t = game.unitTrace(u.id);
      return { id: u.id, name: u.name, side: u.side, men: u.men, morale: u.morale,
        state: u.state, x: t.x, z: t.z };
    }),
  };
}

/** Records a battle while it is driven. Get one from startRecording(). */
export class Recorder {
  constructor(game, battle, startUnits, driver) {
    Object.assign(this, { game, battle, startUnits, driver });
    this.tick = 0; this.orders = []; this.checkpoints = []; this.ended = false;
    this.expect = null; this.diverged = false;
    this.shots = new Map(); // unit id -> loaded shot; guns start on round shot
  }
  /** Run to a tick, or until the battle ends. */
  runTo(target) {
    while (this.tick < target && !this.ended && !this.diverged) {
      const stop = Math.min(target, (Math.floor(this.tick / CHECKPOINT_TICKS) + 1) * CHECKPOINT_TICKS);
      this.driver.advance(this.tick, stop);
      const h = this.game.stateHash(), t = Math.round(h.battleTime / TICK);
      if (t !== stop && !h.winner) throw new Error(`driver stopped at tick ${t}, wanted ${stop}`);
      this.tick = t;
      this.ended = !!h.winner;
      if (t % CHECKPOINT_TICKS === 0) {
        this.checkpoints.push({ tick: t, hash: h.hash });
        this.diverged = !!this.expect && this.expect[this.checkpoints.length - 1]?.hash !== h.hash;
      }
    }
    return this;
  }
  /** Issue an order now and write it down. */
  order(o) {
    if (this.ended) throw new Error(`the battle ended at tick ${this.tick}`);
    const e = { tick: this.tick, time: seconds(this.tick), ...o };
    if (o.type === 'attack' && o.x === undefined) {
      const t = this.game.unitTrace(o.target);
      if (!t) throw new Error(`no unit ${o.target}`);
      e.x = t.x; e.z = t.z;
    }
    if (o.type === 'shot') {
      // the game only has a toggle; make sure it toggles to what was asked
      if (o.units.some(id => (this.shots.get(id) ?? 'round') === o.shot)) throw new Error(`already loaded with ${o.shot}`);
    }
    issue(this.game, e);
    if (o.type === 'shot') for (const id of o.units) this.shots.set(id, o.shot);
    this.orders.push(e);
    return this;
  }
  finish(note = '', build = {}) {
    const replay = {
      format: FORMAT, version: VERSION, note, battle: this.battle,
      recordedOn: { game: build.fingerprint ?? null, engineMath: engineFingerprint() },
      endTick: this.tick, orders: this.orders, checkpoints: this.checkpoints,
      result: snapshot(this.game, this.startUnits),
    };
    const errors = validateReplay(replay);
    if (errors.length) throw new Error(`recording is not valid: ${errors.join('; ')}`);
    return replay;
  }
}

export function fullSetup(b) {
  return { id: b.id, side: b.side ?? 'a', seed: b.seed, difficulty: b.difficulty ?? 'normal',
    density: b.density ?? 1, quality: b.quality ?? 'high', battleNumber: b.battleNumber ?? 1 };
}

/** `game` must be a freshly booted page (battleNumber counts from there). */
export async function startRecording(game, setup, driver = simDriver(game)) {
  const battle = fullSetup(setup);
  const st = await startFromSetup(game, battle);
  return new Recorder(game, battle, st.units, driver);
}

/** Play a replay on a freshly booted page. Returns what happened.
 *  stopEarly: quit at the first checkpoint that differs (enough to prove a
 *  divergence; the result is then the state at that point). */
export async function playReplay(game, replay, driver = simDriver(game), { stopEarly = false } = {}) {
  const errors = validateReplay(replay);
  if (errors.length) throw new Error(`invalid replay:\n  ${errors.join('\n  ')}`);
  const st = await startFromSetup(game, replay.battle);
  const rec = new Recorder(game, replay.battle, st.units, driver);
  if (stopEarly) rec.expect = replay.checkpoints;
  const orderErrors = [];
  for (const o of replay.orders) {
    rec.runTo(o.tick);
    if (rec.diverged) break;
    if (rec.ended) { orderErrors.push(`${o.type} at ${seconds(o.tick)}s: the battle was already over`); continue; }
    try { issue(game, o); }
    catch (err) { orderErrors.push(`${o.type} at ${seconds(o.tick)}s: ${err.message}`); }
  }
  // Run past the recorded end if the battle has not finished: a replay that
  // fights on is a divergence, not a match. A recording that was cut off
  // before a winner stops on the same tick instead.
  rec.runTo(replay.result?.winner ? replay.endTick + CHECKPOINT_TICKS : replay.endTick);
  return { endTick: rec.tick, checkpoints: rec.checkpoints, orderErrors,
    result: snapshot(game, st.units) };
}

/** Differences between a recording and a run of it, in words. */
export function diffRuns(want, got) {
  const out = [...(got.orderErrors ?? [])];
  const say = (what, a, b) => { if (a !== b) out.push(`${what}: recorded ${a}, replayed ${b}`); };
  const n = Math.max(want.checkpoints.length, got.checkpoints.length);
  for (let i = 0; i < n; i++) {
    if (want.checkpoints[i]?.hash === got.checkpoints[i]?.hash
        && want.checkpoints[i]?.tick === got.checkpoints[i]?.tick) continue;
    out.push(`first divergence between ${seconds(i * CHECKPOINT_TICKS)}s and ${seconds((i + 1) * CHECKPOINT_TICKS)}s`);
    break;
  }
  const a = want.result, b = got.result;
  say('winner', a.winner, b.winner);
  say('end tick', want.endTick, got.endTick);
  say('casualties side a', a.casualties.a, b.casualties.a);
  say('casualties side b', a.casualties.b, b.casualties.b);
  say('final state hash', a.hash, b.hash);
  say('unit count', a.units.length, b.units.length);
  a.units.forEach((u, i) => {
    const v = b.units[i] ?? {};
    const bad = Object.keys(u).filter(k => u[k] !== v[k]);
    if (bad.length) out.push(`unit ${u.id} ${u.name}: ${bad.map(k => `${k} ${u[k]} -> ${v[k]}`).join(', ')}`);
  });
  return out;
}

/** JSON with one order, checkpoint and unit per line, so files read and
 *  diff like a log. */
export function formatReplay(r) {
  const row = v => JSON.stringify(v).replace(/([{,])"(\w+)":/g, (_m, c, k) => `${c === '{' ? '{ ' : ', '}"${k}": `).replace(/}$/, ' }');
  const list = (v, pad) => v.length ? `[\n${v.map(x => `${pad}  ${row(x)}`).join(',\n')}\n${pad}]` : '[]';
  const { units, ...head } = r.result;
  return `{
  "format": ${JSON.stringify(r.format)},
  "version": ${r.version},
  "note": ${JSON.stringify(r.note)},
  "battle": ${row(r.battle)},
  "recordedOn": ${row(r.recordedOn)},
  "endTick": ${r.endTick},
  "orders": ${list(r.orders, '  ')},
  "checkpoints": ${list(r.checkpoints, '  ')},
  "result": {
${Object.entries(head).map(([k, v]) => `    "${k}": ${v && typeof v === 'object' ? row(v) : JSON.stringify(v)},`).join('\n')}
    "units": ${list(units, '    ')}
  }
}
`;
}
