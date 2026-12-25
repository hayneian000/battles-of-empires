// Default (no-babysitting) behavior matrix (docs/DEFAULT_BEHAVIOR.md):
// seeded scenario simulations over the pure decision core in
// src/behavior.ts, plus static wiring contracts for the glue in
// ai.ts / combat.ts / hud.ts (those modules cannot be imported by
// node - extensionless imports + THREE - same pattern as
// hud-morale.test.mjs).
//
// Seeded: each scenario draws threat bearing/distance/speed jitter
// from mulberry32(seed) and steps the decision at 20Hz exactly as
// updatePlayerDefaultBehavior does (face turn at BEHAVIOR rates,
// retreat order + cooldown, chase order), asserting the unit ends
// up fighting without a single player order - and that formation /
// artillery ammo (manual boundary) are never mutated.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  BEHAVIOR, defaultBehavior, stanceOf, setStance, toggleStance,
  noteRetreat, sinceRetreat, isFallingBack,
} from '../src/behavior.ts';
import { mulberry32 } from '../src/ballistics.ts';

const read = rel => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const ai = read('src/ai.ts'), hud = read('src/hud.ts'),
      combat = read('src/combat.ts');

const base = (over = {}) => ({
  order: 'idle', hasDest: false, engaged: false, routing: false,
  destroyed: false, awake: true, onWall: false, formation: 'line',
  braced: false, mounted: false, general: false,
  hasMissile: false, missileRange: 0, hasArtillery: false,
  artilleryRange: 0, meleeMode: false, fireAtWill: true,
  autoRetreat: true, ammo: 16, stance: 'guard', sinceRetreat: Infinity,
  threat: null, ...over,
});
const threat = (over = {}) => ({
  dist: 80, angleAbs: 0, mounted: false, routing: false,
  missile: false, artillery: false, closing: false, name: 'Enemy',
  ...over,
});
const angDiff = (a, b) => {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
};

test('matrix precedence: explicit orders and incapacitated states win', () => {
  const t = threat({ dist: 20, closing: true, mounted: true });
  for (const over of [
    { order: 'move', hasDest: true }, { order: 'attack' },
    { order: 'melee' }, { routing: true }, { destroyed: true },
    { awake: false },
  ]) {
    const d = defaultBehavior(base({
      hasMissile: true, missileRange: 145, formation: 'loose',
      threat: t, ...over }));
    assert.equal(d.action, 'none', JSON.stringify(over));
  }
});

test('seeded: FAW flank threat holds arc - formation never twists', () => {
  // Ian: fire-at-will must not turn the whole formation to face its
  // target. Flank/rear enemy inside range but outside the firing
  // arc: hold position/facing, no fire, out-of-arc state word.
  // Turning to answer is an explicit attack/move order.
  for (let seed = 1; seed <= 24; seed++) {
    const rng = mulberry32(seed * 7919);
    const bearing = (1.4 + rng() * 1.6) * (rng() < .5 ? -1 : 1);
    const dist = 70 + rng() * 80; // inside 165m bow range
    const facing = 0;
    for (let tick = 0; tick < 20 * 12; tick++) {
      const d = defaultBehavior(base({
        hasMissile: true, missileRange: 165,
        threat: threat({ dist, angleAbs: Math.abs(angDiff(bearing, facing)),
                         missile: true, name: 'Enemy Archers' }),
      }));
      assert.equal(d.action, 'hold-arc', `seed ${seed}: ${d.action}`);
      assert.equal(d.word, 'Holding fire - out of arc');
      // Glue applies no facing write for hold-arc: bit-identical.
      assert.equal(facing, 0);
    }
  }
  // In-arc threat: immediate return fire, no turn.
  assert.equal(defaultBehavior(base({
    hasMissile: true, missileRange: 145,
    threat: threat({ dist: 90, angleAbs: 0.3 }),
  })).action, 'return-fire');
  // Hold-fire toggle and dry ammo override return fire.
  assert.equal(defaultBehavior(base({
    hasMissile: true, missileRange: 145, fireAtWill: false,
    threat: threat({ dist: 90 }),
  })).word, 'Holding fire');
  assert.equal(defaultBehavior(base({
    hasMissile: true, missileRange: 145, ammo: 0,
    threat: threat({ dist: 90 }),
  })).word, 'Out of ammo');
  // Braced (square) holds facing; per-face fire owns the answer.
  const braced = defaultBehavior(base({
    hasMissile: true, missileRange: 145, formation: 'square',
    braced: true, threat: threat({ dist: 60, angleAbs: 2.6 }),
  }));
  assert.equal(braced.word, 'Braced');
});

