// battle.ts - sea battle rules. No drawing and no DOM, so tests and
// simulated battles run it directly. All chance comes from the seed.
import {
  ARC, BATTLES, CLASS, DEG, RAKE_COS, SHOT,
  type BattleDef, type BattleId, type Circle, type ClassDef, type SeaMap, type ShipClass, type ShotKind, type Team,
} from './data.ts';

export type Side = 0 | 1; // 0 port, 1 starboard
export type Rake = '' | 'bow' | 'stern';
export type Order =
  | { k: 'stop' }
  | { k: 'go'; x: number; z: number }
  | { k: 'head'; h: number; sail: number }
  /** Keeping station astern of the ship ahead. */
  | { k: 'line'; h: number; sail: number; len: number };

export interface Ship {
  id: number; team: Team; cls: ShipClass; c: ClassDef; battery: boolean;
  squadron: number;
  /** Taken out of its squadron's line by the player. */
  solo: boolean;
  /** A solo ship whose captain chooses his own course. */
  free: boolean;
  x: number; z: number; h: number; v: number; heel: number;
  /** 1 = untouched, 0 = gone. */
  hull: number; sail: number; crew: number;
  /** Reload progress for each side, 1 = ready. */
  load: [number, number];
  shot: ShotKind; hold: boolean; focus: number | null;
  order: Order;
  /** Player's sail setting, half or full. */
  set: number;
  state: 'ok' | 'struck' | 'sunk';
  /** Seconds left aground, then seconds backing off. */
  aground: number; refloat: number;
  boarding: number | null;
  think: number; aim: number;
}
export interface Squadron { name: string; free: boolean; ids: number[]; think: number }
export type SeaEvent =
  | { k: 'fire'; from: number; to: number; side: Side; guns: number; d: number; rake: Rake; p: number }
  | { k: 'ground' | 'strike' | 'sink' | 'explode' | 'silence'; id: number }
  | { k: 'board'; from: number; to: number };
export interface TeamStats { broadsides: number; rakes: number; damage: number; rakeDamage: number }
interface Ball { at: number; from: number; to: number; hit: boolean; kind: ShotKind; rake: Rake }

export interface Battle {
  id: BattleId; def: BattleDef; map: SeaMap;
  phase: 'deploy' | 'fight' | 'over';
  t: number; rnd: () => number;
  /** Direction the wind blows towards. */
  windTo: number;
  ships: Ship[]; squadrons: [Squadron[], Squadron[]];
  balls: Ball[]; events: SeaEvent[]; stats: [TeamStats, TeamStats];
  startGuns: [number, number];
  /** Share of each fleet's guns still fighting. */
  power: [number, number];
  result: { win: Team | -1; broke: boolean } | null;
}

export const wrap = (a: number): number => {
  const r = (a + Math.PI) % (Math.PI * 2);
  return r < 0 ? r + Math.PI : r - Math.PI;
};
export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const dist = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(b.x - a.x, b.z - a.z);
export const bearing = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.atan2(b.x - a.x, b.z - a.z);
export const afloat = (o: Ship): boolean => o.state === 'ok';

