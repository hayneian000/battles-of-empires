// Animation unit tests (Ian, Dec 22 2026): legal pose transitions,
// phase/stride foot-sliding bound, desync floor between neighbours,
// dead frozen, pause/speed clock. Deterministic.
//
// #43 step 6 piece 4 (Dec 31 2026): foot-sliding ground speeds and
// the dead-frozen behaviour are measured in the real game (charge
// lab via tests/app-harness.mjs) instead of the copied steering
// mirror / STEER constants in move-anim-harness.mjs, which this
// piece deletes. This file moves from the unit group to the app
// group, like cav-speed (piece 1).
//
// Fidelity: poseFor + assignPhaseGroups are REAL extracted code from
// units.ts (see move-anim-harness.mjs). Render/art cycle frequencies,
// swing amplitudes and sign conventions are parsed from src/render.ts /
// src/art/art.ts at load time and cross-checked against each other, so a
// sign flip or frequency drift in either file fails here. Thresholds in
// docs/QA_PROCESS.md ("Movement + animation thresholds").
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import * as H from './move-anim-harness.mjs';
import { closeApp, openApp } from './app-harness.mjs';

const { unitsFns, PHASE_GROUPS } = H;

let app;
before(async () => { app = await openApp(); });
after(async () => { await closeApp(app); });

/** Page-side: dress a unit centre + men on their slots (piece 1 pattern). */
const DRESS = `
  var dressAt = (u, x, z, facing) => {
    u.x = x; u.z = z; u.facing = facing;
    for (const m of u.men) {
      const w = window.T.units.slotWorld(u, { x: m.slotX || 0, z: m.slotZ || 0 });
      m.x = w.x; m.z = w.z;
    }
  };
`;
const POSES = ['stand', 'idle', 'march', 'aim', 'fire', 'reload', 'melee',
  'thrust', 'point', 'rout', 'fall', 'charge', 'seated'];

function parsePoseFreq() {
  const m = /const POSE_FREQ: Partial<Record<Pose, number>> = \{([^}]+)\};/.exec(H.artSrc);
  assert.ok(m, 'POSE_FREQ in art.ts');
  const out = {};
  for (const [, k, v] of m[1].matchAll(/(\w+): ([\d.]+)/g)) out[k] = Number(v);
  return out;
}
function parseCycleW() {
  const m = /const cycleW = pose === 'rout' \? ([\d.]+) : pose === 'melee' \? ([\d.]+) : pose === 'thrust' \? ([\d.]+)\s*\n?\s*: pose === 'charge' \? ([\d.]+) : pose === 'march' \? \(u\.def\.mounted \? ([\d.]+) : ([\d.]+)\) : 0;/
    .exec(H.renderSrc);
  assert.ok(m, 'cycleW mapping in render.ts - update parser + thresholds together');
  // reload left the free-running cycle table in Lane H: its phase is
  // progress on the unit's actual reload timer (reload-animation.test.mjs)
  return { rout: +m[1], melee: +m[2], thrust: +m[3], charge: +m[4], marchMounted: +m[5], march: +m[6] };
}
const POSE_FREQ = parsePoseFreq();
const CYCLE_W = parseCycleW();
const GALLOP_FREQ = Number(/const GALLOP_FREQ = ([\d.]+);/.exec(H.artSrc)?.[1]);

