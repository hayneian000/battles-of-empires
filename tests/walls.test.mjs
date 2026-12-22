// Wall segment model + sealed gate sweep (Ian siege verdict).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildWallSegments, segmentAt, wallRoute, gateLeaks, STAIR_WIDTH } from '../src/walls.ts';
import { SCENARIOS } from './data-helper.mjs';
import { SIEGE } from '../src/data/custom.ts';

for (const sc of [SIEGE, SCENARIOS.find(s => s.id === 'sarmizegetusa')]) {
  test(`${sc.id}: gate junctions sealed, no side gaps`, () => {
    const leaks = gateLeaks(sc.features);
    assert.deepEqual(leaks, [], `leaks at ${JSON.stringify(leaks)}`);
  });
  test(`${sc.id}: segments + stairs + route across gatehouse`, () => {
    const { segments, stairs } = buildWallSegments(sc.features, sc.objective.z ?? -100);
    assert.ok(segments.length >= 8, `${segments.length} segments`);
    assert.ok(stairs.length >= 3, `${stairs.length} stairs`);
    const gate = segments.find(s => s.kind === 'gatehouse');
    assert.ok(gate, 'gatehouse segment exists');
    assert.ok(gate.neighbours.length >= 2, 'gatehouse connects both curtains');
    const west = segments.filter(s => s.horiz && s.cx < -40)
      .sort((a, b) => a.cx - b.cx)[0];
    const east = segments.filter(s => s.horiz && s.cx > 40)
      .sort((a, b) => b.cx - a.cx)[0];
    const route = wallRoute(segments, west.id, east.id);
    assert.ok(route.length >= 3 && route.includes(gate.id),
      `west->east route via gatehouse: ${route.join('>')}`);
    const at = segmentAt(segments, gate.cx, gate.cz);
    assert.equal(at?.id, gate.id);
    for (const s of segments) assert.ok(s.capacityMen >= 30, `${s.id} capacity`);
  });
}

// Ian screenshot Dec 21: a stair sat in/at the gate passage (gatehouse
// segment got a stair at the gate centre, ground node 11m inside), and the
// curtain on one side of the gate had no stair at all. Pin the fix.
for (const sc of [SIEGE, SCENARIOS.find(s => s.id === 'sarmizegetusa')]) {
  test(`${sc.id}: no stair on gatehouse or in gate passage; stairs both sides`, () => {
    const { segments, stairs } = buildWallSegments(sc.features, sc.objective.z ?? -100);
    const byId = new Map(segments.map(s => [s.id, s]));
    const gate = segments.find(s => s.kind === 'gatehouse');
    const gateFeat = sc.features.find(f => f.kind === 'gate');
    assert.ok(gate && gateFeat, 'gatehouse + gate feature exist');
    // passage rect: gate footprint extended inside to the stair-foot depth,
    // i.e. the lane a stair run would block (inside is toward objective)
    const insideSign = Math.sign((sc.objective.z ?? -100) - gateFeat.z) || -1;
    const passX0 = gateFeat.x - gateFeat.w / 2, passX1 = gateFeat.x + gateFeat.w / 2;
    const passZ0 = Math.min(gateFeat.z - gateFeat.d / 2,
      gateFeat.z + insideSign * 12);
    const passZ1 = Math.max(gateFeat.z + gateFeat.d / 2,
      gateFeat.z + insideSign * 12);
    for (const st of stairs) {
      assert.notEqual(st.segmentId, gate.id,
        `${st.id} must not sit on the gatehouse segment`);
      assert.equal(byId.get(st.segmentId)?.kind, 'curtain',
        `${st.id} segment ${st.segmentId} is a curtain`);
      for (const [label, x, z] of [['top', st.topX, st.topZ],
                                  ['ground', st.groundX, st.groundZ]]) {
        assert.ok(!(x > passX0 && x < passX1 && z > passZ0 && z < passZ1),
          `${st.id} ${label} (${x},${z}) inside gate passage rect ` +
          `x[${passX0},${passX1}] z[${passZ0},${passZ1}]`);
      }
      // whole footprint (not just centreline) clears the passage width
      // for stairs on the gate's wall line
      if (Math.abs(byId.get(st.segmentId).cz - gate.cz) <= 7) {
        assert.ok(Math.abs(st.groundX - gateFeat.x) >=
          gateFeat.w / 2 + STAIR_WIDTH / 2,
          `${st.id} footprint overlaps gate passage width`);
      }
    }
    // stairs on the curtain segments immediately flanking the gate, both sides
    const adjacent = gate.neighbours.map(id => byId.get(id));
    assert.ok(adjacent.some(s => s.cx < gate.cx), 'west gate neighbour exists');
    assert.ok(adjacent.some(s => s.cx > gate.cx), 'east gate neighbour exists');
    for (const seg of adjacent) {
      assert.ok(stairs.some(st => st.segmentId === seg.id),
        `gate-adjacent curtain ${seg.id} (cx=${seg.cx}) has a stair`);
      // and that stair reaches the gatehouse walk along the wall graph
      const route = wallRoute(segments, seg.id, gate.id);
      assert.ok(route.length >= 2 && route[route.length - 1] === gate.id,
        `route ${seg.id} -> gatehouse: ${route.join('>')}`);
    }
    // every stair's top node is on its segment's walk, ground node inside
    for (const st of stairs) {
      const seg = byId.get(st.segmentId);
      assert.ok(Math.abs(st.topZ - seg.cz) < Math.abs(st.groundZ - seg.cz),
        `${st.id} top nearer walk than ground`);
      assert.equal(Math.sign(st.groundZ - seg.cz),
        Math.sign((sc.objective.z ?? -100) - seg.cz),
        `${st.id} ground node on inside face`);
    }
  });
}
