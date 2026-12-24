// Pike A/B tests (lane D pikes). Ian decision: pikes at Bannockburn
// only, no custom-battle pikes. Audit in docs/changelog/pikes.md.
// Pure math from src/ballistics.ts + data tables; seeded/deterministic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PIKE_LENGTH_M, PIKE_POINT_RANKS, PIKE_REACH_M,
  chargeBurstThrough, chargeImpact, chargeStallAllowance, contactRole,
  formationRanks, meleeContactMen, meleePoseFor,
  pikeAdvanceFactor, pikeBraceStrength, pikeCavGrindFactor, pikeCohesion,
  pikeDisorderTarget, pikeGroundFromSurface, pikeGroundSpeedFactor,
  pikeMeleeFactor, pikeMissileFactor, pikePushFactor, pikeSpeedCap,
  pikeTurnRate, pikeTurnTime,
} from '../src/ballistics.ts';
import { UNITS } from '../src/data/units/index.ts';
import { ALL_SCENARIOS } from './data-helper.mjs';
import { SIEGE, customBattleScenario } from '../src/data/custom.ts';

test('audit: pikes only at Bannockburn, nowhere else incl. custom/siege', () => {
  const pikeDefs = Object.entries(UNITS)
    .filter(([, d]) => d.weapon === 'pike').map(([k]) => k);
  assert.deepEqual(pikeDefs, ['schiltronSpearman'],
    `only schiltron carries pike, got ${pikeDefs}`);
  for (const sc of ALL_SCENARIOS) {
    const n = sc.units.filter(u => UNITS[u.def].weapon === 'pike').length;
    if (sc.id === 'bannockburn') assert.equal(n, 4, 'four schiltrons');
    else assert.equal(n, 0, `${sc.id} must have no pikes`);
  }
  for (const sc of [SIEGE, customBattleScenario(1, 0, false, 1)])
    assert.equal(sc.units.filter(u => UNITS[u.def].weapon === 'pike').length, 0,
      `${sc.id}: no custom/siege pikes (Ian decision)`);
  assert.ok(PIKE_LENGTH_M > 3.5 && PIKE_REACH_M > 1.55,
    'pike longer / longer reach than spear (1.55)');
});

// Same cavalry, same defender size/ranks/quality: only weapon changes.
const BASE = {
  cavMen: 36, speed: 8.5, defenderMen: 90, square: false, flank: false,
  volleyAtPointBlank: false, defenderQuality: 1.05, defenderRanks: 4,
};
const lineCohesion = pikeCohesion({ formation: 'line', speed: 0 });
const braceAt = (angle, cohesion = lineCohesion, speed = 0) =>
  pikeBraceStrength({ angle, cohesion, speed });

test('A/B frontal charge: pike < spear < sword defender loss, pike costs horse most', () => {
  const sword = chargeImpact(BASE);
  const spear = chargeImpact({ ...BASE, bracedSpears: true, defenderAntiCav: true });
  const pike = chargeImpact({
    ...BASE, defenderAntiCav: true, defenderPike: true,
    pikeBraceStrength: braceAt(0),
  });
  console.log(`[pike A/B frontal] sword def=${sword.casualties.toFixed(1)} cav=${sword.cavCasualties.toFixed(1)} | ` +
    `spear def=${spear.casualties.toFixed(1)} cav=${spear.cavCasualties.toFixed(1)} | ` +
    `pike def=${pike.casualties.toFixed(1)} cav=${pike.cavCasualties.toFixed(1)} shock=${pike.moraleShock.toFixed(1)}`);
  assert.ok(pike.casualties < spear.casualties && spear.casualties < sword.casualties);
  assert.ok(pike.casualties < sword.casualties * 0.35, 'frontal pike denial');
  assert.ok(pike.cavCasualties > spear.cavCasualties * 2, 'horses impale on points');
  assert.ok(pike.cavCasualties / BASE.cavMen > 0.15, 'cav impact cost >15%');
  assert.ok(pike.moraleShock < spear.moraleShock && pike.moraleShock < 6);
  // Stall at the points, never burst through presented pikes.
  assert.ok(chargeStallAllowance({ defenderRanks: 4, squareLike: false, burstThrough: false, pikeBraceStrength: braceAt(0) })
    < chargeStallAllowance({ defenderRanks: 4, squareLike: false, burstThrough: false }) * 0.4);
  assert.equal(chargeBurstThrough({
    defenderRanks: 3, squareLike: false, flank: false,
    impactCasualties: 40, defenderMen: 90, bracedSpears: braceAt(0) > 0.45,
  }), false);
});

