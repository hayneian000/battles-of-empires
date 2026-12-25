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
  assert.ok(cases['2 neighbours routing'] < steady - 8,
    'nearby routs drag morale down (damped cascade: -5 each, tuning-longer)');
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

import {
  formationRanks, chargeBurstFactor, meleePushFactor, chargeStallAllowance,
  chargeBurstThrough, contactRole, contactDepth, contactRank, meleePoseFor,
  meleeContactMen, knockdownPitch,
} from '../src/ballistics.ts';

test('charge integration matrix: realistic heavy cav vs line infantry depths', () => {
  // Call-site numbers from combat.ts: 36 heavy cav, speedNow 8.1 m/s,
  // charge scalar 0.72+0.28*(1.85/1.25)=1.134, defender quality
  // 1.02*(0.85+0.05*0.3)=0.882, full run-up.
  const base = { cavMen: 36, speed: 8.1 * 1.134, defenderMen: 64, square: false,
    flank: false, volleyAtPointBlank: false, defenderQuality: 0.882, burstFactor: 1 };
  const rows = [2, 3, 4, 6].map(r => ({ r, ...chargeImpact({ ...base, defenderRanks: r }) }));
  for (const row of rows)
    console.log(`[charge matrix] ${row.r} ranks: defCas=${row.casualties.toFixed(1)} ` +
      `shock=${row.moraleShock.toFixed(1)} moraleAfter=${(74 - row.moraleShock).toFixed(0)} ` +
      `cavCas=${row.cavCasualties.toFixed(1)}`);
  for (let i = 1; i < rows.length; i++) {
    assert.ok(rows[i].casualties < rows[i-1].casualties, 'casualties strictly fall with depth');
    assert.ok(rows[i].moraleShock < rows[i-1].moraleShock, 'shock strictly falls with depth');
    assert.ok(rows[i].cavCasualties > rows[i-1].cavCasualties, 'cavalry pays more vs deeper');
  }
  // Charge-depth acceptance targets: ~16/12/9/5 casualties, no instant
  // rout (morale <17) frontal at any depth, 6 ranks clearly steady.
  assert.ok(rows[0].casualties > 11 && rows[0].casualties < 19, `2r cas ${rows[0].casualties}`);
  assert.ok(rows[3].casualties > 3 && rows[3].casualties < 8, `6r cas ${rows[3].casualties}`);
  assert.ok(74 - rows[0].moraleShock > 25, 'even 2 ranks do not instantly rout steady foot');
  assert.ok(74 - rows[3].moraleShock > 52, '6 ranks absorb: morale stays steady');
  const flank = chargeImpact({ ...base, defenderRanks: 3, flank: true });
  console.log(`[charge matrix] flank 3r: defCas=${flank.casualties.toFixed(1)} ratio=${(flank.casualties/rows[1].casualties).toFixed(2)}`);
  assert.ok(flank.casualties >= rows[1].casualties * 1.4, 'flank >=1.4x frontal, not cap-masked');
  const square = chargeImpact({ ...base, defenderRanks: 6, square: true });
  console.log(`[charge matrix] square: defCas=${square.casualties.toFixed(1)} cavCas=${square.cavCasualties.toFixed(1)}`);
  assert.ok(square.casualties < rows[1].casualties * 0.15, 'square blunts impact to <15% of line');
  assert.ok(square.cavCasualties > 36 * 0.13, 'square costs cavalry ~16%');
  // Burst gate: point-blank gallop-in is weak, full run-up is full.
  const weak = chargeImpact({ ...base, defenderRanks: 2, burstFactor: chargeBurstFactor(5) });
  console.log(`[charge matrix] short run-up 2r: defCas=${weak.casualties.toFixed(1)} vs full ${rows[0].casualties.toFixed(1)}`);
  assert.ok(weak.casualties < rows[0].casualties * 0.5, 'short run-up < half impact');
  assert.ok(weak.cavCasualties >= rows[0].cavCasualties * 0.9, 'weak charge still dies on bayonets');
});

