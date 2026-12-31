// Guns, shot and damage at sea (src/naval/battle.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { SHOT } from '../src/naval/data.ts';
import { fire, pickTarget, shotValue } from '../src/naval/battle.ts';
import { duel, open, run } from './naval-helper.mjs';

/** Average loss from one broadside over many seeds: [hull, sails, crew] in percent. */
function broadside(set) {
  const sum = [0, 0, 0], n = 30;
  for (let seed = 1; seed <= n; seed++) {
    const { b, o, e } = duel({ seed: seed * 17, d: 60 });
    set(o, e);
    assert.ok(fire(b, o, 0), 'the broadside was fired');
    run(b, 3);
    [e.hull, e.sail, e.crew].forEach((v, i) => { sum[i] += (1 - v) * 100 / n; });
  }
  return sum.map(v => +v.toFixed(2));
}
const shots = Object.fromEntries(Object.keys(SHOT).map(k => [k, broadside(o => { o.shot = k; })]));
const worst = i => Object.keys(shots).reduce((a, k) => (shots[k][i] > shots[a][i] ? k : a));

test('round shot hurts the hull most', () => assert.equal(worst(0), 'ball', JSON.stringify(shots)));
test('chain shot hurts the sails most', () => assert.equal(worst(1), 'chain', JSON.stringify(shots)));
test('grapeshot kills the most crew', () => assert.equal(worst(2), 'grape', JSON.stringify(shots)));

for (const [kind, near, far] of [['ball', 180, 200], ['chain', 125, 145], ['grape', 85, 105]]) test(`a 74 reaches ${near} m but not ${far} m with ${kind}`, () => {
  const reach = d => { const { b, o, e } = duel({ d }); o.shot = kind; return shotValue(b, o, 0, e) > 0; };
  assert.deepEqual([reach(near), reach(far)], [true, false]);
});

test('a side that has fired must reload before it fires again', () => {
  const { b, o } = duel();
  assert.deepEqual([fire(b, o, 0), fire(b, o, 0)], [true, false]);
});
/** Seconds until a side is ready again. */
function reload(team, crew = 1) {
  const { b, o, e } = duel(), s = team ? e : o;
  s.crew = crew; s.load = [0, 0];
  let t = 0;
  while (s.load[0] < 1 && t < 120) { run(b, .05); t += .05; }
  return t;
}
test('a full crew reloads in the time its ship type gives', () => {
  const { o } = duel(), t = reload(0);
  assert.ok(Math.abs(t - o.c.reload) < .2, `${t.toFixed(1)} s, type says ${o.c.reload.toFixed(1)} s`);
});
test('half a crew takes 30% longer to reload', () => {
  const ratio = reload(0, .5) / reload(0);
  assert.ok(Math.abs(ratio - 1.3) < .02, `ratio ${ratio.toFixed(2)}`);
});
test('the enemy takes 15% longer to reload than his ship type gives', () => {
  const { e } = duel(), ratio = reload(1) / e.c.reload;
  assert.ok(Math.abs(ratio - 1.15) < .02, `ratio ${ratio.toFixed(2)}`);
});

test('guns fire by themselves when an enemy bears', () => {
  const { b, o } = duel(); o.hold = false;
  assert.ok(run(b, 1).some(e => e.k === 'fire' && e.from === o.id));
});
test('Hold fire keeps the guns silent', () => {
  const { b, o } = duel(); o.hold = true;
  assert.deepEqual(run(b, 5).filter(e => e.k === 'fire' && e.from === o.id), []);
});
test('guns favour the chosen target over a nearer one', () => {
  const b = open(['britain-third'], ['france-third', 'france-third']), [o, near, far] = b.ships;
  Object.assign(o, { x: 0, z: 0, h: 0 }); Object.assign(near, { x: 60, z: -25, h: 0 }); Object.assign(far, { x: 110, z: 40, h: 0 });
  const before = pickTarget(b, o, 0).id;
  o.focus = far.id;
  assert.deepEqual([before, pickTarget(b, o, 0).id], [near.id, far.id]);
});
test('a ship that has struck cannot fire', () => {
  const { b, o } = duel(); o.state = 'struck';
  assert.equal(fire(b, o, 0), false);
});
test('nobody fires on a ship that has struck', () => {
  const { b, o, e } = duel(); e.state = 'struck';
  assert.equal(pickTarget(b, o, 0), null);
});

/** Hit `e` with whatever is needed to trigger what happens next. */
const strikeWith = (state, seed = 5) => {
  const b = open(['britain-third'], ['france-third', 'france-third'], { seed }), [o, e, mate] = b.ships;
  Object.assign(o, { x: 0, z: 0, h: 0 }); Object.assign(e, { x: 60, z: 0, h: 0 }, state); Object.assign(mate, { x: 95, z: 0, h: 0 });
  fire(b, o, 0);
  return { e, mate, seen: run(b, 3) };
};
test('a ship strikes when three quarters of her crew are gone', () => {
  const { e } = strikeWith({ crew: .245 });
  assert.equal(e.state, 'struck');
});
test('a ship with no hull left sinks', () => {
  const { e } = strikeWith({ hull: .001 });
  assert.equal(e.state, 'sunk');
});
test('a magazine blowing up hurts the ship beside her', () => {
  const blast = Array.from({ length: 40 }, (_, i) => strikeWith({ hull: .001 }, i + 1)).find(r => r.seen.some(e => e.k === 'explode'));
  assert.ok(blast, 'no magazine went up in 40 sinkings');
  assert.ok(blast.mate.hull < .95, `hull ${blast.mate.hull}`);
});
