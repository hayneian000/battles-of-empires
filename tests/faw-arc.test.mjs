// FAW arc discipline (Ian): fire-at-will units twisted the whole
// formation to face their target. Contract: FAW never changes
// anchor/facing/slots; individual men/guns aim only inside the
// firing/traverse arc; outside it fire holds with the out-of-arc
// state word; an explicit attack order may turn/move/face (and
// fire waits until the target bears). Artillery traverse bounded
// the same way. Pure core: src/behavior.ts; glue contracts static
// (ai/combat/movement/render/hud cannot be imported by node).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  BEHAVIOR, OUT_OF_ARC_WORD, angDelta, defaultBehavior, fawAimOffset,
} from '../src/behavior.ts';
import { mulberry32 } from '../src/ballistics.ts';

const read = rel => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const ai = read('src/ai.ts'), combat = read('src/combat.ts'),
      movement = read('src/movement.ts'), render = read('src/render.ts'),
      hud = read('src/hud.ts');

const base = (over = {}) => ({
  order: 'idle', hasDest: false, engaged: false, routing: false,
  destroyed: false, awake: true, onWall: false, formation: 'line',
  braced: false, mounted: false, general: false,
  hasMissile: true, missileRange: 145, hasArtillery: false,
  artilleryRange: 0, meleeMode: false, fireAtWill: true,
  autoRetreat: true, ammo: 16, stance: 'guard', sinceRetreat: Infinity,
  threat: null, ...over,
});
const threat = (over = {}) => ({
  dist: 90, angleAbs: 0, mounted: false, routing: false,
  missile: true, artillery: false, closing: false, name: 'Enemy',
  ...over,
});

// Formation footprint: slotWorld rotation (units.ts) applied to a
// 24x4 line's slots around the anchor. Heading/footprint identity
// is the regression: FAW ticks must leave both bit-identical.
const SLOTS = [];
for (let r = 0; r < 4; r++) for (let f = 0; f < 24; f++)
  SLOTS.push({ x: (f - 11.5) * 0.95, z: r * 1.15 });
function footprint(anchor, facing) {
  const sin = Math.sin(facing), cos = Math.cos(facing);
  return SLOTS.map(s => [
    anchor.x + s.x * cos + s.z * sin,
    anchor.z + s.x * sin - s.z * cos,
  ]);
}

// Apply a decision exactly as ai.updatePlayerDefaultBehavior does
// for the actions under test: face-threat (melee guard) turns;
// return-fire / hold-arc / artillery-engage write NO facing/anchor.
function applyGlue(unit, decision, bearing, dt) {
  if (decision.action === 'face-threat') {
    unit.destFacing = bearing;
    unit.facing += Math.max(-dt * BEHAVIOR.faceTurnRate,
      Math.min(dt * BEHAVIOR.faceTurnRate, angDelta(bearing, unit.facing)));
  }
  // hold-arc / return-fire / artillery-engage / hold-fire / guard:
  // no anchor, facing, destFacing or slot writes.
}

test('fawAimOffset: inside arc aims, outside holds, wrap-safe', () => {
  assert.equal(fawAimOffset(0, 0.5, BEHAVIOR.fireArc), 0.5);
  assert.equal(fawAimOffset(0, -BEHAVIOR.fireArc, BEHAVIOR.fireArc),
    -BEHAVIOR.fireArc, 'arc edge bears');
  assert.equal(fawAimOffset(0, BEHAVIOR.fireArc + 0.01, BEHAVIOR.fireArc), null);
  assert.equal(fawAimOffset(0, Math.PI, BEHAVIOR.fireArc), null, 'rear holds');
  // Wrap: facing near +PI, bearing near -PI is a small offset.
  const off = fawAimOffset(Math.PI - 0.1, -Math.PI + 0.2, BEHAVIOR.fireArc);
  assert.ok(Math.abs(off - 0.3) < 1e-9, `wrap offset ${off}`);
  // Perimeter formations pass PI: every face bears.
  assert.notEqual(fawAimOffset(0, Math.PI, Math.PI), null);
  // Artillery traverse is the tighter bound.
  assert.ok(BEHAVIOR.artilleryArc < BEHAVIOR.fireArc);
  assert.equal(fawAimOffset(0, 0.8, BEHAVIOR.artilleryArc), null);
  assert.equal(fawAimOffset(0, 0.8, BEHAVIOR.fireArc), 0.8);
});

