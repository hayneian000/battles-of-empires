// Siege bench counting (#32): the pure core of scripts/siege-bench.mjs -
// seed parsing, stuck detection, win route, target summary, JSON compare.
// The bench itself plays real sieges; this suite pins how it counts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  compareResults, findStuck, makeInsideTest, median, observeEntry,
  parseSeeds, summarize, winRoute,
} from '../scripts/siege-bench.mjs';

test('parseSeeds: ranges and lists, bad input rejected', () => {
  assert.deepEqual(parseSeeds('101-104'), [101, 102, 103, 104]);
  assert.deepEqual(parseSeeds('101, 103,107-108'), [101, 103, 107, 108]);
  assert.deepEqual(parseSeeds('7'), [7]);
  assert.throws(() => parseSeeds('101-'), /bad seed/);
  assert.throws(() => parseSeeds('104-101'), /end before start/);
});

test('median: odd, even, empty', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([1, 2, 3, 4]), 2.5);
  assert.equal(median([]), null);
});

const unit = (over = {}) => ({
  id: 1, name: 'Ladder Team', side: 'a', x: 0, z: 0,
  hasDest: true, engaged: false, state: 'steady', ...over,
});
const samples = (times, make) => times.map(t => ({ t, units: [make(t)] }));

test('findStuck: ordered, still within 2 m for 60 s, not fighting', () => {
  const still = samples([0, 20, 40, 59], () => unit());
  assert.deepEqual(findStuck(still), [], '59 s is not stuck yet');
  const stuck = samples([0, 20, 40, 60, 90], () => unit({ x: 1 }));
  const events = findStuck(stuck);
  assert.equal(events.length, 1, 'one event per episode, not per sample');
  assert.equal(events[0].name, 'Ladder Team');
  assert.equal(events[0].since, 0);
  assert.equal(events[0].at, 60);
});

test('findStuck: moving, fighting, idle and routing units are not stuck', () => {
  assert.deepEqual(findStuck(samples([0, 30, 60, 90],
    t => unit({ x: t / 10 }))), [], 'creeping past 2 m resets the anchor');
  assert.deepEqual(findStuck(samples([0, 60, 120],
    () => unit({ engaged: true }))), [], 'fighting is not stuck');
  assert.deepEqual(findStuck(samples([0, 60, 120],
    () => unit({ hasDest: false }))), [], 'no order is not stuck');
  assert.deepEqual(findStuck(samples([0, 60, 120],
    () => unit({ state: 'routing' }))), [], 'routing is not stuck');
  assert.deepEqual(findStuck(samples([0, 60, 120],
    () => unit({ destX: 3, destZ: 0 }))), [],
    'within 3 m of the ordered spot (wall archers at their post) is holding, not stuck');
  assert.equal(findStuck(samples([0, 60],
    () => unit({ destX: 9, destZ: 0 }))).length, 1,
    'blocked 9 m short counts: the exemption is 3 m, not 10 m');
  assert.equal(findStuck(samples([0, 60],
    () => unit({ destX: 80, destZ: 0 }))).length, 1,
    'still with a far destination is stuck');
});

test('findStuck: a second still spell after moving counts again', () => {
  const seq = [
    ...samples([0, 60], () => unit()),
    ...samples([70], () => unit({ x: 30 })),
    ...samples([80, 140], () => unit({ x: 30 })),
  ];
  assert.equal(findStuck(seq).length, 2);
});

const run = (over = {}) => ({
  mode: 'ai', seed: 101, winner: 'b', length: 600,
  losses: { a: 100, b: 50 }, firstBreach: null, gateForced: null,
  firstOnWall: null, firstEnter: null, stuck: [], ...over,
});

test('winRoute: earliest entry evidence names the route', () => {
  assert.equal(winRoute(run({ winner: 'a', firstBreach: 180, firstEnter: 200 })), 'breach');
  assert.equal(winRoute(run({ winner: 'a', gateForced: 90, firstEnter: 100 })), 'gate');
  assert.equal(winRoute(run({ winner: 'a', firstOnWall: 150, firstEnter: 210 })), 'ladder');
  assert.equal(winRoute(run({ winner: 'a', firstBreach: 500, firstEnter: 200 })),
    'collapse', 'a breach after entry did not win it');
  assert.equal(winRoute(run({ winner: 'b', length: 901 })), 'nightfall');
  assert.equal(winRoute(run({ winner: 'b', length: 400 })), 'defence held');
});

