// Six army lists for the American war (#33, part 1): the numbers agreed in the
// Issue, the picking rules, the computer's shopping and the placement.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ARMIES, ARMY_GUNS, ARMY_RULES, ARMY_UNITS, ARMY_UNIT_DEFS, ARMY_WEAPONS,
  armyBattle, availableUnits, buyArmy, checkArmy, deployArmy, pickCost,
} from '../src/data/armies/index.ts';
import { customBattleScenario } from '../src/data/custom.ts';
import { FACTION_TRAITS } from '../src/data/factions.ts';
import { FLAG_INFO, flagKeyFor, sideColor } from '../src/flags.ts';
import { deployableOptions } from '../src/deployment-core.ts';
import { UNITS } from '../src/data/units/index.ts';
import { ARTILLERY, WEAPONS } from '../src/data/weapons/index.ts';

// key men morale points limit(0 = none) from-year, as in Issue #33.
const TABLE = `
usContinental 64 68 140 0 1776
usState 64 62 130 0 1776
usMilitia 72 54 100 0 1776
usDelaware 60 82 170 2 1776
usVeteran 64 76 165 0 1778
usGuard 40 88 110 1 1776
usRifle 40 70 115 4 1776
usLight 48 82 155 3 1777
usHorse 30 62 75 2 1776
usDragoon 34 74 125 3 1777
usLegion 32 82 130 1 1778
usGun3 20 72 75 3 1776
usGun6 24 74 110 3 1776
usGun12 26 74 135 1 1776
usGeneral 14 90 0 1 1776
gbLine 64 76 160 0 1776
gbGrenadier 56 86 170 3 1776
gbGuards 56 90 175 1 1776
gbHighland 60 82 175 2 1776
gbLight 48 80 140 4 1776
gbLoyalist 64 66 125 0 1776
gbRangers 40 74 95 2 1776
gbLoyalMilitia 72 52 90 0 1776
gbDragoon 36 78 150 3 1776
gbLegion 34 74 125 2 1778
gbGun3 20 76 75 3 1776
gbGun6 24 76 115 3 1776
gbGun12 26 76 140 2 1776
gbGeneral 14 92 0 1 1776
deMusketeer 64 79 150 0 1776
deFusilier 64 76 145 0 1776
deGarrison 64 64 115 0 1776
deGrenadier 56 87 160 4 1776
deJager 40 80 115 4 1776
deLight 48 76 120 1 1776
deDragoon 48 78 95 1 1776
deMounted 26 80 90 1 1777
deGun3 20 76 75 3 1776
deGun6 24 76 115 2 1776
deGeneral 14 91 0 1 1776
frLine 64 75 145 0 1778
frGrenadier 56 86 160 3 1778
frChasseur 48 78 125 3 1778
frDeuxPonts 64 81 160 1 1778
frColonial 64 66 125 0 1778
frVolunteers 52 74 125 1 1779
frHussar 36 82 145 2 1780
frDragoon 38 78 160 0 1778
frHeavy 36 84 180 2 1778
frGun4 20 77 85 3 1778
frGun8 24 77 125 3 1778
frGun12 26 77 140 2 1778
frGeneral 14 91 0 1 1778
snWarrior 48 73 135 0 1776
snYoung 52 63 125 0 1776
snVeteran 40 84 135 3 1776
snRifle 36 74 110 2 1776
snScout 28 75 75 2 1776
snBrant 44 78 125 1 1777
snChief 20 90 0 1 1776
ckWarrior 48 72 130 0 1776
ckTown 56 60 125 0 1776
ckCanoe 44 83 145 2 1776
ckHunter 36 72 110 3 1776
ckScout 28 74 70 2 1776
ckLeader 20 89 0 1 1776`.trim().split('\n').map(l => l.split(' '));
const ALL = Object.values(ARMIES);
const YEARS = [1776, 1777, 1778, 1779, 1780, 1781];
const total = pick => Object.values(pick).reduce((a, b) => a + b, 0);

test('every unit matches the agreed table, and nothing is missing', () => {
  assert.deepEqual(Object.keys(ARMY_UNITS).sort(), TABLE.map(r => r[0]).sort());
  for (const [key, ...want] of TABLE) {
    const u = ARMY_UNITS[key];
    assert.deepEqual([u.def.men, u.def.morale, u.cost, u.limit, u.from], want.map(Number), key);
  }
});