test('pose vocabulary + cycle frequencies agree across art.ts and render.ts', () => {
  const m = /export type Pose = ([^;]+);/.exec(H.artSrc);
  assert.ok(m, 'Pose type in art.ts');
  assert.deepEqual([...m[1].matchAll(/'(\w+)'/g)].map(x => x[1]), POSES);
  // render bucket clock must tick at the same w the geometry was baked at,
  // or phase groups drift against the stride (chorus-line / moonwalk)
  for (const pose of ['march', 'rout', 'melee', 'thrust'])
    assert.equal(CYCLE_W[pose], POSE_FREQ[pose], `${pose} cycleW ${CYCLE_W[pose]} != POSE_FREQ ${POSE_FREQ[pose]}`);
  assert.equal(CYCLE_W.charge, GALLOP_FREQ, 'charge cycleW must equal gallop freq');
  // mounted march = canter/gallop approach: cycles faster than foot
  // march, slower than the full charge gallop (lane N stride match)
  assert.ok(CYCLE_W.marchMounted > CYCLE_W.march && CYCLE_W.marchMounted < CYCLE_W.charge,
    `mounted march cycleW ${CYCLE_W.marchMounted} between foot march and charge`);
  // static poses have no cycle: geometry phase forced 0 in soldierGeometry
  for (const pose of ['stand', 'aim', 'fire', 'point', 'fall', 'seated'])
    assert.equal(POSE_FREQ[pose], undefined, `${pose} must stay static (no POSE_FREQ)`);
  assert.ok(/else effPhase = gallop \|\| freq \? \(\(phase % 1\) \+ 1\) % 1 : 0;/.test(H.artSrc),
    'soldierGeometry static-pose phase=0 contract (reload/fire quantize timer progress instead)');
  console.log(`[anim-freq] ${JSON.stringify(CYCLE_W)} gallop=${GALLOP_FREQ} phaseGroups=${PHASE_GROUPS}`);
});

test('phase sign contracts: bucket clock and group offsets advance forward', () => {
  // RED-GREEN tripwire: flipping any of these signs reverses stride phase
  // (moonwalking) while every numeric frequency still matches.
  assert.ok(/const phaseBucket = cycleW \? Math\.floor\(G\.battleTime \* cycleW \/ \(Math\.PI\*2\) \* PHASE_GROUPS\) % PHASE_GROUPS : 0;/
    .test(H.renderSrc), 'phaseBucket = floor(+battleTime * cycleW / 2PI * groups) % groups');
  assert.ok(/soldierGeometry\(um\.kit, pose, \(\(phaseBucket \+ g\) % PHASE_GROUPS\) \/ PHASE_GROUPS\)/
    .test(H.renderSrc), 'group g geometry phase = (bucket + g)/groups, increasing in g');
  // march/rout hip sign: theta = -A*sin(wt) so stance foot travels backward
  // relative to body (soldier faces/travels -Z). +s here = march in reverse.
  assert.ok(/legL\.hip\.rotation\.x = -s \* 0\.62; legR\.hip\.rotation\.x = s \* 0\.62;/.test(H.artSrc),
    'march hip sign legL=-s*A legR=+s*A');
  assert.ok(/legL\.hip\.rotation\.x = -s \* 0\.95; legR\.hip\.rotation\.x = s \* 0\.95;/.test(H.artSrc),
    'rout hip sign legL=-s*A legR=+s*A');
  assert.ok(/armL\.shoulder\.rotation\.x = s \* 0\.55;/.test(H.artSrc),
    'march arm counter-swing opposite left leg');
  // bucket arithmetic: monotone advance, exact period, no skipped bucket
  // at 60fps even at speedMul 4 (sim dt per frame 4/60=0.067s < bucket span)
  for (const [pose, w] of Object.entries(CYCLE_W)) {
    const bucket = (t) => Math.floor(t * w / (Math.PI * 2) * PHASE_GROUPS) % PHASE_GROUPS;
    const period = Math.PI * 2 / w, bucketSpan = period / PHASE_GROUPS;
    let prev = bucket(0), transitions = 0;
    for (let t = 0; t <= period * 3; t += 1 / 240) {
      const b = bucket(t);
      if (b !== prev) {
        assert.equal(b, (prev + 1) % PHASE_GROUPS, `${pose} bucket jumped ${prev}->${b}`);
        transitions++; prev = b;
      }
    }
    assert.ok(Math.abs(transitions - PHASE_GROUPS * 3) <= 1,
      `${pose} ${transitions} bucket transitions in 3 periods`);
    assert.ok(bucketSpan > 4 / 60, `${pose} bucket span ${bucketSpan.toFixed(3)}s skipped at speedMul 4`);
  }
});