test('winRoute: a 900 s headcount win is nightfall, not the early entry', () => {
  // Seed 118 shape: gate forced early, attacker inside, clock runs out
  // and the attacker wins on numbers. That is not a gate win.
  assert.equal(winRoute(run({
    winner: 'a', length: 900, gateForced: 120, firstEnter: 150,
  })), 'nightfall');
  assert.equal(winRoute(run({
    winner: 'a', length: 900, firstBreach: 180, firstEnter: 200,
  })), 'nightfall', 'nor a breach win, so the breach row is not inflated');
  assert.equal(winRoute(run({
    winner: 'a', length: 899, gateForced: 120, firstEnter: 150,
  })), 'gate', 'one second short of nightfall still names the entry');
});

test('makeInsideTest: fort with the gate at the back, attackers start outside', () => {
  // Fort shape (#104): curtain segment centres on a square, gate in the
  // north (back) wall, attackers approaching from the south. "Past the
  // gate toward the defenders" would call the start line inside.
  const segments = [];
  for (const t of [-30, -18, -6, 6, 18, 30]) {
    segments.push({ cx: t, cz: 52 }, { cx: t, cz: 47 });   // south curtain
    segments.push({ cx: 52, cz: t }, { cx: 47, cz: t });   // east
    segments.push({ cx: -52, cz: t }, { cx: -47, cz: t }); // west
    if (Math.abs(t) > 6) segments.push({ cx: t, cz: -52 }, { cx: t, cz: -47 });
  }
  segments.push({ cx: 0, cz: -52 }, { cx: 0, cz: -47 }); // back gatehouse
  const inside = makeInsideTest(
    { segments, gate: [{ x: 0, z: -49 }] }, 0);
  assert.equal(inside({ x: 0, z: 104 }), false, 'attacker start line is outside');
  assert.equal(inside({ x: 0, z: 50 }), false, 'on the south wall line is not in yet');
  assert.equal(inside({ x: 0, z: 40 }), true, 'past the south curtain is inside');
  assert.equal(inside({ x: 60, z: 0 }), false, 'east of the east curtain is outside');
  assert.equal(inside({ x: 40, z: 0 }), true, 'past the east curtain is inside');
  assert.equal(inside({ x: 0, z: -60 }), false, 'behind the back gate is outside');
  assert.equal(inside({ x: 0, z: -40 }), true, 'through the back gate is inside');
  assert.equal(inside({ x: 0, z: 40, onWall: true }), false,
    'on the wall counts as onWall, not entered');
});

test('makeInsideTest: a single wall line still uses the gate line', () => {
  const segments = [-40, -20, 20, 40].map(cx => ({ cx, cz: -70 }));
  const inside = makeInsideTest({ segments, gate: [{ x: 0, z: -70 }] }, -90);
  assert.equal(inside({ x: 0, z: 50 }), false, 'in front of the wall');
  assert.equal(inside({ x: 0, z: -80 }), true, 'past the gate toward defenders');
  assert.equal(inside({ x: 90, z: -80 }), false, 'beyond the wall span');
});

test('observeEntry: a gate that falls with no objective text is seen (fort)', () => {
  // The fort objective never says Gate FORCED or BREACH OPEN
  // (objectiveText writes those only for siege/sarmizegetusa), so the
  // gate must come from wallInfo().gate[].destroyed.
  const events = { firstBreach: null, gateForced: null, firstOnWall: null, firstEnter: null };
  const state = t => ({ battleTime: t, objective: 'Hold the square for 90s to take the fort.', units: [] });
  observeEntry(events, state(100), { gate: [{ destroyed: false }] }, () => false);
  assert.equal(events.gateForced, null, 'standing gate is not forced');
  observeEntry(events, state(105), { gate: [{ destroyed: true }] }, () => false);
  assert.equal(events.gateForced, 105, 'destroyed gate is recorded at the sample time');
  assert.equal(events.firstBreach, null, 'no breach text, no breach claimed');
  observeEntry(events, state(200), { gate: [{ destroyed: true }] }, () => false);
  assert.equal(events.gateForced, 105, 'first time sticks');
});

