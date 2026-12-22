// Combat-math tests against the game's pure module (src/ballistics.ts).
// All randomness is seeded via mulberry32 so results are reproducible.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mulberry32, musketSigma, volleyHits, chargeImpact, moraleTarget,
} from '../src/ballistics.ts';

/** Average hit fraction over many seeded 60-man volleys at a 3-rank line. */
function hitRate(range, quality, cover, seedBase, trials = 200, shooters = 60) {
  let hits = 0;
  for (let t = 0; t < trials; t++) {
    hits += volleyHits(range, shooters, quality, mulberry32(seedBase + t), cover);
  }
  return hits / (trials * shooters);
}
const pct = (f) => `${(100 * f).toFixed(1)}%`;

test('musket volley hit rate falls off hard with range', () => {
  const r40 = hitRate(40, 1, 0, 1000);
  const r90 = hitRate(90, 1, 0, 2000);
  const r140 = hitRate(140, 1, 0, 3000);
  console.log(
    `[musket] regulars vs 3-rank line: 40m=${pct(r40)}, 90m=${pct(r90)}, 140m=${pct(r140)} ` +
    `(200 volleys x 60 shooters each)`,
  );
  assert.ok(r40 > r90 && r90 > r140,
    `hit rate must fall with range: ${pct(r40)} / ${pct(r90)} / ${pct(r140)}`);
  // Gaps, not just ordering: closing from 140 m to 40 m should transform
  // the volley, which is the tactical point of holding fire.
  assert.ok(r40 - r90 > 0.1, `40m should beat 90m by >10pts (${pct(r40)} vs ${pct(r90)})`);
  assert.ok(r90 - r140 > 0.05, `90m should beat 140m by >5pts (${pct(r90)} vs ${pct(r140)})`);
  // Broad plausibility bands to catch tuning regressions. Note these are
  // geometric hits on a dense 3-rank line with every shooter aiming at a
  // man - far above historical battlefield casualty rates.
  assert.ok(r40 > 0.25 && r40 < 0.7, `40m rate ${pct(r40)} outside 25-70%`);
  assert.ok(r90 > 0.08 && r90 < 0.45, `90m rate ${pct(r90)} outside 8-45%`);
  assert.ok(r140 > 0.05 && r140 < 0.4, `140m rate ${pct(r140)} outside 5-40%`);
});

test('musket quality matters: grenadiers outshoot militia', () => {
  const militia = hitRate(90, 0.75, 0, 4000);
  const regulars = hitRate(90, 1, 0, 4000);
  const grenadiers = hitRate(90, 1.25, 0, 4000);
  console.log(
    `[musket quality @90m] militia(0.75)=${pct(militia)}, regulars(1.0)=${pct(regulars)}, ` +
    `grenadiers(1.25)=${pct(grenadiers)}`,
  );
  assert.ok(grenadiers > regulars && regulars > militia,
    'hit rate must increase with troop quality');
  assert.ok(grenadiers - militia > 0.08,
    `grenadiers should beat militia by >8pts (${pct(grenadiers)} vs ${pct(militia)})`);
  assert.ok(grenadiers / militia > 1.25,
    `grenadier/militia ratio ${(grenadiers / militia).toFixed(2)} should exceed 1.25`);
});

test('stone-wall cover roughly halves musket hits', () => {
  const open = hitRate(90, 1, 0, 5000);
  const wall = hitRate(90, 1, 0.5, 5000);
  console.log(
    `[musket cover @90m] open=${pct(open)}, behind stone wall (cover=0.5)=${pct(wall)}, ` +
    `ratio=${(wall / open).toFixed(2)}`,
  );
  assert.ok(wall < open, 'cover must reduce hits');
  assert.ok(wall / open > 0.35 && wall / open < 0.65,
    `cover=0.5 should roughly halve hits, ratio ${(wall / open).toFixed(2)}`);
});