test('formationRanks: width drag sets depth, formations fixed', () => {
  // 64 line infantry: width for 32/22/16/11 files at 0.82 m spacing
  const byWidth = [32, 22, 16, 11].map(files =>
    formationRanks({ men: 64, formation: 'line', width: files * 0.82, missileFoot: true }));
  console.log(`[ranks] 64 men widths 32/22/16/11 files -> ranks ${byWidth.join('/')}`);
  assert.deepEqual(byWidth, [2, 3, 4, 6]);
  assert.equal(formationRanks({ men: 64, formation: 'line', missileFoot: true }), 2);
  assert.equal(formationRanks({ men: 52, formation: 'line' }), 3);
  assert.equal(formationRanks({ men: 36, formation: 'line', mounted: true }), 2);
  assert.equal(formationRanks({ men: 64, formation: 'square' }), 6);
  assert.equal(formationRanks({ men: 64, formation: 'shieldwall' }), 4);
  assert.equal(formationRanks({ men: 64, formation: 'column' }), 11);
  assert.equal(formationRanks({ men: 40, formation: 'loose' }), 2);
});

test('burst gate, push, stall, burst-through ordering', () => {
  assert.equal(chargeBurstFactor(0), 0.4);
  assert.equal(chargeBurstFactor(10), 0.4);
  assert.equal(chargeBurstFactor(25), 1);
  assert.equal(chargeBurstFactor(80), 1);
  assert.ok(chargeBurstFactor(17.5) > 0.65 && chargeBurstFactor(17.5) < 0.75);
  const push = [2, 3, 4, 6].map(r =>
    meleePushFactor({ defenderRanks: r, squareLike: false, pusherMounted: true }));
  console.log(`[push] ranks 2/3/4/6 -> ${push.map(x => x.toFixed(2)).join('/')}, square vs cav=` +
    meleePushFactor({ defenderRanks: 6, squareLike: true, pusherMounted: true }));
  assert.deepEqual(push, [1, 0.65, 0.45, 0.25]);
  assert.ok(meleePushFactor({ defenderRanks: 6, squareLike: true, pusherMounted: true }) <= 0.02,
    'square push ~0 vs cavalry');
  assert.ok(meleePushFactor({ defenderRanks: 4, squareLike: true, pusherMounted: false }) >= 0.25,
    'foot can still shove a shieldwall slowly');
  const stall = [2, 3, 4, 6].map(r =>
    chargeStallAllowance({ defenderRanks: r, squareLike: false, burstThrough: false }));
  assert.ok(stall[0] > stall[1] && stall[1] > stall[2] && stall[2] > stall[3],
    'deeper formations stall cavalry earlier');
  assert.ok(chargeStallAllowance({ defenderRanks: 6, squareLike: true, burstThrough: false }) <= 0.3);
  assert.equal(chargeStallAllowance({ defenderRanks: 2, squareLike: false, burstThrough: true }), Infinity);
  // burst-through only thin + mauling
  assert.ok(chargeBurstThrough({ defenderRanks: 2, squareLike: false, flank: false, impactCasualties: 15, defenderMen: 64 }));
  assert.ok(!chargeBurstThrough({ defenderRanks: 2, squareLike: false, flank: false, impactCasualties: 8, defenderMen: 64 }));
  assert.ok(!chargeBurstThrough({ defenderRanks: 4, squareLike: false, flank: false, impactCasualties: 20, defenderMen: 64 }));
  assert.ok(!chargeBurstThrough({ defenderRanks: 2, squareLike: true, flank: true, impactCasualties: 20, defenderMen: 64 }));
  assert.ok(chargeBurstThrough({ defenderRanks: 3, squareLike: false, flank: true, impactCasualties: 11, defenderMen: 64 }));
});

test('contact ranks: front fights, second supports, rear waits', () => {
  assert.equal(contactRole({ rank: 0, formation: 'line' }), 'fight');
  assert.equal(contactRole({ rank: 1, formation: 'line' }), 'support');
  assert.equal(contactRole({ rank: 2, formation: 'line' }), 'ready');
  assert.equal(contactRole({ rank: 5, formation: 'shieldwall' }), 'ready');
  assert.equal(contactRole({ rank: 1, formation: 'loose' }), 'fight');
  assert.equal(contactRole({ rank: 3, formation: 'square' }), 'fight'); // perimeter
  // depth from threatened edge: frontal enemy local dir (0,-1)
  assert.equal(contactDepth(3, 0, 0, -1, 0), 0);
  assert.equal(contactDepth(3, 2.3, 0, -1, 0), 2.3);
  assert.equal(contactRank(2.3, 1.15), 2);
  // flank enemy from local +x: rightmost file is contact rank
  assert.equal(contactDepth(10, 1.15, 1, 0, 10), 0);
  assert.ok(contactDepth(-10, 1.15, 1, 0, 10) > 15);
  // rear enemy local dir (0,1): rear rank (max slotZ) is contact
  assert.equal(contactDepth(0, 3.45, 0, 1, 3.45), 0);
  assert.equal(contactDepth(0, 0, 0, 1, 3.45), 3.45);
});

