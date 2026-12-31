// The five navies: rosters, prices and buying a fleet (src/naval/navies.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { SIZES } from '../src/naval/data.ts';
import { FACTIONS, NAVIES, canAdd, checkFleet, fleetList, pickCost, shipCount, shipType, suggestFleet } from '../src/naval/navies.ts';

test('every navy has six or more ship types with unique ids and sane numbers', () => {
  const ids = new Set();
  for (const f of FACTIONS) {
    const n = NAVIES[f];
    assert.ok(n.ships.length >= 6, f);
    assert.equal(new Set(n.names).size, n.names.length, `${f} repeats a ship name`);
    for (const s of n.ships) {
      assert.ok(!ids.has(s.id), s.id); ids.add(s.id);
      assert.equal(shipType(s.id), s);
      for (const k of ['len', 'speed', 'turn', 'guns', 'weight', 'range', 'reload', 'hull', 'crew', 'cost', 'max']) assert.ok(s[k] > 0, `${s.id} ${k}`);
    }
    for (const h of n.buy) assert.ok(n.ships.some(s => s.hullId === h), `${f} buys a ${h} it does not have`);
  }
});

test('the Americans have no ship of the line of their own', () => {
  const big = NAVIES.us.ships.filter(s => ['first', 'eighty', 'third', 'sixtyfour', 'fifty'].includes(s.hullId));
  assert.deepEqual(big.map(s => s.colours), ['france']);
});

test('bigger ships cost more, and a 74 is the measure', () => {
  for (const f of FACTIONS) {
    const s = NAVIES[f].ships.filter(q => q.colours === f && !q.oars);
    for (const a of s) for (const b of s) if (a.hull > b.hull * 1.3 && a.guns > b.guns) assert.ok(a.cost > b.cost, `${a.id} ${a.cost} against ${b.id} ${b.cost}`);
  }
  assert.ok(Math.abs(shipType('britain-third').cost - 100) <= 10);
});

test('suggested fleets are legal, spend most of the points and never change', () => {
  for (const f of FACTIONS) for (const size of Object.keys(SIZES)) {
    const p = suggestFleet(f, size);
    assert.equal(checkFleet(f, p, size), '', `${f} ${size}`);
    assert.ok(pickCost(p) >= SIZES[size].points * .85 || shipCount(p) === SIZES[size].maxShips, `${f} ${size} spends ${pickCost(p)}`);
    assert.deepEqual(p, suggestFleet(f, size));
    assert.equal(fleetList(p).length, shipCount(p));
  }
});

test('illegal fleets are refused with a reason', () => {
  assert.match(checkFleet('britain', {}, 'fleet'), /at least one/);
  assert.match(checkFleet('britain', { 'britain-first': 2 }, 'fleet'), /At most 1/);
  assert.match(checkFleet('britain', { 'france-third': 1 }, 'fleet'), /not in this navy/);
  assert.match(checkFleet('britain', { 'britain-third': 3 }, 'skirmish'), /Over by/);
  assert.match(checkFleet('britain', { 'britain-third': 1.5 }, 'fleet'), /whole/);
  assert.equal(canAdd({ 'britain-third': 1 }, shipType('britain-third'), 'skirmish'), false);
});
