// Split from target-ammo-general.test.mjs (#43 step 4): ammunition choices (melee / withdraw / resupply at own wagons).
// Tests moved without changing them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ammoChoice, resupplyRatePerS, supplyOwnerSide } from '../src/command.ts';
import { mulberry32 } from '../src/ballistics.ts';

const ammoBase = {
  ammo: 0, maxAmmo: 34, weaponAmmo: 34, artillery: false, mounted: false,
  melee: 0.82, plan: 'hold', objectiveType: 'rout', enemyDist: 120,
  enemyWavering: false, engaged: false, wagonDist: 80, morale: 70,
  onWall: false,
};

test('ammo: resupply at own wagons, melee when pressed, withdraw when dry and weak', () => {
  assert.equal(ammoChoice({ ...ammoBase, ammo: 20 }).choice, 'fight',
    'ammunition in hand: keep shooting');
  assert.equal(ammoChoice(ammoBase).choice, 'resupply',
    'dry longbowmen, baggage 80m behind: go back for arrows');
  assert.equal(ammoChoice({ ...ammoBase, enemyDist: 30 }).choice, 'melee',
    'enemy on top of them: hatchets out');
  assert.equal(ammoChoice({ ...ammoBase, enemyDist: 60, enemyWavering: true,
    wagonDist: null }).choice, 'melee', 'wavering enemy, no wagons: finish by hand');
  assert.equal(ammoChoice({ ...ammoBase, melee: 0.6, plan: 'screen',
    wagonDist: null }).choice, 'withdraw',
    'dry crossbowmen, no wagons: fall back on the general');
  assert.equal(ammoChoice({ ...ammoBase, wagonDist: null }).choice, 'fight',
    'holding the slope dry: stay, sidearms if reached');
  assert.equal(ammoChoice({ ...ammoBase, engaged: true }).choice, 'melee');
  assert.equal(ammoChoice({ ...ammoBase, morale: 20, enemyDist: 30 }).choice,
    'withdraw', 'dry and shaken: do not charge');
});

test('ammo: era and scenario shape (pilum, guns, walls, raid plans)', () => {
  assert.equal(ammoChoice({ ...ammoBase, weaponAmmo: 1, maxAmmo: 1 }).choice,
    'melee', 'pilum spent: the legion charges, no wagon trip');
  assert.equal(ammoChoice({ ...ammoBase, artillery: true, melee: 0.5,
    wagonDist: 150 }).choice, 'resupply', 'guns limber to the wagon park');
  assert.equal(ammoChoice({ ...ammoBase, artillery: true, melee: 0.5,
    wagonDist: null, enemyDist: 100 }).choice, 'withdraw',
    'dry guns retire, never charge');
  assert.equal(ammoChoice({ ...ammoBase, onWall: true, plan: 'wall' }).choice,
    'fight', 'wall archers stay on the wall');
  for (const plan of ['raid', 'escape', 'column', 'decoy', 'ladder', 'ambush'])
    assert.equal(ammoChoice({ ...ammoBase, plan }).choice, 'none',
      `${plan}: objective movement owns the unit`);
  assert.equal(ammoChoice({ ...ammoBase, ammo: 3, wagonDist: 30,
    enemyDist: 140 }).choice, 'resupply', 'top up in a lull, wagons close');
  assert.equal(ammoChoice({ ...ammoBase, ammo: 3, wagonDist: 30,
    enemyDist: 80 }).choice, 'fight', 'pressed: spend the last volleys');
  assert.ok(resupplyRatePerS({ artillery: false, smoke: 0 })
    > resupplyRatePerS({ artillery: false, smoke: 1 }),
    'arrow bundles faster than cartridges');
  assert.ok(resupplyRatePerS({ artillery: false, smoke: 1 })
    > resupplyRatePerS({ artillery: true, smoke: 1 }),
    'shot and shell slowest');
});

test('ammo: wagon ownership by spawn centroid (no resupply in enemy camp)', () => {
  const a = { x: 0, z: 110 }, b = { x: 0, z: -110 };
  assert.equal(supplyOwnerSide(-52, 134, a, b), 'a', 'English baggage is English');
  assert.equal(supplyOwnerSide(104, -55, a, b), 'b', 'Ottoman supply park is Ottoman');
  assert.equal(supplyOwnerSide(8, -128, { x: 0, z: -100 }, { x: 0, z: 110 }), 'a',
    'Crecy wagon park belongs to the slope defenders');
});

test('ammo seeded sweep: choice always sane for the situation', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const rng = mulberry32(seed * 104729);
    const o = {
      ...ammoBase,
      ammo: Math.floor(rng() * 36), plan: ['hold', 'advance', 'screen', 'defend', 'flank'][Math.floor(rng() * 5)],
      enemyDist: 15 + rng() * 220, enemyWavering: rng() < 0.3,
      engaged: rng() < 0.2, morale: 10 + rng() * 85,
      wagonDist: rng() < 0.5 ? null : 20 + rng() * 260,
      melee: 0.45 + rng() * 0.8, artillery: rng() < 0.2,
    };
    const { choice } = ammoChoice(o);
    if (o.ammo > Math.max(2, o.maxAmmo * 0.25))
      assert.equal(choice, 'fight', `seed ${seed}: stocked units fight`);
    if (choice === 'resupply')
      assert.ok(o.wagonDist !== null && o.enemyDist > 55 && !o.engaged,
        `seed ${seed}: resupply only with wagons and no contact`);
    if (o.artillery) assert.notEqual(choice, 'melee',
      `seed ${seed}: guns never charge`);
    if (o.engaged && o.ammo <= 1) assert.equal(choice, 'melee',
      `seed ${seed}: contact means sidearms`);
  }
});
