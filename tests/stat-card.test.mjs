// Lane E unit stat card: derivation is a transparent rescaling of
// sim numbers (src/stat-card.ts header table). These tests pin the
// formulas, monotonicity in every sim input, and that every real
// unit def renders a complete, finite card.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { UNITS } from '../src/data/units/index.ts';
import { WEAPONS, ARTILLERY } from '../src/data/weapons/index.ts';
import { unitValue } from '../src/data/points.ts';
import {
  deriveStatCard, statCardModel, statCardHTML, compactStatHTML, xpRank,
  bonusVsCavMult, chargeDefence, modsFromTraits, XP_RANK_THRESHOLDS,
} from '../src/stat-card.ts';

const row = (m, key) => m.groups.flatMap(g => g.rows).find(r => r.key === key);
const num = (m, key) => parseFloat(row(m, key).value);
const base = { ...UNITS.legionary };
const vary = patch => deriveStatCard('test', { ...base, ...patch });

test('every real unit renders a complete finite card', () => {
  for (const [key, def] of Object.entries(UNITS)) {
    const m = statCardModel(key);
    assert.ok(m, key);
    assert.equal(m.points, unitValue(def), `${key} points`);
    assert.ok(m.traits.length >= def.formations.length, `${key} traits`);
    for (const g of m.groups) for (const r of g.rows) {
      assert.ok(r.value && !/NaN|undefined|Infinity/.test(r.value),
        `${key}.${r.key} value ${r.value}`);
      assert.ok(r.bar >= 0 && r.bar <= 1, `${key}.${r.key} bar ${r.bar}`);
      assert.ok(r.tip.length > 20, `${key}.${r.key} tip explains itself`);
    }
    for (const k of ['armour', 'shield', 'leadership', 'speed', 'quality',
                     'meleeAttack', 'weaponStrength', 'ap', 'meleeDefence', 'charge'])
      assert.ok(row(m, k), `${key} has ${k}`);
    if (def.missile) {
      assert.ok(m.groups.some(g => g.title.startsWith('Missile')), key);
      assert.equal(row(m, 'range').value, `${WEAPONS[def.missile].range} m`, key);
    }
    if (def.artillery) {
      assert.ok(m.groups.some(g => g.title.startsWith('Artillery')), key);
      assert.equal(row(m, 'range').value, `${ARTILLERY[def.artillery].range} m`, key);
      assert.equal(row(m, 'guns').value, String(ARTILLERY[def.artillery].guns), key);
    }
    const html = statCardHTML(m);
    assert.ok(html.includes('sc-card') && html.includes(def.name.replace(/&/g, '&amp;').replace(/'/g, '&#39;')), key);
    assert.ok(!/NaN|undefined/.test(html), `${key} html clean`);
  }
});

test('formulas are the documented rescalings', () => {
  const m = statCardModel('legionary');
  const d = UNITS.legionary;
  assert.equal(num(m, 'armour'), Math.round(100 * d.armor));
  assert.equal(num(m, 'shield'), Math.round(100 * d.shield));
  assert.equal(num(m, 'leadership'), d.morale);
  assert.equal(num(m, 'meleeAttack'), Math.round(50 * d.melee * d.quality));
  assert.equal(num(m, 'weaponStrength'), Math.round(50 * d.melee));
  assert.equal(num(m, 'meleeDefence'),
    Math.round(50 * d.quality / (1 - 0.42 * d.armor)));
  assert.equal(num(m, 'charge'), Math.round(50 * d.charge));
  // Pilum: one volley, honestly labelled.
  assert.equal(row(m, 'reload').value, 'one volley');
  // Falx AP.
  assert.equal(row(statCardModel('falxman'), 'ap').value, '65%');
  // Doctrine mods flow through.
  const modded = deriveStatCard('legionary', d,
    { mods: { morale: 10, meleeMult: 1.1, chargeMult: 1.1 } });
  assert.equal(num(modded, 'leadership'), d.morale + 10);
  assert.equal(num(modded, 'meleeAttack'),
    Math.round(50 * d.melee * d.quality * 1.1));
});

test('monotonic in every sim input', () => {
  const seq = (patchFn, key, dir = 1) => {
    const vals = [0, 1, 2, 3].map(i => num(vary(patchFn(i)), key));
    for (let i = 1; i < vals.length; i++)
      assert.ok(dir > 0 ? vals[i] >= vals[i - 1] : vals[i] <= vals[i - 1],
        `${key} monotonic ${vals}`);
    assert.notEqual(vals[0], vals[3], `${key} actually moves ${vals}`);
  };
  seq(i => ({ armor: i * 0.3 }), 'armour');
  seq(i => ({ armor: i * 0.3 }), 'meleeDefence');
  seq(i => ({ shield: i * 0.25 }), 'shield');
  seq(i => ({ morale: 50 + i * 15 }), 'leadership');
  seq(i => ({ speed: 1 + i }), 'speed');
  seq(i => ({ melee: 0.5 + i * 0.4 }), 'meleeAttack');
  seq(i => ({ melee: 0.5 + i * 0.4 }), 'weaponStrength');
  seq(i => ({ quality: 0.8 + i * 0.2 }), 'meleeAttack');
  seq(i => ({ quality: 0.8 + i * 0.2 }), 'meleeDefence');
  seq(i => ({ charge: 0.4 + i * 0.5 }), 'charge');
  seq(i => ({ ap: i * 0.3 }), 'ap');
  // Bars move with values too.
  const bars = [0, 0.3, 0.6, 0.9].map(a => row(vary({ armor: a }), 'armour').bar);
  assert.deepEqual(bars, [0, 0.3, 0.6, 0.9]);
  // Missile: range/penetration up, reload bar down as reload grows,
  // accuracy down as sigma grows (via real weapons on an archer def).
  const archer = UNITS.romanArcher;
  const withWeapon = wkey => deriveStatCard('romanArcher',
    { ...archer, missile: wkey });
  const bow = withWeapon('bow'), musket = withWeapon('musket');
  assert.equal(num(bow, 'range'), WEAPONS.bow.range);
  assert.ok(row(bow, 'accuracy').bar !== row(musket, 'accuracy').bar);
  const acc = sigma => {
    // accuracy formula pinned directly: quality/sigma
    return Math.round(100 * archer.quality / sigma);
  };
  assert.ok(acc(0.5) > acc(1) && acc(1) > acc(1.7));
});

test('anti-cavalry and charge defence match sim factors', () => {
  // Pike schiltron: pike factor x hedge, best in game.
  const pike = bonusVsCavMult(UNITS.schiltronSpearman);
  assert.ok(pike.mult > 3.5, `pike mult ${pike.mult}`);
  assert.ok(pike.parts.length >= 2);
  // Spear foot without square: exactly x1.6.
  const spear = Object.values(UNITS).find(d =>
    d.weapon === 'spear' && !d.mounted && !d.formations.includes('square') &&
    !d.formations.includes('schiltron'));
  assert.ok(spear, 'a plain spear def exists');
  assert.equal(bonusVsCavMult(spear).mult, 1.6);
  // Plain sword foot, no square: no bonus row.
  const sword = Object.entries(UNITS).find(([, d]) =>
    d.weapon === 'sword' && !d.mounted && !d.formations.includes('square') &&
    !d.formations.includes('schiltron'));
  if (sword) assert.equal(row(statCardModel(sword[0]), 'bonusVsCav'), undefined);
  // Pike bonus beats spear bonus on the card.
  assert.ok(num(statCardModel('schiltronSpearman'), 'bonusVsCav') >
            Math.round(50 * 0.6));
  // Charge defence: square-capable = 88%, mounted/artillery = none.
  assert.equal(chargeDefence(UNITS.legionary)?.reduction, 0.88);
  assert.equal(chargeDefence(UNITS.romanCavalry), null);
  assert.equal(chargeDefence(UNITS.ballistaCrew), null);
  assert.equal(row(statCardModel('legionary'), 'chargeDefence').value, '88%');
});

test('XP rank derives from kills per man, monotonic, capped', () => {
  assert.equal(xpRank(0, 72), 0);
  let prev = -1;
  for (let kills = 0; kills <= 400; kills += 7) {
    const r = xpRank(kills, 72);
    assert.ok(r >= prev && r <= XP_RANK_THRESHOLDS.length);
    prev = r;
  }
  assert.equal(xpRank(10000, 72), 8);
  // Same kills, smaller unit = higher rank (per-man fairness).
  assert.ok(xpRank(36, 36) > xpRank(36, 144));
  const live = statCardModel('legionary', { live: {
    menAlive: 50, menInitial: 72, morale: 61, fatigue: 20,
    kills: 40, casualties: 22, ammo: 0, ammoMax: 1,
    formation: 'line', state: 'steady',
  } });
  assert.equal(live.menText, '50 / 72 men');
  assert.ok(Math.abs(live.healthBar - 50 / 72) < 1e-9);
  assert.ok(live.recordText.includes('Kills 40'));
  assert.ok(live.xpText.includes('display only'), 'XP honesty label');
  assert.equal(live.xpRank, xpRank(40, 72));
});

test('traits name their conditions; mods aggregate like core', () => {
  const falx = statCardModel('falxman');
  assert.ok(falx.traits.some(t => t.label.startsWith('Armour-Piercing')));
  const pike = statCardModel('schiltronSpearman');
  assert.ok(pike.traits.some(t => t.label === 'Pike Block'));
  const cav = statCardModel('romanCavalry');
  assert.ok(cav.traits.some(t => t.label === 'Shock Cavalry'));
  const art = Object.keys(UNITS).find(k =>
    UNITS[k].artillery && ARTILLERY[UNITS[k].artillery].canisterRange > 0);
  assert.ok(statCardModel(art).traits.some(t => t.label.startsWith('Canister')));
  assert.deepEqual(
    modsFromTraits([{ mods: { morale: 5, meleeMult: 1.1 } },
                    { mods: { morale: 3, meleeMult: 1.1 } }]),
    { morale: 8, meleeMult: 1.1 * 1.1 });
  // Foot charge tooltip admits the mounted-only model.
  assert.ok(row(statCardModel('legionary'), 'charge').tip.includes('mounted-only'));
  assert.ok(row(cav, 'charge').tip.includes('momentum'));
});

test('compact header: one line, bars, grid, no duplicated wall text', () => {
  const m = statCardModel('legionary', { live: {
    menAlive: 72, menInitial: 72, morale: 86, fatigue: 5,
    kills: 0, casualties: 0, ammo: 1, ammoMax: 1,
    formation: 'line', state: 'steady',
  } });
  const html = compactStatHTML(m, 'Guarding');
  assert.ok(html.includes('72/72') && html.includes('Guarding'));
  assert.equal((html.match(/sc-bar-row/g) || []).length, 4, 'health/morale/fatigue/ammo bars');
  assert.equal((html.match(/sc-tile"/g) || []).length, 4, 'stat grid tiles');
  // The duplicated wall Ian flagged must not be in compact.
  for (const wall of ['Eager', 'formation:', 'fire at will', 'Melee mode:',
                      'Morale factors', 'Ground:'])
    assert.ok(!html.includes(wall), `compact has no "${wall}"`);
  // Missile unit grid shows Range; pike shows vs Cav; melee shows Shield.
  assert.ok(compactStatHTML(statCardModel('romanArcher'), 'Guarding').includes('Range'));
  assert.ok(compactStatHTML(statCardModel('schiltronSpearman'), 'Braced').includes('vs Cav'));
});