test('units are complete and registered in the game under their own keys', () => {
  for (const [key, d] of Object.entries(ARMY_UNIT_DEFS)) {
    assert.equal(UNITS[key], d, `${key} is the unit the game uses`);
    assert.equal(d.quality, 1, `${key}: drill belongs in the weapon, nerve in morale`);
    assert.ok(d.name && d.note && ARMY_UNITS[key].dress, `${key} has its words`);
    if (d.missile) assert.ok(WEAPONS[d.missile], `${key}: ${d.missile}`);
    if (d.artillery) assert.ok(ARTILLERY[d.artillery], `${key}: ${d.artillery}`);
    assert.equal(!!d.artillery, ARMY_UNITS[key].role === 'guns', key);
    assert.equal(!!d.general, ARMY_UNITS[key].role === 'general', key);
  }
  for (const k of Object.keys(ARMY_WEAPONS)) assert.equal(WEAPONS[k], ARMY_WEAPONS[k], k);
  for (const k of Object.keys(ARMY_GUNS)) assert.equal(ARTILLERY[k], ARMY_GUNS[k], k);
  for (const a of ALL) assert.equal(a.units.filter(u => u.role === 'general').length, 1, a.name);
});

test('militia and the Native nations cannot form square; the nations have no horse or guns', () => {
  for (const k of ['usMilitia', 'gbLoyalMilitia']) assert.ok(!ARMY_UNIT_DEFS[k].formations.includes('square'), k);
  assert.ok(ARMY_UNIT_DEFS.usContinental.formations.includes('square'));
  for (const id of ['sixNations', 'cherokee']) for (const u of ARMIES[id].units) {
    assert.ok(!u.def.formations.includes('square'), u.key);
    assert.ok(!u.def.mounted && !u.def.artillery, u.key);
  }
});

test('the checker names each broken rule and passes a legal army', () => {
  const us = ARMIES.us, y = { year: 1776 };
  const bad = (pick, opt, re) => assert.match(checkArmy(us, pick, opt).join(' '), re);
  assert.deepEqual(checkArmy(us, { usContinental: 4, usMilitia: 2, usRifle: 2, usGun6: 1 }, y), []);
  bad({}, y, /at least one/);
  bad({ usGuard: 2 }, y, /at most 1/);
  bad({ usVeteran: 1 }, y, /from 1778/);
  bad({ usGun3: 2, usGun6: 2 }, y, /3 batteries/);
  bad({ usContinental: 13 }, y, /over the 1800/);
  bad({ usMilitia: 16 }, { year: 1776, budget: 9999 }, /16 units/);
  bad({ gbLine: 1 }, y, /not in the United States list/);
  bad({ usGeneral: 1 }, y, /general is free/);
  bad({ usMilitia: -1 }, y, /whole number/);
  bad({ usMilitia: 1 }, { year: 1790 }, /1776 to 1781/);
  bad({ usMilitia: 1 }, { year: 1776.5 }, /1776 to 1781/);
  assert.match(checkArmy(ARMIES.france, { frLine: 1 }, y).join(' '), /joins the war in 1778/);
  assert.match(checkArmy(ARMIES.france, { frHeavy: 1 }, { year: 1780 }).join(' '), /never came to America/);
  assert.deepEqual(checkArmy(ARMIES.france, { frHeavy: 1 }, { year: 1780, europe: true }), []);
});

test('the computer buys a legal, mixed, repeatable army close to budget', () => {
  for (const a of ALL) for (const year of YEARS) for (const budget of [900, 1800]) for (const europe of [false, true]) {
    const opt = { year, budget, europe }, tag = `${a.name} ${year} ${budget}`;
    const pick = buyArmy(a, opt);
    if (year < a.from) { assert.deepEqual(pick, {}, tag); continue; }
    assert.deepEqual(checkArmy(a, pick, opt), [], tag);
    assert.deepEqual(buyArmy(a, opt), pick, `${tag} is repeatable`);
    assert.ok(pickCost(a, pick) >= budget * .9, `${tag} spends ${pickCost(a, pick)}`);
    const roles = new Set(availableUnits(a, opt).map(u => u.role));
    const by = r => a.units.filter(u => u.role === r).reduce((n, u) => n + (pick[u.key] || 0), 0);
    // Half of a full army; a small one still needs its one gun and one troop of horse.
    assert.ok(by(roles.has('infantry') ? 'infantry' : 'light') >= total(pick) * (budget === 1800 ? .5 : .4), `${tag} is mostly its main fighters`);
    if (budget === 1800) for (const r of roles) assert.ok(by(r) > 0, `${tag} has ${r}`);
  }
});

