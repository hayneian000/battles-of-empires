// Square/schiltron per-face facing (Ian screenshot, Dec 23 2026): a
// formed square had every model/musket/shield pointing the unit's way,
// rear face included. Real extracted facing helpers from units.ts
// (perimeterFacing/soldierFacing/faceMenToward/turnManFacingToward) driven
// on real formation slots; render/movement/combat wiring pinned as
// source contracts, same pattern as movement/animation suites.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as H from './move-anim-harness.mjs';

const srcOf = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
const combatSrc = srcOf('../src/combat.ts');
const movementSrc = H.movementSrc, renderSrc = H.renderSrc;

const F = H.evalExtracted(
  ['isPerimeterFormation', 'perimeterFacing', 'soldierFacing',
   'faceMenToward', 'turnManFacingToward']
    .map(n => H.extractFnText(H.unitsSrc, n, 'units.ts')),
  { clamp: H.clamp, angDiff: H.angDiff });

const vec = (f) => [Math.sin(f), -Math.cos(f)];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const isCorner = (m) => Math.abs(Math.abs(m.slotX) - Math.abs(m.slotZ)) <= .35
  && Math.min(Math.abs(m.slotX), Math.abs(m.slotZ)) > 1;

function radialDot(u, m) {
  const w = H.unitsFns.slotWorld(u, { x: m.slotX, z: m.slotZ });
  const dx = w.x - u.x, dz = w.z - u.z, d = Math.hypot(dx, dz) || 1;
  return dot(vec(F.soldierFacing(u, m)), [dx / d, dz / d]);
}

test('square: every man faces out of his own face, corners diagonal', () => {
  for (const facing of [0, .7, Math.PI, -2.1]) {
    for (const count of [36, 64, 80]) {
      const u = H.makeUnit('lineInfRed', { formation: 'square', count, facing, seed: 5 });
      const faceCounts = [0, 0, 0, 0];
      let corners = 0, minDot = 1;
      for (const m of u.men) {
        const f = F.soldierFacing(u, m);
        const rd = radialDot(u, m);
        minDot = Math.min(minDot, rd);
        // Face-normal men near a corner sit at dot -> .71 vs radial;
        // nobody may point inward or along his face.
        assert.ok(rd > .70, `facing ${facing} n=${count} slot (${m.slotX},${m.slotZ}) dot(facing,radial)=${rd.toFixed(3)}`);
        const local = H.angDiff(f, facing);
        if (isCorner(m)) {
          corners++;
          assert.ok(rd > .999, `corner man not diagonal: dot=${rd.toFixed(3)}`);
          assert.ok(Math.abs(Math.abs(local) - Math.PI / 4) < 1e-9
            || Math.abs(Math.abs(local) - 3 * Math.PI / 4) < 1e-9,
            `corner local bearing ${local} not a diagonal`);
        } else {
          const k = ((Math.round(local / (Math.PI / 2)) % 4) + 4) % 4;
          assert.ok(Math.abs(H.angDiff(local, k * Math.PI / 2)) < 1e-9,
            `face man local bearing ${local} not a face normal`);
          faceCounts[k]++;
          // his face is the slot's dominant axis, outward
          const want = Math.abs(m.slotZ) >= Math.abs(m.slotX)
            ? (m.slotZ < 0 ? 0 : 2) : (m.slotX > 0 ? 1 : 3);
          assert.equal(k, want, `slot (${m.slotX},${m.slotZ}) faces ${k}, want face ${want}`);
        }
      }
      assert.equal(corners, 4, `n=${count} corner men ${corners}`);
      assert.ok(faceCounts.every(c => c > 0), `all four faces manned: ${faceCounts}`);
      console.log(`[square-facing] facing=${facing.toFixed(2)} n=${count} minDot=${minDot.toFixed(3)} faces=${faceCounts} corners=${corners}`);
    }
  }
  // Rear face points opposite the unit facing (the screenshot bug).
  const u = H.makeUnit('lineInfRed', { formation: 'square', count: 64, facing: 0, seed: 5 });
  const rear = u.men.filter(m => m.slotZ > 0 && Math.abs(m.slotZ) >= Math.abs(m.slotX) && !isCorner(m));
  assert.ok(rear.length > 0 && rear.every(m =>
    dot(vec(F.soldierFacing(u, m)), vec(u.facing)) < -.99), 'rear face still points unit way');
});