test('A/B flank/rear: pike advantage collapses, worse than spear flank', () => {
  const frontal = chargeImpact({
    ...BASE, defenderAntiCav: true, defenderPike: true, pikeBraceStrength: braceAt(0),
  });
  const flank = chargeImpact({
    ...BASE, flank: true, defenderAntiCav: true, defenderPike: true,
    pikeBraceStrength: braceAt(1.8),
  });
  const rear = chargeImpact({
    ...BASE, flank: true, defenderAntiCav: true, defenderPike: true,
    pikeBraceStrength: braceAt(3.1),
  });
  const spearFlank = chargeImpact({ ...BASE, flank: true, defenderAntiCav: true });
  console.log(`[pike A/B flank] frontal def=${frontal.casualties.toFixed(1)} flank def=${flank.casualties.toFixed(1)} ` +
    `rear def=${rear.casualties.toFixed(1)} spearFlank def=${spearFlank.casualties.toFixed(1)}`);
  assert.ok(flank.casualties > frontal.casualties * 4, 'flank strips denial');
  assert.ok(flank.casualties > spearFlank.casualties, 'flanked pike worse than spear');
  assert.ok(rear.casualties >= flank.casualties);
  assert.ok(flank.cavCasualties < frontal.cavCasualties * 0.6, 'horse pays little on flank');
  // Melee factors tell the same story.
  assert.ok(pikeMeleeFactor({ enemyMounted: true, angle: 0, cohesion: 0.95 }) > 1.9);
  assert.ok(pikeMeleeFactor({ enemyMounted: true, angle: 1.8, cohesion: 0.95 }) < 1.0);
  assert.ok(pikeMeleeFactor({ enemyMounted: true, angle: 3.1, cohesion: 0.95 }) < 0.9);
  assert.ok(pikeCavGrindFactor({ angle: 0, cohesion: 0.95 }) < 0.6);
  assert.ok(pikeCavGrindFactor({ angle: 1.8, cohesion: 0.95 }) > 0.9);
});

test('infantry melee: push of pike frontal, clumsy flanked, points ranks bear', () => {
  assert.ok(pikePushFactor({ angle: 0, cohesion: 0.95 }) > 1.25);
  assert.ok(pikePushFactor({ angle: 1.8, cohesion: 0.95 }) < 0.8);
  const inf = pikeMeleeFactor({ enemyMounted: false, angle: 0, cohesion: 0.95 });
  assert.ok(inf > 0.95 && inf < 1.1, `kill rate unremarkable, push is the weapon: ${inf}`);
  assert.ok(pikeMeleeFactor({ enemyMounted: false, angle: 1.8, cohesion: 0.95 }) < 0.75);
  // 4-rank pike line: more weapons bear than 3-rank spear line, same men.
  const pikeMen = meleeContactMen({ men: 90, ranks: 4, formation: 'line', weapon: 'pike' });
  const spearMen = meleeContactMen({ men: 90, ranks: 3, formation: 'line', weapon: 'spear' });
  assert.ok(pikeMen > spearMen, `${pikeMen} vs ${spearMen}`);
  assert.equal(formationRanks({ men: 80, formation: 'line', weapon: 'pike' }), 4);
  assert.equal(formationRanks({ men: 80, formation: 'line', weapon: 'spear' }), 3);
  for (let rank = 0; rank < PIKE_POINT_RANKS; rank++)
    assert.notEqual(contactRole({ rank, formation: 'line', weapon: 'pike' }), 'ready',
      `rank ${rank} presents points`);
  assert.equal(contactRole({ rank: PIKE_POINT_RANKS, formation: 'line', weapon: 'pike' }), 'ready');
  assert.equal(meleePoseFor({ role: 'support', weapon: 'pike', shield: true, formation: 'line' }), 'thrust');
  assert.equal(meleePoseFor({ role: 'fight', weapon: 'pike', shield: true, formation: 'schiltron', braced: true, enemyMounted: true }), 'point');
});