test('poseFor: legal pose for every state combination, all unit defs', () => {
  // Exhaustive state grid over every def in the game (all eras): pose must
  // be in the legal set for (mounted, routing, engaged, speed, missile).
  H.unitsG.battleTime = 100;
  let checked = 0;
  for (const [defKey, def] of Object.entries(H.DEFS)) {
    for (const state of ['steady', 'wavering', 'routing'])
      for (const engaged of [false, true])
        for (const speedNow of [0, .3, .5, 2, 4, 8]) {
          const u = { def, defKey, state, engaged, speedNow,
            volleyAt: -99, reload: 99, fireAtWill: true, ammo: 10 };
          const pose = unitsFns.poseFor(u);
          checked++;
          assert.ok(POSES.includes(pose), `${defKey} illegal pose ${pose}`);
          if (state === 'routing')
            assert.equal(pose, def.mounted ? 'charge' : 'rout', `${defKey} routing pose`);
          else if (engaged)
            assert.ok(['charge', 'melee', 'thrust'].includes(pose), `${defKey} engaged pose ${pose}`);
          else if (speedNow > .4) {
            assert.ok(['march', 'charge'].includes(pose), `${defKey} moving pose ${pose} at ${speedNow}m/s`);
            if (!def.mounted) assert.equal(pose, 'march', `${defKey} foot moving must march`);
            if (def.mounted && speedNow > 3.4) assert.equal(pose, 'charge', `${defKey} fast mounted must charge-pose`);
          } else {
            assert.ok(!['march', 'rout', 'charge', 'melee', 'thrust'].includes(pose),
              `${defKey} stationary pose ${pose} (locomotion pose while still)`);
          }
          if (pose === 'rout') assert.ok(!def.mounted, `${defKey} mounted rout pose`);
          if (pose === 'seated') assert.ok(def.mounted, `${defKey} foot seated pose`);
        }
  }
  console.log(`[pose-grid] ${checked} def/state combos legal`);
});

test('poseFor: missile fire/aim/reload windows and mounted thresholds', () => {
  const foot = H.makeUnit('wallachianArcher', { seed: 1 });
  const base = { def: foot.def, state: 'steady', engaged: false, speedNow: 0,
    fireAtWill: true, ammo: 10, reload: 99, volleyAt: -99 };
  H.unitsG.battleTime = 50;
  assert.equal(unitsFns.poseFor({ ...base, volleyAt: 49.8 }), 'fire', 'fire window <.45s after volley');
  assert.equal(unitsFns.poseFor({ ...base, volleyAt: 49.4, reload: .5 }), 'aim', 'aim when reload<1.2');
  assert.equal(unitsFns.poseFor({ ...base, volleyAt: 47, reload: 3, reloadTotal: 6 }), 'reload',
    'reload drill while the timer runs (Lane H: whole timer, not 6 s)');
  assert.equal(unitsFns.poseFor({ ...base, volleyAt: 40, reload: 3 }), 'stand',
    'no reloadTotal (never fired) = loaded, no drill');
  assert.equal(unitsFns.poseFor({ ...base, volleyAt: 47, reload: 3, reloadTotal: 6, ammo: 0 }), 'reload',
    'characterized: reload drill ignores ammo (aim checks it, reload does not)');
  assert.equal(unitsFns.poseFor({ ...base, speedNow: 1, volleyAt: 49.8 }), 'march',
    'moving overrides fire pose');
  const cav = H.makeUnit('knight', { seed: 2 });
  const cbase = { def: cav.def, state: 'steady', engaged: false, volleyAt: -99,
    reload: 99, fireAtWill: true, ammo: 0 };
  assert.equal(unitsFns.poseFor({ ...cbase, speedNow: 0 }), 'seated');
  assert.equal(unitsFns.poseFor({ ...cbase, speedNow: 2 }), 'march', 'mounted trot = march/gallop gait');
  assert.equal(unitsFns.poseFor({ ...cbase, speedNow: 3.5 }), 'charge');
  // render.ts mounted overrides (contract): engaged grind vs burst
  assert.ok(/if \(u\.engaged\) pose = u\.speedNow > 2\.2 \? 'charge' : 'melee';/.test(H.renderSrc),
    'engaged mounted: charge only above 2.2m/s, else melee grind (no gallop-in-place)');
  assert.ok(/pose = td > 45 \? 'march' : 'charge';/.test(H.renderSrc),
    'mounted approach: trot beyond 45m, charge pose inside');
});