test('schiltron: filled block radial, not four dressed lines', () => {
  for (const facing of [0, Math.PI / 2, -1.3]) {
    const u = H.makeUnit('schiltronSpearman', { formation: 'schiltron', count: 80, facing, seed: 6 });
    let minDot = 1;
    const distinct = new Set();
    for (const m of u.men) {
      // Filled grid (Dec 24) has a centre man with no outward
      // direction; he faces the unit way. Everyone else radial.
      if (Math.abs(m.slotX) < 1e-6 && Math.abs(m.slotZ) < 1e-6) {
        assert.equal(F.soldierFacing(u, m), facing, 'centre man faces unit way');
        continue;
      }
      const rd = radialDot(u, m);
      minDot = Math.min(minDot, rd);
      assert.ok(rd > .999, `schiltron man slot (${m.slotX},${m.slotZ}) dot(facing,radial)=${rd.toFixed(3)}`);
      distinct.add(F.soldierFacing(u, m).toFixed(3));
    }
    assert.ok(distinct.size > 20, `schiltron facings collapse to ${distinct.size} directions`);
    console.log(`[schiltron-facing] facing=${facing.toFixed(2)} minDot=${minDot.toFixed(4)} distinct=${distinct.size}`);
  }
});

test('fire/melee face selection: only the bearing face + corners bear', () => {
  const u = H.makeUnit('lineInfRed', { formation: 'square', count: 64, facing: .4, seed: 5 });
  for (const [label, bearing] of [['front', .4], ['right', .4 + Math.PI / 2],
      ['rear', .4 + Math.PI], ['left', .4 - Math.PI / 2]]) {
    const men = F.faceMenToward(u, bearing);
    // one face of 16 + the far corner of that face (near corner is in
    // the face's own slots) = 17 of 64, every one bearing outward
    assert.equal(men.length, 17, `${label} bearing selects ${men.length} men`);
    for (const m of men)
      assert.ok(dot(vec(F.soldierFacing(u, m)), vec(bearing)) > .35,
        `${label}: selected man faces away from bearing`);
    const unselected = u.men.filter(m => !men.includes(m));
    assert.ok(unselected.every(m =>
      dot(vec(F.soldierFacing(u, m)), vec(bearing)) <= .35),
      `${label}: an unselected man also bears (face leak)`);
    console.log(`[face-select] ${label}: ${men.length}/64 bear`);
  }
  // Diagonal bearing: two faces + the corner between them bear.
  const diag = F.faceMenToward(u, .4 + Math.PI / 4);
  assert.ok(diag.length > 17 && diag.length < 40, `diagonal selects ${diag.length}`);
  assert.ok(diag.every(m => dot(vec(F.soldierFacing(u, m)), vec(.4 + Math.PI / 4)) > .35));
  // Schiltron sector: bearing men only, nobody from the far side.
  const sch = H.makeUnit('schiltronSpearman', { formation: 'schiltron', count: 80, facing: 0, seed: 6 });
  const sector = F.faceMenToward(sch, Math.PI); // rear bearing
  // dot>.35 is a +-69deg sector: ~39% of the ring, capped by volley frac
  assert.ok(sector.length >= 15 && sector.length <= 36, `schiltron rear sector ${sector.length}`);
  assert.ok(sector.every(m => dot(vec(F.soldierFacing(sch, m)), vec(Math.PI)) > .35));
  // Non-perimeter: everybody (line volley unchanged); routing square: dissolved.
  const line = H.makeUnit('lineInfRed', { formation: 'line', count: 64, facing: 0, seed: 5 });
  assert.equal(F.faceMenToward(line, Math.PI).length, 64);
  u.state = 'routing';
  assert.equal(F.faceMenToward(u, Math.PI).length, 64, 'routing perimeter dissolves');
  assert.ok(u.men.every(m => F.soldierFacing(u, m) === u.facing), 'routing men run unit way');
});