test('placement goes by role: skirmishers ahead, guns forward, horse on the wings, general behind', () => {
  for (const a of ALL) for (const side of ['a', 'b']) {
    const spawns = deployArmy(a, buyArmy(a, { year: 1781 }), side);
    const ahead = s => (side === 'a' ? 92 - s.z : s.z + 92);   // metres in front of the line
    const of = r => spawns.filter(s => ARMY_UNITS[s.def].role === r);
    for (const s of of('light').slice(0, 5)) { assert.ok(ahead(s) > 0, `${a.name} ${s.def}`); assert.equal(s.formation, 'loose'); }
    for (const s of of('guns')) assert.ok(ahead(s) > 0 && s.plan === 'hold', `${a.name} ${s.def}`);
    for (const s of of('cavalry')) assert.ok(Math.abs(s.x) > 100 && s.plan === 'flank', `${a.name} ${s.def}`);
    assert.equal(of('general').length, 1);
    assert.ok(spawns.every(s => ahead(s) >= ahead(of('general')[0])), `${a.name}: general at the back`);
  }
});

test('no two units start on top of each other, even in the largest army of one kind', () => {
  const picks = ALL.flatMap(a => [
    ...YEARS.filter(y => y >= a.from).map(y => [a, buyArmy(a, { year: y })]),
    [a, { [a.units[0].key]: 15 }],
  ]);
  picks.push([ARMIES.us, { usRifle: 4, usLight: 3, usDragoon: 3, usGun6: 3, usState: 2 }]);
  for (const [a, pick] of picks) {
    const s = deployArmy(a, pick, 'a');
    assert.equal(s.length, total(pick) + 1);
    for (const u of s) assert.ok(Math.abs(u.x) < 200 && Math.abs(u.z) < 160, `${a.name} ${u.def} is on the field`);
    for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++)
      assert.ok(Math.hypot(s[i].x - s[j].x, s[i].z - s[j].z) >= 13, `${a.name}: ${s[i].def} and ${s[j].def}`);
  }
});

test('any two armies make a legal battle at about equal points, with no doctrine bonus', () => {
  const base = customBattleScenario(1, 0, false, 1);
  const cost = (sc, side) => sc.units.filter(u => u.side === side).reduce((n, u) => n + ARMY_UNITS[u.def].cost, 0);
  for (const a of ALL) for (const b of ALL) {
    const pick = buyArmy(a, { year: 1780, against: b.id });
    const sc = armyBattle(base, { mine: a.id, enemy: b.id, year: 1780, pick, scale: 1.5, enemyScale: 1.15 });
    const tag = `${a.name} v ${b.name}`;
    assert.equal(sc.id, 'custom');
    assert.ok(cost(sc, 'b') >= cost(sc, 'a') * .9 && cost(sc, 'b') <= cost(sc, 'a'), tag);
    assert.notEqual(sc.colorA, sc.colorB, tag);
    for (const s of ['a', 'b']) assert.equal(FACTION_TRAITS[sc.factionIds[s]], undefined, tag);
    assert.ok(sc.units.every(u => Math.abs(u.scale - (u.side === 'a' ? 1.5 : 1.725)) < 1e-9), tag);
    assert.equal(sc.units.some(u => u.def === 'snBrant') && ['britain', 'german'].some(x => [a.id, b.id].includes(x)), false,
      `${tag}: Brant's men do not fight their own side`);
  }
  // One militia regiment still meets an enemy.
  const tiny = armyBattle(base, { mine: 'us', enemy: 'france', year: 1778, pick: { usMilitia: 1 } });
  assert.ok(tiny.units.filter(u => u.side === 'b').length >= 2);
  assert.match(checkArmy(ARMIES.sixNations, { snBrant: 1 }, { year: 1780, against: 'britain' }).join(' '), /will not fight/);
});

