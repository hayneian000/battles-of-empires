// Split from target-ammo-general.test.mjs (#43 step 4): army-rout collapse adjudication.
// Tests moved without changing them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { armyCollapse, collapseReasonText, collapseThreshold } from '../src/command.ts';
import { mulberry32 } from '../src/ballistics.ts';

const collapseBase = {
  objectiveType: 'rout', battleTime: 300,
  fightingFracA: 0.8, fightingFracB: 0.8,
  routingFracA: 0, routingFracB: 0,
  generalDeadA: false, generalDeadB: false,
};

test('collapse: threshold ends the battle, no straggler hunt', () => {
  assert.equal(armyCollapse(collapseBase), null, 'both armies standing');
  const broken = armyCollapse({ ...collapseBase, fightingFracB: 0.25 });
  assert.equal(broken.collapsedSide, 'b');
  assert.equal(broken.winner, 'a');
  assert.equal(broken.kind, 'threshold');
  assert.match(collapseReasonText(broken, 'the French', 'the English'),
    /only 25% still fight \(break point 26%\)/);
  assert.equal(armyCollapse({ ...collapseBase, battleTime: 30,
    fightingFracB: 0.1 }), null, 'no spawn-instant verdict');
  assert.equal(collapseThreshold('rout', 'a'), 0.26); // tuning-longer
  assert.ok(collapseThreshold('escape', 'b') < collapseThreshold('rout', 'b'),
    'escape objectives keep their story: collapse is only a backstop');
  assert.ok(collapseThreshold('capture', 'b') < collapseThreshold('rout', 'b'),
    'citadel defenders get more rope');
});

test('collapse: routing cascade and dead general, story objectives exempt', () => {
  const cascade = armyCollapse({ ...collapseBase,
    fightingFracB: 0.38, routingFracB: 0.55 }); // tuning-longer cascade point
  assert.equal(cascade.kind, 'routing-cascade',
    'half the army routing: broken though men still live');
  const dead = armyCollapse({ ...collapseBase,
    fightingFracB: 0.33, generalDeadB: true }); // tuning-longer general point
  assert.equal(dead.kind, 'general-dead');
  assert.equal(armyCollapse({ ...collapseBase, objectiveType: 'escape',
    fightingFracB: 0.42, routingFracB: 0.5 }), null,
    'Posada: column wrecked but king out is adjudged by the exit, not cascade');
  assert.equal(armyCollapse({ ...collapseBase, objectiveType: 'raid',
    fightingFracA: 0.38, generalDeadA: true }), null,
    'raid general death is the raid check, not collapse');
  const mutual = armyCollapse({ ...collapseBase,
    fightingFracA: 0.25, fightingFracB: 0.2 });
  assert.equal(mutual.winner, 'a', 'mutual break: more men fighting holds the field');
  assert.equal(armyCollapse({ ...collapseBase,
    fightingFracA: 0.25, fightingFracB: 0.27 }), null,
    'both mauled, neither clearly broken: fight on');
});

test('collapse seeded sweep: verdicts are consistent and monotone', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const rng = mulberry32(seed * 15485863);
    const o = {
      ...collapseBase,
      objectiveType: ['rout', 'survive', 'capture', 'captureHold'][Math.floor(rng() * 4)],
      fightingFracA: rng(), fightingFracB: rng(),
      routingFracA: rng() * 0.7, routingFracB: rng() * 0.7,
      generalDeadA: rng() < 0.3, generalDeadB: rng() < 0.3,
    };
    const read = armyCollapse(o);
    if (read) {
      assert.notEqual(read.winner, read.collapsedSide, `seed ${seed}`);
      const foe = read.collapsedSide === 'a' ? o.fightingFracB : o.fightingFracA;
      assert.ok(foe > read.fightingFrac, `seed ${seed}: winner stronger`);
    }
    // Monotone: weakening side b further never un-breaks b.
    const weaker = armyCollapse({ ...o,
      fightingFracB: Math.max(0, o.fightingFracB - 0.2) });
    if (read?.collapsedSide === 'b')
      assert.equal(weaker?.collapsedSide, 'b', `seed ${seed}: monotone`);
  }
});