test('legal pose transitions along a driven battle sequence', () => {
  // Idle -> walk -> run -> engaged -> rout for foot; idle -> trot ->
  // charge -> engaged grind -> rout for mounted. Every consecutive pair
  // must be in the allowed graph; no stand/seated while moving fast, no
  // march while engaged, rout is terminal-ish (only charge for mounted).
  const allowed = {
    stand: ['stand', 'march', 'aim', 'fire', 'reload', 'melee', 'thrust', 'rout'],
    seated: ['seated', 'march', 'charge', 'melee', 'rout'],
    march: ['march', 'stand', 'seated', 'charge', 'melee', 'thrust', 'rout', 'aim', 'reload'],
    charge: ['charge', 'march', 'melee', 'seated', 'rout'],
    melee: ['melee', 'thrust', 'march', 'charge', 'rout', 'stand'],
    thrust: ['thrust', 'melee', 'march', 'rout', 'stand'],
    aim: ['aim', 'fire', 'march', 'stand', 'melee', 'thrust', 'rout'],
    fire: ['fire', 'aim', 'reload', 'march', 'stand', 'rout'],
    reload: ['reload', 'aim', 'fire', 'march', 'stand', 'rout'],
    rout: ['rout'],
    idle: ['idle', 'stand', 'march'],
    point: ['point', 'stand', 'march'],
    fall: ['fall'],
  };
  const seq = (defKey, script) => {
    const u = H.makeUnit(defKey, { seed: 5 });
    const poses = [];
    for (const patch of script) {
      Object.assign(u, patch);
      H.unitsG.battleTime = patch._t ?? H.unitsG.battleTime;
      poses.push(unitsFns.poseFor(u));
    }
    for (let i = 1; i < poses.length; i++)
      assert.ok(allowed[poses[i - 1]].includes(poses[i]),
        `${defKey} illegal transition ${poses[i - 1]} -> ${poses[i]}`);
    return poses;
  };
  const foot = seq('legionary', [
    { state: 'steady', engaged: false, speedNow: 0 },
    { speedNow: 1.2 }, { speedNow: 3 }, { speedNow: 1 },
    { engaged: true, speedNow: .4 }, { engaged: true, speedNow: 0 },
    { state: 'routing', engaged: false, speedNow: 3 },
  ]);
  assert.deepEqual(foot, ['stand', 'march', 'march', 'march', 'thrust', 'thrust', 'rout']);
  const cav = seq('knight', [
    { state: 'steady', engaged: false, speedNow: 0 },
    { speedNow: 2 }, { speedNow: 5 }, { engaged: true, speedNow: 4 },
    { state: 'routing', engaged: false, speedNow: 6 },
  ]);
  assert.deepEqual(cav, ['seated', 'march', 'charge', 'charge', 'charge']); // mounted rout reuses charge gait
  console.log(`[transitions] foot=${foot.join('>')} cav=${cav.join('>')}`);
});

