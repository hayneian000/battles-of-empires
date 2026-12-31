// Lines of ships: joining, splitting, drawing and turning them (src/naval/lines.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEG } from '../src/naval/data.ts';
import { createBattle } from '../src/naval/battle.ts';
import { beginBattle, resetFleet } from '../src/naval/deploy.ts';
import { claimLines, drawnPoses, formLine, keepLine, linePoses, linesOf, orderTo, shipsIn, splitUp, turnedPoses } from '../src/naval/lines.ts';
import { fleetList, suggestFleet } from '../src/naval/navies.ts';

function fresh({ size = 'fleet' } = {}) {
  const b = createBattle({ map: 'strait', seed: 1, factions: ['britain', 'france'], fleets: ['britain', 'france'].map(f => fleetList(suggestFleet(f, size))) });
  resetFleet(b, 0); resetFleet(b, 1);
  return b;
}
const lines = b => linesOf(b, 0).map(l => l.ids);
/** Every ship must be in exactly one line, and know which. */
function sound(b) {
  const mine = b.ships.filter(o => !o.team).map(o => o.id);
  assert.deepEqual(lines(b).flat().sort((p, q) => p - q), mine);
  for (const l of b.lines) for (const i of l.ids) assert.equal(b.ships[i].line, l.id, `ship ${i} thinks it is in line ${b.ships[i].line}`);
}
const firstLine = b => shipsIn(b, linesOf(b, 0)[0]);

test('splitting a line leaves its ships single, in the same order', () => {
  const b = fresh(), whole = lines(b)[0];
  splitUp(b, firstLine(b)); sound(b);
  assert.deepEqual(lines(b).slice(0, whole.length), whole.map(i => [i]));
});
test('joining split ships gives back the line they came from', () => {
  const b = fresh(), whole = lines(b)[0], ships = firstLine(b);
  splitUp(b, ships); formLine(b, ships); sound(b);
  assert.deepEqual(lines(b)[0], whole);
});
test('a ship picked out of a line gets a line of its own and the rest close up', () => {
  const b = fresh(), whole = lines(b)[0], one = firstLine(b)[1];
  claimLines(b, [one]); sound(b);
  assert.deepEqual(lines(b).slice(0, 2), [whole.filter(i => i !== one.id), [one.id]]);
});
test('ordering a whole line does not make a new one', () => {
  const b = fresh(), before = JSON.stringify(b.lines);
  claimLines(b, firstLine(b));
  assert.equal(JSON.stringify(b.lines), before);
});
test('ships of two lines can be joined into one', () => {
  const b = fresh(), pair = [firstLine(b)[0], b.ships[lines(b).at(-1)[0]]];
  const made = formLine(b, pair); sound(b);
  assert.deepEqual(made.ids, pair.map(o => o.id));
});

test('a drawn line astern lies along the drag, leader at the end, sailing the way it was drawn', () => {
  const b = fresh(), ships = shipsIn(b, linesOf(b, 0)[0]), a = { x: -200, z: -300 }, z = { x: 200, z: -300 };
  const poses = drawnPoses([{ ships, form: 'astern' }], a, z, 0);
  assert.equal(poses[0].o, ships[0]);
  assert.ok(poses.every(p => Math.abs(p.z + 300) < 1e-6 && Math.abs(p.h - Math.PI / 2) < 1e-6));
  for (let i = 1; i < poses.length; i++) assert.ok(poses[i].x < poses[i - 1].x);
  assert.ok(Math.abs(poses.at(-1).x + 200) < 1e-6, 'the last ship is where the drag began');
});
test('a longer drag spaces the ships out', () => {
  const b = fresh(), ships = firstLine(b), gap = to => { const p = drawnPoses([{ ships, form: 'astern' }], { x: -200, z: -300 }, { x: to, z: -300 }, 0); return p[0].x - p[1].x; };
  assert.ok(gap(330) > gap(200), `${gap(330)} against ${gap(200)}`);
});

test('a drawn line abreast faces away from the camera, whichever way it is drawn', () => {
  const b = fresh(), ships = shipsIn(b, linesOf(b, 0)[0]), l = { x: -150, z: -300 }, r = { x: 150, z: -300 };
  for (const yaw of [0, Math.PI]) for (const [from, to] of [[l, r], [r, l]]) {
    const poses = drawnPoses([{ ships, form: 'abreast' }], from, to, yaw);
    assert.ok(poses.every(p => Math.cos(p.h - yaw) > .99), `yaw ${yaw}`);
    assert.ok(Math.abs(poses[0].x - from.x) < 1e-6 && Math.sign(poses.at(-1).x - from.x) === Math.sign(to.x - from.x), 'ships stand along the drag');
  }
});

test('several lines drawn together form rows behind, never on top of each other', () => {
  const b = fresh(), groups = linesOf(b, 0).map(l => ({ ships: shipsIn(b, l), form: l.form }));
  const poses = drawnPoses(groups, { x: -180, z: -260 }, { x: 100, z: -260 }, 0);
  assert.equal(poses.length, groups.reduce((n, g) => n + g.ships.length, 0));
  for (const p of poses) for (const q of poses) if (p !== q) assert.ok(Math.hypot(p.x - q.x, p.z - q.z) >= 28);
});

test('turning a line keeps its middle and its spacing', () => {
  const b = fresh({ size: 'squadron' }), ships = shipsIn(b, linesOf(b, 0)[0]);
  const mid = p => [p.reduce((n, q) => n + q.x, 0) / p.length, p.reduce((n, q) => n + q.z, 0) / p.length];
  for (const form of ['astern', 'abreast']) {
    const flat = linePoses(ships, form, 0, 0, 0), poses = turnedPoses(ships, form, 90 * DEG), [x, z] = mid(ships), [x2, z2] = mid(poses);
    assert.ok(Math.hypot(x - x2, z - z2) < 1e-6);
    assert.ok(Math.abs(Math.hypot(poses[0].x - poses[1].x, poses[0].z - poses[1].z) - Math.hypot(flat[0].x - flat[1].x, flat[0].z - flat[1].z)) < 1e-6);
  }
});

test('when the leader is lost, the next ship leads the line on to where it was going', () => {
  const b = fresh(), l = linesOf(b, 0)[0];
  beginBattle(b);
  orderTo(b, [l], { x: -120, z: -150 });
  keepLine(b, l);
  const [lead, next] = shipsIn(b, l);
  lead.state = 'sunk';
  keepLine(b, l);
  assert.deepEqual([next.order.k, next.order.x, next.order.z], ['go', lead.order.x, lead.order.z]);
});