test('musketSigma: worse with range and fatigue, better with quality', () => {
  const deg = (rad) => (rad * 180) / Math.PI;
  console.log(
    `[sigma] regulars 60m=${deg(musketSigma(60, 1)).toFixed(2)}deg, ` +
    `140m=${deg(musketSigma(140, 1)).toFixed(2)}deg, ` +
    `militia 90m=${deg(musketSigma(90, 0.75)).toFixed(2)}deg, ` +
    `grenadiers 90m=${deg(musketSigma(90, 1.25)).toFixed(2)}deg, ` +
    `fatigued(50) 90m=${deg(musketSigma(90, 1, 50)).toFixed(2)}deg`,
  );
  assert.ok(musketSigma(140, 1) > musketSigma(60, 1), 'spread grows with range');
  assert.ok(musketSigma(90, 0.75) > musketSigma(90, 1.25), 'militia spread wider');
  assert.ok(musketSigma(90, 1, 50) > musketSigma(90, 1, 0), 'fatigue widens spread');
  assert.ok(musketSigma(90, 1) > 0.02 && musketSigma(90, 1) < 0.06,
    'regulars sigma ~2.6 degrees in the geometric aim-at-a-man model');
});

test('cavalry charge: square blunts it, flank and point-blank volley decide it', () => {
  const base = {
    cavMen: 120, speed: 9, defenderMen: 180,
    square: false, flank: false, volleyAtPointBlank: false, defenderQuality: 1,
  };
  const line = chargeImpact(base);
  const square = chargeImpact({ ...base, square: true });
  const flank = chargeImpact({ ...base, flank: true });
  const volley = chargeImpact({ ...base, volleyAtPointBlank: true });
  const fmt = (c) =>
    `def casualties=${c.casualties.toFixed(1)}, morale shock=${c.moraleShock.toFixed(1)}, ` +
    `cav casualties=${c.cavCasualties.toFixed(1)}`;
  console.log(`[charge 120 cav @9m/s vs 180 foot] line: ${fmt(line)}`);
  console.log(`[charge] square: ${fmt(square)}`);
  console.log(`[charge] flank vs line: ${fmt(flank)}`);
  console.log(`[charge] point-blank volley first: ${fmt(volley)}`);

  assert.ok(square.casualties < line.casualties * 0.25,
    `square casualties ${square.casualties} should be <25% of line ${line.casualties}`);
  assert.ok(square.moraleShock < line.moraleShock * 0.25,
    `square shock ${square.moraleShock} should be <25% of line ${line.moraleShock}`);
  assert.ok(square.cavCasualties > line.cavCasualties * 2,
    `horses should suffer far more vs square (${square.cavCasualties} vs ${line.cavCasualties})`);
  assert.ok(flank.casualties > line.casualties * 1.4,
    `flank charge should be far worse (${flank.casualties} vs ${line.casualties})`);
  assert.ok(flank.moraleShock > line.moraleShock,
    'flank charge should shock morale more');
  assert.ok(volley.casualties < line.casualties * 0.65,
    `point-blank volley should blunt charge (${volley.casualties} vs ${line.casualties})`);
  assert.ok(volley.cavCasualties > line.cavCasualties,
    'point-blank volley should cost the cavalry more');

  // Caps hold even for an overwhelming charge: a unit is mauled, not deleted.
  const huge = chargeImpact({ ...base, cavMen: 600, speed: 12, flank: true });
  console.log(`[charge] overwhelming flank (600 cav): ${fmt(huge)}`);
  assert.ok(huge.casualties <= 180 * 0.45, 'casualties capped at 45% of defenders');
  assert.ok(huge.moraleShock <= 60, 'morale shock capped at 60');
});