test('foot-sliding bound: stride frequency vs measured ground speed (walk/run/rout/gallop)', async () => {
  // Matched speed = stride length per cycle / period. Foot travel per
  // cycle ~= 4 * legLen * sin(A) (two steps, hip amplitude A), leg ~0.84
  // art units (art.ts march comment), render scale parsed from render.ts.
  // Cycle frequency is FIXED per pose (not speed-scaled), so sliding ratio
  // = matchedSpeed / groundSpeed varies with speed: ratio 1 = no slide,
  // >1 feet cycle faster than ground (moonwalk-ish), <1 skating.
  // Target band 0.75-1.33. Measured Dec 22 2026: walk ~1.9 (miss),
  // run ~1.0 (hit - march pose is tuned to run speed, Ian's run default),
  // rout ~2.0 (miss). Ceilings below are regression bounds, target in
  // QA_PROCESS.md. If cycleW becomes speed-scaled, tighten to target.
  // Ground speeds are the real legionary's peak speedNow in the charge
  // lab (piece 4; the mirror version used def.speed and def.speed x
  // parsed runFoot, and priced rout at run speed). Real rout is
  // faster than run (peak 3.20 vs 3.01 m/s), so the rout ratio
  // improves from 2.06 to ~1.94 - same ceiling, honest denominator.
  const marchA = Number(/legL\.hip\.rotation\.x = -s \* ([\d.]+); legR\.hip\.rotation\.x = s \* [\d.]+;/.exec(H.artSrc)[1]);
  const routA = Number(/legL\.hip\.rotation\.x = -s \* ([\d.]+); legR\.hip\.rotation\.x = s \* [\d.]+;\s*\n\s*legL\.knee\.rotation\.x = -Math\.max\(0, -c\) \* 1\.15;/.exec(H.artSrc)[1]);
  const legLen = .84;
  const renderScale = Number(/const scale = u\.def\.general \? [\d.]+ : ([\d.]+);/.exec(H.renderSrc)?.[1] ?? 1.3);
  const matched = (A, w) => 4 * legLen * Math.sin(A) * renderScale / (Math.PI * 2 / w);
  const marchMatched = matched(marchA, CYCLE_W.march);
  const routMatched = matched(routA, CYCLE_W.rout);
  const speeds = await app.eval(async (dress) => {
    eval(dress);
    const out = {};
    for (const mode of ['walk', 'run', 'rout']) {
      await window.__game.startChargeLab({ attacker: 'legionary', defender: 'lineInfBlue',
        distance: 160, angle: 'flank', order: false, seed: 11, defenderFireAtWill: false });
      const [u, def] = window.T.G.units;
      u.fireAtWill = false; def.fireAtWill = false;
      dressAt(def, 160, 160, Math.PI); // silent, out of the way
      dressAt(u, 160, 0, 0);
      if (mode === 'rout') {
        u.state = 'routing'; u.shattered = true; u.morale = 5;
        u.routSince = window.T.G.battleTime; u.run = true;
      } else {
        window.T.orders.orderMove(u, 160, -160, null, 0, true);
        u.run = mode === 'run';
      }
      let peak = 0;
      for (let tick = 0; tick < 400; tick++) { // 20 s at FIXED_DT 1/20
        window.T.sim.stepFixed(1, null, { snapshot: false });
        peak = Math.max(peak, u.speedNow);
      }
      out[mode] = peak;
    }
    return out;
  }, DRESS);
  const ratios = {
    walk: marchMatched / speeds.walk, run: marchMatched / speeds.run,
    rout: routMatched / speeds.rout,
  };
  console.log(`[slide] marchA=${marchA} routA=${routA} scale=${renderScale} matched march=${marchMatched.toFixed(2)}m/s rout=${routMatched.toFixed(2)}m/s ` +
    `speeds walk=${speeds.walk.toFixed(2)} run=${speeds.run.toFixed(2)} rout=${speeds.rout.toFixed(2)}m/s ` +
    `ratios walk=${ratios.walk.toFixed(2)} run=${ratios.run.toFixed(2)} rout=${ratios.rout.toFixed(2)} (target 0.75-1.33)`);
  assert.ok(ratios.run > .75 && ratios.run < 1.4,
    `run foot-sliding ratio ${ratios.run.toFixed(2)} outside target band (run is the default gait)`);
  assert.ok(ratios.walk < 2.2, `walk sliding ratio ${ratios.walk.toFixed(2)} > 2.2 ceiling`);
  assert.ok(ratios.rout < 2.4, `rout sliding ratio ${ratios.rout.toFixed(2)} > 2.4 ceiling`);
  assert.ok(ratios.walk > ratios.run, 'fixed cycle freq: walk must slide more than run');
  // gallop: horse leg swing amplitude from setGait; stride must at least
  // grow with charge speed ordering (trot pose below charge pose speed)
  assert.ok(CYCLE_W.charge > CYCLE_W.march, 'gallop cycles faster than march');
  assert.deepEqual(app.errors, []);
});