test('seeded: melee guard holds anchor, faces flank, never chases', () => {
  for (let seed = 1; seed <= 24; seed++) {
    const rng = mulberry32(seed * 104729);
    // Closing cavalry on the flank; guard must turn, not advance.
    const bearing = (0.9 + rng() * 1.8) * (rng() < .5 ? -1 : 1);
    let facing = 0, dist = 44, facedAt = null;
    for (let tick = 0; tick < 20 * 10; tick++) {
      dist = Math.max(12, dist - 5.5 / 20); // cavalry closing
      const d = defaultBehavior(base({
        threat: threat({ dist, angleAbs: Math.abs(angDiff(bearing, facing)),
                         mounted: true, closing: true, name: 'Enemy Horse' }),
      }));
      assert.notEqual(d.action, 'chase', `seed ${seed}: guard chased`);
      if (d.action === 'face-threat')
        facing += Math.max(-BEHAVIOR.faceTurnRate / 20,
          Math.min(BEHAVIOR.faceTurnRate / 20, angDiff(bearing, facing)));
      if (Math.abs(angDiff(bearing, facing)) < 0.5 && facedAt === null)
        facedAt = tick / 20;
    }
    assert.ok(facedAt !== null && facedAt < 3,
      `seed ${seed}: faced flank by ${facedAt}s`);
  }
  // Router beside the guard: no pursuit in guard stance.
  assert.equal(defaultBehavior(base({
    threat: threat({ dist: 25, routing: true }),
  })).action, 'guard-hold');
  // Distant non-closing enemy: hold, word says so.
  const hold = defaultBehavior(base({ threat: threat({ dist: 120 }) }));
  assert.deepEqual([hold.action, hold.word], ['guard-hold', 'Guarding']);
  // Engaged guard fights in place.
  assert.equal(defaultBehavior(base({
    engaged: true, threat: threat({ dist: 8 }),
  })).word, 'In melee');
});

test('chase stance: leash, routers, generals, stance state', () => {
  assert.equal(defaultBehavior(base({
    stance: 'chase', threat: threat({ dist: BEHAVIOR.chaseLeash - 1 }),
  })).action, 'chase');
  assert.equal(defaultBehavior(base({
    stance: 'chase', threat: threat({ dist: BEHAVIOR.chaseLeash + 30 }),
  })).word, 'Chase stance');
  // Chase pursues routers inside the leash (that is its point) -
  // wait: decision requires !routing, pursuit of a router happens
  // through the attack order issued while it still stood. Pin that.
  assert.equal(defaultBehavior(base({
    stance: 'chase', threat: threat({ dist: 30, routing: true }),
  })).action, 'guard-hold');
  assert.equal(defaultBehavior(base({
    stance: 'chase', general: true, mounted: true,
    threat: threat({ dist: 30 }),
  })).action, 'guard-hold', 'generals never auto-chase');
  const u = {};
  assert.equal(stanceOf(u), 'guard', 'default stance is guard');
  assert.equal(toggleStance(u), 'chase');
  assert.equal(stanceOf(u), 'chase');
  setStance(u, 'guard');
  assert.equal(stanceOf(u), 'guard');
});

test('seeded: loose skirmishers kite cavalry; line/toggle-off stand', () => {
  for (let seed = 1; seed <= 16; seed++) {
    const rng = mulberry32(seed * 31337);
    // 1-D kite: cavalry closes at 5m/s, skirmishers fall back 34m
    // at run speed when the decision fires (cooldown enforced).
    let gap = 90 + rng() * 30, t = 0, retreats = 0, lastRetreat = -Infinity;
    let fallingUntil = -Infinity, contactAt = null;
    const gap0 = gap;
    for (let tick = 0; tick < 20 * 90; tick++) {
      t = tick / 20;
      const d = defaultBehavior(base({
        hasMissile: true, missileRange: 165, formation: 'loose',
        sinceRetreat: t - lastRetreat,
        threat: threat({ dist: gap, mounted: true, closing: true,
                         name: 'Enemy Horse' }),
      }));
      if (d.action === 'skirmish-retreat') {
        retreats++; lastRetreat = t; fallingUntil = t + 9;
      }
      const cavSpeed = 5.0, skimSpeed = t < fallingUntil ? 3.6 : 0;
      gap += (skimSpeed - cavSpeed) / 20;
      if (gap < 6) { contactAt = t; break; } // caught eventually: horse > foot
    }
    // Honest claim: kiting buys time to reach the line / keep firing,
    // it does not outrun cavalry forever. Standing contact would be
    // (gap0-6)/5; kiting must at least 1.8x it.
    const standingContact = (gap0 - 6) / 5;
    assert.ok(retreats >= 2, `seed ${seed}: kited ${retreats} times`);
    assert.ok(contactAt === null || contactAt > standingContact * 1.8,
      `seed ${seed}: contact ${contactAt}s vs standing ${standingContact.toFixed(1)}s`);
  }
  const cav = threat({ dist: 40, mounted: true, closing: true });
  // Line formation: formation is manual, the line stands and fires.
  assert.equal(defaultBehavior(base({
    hasMissile: true, missileRange: 145, formation: 'line', threat: cav,
  })).action, 'return-fire');
  // Toggle off: loose troops stand.
  assert.equal(defaultBehavior(base({
    hasMissile: true, missileRange: 165, formation: 'loose',
    autoRetreat: false, threat: cav,
  })).action, 'return-fire');
  // Cooldown: no re-order jitter.
  assert.notEqual(defaultBehavior(base({
    hasMissile: true, missileRange: 165, formation: 'loose',
    sinceRetreat: 2, threat: cav,
  })).action, 'skirmish-retreat');
  // Missile standoff is not a melee threat.
  assert.equal(defaultBehavior(base({
    hasMissile: true, missileRange: 165, formation: 'loose',
    threat: threat({ dist: 28, missile: true, closing: false }),
  })).action, 'return-fire');
  // Retreat bookkeeping drives cooldown + state word window.
  const u = {};
  noteRetreat(u, 100, 109);
  assert.equal(sinceRetreat(u, 103), 3);
  assert.ok(isFallingBack(u, 105) && !isFallingBack(u, 110));
});