test('ordinary foot can dig in; picked, light and mounted troops cannot', () => {
  const can = key => { const d = UNITS[key];
    return deployableOptions('custom', { defKey: key, side: 'a', mounted: d.mounted, artillery: !!d.artillery, general: d.general }); };
  for (const k of ['usContinental', 'usMilitia', 'gbLine', 'deMusketeer', 'frLine']) assert.deepEqual(can(k), ['earthwork', 'cheval'], k);
  for (const k of ['gbGrenadier', 'usRifle', 'gbDragoon', 'snWarrior', 'usGeneral']) assert.deepEqual(can(k), [], k);
  assert.deepEqual(can('usGun6'), ['gabion']);
});

test('each army flies its own flag, whichever side it is on', () => {
  const want = { us: 'grandUnion', britain: 'redcoats', german: 'plainColours', france: 'france', sixNations: 'plainColours', cherokee: 'plainColours' };
  for (const a of ALL) for (const side of ['a', 'b']) assert.equal(flagKeyFor('custom', side, a.name), want[a.id], a.name);
});

test('20,000 random legal armies: nobody overlaps, everyone is on the field', () => {
  // The cases the review of #34 found: no line infantry, and mostly cavalry.
  const picks = [
    [ARMIES.us, { usRifle: 4, usLight: 2, usGun3: 1, usGun12: 1 }],
    [ARMIES.france, { frDragoon: 7, frHeavy: 2 }],
  ];
  let seed = 33;
  const rnd = n => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  while (picks.length < 20000) {
    const a = ALL[rnd(ALL.length)], opt = { year: Math.max(a.from, YEARS[rnd(6)]), europe: rnd(2) === 1 };
    const units = availableUnits(a, opt), pick = {};
    for (let i = 0, want = 1 + rnd(15); i < want; i++) {
      const u = units[rnd(units.length)], next = { ...pick, [u.key]: (pick[u.key] || 0) + 1 };
      if (!checkArmy(a, next, opt).length) pick[u.key] = next[u.key];
    }
    if (total(pick)) picks.push([a, pick]);
  }
  for (const [a, pick] of picks) {
    const s = deployArmy(a, pick, 'a'), tag = () => `${a.name} ${JSON.stringify(pick)}`;
    for (const u of s) if (Math.abs(u.x) >= 200 || Math.abs(u.z) >= 160) assert.fail(`${tag()}: ${u.def} is off the field at ${u.x}, ${u.z}`);
    for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) {
      const d = Math.hypot(s[i].x - s[j].x, s[i].z - s[j].z);
      if (d < 13) assert.fail(`${tag()}: ${s[i].def} and ${s[j].def} are ${d.toFixed(1)} m apart`);
    }
  }
});

test('the two sides never share a colour on the strength bar and small map', () => {
  // Distance in CIE Lab: about 25 is a difference nobody can miss.
  const lab = hex => {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map(c => (c > .04045 ? ((c + .055) / 1.055) ** 2.4 : c / 12.92));
    const f = t => (t > .008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    const x = f((.4124 * r + .3576 * g + .1805 * b) / .9505), y = f(.2126 * r + .7152 * g + .0722 * b),
      z = f((.0193 * r + .1192 * g + .9505 * b) / 1.089);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  };
  const base = customBattleScenario(1, 0, false, 1);
  const GRASS = '#5b7a3a';   // the small map's ground
  for (const a of ALL) for (const b of ALL) {
    const sc = armyBattle(base, { mine: a.id, enemy: b.id, year: 1780, pick: buyArmy(a, { year: 1780 }) });
    const [p, q] = [sideColor(sc, 'a'), sideColor(sc, 'b')];
    assert.match(p, /^#[0-9a-f]{6}$/);
    for (const [x, y] of [[p, q], [p, GRASS], [q, GRASS]])
      assert.ok(Math.hypot(...lab(x).map((v, i) => v - lab(y)[i])) >= 25, `${a.name} v ${b.name}: ${x} and ${y} look alike`);
  }
  // Every other battle keeps its flag colours.
  assert.equal(sideColor(base, 'a'), FLAG_INFO.redcoats.primary);
  assert.equal(sideColor(base, 'b'), FLAG_INFO.bluecoats.primary);
});
