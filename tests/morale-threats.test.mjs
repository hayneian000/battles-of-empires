// T2 morale behavior as merged with lane 2d (threat-contact): the
// tiered threatContactRead owns flank/rear/cavNear (routing enemies
// threaten nobody, cavNear full 72m - see threat-contact.test.mjs);
// T2's winningMelee/recentKills exchange gate is kept. T2's original
// proximity-only threatRead was dropped at merge (superseded).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { winningMeleeRead, recentKillsStep } from '../src/ballistics.ts';

const morale = readFileSync(new URL('../src/morale.ts', import.meta.url), 'utf8');
const hud = readFileSync(new URL('../src/hud.ts', import.meta.url), 'utf8');
const ballistics = readFileSync(new URL('../src/ballistics.ts', import.meta.url), 'utf8');

test('winningMelee follows recent kills vs casualties, not morale', () => {
  const w = (engaged, recentKills, recentCasualties) =>
    winningMeleeRead({ engaged, recentKills, recentCasualties });
  assert.equal(w(true, 9, 1), true);
  assert.equal(w(true, 4, 1), true);
  assert.equal(w(true, 3, 1), false);
  assert.equal(w(true, 1, 9), false);
  assert.equal(w(true, 0, 0), false);
  assert.equal(w(false, 20, 0), false);
});

test('recentKills decays on the same clock as recentCas (1.1/s)', () => {
  assert.equal(recentKillsStep(0, 5, 0), 5);
  assert.ok(Math.abs(recentKillsStep(5, 0, 1) - 3.9) < 1e-9);
  assert.equal(recentKillsStep(1, 0, 10), 0);
  assert.equal(recentKillsStep(2, -3, 0), 2);
});

test('morale.ts wires threatContactRead + exchange-based winningMelee', () => {
  assert.match(morale, /threatContactRead\(u,\s*G\.units\.filter\(e => e\.side !== u\.side\)/);
  assert.match(morale, /winningMelee: winningMeleeRead\(\{ engaged: u\.engaged,\s*recentKills, recentCasualties: u\.recentCas \}\)/);
  assert.doesNotMatch(morale, /winningMelee: u\.engaged && u\.morale > 55/);
  assert.match(morale, /recentKillsStep\(track\.recent, u\.kills - track\.kills, dt\)/);
  assert.match(morale, /inSquareVsCav: u\.formation === 'square' && cavNear/);
  // T2 proximity threatRead dropped at merge; tiered read supersedes it
  assert.doesNotMatch(ballistics, /export function threatRead/);
  assert.doesNotMatch(morale, /\bthreatRead\(/);
});

test('HUD flanked read uses the same tiered threat read as morale', () => {
  const flanked = hud.slice(hud.indexOf('function flankedNow'),
    hud.indexOf('export function moraleRead'));
  assert.match(flanked, /threatContactRead\(u,/);
  assert.match(flanked, /threat\.flankPenalty > 0 \|\| threat\.rearPenalty > 0/);
});