test('morale target responds to losses, threats, routs, and the general', () => {
  const base = {
    base: 75, lossFraction: 0, recentCasualties: 0, men: 180,
    flankThreat: false, rearThreat: false, nearbyRouting: 0,
    generalNear: false, generalDead: false, fatigue: 0,
    winningMelee: false, inSquareVsCav: false,
  };
  const cases = {
    'steady line': moraleTarget(base),
    'heavy losses (40% + 20 recent)': moraleTarget({ ...base, lossFraction: 0.4, recentCasualties: 20 }),
    'flank threat': moraleTarget({ ...base, flankThreat: true }),
    'rear threat': moraleTarget({ ...base, rearThreat: true }),
    '2 neighbours routing': moraleTarget({ ...base, nearbyRouting: 2 }),
    'general dead': moraleTarget({ ...base, generalDead: true }),
    'general near': moraleTarget({ ...base, generalNear: true }),
    'in square vs cavalry': moraleTarget({ ...base, inSquareVsCav: true }),
    'winning melee': moraleTarget({ ...base, winningMelee: true }),
    'exhausted (fatigue 80)': moraleTarget({ ...base, fatigue: 80 }),
  };
  for (const [name, v] of Object.entries(cases)) {
    console.log(`[morale] ${name}: ${v.toFixed(1)}`);
  }
  const steady = cases['steady line'];
  assert.equal(steady, 75);
  assert.ok(cases['heavy losses (40% + 20 recent)'] < steady - 25,
    'heavy losses should crater morale');
  assert.ok(cases['rear threat'] < cases['flank threat'] && cases['flank threat'] < steady,
    'rear threat worse than flank threat worse than steady');
  assert.ok(cases['2 neighbours routing'] < steady - 12,
    'nearby routs should drag morale down');
  assert.ok(cases['general dead'] < steady - 10, 'general death should hurt');
  assert.ok(cases['general near'] > steady + 5, 'general nearby should steady the line');
  assert.ok(cases['in square vs cavalry'] > steady + 8,
    'square vs cavalry should feel safe');
  assert.ok(cases['winning melee'] > steady, 'winning melee should lift morale');
  assert.ok(cases['exhausted (fatigue 80)'] < steady, 'fatigue should wear morale down');

  // Clamp: catastrophe floors at 0, inspiration caps at 105.
  const routed = moraleTarget({
    ...base, lossFraction: 0.9, recentCasualties: 90, rearThreat: true,
    nearbyRouting: 5, generalDead: true, fatigue: 100,
  });
  const inspired = moraleTarget({ ...base, base: 100, generalNear: true, inSquareVsCav: true, winningMelee: true });
  console.log(`[morale] catastrophe=${routed.toFixed(1)}, inspired=${inspired.toFixed(1)}`);
  assert.ok(routed >= 0 && routed < 10, `catastrophe morale ${routed} should floor near 0`);
  assert.ok(inspired <= 105, `inspired morale ${inspired} should cap at 105`);
});

test('charge depth: monotonic, 6 ranks no rout shock, flank >=1.4x', () => {
  const base = { cavMen: 48, speed: 8, defenderMen: 64, square: false,
    flank: false, volleyAtPointBlank: false, defenderQuality: 1 };
  const byDepth = [2,3,4,6].map(r => chargeImpact({ ...base, defenderRanks: r }));
  for (let i = 1; i < byDepth.length; i++) {
    assert.ok(byDepth[i].casualties < byDepth[i-1].casualties, 'casualties fall with depth');
    assert.ok(byDepth[i].moraleShock < byDepth[i-1].moraleShock, 'shock falls with depth');
  }
  assert.ok(byDepth[3].moraleShock < 25, `6-rank shock ${byDepth[3].moraleShock} must not rout steady troops`);
  const flank = chargeImpact({ ...base, defenderRanks: 3, flank: true });
  assert.ok(flank.casualties >= byDepth[1].casualties * 1.4, 'flank >=1.4x frontal');
  const square = chargeImpact({ ...base, defenderRanks: 4, square: true });
  assert.ok(square.casualties < byDepth[2].casualties * 0.25, 'square blunts impact');
});