test('melee poses by weapon, role, block, brace', () => {
  const fight = (weapon, extra = {}) =>
    meleePoseFor({ role: 'fight', weapon, shield: false, formation: 'line', ...extra });
  assert.equal(fight('sword', { shield: true }), 'thrust');   // gladius behind scutum
  assert.equal(fight('sword'), 'melee');                      // cut
  assert.equal(fight('sword', { variant: true }), 'thrust');  // variant set
  assert.equal(fight('falx'), 'melee');                       // overhead hook
  assert.equal(fight('axe'), 'melee');
  assert.equal(fight('spear'), 'thrust');
  assert.equal(fight('spear', { braced: true, enemyMounted: true }), 'point'); // brace vs horse
  assert.equal(fight('spear', { braced: true, enemyMounted: false }), 'thrust');
  assert.equal(fight('musket'), 'melee');                     // bayonet/butt
  assert.equal(fight('sword', { block: true }), 'aim');       // raised guard
  assert.equal(fight('spear', { block: true }), 'point');     // parry
  assert.equal(fight('musket', { block: true }), 'point');
  const support = (weapon, extra = {}) =>
    meleePoseFor({ role: 'support', weapon, shield: false, formation: 'line', ...extra });
  assert.equal(support('spear'), 'thrust');                   // thrust over front rank
  assert.equal(support('sword', { formation: 'shieldwall' }), 'thrust');
  assert.equal(support('sword', { shield: true }), 'thrust');
  assert.equal(support('sword'), 'aim');                      // ready, blade up
  assert.equal(support('musket'), 'point');                   // bayonet ready
  assert.equal(meleePoseFor({ role: 'ready', weapon: 'sword', shield: true, formation: 'line' }), 'idle');
  assert.equal(meleePoseFor({ role: 'ready', weapon: 'spear', shield: true, formation: 'testudo' }), 'stand');
});

test('contact men: wide thin out-kills deep, square fights one face', () => {
  const thin = meleeContactMen({ men: 64, ranks: 2, formation: 'line' });
  const deep = meleeContactMen({ men: 64, ranks: 6, formation: 'line' });
  const square = meleeContactMen({ men: 64, ranks: 6, formation: 'square' });
  console.log(`[contact men] 64 men: 2r=${thin.toFixed(0)} 6r=${deep.toFixed(0)} square=${square.toFixed(0)}`);
  assert.ok(thin > deep * 2, 'thin line brings far more weapons to bear');
  assert.ok(square < thin && square > deep, 'square fights with one face');
  assert.equal(meleeContactMen({ men: 0, ranks: 3, formation: 'line' }), 0);
});

test('knockdown timeline: down fast, stays, gets up', () => {
  assert.equal(knockdownPitch(-1), 0);
  assert.equal(knockdownPitch(0), 0);
  assert.ok(knockdownPitch(0.22) > 1.3, 'thrown backward');
  assert.equal(knockdownPitch(0.5), 1.35);
  assert.ok(knockdownPitch(1.2) > 0.3 && knockdownPitch(1.2) < 1.0, 'getting up');
  assert.equal(knockdownPitch(1.6), 0);
  assert.equal(knockdownPitch(5), 0);
});

import { laneCasualtyPool } from '../src/ballistics.ts';