test('desync floor: neighbours never share a phase group; groups balanced', () => {
  // assignPhaseGroups (real code): file-left and rank-ahead neighbours are
  // forbidden the same group, so adjacent men are >= 1/PHASE_GROUPS of a
  // cycle apart in stride/chop. Chorus-line regression = same-group
  // neighbours or a collapsed group distribution.
  for (const defKey of ['legionary', 'knight', 'lineInfRed', 'housecarl']) {
    const u = H.makeUnit(defKey, { seed: 99 });
    const { groupOf, counts } = unitsFns.assignPhaseGroups(u);
    assert.equal(counts.reduce((a, b) => a + b, 0), u.men.length, `${defKey} group counts sum`);
    for (let g = 0; g < PHASE_GROUPS; g++)
      assert.ok(counts[g] / u.men.length > .12,
        `${defKey} phase group ${g} only ${(counts[g] / u.men.length * 100).toFixed(0)}% - desync collapsed`);
    // adjacency in formation order: file neighbours are consecutive men,
    // rank neighbours sit one file-count apart in the slot list
    const slots = unitsFns.formationSlots(u);
    const frontRow = slots.filter(sl => Math.abs(sl.z - slots[0].z) < .6).length;
    let adj = 0, same = 0, fileSame = 0, minDiff = PHASE_GROUPS;
    const checkPair = (i, j, isFile) => {
      if (j >= u.men.length) return;
      adj++;
      const d = Math.abs(groupOf[i] - groupOf[j]);
      const circ = Math.min(d, PHASE_GROUPS - d);
      if (circ === 0) { same++; if (isFile) fileSame++; }
      minDiff = Math.min(minDiff, circ);
    };
    for (let i = 0; i < u.men.length; i++) { checkPair(i, i + 1, true); checkPair(i, i + frontRow, false); }
    console.log(`[desync] ${defKey} counts=${counts.join('/')} adjacentPairs=${adj} sameGroup=${same} minPhaseDiff=${minDiff}/${PHASE_GROUPS} cycle`);
    assert.ok(adj > 20, `${defKey} adjacency sample too small`);
    // STRICT: file neighbours (consecutive men) never share - prev-man
    // forbidding in assignPhaseGroups guarantees it. CEILING: rank
    // neighbours can share (~7% measured Dec 22) because slot dressing
    // jitter makes slotX columns near-unique, defeating the grid-based
    // rank forbidding. Target 0% in QA_PROCESS; ceiling 12%.
    assert.equal(fileSame, 0, `${defKey} ${fileSame} file-neighbour pairs share a phase group (chorus line)`);
    assert.ok(same / adj <= .12, `${defKey} same-group neighbour rate ${(same / adj * 100).toFixed(0)}% > 12% ceiling`);
  }
  // per-man phase seeds themselves are spread (bob/sway desync source)
  const u = H.makeUnit('legionary', { seed: 123 });
  const phases = u.men.map(m => m.phase / (Math.PI * 2));
  for (let q = 0; q < 4; q++) {
    const frac = phases.filter(p => p >= q / 4 && p < (q + 1) / 4).length / phases.length;
    assert.ok(frac > .12 && frac < .38, `phase quartile ${q} holds ${(frac * 100).toFixed(0)}%`);
  }
});

