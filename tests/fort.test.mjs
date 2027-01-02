// The 1700s fort (Issue #30): layout, walkway/bastion capacity for a
// full line regiment, ramp redundancy when any one straight section is
// removed, sealed perimeter, and the two armies. Pure model tests over
// src/fort.ts + the walls.ts graph derivation; in-game movement proof
// is the browser QA lane (reported in the PR).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FORT, LINE_REGIMENT, BASTION_TIP, curtainPoint, fortSections,
  fortBastions, fortRamps, fortWalkNodes, fortNodesReachingSquare,
  pointOnFortWalkway, fortScenario,
} from '../src/fort.ts';
import { buildWallSegments, segmentAt, wallRoute } from '../src/walls.ts';
import { FORT as FORT_SCENARIO } from '../src/data/custom.ts';
import { UNITS } from '../src/data/units/index.ts';

test('fort is about 150m across, bastions project well beyond walls', () => {
  assert.ok(Math.abs(BASTION_TIP * 2 - 149) < 2, `across ${BASTION_TIP * 2}`);
  const outerFace = FORT.centreline + FORT.walkDepth / 2;
  assert.ok(BASTION_TIP - outerFace > 18,
    `bastion projects ${BASTION_TIP - outerFace}m beyond the curtain face`);
  assert.equal(fortBastions().length, 4);
});

test('straight walls are ~12m sections, own health, breachable; bastions not', () => {
  const secs = fortSections();
  assert.equal(secs.length, 22); // 6+6+6 + 4 north (gate replaces two)
  for (const s of secs) {
    assert.equal(s.breachable, true);
    assert.ok(s.hp > 0);
  }
  assert.equal(new Set(secs.map(s => s.id)).size, secs.length);
  for (const b of fortBastions()) {
    assert.equal(b.breachable, false);
    assert.ok(b.hp > secs[0].hp * 10);
  }
  const sc = fortScenario();
  const wallFeats = sc.features.filter(f => f.tag?.startsWith('fort:section'));
  assert.equal(wallFeats.length, 22);
  for (const f of wallFeats) {
    assert.equal(Math.max(f.w, f.d), FORT.sectionLen);
    assert.equal(Math.min(f.w, f.d), FORT.walkDepth);
    assert.equal(f.hp, FORT.sectionHp);
  }
  const gates = sc.features.filter(f => f.kind === 'gate');
  assert.equal(gates.length, 1);
  assert.ok(gates[0].z < -FORT.centreline + 1, 'gate at the back (north)');
});

test('walkway 10m deep: regiment at parapet + second behind, fully on it', () => {
  assert.equal(FORT.walkDepth, 10);
  // every man of both regiments: files across the width, ranks in depth,
  // centres on the parapet/rear rows of the south curtain
  for (const side of ['S', 'E', 'N', 'W'])
    for (const rowOff of [FORT.rowOffset, -FORT.rowOffset])
      for (let file = 0; file < 32; file++)
        for (let rank = 0; rank < 2; rank++) {
          const along = -6 + (file - 15.5) * 0.82;
          const off = rowOff - rank * 1.15;
          const p = curtainPoint(side, along, off);
          assert.ok(pointOnFortWalkway(p.x, p.z, 0.3),
            `${side} row ${rowOff} man at ${p.x},${p.z} off walkway`);
        }
  // the two rows do not overlap in depth
  assert.ok(FORT.rowOffset - LINE_REGIMENT.depth > -FORT.rowOffset,
    'parapet regiment rear rank clears the second regiment front rank');
});

test('each bastion holds one full line regiment, fully on the platform', () => {
  for (const bas of fortBastions()) {
    const fx = Math.sin(bas.facing), fz = -Math.cos(bas.facing); // outward
    const rx = Math.cos(bas.facing), rz = Math.sin(bas.facing);  // right
    for (let file = 0; file < 32; file++)
      for (let rank = 0; rank < 2; rank++) {
        const along = (file - 15.5) * 0.82, back = rank * 1.15;
        const x = bas.cx + rx * along - fx * back;
        const z = bas.cz + rz * along - fz * back;
        assert.ok(pointOnFortWalkway(x, z, 0.3),
          `${bas.corner} man at ${x.toFixed(1)},${z.toFixed(1)} off bastion`);
      }
  }
});

test('every curtain has its own broad ramps', () => {
  const ramps = fortRamps();
  assert.equal(ramps.length, 8);
  for (const side of ['S', 'E', 'N', 'W'])
    assert.equal(ramps.filter(r => r.side === side).length, 2, side);
  for (const r of ramps) {
    assert.ok(r.width >= 8, 'broad ramp');
    assert.ok(pointOnFortWalkway(r.topX, r.topZ), 'ramp top on walkway');
    // foot inside the inner face, in open ground toward the square
    assert.ok(Math.abs(r.groundX) < FORT.centreline - FORT.walkDepth / 2
      && Math.abs(r.groundZ) < FORT.centreline - FORT.walkDepth / 2);
    assert.ok(!pointOnFortWalkway(r.groundX, r.groundZ), 'foot off walkway');
  }
});