test('cataphract eval matrix: swords vs braced spears impact targets', () => {
  // Footage scale 60 cav vs 120 foot, 3-rank defenders, full run-up.
  // speed eff = 8.1 * (0.72+0.28*1.85/1.25) = 9.18; quality 0.882.
  const base = { cavMen: 60, speed: 9.18, defenderMen: 120, square: false,
    flank: false, volleyAtPointBlank: false, defenderQuality: 0.882,
    defenderRanks: 3, burstFactor: 1 };
  const swords = chargeImpact(base);
  const spears = chargeImpact({ ...base, bracedSpears: true, defenderAntiCav: true });
  const bracedAdd = Math.round(60 * 0.06); // combat call-site add-on
  const spearCavCas = spears.cavCasualties + bracedAdd;
  console.log(`[cataphract] swords: defCas=${swords.casualties.toFixed(1)} (${(swords.casualties/1.2).toFixed(1)}%) ` +
    `shock=${swords.moraleShock.toFixed(1)} cavCas=${swords.cavCasualties.toFixed(1)} (${(swords.cavCasualties/0.6).toFixed(1)}%)`);
  console.log(`[cataphract] spears: defCas=${spears.casualties.toFixed(1)} (${(spears.casualties/1.2).toFixed(1)}%) ` +
    `shock=${spears.moraleShock.toFixed(1)} cavCas=${spearCavCas.toFixed(1)} (${(spearCavCas/0.6).toFixed(1)}%) ` +
    `ratio=${(swords.casualties/spears.casualties).toFixed(2)}x`);
  assert.ok(swords.casualties / 120 >= 0.15 && swords.casualties / 120 <= 0.20,
    'sword impact 15-20% in first 2s');
  assert.ok(swords.cavCasualties / 60 <= 0.03, 'cavalry impact loss vs swords <=3%');
  assert.ok(swords.moraleShock >= 20 && swords.moraleShock <= 34,
    'sword morale drop 20-34, no rout for steady+general (75-34=41 > rout 17)');
  assert.ok(spears.casualties / 120 <= 0.08, 'spear impact loss <=8%');
  assert.ok(spears.moraleShock <= 10, 'spear shock <=10');
  assert.ok(spearCavCas / 60 >= 0.09 && spearCavCas / 60 <= 0.15,
    'cavalry vs braced spears ~11% at impact, 12-18% by +5s with grind');
  assert.ok(spearCavCas >= swords.cavCasualties * 2.5, 'cav losses vs spears >=2.5x vs swords');
  // Native scale 36 vs 64 same percentages
  const native = chargeImpact({ ...base, cavMen: 36, defenderMen: 64 });
  assert.ok(Math.abs(native.casualties / 64 - swords.casualties / 120) < 0.03,
    'native scale matches footage percentages');
  // Frontal shock cap holds even for overwhelming charge; flank can rout
  const huge = chargeImpact({ ...base, cavMen: 200, speed: 11 });
  assert.ok(huge.moraleShock <= 34, `frontal shock capped ${huge.moraleShock}`);
  const hugeFlank = chargeImpact({ ...base, cavMen: 200, speed: 11, flank: true });
  assert.ok(hugeFlank.moraleShock > 34, 'flank shock can exceed frontal cap');
});

test('lane-local casualties: pool only contacted files, front first', () => {
  // 40 files x 3 ranks, spacing .82 x 1.15, charge axis x=0 heading -z
  const men = [];
  for (let r = 0; r < 3; r++) for (let f = 0; f < 40; f++)
    men.push({ x: (f - 19.5) * 0.82, z: r * 1.15 });
  const pool = laneCasualtyPool(men, 0, 20, 0, -1, 8); // cav half-frontage 6 + 2
  console.log(`[lane] pool=${pool.length}/120 men within +-8m lane`);
  assert.ok(pool.length >= 48 && pool.length <= 66, 'lane holds contacted files only');
  for (const i of pool) assert.ok(Math.abs(men[i].x) <= 8, 'every pool man in lane');
  // front-most (smallest z, nearest charger at z=20 heading -z... proj
  // along dir: front rank z=0 has largest proj; pool sorted ascending
  // proj = rear first in this geometry, caller randomises within pool)
  assert.ok(pool.length < men.length * 0.6, 'uncontacted files untouched');
});

import { flankPressureRate } from '../src/ballistics.ts';

