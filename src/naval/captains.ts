// captains.ts - who decides the courses: captains hunting for a shot,
// ships keeping the line, the enemy admiral, and steering round land.
import { ARC, DEG } from './data.ts';
import {
  afloat, board, boardTarget, clamp, crosses, dist, enemiesOf, fighters, hitChance, isFleet, isFree, rakeOf, windFactor, wrap,
  type Battle, type Line, type Minds, type Order, type Ship,
} from './battle.ts';
import { keepLine, steady } from './lines.ts';

/**
 * A captain on his own looks 11 seconds ahead along a spread of courses and
 * keeps the one that brings his guns to bear and keeps theirs off him.
 */
function hunt(b: Battle, o: Ship): void {
  const foes = enemiesOf(b, o).sort((p, q) => dist(o, p) - dist(o, q)).slice(0, 5);
  if (!foes.length) return;
  // Enemy captains judge worse, and notice shoals later.
  const error = o.team ? 22 : 14, shoalSight = 4;
  const others = b.ships.filter(f => f !== o && f.state !== 'sunk');
  let top = -Infinity, best: Order = o.order;
  for (let a = -150; a <= 150; a += 25) for (const sail of [1, .5]) {
    const want = wrap(o.h + a * DEG);
    let x = o.x, z = o.z, h = o.h, score = 0;
    for (let t = 1; t <= 11; t++) {
      const v = Math.max(o.c.oars * sail, o.c.speed * sail * (.35 + .65 * o.sail) * windFactor(b.windTo, h)), w = 1 / (1 + t * .09);
      h = wrap(h + clamp(wrap(want - h), -o.c.turn * DEG, o.c.turn * DEG) * (.45 + .55 * sail));
      x += Math.sin(h) * v; z += Math.cos(h) * v;
      let near = 500;
      for (const e of foes) {
        const dx = e.x + Math.sin(e.h) * e.v * t - x, dz = e.z + Math.cos(e.h) * e.v * t - z, d = Math.hypot(dx, dz);
        near = Math.min(near, d);
        if (d > 215) continue;
        const dir = Math.atan2(dx, dz), rel = wrap(dir - h), back = wrap(dir + Math.PI - e.h);
        if (Math.abs(Math.abs(rel) - Math.PI / 2) < ARC && o.load[rel > 0 ? 0 : 1] + t / o.c.reload >= 1)
          score += w * o.c.guns * o.c.weight * hitChance(d, o.c.range) * (rakeOf(dir, e.h) ? 2.4 : 1);
        if (Math.abs(Math.abs(back) - Math.PI / 2) < ARC)
          score -= .6 * w * e.c.guns * e.c.weight * hitChance(d, e.c.range) * (rakeOf(dir + Math.PI, h) ? 2.4 : 1);
      }
      score -= Math.abs(near - 95) * .045 * w;
      for (const c of b.map.islands) if (Math.hypot(x - c.x, z - c.z) < c.r + 16) score -= 60;
      if (o.c.deep && t < shoalSight) for (const c of b.map.shoals) if (Math.hypot(x - c.x, z - c.z) < c.r + 4) score -= 45;
      for (const f of others)
        if (Math.hypot(x - f.x - Math.sin(f.h) * f.v * t, z - f.z - Math.cos(f.h) * f.v * t) < 26) score -= 14;
      score -= Math.max(0, Math.hypot(x, z) - b.map.bound + 60) * .4;
    }
    score += b.rnd() * error;
    if (score > top) { top = score; best = { k: 'head', h: want, sail }; }
  }
  o.order = best;
  const prey = boardTarget(b, o);
  if (prey && fighters(o) > fighters(prey) * 1.5 && b.rnd() < .25) board(b, o);
}

/** The enemy admiral sails in line until close, then lets his captains loose. */
function admiral(b: Battle, l: Line): void {
  const line = steady(b, l), foes = b.ships.filter(e => e.team !== l.team && afloat(e));
  if (!line.length || !foes.length) return;
  let d = Infinity, e = foes[0];
  for (const o of line) for (const q of foes) if (dist(o, q) < d) { d = dist(o, q); e = q; }
  l.free = !isFleet(b) || d < (l.free ? 330 : 235);
  // Aim for the side the wind comes from, slow enough for the line to follow.
  if (!l.free) line[0].order = { k: 'go', x: e.x - Math.sin(b.windTo) * 95, z: e.z - Math.cos(b.windTo) * 95, pace: Math.min(...line.map(o => o.c.speed)) * .85 };
}

/** Turn aside from land, shoals and other ships on the way to `want`. */
function steer(b: Battle, o: Ship, want: number, len: number): number {
  const reach = Math.min(len, 85), avoid = b.map.islands.map(c => ({ x: c.x, z: c.z, r: c.r + 15 }));
  const q = o.order;
  // Ordered onto a shoal, a captain obeys.
  const intoShoal = q.k === 'go' && b.map.shoals.some(c => dist(c, q) < c.r);
  if (o.c.deep && !intoShoal) for (const c of b.map.shoals) avoid.push({ x: c.x, z: c.z, r: c.r + 5 });
  for (const f of b.ships) {
    if (f === o || f.state === 'sunk') continue;
    if (f.team !== o.team && len < 60) continue; // closing to board
    if (f.line === o.line && !isFree(b, o) && afloat(f)) continue; // own line
    avoid.push({ x: f.x, z: f.z, r: 20 });
  }
  const clear = (h: number) => !avoid.some(c => dist(o, c) > c.r
    && crosses(o.x, o.z, o.x + Math.sin(h) * reach, o.z + Math.cos(h) * reach, c, 0));
  if (clear(want)) return want;
  for (let a = 12; a < 170; a += 12) {
    const l = want + a * DEG, r = want - a * DEG, okL = clear(l), okR = clear(r);
    if (okL && okR) return Math.abs(wrap(l - o.h)) < Math.abs(wrap(r - o.h)) ? l : r;
    if (okL) return l;
    if (okR) return r;
  }
  return want;
}

/** `auto` also gives team 0 an admiral, for simulated battles. */
export function createMinds(auto = false): Minds {
  return {
    steer,
    think(b, dt) {
      for (const l of b.lines) {
        if ((l.team || auto) && (l.think -= dt) <= 0) { l.think = 1.4; admiral(b, l); }
        if (!l.free && !l.posted && l.form === 'astern') keepLine(b, l);
      }
      for (const o of b.ships) {
        if (!afloat(o) || o.boarding !== null || !isFree(b, o) || (o.think -= dt) > 0) continue;
        o.think = 2.4 + b.rnd() * .4;
        hunt(b, o);
      }
    },
  };
}