test('removing any one straight section: every walkway node reaches square', () => {
  const all = fortWalkNodes();
  const intact = fortNodesReachingSquare();
  assert.equal(intact.size, all.length, 'intact fort fully connected');
  for (const sec of fortSections()) {
    const reach = fortNodesReachingSquare(sec.id);
    const remaining = all.filter(n => n.sectionId !== sec.id);
    assert.equal(reach.size, remaining.length,
      `without ${sec.id}: ${remaining.length - reach.size} nodes stranded`);
  }
});

test('walk graph routes round bastions between adjacent curtains', () => {
  const { segments, stairs } = buildWallSegments(FORT_SCENARIO.features, 0);
  assert.equal(stairs.length, 8);
  assert.ok(stairs.every(s => s.ramp && s.width >= 8));
  for (const [from, to, via] of [
    ['fort-S-2-p', 'fort-E-2-p', 'fort-bastion-SE'],
    ['fort-E-2-p', 'fort-N-5-p', 'fort-bastion-NE'],
    ['fort-N-0-p', 'fort-W-2-p', 'fort-bastion-NW'],
    ['fort-W-2-p', 'fort-S-2-p', 'fort-bastion-SW'],
    ['fort-S-0-p', 'fort-N-5-p', null], // whole circuit either way
  ]) {
    const route = wallRoute(segments, from, to);
    assert.ok(route.length >= 3, `${from}->${to}: ${route.join('>')}`);
    if (via) assert.ok(route.includes(via), `${from}->${to} via ${via}`);
  }
  // capacity: one full line regiment per row segment and per bastion
  for (const s of segments)
    assert.ok(s.capacityMen >= LINE_REGIMENT.men, `${s.id} capacity`);
  // click resolution: parapet row, rear row, bastion platform
  assert.equal(segmentAt(segments, -6, 51.5, 8)?.id, 'fort-S-2-p');
  assert.equal(segmentAt(segments, -6, 46.5, 8)?.id, 'fort-S-2-r');
  assert.equal(segmentAt(segments, 49, 49, 8)?.id, 'fort-bastion-SE');
  assert.equal(segmentAt(segments, 62, 62, 8)?.id, 'fort-bastion-SE');
});

test('perimeter is sealed: no ground gap through walls, bastions or gate', () => {
  // sample rays from the square outward; every ray must cross a blocking
  // footprint (section/gate rect or bastion diamond) before leaving
  const feats = FORT_SCENARIO.features.filter(f =>
    f.tag?.startsWith('fort:'));
  const inside = (x, z) => feats.some(f => {
    const dx = x - f.x, dz = z - f.z, rot = f.rot || 0;
    const lx = dx * Math.cos(-rot) - dz * Math.sin(-rot);
    const lz = dx * Math.sin(-rot) + dz * Math.cos(-rot);
    return Math.abs(lx) <= f.w / 2 && Math.abs(lz) <= f.d / 2;
  });
  for (let i = 0; i < 720; i++) {
    const a = (i / 720) * Math.PI * 2;
    let crossed = false;
    for (let r = 20; r < 110; r += 0.25)
      if (inside(Math.cos(a) * r, Math.sin(a) * r)) { crossed = true; break; }
    assert.ok(crossed, `ray at ${(a * 180 / Math.PI).toFixed(1)}deg leaks out`);
  }
});

test('armies match the order of battle, existing units only', () => {
  const sc = FORT_SCENARIO;
  assert.equal(sc.id, 'fort');
  const count = (side, def) =>
    sc.units.filter(u => u.side === side && u.def === def).length;
  assert.equal(count('a', 'lineInfRed'), 5);
  assert.equal(count('a', 'grenadierRed'), 2);
  assert.equal(count('a', 'lightInfRed'), 1);
  assert.equal(count('a', 'artilleryRed'), 2);
  assert.equal(count('a', 'dragoonRed'), 1);
  assert.equal(count('a', 'generalRed'), 1);
  assert.equal(count('b', 'lineInfBlue'), 4);
  assert.equal(count('b', 'grenadierBlue'), 1);
  assert.equal(count('b', 'lightInfBlue'), 1);
  assert.equal(count('b', 'dragoonBlue'), 1);
  assert.equal(count('b', 'generalBlue'), 1);
  for (const u of sc.units) assert.ok(UNITS[u.def], u.def);
  // capture objective centred on the square, flagpole point
  assert.equal(sc.objective.type, 'capture');
  assert.equal(sc.objective.x, 0); assert.equal(sc.objective.z, 0);
  // defenders on the wall spawn on the walkway; attackers outside it
  for (const u of sc.units.filter(u => u.onWall))
    assert.ok(pointOnFortWalkway(u.x, u.z), `${u.name} spawn on walkway`);
  for (const u of sc.units.filter(u => u.side === 'a'))
    assert.ok(u.z > BASTION_TIP, 'attacker starts outside the fort');
});