test('missile vulnerability: dense static block is the Falkirk target', () => {
  const stat = pikeMissileFactor({ formation: 'schiltron', speed: 0 });
  const moving = pikeMissileFactor({ formation: 'schiltron', speed: 0.8 });
  assert.ok(stat > 1.15 && moving > 1.05 && moving < stat);
  assert.equal(pikeMissileFactor({ formation: 'loose', speed: 0 }), 1);
});

test('cohesion: rough/woods/marsh, running, turning, casualties disorder the block', () => {
  const open = pikeCohesion({ formation: 'schiltron', speed: 0.6, ground: 'open' });
  for (const ground of ['rough', 'woods', 'marsh', 'mud', 'crossing']) {
    const c = pikeCohesion({ formation: 'schiltron', speed: 0.6, ground });
    console.log(`[pike cohesion] open=${open.toFixed(2)} ${ground}=${c.toFixed(2)} speedF=${pikeGroundSpeedFactor(ground)}`);
    assert.ok(c < open * 0.8, `${ground} disorders`);
    assert.ok(pikeGroundSpeedFactor(ground) < 1, `${ground} slows`);
  }
  assert.ok(pikeCohesion({ formation: 'schiltron', speed: 0.6, ground: 'woods' }) < 0.6);
  // Drilled walking advance keeps cohesion; running does not.
  assert.ok(open > 0.9, 'moving schiltron stays dressed at a walk');
  assert.ok(pikeCohesion({ formation: 'line', speed: 2.4 }) < 0.55);
  assert.ok(pikeCohesion({ formation: 'line', speed: 0.6, turnRate: pikeTurnRate('line') })
    < pikeCohesion({ formation: 'line', speed: 0.6 }) * 0.85, 'turning disorders');
  assert.ok(pikeCohesion({ formation: 'column', speed: 0 }) < 0.5, 'column: points upright');
  assert.ok(pikeCohesion({ formation: 'loose', speed: 0 }) < 0.3);
  assert.ok(pikeDisorderTarget({ formation: 'schiltron', flankContact: true }) > 0.55);
  assert.ok(pikeDisorderTarget({ formation: 'schiltron', speed: 0.6, ground: 'woods' }) > 0.4);
  // Surface-code mapping (terrain-field Surface codes).
  assert.equal(pikeGroundFromSurface(0, 0.6), 'woods');
  assert.equal(pikeGroundFromSurface(4, 0), 'marsh');
  assert.equal(pikeGroundFromSurface(2, 0), 'rough');
  assert.equal(pikeGroundFromSurface(0, 0), 'open');
});

test('advance speed + turning cost vs ordinary spear foot', () => {
  const baseSpeed = UNITS.schiltronSpearman.speed; // 1.35
  const schilWalk = baseSpeed * pikeAdvanceFactor('schiltron');
  const schilRun = Math.min(baseSpeed * 1.95 * pikeAdvanceFactor('schiltron'), pikeSpeedCap('schiltron'));
  const lineRun = Math.min(baseSpeed * 1.95 * pikeAdvanceFactor('line'), pikeSpeedCap('line'));
  const spearRun = baseSpeed * 1.95;
  console.log(`[pike speed] schiltron walk=${schilWalk.toFixed(2)} run=${schilRun.toFixed(2)} ` +
    `line run=${lineRun.toFixed(2)} spear line run=${spearRun.toFixed(2)} m/s`);
  assert.ok(schilWalk < 0.7 && schilRun < 1.3, 'slow advance, no running with points levelled');
  assert.ok(lineRun < spearRun * 0.55);
  assert.ok(pikeAdvanceFactor('column') > pikeAdvanceFactor('line'), 'column marches faster, points up');
  const turn90 = pikeTurnTime('schiltron', Math.PI / 2);
  const foot90 = (Math.PI / 2) / 1.05;
  console.log(`[pike turn] 90deg schiltron=${turn90.toFixed(1)}s line=${pikeTurnTime('line', Math.PI / 2).toFixed(1)}s foot=${foot90.toFixed(1)}s`);
  assert.ok(turn90 > foot90 * 2.5, 'wheeling pikes takes >2.5x ordinary foot');
  assert.ok(pikeTurnRate('column') > pikeTurnRate('schiltron'));
});