test('observeEntry: objective text still names breach and gatehouse', () => {
  const events = { firstBreach: null, gateForced: null, firstOnWall: null, firstEnter: null };
  const wall = { gate: [{ destroyed: false }] };
  observeEntry(events,
    { battleTime: 180, objective: 'Gate 40% · BREACH OPEN', units: [] }, wall, () => false);
  assert.equal(events.firstBreach, 180);
  assert.equal(events.gateForced, null);
  observeEntry(events,
    { battleTime: 240, objective: 'Gate GATEHOUSE TAKEN · BREACH OPEN', units: [] }, wall, () => false);
  assert.equal(events.gateForced, 240, 'gatehouse taken counts even if the gate stands');
});

test('summarize: breach rows are not measurable when the bench cannot see a breach', () => {
  const rows = Object.fromEntries(summarize([
    run({ winner: 'a', scenario: 'fort', breachMeasurable: false, gateForced: 104, firstEnter: 290 }),
    run({ scenario: 'fort', breachMeasurable: false }),
  ]).map(r => [r.check, r]));
  assert.equal(rows['First breach'].verdict, 'not measurable yet');
  assert.match(rows['First breach'].measured, /not measurable/);
  assert.equal(rows['Attacker wins through a breach'].verdict, 'not measurable yet');
});

test('summarize: targets marked met, missed, not measurable yet', () => {
  const runs = [
    ...Array.from({ length: 12 }, (_, i) => run({
      seed: 101 + i, winner: 'a', length: 600,
      firstBreach: 180, firstEnter: 200 })),
    ...Array.from({ length: 12 }, (_, i) => run({ seed: 113 + i, length: 620 })),
    run({ mode: 'idle-attacker', winner: 'a' }),
    run({ mode: 'idle-defender', winner: 'a' }),
  ];
  const rows = Object.fromEntries(summarize(runs).map(r => [r.check, r]));
  assert.equal(rows['AI against AI win split'].verdict, 'met');
  assert.equal(rows['Length (standard fort target)'].verdict, 'met');
  assert.equal(rows['First breach'].verdict, 'met');
  assert.equal(rows['Attacker wins through a breach'].verdict, 'met');
  assert.equal(rows['Idle attacker'].verdict, 'missed', 'idle attacker won');
  assert.equal(rows['Idle defender'].verdict, 'met');
  assert.equal(rows['Stuck units'].verdict, 'met');
  assert.equal(rows['Everyone rushes the gate'].verdict, 'not measurable yet');
  assert.equal(rows['Breach crossing together'].verdict, 'not measurable yet');
});

test('summarize: no breach and stuck units are missed, not hidden', () => {
  const rows = Object.fromEntries(summarize([
    run({ stuck: [{ id: 1, name: 'X', side: 'a', since: 0, at: 60 }] }),
  ]).map(r => [r.check, r]));
  assert.equal(rows['First breach'].verdict, 'missed');
  assert.match(rows['First breach'].measured, /no breach/);
  assert.equal(rows['Stuck units'].verdict, 'missed');
  assert.equal(rows['Attacker wins through a breach'].verdict, 'not measurable yet');
});

test('compareResults: winner and length changes listed, identical noted', () => {
  const before = { scenario: 'siege', runs: [run(), run({ seed: 102, winner: 'a', length: 500 })] };
  const after = { scenario: 'siege', runs: [run({ winner: 'a', length: 700 }), run({ seed: 102, winner: 'a', length: 500 })] };
  const lines = compareResults(before, after).join('\n');
  assert.match(lines, /AI attacker wins 1\/2 -> 2\/2/);
  assert.match(lines, /ai:101: winner b 10:00 -> a 11:40/);
  assert.doesNotMatch(lines, /ai:102:/);
  assert.match(compareResults(before, before).join('\n'), /every run identical/);
});