test('regression: FAW heading/footprint unchanged, flank + rear + in-arc', () => {
  for (let seed = 1; seed <= 32; seed++) {
    const rng = mulberry32(seed * 6151);
    // Bearings across the full circle, distances inside musket range.
    const bearing = (rng() * 2 - 1) * Math.PI;
    const dist = 40 + rng() * 100;
    const unit = { x: 12.5, z: -30.25, facing: 0.7, destFacing: 0.7 };
    const anchor0 = { x: unit.x, z: unit.z };
    const foot0 = footprint(anchor0, unit.facing);
    let sawHold = false, sawFire = false;
    for (let tick = 0; tick < 20 * 15; tick++) {
      const angleAbs = Math.abs(angDelta(bearing, unit.facing));
      const d = defaultBehavior(base({
        threat: threat({ dist, angleAbs }),
      }));
      if (angleAbs <= BEHAVIOR.fireArc) {
        assert.equal(d.action, 'return-fire', `seed ${seed} in-arc`);
        sawFire = true;
      } else {
        assert.equal(d.action, 'hold-arc', `seed ${seed} out-of-arc`);
        assert.equal(d.word, OUT_OF_ARC_WORD);
        sawHold = true;
      }
      applyGlue(unit, d, bearing, 1 / 20);
      // Bit-identical anchor/heading/destFacing every tick.
      assert.equal(unit.x, anchor0.x); assert.equal(unit.z, anchor0.z);
      assert.equal(unit.facing, 0.7); assert.equal(unit.destFacing, 0.7);
    }
    assert.deepEqual(footprint({ x: unit.x, z: unit.z }, unit.facing), foot0,
      `seed ${seed}: footprint twisted under FAW`);
    assert.ok(sawHold !== sawFire, 'one bearing, one regime');
  }
});

test('regression: explicit attack turns heading/footprint, then bears', () => {
  // Explicit order: default behavior hands off; movement turns the
  // formation at its bounded rate toward the target bearing.
  const bearing = 2.4; // rear-flank target
  const unit = { x: 0, z: 0, facing: 0, destFacing: null };
  const foot0 = footprint(unit, unit.facing);
  const d0 = defaultBehavior(base({
    order: 'attack',
    threat: threat({ angleAbs: Math.abs(angDelta(bearing, 0)) }),
  }));
  assert.equal(d0.action, 'none', 'explicit attack wins over defaults');
  assert.equal(fawAimOffset(unit.facing, bearing, BEHAVIOR.fireArc), null,
    'fire holds while turning onto the ordered target');
  let bearAt = null;
  for (let tick = 0; tick < 20 * 10; tick++) {
    unit.facing += Math.max(-BEHAVIOR.faceTurnRate / 20,
      Math.min(BEHAVIOR.faceTurnRate / 20, angDelta(bearing, unit.facing)));
    if (fawAimOffset(unit.facing, bearing, BEHAVIOR.fireArc) !== null
        && bearAt === null) bearAt = tick / 20;
  }
  assert.ok(bearAt !== null && bearAt > 0.5 && bearAt < 3,
    `bears after bounded turn at ${bearAt}s`);
  assert.ok(Math.abs(angDelta(bearing, unit.facing)) < 1e-9,
    'formation now faces the ordered target');
  assert.notDeepEqual(footprint(unit, unit.facing), foot0,
    'explicit attack DOES rotate the footprint');
});