test('dead frozen: no pose cycle, facing captured at death, body does not move', async () => {
  // Contracts: render deadFacing lazy-freeze, fall pose static (no
  // POSE_FREQ entry, checked above), sim deadT caps at 1 and only fling
  // integrates position, movement separation excludes corpses (pure core
  // kind filter) and slot steering only iterates alive men.
  // Per-man since square-facing lane: rear-face corpses freeze facing
  // out of their face (m.facing), not the unit facing.
  assert.ok(/function deadFacingOf\(m: Soldier\): number \{[\s\S]{0,220}?if \(m\.deadFacing === undefined\) m\.deadFacing = m\.facing \?\? soldierFacing\(m\.unit, m\);/
    .test(H.renderSrc), 'deadFacing captured once at death, per-man');
  assert.ok(/if \(m\.deadT < 1\) m\.deadT = Math\.min\(1, m\.deadT \+ dt\*2\.4\);/.test(H.simSrc),
    'deadT tip-over caps at 1');
  // Perf lane: men loop is index-based (hash cache) and skips dead.
  assert.ok(/for \(let mi = 0; mi < u\.men\.length; mi\+\+\) \{\s*\n\s*const m = u\.men\[mi\];\s*\n\s*if \(!m\.alive\) continue;\s*\n\s*const s = slots\[m\.slotIdx\]/.test(H.movementSrc),
    'slot steering iterates alive men only');
  assert.ok(/if \(b\.kind === 'corpse'\) continue;/.test(H.movementSrc),
    'separation solver excludes corpses');
  // behavioural, real game (piece 4; was the steering mirror): dead
  // men in a running unit stay exactly where they fell for 15 s.
  const r = await app.eval(async (dress) => {
    eval(dress);
    await window.__game.startChargeLab({ attacker: 'legionary', defender: 'lineInfBlue',
      distance: 160, angle: 'flank', order: false, seed: 61, defenderFireAtWill: false });
    const [u, def] = window.T.G.units;
    u.fireAtWill = false; def.fireAtWill = false;
    dressAt(def, 160, 160, Math.PI);
    dressAt(u, 0, 0, 0);
    const dead = u.men.slice(0, 10);
    for (const m of dead) { m.alive = false; m.deadT = 1; }
    const frozen = dead.map(m => [m.x, m.z, m.phase]);
    window.T.orders.orderMove(u, 0, -60, null, 0, true);
    u.run = true;
    for (let tick = 0; tick < 300; tick++) // 15 s at FIXED_DT 1/20
      window.T.sim.stepFixed(1, null, { snapshot: false });
    return { z: u.z, alive: u.men.filter(m => m.alive).length,
      moved: dead.map((m, i) => Math.hypot(m.x - frozen[i][0], m.z - frozen[i][1])),
      phaseSame: dead.every((m, i) => m.phase === frozen[i][2]),
      deadT: dead.map(m => m.deadT) };
  }, DRESS);
  assert.deepEqual(r.moved, Array(10).fill(0), 'dead man moved from where he fell');
  assert.ok(r.phaseSame, 'dead man phase advanced');
  assert.deepEqual(r.deadT, Array(10).fill(1), 'deadT past its cap');
  assert.ok(r.z < -35, `unit still moved with dead men present (z=${r.z.toFixed(1)})`);
  assert.deepEqual(app.errors, []);
  // riderless horse starts only after rider has fallen (deadT>=1)
  assert.ok(/if \(m\.alive \|\| m\.deadT < 1\) continue; \/\/ rider still falling: horse stands/
    .test(H.movementSrc), 'riderless horse waits for fall');
});

test('pause/speed clock: paused freezes sim+anim, speedMul scales both, fixed 1/20 ticks', () => {
  // main.ts contracts (T1 fixed timestep; behavior in timestep.test.mjs)
  assert.ok(/simClock\.advance\(rawDt, G\.speedMul, G\.paused,/.test(H.mainSrc),
    'accumulator credited frameDt*speedMul, paused discards');
  assert.ok(!/simDt\s*\/\s*steps/.test(H.mainSrc), 'no variable substep split');
  assert.ok(/const dt = FIXED_DT;/.test(H.simSrc), 'every tick is FIXED_DT');
  assert.ok(/G\.battleTime \+= dt;/.test(H.simSrc), 'battleTime advances by sim dt (anim clock = sim clock)');
  // anim bucket is a pure function of battleTime: pause freezes it,
  // speedMul advances it proportionally, never backwards. Credited
  // sim time per frame = frameDt*speedMul (0 paused); ticks quantize
  // it to 1/20 in the accumulator without changing the total.
  const frame = (frameDt, speedMul, paused) =>
    ({ simDt: paused ? 0 : frameDt * speedMul });
  const bucket = (t, w) => Math.floor(t * w / (Math.PI * 2) * PHASE_GROUPS) % PHASE_GROUPS;
  let t = 3.7;
  const b0 = bucket(t, CYCLE_W.march);
  assert.equal(bucket(t + frame(1 / 60, 1, true).simDt, CYCLE_W.march), b0, 'pause freezes phase bucket');
  let prev = b0, advanced = 0;
  for (let i = 0; i < 120; i++) { // 2 real seconds at speedMul 2 = 4 sim seconds
    t += frame(1 / 60, 2, false).simDt;
    const b = bucket(t, CYCLE_W.march);
    if (b !== prev) { assert.equal(b, (prev + 1) % PHASE_GROUPS, 'bucket never goes backward'); advanced++; prev = b; }
  }
  const expected = 4 * CYCLE_W.march / (Math.PI * 2) * PHASE_GROUPS;
  assert.ok(Math.abs(advanced - expected) <= 1,
    `speedMul 2 bucket advances ${advanced} vs expected ${expected.toFixed(1)}`);
  console.log(`[clock] fixed tick ok, pause frozen, speedMul2 advances=${advanced} (expected ${expected.toFixed(1)})`);
});