test('formation transitions preserve facing: bounded turn, no face flip, idle stable', () => {
  // Bounded turn: rear-face man rotates 180deg in ~1.3s at render's
  // 2.4 rad/s, monotonic, no overshoot/twist the long way.
  let f = 0, steps = 0, prev = 0;
  while (Math.abs(H.angDiff(Math.PI, f)) > 1e-9 && steps < 200) {
    f = F.turnManFacingToward(f, Math.PI, (1 / 30) * 2.4);
    assert.ok(f >= prev && f <= Math.PI, `turn overshot/twisted at ${f}`);
    prev = f; steps++;
  }
  assert.ok(steps / 30 > .8 && steps / 30 < 1.6, `180deg turn took ${(steps / 30).toFixed(2)}s`);
  // Idle: constant target is bit-stable (no twist), any formation.
  for (const formation of ['square', 'schiltron', 'line']) {
    const u = H.makeUnit(formation === 'schiltron' ? 'schiltronSpearman' : 'lineInfRed',
      { formation, count: 64, facing: .9, seed: 8 });
    for (const m of u.men) {
      const target = F.soldierFacing(u, m);
      assert.equal(F.soldierFacing(u, m), target, 'idle facing not deterministic');
      assert.equal(F.turnManFacingToward(target, target, .08), target, 'idle man twists');
    }
  }
  // Square -> schiltron on the same slots: nobody flips to another
  // face; new radial facing stays within 45deg of the old face normal.
  const u = H.makeUnit('schiltronSpearman', { formation: 'square', count: 80, facing: .3, seed: 6 });
  const before = u.men.map(m => F.soldierFacing(u, m));
  u.formation = 'schiltron';
  u.men.forEach((m, i) => {
    const d = Math.abs(H.angDiff(F.soldierFacing(u, m), before[i]));
    assert.ok(d <= Math.PI / 4 + 1e-9, `square->schiltron man flipped ${d.toFixed(2)}rad`);
  });
  console.log(`[transition] 180deg turn ${(steps / 30).toFixed(2)}s, square->schiltron max flip <=45deg`);
});

