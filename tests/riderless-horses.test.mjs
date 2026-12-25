// Riderless horses (lane M): cap, short mill -> flee to edge -> clean
// despawn, combat-lane avoidance, and the cull sphere that keeps horse
// BODIES visible at every zoom (unit-centred sphere culled bodies when
// zoomed in on horses the unit had left behind, while the shadow pass
// still cast them: shadow horses, no bodies).
// Pure core lives in src/movement.ts between PURE RIDERLESS markers;
// extract + transpile + simulate the exact code the game runs.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { closeApp, openApp } from './app-harness.mjs';

const movementSrc = readFileSync(new URL('../src/movement.ts', import.meta.url), 'utf8');
const renderSrc = readFileSync(new URL('../src/render.ts', import.meta.url), 'utf8');
const begin = movementSrc.indexOf('// === PURE RIDERLESS HORSE CORE BEGIN ===');
const end = movementSrc.indexOf('// === PURE RIDERLESS HORSE CORE END ===');
assert.ok(begin > 0 && end > begin, 'pure riderless core markers present');
const js = ts.transpileModule(movementSrc.slice(begin, end),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const mod = { exports: {} };
new Function('module', 'exports', js)(mod, mod.exports);
const {
  RIDERLESS_HORSE_CAP, RIDERLESS_HORSE_MAX_AGE,
  RIDERLESS_FIELD_X, RIDERLESS_FIELD_Z,
  createRiderlessHorse, stepRiderlessHorse,
  riderlessEdgeHeading, riderlessFleeHeading, riderlessHorseCullSphere,
} = mod.exports;

const DT = 1 / 30;
/** Step a horse from t0 for `seconds`; returns despawn time or null. */
function run(h, t0, seconds, obstacles = [], onStep = null) {
  for (let t = t0; t < t0 + seconds; t += DT) {
    const became = stepRiderlessHorse(h, t, DT, obstacles);
    if (onStep) onStep(h, t);
    if (became) return t;
    assert.equal(h.gone, false, 'gone only via the despawn step');
  }
  return null;
}

test('cap: battle-wide active horses never exceed the cap, excess born gone', () => {
  let active = 0, bornGone = 0;
  const horses = [];
  for (let i = 0; i < 60; i++) {
    const h = createRiderlessHorse(i * 1.37 + .5, (i % 10) * 4 - 20, (i % 6) * 4 - 10, 0, 100, active);
    if (h.gone) bornGone++; else active++;
    horses.push(h);
    assert.ok(active <= RIDERLESS_HORSE_CAP, `active ${active} <= cap`);
  }
  assert.equal(active, RIDERLESS_HORSE_CAP, 'cap fills exactly');
  assert.equal(bornGone, 60 - RIDERLESS_HORSE_CAP, 'rest refused, not queued');
  // A despawn frees exactly one slot, once.
  const first = horses.find(h => !h.gone);
  const goneAt = run(first, 100, RIDERLESS_HORSE_MAX_AGE + 5);
  assert.ok(goneAt !== null, 'first horse despawns');
  active--;
  assert.equal(stepRiderlessHorse(first, goneAt + 10, DT, []), false,
    'despawn transition fires once only');
  const refill = createRiderlessHorse(999.5, 0, 0, 0, goneAt + 10, active);
  assert.equal(refill.gone, false, 'freed slot can spawn again');
  console.log(`[horses] cap=${RIDERLESS_HORSE_CAP} of 60 dead riders, ${bornGone} born gone`);
});

test('lifetime: brief mill, then flee, gone by hard age cap from mid-field', () => {
  for (const seed of [1.3, 7.9, 23.4, 51.8]) {
    const h = createRiderlessHorse(seed, 0, 0, 0, 0, 0);
    let fleeAt = null, maxMillDist = 0, maxFleeSpeed = 0, millSpeeds = [];
    const goneAt = run(h, 0, RIDERLESS_HORSE_MAX_AGE + 10, [], (hh, t) => {
      const d = Math.hypot(hh.x - hh.anchorX, hh.z - hh.anchorZ);
      if (!hh.fleeing) { maxMillDist = Math.max(maxMillDist, d); if (t > hh.waitUntil) millSpeeds.push(hh.speed); }
      if (hh.fleeing && fleeAt === null) fleeAt = t;
      if (hh.fleeing) maxFleeSpeed = Math.max(maxFleeSpeed, hh.speed);
    });
    assert.ok(goneAt !== null, `seed ${seed} despawns`);
    assert.ok(goneAt <= RIDERLESS_HORSE_MAX_AGE + DT,
      `seed ${seed} gone at ${goneAt.toFixed(1)}s <= ${RIDERLESS_HORSE_MAX_AGE}s cap`);
    assert.ok(fleeAt !== null && fleeAt < 17,
      `seed ${seed} stops milling and flees by ${fleeAt?.toFixed(1)}s (was: mill forever)`);
    assert.ok(maxMillDist < 20, `seed ${seed} mill radius ${maxMillDist.toFixed(1)}m stays local`);
    assert.ok(maxFleeSpeed > 3.2, `seed ${seed} actually flees (${maxFleeSpeed.toFixed(1)} m/s)`);
    const endDist = Math.hypot(h.x - h.anchorX, h.z - h.anchorZ);
    assert.ok(endDist > 45 || Math.abs(h.x) > RIDERLESS_FIELD_X - 4
      || Math.abs(h.z) > RIDERLESS_FIELD_Z - 4,
      `seed ${seed} despawns clear of the fight (${endDist.toFixed(0)}m from fall)`);
    console.log(`[horses] seed ${seed}: flee ${fleeAt.toFixed(1)}s, gone ${goneAt.toFixed(1)}s, ` +
      `${endDist.toFixed(0)}m from anchor, mill r ${maxMillDist.toFixed(1)}m`);
  }
});

test('edge: horse near the edge despawns AT the edge, well before age cap', () => {
  const h = createRiderlessHorse(4.2, 196, 0, Math.PI / 2, 0, 0, true);
  const goneAt = run(h, 0, RIDERLESS_HORSE_MAX_AGE);
  assert.ok(goneAt !== null && goneAt < 20, `gone at ${goneAt?.toFixed(1)}s`);
  assert.ok(Math.abs(h.x) >= RIDERLESS_FIELD_X - 2.5,
    `despawned at edge x=${h.x.toFixed(1)}, not mid-field`);
});

test('avoid combat lanes: flee heading bends round an engaged unit', () => {
  // Horse south of centre; nearest edge is south, but an engaged unit
  // (combat lane) sits squarely on that line.
  const lane = { x: 0, z: 78, r: 12, engaged: true };
  const h = createRiderlessHorse(9.1, 0, 40, Math.PI, 0, 0);
  assert.equal(riderlessEdgeHeading(h.x, h.z), Math.PI, 'nearest edge is south');
  const flee = riderlessFleeHeading(h, [lane]);
  assert.ok(Math.abs(Math.sin(flee)) > .35,
    `flee heading ${flee.toFixed(2)} bends sideways off the lane, not through it`);
  let minLaneDist = Infinity, enteredLane = false;
  const goneAt = run(h, 0, RIDERLESS_HORSE_MAX_AGE + 5, [lane], (hh) => {
    const d = Math.hypot(hh.x - lane.x, hh.z - lane.z);
    if (hh.fleeing) { minLaneDist = Math.min(minLaneDist, d); if (d < lane.r) enteredLane = true; }
  });
  assert.ok(goneAt !== null, 'still despawns');
  assert.equal(enteredLane, false,
    `never enters the engaged footprint (closest ${minLaneDist.toFixed(1)}m vs r=${lane.r})`);
  console.log(`[horses] lane avoidance: closest ${minLaneDist.toFixed(1)}m to engaged centre (r=12), gone ${goneAt.toFixed(1)}s`);
});

test('waves: repeated cavalry deaths keep count capped and all horses leave', () => {
  let active = 0, peak = 0, spawned = 0, refused = 0;
  const live = [];
  let nextWave = 0;
  for (let t = 0; t < 180; t += DT) {
    if (t >= nextWave) { nextWave += 4; // 6 riders die every 4s for 3 minutes
      for (let i = 0; i < 6; i++) {
        const h = createRiderlessHorse(t * 3.1 + i * 7.7, Math.sin(t + i) * 60, Math.cos(t * .7 + i) * 40, i, t, active);
        if (h.gone) refused++; else { active++; spawned++; live.push(h); }
      }
    }
    for (let i = live.length - 1; i >= 0; i--) {
      if (stepRiderlessHorse(live[i], t, DT, [])) { live.splice(i, 1); active--; }
    }
    peak = Math.max(peak, active);
    assert.ok(active <= RIDERLESS_HORSE_CAP, `t=${t.toFixed(0)} active ${active} capped`);
    assert.equal(active, live.length, 'counter matches live set');
  }
  console.log(`[horses] waves: spawned ${spawned}, refused ${refused}, peak active ${peak}, still live ${live.length}`);
  assert.ok(refused > 0, 'cap actually bites under sustained cavalry deaths');
  assert.ok(live.every(h => 180 - h.bornAt < RIDERLESS_HORSE_MAX_AGE),
    'no horse older than the age cap survives');
});

test('cull sphere follows the horses, not the unit (shadow-horse fix)', () => {
  assert.equal(riderlessHorseCullSphere([], 0), null, 'no horses, no sphere');
  // Unit charged to (150,-100); its dead horses are back at (-40,60).
  const pts = [-42, 58, -38, 63, -40, 55];
  const s = riderlessHorseCullSphere(pts, 3);
  assert.ok(Math.hypot(s.x - -40, s.z - 58.7) < 2,
    `sphere centred on horses (${s.x.toFixed(1)},${s.z.toFixed(1)}), not the unit`);
  for (let i = 0; i < 3; i++)
    assert.ok(Math.hypot(pts[i * 2] - s.x, pts[i * 2 + 1] - s.z) <= s.r,
      'every drawn horse inside the sphere at any zoom');
  const one = riderlessHorseCullSphere([10, -20], 1);
  assert.deepEqual([one.x, one.z], [10, -20]);
  assert.ok(one.r >= 3, 'single horse sphere has body margin');
});

let app;
before(async () => { app = await openApp(); });
after(closeApp);
test('render: horses stay visible wherever they wandered, gone draws nothing', async () => {
  await app.battle('custom');
  const h = await app.eval(() => { const { G, combat, movement } = window.T;
    const u = G.units.find(x => x.side === 'a' && x.def.mounted && !x.def.general);
    G.units.filter(x => x.side === 'b').forEach(x => { x.x = -220; x.z = -165; });
    u.men.slice(0, 6).forEach(m => combat.killSoldier(m, null));
    window.__game.simulate(3); G.simming = true;
    u.x += 90; u.men.filter(m => m.alive).forEach(m => { m.x += 90; }); // the unit charges on
    window.T.frame();
    const im = G.unitMeshes.get(u.id).deadHorseIm, live = u.men.map(movement.riderlessHorse).filter(r => r && !r.gone);
    const s = im.boundingSphere, at = p => `${p.x.toFixed(1)},${p.z.toFixed(1)}`, drawn = window.T.drawn(im);
    const out = { live: live.map(at).sort(), drawn: drawn.map(at).sort(), visible: im.visible, culls: im.frustumCulled,
      covers: drawn.every(p => Math.hypot(p.x - s.center.x, p.z - s.center.z) <= s.radius),
      unitDist: Math.hypot(u.x - s.center.x, u.z - s.center.z) };
    live[0].gone = true; window.T.frame(); out.left = window.T.drawn(im).length;
    live.forEach(r => { r.gone = true; }); window.T.frame(); out.end = [window.T.drawn(im).length, im.visible];
    return out; });
  assert.equal(h.live.length, 6, 'fixture: six loose horses');
  assert.deepEqual(h.drawn, h.live, 'each drawn where it is');
  assert.ok(h.visible && h.culls && h.covers, 'the cull sphere holds all of them');
  assert.ok(h.unitDist > 60, `and is not centred on the unit (${h.unitDist.toFixed(0)}m away)`);
  assert.equal(h.left, 5, 'a despawned horse is not drawn, not even at the corpse');
  assert.deepEqual(h.end, [0, false]);
  assert.deepEqual(app.errors, []);
});

// Kept as source checks: the legacy parts path is only taken when a unit
// has no instanced mesh, which no shipped battle produces; the last two
// read movement.ts (sim code).
test('render/movement contracts: legacy path, separation solver, spawn cap', () => {
  assert.ok(/!rhDead\?\.gone/.test(renderSrc),
    'gone horse zeroed in legacy parts path too');
  assert.ok(/if \(!h \|\| h\.gone\) continue; \/\/ despawned\/cap-refused: no body/.test(movementSrc),
    'despawned horses leave the separation solver');
  assert.ok(/activeCount >= RIDERLESS_HORSE_CAP/.test(movementSrc),
    'spawn cap enforced in createRiderlessHorse');
});