/** mulberry32, as used elsewhere for seeded battles. */
function seeded(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Speed by angle off the wind, 0 = pointing straight into it. Never zero, so nobody is stuck. */
const WIND_CURVE: [number, number][] = [[0, .28], [35, .36], [60, .72], [90, .95], [125, 1], [180, .84]];
export function windFactor(windTo: number, heading: number): number {
  const off = Math.abs(wrap(heading - windTo - Math.PI)) / DEG;
  for (let i = 1; i < WIND_CURVE.length; i++) {
    const [a, b] = WIND_CURVE[i - 1], [c, d] = WIND_CURVE[i];
    if (off <= c) return b + (d - b) * (off - a) / (c - a);
  }
  return WIND_CURVE[WIND_CURVE.length - 1][1];
}

/** Does the segment a-b pass within `pad` of the circle? */
export function crosses(ax: number, az: number, bx: number, bz: number, c: Circle, pad: number): boolean {
  const dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz || 1;
  const t = clamp(((c.x - ax) * dx + (c.z - az) * dz) / l, 0, 1);
  const x = ax + dx * t - c.x, z = az + dz * t - c.z, r = c.r + pad;
  return x * x + z * z < r * r;
}

export const hitChance = (d: number, range: number): number => (d > range ? 0 : .86 - .6 * (d / range));
/** A shot running along a ship's length rakes it, worst through the stern. */
export function rakeOf(shotDir: number, heading: number): Rake {
  const c = Math.cos(shotDir - heading);
  return c > RAKE_COS ? 'stern' : c < -RAKE_COS ? 'bow' : '';
}
/** Is the bearing inside that side's broadside arc? */
export const bears = (relative: number, side: Side): boolean =>
  Math.abs(wrap(relative - (side ? -1 : 1) * Math.PI / 2)) < ARC;

export const enemiesOf = (b: Battle, o: Ship): Ship[] => b.ships.filter(e => e.team !== o.team && afloat(e));
export const gunsLeft = (b: Battle, team: Team): number =>
  b.ships.reduce((n, o) => n + (o.team === team && !o.battery && afloat(o) ? o.c.guns : 0), 0);
export const isFree = (b: Battle, o: Ship): boolean => (o.solo ? o.free : !!b.squadrons[o.team][o.squadron]?.free);
export const isFleet = (b: Battle): boolean => b.def.fleet.some(s => s.ships.length > 1);

export function createBattle(id: BattleId, seed: number): Battle {
  const def = BATTLES[id], rnd = seeded(seed);
  const stat = (): TeamStats => ({ broadsides: 0, rakes: 0, damage: 0, rakeDamage: 0 });
  const b: Battle = {
    id, def, map: def.map, phase: 'deploy', t: 0, rnd,
    windTo: (rnd() < .5 ? 1 : -1) * (70 + rnd() * 40) * DEG,
    ships: [], squadrons: [[], []], balls: [], events: [], stats: [stat(), stat()],
    startGuns: [0, 0], power: [1, 1], result: null,
  };
  const add = (team: Team, cls: ShipClass, squadron: number): Ship => {
    const o: Ship = {
      id: b.ships.length, team, cls, c: CLASS[cls], battery: cls === 'battery', squadron, solo: false, free: false,
      x: 0, z: 0, h: team ? Math.PI : 0, v: 0, heel: 0, hull: 1, sail: 1, crew: 1, load: [1, 1],
      shot: 'ball', hold: false, focus: null, order: { k: 'stop' }, set: 1, state: 'ok',
      aground: 0, refloat: 0, boarding: null, think: rnd(), aim: rnd() * .2,
    };
    b.ships.push(o);
    return o;
  };
  for (const team of [0, 1] as Team[]) def.fleet.forEach((s, q) => {
    b.squadrons[team].push({ name: s.name, free: false, ids: s.ships.map(c => add(team, c, q).id), think: rnd() });
  });
  if (def.map.battery) Object.assign(add(1, 'battery', -1), def.map.battery);
  b.startGuns = [gunsLeft(b, 0), gunsLeft(b, 1)];
  return b;
}

// ---------------------------------------------------------------- guns

/** Island in the way. A battery fires over its own shore. */
function landBetween(b: Battle, from: Ship, to: Ship): boolean {
  const own = (o: Ship, c: Circle) => o.battery && dist(o, c) < c.r + 8;
  return b.map.islands.some(c => !own(from, c) && !own(to, c) && crosses(from.x, from.z, to.x, to.z, c, -6));
}

/** How good a shot is there at `e` from this side: 0 = none. */
export function shotValue(b: Battle, o: Ship, side: Side, e: Ship): number {
  const d = dist(o, e);
  if (d > o.c.range * SHOT[o.shot].range) return 0;
  const dir = bearing(o, e);
  if (!o.battery && !bears(dir - o.h, side)) return 0;
  if (landBetween(b, o, e)) return 0;
  // Friends in the line of fire. A battery stands high enough to clear them.
  if (!o.battery && b.ships.some(f => f !== o && f.team === o.team && !f.battery && afloat(f)
    && crosses(o.x, o.z, e.x, e.z, { x: f.x, z: f.z, r: 9 }, 0))) return 0;
  return hitChance(d, o.c.range) * (e.battery ? .3 : rakeOf(dir, e.h) ? 2.4 : 1);
}

export function pickTarget(b: Battle, o: Ship, side: Side): Ship | null {
  let best: Ship | null = null, top = 0;
  for (const e of enemiesOf(b, o)) {
    let v = shotValue(b, o, side, e);
    if (v && e.id === o.focus) v += 9;
    if (v > top) { top = v; best = e; }
  }
  return best;
}

export function fire(b: Battle, o: Ship, side: Side): boolean {
  if (b.phase !== 'fight' || !afloat(o) || o.load[side] < 1 || o.boarding !== null) return false;
  const e = pickTarget(b, o, side);
  if (!e) return false;
  const d = dist(o, e), rake: Rake = e.battery ? '' : rakeOf(bearing(o, e), e.h), p = hitChance(d, o.c.range);
  const guns = Math.max(3, Math.round(o.c.guns * (.45 + .55 * o.crew)));
  o.load[side] = 0;
  b.stats[o.team].broadsides++;
  if (rake) b.stats[o.team].rakes++;
  for (let i = 0; i < guns; i++)
    b.balls.push({ at: b.t + .055 * i + d / 150, from: o.id, to: e.id, hit: b.rnd() < p, kind: o.shot, rake });
  b.events.push({ k: 'fire', from: o.id, to: e.id, side, guns, d, rake, p });
  return true;
}

function strike(b: Battle, o: Ship): void {
  o.crew = Math.max(.05, o.crew);
  letGo(b, o);
  o.state = 'struck';
  b.events.push({ k: 'strike', id: o.id });
}

function hurt(b: Battle, e: Ship, hull: number, sail: number, crew: number): void {
  if (!afloat(e)) return;
  e.hull = Math.max(0, e.hull - hull / e.c.hull);
  if (e.battery) {
    if (!e.hull) { e.state = 'struck'; b.events.push({ k: 'silence', id: e.id }); }
    return;
  }
  e.sail = Math.max(.05, e.sail - sail / 100);
  e.crew -= crew / e.c.crew;
  if (!e.hull) {
    e.state = 'sunk';
    letGo(b, e);
    const magazine = b.rnd() < .3;
    b.events.push({ k: magazine ? 'explode' : 'sink', id: e.id });
    if (magazine) for (const o of b.ships) {
      const d = dist(o, e);
      if (o !== e && !o.battery && d < 75) hurt(b, o, 170 * (1 - d / 90), 18, 45);
    }
  } else if (e.crew < .24 || (e.hull < .2 && b.rnd() < .03)) strike(b, e);
}

function landBalls(b: Battle): void {
  const due = b.balls.filter(q => q.at <= b.t);
  if (!due.length) return;
  b.balls = b.balls.filter(q => q.at > b.t);
  for (const q of due) {
    const e = b.ships[q.to];
    if (!q.hit || !afloat(e)) continue;
    const k = SHOT[q.kind], m = q.rake === 'stern' ? 2.6 : q.rake === 'bow' ? 1.9 : 1, scale = b.def.damage;
    const hull = k.hull * (.8 + b.rnd() * .4) * m * scale, st = b.stats[b.ships[q.from].team];
    st.damage += hull;
    if (q.rake) st.rakeDamage += hull;
    hurt(b, e, hull, k.sail * (q.rake ? 1.3 : 1) * scale, k.crew * m * scale);
  }
}

// ---------------------------------------------------------------- boarding

function letGo(b: Battle, o: Ship): void {
  if (o.boarding === null) return;
  b.ships[o.boarding].boarding = null;
  o.boarding = null;
}
export function boardTarget(b: Battle, o: Ship): Ship | null {
  if (b.phase !== 'fight' || !afloat(o) || o.boarding !== null || o.aground > 0) return null;
  let best: Ship | null = null, near = 46;
  for (const e of enemiesOf(b, o)) {
    const d = dist(o, e);
    if (d < near && !e.battery && e.boarding === null) { near = d; best = e; }
  }
  return best;
}
export function board(b: Battle, o: Ship): boolean {
  const e = boardTarget(b, o);
  if (!e) return false;
  o.boarding = e.id; e.boarding = o.id;
  b.events.push({ k: 'board', from: o.id, to: e.id });
  return true;
}
/** Both crews wear each other down until one ship gives in. */
function boardingFight(b: Battle, o: Ship, dt: number): void {
  const e = b.ships[o.boarding!];
  o.v *= 1 - 2 * dt;
  if (o.id > e.id) return; // each pair fights once
  const mine = o.crew * o.c.crew, theirs = e.crew * e.c.crew, k = .075 * dt;
  o.crew -= k * theirs / o.c.crew * (.7 + b.rnd() * .6);
  e.crew -= k * mine / e.c.crew * (.7 + b.rnd() * .6);
  const d = dist(o, e);
  if (d > 20) {
    const p = (d - 20) * dt * .5 / d, dx = (e.x - o.x) * p, dz = (e.z - o.z) * p;
    o.x += dx; o.z += dz; e.x -= dx; e.z -= dz;
  }
  const weaker = mine < theirs ? o : e;
  if (weaker.crew < .24) strike(b, weaker);
}

// ---------------------------------------------------------------- one tick

/** What decides courses: the captains module, passed in so rules stay free of it. */
export interface Minds {
  think(b: Battle, dt: number): void;
  steer(b: Battle, o: Ship, want: number, len: number): number;
}

function sailShip(b: Battle, o: Ship, minds: Minds, dt: number): void {
  if (o.aground > 0) {
    o.aground -= dt; o.v = 0;
    if (o.aground <= 0) o.refloat = 7;
    return;
  }
  let want = o.h, sail = 0, len = 200;
  const q = o.order;
  if (q.k === 'go') {
    len = Math.hypot(q.x - o.x, q.z - o.z);
    want = Math.atan2(q.x - o.x, q.z - o.z);
    // A leader keeps a little in hand so his line can stay with him.
    sail = o.set * (!o.solo && b.squadrons[o.team][o.squadron].ids.length > 1 ? .82 : 1);
    if (len < 16) o.order = { k: 'stop' };
  } else if (q.k === 'head') { want = q.h; sail = q.sail; }
  else if (q.k === 'line') { want = q.h; sail = q.sail; len = Math.min(85, q.len + 20); }
  if (Math.hypot(o.x, o.z) > b.map.bound) want = Math.atan2(-o.x, -o.z);
  if (q.k !== 'stop') want = minds.steer(b, o, want, len);

  const top = o.c.speed * sail * (.35 + .65 * o.sail) * windFactor(b.windTo, o.h);
  o.v += (top - o.v) * (1 - Math.exp(-dt * (top < o.v ? .35 : .5)));
  const rate = o.c.turn * DEG * (.45 + .55 * clamp(o.v / (o.c.speed * .6), 0, 1)) * dt;
  const turn = clamp(wrap(want - o.h), -rate, rate);
  o.h = wrap(o.h + turn);
  o.heel += ((turn / dt) * .55 - o.heel) * dt * 1.5;

  if (o.refloat > 0) { // pushed back off the shoal
    o.refloat -= dt;
    for (const c of b.map.shoals) {
      const d = dist(c, o) || 1;
      if (d >= c.r + 6) continue;
      o.x += (o.x - c.x) / d * 9 * dt; o.z += (o.z - c.z) / d * 9 * dt;
      o.refloat = Math.max(o.refloat, .5);
    }
    return;
  }
  o.x += Math.sin(o.h) * o.v * dt; o.z += Math.cos(o.h) * o.v * dt;
  if (o.c.deep && b.map.shoals.some(c => dist(c, o) < c.r - 3)) {
    o.aground = 16;
    b.events.push({ k: 'ground', id: o.id });
  }
}

function keepApart(b: Battle): void {
  for (const o of b.ships) {
    if (o.battery || o.state === 'sunk') continue;
    for (const c of b.map.islands) {
      const d = dist(c, o) || 1, r = c.r + 9;
      if (d < r) { o.x = c.x + (o.x - c.x) / d * r; o.z = c.z + (o.z - c.z) / d * r; o.v *= .96; }
    }
  }
  const hulls = b.ships.filter(o => !o.battery && o.state !== 'sunk');
  for (let i = 0; i < hulls.length; i++) for (let j = i + 1; j < hulls.length; j++) {
    const p = hulls[i], q = hulls[j], d = dist(p, q) || 1;
    if (d >= 19 || p.boarding === q.id) continue;
    const k = (19 - d) / 2 / d, dx = (q.x - p.x) * k, dz = (q.z - p.z) * k;
    p.x -= dx; p.z -= dz; q.x += dx; q.z += dz;
  }
}

function judge(b: Battle): void {
  const left: [number, number] = [gunsLeft(b, 0), gunsLeft(b, 1)];
  b.power = [left[0] / b.startGuns[0], left[1] / b.startGuns[1]];
  if (!left[0] || !left[1]) b.result = { win: left[0] ? 0 : left[1] ? 1 : -1, broke: false };
  else if (isFleet(b)) for (const t of [0, 1] as Team[])
    // A badly beaten fleet gives up, so nobody has to chase the last sloop.
    if (b.power[t] < .36 && left[t] < left[t ? 0 : 1] * .62) b.result = { win: t ? 0 : 1, broke: true };
  if (b.result) b.phase = 'over';
}

export function stepBattle(b: Battle, minds: Minds, dt: number): void {
  if (b.phase !== 'fight') return;
  b.t += dt;
  minds.think(b, dt);
  for (const o of b.ships) {
    if (o.state === 'sunk') continue;
    if (o.state === 'struck') { // drifts to a stop
      o.v *= 1 - .4 * dt;
      o.x += Math.sin(o.h) * o.v * dt; o.z += Math.cos(o.h) * o.v * dt;
      continue;
    }
    const reload = o.c.reload * (o.team ? b.def.enemyReload : 1) * (1.6 - .6 * o.crew);
    o.load[0] = Math.min(1, o.load[0] + dt / reload);
    o.load[1] = Math.min(1, o.load[1] + dt / reload);
    if (o.boarding !== null) { boardingFight(b, o, dt); continue; }
    if (!o.battery) sailShip(b, o, minds, dt);
    if (!o.hold && (o.aim -= dt) <= 0) {
      o.aim = .15;
      fire(b, o, 0);
      if (!o.battery) fire(b, o, 1);
    }
  }
  keepApart(b);
  landBalls(b);
  judge(b);
}