test('wiring contracts: render/movement/combat read per-man facing', () => {
  // Render: model/weapon/shield yaw from soldierFacing, smoothed;
  // contact bends from his own face; non-bearing faces hold ready;
  // foot markers and corpses keep the per-man direction.
  assert.ok(/const baseFacing = soldierFacing\(u, m\);/.test(renderSrc), 'render baseFacing per man');
  assert.ok(/m\.facing = smoothedFacing\(m, targetFacing\);/.test(renderSrc), 'render smoothed per-man facing');
  assert.ok(/targetFacing = perimeter && role === 'ready' \? baseFacing\s*\n?\s*: baseFacing \+ clamp\(angDiff\(threat\.bearing, baseFacing\)/.test(renderSrc),
    'contact bends from own face, ready faces hold outward');
  assert.ok(/const dot = Math\.sin\(baseFacing\) \* t\.wx - Math\.cos\(baseFacing\) \* t\.wz;[\s\S]{0,200}?if \(faceThreat\) threat = faceThreat; else role = 'ready';/.test(renderSrc),
    'only bearing face fights');
  assert.ok(/dummy\.rotation\.set\(0, -\(m\.facing \?\? soldierFacing\(u, m\)\), 0\)/.test(renderSrc),
    'foot markers point out of the face');
  assert.ok(/m\.deadFacing = m\.facing \?\? soldierFacing\(m\.unit, m\)/.test(renderSrc),
    'corpse freezes per-man facing');
  assert.ok(!/let yaw = -u\.facing/.test(renderSrc), 'no all-men-unit-facing yaw left');
  // Movement: seek arc + front-rank gate per face; square<->schiltron
  // keeps slots (no re-match round the ring).
  // Perf lane: soldierFacing(u,m) is exactly u.facing off-perimeter
  // (routing or perimeterFacing null), so the call is perimeter-gated.
  assert.ok(/const manFacing = perimeter \? soldierFacing\(u, m\) : u\.facing;[\s\S]{0,300}?Math\.sin\(manFacing\)/.test(movementSrc),
    'seek front arc reads own facing');
  assert.ok(/\(perimeter \|\| s\.z < \.6 \|\|/.test(movementSrc), 'perimeter men are face front rank');
  assert.ok(/let keepSlots = isPerimeterFormation\(prevFormation \?\? ''\) &&/.test(movementSrc),
    'square<->schiltron keeps man on his face');
  // Combat: volley shooters + smoke from the bearing face, shield and
  // flank reads per face, braced spears on every face.
  assert.ok(/for \(const m of faceMenToward\(u, targetBearing\)\) shooters\.push\(m\);/.test(combatSrc),
    'volley shooters are the bearing face');
  assert.ok(/const sf = soldierFacing\(u, shooter\);/.test(combatSrc), 'smoke along shooter facing');
  assert.ok(/angDiff\(toShooter, soldierFacing\(victim\.unit, victim\)\)/.test(combatSrc),
    'shield frontal reads victim face');
  assert.ok(/const eAng = isPerimeterFormation\(effectiveFormation\(e\)\) \? 0 :/.test(combatSrc),
    'no flank/rear multiplier vs perimeter');
  assert.ok(/ang < \.7 \|\| isPerimeterFormation\(effectiveFormation\(def\)\)/.test(combatSrc),
    'braced spears brace on every face');
  assert.ok(/m\.deadFacing = m\.facing \?\? soldierFacing\(m\.unit, m\)/.test(combatSrc),
    'kill freezes per-man facing');
});

// Ian: whole square floating above ground/canopy. Root cause was
// manStandH's unconditional `- slotZ * 0.3`: square front-face slots
// sit at slotZ = -side/2, so stand height was +side/2*0.3 (~3.7m)
// with no works at all. Feet must equal per-man terrain height in
// every formation (corners included); only a manned work or an
// earthwork profile may lift a man, and canopy is never a platform.
import { standHeight, surfaceHAt } from '../src/earthworks.ts';

test('feet contact: every formation, sampled vs terrain, no float', () => {
  const ground = (x, z) => Math.sin(x * .05) * 3 + Math.cos(z * .04) * 2 + x * .01;
  for (const formation of ['line', 'column', 'loose', 'wedge', 'square',
                           'schiltron', 'shieldwall', 'testudo']) {
    for (const facing of [0, .7, Math.PI]) {
      const u = H.makeUnit('lineInfRed', { formation, count: 96, facing, seed: 3 });
      u.x = 40; u.z = -25;
      let corners = 0;
      for (const m of u.men) {
        const w = H.unitsFns.slotWorld(u, { x: m.slotX, z: m.slotZ });
        const feet = ground(w.x, w.z) + standHeight(0, 0, 0, m.slotZ);
        assert.ok(Math.abs(feet - ground(w.x, w.z)) < 1e-9,
          `${formation} facing ${facing} slot (${m.slotX},${m.slotZ}) floats ${feet - ground(w.x, w.z)}m`);
        if (isCorner(m)) corners++;
      }
      if (formation === 'square') assert.ok(corners >= 4, 'square corners sampled');
    }
  }
});

test('standHeight: manning step tapers by rank depth, never by face coordinate', () => {
  assert.equal(standHeight(0, 0, 0, -12.5), 0, 'square front face, no works: ground');
  assert.equal(standHeight(0, 0, 1, -12.5), 0, 'wallBlend without worksH: ground');
  assert.equal(standHeight(0, 2, 1, 0), 2, 'front rank on the step');
  assert.ok(Math.abs(standHeight(0, 2, 1, 2.3) - (2 - .69)) < 1e-9, 'rear rank lower step');
  assert.equal(standHeight(0, 2, 1, -12.5), 2, 'negative slotZ never adds above the step');
  assert.equal(standHeight(0, 2, 1, 30), 0, 'taper floors at ground');
  assert.equal(standHeight(1.4, 0, 0, -12.5), 1.4, 'earthwork profile still stands');
  assert.equal(standHeight(-.8, 0, 0, 0), -.8, 'ditch bottom still sinks');
});

test('canopy is not a platform: woods features give no surface height', () => {
  const woods = [{ kind: 'woods', x: 0, z: 0, w: 80, d: 80 }];
  assert.equal(surfaceHAt(woods, 0, 0), 0);
  assert.equal(surfaceHAt(woods, 30, -30), 0);
  assert.match(movementSrc, /return standHeight\(prof, u\.worksH, u\.wallBlend, slotZ\);/);
  assert.doesNotMatch(movementSrc, /worksH \* u\.wallBlend - slotZ/);
});