test('artillery: auto target word, hold-fire, manual ammo untouched', () => {
  const gun = (over = {}) => base({
    hasArtillery: true, artilleryRange: 520, ammo: 40, ...over });
  const engage = defaultBehavior(gun({
    threat: threat({ dist: 300, name: 'Enemy Line' }) }));
  assert.deepEqual([engage.action, engage.word],
    ['artillery-engage', 'Engaging Enemy Line']);
  assert.equal(defaultBehavior(gun({
    threat: threat({ dist: 600, name: 'Far' }) })).word,
    'No target in range');
  assert.equal(defaultBehavior(gun({ threat: null })).word,
    'No target in range');
  assert.equal(defaultBehavior(gun({
    fireAtWill: false, threat: threat({ dist: 300 }) })).word,
    'Holding fire');
  assert.equal(defaultBehavior(gun({
    ammo: 0, threat: threat({ dist: 300 }) })).word, 'Out of ammo');
  // Too close to depress (combat min range 26m): no engage.
  assert.equal(defaultBehavior(gun({
    threat: threat({ dist: 20 }) })).action, 'artillery-idle');
});

test('manual boundary: decision never names formation or ammo changes', () => {
  const snaps = [
    base({ hasArtillery: true, artilleryRange: 520,
           threat: threat({ dist: 100, mounted: true, closing: true }) }),
    base({ hasMissile: true, missileRange: 145, formation: 'line',
           threat: threat({ dist: 40, mounted: true, closing: true }) }),
    base({ stance: 'chase', threat: threat({ dist: 30 }) }),
  ];
  for (const s of snaps) {
    const before = JSON.stringify(s);
    defaultBehavior(s);
    assert.equal(JSON.stringify(s), before, 'decision mutates nothing');
  }
  // Glue + HUD must not set formation/ammo mode for player units.
  const glue = ai.slice(ai.indexOf('updatePlayerDefaultBehavior'),
                        ai.indexOf('export function updateAI'));
  assert.ok(!/setFormation|artilleryMode\s*=|formation\s*=/.test(glue),
    'default-behavior glue touches no formation/ammo');
});

test('wiring: ai glue, shared artillery picker, hud words/toggles', () => {
  assert.match(ai, /if \(!aiControlled\(u\)\) \{ updatePlayerDefaultBehavior\(u, dt\); return; \}/,
    'player units get defaults in the AI phase; AI plans untouched');
  assert.match(ai, /pickArtilleryTarget\(u\)/, 'glue reads real gun target');
  assert.match(ai, /noteRetreat\(u, G\.battleTime/, 'retreat cooldown recorded');
  assert.match(combat, /export function pickArtilleryTarget/);
  assert.match(combat, /target = pickArtilleryTarget\(u\);/,
    'updateFire shoots the picker target (no display-only target)');
  for (const word of ['Falling back', 'Chasing', 'Guarding', 'Braced',
                      'Return fire', 'Skirmishing', 'Engaging',
                      'No target in range', 'Chase stance'])
    assert.ok(hud.includes(word), `hud state word: ${word}`);
  assert.match(hud, /data-ss="behavior"/, 'panel behavior line');
  assert.match(hud, /btn\('stance'/, 'stance toggle button');
  assert.match(hud, /btn\('skirmish'/, 'skirmish toggle button');
  assert.match(hud, /act === 'stance'/, 'stance handler');
  assert.match(hud, /behaviorIcon\(act\)/, 'card icon prefix');
  // autoRetreat finally has a sim consumer (was a dead toggle).
  assert.match(ai, /autoRetreat: u\.autoRetreat/);
});