test('artillery: traverse bounded, out-of-arc holds with word', () => {
  const gun = (angleAbs) => defaultBehavior(base({
    hasMissile: false, missileRange: 0,
    hasArtillery: true, artilleryRange: 520, ammo: 40,
    threat: threat({ dist: 300, angleAbs, name: 'Enemy Line' }),
  }));
  assert.equal(gun(0).action, 'artillery-engage');
  assert.equal(gun(BEHAVIOR.artilleryArc).action, 'artillery-engage');
  const held = gun(BEHAVIOR.artilleryArc + 0.2);
  assert.deepEqual([held.action, held.word], ['hold-arc', OUT_OF_ARC_WORD]);
  assert.equal(gun(Math.PI).action, 'hold-arc', 'rear target: no twist');
  // Seeded battery: heading/footprint unchanged under FAW engage+hold.
  for (let seed = 1; seed <= 16; seed++) {
    const rng = mulberry32(seed * 27183);
    const bearing = (rng() * 2 - 1) * Math.PI;
    const unit = { x: -40, z: 60, facing: -0.4, destFacing: -0.4 };
    const foot0 = footprint(unit, unit.facing);
    for (let tick = 0; tick < 20 * 10; tick++) {
      const d = defaultBehavior(base({
        hasMissile: false, missileRange: 0,
        hasArtillery: true, artilleryRange: 520, ammo: 40,
        threat: threat({ dist: 260,
          angleAbs: Math.abs(angDelta(bearing, unit.facing)) }),
      }));
      assert.ok(['artillery-engage', 'hold-arc'].includes(d.action));
      applyGlue(unit, d, bearing, 1 / 20);
      assert.equal(unit.facing, -0.4);
      assert.equal(unit.destFacing, -0.4);
    }
    assert.deepEqual(footprint(unit, unit.facing), foot0);
  }
});

test('melee guard still faces a closing flank threat (not FAW)', () => {
  const d = defaultBehavior(base({
    hasMissile: false, missileRange: 0,
    threat: threat({ dist: 30, angleAbs: 1.8, mounted: true,
                     missile: false, closing: true }),
  }));
  assert.equal(d.action, 'face-threat');
  // Braced ranged: faces fire independently, no hold-arc.
  const b = defaultBehavior(base({
    formation: 'square', braced: true,
    threat: threat({ dist: 60, angleAbs: 2.6 }),
  }));
  assert.equal(b.word, 'Braced');
});

test('wiring: no FAW facing writes; combat/movement/render/hud gates', () => {
  const glue = ai.slice(ai.indexOf('updatePlayerDefaultBehavior'),
                        ai.indexOf('export function updateAI'));
  const engage = glue.slice(glue.indexOf("case 'artillery-engage':"),
                            glue.indexOf("case 'skirmish-retreat':"));
  assert.ok(!/u\.facing|u\.destFacing/.test(
    engage.replace(/\/\/[^\n]*/g, '')),
    'FAW glue writes no facing/destFacing');
  assert.match(glue, /case 'hold-arc':/, 'hold-arc handled in glue');
  // AI plan shooters: explicit attack order, never a facing snap.
  assert.ok(!/u\.facing\s*=/.test(ai), 'ai.ts has no facing snap');
  assert.match(ai, /orderAttack\(u, enemy, false, true\)/);
  // AI guns re-lay by explicit in-place order only.
  assert.match(ai, /orderMove\(u, u\.x, u\.z, bearing, 0, true\)/);
  // Combat: arc gates + in-arc alternate + hold word + explicit split.
  assert.match(combat, /export function isExplicitFireTarget/);
  assert.match(combat, /export function inArcAlternateTarget/);
  assert.ok((combat.match(/holdReason = 'target out of arc'/g) || []).length >= 3,
    'missile + artillery + final gate set the out-of-arc hold');
  assert.match(combat, /BEHAVIOR\.artilleryArc/);
  assert.match(combat, /BEHAVIOR\.fireArc/);
  assert.ok(!/ang > 1\.15/.test(combat), 'magic arc number retired');
  // Movement: bounded gun traverse, battery facing untouched by FAW.
  assert.match(movement, /gunTraverse/);
  assert.match(movement, /fawAimOffset\(u\.facing/);
  assert.match(movement, /gun\.group\.rotation\.y = -gunFacing/);
  // Render: individual aim bend inside arc only.
  assert.match(render, /aimOffset/);
  assert.match(render, /targetFacing = baseFacing \+ aimOffset/);
  // HUD: out-of-arc word instead of Return fire / Engaging.
  assert.match(hud, /OUT_OF_ARC_WORD/);
  assert.ok(OUT_OF_ARC_WORD.includes('out of arc'));
});