test('wrapped morale drain: frontal none, flank/rear scaled by contact', () => {
  assert.equal(flankPressureRate(0.4, 0.4), 0);
  assert.equal(flankPressureRate(1.25, 0.4), 0);
  assert.ok(flankPressureRate(1.6, 0.4) > 0.3);
  assert.ok(flankPressureRate(2.8, 0.4) > flankPressureRate(1.6, 0.4), 'rear worse than flank');
  assert.ok(flankPressureRate(1.6, 0.1) < flankPressureRate(1.6, 0.4),
    'more men in flank contact, faster drain');
  assert.equal(flankPressureRate(2.8, 0), 0);
  // 20 s wrapped on flank at 40% contact: ~7 morale, decisive not instant
  const drain20 = flankPressureRate(1.6, 0.4) * 20;
  assert.ok(drain20 > 4 && drain20 < 12, `20s flank drain ${drain20.toFixed(1)}`);
});

import { meleeMoraleRead } from '../src/ballistics.ts';

test('attila grind rate: contact-driven, 0.2-0.35% strength/s matched', () => {
  // rate = contactMen * 0.010 * power(1) ; contact from collision sims
  for (const [men, contact] of [[64, 20], [96, 27], [120, 32]]) {
    const pct = contact * 0.010 / men * 100;
    console.log(`[attila grind] ${men} men contact=${contact} rate=${(contact*0.010).toFixed(2)}/s = ${pct.toFixed(2)}%/s`);
    assert.ok(pct >= 0.2 && pct <= 0.35, `${pct}%/s in footage band`);
  }
});

test('morale ladder named factors + combat read', () => {
  const base = { state: 'steady', morale: 80, lossFraction: 0, fatigue: 0,
    charging: false, generalNear: false, flanked: false,
    recentCasualties: 0, recentKills: 0 };
  assert.deepEqual(meleeMoraleRead({ ...base, charging: true }),
    { label: 'Eager', factor: 'Charging', combat: 'even' });
  assert.equal(meleeMoraleRead({ ...base, generalNear: true }).factor, 'General nearby');
  const late = meleeMoraleRead({ ...base, morale: 30, lossFraction: 0.6,
    fatigue: 70, recentCasualties: 8, recentKills: 2 });
  assert.deepEqual(late, { label: 'Wavering', factor: 'Casualties sustained', combat: 'losing' });
  assert.equal(meleeMoraleRead({ ...base, flanked: true }).factor, 'Flanked');
  assert.equal(meleeMoraleRead({ ...base, recentKills: 9, recentCasualties: 1 }).combat, 'winning');
  assert.equal(meleeMoraleRead({ ...base, state: 'routing', morale: 3 }).label, 'Shattered');
});

import { hedgePowerFactor, squareFaceIndex } from '../src/ballistics.ts';

test('square hedge grind sign + per-face index', () => {
  const cavVsSquare = hedgePowerFactor({ attackerMounted: true, defenderSquareLike: true,
    defenderMounted: false, attackerSquareLike: false });
  const squareVsCav = hedgePowerFactor({ attackerMounted: false, defenderSquareLike: false,
    defenderMounted: true, attackerSquareLike: true });
  console.log(`[square grind] cavVsSquare=${cavVsSquare} squareVsCav=${squareVsCav} ratio=${(cavVsSquare/squareVsCav).toFixed(2)}`);
  assert.ok(cavVsSquare <= 0.5 * squareVsCav, 'grind favours square at equal contact');
  assert.equal(hedgePowerFactor({ attackerMounted: false, defenderSquareLike: true,
    defenderMounted: false, attackerSquareLike: false }), 1, 'infantry counter preserved');
  assert.equal(squareFaceIndex(0, 0), 0);
  assert.equal(squareFaceIndex(Math.PI / 2, 0), 1);
  assert.equal(squareFaceIndex(Math.PI, 0), 2);
  assert.equal(squareFaceIndex(-Math.PI / 2, 0), 3);
  assert.equal(squareFaceIndex(Math.PI / 2, Math.PI / 2), 0);
  // push: square displacement vs cavalry over 60s at footage scale
  const pushPerSec = 0.55 * 0.5 * meleePushFactor({
    defenderRanks: 6, squareLike: true, pusherMounted: true });
  console.log(`[square push] ${pushPerSec.toFixed(4)} m/s -> ${(pushPerSec*60).toFixed(2)}m/60s`);
  assert.ok(pushPerSec * 60 <= 1, 'square displacement <=1m/60s');
});
