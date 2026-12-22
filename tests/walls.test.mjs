// Wall segment model + sealed gate sweep (Ian siege verdict).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildWallSegments, segmentAt, wallRoute, gateLeaks } from '../src/walls.ts';
import { SIEGE, SCENARIOS } from '../src/scenarios.ts';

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
