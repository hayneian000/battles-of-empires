// Issue #18: regiments fight on to the last few men instead of
// breaking. Ian's decision (Dec 30 2026): a line regiment breaks at
// about 50-60% losses and pace matters - quick losses rout, the same
// losses taken gradually may hold at 40% strength; steadier troops
// hold longer only because they start with more morale (line 80,
// light 70, grenadiers 84 on staging). Build on the recent-loss
// term with a longer memory; recentCas itself keeps its 1.1/s drain
// (AI, disorder and under-fire read it).
//
// The pace harness mirrors src/morale.ts updateMorale exactly:
// 0.5s morale ticks, recentCas drains 1.1/s, morale drifts at most
// 1.7/tick down and 1.0/tick up toward moraleTarget, rout below 17,
// wavering below 38. No general (unless stated), no flank threat,
// no melee, no fatigue.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lossShockStep, moraleTarget, routReasons } from '../src/ballistics.ts';

function pace({ base = 80, men0 = 64, lossFrac, seconds, generalNear = false, settle = 30 }) {
  let morale = base, recentCas = 0, shock = 0, lost = 0;
  const rate = men0 * lossFrac / seconds;
  let routAt = null, minMorale = morale, atEnd = null;
  for (let t = 0.5; t <= seconds + settle; t += 0.5) {
    const cas = t <= seconds ? rate * 0.5 : 0;
    lost += cas;
    recentCas = Math.max(0, recentCas - 0.55) + cas;
    shock = lossShockStep(shock, cas, 0.5);
    const alive = men0 - lost;
    const target = moraleTarget({
      base, lossFraction: lost / men0, recentCasualties: recentCas,
      lossShock: shock, men: Math.max(1, alive),
      flankThreat: false, rearThreat: false, nearbyRouting: 0,
      generalNear, generalDead: false, fatigue: 0,
      winningMelee: false, inSquareVsCav: false,
    });
    const drift = target < morale ? 1.7 : 1.0;
    morale += Math.max(-drift, Math.min(drift, target - morale));
    minMorale = Math.min(minMorale, morale);
    if (routAt === null && morale < 17 && alive > 3) routAt = t;
    if (Math.abs(t - seconds) < 0.26) atEnd = { morale, target, shock };
  }
  return { routAt, minMorale, ...atEnd };
}

test('quick losses rout a line regiment: 55% in 30s', () => {
  const r = pace({ lossFrac: 0.55, seconds: 30 });
  assert.ok(r.routAt !== null && r.routAt <= 35,
    `line 55%/30s should rout, min morale ${r.minMorale.toFixed(1)}`);
});

test('gradual losses hold: 60% over 5 minutes still standing at 40%', () => {
  const r = pace({ lossFrac: 0.60, seconds: 300 });
  assert.equal(r.routAt, null, `gradual 60% routed at ${r.routAt}`);
  assert.ok(r.morale >= 17, `end morale ${r.morale.toFixed(1)} below rout line`);
  assert.ok(r.morale < 38, `end morale ${r.morale.toFixed(1)} should waver, not read steady`);
});

test('30% losses at a gradual pace do not rout on their own', () => {
  for (const seconds of [300, 150]) {
    const r = pace({ lossFrac: 0.30, seconds });
    assert.equal(r.routAt, null, `30%/${seconds}s routed at ${r.routAt}`);
    assert.ok(r.morale > 38, `30%/${seconds}s end morale ${r.morale.toFixed(1)}`);
  }
});

test('same total losses: faster never leaves higher morale', () => {
  const ends = [30, 60, 120, 300].map(seconds =>
    pace({ lossFrac: 0.55, seconds }).morale);
  for (let i = 1; i < ends.length; i++)
    assert.ok(ends[i] > ends[i - 1],
      `55% end morale by pace ${ends.map(v => v.toFixed(1))} not monotonic`);
});

test('grenadiers and line near its general hold longer under the quick test', () => {
  const line = pace({ lossFrac: 0.55, seconds: 30 });
  const grenadier = pace({ base: 84, lossFrac: 0.55, seconds: 30 });
  const nearGeneral = pace({ lossFrac: 0.55, seconds: 30, generalNear: true });
  const holdsLonger = r => r.routAt === null || r.routAt > line.routAt;
  assert.ok(holdsLonger(grenadier),
    `grenadiers routed at ${grenadier.routAt}, line at ${line.routAt}`);
  assert.ok(holdsLonger(nearGeneral),
    `line+general routed at ${nearGeneral.routAt}, line at ${line.routAt}`);
  assert.ok(grenadier.minMorale > line.minMorale, 'starting morale is the dial');
  assert.ok(nearGeneral.minMorale > line.minMorale, 'general aura still steadies');
});

test('below 25% strength never reads steady, even near the general', () => {
  const at = (base, generalNear) => moraleTarget({
    base, lossFraction: 0.75, recentCasualties: 0, lossShock: 0, men: 16,
    flankThreat: false, rearThreat: false, nearbyRouting: 0,
    generalNear, generalDead: false, fatigue: 0,
    winningMelee: false, inSquareVsCav: false,
  });
  for (const base of [80, 84]) for (const generalNear of [false, true])
    assert.ok(at(base, generalNear) < 38,
      `base ${base} generalNear ${generalNear} target ${at(base, generalNear)} reads steady at 25% strength`);
});

test('loss shock is the long-memory recent-loss term', () => {
  // Half-life ~20s: far longer than recentCas (1.1 men/s linear),
  // so a 30s mauling builds up where recentCas barely registers.
  assert.ok(Math.abs(lossShockStep(10, 0, 20) - 5) < 0.6,
    `20s decay ${lossShockStep(10, 0, 20)}`);
  assert.equal(lossShockStep(0, 5, 0), 5);
  assert.equal(lossShockStep(2, -3, 0), 2, 'negative casualties ignored');
  const quick = pace({ lossFrac: 0.55, seconds: 30 });
  const gradual = pace({ lossFrac: 0.55, seconds: 300 });
  assert.ok(quick.shock > gradual.shock * 2,
    `shock quick ${quick.shock.toFixed(1)} vs gradual ${gradual.shock.toFixed(1)}`);
});

test('rout reasons name the pace of losses', () => {
  const reasons = routReasons({
    lossFraction: 0.55, recentCasualties: 2.75, lossShock: 25.5, men: 29,
    flankThreat: false, rearThreat: false, nearbyRouting: 0,
    generalDead: false, fatigue: 0,
  });
  assert.deepEqual(reasons, ['heavy losses', 'sudden casualties']);
});

test('wiring: morale.ts feeds loss shock, recentCas drain unchanged', () => {
  const morale = readFileSync(new URL('../src/morale.ts', import.meta.url), 'utf8');
  assert.match(morale, /lossShock/, 'morale.ts passes the long-memory term');
  assert.match(morale, /u\.recentCas = Math\.max\(0, u\.recentCas - dt \* 1\.1\)/,
    'recentCas drain untouched (AI/disorder/under-fire read it)');
});
